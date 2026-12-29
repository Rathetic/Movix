"use strict";
/* Segurança do login (29/12): mensagens que não contam quem tem conta, pausa depois de senhas erradas, exclusão e saída de todos os aparelhos. Servidor simulado. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const ERRADA = () => [400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }], ESPERE = () => [429, { error_code: "over_email_send_rate_limit", msg: "For security purposes, you can only request this after 42 seconds." }];
const caso = (nome, fn, op = {}) => test("segurança do login: " + nome, async () => {
  const servidor = new SupabaseFake(), original = servidor.fetch.bind(servidor), pedidos = [], rotas = op.respostas || {};
  servidor.fetch = async (url, o) => {
    const u = new URL(url), rota = u.pathname.replace("/auth/v1", "").replace("/functions/v1", "");
    if (!rotas[rota]) return original(url, o);
    pedidos.push(rota + u.search); const r = rotas[rota](); if (r === "rede") throw new TypeError("Failed to fetch");
    return new Response(r[1] ? JSON.stringify(r[1]) : null, { status: r[0], headers: { "Content-Type": "application/json" } });
  };
  const app = await criarApp({ carregarSync: false, backup: null, servidor, sessao: op.logado ? servidor.usuario("u1") : null, seed: { ...SEED_BASE(), ...(op.seed || {}) }, confirmar: op.confirmar || (() => true) });
  const $ = (id) => app.w.document.getElementById(id), enviar = async (id = "formAuth") => { $(id).dispatchEvent(new app.w.Event("submit", { cancelable: true, bubbles: true })); await app.espera(30); };
  const entrar = async () => { $("authEmail").value = "a@b.com"; $("authSenha").value = "senha1234"; await enviar(); };
  try { await app.espera(20); await fn({ app, $, enviar, entrar, pedidos, rotas, msg: () => $("mensagemAuth").textContent }); } finally { app.fechar(); }
});
const cadastrar = async ({ app, $, enviar }) => {
  app.ev('definirModoAuth("criar")');
  Object.entries({ authNome: "Ana", authSobrenome: "Souza", authNascimento: "1990-05-20", authEmail: "a@b.com", authSenha: "senha1234", authConfirmar: "senha1234" }).forEach(([k, v]) => { $(k).value = v; });
  await enviar(); return [$("mensagemAuth").textContent, $("mensagemAuth").classList.contains("erro-msg"), $("btnReenviar").hidden, app.ev("modoAuth")];
};

caso("cadastro, recuperação e reenvio respondem igual com ou sem conta", async (c) => {
  const { app, $, rotas, msg } = c, ok = () => [200, { id: "u9" }];
  rotas["/signup"] = ok; const novo = await cadastrar(c);
  for (const r of [() => [422, { error_code: "user_already_exists", msg: "User already registered" }], () => [400, { msg: "User already registered" }], ESPERE]) { rotas["/signup"] = r; assert.deepEqual(await cadastrar(c), novo); }
  rotas["/signup"] = () => [429, { error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }]; assert.match((await cadastrar(c))[0], /Limite de e-mails/, "limite geral: a conta não foi criada, então avisa");
  app.ev('definirModoAuth("entrar")'); $("authEmail").value = "a@b.com";
  const pedir = async (fn) => { await app.ev(fn + "()"); return [msg(), $("mensagemAuth").classList.contains("erro-msg")]; };
  rotas["/recover"] = () => [200, {}]; const link = await pedir("aoEsqueciSenha"); rotas["/recover"] = ESPERE; assert.deepEqual(await pedir("aoEsqueciSenha"), link);
  rotas["/recover"] = () => "rede"; assert.match((await pedir("aoEsqueciSenha"))[0], /Sem conexão/);
  const reenviar = () => { app.ev("reenvioLiberadoEm = 0"); return pedir("aoReenviar"); };
  rotas["/resend"] = () => [200, {}]; const re = await reenviar(); rotas["/resend"] = ESPERE; assert.deepEqual(await reenviar(), re);
}, { respostas: {} });

caso("5 senhas erradas pedem espera, que cresce, continua ao recarregar e termina com a senha certa", async ({ app, entrar, pedidos, rotas, msg, $ }) => {
  for (let i = 0; i < 4; i++) { await entrar(); assert.equal(msg(), "E-mail ou senha incorretos."); }
  await entrar(); assert.match(msg(), /incorretos\. Muitas senhas erradas seguidas\. Espere (30|29) segundos/); assert.equal(pedidos.length, 5);
  await entrar(); assert.match(msg(), /Esqueci minha senha/); assert.equal(pedidos.length, 5, "durante a espera nada vai ao servidor");
  const g = app.ls("movix:tentativas"), t = typeof g === "string" ? JSON.parse(g) : g; assert.deepEqual(Object.keys(t).sort(), ["em", "n"], "sem e-mail nem senha");
  const por = (n, ms) => { app.w.localStorage.setItem("movix:tentativas", JSON.stringify({ n, em: Date.now() - ms })); return Math.round(app.ev("esperaDeTentativas()") / 1000); };
  assert.deepEqual([por(4, 0), por(5, 0), por(6, 0), por(7, 0), por(8, 0), por(9, 0), por(5000, 0), por(5, 31000), por(5, -60000)], [0, 30, 60, 120, 240, 300, 300, 0, 0]);
  por(6, 61000); rotas["/token"] = () => "rede"; await entrar(); assert.equal(app.ev("lerTentativas().n"), 6, "falta de internet não conta");
  rotas["/token"] = () => [200, { access_token: "a".repeat(30), refresh_token: "r", expires_in: 3600, user: { id: "u1", email: "a@b.com" } }]; await entrar();
  assert.equal(app.w.localStorage.getItem("movix:tentativas"), null); assert.equal($("authSenha").value, "");
}, { respostas: { "/token": ERRADA } });

caso("excluir a conta: senha errada conta na mesma espera e a tela diz tudo o que é apagado", async ({ app, $, enviar, pedidos }) => {
  app.ev(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "planos.js"), "utf8")); await app.espera(40);
  const pedir = async () => { $("senhaExclusao").value = "x"; $("confirmaExclusao").checked = true; await enviar("formExcluirConta"); return $("mensagemExclusao").textContent; };
  for (let i = 0; i < 5; i++) assert.match(await pedir(), /Senha incorreta/);
  assert.match(await pedir(), /Espere/); assert.equal(pedidos.length, 5); assert.ok(app.ev("sessao"));
  assert.match($("formExcluirConta").textContent, /clientes e serviços/);
}, { logado: true, respostas: { "/excluir-conta": () => [403, { resultado: "senha_incorreta", mensagem: "Senha incorreta. Nada foi alterado." }] } });

caso("sair de todos os aparelhos: só sai depois do servidor e não mexe nos registros", async ({ app, $, pedidos, rotas }) => {
  const antes = JSON.stringify(app.ls("motograna:movimentacoes")), tocar = async () => { $("btnSairTodos").click(); await app.espera(30); };
  await tocar(); assert.ok(app.ev("sessao"), "sem internet a conta continua aberta"); assert.match($("mensagemSairTodos").textContent, /Nada mudou/); assert.equal($("btnSairTodos").disabled, false);
  rotas["/logout"] = () => [204]; await tocar();
  assert.equal(pedidos.at(-1), "/logout?scope=global"); assert.equal(app.ev("sessao"), null); assert.equal(JSON.stringify(app.ls("motograna:movimentacoes")), antes); assert.equal($("mensagemSairTodos").textContent, "");
}, { logado: true, respostas: { "/logout": () => "rede" } });
caso("sair de todos os aparelhos: desistir não faz nada", async ({ app, $, pedidos }) => { $("btnSairTodos").click(); await app.espera(20); assert.equal(pedidos.length, 0); assert.ok(app.ev("sessao")); }, { logado: true, confirmar: () => false, respostas: { "/logout": () => [204] } });
