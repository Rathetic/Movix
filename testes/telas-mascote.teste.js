"use strict";
/* Telas internas com o mascote: o cartão do Início repete os números do "Resumo de hoje" e cada tela tem a sua pintura. */
const test = require("node:test"); const assert = require("node:assert/strict"); const fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE } = require("./_app");
const RAIZ = path.resolve(__dirname, ".."), ler = (a) => fs.readFileSync(path.join(RAIZ, a), "utf8");
const d = new Date(), hoje = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const reg = (id, tipo, valor, categoria, data = hoje) => ({ id, descricao: "x", tipo, categoria, valor, data });
const abrir = (lista) => criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), "motograna:movimentacoes": lista } });
const t = (app, id) => app.w.document.getElementById(id).textContent.replace(/\s/g, " ");

test("o mascote mostra o lucro de hoje, igual ao Resumo de hoje, sem contar outros dias", async () => {
  const app = await abrir([reg("a", "ganho", 150, "iFood"), reg("b", "despesa", 38.5, "Combustível"), reg("c", "ganho", 999, "iFood", "2026-01-02")]);
  try {
    assert.equal(t(app, "olaLucro"), "R$ 111,50"); assert.equal(t(app, "olaGanhos"), "R$ 150,00"); assert.equal(t(app, "olaDespesas"), "R$ 38,50");
    assert.match(t(app, "resumoDia"), /Lucro líquido\s*R\$ 111,50/); assert.match(t(app, "olaOi"), /^(Bom dia|Boa tarde|Boa noite)$/);
  } finally { app.fechar(); }
});
test("sem registro hoje, convida a registrar", async () => {
  const app = await abrir([reg("c", "ganho", 999, "iFood", "2026-01-02")]);
  try { assert.match(t(app, "olaFrase"), /primeiro ganho/); assert.equal(t(app, "olaLucro"), "R$ 0,00"); } finally { app.fechar(); }
});
test("dia no vermelho avisa e mostra o valor negativo", async () => {
  const app = await abrir([reg("a", "ganho", 10, "iFood"), reg("b", "despesa", 40, "Combustível")]);
  try { assert.match(t(app, "olaFrase"), /saiu mais do que entrou/); assert.match(t(app, "olaLucro"), /30,00/); assert.ok(app.w.document.getElementById("olaLucro").classList.contains("d")); } finally { app.fechar(); }
});
test("Mês troca o período, o olho esconde os valores e a escolha fica guardada", async () => {
  const app = await abrir([reg("a", "ganho", 150, "iFood"), reg("b", "ganho", 50, "iFood", hoje.slice(0, 8) + "01")]), $ = (id) => app.w.document.getElementById(id);
  try {
    app.w.document.querySelector('#olaAbas [data-periodo="2"]').click(); assert.equal(t(app, "olaRotulo"), "Lucro do mês"); assert.equal(t(app, "olaLucro"), "R$ 200,00");
    $("btnOcultar").click(); assert.ok(app.w.document.documentElement.classList.contains("valores-ocultos")); assert.equal(app.ls("movix:ocultar-valores"), "1"); assert.equal($("btnOcultar").getAttribute("aria-label"), "Mostrar valores");
    $("btnOcultar").click(); assert.equal(app.ls("movix:ocultar-valores"), "0");
  } finally { app.fechar(); }
});
test("o atalho Planos do topo nasce escondido, aparece no site com vendas e nunca no app Android", async () => {
  for (const p of ["", "www/"]) assert.match(ler(p + "index.html"), /id="topoPlanos" href="#\/planos" hidden/);
  const app = await abrir([]), a = app.w.document.getElementById("topoPlanos");
  try {
    assert.equal(a.hidden, app.json("MOVIX_CONFIG.vendas") !== true);
    app.w.Capacitor = { isNativePlatform: () => true }; app.ev("iniciarOla()"); assert.equal(a.hidden, true);
  } finally { app.fechar(); }
});
test("cada tela tem a sua pintura, leve, na raiz, em www e na lista para abrir sem internet", () => {
  const css = ler("style.css"), usadas = [...new Set(css.match(/img\/tela-[a-z]+\.webp/g))]; assert.equal(usadas.length, 15);
  for (const a of usadas) { assert.ok(ler("sw.js").includes('"' + a + '"'), a); for (const p of ["", "www/"]) assert.ok(fs.statSync(path.join(RAIZ, p + a)).size < 70000, p + a); }
});
