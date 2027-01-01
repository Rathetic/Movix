/* Busca de 01/01 (5ª rodada): o que a pessoa está digitando continua na tela quando ela é refeita por algo que chegou da nuvem ou de outra janela. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const D = "2026-12-01", atend = (id, clienteId, nome, valor) => ({ id, nome, clienteId, precoTabela: valor, desconto: 0, valor, data: D, recebido: false });
const SEED = { "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: true } },
  "motograna:objetivos": [{ id: "o1", nome: "Moto", meta: 1000, guardado: 100 }, { id: "o2", nome: "Viagem", meta: 500, guardado: 10 }],
  "motograna:clientes": [{ id: "c1", nome: "Ana" }, { id: "c2", nome: "Bruno" }], "motograna:atendimentos": [atend("a1", "c1", "Corte", 40), atend("a2", "c1", "Barba", 30), atend("a3", "c2", "Corte", 50)] };
const com = (f) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), ...SEED } }), doc = a.w.document;
  const campo = (chave) => [...doc.querySelectorAll("[data-rascunho]")].find((c) => c.dataset.rascunho === chave), por = (c, v) => { c.value = v; c.dispatchEvent(new a.w.Event("input", { bubbles: true })); };
  try { await f({ a, $: (id) => doc.getElementById(id), campo, por, doc }); } finally { a.fechar(); }
};

test("Cofrinho: valor digitado, conta do ritmo e cursor continuam; o valor usado sai só do objetivo dele", com(async ({ a, campo, por, doc }) => {
  por(campo("objetivo:o1"), 50); por(campo("objetivo:o2"), "12,"); campo("objetivo:o2").focus(); campo("objetivo:o2").setSelectionRange(1, 1);
  const antes = campo("objetivo:o2"); a.ev("atualizarTela()"); const c = campo("objetivo:o2");
  assert.notEqual(c, antes); assert.equal(a.ev("textoCru")(c), "12,"); assert.equal(doc.activeElement, c); assert.equal(c.selectionStart, 1); assert.equal(c.dataset.voltou, undefined);
  assert.equal(campo("objetivo:o1").value, "50"); assert.match(campo("objetivo:o1").closest(".objetivo").textContent, /faltam 18 meses/);
  await a.ev("movimentarObjetivo('o1', 1, 50)"); await a.quieto();
  assert.equal(campo("objetivo:o1").value, "", "já guardado: não pode ser guardado de novo sem querer"); assert.equal(a.ev("textoCru")(campo("objetivo:o2")), "12,");
}));
test("Recebimentos: a forma de pagamento escolhida não volta para vazio", com(async ({ a, campo }) => {
  campo("atendimento:a1").value = "pix"; campo("atendimento:a3").value = "dinheiro"; campo("tudo:c1").value = "pix";
  assert.equal(campo("atendimento:a1").value, "pix"); assert.equal(campo("atendimento:a3").value, "dinheiro");
  a.ev("atualizarTela()"); assert.equal(campo("atendimento:a1").value, "pix"); assert.equal(campo("tudo:c1").value, "pix");
  await a.ev("marcarAtendimentoRecebido('a1', 'pix')"); await a.quieto();
  assert.equal(campo("atendimento:a1"), undefined); assert.equal(campo("atendimento:a2").value, ""); assert.equal(campo("atendimento:a3").value, "dinheiro");
}));
test("Fidelidade: a regra digitada pela metade fica; sem mexer, o campo acompanha o que foi gravado", com(async ({ a, $ }) => {
  const mudar = (p) => { a.w.localStorage.setItem("motograna:fidelidade", JSON.stringify(p)); assert.equal(a.ev("atualizarPreferencia('motograna:fidelidade')"), true); a.ev("atualizarTela()"); };
  mudar({ meta: 8, recompensa: "1 corte" }); assert.equal($("fidMeta").value, "8"); assert.equal($("fidRecompensa").value, "1 corte"); assert.equal(a.ev("programaFidelidade.meta"), 8);
  $("fidMeta").value = 5; $("fidRecompensa").focus(); a.ev("atualizarTela()"); assert.equal($("fidMeta").value, "5", "passou para o campo do lado: a meta nova não some");
  $("fidRecompensa").value = "1 barba "; $("fidRecompensa").blur(); await a.ev("aoSalvarFidelidade({ preventDefault() {} })"); await a.quieto(); assert.deepEqual(a.lsJson("motograna:fidelidade"), { meta: 5, recompensa: "1 barba" });
  mudar({ meta: 9, recompensa: "1 corte" }); assert.equal($("fidMeta").value, "9", "depois de salvar, volta a acompanhar"); assert.equal($("fidRecompensa").value, "1 corte");
}));
