/* Busca de 31/12 (19ª): toque duplo nos formulários e nas listas, fonte padrão repetida ao importar backup. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const el = (a, id) => a.w.document.getElementById(id);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const FONTE = (id, nome) => ({ id, nome, dataInicio: "2026-12-01", ativa: true, padrao: true, atividade: "entrega", tipo: "propria" });
const abrir = (mais) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:perfil": { profissao: "barbeiro", modulos: { servicos: true, clientes: true, jornada: true } }, ...mais } });
const digitar = (a, campo, v) => { campo.value = v; campo.dispatchEvent(new a.w.Event("input", { bubbles: true })); };

test("dois toques em Registrar: grava uma vez e a mensagem continua sendo a de sucesso", async () => {
  const a = await abrir();
  try {
    const botao = el(a, "formObjetivo").querySelector("button[type=submit], button:not([type])");
    digitar(a, el(a, "nomeObjetivo"), "Moto nova"); digitar(a, el(a, "metaObjetivo"), "500");
    botao.click(); await a.quieto(); await espera(30); botao.click(); await a.quieto(); await espera(30);
    assert.equal(a.ev("extras.objetivos.length"), 1);
    assert.equal(el(a, "mensagemCofrinho").textContent, "Objetivo criado!");
    // não gravou: a nova tentativa vale na hora
    el(a, "mensagemCofrinho").classList.add("erro-msg"); botao.click(); await espera(30);
    assert.match(el(a, "mensagemCofrinho").textContent, /Dê um nome/);
    // mudou alguma coisa no formulário: é outro registro, mesmo logo em seguida
    digitar(a, el(a, "nomeObjetivo"), "Capacete"); digitar(a, el(a, "metaObjetivo"), "200");
    botao.click(); await a.quieto(); await espera(30);
    assert.equal(a.ev("extras.objetivos.length"), 2);
  } finally { a.fechar(); }
});

test("toque duplo numa lista refeita não aciona o botão que apareceu no lugar; o mesmo botão e o teclado continuam valendo", async () => {
  const a = await abrir();
  try {
    a.ev(`var cliques = []; ["um", "dois"].forEach((n) => { const b = document.createElement("button"); b.id = "t-" + n; b.type = "button"; b.onclick = () => cliques.push(n); document.body.append(b); });`);
    const tocar = (id, detail) => el(a, id).dispatchEvent(new a.w.MouseEvent("click", { bubbles: true, cancelable: true, detail }));
    tocar("t-um", 1); tocar("t-dois", 2); assert.deepEqual(a.json("cliques"), ["um"]);
    tocar("t-dois", 1); tocar("t-dois", 2); tocar("t-dois", 3); assert.deepEqual(a.json("cliques"), ["um", "dois", "dois", "dois"]);
    tocar("t-dois", 1); digitar(a, el(a, "nomeObjetivo"), "x"); tocar("t-um", 2); assert.equal(a.json("cliques").at(-1), "um", "mexeu num campo no meio: é outro toque");
    a.ev("cliques.length = 4"); tocar("t-um", 0); assert.equal(a.json("cliques").length, 5);
    tocar("t-dois", 1); tocar("t-um", 0); tocar("t-dois", 2); assert.equal(a.json("cliques").length, 8, "clique do próprio app no meio não conta como outro botão");
  } finally { a.fechar(); }
});

test("importar backup não deixa duas fontes padrão na mesma atividade", async () => {
  const a = await abrir({ "motograna:fontes": [FONTE("f1", "Loja daqui")] });
  try {
    a.ev(`gravarOuDesfazer(() => importarExtras({ fontes: ${JSON.stringify([FONTE("f2", "Loja do arquivo"), { ...FONTE("f3", "Corridas"), atividade: "corrida" }])} }))`); await a.quieto();
    assert.deepEqual(a.json("extras.fontes.map((f) => [f.id, f.padrao === true])"), [["f1", true], ["f2", false], ["f3", true]]);
  } finally { a.fechar(); }
});

test("Desempenho: valores iguais aparecem como iguais, não como alta de 0%", async () => {
  const a = await abrir();
  try {
    assert.match(a.ev(`linhaComparacao("x", 10, 10).textContent`), /, igual$/);
    assert.match(a.ev(`linhaComparacao("x", 20, 10).textContent`), /▲ 100%$/);
    assert.doesNotMatch(a.ev(`linhaComparacao("x", 0, 0).textContent`), /igual|▲/);
  } finally { a.fechar(); }
});
