/* =====================================================
   Movix – Autenticação (Fase 3.2)
   Fala direto com a API de autenticação do Supabase usando fetch:
   nenhuma biblioteca externa. Depende do config.js e do script.js
   (usa $, el, toast e linhaInfo definidos lá).
   Os DADOS do app continuam no LocalStorage; a sincronização é a etapa 3.4.
   Organização: 1 Configuração • 2 Chamadas à API • 3 Sessão • 4 Ações
                • 5 Links de e-mail • 5b Entrar com o Google • 6 Declaração de idade • 7 Tela • 8 Inicialização
   ===================================================== */

const SESSAO_CHAVE = "movix:sessao";   // não é incluída nos backups
const MARGEM_RENOVACAO = 60;           // renova o token 60 s antes de vencer
const TEMPO_LIMITE_MS = 15000;         // requisição de autenticação inteira, inclusive o corpo (respostas de poucos KB)
// Espera após cada falha temporária seguida da renovação. Enquanto ela dura, nenhum pedido chega ao servidor. Esgotada a lista,
// o app para de insistir sozinho; sync, retomada, reconexão e quem precisar do token ainda renovam, a no máximo 1 vez por 60 s.
const ESPERAS_RENOVACAO_MS = [2000, 5000, 15000, 30000, 60000];
const RETRY_AFTER_MAX_MS = 3600000;    // um Retry-After exagerado não bloqueia a renovação por mais de 1 h
const SENHA_MIN = 8;
// Senha forte: comprimento mínimo + ao menos uma letra e um número. Vale só para criar conta e definir nova senha; o login de quem já tem conta não é revalidado.
const senhaForte = (s) => typeof s === "string" && s.length >= SENHA_MIN && /[A-Za-z]/.test(s) && /\d/.test(s);
const REENVIO_ESPERA_MS = 60000;       // entre dois e-mails de confirmação (o servidor também limita)
const IDADE_CHAVE = "movix:idade";     // { maior18: true, em }: só neste aparelho; não vai ao servidor nem aos backups

let sessao = null;          // { access_token, refresh_token, expires_at, user: { id, email, nome } }
let modoAuth = "entrar";    // "entrar" | "criar"
let tokenRecuperacao = null; // { tokens, user } enquanto o usuário define a nova senha
let timerRenovacao = null;
let versaoSessao = 0; // invalida respostas de renovação pertencentes a sessões anteriores
let renovacaoPendente = null; // uma única renovação por identidade de sessão
let falhasRenovacao = 0;       // falhas temporárias seguidas (posição em ESPERAS_RENOVACAO_MS)
let esperaRenovacao = "";      // "" = pode renovar; "rede" ou "servidor" = aguardando após uma falha
let retomadaUsada = false;     // uma retomada já encurtou a espera; volta a valer com sucesso, reconexão ou outra sessão
let conectado = true;
let reenvioLiberadoEm = 0, timerReenvio = null;

const agoraSeg = () => Math.floor(Date.now() / 1000);
const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/* Senha errada muitas vezes seguidas: este aparelho espera antes de tentar de novo (30 s, 1, 2, 4 e no máximo 5 min). Vale para entrar e para
   excluir a conta, e continua depois de recarregar. É um freio a mais: o limite que protege a conta de outros aparelhos é o do servidor.
   Guarda só a quantidade e o horário, nunca o e-mail ou a senha. */
const TENTATIVAS_CHAVE = "movix:tentativas", TENTATIVAS_LIVRES = 5, TENTATIVAS_ESPERA_MS = 30000, TENTATIVAS_ESPERA_MAX_MS = 300000;
function lerTentativas() {
  try { const t = JSON.parse(localStorage.getItem(TENTATIVAS_CHAVE)); if (t && Number.isInteger(t.n) && t.n > 0 && Number.isFinite(t.em)) return t; } catch (erro) { /* ilegível: recomeça */ }
  return { n: 0, em: 0 };
}
function esperaDeTentativas() {              // milissegundos que ainda faltam; 0 = pode tentar
  const { n, em } = lerTentativas();
  if (n < TENTATIVAS_LIVRES) return 0;
  const espera = Math.min(TENTATIVAS_ESPERA_MS * 2 ** Math.min(n - TENTATIVAS_LIVRES, 10), TENTATIVAS_ESPERA_MAX_MS), passou = Date.now() - em;
  return passou < 0 ? 0 : Math.max(0, espera - passou);       // relógio do aparelho voltou no tempo: não prende ninguém
}
function senhaErrada() { try { localStorage.setItem(TENTATIVAS_CHAVE, JSON.stringify({ n: lerTentativas().n + 1, em: Date.now() })); } catch (erro) { /* sem espaço */ } }
function senhaCerta() { try { localStorage.removeItem(TENTATIVAS_CHAVE); } catch (erro) { /* ignora */ } }
function avisoDeTentativas() {               // "" = pode tentar
  const s = Math.ceil(esperaDeTentativas() / 1000);
  return s ? "Muitas senhas erradas seguidas. Espere " + (s > 90 ? Math.ceil(s / 60) + " minutos" : s + " segundos") + " para tentar de novo." : "";
}

/* ---------- 1. Configuração ---------- */

// Lê o papel ("role") dentro de uma chave JWT, só para barrar a service_role
function papelDaChave(chave) {
  try {
    const corpo = chave.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(corpo)).role || "";
  } catch (erro) { return ""; }
}

function lerConfiguracao() {
  const cfg = typeof MOVIX_CONFIG === "object" && MOVIX_CONFIG ? MOVIX_CONFIG : {};
  const url = String(cfg.supabaseUrl || "").trim().replace(/\/+$/, "");
  const chave = String(cfg.supabaseAnonKey || "").trim();
  if (!url && !chave) return { ok: false, motivo: "vazia" };
  if (!url || !chave) return { ok: false, motivo: "Preencha supabaseUrl e supabaseAnonKey no config.js." };
  let u;
  try { u = new URL(url); } catch (erro) { return { ok: false, motivo: "A URL do Supabase no config.js é inválida." }; }
  if (u.protocol !== "https:" && u.hostname !== "localhost") return { ok: false, motivo: "A URL do Supabase deve começar com https://." };
  if (chave.startsWith("sb_secret_") || papelDaChave(chave) === "service_role") {
    return { ok: false, motivo: "Chave bloqueada: essa é a service_role/secret e nunca pode ficar no app. Use a chave anon/publishable." };
  }
  return { ok: true, url, chave };
}

/* ---------- 2. Chamadas à API de autenticação ---------- */

// Requisição + leitura COMPLETA do corpo sob os mesmos limites; usada também pelo sync.js.
//  • inatividadeMs: tempo máximo sem receber nada (cabeçalhos ou um trecho do corpo); cada trecho recebido reinicia o prazo.
//  • totalMs: limite absoluto, mesmo que os dados continuem chegando.
//  • sinal: cancelamento externo (logout, troca de conta, fim do ciclo).
// Limite ou cancelamento rejeita na hora, sem depender de o fetch reagir. Nunca devolve corpo parcial como completo:
// "completo" só é true quando o corpo inteiro chegou e é um JSON válido (senão, dados = null).
async function buscarJson(url, opcoes, { sinal, totalMs, inatividadeMs = totalMs }) {
  if (sinal && sinal.aborted) throw new Error("cancelada");
  const ctrl = new AbortController();
  let leitor = null, prazo = null, interromper;
  const interrompida = new Promise((_, rejeitar) => { interromper = rejeitar; });
  const abortar = () => {
    interromper(new Error("interrompida"));   // primeiro: um corpo cortado pelo cancelamento nunca chega a ser entregue
    ctrl.abort();
    if (leitor) leitor.cancel().catch(() => { /* já encerrado */ });
  };
  const houveProgresso = () => { if (ctrl.signal.aborted) return; clearTimeout(prazo); prazo = setTimeout(abortar, inatividadeMs); };
  const total = setTimeout(abortar, totalMs);
  if (sinal) sinal.addEventListener("abort", abortar, { once: true });
  houveProgresso();

  const executar = async () => {
    const resp = await fetch(url, { ...opcoes, signal: ctrl.signal });
    houveProgresso();
    let dados = null, completo = false;
    if (resp.body && resp.body.getReader) {
      leitor = resp.body.getReader();
      const decodificador = new TextDecoder();
      let texto = "";
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        houveProgresso();
        texto += decodificador.decode(value, { stream: true });
      }
      texto += decodificador.decode();
      try { dados = JSON.parse(texto); completo = true; } catch (erro) { /* corpo vazio ou inválido */ }
    } else {
      try { dados = await resp.json(); completo = true; }
      catch (erro) { if (erro.name === "TypeError" || erro.name === "AbortError") throw erro; /* senão: corpo vazio ou inválido */ }
    }
    return { resp, dados, completo };
  };
  try { return await Promise.race([executar(), interrompida]); }
  finally {
    clearTimeout(total); clearTimeout(prazo);
    if (sinal) sinal.removeEventListener("abort", abortar);
  }
}

// Retry-After em segundos inteiros ou data HTTP; ausente, inválido ou no passado = 0. (O navegador só o mostra se o servidor o expuser no CORS.)
function lerRetryAfter(resp) {
  const valor = ((resp.headers && resp.headers.get("Retry-After")) || "").trim();
  const ms = /^\d+$/.test(valor) ? Number(valor) * 1000 : /^[A-Za-z]{3}, .+ GMT$/.test(valor) ? Date.parse(valor) - Date.now() : 0;
  return ms > 0 ? Math.min(ms, RETRY_AFTER_MAX_MS) : 0;
}

async function authFetch(caminho, { metodo = "POST", corpo, token, sinal } = {}) {
  const cfg = lerConfiguracao();
  if (!cfg.ok) { const e = new Error("sem configuração"); e.semConfig = true; throw e; }
  let resp, dados;
  try {
    ({ resp, dados } = await buscarJson(cfg.url + "/auth/v1" + caminho, {
      method: metodo,
      headers: { "Content-Type": "application/json", apikey: cfg.chave, ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined
    }, { sinal, totalMs: TEMPO_LIMITE_MS }));
  } catch (erro) {
    const e = new Error("rede"); e.rede = true; throw e;
  }
  if (!resp.ok) {
    const e = new Error((dados && (dados.msg || dados.error_description || dados.message)) || "erro");
    e.status = resp.status;
    e.codigo = dados ? (dados.error_code || dados.error || "") : "";
    e.retryAfterMs = lerRetryAfter(resp);
    throw e;
  }
  return dados;
}

/* Teste contra robôs (Turnstile), só com captchaChaveSite preenchida. O script da Cloudflare só é baixado quando a pessoa envia um
   formulário de conta. Cada resposta vale para um pedido só. Quem decide é o servidor: se o teste falhar aqui, o pedido sai sem a resposta e,
   com a proteção ligada no Supabase, ele o recusa (captcha_failed). Assim uma falha da Cloudflare não tranca a conta de ninguém antes da hora. */
const CAPTCHA_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", CAPTCHA_ESPERA_MS = 60000, CAPTCHA_CARGA_MS = 10000;
let captchaCarregando = null;
const chaveCaptcha = () => String((typeof MOVIX_CONFIG !== "undefined" && MOVIX_CONFIG.captchaChaveSite) || "").trim();
const falhaCaptcha = () => { const e = new Error("captcha"); e.codigo = "captcha_failed"; return e; };
function carregarCaptcha() {
  if (window.turnstile) return Promise.resolve();
  if (!captchaCarregando) captchaCarregando = new Promise((ok, falhou) => {
    const s = document.createElement("script");
    s.src = CAPTCHA_SCRIPT; s.async = true;
    s.onload = () => (window.turnstile ? ok() : falhou(falhaCaptcha()));
    s.onerror = () => { s.remove(); falhou(falhaCaptcha()); };
    setTimeout(() => { if (!window.turnstile) s.onerror(); }, CAPTCHA_CARGA_MS);
    document.head.appendChild(s);
  }).catch((e) => { captchaCarregando = null; throw e; });
  return captchaCarregando;
}
async function comCaptcha(corpo, depoisDe) {
  const chave = chaveCaptcha();
  if (!chave) return corpo;
  try { await carregarCaptcha(); } catch (e) { return corpo; }
  const area = document.createElement("div");
  area.className = "captcha";
  $(depoisDe).after(area);
  let id, prazo;
  try {
    const token = await new Promise((ok, falhou) => {
      const erro = () => falhou(falhaCaptcha());
      prazo = setTimeout(erro, CAPTCHA_ESPERA_MS);
      id = window.turnstile.render(area, { sitekey: chave, language: "pt-br", size: "flexible", appearance: "interaction-only", callback: ok, "error-callback": () => { erro(); return true; }, "timeout-callback": erro, "unsupported-callback": erro });
    });
    return { ...corpo, gotrue_meta_security: { captcha_token: token } };
  } catch (e) {
    return corpo;
  } finally {
    clearTimeout(prazo);
    try { if (id !== undefined) window.turnstile.remove(id); } catch (e) { /* já saiu */ }
    area.remove();
  }
}

// Nenhuma mensagem conta se um e-mail tem conta no Movix. O servidor recusa um cadastro repetido, ou um segundo e-mail em menos de 1 minuto,
// só quando a conta existe: essas recusas mostram o mesmo texto de quando deu certo.
const recusaQueRevela = (e) => ["user_already_exists", "email_exists"].includes(e.codigo) || /already (been )?registered/i.test(e.message || "")
  || (e.status === 429 && /for security purposes/i.test(e.message || ""));
const TEXTO_CADASTRO = "Pronto! Se o e-mail for novo, enviamos um link de confirmação. Confirme e depois entre. Se você já tem conta, é só entrar ou tocar em \"Esqueci minha senha\".";
const TEXTO_RECUPERAR = "Se existir uma conta com esse e-mail, o link para criar uma nova senha chega em alguns minutos. Veja também o spam. Não chegou? Espere um pouco e peça de novo.";
const TEXTO_REENVIO = "Se esse e-mail ainda precisar de confirmação, enviamos um novo link. Veja também o spam.";

function traduzirErro(e) {
  if (e.semConfig) return "Contas ainda não configuradas (config.js).";
  if (e.rede) return "Sem conexão com a internet. Tente novamente.";
  const mapa = {
    invalid_credentials: "E-mail ou senha incorretos.",
    email_not_confirmed: "Confirme seu e-mail antes de entrar (veja a caixa de entrada e o spam).",
    weak_password: "Senha fraca. Use ao menos " + SENHA_MIN + " caracteres, misturando letras e números.",
    over_request_rate_limit: "Muitas tentativas. Aguarde um pouco e tente de novo.",
    over_email_send_rate_limit: "Limite de e-mails atingido. Aguarde alguns minutos.",
    signup_disabled: "Novos cadastros estão desativados.",
    captcha_failed: "Não foi possível confirmar que você não é um robô. Confira a internet e tente de novo.",
    same_password: "A nova senha deve ser diferente da atual.",
    sem_espaco: "Sem espaço livre neste navegador para abrir outra conta.",
    email_address_invalid: "E-mail inválido.",
    validation_failed: "Confira os dados informados."
  };
  if (mapa[e.codigo]) return mapa[e.codigo];
  if (e.status === 429) return mapa.over_request_rate_limit;
  const msg = (e.message || "").toLowerCase();
  if (msg.includes("invalid login credentials")) return mapa.invalid_credentials;
  if (msg.includes("email not confirmed")) return mapa.email_not_confirmed;
  return "Não foi possível concluir (erro " + (e.status || "?") + "). Tente novamente.";
}

// Endereço para onde o link do e-mail volta (só funciona com o app hospedado em http/https).
// No Android o endereço é interno do app e não abre no navegador: sem ele, o servidor usa o do site.
function parametroRedirecionamento() {
  if (appNativo()) return "";
  return location.protocol.startsWith("http") ? "?redirect_to=" + encodeURIComponent(location.origin + location.pathname) : "";
}

/* ---------- 3. Sessão (persistente e renovada sozinha) ---------- */

function avisarMudancaDeSessao() {
  // Ponto de ligação para a sincronização (etapa 3.4)
  document.dispatchEvent(new CustomEvent("movix:auth", { detail: { logado: Boolean(sessao) } }));
}

// A sessão que pediu a renovação deixou de valer: interrompe a requisição em vez de só ignorar a resposta.
// A espera após falhas também era dela.
function cancelarRenovacao() {
  if (renovacaoPendente) renovacaoPendente.ctrl.abort();
  falhasRenovacao = 0; esperaRenovacao = ""; retomadaUsada = false;
}

// Quem entra com o Google não preenche o nosso cadastro: o nome vem da conta Google
function nomeDaConta(user) {
  const m = user.user_metadata || {};
  return String(m.nome || m.full_name || m.name || user.nome || "").trim().slice(0, 80);
}
const entrouComGoogle = (user) => user.google === true || Boolean(user.app_metadata && Array.isArray(user.app_metadata.providers) && user.app_metadata.providers.includes("google"));

function guardarSessao(tokens, user, aviso) {
  versaoSessao++;
  cancelarRenovacao();
  const nova = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Number(tokens.expires_at) || agoraSeg() + (Number(tokens.expires_in) || 3600),
    user: { id: user.id, email: user.email, nome: nomeDaConta(user), ...(entrouComGoogle(user) ? { google: true } : {}) }
  };
  // Outra conta neste aparelho: os dados dela ficam à parte (registro.js, seção 0). A página recarrega já no espaço dela, sem mostrar nem
  // enviar nada da anterior: por isso a sessão nova não passa por esta página.
  if (MovixEspaco.precisaTrocar(nova.user.id)) {
    clearTimeout(timerRenovacao);
    try { localStorage.setItem(SESSAO_CHAVE, JSON.stringify(nova)); } catch (erro) { const e = new Error("sem espaço"); e.codigo = "sem_espaco"; throw e; }
    const planos = typeof irParaPlanos !== "undefined" && irParaPlanos;
    MovixEspaco.trocar(aviso);                                    // cobre a tela na hora
    if (sessao) { sessao = null; avisarMudancaDeSessao(); }       // havia outra conta aberta aqui: o que ela estava enviando para já
    if (planos) location.hash = "#/planos";
    return;
  }
  sessao = nova;
  MovixEspaco.entrou(sessao.user.id);
  try { localStorage.setItem(SESSAO_CHAVE, JSON.stringify(sessao)); } catch (erro) { /* sem espaço: segue só em memória */ }
  agendarRenovacao();
  avisarMudancaDeSessao();
  if (aviso) toast(aviso);
}

function lerSessaoSalva() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSAO_CHAVE));
    const valida = s && typeof s.access_token === "string" && typeof s.refresh_token === "string"
      && typeof s.expires_at === "number" && s.user && typeof s.user.id === "string";
    return valida ? s : null;
  } catch (erro) { return null; }
}
function carregarSessao() {
  versaoSessao++;
  sessao = lerSessaoSalva();
}

/* Duas janelas do Movix dividem a mesma sessão, e cada renovação troca o token: o antigo deixa de valer, e insistir nele faz o servidor
   encerrar a conta nas duas. Por isso, antes de renovar (e se o servidor recusar), vale a sessão que outra janela já renovou.
   Devolve true se pegou uma mais nova. */
function adotarSessaoRenovada() {
  const nova = lerSessaoSalva();
  if (!sessao || !nova || nova.user.id !== sessao.user.id || nova.refresh_token === sessao.refresh_token || nova.expires_at < sessao.expires_at) return false;
  versaoSessao++;
  cancelarRenovacao();
  sessao = nova;
  conectado = true;
  agendarRenovacao();
  return true;
}
// Outra janela renovou, saiu ou entrou. Troca de conta com registros próprios já foi tratada antes (registro.js, seção 0).
function aoMudarSessaoEmOutraJanela(ev) {
  if (ev.key !== SESSAO_CHAVE || ev.storageArea !== localStorage || MovixEspaco.trocando()) return;
  const nova = lerSessaoSalva();
  if (!nova) { if (sessao && localStorage.getItem(SESSAO_CHAVE) === null) encerrarSessaoLocal(); }
  else if (!sessao || sessao.user.id !== nova.user.id) { cancelarRenovacao(); carregarSessao(); conectado = true; agendarRenovacao(); avisarMudancaDeSessao(); }
  else adotarSessaoRenovada();
  renderizarConta();
}

// Encerra só a sessão deste aparelho. Os dados do app NÃO são tocados.
function encerrarSessaoLocal() {
  versaoSessao++; // qualquer refresh pendente passa a ser obsoleto e não poderá reabrir a sessão
  cancelarRenovacao();
  sessao = null;
  clearTimeout(timerRenovacao);
  try { localStorage.removeItem(SESSAO_CHAVE); } catch (erro) { /* ignora */ }
  avisarMudancaDeSessao();
}

function agendarRenovacao() {
  clearTimeout(timerRenovacao);
  if (!sessao) return;
  const espera = Math.max(5000, (sessao.expires_at - MARGEM_RENOVACAO) * 1000 - Date.now());
  timerRenovacao = setTimeout(renovarSessao, Math.min(espera, 2147000000));
}

// Falha temporária: bloqueia novas renovações durante a espera (a maior entre a progressiva e o Retry-After).
function aguardarParaRenovar(e) {
  const n = Math.min(falhasRenovacao++, ESPERAS_RENOVACAO_MS.length), insistir = n < ESPERAS_RENOVACAO_MS.length;
  esperaRenovacao = e.rede ? "rede" : "servidor";
  clearTimeout(timerRenovacao);
  timerRenovacao = setTimeout(() => { esperaRenovacao = ""; if (insistir) renovarSessao(); },
    Math.max(ESPERAS_RENOVACAO_MS[insistir ? n : n - 1], e.retryAfterMs || 0));
}

// A espera por queda de rede perde o sentido quando a rede pode ter voltado; a pedida pelo servidor (429, 5xx...) continua.
function encerrarEsperaDeRede() {
  if (esperaRenovacao !== "rede") return;
  clearTimeout(timerRenovacao);
  falhasRenovacao = 0; esperaRenovacao = "";
}

function aoReconectar() {
  retomadaUsada = false;
  encerrarEsperaDeRede();
  if (sessao) renovarSessao();
}

// App de volta ao primeiro plano: sempre deixa uma (e só uma) próxima renovação encaminhada.
function aoRetomar() {
  if (document.hidden || !sessao) return;
  if (sessao.expires_at - agoraSeg() >= MARGEM_RENOVACAO) {   // token válido: não há pressa
    if (!esperaRenovacao) agendarRenovacao();                 // em espera, o timer dela já fará a renovação
    return;
  }
  // Precisa do token agora: encurta a espera uma vez. Retomadas seguidas não viram uma requisição cada.
  if (esperaRenovacao === "rede" && navigator.onLine && !retomadaUsada) { retomadaUsada = true; encerrarEsperaDeRede(); }
  renovarSessao();   // ainda em espera: não faz nada
}

const tokensValidos = (d) => Boolean(d && typeof d.access_token === "string" && d.access_token && typeof d.refresh_token === "string" && d.refresh_token);

// Chamadas concorrentes da mesma sessão compartilham a mesma operação de refresh.
// "sinal" (opcional): quem chamou pode desistir, e recebe false na hora. A requisição só é interrompida quando ninguém mais a espera.
function renovarSessao(sinal) {
  if (!sessao || (sinal && sinal.aborted)) return Promise.resolve(false);
  let pendente = renovacaoPendente;
  if (!pendente || pendente.sessao !== sessao || pendente.versao !== versaoSessao || pendente.ctrl.signal.aborted) {
    if (adotarSessaoRenovada() && sessao.expires_at - agoraSeg() >= MARGEM_RENOVACAO) return Promise.resolve(true);
    if (esperaRenovacao) return Promise.resolve(false);   // falhou há pouco: sem rajada
    pendente = iniciarRenovacao();
  }
  pendente.interessados++;
  if (!sinal) return pendente.promessa;
  return new Promise((resolver, rejeitar) => {
    const desistir = () => { if (--pendente.interessados === 0) pendente.ctrl.abort(); resolver(false); };
    sinal.addEventListener("abort", desistir, { once: true });
    pendente.promessa.finally(() => sinal.removeEventListener("abort", desistir)).then(resolver, rejeitar);
  });
}

function iniciarRenovacao() {
  const sessaoOrigem = sessao, versaoOrigem = versaoSessao;
  const pendente = { sessao: sessaoOrigem, versao: versaoOrigem, promessa: null, interessados: 0, ctrl: new AbortController() };
  renovacaoPendente = pendente;
  pendente.promessa = Promise.resolve().then(async () => {
    let dados;
    try {
      dados = await authFetch("/token?grant_type=refresh_token", { corpo: { refresh_token: sessaoOrigem.refresh_token }, sinal: pendente.ctrl.signal });
      if (!tokensValidos(dados)) { const e = new Error("resposta inválida"); e.respostaInvalida = true; throw e; }
    } catch (e) {
      // Não deixe uma falha atrasada da conta anterior encerrar ou reagendar a sessão atual.
      if (versaoSessao !== versaoOrigem || sessao !== sessaoOrigem) return false;
      if (pendente.ctrl.signal.aborted) { agendarRenovacao(); return false; }   // o ciclo desistiu, a sessão continua: não é falha
      if (e.rede || e.respostaInvalida || e.status >= 500 || [408, 425, 429].includes(e.status)) {   // temporária: mantém a sessão e tenta de novo
        conectado = false;
        aguardarParaRenovar(e);
      } else if (adotarSessaoRenovada()) {      // recusado porque outra janela renovou primeiro
        renderizarConta();
        return true;
      } else {                                  // token recusado: sessão não vale mais
        encerrarSessaoLocal();
        toast("Sua sessão expirou. Entre novamente.", true);
      }
      renderizarConta();
      return false;
    } finally {
      if (renovacaoPendente === pendente) renovacaoPendente = null;
    }

    if (versaoSessao !== versaoOrigem || sessao !== sessaoOrigem) return false;
    guardarSessao(dados, dados.user && dados.user.id ? dados.user : sessaoOrigem.user);
    conectado = true;
    renderizarConta();
    return true;
  });
  return pendente;
}

// Para a sincronização usar: devolve um token ainda válido ou null.
// Uma falha temporária não impede o uso do token antigo enquanto ele não expirou.
async function obterTokenValido(sinal) {
  const sessaoOrigem = sessao;
  if (!sessaoOrigem) return null;
  if (sessaoOrigem.expires_at - agoraSeg() < MARGEM_RENOVACAO) await renovarSessao(sinal);
  if (!sessao || sessao.expires_at <= agoraSeg()) return null;
  return sessao.access_token;
}

/* ---------- 4. Ações do usuário ---------- */

function mostrarMensagemAuth(texto, erro) {
  const m = $("mensagemAuth");
  m.textContent = texto;
  m.classList.toggle("erro-msg", Boolean(erro));
}

const textoBotaoAuth = () => (modoAuth === "criar" ? "Criar conta" : "Entrar");

function definirModoAuth(modo) {
  modoAuth = modo;
  document.querySelectorAll("#abasConta .aba").forEach((a) => a.classList.toggle("ativa", a.dataset.modo === modo));
  $("campoNomeAuth").hidden = modo !== "criar";
  $("campoConfirmarAuth").hidden = modo !== "criar";
  $("authDocumentos").hidden = modo !== "criar";   // links da Política de Privacidade e dos Termos antes de criar a conta
  $("btnEsqueci").hidden = modo === "criar";
  $("btnReenviar").hidden = true;
  apagarNascimento();
  $("tituloAuth").textContent = modo === "criar" ? "Criar sua conta grátis" : "Entrar na sua conta";
  $("btnAuth").textContent = textoBotaoAuth();
  $("authSenha").autocomplete = modo === "criar" ? "new-password" : "current-password";
  mostrarMensagemAuth("", false);
}

async function aoEnviarAuth(ev) {
  ev.preventDefault();
  const email = $("authEmail").value.trim().toLowerCase(), senha = $("authSenha").value;
  const falta = modoAuth === "criar" ? conferirCadastro() : null;          // na ordem em que os campos aparecem
  if (falta) { $(falta.campo).focus(); return mostrarMensagemAuth(falta.texto, true); }
  if (!emailValido(email)) return mostrarMensagemAuth("Informe um e-mail válido.", true);
  if (modoAuth === "criar") {
    if (!senhaForte(senha)) return mostrarMensagemAuth("A senha precisa ter ao menos " + SENHA_MIN + " caracteres, com pelo menos uma letra e um número.", true);
    if (senha !== $("authConfirmar").value) return mostrarMensagemAuth("As senhas não são iguais.", true);
  } else if (senha === "") return mostrarMensagemAuth("Informe a senha.", true);
  const travado = modoAuth === "entrar" ? avisoDeTentativas() : "";
  if (travado) return mostrarMensagemAuth(travado + " Se esqueceu a senha, toque em \"Esqueci minha senha\".", true);

  const botao = $("btnAuth");
  botao.disabled = true;
  botao.textContent = "Aguarde...";
  mostrarMensagemAuth("", false);
  try {
    if (modoAuth === "entrar") {
      const d = await authFetch("/token?grant_type=password", { corpo: await comCaptcha({ email, password: senha }, "mensagemAuth") });
      senhaCerta();
      guardarSessao(d, d.user, "Bem-vindo de volta!");
    } else {
      const nome = nomeDoCadastro();
      let d = null;
      try { d = await authFetch("/signup" + parametroRedirecionamento(), { corpo: await comCaptcha({ email, password: senha, data: { nome } }, "mensagemAuth") }); }
      catch (e) { if (!recusaQueRevela(e)) throw e; }
      declararMaioridade();
      ["authNome", "authSobrenome"].forEach((id) => { $(id).value = ""; });
      if (d && d.access_token) {          // projeto sem confirmação de e-mail: já entra
        guardarSessao(d, d.user, "Conta criada! Você já está conectado.");
      } else {                            // mensagem neutra: não revela se o e-mail já existia
        definirModoAuth("entrar");
        mostrarMensagemAuth(TEXTO_CADASTRO, false);
        oferecerReenvio(REENVIO_ESPERA_MS);
      }
    }
    $("authSenha").value = ""; $("authConfirmar").value = "";
  } catch (e) {
    const errou = modoAuth === "entrar" && (e.codigo === "invalid_credentials" || /invalid login credentials/i.test(e.message || ""));
    if (errou) senhaErrada();
    if (emailNaoConfirmado(e)) senhaCerta();     // o servidor só responde isso depois de conferir a senha
    mostrarMensagemAuth(traduzirErro(e) + (errou && avisoDeTentativas() ? " " + avisoDeTentativas() : ""), true);
    if (emailNaoConfirmado(e)) oferecerReenvio();
  } finally {
    apagarNascimento();                     // conta criada ou recusada: a data já cumpriu o papel dela
    botao.disabled = false;
    botao.textContent = textoBotaoAuth();   // depois do cadastro o formulário passa para "Entrar"
  }
  renderizarConta();
}

const emailNaoConfirmado = (e) => e.codigo === "email_not_confirmed" || /email not confirmed/i.test(e.message || "");

// Mostra "Reenviar" e conta a espera no próprio botão. Sem argumento, mantém a espera que já corria.
function oferecerReenvio(esperaMs = 0) {
  if (esperaMs) reenvioLiberadoEm = Date.now() + esperaMs;
  $("btnReenviar").hidden = false;
  atualizarReenvio();
}
function atualizarReenvio() {
  clearTimeout(timerReenvio);
  const falta = Math.ceil((reenvioLiberadoEm - Date.now()) / 1000), botao = $("btnReenviar");
  botao.disabled = falta > 0;
  botao.textContent = falta > 0 ? "Reenviar em " + falta + " s" : "Reenviar e-mail de confirmação";
  if (falta > 0) timerReenvio = setTimeout(atualizarReenvio, 1000);
}
async function aoReenviar() {
  if (Date.now() < reenvioLiberadoEm) return;
  const email = $("authEmail").value.trim().toLowerCase();
  if (!emailValido(email)) return mostrarMensagemAuth("Digite seu e-mail no campo acima e toque de novo em \"Reenviar\".", true);
  oferecerReenvio(REENVIO_ESPERA_MS);
  try {
    await authFetch("/resend" + parametroRedirecionamento(), { corpo: await comCaptcha({ type: "signup", email }, "mensagemAuth") });
    mostrarMensagemAuth(TEXTO_REENVIO, false);
  } catch (e) {
    if (recusaQueRevela(e)) return mostrarMensagemAuth(TEXTO_REENVIO, false);
    mostrarMensagemAuth(traduzirErro(e), true);
    reenvioLiberadoEm = e.status === 429 ? Date.now() + Math.max(REENVIO_ESPERA_MS, e.retryAfterMs || 0) : 0;
    atualizarReenvio();
  }
}

async function aoEsqueciSenha() {
  const email = $("authEmail").value.trim().toLowerCase();
  if (!emailValido(email)) return mostrarMensagemAuth("Digite seu e-mail no campo acima e toque de novo em \"Esqueci minha senha\".", true);
  try {
    await authFetch("/recover" + parametroRedirecionamento(), { corpo: await comCaptcha({ email }, "mensagemAuth") });
    mostrarMensagemAuth(TEXTO_RECUPERAR, false);
  } catch (e) {
    const neutra = recusaQueRevela(e) || e.codigo === "over_email_send_rate_limit";   // o limite de e-mails só aparece quando há conta para avisar
    mostrarMensagemAuth(neutra ? TEXTO_RECUPERAR : traduzirErro(e), !neutra);
  }
}

async function aoSair() {
  if (!confirm("Sair da conta neste aparelho? Seus dados continuam salvos aqui."
    + (typeof turnoAtual !== "undefined" && turnoAtual ? "\n\nHá um turno em andamento. Ele continua guardado nesta conta, mas os quilômetros pelo GPS param se outra conta entrar." : ""))) return;
  const token = sessao && sessao.access_token;
  encerrarSessaoLocal();       // primeiro local, para funcionar mesmo sem internet
  renderizarConta();
  toast("Você saiu da conta.");
  try { if (token) await authFetch("/logout?scope=local", { token }); } catch (e) { /* ignora */ }
}

// Celular perdido, vendido ou emprestado: encerra a conta em todos os aparelhos, inclusive neste. Diferente de "Sair", precisa do servidor:
// sem a resposta dele nada muda aqui, para não parecer que os outros saíram.
async function aoSairDeTodos() {
  if (!confirm("Sair da conta em todos os aparelhos, inclusive neste? Para voltar, é preciso entrar de novo. Os registros guardados em cada aparelho continuam lá."
    + (typeof turnoAtual !== "undefined" && turnoAtual ? "\n\nHá um turno em andamento neste aparelho. Ele continua guardado nesta conta." : ""))) return;
  const botao = $("btnSairTodos"), aviso = $("mensagemSairTodos"), origem = sessao && sessao.user.id;
  botao.disabled = true; aviso.textContent = "";
  try {
    const token = await obterTokenValido();
    if (!token) { if (sessao) aviso.textContent = "Sem conexão com a internet. Nada mudou: tente novamente."; return; }
    await authFetch("/logout?scope=global", { token });
    if (!sessao || sessao.user.id !== origem) return;
    encerrarSessaoLocal();
    renderizarConta();
    toast("Você saiu da conta em todos os aparelhos.");
  } catch (e) { aviso.textContent = traduzirErro(e) + " Nada mudou nos outros aparelhos."; }
  finally { botao.disabled = false; }
}

async function aoDefinirNovaSenha(ev) {
  ev.preventDefault();
  const senha = $("novaSenha").value, aviso = $("mensagemNovaSenha");
  aviso.classList.add("erro-msg");
  if (!senhaForte(senha)) { aviso.textContent = "A senha precisa ter ao menos " + SENHA_MIN + " caracteres, com pelo menos uma letra e um número."; return; }
  if (senha !== $("novaSenhaConfirmar").value) { aviso.textContent = "As senhas não são iguais."; return; }
  const botao = $("formNovaSenha").querySelector("[type=submit]");
  if (botao.disabled) return;
  botao.disabled = true; aviso.textContent = "";
  try {
    const user = await authFetch("/user", { metodo: "PUT", token: tokenRecuperacao.tokens.access_token, corpo: { password: senha } });
    senhaCerta();
    guardarSessao(tokenRecuperacao.tokens, user, "Senha alterada! Você já está conectado.");
    tokenRecuperacao = null;
    $("novaSenha").value = ""; $("novaSenhaConfirmar").value = ""; aviso.textContent = "";
  } catch (e) {
    if (e.status !== 401 && e.status !== 403) { aviso.textContent = traduzirErro(e); return; }
    tokenRecuperacao = null;                     // o link venceu com a tela aberta: volta ao formulário, onde dá para pedir outro
    $("novaSenha").value = ""; $("novaSenhaConfirmar").value = "";
    avisarLinkVencido("O link para criar a senha está expirado. A senha não mudou. Toque em \"Esqueci minha senha\" para receber outro.");
  } finally { botao.disabled = false; }
  renderizarConta();
}

/* ---------- 5. Links enviados por e-mail (confirmação e recuperação) ---------- */

function limparEndereco() {
  try { history.replaceState(null, "", location.pathname + location.search); } catch (erro) { /* ignora */ }
}

// Quem já está conectado não vê o formulário de entrar: para essa pessoa o motivo vai no aviso flutuante
function avisarLinkVencido(texto) {
  mostrarMensagemAuth(texto, true);
  if (sessao) toast(texto, true);
}

async function processarLinkDoEmail() {
  const hash = location.hash.slice(1);
  if (!hash.includes("access_token") && !hash.includes("error_description")) return;
  const p = new URLSearchParams(hash);
  limparEndereco(); // tokens nunca ficam no endereço
  if (p.get("error_description")) {
    avisarLinkVencido(sessao ? "Link inválido ou expirado. Você continua conectado." : "Link inválido ou expirado. Peça um novo.");
    oferecerReenvio();
    return;
  }
  const tokens = { access_token: p.get("access_token"), refresh_token: p.get("refresh_token"), expires_at: p.get("expires_at"), expires_in: p.get("expires_in") };
  try {
    const user = await authFetch("/user", { metodo: "GET", token: tokens.access_token });
    if (p.get("type") === "recovery") tokenRecuperacao = { tokens, user };
    else { guardarSessao(tokens, user, "E-mail confirmado! Você já está conectado."); }
  } catch (e) { mostrarMensagemAuth(traduzirErro(e), true); }
  renderizarConta();
  const secao = $("sec-conta");
  if (secao) secao.scrollIntoView({ behavior: "smooth" });
}

/* ---------- 5b. Entrar com o Google ----------
   O Supabase leva ao Google e volta com um código de uso único (?code=), trocado pela sessão com a prova que ficou neste navegador (PKCE):
   um código pedido em outro aparelho não serve. O Movix nunca vê a senha do Google. No app Android o botão não aparece,
   porque o Google não aceita login dentro de aplicativos como este. */
// Prova da tentativa em andamento: vale 10 minutos e é apagada na volta, com ou sem sucesso, ou na próxima abertura se a pessoa desistiu. Fica no localStorage: com sessionStorage, tentar de novo na mesma aba (Edge) falhou com a prova trocada.
const GOOGLE_CHAVE = "movix:google", GOOGLE_VALIDADE_MS = 10 * 60000;
function provaDoGoogle() {
  try {
    const t = JSON.parse(localStorage.getItem(GOOGLE_CHAVE)), idade = t ? Date.now() - t.em : NaN;
    return typeof t.prova === "string" && idade >= 0 && idade < GOOGLE_VALIDADE_MS ? t.prova : null;
  } catch (erro) { return null; }   // nenhuma tentativa em andamento
}
let consultaGoogle = null;               // uma consulta por abertura; só uma falha de rede permite outra

const telaContaAberta = () => document.documentElement.classList.contains("tela-auth") || /^#\/conta\b/.test(location.hash);
async function renderizarGoogle() {
  const bloco = $("blocoGoogle"), visitante = !$("contaVisitante").hidden;
  $("rotuloGoogleIdade").hidden = maioridadeDeclarada();
  $("btnCriarSenha").hidden = !(sessao && entrouComGoogle(sessao.user));
  if (!telaContaAberta()) return;                                          // quem só visita a página inicial não consulta o servidor
  if (!visitante || appNativo() || !window.isSecureContext || !window.crypto || !crypto.subtle) { bloco.hidden = true; return; }
  if (!consultaGoogle) consultaGoogle = authFetch("/settings", { metodo: "GET" }).then((c) => Boolean(c && c.external && c.external.google === true));
  try { bloco.hidden = !(await consultaGoogle); } catch (erro) { consultaGoogle = null; bloco.hidden = true; }
}

const base64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const mostrarErroGoogle = (texto) => { $("mensagemGoogle").textContent = texto; };

async function aoEntrarComGoogle() {
  mostrarErroGoogle("");
  if (!maioridadeDeclarada()) {
    if (!$("googleMaior18").checked) { $("googleMaior18").focus(); return mostrarErroGoogle("Confirme que você tem 18 anos ou mais."); }
    declararMaioridade();
  }
  const botao = $("btnGoogle");
  botao.disabled = true;
  try {
    // Outro toque enquanto o Google ainda abre reaproveita a prova: qualquer das voltas serve. Uma prova nova invalidaria a primeira.
    const cfg = lerConfiguracao(), prova = provaDoGoogle() || base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const desafio = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(prova))));
    localStorage.setItem(GOOGLE_CHAVE, JSON.stringify({ prova, em: Date.now() }));
    toast("Abrindo o Google…");
    irParaEndereco(cfg.url + "/auth/v1/authorize?" + new URLSearchParams({ provider: "google", redirect_to: location.origin + location.pathname, code_challenge: desafio, code_challenge_method: "s256" }));
  } catch (erro) { mostrarErroGoogle("Não foi possível abrir o Google. Tente de novo ou entre com e-mail e senha."); }
  finally { setTimeout(() => { botao.disabled = false; }, 4000); }
}
let irParaEndereco = (url) => { location.assign(url); };

// Volta do Google. Devolve true se o endereço era dessa volta (e então já foi tratado).
async function processarVoltaDoGoogle() {
  const prova = provaDoGoogle();
  const p = new URLSearchParams(location.search), codigo = p.get("code"), recusado = p.has("error") || p.has("error_code");
  let tentou = false;
  try {
    tentou = localStorage.getItem(GOOGLE_CHAVE) !== null;
    if (tentou && (codigo || recusado || !prova)) localStorage.removeItem(GOOGLE_CHAVE);
  } catch (erro) { /* sem armazenamento: não há tentativa */ }
  if (!tentou || (!codigo && !recusado)) return false;
  try { history.replaceState(history.state, "", location.pathname + (/access_token|error_description/.test(location.hash) ? "" : location.hash)); } catch (erro) { /* ignora */ }
  try {
    if (!codigo || !prova) { const e = new Error("recusado"); e.recusado = true; throw e; }
    const d = await authFetch("/token?grant_type=pkce", { corpo: { auth_code: codigo, code_verifier: prova } });
    if (!tokensValidos(d) || !d.user || !d.user.id) throw new Error("resposta inválida");
    guardarSessao(d, d.user, "Você entrou com o Google!");
  } catch (e) {
    mostrarErroGoogle(e.rede ? "Sem conexão com a internet. Tente novamente." : e.recusado ? "O login com o Google não foi concluído." : "Não foi possível entrar com o Google. Tente de novo ou use e-mail e senha.");
    for (let i = 0; i < 50 && typeof aplicarTela !== "function"; i++) await new Promise((r) => setTimeout(r, 100));   // o lobby.js carrega depois deste arquivo
    if (typeof aplicarTela === "function" && precisaLobby()) aplicarTela("auth");
    else if (!sessao) location.hash = "#/conta";
  }
  return true;
}

// Excluir a conta pede a senha: quem só usa o Google cria uma pelo link que chega no e-mail da conta
async function aoCriarSenha() {
  const botao = $("btnCriarSenha"), aviso = $("mensagemExclusao");
  if (!sessao) return;
  botao.disabled = true;
  try {
    await authFetch("/recover" + parametroRedirecionamento(), { corpo: await comCaptcha({ email: sessao.user.email }, "mensagemExclusao") });
    aviso.textContent = "Enviamos um link para o seu e-mail. Crie a senha por ele e volte aqui para excluir a conta.";
    aviso.classList.remove("erro-msg");
  } catch (e) { aviso.textContent = traduzirErro(e); aviso.classList.add("erro-msg"); botao.disabled = false; }
}

/* ---------- 6a. Dados obrigatórios do cadastro ----------
   Nome e sobrenome vão para a conta. A data de nascimento só serve para calcular a idade no aparelho: não é guardada nem enviada,
   e sai do campo depois do envio ou quando a pessoa desiste (outra aba, outra página, app fechado). */
const apagarNascimento = () => { $("authNascimento").value = ""; };
// Idade em anos completos na data de hoje do aparelho; null = data impossível
function idadeEm(nascimento, hoje = new Date()) {
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nascimento || "");
  if (!p) return null;
  const [a, m, d] = p.slice(1).map(Number), dt = new Date(a, m - 1, d);
  if (dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  const antesDoAniversario = hoje.getMonth() + 1 < m || (hoje.getMonth() + 1 === m && hoje.getDate() < d);
  const anos = hoje.getFullYear() - a - (antesDoAniversario ? 1 : 0);
  return anos >= 0 && anos <= 120 ? anos : null;
}
const nomeDoCadastro = () => ["authNome", "authSobrenome"].map((id) => $(id).value.trim().replace(/\s+/g, " ")).join(" ");
function conferirCadastro() {
  const temLetras = (id) => (($(id).value.match(/\p{L}/gu) || []).length >= 2);
  if (!temLetras("authNome")) return { campo: "authNome", texto: "Informe seu nome." };
  if (!temLetras("authSobrenome")) return { campo: "authSobrenome", texto: "Informe seu sobrenome." };
  const idade = idadeEm($("authNascimento").value);
  if (idade === null) return { campo: "authNascimento", texto: "Informe sua data de nascimento." };
  if (idade < 18) return { campo: "authNascimento", texto: "O Movix é destinado a pessoas com 18 anos ou mais." };
  return null;
}

/* ---------- 6. Declaração de idade ----------
   Só a resposta "18 anos ou mais" é guardada. Quem ainda não respondeu vê o pedido no Início, sem bloqueio:
   os dados continuam acessíveis e podem ser exportados. */

let maioridadeNaMemoria = false;   // vale para esta abertura se não houver espaço para gravar

function maioridadeDeclarada() {
  try { return maioridadeNaMemoria || JSON.parse(localStorage.getItem(IDADE_CHAVE)).maior18 === true; } catch (erro) { return false; }
}
function declararMaioridade() {
  if (!maioridadeDeclarada()) {
    maioridadeNaMemoria = true;
    try { localStorage.setItem(IDADE_CHAVE, JSON.stringify({ maior18: true, em: new Date().toISOString() })); } catch (erro) { /* pergunta de novo na próxima abertura */ }
  }
  renderizarIdade();
}
function renderizarIdade() { $("blocoIdade").hidden = maioridadeDeclarada(); }
function aoDeclararMenor() {
  $("textoIdade").textContent = "O Movix é destinado a pessoas com 18 anos ou mais. Seus dados continuam neste aparelho e você pode exportar uma cópia.";
  $("linkIdadeBackup").hidden = false;
}

/* ---------- 7. Tela ---------- */

function renderizarConta() {
  const cfg = lerConfiguracao(), aviso = $("contaAviso");
  aviso.hidden = cfg.ok;
  if (!cfg.ok) aviso.textContent = cfg.motivo === "vazia"
    ? "Contas ainda não configuradas: preencha supabaseUrl e supabaseAnonKey no arquivo config.js. Enquanto isso o Movix funciona normalmente, só neste aparelho."
    : cfg.motivo;

  $("formNovaSenha").hidden = !(cfg.ok && tokenRecuperacao);
  $("contaVisitante").hidden = !cfg.ok || Boolean(sessao) || Boolean(tokenRecuperacao);
  $("contaLogada").hidden = !cfg.ok || !sessao || Boolean(tokenRecuperacao);

  const resumo = $("resumoConta");
  resumo.innerHTML = "";
  if (sessao) {
    if (sessao.user.nome) resumo.append(linhaInfo("Nome", sessao.user.nome));
    resumo.append(
      linhaInfo("E-mail", sessao.user.email),
      linhaInfo("Sessão", conectado ? "Ativa" : "Sem internet (reconecta sozinha)", conectado ? "g" : "d")
    );
  }
  renderizarGoogle();
  if (typeof renderizarSync === "function") renderizarSync();
}

/* ---------- 8. Inicialização ---------- */

async function iniciarAuth() {
  carregarSessao();
  $("abasConta").addEventListener("click", (ev) => { const a = ev.target.closest(".aba"); if (a) definirModoAuth(a.dataset.modo); });
  $("formAuth").addEventListener("submit", aoEnviarAuth);
  $("btnEsqueci").addEventListener("click", aoEsqueciSenha);
  $("btnReenviar").addEventListener("click", aoReenviar);
  $("btnGoogle").addEventListener("click", aoEntrarComGoogle);
  $("btnCriarSenha").addEventListener("click", aoCriarSenha);
  $("btnIdadeSim").addEventListener("click", declararMaioridade);
  $("btnIdadeNao").addEventListener("click", aoDeclararMenor);
  $("btnSair").addEventListener("click", aoSair);
  $("btnSairTodos").addEventListener("click", aoSairDeTodos);
  $("formNovaSenha").addEventListener("submit", aoDefinirNovaSenha);
  document.addEventListener("visibilitychange", aoRetomar);
  window.addEventListener("online", aoReconectar);
  window.addEventListener("storage", aoMudarSessaoEmOutraJanela);
  window.addEventListener("hashchange", apagarNascimento);
  window.addEventListener("hashchange", renderizarGoogle);
  window.addEventListener("popstate", apagarNascimento);          // "Voltar" do cadastro para a tela inicial
  window.addEventListener("pagehide", apagarNascimento);

  definirModoAuth("entrar");
  renderizarConta();
  renderizarIdade();
  const aviso = MovixEspaco.aviso();                              // entrou com outra conta: a página acabou de recarregar no espaço dela
  if (aviso) toast(aviso);
  else if (MovixEspaco.estreia) toast("Agora cada conta tem os seus próprios registros neste aparelho. Os que já estavam aqui ficaram com a conta que sincronizava antes: entre nela para vê-los.", true);
  if (!(await processarVoltaDoGoogle())) await processarLinkDoEmail();
  if (sessao) {
    if (sessao.expires_at - agoraSeg() < MARGEM_RENOVACAO) await renovarSessao();
    else agendarRenovacao();
  }
  renderizarConta();
}

iniciarAuth();
