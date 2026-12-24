/* App de www/ no Chromium com a ponte REAL do Capacitor Android (native-bridge.js). O lado Java é simulado: só anota as chamadas e responde.
   Não comprova o funcionamento em aparelho. Uso: NODE_PATH=$(npm root -g) node testes/android_chromium.js [pasta do projeto] */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const PROJETO = path.resolve(process.argv[2] || path.join(__dirname, "..")), WWW = path.join(PROJETO, "www");
const PONTE = path.join(__dirname, "../node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js");
const TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const METODOS = { BackupFile: { save: "promise" }, BackgroundGeolocation: { start: "callback", stop: "promise", checkPermissions: "promise", getLocationLog: "promise", clearLocationLog: "promise" }, VoltarNoTurno: { proteger: "promise", sair: "promise", addListener: "callback", removeListener: "promise" } };
function ladoNativo(METODOS) {
  const c = window.Capacitor; c.Plugins = c.Plugins || {}; c.PluginHeaders = [];
  for (const p in METODOS) {
    c.Plugins[p] = {}; c.PluginHeaders.push({ name: p, methods: Object.entries(METODOS[p]).map(([name, rtype]) => ({ name, rtype })) });
    for (const m in METODOS[p]) c.Plugins[p][m] = METODOS[p][m] === "callback" ? (o, f) => c.nativeCallback(p, m, o, f) : (o) => c.nativePromise(p, m, o);
  }
}
const receptor = `window.chamadas = []; window.permissao = "granted";
  window.androidBridge = { postMessage(t) { const m = JSON.parse(t); if (!m.pluginId) return; chamadas.push(m);
    if (["start", "addListener"].includes(m.methodName)) return;
    const data = { checkPermissions: { location: permissao }, getLocationLog: { entries: [] }, save: { saved: true } }[m.methodName] || {};
    setTimeout(() => Capacitor.fromNative({ callbackId: m.callbackId, pluginId: m.pluginId, methodName: m.methodName, success: true, save: false, data }), 5); } };`;
let bons = 0, total = 0;
const igual = (nome, obtido, esperado) => { const ok = JSON.stringify(obtido) === JSON.stringify(esperado); total++; if (ok) bons++; console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : " -> " + JSON.stringify({ obtido, esperado }))); };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(WWW, new URL(q.url, "http://x").pathname); if (!f.startsWith(WWW)) { r.writeHead(403); return r.end(); } fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(f)] || "text/plain" }); r.end(e ? "" : d); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch({ args: ["--no-proxy-server"] });
  const ctx = await nav.newContext({ viewport: { width: 360, height: 760 }, permissions: ["geolocation"] }), p = await ctx.newPage(), erros = []; p.on("pageerror", (e) => erros.push(String(e)));
  await p.addInitScript({ content: `if (window.top === window) { if (location.protocol === "http:") localStorage["movix:modo-local"] = "1"; ${receptor} ${fs.readFileSync(PONTE, "utf8")}; (${ladoNativo})(${JSON.stringify(METODOS)}); }` });
  await p.route((u) => u.origin !== base, (r) => r.abort());
  await p.goto(base + "/index.html"); await p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido, null, { timeout: 30000 });
  const chamou = (m) => p.evaluate((x) => chamadas.filter((c) => c.pluginId + "." + c.methodName === x).length, m);
  igual("registerPlugin existe no app", await p.evaluate(() => typeof Capacitor.registerPlugin), "function");
  // backup
  const pedido = await p.evaluate(async () => { for (let i = 0; i < 1500; i++) movimentacoes.push({ id: "m" + i, descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-12-01" }); await salvarDados(); let aviso = ""; const f = mostrarAvisoBackup; mostrarAvisoBackup = (t, e) => { aviso = t; f(t, e); }; await exportarBackup(); const c = chamadas.find((x) => x.methodName === "save"); return { aviso, nome: c && /^movix-backup-.*\.json$/.test(c.options.fileName), registros: c && JSON.parse(c.options.content).movimentacoes.length }; });
  igual("exportar backup chama o plugin nativo com o conteúdo inteiro", pedido, { aviso: "Backup exportado com 1500 movimentações.", nome: true, registros: 1500 });
  // GPS: já autorizado
  await p.evaluate(() => aoClicarTurnoPrincipal()); await pausa(400);
  igual("turno liga o GPS nativo, e não o da página", await p.evaluate(() => [gpsNativoAtivo, gpsWatchId]), [true, null]); igual("serviço iniciado uma vez", await chamou("BackgroundGeolocation.start"), 1);
  igual("com o log ligado e o texto da notificação", await p.evaluate(() => { const o = (chamadas.find((c) => c.methodName === "start") || { options: {} }).options; return [o.locationLog, o.backgroundTitle]; }), [true, "Movix: turno em andamento"]);
  await p.evaluate(() => pararGps()); await pausa(100); igual("parar encerra o serviço", await chamou("BackgroundGeolocation.stop"), 1);
  // GPS: ainda não autorizado
  await p.evaluate(() => { permissao = "prompt"; gpsLiberado = false; iniciarGps(); }); await p.waitForSelector("#dlgGps[open]", { timeout: 5000 }).catch(() => {});
  igual("sem permissão, o aviso aparece antes de chamar o Android", [await p.locator("#dlgGps[open] #gpsNoApp:visible").count(), await chamou("BackgroundGeolocation.start")], [1, 1]);
  await p.evaluate(() => document.getElementById("btnGpsContinuar").click()); await pausa(200); igual("Continuar chama o Android", await chamou("BackgroundGeolocation.start"), 2);
  // documentos
  for (const [nome, texto] of [["privacidade", "Localização durante o turno"], ["termos", "Termos de Uso do MOVIX"], ["exclusao", "Exclusão de conta do MOVIX"]]) {
    await p.evaluate(() => { location.hash = "#/sobre"; }); await pausa(200); const link = p.locator(`a[data-documento="${nome}"]:visible`).first(); await link.click({ timeout: 4000 }).catch(() => {});
    const quadro = p.frameLocator("#quadroDocumento").locator("body"); await pausa(500); const t = await quadro.innerText({ timeout: 4000 }).catch(() => "");
    igual(`documento ${nome} abre com o texto`, t.includes(texto), true); igual(`documento ${nome}: largura cabe em 360 px`, await quadro.evaluate((b) => b.ownerDocument.documentElement.scrollWidth <= b.ownerDocument.documentElement.clientWidth).catch(() => null), true);
    if (process.env.MOVIX_FOTOS) await p.screenshot({ path: path.join(process.env.MOVIX_FOTOS, "doc-" + nome + ".png") });
    await p.evaluate(() => fecharDocumento());
  }
  // botão voltar com turno aberto (o turno iniciado acima continua)
  const voltar = async () => { await p.evaluate(() => chamadas.filter((c) => c.pluginId === "VoltarNoTurno" && c.methodName === "addListener").forEach((m) => Capacitor.fromNative({ callbackId: m.callbackId, pluginId: m.pluginId, methodName: m.methodName, success: true, save: true, data: {} }))); await pausa(150); };
  const visivel = (s) => p.locator(s).isVisible(), protecao = () => p.evaluate(() => chamadas.filter((c) => c.methodName === "proteger").map((c) => c.options.ativo));
  igual("turno aberto: o Android recebeu um pedido de proteção e um ouvinte", [await protecao(), await chamou("VoltarNoTurno.addListener")], [[true], 1]);
  const paradas = await chamou("BackgroundGeolocation.stop"); await voltar(); await pausa(200);
  igual("em outra página, voltar leva à tela inicial sem perguntar", [await p.evaluate(() => location.hash), await visivel("#dlgSair")], ["#/inicio", false]); await voltar();
  igual("voltar pergunta, com os dois botões à vista", [await visivel("#dlgSair"), await visivel("#btnSairFicar"), await visivel("#btnSairMesmo")], [true, true, true]);
  igual("a pergunta cabe em 360 px", await p.locator("#dlgSair").evaluate((d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth), true);
  if (process.env.MOVIX_FOTOS) await p.screenshot({ path: path.join(process.env.MOVIX_FOTOS, "voltar.png") });
  await p.click("#btnSairFicar"); igual("cancelar: turno e GPS seguem, sem sair", [await visivel("#dlgSair"), await p.evaluate(() => Boolean(turnoAtual) && gpsNativoAtivo), await chamou("BackgroundGeolocation.stop") - paradas, await chamou("VoltarNoTurno.sair")], [false, true, 0, 0]);
  await p.evaluate(() => abrirDocumento("termos")); await voltar(); igual("documento aberto: voltar só fecha o documento", [await visivel("#dlgDocumento"), await visivel("#dlgSair")], [false, false]);
  if (await visivel("#btnMais")) { await p.click("#btnMais"); await voltar(); igual("menu Mais aberto: voltar só fecha o menu", [await visivel("#menuMais"), await visivel("#dlgSair")], [false, false]); } else igual("botão Mais visível", false, true);
  await voltar(); await p.click("#btnSairMesmo"); await pausa(300); igual("sair: pede ao Android uma vez; o turno continua gravado", [await chamou("VoltarNoTurno.sair"), await p.evaluate(() => Boolean(JSON.parse(localStorage["motograna:turnoAtual"]).inicio)), await p.evaluate(() => extras.turnos.length)], [1, true, 0]);
  p.on("dialog", (d) => d.accept()); await p.evaluate(() => aoClicarTurnoPrincipal()); await pausa(400); await voltar(); igual("encerrar o turno e fechar o resumo desliga a proteção", (await protecao()).at(-1), false);
  // sem turno: outra página leva à tela inicial, com o que foi digitado intacto; nela, o Android segue o caminho dele
  await p.evaluate(() => { location.hash = "#/graficos"; }); await pausa(200); igual("em outra página, o voltar vem para o app", (await protecao()).at(-1), true);
  await p.evaluate(() => { location.hash = "#/backup"; }); await pausa(200); const saidas = await chamou("VoltarNoTurno.sair"); await voltar(); await pausa(200);
  igual("voltar leva à tela inicial, sem sair", [await p.evaluate(() => [location.hash, document.documentElement.dataset.rota]), await chamou("VoltarNoTurno.sair") - saidas, (await protecao()).at(-1)], [["#/inicio", "inicio"], 0, false]);
  igual("sem erros na página", erros, []);
  await nav.close(); srv.close(); console.log(`\n${bons}/${total} aprovados`); process.exit(bons === total ? 0 : 1);
})();
