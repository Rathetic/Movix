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
const enviar = async (a, $, campos) => { Object.entries(campos).forEach(([id, v]) => { $(id).value = v; }); $("formConta").dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await new Promise((r) => setTimeout(r, 15)); await a.quieto(); };
test("financiamento em andamento: numera a partir da próxima parcela e mostra quantas faltam", () => com(async (a, $) => {
  const mes = a.json("dataParaTexto(new Date()).slice(0, 7)"), base = { contaNome: "Moto", contaCategoria: F, contaValor: "650", contaDia: "10", contaInicio: mes };
  await enviar(a, $, { ...base, contaPagas: "20" }); assert.match($("mensagemConta").textContent, /total de parcelas/);
  await enviar(a, $, { ...base, contaVezes: "20", contaPagas: "20" }); assert.match($("mensagemConta").textContent, /menos que o total/);
  await enviar(a, $, { ...base, contaVezes: "48", contaPagas: "1.5" }); assert.match($("mensagemConta").textContent, /número inteiro/); assert.equal(a.json("extras.contas.length"), 0);
  await enviar(a, $, { ...base, contaVezes: "48", contaPagas: "20" });
  assert.equal(a.json("extras.contas[0].inicio"), a.json(`somarMeses("${mes}", -20)`)); assert.equal(a.json("itemExtraValido('contas', extras.contas[0])"), true);
  const abertas = $("listaContasAbertas").querySelectorAll(".item"); assert.equal(abertas.length, 1); assert.match(abertas[0].textContent, /Moto 21\/48/);
  assert.match($("listaContas").textContent, /20 de 48 • faltam 28 parcelas, R\$\s18\.200,00, até/); assert.equal(a.json("movimentacoes").filter((m) => m.categoria === F).length, 0);
  await a.ev(`lancarConta(extras.contas[0].id, "${mes}", 650, "${mes}-10")`); assert.match($("listaContas").textContent, /21 de 48 • faltam 27 parcelas/);
}));
test("a última parcela lançada encerra a conta", () => com(async (a, $) => {
  const mes = a.json("dataParaTexto(new Date()).slice(0, 7)");
  await enviar(a, $, { contaNome: "Moto", contaCategoria: F, contaValor: "650", contaDia: "10", contaInicio: mes, contaVezes: "2", contaPagas: "1" });
  assert.match($("listaContas").textContent, /1 de 2 • falta 1 parcela/); await a.ev(`lancarConta(extras.contas[0].id, "${mes}", 650, "${mes}-10")`); assert.match($("listaContas").textContent, /Todas as parcelas resolvidas/);
}));
test("Histórico separado por dia, com o que entrou e saiu em cada um", async () => {
  const hoje = new Date(), d = (n) => { const x = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - n); return [x.getFullYear(), String(x.getMonth() + 1).padStart(2, "0"), String(x.getDate()).padStart(2, "0")].join("-"); };
  const m = (id, tipo, categoria, valor, data) => ({ id, descricao: id, tipo, categoria, valor, data });
  const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), "motograna:movimentacoes": [m("a", "ganho", "iFood", 100, d(0)), m("b", "ganho", "99", 50.5, d(0)), m("c", "despesa", "Alimentação", 20, d(0)), m("e", "ganho", "99", 30, d(1)), m("f", "ganho", "99", 5, "2024-02-29")] } });
  const dias = [...a.w.document.querySelectorAll("#listaHistorico .dia-historico")].map((x) => x.textContent.replace(/\s/g, " "));
  assert.match(dias[0], /^Hoje, .*\+ R\$ 150,50- R\$ 20,00$/); assert.match(dias[1], /^Ontem, .*\+ R\$ 30,00$/); assert.match(dias[2], /^Quinta, 29\/02\/2024/); assert.equal(dias.length, 3); a.fechar();
});
