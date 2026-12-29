/* Varredura de 29/12: avisos em partes, atalhos das telas compridas, entrar/criar conta, página 404 e arquivos mais leves. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, RAIZ } = require("./_app");
const raiz = RAIZ || path.join(__dirname, ".."), ler = (f) => fs.readFileSync(path.join(raiz, f), "utf8");

test("Início mostra os quatro primeiros avisos, com os vencidos na frente, e abre o resto", async () => {
  const app = await criarApp();
  try {
    const $ = (id) => app.w.document.getElementById(id);
    app.w.eval('alertasDeCuidado = () => [["neutro", "💰 a", ""], ["neutro", "💾 b", ""], ["ok", "🎯 c", ""], ["neutro", "📝 d", ""], ["neutro", "📝 e", ""], ["vencido", "📄 f", ""]]; renderizarAlertas();');
    const titulos = () => [...$("listaAlertas").querySelectorAll("strong")].map((x) => x.textContent.trim());
    assert.match(titulos()[0], /f$/); assert.equal(titulos().length, 6);
    assert.equal($("listaAlertas").classList.contains("so-primeiros"), true);
    assert.equal($("btnTodosAlertas").hidden, false); assert.equal($("btnTodosAlertas").textContent, "Ver mais 2 avisos");
    $("btnTodosAlertas").click();
    assert.equal($("listaAlertas").classList.contains("so-primeiros"), false); assert.equal($("btnTodosAlertas").getAttribute("aria-expanded"), "true");
    app.w.eval('alertasDeCuidado = () => [["neutro", "💰 a", ""]]; renderizarAlertas();');
    assert.equal($("btnTodosAlertas").hidden, true);
  } finally { app.fechar(); }
});

test("Entrar e criar conta têm o próprio título e a explicação do que vai para a conta", async () => {
  const app = await criarApp();
  try {
    const t = () => app.w.document.getElementById("tituloAuth").textContent;
    app.w.eval('definirModoAuth("criar")'); assert.match(t(), /Criar sua conta/);
    app.w.eval('definirModoAuth("entrar")'); assert.match(t(), /Entrar/);
    assert.match(app.w.document.getElementById("contaVisitante").textContent, /Clientes, serviços e atendimentos só vão se você ligar/);
  } finally { app.fechar(); }
});

test("Atalhos das telas compridas aparecem só para blocos que existem na tela", async () => {
  const app = await criarApp({ seed: { "motograna:perfil": { profissao: "mecanico", modulos: {}, atualizadoEm: new Date().toISOString() } } });
  try {
    app.w.matchMedia = app.w.matchMedia || (() => ({ matches: false, addEventListener() {} }));
    app.w.eval(ler("nav.js"));
    const b = (r) => [...app.w.document.querySelectorAll('[data-pagina="' + r + '"] .ir-para button')];
    assert.deepEqual(b("financeiro").map((x) => x.textContent), ["Registrar", "Metas", "Contas", "Histórico"]);
    app.w.location.hash = "#/servicos"; await new Promise((r) => setTimeout(r, 50));
    assert.equal(b("servicos").find((x) => x.textContent === "Produtos").hidden, true, "Produtos é do PRO e está escondido");
    assert.equal(b("servicos").find((x) => x.textContent === "Atendimentos").hidden, false);
    app.w.document.getElementById("cardProdutos").hidden = false; await new Promise((r) => setTimeout(r, 20));
    assert.equal(b("servicos").find((x) => x.textContent === "Produtos").hidden, false, "o PRO chegou com a tela aberta");
    b("servicos").concat(b("financeiro")).forEach((x) => assert.ok(app.w.document.getElementById(x.dataset.irBloco)));
  } finally { app.fechar(); }
});

test("Página 404 em português, sem script e com endereços que valem em qualquer pasta", () => {
  const h = ler("404.html");
  assert.match(h, /lang="pt-BR"/); assert.doesNotMatch(h, /<script/);
  [...h.matchAll(/(?:src|href)="([^"]+)"/g)].forEach((m) => assert.ok(m[1].startsWith("/"), m[1]));
});

test("Logo e letras leves existem no site e no app, e a cópia sem internet usa os mesmos arquivos", () => {
  const css = ler("style.css"), sw = ler("sw.js");
  ["img/logo-movix-finance-540.webp", "fonts/inter-400.woff2", "fonts/inter-600.woff2", "fonts/inter-700.woff2", "fonts/inter-800.woff2"].forEach((f) => {
    assert.ok(fs.existsSync(path.join(raiz, f)) && fs.existsSync(path.join(raiz, "www", f)), f); assert.ok(sw.includes('"' + f + '"'), f);
    if (f.startsWith("fonts")) assert.ok(css.includes(f));
  });
  assert.doesNotMatch(ler("index.html"), /logo-movix-finance-540\.png/);
});
