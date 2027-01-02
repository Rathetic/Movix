/* =====================================================
   Movix – Lobby (tela inicial)
   Decide o que mostrar ao abrir o app:
     • sem login                      -> Lobby (Entrar / Criar conta)
     • com login                      -> direto para o Dashboard
     • config.js vazio (sem Supabase) -> Dashboard local, sem Lobby
     • "Usar sem conta" escolhido     -> Dashboard local (até entrar ou sair de uma conta)
   Este arquivo NÃO tem autenticação própria: reaproveita o formulário de
   login/cadastro, a sessão e a recuperação de senha do auth.js.
   Depende de script.js ($) e auth.js (sessao, lerConfiguracao, definirModoAuth).
   A primeira decisão (sem "piscar") é tomada por um pequeno script no <head>
   do index.html, que marca <html class="lobby-ativo">.
   ===================================================== */

const CHAVE_MODO_LOCAL = "movix:modo-local";   // "1" = usuário escolheu usar sem conta

const configOk = () => lerConfiguracao().ok;
const autenticado = () => typeof sessao !== "undefined" && Boolean(sessao);
const modoLocal = () => { try { return localStorage.getItem(CHAVE_MODO_LOCAL) === "1"; } catch (erro) { return false; } };
const definirModoLocal = (ligado) => { try { ligado ? localStorage.setItem(CHAVE_MODO_LOCAL, "1") : localStorage.removeItem(CHAVE_MODO_LOCAL); } catch (erro) { /* ignora */ } };
const precisaLobby = () => configOk() && !autenticado() && !modoLocal();

// tela: "lobby" | "auth" (formulário em tela cheia) | "app" (Dashboard)
function aplicarTela(tela) {
  const raiz = document.documentElement;
  raiz.classList.toggle("lobby-ativo", tela !== "app");
  raiz.classList.toggle("tela-auth", tela === "auth");
  if (tela !== "app") window.scrollTo(0, 0);
  if (tela === "auth") renderizarGoogle();
}

function telaInicial() {
  if (!configOk()) return "app";
  if (autenticado() || modoLocal()) return "app";
  return window.__movixLinkEmail ? "auth" : "lobby";   // link de confirmação/recuperação aberto
}

// Abre o login/cadastro (o mesmo formulário da seção Conta) e guarda no histórico para o botão Voltar
function abrirAuth(modo) {
  definirModoAuth(modo);
  history.pushState({ movix: "auth", doLobby: true }, "");
  aplicarTela("auth");
}

function voltarParaLobby() {
  if (history.state && history.state.doLobby) history.back();   // popstate volta para o Lobby
  else aplicarTela("lobby");
}

function usarSemConta() {
  const dlg = $("dlgIdade");
  if (!maioridadeDeclarada()) {
    if (typeof dlg.showModal !== "function") { if (!confirm("Você tem 18 anos ou mais?")) return; declararMaioridade(); }
    else { $("avisoDlgIdade").textContent = ""; dlg.showModal(); return; }
  }
  definirModoLocal(true);
  aplicarTela("app");
}
function aoConfirmarIdade() {
  declararMaioridade();
  $("dlgIdade").close();
  usarSemConta();
}

function aoVoltarNoNavegador() {
  if (!precisaLobby()) { aplicarTela("app"); return; }
  aplicarTela(history.state && history.state.movix === "auth" ? "auth" : "lobby");
}

// auth.js avisa quando entra ou sai uma sessão (login, logout, sessão expirada)
function aoMudarSessaoNoLobby(ev) {
  if (ev.detail.logado) {
    definirModoLocal(false);
    if (history.state && history.state.movix === "auth") history.replaceState(null, "");
    aplicarTela("app");
    if (irParaPlanos) { quererPlanos(false); setTimeout(() => { location.hash = "#/planos"; }, 0); }   // depois de o nav.js abrir o Início
  } else if (configOk()) {
    definirModoLocal(false);
    aplicarTela("lobby");
  }
}

/* Preços na tela inicial: só no site e com as vendas ligadas. O app Android não vende o PRO nem aponta para a compra. */
const mostrarPlanosNoLobby = () => typeof MOVIX_CONFIG === "object" && Boolean(MOVIX_CONFIG) && MOVIX_CONFIG.vendas === true && !appNativo();
/* Tocou em "Testar o PRO", abriu #/planos sem login ou foi da tela Planos para o login: depois de entrar, abre a tela Planos.
   Fica guardado por um dia porque o Google e o link de confirmação do e-mail abrem a página de novo. */
const CHAVE_IR_PLANOS = "movix:ir-planos", IR_PLANOS_VALIDADE_MS = 24 * 3600000;
let irParaPlanos = (() => { try { const idade = Date.now() - Number(localStorage.getItem(CHAVE_IR_PLANOS) || NaN); return idade >= 0 && idade < IR_PLANOS_VALIDADE_MS; } catch (erro) { return false; } })();
function quererPlanos(sim) {
  irParaPlanos = sim;
  try { if (sim) localStorage.setItem(CHAVE_IR_PLANOS, String(Date.now())); else localStorage.removeItem(CHAVE_IR_PLANOS); } catch (erro) { /* vale só nesta página */ }
}

function iniciarLobby() {
  document.querySelectorAll("#lobby [data-so-venda]").forEach((e) => { e.hidden = !mostrarPlanosNoLobby(); });
  $("lobbyVerPlanos").addEventListener("click", () => $("lobbyPlanos").scrollIntoView({ block: "start", behavior: "smooth" }));
  $("lobbyEntrar").addEventListener("click", () => abrirAuth("entrar"));
  $("lobbyCriar").addEventListener("click", () => { quererPlanos(false); abrirAuth("criar"); });
  $("lobbyCriarFim").addEventListener("click", () => { quererPlanos(false); abrirAuth("criar"); });
  $("lobbyComecarFree").addEventListener("click", () => { quererPlanos(false); abrirAuth("criar"); });
  $("lobbyQueroPro").addEventListener("click", () => { quererPlanos(true); abrirAuth("criar"); });
  document.querySelector("#planoVisitante a").addEventListener("click", () => quererPlanos(true));
  $("lobbyLocal").addEventListener("click", usarSemConta);
  $("btnDlgIdadeSim").addEventListener("click", aoConfirmarIdade);
  $("btnDlgIdadeNao").addEventListener("click", () => { $("avisoDlgIdade").textContent = "O Movix é destinado a pessoas com 18 anos ou mais."; });
  $("btnDlgIdadeVoltar").addEventListener("click", () => $("dlgIdade").close());
  $("authVoltar").addEventListener("click", voltarParaLobby);
  document.addEventListener("movix:auth", aoMudarSessaoNoLobby);
  window.addEventListener("popstate", aoVoltarNoNavegador);
  aplicarTela(telaInicial());
  if (autenticado() && irParaPlanos) { quererPlanos(false); location.hash = "#/planos"; }   // entrou antes de este arquivo carregar, ou a página recarregou no espaço da conta
  if (precisaLobby() && !window.__movixLinkEmail && location.hash === "#/planos" && !$("lobbyPlanos").hidden) {   // link direto para os planos
    quererPlanos(true);
    requestAnimationFrame(() => $("lobbyPlanos").scrollIntoView({ block: "start", behavior: "instant" }));
  }
}

iniciarLobby();
