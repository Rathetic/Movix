/* Contra clickjacking, no Chromium de verdade: outro site não consegue mostrar o Movix numa moldura; o próprio Movix consegue.
   Uso: node testes/moldura_chromium.js (precisa do playwright). Nenhuma rede externa. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css" };
let falhas = 0;
const certo = (n, ok) => { if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + n); };
const srv = http.createServer((q, r) => { const u = new URL(q.url, "http://x");
  if (u.pathname === "/moldura") { r.writeHead(200, { "content-type": "text/html" }); return r.end(`<title>moldura</title><iframe ${u.searchParams.get("s") || ""} src="${u.searchParams.get("p")}" width="400" height="700"></iframe>`); }
  fs.readFile(path.join(RAIZ, u.pathname === "/" ? "index.html" : u.pathname), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u.pathname)] || (u.pathname === "/" ? "text/html" : "application/octet-stream") }); r.end(e ? "" : d); }); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const porta = srv.address().port, movix = "http://localhost:" + porta, outro = "http://127.0.0.1:" + porta, nav = await chromium.launch();
  const visivel = (f) => f.evaluate(() => getComputedStyle(document.documentElement).display !== "none" && document.body.getBoundingClientRect().height > 0);
  for (const pagina of ["/", "/excluir-conta.html"]) {
    const ctx = await nav.newContext(); await ctx.route((u) => ![movix, outro].includes(u.origin), (r) => r.abort());
    const abrir = async (url) => { const p = await ctx.newPage(); await p.goto(url, { waitUntil: "load" }).catch(() => {}); await p.waitForTimeout(700); return p; };
    certo(pagina + " sozinha aparece", await visivel((await abrir(movix + pagina)).mainFrame()));
    const alvo = encodeURIComponent(movix + pagina);
    let p = await abrir(movix + "/moldura?p=" + alvo); certo(pagina + " na moldura do próprio Movix aparece", await visivel(p.frames()[1]));
    // sandbox sem allow-top-navigation é como o atacante impede a saída da moldura
    for (const s of ["", "sandbox='allow-scripts allow-same-origin allow-forms'"]) {
      p = await abrir(outro + "/moldura?p=" + alvo + "&s=" + encodeURIComponent(s));
      const saiu = p.url().startsWith(movix); certo(pagina + " na moldura de outro site" + (s ? " com sandbox" : "") + (saiu ? " sai dela" : " some"), saiu || !(await visivel(p.frames()[1])));
    }
    await ctx.close();
  }
  await nav.close(); srv.close(); process.exit(falhas ? 1 : 0);
})();
