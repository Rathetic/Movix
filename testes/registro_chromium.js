/* Registro de operações (registro.js) no Chromium REAL: IndexedDB, localStorage, Web Locks e BroadcastChannel do navegador, app completo, e morte
   do processo do navegador (SIGKILL). Só a nuvem é simulada (_supabase_fake.js): não comprova o servidor de produção nem o Android.
   Uso:  NODE_PATH=$(npm root -g) node testes/registro_chromium.js [pasta do app] [filtro]
   A versão antiga vem do git (commit 3c55b2d, o que está publicado: PR 8, uma aba por vez) ou da pasta em MOVIX_VERSAO_ANTIGA. */
"use strict";
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { execSync } = require("node:child_process");
const { chromium } = require("playwright");
const { SupabaseFake } = require("./_supabase_fake");
const RAIZ = path.resolve(process.argv[2] || path.join(__dirname, "..")), FILTRO = process.argv[3] || "";
const TMP = fs.mkdtempSync(path.join(process.env.MOVIX_TMP || os.tmpdir(), "movix-reg-"));
const VELHO = process.env.MOVIX_VERSAO_ANTIGA || (() => { const d = path.join(TMP, "velho"); fs.mkdirSync(d); execSync(`git archive 3c55b2d | tar -x -C "${d}"`, { cwd: path.join(__dirname, "..") }); return d; })();
const PASTAS = { novo: RAIZ, velho: VELHO };
const TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const ARGS = ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"];     // nenhum endereço externo é alcançável
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const M = (id, valor = 1) => ({ id, descricao: "x", tipo: "ganho", categoria: "Outros", valor, data: "2026-11-02" });
const VEIC = { id: "v1", tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Moto", kmAtual: 10 };
const BASE = { "motograna:movimentacoes": [M("m1"), M("m2"), M("m3")], "motograna:veiculos": [VEIC] };
const resultados = [];
const ver = (nome, ok, extra) => { resultados.push(Boolean(ok)); console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : " -> " + JSON.stringify(extra).slice(0, 700))); };
const igual = (nome, obtido, esperado) => ver(nome, JSON.stringify(obtido) === JSON.stringify(esperado), { obtido, esperado });
let base = "", navegador = null;

/* Um "aparelho": perfil próprio em disco quando for preciso matar o navegador; senão, contexto isolado */
async function aparelho({ seed = BASE, disco = false, nuvem = false } = {}) {
  const dir = disco ? fs.mkdtempSync(path.join(TMP, "perfil-")) : null, s = new SupabaseFake(), erros = [];
  const ap = { dir, s, erros, ctx: null, rede: true };
  const ligar = async () => {
    ap.ctx = dir ? await chromium.launchPersistentContext(dir, { args: ARGS }) : await navegador.newContext();
    await ap.ctx.route((u) => u.origin !== base, async (rota) => {
      const q = rota.request();
      if (!nuvem || !ap.rede || !/supabase\.co\/(rest|auth)\//.test(q.url())) return rota.abort().catch(() => {});
      if (q.method() === "OPTIONS") return rota.fulfill({ status: 204 }).catch(() => {});
      try { const h = q.headers(), r = await s.fetch(q.url(), { method: q.method(), headers: { Authorization: h.authorization || "", apikey: h.apikey || "", Prefer: h.prefer || "", "Content-Type": "application/json" }, body: q.postData() || undefined });
        await rota.fulfill({ status: r.status, body: await r.json().then((j) => JSON.stringify(j), () => ""), contentType: "application/json" }); } catch (e) { await rota.abort().catch(() => {}); }
    });
  };
  await ligar();
  ap.vazia = async () => { const p = await ap.ctx.newPage(); await p.goto(base + "/vazio"); return p; };
  const dados = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  if (nuvem) Object.assign(dados, { "movix:sessao": JSON.stringify(s.usuario("u1")), "movix:sync": JSON.stringify({ ativo: true, usuario: "u1", ultimoPull: {}, snapshot: {}, ultimaSync: null, migracao: null }) });
  const ini = await ap.vazia(); await ini.evaluate((d) => Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, v)), dados); await ini.close();
  ap.ir = async (versao = "novo", preparar) => { const p = await ap.ctx.newPage(); p.on("pageerror", (e) => erros.push(String(e))); if (preparar) await preparar(p); await p.goto(base + "/" + versao + "/index.html"); return p; };
  ap.pronta = (p, ms = 25000) => p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido && typeof sincronizando !== "undefined" && typeof movimentacoes !== "undefined", null, { timeout: ms });
  ap.abrir = async (versao, preparar) => { const p = await ap.ir(versao, preparar); await ap.pronta(p); return p; };
  ap.duas = async () => { const a = await ap.abrir(); return [a, await ap.abrir()]; };
  ap.matar = async () => {                       // morte do navegador inteiro: nada de "salvar ao sair"
    let pids = []; try { pids = execSync(`pgrep -f -- "--user-data-dir=${dir}"`).toString().trim().split("\n").map(Number); } catch (e) { /* já morreu */ }
    pids.forEach((x) => { try { process.kill(x, "SIGKILL"); } catch (e) { /* já saiu */ } });
    await pausa(400); await ap.ctx.close().catch(() => {}); ["SingletonLock", "SingletonSocket", "SingletonCookie"].forEach((f) => fs.rmSync(path.join(dir, f), { force: true })); await ligar();
  };
  ap.fim = async () => { await ap.ctx.close().catch(() => {}); };
  return ap;
}
/* Operação do usuário pelo caminho real. Devolve { r: "" (confirmada) ou erro, aba } */
const usuario = (p, corpo) => p.evaluate(async (c) => ({ r: await gravarOuDesfazer(new Function(c + "; salvarDados();")), aba: ABA }), corpo);
const editar = (id, v) => `movimentacoes.find((m) => m.id === "${id}").valor = ${v}`, excluir = (id) => `movimentacoes = movimentacoes.filter((m) => m.id !== "${id}")`, criar = (id, v = 1) => `movimentacoes.push(${JSON.stringify(M(id, v))})`;
const tela = (p, id) => p.evaluate((i) => { const m = movimentacoes.find((x) => x.id === i); return m ? m.valor : null; }, id);
const espelho = (p, id) => p.evaluate((i) => { const m = JSON.parse(localStorage["motograna:movimentacoes"]).find((x) => x.id === i); return m ? m.valor : null; }, id);
const quieta = (p) => p.evaluate(async () => { for (let i = 0; i < 3; i++) { await MovixRegistro.confirmado().catch(() => {}); await MovixRegistro.atualizar(); await new Promise((r) => setTimeout(r, 40)); } });
// Lê o banco direto, sem passar pelo código do app
const banco = (p) => p.evaluate(() => new Promise((ok, nao) => { const r = indexedDB.open("movix-registro"); r.onerror = () => nao(r.error); r.onsuccess = () => { const d = r.result, tx = d.transaction([...d.objectStoreNames]), o = {}; [...d.objectStoreNames].forEach((n) => { tx.objectStore(n).getAll().onsuccess = (e) => { o[n] = e.target.result; }; }); tx.oncomplete = () => { d.close(); ok(o); }; }; }));
const noBanco = (b, id, nome = "movimentacoes") => { const r = b.registros.find((x) => x.nome === nome && x.id === id); return r && r.s.length ? JSON.parse(r.s.reduce((x, y) => ((y.q || 0) > (x.q || 0) ? y : x)).v).valor : null; };
// Quem confirmou por último, pela lista de operações (não pelo valor escolhido pelo app)
const ultimaAba = (b, id) => b.operacoes.filter((o) => o.itens.some(([n, i]) => n === "movimentacoes" && i === id)).sort((x, y) => y.seq - x.seq)[0].op.split(":")[0];
const juntas = async (...l) => { const T = Date.now() + 120; return Promise.all(l.map(([p, corpo]) => p.evaluate(async ([t, c]) => { while (Date.now() < t); return { r: await gravarOuDesfazer(new Function(c + "; salvarDados();")), aba: ABA }; }, [T, corpo]))); };
async function mesmoEmTudo(nome, abas, esperado) {
  for (const p of abas) await quieta(p);
  const b = await banco(abas[0]), r = {}; let ok = true;
  for (const [id, v] of Object.entries(esperado)) { r[id] = { banco: noBanco(b, id) }; for (const [i, p] of abas.entries()) r[id]["aba" + i] = [await tela(p, id), await espelho(p, id)]; if (r[id].banco !== v || abas.some((p, i) => r[id]["aba" + i].some((x) => x !== v))) ok = false; }
  ver(nome, ok, { esperado, obtido: r });
}
/* Para a página num ponto exato da gravação e avisa: { onde, n } = n-ésima vez daquele ponto */
const parar = (alvo) => async (p) => { p.parada = new Promise((ok) => { p.on("console", (m) => { if (m.text().startsWith("PAROU")) ok(); }); }); await p.addInitScript(([onde, n]) => {
  let k = 0; window.__armar = !/^mig/.test(onde);
  const chegou = (aqui) => { if (window.__armar && onde.endsWith("migracao") ? false : !window.__ligado && window.__armar) return; if (aqui !== onde.replace("mig-", "") || ++k !== n) return; console.log("PAROU " + onde); const t = Date.now() + 4000; while (Date.now() < t); };
  if (/^mig/.test(onde)) window.__ligado = true;
  const put = IDBObjectStore.prototype.put, abrirTx = IDBDatabase.prototype.transaction, set = Storage.prototype.setItem, nosso = (db) => db.name === "movix-registro";
  IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); if (nosso(this.transaction.db)) { chegou("put-" + this.name); if (this.name === "meta" && a[0].chave === "controle") chegou("ultimo-put"); } return r; };
  IDBDatabase.prototype.transaction = function (...a) { const tx = abrirTx.apply(this, a); if (nosso(this) && a[1] === "readwrite") { chegou("inicio"); tx.addEventListener("complete", () => chegou("completa")); } return tx; };
  Storage.prototype.setItem = function (k2, v) { const r = set.call(this, k2, v); if (k2.startsWith("movix:pendente:")) chegou("caixa"); if (k2 === "motograna:movimentacoes") chegou("espelho"); return r; };
}, [alvo.onde, alvo.n || 1]); };

const CASOS = [
  ["1 duas abas, mesmo registro", async (N) => {
    const ap = await aparelho(), [a, b] = await ap.duas(); let certas = 0, falhas = 0, det = [];
    for (let i = 0; i < 40; i++) { const r = await juntas([a, editar("m1", 100 + i)], [b, editar("m1", 200 + i)]); if (r.some((x) => x.r)) falhas++; await quieta(a); await quieta(b);
      const bd = await banco(a), quem = ultimaAba(bd, "m1") === r[0].aba ? 100 + i : 200 + i, l = [noBanco(bd, "m1"), await tela(a, "m1"), await tela(b, "m1"), await espelho(a, "m1")]; if (l.every((x) => x === quem)) certas++; else det.push([i, quem, l]); }
    ver(N + ": 40 disputas no mesmo instante, vale sempre a última confirmada", certas === 40 && !falhas, { certas, falhas, det });
    let ok = 0; for (let i = 0; i < 24; i++) { const [p, q] = i % 2 ? [a, b] : [b, a]; for (let k = 0; k < 5; k++) await usuario(p, editar("m2", 1000 + i * 10 + k)); const r = await usuario(q, editar("m2", 5000 + i)); await quieta(a); await quieta(b); if (!r.r && (await tela(a, "m2")) === 5000 + i && (await tela(b, "m2")) === 5000 + i) ok++; }
    ver(N + ": uma aba edita 5 vezes, a outra 1 vez por último: vale a última (24 vezes)", ok === 24, ok);
    ok = 0; for (let i = 0; i < 15; i++) {      // a "ocupada" grava no espelho antes, mas trava por 250 ms e só confirma depois da outra
      const T = Date.now() + 100, r = await Promise.all([a.evaluate(async ([t, v]) => { while (Date.now() < t); movimentacoes.find((m) => m.id === "m3").valor = v; salvarDados(); const f = Date.now() + 250; while (Date.now() < f); await MovixRegistro.confirmado(); return ABA; }, [T, 300 + i]),
        b.evaluate(async ([t, v]) => { while (Date.now() < t + 40); const r = await gravarOuDesfazer(() => { movimentacoes.find((m) => m.id === "m3").valor = v; salvarDados(); }); return r || ABA; }, [T, 400 + i])]); await quieta(a); await quieta(b);
      const quem = ultimaAba(await banco(a), "m3") === r[0] ? 300 + i : 400 + i; if ((await tela(a, "m3")) === quem && (await tela(b, "m3")) === quem && (await espelho(b, "m3")) === quem) ok++; }
    ver(N + ": aba ocupada, vale a última confirmada (15 vezes)", ok === 15, ok);
    await a.close(); await b.close(); const c = await ap.abrir(); igual(N + ": igual ao reabrir", [await tela(c, "m2")], [5023]); igual(N + ": sem erros na página", ap.erros, []); await ap.fim();
  }],
  ["1b velocidade com uma aba", async (N) => {
    const ap = await aparelho({ seed: { ...BASE, "motograna:movimentacoes": Array.from({ length: 3000 }, (_, i) => M("m" + i)) }, disco: true }), a = await ap.abrir(), t = await a.evaluate(async () => { const l = []; for (let i = 0; i < 60; i++) { const t0 = performance.now(); await gravarOuDesfazer(() => { movimentacoes[i].valor = 7 + i; salvarDados(); }); l.push(performance.now() - t0); } return l.sort((x, y) => x - y); });
    console.log("      com 3.000 registros: mediana " + t[30].toFixed(1) + " ms, 95% até " + t[57].toFixed(1) + " ms por gravação confirmada"); ver(N + ": 95% das gravações em menos de 300 ms", t[57] < 300, t[57]); await a.close(); const t0 = Date.now(); await ap.abrir(); console.log("      abertura do app com 3.000 registros: " + (Date.now() - t0) + " ms (inclui a cópia de segurança inicial)"); await ap.fim();
  }],
  ["2 duas abas, listas diferentes", async (N) => {
    const ap = await aparelho(), [a, b] = await ap.duas(); let ruins = 0;
    for (let i = 0; i < 40; i++) { const r = await juntas([a, criar("a" + i, i)], [b, `extras.objetivos.push({ id: "o${i}", nome: "n", meta: 5, guardado: ${i} }); salvarExtras("objetivos")`]); if (r.some((x) => x.r)) ruins++; }
    const r = await Promise.all([a, b].map(async (p) => { await quieta(p); return p.evaluate(() => [movimentacoes.length, extras.objetivos.length, JSON.parse(localStorage["motograna:movimentacoes"]).length, JSON.parse(localStorage["motograna:objetivos"]).length]); }));
    igual(N + ": 80 gravações simultâneas, todas nas duas abas", [ruins, ...r], [0, [43, 40, 43, 40], [43, 40, 43, 40]]);
    await a.close(); await b.close(); const c = await ap.abrir(); igual(N + ": todas ao reabrir", await c.evaluate(() => [movimentacoes.length, extras.objetivos.length]), [43, 40]); await ap.fim();
  }],
  ["3 edição simultânea com exclusão", async (N) => {
    const seed = { ...BASE, "motograna:movimentacoes": Array.from({ length: 30 }, (_, i) => M("m" + i)) }, ap = await aparelho({ seed }), [a, b] = await ap.duas(); let ok = 0, det = [];
    for (let i = 0; i < 25; i++) { const [p, q] = i % 2 ? [a, b] : [b, a]; const r = await juntas([p, excluir("m" + i)], [q, editar("m" + i, 50 + i)]); await quieta(a); await quieta(b); const l = [await tela(a, "m" + i), await tela(b, "m" + i)];
      // a exclusão que já tinha VISTO a edição (ou a edição recusada porque o registro sumiu antes) são desfechos legítimos: confere pela operação
      const bd = await banco(a), ops = bd.operacoes.filter((o) => o.itens.some(([, x]) => x === "m" + i)).sort((x, y) => x.seq - y.seq); if (r.every((x) => x.r === "") && ops.length === 2 && l.every((x) => x === 50 + i)) ok++; else det.push([i, r, l, ops.length]); }
    ver(N + ": a edição que a exclusão não viu fica (25 vezes, nas duas ordens)", ok === 25, det);
    await usuario(a, editar("m28", 7)); await quieta(b); await usuario(b, excluir("m28")); await mesmoEmTudo(N + ": exclusão que viu a edição vale", [a, b], { m28: null });
    await a.close(); await b.close(); const c = await ap.abrir(); igual(N + ": igual ao reabrir", [await tela(c, "m28"), await tela(c, "m3")], [null, 53]); await ap.fim();
  }],
  ...[1000, 5000].map((qtd) => ["4 importação de " + qtd, async (N) => {
    const ap = await aparelho({ disco: true }), [a, b] = await ap.duas(), arq = { movimentacoes: Array.from({ length: qtd }, (_, i) => M("i" + i, i + 1)), objetivos: [{ id: "oi", nome: "x", meta: 5, guardado: 1 }] };
    b.evaluate(async () => { for (let i = 0; i < 40; i++) { movimentacoes.push({ id: "b" + i, descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }); salvarDados(); await new Promise((r) => setTimeout(r, 5)); } }).catch(() => {});
    const t = await a.evaluate(async (x) => { const t0 = performance.now(), m = () => $("mensagemBackup") ? $("mensagemBackup").textContent : ""; let dito = ""; const orig = mostrarAvisoBackup; mostrarAvisoBackup = (z, e) => { dito = z; orig(z, e); }; importarBackup(new File([JSON.stringify(x)], "b.json")); while (!dito) await new Promise((r) => setTimeout(r, 2)); return [dito, Math.round(performance.now() - t0), m()]; }, arq);
    ver(N + ": a tela confirmou", t[0].startsWith(qtd + " movimentações importadas"), t); console.log("      " + qtd + " registros: " + t[1] + " ms até a confirmação");
    await ap.matar();                              // logo depois do "importadas"
    const c = await ap.abrir(), r = await c.evaluate(() => [movimentacoes.filter((m) => m.id[0] === "i").length, movimentacoes.filter((m) => m.id[0] === "i").reduce((s, m) => s + m.valor, 0), extras.objetivos.length]);
    igual(N + ": navegador morto logo depois da confirmação, com a outra aba gravando: nenhum registro perdido", r, [qtd, qtd * (qtd + 1) / 2, 1]); await ap.fim();
  }]),
  ["5 fechar as duas abas durante a operação", async (N) => {
    const ap = await aparelho({ disco: true }); let ok = 0, det = [], inteiras = 0;
    for (const [i, espera] of [0, 0, 1, 2, 4, 8, 15, 30].entries()) {
      const [a, b] = await ap.duas(), op = (x) => `for (let k = 0; k < 300; k++) movimentacoes.push({ id: "${x}" + k, descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }); extras.objetivos.push({ id: "${x}o", nome: "x", meta: 5, guardado: 1 }); salvarExtras("objetivos")`;
      const ra = usuario(a, op("a" + i + "_")).catch(() => null), rb = usuario(b, op("b" + i + "_")).catch(() => null); await pausa(espera); await Promise.all([a.close(), b.close()]); const conf = await Promise.all([ra, rb]);
      const c = await ap.abrir(), l = await c.evaluate((n) => ["a", "b"].map((x) => [movimentacoes.filter((m) => m.id.startsWith(x + n + "_")).length, extras.objetivos.filter((o) => o.id === x + n + "_o").length]), i); await c.close();
      // tudo ou nada; e o que foi confirmado tem de estar lá
      if (l.every(([m, o], k) => (m === 300 && o === 1) || (m === 0 && o === 0 && !(conf[k] && conf[k].r === "")))) ok++; else det.push([espera, l, conf]); inteiras += l.filter(([m]) => m === 300).length;
    }
    ver(N + ": cada operação ficou inteira ou não existiu; confirmada nunca some (" + inteiras + " de 16 ficaram)", ok === 8, det); await ap.fim();
  }],
  ...[["na caixa de saída, antes do banco", { onde: "caixa" }], ["ao abrir a transação", { onde: "inicio" }], ["no 1º registro", { onde: "put-registros" }], ["no meio dos registros", { onde: "put-registros", n: 250 }], ["no último pedido, antes de confirmar", { onde: "ultimo-put" }], ["logo depois de confirmada, antes do espelho", { onde: "completa" }], ["durante a cópia para o espelho", { onde: "espelho", n: 2 }]].map(([onde, alvo]) => ["6 navegador morto " + onde, async (N) => {
    const ap = await aparelho({ disco: true }), p = await ap.abrir("novo", parar(alvo));
    igual(N + ": a gravação anterior foi confirmada", (await usuario(p, criar("antes", 5))).r, "");
    await p.evaluate(() => { window.__ligado = true; }); const op = usuario(p, `for (let k = 0; k < 400; k++) movimentacoes.push({ id: "g" + k, descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }); movimentacoes.find((m) => m.id === "m1").valor = 9; extras.objetivos.push({ id: "go", nome: "x", meta: 5, guardado: 1 }); salvarExtras("objetivos")`).catch(() => null);
    const parou = await Promise.race([p.parada.then(() => true), pausa(8000).then(() => false)]); await ap.matar(); await op;
    const c = await ap.abrir(), r = await c.evaluate(() => [movimentacoes.filter((m) => m.id[0] === "g").length, movimentacoes.find((m) => m.id === "m1").valor, extras.objetivos.length]), tudo = JSON.stringify(r) === "[400,9,1]", nada = JSON.stringify(r) === "[0,1,0]";
    ver(N + ": ao reabrir, a operação está inteira ou não existe (" + (tudo ? "inteira" : "não existe") + ")", parou && (/depois|espelho/.test(onde) ? tudo : tudo || nada), { parou, r });
    igual(N + ": o que já estava confirmado continua", await tela(c, "antes"), 5); const b = await banco(c); igual(N + ": tela, espelho e banco iguais", [noBanco(b, "m1"), await espelho(c, "m1")], [await tela(c, "m1"), await tela(c, "m1")]); await ap.fim();
  }]),
  ...[["ao gravar a cópia", { onde: "mig-put-meta" }], ["no meio dos registros", { onde: "mig-put-registros", n: 300 }], ["no último pedido", { onde: "mig-ultimo-put" }], ["depois de confirmada", { onde: "mig-completa", n: 2 }]].map(([onde, alvo]) => ["6b migração interrompida " + onde, async (N) => {
    const lista = Array.from({ length: 800 }, (_, i) => M("x" + i, i)), ap = await aparelho({ disco: true, seed: { ...BASE, "motograna:movimentacoes": lista, "motograna:metaSemanal": "500" } }), ini = await ap.vazia(); await ini.close(); await ap.ctx.close(); await ap.matar();
    const p = await ap.ctx.newPage(); await parar(alvo)(p); p.goto(base + "/novo/index.html").catch(() => {}); const parou = await Promise.race([p.parada.then(() => true), pausa(9000).then(() => false)]); await ap.matar();
    const c = await ap.abrir(), r = await c.evaluate(async () => { const x = await MovixRegistro.copiaInicial(); return [movimentacoes.length, movimentacoes.reduce((s, m) => s + m.valor, 0), metaSemanal, x.integra, JSON.parse(x.chaves["motograna:movimentacoes"]).length]; });
    ver(N + ": recomeça e nada se perde", parou && JSON.stringify(r) === JSON.stringify([800, 319600, 500, true, 800]), { parou, r }); await ap.fim();
  }]),
  ["7 armazenamento cheio", async (N) => {
    const ap = await aparelho({ disco: true }), [a, b] = await ap.duas(), encher = (p, livre) => p.evaluate((x) => { let n = 0; for (let t = 200000; t >= 100; t = Math.floor(t / 2)) try { for (;; n++) localStorage.setItem("enchimento" + n, "x".repeat(t)); } catch (e) { /* menor */ } let solto = 0; for (let i = n - 1; i >= 0 && solto < x; i--) { solto += (localStorage.getItem("enchimento" + i) || "").length; localStorage.removeItem("enchimento" + i); } }, livre);
    await encher(a, 0); await pausa(300); const antes = await a.evaluate(() => localStorage["motograna:movimentacoes"]);
    const r = await usuario(a, criar("cheio", 9)); ver(N + ": sem espaço nenhum, a operação que cresce é recusada com aviso", /armazenamento deste aparelho está cheio/.test(r.r), r);
    igual(N + ": nada mudou na tela, no espelho e no banco", [await tela(a, "cheio"), await a.evaluate(() => localStorage["motograna:movimentacoes"]) === antes, noBanco(await banco(a), "cheio")], [null, true, null]);
    // quase cheio: duas abas gravam muito ao mesmo tempo. Toda operação que disse "salvo" tem de existir depois
    let ditas = [], falsas = []; for (let k = 0; k < 4; k++) { await a.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const c = localStorage.key(i); if (c.startsWith("enchimento")) { localStorage.removeItem(c); i--; } } }); await encher(a, 700000); await pausa(300);
      const g = (x) => `for (let i = 0; i < 1500; i++) movimentacoes.push({ id: "${x}" + i, descricao: "${"y".repeat(50)}", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" })`; const rr = await juntas([a, g("A" + k + "_")], [b, g("B" + k + "_")]); rr.forEach((x, i) => { if (x.r === "") ditas.push("AB"[i] + k + "_"); }); }
    await ap.matar(); const c = await ap.abrir(); for (const x of ditas) if ((await c.evaluate((y) => movimentacoes.filter((m) => m.id.startsWith(y)).length, x)) !== 1500) falsas.push(x); ver(N + ": quase cheio, duas abas ao mesmo tempo, navegador morto: nenhuma confirmação falsa (" + ditas.length + " confirmadas de 8)", !falsas.length, { ditas, falsas });
    await c.evaluate(() => { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k.startsWith("enchimento")) localStorage.removeItem(k); } }); igual(N + ": com espaço de novo, grava", (await usuario(c, criar("depois", 3))).r, ""); await ap.fim();
  }],
  ["7b cota do IndexedDB esgotada", async (N) => {
    const ap = await aparelho(), a = await ap.abrir(), cdp = await ap.ctx.newCDPSession(a); let antes, r;
    await cdp.send("Storage.overrideQuotaForOrigin", { origin: base, quotaSize: 1 });
    // o Chromium reaproveita por uns 30 s o espaço livre que já tinha calculado: repete até a cota nova valer
    for (let i = 0; i < 30; i++) { antes = await a.evaluate(() => localStorage["motograna:movimentacoes"]); r = await usuario(a, `movimentacoes.push({ id: "q${i}x", descricao: "z", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }, ${JSON.stringify(M("q"))})`.replace('"id":"q"', `"id":"q${i}"`)); if (r.r) { r.i = i; break; } await pausa(2000); }
    ver(N + ": a transação é recusada e o usuário é avisado", /Nada foi alterado/.test(r.r), r); igual(N + ": tela, espelho e banco como antes", [await tela(a, "q" + r.i), await a.evaluate(() => localStorage["motograna:movimentacoes"]) === antes, noBanco(await banco(a), "q" + r.i), await a.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("movix:pendente:")).length)], [null, true, null, 0]);
    const s = await a.evaluate(async () => { movimentacoes.find((m) => m.id === "m1").valor = 77; for (let k = 0; k < 3000; k++) movimentacoes.push({ id: "w" + k, descricao: "z".repeat(50), tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }); salvarDados(); return MovixRegistro.confirmado().then(() => "confirmou", () => "recusou"); });
    igual(N + ": mudança do próprio app também não é dada como confirmada", s, "recusou"); await cdp.send("Storage.overrideQuotaForOrigin", { origin: base });
    await a.waitForFunction(() => MovixRegistro.confirmado().then(() => true, () => false), null, { timeout: 15000 }); igual(N + ": com espaço, a pendente entra sozinha", noBanco(await banco(a), "m1"), 77); await ap.fim();
  }],
  ["8 falha no meio de várias listas", async (N) => {
    const ap = await aparelho(), [a, b] = await ap.duas(), antes = await a.evaluate(() => JSON.stringify({ ...localStorage }));
    for (const n of [1, 2, 3]) {
      const r = await a.evaluate(async (alvo) => { const put = IDBObjectStore.prototype.put; let k = 0; IDBObjectStore.prototype.put = function (...x) { if (this.transaction.db.name === "movix-registro" && this.name === "registros" && ++k === alvo) throw new DOMException("cheio", "QuotaExceededError"); return put.apply(this, x); };
        const e = await gravarOuDesfazer(() => { movimentacoes.find((m) => m.id === "m1").valor = 9; salvarDados(); extras.objetivos.push({ id: "f", nome: "x", meta: 1, guardado: 0 }); salvarExtras("objetivos"); extras.veiculos[0].kmAtual = 99; salvarExtras("veiculos"); }); IDBObjectStore.prototype.put = put; return [e, movimentacoes.find((m) => m.id === "m1").valor, extras.objetivos.length, extras.veiculos[0].kmAtual]; }, n);
      ver(N + ": falha na lista " + n + " de 3 desfaz tudo e avisa", /Nada foi alterado/.test(r[0]) && r[1] === 1 && r[2] === 0 && r[3] === 10, r); }
    const bd = await banco(a); igual(N + ": banco e espelho intactos", [noBanco(bd, "m1"), bd.registros.some((x) => x.nome === "objetivos"), (await a.evaluate(() => JSON.stringify({ ...localStorage }))) === antes], [1, false, true]); await quieta(b); igual(N + ": a outra aba não viu nada", await tela(b, "m1"), 1);
    igual(N + ": repetir depois funciona", (await usuario(a, editar("m1", 9))).r, ""); await mesmoEmTudo(N + ": e chega à outra aba", [a, b], { m1: 9 }); await ap.fim();
  }],
  ["9 recuperação depois de reiniciar", async (N) => {
    const ap = await aparelho({ disco: true }), a = await ap.abrir(); for (let i = 0; i < 5; i++) await usuario(a, criar("r" + i, i)); await usuario(a, excluir("m2")); await usuario(a, editar("m1", 42)); await a.evaluate(async () => { $("campoMeta").value = 750; await aoSalvarMeta(); }); await ap.matar();
    const cru = await ap.vazia(), ls = await cru.evaluate(() => (JSON.parse(localStorage["motograna:movimentacoes"] || "[]")).length); await cru.close(); console.log("      depois da queda, o localStorage tinha " + ls + " de 7 registros");
    let c = await ap.abrir(); const le = (p) => p.evaluate(() => [movimentacoes.length, movimentacoes.filter((m) => m.id[0] === "r").length, movimentacoes.some((m) => m.id === "m2"), movimentacoes.find((m) => m.id === "m1").valor, metaSemanal]); igual(N + ": tudo o que foi confirmado volta", await le(c), [7, 5, false, 42, 750]);
    await c.close(); const v = await ap.vazia(); await v.evaluate(() => { ["motograna:movimentacoes", "motograna:metaSemanal"].forEach((k) => localStorage.removeItem(k)); localStorage["motograna:veiculos"] = "{quebrado"; }); await v.close(); c = await ap.abrir(); igual(N + ": espelho apagado ou quebrado é refeito pelo registro", [await le(c), await c.evaluate(() => extras.veiculos.length)], [[7, 5, false, 42, 750], 1]); await ap.fim();
  }],
  ["9b o localStorage volta no tempo depois de uma queda", async (N) => {
    const ap = await aparelho({ disco: true, seed: { ...BASE, "motograna:metaSemanal": "100", "movix:sync": JSON.stringify({ ativo: true, usuario: "u1", ultimoPull: {}, snapshot: { a: 1 }, ultimaSync: null, migracao: null }) } }), voltar = async (f) => { const v = await ap.vazia(); await v.evaluate((x) => { localStorage.clear(); Object.entries(x).forEach(([k, y]) => localStorage.setItem(k, y)); }, f); await v.close(); }, tirar = async () => { const v = await ap.vazia(), f = await v.evaluate(() => ({ ...localStorage })); await v.close(); return f; };
    const f0 = await tirar(); let a = await ap.abrir(); const mudar = async (n) => { for (let i = 1; i <= n; i++) await a.evaluate(async (x) => { gravarPreferencia("motograna:turnoAtual", JSON.stringify({ inicio: 1, pausas: [], gps: { m: x } })); gravarPreferencia("motograna:metaSemanal", String(100 + x)); estadoSync.ultimaSync = x; salvarEstadoSync(); await MovixRegistro.confirmado(); }, i); }, le = () => a.evaluate(() => { const s = JSON.parse(localStorage["movix:sync"]); return [JSON.parse(localStorage["motograna:turnoAtual"]).gps.m, metaSemanal, s.ultimaSync, s.ativo, MovixRegistro.syncPausadaPorVersaoAntiga()]; });
    await mudar(30); await a.close(); await voltar(f0); a = await ap.abrir(); igual(N + ": ao estado de antes da migração: turno, meta e sincronização continuam os últimos", await le(), [30, 130, 30, true, false]);
    await mudar(5); const f1 = await tirar(); await mudar(40); await a.close(); await voltar(f1); a = await ap.abrir(); igual(N + ": a um ponto 120 gravações atrás", await le(), [40, 140, 40, true, false]);
    await a.close(); const v = await ap.vazia(); await v.evaluate(() => { localStorage["motograna:metaSemanal"] = "105"; }); await v.close(); a = await ap.abrir(); igual(N + ": já um valor escrito pela versão antiga (mesmo repetido) é aceito", (await le())[1], 105);
    await ap.fim();
  }],
  ["9d aba fecha entre duas gravações de configuração", async (N) => {
    const ap = await aparelho({ seed: { ...BASE, "movix:sync": JSON.stringify({ ativo: true, usuario: "u1", ultimoPull: {}, snapshot: {}, ultimaSync: null, migracao: null }) } }); let a = await ap.abrir(); await quieta(a);
    // a 1ª entra numa transação; a 2ª é escrita enquanto ela corre e a aba fecha antes de a 2ª chegar ao banco
    await a.evaluate(async () => { const t = IDBDatabase.prototype.transaction; let n = 0; IDBDatabase.prototype.transaction = function (l, m, o) { if (m === "readwrite" && ++n > 1) throw new Error("fechando"); return t.call(this, l, m, o); };
      const por = (x) => { estadoSync.ultimaSync = x; salvarEstadoSync(); gravarPreferencia("motograna:metaSemanal", String(x)); }; por(1); while (!n) await Promise.resolve(); por(2); await new Promise((r) => setTimeout(r, 300)); });
    const b = await banco(a); await a.close(); a = await ap.abrir(); igual(N + ": vale a última, não a que chegou ao banco", [JSON.parse(b.preferencias.find((p) => p.chave === "movix:sync").texto).ultimaSync, await a.evaluate(() => [JSON.parse(localStorage["movix:sync"]).ultimaSync, estadoSync.ativo, metaSemanal])], [1, [2, true, 2]]); await ap.fim();
  }],
  ["9c o localStorage volta a antes de uma restauração", async (N) => {
    const ap = await aparelho({ disco: true }), voltar = async (f) => { const v = await ap.vazia(); await v.evaluate((x) => { localStorage.clear(); Object.entries(x).forEach(([k, y]) => localStorage.setItem(k, y)); }, f); await v.close(); }, tirar = async () => { const v = await ap.vazia(), f = await v.evaluate(() => ({ ...localStorage })); await v.close(); return f; }; let a = await ap.abrir();
    const id = await a.evaluate(async () => (await MovixBackup.listar())[0].id); await usuario(a, editar("m1", 999)); await usuario(a, criar("nova", 1)); const f2 = await tirar(), nav = a.waitForNavigation({ timeout: 30000 }); await a.evaluate((i) => MovixBackup.restaurar(i, {}), id); await nav; await ap.pronta(a); const certo = [await tela(a, "m1"), await tela(a, "nova")]; await a.close();
    await voltar(f2); a = await ap.abrir(); igual(N + ": a restauração não é desfeita", [certo, await tela(a, "m1"), await tela(a, "nova"), await espelho(a, "nova")], [[1, null], 1, null, null]); await usuario(a, editar("m1", 3)); await a.close(); a = await ap.abrir(); igual(N + ": e o uso segue normal", await tela(a, "m1"), 3); await ap.fim();
  }],
  ["10a versão antiga aberta ANTES", async (N) => {
    const ap = await aparelho(), v = await ap.abrir("velho"), n = await ap.ir(); await n.waitForSelector("#movixEspera", { timeout: 8000 }); await pausa(1500);
    igual(N + ": a nova espera sem abrir o app nem criar o registro", await n.evaluate(async () => [typeof movimentacoes, (await indexedDB.databases()).some((d) => d.name === "movix-registro"), Object.keys(localStorage).filter((k) => /pendente|marca/.test(k)).length]), ["undefined", false, 0]);
    ver(N + ": o aviso diz o que fazer", /versão antiga/.test(await n.textContent("#movixEspera")), await n.textContent("#movixEspera")); await v.evaluate(() => { movimentacoes.push({ id: "velha", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 8, data: "2026-11-02" }); salvarDados(); }); await v.close(); await ap.pronta(n);
    igual(N + ": fechada a antiga, a nova abre sozinha com o que ela gravou", [await tela(n, "velha"), await tela(n, "m1"), await n.locator("#movixEspera").count()], [8, 1, 0]); await ap.fim();
  }],
  ["10b versão antiga aberta DURANTE", async (N) => {
    const ap = await aparelho(), a = await ap.abrir(), v = await ap.ir("velho"), foi = () => v.evaluate(() => typeof movimentacoes); await pausa(1200); igual(N + ": a antiga não abre com a nova aberta", await foi(), "undefined");
    let g = a, abriu = 0; for (let i = 0; i < 8; i++) { const novaAba = await ap.abrir(); if (i % 2) { const s = await ap.ctx.newCDPSession(g); s.send("Page.crash").catch(() => {}); await pausa(200); } g.close({ runBeforeUnload: false }).catch(() => {}); await pausa(250); if ((await foi()) !== "undefined") abriu++; igual(N + ": troca " + (i + 1) + (i % 2 ? " (a guardiã caiu)" : " (a guardiã fechou)") + ": a nova continua gravando", (await usuario(novaAba, criar("t" + i))).r, ""); g = novaAba; }
    igual(N + ": em 8 trocas de guardiã a antiga nunca abriu", abriu, 0);
    const cdp = await ap.ctx.newCDPSession(g); await cdp.send("Page.setWebLifecycleState", { state: "frozen" }); await pausa(800); igual(N + ": com a nova suspensa, a antiga continua fora", await foi(), "undefined"); await cdp.send("Page.setWebLifecycleState", { state: "active" }); igual(N + ": retomada, a nova grava", (await usuario(g, criar("volta"))).r, "");
    await g.close(); await v.waitForFunction(() => typeof movimentacoes !== "undefined" && MovixBackup.estado().inicialConcluido, null, { timeout: 15000 }); igual(N + ": fechadas todas as novas, a antiga abre com tudo", await v.evaluate(() => movimentacoes.length), 12); await ap.fim();
  }],
  ["10c versão antiga usada DEPOIS", async (N) => {
    const ap = await aparelho(); let a = await ap.abrir(); await usuario(a, editar("m1", 10)); await usuario(a, criar("n1", 5)); await usuario(a, excluir("m3")); await a.close();
    const v = await ap.abrir("velho"); igual(N + ": a antiga lê os dados da nova", await v.evaluate(() => [movimentacoes.length, movimentacoes.find((m) => m.id === "m1").valor]), [3, 10]);
    await v.evaluate(() => { movimentacoes.find((m) => m.id === "m1").valor = 3; movimentacoes.find((m) => m.id === "m2").valor = 4; movimentacoes.push({ id: "v9", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 9, data: "2026-11-02" }); salvarDados(); localStorage.setItem("motograna:metaSemanal", "123"); }); await v.close();
    a = await ap.abrir(); igual(N + ": edições (maior ou menor), criação e meta feitas na antiga entram; exclusão feita na nova continua valendo", [await tela(a, "m1"), await tela(a, "m2"), await tela(a, "v9"), await tela(a, "n1"), await tela(a, "m3"), await a.evaluate(() => metaSemanal)], [3, 4, 9, 5, null, 123]);
    await a.close(); const w = await ap.abrir("velho"); await w.evaluate(() => { movimentacoes = movimentacoes.filter((m) => m.id !== "v9"); salvarDados(); }); await w.close(); a = await ap.abrir(); console.log("      LIMITAÇÃO documentada: registro excluído na versão antiga volta ao abrir a nova: " + JSON.stringify(await tela(a, "v9")));
    igual(N + ": LIMITAÇÃO conhecida: exclusão feita na antiga não é aceita (na dúvida, não apaga)", await tela(a, "v9"), 9); await ap.fim();
  }],
  ["10d versão antiga que escapou da barreira", async (N) => {
    const ap = await aparelho({ nuvem: true }), [a, b] = await ap.duas(), v = await ap.ir("velho"); await pausa(500);
    await b.evaluate(() => navigator.locks.request("movix-dados", { steal: true }, () => {})); await v.waitForFunction(() => typeof sincronizando !== "undefined", null, { timeout: 15000 });      // força a situação: a antiga recebe a trava
    await pausa(2500); const de = await v.evaluate(() => MovixBackup.syncAutorizada()); igual(N + ": a trava é tomada de volta e a antiga perde o direito de sincronizar", JSON.stringify(de).includes("true"), false);
    ver(N + ": as novas avisam para fechá-la", (await a.locator("#movixVersaoAntiga").count()) + (await b.locator("#movixVersaoAntiga").count()) > 0, "sem aviso");
    await v.evaluate(() => { movimentacoes = [{ id: "z", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }]; salvarDados(); }); await quieta(a); igual(N + ": lista inteira coberta pela antiga: nada some do registro nem da tela", [await tela(a, "m1"), await tela(b, "m2"), noBanco(await banco(a), "m3")], [1, 1, 1]); igual(N + ": e a nova segue gravando", (await usuario(a, editar("m1", 6))).r, "");
    await v.close(); await a.close(); await b.close(); const c = await ap.abrir(); igual(N + ": ao reabrir, tudo lá", [await tela(c, "m1"), await tela(c, "m2"), await tela(c, "m3")], [6, 1, 1]); await ap.fim();
  }],
  ["10f sem SharedWorker (como no WebView do Android)", async (N) => {
    const ap = await aparelho(), sem = (p) => p.addInitScript(() => { delete window.SharedWorker; }), a = await ap.abrir("novo", sem), v = await ap.ir("velho"); await pausa(800); igual(N + ": a janela nova é a guardiã e a antiga não abre", [await a.evaluate(async () => [typeof SharedWorker, (await navigator.locks.query()).held.filter((l) => l.name === "movix-dados").map((l) => l.mode)]), await v.evaluate(() => typeof movimentacoes)], [["undefined", ["exclusive"]], "undefined"]);
    const b = await ap.abrir("novo", sem); await a.close(); await b.waitForFunction(async () => (await navigator.locks.query()).held.some((l) => l.name === "movix-dados" && l.mode === "exclusive"), null, { timeout: 8000 }); igual(N + ": a guardiã fecha e a outra assume e grava", (await usuario(b, editar("m1", 4))).r, "");
    await pausa(1500); const abriu = await v.evaluate(() => typeof movimentacoes !== "undefined"); console.log("      sem SharedWorker, a antiga que já estava na fila " + (abriu ? "ABRIU na troca (limitação documentada)" : "não abriu"));
    if (abriu) { await v.evaluate(() => { movimentacoes = []; salvarDados(); }); igual(N + ": mesmo se a antiga abrir na troca: não sincroniza e não apaga nada", [await v.evaluate(() => Boolean(MovixBackup.syncAutorizada().ok ?? MovixBackup.syncAutorizada())), (await quieta(b), await tela(b, "m1")), noBanco(await banco(b), "m2")], [false, 4, 1]); } await v.close(); await b.close(); const c = await ap.abrir(); igual(N + ": ao reabrir, tudo lá", [await tela(c, "m1"), await tela(c, "m2"), await tela(c, "m3")], [4, 1, 1]); await ap.fim();
  }],
  ["10h site com uma aba por vez (PR 8): duas abas dele e a nova ao lado", async (N) => {
    const ap = await aparelho({ nuvem: true }), app = (p) => p.evaluate(() => typeof movimentacoes !== "undefined"), v1 = await ap.abrir("velho"), v2 = await ap.ir("velho"); await v2.waitForSelector("#movixOutraAba button", { timeout: 8000 });
    const n = await ap.ir(); await n.waitForSelector("#movixEspera", { timeout: 8000 }); await v1.evaluate(() => { movimentacoes.push({ id: "p8", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 8, data: "2026-11-02" }); salvarDados(); }); await pausa(1200);
    igual(N + ": a nova espera; só a dona do PR 8 executa", [await app(v1), await app(v2), await app(n)], [true, false, false]);
    // a troca de vez recarrega as duas antigas: nesse intervalo a nova pode entrar, mas nunca junto com uma antiga
    let lado = 0; const vigia = (async () => { for (let i = 0; i < 60; i++) { const l = await Promise.all([v1, v2, n].map((p) => app(p).catch(() => false))); if (l[2] && (l[0] || l[1])) lado++; await pausa(100); } })(); await v2.click("#movixOutraAba button"); await vigia;
    igual(N + ": trocar de aba no PR 8 nunca deixa a nova e uma antiga abertas juntas", lado, 0); await v1.close(); await v2.close(); await ap.pronta(n); const m = await ap.abrir();
    igual(N + ": fechadas as antigas, duas abas novas abrem juntas, sem o bloqueio e com tudo", [await tela(n, "p8"), await tela(m, "p8"), await tela(n, "m1"), await n.locator("#movixOutraAba, #movixEspera").count(), await m.locator("#movixOutraAba, #movixEspera").count()], [8, 8, 1, 0, 0]);
    await juntas([n, criar("ja", 1)], [m, criar("jb", 2)]); await mesmoEmTudo(N + ": as duas gravam no mesmo instante e nada se perde", [n, m], { ja: 1, jb: 2, p8: 8, m1: 1, m2: 1, m3: 1 });
    const v3 = await ap.ir("velho"); await pausa(2500); igual(N + ": aba do PR 8 aberta depois não executa", await app(v3), false); igual(N + ": e a nova segue gravando", (await usuario(n, editar("m1", 4))).r, ""); await ap.fim();
  }],
  ["10g sem IndexedDB", async (N) => {
    const ap = await aparelho(), p = await ap.ir("novo", (x) => x.addInitScript(() => { Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true }); })); await p.waitForSelector("#movixFalhaCarregamento", { timeout: 10000 }); igual(N + ": o app não abre pela metade, avisa e não mexe nos dados", [await p.evaluate(() => typeof movimentacoes), await p.evaluate(() => JSON.parse(localStorage["motograna:movimentacoes"]).length)], ["undefined", 3]); await p.close(); const c = await ap.abrir(); igual(N + ": com IndexedDB, abre normalmente", await tela(c, "m1"), 1); await ap.fim();
  }],
  ["10e versão futura exige atualização", async (N) => {
    const ap = await aparelho(), a = await ap.abrir(); await usuario(a, editar("m1", 5)); const antes = await a.evaluate(() => localStorage["motograna:movimentacoes"]);
    await a.evaluate(() => new Promise((ok) => { const r = indexedDB.open("movix-registro"); r.onsuccess = () => { const d = r.result, tx = d.transaction("meta", "readwrite"), s = tx.objectStore("meta"); s.get("controle").onsuccess = (e) => s.put({ ...e.target.result, minimo: 99, formato: 99 }); tx.oncomplete = () => { d.close(); ok(); }; }; }));
    const r = await usuario(a, editar("m1", 8)); ver(N + ": a aba desatualizada não grava e pede para atualizar", /desatualizada/.test(r.r) && (await a.locator("#movixBloqueio").count()) === 1, r); igual(N + ": nada mudou", [await tela(a, "m1"), await a.evaluate(() => localStorage["motograna:movimentacoes"]) === antes, noBanco(await banco(a), "m1")], [5, true, 5]);
    await a.evaluate(() => { movimentacoes.push({ id: "k" }); salvarDados(); }); igual(N + ": nem pelo caminho interno do app", await a.evaluate(() => localStorage["motograna:movimentacoes"]) === antes, true); await a.close(); const c = await ap.ir(); await pausa(2500); igual(N + ": e não abre de novo com essa versão", await c.evaluate(() => typeof movimentacoes), "undefined"); await ap.fim();
  }],
  ["11 sincronização com operações pendentes", async (N) => {
    const ap = await aparelho({ disco: true, nuvem: true }); let [a, b] = await ap.duas(); const linhas = (id) => ap.s.linhas("movimentacoes", "u1").filter((x) => x.id === id), nuvem = (id) => { const l = linhas(id); return l.length !== 1 ? l.length + " linhas" : l[0].deleted_at ? "EXCLUIDO" : l[0].valor; };
    const calma = (p) => p.waitForFunction(() => !sincronizando && !timerSync && contarPendencias() === 0, null, { timeout: 25000 }); await calma(a); await calma(b); ap.rede = false;
    await usuario(a, editar("m1", 11)); await usuario(b, excluir("m2")); await juntas([a, criar("s1", 1)], [b, criar("s2", 2)]); await quieta(a); await ap.matar(); ap.rede = true;      // sem rede, e o navegador morre
    Object.assign(linhas("m3")[0], { valor: 33, updated_at: ap.s.ts() }); a = await ap.abrir(); b = await ap.abrir(); for (const p of [a, b, a]) { await p.evaluate(() => sincronizar()); await calma(p); await quieta(p); }
    igual(N + ": tudo sobe uma vez só; a mudança do outro aparelho desce", [nuvem("m1"), nuvem("m2"), nuvem("s1"), nuvem("s2"), nuvem("m3"), await tela(b, "m3"), await tela(a, "m2")], [11, "EXCLUIDO", 1, 2, 33, 33, null]);
    // edição local ainda não enviada x mudança na nuvem: a local não é substituída
    ap.rede = false; await usuario(a, editar("s1", 50)); Object.assign(linhas("s1")[0], { valor: 60, updated_at: ap.s.ts() }); ap.rede = true; for (const p of [b, a, b]) { await p.evaluate(() => sincronizar()); await calma(p); await quieta(p); } igual(N + ": edição local pendente não é coberta pela nuvem", [await tela(a, "s1"), await tela(b, "s1"), nuvem("s1")], [50, 50, 50]);
    // o navegador morre logo depois de sincronizar; na volta, a nuvem já tem um valor mais novo: não pode ser coberta pelo antigo
    await usuario(a, editar("m1", 70)); await a.evaluate(() => sincronizar()); await calma(a); await ap.matar(); Object.assign(linhas("m1")[0], { valor: 71, updated_at: ap.s.ts() }); a = await ap.abrir(); await a.evaluate(() => sincronizar()); await calma(a); igual(N + ": depois da queda, valor antigo não cobre o mais novo da nuvem", [nuvem("m1"), await tela(a, "m1")], [71, 71]);
    igual(N + ": sem duplicar", [...new Set(ap.s.linhas("movimentacoes", "u1").map((x) => x.id))].length, ap.s.linhas("movimentacoes", "u1").length); await ap.fim();
  }],
  ["11b sincronização feita pela versão antiga", async (N) => {
    const ap = await aparelho({ nuvem: true }), calma = (p) => p.waitForFunction(() => !sincronizando && contarPendencias() === 0, null, { timeout: 25000 }); let a = await ap.abrir(); await calma(a); await usuario(a, excluir("m2")); await a.evaluate(() => sincronizar()); await calma(a); await a.close();
    const v = await ap.abrir("velho"); await v.evaluate(() => { movimentacoes.push({ id: "vs", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 8, data: "2026-11-02" }); salvarDados(); return sincronizar(); }); await pausa(1500); await v.close(); a = await ap.abrir();
    igual(N + ": a nova pausa a sincronização, avisa e mantém os dados", await a.evaluate(() => [estadoSync.ativo, MovixRegistro.syncPausadaPorVersaoAntiga(), movimentacoes.find((m) => m.id === "vs").valor, movimentacoes.some((m) => m.id === "m2")]), [false, true, 8, false]);
    await a.evaluate(() => { window.confirm = () => true; return ativarSincronizacao(); }); await pausa(500); await a.evaluate(() => sincronizar()); await calma(a); const l = ap.s.linhas("movimentacoes", "u1"); igual(N + ": ativada de novo, nada se perde nem duplica", [l.filter((x) => !x.deleted_at).map((x) => x.id).sort(), l.length], [["m1", "m3", "vs"], 4]); await ap.fim();
  }],
  ["12a backup e restauração", async (N) => {
    const ap = await aparelho({ disco: true }); let a = await ap.abrir(); await usuario(a, editar("m1", 5)); const id = await a.evaluate(async () => { const r = await MovixBackup.criar("manual"); const l = await MovixBackup.listar(); return (r && r.id) || l[0].id; }), foto = await a.evaluate(async (i) => { const p = await MovixBackup.planejarRestauracao(i, {}); return Boolean(p); }, id);
    await usuario(a, editar("m1", 99)); await usuario(a, criar("nova", 1)); await usuario(a, excluir("m2")); const nav = a.waitForNavigation({ timeout: 30000 }), r = await a.evaluate((i) => MovixBackup.restaurar(i, {}), id); await nav.catch(() => {}); await ap.pronta(a); ver(N + ": concluída", foto && r.ok, r);
    await mesmoEmTudo(N + ": tela, espelho e registro voltam à cópia", [a], { m1: 5, m2: 1, nova: null }); igual(N + ": grava depois de restaurar", (await usuario(a, editar("m2", 7))).r, ""); await ap.matar(); a = await ap.abrir(); igual(N + ": navegador morto depois: o restaurado permanece", [await tela(a, "m1"), await tela(a, "m2"), await tela(a, "nova")], [5, 7, null]);
    // interrompida no meio da aplicação
    const outra = await a.evaluate(async () => (await MovixBackup.listar())[0].id); await usuario(a, editar("m1", 500)); const p = a; p.evaluate((i) => { const pr = MovixRegistro.substituir; MovixRegistro.substituir = () => { console.log("PAROU"); const t = Date.now() + 5000; while (Date.now() < t); return pr(); }; MovixBackup.restaurar(i, {}); }, outra).catch(() => {});
    const parou = await Promise.race([new Promise((ok) => p.on("console", (m) => m.text() === "PAROU" && ok(true))), pausa(12000).then(() => false)]); await ap.matar(); a = await ap.ir(); await a.waitForFunction(() => typeof movimentacoes !== "undefined", null, { timeout: 20000 });
    igual(N + ": morta antes da confirmação: vale o estado de antes, inteiro", [parou, await tela(a, "m1"), await tela(a, "m2")], [true, 500, 7]); await ap.fim();
  }],
  ["12b dados antigos", async (N) => {
    const D = "2026-11-02", seed = { "motograna:movimentacoes": [M("p1", 1), { ...M("p2", 2), _v: { d: "abc.3", c: { abc: 3 } } }, { ...M("p3", 3), _v: 7 }, { ...M("dup", 4) }, { ...M("dup", 5) }], "motograna:veiculos": [VEIC], "motograna:combustivel": [{ id: "c0", data: D, veiculoId: "v1", kmInicial: 0, kmFinal: 10, consumo: 20, preco: 6, distancia: 10, litros: 1, custo: 6 }], "movix:excluido:movimentacoes:foi": { em: 1700000000000 }, "motograna:metaSemanal": "500", "motograna:perfil": { profissao: "outro", modulos: {} } };
    const ap = await aparelho({ seed }), a = await ap.abrir(), r = await a.evaluate(async () => { const c = await MovixRegistro.copiaInicial(); return [movimentacoes.map((m) => m.valor), extras.combustivel.length, metaSemanal, perfilProfissional.profissao, c.integra, Object.keys(c.chaves).length, movimentacoes.some((m) => "_v" in m)]; });
    igual(N + ": sem versão, com versão, versão estragada, id repetido, exclusão e preferências", r, [[1, 2, 3, 4, 5], 1, 500, "outro", true, 6, false]); igual(N + ": a cópia inicial é idêntica ao que havia", await a.evaluate(async (s) => { const c = (await MovixRegistro.copiaInicial()).chaves; return Object.entries(s).every(([k, v]) => c[k] === (typeof v === "string" ? v : JSON.stringify(v))); }, seed), true);
    const t = await a.evaluate(async () => { let d = ""; mostrarAvisoBackup = (x) => { d = x; }; importarBackup(new File([JSON.stringify([{ id: "fmt", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 5, data: "2026-11-02" }])], "a.json")); while (!d) await new Promise((r) => setTimeout(r, 5)); return d; }); ver(N + ": arquivo de backup no formato antigo (só lista) importa", t.startsWith("1 movimentações importadas"), t); await ap.fim();
  }],
  ["13 contador sob concorrência intensa", async (N) => {
    const ap = await aparelho(), abas = [await ap.abrir(), await ap.abrir(), await ap.abrir(), await ap.abrir()], n0 = (await banco(abas[0])).meta.find((x) => x.chave === "controle").seq, T = Date.now() + 200;
    const l = await Promise.all(abas.map((p, k) => p.evaluate(async ([t, x]) => { while (Date.now() < t); const s = [], ms = []; for (let i = 0; i < 100; i++) { const t0 = performance.now(), r = await MovixRegistro.gravar([{ nome: "movimentacoes", id: "k" + x + "_" + i, c: {}, s: [{ d: "", v: JSON.stringify({ id: "k" + x + "_" + i, descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }) }] }], []); s.push(r.seq); ms.push(performance.now() - t0); } return { s, ms }; }, [T, k]))), s = l.flatMap((x) => x.s).sort((x, y) => x - y), ms = l.flatMap((x) => x.ms).sort((x, y) => x - y);
    igual(N + ": 400 operações de 4 abas: números seguidos, sem repetir nem pular", [new Set(s).size, s[0], s.at(-1)], [400, n0 + 1, n0 + 400]); ver(N + ": em cada aba os números só crescem", l.every((x) => x.s.every((v, i) => !i || v > x.s[i - 1])), "fora de ordem"); console.log("      tempo por gravação com 4 abas disputando: mediana " + ms[200].toFixed(1) + " ms, 95% até " + ms[380].toFixed(1) + " ms");
    const q = []; for (const p of abas) { await quieta(p); q.push(await p.evaluate(() => movimentacoes.length)); } igual(N + ": as 4 abas têm tudo", q, [403, 403, 403, 403]); await ap.fim();
  }],
  ["14 repetição e entrega atrasada", async (N) => {
    const ap = await aparelho(); let a = await ap.abrir(); const caixas = await a.evaluate(async () => { const l = [], set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("movix:pendente:")) l.push([k + "velha", v]); return set.call(this, k, v); }; const f = (g) => gravarOuDesfazer(() => { g(); salvarDados(); }); await f(() => { movimentacoes.find((m) => m.id === "m1").valor = 10; }); await f(() => { movimentacoes = movimentacoes.filter((m) => m.id !== "m2"); }); await f(() => { movimentacoes.find((m) => m.id === "m1").valor = 20; }); Storage.prototype.setItem = set; return l; });
    const antes = await a.evaluate(() => localStorage["motograna:movimentacoes"]); await a.close(); let ok = caixas.length >= 3;
    for (let i = 0; i < 2; i++) { const v = await ap.vazia(); await v.evaluate((l) => l.reverse().forEach(([k, t], i) => { localStorage.setItem(k + i, t); localStorage.setItem(k + i + "x", t); }), caixas); await v.close(); a = await ap.abrir(); if ((await tela(a, "m1")) !== 20 || (await tela(a, "m2")) !== null || (await a.evaluate(() => localStorage["motograna:movimentacoes"])) !== antes || (await a.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("movix:pendente:")).length))) ok = false; await a.close(); }
    ver(N + ": operações já confirmadas entregues de novo, fora de ordem e em dobro não mudam nada", ok, { n: caixas.length }); const b = await ap.abrir(); await b.evaluate(([k, v]) => { for (let i = 0; i < 3; i++) window.dispatchEvent(new StorageEvent("storage", { key: k, newValue: v, storageArea: localStorage })); }, ["motograna:movimentacoes", JSON.stringify([M("m1", 1), M("m2", 1), M("m3", 1)])]); await quieta(b); igual(N + ": aviso atrasado com a lista antiga não desfaz nada", [await tela(b, "m1"), noBanco(await banco(b), "m1")], [20, 20]);
    // toque duplo no botão de salvar
    const d = await b.evaluate(async () => { const n = movimentacoes.length, f = () => gravarOuDesfazer(() => { movimentacoes.push({ id: gerarId(), descricao: "x", tipo: "ganho", categoria: "Outros", valor: 1, data: "2026-11-02" }); salvarDados(); }), r = await Promise.all([f(), f()]); return [r[0], Boolean(r[1]), movimentacoes.length - n]; }); igual(N + ": toque duplo registra uma vez", d, ["", true, 1]); await ap.fim();
  }]
];
(async () => {
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname), [, v, ...resto] = u.split("/"), raiz = PASTAS[v]; if (!raiz) { r.writeHead(200, { "content-type": "text/html" }); return r.end("<title>vazio</title>"); } const f = path.join(raiz, resto.join("/")); if (!f.startsWith(raiz)) { r.writeHead(403); return r.end(); } fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(f)] || "text/plain" }); r.end(e ? "" : d); }); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); base = "http://localhost:" + srv.address().port; navegador = await chromium.launch({ args: ARGS }); console.log("Chromium " + navegador.version());
  const fila = CASOS.filter((x) => x[0].includes(FILTRO)); await Promise.all([1, 2, 3].map(async () => { for (let x; (x = fila.shift());) try { await Promise.race([x[1](x[0]), pausa(110000).then(() => { throw new Error("tempo esgotado"); })]); } catch (e) { ver(x[0] + ": cenário interrompido", false, String(e).slice(0, 400)); } }));
  await navegador.close(); srv.close(); fs.rmSync(TMP, { recursive: true, force: true }); const ok = resultados.filter(Boolean).length; console.log("\n" + ok + "/" + resultados.length + " aprovados"); process.exit(ok === resultados.length ? 0 : 1);
})();
