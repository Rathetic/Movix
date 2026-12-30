/* Busca de 30/12 (10ª): valores escondidos que apareciam, procura do "Mais", manutenção sem km, média por dia trabalhado, virada do mês
   nas contas que se repetem e mensagem da importação. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), { criarApp, SEED_BASE } = require("./_app");
const V = { id: "v1", tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Moto", kmAtual: 45000 };
const com = (seed, f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, comTelas: true, seed: { ...SEED_BASE(), "motograna:veiculos": [V], ...seed } }), $ = (id) => a.w.document.getElementById(id);
  try { await f(a, $); } finally { a.fechar(); }
};
const mov = (id, tipo, valor, data) => ({ id, descricao: id, tipo, categoria: "Outros", valor, data });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

test("esconder valores cobre também contas a lançar, previsto da agenda, a receber, balão do gráfico e relatório", () => {
  const regras = fs.readFileSync(path.join(__dirname, "..", "style.css"), "utf8").split("\n").filter((l) => l.includes(".valores-ocultos :is(")).join("\n");
  ["#resumoContas", "#resumoDiaAgenda", "#totalAReceber", "#tooltipGrafico", "#relatorioAvancado", ".ind-melhores"].forEach((s) => assert.ok(regras.includes(s), s));
});

test("manutenção sem saber o km (0): o aviso conta a partir do km atual e as listas não dizem '0 km'", com({}, async (a, $) => {
  a.ev("veiculoAtivo = 'v1'");
  $("tipoManut").value = "Pneus"; $("valorManut").value = "200"; $("kmManut").value = "0"; $("dataManut").value = "2026-12-10"; $("lembreteKm").value = "3000";
  await a.ev("aoSalvarManutencao({ preventDefault() {} })");
  assert.equal(a.ev("extras.manutencoes[0].proxKm"), 48000);
  assert.match($("listaLembretes").textContent, /faltam 3\.000 km.*Em dia/);
  ["listaManutencao", "listaHistoricoVeiculo"].forEach((id) => { assert.match($(id).textContent, /km não informado/); assert.doesNotMatch($(id).textContent, /\b0 km/); });
  a.ev("prepararManutencao(extras.manutencoes[0])"); assert.equal($("lembreteKm").value, "", "sem o km de partida não há intervalo para repetir");
}));

test("média por dia trabalhado: o dia em que só se pagou uma conta não conta como dia de trabalho", com({ "motograna:movimentacoes": [mov("g1", "ganho", 300, "2026-12-01"), mov("g2", "ganho", 200, "2026-12-02"), mov("d1", "despesa", 100, "2026-12-06")] }, async (a, $) => {
  assert.match($("blocoDesempenho").textContent, /Média de lucro por dia trabalhadoR\$\s200,00/);      // (300 + 200 - 100) em 2 dias
  a.ev("movimentacoes = movimentacoes.filter((m) => m.tipo === 'despesa'); renderizarDesempenho()");
  assert.match($("blocoDesempenho").textContent, /dia trabalhadosem dados/);
}));

test("contas que se repetem: na virada do mês o primeiro mês sugerido acompanha; o que a pessoa começou não muda", com({}, async (a, $) => {
  const virar = (dias) => a.ev("{ const D = Date; Date = class extends D { constructor(...x) { x.length ? super(...x) : super(D.now() + " + dias * 86400000 + "); } static now() { return D.now() + " + dias * 86400000 + "; } }; document.dispatchEvent(new Event('visibilitychange')); }");
  const mes = () => a.ev("dataParaTexto(new Date()).slice(0, 7)"), antes = mes();
  assert.equal($("contaInicio").value, antes);
  virar(32); assert.notEqual(mes(), antes); assert.equal($("contaInicio").value, mes()); assert.equal($("contaInicio").options.length, 25);
  const segundo = mes(); $("contaNome").value = "Aluguel";
  virar(32); assert.equal($("contaInicio").value, segundo);
}));

test("importar um registro só: a mensagem fala no singular", com({}, async (a, $) => {
  a.ev("importarBackup(new File([" + JSON.stringify(JSON.stringify([mov("i1", "ganho", 5, "2026-11-02"), { id: 1 }])) + "], 'a.json'))");
  for (let i = 0; i < 60 && !/importada/.test($("mensagemBackup").textContent); i++) await espera(20);
  assert.match($("mensagemBackup").textContent, /^1 movimentação importada \(1 ignorada: repetida ou inválida\)\./);
}));

test("procurar no Mais acha o que a pessoa escreveria; o que está fora do plano ou da conta não aparece", com({ "motograna:perfil": { profissao: "mecanico", modulos: { garagem: true, jornada: true, servicos: true, clientes: true }, atualizadoEm: "2026-12-01T00:00:00.000Z" } }, async (a, $) => {
  a.w.matchMedia = () => ({ matches: false, addEventListener() {} }); a.w.scrollTo = () => {}; a.w.Element.prototype.getClientRects = () => [1];
  a.ev(fs.readFileSync(path.join(__dirname, "..", "nav.js"), "utf8")); await espera(30);
  $("btnMais").click();
  const achados = (t) => { $("buscaMais").value = t; $("buscaMais").dispatchEvent(new a.w.Event("input", { bubbles: true })); return [...a.w.document.querySelectorAll("#achadosMais a")].map((x) => x.textContent); };
  const esperado = { pedagio: "Outras despesas do veículo", ipva: "Outras despesas do veículo", hodometro: "Atualizar o km do veículo", etanol: "Álcool ou gasolina?", lucro: "Resumo do Financeiro", pix: "Registrar atendimento", recibo: "Registrar atendimento", whatsapp: "Enviar resumo",
    modulos: "Conta", gps: "Turno e jornada", cancelar: "Planos", instalar: "Ajuda", excel: "Backup" };
  Object.entries(esperado).forEach(([q, nome]) => assert.ok(achados(q).includes(nome), q + " => " + achados(q).join(" | ")));
  assert.deepEqual([achados("estoque"), achados("comissao")], [[], []], "PRO fechado: o cartão está escondido");
  $("cardProdutos").hidden = false; $("cardComissoes").hidden = false;
  assert.deepEqual([achados("estoque"), achados("comissao")], [["Produtos e estoque"], ["Comissões"]]);
  $("blocoExcluirConta").hidden = true; assert.ok(!achados("excluir conta").includes("Excluir a conta"));
  for (let b = $("blocoExcluirConta"); (b = b.closest("[hidden]"));) b.hidden = false;      // como fica para quem entrou na conta
  assert.ok(achados("excluir conta").includes("Excluir a conta"));
}));
