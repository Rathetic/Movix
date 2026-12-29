/* Busca de 29/12 (4ª): atalhos do tipo certo ao repetir, atendimento avulso repetido com o valor e edição do veículo. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE, veic } = require("./_app");
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const tres = (id, tipo, descricao) => [1, 2, 3].map((i) => ({ id: id + i, tipo, categoria: "Outros", descricao, valor: 10 + i, data: dia(-i) }));
const com = (seed, f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), ...seed } }), $ = (id) => a.w.document.getElementById(id);
  try { await f(a, $); } finally { a.fechar(); }
};
const MOVS = { "motograna:movimentacoes": [...tres("g", "ganho", "Gorjeta"), ...tres("d", "despesa", "Lanche")] };

test("repetir uma despesa ou preparar um ganho troca também os atalhos: um ganho não entra como despesa", com(MOVS, (a, $) => {
  const atalhos = () => [...$("atalhosMov").querySelectorAll("button")].map((b) => b.textContent);
  assert.deepEqual(atalhos(), ["Gorjeta"]);
  a.ev("repetirMovimentacao('d1')"); assert.equal(a.ev("tipoSelecionado()"), "despesa"); assert.deepEqual(atalhos(), ["Lanche"]);
  a.ev("prepararGanho({ descricao: 'Frete', categoria: 'Outros', valor: 50 })"); assert.deepEqual(atalhos(), ["Gorjeta"]);
}));

const avulso = (id, precoTabela, valor) => ({ id, servicoId: null, nome: "Solda", data: dia(-1), precoTabela, desconto: Math.max(0, precoTabela - valor), valor });
test("repetir atendimento avulso traz o valor mesmo com o preço de tabela em branco", com({ "motograna:atendimentos": [avulso("a1", 0, 80), avulso("a2", 100, 75), avulso("a3", 50, 90)] }, (a, $) => {
  for (const [id, v] of [["a1", "80"], ["a2", "100"], ["a3", "90"]]) { a.ev("repetirAtendimento('" + id + "')"); assert.deepEqual([$("atendPreco").value, $("atendValor").value], [v, v], id); }
}));

test("aviso de manutenção diz o tipo e a descrição", com({ "motograna:manutencoes": [{ id: "x1", tipo: "Pneus", descricao: "traseiro", valor: 0, km: 900, data: dia(-40), veiculoId: "v1", proxData: dia(-1) }] }, (a, $) =>
  assert.match($("listaAlertas").textContent, /Pneus: traseiro • Minha moto/)));

test("veículo: corrige os dados sem mudar o id, o km nem os registros; recusa sem apelido e com ano errado", com({ "motograna:manutencoes": [{ id: "x1", tipo: "Pneus", descricao: "Pneus", valor: 0, km: 900, data: dia(-4), veiculoId: "v1" }] }, async (a, $) => {
  const salvar = async (v) => { Object.entries(v).forEach(([k, x]) => { $("editar-" + k).value = x; }); await a.ev("aoSalvarEdicao({ preventDefault() {} })"); await a.quieto(); };
  const gravado = () => { const { _v, ...x } = a.lsJson("motograna:veiculos")[0]; return x; };
  $("btnEditarVeiculo").click();
  assert.deepEqual(["apelido", "tipo", "marca", "modelo", "ano", "placa"].map((c) => $("editar-" + c).value), ["Minha moto", "moto", "Honda", "CG", "2020", "ABC1D23"]);
  await salvar({ apelido: " " }); assert.match($("msgEditar").textContent, /apelido/);
  await salvar({ apelido: "Fazer", ano: "1900" }); assert.match($("msgEditar").textContent, /ano/); assert.deepEqual(gravado(), veic());
  await salvar({ apelido: "Fazer", tipo: "Motocicleta", marca: "Yamaha", modelo: "Fazer 250", ano: "", placa: "xyz9z99" });
  assert.deepEqual(gravado(), veic("v1", { apelido: "Fazer", tipo: "Motocicleta", marca: "Yamaha", modelo: "Fazer 250", ano: "", placa: "XYZ9Z99" }));
  assert.match($("garVeiculoAtual").textContent, /Fazer • XYZ9Z99 • 1\.000 km/); assert.equal(a.json("extras.manutencoes[0].veiculoId"), "v1");
}));
