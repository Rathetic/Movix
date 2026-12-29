/* Busca de 29/12 (2ª): fim do mês nas metas e nas contas, corridas no lugar de entregas e custo por km sem o km zero. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE, espera } = require("./_app");
const abertos = []; test.after(() => abertos.forEach((a) => a.fechar()));
async function abrir(quando, seed = {}) {
  const a = await criarApp({ seed: { ...SEED_BASE(), ...seed } }); abertos.push(a); await espera(30);
  a.txt = (id) => a.w.document.getElementById(id).textContent.replace(/\u00a0/g, " ");
  a.relogio = (q) => a.ev(`window.DataReal = window.DataReal || Date; Date = class extends DataReal { constructor(...x) { if (x.length) super(...x); else super(${JSON.stringify(q)}); } static now() { return new DataReal(${JSON.stringify(q)}).getTime(); } };`);
  a.relogio(quando); return a;
}
const conta = (id, x = {}) => ({ id, nome: "Aluguel", categoria: "Moradia", valor: 900, dia: 1, inicio: "2026-12", feitos: { "2026-12": "pulado" }, ...x });

test("meta mensal: com a última semana no fim, não pede por semana mais do que falta no mês", async () => {
  const a = await abrir("2026-12-29T12:00:00"); a.ev("metaMensal = 300; renderizarMetaMensal()");
  assert.match(a.txt("resultadoMetaMensal"), /Lucro por dia \(3 dias\)R\$ 100,00/); assert.doesNotMatch(a.txt("resultadoMetaMensal"), /Lucro por semana/, "mostrava R$ 700,00 para uma falta de R$ 300,00");
  a.relogio("2026-12-31T12:00:00"); a.ev("renderizarMetaMensal()"); assert.match(a.txt("resultadoMetaMensal"), /\(1 dia\)/);
  a.relogio("2026-12-11T12:00:00"); a.ev("renderizarMetaMensal()"); assert.match(a.txt("resultadoMetaMensal"), /Lucro por semanaR\$ 100,00/);
});
test("meta semanal: no domingo a frase fala de hoje", async () => {
  const a = await abrir("2026-12-27T12:00:00"); a.ev("metaSemanal = 70; renderizarMeta()"); assert.match(a.txt("textoDiario"), /R\$ 70,00 de lucro hoje, o último dia da semana/);
  a.relogio("2026-12-28T12:00:00"); a.ev("renderizarMeta()"); assert.match(a.txt("textoDiario"), /R\$ 10,00 de lucro por dia nos próximos 7 dias/);
});
test("conta que vence na virada do mês: o aviso do Início leva a uma conta que dá para lançar", async () => {
  const a = await abrir("2026-12-29T12:00:00"); a.ev("extras.contas = " + JSON.stringify([conta("k1"), conta("k2", { nome: "Luz", dia: 10 }), conta("k3", { nome: "Moto", vezes: 1 })]) + "; renderizarContas()");
  const avisos = a.json("alertasDasContas()"); assert.equal(avisos.length, 1); assert.match(avisos[0][1], /Aluguel vence em 01\/01\/2027/);
  assert.match(a.txt("listaContasAbertas"), /Aluguel.*Vence em 01\/01\/2027/, "a lista dizia que não havia conta em aberto"); assert.doesNotMatch(a.txt("listaContasAbertas"), /Luz|Moto/);
  assert.match(a.txt("resumoContas"), /1 conta para lançar/);
  assert.equal(await a.ev("lancarConta('k1', '2027-01', 900, '2026-12-29')"), ""); await a.quieto();
  assert.deepEqual(a.json("movimentacoes.map((m) => [m.id, m.data])"), [["k1-202701", "2026-12-29"]]); assert.equal(a.json("alertasDasContas().length"), 0); assert.match(a.txt("resumoContas"), /Nenhuma conta em aberto/);
  a.relogio("2027-01-01T12:00:00"); assert.deepEqual(a.json("contasEmAberto().map((x) => x.conta.nome)"), ["Luz"], "na virada, a conta já paga não volta");
});
test("quem faz corridas vê corridas no resumo do dia e nos recordes; entregador continua vendo entregas", async () => {
  const turno = (id, entregas) => ({ id, data: "2026-12-29", inicio: "08:00", fim: "10:00", minutos: 120, ganhos: 80, entregas, pausaMin: 0, registro: "manual" });
  const ver = async (profissao, extra = "") => { const a = await abrir("2026-12-29T12:00:00"); a.ev(`perfilProfissional = normalizarPerfil({ profissao: "${profissao}", modulos: { jornada: true }, atualizadoEm: "2026-12-01T00:00:00.000Z" }); extras.turnos = ${JSON.stringify([turno("t1", 5), turno("t2", 2)])}; ${extra}; renderizarResumoDia(); renderizarRecordes()`); return a.txt("resumoDia") + "|" + a.txt("gradeRecordes"); };
  const c = await ver("motorista_app"); assert.match(c, /Corridas7/); assert.match(c, /Mais corridas em um dia7 corridas/); assert.doesNotMatch(c, /ntregas/);
  const e = await ver("motoboy"); assert.match(e, /Entregas7/); assert.match(e, /Mais entregas em um dia7 entregas/); assert.doesNotMatch(e, /orridas/);
  const m = await ver("motorista_app", "extras.turnoFontes = [{ id: 't1', atividade: 'entrega' }]"); assert.match(m, /Entregas5/); assert.match(m, /Corridas2/); assert.match(m, /Mais entregas em um dia5 entregas/); assert.match(m, /Mais corridas em um dia2 corridas/);
});
test("custo por km: manutenção registrada com km zero não estica a distância", async () => {
  const a = await abrir("2026-12-29T12:00:00");
  a.ev(`extras.combustivel = [{ id: "c1", data: "2026-12-10", veiculoId: "v1", kmInicial: 50000, kmFinal: 50200, custo: 100, consumo: 10, preco: 5 }]; extras.manutencoes = [{ id: "m1", data: "2026-12-11", veiculoId: "v1", tipo: "Outra", descricao: "Lavagem", valor: 20, km: 0 }]`);
  assert.deepEqual(a.json("custoPorKm('v1')"), { valor: 0.6, km: 200 });
});
