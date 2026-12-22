/* Integridade dos dados: C2 (app fechado no meio da sincronização) e C1 (duas abas ao mesmo tempo).
   Usa o app REAL com Supabase SIMULADO: não comprova o comportamento em produção.
   MOVIX_RAIZ=/caminho roda os mesmos casos contra outra versão. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { SupabaseFake } = require("./_supabase_fake");
const { criarApp, appLogado, mov, espera } = require("./_app");

process.on("uncaughtException", (e) => { if (!/window|document|undefined|null/.test(String(e && e.message))) throw e; });   // janelas "mortas" pelos testes
const ehRest = (r) => Boolean(r.tabela) && r.tabela !== "migracoes";
const nunca = () => new Promise(() => {});
const nuvem = (s, id, t = "movimentacoes") => s.linhas(t, "u1").find((l) => l.id === id);
const editarNaNuvem = (s, id, campos) => Object.assign(nuvem(s, id), campos, { updated_at: s.ts() });
const local = (a, id) => a.json("movimentacoes.find((m) => m.id === '" + id + "') || null");
const gravado = (a, id) => a.lsJson("motograna:movimentacoes").find((m) => m.id === id) || null;
const adicionar = (a, m) => a.ev("movimentacoes.push(" + JSON.stringify(m) + "); salvarDados()");
const editar = (a, id, valor) => a.ev("movimentacoes.find((m) => m.id === '" + id + "').valor = " + valor + "; salvarDados()");
const excluir = (a, id) => a.ev("movimentacoes = movimentacoes.filter((m) => m.id !== '" + id + "'); salvarDados()");
const semRepetidos = (lista) => assert.equal(new Set(lista.map((x) => x.id)).size, lista.length, "registro duplicado");
const estado = (a) => a.lsJson("movix:sync");

/* o app "morre": nada mais roda nele; o que sobra é só o que já estava gravado no aparelho */
function copiarAparelho(a) {
  const seed = {};
  for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); seed[k] = a.ls(k); }
  return seed;
}
async function reabrir(servidor, seed) {
  const { "movix:sessao": se, "movix:sync": sy, ...resto } = seed;
  return criarApp({ servidor, seed: resto, sessao: JSON.parse(se), sync: JSON.parse(sy) });
}
function matar(a) { a.w.fetch = nunca; a.ev("sincronizando = true; estadoSync = null"); a.fechar(); }

/* Fecha o app na k-ésima requisição do ciclo. processada: o servidor chegou a gravar/responder, mas a resposta não voltou. */
async function fecharNaRequisicao(app, servidor, k, processada) {
  let n = 0, copia = null;
  const alvo = await new Promise((fim) => {
    app.w.fetch = async (u, o) => {
      if (copia) return nunca();
      if (/\/rest\/v1\//.test(u) && ++n === k) {
        copia = copiarAparelho(app);
        if (processada) await servidor.fetch(u, { ...o, signal: undefined });
        fim((o.method || "GET") + " " + u.split("/rest/v1/")[1].split("?")[0]);
        return nunca();
      }
      return servidor.fetch(u, o);
    };
    app.ev("sincronizar()").then(() => fim(null));
  });
  matar(app);
  return { alvo, copia };
}

/* Aparelho A já sincronizado, com mudanças próprias pendentes, e novidades de outro aparelho esperando na nuvem. */
async function prepararC2(comHistorico) {
  const s = new SupabaseFake();
  const a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2), mov(3), mov(4)] } });
  if (comHistorico) await a.sincronizarAgora(); else a.ev("cancelarCiclo('teste')");
  await a.ocioso();
  if (!comHistorico) { Object.values(s.tabelas).forEach((t) => { t.length = 0; }); }
  if (comHistorico) editarNaNuvem(s, "m00003", { valor: 300 });
  s.semear("movimentacoes", "u1", [{ ...mov(50), valor: 500 }, { ...mov(51), valor: 510 }]);
  if (comHistorico) { a.ev("clearTimeout(timerSync)"); editar(a, "m00001", 111); excluir(a, "m00002"); }
  adicionar(a, { ...mov(9), valor: 99 });
  a.ev("clearTimeout(timerSync); refazer = false");
  return { s, a };
}

for (const comHistorico of [true, false]) {
  test("C2: fechar em CADA requisição do ciclo (" + (comHistorico ? "aparelho já sincronizado" : "primeira sincronização") + "), outro aparelho muda e exclui, reabrir", async () => {
    let casos = 0; const alvos = new Set();
    await Promise.all([true, false].map(async (processada) => {
      for (let k = 1; k <= 60; k++) {
        const { s, a } = await prepararC2(comHistorico);
        const { alvo, copia } = await fecharNaRequisicao(a, s, k, processada);
        if (!alvo) break;
        casos++; alvos.add(alvo);
        const caso = "requisição " + k + " (" + alvo + (processada ? ", processada" : ", não enviada") + ")";
        // enquanto o app está fechado, o outro aparelho edita e exclui, inclusive o que A acabou de enviar
        editarNaNuvem(s, "m00050", { valor: 501 }); editarNaNuvem(s, "m00051", { deleted_at: "2026-11-20T10:00:00Z" });
        if (comHistorico) editarNaNuvem(s, "m00003", { valor: 301 });
        const novoChegou = Boolean(nuvem(s, "m00009"));
        if (novoChegou) editarNaNuvem(s, "m00009", { valor: 990 });
        const b = await reabrir(s, copia);
        await b.ocioso(); await b.sincronizarAgora(); await b.sincronizarAgora();
        assert.equal(nuvem(s, "m00050").valor, 501, caso + ": edição do outro aparelho foi desfeita");
        assert.ok(nuvem(s, "m00051").deleted_at, caso + ": registro excluído voltou à nuvem");
        assert.equal(local(b, "m00051"), null, caso + ": registro excluído reapareceu no aparelho");
        assert.equal(local(b, "m00050").valor, 501, caso);
        assert.equal(nuvem(s, "m00009").valor, novoChegou ? 990 : 99, caso + ": envio repetido desfez a edição do outro aparelho");
        assert.equal(local(b, "m00009").valor, novoChegou ? 990 : 99, caso);
        if (comHistorico) {
          assert.equal(nuvem(s, "m00003").valor, 301, caso); assert.equal(local(b, "m00003").valor, 301, caso);
          assert.equal(nuvem(s, "m00001").valor, 111, caso + ": edição local perdida"); assert.equal(local(b, "m00001").valor, 111, caso);
          assert.ok(nuvem(s, "m00002").deleted_at, caso + ": exclusão local perdida"); assert.equal(local(b, "m00002"), null, caso + ": exclusão local desfeita");
        }
        semRepetidos(s.linhas("movimentacoes", "u1")); semRepetidos(b.json("movimentacoes"));
        assert.equal(b.json("contarPendencias()"), 0, caso + ": sobrou pendência");
        b.fechar();
      }
    }));
    // todas as etapas do ciclo: conferência, envio, exclusão e recebimento de cada tabela
    const etapas = ["POST movimentacoes", ...(comHistorico ? ["PATCH movimentacoes"] : []), ...["veiculos", "abastecimentos", "manutencoes", "turnos", "movimentacoes", "objetivos", "configuracoes"].map((x) => "GET " + x)];
    etapas.forEach((e) => assert.ok(alvos.has(e), "etapa não testada: " + e)); assert.ok(casos >= etapas.length * 2, "casos: " + casos);
  });
}

test("C2: envio gravado sem resposta + outro aparelho EDITA ou EXCLUI o mesmo registro => vale o outro aparelho", async () => {
  for (const exclui of [false, true]) {
    const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1)] } });
    await a.ocioso(); editar(a, "m00001", 111); a.ev("clearTimeout(timerSync)");
    let k = 0; const f = s.fetch; let n = 0;
    a.w.fetch = async (u, o) => { n++; if (o.method === "POST" && !k) k = n; return f(u, o); };
    await a.ev("sincronizar()"); assert.ok(k > 0);
    editar(a, "m00001", 112); a.ev("clearTimeout(timerSync)");
    const { alvo, copia } = await fecharNaRequisicao(a, s, k, true);
    assert.equal(alvo, "POST movimentacoes"); assert.equal(nuvem(s, "m00001").valor, 112);
    editarNaNuvem(s, "m00001", exclui ? { deleted_at: "2026-11-21T10:00:00Z" } : { valor: 200 });
    const b = await reabrir(s, copia); await b.ocioso(); await b.sincronizarAgora();
    if (exclui) { assert.ok(nuvem(s, "m00001").deleted_at, "excluído reapareceu"); assert.equal(local(b, "m00001"), null); }
    else { assert.equal(nuvem(s, "m00001").valor, 200, "edição do outro aparelho desfeita"); assert.equal(local(b, "m00001").valor, 200); }
    b.fechar();
  }
});

test("C2: envio que NÃO chegou + outro aparelho mudou OUTRO campo => a alteração local pendente não é perdida", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1)] } });
  await a.ocioso(); editar(a, "m00001", 111); a.ev("clearTimeout(timerSync)");
  s.falhar = (r) => (r.metodo === "POST" ? "rede" : null); await a.ev("sincronizar()"); a.ev("clearTimeout(timerSync)");
  editarNaNuvem(s, "m00001", { descricao: "do outro" }); s.falhar = null;
  const b = await reabrir(s, copiarAparelho(a)); matar(a); await b.ocioso(); await b.sincronizarAgora();
  assert.equal(nuvem(s, "m00001").valor, 111); assert.equal(local(b, "m00001").valor, 111); b.fechar();
});

test("C2: exclusão gravada sem resposta => continua excluída, sem voltar ao aparelho", async () => {
  for (const processada of [true, false]) {
    const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
    await a.ocioso(); excluir(a, "m00001"); a.ev("clearTimeout(timerSync)");
    let copia = null; const f = s.fetch;
    a.w.fetch = async (u, o) => { if (copia) return nunca(); if (o.method === "PATCH" && /movimentacoes/.test(u)) { copia = copiarAparelho(a); if (processada) await f(u, { ...o, signal: undefined }); return nunca(); } return f(u, o); };
    a.ev("sincronizar()"); for (let i = 0; i < 200 && !copia; i++) await espera(5); await espera(10); matar(a);
    const b = await reabrir(s, copia); await b.ocioso(); await b.sincronizarAgora();
    assert.ok(nuvem(s, "m00001").deleted_at); assert.equal(local(b, "m00001"), null); assert.equal(local(b, "m00002").id, "m00002"); b.fechar();
  }
});

test("C2: morte entre as gravações locais de uma página (dados x estado) => nada é reenviado por engano", async () => {
  // corta o aparelho depois de CADA gravação feita durante o recebimento
  for (let corte = 1; corte <= 40; corte++) {
    const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
    await a.ocioso(); editarNaNuvem(s, "m00001", { valor: 300 }); editarNaNuvem(s, "m00002", { deleted_at: "2026-11-20T10:00:00Z" }); s.semear("movimentacoes", "u1", [mov(50)]);
    let n = 0, copia = null; const P = a.w.Storage.prototype, set = P.setItem;
    P.setItem = function (k, v) { set.call(this, k, v); if (!copia && ++n === corte) copia = copiarAparelho(a); };
    await a.ev("sincronizar()"); if (!copia) { a.fechar(); assert.ok(corte > 3); break; }
    matar(a);
    editarNaNuvem(s, "m00001", { valor: 301 }); editarNaNuvem(s, "m00050", { deleted_at: "2026-11-20T10:00:00Z" });
    const b = await reabrir(s, copia); await b.ocioso(); await b.sincronizarAgora();
    assert.equal(nuvem(s, "m00001").valor, 301, "corte " + corte); assert.equal(local(b, "m00001").valor, 301, "corte " + corte);
    assert.ok(nuvem(s, "m00002").deleted_at, "corte " + corte); assert.equal(local(b, "m00002"), null, "corte " + corte);
    assert.ok(nuvem(s, "m00050").deleted_at, "corte " + corte); assert.equal(local(b, "m00050"), null, "corte " + corte); b.fechar();
  }
});

test("C2: o progresso é gravado a cada página e a cada lote, não só no fim", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": Array.from({ length: 450 }, (_, i) => mov(i)) } });
  s.semear("movimentacoes", "u1", Array.from({ length: 1500 }, (_, i) => mov(5000 + i)));
  const vistos = []; s.depois = (r) => { if (r.tabela === "movimentacoes") return espera(3).then(() => vistos.push([r.metodo, Object.keys((estado(a).snapshot || {}).movimentacoes || {}).length])); };
  await a.ocioso(20000); s.depois = null;
  const envios = vistos.filter((v) => v[0] === "POST").map((v) => v[1]), paginas = vistos.filter((v) => v[0] === "GET").map((v) => v[1]);
  assert.deepEqual(envios, [0, 200, 400]); assert.ok(paginas.includes(450) && paginas.some((n) => n >= 1000), "páginas: " + paginas); a.fechar();
});

test("C2: aparelho sem espaço para gravar => a sincronização para com aviso e nada é excluído da nuvem", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1)] } });
  await a.ocioso(); s.semear("movimentacoes", "u1", [mov(50), mov(51)]);
  const P = a.w.Storage.prototype, set = P.setItem; let cheio = true;
  P.setItem = function (k, v) { if (cheio && k === "motograna:movimentacoes") throw new Error("QuotaExceededError"); return set.call(this, k, v); };
  await a.ev("sincronizar()"); assert.match(a.json("resultadoSync.erro"), /espaço/i);
  const b = await reabrir(s, copiarAparelho(a)); matar(a); cheio = false; await b.ocioso(); await b.sincronizarAgora();
  assert.equal(nuvem(s, "m00050").deleted_at, null); assert.equal(nuvem(s, "m00051").deleted_at, null); assert.equal(b.json("movimentacoes.length"), 3); b.fechar();
});

test("Atualização do app: estado antigo com exclusão pendente e registro recebido sem confirmação => sem perda e sem retorno", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
  await a.ocioso(); const seed = copiarAparelho(a); matar(a);
  Object.keys(seed).filter((k) => /^movix:excluido:/.test(k)).forEach((k) => delete seed[k]);
  const sy = JSON.parse(seed["movix:sync"]);                                    // formato gravado pela versão anterior
  const velho = { ativo: true, usuario: "u1", ultimoPull: sy.ultimoPull, snapshot: sy.snapshot, ultimaSync: sy.ultimaSync, migracao: null };
  s.semear("movimentacoes", "u1", [{ ...mov(50), valor: 501 }]);
  seed["movix:sync"] = JSON.stringify(velho);
  seed["motograna:movimentacoes"] = JSON.stringify([mov(2), { ...mov(50), valor: 500 }, mov(60)]);   // m1 excluído offline; m50 recebido antes de o app fechar; m60 novo
  const b = await reabrir(s, seed); await b.ocioso(); await b.sincronizarAgora();
  assert.ok(nuvem(s, "m00001").deleted_at, "exclusão pendente foi esquecida"); assert.equal(local(b, "m00001"), null);
  assert.equal(nuvem(s, "m00050").valor, 501, "valor antigo voltou à nuvem"); assert.equal(local(b, "m00050").valor, 501); assert.ok(nuvem(s, "m00060")); b.fechar();
});

test("Lista local ausente, ilegível ou com item corrompido (estado antigo ou novo) => NADA é excluído da nuvem; tudo volta", async () => {
  for (const antigo of [true, false]) for (const lista of [null, "{corrompido", JSON.stringify([mov(2), { id: "m00001", valor: "??" }])]) {
    const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
    await a.ocioso(); const seed = copiarAparelho(a); matar(a);
    if (lista === null) delete seed["motograna:movimentacoes"]; else seed["motograna:movimentacoes"] = lista;
    if (antigo) { const sy = JSON.parse(seed["movix:sync"]); delete sy.v; delete sy.enviando; seed["movix:sync"] = JSON.stringify(sy); }
    const b = await reabrir(s, seed); await b.ocioso(); await b.sincronizarAgora(); const caso = antigo + " " + lista;
    for (const id of ["m00001", "m00002"]) { assert.equal(nuvem(s, id).deleted_at, null, caso); assert.ok(local(b, id), caso); }
    assert.equal(s.count("PATCH", "movimentacoes"), 0, caso); b.fechar();
  }
});

test("Restaurar o backup preventivo e reativar => o que não estava no backup NÃO é excluído da nuvem", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
  a.ev("window.confirm = () => true; protegerAntes = async () => true; baixarJson = () => {}"); await a.ocioso();
  a.ev("criarBackupPreventivo()"); adicionar(a, mov(3)); editar(a, "m00001", 111); await a.ocioso(); await a.sincronizarAgora(); assert.ok(nuvem(s, "m00003"));
  await a.ev("restaurarBackupPreventivo()"); assert.equal(a.json("movimentacoes.length"), 2); assert.equal(a.json("estadoSync.ativo"), false);
  await a.ev("ativarSincronizacao()"); await a.ocioso(); await a.sincronizarAgora();
  assert.equal(a.json("podeSincronizar()"), true); assert.equal(nuvem(s, "m00003").deleted_at, null); assert.ok(local(a, "m00003")); assert.equal(s.count("PATCH", "movimentacoes"), 0); a.fechar();
});

test("Dois aparelhos: excluir aqui um registro que o outro aparelho EDITOU sem este ver => a edição é preservada", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
  await a.ocioso(); editarNaNuvem(s, "m00001", { valor: 200 }); excluir(a, "m00001"); excluir(a, "m00002"); a.ev("clearTimeout(timerSync)"); await a.sincronizarAgora();
  assert.equal(nuvem(s, "m00001").deleted_at, null); assert.equal(local(a, "m00001").valor, 200); assert.ok(nuvem(s, "m00002").deleted_at); assert.equal(local(a, "m00002"), null); a.fechar();
});

/* ---------- C1: duas abas ---------- */
const CRU = new JSDOM("", { url: "http://localhost/" }).window.Storage.prototype;   // métodos originais, sem os observadores do app
function gerenteDeTravas() {
  const presas = new Map();
  return { presas, request: async (nome, op, cb) => {
    if (typeof op === "function") { cb = op; op = {}; }
    if (presas.has(nome)) { if (op.ifAvailable) return cb(null); throw new Error("fila não simulada"); }
    presas.set(nome, cb); try { return await cb({ name: nome }); } finally { presas.delete(nome); }
  } };
}
/* Mesmo navegador: o que uma aba grava aparece no armazenamento das outras e gera o evento "storage" nelas.
   rede.atrasoEvento: demora do evento; rede.atrasoDados: a outra aba ainda enxerga o valor antigo por um tempo (corrida real entre processos). */
function ligarAbas(abas, travas = gerenteDeTravas()) {
  const rede = { atrasoEvento: 0, atrasoDados: 0, travas, abas };
  abas.forEach((a) => {
    if (a.ligada) return; a.ligada = true;
    Object.defineProperty(a.w.navigator, "locks", { value: { request: (...x) => (a.morta ? nunca() : travas.request(...x)) }, configurable: true });
    const P = a.w.Storage.prototype, set = P.setItem, rem = P.removeItem;
    const espalhar = (k, v) => abas.forEach((b) => {
      if (b === a || b.morta) return;
      const gravar = () => (v === null ? CRU.removeItem.call(b.w.localStorage, k) : CRU.setItem.call(b.w.localStorage, k, v));   // sem passar pelo observador da outra aba
      const avisar = () => { if (!b.morta) b.w.dispatchEvent(new b.w.StorageEvent("storage", { key: k, newValue: v, storageArea: b.w.localStorage })); };
      if (rede.atrasoDados) setTimeout(() => { if (!b.morta) { gravar(); avisar(); } }, rede.atrasoDados); else { gravar(); setTimeout(avisar, rede.atrasoEvento); }
    });
    P.setItem = function (k, v) { set.call(this, k, v); if (!a.morta) espalhar(String(k), String(v)); };
    P.removeItem = function (k) { rem.call(this, k); if (!a.morta) espalhar(String(k), null); };
  });
  return rede;
}
async function duasAbas({ seed = {}, atrasoEvento = 0 } = {}) {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)], ...seed } });
  await a.ocioso(); const b = await reabrir(s, copiarAparelho(a)); await b.ocioso();
  const rede = ligarAbas([a, b]); rede.atrasoEvento = atrasoEvento;
  return { s, a, b, rede };
}
const fecharAba = (x) => { x.morta = true; x.w.fetch = nunca; x.ev("clearTimeout(timerSync); sincronizando = true"); x.fechar(); };
const pararTimers = (...abas) => abas.forEach((x) => x.ev("clearTimeout(timerSync)"));
async function terminar(s, ...abas) { for (let i = 0; i < 2; i++) for (const x of abas) { await x.ocioso(); await x.sincronizarAgora(); await espera(10); } }
async function reabrirTudo(s, viva, ...abas) { const seed = copiarAparelho(viva); abas.forEach(fecharAba); const c = await reabrir(s, seed); await c.ocioso(); await c.sincronizarAgora(); return c; }

for (const [nome, atraso] of [["evento imediato", 0], ["evento atrasado", 60]]) {
  test("C1: duas abas CRIAM registros (" + nome + ") => os dois ficam na nuvem, nas abas e após reabrir", async () => {
    for (const quem of ["a", "b", "nenhuma"]) {
      const { s, a, b } = await duasAbas({ atrasoEvento: atraso });
      adicionar(a, mov(10)); adicionar(b, mov(11)); adicionar(a, mov(12)); pararTimers(a, b);
      if (quem !== "nenhuma") await { a, b }[quem].sincronizarAgora();
      const c = await reabrirTudo(s, a, a, b);
      for (const id of ["m00001", "m00002", "m00010", "m00011", "m00012"]) { assert.ok(nuvem(s, id) && !nuvem(s, id).deleted_at, quem + ": " + id + " sumiu da nuvem"); assert.ok(local(c, id), quem + ": " + id + " sumiu do aparelho"); }
      semRepetidos(s.linhas("movimentacoes", "u1")); c.fechar();
    }
  });
  test("C1: duas abas EDITAM registros diferentes e uma terceira mudança EXCLUI outro (" + nome + ")", async () => {
    const { s, a, b } = await duasAbas({ atrasoEvento: atraso, seed: { "motograna:movimentacoes": [mov(1), mov(2), mov(3)] } });
    editar(a, "m00001", 101); editar(b, "m00002", 202); excluir(a, "m00003"); pararTimers(a, b); await espera(atraso + 10);
    await terminar(s, b, a);
    for (const x of [a, b]) { assert.equal(local(x, "m00001").valor, 101); assert.equal(local(x, "m00002").valor, 202); assert.equal(local(x, "m00003"), null); }
    assert.equal(nuvem(s, "m00001").valor, 101); assert.equal(nuvem(s, "m00002").valor, 202); assert.ok(nuvem(s, "m00003").deleted_at); a.fechar(); b.fechar();
  });
}

test("C1: duas abas editam o MESMO registro => fica a última gravação, igual em todo lugar, sem duplicar", async () => {
  for (const atraso of [0, 60]) {
    const { s, a, b } = await duasAbas({ atrasoEvento: atraso });
    editar(a, "m00001", 101); editar(b, "m00001", 202); pararTimers(a, b); await espera(atraso + 10); await terminar(s, a, b);
    assert.deepEqual([nuvem(s, "m00001").valor, local(a, "m00001").valor, local(b, "m00001").valor, gravado(a, "m00001").valor], [202, 202, 202, 202]);
    semRepetidos(s.linhas("movimentacoes", "u1")); a.fechar(); b.fechar();
  }
});

test("C1: uma aba EXCLUI enquanto a outra EDITA o mesmo registro sem ter visto => a edição é preservada, nas duas ordens", async () => {
  for (const excluiPrimeiro of [true, false]) {
    const { s, a, b } = await duasAbas({ atrasoEvento: 60 });
    if (excluiPrimeiro) { excluir(a, "m00001"); editar(b, "m00001", 202); } else { editar(b, "m00001", 202); excluir(a, "m00001"); }
    pararTimers(a, b); await espera(80); await terminar(s, a, b);
    assert.equal(nuvem(s, "m00001").deleted_at, null, "primeiro exclui: " + excluiPrimeiro); assert.equal(nuvem(s, "m00001").valor, 202);
    assert.equal(local(a, "m00001").valor, 202); assert.equal(local(b, "m00001").valor, 202); a.fechar(); b.fechar();
  }
});

test("C1: exclusão vista pela outra aba continua valendo, mesmo que ela grave outras coisas depois", async () => {
  const { s, a, b } = await duasAbas(); excluir(a, "m00001"); await espera(10);
  assert.equal(local(b, "m00001"), null, "a outra aba não atualizou"); adicionar(b, mov(11)); pararTimers(a, b); await terminar(s, b, a);
  assert.ok(nuvem(s, "m00001").deleted_at); assert.equal(local(b, "m00001"), null); assert.equal(local(a, "m00001"), null); assert.ok(nuvem(s, "m00011")); a.fechar(); b.fechar();
});

test("C1: exclusão vinda de OUTRO APARELHO, recebida por uma aba, não volta pela outra aba", async () => {
  const { s, a, b } = await duasAbas({ atrasoEvento: 200 }); editarNaNuvem(s, "m00001", { deleted_at: "2026-11-20T10:00:00Z" });
  await a.sincronizarAgora(); adicionar(b, mov(11)); pararTimers(a, b); await terminar(s, b, a); await espera(220); await terminar(s, a, b);
  assert.ok(nuvem(s, "m00001").deleted_at); assert.equal(gravado(a, "m00001"), null); assert.equal(local(b, "m00001"), null); assert.ok(nuvem(s, "m00011")); a.fechar(); b.fechar();
});

test("C1: gravações no MESMO instante, sem uma aba enxergar a outra => as duas se recuperam sozinhas", async () => {
  const { s, a, b, rede } = await duasAbas(); rede.atrasoDados = 30;
  adicionar(a, mov(10)); adicionar(b, mov(11)); excluir(a, "m00002"); pararTimers(a, b); await espera(200); rede.atrasoDados = 0; pararTimers(a, b); await terminar(s, a, b);
  for (const id of ["m00010", "m00011"]) { assert.ok(nuvem(s, id) && !nuvem(s, id).deleted_at, id); assert.ok(gravado(a, id), id); assert.ok(local(b, id), id); }
  assert.ok(nuvem(s, "m00002").deleted_at); assert.equal(gravado(b, "m00002"), null); a.fechar(); b.fechar();
});

test("C1: EDIÇÕES no mesmo instante em registros diferentes => nenhuma se perde (corrida vista no Chromium)", async () => {
  const { s, a, b, rede } = await duasAbas(); rede.atrasoDados = 30;
  editar(a, "m00001", 100); editar(a, "m00001", 101); editar(b, "m00002", 202); pararTimers(a, b); await espera(200); rede.atrasoDados = 0; pararTimers(a, b); await terminar(s, a, b);
  for (const [id, v] of [["m00001", 101], ["m00002", 202]]) assert.deepEqual([nuvem(s, id).valor, gravado(a, id).valor, local(a, id).valor, local(b, id).valor], [v, v, v, v], id);
  semRepetidos(s.linhas("movimentacoes", "u1")); a.fechar(); b.fechar();
});
for (const salto of [0, 3000]) test("C1: a outra aba DESFAZ a edição (" + (salto ? "3 s depois" : "logo em seguida") + ") => vale a volta, sem laço de gravações", async () => {
  const { s, a, b, rede } = await duasAbas(), antes = local(a, "m00001").valor; rede.atrasoDados = 10;
  const n = { a: 0, b: 0 }; for (const [k, x] of [["a", a], ["b", b]]) { const P = x.w.Storage.prototype, set = P.setItem; P.setItem = function (c, v) { if (c === "motograna:movimentacoes") n[k]++; return set.call(this, c, v); }; }
  editar(a, "m00001", 101); await espera(40); assert.equal(local(b, "m00001").valor, 101);
  if (salto) for (const x of [a, b]) x.ev("{ const agora = Date.now(); Date.now = () => agora + 3000; }");
  editar(b, "m00001", antes); await espera(400); assert.ok(n.a + n.b < 8, "laço: " + JSON.stringify(n)); rede.atrasoDados = 0; pararTimers(a, b); await terminar(s, a, b);
  assert.deepEqual([nuvem(s, "m00001").valor, local(a, "m00001").valor, local(b, "m00001").valor], [antes, antes, antes]); a.fechar(); b.fechar();
});

test("C1: registro que some da lista SEM uma exclusão do usuário é buscado de volta, nunca excluído da nuvem", async () => {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { seed: { "motograna:movimentacoes": [mov(1), mov(2)] } });
  await a.ocioso(); const seed = copiarAparelho(a); matar(a); seed["motograna:movimentacoes"] = JSON.stringify([mov(2)]);   // lista regravada por uma aba antiga
  const b = await reabrir(s, seed); await b.ocioso(); await b.sincronizarAgora();
  assert.equal(nuvem(s, "m00001").deleted_at, null); assert.ok(local(b, "m00001")); assert.equal(s.count("PATCH", "movimentacoes"), 0); b.fechar();
});

test("C1: só uma aba sincroniza por vez; a que esperou não perde nada", async () => {
  const { s, a, b, rede } = await duasAbas(); let juntos = 0, max = 0;
  s.antes = async (r) => { if (!ehRest(r)) return; max = Math.max(max, ++juntos); await espera(3); juntos--; };
  adicionar(a, mov(10)); adicionar(b, mov(11)); pararTimers(a, b);
  a.ev("sincronizar()"); b.ev("sincronizar()"); await a.ocioso(); await b.ocioso(); assert.equal(max, 1, "requisições de duas abas ao mesmo tempo");
  adicionar(b, mov(12)); pararTimers(a, b); s.antes = null; await terminar(s, b, a);
  for (const id of ["m00010", "m00011", "m00012"]) assert.ok(nuvem(s, id), id); assert.equal(rede.travas.presas.size, 0); semRepetidos(s.linhas("movimentacoes", "u1")); a.fechar(); b.fechar();
});

test("C1: a aba que sincronizava é FECHADA de repente => a outra assume e envia tudo", async () => {
  const { s, a, b, rede } = await duasAbas(); adicionar(a, mov(10)); adicionar(b, mov(11)); pararTimers(a, b);
  let parou = false; const f = s.fetch; a.w.fetch = async (u, o) => { if (o.method === "POST") { await f(u, { ...o, signal: undefined }); parou = true; return nunca(); } return f(u, o); };
  a.ev("sincronizar()"); for (let i = 0; i < 100 && !parou; i++) await espera(5); assert.ok(parou);
  await b.ev("sincronizar()"); assert.equal(b.json("sincronizando"), false, "ficou presa esperando a outra aba");
  fecharAba(a); rede.travas.presas.clear();
  editarNaNuvem(s, "m00010", { valor: 990 });                                   // outro aparelho mexeu no que a aba morta enviou
  await terminar(s, b); for (const id of ["m00010", "m00011"]) assert.ok(nuvem(s, id) && !nuvem(s, id).deleted_at, id);
  assert.equal(nuvem(s, "m00010").valor, 990); assert.equal(local(b, "m00010").valor, 990); b.fechar();
});

test("C1+C2: a aba morre ENTRE gravar os dados recebidos e confirmar => a outra aba não reenvia o valor antigo", async () => {
  for (const atraso of [0, 40]) {
    const { s, a, b } = await duasAbas({ atrasoEvento: atraso }); editarNaNuvem(s, "m00001", { valor: 300 });
    const P = a.w.Storage.prototype, set = P.setItem; let morreu = false;
    P.setItem = function (k, v) {                       // a anotação da página é vista pela outra aba ANTES de os dados chegarem
      if (morreu) return; set.call(this, k, v);
      if (k === "movix:sync" && /"aplicando"/.test(v)) b.ev("carregarEstadoSync()");
      if (k === "motograna:movimentacoes") { morreu = true; a.morta = true; }
    };
    a.ev("sincronizar()"); for (let i = 0; i < 100 && !morreu; i++) await espera(5); assert.ok(morreu);
    a.w.fetch = nunca; b.ev("clearTimeout(timerSync)"); editarNaNuvem(s, "m00001", { valor: 301 }); await espera(atraso + 10);
    Object.defineProperty(b.w.navigator, "locks", { value: gerenteDeTravas(), configurable: true });   // o navegador solta a trava da aba morta
    await terminar(s, b); assert.equal(nuvem(s, "m00001").valor, 301); assert.equal(local(b, "m00001").valor, 301); b.fechar(); a.fechar();
  }
});

test("C1: uma aba pausa enquanto a outra sincroniza => a pausa vale e o progresso não é desfeito", async () => {
  const { s, a, b } = await duasAbas(); s.semear("movimentacoes", "u1", [mov(50)]); s.antes = () => espera(4);
  a.ev("sincronizar()"); await espera(12); b.ev("pausarSincronizacao()"); await a.ocioso(); await espera(20); s.antes = null;
  assert.equal(estado(a).ativo, false); assert.equal(estado(b).ativo, false); assert.equal(a.json("estadoSync.ativo"), false);
  const n = s.requisicoes.length; await a.ev("sincronizar()"); assert.equal(s.requisicoes.length, n); a.fechar(); b.fechar();
});

test("C1: metas salvas em uma aba valem na outra e não são desfeitas por ela", async () => {
  const { s, a, b } = await duasAbas();
  a.ev("$('campoMeta').value = '700'; aoSalvarMeta()"); await espera(10); assert.equal(b.json("metaSemanal"), 700);
  pararTimers(a, b); await terminar(s, a, b); assert.equal(s.linhas("configuracoes", "u1")[0].meta_semanal, 700); assert.equal(a.json("metaSemanal"), 700); a.fechar(); b.fechar();
});

test("C1: outras listas (veículos, abastecimentos, turnos, serviços) também juntam as mudanças das duas abas", async () => {
  const { s, a, b } = await duasAbas({ atrasoEvento: 60 });
  a.ev("extras.objetivos.push({ id: 'o1', nome: 'A', meta: 10, guardado: 1 }); salvarExtras('objetivos'); extras.servicos.push({ id: 's1', nome: 'Corte', preco: 10, duracao: 10 }); salvarExtras('servicos')");
  b.ev("extras.objetivos.push({ id: 'o2', nome: 'B', meta: 20, guardado: 2 }); salvarExtras('objetivos'); extras.servicos.push({ id: 's2', nome: 'Barba', preco: 5, duracao: 5 }); salvarExtras('servicos')");
  pararTimers(a, b); await espera(80); await terminar(s, a, b);
  assert.deepEqual(Array.from(a.lsJson("motograna:objetivos"), (o) => o.id).sort(), ["o1", "o2"]); assert.deepEqual(Array.from(a.lsJson("motograna:servicos"), (o) => o.id).sort(), ["s1", "s2"]);
  assert.equal(s.linhas("objetivos", "u1").filter((o) => !o.deleted_at).length, 2); assert.equal(a.json("extras.objetivos.length"), 2); a.fechar(); b.fechar();
});

/* 22/12/2026: despesa de combustível ESTIMADO. O servidor não conhece a estimativa: a despesa sobe como comum e o vínculo fica no aparelho. */
test("estimativa: a despesa sincroniza sem apontar para abastecimento inexistente e mantém o vínculo local", async () => {
  const { appLogado } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
  const servidor = new SupabaseFake(), id = "e1", D = "2026-12-01";
  const a = await appLogado(servidor, "u1", { seed: { "motograna:estimativas": [{ id, data: D, veiculoId: "v1", kmInicial: 1, kmFinal: 101, consumo: 20, preco: 6, custo: 30 }],
    "motograna:movimentacoes": [{ id: "me1", descricao: "Combustível (estimado)", tipo: "despesa", categoria: "Combustível", valor: 30, data: D, origem: { tipo: "estimativa", id } }] } });
  try {
    await a.sincronizarAgora(); a.ev("estadoSync.ultimoPull = {}"); await a.sincronizarAgora();
    const envios = JSON.stringify(a.lsJson("motograna:movimentacoes"));
    assert.match(envios, /"origem":\{"tipo":"estimativa","id":"e1"\}/);
    assert.equal(a.json("extras.estimativas.length"), 1); assert.equal(a.json("extras.combustivel.length"), 0);
    const b = await appLogado(servidor, "u1", { seed: { "motograna:veiculos": [] } });
    try { await b.sincronizarAgora(); assert.equal(b.json("movimentacoes.length"), 1); assert.equal(b.json("movimentacoes[0].origem === undefined"), true); assert.equal(b.json("extras.combustivel.length"), 0); } finally { b.fechar(); }
  } finally { a.fechar(); }
});
