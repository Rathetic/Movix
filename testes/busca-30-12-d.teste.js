/* Busca de 30/12 (12ª): material escolhido sem "Adicionar" e serviço novo nas outras telas. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const app = () => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: true } },
  "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }], "motograna:produtos": [{ id: "p1", nome: "Pomada", custo: 10, preco: 30, ativo: true }] } });
const el = (a, id) => a.w.document.getElementById(id);
const digitar = (a, id, t) => Object.getOwnPropertyDescriptor(a.w.HTMLInputElement.prototype, "value").set.call(el(a, id), t);

test("material escolhido e registrado sem tocar em Adicionar entra no atendimento, uma vez só", async () => {
  const a = await app();
  try {
    a.ev("window.MovixPlanos = { ...(window.MovixPlanos || {}), liberado: () => true }; atualizarTela()");
    el(a, "atendServico").value = "s1"; a.ev("aoEscolherServicoAtendimento()");
    el(a, "atendMaterial").value = "p1"; digitar(a, "atendMaterialQtd", "0,5");
    assert.equal(await a.ev("registrarAtendimento()"), true);
    assert.deepEqual(a.json("extras.atendimentos.map((x) => x.materiais)"), [[{ produtoId: "p1", nome: "Pomada", qtd: 0.5, custo: 10 }]]);
    // quantidade errada: avisa e não registra
    el(a, "atendMaterial").value = "p1"; digitar(a, "atendMaterialQtd", "1,2,3");
    await a.ev("registrarAtendimento()");
    assert.equal(a.json("extras.atendimentos.length"), 1); assert.match(el(a, "mensagemAtendimento").textContent, /quantidade/);
    // adicionado pelo botão: não entra duas vezes
    a.ev("limparMateriaisDoAtendimento()"); el(a, "atendMaterial").value = "p1"; digitar(a, "atendMaterialQtd", "2"); a.ev("aoAdicionarMaterial()");
    await a.ev("registrarAtendimento()");
    assert.equal(a.json("extras.atendimentos[1].materiais[0].qtd"), 2);
  } finally { a.fechar(); }
});

test("serviço novo aparece na hora na Fidelidade", async () => {
  const a = await app();
  try {
    el(a, "servicoNome").value = "Barba"; digitar(a, "servicoPreco", "30,00");
    await a.ev("aoAdicionarServico({ preventDefault() {} })");
    assert.equal(a.json("extras.servicos[1].preco"), 30);
    assert.ok([...el(a, "fidExtraServico").options].some((o) => o.textContent === "Só Barba"));
    assert.equal(el(a, "atendServico").value, a.json("extras.servicos[1].id"));
  } finally { a.fechar(); }
});
