"use strict";
/* Financiamento do veículo: categoria de despesa do trabalho no Financeiro, na Garagem e nas contas que se repetem. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const F = "Financiamento do veículo";
const com = async (f) => { const a = await criarApp({ carregarSync: false, backup: null, seed: SEED_BASE() }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const opcoes = (s) => [...s.options].map((o) => o.value);
const escolherDespesa = (a) => { a.w.document.querySelector('#formMovimentacao [name="tipo"][value="despesa"]').checked = true; a.ev("atualizarCategorias()"); };

test("aparece nas três telas; no Financeiro, as outras do veículo continuam só na Garagem", () => com((a, $) => {
  escolherDespesa(a);
  assert.ok(opcoes($("categoria")).includes(F));
  ["Combustível", "Manutenção veicular", "Aluguel do veículo", "Pedágio", "Documentação/IPVA", "Multa"].forEach((c) => assert.ok(!opcoes($("categoria")).includes(c), c));
  assert.ok(opcoes($("despVeicCategoria")).includes(F)); assert.ok(opcoes($("contaCategoria")).includes(F));
}));
test("lançada no Financeiro, sai do lucro do trabalho e aparece na Garagem", () => com(async (a, $) => {
  escolherDespesa(a); $("categoria").value = F; $("valor").value = "650"; $("data").value = "2026-01-10"; $("descricao").value = "";
  const antes = a.json("movimentacoes").length;
  await a.ev("aoEnviarFormulario({ preventDefault() {} })");
  const m = a.json("movimentacoes"), nova = m.find((x) => x.categoria === F);
  assert.equal(m.length, antes + 1); assert.deepEqual([nova.tipo, nova.valor, nova.descricao], ["despesa", 650, F]);
  assert.equal(a.ev(`naturezaDaMovimentacao(movimentacoes.find((x) => x.categoria === "${F}"))`), "profissional");
  assert.match($("listaDespesasVeiculo").textContent, /Financiamento do veículo/);
}));
