/* Site sem internet (sw.js) e limites de valor e data, no Chromium com https local. Uso: node testes/sem_internet_chromium.js (precisa do playwright e do openssl).
   O endereço oficial é apontado para um servidor deste computador: nada sai para a rede. Dados fictícios. */
"use strict";
const https = require("node:https"), http = require("node:http"), net = require("node:net"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { execFileSync } = require("node:child_process"), { chromium } = require("playwright");
const RAIZ = path.resolve(__dirname, ".."), TIPOS = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon", ".woff": "font/woff" };
let certos = 0, falhas = 0;
const igual = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (ok) certos++; else falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify({ obtido: a, esperado: b }))); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "movix-tls-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", dir + "/k", "-out", dir + "/c", "-days", "2", "-subj", "/CN=movixfinance.com.br"], { stdio: "ignore" });
let publicado = Date.parse("2026-12-24T12:00:00Z"), marca = "", quebrado = "", misto = "", noAr = true, pedidos = [];
const srv = https.createServer({ key: fs.readFileSync(dir + "/k"), cert: fs.readFileSync(dir + "/c") }, (q, r) => {
  if (!noAr) return q.socket.destroy();
  const u = new URL(q.url, "https://x").pathname, arq = u === "/" ? "/index.html" : u; pedidos.push(arq);
  if (arq === quebrado) { r.writeHead(503); return r.end(); }
  fs.readFile(path.join(RAIZ, arq), (e, d) => { if (e) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": TIPOS[path.extname(arq)] || "text/plain", "last-modified": new Date(publicado + (arq === misto ? 3600000 : 0)).toUTCString(), "cache-control": "max-age=0" });
    r.end(arq === "/script.js" ? d + "\nwindow.__versao=" + JSON.stringify(marca) + ";" : d); }); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const porta = srv.address().port, base = "https://movixfinance.com.br/";
  // proxy local: só o endereço oficial passa, e vai para o servidor deste computador
  const px = http.createServer((q, r) => r.destroy()).on("connect", (q, s) => { s.on("error", () => {}); if (q.url !== "movixfinance.com.br:443" || !noAr) return s.destroy(); const d = net.connect(porta, "127.0.0.1", () => { s.write("HTTP/1.1 200 OK\r\n\r\n"); s.pipe(d).pipe(s); }); d.on("error", () => s.destroy()); });
  await new Promise((r) => px.listen(0, "127.0.0.1", r));
  const nav = await chromium.launch({ proxy: { server: "http://127.0.0.1:" + px.address().port }, args: ["--ignore-certificate-errors"] }), erros = [];
  const novo = async () => { const c = await nav.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, locale: "pt-BR", ignoreHTTPSErrors: true }); await c.addInitScript(() => localStorage.setItem("movix:modo-local", "1")); return c; };
  const pronta = (p) => p.waitForFunction(() => typeof iniciarNegocio !== "undefined" && MovixBackup.estado().inicialConcluido && window.__versao !== undefined, null, { timeout: 12000 });
  const abrir = async (c) => { const p = await c.newPage(); p.on("pageerror", (e) => erros.push(String(e))); await p.goto(base); await pronta(p); return p; };
  const guardar = (p) => p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return new Promise((ok) => { const m = new MessageChannel(); m.port1.onmessage = (e) => ok(e.data); r.active.postMessage("guardar-copia", [m.port2]); }); });
  const reg = (p, d, v, data = "2026-12-24") => p.evaluate(async ([d, v, data]) => { const q = (i) => document.getElementById(i), a = movimentacoes.length; q("descricao").value = d; q("valor").value = v; q("data").value = data; document.querySelector("#formMovimentacao button[type=submit]").click(); await new Promise((r) => setTimeout(r, 900)); return [movimentacoes.length - a, q("mensagemErro").textContent]; }, [d, v, data]);
  const versao = (p) => p.evaluate(() => window.__versao);
  marca = "v1"; const c = await novo(); let p = await abrir(c);
  igual("cópia incompleta não é guardada", [(quebrado = "/nav.js", await guardar(p)), (quebrado = "", await p.evaluate(async () => (await caches.keys()).length))], ["arquivo indisponivel", 0]);
  misto = "/sync.js"; igual("arquivos de publicações diferentes não são guardados juntos", await guardar(p), "publicacoes diferentes"); misto = "";
  igual("guarda a cópia completa", await guardar(p), "guardada"); pedidos = []; igual("mesma versão: não baixa de novo", [await guardar(p), pedidos], ["ja guardada", ["/index.html"]]);
  await p.evaluate(() => { location.hash = "#/financeiro"; }); igual("grava com internet", await reg(p, "Com rede", "10"), [1, ""]);
  const foto = (arq) => p.evaluate((s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth > 0); i.onerror = () => ok(false); i.src = s; }), "img/" + arq);
  await p.close(); p = await abrir(c); const cdp = await c.newCDPSession(p); await cdp.send("Network.enable"); await cdp.send("Network.clearBrowserCache");   // o celular descarta o cache comum quando quer
  noAr = false; igual("a internet caiu com o app aberto: a foto da tela que ainda não foi aberta aparece", await foto("tela-garagem.webp"), true);
  noAr = true; await p.close();
  noAr = false; p = await abrir(c); igual("abre sem internet, com os dados", [await versao(p), await p.evaluate(() => movimentacoes.length)], ["v1", 1]);
  igual("a guarda das abas funciona sem internet", await p.evaluate(async () => (await navigator.locks.query()).held.length > 0), true);
  await p.evaluate(() => { location.hash = "#/financeiro"; }); igual("grava sem internet", await reg(p, "Sem rede", "20"), [1, ""]);
  const q2 = await c.newPage(); await q2.goto(base + "termos.html"); igual("Termos abrem sem internet", await q2.title(), "Termos de Uso – MOVIX"); await q2.close(); await p.reload(); await pronta(p); igual("reabrir sem internet mantém tudo", await p.evaluate(() => movimentacoes.length), 2); await p.close();
  noAr = true; marca = "v2"; publicado += 7200000; p = await abrir(c); igual("com internet abre logo a versão nova", [await versao(p), await p.evaluate(() => movimentacoes.length)], ["v2", 2]);
  await p.waitForFunction(async () => (await caches.keys()).length === 0, null, { timeout: 3000 }).catch(() => {}); igual("a cópia da versão antiga já foi apagada", await p.evaluate(async () => (await caches.keys()).length), 0);
  const t0 = Date.now(); while (Date.now() - t0 < 15000 && !(await p.evaluate(async () => Boolean(await caches.match("/__copia-completa"))))) await p.waitForTimeout(200);
  console.log("      (em " + (Date.now() - t0) + " ms)"); await p.waitForTimeout(800); igual("a cópia nova é feita sozinha", await guardar(p), "ja guardada");
  igual("só arquivos do app na cópia", await p.evaluate(async () => { const c = await caches.open((await caches.keys())[0]); return (await c.keys()).every((r) => r.url.startsWith(location.origin + "/") && !/[?]/.test(r.url)); }), true); await p.close();
  noAr = false; p = await abrir(c); igual("sem internet abre a versão nova", await versao(p), "v2"); noAr = true;
  // limites
  await p.evaluate(() => { location.hash = "#/financeiro"; });
  igual("valor gigante", await reg(p, "x", "99999999999"), [0, "Número alto demais. O máximo é 9.999.999,99."]); igual("ano 9999", await reg(p, "x", "5", "9999-12-31"), [0, "Confira o ano da data."]); igual("ano 0226", await reg(p, "x", "5", "0226-12-24"), [0, "Confira o ano da data."]);
  igual("data que ainda não chegou pergunta; sem confirmar, nada é salvo", await reg(p, "y", "5", "2027-06-01"), [0, "Confira a data. Nada foi salvo."]); p.once("dialog", (d) => d.accept());      // a pergunta veio com o PR 82
  igual("valor no limite e data futura confirmada passam", [await reg(p, "x", "9999999.99"), await reg(p, "y", "5", "2027-06-01")], [[1, ""], [1, ""]]);
  igual("data de nascimento do cadastro não é barrada", await p.evaluate(() => { const f = document.getElementById("formAuth"), d = document.getElementById("authNascimento"); d.value = "1980-01-01"; let chegou = false; f.addEventListener("submit", (e) => { chegou = true; e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true, once: true }); f.requestSubmit(); return chegou; }), true);
  const n = await novo(); await n.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "android" }; }); const a = await n.newPage(); await a.goto(base); await a.waitForTimeout(3000); igual("no app Android não registra nada", await a.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  igual("sem erros de página", erros, []); console.log(`\n${certos} certos, ${falhas} falhas`); await nav.close(); srv.close(); px.close(); fs.rmSync(dir, { recursive: true }); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error("ERRO", e); process.exit(1); });
