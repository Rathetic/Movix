/* Busca de 30/12 (16ª): virada do ano. Datas e períodos do Assistente, "Ano passado" nas telas e ano no balão do gráfico. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const g = (data, valor) => ({ id: "g" + data, descricao: "Ganho", tipo: "ganho", categoria: "iFood", valor, data });
const MOVS = [g("2025-12-28", 1), g("2026-01-25", 2), g("2026-06-10", 4), g("2026-12-22", 8), g("2026-12-30", 16), g("2027-01-01", 32), g("2027-01-02", 64), g("2027-01-03", 128)];
async function abrir(hoje = "2027-01-03T12:00:00") {
  const a = await criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:movimentacoes": MOVS } });
  a.ev('{ const D = Date; Date = class extends D { constructor(...x) { if (x.length) super(...x); else super("' + hoje + '"); } static now() { return new D("' + hoje + '").getTime(); } }; }');
  a.pede = (t) => { const r = a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", new Date())"); return r && JSON.parse(JSON.stringify(r).replace(/\u00a0/g, " ")); };
  return a;
}
const usar = async (fn, hoje) => { const a = await abrir(hoje); try { await fn(a); } finally { a.fechar(); } };

test("em janeiro, dias sem mês são os últimos que passaram, não os do ano anterior", () => usar(async (a) => {
  for (const [t, re] of [["quanto ganhei do dia 20 ao dia 31?", /R\$ 24,00 de 20\/12\/2026 a 31\/12\/2026/], ["quanto ganhei do dia 28 ao dia 3?", /R\$ 240,00 de 28\/12\/2026 a 03\/01\/2027/], ["quanto ganhei de 20/12 a 05/01?", /R\$ 248,00 de 20\/12\/2026 a 05\/01\/2027/],
    ["quanto ganhei de 20 a 31 de dezembro?", /R\$ 24,00 de 20\/12\/2026 a 31\/12\/2026/], ["quanto ganhei do dia 1 ao dia 3?", /R\$ 224,00 de 01\/01\/2027 a 03\/01\/2027/]]) assert.match(a.pede(t).texto, re, t);
}));

test("ano retrasado, último ano, há 2 meses, semestre, quinzena e fim de semana não viram este mês", () => usar(async (a) => {
  for (const [t, re] of [["quanto ganhei no ano retrasado?", /R\$ 1,00 em 2025/], ["quanto ganhei no ano anterior?", /R\$ 30,00 no ano passado/], ["quanto ganhei no último ano?", /R\$ 30,00 no ano passado/], ["quanto ganhei há 1 mês?", /R\$ 24,00 em dezembro de 2026/],
    ["quanto ganhei dois meses atrás?", /novembro de 2026/], ["quanto ganhei no primeiro semestre?", /R\$ 224,00 de 01\/01\/2027 a 30\/06\/2027/], ["quanto ganhei no segundo semestre?", /R\$ 24,00 de 01\/07\/2026 a 31\/12\/2026/], ["quanto ganhei no 1º semestre de 2026?", /R\$ 6,00 de 01\/01\/2026 a 30\/06\/2026/],
    ["quanto ganhei no último trimestre?", /R\$ 24,00 de 01\/10\/2026 a 31\/12\/2026/], ["quanto ganhei na segunda quinzena?", /R\$ 24,00 de 16\/12\/2026 a 31\/12\/2026/], ["quanto ganhei na quinzena passada?", /R\$ 24,00 de 16\/12\/2026/], ["quanto ganhei no fim de semana?", /R\$ 192,00 no fim de semana de 02\/01 e 03\/01/],
    ["quanto ganhei no fim de semana passado?", /26\/12 e 27\/12/], ["quanto ganhei esta semana?", /R\$ 240,00 nesta semana/], ["quanto ganhei este mês?", /R\$ 224,00 neste mês/]]) assert.match(a.pede(t).texto, re, t);
}));

test("comparações citadas e melhor mês", () => usar(async (a) => {
  for (const [t, re] of [["ganhei mais que ontem?", /de hoje está R\$ 64,00 acima do de ontem/], ["ganhei mais hoje do que ontem?", /de hoje está R\$ 64,00 acima/], ["compare 2026 com 2025", /R\$ 29,00 maior em 2026 do que em 2025/], ["ganhei mais em dezembro do que em novembro?", /R\$ 24,00 maior em dezembro de 2026 do que em novembro de 2026/],
    ["compare dezembro de 2026 com dezembro de 2025", /R\$ 23,00 maior em dezembro de 2026 do que em dezembro de 2025/], ["compare este ano com o ano passado", /acima do ano passado, comparando os mesmos dias/],
    ["qual foi meu melhor mês?", /janeiro de 2027, com lucro de R\$ 224,00/], ["qual meu melhor mês do ano passado?", /dezembro de 2026, com lucro de R\$ 24,00/], ["qual foi a melhor semana?", /28\/12 a 03\/01\/2027, com lucro de R\$ 240,00/]]) assert.match(a.pede(t).texto, re, t);
}));

test("segunda parcela não é segunda-feira, e fim de semana pede a data", () => usar(async (a) => {
  assert.equal(a.pede("paguei 100 na segunda parcela do curso").rascunho.data, "2027-01-03"); assert.equal(a.pede("ganhei 50 na segunda").rascunho.data, "2026-12-28");
  assert.match(a.pede("ganhei 200 no fim de semana").texto, /Não entendi a data/);
}));

test("Ano passado: gráfico, resumo para enviar, relatório e planilha", () => usar(async (a) => {
  const el = (id) => a.w.document.getElementById(id);
  el("filtroPeriodo").value = "anopassado"; assert.equal(el("filtroPeriodo").value, "anopassado"); el("filtroAgrupar").value = "mes";
  assert.deepEqual(a.json("dadosGrafico().map((p) => [p.rotulo, p.g])"), [["01/2026", 2], ["06/2026", 4], ["12/2026", 24]]);
  el("resumoPeriodo").value = "anopassado"; assert.equal(el("resumoPeriodo").value, "anopassado");
  assert.match(a.ev('mensagemDoResumo("anopassado")').replace(/\u00a0/g, " "), /^\*Resumo de 2026\*\nGanhos: R\$ 30,00/); assert.match(a.ev('mensagemDoResumo("ano")').replace(/\u00a0/g, " "), /^\*Resumo de 2027, até 03\/01\*\nGanhos: R\$ 224,00/);
  assert.deepEqual(a.json('intervaloPro("anopassado")'), { ini: "2026-01-01", fim: "2026-12-31", antesIni: "2025-01-01", antesFim: "2025-12-31" });
  assert.equal(a.ev('montarRelatorio(intervaloPro("anopassado")).totais.ganhos'), 30); assert.equal(a.ev('montarPlanilha("movimentacoes", "anopassado").total'), 4);
}));

test("o balão do gráfico diz o ano quando o período passa por mais de um", () => usar(async (a) => {
  const el = (id) => a.w.document.getElementById(id);
  el("filtroAgrupar").value = "dia"; el("filtroPeriodo").value = "tudo"; assert.equal(a.ev("dadosGrafico()[0].nome"), "28/12/2025");
  el("filtroPeriodo").value = "mes"; assert.equal(a.ev("dadosGrafico()[0].nome"), "01/01");
}));
