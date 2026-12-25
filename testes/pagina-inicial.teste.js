/* Página inicial (lobby): preços só no site com as vendas ligadas; textos iguais aos da tela Planos; nada de venda no app Android. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const RAIZ = path.join(__dirname, ".."), ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const AVISO = "#/planos";

// Só o lobby.js real, com as dependências (script.js e auth.js) reduzidas ao que ele usa
function abrir({ vendas = true, nativo = false, hash = "" } = {}) {
  const dom = new JSDOM(ler("index.html").replace(/<script[\s\S]*?<\/script>/g, ""), { url: "https://exemplo.test/" + hash, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; w.rolou = []; w.modos = [];
  w.Element.prototype.scrollIntoView = function () { w.rolou.push(this.id); };
  w.eval(`var MOVIX_CONFIG = { vendas: ${vendas} }; var sessao = null; var $ = (id) => document.getElementById(id);
    var appNativo = () => ${nativo}; var lerConfiguracao = () => ({ ok: true }); var definirModoAuth = (m) => modos.push(m);
    var maioridadeDeclarada = () => true, declararMaioridade = () => {};` + ler("lobby.js"));
  return { w, $: (id) => w.document.getElementById(id), clicar: (id) => w.document.getElementById(id).click(),
    entrar: async () => { w.eval("sessao = {}"); w.document.dispatchEvent(new w.CustomEvent("movix:auth", { detail: { logado: true } })); await new Promise((r) => setTimeout(r, 30)); } };
}

test("preços aparecem no site com as vendas ligadas", () => assert.equal(abrir().$("lobbyPlanos").hidden, false));
test("preços não aparecem com as vendas desligadas", () => assert.equal(abrir({ vendas: false }).$("lobbyPlanos").hidden, true));
test("preços não aparecem no app Android, nem por link direto", async () => {
  const a = abrir({ nativo: true, hash: AVISO }); await new Promise((r) => setTimeout(r, 40));
  assert.ok([...a.w.document.querySelectorAll("[data-so-venda]")].every((e) => e.hidden)); assert.deepEqual(a.w.rolou, []);
});
test("sem o lobby.js os preços ficam escondidos, e fora do bloco não há preço nem PRO", () => {
  for (const p of ["", "www/"]) {
    const l = new JSDOM(ler(p + "index.html")).window.document.getElementById("lobby"), venda = [...l.querySelectorAll("[data-so-venda]")];
    assert.ok(venda.includes(l.querySelector("#lobbyPlanos"))); venda.forEach((e) => { assert.equal(e.hidden, true); e.remove(); }); assert.doesNotMatch(l.textContent, /R\$ 1[12]|PRO\b|assinar/);
  }
});
test("Testar o PRO leva ao cadastro e, depois de entrar, à tela Planos", async () => {
  const a = abrir(); a.clicar("lobbyQueroPro"); assert.deepEqual([...a.w.modos], ["criar"]);
  await a.entrar(); assert.equal(a.w.location.hash, AVISO);
});
test("Criar conta e Começar grátis não levam a Planos, mesmo depois de tocar em Testar o PRO", async () => {
  for (const id of ["lobbyCriar", "lobbyCriarFim", "lobbyComecarFree"]) { const a = abrir(); a.clicar("lobbyQueroPro"); a.clicar(id); await a.entrar(); assert.equal(a.w.location.hash, ""); }
});
test("link direto #/planos, sem login, mostra os planos", async () => {
  const a = abrir({ hash: AVISO }); await new Promise((r) => setTimeout(r, 40)); assert.deepEqual([...a.w.rolou], ["lobbyPlanos"]);
});
test("preços e limites iguais aos da tela Planos", () => {
  const d = new JSDOM(ler("index.html")).window.document, limpo = (e) => e.textContent.replace(/\s+/g, " ").trim();
  const ini = [...d.querySelectorAll("#lobbyPlanos article")], app = [...d.querySelectorAll(".plano-card")];
  [0, 1].forEach((n) => assert.equal(limpo(ini[n].querySelector(".plano-preco")), limpo(app[n].querySelector(".plano-preco"))));
  const m = ler("planos.js").match(/LIMITES_FREE = Object\.freeze\(\{ veiculos: (\d+), servicos: (\d+), clientes: (\d+), fidelidade: (\d+) \}\)/);
  assert.ok(limpo(ini[0]).includes(`${m[1]} veículo, ${m[2]} serviços e ${m[3]} clientes`)); assert.ok(limpo(ini[0]).includes(`${m[4]} programa de fidelidade`));
});
test("todas as imagens do mascote existem na raiz e em www, têm descrição e ficam leves", () => {
  const im = [...new JSDOM(ler("index.html")).window.document.querySelectorAll('#lobby img[src*="mascote-"]')]; assert.equal(im.length, 7);
  im.forEach((e) => { assert.ok(e.alt.length > 10); for (const p of ["", "www/"]) assert.ok(fs.statSync(path.join(RAIZ, p + e.getAttribute("src"))).size < 90000, e.src); });
});
test("a página não promete conectar banco nem inteligência artificial", () => {
  const t = new JSDOM(ler("index.html")).window.document.getElementById("lobby").textContent;
  assert.doesNotMatch(t, /\bIA\b|inteligência artificial|open finance/i); assert.match(t, /não se conecta ao seu banco/);
});
