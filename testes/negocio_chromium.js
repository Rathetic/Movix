/* Funções do PRO no Chromium em tamanho de celular, com toques de verdade, IndexedDB e Web Locks reais.
   Uso: node testes/negocio_chromium.js [pasta para as telas] (precisa do playwright). Dados fictícios; plano simulado; nenhuma rede externa. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TELAS = process.argv[2] || "", TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".woff": "font/woff" };
let certos = 0, falhas = 0;
const igual = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (ok) certos++; else falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify({ obtido: a, esperado: b }))); };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); }
  fs.readFile(path.join(RAIZ, u === "/" ? "index.html" : u), (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(u)] || "text/plain", "cache-control": "no-store" }); r.end(e ? "" : d); }); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch(), erros = [];
  const ctx = await nav.newContext({ viewport: { width: 360, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, acceptDownloads: true, locale: "pt-BR" });
  let pro = true;
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "*" };
  await ctx.route((u) => u.origin !== base, (r) => (/\/auth\/v1\/user/.test(r.request().url()) ? r.fulfill({ status: 200, headers: cors, json: { id: "u1", email: "teste@example.com" } }) : r.request().url().endsWith("/meu_plano") ? r.fulfill({ json: [pro ? { plano: "premium", origem: "assinatura", valido_ate: new Date(Date.now() + 9e8).toISOString(), ciclo: "mensal", cancelar_no_fim: false, sem_anuncios: true, max_veiculos: null, teste_disponivel: false }
    : { plano: "free", origem: "free", valido_ate: null, ciclo: null, cancelar_no_fim: false, sem_anuncios: false, max_veiculos: 1, teste_disponivel: false }], headers: { "access-control-allow-origin": "*" } }) : r.abort()));
  const modulos = { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true };
  const seed = { "movix:idade": JSON.stringify({ maior18: true, em: "2026-12-23T00:00:00Z" }), "movix:sessao": JSON.stringify({ access_token: "t", refresh_token: "r", expires_at: Date.now() + 9e8, user: { id: "u1", email: "teste@example.com" } }),
    "motograna:perfil": JSON.stringify({ profissao: "barbeiro", modulos }), "motograna:servicos": JSON.stringify([{ id: "s1", nome: "Corte masculino", preco: 50, ativo: true }]) };
  const ini = await ctx.newPage(); await ini.goto(base + "/vazio"); await ini.evaluate((d) => Object.entries(d).forEach(([k, x]) => localStorage.setItem(k, x)), seed); await ini.close();
  const abrir = async (h) => { const p = await ctx.newPage(); p.on("pageerror", (e) => erros.push(String(e))); p.on("dialog", (d) => d.accept()); await p.goto(base + "/index.html" + h); await p.waitForFunction(() => typeof renderizarNegocio === "function" && window.MovixPlanos && MovixPlanos.atual().fonte === "servidor", null, { timeout: 30000 }); return p; };
  const foto = async (p, sel, n) => { if (TELAS) await p.locator(sel).screenshot({ path: path.join(TELAS, n + ".png") }); };
  const larga = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const msg = (p, id, re) => p.waitForFunction(([i, t]) => new RegExp(t).test(document.getElementById(i).textContent), [id, re.source], { timeout: 8000, polling: 50 }).catch(async (e) => { throw new Error(id + ": " + (await p.textContent("#" + id)) + " | " + erros.join(" | ")); });

  let p = await abrir("#/servicos");
  await p.tap("#cardProdutos summary >> nth=0"); await p.fill("#prodNome", "Pomada modeladora efeito seco"); await p.fill("#prodCusto", "18"); await p.fill("#prodPreco", "45"); await p.fill("#prodInicial", "4"); await p.fill("#prodMinimo", "2");
  await foto(p, "#cardProdutos", "1-produto-cadastro"); await p.tap("#formProduto button[type=submit]"); await msg(p, "mensagemProduto", /cadastrado/);
  await p.tap("#blocoMovProduto summary"); await p.selectOption("#movProdTipo", "venda"); await p.fill("#movProdQtd", "2"); igual("sugere o valor da venda", await p.inputValue("#movProdValor"), "90"); await p.tap("#btnMovProduto"); await msg(p, "mensagemMovProduto", /ganho/);
  await p.tap("#cardComissoes summary >> nth=0"); await p.fill("#profNome", "João da Silva"); await p.fill("#profPercentual", "40"); await p.tap("#formProfissional button[type=submit]"); await msg(p, "mensagemProfissional", /cadastrado/);
  await p.selectOption("#atendProfissional", { label: "João da Silva" }); await p.selectOption("#atendMaterial", { index: 1 }); await p.fill("#atendMaterialQtd", "1"); await p.tap("#btnAddMaterial"); await foto(p, "#formAtendimento", "2-atendimento");
  await p.tap("#btnRegistrarAtendimento"); await msg(p, "mensagemAtendimento", /registrado/);
  igual("estoque e comissão", await p.evaluate(() => [...calcularEstoques().values(), calcularComissoes()[0].pendente]), [1, 20]);
  await p.tap("#blocoPagComissao summary"); igual("sugere o valor pendente", await p.inputValue("#pagComValor"), "20"); await p.tap("#btnPagComissao"); await msg(p, "mensagemPagComissao", /registrado/);
  await p.evaluate(() => document.querySelectorAll("#cardProdutos details, #cardComissoes details").forEach((d) => { d.open = !d.querySelector("form"); }));
  await foto(p, "#cardProdutos", "3-produtos"); await foto(p, "#cardComissoes", "4-comissoes"); igual("Serviços sem rolagem lateral", await larga(p), true);
  igual("Financeiro: venda, atendimento e comissão", await p.evaluate(() => movimentacoes.map((m) => [m.origem.tipo, m.tipo, m.valor])), [["produto", "ganho", 90], ["servico", "ganho", 50], ["comissao", "despesa", 20]]);

  // a barra de baixo não pode voltar no meio do toque e cobrir o botão tocado (o toque se perdia)
  await p.tap("#recServico > summary"); let salvos = 0; for (const nome of ["Barba", "Sobrancelha"]) { const n = await p.evaluate(() => extras.servicos.length); await p.fill("#servicoNome", nome); await p.fill("#servicoPreco", "5"); await p.evaluate(() => { const b = document.querySelector("#formServico button"); scrollBy({ top: b.getBoundingClientRect().bottom - innerHeight + 4, behavior: "instant" }); }); const r = await p.locator("#formServico button").boundingBox(); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); await p.waitForFunction((x) => extras.servicos.length > x, n, { timeout: 3000 }).then(() => { salvos++; }, () => {}); }
  igual("botão embaixo da tela responde ao primeiro toque", salvos, 2); await p.waitForTimeout(400); igual("a barra de baixo volta depois", await p.evaluate(() => getComputedStyle(document.querySelector(".menu-inferior")).display !== "none"), true);

  // fecha tudo e abre de novo: os dados vêm do registro
  await p.close(); p = await abrir("#/graficos");
  igual("reabrir mantém tudo", await p.evaluate(() => [extras.produtos.length, extras.movimentosProduto.length, extras.profissionais.length, extras.pagamentosComissao.length, extras.atendimentos[0].materiais.length]), [1, 2, 1, 1, 1]);
  igual("ao abrir, o lucro já desconta comissão (20), custo da venda (36) e material (18)", await p.evaluate(() => [document.getElementById("totalLucro").textContent.replace(/\s/g, " "), calcularTotais().ganhos, calcularTotais().despesas]), ["R$ 66,00", 140, 74]);
  // compra lançada: aparece como saída, e o lucro da tela não muda
  await p.evaluate(() => { location.hash = "#/servicos"; }); await p.locator("#blocoMovProduto").evaluate((d) => { d.open = true; }); await p.selectOption("#movProdTipo", "entrada"); await p.fill("#movProdQtd", "2"); await p.fill("#movProdValor", "50"); await foto(p, "#formMovProduto", "3b-compra"); await p.tap("#btnMovProduto"); await msg(p, "mensagemMovProduto", /saída de dinheiro/);
  igual("a compra não muda o lucro e aparece à parte", await p.evaluate(() => [document.getElementById("totalLucro").textContent.replace(/\s/g, " "), /compras de estoque/.test(document.getElementById("notaRecebido").textContent), /Compras de estoque \(fora do lucro\)/.test(document.getElementById("relatorio").textContent)]), ["R$ 66,00", true, true]);
  igual("Serviços sem rolagem lateral com a compra", await larga(p), true); await p.evaluate(() => { location.hash = "#/"; }); await foto(p, "#notaRecebido", "4b-nota"); await p.evaluate(() => { location.hash = "#/graficos"; });
  await p.selectOption("#relPeriodo", "3"); await p.waitForSelector("#relatorioAvancado table"); await foto(p, "#cardRelatorios", "5-relatorio"); igual("Gráficos sem rolagem lateral", await larga(p), true);
  let [d] = await Promise.all([p.waitForEvent("download"), p.tap("#btnRelatorioPlanilha")]); igual("relatório em Excel por padrão", [/^movix-relatorio-.*\.xlsx$/.test(d.suggestedFilename()), fs.readFileSync(await d.path()).subarray(0, 4).toString("hex")], [true, "504b0304"]);
  await p.evaluate(() => mudarCfgPlanilha({ formato: "csv" }));
  [d] = await Promise.all([p.waitForEvent("download"), p.tap("#btnRelatorioPlanilha")]); igual("relatório em CSV com marca UTF-8", [/^movix-relatorio-.*\.csv$/.test(d.suggestedFilename()), fs.readFileSync(await d.path()).subarray(0, 3).toString("hex")], [true, "efbbbf"]);
  await p.evaluate(() => { location.hash = "#/backup"; }); await p.selectOption("#planilhaDados", "atendimentos"); await p.selectOption("#planilhaPeriodo", "tudo");
  [d] = await Promise.all([p.waitForEvent("download"), p.tap("#btnPlanilha")]); const csv = fs.readFileSync(await d.path(), "utf8"); igual("planilha de atendimentos", [csv.trim().split("\r\n").length, /;João da Silva;40;20;1 Pomada modeladora efeito seco;18;/.test(csv)], [2, true]);
  await foto(p, "#cardPlanilha", "6-planilha"); igual("Backup sem rolagem lateral", await larga(p), true);

  // cópia automática: restaurar traz as listas novas de volta
  // origem de risco: a cópia comum do dia sai quando a da sincronização chega depois, e o teste falhava às vezes
  await p.evaluate(() => MovixBackup.garantir({ origem: "pre_importacao", motivo: "teste" }));
  await p.evaluate(async () => { await gravarOuDesfazer(() => removerExtraDasListas("movimentosProduto", extras.movimentosProduto.find((m) => m.tipo === "venda").id)); });
  await p.tap("#detalhesCopias summary"); await p.locator("#listaCopias .btn-alternar").last().waitFor(); await p.evaluate(() => mostrarCopias());
  const id = await p.evaluate(async () => (await MovixBackup.listar()).filter((c) => !c.parcial).map((c) => c.id)); let boa = null;
  for (const c of id) { const pl = await p.evaluate((x) => MovixBackup.planejarRestauracao(x).then((r) => r.ok && r.comparativo["motograna:movimentosProduto"]), c); if (pl && pl.snapshot === 3 && pl.atual === 2) boa = c; }
  igual("a cópia conhece as listas novas", Boolean(boa), true);
  await Promise.all([p.waitForNavigation({ timeout: 20000 }), p.evaluate((c) => { MovixBackup.restaurar(c); }, boa)]); await p.waitForFunction(() => typeof renderizarNegocio === "function");
  igual("restaurou a venda, o ganho e o lucro", await p.evaluate(() => [extras.movimentosProduto.length, movimentacoes.filter((m) => m.origem && m.origem.tipo === "produto").length, calcularTotais().lucro]), [3, 2, 66]);

  // duas abas: uma vê o que a outra gravou
  const q = await abrir("#/servicos"); await q.evaluate(async () => { await gravarOuDesfazer(() => { extras.produtos.push({ id: "p2", nome: "Gel", custo: 1, preco: 2, ativo: true }); salvarExtras("produtos"); }); });
  await p.waitForFunction(() => extras.produtos.length === 2, null, { timeout: 10000 }); igual("a outra aba recebe o produto novo", true, true); await q.close(); await p.close();

  // deixou de ser PRO: consulta e exclui, não cadastra
  pro = false; p = await abrir("#/servicos"); igual("FREE com dados antigos: vê, sem formulários", await p.evaluate(() => ["cardProdutos", "formulariosProdutos", "cardComissoes", "formulariosComissoes", "cardRelatorios", "cardPlanilha", "blocoAtendComissao"].map((i) => document.getElementById(i).hidden)), [false, true, false, true, true, true, true]);
  igual("sem erros de página", erros, []);
  console.log("\nRESUMO: " + certos + " certos, " + falhas + " falhas"); await nav.close(); srv.close(); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
