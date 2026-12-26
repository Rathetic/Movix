"use strict";
/* Registro rápido no Início, busca da Ajuda e Central de alertas sem repetição. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const com = async (f) => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: SEED_BASE() }), $ = (id) => a.w.document.getElementById(id), j = $("dlgRegistrar");
  j.showModal = () => { j.open = true; }; j.close = () => { j.open = false; j.dispatchEvent(new a.w.Event("close")); };
  try { await f(a, $, j); } finally { a.fechar(); }
};
const espera = () => new Promise((r) => setTimeout(r, 60));
test("registra sem sair do Início e devolve o formulário ao Financeiro", () => com(async (a, $, j) => {
  const casa = $("formMovimentacao").parentElement, antes = a.ev("movimentacoes.length");
  $("btnRegistrarAqui").click(); assert.equal(j.open, true); assert.equal($("formMovimentacao").closest("dialog"), j);
  const enviar = () => $("formMovimentacao").dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true }));
  enviar(); await espera(); assert.equal(j.open, true, "com erro, continua aberto"); assert.ok($("mensagemErro").textContent);
  $("valor").value = "25.5"; enviar(); await espera();
  assert.equal(a.ev("movimentacoes.length"), antes + 1); assert.equal(j.open, false); assert.equal($("formMovimentacao").parentElement, casa);
}));
test("cancelar mantém o que foi digitado, e trocar de página fecha", () => com(async (a, $, j) => {
  $("btnRegistrarAqui").click(); $("valor").value = "40"; $("btnRegistrarFechar").click();
  assert.equal(j.open, false); assert.equal($("valor").value, "40"); assert.equal($("mensagemErro").textContent, "");
  $("btnRegistrarAqui").click(); a.w.dispatchEvent(new a.w.Event("hashchange")); assert.equal(j.open, false);
}));
test("a busca da Ajuda ignora acentos e avisa quando não acha", () => com((a, $) => {
  const buscar = (t) => { $("buscaAjuda").value = t; $("buscaAjuda").dispatchEvent(new a.w.Event("input")); return [...a.w.document.querySelectorAll(".ajuda-item:not(.fora-da-busca)")]; };
  const todas = buscar("").length, achadas = buscar("COMBUSTIVEL"); assert.ok(achadas.length > 0 && achadas.length < todas);
  achadas.forEach((i) => assert.match(i.textContent, /combustível/i));
  assert.equal(buscar("xyzxyz").length, 0); assert.match($("semRespostaAjuda").textContent, /Nada encontrado/);
  assert.equal(buscar(" ").length, todas); assert.equal($("semRespostaAjuda").textContent, "");
}));
test("sem nada para avisar, a Central de alertas some", () => com((a, $) => {
  a.ev("metaSemanal = 0; metaMensal = 0; renderizarAlertas()");
  assert.equal($("sec-alertas").hidden, $("listaAlertas").children.length === 0); assert.doesNotMatch($("listaAlertas").textContent, /Resumo d/);
}));
