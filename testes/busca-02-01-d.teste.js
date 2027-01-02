/* Busca de 02/01/2027, 9h30: o valor digitado em "Lançar" de uma conta que se repete voltava para o sugerido quando a tela era refeita (nuvem, outra janela), e a despesa entrava errada;
   o KM inicial do primeiro abastecimento sumia do mesmo jeito; "−R$ 0,00" quando os gastos do dia empatavam com os ganhos; turno perdido se o relógio do aparelho voltasse. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, veic } = require("./_app");
const hoje = (() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); })();
const conta = (id, nome, valor) => ({ id, nome, categoria: "Energia", valor, dia: 1, inicio: hoje.slice(0, 7), feitos: {} });
const com = (seed, f) => async () => { const a = await criarApp({ carregarSync: false, backup: null, seed }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const enviar = async (a, form) => { form.dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await a.quieto(); };
const CONTAS = { "motograna:contas": [conta("c1", "Luz", 150), conta("c2", "Internet", 90)] };
const abrir = (a, nome) => [...a.w.document.querySelectorAll("#listaContasAbertas .conta-btn-lancar")].find((b) => b.getAttribute("aria-label").startsWith("Lançar " + nome)).click();

test("lançar conta: o valor e a data digitados continuam quando a tela é refeita, e é o que entra no Financeiro", com(CONTAS, async (a, $) => {
  abrir(a, "Luz"); $("conta-number").focus(); $("conta-number").value = "187.4"; $("conta-date").value = "2026-12-30"; const antigo = $("conta-number");
  a.ev("atualizarTela()");
  assert.notEqual($("conta-number"), antigo, "a tela foi refeita"); assert.equal(a.w.document.activeElement, $("conta-number")); assert.deepEqual([$("conta-number").value, $("conta-date").value], ["187.4", "2026-12-30"]);
  await enviar(a, $("conta-number").form);
  assert.deepEqual(a.json("movimentacoes.map((m) => [m.valor, m.data])"), [[187.4, "2026-12-30"]]);
}));
test("lançar conta: campo apagado continua vazio; outra conta e sugestão nova não herdam o que foi digitado", com(CONTAS, async (a, $) => {
  abrir(a, "Luz"); $("conta-number").value = ""; a.ev("atualizarTela()"); assert.equal($("conta-number").value, "");
  $("conta-number").value = "187.4"; abrir(a, "Internet"); assert.equal($("conta-number").value, "90");
  a.ev("extras.contas.find((c) => c.id === 'c2').valor = 95; atualizarTela()"); assert.equal($("conta-number").value, "95");
}));
test("primeiro abastecimento: o KM inicial digitado não some com a tela refeita, e não passa para outro veículo", com({ "motograna:veiculos": [veic("v1", { kmAtual: 0 }), veic("v2", { kmAtual: 0, apelido: "Carro" })] }, async (a, $) => {
  const campo = $("kmInicialCombDespesa"); assert.equal(campo.readOnly, false);
  campo.value = "1200"; a.ev("atualizarTela()"); assert.equal(campo.value, "1200");
  a.ev("definirVeiculoAtivo(veiculoAtivo === 'v1' ? 'v2' : 'v1'); atualizarExtras()"); assert.equal(campo.value, "");
}));
test("gastos iguais aos ganhos, com centavos: R$ 0,00, sem sinal de menos", com({ "motograna:movimentacoes": [["ganho", "Uber", .3], ["despesa", "Combustível", .1], ["despesa", "Alimentação", .1], ["despesa", "Pedágio", .1]].map(([tipo, categoria, valor], i) => ({ id: "m" + i, tipo, categoria, descricao: categoria, valor, data: hoje })) }, async (a, $) => {
  for (const id of ["resumoDia", "blocoDesempenho"]) { const t = $(id).textContent; assert.match(t, /R\$\s0,00/, id); assert.doesNotMatch(t, /[−-]\s?R\$\s0,00/, id); }
  assert.deepEqual([-0, -.001, -.01, -12.5].map((n) => a.ev("formatarMoeda(" + n + ")").replace(/\s/g, " ")), ["R$ 0,00", "R$ 0,00", "−R$ 0,01", "−R$ 12,50"]);
}));
test("relógio do aparelho acertado para trás no meio do turno: o turno encerrado continua depois de reabrir", com({ "movix:turno-encerrado": "null" }, async (a) => {
  a.ev("turnoAtual = { inicio: Date.now() + 3600000, pausas: [], veiculoId: '', gps: normalizarGps(null) }; salvarTurnoAtual(); aoClicarTurnoPrincipalAgora()"); await a.quieto();
  a.ev("carregarTurnoEncerrado()"); assert.ok(a.json("turnoEncerrado"), "o turno não pode sumir"); assert.equal(a.json("calcularEncerramento(turnoEncerrado)").efetivo, 1);
}));
