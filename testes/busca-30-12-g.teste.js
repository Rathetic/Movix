/* Busca de 30/12 (15ª): meta com 100% antes da hora, sugestão de meta, km do veículo novo e álcool ou gasolina com três casas. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), { criarApp, SEED_BASE, RAIZ } = require("./_app");
const HOJE = (() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); })();
const el = (a, id) => a.w.document.getElementById(id);
const abrir = (mais = {}) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), ...mais } });
const ganho = (valor, data = HOJE) => ({ id: "g" + data, descricao: "Ganho", tipo: "ganho", categoria: "Outros", valor, data });

test("o aviso da meta só diz 100% quando ela foi batida", async () => {
  const a = await abrir({ "motograna:movimentacoes": [ganho(998)], "motograna:metaSemanal": "1000", "motograna:metaMensal": "1000" });
  try {
    assert.equal(el(a, "listaAlertas").textContent.match(/99% • lucro/g).length, 2); assert.doesNotMatch(el(a, "listaAlertas").textContent, /100%/);
    a.ev("movimentacoes[0].valor = 1000; atualizarTela()"); assert.equal(el(a, "listaAlertas").textContent.match(/100% • lucro/g).length, 2);
  } finally { a.fechar(); }
});

test("a sugestão de meta é de 10% a mais, sem pular uma dezena", async () => {
  const a = await abrir();
  try {
    const sugere = (v) => a.ev("movimentacoes = [-28, -21, -14, -7].map((n) => ({ id: 'x' + n, descricao: 'x', tipo: 'ganho', categoria: 'Outros', valor: " + v + ", data: deslocar(obterPeriodos()[1].inicio, n) })); sugestaoDeMeta(false).meta");
    assert.deepEqual([100, 900, 1000, 3000, 905].map(sugere), [110, 990, 1100, 3300, 1000]);
  } finally { a.fechar(); }
});

test("veículo novo com km impossível é recusado, porque o km não diminui depois", async () => {
  const a = await abrir();
  try {
    const antes = a.ev("extras.veiculos.length");
    el(a, "apelidoVeic").value = "Fiorino"; el(a, "kmVeic").value = "4500000";
    await a.ev("aoSalvarVeiculo({ preventDefault() {} })");
    assert.match(el(a, "mensagemVeiculo").textContent, /limite aceito/); assert.equal(a.ev("extras.veiculos.length"), antes); assert.equal(a.ev('extras.veiculos.some((v) => v.apelido === "Fiorino")'), false);
    el(a, "kmVeic").value = "450000"; await a.ev("aoSalvarVeiculo({ preventDefault() {} })");
    assert.equal(a.ev('extras.veiculos.find((v) => v.apelido === "Fiorino").kmAtual'), 450000);
  } finally { a.fechar(); }
});

test("álcool ou gasolina usa as três casas do preço da bomba", async () => {
  const a = await abrir();
  try {
    if (!a.ev('typeof acoesDoCliente === "function"')) a.ev(fs.readFileSync(path.join(RAIZ, "conforto.js"), "utf8"));
    const flex = (x, g) => { el(a, "flexAlcool").value = x; el(a, "flexGasolina").value = g; el(a, "flexGasolina").dispatchEvent(new a.w.Event("input", { bubbles: true })); return el(a, "flexResultado").textContent; };
    assert.match(flex("4,129", "5,899"), /^Vá de álcool/); assert.match(flex("4,134", "5,899"), /^Vá de gasolina/); assert.match(flex("4,20", "6,00"), /^Dá no mesmo/);
  } finally { a.fechar(); }
});
