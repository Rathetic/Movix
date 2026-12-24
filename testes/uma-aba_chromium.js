/* Uma aba por vez (trava "movix-aba" do index.html) no Chromium REAL, app completo; só a nuvem é simulada.
   Uso:  node testes/uma-aba_chromium.js [pasta do app] [filtro]      (precisa do Playwright; não faz parte do npm test) */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const { SupabaseFake } = require("./_supabase_fake");
const FILTRO = process.argv[3] || "";      // 2º parâmetro opcional: só os cenários cujo nome contém este texto
const RAIZ = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const M = (id, valor = 1) => ({ id, descricao: "x", tipo: "ganho", categoria: "Outros", valor, data: "2026-11-02" });
// O navegador do teste não alcança NENHUM endereço externo, nem se uma requisição escapar da simulação
const ISOLADO = ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"];
const resultados = [];
const ver = (nome, ok, extra) => { resultados.push(ok); console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : " -> " + JSON.stringify(extra))); };

async function cenario(nav, base, fn) {
  const ctx = await nav.newContext(), s = new SupabaseFake(), sessao = s.usuario("u1"), erros = [];
  await ctx.route((u) => u.origin !== base, async (rota) => {
    const q = rota.request();
    if (!/supabase\.co\/(rest|auth)\//.test(q.url())) return rota.abort().catch(() => {});
    if (q.method() === "OPTIONS") return rota.fulfill({ status: 204 }).catch(() => {});
    const pg = q.frame().page(), n = /\/rest\/v1\/(?!rpc|migracoes)/.test(q.url()) ? (pg.pedidos = (pg.pedidos || 0) + 1) : 0;
    const morre = n && pg.morrerEm && n >= pg.morrerEm.n;
    if (morre && (n > pg.morrerEm.n || !pg.morrerEm.processada)) { pg.aoMorrer(q.method() + " " + q.url().split("/v1/")[1].split("?")[0]); return; }
    try {
      const r = await s.fetch(q.url(), { method: q.method(), headers: { Authorization: q.headers().authorization || "", apikey: q.headers().apikey || "", Prefer: q.headers().prefer || "", "Content-Type": "application/json" }, body: q.postData() || undefined }), corpo = await r.json().then((j) => JSON.stringify(j), () => "");
      if (morre) { pg.aoMorrer(q.method() + " " + q.url().split("/v1/")[1].split("?")[0]); return; }
      await rota.fulfill({ status: r.status, body: corpo, contentType: "application/json" });
    } catch (e) { await rota.abort().catch(() => {}); }
  });
  const seed = { "motograna:movimentacoes": JSON.stringify([M("m1"), M("m2"), M("m3")]), "motograna:veiculos": JSON.stringify([{ id: "v1", tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Moto", kmAtual: 10 }]),
    "movix:sessao": JSON.stringify(sessao), "movix:sync": JSON.stringify({ ativo: true, usuario: "u1", ultimoPull: {}, snapshot: {}, ultimaSync: null, migracao: null }) };
  const ini = await ctx.newPage(); await ini.route("**/vazio", (r) => r.fulfill({ contentType: "text/html", body: "" })); await ini.goto(base + "/vazio");
  await ini.evaluate((d) => Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, v)), seed);
  const abrir = async (espera, hash) => { const p = await ctx.newPage(); p.on("pageerror", (e) => erros.push(String(e))); await p.goto(base + "/index.html" + (hash || "")); if (espera !== false) await pronta(p); return p; };
  const quieto = async (p) => { await p.waitForFunction(() => !sincronizando && !timerSync && contarPendencias() === 0, null, { timeout: 25000 }).catch(() => {}); };
  const nuvem = (id) => { const l = s.linhas("movimentacoes", "u1").filter((x) => x.id === id); return l.length > 1 ? "DUPLICADO" : !l.length ? "AUSENTE" : l[0].deleted_at ? "EXCLUIDO" : l[0].valor; };
  const outro = (id, c) => Object.assign(s.linhas("movimentacoes", "u1").find((x) => x.id === id), c, { updated_at: s.ts() });
  const local = (p, id) => p.evaluate((i) => { const m = movimentacoes.filter((x) => x.id === i), g = JSON.parse(localStorage["motograna:movimentacoes"]).filter((x) => x.id === i); return m.length > 1 || g.length > 1 ? "DUPLICADO" : !m.length && !g.length ? "AUSENTE" : m.length && g.length && m[0].valor === g[0].valor ? m[0].valor : "DIVERGENTE"; }, id);
  try { await fn({ ctx, s, abrir, quieto, nuvem, outro, local, erros }); } catch (e) { ver("cenário interrompido", false, String(e).slice(0, 200)); } finally { await ctx.close().catch(() => {}); }
}
const pronta = (p) => p.waitForFunction(() => typeof movimentacoes !== "undefined" && window.MovixBackup && MovixBackup.estado().inicialConcluido, null, { timeout: 40000 });
const emEspera = (p) => p.waitForFunction(() => { const d = document.getElementById("movixOutraAba"); return d && d.querySelector("button") && typeof iniciarSync === "undefined"; }, null, { timeout: 15000 }).then(() => true, () => false);
const usar = async (p) => { await Promise.all([p.waitForEvent("load", { timeout: 20000 }), p.click("#movixOutraAba button")]); await pronta(p); };
const aviso = (p) => p.evaluate(() => !!document.getElementById("movixOutraAba"));
const add = (p, id, v = 1) => p.evaluate((m) => { movimentacoes.push(m); salvarDados(); }, M(id, v));
const M3 = { m1: 1, m2: 1, m3: 1 };
async function conferir(nome, c, p, esperado) {
  const r = {}; let ok = true;
  for (const [id, v] of Object.entries(esperado)) { r[id] = [c.nuvem(id), await c.local(p, id)]; if (r[id][0] !== v || r[id][1] !== v) ok = false; }
  ver(nome, ok && !c.erros.length, { esperado, obtido: r, erros: c.erros });
}
const CASOS = [
  ["duas abas: a segunda espera, assume e nenhum lançamento se perde (10 trocas)", async (c, n) => {
    const a = await c.abrir(), b = await c.abrir(false), esp = { ...M3 }; ver("a segunda aba não executa o app", await emEspera(b));
    let dona = a, outra = b;
    for (let i = 0; i < 10; i++) { await add(dona, "t" + i, i + 1); esp["t" + i] = i + 1; if (i % 3 === 0) await pausa(2700); await usar(outra); if (!await emEspera(dona)) ver("a anterior voltou para a espera", false, i); [dona, outra] = [outra, dona]; }
    await c.quieto(dona); await dona.evaluate(() => sincronizar()); await c.quieto(dona); await conferir(n, c, dona, esp); }],
  ["C1 do site no ar: A cria, B cria 1,7 s depois, fecha tudo após enviar e reabre", async (c, n) => {
    const a = await c.abrir(), b = await c.abrir(false); await emEspera(b); await add(a, "da", 5); await usar(b); await pausa(1700); await add(b, "db", 6); await pausa(1300);
    await Promise.all([a.close(), b.close()]); const d = await c.abrir(); await c.quieto(d); await d.evaluate(() => sincronizar()); await c.quieto(d); await conferir(n, c, d, { ...M3, da: 5, db: 6 }); }],
  ["recarregar a única aba 8 vezes não mostra o aviso", async (c, n) => { const a = await c.abrir(); let v = 0; for (let i = 0; i < 8; i++) { await a.reload(); await pronta(a); if (await aviso(a)) v++; } ver(n, v === 0 && !c.erros.length, v); }],
  ["a dona recarrega com outra aba em espera e continua dona", async (c, n) => { const a = await c.abrir(), b = await c.abrir(false); await emEspera(b); await a.reload(); await pronta(a); ver(n, !(await aviso(a)) && await emEspera(b)); }],
  ["a dona fecha; a que esperava assume com os dados atuais", async (c, n) => { const a = await c.abrir(), b = await c.abrir(false); await emEspera(b); await add(a, "da", 5); await a.close(); const t = Date.now(); await usar(b); ver("assume em menos de 4 s", Date.now() - t < 4000, Date.now() - t); await b.evaluate(() => sincronizar()); await c.quieto(b); await conferir(n, c, b, { ...M3, da: 5 }); }],
  ["a dona trava por 7 s com gravação velha a caminho: a outra espera e nada se perde", async (c, n) => { const a = await c.abrir(), b = await c.abrir(false); await emEspera(b); await add(a, "da", 5);
    a.evaluate((m) => { const f = Date.now() + 7000; while (Date.now() < f); movimentacoes.push(m); salvarDados(); }, M("tardio", 8)).catch(() => {}); await pausa(200); await b.click("#movixOutraAba button");
    await b.waitForFunction(() => /não respondeu/.test(document.getElementById("movixOutraAba").textContent), null, { timeout: 6000 }); ver("enquanto a outra não solta, o app não executa", await b.evaluate(() => typeof iniciarSync === "undefined"));
    await pronta(b); await add(b, "db", 6); ver("a antiga volta em espera", await emEspera(a)); await b.evaluate(() => sincronizar()); await c.quieto(b); await conferir(n, c, b, { ...M3, da: 5, tardio: 8, db: 6 }); }],
  ["a dona grava sem parar enquanto perde a vez (6 trocas): nada se perde nem se grava depois", async (c, n) => {
    const gravados = [], linha = []; await c.ctx.exposeBinding("anotar", (o, x) => { if (x.id) gravados.push(x.id); linha.push(x); });
    await c.ctx.addInitScript(() => { const eu = Math.random().toString(36).slice(2), set = Storage.prototype.setItem, f = window.fetch, nota = (o) => window.anotar({ eu, t: performance.timeOrigin + performance.now(), ...o }).catch(() => {});
      Storage.prototype.setItem = function (k, v) { const r = set.call(this, k, v); if (/^(motograna|movix):/.test(k) && this === localStorage) nota({ op: k }); return r; };
      window.fetch = function (u) { nota({ op: "rede" }); return f.apply(this, arguments); };
      window.metralhar = (p) => { let i = 0; setInterval(() => { const id = p + i++; movimentacoes.push({ id, descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }); salvarDados(); if (JSON.parse(localStorage["motograna:movimentacoes"]).some((m) => m.id === id)) nota({ id }); if (i % 40 === 0) sincronizar(); }, 4); }; });
    let dona = await c.abrir(), outra = await c.abrir(false); await emEspera(outra);
    for (let i = 0; i < 6; i++) { await dona.evaluate((p) => metralhar(p), "g" + i + "_"); await pausa(120 + i * 60); await usar(outra); await emEspera(dona); [dona, outra] = [outra, dona]; }
    const faltam = await dona.evaluate((ids) => { const h = new Set(movimentacoes.map((m) => m.id)); return ids.filter((i) => !h.has(i)); }, gravados); ver(n, gravados.length > 100 && !faltam.length && !c.erros.length, { gravados: gravados.length, faltam: faltam.slice(0, 5), erros: c.erros });
    const faixa = {}; for (const x of linha) { const v = faixa[x.eu] = faixa[x.eu] || [x.t, x.t]; v[0] = Math.min(v[0], x.t); v[1] = Math.max(v[1], x.t); } const fs = Object.values(faixa).sort((a, b) => a[0] - b[0]);
    ver("gravações e envios de uma aba nunca se misturam com os da outra", fs.length >= 7 && fs.every((v, i) => !i || v[0] > fs[i - 1][1]), fs); }],
  ["toque e teclado param na hora em que a vez é pedida", async (c, n) => { const a = await c.abrir(); await a.evaluate(() => { window._r = 0; const b = document.createElement("button"); b.id = "alvo"; b.onclick = () => window._r++; document.body.appendChild(b); window._antes = (b.click(), window._r); sincronizando = true; });
    await a.evaluate(() => new Promise((r) => { const d = document.createElement("dialog"); d.appendChild(document.getElementById("alvo")); document.body.appendChild(d); d.showModal(); r(); })); const s = await c.ctx.newPage(); await s.goto(a.url().replace(/index.html.*/, "package.json")); await s.evaluate(() => new BroadcastChannel("movix-aba").postMessage("ceder"));
    await a.waitForFunction(() => !!document.getElementById("movixOutraAba"), null, { polling: 5 }); const r = await a.evaluate(() => { document.getElementById("alvo").click(); return [window._antes, window._r]; }); ver(n, r[0] === 1 && r[1] === 1, r); ver("depois ela recarrega em espera", await emEspera(a)); }],
  ["duas abas em espera tocam em 'Usar aqui' juntas: só uma executa", async (c, n) => { const a = await c.abrir(), b = await c.abrir(false), d = await c.abrir(false); await emEspera(b); await emEspera(d); await add(a, "da", 5);
    await Promise.all([b, d].map((p) => p.click("#movixOutraAba button"))); let max = 0; const fim = Date.now() + 6000; while (Date.now() < fim) { let k = 0; for (const p of [a, b, d]) if (await p.evaluate(() => typeof iniciarSync !== "undefined").catch(() => false)) k++; max = Math.max(max, k); await pausa(20); }
    const donas = []; for (const p of [a, b, d]) if (await p.evaluate(() => typeof iniciarSync !== "undefined")) donas.push(p); ver(n, max === 1 && donas.length === 1, { max, donas: donas.length }); if (donas[0]) { await pronta(donas[0]); await c.quieto(donas[0]); await conferir("e ela tem os dados atuais", c, donas[0], { ...M3, da: 5 }); } }],
  ["fechar a dona logo após gravar, com troca pedida no mesmo instante (5 vezes)", async (c, n) => { let a = await c.abrir(); const esp = { ...M3 };
    for (let i = 0; i < 5; i++) { const b = await c.abrir(false); await emEspera(b); await add(a, "f" + i, i + 1); esp["f" + i] = i + 1; await Promise.all([usar(b), a.close()]); a = b; } await a.evaluate(() => sincronizar()); await c.quieto(a); await conferir(n, c, a, esp); }],
  ["erro no controle de abas: o app não abre e nada é gravado", async (c, n) => { await c.ctx.addInitScript(() => { const r = navigator.locks.request; navigator.locks.request = function (nome) { return nome === "movix-aba" ? Promise.reject(new Error("falha simulada")) : r.apply(this, arguments); }; });
    const a = await c.abrir(false); await a.waitForFunction(() => /segurança/.test((document.getElementById("movixOutraAba") || {}).textContent)); ver(n, await a.evaluate(() => typeof iniciarSync === "undefined")); }],
  ["troca no meio do envio", async (c, n) => { const a = await c.abrir(), b = await c.abrir(false), esp = { ...M3 }; await emEspera(b); await c.quieto(a);
    for (let i = 0; i < 5; i++) { await add(a, "s" + i, i + 1); esp["s" + i] = i + 1; } await a.evaluate(() => { sincronizar(); }); await usar(b); await b.evaluate(() => sincronizar()); await c.quieto(b); await conferir(n, c, b, esp); }],
  ["sair da página solta a vez, mesmo se o navegador guardar a página no histórico (Safari antigo)", async (c, n) => { const a = await c.abrir(), presa = () => a.evaluate(async () => (await navigator.locks.query()).held.some((l) => l.name === "movix-aba"));
    const antes = await presa(); await a.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))); await pausa(100); const depois = await presa(); ver(n, antes && !depois && !c.erros.length, { antes, depois, erros: c.erros }); }],
  ["depois de ceder a vez, nenhum gatilho inicia envio novo", async (c, n) => { const a = await c.abrir(); await c.quieto(a); const b = await c.abrir(false); await emEspera(b); const pedidos = []; a.on("request", (q) => { if (/supabase\.co/.test(q.url())) pedidos.push(q.url().split("?")[0]); });
    await a.evaluate(() => new Promise((ok) => { new MutationObserver((_, o) => { if (!document.getElementById("movixOutraAba")) return; o.disconnect(); window.dispatchEvent(new Event("online")); document.dispatchEvent(new Event("visibilitychange")); for (let i = 0; i < 40; i++) setTimeout(() => sincronizar(), i * 5); ok(); }).observe(document.body, { childList: true }); sincronizando = true; setTimeout(() => { sincronizando = false; }, 60); new BroadcastChannel("movix-aba").postMessage("ceder"); }));
    ver("a que cedeu volta em espera", await emEspera(a)); ver(n, !pedidos.length && !c.erros.length, { pedidos, erros: c.erros }); }],
  ["quatro abas ao mesmo tempo: só uma abre", async (c, n) => { const p = await Promise.all([0, 1, 2, 3].map(() => c.abrir(false))); await pausa(4000); const r = []; for (const x of p) r.push(await x.evaluate(() => typeof iniciarSync !== "undefined")); ver(n, r.filter(Boolean).length === 1, r); }],
  ["link do e-mail numa segunda aba: só é usado ao assumir", async (c, n) => { const a = await c.abrir(), b = await c.abrir(false, "#error_description=x"); await emEspera(b); const antes = b.url().includes("error_description"); await usar(b); await pausa(300); ver(n, antes && !b.url().includes("error_description")); }],
  ["navegador sem Web Locks: continua bloqueado pela proteção que já existia", async (c, n) => { await c.ctx.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined })); const a = await c.abrir(false); await a.waitForSelector("#movixBloqueio"); ver(n, !(await aviso(a)) && !c.erros.length, c.erros); }]
];
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(q.url.split("?")[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" }); r.end(e ? "" : d); }); });
  await new Promise((r) => srv.listen(0, r)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch({ args: ISOLADO });
  const fila = [];
  for (const [n, fn] of CASOS) if (n.includes(FILTRO)) fila.push([n, fn]);
  await Promise.all([0, 1, 2].map(async () => { for (let x; (x = fila.shift());) await cenario(nav, base, (c) => x[1](c, x[0])); }));
  await nav.close(); srv.close(); const f = resultados.filter((x) => !x).length; console.log(`\n${resultados.length - f} de ${resultados.length} ok`); process.exit(f ? 1 : 0);
})();
