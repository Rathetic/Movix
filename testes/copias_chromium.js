/* Cópias automáticas, restauração interrompida e registros que sumiram, no Chromium com IndexedDB e Web Locks de verdade.
   Uso: node testes/copias_chromium.js [pasta para as telas] (precisa do playwright). Dados fictícios; nenhuma rede externa. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TELAS = process.argv[2] || "", TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
let certos = 0, falhas = 0;
const igual = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (ok) certos++; else falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify({ obtido: a, esperado: b }))); };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); }
  fs.readFile(path.join(RAIZ, u === "/" ? "index.html" : u), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u)] || "text/plain", "cache-control": "no-store" }); r.end(e ? "" : d); }); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch(), erros = [];
  const ctx = await nav.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2 });
  await ctx.route((u) => u.origin !== base, (r) => r.abort());
  const v = { id: "v1", tipo: "moto", marca: "Honda", modelo: "CG", ano: "2020", placa: "", apelido: "Moto", kmAtual: 1000 }, dia = "2026-12-20";
  const seed = { "movix:modo-local": "1", "movix:idade": JSON.stringify({ maior18: true, em: "2026-12-23T00:00:00Z" }), "motograna:veiculos": JSON.stringify([v]),
    "motograna:atendimentos": JSON.stringify([{ id: "a1", nome: "Corte", data: dia, precoTabela: 40, desconto: 0, valor: 40, servicoId: null }]),
    "motograna:combustivel": JSON.stringify([{ id: "c1", data: dia, veiculoId: "v1", kmInicial: 800, kmFinal: 1000, consumo: 40, preco: 6, distancia: 200, litros: 5, custo: 30 }]),
    "motograna:movimentacoes": JSON.stringify([...Array.from({ length: 60 }, (_, i) => ({ id: "m" + String(i).padStart(3, "0"), descricao: "Corridas da manhã no centro " + i, tipo: "ganho", categoria: "Outros", valor: 20, data: "2026-12-1" + (i % 9) })),
      { id: "ma", descricao: "Corte", tipo: "ganho", categoria: "Serviço prestado", valor: 40, data: dia, origem: { tipo: "servico", id: "a1" } }]) };
  const ini = await ctx.newPage(); await ini.goto(base + "/vazio"); await ini.evaluate((d) => Object.entries(d).forEach(([k, x]) => localStorage.setItem(k, x)), seed); await ini.close();
  const pronto = (p) => p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido && typeof renderizarRecuperacao === "function", null, { timeout: 30000 });
  const abrir = async (h) => { const p = await ctx.newPage(); p.on("pageerror", (e) => erros.push(String(e))); p.on("dialog", (d) => d.accept()); await p.goto(base + "/index.html" + h); await pronto(p); return p; };
  const foto = async (p, n) => { if (TELAS) await p.screenshot({ path: path.join(TELAS, n + ".png") }); };
  const conta = (p) => p.evaluate(() => [movimentacoes.length, extras.atendimentos.length, extras.combustivel.length]);
  const larga = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  let p = await abrir("#/backup");
  igual("abre com tudo", await conta(p), [61, 1, 1]);
  await p.evaluate(() => MovixBackup.garantir({ origem: "manual", motivo: "teste" }));
  // depois da cópia: exclui o atendimento (e o ganho), e cria outro lançamento
  await p.evaluate(async () => { await gravarOuDesfazer(() => removerExtraDasListas("atendimentos", "a1")); await gravarOuDesfazer(() => { movimentacoes.push({ id: "novo", descricao: "Depois", tipo: "ganho", categoria: "Outros", valor: 5, data: "2026-12-21" }); salvarDados(); }); });
  igual("estado de agora", await conta(p), [61, 0, 1]);
  await p.click("#detalhesCopias summary"); await p.waitForSelector("#listaCopias .btn-alternar"); await p.locator("#detalhesCopias").scrollIntoViewIfNeeded(); await foto(p, "copias"); igual("sem rolagem lateral", await larga(p), true);
  await p.locator("#listaCopias .btn-alternar").last().click(); await p.waitForSelector("#dlgCopia[open]"); await foto(p, "restaurar");
  igual("mostra o que muda", await p.locator("#comparacaoCopia").innerText().then((t) => /Atendimentos\s*hoje 0, depois 1/.test(t)), true);
  await Promise.all([p.waitForNavigation({ timeout: 20000 }), p.click("#btnCopiaRestaurar")]); await pronto(p);
  igual("restaurou atendimento e ganho juntos; o posterior saiu", [await conta(p), await p.evaluate(() => [movimentacoes.some((m) => m.id === "ma"), movimentacoes.some((m) => m.id === "novo")])], [[61, 1, 1], [true, false]]);
  // desfazer: a cópia "antes de uma restauração" traz de volta o estado de antes
  await p.evaluate(() => { location.hash = "#/backup"; }); await p.click("#detalhesCopias summary");
  await p.locator("#listaCopias li", { hasText: "antes de uma restauração" }).first().locator(".btn-alternar").click(); await p.waitForSelector("#dlgCopia[open]");
  await Promise.all([p.waitForNavigation({ timeout: 20000 }), p.click("#btnCopiaRestaurar")]); await pronto(p);
  igual("dá para voltar atrás", await p.evaluate(() => [movimentacoes.some((m) => m.id === "novo"), extras.atendimentos.length]), [true, 0]);
  await p.close();

  // outra janela aberta: não restaura e explica
  p = await abrir("#/backup"); const q = await abrir("#/inicio");
  await p.click("#detalhesCopias summary"); await p.locator("#listaCopias .btn-alternar").last().click(); await p.waitForSelector("#dlgCopia[open]"); await p.click("#btnCopiaRestaurar"); await p.waitForFunction(() => /Feche as outras/.test(document.getElementById("msgCopia").textContent), null, { timeout: 15000 });
  igual("com outra janela aberta nada muda", await p.evaluate(() => movimentacoes.some((m) => m.id === "novo")), true); await q.close(); await p.close();

  // interrompida: o marcador ficou e o espelho parou pela metade
  let w = await ctx.newPage(); await w.goto(base + "/vazio");
  await w.evaluate(() => { localStorage.setItem("movix:backup-recuperacao", JSON.stringify({ estado: "pendente", snapshotAlvo: "x", preSnapshotId: "y", etapa: "interrompida" })); localStorage.setItem("motograna:movimentacoes", "[]"); }); await w.close();
  p = await abrir("#/backup"); igual("interrompida: dados inteiros e aviso visível", [await p.evaluate(() => movimentacoes.length), await p.isVisible("#blocoRecuperacao")], [61, true]); await p.locator("#blocoRecuperacao").scrollIntoViewIfNeeded(); await foto(p, "interrompida");
  await p.click("#btnRecuperacaoManter"); await p.waitForFunction(() => document.getElementById("blocoRecuperacao").hidden, null, { timeout: 10000 });
  igual("continuar com os dados de agora encerra a pendência", await p.evaluate(() => [localStorage.getItem("movix:backup-recuperacao"), movimentacoes.length]), [null, 61]);
  await p.reload(); await pronto(p); igual("não volta ao reabrir", [await p.isVisible("#blocoRecuperacao"), await p.evaluate(() => movimentacoes.length)], [false, 61]); await p.close();

  // versão antiga regrava a lista sem 2 registros
  w = await ctx.newPage(); await w.goto(base + "/vazio");
  await w.evaluate(() => { const k = "motograna:movimentacoes"; localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k)).filter((m) => !["m001", "m002"].includes(m.id)))); }); await w.close();
  p = await abrir("#/inicio"); igual("sumidos: voltam e o app pergunta", [await p.evaluate(() => movimentacoes.length), await p.isVisible("#blocoSumidos")], [61, true]); await p.locator("#blocoSumidos").scrollIntoViewIfNeeded(); await foto(p, "sumidos-aviso");
  await p.click("#btnVerSumidos"); await p.locator("#listaSumidos input").first().check(); await foto(p, "sumidos"); await p.click("#btnSumidosConcluir"); await p.waitForFunction(() => document.getElementById("blocoSumidos").hidden, null, { timeout: 15000 });
  await p.reload(); await pronto(p); igual("sumidos: só o marcado saiu, e não volta", [await p.evaluate(() => movimentacoes.length), await p.isVisible("#blocoSumidos")], [60, false]);

  // editar pela tela
  await p.evaluate(() => { location.hash = "#/financeiro"; }); await p.locator("#listaHistorico .btn-editar:not(.btn-repetir)").first().scrollIntoViewIfNeeded(); await foto(p, "historico"); igual("histórico: 10 linhas, sem rolagem lateral", [await p.locator("#listaHistorico > .item").count(), await larga(p)], [10, true]);
  await p.locator("#listaHistorico .btn-editar:not(.btn-repetir)").first().click(); await p.fill("#editar-valor", "77.7"); await foto(p, "editar"); await p.click("#btnEditarSalvar"); await p.waitForFunction(() => !document.getElementById("dlgEditar").open);
  await p.reload(); await pronto(p); igual("edição fica depois de recarregar", await p.evaluate(() => movimentacoes.filter((m) => m.valor === 77.7).length), 1);
  await p.locator("#btnMaisHistorico").click(); igual("mostrar mais", [await p.locator("#listaHistorico > .item").count(), await p.isVisible("#maisHistorico")], [60, false]);
  await p.evaluate(() => { location.hash = "#/garagem/combustivel"; }); await p.locator("#listaCombustivel .btn-editar").scrollIntoViewIfNeeded(); await foto(p, "combustivel"); igual("combustível: sem rolagem lateral", await larga(p), true);
  await p.setViewportSize({ width: 1200, height: 800 }); await p.evaluate(() => { location.hash = "#/financeiro"; }); await p.locator("#listaHistorico .btn-editar:not(.btn-repetir)").first().scrollIntoViewIfNeeded(); await foto(p, "historico-largo");
  igual("aria-current não fica no elemento raiz", await p.evaluate(() => document.documentElement.hasAttribute("aria-current")), false);
  igual("nenhum erro de JavaScript", erros, []);
  await nav.close(); srv.close(); console.log("\n" + certos + " aprovados, " + falhas + " falha(s)"); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error("ERRO", e); process.exit(1); });
