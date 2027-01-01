/* Busca de 01/01/2027, 15h30: Assistente (valores por extenso, "2k", "dia 31/12", pedido de comida que virava ganho, pior dia) e celular antigo. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, RAIZ } = require("./_app");
const HOJE = "new Date(2027, 0, 1, 15)";      // sexta-feira
const m = (id, tipo, categoria, valor, data) => ({ id, tipo, categoria, descricao: categoria, valor, data });
const LISTA = [m("1", "ganho", "iFood", 500, "2027-01-01"), m("2", "ganho", "Uber", 900, "2026-12-10"), m("3", "despesa", "Combustível", 850, "2026-12-10"), m("4", "despesa", "Combustível", 30, "2026-12-22"), m("5", "ganho", "iFood", 200, "2026-12-22"), m("6", "despesa", "Lazer", 1000, "2026-12-28")];
const com = (f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: { "motograna:movimentacoes": LISTA } });
  const pedir = (t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")"), texto = (t) => String((pedir(t) || {}).texto).replace(/\u00a0/g, " ");
  try { await f({ a, pedir, texto }); } finally { a.fechar(); }
};
const conferir = (pedir, casos) => casos.forEach(([t, tipo, valor, data = "2027-01-01", categoria]) => {
  const r = (pedir(t) || {}).rascunho; assert.ok(r, t);
  assert.deepEqual([r.tipo, r.valor, r.data], [tipo, valor, data], t); if (categoria) assert.equal(r.categoria, categoria, t);
});

test("valor por extenso vira número", com(async ({ pedir, texto }) => {
  conferir(pedir, [["ganhei vinte reais", "ganho", 20], ["ganhei cento e vinte no iFood", "ganho", 120, undefined, "iFood"], ["recebi mil e quinhentos de um cliente", "ganho", 1500], ["ganhei dois mil, trezentos e dez", "ganho", 2310], ["recebi 1 mil e quinhentos", "ganho", 1500],
    ["gastei vinte e cinco e cinquenta no almoço", "despesa", 25.5], ["gastei cinco e cinquenta no café", "despesa", 5.5], ["ganhei vinte reais e cinquenta centavos", "ganho", 20.5], ["fiz três cortes de quarenta reais dia 31/12", "ganho", 120, "2026-12-31"], ["fiz quinze entregas e ganhei cem", "ganho", 100]]);
  for (const t of ["fiz quinze entregas", "vendi dois bolos", "recebi dos quatro clientes"]) assert.match(texto(t), /Qual foi o valor/, t);
}));
test("2k, 2 mil e 500, centavos, 2x e horas", com(async ({ pedir }) => conferir(pedir, [["ganhei 2k esse mês", "ganho", 2000], ["recebi 2 mil e 500", "ganho", 2500], ["ganhei 20 reais e 50 centavos", "ganho", 20.5], ["recebi 2x de 150", "ganho", 300], ["ganhei 100 às 15:30", "ganho", 100], ["recebi 13º de 1500", "ganho", 1500]])));
test("a data depois do valor não esconde o valor", com(async ({ pedir }) => conferir(pedir, [["ganhei 100 dia 31/12", "ganho", 100, "2026-12-31"], ["gastei 80 no mercado no dia 30/12", "despesa", 80, "2026-12-30"], ["ganhei 100 dia primeiro", "ganho", 100]])));
test("pedir comida e dar gorjeta são despesa; aula e desconto não mudam", com(async ({ pedir }) => {
  conferir(pedir, [["pedi ifood 45", "despesa", 45, undefined, "Alimentação"], ["dei 20 de gorjeta", "despesa", 20], ["me pagaram 150", "ganho", 150], ["dei aula e ganhei 100", "ganho", 100], ["dei 3 aulas de 50", "ganho", 150], ["recebi 20 de gorjeta", "ganho", 20]]);
  assert.equal((pedir("dei um desconto de 20") || {}).rascunho, undefined);
}));
test("dois ganhos na mesma frase: pede um de cada vez, sem ficar só com o segundo", com(async ({ texto }) => {
  for (const t of ["ganhei 30 no ifood e 20 na uber", "ganhei trinta no ifood e vinte na uber"]) assert.match(texto(t), /mais de um valor/, t);
}));
test("perguntas: dia, pior, quem mais gastou, dívida e ajuda", com(async ({ texto, pedir }) => {
  const casos = [["resumo do dia", /R\$ 500,00 hoje/], ["ganhos de hoje", /ganhou R\$ 500,00 hoje/], ["obrigado, quanto ganhei hoje?", /R\$ 500,00 hoje/], ["relatório de dezembro", /em dezembro de 2026/],
    ["qual foi meu pior dia em dezembro?", /pior dia em dezembro de 2026 foi quinta, 10\/12\/2026, com lucro de R\$ 50,00/], ["qual dia ganhei mais em dezembro?", /mais ganhou em dezembro de 2026 foi quinta, 10\/12\/2026, com R\$ 900,00/], ["que dia eu mais gastei em dezembro?", /mais gastou .* segunda, 28\/12\/2026, com R\$ 1\.000,00/],
    ["qual meu pior mês?", /pior mês foi dezembro de 2026, com lucro de R\$ 220,00/], ["qual o melhor dia da semana para trabalhar?", /melhor dia da semana é sexta, com lucro de R\$ 500,00/]];
  for (const [t, re] of casos) assert.match(texto(t), re, t);
  assert.doesNotMatch(texto("quanto estou devendo?"), /a receber/); assert.match(texto("quem está me devendo?"), /a receber/);
  assert.equal(pedir("quero cancelar minha assinatura").links[0][1], "#/ajuda"); assert.equal(pedir("como faço backup?").links[0][1], "#/backup");
  assert.match(texto("quanto gastei com assinaturas?"), /Assinaturas e serviços/);
}));
test("o melhor dia da semana é o mesmo do Desempenho", com(async ({ a }) => assert.match(a.w.document.getElementById("blocoDesempenho").textContent, /Melhor dia da semana \(média\)sexta • R\$\s500,00/)));
test("celular antigo: sem funções que derrubam a tela em Chrome anterior ao 93 ou Safari anterior ao 15.4", () => {
  for (const f of fs.readdirSync(RAIZ).filter((x) => x.endsWith(".js"))) assert.doesNotMatch(fs.readFileSync(path.join(RAIZ, f), "utf8"), /Object\.hasOwn\(|structuredClone\(|\.findLast\(|\.replaceAll\(|\(\?<[=!]|\.toSorted\(|\.at\(-/, f);
});
