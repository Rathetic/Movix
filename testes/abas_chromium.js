/* C1 e C2 no Chromium REAL: páginas de verdade no mesmo navegador (localStorage, evento "storage" e Web Locks reais), app completo.
   Só a nuvem é simulada (_supabase_fake.js): não comprova o servidor de produção.
   Uso:  node testes/abas_chromium.js [pasta do app]      (precisa do Playwright com Chromium; não faz parte do npm test) */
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
  const abrir = async () => { const p = await ctx.newPage(); p.on("pageerror", (e) => erros.push(String(e))); await p.goto(base + "/index.html"); await p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido, null, { timeout: 40000 }); return p; };
  const quieto = async (p) => { await p.waitForFunction(() => !sincronizando && !timerSync && contarPendencias() === 0, null, { timeout: 25000 }).catch(() => {}); };
  const nuvem = (id) => { const l = s.linhas("movimentacoes", "u1").filter((x) => x.id === id); return l.length > 1 ? "DUPLICADO" : !l.length ? "AUSENTE" : l[0].deleted_at ? "EXCLUIDO" : l[0].valor; };
  const outro = (id, c) => Object.assign(s.linhas("movimentacoes", "u1").find((x) => x.id === id), c, { updated_at: s.ts() });
  const local = (p, id) => p.evaluate((i) => { const m = movimentacoes.filter((x) => x.id === i), g = JSON.parse(localStorage["motograna:movimentacoes"]).filter((x) => x.id === i); return m.length > 1 || g.length > 1 ? "DUPLICADO" : !m.length && !g.length ? "AUSENTE" : m.length && g.length && m[0].valor === g[0].valor ? m[0].valor : "DIVERGENTE"; }, id);
  try { await fn({ ctx, s, abrir, quieto, nuvem, outro, local, erros }); } catch (e) { ver("cenário interrompido", false, String(e).slice(0, 200)); } finally { await ctx.close().catch(() => {}); }
}
const add = (p, id, v = 1) => p.evaluate((m) => { movimentacoes.push(m); salvarDados(); }, M(id, v));
const editar = (p, id, v) => p.evaluate(([i, x]) => { movimentacoes.find((m) => m.id === i).valor = x; salvarDados(); }, [id, v]);
const excluir = (p, id) => p.evaluate((i) => { movimentacoes = movimentacoes.filter((m) => m.id !== i); salvarDados(); }, id);
const sync = (p) => p.evaluate(() => sincronizar());
async function conferir(nome, c, abas, esperado) {
  const r = {}; let ok = true;
  for (const [id, v] of Object.entries(esperado)) {
    const l = []; for (const p of abas) l.push(await c.local(p, id));
    r[id] = { nuvem: c.nuvem(id), abas: l };
    if (r[id].nuvem !== v || l.some((x) => x !== (v === "EXCLUIDO" ? "AUSENTE" : v))) ok = false;
  }
  ver(nome, ok && !c.erros.length, { esperado, obtido: r, erros: c.erros });
}
const duas = async (c) => { const a = await c.abrir(), b = await c.abrir(); await c.quieto(a); await c.quieto(b); return [a, b]; };
const assentar = async (c, ...abas) => { for (let i = 0; i < 2; i++) for (const p of abas) { await sync(p); await c.quieto(p); } await pausa(300); };

const visto = (p, id, v) => p.waitForFunction(([i, x]) => movimentacoes.find((m) => m.id === i).valor === x, [id, v], { polling: 20 });
// Cada item: [página, "editar" | "excluir" | "criar", id, valor, ms ocupada depois de gravar]
const noInstante = (...ops) => { const T = Date.now() + 80; return Promise.all(ops.map(([p, op, id, valor, ocupada = 0]) => p.evaluate(([t, o, i, v, ms, novo]) => {
  while (Date.now() < t);
  if (o === "excluir") movimentacoes = movimentacoes.filter((m) => m.id !== i); else if (o === "criar") movimentacoes.push(novo); else movimentacoes.find((m) => m.id === i).valor = v;
  salvarDados(); const f = Date.now() + ms; while (Date.now() < f);
}, [T, op, id, valor, ocupada, M(id, valor)]))); };
const contar = (p) => p.evaluate(() => { window._g = 0; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "motograna:movimentacoes") window._g++; return set.call(this, k, v); }; });
const gravou = (p) => p.evaluate(() => window._g);
const CASOS = [
  ["C1 duas abas criam ao mesmo tempo (20 vezes)", async (c, n) => { const [a, b] = await duas(c), esp = {};
    for (let i = 0; i < 20; i++) { await Promise.all([add(a, "a" + i, i + 1), add(b, "b" + i, i + 1)]); esp["a" + i] = esp["b" + i] = i + 1; }
    await pausa(300); await assentar(c, a, b); await conferir(n, c, [a, b], esp); }],
  ["C1 A cria, B cria 1,7 s depois, fecha tudo após A enviar, reabre", async (c, n) => { const [a, b] = await duas(c);
    await add(a, "da", 5); await pausa(1700); await add(b, "db", 6); await pausa(1300); await Promise.all([a.close(), b.close()]);
    const d = await c.abrir(); await c.quieto(d); await assentar(c, d); await conferir(n, c, [d], { da: 5, db: 6, m1: 1, m2: 1, m3: 1 }); }],
  ["C1 editam registros diferentes e uma exclui um terceiro", async (c, n) => { const [a, b] = await duas(c);
    await Promise.all([editar(a, "m1", 11), editar(b, "m2", 22)]); await excluir(a, "m3"); await add(b, "db", 7); await pausa(300); await assentar(c, b, a); await conferir(n, c, [a, b], { m1: 11, m2: 22, m3: "EXCLUIDO", db: 7 }); }],
  ["C1 editam o MESMO registro: um só valor, igual em todo lugar", async (c, n) => { const [a, b] = await duas(c);
    await editar(a, "m1", 11); await editar(b, "m1", 22); await pausa(300); await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 22 }); }],
  ["C1 uma exclui enquanto a outra edita, sem ver: a edição fica", async (c, n) => { const [a, b] = await duas(c);
    // as duas mudam na memória antes de qualquer uma gravar
    await a.evaluate(() => { movimentacoes = movimentacoes.filter((m) => m.id !== "m1"); }); await b.evaluate(() => { movimentacoes.find((m) => m.id === "m1").valor = 22; });
    await a.evaluate(() => salvarDados()); await b.evaluate(() => salvarDados()); await pausa(300); await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 22 }); }],
  ["C1 aba fechada no meio do envio; a outra continua; outro aparelho editou", async (c, n) => { const [a, b] = await duas(c); await add(a, "da", 5); await add(b, "db", 6);
    a.pedidos = 0; a.morrerEm = { n: 2, processada: true }; const morreu = new Promise((r) => { a.aoMorrer = r; }); sync(a).catch(() => {}); const onde = await Promise.race([morreu, pausa(8000)]);
    await a.close(); if (c.nuvem("da") === 5) c.outro("da", { valor: 50 }); const esp = c.nuvem("da") === 50 ? 50 : 5;
    await pausa(300); await assentar(c, b); await conferir(n + " (" + onde + ")", c, [b], { da: esp, db: 6, m1: 1 }); }],
  /* 22/12/2026: disputa real entre as abas. noInstante: as duas esperam o MESMO momento e só então mudam e gravam, sem uma ver a outra. */
  ["E1 edições em registros diferentes no mesmo instante (10 vezes)", async (c, n) => { const [a, b] = await duas(c);
    for (let i = 1; i <= 10; i++) { await noInstante([a, "editar", "m1", 100 + i], [b, "editar", "m2", 200 + i]); await pausa(60); } await pausa(300); await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 110, m2: 210, m3: 1 }); }],
  ["E2 as duas abas ocupadas 2,5 s depois de gravar", async (c, n) => { const [a, b] = await duas(c);
    await noInstante([a, "editar", "m1", 11, 2500], [b, "editar", "m2", 22, 2500]); await pausa(400); await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 11, m2: 22 }); }],
  ["E3 uma aba fecha durante a gravação da outra", async (c, n) => { const [a, b] = await duas(c);
    await noInstante([a, "editar", "m1", 11], [b, "editar", "m2", 22]); await a.close(); await pausa(400); await assentar(c, b); await conferir(n, c, [b], { m1: 11, m2: 22 }); }],
  ["E3b as DUAS abas fecham logo depois de gravar e o app reabre", async (c, n) => { const [a, b] = await duas(c);
    await noInstante([a, "editar", "m1", 11], [b, "editar", "m2", 22]); await Promise.all([a.close(), b.close()]); const d = await c.abrir(); await c.quieto(d); await assentar(c, d); await conferir(n, c, [d], { m1: 11, m2: 22 }); }],
  ["E4 exclusão e edição do mesmo registro no mesmo instante (5 vezes)", async (c, n) => { const [a, b] = await duas(c), esp = {};
    for (let i = 0; i < 5; i++) await add(a, "x" + i); await pausa(150); for (let i = 0; i < 5; i++) { esp["x" + i] = 50 + i; await noInstante([a, "excluir", "x" + i], [b, "editar", "x" + i, 50 + i]); }
    await pausa(400); await assentar(c, a, b); await conferir(n, c, [a, b], esp); }],
  ...[0, 2200].map((ms) => ["E5 a outra aba VIU a edição e desfaz " + (ms ? "depois de 2,2 s" : "em menos de 2 s") + ", sem laço", async (c, n) => { const [a, b] = await duas(c); for (const p of [a, b]) await contar(p);
    await editar(a, "m1", 11); await visto(b, "m1", 11); await pausa(ms); await editar(b, "m1", 1); await pausa(1500); const g = [await gravou(a), await gravou(b)];
    await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 1 }); ver(n + ": poucas gravações", g[0] + g[1] < 10, g); }]),
  ["E6 mesmo registro no mesmo instante (5 vezes): um só valor em todo lugar", async (c, n) => { const [a, b] = await duas(c); let ok = 0, e = {};
    for (let i = 1; i <= 5; i++) { await noInstante([a, "editar", "m1", 10 * i], [b, "editar", "m1", 10 * i + 1]); await pausa(150); const v = [await c.local(a, "m1"), await c.local(b, "m1")]; if (v[0] === v[1] && [10 * i, 10 * i + 1].includes(v[0])) ok++; else e[i] = v; }
    await assentar(c, a, b); const v = await c.local(a, "m1"); await conferir(n, c, [a, b], { m1: v }); ver(n + ": rodadas", ok === 5, e); }],
  ["E7 sem internet: as duas mudam; ao voltar, tudo sobe", async (c, n) => { const [a, b] = await duas(c); await c.ctx.setOffline(true);
    await noInstante([a, "editar", "m1", 11], [b, "excluir", "m2"]); await add(b, "nb", 7); await pausa(300); await c.ctx.setOffline(false); await pausa(300); await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 11, m2: "EXCLUIDO", nb: 7, m3: 1 }); }],
  ["E8 exclui, a outra aba vê, e o mesmo registro é criado de novo", async (c, n) => { const [a, b] = await duas(c);
    await excluir(a, "m1"); await b.waitForFunction(() => !movimentacoes.some((m) => m.id === "m1"), null, { polling: 30 }); await editar(b, "m2", 5); await add(b, "m1", 77); await pausa(300); await assentar(c, a, b); await conferir(n, c, [a, b], { m1: 77, m2: 5 });
    await excluir(a, "m1"); await pausa(300); await assentar(c, b, a); await conferir(n + " e excluído outra vez", c, [a, b], { m1: "EXCLUIDO" }); }],
  ["E9 restaurar cópia de segurança: o que volta não é tomado por excluído nem por versão velha", async (c, n) => { const a = await c.abrir(); await c.quieto(a);
    const id = await a.evaluate(async () => (await MovixBackup.listar())[0].id); await editar(a, "m1", 11); await excluir(a, "m2"); await editar(a, "m3", 9); await c.quieto(a); await a.evaluate(() => pausarSincronizacao());
    const r = await a.evaluate((x) => MovixBackup.restaurar(x, {}), id); await pausa(1200); await a.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido, null, { timeout: 40000 });
    const v = []; for (const i of ["m1", "m2", "m3"]) v.push(await c.local(a, i)); await editar(a, "m2", 4); v.push(await c.local(a, "m2")); ver(n, r.ok && JSON.stringify(v) === "[1,1,1,4]", { r, v }); }],
  ...[1, 2, 3].map((semente) => ["E10 sorteio " + semente + ": 3 abas, 40 mudanças, ocupadas, fechando e reabrindo", async (c, n) => {
    let x = semente * 7919; const sorte = (k) => (x = (x * 48271) % 2147483647) % k, abas = [...await duas(c), await c.abrir()], esp = {}; for (const p of abas) await contar(p); let g = 0;
    for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) { await add(abas[i], "r" + i + k, 1); esp["r" + i + k] = 1; } await pausa(300);
    for (let k = 0; k < 14; k++) {                       // cada aba mexe só nos seus registros: o resultado certo é conhecido
      const ops = abas.map((p, i) => { const id = "r" + i + sorte(2), exclui = sorte(5) === 0 && esp[id] !== "EXCLUIDO", v = 1000 + k * 10 + i; const op = esp[id] === "EXCLUIDO" ? "criar" : exclui ? "excluir" : "editar"; esp[id] = exclui ? "EXCLUIDO" : v; return [p, op, id, v, sorte(4) ? 0 : sorte(250)]; });
      await noInstante(...ops); if (sorte(4) === 0) { const i = sorte(3); g += await gravou(abas[i]); await abas[i].close(); abas[i] = await c.abrir(); await contar(abas[i]); } else await pausa(sorte(60));
    }
    await pausa(500); for (const p of abas) g += await gravou(p); await assentar(c, ...abas); Object.keys(esp).forEach((id) => { if (esp[id] === "EXCLUIDO" && c.nuvem(id) === "AUSENTE") esp[id] = "AUSENTE"; });   // excluído antes de ser enviado
    await conferir(n, c, abas, esp); ver(n + ": sem laço", g < 400, g); }]),
  ...[1, 2, 3, 5, 7, 8, 9, 10, 11].flatMap((k) => [true, false].map((processada) => ["C2 fechar na requisição " + k + (processada ? " (já processada)" : " (não enviada)"), async (c, n) => {
    const a = await c.abrir(); await c.quieto(a); await sync(a); await c.quieto(a);
    c.outro("m3", { valor: 300 }); c.s.semear("movimentacoes", "u1", [M("n1", 500), M("n2", 510)]);
    await a.evaluate(() => clearTimeout(timerSync)); await editar(a, "m1", 111); await excluir(a, "m2"); await add(a, "novo", 99);
    a.pedidos = 0; a.morrerEm = { n: k, processada }; const morreu = new Promise((r) => { a.aoMorrer = r; }); sync(a).catch(() => {});
    const onde = await Promise.race([morreu, pausa(6000).then(() => "ciclo terminou")]); await a.close();
    c.outro("m3", { valor: 301 }); c.outro("n1", { valor: 501 }); c.outro("n2", { deleted_at: "2026-11-20T10:00:00Z" }); const chegou = c.nuvem("novo") === 99; if (chegou) c.outro("novo", { valor: 990 });
    const d = await c.abrir(); await c.quieto(d); await assentar(c, d); await conferir(n + " " + onde, c, [d], { m1: 111, m2: "EXCLUIDO", m3: 301, n1: 501, n2: "EXCLUIDO", novo: chegou ? 990 : 99 });
  }])),
  // O banco grava, mas a aba fecha antes de saber (o aviso de conclusão não chega): o que ela escreveu depois está só no localStorage
  ...[8, 9, 10].flatMap((k) => [1, 2, 3].map((chegam) => [`C2 banco atrasado: a aba não recebe a confirmação da gravação ${chegam} do ciclo e fecha na requisição ${k}`, async (c, n) => {
    const processada = false;
    const a = await c.abrir(); await c.quieto(a); await sync(a); await c.quieto(a);
    c.outro("m3", { valor: 300 }); c.s.semear("movimentacoes", "u1", [M("n1", 500), M("n2", 510)]);
    await a.evaluate(() => clearTimeout(timerSync)); await editar(a, "m1", 111); await excluir(a, "m2"); await add(a, "novo", 99);
    await a.evaluate((max) => { const t = IDBDatabase.prototype.transaction; let g = 0; IDBDatabase.prototype.transaction = function (l, m, o) { const tx = t.call(this, l, m, o); if (m === "readwrite" && ++g >= max) Object.defineProperty(tx, "oncomplete", { set() {}, get: () => null }); return tx; }; }, chegam);
    a.pedidos = 0; a.morrerEm = { n: k, processada }; const morreu = new Promise((r) => { a.aoMorrer = r; }); sync(a).catch(() => {});
    const onde = await Promise.race([morreu, pausa(6000).then(() => "ciclo terminou")]); await a.close();
    c.outro("m3", { valor: 301 }); c.outro("n1", { valor: 501 }); c.outro("n2", { deleted_at: "2026-11-20T10:00:00Z" }); const chegou = c.nuvem("novo") === 99; if (chegou) c.outro("novo", { valor: 990 });
    const d = await c.abrir(); await c.quieto(d); await assentar(c, d); await conferir(n + " " + onde, c, [d], { m1: 111, m2: "EXCLUIDO", m3: 301, n1: 501, n2: "EXCLUIDO", novo: chegou ? 990 : 99 });
  }]))
];
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (!f.startsWith(RAIZ)) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(f)] || "text/plain" }); r.end(e ? "" : d); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const base = "http://localhost:" + srv.address().port, nav = await chromium.launch({ args: ISOLADO }), fila = CASOS.filter((x) => x[0].includes(FILTRO));
  await Promise.all([1, 2, 3].map(async () => { for (let x; (x = fila.shift());) await cenario(nav, base, (c) => x[1](c, x[0])); }));
  await nav.close(); srv.close(); const ok = resultados.filter(Boolean).length; console.log("\n" + ok + "/" + resultados.length + " aprovados"); process.exit(ok === resultados.length ? 0 : 1);
})();
