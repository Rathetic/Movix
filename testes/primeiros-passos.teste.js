"use strict";
/* Primeiros passos: o guia do Início só aparece para quem está começando e nunca esconde dinheiro registrado. */
const test = require("node:test"); const assert = require("node:assert/strict"); const fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE } = require("./_app");
const d = new Date(), hoje = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const reg = (id, tipo, valor, categoria) => ({ id, descricao: "x", tipo, categoria, valor, data: hoje });
const abrir = (seed = {}) => criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), ...seed } });
const guia = (a) => !a.w.document.getElementById("primeirosPassos").hidden, vazio = (a) => a.w.document.documentElement.classList.contains("sem-registros");
const com = async (seed, f) => { const a = await abrir(seed); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };

test("sem nenhum registro: mostra o guia no lugar dos cartões zerados", () => com({}, (a, $) => {
  assert.ok(guia(a)); assert.ok(vazio(a)); assert.equal($("passosTitulo").textContent, "Vamos começar?");
  for (const id of ["sec-resumo", "sec-situacao", "sec-hoje", "sec-alertas"]) assert.ok($(id).hasAttribute("data-com-registro"), id);
  for (const id of ["blocoIdade", "blocoSumidos", "alertaManutencao", "resumoPessoal"]) assert.ok(!$(id).closest("[data-com-registro]"), "aviso importante continua: " + id);
}));
test("com o primeiro ganho, os valores aparecem e só o passo do gasto fica em aberto", () => com({ "motograna:movimentacoes": [reg("a", "ganho", 50, "iFood")] }, (a, $) => {
  assert.ok(guia(a)); assert.ok(!vazio(a)); assert.ok($("passoGanho").classList.contains("feito")); assert.ok(!$("passoDespesa").classList.contains("feito"));
  assert.match($("passoGanho").querySelector("a").getAttribute("aria-label"), /^Feito: /); assert.match($("olaLucro").textContent, /50,00/);
}));
test("com ganho e gasto, o guia sai sozinho", () => com({ "motograna:movimentacoes": [reg("a", "ganho", 50, "iFood"), reg("b", "despesa", 10, "Alimentação")] }, (a) => { assert.ok(!guia(a)); assert.ok(!vazio(a)); }));
test("quem já usa o app (só ganhos, vários) não vê o guia", () => com({ "motograna:movimentacoes": [1, 2, 3, 4, 5].map((n) => reg("g" + n, "ganho", n, "iFood")) }, (a) => { assert.ok(!guia(a)); assert.ok(!vazio(a)); }));
test("um objetivo guardado já conta como registro: nada some da tela", () => com({ "motograna:objetivos": [{ id: "o1", nome: "Moto", meta: 1000, guardado: 100 }] }, (a) => {
  assert.equal(a.json("extras.objetivos.length"), 1); assert.ok(!vazio(a));
}));
test("pular mostra o Início completo e a escolha fica guardada", async () => {
  await com({}, (a, $) => { $("btnPularPassos").click(); assert.ok(!guia(a)); assert.ok(!vazio(a)); assert.equal(a.ls("movix:passos-pulados"), "1"); });
  await com({ "movix:passos-pulados": "1" }, (a) => { assert.ok(!guia(a)); assert.ok(!vazio(a)); });
});
test("raiz e www têm o mesmo guia", () => {
  const R = path.resolve(__dirname, ".."), bloco = (f) => fs.readFileSync(path.join(R, f), "utf8").split('id="primeirosPassos"')[1].split('<div class="ola-cartoes"')[0];
  assert.equal(bloco("index.html"), bloco("www/index.html"));
});
