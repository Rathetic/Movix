/* Movix – página de exclusão de conta (excluir-conta.html, gerada por tools/gerar-documentos-legais.js).
   É o link de exclusão exigido pela Google Play. Também vem com o app (www/), aberta pelo link da Política.
   1. Entra com e-mail e senha no Supabase Auth (chave publishable do config.js). A sessão fica só na memória.
   2. Confere se a exclusão automática existe no servidor (minha_exclusao_conta). 404 = não instalada: mostra o pedido
      por e-mail (que sempre funciona) e encerra a sessão aberta aqui. Nada de botão que falha nem confirmação falsa.
   3. Se já há exclusão pendente, mostra a data e "Desistir da exclusão" (cancelar_exclusao_conta).
   4. Senão, depois da confirmação, chama a Edge Function excluir-conta com a senha (a função confere de novo,
      cancela a renovação, agenda a exclusão em 30 dias e encerra todas as sessões). Se a função não estiver publicada
      (404), nada foi pedido: mostra o pedido por e-mail.
   Nada é gravado neste navegador (nem localStorage, nem cookie). A senha é apagada da memória ao terminar. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const BLOCOS = ["formEntrar", "formConfirmar", "blocoPendente", "blocoFeito", "blocoSemServico"];
  let sessao = null;     // { token, email } só na memória
  let senhaGuardada = "";

  function config() {
    const cfg = typeof MOVIX_CONFIG === "object" && MOVIX_CONFIG ? MOVIX_CONFIG : {};
    const url = String(cfg.supabaseUrl || "").trim().replace(/\/+$/, ""), chave = String(cfg.supabaseAnonKey || "").trim();
    if (!/^https:\/\//.test(url) || !chave || chave.startsWith("sb_secret_")) return null;
    return { url, chave };
  }
  function emailSuporte() {
    const l = typeof MOVIX_CONFIG === "object" && MOVIX_CONFIG && MOVIX_CONFIG.links ? MOVIX_CONFIG.links : {};
    const e = typeof l.suporteEmail === "string" ? l.suporteEmail.trim() : "";
    return /^[^\s@"<>?&]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(e) ? e : "";
  }
  const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  function mensagem(id, texto, erro) { const e = $(id); e.textContent = texto || ""; e.classList.toggle("erro-msg", Boolean(erro)); }
  function mostrar(qual) { BLOCOS.forEach((id) => { $(id).hidden = id !== qual; }); }

  async function pedir(cfg, caminho, { metodo = "POST", corpo, token } = {}) {
    const h = { apikey: cfg.chave, "Content-Type": "application/json" };
    if (token) h.Authorization = "Bearer " + token;
    let r;
    try { r = await fetch(cfg.url + caminho, { method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo) }); }
    catch (e) { return { status: 0, json: null }; }
    let json = null;
    try { json = await r.json(); } catch (e) { /* sem corpo */ }
    return { status: r.status, ok: r.ok, json };
  }

  // Teste contra robôs (o mesmo de auth.js): só com captchaChaveSite no config.js. Devolve o corpo com a resposta do teste, ou null se falhou
  async function comCaptcha(corpo) {
    const chave = typeof MOVIX_CONFIG === "object" && MOVIX_CONFIG ? String(MOVIX_CONFIG.captchaChaveSite || "").trim() : "";
    if (!chave) return corpo;
    const area = document.createElement("div");
    let id, prazo;
    try {
      if (!window.turnstile) await new Promise((ok, falhou) => {
        const s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        s.onload = ok; s.onerror = () => { s.remove(); falhou(new Error("captcha")); };
        document.head.appendChild(s);
      });
      $("mensagemEntrar").after(area);
      const token = await new Promise((ok, falhou) => {
        const erro = () => { falhou(new Error("captcha")); return true; };
        prazo = setTimeout(erro, 60000);
        id = window.turnstile.render(area, { sitekey: chave, language: "pt-br", size: "flexible", appearance: "interaction-only", callback: ok, "error-callback": erro, "timeout-callback": erro, "unsupported-callback": erro });
      });
      return { ...corpo, gotrue_meta_security: { captcha_token: token } };
    } catch (e) { return null; }
    finally {
      clearTimeout(prazo);
      try { if (id !== undefined) window.turnstile.remove(id); } catch (e) { /* já saiu */ }
      area.remove();
    }
  }

  // Encerra a sessão aberta por esta página (quando a pessoa desiste ou não há o que fazer aqui). Não espera resposta.
  function encerrarSessao() {
    const cfg = config(), token = sessao && sessao.token;
    if (cfg && token) pedir(cfg, "/auth/v1/logout", { token }).catch(() => {});
  }
  function limpar() { senhaGuardada = ""; sessao = null; $("senha").value = ""; $("confirma").checked = false; }

  // Pedido por e-mail: link com assunto e texto prontos (o e-mail da conta entra só se foi digitado aqui).
  function mostrarPedidoPorEmail(texto, emailConta) {
    const suporte = emailSuporte(), link = $("linkSemServico");
    $("textoSemServico").textContent = texto;
    link.hidden = !suporte;
    if (suporte) {
      link.href = "mailto:" + suporte + "?subject=" + encodeURIComponent("Pedido de exclusão de conta") + "&body=" +
        encodeURIComponent("Quero excluir a minha conta do MOVIX e os dados dela guardados no servidor.\n\nE-mail da conta: " +
        (emailConta || "(o e-mail com que você entra no MOVIX)") + "\n\nEstou enviando esta mensagem a partir do e-mail da conta.");
    }
    mostrar("blocoSemServico");
  }
  const SEM_SERVICO = "A exclusão automática ainda não está disponível. Nada foi alterado na sua conta. Peça a exclusão por e-mail, a partir do e-mail da conta: o pedido é atendido em até 30 dias e você recebe a confirmação por e-mail.";

  // O servidor recusou a entrada: só fala em senha errada quando foi isso
  function motivoDaRecusa(r) {
    const codigo = String((r.json && (r.json.error_code || r.json.code)) || ""), texto = String((r.json && (r.json.msg || r.json.error_description)) || "");
    if (r.status === 429) return "Muitas tentativas. Aguarde um pouco e tente de novo.";
    if (codigo === "email_not_confirmed" || /email not confirmed/i.test(texto)) return "Confirme seu e-mail antes de entrar (veja a caixa de entrada e o spam).";
    if (codigo === "captcha_failed") return "Não foi possível confirmar que você não é um robô. Confira a internet e tente de novo.";
    if (r.ok || r.status >= 500) return "Não foi possível entrar agora. Nada foi alterado na sua conta. Tente de novo em alguns minutos.";
    return "E-mail ou senha incorretos.";
  }

  async function aoEntrar(ev) {
    ev.preventDefault();
    const cfg = config(), email = $("email").value.trim(), senha = $("senha").value;
    if (!cfg) return;
    if (!email || !senha) { mensagem("mensagemEntrar", "Digite o e-mail e a senha da conta.", true); return; }
    $("btnEntrar").disabled = true;
    try {
      const corpo = await comCaptcha({ email, password: senha });
      if (!corpo) { mensagem("mensagemEntrar", "Não foi possível confirmar que você não é um robô. Confira a internet e tente de novo.", true); return; }
      const r = await pedir(cfg, "/auth/v1/token?grant_type=password", { corpo });
      if (r.status === 0) { mensagem("mensagemEntrar", "Sem conexão. Tente de novo.", true); return; }
      if (!r.ok || !r.json || typeof r.json.access_token !== "string") { mensagem("mensagemEntrar", motivoDaRecusa(r), true); return; }
      sessao = { token: r.json.access_token, email };
      senhaGuardada = senha;
      $("senha").value = "";
      mensagem("mensagemEntrar", "");
      const p = await pedir(cfg, "/rest/v1/rpc/minha_exclusao_conta", { corpo: {}, token: sessao.token });
      if (p.status === 404) {                     // exclusão automática não instalada no servidor
        encerrarSessao(); limpar();
        mostrarPedidoPorEmail(SEM_SERVICO, email);
        return;
      }
      if (!p.ok) {                                 // não deu para conferir: não segue para a confirmação
        encerrarSessao(); limpar();
        mensagem("mensagemEntrar", "Não foi possível verificar a sua conta agora. Tente de novo em instantes ou peça a exclusão por e-mail.", true);
        return;
      }
      const linha = Array.isArray(p.json) ? p.json[0] : null;
      if (linha && linha.apagar_em) {
        senhaGuardada = "";
        $("textoPendente").textContent = "A exclusão desta conta já está agendada. Os dados serão apagados do servidor em " + dataCurta(linha.apagar_em) + ".";
        mostrar("blocoPendente");
      } else {
        $("contaConfirmar").textContent = "Conta: " + email;
        mostrar("formConfirmar");
      }
    } finally { $("btnEntrar").disabled = false; }
  }

  async function aoExcluir(ev) {
    ev.preventDefault();
    const cfg = config();
    if (!cfg || !sessao) { limpar(); mostrar("formEntrar"); return; }
    if (!$("confirma").checked) { mensagem("mensagemConfirmar", "Marque a confirmação para continuar.", true); return; }
    $("btnExcluir").disabled = true;
    try {
      const r = await pedir(cfg, "/functions/v1/excluir-conta", { corpo: { senha: senhaGuardada, origem: "web" }, token: sessao.token });
      if (r.status === 404) {                      // função não publicada: nada foi pedido
        const email = sessao.email;
        encerrarSessao(); limpar();
        mostrarPedidoPorEmail(SEM_SERVICO, email);
        return;
      }
      const texto = r.json && typeof r.json.mensagem === "string" ? r.json.mensagem : "Não foi possível concluir agora. Nada foi alterado: tente de novo.";
      if (r.status !== 200) { mensagem("mensagemConfirmar", texto, true); return; }
      limpar();                                     // o servidor já encerrou todas as sessões
      $("blocoFeito").textContent = texto;
      mostrar("blocoFeito");
    } finally { $("btnExcluir").disabled = false; }
  }

  async function aoDesistir() {
    const cfg = config();
    if (!cfg || !sessao) { limpar(); mostrar("formEntrar"); return; }
    $("btnDesistir").disabled = true;
    try {
      const r = await pedir(cfg, "/rest/v1/rpc/cancelar_exclusao_conta", { corpo: {}, token: sessao.token });
      if (r.ok && r.json === true) {
        encerrarSessao(); limpar();
        $("blocoFeito").textContent = "Exclusão cancelada. Sua conta continua ativa. Se você tinha assinatura, a renovação continua cancelada: assine de novo pelo app quando quiser.";
        mostrar("blocoFeito");
      } else mensagem("mensagemPendente", "Não foi possível cancelar a exclusão. Ela pode já ter sido concluída.", true);
    } finally { $("btnDesistir").disabled = false; }
  }

  function iniciar() {
    if (!config()) { mostrarPedidoPorEmail("O pedido por esta página não está disponível agora. Peça a exclusão por e-mail, a partir do e-mail da conta.", ""); return; }
    $("formEntrar").addEventListener("submit", aoEntrar);
    $("formConfirmar").addEventListener("submit", aoExcluir);
    $("btnVoltar").addEventListener("click", () => { encerrarSessao(); limpar(); mostrar("formEntrar"); });
    $("btnDesistir").addEventListener("click", aoDesistir);
    window.addEventListener("pagehide", limpar);
  }
  iniciar();   // carregado com defer: o formulário já existe
})();
