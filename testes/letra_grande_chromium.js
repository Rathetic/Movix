/* Letra grande no celular (a tela fica com 270 px de largura) e celular estreito (320 px): nada sai da tela nem parte palavra nas listas. Chromium de verdade.
   Uso: node testes/letra_grande_chromium.js (precisa do playwright). Dados fictícios; nenhuma rede externa. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright"), { estouro, partidas } = require("./_tela");
const RAIZ = path.resolve(__dirname, ".."), TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2" };
let falhas = 0;
const certo = (n, ok, extra) => { if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify(extra))); };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); }
  fs.readFile(path.join(RAIZ, u), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u)] || "text/plain" }); r.end(e ? "" : d); }); });
const DIA = "2026-12-30", veiculoId = "v1", seed = { "movix:modo-local": "1", "movix:idade": { maior18: true, em: "2026-12-23T00:00:00Z" },
  "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } },
  "motograna:veiculos": [{ id: "v1", tipo: "Moto", marca: "Honda", modelo: "CG", ano: "2020", placa: "ABC1D23", apelido: "Minha moto", kmAtual: 45000 }],
  "motograna:movimentacoes": [{ id: "m1", descricao: "Corte masculino", tipo: "ganho", categoria: "Serviço prestado", valor: 1050, data: DIA }, { id: "m2", descricao: "Aluguel do espaço", tipo: "despesa", categoria: "Outros", valor: 1234.5, data: DIA }],
  "motograna:combustivel": [{ id: "f1", data: DIA, veiculoId, kmInicial: 44000, kmFinal: 44300, consumo: 30, preco: 6, distancia: 300, litros: 10, custo: 60 }],
  "motograna:manutencoes": [{ id: "n1", tipo: "Troca de óleo", descricao: "Troca de óleo", valor: 60, km: 44000, data: DIA, veiculoId }] };
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch();
  for (const largura of [270, 320]) {
    const ctx = await nav.newContext({ viewport: { width: largura, height: 640 }, hasTouch: true, isMobile: true, locale: "pt-BR" }); await ctx.route((u) => u.origin !== base, (r) => r.abort());
    const p = await ctx.newPage(); await p.goto(base + "/vazio"); await p.evaluate((d) => Object.entries(d).forEach(([k, x]) => localStorage.setItem(k, typeof x === "string" ? x : JSON.stringify(x))), seed);
    await p.goto(base + "/index.html"); await p.waitForFunction(() => document.documentElement.dataset.rota === "inicio");
    for (const [rota, lista] of [["financeiro", "#listaHistorico"], ["garagem/combustivel", "#listaCombustivel"], ["garagem/manutencao", "#listaManutencao"], ["garagem/historico", "#listaHistoricoVeiculo"], ["jornada", ""], ["inicio", ""]]) {
      await p.evaluate((h) => { location.hash = "#/" + h; }, rota); await p.waitForFunction((h) => document.documentElement.dataset.rota === h, rota.split("/")[0]); await p.waitForTimeout(80);
      const fora = await p.evaluate(estouro); certo(largura + " px, " + rota + ": cabe na tela", fora <= 0, fora);
      if (lista) { const r = await p.evaluate(partidas, lista); certo(largura + " px, " + rota + ": palavras inteiras na lista", !r.length, r); }
    }
    await p.evaluate(() => toast("Movimentação registrada em 31/12/2026!")); const l = await p.evaluate(() => document.getElementById("toast").getBoundingClientRect().width); certo(largura + " px: o aviso usa a largura da tela", l > largura * .7 && l <= largura - 30, l);
    await ctx.close();
  }
  await nav.close(); srv.close(); process.exit(falhas ? 1 : 0);
})();
