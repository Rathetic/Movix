/* Busca de 02/01/2027, 6h30: Assistente com mais de 200 frases. Erros: "antes de ontem" entrava como ontem, "no natal" com a data de hoje, "3 parcelas de 100" valia 100, "em dez" virava este mês,
   "de segunda a sexta" só a sexta, "gastei mais que no mês passado?" respondia o lucro, médias por mês e por semana davam a média por dia. Respostas novas: ticket médio, clientes sumidos, última visita, abastecimento. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, veic } = require("./_app");
const HOJE = "new Date(2027, 0, 2, 15)";      // sábado
const m = (id, tipo, categoria, valor, data) => ({ id, tipo, categoria, descricao: categoria, valor, data });
const at = (id, nome, valor, data, clienteId) => ({ id, servicoId: null, nome, valor, precoTabela: valor, desconto: 0, data, clienteId, recebido: true, observacao: "" });
const SEED = {
  "motograna:perfil": { v: 1, profissao: "outro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true }, atualizadoEm: "2026-11-01T00:00:00.000Z" },
  "motograna:movimentacoes": [m("0", "ganho", "Uber", 300, "2026-10-31"), m("1", "ganho", "iFood", 500, "2027-01-02"), m("2", "ganho", "Uber", 900, "2026-12-10"), m("3", "despesa", "Alimentação", 30, "2026-12-22"), m("4", "despesa", "Lazer", 1000, "2026-12-28"),
    m("5", "ganho", "Gorjeta", 20, "2027-01-01"), m("6", "despesa", "Combustível", 80, "2026-12-15"), m("7", "despesa", "Combustível", 60, "2026-12-02"), m("8", "ganho", "iFood", 100, "2026-11-10"), m("9", "ganho", "iFood", 70, "2026-12-25")],
  "motograna:veiculos": [veic("v1", { kmAtual: 1500 })],
  "motograna:combustivel": [[1000, 1200, "2026-12-02", 60], [1200, 1400, "2026-12-15", 80]].map(([kmInicial, kmFinal, data, custo], n) => ({ id: "b" + n, veiculoId: "v1", data, kmInicial, kmFinal, distancia: 200, litros: 10, consumo: 20, preco: custo / 10, custo })),
  "motograna:clientes": [{ id: "c1", nome: "João Silva", telefone: "11988887777", observacao: "" }, { id: "c2", nome: "Maria", telefone: "", observacao: "" }],
  "motograna:atendimentos": [at("a1", "Corte", 40, "2026-12-20", "c1"), at("a2", "Barba", 30, "2026-09-05", "c2")]
};
const com = (f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: SEED }), pedir = (t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")");
  try { await f({ a, pedir, texto: (t) => String((pedir(t) || {}).texto).replace(/\u00a0/g, " ") }); } finally { a.fechar(); }
};
const cartao = (r, t) => { assert.ok(r && r.rascunho, t); return [r.rascunho.tipo, r.rascunho.valor, r.rascunho.data]; };

test("registrar: o dia citado de outro jeito não vira hoje nem ontem", com(async ({ pedir, texto }) => {
  for (const [t, data] of [["ganhei 120 antes de ontem", "2026-12-31"], ["ganhei 120 no natal", "2026-12-25"], ["ganhei 120 na véspera de natal", "2026-12-24"], ["ganhei 120 no ano novo", "2027-01-01"], ["ganhei 120 no réveillon", "2026-12-31"],
    ["ganhei 120 31-12", "2026-12-31"], ["ganhei 120 em 31.12", "2026-12-31"], ["ganhei 120 em 10 dez", "2026-12-10"], ["ganhei 120 em 10/dez", "2026-12-10"]]) assert.deepEqual(cartao(pedir(t), t), ["ganho", 120, data], t);
  assert.deepEqual(cartao(pedir("comprei presente de natal 50")), ["despesa", 50, "2027-01-02"]);
  for (const t of ["ganhei 50 no carnaval", "ganhei 100 em dez"]) assert.match(texto(t), /Não entendi a data/, t);
}));
test("registrar: parcelas, quantidade vezes preço e centavos falados", com(async ({ pedir, texto }) => {
  for (const [t, v] of [["paguei 3 parcelas de 100", 300], ["paguei 2 parcelas de 89,90 do celular", 179.8], ["comprei 2 pizzas a 45 cada", 90], ["comprei 3 camisetas de 40", 120], ["gastei trinta e dois reais e cinquenta no mercado", 32.5], ["gastei 32 reais e 50 no mercado", 32.5],
    ["paguei a 2ª parcela de 100", 100], ["paguei a 2 parcela de 100", 100], ["comprei em 3 parcelas de 100", 100], ["comprei 2 caixas de 12 ovos por 30", 30]]) assert.deepEqual(cartao(pedir(t), t), ["despesa", v, "2027-01-02"], t);
  for (const t of ["gastei 20 reais e 50 de gorjeta", "ganhei 30 reais e 20 reais", "comprei 2 sacos de 5 kg"]) assert.match(texto(t), /mais de um valor/, t);
  assert.match(texto("tirei 50 pra mim"), /não é ganho nem despesa/); assert.deepEqual(cartao(pedir("tirei 200 hoje")), ["ganho", 200, "2027-01-02"]);
}));
test("perguntas com mês abreviado, dias da semana e datas festivas", com(async ({ texto }) => {
  assert.match(texto("quanto ganhei em dez"), /R\$ 970,00 em dezembro de 2026/); assert.match(texto("quanto ganhei em nov/2026"), /R\$ 100,00 em novembro de 2026/);
  assert.match(texto("quanto ganhei de segunda a sexta"), /R\$ 20,00 de 28\/12\/2026 a 01\/01\/2027/); assert.match(texto("quanto ganhei de segunda a sexta da semana passada"), /R\$ 70,00 de 21\/12\/2026 a 25\/12\/2026/);
  assert.match(texto("quanto ganhei no natal"), /R\$ 70,00 em 25\/12\/2026/); assert.match(texto("quanto ganhei no ano novo"), /R\$ 20,00 em 01\/01\/2027/);
}));
test("gastos: comparação, mês em que mais gastou, pessoais, do trabalho e do veículo", com(async ({ texto }) => {
  assert.match(texto("gastei mais em dezembro do que em novembro?"), /gastou R\$ 1\.170,00 a mais em dezembro/); assert.match(texto("gastei mais que no mês passado?"), /gastou R\$ 60,00 a menos neste mês/); assert.match(texto("ganhei mais em dezembro do que em novembro?"), /lucro/);
  assert.match(texto("qual mês gastei mais"), /mais gastou foi dezembro de 2026, com R\$ 1\.170,00/); assert.match(texto("em que mês ganhei menos"), /menos ganhou foi novembro de 2026, com R\$ 100,00/);
  assert.match(texto("gastos pessoais de dezembro"), /gastos pessoais somam R\$ 1\.000,00/); assert.match(texto("quanto gastei no trabalho em dezembro"), /gastos do trabalho somam R\$ 170,00/);
  assert.match(texto("quanto gastei com a moto em dezembro"), /R\$ 140,00 com o veículo em dezembro/);
}));
test("médias por mês e por semana usam períodos completos; por dia para a meta", com(async ({ a, texto }) => {
  assert.match(texto("quanto ganho por mês"), /em média R\$ 535,00 por mês, contando os últimos 2 meses completos/); assert.match(texto("quanto gasto por mês"), /gasta em média R\$ 585,00 por mês/); assert.match(texto("média mensal"), /por mês/);
  assert.match(texto("quanto ganho em média por semana"), /por semana, contando as últimas 8 semanas completas/); assert.match(texto("média por dia"), /por dia com ganho/);
  a.ev("metaMensal = 1e6"); assert.match(texto("quanto preciso ganhar por dia"), /Para a meta do mês, cerca de R\$ [\d.,]+ de lucro/); assert.match(texto("quanto falta para a meta"), /^Faltam/);
}));
test("clientes: ticket médio, quem sumiu, última visita, telefone e total", com(async ({ a, texto, pedir }) => {
  for (const t of ["qual meu ticket médio?", "quanto cada cliente gasta em média", "quanto ganho por atendimento"]) assert.match(texto(t), /em média R\$ 35,00, contando todos os seus atendimentos \(2\)/, t);
  for (const t of ["quais clientes sumiram", "quem não volta há muito tempo?"]) { assert.match(texto(t), /^1 cliente está há mais de 60 dias sem vir/, t); assert.equal(pedir(t).linhas[0].nome, "Maria"); }
  assert.match(texto("quando o João veio"), /João Silva foi em 20\/12\/2026/); assert.match(texto("telefone do João"), /\(11\) 98888-7777/); assert.match(texto("quanto a Maria já gastou"), /R\$ 30,00 com Maria desde o começo/);
}));
test("veículo: último abastecimento, consumo e km; conta de luz não é a lista de contas", com(async ({ texto }) => {
  assert.match(texto("quando abasteci"), /15\/12\/2026, de R\$ 80,00/); assert.match(texto("qual o consumo da moto"), /20 km por litro/); assert.match(texto("qual o km da moto"), /é 1\.500/);
  assert.match(texto("quanto foi a conta de luz"), /Energia/); assert.match(texto("consumo de água"), /Água/); assert.match(texto("qual o melhor horário pra trabalhar"), /não guardam a hora/);
}));
