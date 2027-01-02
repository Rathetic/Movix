/* =====================================================
   Movix – Planos (Free x Premium) • Etapa 3
   O que este arquivo faz:
     1. Consulta o plano da conta logada no servidor (função meu_plano do Supabase, que usa só o
        token do próprio usuário) e mostra na tela de Planos e no card da Conta.
     2. Guarda uma cópia do último plano confirmado (movix:plano-cache), SEPARADA POR CONTA, só para
        exibir quando estiver sem internet. Essa cópia NUNCA libera nada: quem decide é o servidor.
        Premium em cache com data vencida aparece como Free. Ao sair da conta, a cópia é apagada.
     3. Botões "Experimentar PRO por 7 dias" e "Tenho um código de fundador", que chamam as Edge
        Functions. O código digitado não é guardado em lugar nenhum e o campo é limpo após o resgate.
        O código de fundador só aparece no site: no app Android (Google Play) o campo fica escondido.
     4. (Etapa 4) Consulta a situação dos veículos no Free (minha_situacao_veiculos) e informa ao script.js
        qual veículo está arquivado e se pode cadastrar outro; mostra na Garagem a escolha do veículo que fica
        ativo (escolher_veiculo_free). Sem resposta do servidor nada é bloqueado aqui: o banco garante a regra.
        Quando o servidor já definiu o veículo ativo, ele vira o selecionado no aparelho.
     5. (Etapa 5) Assinatura pelo site: "Assinar mensal/anual" chama a Edge Function assinar-premium, que devolve
        a fatura do Asaas, aberta numa nova aba. O Premium só aparece quando o SERVIDOR confirma o pagamento
        (webhook): ao voltar para o app, o plano é consultado de novo. Nome e CPF vão só para a Edge Function
        (que repassa ao Asaas): não são guardados no aparelho e o campo é limpo após o envio.
        "Cancelar a renovação" chama cancelar-assinatura. No app Android não há venda pelo Asaas.
     6. (Etapa 6) No app Android, a compra é pela Google Play através da ponte nativa Capacitor.Plugins.MovixBilling
        (comprar / restaurar). O token da compra vai para a Edge Function verificar-compra-play, que confere tudo na
        Google; o Premium só aparece com a confirmação do servidor. Sem a ponte instalada, a venda fica "em breve".
     7. (Etapa 7) Anúncios: só no plano Free. Premium, teste e vitalício (sem_anuncios do servidor) nunca veem
        anúncio. Com conta, nada aparece até o plano ser conhecido (servidor ou cópia confirmada desta conta), para
        não mostrar anúncio a quem paga. Site: AdSense (script oficial carregado só para o Free). App Android:
        banner do AdMob pela ponte Capacitor.Plugins.AdMob (AdSense nunca roda dentro do app). Sem configuração em
        config.js (anuncios), nada muda.
     8. (Etapa 9) Exclusão de conta: o card "Excluir conta" da Conta pede a senha e chama a Edge Function excluir-conta
        (que cancela a renovação, agenda a exclusão em 30 dias e encerra as sessões); depois a sessão deste aparelho é
        encerrada. Ao entrar com exclusão pendente (minha_exclusao_conta), a Conta mostra a data e "Cancelar a exclusão"
        (cancelar_exclusao_conta). A senha não é guardada em lugar nenhum e o campo é limpo após o envio.
        O pedido com senha só aparece se o servidor tiver a exclusão instalada (minha_exclusao_conta responde). Se não
        tiver (404) ou não der para saber, o card mostra o pedido por e-mail (mailto: para o e-mail oficial do config.js).
   O que este arquivo NÃO faz: não apaga veículo nem dado, não mexe em sincronização, backup, dados
   financeiros ou KM, e não grava nada em chaves "motograna:".
   Depende de script.js ($, el, toast, linhaInfo, aviso, exportarBackup) e auth.js (sessao, lerConfiguracao, obterTokenValido,
   encerrarSessaoLocal, renderizarConta).
   ===================================================== */
(function () {
  "use strict";

  const CHAVE_CACHE = "movix:plano-cache";     // não entra no backup (o backup só copia chaves "motograna:")
  const EVENTO = "movix:plano";
  const RECONSULTA_MS = 60000;
  const FREE = Object.freeze({ plano: "free", origem: "free", valido_ate: null, ciclo: null, cancelar_no_fim: false, sem_anuncios: false, max_veiculos: 1, teste_disponivel: false });
  const ORIGENS = ["free", "vitalicio", "assinatura", "tolerancia", "teste"];

  const ESTADOS_VEIC = ["livre", "unico", "escolher", "definido", "sem_ativo"];
  const MSG_LIMITE = "No plano Free só um veículo fica ativo. Para cadastrar outro, exclua o atual ou assine o PRO.";
  const MSG_ESCOLHER = "No plano Free só um veículo fica ativo. Escolha abaixo qual continua ativo, ou assine o PRO.";

  let estado = { dados: FREE, fonte: "padrao", verificadoEm: null, erro: "" };
  let veiculos = null;         // situação dos veículos no Free, vinda do servidor (ou da cópia desta conta); null = sem limite conhecido
  let versao = 0;              // cada consulta/ação ganha um número; resposta de consulta antiga (outra conta) é descartada
  let ultimaConsulta = 0;
  let ocupado = false;
  let ultimaVolta = 0;
  let checkoutAberto = 0;      // quando a fatura do Asaas foi aberta (para consultar o plano ao voltar)
  let planoAntes = "";         // o plano naquele momento: quando muda, o pagamento foi confirmado
  let conferencias = 0, timerPagamento = null;
  let cicloEscolhido = null;   // ciclo aguardando nome e CPF
  let canal = null;            // 'asaas' | 'google_play' | null (por onde a assinatura em uso foi feita)
  let restauracaoFeita = false;
  let adsenseCarregado = false;
  let admob = { iniciado: false, visivel: false, ocupado: false, falhou: false, consentido: false, opcoesPrivacidade: false, ouvindo: false };
  let exclusao = null;         // data (ISO) em que os dados da conta serão apagados, se houver pedido pendente
  // A exclusão automática existe no servidor? true = sim (minha_exclusao_conta respondeu); false = não instalada (404);
  // null = ainda não deu para saber (sem internet, sem conta). Só com true o app oferece o pedido com senha; nos outros
  // casos mostra o pedido por e-mail, que sempre funciona. Nunca um botão que falha.
  let servicoExclusao = null;

  const uidAtual = () => (typeof sessao !== "undefined" && sessao && sessao.user ? sessao.user.id : null);

  /* ---------- 1. Validação e cópia local ---------- */

  // Só aceita a forma exata que o servidor devolve; qualquer coisa estranha vira null (= Free).
  function normalizar(r) {
    if (!r || typeof r !== "object") return null;
    const data = (v) => v === null || v === undefined ? null : (typeof v === "string" && isFinite(Date.parse(v)) ? v : undefined);
    const d = {
      plano: r.plano, origem: r.origem, valido_ate: data(r.valido_ate), ciclo: r.ciclo === "mensal" || r.ciclo === "anual" ? r.ciclo : null,
      cancelar_no_fim: r.cancelar_no_fim === true, sem_anuncios: r.sem_anuncios === true,
      max_veiculos: r.max_veiculos === null || r.max_veiculos === undefined ? null : r.max_veiculos, teste_disponivel: r.teste_disponivel === true
    };
    if (d.plano !== "free" && d.plano !== "premium") return null;
    if (!ORIGENS.includes(d.origem) || d.valido_ate === undefined) return null;
    if (d.max_veiculos !== null && !(Number.isInteger(d.max_veiculos) && d.max_veiculos > 0)) return null;
    if ((d.plano === "free") !== (d.origem === "free")) return null;
    if (d.plano === "premium" && d.origem !== "vitalicio" && !d.valido_ate) return null;
    return d;
  }

  // Premium com prazo vencido não vale (nem na tela): volta a ser Free.
  function vigente(d, agora = Date.now()) {
    if (d.plano === "premium" && d.origem !== "vitalicio" && Date.parse(d.valido_ate) <= agora) return { ...FREE };
    return d;
  }

  // Situação dos veículos: mesma ideia, só a forma exata; qualquer coisa estranha vira null (= nada bloqueado no app).
  function normalizarVeiculos(r) {
    if (!r || typeof r !== "object" || !ESTADOS_VEIC.includes(r.estado)) return null;
    const prazo = r.prazo_ate === null || r.prazo_ate === undefined ? null : (typeof r.prazo_ate === "string" && isFinite(Date.parse(r.prazo_ate)) ? r.prazo_ate : undefined);
    const ativo = r.ativo_id === null || r.ativo_id === undefined ? null : (typeof r.ativo_id === "string" && r.ativo_id ? r.ativo_id : undefined);
    if (prazo === undefined || ativo === undefined || typeof r.pode_cadastrar !== "boolean") return null;
    if (r.estado === "escolher" && !prazo) return null;
    return { estado: r.estado, prazo_ate: prazo, ativo_id: ativo, pode_cadastrar: r.pode_cadastrar, total: Number.isInteger(r.total) ? r.total : 0 };
  }

  function lerCache(uid) {
    try {
      const c = JSON.parse(localStorage.getItem(CHAVE_CACHE));
      if (!c || c.uid !== uid || typeof c.em !== "number") return null;
      const d = normalizar(c.dados);
      return d ? { dados: vigente(d), em: c.em, veiculos: normalizarVeiculos(c.veiculos) } : null;
    } catch (e) { return null; }
  }
  function gravarCache(uid, dados, veic) {
    try { localStorage.setItem(CHAVE_CACHE, JSON.stringify({ uid, dados, veiculos: veic || null, em: Date.now() })); } catch (e) { /* sem espaço: segue só em memória */ }
  }
  function limparCache() {
    try { localStorage.removeItem(CHAVE_CACHE); } catch (e) { /* ignora */ }
  }

  function definir(novo) {
    estado = { ...estado, ...novo };
    renderizar();
    document.dispatchEvent(new CustomEvent(EVENTO, { detail: atual() }));
  }

  // Situação inicial: sem conta = Free; com conta = última cópia confirmada desta mesma conta (se houver).
  function estadoLocal() {
    const uid = uidAtual();
    veiculos = null; canal = null; exclusao = null; servicoExclusao = null;
    if (!uid) return { dados: { ...FREE }, fonte: "padrao", verificadoEm: null, erro: "" };
    const c = lerCache(uid);
    if (c) veiculos = c.veiculos;
    return c ? { dados: c.dados, fonte: "cache", verificadoEm: c.em, erro: "" } : { dados: { ...FREE }, fonte: "padrao", verificadoEm: null, erro: "" };
  }

  /* ---------- 2. Servidor ---------- */

  async function chamar(caminho, corpo) {
    const cfg = lerConfiguracao();
    if (!cfg.ok) return { status: 0, erro: "sem_configuracao" };
    const token = await obterTokenValido();
    if (!token) return { status: 0, erro: "sem_sessao" };
    let r;
    try {
      r = await fetch(cfg.url + caminho, { method: "POST", headers: { apikey: cfg.chave, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(corpo || {}) });
    } catch (e) { return { status: 0, erro: "sem_conexao" }; }
    let json = null;
    try { json = await r.json(); } catch (e) { /* sem corpo */ }
    return { status: r.status, ok: r.ok, json };
  }

  async function consultar() {
    const uid = uidAtual(), minha = ++versao;
    if (!uid) { limparCache(); definir({ dados: { ...FREE }, fonte: "padrao", verificadoEm: null, erro: "" }); return atual(); }
    ultimaConsulta = Date.now();
    const r = await chamar("/rest/v1/rpc/meu_plano");
    if (minha !== versao || uidAtual() !== uid) return atual();               // conta mudou: resposta descartada
    if (r.ok || r.status === 404) {
      // exclusão de conta pendente (Etapa 9). Consultada mesmo sem o plano instalado: é ela que diz se a exclusão
      // automática existe. 404 = função ainda não instalada no servidor (o app oferece o pedido por e-mail).
      const re = await chamar("/rest/v1/rpc/minha_exclusao_conta");
      if (minha !== versao || uidAtual() !== uid) return atual();
      const e = re.ok ? (Array.isArray(re.json) ? re.json[0] : re.json) : null;
      exclusao = e && typeof e.apagar_em === "string" && isFinite(Date.parse(e.apagar_em)) ? e.apagar_em : (re.ok || re.status === 404 ? null : exclusao);
      servicoExclusao = re.ok ? true : re.status === 404 ? false : servicoExclusao;
    }
    const d = r.ok ? normalizar(Array.isArray(r.json) ? r.json[0] : r.json) : null;
    if (d) {
      // situação dos veículos (Etapa 4). 404 = função ainda não instalada no servidor: sem limite.
      const rv = await chamar("/rest/v1/rpc/minha_situacao_veiculos");
      if (minha !== versao || uidAtual() !== uid) return atual();
      veiculos = rv.ok ? normalizarVeiculos(Array.isArray(rv.json) ? rv.json[0] : rv.json) : (rv.status === 404 ? null : veiculos);
      if (d.origem === "assinatura" || d.origem === "tolerancia") {
        const rc = await chamar("/rest/v1/rpc/minha_assinatura");
        if (minha !== versao || uidAtual() !== uid) return atual();
        const c = rc.ok ? (Array.isArray(rc.json) ? rc.json[0] : rc.json) : null;
        canal = c && (c.canal === "asaas" || c.canal === "google_play") ? c.canal : null;
      } else canal = null;
      gravarCache(uid, d, veiculos);
      definir({ dados: d, fonte: "servidor", verificadoEm: Date.now(), erro: "" });
      avisarPagamentoConfirmado(d);
      restaurarComprasPlay();
      aplicarVeiculoAtivo();
    } else {
      const erro = r.erro || (r.status === 404 ? "indisponivel" : r.ok ? "resposta_invalida" : "falha");
      const ex = exclusao, se = servicoExclusao;      // estadoLocal() zera tudo; a situação da exclusão acabou de ser lida
      const base = estadoLocal();
      exclusao = ex; servicoExclusao = se;
      definir({ ...base, erro });
    }
    return atual();
  }

  const MENSAGEM_FALHA = {
    sem_configuracao: "Contas não configuradas neste aparelho.", sem_sessao: "Entre na sua conta para continuar.",
    sem_conexao: "Sem conexão com a internet. Tente de novo quando estiver online."
  };

  // O app vende "PRO"; o servidor ainda escreve "Premium" nas mensagens. O identificador interno "premium" não muda
  const doServidor = (m) => (typeof m === "string" ? m.replace(/\bpremium\b/gi, "PRO") : "");

  async function executarAcao(funcao, corpo) {
    if (ocupado) return { ok: false, mensagem: "Aguarde a operação anterior terminar." };
    ocupado = true; renderizar();
    try {
      const r = await chamar("/functions/v1/" + funcao, corpo);
      const mensagem = (r.json && doServidor(r.json.mensagem)) || MENSAGEM_FALHA[r.erro] || "Não foi possível concluir agora. Tente novamente.";
      const ok = r.status === 200;
      if (ok) await consultar();                    // o plano exibido vem sempre de uma nova consulta ao servidor
      return { ok, mensagem, resultado: r.json && r.json.resultado };
    } finally { ocupado = false; renderizar(); }
  }

  /* ---------- 2b. Veículos no Free (Etapa 4) ---------- */

  // O que o script.js precisa saber. null = sem limite (Premium, regra desligada, sem conta ou sem resposta do servidor).
  function regraVeiculos() {
    const v = veiculos, d = estado.dados;
    if (!uidAtual() || !v || v.estado === "livre" || d.plano === "premium") return null;
    if (v.estado === "escolher" && Date.parse(v.prazo_ate) <= Date.now() && estado.fonte !== "servidor") return null;   // cópia velha: espera o servidor
    const ativo = v.estado === "unico" || v.estado === "definido" ? v.ativo_id : null;
    return Object.freeze({
      estado: v.estado, prazoAte: v.prazo_ate, ativoId: ativo, podeCadastrar: v.pode_cadastrar,
      mensagem: v.estado === "escolher" ? MSG_ESCOLHER : MSG_LIMITE,
      // arquivado = fora do limite, com o histórico preservado. Só vale se o veículo ativo já está neste aparelho.
      arquivado: (id, lista) => Boolean(ativo && id !== ativo && Array.isArray(lista) && lista.some((x) => x && x.id === ativo)) || (v.estado === "sem_ativo")
    });
  }

  // O servidor definiu qual veículo fica ativo: ele vira o selecionado neste aparelho (se já estiver aqui).
  function aplicarVeiculoAtivo() {
    const r = regraVeiculos();
    if (!r || !r.ativoId || typeof extras === "undefined" || typeof definirVeiculoAtivo !== "function") return;
    if (veiculoAtivo === r.ativoId || !extras.veiculos.some((v) => v.id === r.ativoId)) return;
    definirVeiculoAtivo(r.ativoId);
    if (typeof atualizarExtras === "function") atualizarExtras();
  }

  async function escolherVeiculo(id) {
    if (ocupado) return { ok: false, mensagem: "Aguarde a operação anterior terminar." };
    ocupado = true; renderizar();
    try {
      const r = await chamar("/rest/v1/rpc/escolher_veiculo_free", { p_veiculo_id: String(id || "").slice(0, 64) });
      const resultado = r.ok ? (Array.isArray(r.json) ? r.json[0] : r.json) : null;
      const MSG = {
        escolhido: "Pronto! Esse é o veículo ativo no plano Free. Os outros ficam arquivados, com todo o histórico.",
        nao_permitido: "A escolha não está mais disponível para esta conta.",
        veiculo_invalido: "Esse veículo ainda não chegou ao servidor. Sincronize e tente de novo.",
        sem_conta: "Entre na sua conta para continuar."
      };
      const mensagem = MSG[resultado] || MENSAGEM_FALHA[r.erro] || "Não foi possível concluir agora. Tente novamente.";
      if (r.ok) await consultar();
      return { ok: resultado === "escolhido", mensagem, resultado };
    } finally { ocupado = false; renderizar(); }
  }

  /* ---------- 2c. Assinatura pelo site (Etapa 5) ---------- */

  const appNativo = () => Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  // só abre a página de pagamento do próprio Asaas
  function urlAsaas(u) {
    try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "asaas.com" || x.hostname.endsWith(".asaas.com")); } catch (e) { return false; }
  }

  // Trava única das vendas (config.js). Desligada: nada de assinar, testar grátis ou usar código, mesmo com o servidor respondendo
  const vendasLigadas = () => typeof MOVIX_CONFIG !== "undefined" && Boolean(MOVIX_CONFIG) && MOVIX_CONFIG.vendas === true;
  // Google Play: dentro do app não pode haver botão, link nem convite para pagar fora dela; usar aqui o PRO contratado em outro lugar pode
  const VENDA_NO_APP = "O PRO não é vendido neste aplicativo. Se a sua conta já é PRO, entre com ela: os recursos são liberados aqui também.";
  const VENDAS_DESLIGADAS = { ok: false, mensagem: "A contratação do PRO estará disponível em breve." };

  // renovação mensal vencida, dentro da tolerância: o servidor devolve a fatura que já existe
  const emAtraso = () => estado.dados.origem === "tolerancia" && !estado.dados.cancelar_no_fim && estado.fonte === "servidor" && canal !== "google_play";

  async function assinar(ciclo, dados) {
    if (!vendasLigadas() && !(ciclo !== "anual" && emAtraso())) return VENDAS_DESLIGADAS;   // pagar a renovação vencida não é contratar
    if (ocupado) return { ok: false, mensagem: "Aguarde a operação anterior terminar." };
    if (appNativo()) return { ok: false, mensagem: VENDA_NO_APP };
    ocupado = true; renderizar();
    try {
      const corpo = { ciclo: ciclo === "anual" ? "anual" : "mensal" };
      if (dados) { corpo.nome = String(dados.nome || "").slice(0, 100); corpo.cpf = String(dados.cpf || "").slice(0, 20); }
      const r = await chamar("/functions/v1/assinar-premium", corpo);
      const j = r.json && typeof r.json === "object" ? r.json : {};
      if (r.status === 200 && j.resultado === "checkout" && urlAsaas(j.url)) {
        anotarCheckout();
        return { ok: true, url: j.url, mensagem: doServidor(j.mensagem) || "Abrindo o pagamento." };
      }
      const mensagem = (r.status !== 200 && doServidor(j.mensagem)) || MENSAGEM_FALHA[r.erro]
        || (r.status === 404 ? "A assinatura ainda não está disponível." : "Não foi possível abrir o pagamento agora. Tente novamente.");
      return { ok: false, resultado: j.resultado, mensagem };
    } finally { ocupado = false; renderizar(); }
  }

  const cancelarAssinatura = () => executarAcao("cancelar-assinatura");

  /* ---------- 2d. Google Play (Etapa 6) ---------- */

  const ponteBilling = () => {
    const p = appNativo() && window.Capacitor.Plugins ? window.Capacitor.Plugins.MovixBilling : null;
    return p && typeof p.comprar === "function" ? p : null;
  };
  // mesma conta ofuscada que a Edge Function confere: SHA-256("movix-play:v1:" + id da conta)
  async function contaOfuscada(uid) {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("movix-play:v1:" + uid));
    return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, "0")).join("");
  }
  async function verificarCompraPlay(purchaseToken) {
    const r = await chamar("/functions/v1/verificar-compra-play", { purchaseToken: String(purchaseToken || "").slice(0, 4096) });
    const j = r.json && typeof r.json === "object" ? r.json : {};
    if (r.status === 200) await consultar();
    return { ok: r.status === 200, mensagem: doServidor(j.mensagem) || MENSAGEM_FALHA[r.erro] || "Não foi possível confirmar a compra agora. Ela será conferida de novo ao abrir o app." };
  }
  const MENSAGEM_PLAY = {
    cancelado: "Compra cancelada.",
    ja_possui: "Esta conta Google já tem a assinatura do Movix. Se ela não aparece aqui, entre na conta do Movix usada na compra.",
    troca_sem_assinatura: "Sua assinatura atual foi feita em outra conta Google. Para mudar para o anual, use o aparelho ou a conta Google da assinatura.",
    indisponivel: "A Google Play não está disponível agora. Tente de novo."
  };
  async function comprarPlay(ciclo) {
    if (!vendasLigadas()) return VENDAS_DESLIGADAS;
    const ponte = ponteBilling(), uid = uidAtual();
    if (!ponte || !uid) return { ok: false, mensagem: "A assinatura pela Google Play ainda não está disponível neste aparelho." };
    if (ocupado) return { ok: false, mensagem: "Aguarde a operação anterior terminar." };
    ocupado = true; renderizar();
    try {
      const d = estado.dados;
      let compra;
      try {
        compra = await ponte.comprar({ produto: "movix_premium", plano: ciclo === "anual" ? "anual" : "mensal", contaOfuscada: await contaOfuscada(uid),
          trocarDePlano: canal === "google_play" && d.plano === "premium" && !d.cancelar_no_fim });
      } catch (e) {
        const codigo = e && e.code;
        return { ok: false, cancelado: codigo === "cancelado", mensagem: MENSAGEM_PLAY[codigo] || "A Google Play não concluiu a compra." };
      }
      if (!compra || typeof compra.purchaseToken !== "string") return { ok: false, mensagem: "A Google Play não concluiu a compra." };
      return await verificarCompraPlay(compra.purchaseToken);
    } finally { ocupado = false; renderizar(); }
  }
  // Uma vez por sessão, confere de novo no servidor as compras da Play deste aparelho:
  //  - compra feita mas não confirmada (app fechou, sem internet);
  //  - quem já assina pela Play: se o reconhecimento na Google falhou, o servidor tenta de novo (sem ele, a Google
  //    estorna a compra em 3 dias). Premium por outro caminho (Asaas, teste, vitalício) não precisa.
  async function restaurarComprasPlay() {
    const ponte = ponteBilling();
    if (restauracaoFeita || !ponte || typeof ponte.restaurar !== "function" || (estado.dados.plano === "premium" && canal !== "google_play")) return;
    restauracaoFeita = true;
    try {
      const r = await ponte.restaurar();
      const tokens = (r && Array.isArray(r.compras) ? r.compras : []).map((c) => c && c.purchaseToken).filter((t) => typeof t === "string").slice(0, 5);
      for (const t of tokens) await verificarCompraPlay(t);
    } catch (e) { /* tenta na próxima sessão */ }
  }

  // nova aba com a fatura; se o navegador bloquear, abre nesta mesma aba
  function abrirPagamento(url) {
    const w = window.open(url, "_blank");
    if (w) { try { w.opener = null; } catch (e) { /* ignora */ } } else location.assign(url);
  }

  const iniciarTeste = () => (!vendasLigadas() ? Promise.resolve(VENDAS_DESLIGADAS) : executarAcao("iniciar-teste-premium"));
  // Código de fundador: só no site (decisão de 04/12/2026, por causa da política de pagamentos da Google Play). No app
  // Android o campo não aparece e o resgate é recusado aqui; o Vitalício resgatado no site vale no Android pela conta.
  const resgatarCodigo = (codigo) => !vendasLigadas() ? Promise.resolve(VENDAS_DESLIGADAS) : appNativo()
    ? Promise.resolve({ ok: false, mensagem: "O código de fundador não está disponível no app." })
    : executarAcao("resgatar-codigo-fundador", { codigo: String(codigo || "").slice(0, 64) });

  /* ---------- 3. Tela ---------- */

  const dataBR = (iso) => new Date(iso).toLocaleDateString("pt-BR");

  function descricaoPlano(d) {
    if (d.plano === "free") return "Free";
    if (d.origem === "vitalicio") return "PRO Vitalício de fundador";
    if (d.origem === "teste") return "PRO (teste grátis até " + dataBR(d.valido_ate) + ")";
    if (d.origem === "tolerancia") return "PRO (pagamento pendente: regularize até " + dataBR(d.valido_ate) + ")";
    const ciclo = d.ciclo === "anual" ? "anual" : "mensal";
    return d.cancelar_no_fim
      ? "PRO " + ciclo + " (cancelado: continua até " + dataBR(d.valido_ate) + ")"
      : "PRO " + ciclo + " (renova em " + dataBR(d.valido_ate) + ")";
  }

  function textoVerificacao() {
    if (estado.fonte === "servidor") return "Confirmado agora pelo servidor.";
    if (estado.erro === "indisponivel") return "Os planos ainda não estão disponíveis no servidor.";
    if (estado.fonte === "cache" && estado.verificadoEm) {
      return (estado.erro === "sem_conexao" ? "Sem conexão: " : "") + "última confirmação em " + new Date(estado.verificadoEm).toLocaleString("pt-BR") + ".";
    }
    if (estado.erro === "sem_conexao") return "Sem conexão: não foi possível consultar seu plano.";
    if (estado.erro) return "Não foi possível consultar seu plano agora.";
    return "";
  }

  function renderizar() {
    const logado = Boolean(uidAtual()), cfgOk = lerConfiguracao().ok, d = estado.dados;
    const nome = descricaoPlano(d), verif = textoVerificacao();

    // card na Conta
    const resumoConta = $("planoContaResumo");
    if (resumoConta) {
      resumoConta.innerHTML = "";
      resumoConta.append(linhaInfo("Plano", nome, d.plano === "premium" ? "g" : ""));
      if (verif) resumoConta.append(el("p", "dica", verif));
    }

    renderizarEscolha();
    renderizarExclusao(logado);

    // página Planos
    const box = $("planoAtual");
    if (!box) return;
    $("planoVisitante").hidden = logado || !cfgOk;
    // convites para testar ou resgatar só com as vendas ligadas (no app Android não há código de fundador)
    $("textoPlanoVisitante").textContent = !vendasLigadas() ? "Entre na sua conta para ver seu plano."
      : "Entre na sua conta para ver seu plano" + (appNativo() ? " ou experimentar o PRO." : ", experimentar o PRO ou usar um código de fundador.");
    if ($("ajudaTeste")) $("ajudaTeste").hidden = !vendasLigadas();
    $("planoSemConfig").hidden = cfgOk;
    box.hidden = !logado;
    box.innerHTML = "";
    if (logado) {
      box.append(linhaInfo("Seu plano", nome, d.plano === "premium" ? "g" : ""));
      if (d.plano === "premium") box.append(linhaInfo("Anúncios", "Nenhum", "g"));
      if (verif) box.append(el("p", "dica", verif));
    }
    const podeAgir = logado && cfgOk && estado.erro !== "indisponivel" && !ocupado;
    const blocoTeste = $("blocoTestePremium");
    blocoTeste.hidden = !(vendasLigadas() && logado && d.plano === "free" && d.teste_disponivel && estado.fonte === "servidor");
    $("btnTestePremium").disabled = !podeAgir;
    $("blocoFundador").hidden = !vendasLigadas() || !logado || d.origem === "vitalicio" || appNativo();   // no app Android: só no site
    $("btnResgatarCodigo").disabled = !podeAgir;
    $("btnTenhoCodigo").disabled = !logado;
    renderizarAssinatura(logado, cfgOk, d);
    aplicarAnuncios();
  }

  /* ---------- 3a. Exclusão de conta (Etapa 9) ---------- */

  function renderizarExclusao(logado) {
    const avisoEl = $("avisoExclusao"), bloco = $("blocoExcluirConta");
    if (!avisoEl || !bloco) return;
    avisoEl.hidden = !(logado && exclusao);
    if (logado && exclusao) {
      $("textoExclusao").textContent = "Esta conta está bloqueada e os dados dela serão apagados do servidor em " + dataCurta(exclusao) +
        ". Para continuar usando o Movix com esta conta, cancele a exclusão.";
    }
    bloco.hidden = !logado || Boolean(exclusao);
    const automatica = servicoExclusao === true;
    $("exclusaoAutomatica").hidden = !automatica;
    $("exclusaoPorEmail").hidden = automatica;
    if (!automatica) {
      $("textoExclusaoEmail").textContent = servicoExclusao === false
        ? "A exclusão automática pelo app ainda não está disponível. Peça a exclusão por e-mail: o pedido é atendido pelo responsável pelo Movix."
        : "Não foi possível confirmar agora se a exclusão pelo app está disponível. Você pode pedir a exclusão por e-mail.";
      const email = emailSuporte(), conta = emailDaConta();
      const link = $("linkExclusaoEmail");
      link.hidden = !email;
      if (email) {
        link.href = "mailto:" + email + "?subject=" + encodeURIComponent("Pedido de exclusão de conta do Movix") +
          "&body=" + encodeURIComponent("Quero excluir a minha conta do Movix e os dados dela guardados no servidor.\n\nE-mail da conta: " +
          (conta || "(o e-mail com que você entra no Movix)") + "\n\nEstou enviando esta mensagem a partir do e-mail da conta.");
      }
    }
    $("btnConfirmarExclusao").disabled = ocupado;
    $("btnCancelarExclusao").disabled = ocupado;
  }
  // E-mail oficial (config.js). Só um endereço válido; senão o link fica escondido.
  function emailSuporte() {
    const l = typeof MOVIX_CONFIG !== "undefined" && MOVIX_CONFIG && MOVIX_CONFIG.links ? MOVIX_CONFIG.links : {};
    const e = typeof l.suporteEmail === "string" ? l.suporteEmail.trim() : "";
    return /^[^\s@"<>?&]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(e) ? e : "";
  }
  // E-mail da conta conectada (da sessão guardada pelo auth.js), só para preencher o texto do e-mail no aparelho.
  function emailDaConta() {
    const e = typeof sessao !== "undefined" && sessao && sessao.user && typeof sessao.user.email === "string" ? sessao.user.email : "";
    return /^[^\s@]+@[^\s@]+$/.test(e) ? e.slice(0, 254) : "";
  }
  const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

  // Pede a exclusão ao servidor. A senha vai só para a Edge Function (que confere no Supabase Auth).
  async function excluirConta(senha) {
    if (ocupado) return { ok: false, mensagem: "Aguarde a operação anterior terminar." };
    ocupado = true; renderizar();
    try {
      const r = await chamar("/functions/v1/excluir-conta", { senha: String(senha || "").slice(0, 200), origem: "app" });
      // 404 = a função não está publicada: nada foi pedido. Passa a mostrar o pedido por e-mail.
      if (r.status === 404) servicoExclusao = false;
      const mensagem = (r.json && doServidor(r.json.mensagem)) || MENSAGEM_FALHA[r.erro] ||
        (r.status === 404 ? "A exclusão automática ainda não está disponível no servidor. Nada foi alterado: peça a exclusão por e-mail." : "Não foi possível concluir agora. Tente novamente.");
      return { ok: r.status === 200, mensagem, resultado: r.json && r.json.resultado };
    } finally { ocupado = false; renderizar(); }
  }

  async function cancelarExclusao() {
    if (ocupado) return { ok: false, mensagem: "Aguarde a operação anterior terminar." };
    ocupado = true; renderizar();
    try {
      const r = await chamar("/rest/v1/rpc/cancelar_exclusao_conta");
      const ok = r.ok && r.json === true;
      if (ok) exclusao = null;
      return { ok, mensagem: ok ? "Exclusão cancelada. Sua conta continua ativa. Se você tinha assinatura, a renovação continua cancelada: assine de novo quando quiser."
        : (MENSAGEM_FALHA[r.erro] || "Não foi possível cancelar a exclusão. Ela pode já ter sido concluída.") };
    } finally { ocupado = false; await consultar(); }
  }

  function aoAlternarExclusao() {
    const form = $("formExcluirConta");
    form.hidden = !form.hidden;
    $("btnExcluirConta").setAttribute("aria-expanded", String(!form.hidden));
    if (form.hidden) { $("senhaExclusao").value = ""; $("confirmaExclusao").checked = false; aviso("mensagemExclusao", "", false); }
  }

  async function aoConfirmarExclusao(ev) {
    ev.preventDefault();
    const campo = $("senhaExclusao"), senha = campo.value;
    if (!senha) { aviso("mensagemExclusao", "Digite a senha da sua conta para confirmar.", true); return; }
    if (avisoDeTentativas()) { aviso("mensagemExclusao", avisoDeTentativas(), true); return; }
    if (!$("confirmaExclusao").checked) { aviso("mensagemExclusao", "Marque a confirmação para continuar.", true); return; }
    if (!confirm("Excluir a conta? Os dados serão apagados do servidor em 30 dias, e você sai de todos os aparelhos agora.")) return;
    const r = await excluirConta(senha);
    campo.value = "";
    if (r.resultado === "senha_incorreta") senhaErrada();
    if (!r.ok) { aviso("mensagemExclusao", r.mensagem, true); return; }
    senhaCerta();
    $("confirmaExclusao").checked = false;
    $("formExcluirConta").hidden = true;
    $("btnExcluirConta").setAttribute("aria-expanded", "false");
    aviso("mensagemExclusao", "", false);
    // o servidor já encerrou todas as sessões: encerra também a deste aparelho (os dados locais continuam aqui)
    encerrarSessaoLocal();
    renderizarConta();
    aviso("mensagemAuth", r.mensagem, false);
    toast("Exclusão da conta agendada.");
  }

  async function aoCancelarExclusao() {
    const r = await cancelarExclusao();
    toast(r.mensagem);
  }

  function aoSairComExclusao() {
    encerrarSessaoLocal();
    renderizarConta();
    toast("Você saiu da conta.");
  }

  /* ---------- 3b. Anúncios (Etapa 7) ---------- */

  const ADSENSE_SCRIPT = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js";
  function configAnuncios() {
    const a = typeof MOVIX_CONFIG !== "undefined" && MOVIX_CONFIG && MOVIX_CONFIG.anuncios && typeof MOVIX_CONFIG.anuncios === "object" ? MOVIX_CONFIG.anuncios : {};
    const cliente = typeof a.adsenseCliente === "string" && /^ca-pub-\d{10,20}$/.test(a.adsenseCliente) ? a.adsenseCliente : "";
    const blocos = {};
    if (a.adsenseBlocos && typeof a.adsenseBlocos === "object") Object.keys(a.adsenseBlocos).forEach((k) => { if (/^\d{5,20}$/.test(String(a.adsenseBlocos[k]))) blocos[k] = String(a.adsenseBlocos[k]); });
    const banner = typeof a.admobBanner === "string" && /^ca-app-pub-\d{10,20}\/\d{5,20}$/.test(a.admobBanner) ? a.admobBanner : "";
    const fonte = a.fonte === "proprio" || a.fonte === "google" ? a.fonte : "";
    return { fonte, cliente, blocos, banner, teste: a.admobTeste !== false, proprios: Array.isArray(a.proprios) ? a.proprios : [] };
  }

  /* Política DEFINITIVA de publicidade (04/12/2026, ver docs/assinaturas/LEIA-ME-etapa-7.md):
     - ÚNICAS telas autorizadas: Ajuda e suporte ("ajuda") e Sobre o Movix ("sobre"). Lista explícita: tela nova não entra
       sozinha. Planos NUNCA (nem como alternativa temporária), nem Início, Login, Garagem (e suas áreas Combustível e
       Manutenção), Jornada, Financeiro/movimentações, Frete ou qualquer ferramenta financeira;
     - no máximo um banner discreto por tela autorizada; nada de tela cheia, vídeo, recompensado ou notificação;
     - só para o Free com plano CONFIRMADO PELO SERVIDOR nesta sessão (sem conta, cópia local, falha = sem anúncio);
     - espaço reservado antes de carregar e nada de anúncio sem espaço adequado na tela. */
  const TELAS_COM_ANUNCIO = Object.freeze(["ajuda", "sobre"]);
  const ESPACO_MINIMO = Object.freeze({ largura: 320, altura: 560 });   // px da página (= dp no Android)
  const ALTURA_BANNER = 50;                                            // banner fixo 320x50: altura conhecida, sem salto

  function planoPermiteAnuncio() {
    return Boolean(uidAtual()) && estado.fonte === "servidor" && estado.dados.plano === "free" && estado.dados.sem_anuncios !== true;
  }
  function semAnuncios() { return !planoPermiteAnuncio(); }
  function telaAtual() {
    const raiz = document.documentElement;
    if (raiz.classList.contains("lobby-ativo") || raiz.classList.contains("tela-auth")) return null;   // lobby/login por cima
    return raiz.dataset.rota || null;
  }
  const telaPermitida = (tela) => TELAS_COM_ANUNCIO.indexOf(tela) !== -1;
  const espacoAdequado = () => window.innerWidth >= ESPACO_MINIMO.largura && window.innerHeight >= ESPACO_MINIMO.altura;

  /* Banner próprio (26/12/2026): texto, imagem e link escritos no config.js, sem script nem chamada a outro site.
     Campanha com qualquer campo errado, fora das datas ou com tela não autorizada não aparece. */
  const textoCurto = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
  function dataValida(v) {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + "T00:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === v;
  }
  function hojeLocal() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function linkDoBanner(v) {
    if (v === "#/planos") return { href: v, externo: false };
    if (typeof v !== "string" || !/^https:\/\/[^\s\\]+$/.test(v)) return null;
    try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? { href: u.href, externo: true } : null; } catch (e) { return null; }
  }
  function campanhaValida(c) {
    if (!c || typeof c !== "object") return null;
    const link = linkDoBanner(c.link), hoje = hojeLocal();
    if (!link || !textoCurto(c.anunciante, 40) || !textoCurto(c.titulo, 60) || !textoCurto(c.texto, 160) || !textoCurto(c.botao, 30)) return null;
    if (typeof c.imagem !== "string" || !/^img\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\.(?:webp|png|jpg)$/.test(c.imagem)) return null;   // só imagem do próprio site
    if (!dataValida(c.inicio) || !dataValida(c.fim) || hoje < c.inicio || hoje > c.fim) return null;
    if (!Array.isArray(c.telas) || !c.telas.length || !c.telas.every(telaPermitida)) return null;
    if (!link.externo && !vendasLigadas()) return null;               // venda do PRO fechada: não divulga o PRO
    return { anunciante: c.anunciante, titulo: c.titulo, texto: c.texto, botao: c.botao, imagem: c.imagem, telas: c.telas, link };
  }
  // Uma campanha por tela: a primeira válida da lista.
  function campanhaDaTela(cfg, tela) {
    if (cfg.fonte !== "proprio") return null;
    for (const c of cfg.proprios) { const ok = campanhaValida(c); if (ok && ok.telas.indexOf(tela) !== -1) return ok; }
    return null;
  }
  function desenharBannerProprio(slot, c) {
    const caixa = el("div", "anuncio-proprio"), img = document.createElement("img"), corpo = el("div", "anuncio-corpo"), a = el("a", "btn-secundario", c.botao);
    img.src = c.imagem; img.alt = ""; img.width = 96; img.height = 96; img.loading = "lazy"; img.decoding = "async";
    a.href = c.link.href;
    if (c.link.externo) { a.target = "_blank"; a.rel = "sponsored noopener noreferrer"; a.referrerPolicy = "no-referrer"; }
    corpo.append(el("span", "anuncio-rotulo", "Publicidade • " + c.anunciante), el("strong", "anuncio-titulo", c.titulo), el("p", "anuncio-texto", c.texto));
    caixa.append(img, corpo, a);
    slot.replaceChildren(caixa);
  }
  /* A confirmação do plano pode ter ficado velha (assinou em outro aparelho): confere de novo ANTES de mostrar o banner.
     Sem resposta do servidor, o plano deixa de estar confirmado e nada aparece. */
  let confirmandoPlano = false;
  function planoRecente() {
    if (Date.now() - estado.verificadoEm <= RECONSULTA_MS) return true;
    if (!confirmandoPlano) {
      confirmandoPlano = true;
      consultar().catch(() => {}).finally(() => { confirmandoPlano = false; reavaliarAnuncios(); });
    }
    return false;
  }
  function aplicarBannerProprio(slot, cfg, podeMostrar, tela) {
    const c = podeMostrar && slot.dataset.pagina === tela && telaPermitida(tela) ? campanhaDaTela(cfg, tela) : null;
    const jaVisivel = Boolean(slot.querySelector(".anuncio-proprio"));
    if (!c || (!jaVisivel && !planoRecente())) { slot.replaceChildren(); slot.hidden = true; return; }
    if (!jaVisivel) desenharBannerProprio(slot, c);
    slot.hidden = false;
  }

  function aplicarAnuncios() {
    const cfg = configAnuncios(), mostrar = planoPermiteAnuncio(), nativo = appNativo(), tela = telaAtual(), espaco = espacoAdequado();
    // site (banner próprio ou AdSense): nunca dentro do app; só em espaço de tela autorizada
    document.querySelectorAll("[data-anuncio]").forEach((slot) => {
      if (cfg.fonte !== "google") { aplicarBannerProprio(slot, cfg, mostrar && !nativo && espaco, tela); return; }   // uma fonte por vez
      const bloco = cfg.blocos[slot.dataset.anuncio];
      const permitido = mostrar && !nativo && Boolean(cfg.cliente && bloco) && telaPermitida(slot.dataset.pagina);
      if (!permitido) { if (slot.firstChild) slot.innerHTML = ""; slot.hidden = true; return; }
      if (slot.querySelector("ins.adsbygoogle")) return;              // já carregado: fica com a página dele
      if (slot.dataset.pagina !== tela || !espaco) { slot.hidden = true; return; }   // só carrega com a tela aberta e espaço
      slot.hidden = false;
      carregarAdsense(cfg.cliente);
      slot.innerHTML = "";
      slot.append(el("span", "anuncio-rotulo", "Publicidade"));
      const ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", cfg.cliente);
      ins.setAttribute("data-ad-slot", bloco);
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      slot.append(ins);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* bloqueador de anúncio: segue sem */ }
    });
    // app Android (AdMob): só na tela autorizada aberta, com espaço
    aplicarAdmob(admobDesejado(cfg), cfg);
  }
  const admobDesejado = (cfg = configAnuncios()) => appNativo() && planoPermiteAnuncio() && Boolean(cfg.banner) && !admob.falhou && telaPermitida(telaAtual()) && espacoAdequado();

  // troca de tela (o nav.js grava a rota em <html data-rota>), lobby/login e tamanho da tela: decide de novo
  let anunciosAgendado = null;
  function reavaliarAnuncios() {
    if (anunciosAgendado) return;
    anunciosAgendado = setTimeout(() => { anunciosAgendado = null; aplicarAnuncios(); }, 50);
  }
  function vigiarTelaDosAnuncios() {
    if (typeof MutationObserver === "function") new MutationObserver(reavaliarAnuncios).observe(document.documentElement, { attributes: true, attributeFilter: ["data-rota", "class"] });
    window.addEventListener("resize", reavaliarAnuncios);
  }

  function carregarAdsense(cliente) {
    if (adsenseCarregado) return;
    adsenseCarregado = true;
    const sc = document.createElement("script");
    sc.async = true;
    sc.src = ADSENSE_SCRIPT + "?client=" + encodeURIComponent(cliente);
    sc.crossOrigin = "anonymous";
    document.head.append(sc);
  }

  // Consentimento do Google (UMP). Regra do Google: perguntar a cada abertura, ANTES de iniciar o AdMob, e só iniciar e
  // pedir anúncio quando canRequestAds for true. Onde a lei exige (ex.: Europa), o Google mostra o formulário dele; no
  // Brasil, em geral, segue direto. Sem a função no plugin (versão antiga), segue como antes.
  async function consentimentoAdmob(ad) {
    if (typeof ad.requestConsentInfo !== "function") { admob.consentido = true; return true; }
    try {
      let info = await ad.requestConsentInfo();
      if (info && info.status === "REQUIRED" && info.isConsentFormAvailable && typeof ad.showConsentForm === "function") info = await ad.showConsentForm();
      lerConsentimento(info);
    } catch (e) { admob.consentido = false; }
    return admob.consentido;
  }
  function lerConsentimento(info) {
    admob.consentido = Boolean(info && info.canRequestAds === true);
    admob.opcoesPrivacidade = Boolean(info && info.privacyOptionsRequirementStatus === "REQUIRED");
    renderizarPrivacidadeAnuncios();
  }

  // Espaço do banner (px da página = dp do Android). Reservado ANTES de pedir o anúncio, com a altura fixa do banner,
  // para a tela não saltar; o CSS (classe com-banner) sobe o conteúdo e a barra de abas por essa altura.
  function reservarEspacoBanner(altura) {
    const h = Math.max(0, Math.min(200, Math.round(Number(altura) || 0)));
    const raiz = document.documentElement;
    raiz.style.setProperty("--altura-anuncio", h + "px");
    raiz.classList.toggle("com-banner", h > 0);
  }
  const liberarEspacoBanner = () => reservarEspacoBanner(0);
  function ouvirTamanhoBanner(ad) {
    if (admob.ouvindo || typeof ad.addListener !== "function") return;
    admob.ouvindo = true;
    try {
      // se o banner vier com outra altura, acerta a reserva (com o banner fixo, é a mesma)
      ad.addListener("bannerAdSizeChanged", (info) => { const h = info && Number(info.height); if (admob.visivel && h > 0) reservarEspacoBanner(h); });
      ad.addListener("bannerAdFailedToLoad", () => { if (admob.visivel) { admob.falhou = true; admob.visivel = false; liberarEspacoBanner(); } });
    } catch (e) { /* sem eventos: fica a reserva da altura fixa */ }
  }

  async function aplicarAdmob(mostrar, cfg) {
    const ad = window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins.AdMob : null;
    if (!ad || typeof ad.showBanner !== "function" || admob.ocupado || (mostrar && admob.falhou) || mostrar === admob.visivel) return;
    admob.ocupado = true;
    try {
      if (mostrar) {
        reservarEspacoBanner(ALTURA_BANNER);                         // reserva junto com a abertura da tela, antes de esperar
        admob.visivel = true;
        if (!admob.consentido && !(await consentimentoAdmob(ad))) throw new Error("sem_consentimento");
        if (!admob.iniciado && typeof ad.initialize === "function") { await ad.initialize({ initializeForTesting: cfg.teste }); admob.iniciado = true; }
        if (admobDesejado(cfg)) {                                    // plano, tela e espaço podem ter mudado enquanto iniciava
          ouvirTamanhoBanner(ad);
          await ad.showBanner({ adId: cfg.banner, adSize: "BANNER", position: "BOTTOM_CENTER", margin: 0, isTesting: cfg.teste });
        } else { admob.visivel = false; liberarEspacoBanner(); }
      } else {
        admob.visivel = false;
        liberarEspacoBanner();
        if (typeof ad.removeBanner === "function") await ad.removeBanner(); else if (typeof ad.hideBanner === "function") await ad.hideBanner();
      }
    } catch (e) {
      if (mostrar) { admob.falhou = true; admob.visivel = false; liberarEspacoBanner(); }   // sem anúncio nesta sessão (não fica tentando)
    } finally {
      admob.ocupado = false;
    }
    if (admob.visivel !== admobDesejado(cfg)) aplicarAnuncios();     // mudou de tela, de plano ou de espaço no meio
  }

  // "Privacidade dos anúncios" (Conta): só aparece quando o Google exige um acesso permanente às opções de consentimento
  function renderizarPrivacidadeAnuncios() {
    const b = $("btnPrivacidadeAnuncios");
    if (b) b.hidden = !(appNativo() && admob.opcoesPrivacidade);
  }
  async function abrirPrivacidadeAnuncios() {
    const ad = window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins.AdMob : null;
    if (!ad || typeof ad.showPrivacyOptionsForm !== "function") return;
    try {
      await ad.showPrivacyOptionsForm();
      if (typeof ad.requestConsentInfo === "function") lerConsentimento(await ad.requestConsentInfo());
    } catch (e) { return; }
    if (!admob.consentido && admob.visivel) {                        // retirou o consentimento: o banner sai na hora
      admob.falhou = true;
      admob.visivel = false;
      liberarEspacoBanner();
      try { if (typeof ad.removeBanner === "function") await ad.removeBanner(); } catch (e) { /* ignora */ }
    }
  }


  function renderizarAssinatura(logado, cfgOk, d) {
    const bloco = $("blocoAssinar");
    if (!bloco) return;
    const nativo = appNativo(), pago = d.plano === "premium" && (d.origem === "assinatura" || d.origem === "tolerancia");
    const renova = pago && !d.cancelar_no_fim, atraso = emAtraso();
    const mostrar = (vendasLigadas() || atraso) && logado && cfgOk && !nativo && estado.fonte === "servidor" && d.origem !== "vitalicio" && !(renova && d.ciclo === "anual");
    bloco.hidden = !mostrar;
    $("btnAssinarMensal").hidden = renova && !atraso;                // assinante mensal em dia só pode ir para o anual
    $("btnAssinarMensal").textContent = atraso ? "Pagar agora" : "Assinar mensal: R$ 12,90";
    $("btnAssinarAnual").hidden = !vendasLigadas();
    $("btnAssinarAnual").textContent = renova && d.ciclo === "mensal" ? "Mudar para o anual: R$ 119,90" : "Assinar anual: R$ 119,90";
    $("btnAssinarMensal").disabled = $("btnAssinarAnual").disabled = $("btnContinuarPagamento").disabled = ocupado;
    const indisp = $("assinarIndisponivel");
    indisp.hidden = mostrar || d.origem === "vitalicio" || (renova && d.ciclo === "anual");
    indisp.textContent = nativo ? VENDA_NO_APP : !vendasLigadas() ? VENDAS_DESLIGADAS.mensagem
      : !logado ? "Entre na sua conta para assinar o PRO." : "Para assinar o PRO, é preciso estar com internet. Conecte e abra esta tela de novo.";
    const cancelar = $("btnCancelarAssinatura");
    cancelar.hidden = !(logado && renova && estado.fonte === "servidor" && canal !== "google_play");
    cancelar.disabled = ocupado;
    // Google Play (app Android com a ponte instalada)
    const ponte = ponteBilling(), blocoPlay = $("blocoAssinarPlay");
    const mostrarPlay = vendasLigadas() && Boolean(ponte) && logado && cfgOk && estado.fonte === "servidor" && d.origem !== "vitalicio" && !(renova && d.ciclo === "anual");
    blocoPlay.hidden = !mostrarPlay;
    $("btnPlayMensal").hidden = renova;
    $("btnPlayAnual").textContent = renova && d.ciclo === "mensal" ? "Mudar para o anual pela Google Play" : "Assinar anual pela Google Play";
    $("btnPlayMensal").disabled = $("btnPlayAnual").disabled = ocupado;
    if (mostrarPlay) indisp.hidden = true;
    $("linkGerenciarPlay").hidden = !(logado && canal === "google_play" && pago);
  }

  // Card na Garagem: escolher o veículo que fica ativo (durante os 7 dias, ou quando o escolhido foi excluído).
  function renderizarEscolha() {
    const bloco = $("formEscolhaVeiculo");
    if (!bloco) return;
    const r = regraVeiculos(), lista = typeof extras !== "undefined" ? extras.veiculos : [];
    const mostrar = Boolean(r && (r.estado === "escolher" || r.estado === "sem_ativo") && estado.fonte === "servidor" && lista.length > 1);
    bloco.hidden = !mostrar;
    if (!mostrar) return;
    $("textoEscolhaVeiculo").textContent = r.estado === "escolher"
      ? "Seu plano é o Free, que mantém um veículo ativo. Escolha qual continua ativo até " + dataBR(r.prazoAte) + "; se não escolher, fica o último que você usou. Os outros ficam arquivados, sem perder nenhum dado."
      : "O veículo ativo foi excluído. Escolha qual dos arquivados volta a ser o ativo, ou cadastre um novo.";
    const sel = $("escolhaVeiculoFree"), anterior = sel.value;
    sel.innerHTML = "";
    lista.forEach((v) => { const o = el("option", "", v.apelido + (v.placa ? " • " + v.placa : "")); o.value = v.id; sel.append(o); });
    sel.value = lista.some((v) => v.id === anterior) ? anterior : (typeof veiculoAtivo === "string" && veiculoAtivo ? veiculoAtivo : lista[0].id);
    $("btnEscolherVeiculo").disabled = ocupado;
  }

  /* ---------- 4. Eventos ---------- */

  async function aoAssinar(ciclo, dados) {
    const r = await assinar(ciclo, dados);
    if (r.ok) {
      cicloEscolhido = null; $("formDadosPagador").hidden = true;
      aviso("mensagemAssinatura", "Pagamento aberto no Asaas. Assim que ele for confirmado, o PRO aparece aqui.", false);
      abrirPagamento(r.url);
    } else if (r.resultado === "dados_necessarios") {
      cicloEscolhido = ciclo; $("formDadosPagador").hidden = false;
      aviso("mensagemAssinatura", r.mensagem, false);
      $("nomePagador").focus();
    } else aviso("mensagemAssinatura", r.mensagem, true);
  }

  async function aoComprarPlay(ciclo) {
    const r = await comprarPlay(ciclo);
    if (!r.cancelado) aviso("mensagemPlay", r.mensagem, !r.ok);
  }

  async function aoEnviarDadosPagador(ev) {
    ev.preventDefault();
    const nome = $("nomePagador").value.trim(), cpf = $("cpfPagador").value.replace(/\D/g, "");
    if (nome.length < 3) return aviso("mensagemAssinatura", "Digite seu nome completo.", true);
    if (cpf.length !== 11) return aviso("mensagemAssinatura", "Digite os 11 números do CPF.", true);
    $("cpfPagador").value = "";                                      // não fica no aparelho
    await aoAssinar(cicloEscolhido || "mensal", { nome, cpf });
  }

  async function aoCancelarAssinatura() {
    const d = estado.dados;
    const ate = d.valido_ate ? " O PRO continua até " + dataBR(d.valido_ate) + "." : "";
    if (!window.confirm("Cancelar a renovação do PRO?" + ate + " Não há reembolso automático.")) return;
    const r = await cancelarAssinatura();
    toast(r.mensagem, !r.ok);
  }

  // voltou do pagamento: consulta o servidor (o retorno da página do Asaas nunca libera nada sozinho)
  function aoVoltarParaOApp() {
    if (!esperandoPagamento()) return;
    if (Date.now() - ultimaVolta > 5000) { ultimaVolta = Date.now(); consultar(); acompanharPagamento(); }   // foco e visibilidade chegam juntos
  }

  /* A confirmação do Asaas pode chegar depois de a pessoa já ter voltado: com a tela aberta, o plano é conferido de novo sozinho, cada vez
     com mais intervalo, por uns 15 minutos (depois disso, só ao voltar para a página). A anotação fica nesta aba porque, com a nova aba
     bloqueada pelo navegador, a fatura abre no lugar do Movix e a página é recarregada na volta. */
  const CHAVE_CHECKOUT = "movix:checkout", CHECKOUT_VALIDADE_MS = 2 * 3600000, ESPERAS_PAGAMENTO_S = [4, 6, 10, 15, 20], MAX_CONFERENCIAS = 32;
  const resumoDoPlano = (d) => [d.origem, d.ciclo, d.valido_ate].join("|");
  function anotarCheckout() {
    checkoutAberto = Date.now(); planoAntes = resumoDoPlano(estado.dados);
    try { sessionStorage.setItem(CHAVE_CHECKOUT, JSON.stringify({ uid: uidAtual(), em: checkoutAberto, antes: planoAntes })); } catch (e) { /* vale só nesta página */ }
    acompanharPagamento();
  }
  function esquecerCheckout() {
    checkoutAberto = 0; clearTimeout(timerPagamento);
    try { sessionStorage.removeItem(CHAVE_CHECKOUT); } catch (e) { /* ignora */ }
  }
  function lembrarCheckout() {
    try {
      const c = JSON.parse(sessionStorage.getItem(CHAVE_CHECKOUT));
      if (c && c.uid === uidAtual() && typeof c.em === "number" && typeof c.antes === "string") { checkoutAberto = c.em; planoAntes = c.antes; acompanharPagamento(); }
    } catch (e) { /* nada anotado */ }
  }
  function esperandoPagamento() {
    if (!checkoutAberto || !uidAtual() || document.visibilityState === "hidden") return false;
    if (Date.now() - checkoutAberto <= CHECKOUT_VALIDADE_MS) return true;
    esquecerCheckout();
    return false;
  }
  function acompanharPagamento() { conferencias = 0; proximaConferencia(); }
  function proximaConferencia() {
    clearTimeout(timerPagamento);
    if (!esperandoPagamento() || conferencias >= MAX_CONFERENCIAS) return;
    timerPagamento = setTimeout(async () => {
      if (!esperandoPagamento()) return;                             // escondida: recomeça quando a pessoa voltar
      const r = await chamar("/rest/v1/rpc/meu_plano"), d = r.ok ? normalizar(Array.isArray(r.json) ? r.json[0] : r.json) : null;
      if (d && checkoutAberto && resumoDoPlano(d) !== planoAntes) await consultar();      // só busca o resto quando algo mudou
      proximaConferencia();
    }, (ESPERAS_PAGAMENTO_S[conferencias++] || 30) * 1000);
  }
  function avisarPagamentoConfirmado(d) {
    if (!checkoutAberto || d.origem !== "assinatura" || resumoDoPlano(d) === planoAntes) return;
    esquecerCheckout();
    aviso("mensagemAssinatura", "", false);
    toast("Pagamento confirmado! O PRO está liberado.");
  }

  async function aoEscolherVeiculo(ev) {
    ev.preventDefault();
    const r = await escolherVeiculo($("escolhaVeiculoFree").value);
    if (r.ok) toast(r.mensagem); else aviso("mensagemEscolhaVeiculo", r.mensagem, true);
    if (typeof atualizarExtras === "function") atualizarExtras();
  }

  async function aoIniciarTeste() {
    const r = await iniciarTeste();
    toast(r.mensagem, !r.ok);
  }

  function aoAlternarFundador() {
    const form = $("formFundador");
    form.hidden = !form.hidden;
    $("btnTenhoCodigo").setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) $("codigoFundador").focus();
  }

  async function aoResgatar(ev) {
    ev.preventDefault();
    const campo = $("codigoFundador"), valor = campo.value.trim();
    if (!valor) { aviso("mensagemFundador", "Digite o código de fundador.", true); return; }
    const r = await resgatarCodigo(valor);
    aviso("mensagemFundador", r.mensagem, !r.ok);
    if (r.ok || r.resultado === "ja_possui") { campo.value = ""; $("formFundador").hidden = true; $("btnTenhoCodigo").setAttribute("aria-expanded", "false"); }
  }

  function iniciarPlanos() {
    $("btnTestePremium").addEventListener("click", aoIniciarTeste);
    $("btnTenhoCodigo").addEventListener("click", aoAlternarFundador);
    $("formFundador").addEventListener("submit", aoResgatar);
    if ($("formEscolhaVeiculo")) $("formEscolhaVeiculo").addEventListener("submit", aoEscolherVeiculo);
    if ($("btnPrivacidadeAnuncios")) $("btnPrivacidadeAnuncios").addEventListener("click", abrirPrivacidadeAnuncios);
    vigiarTelaDosAnuncios();
    if ($("formExcluirConta")) {
      $("btnExcluirConta").addEventListener("click", aoAlternarExclusao);
      $("formExcluirConta").addEventListener("submit", aoConfirmarExclusao);
      $("btnExportarAntesExcluir").addEventListener("click", () => { if (typeof exportarBackup === "function") exportarBackup(); });
      $("btnCancelarExclusao").addEventListener("click", aoCancelarExclusao);
      $("btnSairExclusao").addEventListener("click", aoSairComExclusao);
    }
    if ($("blocoAssinar")) {
      $("btnAssinarMensal").addEventListener("click", () => aoAssinar("mensal"));
      $("btnAssinarAnual").addEventListener("click", () => aoAssinar("anual"));
      $("formDadosPagador").addEventListener("submit", aoEnviarDadosPagador);
      $("btnCancelarAssinatura").addEventListener("click", aoCancelarAssinatura);
      $("btnPlayMensal").addEventListener("click", () => aoComprarPlay("mensal"));
      $("btnPlayAnual").addEventListener("click", () => aoComprarPlay("anual"));
      document.addEventListener("visibilitychange", aoVoltarParaOApp);
      window.addEventListener("focus", aoVoltarParaOApp);
    }
    document.addEventListener("movix:auth", () => { restauracaoFeita = false; esquecerCheckout(); if (!uidAtual()) limparCache(); estado = estadoLocal(); renderizar(); consultar(); });
    window.addEventListener("online", () => { if (uidAtual()) consultar(); });
    window.addEventListener("hashchange", () => { if (/^#\/(planos|garagem)(\/|$)/.test(location.hash) && uidAtual() && Date.now() - ultimaConsulta > RECONSULTA_MS) consultar(); });
    estado = estadoLocal();
    renderizar();
    if (uidAtual()) { consultar(); lembrarCheckout(); }
  }

  const atual = () => ({ ...estado.dados, fonte: estado.fonte, verificadoEm: estado.verificadoEm, erro: estado.erro });

  /* ---------- Catálogo e limites (fonte única de verdade no app) ----------
     Free: até 1 veículo, 5 serviços, 10 clientes e 1 programa de fidelidade. Premium (assinatura, teste de 7 dias ou vitalício
     com prazo válido, confirmado pelo servidor ou pela cópia confirmada DESTA conta): ilimitado. Sem conta = Free.
     O limite só barra CRIAR. Nada é apagado: o que já existe (inclusive acima do limite, depois de um downgrade, de um backup
     ou da sincronização) continua para consultar, editar, exportar e excluir. Para o que vai ao servidor, quem garante é o
     banco (migration 014); aqui é a mesma regra, para avisar antes. */
  // Tabela única de função por plano: "premium" = só com PRO vigente. O que não está aqui nem em LIMITES_FREE é do Free, sem limite.
  // São cálculos feitos com dados do próprio aparelho: a trava é de tela. O que passa pelo servidor é barrado lá (migrações 005, 014 e 018).
  const RECURSOS = Object.freeze({ indicadores: "premium", produtos: "premium", comissoes: "premium", relatorios: "premium", planilha: "premium" });
  const liberado = (nome) => Object.prototype.hasOwnProperty.call(RECURSOS, nome) && (RECURSOS[nome] === "free" || premiumVigente());
  const LIMITES_FREE = Object.freeze({ veiculos: 1, servicos: 5, clientes: 10, fidelidade: 1 });
  const NOMES_LIMITE = Object.freeze({
    veiculos: ["veículo", "veículos"], servicos: ["serviço", "serviços"], clientes: ["cliente", "clientes"], fidelidade: ["programa de fidelidade", "programas de fidelidade"] });
  function premiumVigente() {
    const d = estado.dados;
    if (!uidAtual() || !d || d.plano !== "premium") return false;
    return d.origem === "vitalicio" || (typeof d.valido_ate === "string" && Date.parse(d.valido_ate) > Date.now());
  }
  // Limite do recurso no plano atual: número (Free) ou null (ilimitado). Recurso desconhecido = 0 (nada a criar).
  function limite(recurso) {
    if (!Object.prototype.hasOwnProperty.call(LIMITES_FREE, recurso)) return 0;
    return premiumVigente() ? null : LIMITES_FREE[recurso];
  }
  // Pode criar mais um? total = quantos já existem. Devolve { ok, limite, total, mensagem }.
  function podeCriar(recurso, total) {
    const max = limite(recurso), n = Number.isInteger(total) && total > 0 ? total : 0;
    if (max === null) return Object.freeze({ ok: true, limite: null, total: n, mensagem: "" });
    if (max === 0) return Object.freeze({ ok: false, limite: 0, total: n, mensagem: "Recurso desconhecido." });
    if (n < max) return Object.freeze({ ok: true, limite: max, total: n, mensagem: "" });
    const [um, varios] = NOMES_LIMITE[recurso];
    const semConfirmar = uidAtual() && estado.fonte === "padrao" ? " Se você já é PRO, conecte-se à internet para confirmar o plano." : "";
    return Object.freeze({ ok: false, limite: max, total: n,
      mensagem: "O plano Free permite até " + max + " " + (max === 1 ? um : varios) + ". Os que você já tem continuam disponíveis para consultar, editar e excluir. Para cadastrar mais, conheça o PRO." + semConfirmar });
  }

  // API para os próximos passos (anúncios, limite de veículos). SÓ para exibir: nunca é autorização.
  // regraVeiculos: só orienta a tela (o banco é quem barra). escolherVeiculo: grava a escolha pelo servidor.
  // assinar/cancelarAssinatura: só pedem ao servidor; o plano exibido vem sempre de nova consulta (meu_plano).
  window.MovixPlanos = Object.freeze({ atual, liberado, limite, podeCriar, limitesFree: () => ({ ...LIMITES_FREE }), premium: premiumVigente, atualizar: consultar, iniciarTeste, resgatarCodigo, regraVeiculos, escolherVeiculo, assinar, cancelarAssinatura, comprarPlay, canal: () => canal,
    excluirConta, cancelarExclusao, exclusao: () => exclusao, servicoExclusao: () => servicoExclusao,
    anuncios: () => ({ mostrar: !semAnuncios(), proprio: Boolean(document.querySelector("[data-anuncio] .anuncio-proprio")), adsense: Boolean(document.querySelector("[data-anuncio] ins.adsbygoogle")), admob: admob.visivel }) });

  iniciarPlanos();
})();
