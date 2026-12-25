"use strict";
/* Editar cliente e serviço: o id não muda, então histórico e fidelidade continuam; atendimentos já registrados guardam a cópia do dia. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const D = "2026-12-01";
const SEED = {
  "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } },
  "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true, descricao: "Tesoura" }, { id: "s2", nome: "Barba", preco: 30, ativo: true }, { id: "s3", nome: "Antigo", preco: 10, ativo: false }],
  "motograna:clientes": [{ id: "c1", nome: "Cliente Um", telefone: "11 90000-0000", observacao: "Prefere manhã" }, { id: "c2", nome: "Cliente Dois" }],
  "motograna:atendimentos": [{ id: "a1", servicoId: "s1", clienteId: "c1", nome: "Corte", data: D, precoTabela: 50, desconto: 0, valor: 50 }],
  "motograna:movimentacoes": [{ id: "m1", tipo: "ganho", valor: 50, categoria: "Serviço prestado", descricao: "Corte", data: D, origem: { tipo: "servico", id: "a1" } }]
};
const semMarca = ({ _v, ...x }) => x;   // _v: controle interno das versões entre abas
const com = (f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), ...SEED } }), $ = (id) => a.w.document.getElementById(id);
  const abrir = (lista, nome) => { [...a.w.document.querySelectorAll("#" + lista + " .btn-editar")].find((b) => b.getAttribute("aria-label") === "Editar " + nome).click(); };
  const salvar = async (v) => { Object.entries(v).forEach(([k, x]) => { $("editar-" + k).value = x; }); await a.ev("aoSalvarEdicao({ preventDefault() {} })"); await a.quieto(); };
  try { await f({ a, $, abrir, salvar }); } finally { a.fechar(); }
};

test("cliente: corrige nome e telefone sem perder o histórico", com(async ({ a, $, abrir, salvar }) => {
  abrir("listaClientes", "Cliente Um");
  assert.deepEqual([$("editar-nome").value, $("editar-telefone").value, $("editar-observacao").value], ["Cliente Um", "11 90000-0000", "Prefere manhã"]);
  await salvar({ nome: "Cliente Novo", telefone: "(11) 98888-0000", observacao: "" });
  assert.deepEqual(semMarca(a.lsJson("motograna:clientes").find((c) => c.id === "c1")), { id: "c1", nome: "Cliente Novo", telefone: "(11) 98888-0000" });
  assert.equal(a.json("extras.atendimentos[0].clienteId"), "c1");
  assert.match($("listaClientes").textContent, /Cliente Novo.*1 atendimento/); assert.match($("listaAtendimentos").textContent, /Cliente Novo/);
}));
test("cliente: recusa nome vazio, telefone inválido e repetido, sem mudar nada", com(async ({ a, $, abrir, salvar }) => {
  abrir("listaClientes", "Cliente Dois");
  for (const [v, re] of [[{ nome: " " }, /nome/], [{ nome: "Cliente Dois", telefone: "abc" }, /inválidos/], [{ nome: "cliente um", telefone: "11 90000-0000" }, /Já existe/]]) { await salvar(v); assert.match($("msgEditar").textContent, re); }
  assert.deepEqual(a.lsJson("motograna:clientes"), SEED["motograna:clientes"]);
}));
test("serviço: preço e nome novos valem só para os próximos atendimentos", com(async ({ a, $, abrir, salvar }) => {
  abrir("listaServicos", "Corte"); await salvar({ nome: "Corte social", preco: "65.5", descricao: "" });
  assert.deepEqual(semMarca(a.lsJson("motograna:servicos").find((s) => s.id === "s1")), { id: "s1", nome: "Corte social", preco: 65.5, ativo: true });
  assert.deepEqual(a.json("extras.atendimentos"), SEED["motograna:atendimentos"]); assert.deepEqual(a.json("movimentacoes"), SEED["motograna:movimentacoes"]);
  $("atendServico").value = "s1"; a.ev("aoEscolherServicoAtendimento()"); assert.equal($("atendValor").value, "65.5");
}));
test("serviço: recusa sem nome, sem preço, acima do limite e repetido; desativado continua desativado", com(async ({ a, $, abrir, salvar }) => {
  abrir("listaServicos", "Barba");
  for (const [v, re] of [[{ nome: "" }, /nome/], [{ nome: "Barba", preco: "" }, /preço válido/], [{ preco: "1000001" }, /preço válido/], [{ nome: "CORTE", preco: "30" }, /Já existe/]]) { await salvar(v); assert.match($("msgEditar").textContent, re); }
  assert.deepEqual(a.lsJson("motograna:servicos"), SEED["motograna:servicos"]); a.ev("fecharEdicao()");
  abrir("listaServicos", "Antigo"); await salvar({ preco: "12" });
  assert.deepEqual(semMarca(a.json("extras.servicos.find((s) => s.id === 's3')")), { id: "s3", nome: "Antigo", preco: 12, ativo: false });
}));
