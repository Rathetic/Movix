/* Busca de 01/01 (4ª rodada): lembrete da peça dianteira não some com a traseira; trocar ganho/despesa e o tipo da manutenção na edição. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE, veic } = require("./_app");
const D = "2026-12-01", manut = (id, tipo, descricao, data, km, extra = {}) => ({ id, tipo, descricao, valor: 100, km, data, veiculoId: "v1", ...extra });
const com = (seed, f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), "motograna:veiculos": [veic("v1", { kmAtual: 1000 })], ...seed } }), $ = (id) => a.w.document.getElementById(id);
  const salvar = async (v) => { Object.entries(v).forEach(([k, x]) => { const c = $("editar-" + k); c.value = x; c.dispatchEvent(new a.w.Event("change", { bubbles: true })); }); await a.ev("aoSalvarEdicao({ preventDefault() {} })"); await a.quieto(); };
  try { await f({ a, $, salvar, lembretes: () => a.json("calcularLembretes().map((l) => l.m.id)").sort() }); } finally { a.fechar(); }
};

test("trocar o pneu traseiro não apaga o lembrete do dianteiro", com({ "motograna:manutencoes": [
  manut("d1", "Pneus", "Dianteiro", "2026-10-01", 1000, { proxKm: 9000 }), manut("t1", "Pneus", "pneu traseiro", "2026-10-02", 1000, { proxKm: 5000 }),
  manut("t2", "Pneus", "Traseiro", "2026-11-01", 5000, { proxKm: 12000 })] }, async ({ lembretes }) => { assert.deepEqual(lembretes(), ["d1", "t2"]); }));
test("sem dizer o lado, a manutenção mais nova vale para o tipo todo", com({}, async ({ a, lembretes }) => {
  const usar = (l) => a.ev("extras.manutencoes = " + JSON.stringify(l));
  const d = manut("d1", "Freios", "Pastilha da frente", "2026-10-01", 1000, { proxKm: 9000 }), t = manut("t1", "Freios", "Lona traseira", "2026-10-02", 1000, { proxKm: 5000 });
  usar([d, t, manut("g", "Freios", "Freios", "2026-11-01", 5000)]); assert.deepEqual(lembretes(), []);
  usar([d, t, manut("g", "Freios", "dianteiro e traseiro", "2026-11-01", 5000, { proxKm: 9500 })]); assert.deepEqual(lembretes(), ["g"]);
  usar([manut("g", "Freios", "Freios", "2026-09-01", 900, { proxKm: 2000 }), t]); assert.deepEqual(lembretes(), ["t1"]);
  usar([manut("o1", "Troca de óleo", "Marca A", "2026-10-01", 1000, { proxKm: 2000 }), manut("o2", "Troca de óleo", "Marca B", "2026-11-01", 2000, { proxKm: 3000 })]); assert.deepEqual(lembretes(), ["o2"]);
}));

const MOVS = { "motograna:movimentacoes": [{ id: "m1", descricao: "Almoço", tipo: "ganho", categoria: "Gorjeta", valor: 25, data: D }, { id: "m2", descricao: "Aluguel", tipo: "despesa", categoria: "Moradia", valor: 900, data: D },
  { id: "m3", descricao: "Corte", tipo: "ganho", categoria: "Serviço prestado", valor: 50, data: D, origem: { tipo: "servico", id: "a1" } }, { id: "m4", descricao: "Reforma", tipo: "ganho", categoria: "Outros", valor: 300, data: D }],
  "motograna:contas": [{ id: "c1", nome: "Aluguel", categoria: "Moradia", valor: 900, dia: 1, inicio: "2026-12", feitos: { "2026-12": "m2" } }],
  "motograna:orcamentos": [{ id: "o1", nome: "Cliente", data: D, validade: 10, campos: [], itens: [{ nome: "Reforma", qtd: 1, preco: 300 }], deslocamento: 0, desconto: 0, total: 300, situacao: "aprovado", ganhoId: "m4" }] };
test("gasto lançado como ganho vira despesa sem excluir e lançar de novo", com(MOVS, async ({ a, $, salvar }) => {
  a.ev("editarMovimentacao('m1')");
  await salvar({ tipo: "despesa" }); assert.match($("msgEditar").textContent, /Escolha a categoria/); assert.equal(a.json("movimentacoes")[0].tipo, "ganho", "nada muda sem a categoria");
  const opcoes = [...$("editar-categoria").options].map((o) => o.value); assert.ok(opcoes.includes("Alimentação")); assert.ok(!opcoes.includes("Gorjeta"));
  $("editar-tipo").value = "ganho"; $("editar-tipo").dispatchEvent(new a.w.Event("change")); assert.equal($("editar-categoria").value, "Gorjeta", "desistiu: volta a categoria de antes");
  await salvar({ tipo: "despesa", categoria: "Alimentação" });
  const m = a.json("movimentacoes")[0]; assert.deepEqual([m.id, m.tipo, m.categoria, m.valor, m.descricao], ["m1", "despesa", "Alimentação", 25, "Almoço"]);
}));
test("conta que se repete, atendimento e ganho de orçamento não trocam de tipo", com(MOVS, async ({ a, $ }) => {
  for (const id of ["m2", "m3", "m4"]) { a.ev("editarMovimentacao('" + id + "')"); assert.ok($("editar-valor"), id); assert.equal($("editar-tipo"), null, id); a.ev("fecharEdicao()"); }
}));
test("manutenção registrada no tipo errado: trocar acerta o lembrete e o Financeiro", com({ "motograna:manutencoes": [manut("x", "Troca de óleo", "Troca de óleo", D, 1000, { proxKm: 3000 })],
  "motograna:movimentacoes": [{ id: "m", descricao: "Troca de óleo • Moto", tipo: "despesa", categoria: "Manutenção veicular", valor: 100, data: D, origem: { tipo: "manutencao", id: "x" } }] }, async ({ a, $, salvar }) => {
  a.ev("editarRegistro('manutencoes', 'x')"); await salvar({ tipo: "Outra" }); assert.match($("msgEditar").textContent, /diga o que foi/);
  await salvar({ tipo: "Pneus", descricao: "" });
  const m = a.json("extras.manutencoes")[0]; assert.deepEqual([m.tipo, m.descricao, m.proxKm], ["Pneus", "Pneus", 3000]); assert.match(a.json("movimentacoes")[0].descricao, /^Pneus • /);
}));
