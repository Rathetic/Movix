/* Busca de 31/12 (17ª): excluir abastecimento do meio, troca de veículo na Garagem e lembrete com o mesmo nome. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const HOJE = (() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); })();
const el = (a, id) => a.w.document.getElementById(id);
const veiculo = (id, kmAtual) => ({ id, tipo: "Carro", marca: "", modelo: "", ano: "", placa: "", apelido: id, kmAtual });
const abast = (id, kmInicial, kmFinal, litros, data, veiculoId = "v1") => ({ id, data, veiculoId, kmInicial, kmFinal, distancia: kmFinal - kmInicial, litros, consumo: Math.round((kmFinal - kmInicial) / litros * 100) / 100, preco: 6, custo: litros * 6 });
const TRES = [abast("c1", 1000, 1300, 10, "2026-10-01"), abast("c2", 1300, 1400, 10, "2026-10-05"), abast("c3", 1400, 1600, 10, "2026-10-09")];
const abrir = (mais) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:veiculos": [veiculo("v1", 1600), veiculo("v2", 37000)], "motograna:combustivel": TRES, ...mais } });
const c3 = (a) => a.json('(({ kmInicial, kmFinal, distancia, litros, consumo, custo }) => ({ kmInicial, kmFinal, distancia, litros, consumo, custo }))(extras.combustivel.find((c) => c.id === "c3"))');

test("excluir o abastecimento do meio devolve os km ao trecho seguinte, pela Garagem", async () => {
  const a = await abrir();
  try {
    assert.match(a.ev("avisoDoTrecho(extras.combustivel[1])"), /passa a começar em 1\.300 km/);
    await a.ev('removerExtra("combustivel", "c2")');
    assert.deepEqual(c3(a), { kmInicial: 1300, kmFinal: 1600, distancia: 300, litros: 10, consumo: 30, custo: 60 });
    assert.equal(a.lsJson("motograna:combustivel").find((c) => c.id === "c3").kmInicial, 1300);
  } finally { a.fechar(); }
});

test("o mesmo ao excluir a despesa dele no Histórico, com aviso na pergunta", async () => {
  const a = await abrir({ "motograna:movimentacoes": [{ id: "m2", descricao: "Combustível", tipo: "despesa", categoria: "Combustível", valor: 60, data: "2026-10-05", origem: { tipo: "combustivel", id: "c2" } }] });
  try {
    await a.ev('aoClicarNoHistorico({ target: { closest: () => ({ dataset: { id: "m2" } }) } })');
    assert.match(a.dialogos.at(-1), /abastecimento seguinte, de 09\/10\/2026, passa a começar em 1\.300 km/);
    assert.equal(a.ev("extras.combustivel.length"), 2); assert.equal(c3(a).kmInicial, 1300);
  } finally { a.fechar(); }
});

test("excluir o primeiro ou o último não mexe nos outros trechos", async () => {
  const a = await abrir();
  try {
    assert.equal(a.ev("avisoDoTrecho(extras.combustivel[0]) + avisoDoTrecho(extras.combustivel[2])"), "");
    await a.ev('removerExtra("combustivel", "c1")');
    assert.deepEqual(a.json("extras.combustivel.map((c) => [c.kmInicial, c.kmFinal])"), [[1300, 1400], [1400, 1600]]);
    await a.ev('removerExtra("combustivel", "c3")');
    assert.deepEqual(a.json("extras.combustivel.map((c) => [c.kmInicial, c.kmFinal])"), [[1300, 1400]]);
  } finally { a.fechar(); }
});

test("trocar de veículo troca o cálculo de trajeto e limpa o km que era do outro", async () => {
  const a = await abrir({ "motograna:combustivel": [...TRES, abast("d1", 36900, 37000, 20, "2026-10-20", "v2")], "motograna:veiculoAtivo": "v1" });
  try {
    const campos = () => ["kmInicial", "kmFinal", "consumo", "kmManut", "kmCombDespesa"].map((i) => el(a, i).value);
    assert.deepEqual(campos(), ["1600", "", "20", "", ""]);                  // antes vinha o km do veículo v2, o último a abastecer
    el(a, "kmManut").value = "1600"; el(a, "kmCombDespesa").value = "1650"; el(a, "kmFinal").value = "1700";
    a.ev("atualizarTela()"); assert.deepEqual(campos(), ["1600", "1700", "20", "1600", "1650"]);   // sem trocar, o que foi digitado fica
    const s = el(a, "veiculoAtivo"); s.value = "v2"; s.dispatchEvent(new a.w.Event("change"));
    assert.deepEqual(campos(), ["37000", "", "5", "", ""]);
  } finally { a.fechar(); }
});

test("lembrete do tipo Outra some quando o mesmo serviço é registrado com outra escrita", async () => {
  const m = (id, descricao, data, mais = {}) => ({ id, tipo: "Outra", descricao, valor: 0, km: 0, data, veiculoId: "v1", ...mais });
  const a = await abrir({ "motograna:manutencoes": [m("a", "Trocar Lâmpada", "2026-01-01", { proxData: "2026-02-01" }), m("b", "trocar  lampada", HOJE), m("c", "Revisar freio", "2026-01-01", { proxData: "2026-02-01" })] });
  try { assert.deepEqual(a.json("calcularLembretes().map((l) => l.m.id)"), ["c"]); } finally { a.fechar(); }
});
