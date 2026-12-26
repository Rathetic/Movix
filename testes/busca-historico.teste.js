"use strict";
/* Procurar no Histórico do Financeiro: filtra só a lista, nunca os registros nem os totais. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, RAIZ } = require("./_app");
const m = (id, descricao, tipo, categoria, valor, data) => ({ id, descricao, tipo, categoria, valor, data });
const LISTA = [m("a", "Corridas da manhã", "ganho", "iFood", 150.5, "2026-12-10"), m("b", "Gasolina", "despesa", "Combustível", 40, "2026-12-09"), m("c", "Troca de óleo", "despesa", "Manutenção", 1120, "2026-11-20"),
  m("d", "Corridas", "ganho", "99", 200, "2026-11-19"), m("e", "Frete", "ganho", "Outros", 80, "2025-12-31"), m("f", "Almoço", "despesa", "Alimentação", 25, "2026-12-08")];
const abrir = async (lista, f) => { const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), "motograna:movimentacoes": lista } }), $ = (id) => a.w.document.getElementById(id);
  const ids = () => [...$("listaHistorico").querySelectorAll(".btn-excluir")].map((b) => b.dataset.id).join(""), buscar = (t) => { $("buscaHistorico").value = t; $("buscaHistorico").dispatchEvent(new a.w.Event("input")); return ids(); };
  try { await f(a, $, ids, buscar); } finally { a.fechar(); } };

test("busca por texto sem acento, categoria, data e valor; várias palavras se somam", () => abrir(LISTA, (a, $, ids, buscar) => {
  const antes = a.json("[movimentacoes, calcularTotais()]"); assert.equal($("filtrosHistorico").hidden, false); assert.equal(ids(), "abfcde"); assert.equal($("filtroAtivoHistorico").hidden, true);
  for (const [t, r] of [["oleo", "c"], ["CORRIDAS", "ad"], ["corridas 99", "d"], ["manutencao", "c"], ["20/11", "c"], ["150,50", "a"], ["150.5", "a"], ["1.120", "c"], ["R$ 40", "b"], ["  ", "abfcde"], ["zzz", ""], ["(.*", ""]]) assert.equal(buscar(t), r, t);
  assert.match($("listaHistorico").textContent, /Nada encontrado/); assert.match($("resumoFiltroHistorico").textContent, /^0 movimentações$/); assert.deepEqual(a.json("[movimentacoes, calcularTotais()]"), antes);
}));
test("tipo e mês juntos, soma do que aparece e botão Limpar", () => abrir(LISTA, (a, $, ids) => {
  assert.deepEqual([...$("filtroMesHistorico").options].map((o) => o.value), ["", "2026-12", "2026-11", "2025-12"]); assert.equal($("filtroMesHistorico").options[1].textContent, "Dezembro de 2026");
  $("filtroMesHistorico").value = "2026-12"; $("filtroMesHistorico").dispatchEvent(new a.w.Event("change")); assert.equal(ids(), "abf"); assert.match($("resumoFiltroHistorico").textContent, /^3 movimentações • ganhos R\$\s150,50 • despesas R\$\s65,00$/);
  const despesas = $("filtroTipoHistorico").querySelector('[data-tipo="despesa"]'); despesas.click(); assert.equal(ids(), "bf"); assert.equal(despesas.getAttribute("aria-pressed"), "true"); assert.doesNotMatch($("resumoFiltroHistorico").textContent, /ganhos/);
  $("btnLimparFiltroHistorico").click(); assert.equal(ids(), "abfcde"); assert.equal($("filtroAtivoHistorico").hidden, true); assert.equal($("filtroMesHistorico").value, "");
}));
test("excluir o último registro do mês escolhido volta para todos os meses", () => abrir(LISTA, (a, $, ids) => {
  a.ev('mudarFiltroHistorico({ mes: "2025-12" })'); assert.equal(ids(), "e"); a.ev('movimentacoes = movimentacoes.filter((x) => x.id !== "e"); renderizarHistorico()'); assert.equal(ids(), "abfcd"); assert.equal($("filtroMesHistorico").value, "");
}));
test("com poucas movimentações a busca não aparece; com muitas, o Mostrar mais conta só o que foi achado", async () => {
  await abrir(LISTA.slice(0, 5), (a, $) => assert.equal($("filtrosHistorico").hidden, true));
  await abrir(Array.from({ length: 130 }, (_, i) => m("i" + i, i % 2 ? "Par" : "Impar", "ganho", "iFood", 1, "2026-12-10")), (a, $, ids, buscar) => {
    buscar("impar"); assert.equal($("listaHistorico").querySelectorAll(".item").length, 10); assert.match($("contagemHistorico").textContent, /10 de 65/); $("btnMaisHistorico").click(); $("btnMaisHistorico").click(); assert.equal($("listaHistorico").querySelectorAll(".item").length, 65); assert.equal($("maisHistorico").hidden, true);
  });
});
test("raiz e www iguais", () => { for (const f of ["script.js", "style.css"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), f); });
