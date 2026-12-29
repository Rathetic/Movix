"use strict";
/* Busca de 29/12 (tarde): sessão e turno com duas janelas abertas, e link de nova senha vencido. O outro lado é simulado gravando no aparelho e
   disparando "storage"; com duas janelas de verdade: testes/duas_janelas_chromium.js. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const HORA = () => Math.floor(Date.now() / 1000) + 3600, SESSAO = "movix:sessao", TURNO = "motograna:turnoAtual", ENCERRADO = "motograna:turnoEncerrado";
const caso = (nome, fn, op = {}) => test("duas janelas: " + nome, async () => {
  const servidor = new SupabaseFake(), original = servidor.fetch.bind(servidor), pedidos = [], auth = op.auth || (() => [200, {}]);
  servidor.fetch = async (url, o) => {
    if (!url.includes("/auth/v1/")) return original(url, o);
    pedidos.push(o.body ? JSON.parse(o.body) : {}); const [st, c] = await auth(url, app);
    return new Response(JSON.stringify(c), { status: st, headers: { "Content-Type": "application/json" } });
  };
  let app = await criarApp({ carregarSync: false, backup: null, servidor, sessao: op.visitante ? null : { ...servidor.usuario("u1"), expires_at: HORA() }, seed: { ...SEED_BASE(), ...(op.seed || {}) } });
  const gravar = (k, v) => { const ls = app.w.localStorage, t = v === null ? null : typeof v === "string" ? v : JSON.stringify(v); t === null ? ls.removeItem(k) : ls.setItem(k, t); };
  const avisar = (k) => app.w.dispatchEvent(new app.w.StorageEvent("storage", { key: k, newValue: app.ls(k), storageArea: app.w.localStorage }));
  try { await app.espera(20); await fn({ app, pedidos, gravar, avisar }); } finally { app.fechar(); }
});
const outra = (n, usuario = "u1") => ({ access_token: "at-" + n, refresh_token: "rt-" + n, expires_at: HORA() + 60, user: { id: usuario, email: usuario + "@x.com", nome: "" } });

caso("quem ficou para trás usa a sessão já renovada, sem gastar o token antigo", async ({ app, pedidos, gravar }) => {
  gravar(SESSAO, outra("novo")); assert.equal(await app.ev("renovarSessao()"), true);
  assert.deepEqual([app.ev("sessao.refresh_token"), pedidos.length], ["rt-novo", 0]);
});
caso("recusa do servidor não encerra a conta se outra janela renovou no mesmo instante", async ({ app, pedidos }) => {
  assert.equal(await app.ev("renovarSessao()"), true); assert.equal(pedidos.length, 1);
  assert.equal(app.ev("sessao.refresh_token"), "rt-corrida"); assert.equal(app.lsJson(SESSAO).refresh_token, "rt-corrida");
}, { auth: (url, app) => { app.w.localStorage.setItem(SESSAO, JSON.stringify(outra("corrida"))); return [400, { error_code: "refresh_token_already_used" }]; } });
caso("recusa de verdade continua encerrando a sessão, e sessão de outra pessoa ou mais velha não é usada", async ({ app, gravar }) => {
  const minha = app.ls(SESSAO);
  gravar(SESSAO, outra("x", "u2")); assert.equal(app.ev("adotarSessaoRenovada()"), false);
  gravar(SESSAO, { ...outra("x"), expires_at: 5 }); assert.equal(app.ev("adotarSessaoRenovada()"), false);
  gravar(SESSAO, minha); assert.equal(await app.ev("renovarSessao()"), false); assert.equal(app.ev("sessao"), null); assert.equal(app.ls(SESSAO), null);
}, { auth: () => [400, { error_code: "refresh_token_not_found" }] });
caso("sair e entrar na outra janela valem nesta", async ({ app, gravar, avisar }) => {
  gravar(SESSAO, null); avisar(SESSAO); assert.equal(app.ev("sessao"), null);
  gravar(SESSAO, outra("volta")); avisar(SESSAO); assert.equal(app.ev("sessao.refresh_token"), "rt-volta");
});
const T = (extra = {}) => ({ inicio: Date.now() - 3600000, pausas: [], veiculoId: "v1", gps: { m: 500, ult: null, lacuna: false }, ...extra });
caso("turno encerrado na outra janela não volta nem é registrado de novo", async ({ app, gravar, avisar }) => {
  assert.ok(app.ev("turnoAtual"));
  gravar(TURNO, null); app.ev("salvarGps(true)"); assert.equal(app.ls(TURNO), null, "nem se o GPS gravar antes de o aviso chegar"); assert.equal(app.ev("turnoAtual"), null);
  gravar(ENCERRADO, { id: "t9", inicio: Date.now() - 3600000, fim: Date.now(), pausaMin: 0, veiculoId: "v1" }); avisar(ENCERRADO); assert.equal(app.ev("turnoEncerrado.id"), "t9");
  gravar(ENCERRADO, null); avisar(ENCERRADO); assert.equal(app.ev("turnoEncerrado"), null);
}, { seed: { [TURNO]: T({ semGps: true }) } });
caso("turno que este aparelho nunca conseguiu gravar não é descartado", async ({ app }) => {
  app.ev("turnoAtual = { inicio: 5, pausas: [], gps: normalizarGps({ m: 10 }) }; turnoNoAparelho = false; salvarGps(true)"); assert.equal(app.ev("turnoAtual.inicio"), 5); assert.equal(app.lsJson(TURNO).gps.m, 10);
});
caso("link de nova senha que venceu com a tela aberta explica e volta ao formulário de entrar", async ({ app }) => {
  const $ = (id) => app.w.document.getElementById(id), enviar = async () => { $("formNovaSenha").dispatchEvent(new app.w.Event("submit", { cancelable: true })); await app.espera(30); };
  app.ev('tokenRecuperacao = { tokens: { access_token: "a", refresh_token: "r" }, user: {} }; renderizarConta()');
  $("novaSenha").value = $("novaSenhaConfirmar").value = "senha-nova-1"; await enviar();
  assert.equal($("formNovaSenha").hidden, true); assert.equal($("contaVisitante").hidden, false); assert.match($("mensagemAuth").textContent, /expirado.*não mudou.*Esqueci minha senha/); assert.equal($("novaSenha").value, "");
}, { visitante: true, auth: () => [403, { error_code: "bad_jwt" }] });
