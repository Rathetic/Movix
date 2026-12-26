"use strict";
/* Listas em partes: nenhuma lista esconde registro antigo, e a tela abre com poucos. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const dia = (i) => new Date(Date.UTC(2026, 0, 1) - i * 864e5).toISOString().slice(0, 10);
const ATEND = Array.from({ length: 75 }, (_, i) => ({ id: "a" + String(i).padStart(3, "0"), nome: "Corte " + i, valor: 40, precoTabela: 40, desconto: 0, data: dia(i) }));
const com = async (n, f) => { const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), "motograna:atendimentos": ATEND.slice(0, n) } }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const itens = ($) => [...$("listaAtendimentos").querySelectorAll(":scope > .item")];
const mais = ($) => $("listaAtendimentos").querySelector(".mais-historico button");

test("abre com 10, avisa quantos são e chega até o mais antigo", () => com(75, (a, $) => {
  assert.equal(itens($).length, 10);
  assert.match($("listaAtendimentos").textContent, /Mostrando 10 de 75\./);
  mais($).click(); assert.equal(itens($).length, 30);
  assert.ok(itens($)[10].contains(a.w.document.activeElement), "o foco vai para o primeiro que apareceu");
  while (mais($)) mais($).click();
  assert.equal(itens($).length, 75); assert.match(itens($)[74].textContent, /Corte 74/);
}));
test("redesenhar a lista não fecha o que a pessoa abriu", () => com(75, (a, $) => {
  mais($).click(); a.ev("renderizarServicos()"); assert.equal(itens($).length, 30);
}));
test("com até 10 registros não aparece o botão", () => com(10, (a, $) => { assert.equal(itens($).length, 10); assert.equal(mais($), null); }));
