/* Busca de 02/01/2027, 3h30: Assistente (cofrinho virava ganho, mês citado entrava com a data de hoje, parcela 3/12 virava dia, corrida paga virava ganho) e respostas novas (por hora, por km, lembretes, últimos registros, ritmo do mês). App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, veic } = require("./_app");
const HOJE = "new Date(2027, 0, 2, 15)";
const m = (id, tipo, categoria, valor, data) => ({ id, tipo, categoria, descricao: categoria, valor, data });
const SEED = {
  "motograna:movimentacoes": [m("1", "ganho", "iFood", 500, "2027-01-02"), m("2", "ganho", "Uber", 900, "2026-12-10"), m("3", "despesa", "Alimentação", 30, "2026-12-22"), m("4", "despesa", "Lazer", 1000, "2026-12-28")],
  "motograna:veiculos": [veic("v1", { kmAtual: 1500 })],
  "motograna:turnos": [{ id: "t1", data: "2026-12-10", inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 120, entregas: 5, km: 60, pausaMin: 0, registro: "manual", veiculoId: "v1" }],
  "motograna:manutencoes": [{ id: "k1", veiculoId: "v1", tipo: "Troca de óleo", descricao: "Troca de óleo", km: 1000, valor: 50, data: "2026-12-01", proxKm: 3000 }, { id: "k2", veiculoId: "v1", tipo: "Pneus", descricao: "Pneus", km: 1400, valor: 90, data: "2026-12-05", proxKm: 9000 }]
};
const com = (f, seed = SEED) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed }), pedir = (t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")");
  try { await f({ a, pedir, texto: (t) => String((pedir(t) || {}).texto).replace(/\u00a0/g, " "), linhas: (t) => pedir(t).linhas.map((l) => (l.nome + "=" + l.valor).replace(/\u00a0/g, " ")) }); } finally { a.fechar(); }
};
const cartao = (r, t) => { assert.ok(r && r.rascunho, t); return [r.rascunho.tipo, r.rascunho.valor, r.rascunho.data]; };

test("cofrinho não vira ganho nem gasto", com(async ({ pedir }) => {
  for (const t of ["tirei 50 do cofrinho", "botei 50 no cofrinho", "coloquei 50 reais no cofrinho"]) { const r = pedir(t); assert.equal(r.rascunho, undefined, t); assert.equal(r.links[0][1], "#/cofrinho", t); }
  assert.deepEqual(cartao(pedir("tirei 50 hoje")), ["ganho", 50, "2027-01-02"]);
}));
test("mês que já passou, sem o dia: pergunta a data em vez de usar a de hoje", com(async ({ pedir, texto }) => {
  assert.match(texto("ganhei 3000 em dezembro"), /Não entendi a data/);
  assert.deepEqual(cartao(pedir("ganhei 3000 em janeiro")), ["ganho", 3000, "2027-01-02"]);
  assert.deepEqual(cartao(pedir("ganhei 3000 em 10 de dezembro")), ["ganho", 3000, "2026-12-10"]);
  assert.deepEqual(cartao(pedir("paguei 100 da luz que venceu em dezembro")), ["despesa", 100, "2027-01-02"]);
}));
test("\"parcela 3/12\" não é 3 de dezembro, e \"1ª parcela\" não é valor", com(async ({ pedir }) => {
  assert.deepEqual(cartao(pedir("paguei a parcela 3/12 do celular 150")), ["despesa", 150, "2027-01-02"]);
  assert.deepEqual(cartao(pedir("paguei 1ª parcela 150")), ["despesa", 150, "2027-01-02"]);
  assert.deepEqual(cartao(pedir("paguei 150 em 3/12")), ["despesa", 150, "2026-12-03"]);
}));
test("corrida paga é despesa; litros de combustível vão para a Garagem", com(async ({ pedir }) => {
  assert.deepEqual(cartao(pedir("peguei um uber de 30")), ["despesa", 30, "2027-01-02"]);
  assert.equal(pedir("coloquei 10 litros a 5,89").links[0][1], "#/garagem/combustivel");
  assert.deepEqual(cartao(pedir("comprei 2 litros de leite 12")), ["despesa", 12, "2027-01-02"]);
}));
test("maior gasto sem verbo é pergunta, e não pedido de valor", com(async ({ texto }) => {
  assert.match(texto("maior gasto do mês passado"), /maior gasto no mês passado é Lazer, com R\$ 1\.000,00/);
  assert.match(texto("maior despesa de dezembro"), /é Lazer/);
}));
test("por hora é o número da Jornada; por km é ganho ou custo, conforme a pergunta", com(async ({ a, texto }) => {
  assert.equal(texto("quanto ganho por hora?"), "Você ganhou em média R$ 30,00 por hora, contando todos os seus turnos (1).");
  assert.match(a.w.document.getElementById("resumoTurnos").textContent, /Média por horaR\$\s30,00/);
  assert.match(texto("quanto ganhei por hora ontem?"), /Não encontrei turnos ontem/);
  assert.match(texto("quanto ganho por km?"), /R\$ 2,00 por km/);
  assert.match(texto("quanto custa meu km?"), /Cada km custa R\$ 0,35 .* 400 km/);
}));
test("lembretes e última manutenção", com(async ({ texto, linhas }) => {
  assert.deepEqual(linhas("quando troco o óleo?"), ["Troca de óleo=faltam 1.500 km"]);
  assert.equal(linhas("quando preciso fazer manutenção?").length, 2);
  assert.equal(texto("quando troquei o óleo?"), "A última foi em 01/12/2026: Troca de óleo, com 1.000 km.");
  assert.match(texto("quando é a próxima revisão?"), /Não há lembrete/);
}));
test("últimos registros, ritmo do mês igual ao da meta e ganho médio", com(async ({ a, pedir, texto, linhas }) => {
  assert.deepEqual(linhas("meu último ganho"), ["02/01, iFood=R$ 500,00"]);
  assert.deepEqual(linhas("últimos gastos de dezembro"), ["28/12, Lazer=−R$ 1.000,00", "22/12, Alimentação=−R$ 30,00"]);
  assert.match(texto("projeção do mês"), /lucro de R\$ 7\.750,00/);
  assert.equal(pedir("quanto vou ganhar amanhã"), null);
  assert.match(texto("qual o ganho médio?"), /média por dia com ganho é R\$ 500,00/);
  assert.equal(a.ev("movimentacoes.length"), 4);
}));
test("sem dados: nenhuma resposta nova quebra", com(async ({ texto }) => {
  for (const t of ["quanto ganho por hora?", "quanto ganho por km?", "quanto custa meu km?", "últimos lançamentos", "projeção do mês", "quando troco o óleo?", "quando troquei o óleo?"]) assert.ok(texto(t).length > 20 && !/NaN|undefined|Infinity/.test(texto(t)), t);
}, {}));
