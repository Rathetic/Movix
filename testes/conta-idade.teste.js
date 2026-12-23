"use strict";
/* Confirmação do e-mail (reenvio e destino do link) e declaração de 18 anos ou mais. O servidor de contas é simulado. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, RAIZ } = require("./_app");
const { SupabaseFake } = require("./_supabase_fake");
const CHAVE = "movix:idade", ler = (n) => fs.readFileSync(path.join(RAIZ, n), "utf8");

// respostas: { "/signup": () => [status, corpo] }; guarda cada pedido de conta
function servidorDeContas(respostas = {}) {
  const base = new SupabaseFake(), pedidos = [];
  const original = base.fetch.bind(base);
  base.fetch = async (url, o) => {
    const u = new URL(url), rota = u.pathname.replace("/auth/v1", "");
    if (!respostas[rota]) return original(url, o);
    pedidos.push({ rota, destino: u.searchParams.get("redirect_to"), corpo: JSON.parse(o.body) });
    const r = respostas[rota](); if (r === "rede") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(r[1]), { status: r[0], headers: { "Content-Type": "application/json", ...(r[2] || {}) } });
  };
  return Object.assign(base, { pedidosConta: pedidos });
}
const novaConta = () => [200, { id: "u9", email: "a@b.com" }];               // servidor que exige confirmação: sem sessão
const caso = (nome, fn, op = {}) => test("conta e idade: " + nome, async () => {
  const servidor = servidorDeContas(op.respostas);
  const app = await criarApp({ carregarSync: false, backup: null, servidor, sessao: op.logado ? servidor.usuario("u1") : null, seed: { ...SEED_BASE(), ...(op.seed || {}) } });
  const $ = (id) => app.w.document.getElementById(id), clicar = (id) => $(id).click();
  const enviar = async () => { $("formAuth").dispatchEvent(new app.w.Event("submit", { cancelable: true })); await app.espera(40); };
  const preencher = (d = {}) => { $("authEmail").value = d.email || "A@b.com"; $("authSenha").value = d.senha || "senha1234"; $("authConfirmar").value = d.senha || "senha1234"; };
  try { if (op.lobby) app.ev(ler("lobby.js")); await app.espera(20); await fn({ app, $, clicar, enviar, preencher, pedidos: servidor.pedidosConta, msg: () => $("mensagemAuth").textContent }); } finally { app.fechar(); }
});

/* ---------- cadastro ---------- */
caso("criar conta exige a declaração, que começa desmarcada, e nada é enviado sem ela", async ({ app, $, enviar, preencher, pedidos, msg }) => {
  assert.equal($("campoIdadeAuth").hidden, true, "não aparece em Entrar"); app.ev('definirModoAuth("criar")');
  assert.equal($("campoIdadeAuth").hidden, false); assert.equal($("authIdade").checked, false);
  preencher(); await enviar(); assert.equal(pedidos.length, 0); assert.match(msg(), /18 anos/); assert.equal(app.ls(CHAVE), null);
}, { respostas: { "/signup": novaConta } });
caso("com a declaração, a conta é criada, a resposta fica só no aparelho e a caixa volta desmarcada", async ({ app, $, enviar, preencher, pedidos }) => {
  app.ev('definirModoAuth("criar")'); preencher(); $("authIdade").checked = true; await enviar();
  assert.equal(pedidos.length, 1); assert.deepEqual(pedidos[0].corpo, { email: "a@b.com", password: "senha1234", data: {} }, "nenhum dado de idade vai ao servidor");
  const r = app.lsJson(CHAVE); assert.equal(r.maior18, true); assert.deepEqual(Object.keys(r).sort(), ["em", "maior18"]); assert.ok(Math.abs(Date.parse(r.em) - Date.now()) < 60000);
  assert.equal($("authIdade").checked, false); assert.equal(app.ev("modoAuth"), "entrar"); assert.equal($("btnAuth").textContent, "Entrar", "o botão acompanha a aba");
}, { respostas: { "/signup": novaConta } });
caso("cadastro recusado não registra a declaração", async ({ app, $, enviar, preencher }) => {
  app.ev('definirModoAuth("criar")'); preencher(); $("authIdade").checked = true; await enviar(); assert.equal(app.ls(CHAVE), null);
}, { respostas: { "/signup": () => [429, { error_code: "over_email_send_rate_limit" }] } });
caso("entrar não pede a declaração", async ({ app, enviar, preencher, pedidos }) => {
  preencher(); await enviar(); assert.equal(pedidos.length, 1); assert.ok(app.ls("movix:sessao"));
}, { respostas: { "/token": () => [200, { access_token: "a", refresh_token: "r", expires_in: 3600, user: { id: "u1", email: "a@b.com" } }] } });

/* ---------- confirmação do e-mail ---------- */
caso("depois do cadastro aparece o reenvio, com espera de 1 minuto", async ({ app, $, clicar, enviar, preencher, pedidos }) => {
  assert.equal($("btnReenviar").hidden, true); app.ev('definirModoAuth("criar")'); preencher(); $("authIdade").checked = true; await enviar();
  assert.equal($("btnReenviar").hidden, false); assert.equal($("btnReenviar").disabled, true); assert.match($("btnReenviar").textContent, /\d+ s/);
  clicar("btnReenviar"); app.ev("aoReenviar()"); await app.espera(20); assert.equal(pedidos.filter((p) => p.rota === "/resend").length, 0, "a espera vale mesmo sem o botão");
}, { respostas: { "/signup": novaConta, "/resend": () => [200, {}] } });
caso("entrar sem ter confirmado oferece o reenvio; a resposta não revela se a conta existe", async ({ $, clicar, app, enviar, preencher, pedidos, msg }) => {
  preencher(); await enviar(); assert.match(msg(), /Confirme seu e-mail/); assert.equal($("btnReenviar").disabled, false);
  clicar("btnReenviar"); await app.espera(30); const p = pedidos.find((x) => x.rota === "/resend");
  assert.deepEqual(p.corpo, { type: "signup", email: "a@b.com" }); assert.match(msg(), /^Se /); assert.equal($("btnReenviar").disabled, true);
  app.ev('definirModoAuth("criar")'); assert.equal($("btnReenviar").hidden, true); assert.equal($("mensagemAuth").textContent, "");
}, { respostas: { "/token": () => [400, { error_code: "email_not_confirmed", msg: "Email not confirmed" }], "/resend": () => [200, {}] } });
caso("reenvio sem e-mail válido não chama o servidor", async ({ app, $, pedidos, msg }) => {
  $("authEmail").value = "x"; await app.ev("aoReenviar()"); assert.equal(pedidos.length, 0); assert.match(msg(), /e-mail/);
}, { respostas: { "/resend": () => [200, {}] } });
caso("sem internet, o reenvio avisa e pode ser repetido na hora", async ({ app, $, msg }) => {
  $("authEmail").value = "a@b.com"; await app.ev("aoReenviar()"); assert.match(msg(), /Sem conexão/); assert.equal($("btnReenviar").disabled, false);
}, { respostas: { "/resend": () => "rede" } });
caso("limite do servidor: avisa e respeita a espera", async ({ app, $, msg }) => {
  $("authEmail").value = "a@b.com"; await app.ev("aoReenviar()"); assert.match(msg(), /Limite de e-mails/); assert.equal($("btnReenviar").disabled, true);
}, { respostas: { "/resend": () => [429, { error_code: "over_email_send_rate_limit" }] } });
caso("outro erro de entrada não oferece reenvio", async ({ $, enviar, preencher }) => {
  preencher(); await enviar(); assert.equal($("btnReenviar").hidden, true);
}, { respostas: { "/token": () => [400, { error_code: "invalid_credentials" }] } });
caso("no site o link volta para o próprio site; no Android não usa o endereço interno do app", async ({ app, $, pedidos }) => {
  $("authEmail").value = "a@b.com"; await app.ev("aoReenviar()"); await app.ev("aoEsqueciSenha()");
  app.w.Capacitor = { isNativePlatform: () => true }; app.ev("reenvioLiberadoEm = 0"); await app.ev("aoReenviar()"); await app.ev("aoEsqueciSenha()");
  assert.deepEqual(pedidos.map((p) => p.destino), ["http://localhost/index.html", "http://localhost/index.html", null, null]);
}, { respostas: { "/resend": () => [200, {}], "/recover": () => [200, {}] } });

/* ---------- quem já usa o app ---------- */
caso("quem já usa vê o pedido no Início, sem janela e sem perder nada; confirmar uma vez basta", async ({ app, $, clicar }) => {
  const antes = app.ls("motograna:veiculos"); assert.equal($("blocoIdade").hidden, false); assert.equal(app.w.document.querySelectorAll("dialog[open]").length, 0);
  clicar("btnIdadeSim"); assert.equal($("blocoIdade").hidden, true); assert.equal(app.lsJson(CHAVE).maior18, true); assert.equal(app.ls("motograna:veiculos"), antes);
  app.ev("renderizarConta()"); assert.equal($("blocoIdade").hidden, true);
}, { logado: true });
caso("com a declaração já feita, o pedido não aparece", async ({ $ }) => { assert.equal($("blocoIdade").hidden, true); }, { seed: { [CHAVE]: { maior18: true, em: "2026-12-23T00:00:00.000Z" } } });
caso("resposta guardada danificada pede de novo, sem erro", async ({ $ }) => { assert.equal($("blocoIdade").hidden, false); }, { seed: { [CHAVE]: "{quebrado" } });
caso("menor de 18: explica, não apaga nem guarda a resposta e deixa exportar os dados", async ({ app, $, clicar }) => {
  const antes = JSON.stringify(Object.entries(app.w.localStorage)); clicar("btnIdadeNao");
  assert.equal($("blocoIdade").hidden, false); assert.match($("textoIdade").textContent, /18 anos ou mais/); assert.equal($("linkIdadeBackup").hidden, false); assert.equal($("linkIdadeBackup").getAttribute("href"), "#/backup");
  assert.equal(JSON.stringify(Object.entries(app.w.localStorage)), antes);
}, { logado: true });
caso("com turno aberto o pedido não abre janela nem mexe no turno", async ({ app, $ }) => {
  assert.equal($("blocoIdade").hidden, false); assert.equal(app.w.document.querySelectorAll("dialog[open]").length, 0); assert.ok(app.json("turnoAtual").inicio);
}, { seed: { "motograna:turnoAtual": { inicio: Date.now() - 60000, pausas: [], veiculoId: "v1", gps: { m: 0, ult: null, lacuna: false } } } });

/* ---------- usar sem conta ---------- */
caso("usar sem conta pergunta antes; confirmar entra", async ({ app, $, clicar }) => {
  clicar("lobbyLocal"); assert.equal($("dlgIdade").open, true); assert.equal(app.ls("movix:modo-local"), null);
  clicar("btnDlgIdadeSim"); assert.equal($("dlgIdade").open, false); assert.equal(app.ls("movix:modo-local"), "1"); assert.equal(app.lsJson(CHAVE).maior18, true); assert.equal($("blocoIdade").hidden, true);
}, { lobby: true });
caso("usar sem conta: menor de 18 não entra e nada é guardado", async ({ app, $, clicar }) => {
  clicar("lobbyLocal"); clicar("btnDlgIdadeNao"); assert.equal(app.ls("movix:modo-local"), null); assert.equal(app.ls(CHAVE), null); assert.match($("avisoDlgIdade").textContent, /18 anos ou mais/);
  clicar("btnDlgIdadeVoltar"); assert.equal($("dlgIdade").open, false); assert.equal(app.w.document.documentElement.classList.contains("lobby-ativo"), true);
  clicar("lobbyLocal"); assert.equal($("avisoDlgIdade").textContent, "", "ao reabrir, a janela começa limpa");
}, { lobby: true });
caso("quem já declarou entra direto sem conta", async ({ app, $, clicar }) => {
  clicar("lobbyLocal"); assert.equal($("dlgIdade").open, false); assert.equal(app.ls("movix:modo-local"), "1");
}, { lobby: true, seed: { [CHAVE]: { maior18: true, em: "2026-12-23T00:00:00.000Z" } } });
test("conta e idade: a cópia em www é igual e a declaração não entra no backup", () => {
  ["auth.js", "lobby.js", "style.css"].forEach((n) => assert.equal(ler(n), ler("www/" + n), n));
  ["script.js", "backup-local.js", "sync.js"].forEach((n) => assert.ok(!ler(n).includes(CHAVE), n));
});
