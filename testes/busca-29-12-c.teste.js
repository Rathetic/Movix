/* Busca de 29/12 (3ª): o Assistente entende o período pedido, em vez de responder com o mês atual. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, espera } = require("./_app");
const HOJE = "new Date(2026, 11, 23)";       // quarta-feira
const m = (id, tipo, categoria, valor, data) => ({ id, tipo, categoria, descricao: categoria, valor, data });
const LISTA = [m("1", "ganho", "iFood", 500, "2026-12-22"), m("2", "ganho", "Uber", 200, "2026-12-10"), m("3", "despesa", "Energia", 90, "2026-12-05"), m("4", "ganho", "iFood", 300, "2026-11-10"), m("5", "ganho", "iFood", 70, "2026-10-10"), m("6", "ganho", "iFood", 11, "2025-12-10"), m("7", "ganho", "iFood", 5, "2025-03-10")];
let a; test.before(async () => {
  a = await criarApp({ seed: { "motograna:movimentacoes": LISTA } });
  a.ev("window.DataReal = Date; Date = class extends DataReal { constructor(...x) { if (x.length) super(...x); else super(2026, 11, 23, 12); } static now() { return new DataReal(2026, 11, 23, 12).getTime(); } }"); await espera(30);
}); test.after(() => a.fechar());
const pedir = (t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")");
const conferir = (casos) => { for (const [t, esperado] of casos) assert.equal(pedir(t).texto.replace(/\u00a0/g, " "), esperado, t); };

test("meses, anos e semanas que não são os atuais", () => conferir([
  ["quanto ganhei em dezembro do ano passado?", "Você ganhou R$ 11,00 em dezembro de 2025."], ["quanto ganhei em 2025?", "Você ganhou R$ 16,00 em 2025."], ["quanto ganhei em 12/2025", "Você ganhou R$ 11,00 em dezembro de 2025."],
  ["quanto ganhei no mês retrasado?", "Você ganhou R$ 70,00 no mês retrasado."], ["quanto ganhei na semana retrasada?", "Você ganhou R$ 200,00 na semana retrasada."], ["quanto ganhei nos últimos 3 meses?", "Você ganhou R$ 1.070,00 nos últimos 3 meses."],
  ["quanto ganhei nos últimos dois meses?", "Você ganhou R$ 1.000,00 nos últimos 2 meses."], ["quanto ganhei nas últimas 2 semanas?", "Você ganhou R$ 700,00 nas últimas 2 semanas."], ["quanto ganhei nos últimos 7 dias?", "Você ganhou R$ 500,00 nos últimos 7 dias."],
  ["resumo do ano", "Sobraram R$ 980,00 neste ano, já tirando os gastos pessoais."], ["quanto ganhei no ano passado?", "Você ganhou R$ 16,00 no ano passado."]]));
test("\"desde\" e intervalos de datas", () => conferir([
  ["quanto ganhei desde novembro?", "Você ganhou R$ 1.000,00 desde 01/11/2026."], ["quanto ganhei desde o começo do ano?", "Você ganhou R$ 1.070,00 desde 01/01/2026."], ["quanto ganhei desde o começo?", "Você ganhou R$ 1.086,00 desde o começo."], ["quanto ganhei desde segunda até hoje?", "Você ganhou R$ 500,00 desde 21/12/2026."],
  ["quanto ganhei de 01/12 a 10/12?", "Você ganhou R$ 200,00 de 01/12/2026 a 10/12/2026."], ["quanto ganhei do dia 1 ao dia 10?", "Você ganhou R$ 200,00 de 01/12/2026 a 10/12/2026."], ["quanto ganhei entre 1 e 10 de novembro?", "Você ganhou R$ 300,00 de 01/11/2026 a 10/11/2026."],
  ["quanto ganhei de outubro a novembro?", "Você ganhou R$ 370,00 de 01/10/2026 a 30/11/2026."]]));
test("dia com o mês, o ano ou a semana dito junto: na pergunta e no registro", () => {
  conferir([["quanto ganhei dia 10 do mês passado?", "Você ganhou R$ 300,00 em 10/11/2026."], ["quanto ganhei em 10/12 do ano passado?", "Você ganhou R$ 11,00 em 10/12/2025."], ["quanto ganhei terça?", "Você ganhou R$ 500,00 em 22/12/2026."]]);
  for (const [t, data] of [["ganhei 100 no ifood dia 10 do mês passado", "2026-11-10"], ["ganhei 100 na terça da semana passada", "2026-12-15"], ["ganhei 100 terça", "2026-12-22"], ["ganhei 100 em 10/12 do ano passado", "2025-12-10"], ["paguei a segunda parcela 100", "2026-12-23"], ["ganhei 100 toda segunda", "2026-12-23"], ["paguei 80 da luz do mês passado", "2026-12-23"]])
    assert.equal(pedir(t).rascunho.data, data, t);
  assert.match(pedir("ganhei 80 na semana passada").texto, /Não entendi a data/, "antes o cartão saía com a data de hoje");
});
test("conta já paga, maior ganho e comparação com o ano passado", () => {
  conferir([["quanto paguei na conta de luz este mês?", "Você gastou R$ 90,00 em Energia neste mês, em 1 registro."], ["onde ganhei mais?", "Sua maior fonte de ganho neste mês é iFood, com R$ 500,00."], ["qual aplicativo rende mais?", "Sua maior fonte de ganho neste mês é iFood, com R$ 500,00."]]);
  assert.match(pedir("ganhei mais que o ano passado?").texto, /acima do ano passado/); assert.match(pedir("quais contas estão atrasadas?").texto, /contas que se repetem/); assert.match(pedir("quanto gastei com corridas de 10 a 20 reais?").texto, /neste mês/);
});
