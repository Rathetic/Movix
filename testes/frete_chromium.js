/* Frete no Chromium em tamanho de celular, com o serviço de rotas simulado; nenhuma rede externa.
   Uso: node testes/frete_chromium.js [pasta para as telas] (precisa do playwright). */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TELAS = process.argv[2] || "", TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" };
let falhas = 0;
const igual = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify({ obtido: a, esperado: b }))); };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); }
  fs.readFile(path.join(RAIZ, u === "/" ? "index.html" : u), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u)] || "text/plain", "cache-control": "no-store" }); r.end(e ? "" : d); }); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch(), erros = [];
  const ctx = await nav.newContext({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true, locale: "pt-BR" }), cors = { "access-control-allow-origin": "*" };
  const lugar = (nome, lon) => ({ geometry: { coordinates: [lon, -20] }, properties: { label: nome } });
  await ctx.route((u) => u.origin !== base, (r) => { const u = new URL(r.request().url()), t = u.searchParams.get("text");
    if (u.pathname.endsWith("/autocomplete")) return r.fulfill({ headers: cors, json: { features: [lugar(t + " Centro, MG", -44), lugar(t + " Norte, MG", -44.1)] } });
    if (u.pathname.endsWith("/search")) return r.fulfill({ headers: cors, json: { features: [lugar(t, -44)] } });
    if (u.pathname.includes("/directions/")) return r.fulfill({ headers: cors, json: { features: [{ properties: { summary: { distance: 42500 } } }] } });
    if (/\/auth\/v1\/user/.test(u.pathname)) return r.fulfill({ headers: { ...cors, "access-control-allow-headers": "*, authorization, apikey, content-type, x-client-info" }, json: { id: "u1", email: "teste@example.com" } });
    return r.abort(); });
  const ini = await ctx.newPage(); await ini.goto(base + "/vazio"); await ini.evaluate(() => { localStorage.setItem("movix:idade", JSON.stringify({ maior18: true, em: "2026-12-23T00:00:00Z" })); localStorage.setItem("movix:sessao", JSON.stringify({ access_token: "t", refresh_token: "r", expires_at: Date.now() + 9e8, user: { id: "u1", email: "teste@example.com" } })); localStorage.setItem("motograna:perfil", JSON.stringify({ profissao: "motoboy", modulos: { garagem: true, jornada: true, frete: true } })); }); await ini.close();
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on("pageerror", (e) => erros.push(String(e))); await p.goto(base + "/index.html#/frete"); await p.waitForFunction(() => document.getElementById("sec-frete").offsetParent && typeof renderizarNegocio === "function");
  await p.fill("#fretePrecoKm", "2"); await p.fill("#freteOrigem", "Betim"); await p.locator("#freteSugOrigem button").first().tap();
  igual("a sugestão tocada preenche a origem", await p.inputValue("#freteOrigem"), "Betim Centro, MG");
  await p.fill("#freteDestino", "Contagem"); await p.tap("#freteCalcular"); await p.waitForFunction(() => /Total estimado/.test(document.getElementById("resultadoFrete").textContent));
  igual("valor da rota", /R\$\s85,00/.test(await p.textContent("#resultadoFrete")), true);
  await p.waitForTimeout(1000);
  igual("a lista de sugestões não abre por cima depois de calcular", await p.locator("#freteSugDestino").isHidden(), true);
  await p.fill("#freteDestino", "Nova Lima"); await p.tap("#freteInverter"); await p.waitForTimeout(1000);
  igual("nem depois de inverter", [await p.locator("#freteSugDestino").isHidden(), await p.inputValue("#freteOrigem")], [true, "Nova Lima"]);
  igual("sem rolagem lateral", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (TELAS) await p.screenshot({ path: path.join(TELAS, "frete.png"), fullPage: true });
  igual("sem erros na página", erros, []); await nav.close(); srv.close(); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
