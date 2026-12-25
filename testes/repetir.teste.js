"use strict";
/* Repetir um lançamento: preenche o formulário com a data de hoje e só grava quando a pessoa registra. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const MOVS = "motograna:movimentacoes";
const LISTA = [
  { id: "a", tipo: "despesa", valor: 32.5, categoria: "Alimentação", descricao: "Almoço", data: "2026-01-10" },
  { id: "b", tipo: "ganho", valor: 90, categoria: "Entregas", descricao: "Turno", data: "2026-01-09", origem: { tipo: "turno", id: "t1" } },
  { id: "c", tipo: "despesa", valor: 50, categoria: "Combustível", descricao: "Gasolina antiga", data: "2026-01-08" }
];
const com = async (f) => { const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), [MOVS]: LISTA } }); a.w.Element.prototype.scrollIntoView = () => {}; try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const botao = (a, nome) => [...a.w.document.querySelectorAll("#listaHistorico .btn-repetir")].find((b) => b.getAttribute("aria-label") === "Repetir " + nome);

test("preenche tudo, com a data de hoje, sem gravar nada", () => com((a, $) => {
  botao(a, "Almoço").click();
  assert.deepEqual([$("descricao").value, $("categoria").value, $("valor").value, $("data").value, a.ev("tipoSelecionado()")], ["Almoço", "Alimentação", "32.5", a.ev("dataParaTexto(new Date())"), "despesa"]);
  assert.equal(a.json("movimentacoes").length, 3); assert.equal(a.w.document.activeElement.id, "valor");
}));
test("ao registrar, entra um novo e o original não muda", () => com(async (a, $) => {
  botao(a, "Almoço").click(); $("valor").value = "28"; await a.ev("aoEnviarFormulario({ preventDefault() {} })");
  const m = a.json("movimentacoes"), novo = m.find((x) => !["a", "b", "c"].includes(x.id));
  assert.equal(m.length, 4); assert.deepEqual([novo.valor, novo.descricao, novo.categoria, novo.tipo], [28, "Almoço", "Alimentação", "despesa"]); assert.deepEqual(m.find((x) => x.id === "a"), LISTA[0]);
}));
test("o que veio de outra tela não tem Repetir; categoria que saiu da lista pede conferência", () => com((a, $) => {
  assert.equal(botao(a, "Turno"), undefined); botao(a, "Gasolina antiga").click(); assert.notEqual($("categoria").value, ""); assert.match(a.w.document.body.textContent, /Confira a categoria e o valor/);
}));
