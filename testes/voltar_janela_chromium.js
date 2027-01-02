/* Voltar do navegador e Esc com uma janela (dialog) aberta, e leitor de documentos sem entradas mortas no histórico. Chromium de verdade.
   Uso: node testes/voltar_janela_chromium.js (precisa do playwright). Dados fictícios; nenhuma rede externa. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" };
let falhas = 0;
const certo = (n, ok, extra) => { if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify(extra))); };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); }
  fs.readFile(path.join(RAIZ, u), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u)] || "text/plain" }); r.end(e ? "" : d); }); });
const seed = { "movix:modo-local": "1", "movix:idade": { maior18: true, em: "2026-12-23T00:00:00Z" }, "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: true } },
  "motograna:clientes": [{ id: "c1", nome: "Ana" }] };
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch();
  const ctx = await nav.newContext({ viewport: { width: 1100, height: 800 }, locale: "pt-BR" }); await ctx.route((u) => u.origin !== base, (r) => r.abort());
  const v = await ctx.newPage(); await v.goto(base + "/vazio"); await v.evaluate((d) => Object.entries(d).forEach(([k, x]) => localStorage.setItem(k, typeof x === "string" ? x : JSON.stringify(x))), seed); await v.close();
  const p = await ctx.newPage(), erros = []; p.on("pageerror", (e) => erros.push(String(e)));
  let perguntas = 0, resposta = true; p.on("dialog", (d) => { perguntas++; resposta ? d.accept() : d.dismiss(); });
  await p.goto(base + "/index.html"); await p.waitForFunction(() => document.documentElement.dataset.rota === "inicio");
  const ir = (h) => p.evaluate((x) => { location.hash = x; }, h).then(() => p.waitForTimeout(150));
  const estado = () => p.evaluate(() => ({ hash: location.hash, rota: document.documentElement.dataset.rota, aberta: (document.querySelector("dialog[open]") || {}).id || "" }));
  const voltar = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(800); };
  const editar = () => p.evaluate(() => editarRegistro("clientes", "c1"));
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  await ir("#/servicos"); await ir("#/clientes");
  await editar(); await voltar();
  let e = await estado(); certo("voltar com a janela aberta só fecha a janela", igual(e, { hash: "#/clientes", rota: "clientes", aberta: "" }) && perguntas === 0, [e, perguntas]);
  await voltar(); e = await estado(); certo("o voltar seguinte muda de tela", igual(e, { hash: "#/servicos", rota: "servicos", aberta: "" }), e);

  await ir("#/clientes"); await editar(); await p.fill("#editar-nome", "Ana Paula"); resposta = false; await voltar();
  e = await estado(); certo("com algo digitado, pergunta; Cancelar mantém a janela", perguntas === 1 && igual(e, { hash: "#/clientes", rota: "clientes", aberta: "dlgEditar" }) && (await p.inputValue("#editar-nome")) === "Ana Paula", [e, perguntas]);
  await p.click("#editar-nome"); await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  e = await estado(); certo("Esc com algo digitado também pergunta", perguntas === 2 && e.aberta === "dlgEditar", [e, perguntas]);
  resposta = true; await p.click("#editar-nome"); await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  e = await estado(); certo("OK fecha sem salvar", perguntas === 3 && e.aberta === "" && (await p.evaluate(() => extras.clientes[0].nome)) === "Ana", [e, perguntas]);

  await ir("#/inicio"); await p.evaluate(() => $("btnRegistrarDespesa").click()); await p.fill("#dlgRegistrar #valor", "12"); await voltar();
  e = await estado(); certo("registro rápido: fecha, fica no Início e guarda o que foi digitado", e.hash === "#/inicio" && e.aberta === "" && perguntas === 3 && (await p.inputValue("#valor")) === "12", [e, perguntas]);

  await ir("#/clientes"); await p.click("#btnMaisTopo"); await voltar();
  e = await estado(); certo("voltar com o Mais aberto só fecha o Mais", e.rota === "clientes" && (await p.evaluate(() => $("menuMais").hidden)), e);
  await p.click("#btnMaisTopo"); await p.click('#menuMais a[data-rota="ajuda"]'); await p.waitForTimeout(200); e = await estado();
  certo("link do Mais continua levando à tela", e.rota === "ajuda", e);
  await voltar(); await ir("#/servicos"); await voltar(); await editar(); await p.evaluate(() => history.forward()); await p.waitForTimeout(1500);
  e = await estado(); certo("avançar com a janela aberta fecha e segue", igual(e, { hash: "#/servicos", rota: "servicos", aberta: "" }), e);

  await ir("#/inicio"); await ir("#/sobre"); const antes = await p.evaluate(() => history.length);
  for (const d of ["privacidade", "termos", "privacidade"]) { await p.evaluate((x) => abrirDocumento(x), d); await p.waitForFunction((x) => $("quadroDocumento").contentDocument && $("quadroDocumento").contentDocument.URL.includes(x) && $("quadroDocumento").contentDocument.readyState === "complete", d); await p.evaluate(() => fecharDocumento()); await p.waitForTimeout(100); }
  const depois = await p.evaluate(() => history.length); await voltar();
  e = await estado(); certo("ler os documentos não deixa passos a mais no voltar", depois === antes && e.rota === "inicio", [antes, depois, e]);
  certo("sem erros de JavaScript", !erros.length, erros);
  await nav.close(); srv.close(); process.exit(falhas ? 1 : 0);
})();
