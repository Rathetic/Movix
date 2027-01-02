/* Tela refeita no meio da digitação (sincronização, outra janela): a próxima tecla continua o número, em vez de apagar o que já estava lá. Chromium de verdade.
   Uso: node testes/digitando_chromium.js (precisa do playwright). Dados fictícios; nenhuma rede externa. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" };
let falhas = 0;
const certo = (n, ok, extra) => { if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify(extra))); };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); }
  fs.readFile(path.join(RAIZ, u), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u)] || "text/plain" }); r.end(e ? "" : d); }); });
const seed = { "movix:modo-local": "1", "movix:idade": { maior18: true, em: "2026-12-23T00:00:00Z" }, "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: true } },
  "motograna:contas": [{ id: "k1", nome: "Luz", categoria: "Energia", valor: 150, dia: 1, inicio: new Date().toISOString().slice(0, 7), feitos: {} }],
  "motograna:objetivos": [{ id: "o1", nome: "Moto", meta: 1000, guardado: 100 }] };
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch();
  const ctx = await nav.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, locale: "pt-BR" }); await ctx.route((u) => u.origin !== base, (r) => r.abort());
  const abrir = async () => { const p = await ctx.newPage(); await p.goto(base + "/index.html"); await p.waitForFunction(() => document.documentElement.dataset.rota === "inicio"); return p; };
  const v = await ctx.newPage(); await v.goto(base + "/vazio"); await v.evaluate((d) => Object.entries(d).forEach(([k, x]) => localStorage.setItem(k, typeof x === "string" ? x : JSON.stringify(x))), seed); await v.close();
  const p = await abrir(), outra = await abrir(), campo = '[data-rascunho="objetivo:o1"]';
  await p.bringToFront(); await p.evaluate(() => { abrirRecolhido("listaObjetivos"); location.hash = "#/" + document.getElementById("listaObjetivos").closest("[data-rota]")?.dataset.rota; });
  await p.evaluate((s) => { for (let e = document.querySelector(s); e; e = e.parentElement) { e.hidden = false; if (getComputedStyle(e).display === "none") e.style.setProperty("display", "block", "important"); } }, campo);
  await p.focus(campo); await p.keyboard.type("12"); await p.evaluate((s) => { window.antigo = document.querySelector(s); }, campo);
  await outra.evaluate(async () => { await gravarOuDesfazer(() => { extras.objetivos.push({ id: "o2", nome: "Viagem", meta: 500, guardado: 0 }); salvarExtras("objetivos"); }); });
  await p.waitForFunction((s) => document.querySelector(s) !== window.antigo && extras.objetivos.length === 2, campo); await p.waitForTimeout(50);
  await p.keyboard.type("5"); const r = await p.evaluate((s) => document.querySelector(s).value, campo);
  certo("a tecla depois da atualização continua o número", r === "125", r);
  // Lançar conta: o valor já vem preenchido e selecionado ao abrir, e a tela refeita no meio não traz o sugerido de volta
  await p.evaluate(() => { location.hash = "#/financeiro"; }); await p.click(".conta-btn-lancar"); await p.waitForTimeout(50); await p.keyboard.type("18"); await p.evaluate(() => { window.antigo = document.getElementById("conta-number"); });
  await outra.evaluate(async () => { await gravarOuDesfazer(() => { extras.objetivos.push({ id: "o3", nome: "Pneu", meta: 300, guardado: 0 }); salvarExtras("objetivos"); }); });
  await p.waitForFunction(() => document.getElementById("conta-number") !== window.antigo && extras.objetivos.length === 3); await p.waitForTimeout(50);
  await p.keyboard.type("7,40"); const c = await p.evaluate(() => document.getElementById("conta-number").value);
  certo("lançar conta: a digitação continua depois da atualização", c === "187.40", c);
  await nav.close(); srv.close(); process.exit(falhas ? 1 : 0);
})();
