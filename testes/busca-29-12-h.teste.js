/* Busca de 29/12 (8ª): avisos do Início em dia com a meta e o backup, Cofrinho sem movimento de zero, frase do Início com gasto pessoal
   e motivo certo na página de excluir a conta. App REAL no jsdom, rede simulada. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom"), { criarApp, SEED_BASE } = require("./_app");
const d = new Date(), hoje = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const com = (seed, f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, comTelas: true, seed: { ...SEED_BASE(), ...seed } }), $ = (id) => a.w.document.getElementById(id);
  try { await f(a, $); } finally { a.fechar(); }
};
const mov = (n, extra) => Array.from({ length: n }, (_, i) => ({ id: "m" + i, tipo: "ganho", categoria: "Outros", descricao: "x", valor: 10, data: hoje, ...extra }));

test("salvar ou tirar a meta semanal muda o aviso do Início na hora", com({}, async (a, $) => {
  $("campoMeta").value = "500"; await a.ev("aoSalvarMeta()"); assert.match($("listaAlertas").textContent, /Meta semanal.*500,00/);
  $("campoMeta").value = ""; await a.ev("aoSalvarMeta()"); assert.doesNotMatch($("listaAlertas").textContent, /Meta semanal/);
}));

test("gerar o backup tira do Início o aviso que pedia para guardar uma cópia", com({ "motograna:movimentacoes": mov(20) }, async (a, $) => {
  assert.match($("listaAlertas").textContent, /Guarde uma cópia/);
  a.w.URL.createObjectURL = () => "blob:x"; a.w.URL.revokeObjectURL = () => {}; a.w.HTMLAnchorElement.prototype.click = () => {};
  await a.ev("exportarBackup()"); assert.doesNotMatch($("listaAlertas").textContent, /Guarde uma cópia/);
  assert.equal($("mensagemBackup").textContent, "Backup exportado com 20 movimentações.");
  a.ev("movimentacoes.length = 1"); await a.ev("exportarBackup()"); assert.equal($("mensagemBackup").textContent, "Backup exportado com 1 movimentação.");
}));

test("Cofrinho não diz que guardou um valor que vira zero", com({ "motograna:objetivos": [{ id: "o1", nome: "Moto", meta: 100, guardado: 5 }] }, async (a, $) => {
  for (const sinal of [1, -1]) { await a.ev("movimentarObjetivo('o1', " + sinal + ", 0.004)"); assert.match($("mensagemCofrinho").textContent, /maior que zero/); }
  await a.ev("movimentarObjetivo('o1', 1, 0.01)"); assert.equal(a.ev("extras.objetivos[0].guardado"), 5.01); assert.equal($("mensagemCofrinho").textContent, "");
}));

test("só gasto pessoal no dia: o Início não diz que nada foi registrado", com({ "motograna:movimentacoes": mov(1, { tipo: "despesa", categoria: "Moradia", valor: 80 }) }, async (a, $) => {
  assert.equal(a.ev("calcularTotais().pessoais"), 80);
  assert.match($("olaFrase").textContent, /^Do trabalho, nada registrado hoje\. De gastos pessoais, R\$\s80,00\.$/);
}));

// Página de excluir a conta, com a resposta do servidor escolhida
async function entrarNaExclusao(status, json) {
  const raiz = path.join(__dirname, ".."), dom = new JSDOM(fs.readFileSync(path.join(raiz, "excluir-conta.html"), "utf8").replace(/<script[\s\S]*?<\/script>/g, ""), { runScripts: "outside-only", url: "https://exemplo.test/excluir-conta.html" }), w = dom.window;
  w.fetch = async () => ({ status, ok: status < 400, json: async () => json });
  w.eval('var MOVIX_CONFIG = { supabaseUrl: "https://nuvem.test", supabaseAnonKey: "sb_publishable_x" };\n' + fs.readFileSync(path.join(raiz, "excluir-conta.js"), "utf8"));
  const $ = (id) => w.document.getElementById(id);
  $("email").value = "ana@exemplo.com"; $("senha").value = "certa123"; $("formEntrar").dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
  await new Promise((r) => setTimeout(r, 30));
  const t = $("mensagemEntrar").textContent; w.close(); return t;
}
test("excluir a conta: só diz que a senha está errada quando ela está", async () => {
  assert.match(await entrarNaExclusao(400, { error_code: "invalid_credentials" }), /^E-mail ou senha incorretos/);
  assert.match(await entrarNaExclusao(400, { error_code: "email_not_confirmed" }), /Confirme seu e-mail/);
  assert.match(await entrarNaExclusao(429, { error_code: "over_request_rate_limit" }), /Muitas tentativas/);
  assert.match(await entrarNaExclusao(503, null), /Não foi possível entrar agora/);
});
