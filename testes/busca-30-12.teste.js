/* Busca de 30/12 (9ª): tipo da manutenção no Financeiro e na planilha, procura por valor com vírgula, km com dígito a mais ao editar,
   cliente ao editar o atendimento e eixo do gráfico com valores pequenos. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const V = { id: "v1", tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Moto", kmAtual: 45000 };
const com = (seed, f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, comTelas: true, seed: { ...SEED_BASE(), "motograna:veiculos": [V], ...seed } }), $ = (id) => a.w.document.getElementById(id);
  try { await f(a, $); } finally { a.fechar(); }
};
const at = (id, extra) => ({ id, servicoId: null, nome: "Corte", data: "2026-12-10", precoTabela: 1250, desconto: 0, valor: 1250, ...extra });
const M = { id: "mt1", tipo: "Pneus", descricao: "traseiro", valor: 200, km: 45000, data: "2026-12-10", veiculoId: "v1" };
const salvar = (a) => a.ev("aoSalvarEdicao({ preventDefault() {} })");

test("manutenção chega ao Financeiro com o tipo e a descrição", com({}, async (a, $) => {
  a.ev("veiculoAtivo = 'v1'");
  $("tipoManut").value = "Pneus"; $("descManut").value = "traseiro"; $("valorManut").value = "200"; $("kmManut").value = "45100"; $("dataManut").value = "2026-12-10";
  await a.ev("aoSalvarManutencao({ preventDefault() {} })");
  assert.equal(a.ev("movimentacoes.at(-1).descricao"), "Pneus: traseiro • Moto");
  a.ev("editarRegistro('manutencoes', extras.manutencoes[0].id)"); $("editar-descricao").value = "dianteiro"; await salvar(a);
  assert.equal(a.ev("movimentacoes.at(-1).descricao"), "Pneus: dianteiro • Moto");
  assert.match(a.ev("perguntaExcluirMovimentacao(movimentacoes.at(-1))"), /ligada a ela: Pneus: dianteiro/);
}));

test("a planilha de manutenções diz o tipo", com({ "motograna:manutencoes": [M] }, async (a) => {
  assert.match(a.ev("JSON.stringify(PLANILHAS.manutencoes[3](extras.manutencoes))"), /Pneus: traseiro/);
}));

test("procurar atendimento pelo valor com vírgula e pela forma de pagamento", com({ "motograna:atendimentos": [at("a1", { pagamento: "pix" }), at("a2", { valor: 30, precoTabela: 30, pagamento: "dinheiro" })] }, async (a) => {
  for (const t of ["1250,00", "1.250,00", "R$ 1250", "pix"]) { a.ev("filtroAtend.texto = " + JSON.stringify(t)); assert.equal(a.ev("filtrarAtendimentos().map((x) => x.id).join()"), "a1", t); }
}));

test("editar com um dígito a mais no km pede confirmação, e recusar não grava", com({ "motograna:manutencoes": [M], "motograna:combustivel": [{ id: "c1", veiculoId: "v1", data: "2026-12-10", kmInicial: 44900, kmFinal: 45000, distancia: 100, litros: 3, custo: 18, consumo: 33.33, preco: 6 }] }, async (a, $) => {
  a.w.confirm = (t) => { a.dialogos.push(t); return false; };
  for (const [lista, id, campo] of [["manutencoes", "mt1", "km"], ["combustivel", "c1", "kmFinal"]]) {
    const n = a.dialogos.length;
    a.ev(`editarRegistro('${lista}', '${id}')`); $("editar-" + campo).value = "450000"; await salvar(a);
    assert.equal(a.ev(`extras.${lista}[0].${campo}`), 45000); assert.match(a.dialogos.slice(n).join(), /O número está certo/); assert.match($("msgEditar").textContent, /Confira a quilometragem/);
    $("editar-" + campo).value = "45050"; await salvar(a);
    assert.equal(a.ev(`extras.${lista}[0].${campo}`), 45050); assert.equal(a.dialogos.length, n + 1);
  }
}));

test("editar o atendimento permite escolher, trocar e tirar o cliente; brinde não", com({ "motograna:clientes": [{ id: "k1", nome: "Ana" }, { id: "k2", nome: "Bia" }], "motograna:atendimentos": [at("a1"), at("a2", { brinde: true, valor: 0, clienteId: "k1" })] }, async (a, $) => {
  a.ev("moduloAtivo = () => true");
  for (const k of ["k1", "k2", ""]) { a.ev("editarRegistro('atendimentos', 'a1')"); $("editar-cliente").value = k; await salvar(a); assert.equal(a.ev("extras.atendimentos[0].clienteId || ''"), k); }
  a.ev("editarRegistro('atendimentos', 'a2')"); assert.equal($("editar-cliente"), null); await salvar(a); assert.equal(a.ev("extras.atendimentos[1].clienteId"), "k1");
  a.ev("extras.atendimentos[0].clienteId = 'k2'; moduloAtivo = () => false; editarRegistro('atendimentos', 'a1')"); assert.equal($("editar-cliente"), null); await salvar(a); assert.equal(a.ev("extras.atendimentos[0].clienteId"), "k2");
}));

test("eixo do gráfico: valores pequenos não repetem o número e milhões cabem", com({}, async (a) => {
  assert.deepEqual([0, 0.5, 1, 1.5, 2].map((v) => a.ev(`rotuloDoEixo(${v}, 0.5)`)), ["0", "0,5", "1", "1,5", "2"]);
  assert.equal(a.ev("rotuloDoEixo(-0.001, 0.5)"), "0"); assert.equal(a.ev("rotuloDoEixo(-0.3, 25)"), "0");
  assert.equal(a.ev("rotuloDoEixo(1249.6, 400)"), "1.250"); assert.equal(a.ev("rotuloDoEixo(1250000, 400000)"), "1,25 mi");
}));
