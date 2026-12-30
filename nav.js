/* =====================================================
   Movix – Navegação por páginas (etapa 2)
   O que este arquivo faz:
     1. Roteamento por hash: #/inicio, #/jornada, #/frete, #/servicos, #/financeiro ...
        Cada seção do index.html tem data-pagina="rota"; aqui só se mostra a página escolhida.
        Áreas dentro de uma página (sub-rotas, 04/12/2026): #/garagem/combustivel, #/garagem/manutencao, #/garagem/historico.
        Cada área tem data-area="rota/area" e cada aba data-aba-area="rota/area"; #/garagem abre a área padrão (Visão geral).
        Funciona no GitHub Pages (não precisa de servidor) e com Voltar/Avançar do navegador.
     2. Marca o item ativo (aria-current="page") no menu de cima, na barra inferior e no "Mais".
     3. Abre e fecha o painel "Mais" (o mesmo no celular, no tablet e no computador).
   O que este arquivo NÃO faz: não mexe em login, Lobby, sincronização, cálculos, banco
   nem LocalStorage. Só mostra/esconde seções que já existem.
   Depende apenas do HTML (não usa funções dos outros .js). Carregado por último, depois do lobby.js.
   ===================================================== */
(function () {
  "use strict";

  // Páginas que existem (rota -> nome). Cada rota precisa ter ao menos uma seção com data-pagina="rota".
  const ROTAS = {
    inicio: "Início",
    jornada: "Jornada",
    frete: "Frete",
    servicos: "Serviços",
    clientes: "Clientes",
    agenda: "Agenda",
    financeiro: "Financeiro",
    recebimentos: "Recebimentos",
    graficos: "Gráficos",
    garagem: "Garagem",
    cofrinho: "Cofrinho",
    assistente: "Assistente",
    ferramentas: "Ferramentas",
    recordes: "Recordes",
    planos: "Planos",
    conta: "Conta",
    backup: "Backup",
    ajuda: "Ajuda e suporte",
    sobre: "Sobre o Movix"
  };
  // Áreas dentro de uma página. A área padrão não aparece no endereço (#/garagem = Visão geral).
  // O Combustível era página própria: agora é a área "combustivel" da Garagem.
  const AREAS = {
    garagem: { padrao: "visao", nomes: { visao: "Visão geral", combustivel: "Combustível", manutencao: "Manutenção", historico: "Histórico" } }
  };
  // Rotas que deixaram de existir e para onde levam hoje (links e favoritos antigos continuam funcionando)
  const ROTAS_ANTIGAS = { combustivel: { rota: "garagem", area: "combustivel" } };
  const ROTA_PADRAO = "inicio";
  // Rotas que ficam dentro do botão "Mais" (para ele ficar destacado quando uma delas está aberta)
  const ROTAS_DO_MAIS = ["assistente", "ferramentas", "agenda", "clientes", "recebimentos", "graficos", "garagem", "cofrinho", "recordes", "planos", "conta", "backup", "ajuda", "sobre"];
  // Endereços antigos (#sec-...) continuam funcionando: levam para a página que hoje contém a seção
  const ENDERECOS_ANTIGOS = {
    "sec-resumo": "inicio", "sec-alertas": "inicio", "sec-hoje": "inicio",
    "sec-graficos": "graficos", "sec-combustivel": "garagem/combustivel", "sec-frete": "frete", "sec-servicos": "servicos", "sec-clientes": "clientes", "sec-agenda": "agenda", "sec-recebimentos": "recebimentos",
    "sec-manutencao": "garagem", "sec-jornada": "jornada", "sec-cofrinho": "cofrinho",
    "sec-recordes": "recordes", "sec-conta": "conta", "sec-backup": "backup",
    "sec-ajuda": "ajuda", "sec-sobre": "sobre"
  };

  const raiz = document.documentElement;
  // módulos do perfil profissional (MOVIX 2.0, etapa 2): o script.js põe estas classes no <html> quando o módulo está desligado
  const CLASSES_SEM_MODULO = { garagem: "sem-modulo-garagem", jornada: "sem-modulo-jornada", frete: "sem-modulo-frete", servicos: "sem-modulo-servicos", agenda: "sem-modulo-servicos", clientes: "sem-modulo-clientes", fidelidade: "sem-modulo-fidelidade" };
  const moduloDesligado = (rota) => Boolean(CLASSES_SEM_MODULO[rota]) && raiz.classList.contains(CLASSES_SEM_MODULO[rota]);
  let rotaAtual = null;
  let areaAtual = null;    // área aberta dentro da página (null = página sem áreas)
  let eraLobby = raiz.classList.contains("lobby-ativo");

  // na barra de baixo a Agenda só cabe para quem não usa Jornada nem Frete (style.css)
  const agendaNaBarra = () => ["jornada", "frete"].every(moduloDesligado);
  const emLobby = () => raiz.classList.contains("lobby-ativo");
  const porId = (id) => document.getElementById(id);

  /* ---------- 1. Endereço (hash) ---------- */

  // Área válida da página (ou a padrão); página sem áreas: null
  function areaDe(rota, area) {
    const a = AREAS[rota];
    if (!a) return null;
    return area && a.nomes[area] ? area : a.padrao;
  }
  // Texto do endereço: a área padrão não aparece (#/garagem), as outras sim (#/garagem/combustivel)
  function enderecoDe(rota, area) {
    const a = AREAS[rota];
    return "#/" + rota + (a && area && area !== a.padrao ? "/" + area : "");
  }

  // Lê o hash e diz o que ele significa: rota válida, endereço antigo, link de e-mail ou nada.
  // "antigo" = leva a uma página válida, mas o endereço precisa ser reescrito (sem criar entrada no histórico).
  function lerEndereco() {
    const h = location.hash;
    if (/access_token|error_description/.test(h)) return { tipo: "email" };   // link de confirmação/recuperação: não mexer!
    const m = /^#\/([a-z]+)(?:\/([a-z]+))?\/?$/.exec(h);
    if (m && ROTAS[m[1]]) {
      const area = areaDe(m[1], m[2]);
      const exato = enderecoDe(m[1], area) === h.replace(/\/$/, "");   // área inválida, padrão escrita ou sub-rota em página sem áreas
      return { tipo: exato ? "rota" : "antigo", rota: m[1], area };
    }
    if (m && !m[2] && ROTAS_ANTIGAS[m[1]]) return { tipo: "antigo", rota: ROTAS_ANTIGAS[m[1]].rota, area: ROTAS_ANTIGAS[m[1]].area };
    const a = /^#(sec-[a-z-]+)$/.exec(h);
    if (a && ENDERECOS_ANTIGOS[a[1]]) {
      const [rota, area] = ENDERECOS_ANTIGOS[a[1]].split("/");
      return { tipo: "antigo", rota, area: areaDe(rota, area) };
    }
    return { tipo: "nenhum" };
  }

  // Troca o endereço SEM criar nova entrada no histórico (preserva o state usado pelo Lobby)
  function gravarEndereco(rota, area) {
    try { history.replaceState(history.state, "", enderecoDe(rota, areaDe(rota, area))); } catch (erro) { /* ignora */ }
  }

  /* ---------- 2. Mostrar a página ---------- */

  function mostrarRota(rota, area) {
    area = areaDe(rota, area);
    const mudou = rota !== rotaAtual;
    const mudouArea = !mudou && area !== areaAtual;
    rotaAtual = rota;
    areaAtual = area;
    document.querySelectorAll("[data-pagina]").forEach((el) => el.classList.toggle("pagina-ativa", el.dataset.pagina === rota));
    document.querySelectorAll("body [data-rota]").forEach((el) => {
      if (el.dataset.rota === rota) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
    });
    // áreas da página (ex.: Garagem): mostra só a escolhida e marca a aba dela
    const chave = area ? rota + "/" + area : "";
    document.querySelectorAll("[data-area]").forEach((el) => el.classList.toggle("area-ativa", el.dataset.area === chave));
    document.querySelectorAll("[data-aba-area]").forEach((el) => {
      const ativa = el.dataset.abaArea === chave;
      el.classList.toggle("ativa", ativa);
      if (ativa) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
    });
    botoesMais().forEach((b) => b.classList.toggle("tem-ativo", ROTAS_DO_MAIS.indexOf(rota) !== -1 && !(rota === "agenda" && agendaNaBarra())));
    raiz.dataset.rota = rota;
    if (ATALHOS_DA_PAGINA[rota]) conferirAtalhos();
    if (area) raiz.dataset.area = area; else delete raiz.dataset.area;
    const nomeArea = area && area !== AREAS[rota].padrao ? AREAS[rota].nomes[area] + " – " : "";
    document.title = nomeArea + ROTAS[rota] + " – Movix";
    fecharMais(false);
    if (mudou) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    else if (mudouArea) {   // trocou só de aba: mantém as abas à vista em vez de voltar ao topo da página
      const abas = document.querySelector('[data-aba-area^="' + rota + '/"]');
      if (abas && abas.parentElement.getBoundingClientRect().top < 90) abas.parentElement.scrollIntoView({ block: "start", behavior: "instant" });
    }
    // O gráfico mede a largura da tela ao desenhar; escondido ele mede 0. Ao abrir a página, pede para redesenhar.
    if (rota === "graficos") requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }

  // Segue o endereço atual. "corrigir" = escrever a rota certa no endereço quando ele estiver vazio/antigo/inválido
  function seguirEndereco(corrigir) {
    const e = lerEndereco();
    if (e.tipo === "email") { mostrarRota(rotaAtual || "conta"); return; }   // o auth.js limpa o hash sozinho
    let rota = e.tipo === "nenhum" ? ROTA_PADRAO : e.rota;
    // módulo desligado no perfil profissional (classe sem-modulo-ROTA no <html>, posta pelo script.js): a página não abre
    if (moduloDesligado(rota)) { rota = ROTA_PADRAO; e.tipo = "antigo"; e.area = null; }
    mostrarRota(rota, e.area);
    if (corrigir && e.tipo !== "rota" && !emLobby()) gravarEndereco(rota, e.area);
  }

  /* ---------- 3. Painel "Mais" ---------- */

  // Um botão por layout (barra de baixo no celular, menu de cima nas telas maiores): só um deles aparece por vez
  function botoesMais() { return ["btnMais", "btnMaisTopo"].map(porId).filter(Boolean); }
  const visivel = (el) => el.getClientRects().length > 0;
  const linksDoMais = () => Array.from(porId("menuMais").querySelectorAll("a")).filter(visivel);   // sem os módulos desligados nem os que já estão no menu

  /* Busca do "Mais": as telas do próprio painel e atalhos para o que fica no meio delas. [nome, palavras, endereço, bloco] */
  const FUNCOES = [
    ["Registrar ganho ou despesa", "lancar entrada saida gasto receita", "#/financeiro", "formMovimentacao"],
    ["Metas", "objetivo semanal mensal", "#/financeiro", "blocoMetas"],
    ["Contas que se repetem", "aluguel internet parcela financiamento boleto fixa", "#/financeiro", "cardContas"],
    ["Histórico de movimentações", "extrato procurar buscar excluir", "#/financeiro", "filtrosHistorico"],
    ["Resumo do Financeiro", "relatorio lucro sobra semana mes", "#/financeiro", "relatorio"],
    ["Enviar resumo", "whatsapp mandar compartilhar contador", "#/financeiro", "recEnviarResumo"],
    ["Desempenho", "media comparar melhor dia ontem", "#/inicio", "recDesempenho"],
    ["Registrar atendimento", "servico cliente recibo pix cartao taxa dinheiro", "#/servicos", "formAtendimento"],
    ["Meus serviços e preços", "catalogo tabela reajuste valor", "#/servicos", "listaServicos"],
    ["Produtos e estoque", "produto venda vender compra perda material", "#/servicos", "cardProdutos"],
    ["Comissões", "comissao profissional funcionario equipe", "#/servicos", "cardComissoes"],
    ["Marcar horário", "agenda agendar lembrete", "#/agenda", "formAgenda"],
    ["Horários livres", "agenda vaga disponivel", "#/agenda", "textoLivres"],
    ["Atendimentos a receber", "fiado pendente cobrar divida", "#/recebimentos", "totalAtendAReceber"],
    ["Fidelidade", "selo brinde cartao", "#/clientes", "recFidelidade"],
    ["Combustível", "abastecer abastecimento gasolina alcool etanol posto litro", "#/garagem/combustivel"],
    ["Manutenção", "oleo revisao oficina pneu lembrete", "#/garagem/manutencao"],
    ["Outras despesas do veículo", "pedagio multa ipva documento licenciamento aluguel financiamento", "#/garagem", "formDespesaVeiculo"],
    ["Atualizar o km do veículo", "hodometro quilometragem", "#/garagem", "formHodometro"],
    ["Álcool ou gasolina?", "etanol flex compensa", "#/garagem/combustivel", "recFlex"],
    ["Turno e jornada", "entrega corrida iniciar encerrar horas pausa pausar gps", "#/jornada"],
    ["Calcular frete", "distancia km orcamento viagem", "#/frete"],
    ["Excluir a conta", "apagar encerrar", "#/conta", "blocoExcluirConta"]
  ];
  const SO_SE_APARECE = ["cardProdutos", "cardComissoes", "blocoExcluirConta"];   // do PRO ou de quem entrou na conta: escondido, não há para onde levar
  const estaEscondido = (id) => { const b = porId(id); return !b || Boolean(b.closest("[hidden]")); };
  const SINONIMOS = { assistente: "pergunta duvida ia", ferramentas: "orcamento calculadora conta oficio", clientes: "contato telefone", recebimentos: "fonte pagamento repasse", graficos: "relatorio evolucao", garagem: "carro moto veiculo km placa consumo", cofrinho: "guardar poupar economia objetivo", recordes: "melhor dia", planos: "pro assinatura assinar cancelar", conta: "login senha sair sincronizar perfil profissao entrar modulos", backup: "exportar importar planilha excel copia restaurar", ajuda: "suporte duvida como instalar", sobre: "versao politica privacidade termos" };
  const simples = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function procurarFuncao() {
    const palavras = simples(porId("buscaMais").value).split(/\s+/).filter(Boolean), caixa = porId("achadosMais"), grade = porId("menuMais").querySelector(".mais-grade");
    grade.hidden = palavras.length > 0; caixa.hidden = !palavras.length; caixa.replaceChildren();
    if (!palavras.length) return;
    const telas = Array.from(grade.querySelectorAll("a[data-rota]")).filter((a) => !a.hidden && !moduloDesligado(a.dataset.rota)).map((a) => [a.textContent.trim(), SINONIMOS[a.dataset.rota] || "", a.getAttribute("href")]);
    const achadas = telas.concat(FUNCOES.filter((f) => !moduloDesligado(f[2].slice(2).split("/")[0]) && !(f[3] === "recFidelidade" && moduloDesligado("fidelidade")) && !(SO_SE_APARECE.includes(f[3]) && estaEscondido(f[3]))))
      .filter((f) => { const alvo = simples(f[0] + " " + f[1]).split(/\s+/); return palavras.every((p) => alvo.some((x) => x.startsWith(p))); });
    const peloNome = (f) => (simples(f[0]).startsWith(palavras.join(" ")) ? 0 : 1);
    achadas.sort((a, b) => peloNome(a) - peloNome(b)).slice(0, 8).forEach(([nome, , href, bloco]) => {
      const a = document.createElement("a");
      a.href = href; a.textContent = nome;
      a.addEventListener("click", () => { fecharMais(false); if (bloco) setTimeout(() => irAoBloco(bloco), 80); });
      caixa.append(a);
    });
    if (!achadas.length) { const p = document.createElement("p"); p.className = "dica"; p.textContent = "Nada com esse nome. Tente outra palavra."; caixa.append(p); }
  }
  function irAoBloco(id) {
    const alvo = porId(id);
    if (!alvo) return;
    for (let d = alvo.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    (alvo.getClientRects().length ? alvo : alvo.parentElement).scrollIntoView({ block: "start" });
  }

  /* Atalhos dentro das páginas compridas: [texto, bloco]. Só aparecem os blocos que a pessoa tem na tela. */
  const ATALHOS_DA_PAGINA = {
    financeiro: [["Registrar", "formMovimentacao"], ["Metas", "blocoMetas"], ["Contas", "cardContas"], ["Histórico", "listaHistorico"]],
    servicos: [["Atendimentos", "listaAtendimentos"], ["Meus serviços", "listaServicos"], ["Resumo", "resumoServicos"], ["Produtos", "cardProdutos"], ["Comissões", "cardComissoes"]]
  };
  function montarAtalhos() {
    Object.keys(ATALHOS_DA_PAGINA).forEach((rota) => {
      const cabeca = document.querySelector('[data-pagina="' + rota + '"] > .jor-cabecalho');
      if (!cabeca) return;
      const caixa = document.createElement("div");
      caixa.className = "ajuda-indice ir-para";
      caixa.setAttribute("role", "group"); caixa.setAttribute("aria-label", "Ir para uma parte desta tela");
      ATALHOS_DA_PAGINA[rota].forEach(([texto, bloco]) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "btn-alternar"; b.textContent = texto; b.dataset.irBloco = bloco;
        b.addEventListener("click", () => { const alvo = porId(bloco); (alvo.closest(".jor-card") || alvo).scrollIntoView({ block: "start" }); });
        caixa.append(b);
      });
      cabeca.after(caixa);
    });
  }
  function conferirAtalhos() {
    document.querySelectorAll("[data-ir-bloco]").forEach((b) => { const alvo = porId(b.dataset.irBloco); b.hidden = !alvo || Boolean(alvo.closest("[hidden]")); });
  }

  function maisAberto() { const p = porId("menuMais"); return Boolean(p) && !p.hidden; }

  function abrirMais() {
    const painel = porId("menuMais");
    if (!painel) return;
    porId("buscaMais").value = ""; procurarFuncao();
    painel.hidden = false;
    porId("maisFundo").hidden = false;
    botoesMais().forEach((b) => b.setAttribute("aria-expanded", "true"));
    const primeiro = linksDoMais()[0];
    if (primeiro) primeiro.focus();
  }

  function fecharMais(devolverFoco) {
    const painel = porId("menuMais");
    if (!painel || painel.hidden) return;
    painel.hidden = true;
    porId("maisFundo").hidden = true;
    botoesMais().forEach((b) => b.setAttribute("aria-expanded", "false"));
    const botao = botoesMais().find(visivel);
    if (devolverFoco && botao) botao.focus();
  }

  // Mantém o Tab dentro do painel enquanto ele está aberto
  function prenderFoco(ev) {
    const itens = [porId("buscaMais")].concat(linksDoMais());
    const primeiro = itens[0], ultimo = itens[itens.length - 1];
    if (ev.shiftKey && document.activeElement === primeiro) { ev.preventDefault(); ultimo.focus(); }
    else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primeiro.focus(); }
  }

  /* ---------- 4. Ligações ---------- */

  function iniciarNavegacao() {
    // Clique em qualquer link de rota: fecha o "Mais"; se já está nessa página (na área padrão), só volta ao topo.
    // Numa área da página (ex.: Garagem › Combustível), o link do menu leva de volta à área padrão (Visão geral).
    document.addEventListener("click", (ev) => {
      const link = ev.target.closest && ev.target.closest("a[data-rota]");
      if (link) {
        fecharMais(false);
        const naPadrao = !AREAS[rotaAtual] || areaAtual === AREAS[rotaAtual].padrao;
        if (link.dataset.rota === rotaAtual && naPadrao) { ev.preventDefault(); window.scrollTo({ top: 0, left: 0, behavior: "smooth" }); }
        return;
      }
      if (ev.target.closest && ev.target.closest("#btnMais, #btnMaisTopo")) { maisAberto() ? fecharMais(true) : abrirMais(); return; }
      if (ev.target === porId("maisFundo")) fecharMais(true);
    });

    // "Preencher no formulário" (resumo do turno) rola até o formulário da Jornada: garante que a página Jornada esteja aberta
    document.addEventListener("click", (ev) => {
      if (ev.target.closest && ev.target.closest("#btnResumoFormulario") && rotaAtual !== "jornada") {
        mostrarRota("jornada");
        try { history.pushState(history.state, "", "#/jornada"); } catch (erro) { /* ignora */ }
      }
    }, true);

    document.addEventListener("keydown", (ev) => {
      if (!maisAberto()) return;
      if (ev.key === "Escape") { ev.preventDefault(); fecharMais(true); }
      else if (ev.key === "Tab") prenderFoco(ev);
    });

    porId("buscaMais").addEventListener("input", procurarFuncao);
    porId("buscaMais").addEventListener("keydown", (ev) => { const a = porId("achadosMais").querySelector("a"); if (ev.key === "Enter" && a) { ev.preventDefault(); a.click(); } });

    // Voltar / Avançar do navegador e links com #/rota
    window.addEventListener("hashchange", () => seguirEndereco(true));
    // perfil profissional mudou (módulos ligados/desligados): se a página aberta foi desligada, volta ao Início
    document.addEventListener("movix:modulos", () => { if (rotaAtual && moduloDesligado(rotaAtual)) seguirEndereco(true); });

    // Girar o celular / redimensionar: o painel "Mais" muda de lugar entre os layouts, então fecha
    window.matchMedia("(max-width: 700px)").addEventListener("change", () => fecharMais(false));

    // Celular com o teclado na tela: a barra inferior fixa subiria junto e cobriria o formulário (caixas e botões
    // logo abaixo do campo). Enquanto um campo de texto tem o foco, ela sai; volta quando o foco sai dos campos.
    const CAMPO_TEXTO = "textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=date]):not([type=time]):not([type=range]):not([type=file])";
    const digitando = () => { const a = document.activeElement; return Boolean(a && a.matches && a.matches(CAMPO_TEXTO)); };
    // Some na hora, mas só volta depois do toque terminar: se voltasse no meio dele (o botão tocado também recebe o foco),
    // a barra cobriria o botão, o clique cairia nela e o toque se perderia.
    let voltaDaBarra = 0;
    const atualizarTeclado = () => {
      clearTimeout(voltaDaBarra);
      if (digitando()) raiz.classList.add("teclado-aberto");
      else voltaDaBarra = setTimeout(() => { if (!digitando()) raiz.classList.remove("teclado-aberto"); }, 300);
    };
    document.addEventListener("focusin", atualizarTeclado);
    document.addEventListener("focusout", () => setTimeout(atualizarTeclado, 0));   // de um campo para outro: sem piscar

    // Saiu do Lobby/login e entrou no app (login, criar conta, "Usar sem conta"): começa no Início
    new MutationObserver(() => {
      const agora = emLobby();
      if (eraLobby && !agora) { mostrarRota(ROTA_PADRAO); gravarEndereco(ROTA_PADRAO); }
      eraLobby = agora;
    }).observe(raiz, { attributes: true, attributeFilter: ["class"] });

    // Primeira página. Se abriu por link de e-mail (confirmação/recuperação), o app mostra a página Conta.
    montarAtalhos();
    // o PRO pode chegar depois da tela aberta: o atalho acompanha o cartão
    ["cardProdutos", "cardComissoes"].map(porId).filter(Boolean).forEach((c) => new MutationObserver(conferirAtalhos).observe(c, { attributes: true, attributeFilter: ["hidden"] }));
    raiz.classList.add("nav-pronta");
    if (window.__movixLinkEmail) {
      mostrarRota("conta");
      if (!emLobby() && !/access_token|error_description/.test(location.hash)) gravarEndereco("conta");
    } else {
      seguirEndereco(true);
    }
  }

  iniciarNavegacao();
})();
