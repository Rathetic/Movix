"use strict";
const test = require("node:test"); const assert = require("node:assert/strict");
const { SupabaseFake } = require("./_supabase_fake");
const { appLogado, mov, espera } = require("./_app");

const rest = (srv) => srv.requisicoes.filter((r) => r.tabela && r.tabela !== "migracoes");
async function comApp(app, fn) { try { await fn(app); } finally { app.fechar(); } }
const falhou = async (app) => { for (let i = 0; i < 2000 && !app.retries.length; i++) await espera(1); assert.ok(app.retries.length, "nenhuma nova tentativa foi agendada"); };   // age logo após a falha, antes da nova tentativa
async function appRapido(srv, extra = {}) {
  const app = await appLogado(srv, "u1", { backup: "pendente", seed: { "motograna:movimentacoes": [mov(1), mov(2)] }, ...extra });
  const original = app.w.setTimeout; app.retries = [];
  app.w.setTimeout = (f, ms, ...a) => { if (/document\.hidden/.test(String(f))) app.retries.push(Math.round(ms)); return original(f, ms / 50, ...a); };
  app.w.Math.random = () => 0.5;
  app.abrir = () => { app.backup.autorizada = true; app.ev("sincronizar()"); };
  return app;
}

/* ===================== Limites de tempo, cancelamento e resposta inválida (A1, A2 e M1) =====================
   Relógio 50x mais rápido (appRapido, igual ao de sync.teste.js): 1000 ms do app = 20 ms reais. As respostas são Response/ReadableStream de verdade. */
const app50 = (ms) => espera(ms / 50);
const ehToken = (r) => /\/auth\/v1\/token/.test(r.url || r);
const semBarulho = (app) => { app.ev("traduzirErroSync = ((f) => (e) => { (window.__erros = window.__erros || []).push(String(e.message)); return f(e); })(traduzirErroSync)"); };
async function ate(cond, msApp, texto) { const fim = Date.now() + msApp / 50; while (!cond()) { if (Date.now() > fim) assert.fail(texto || "condição não atingida a tempo"); await espera(2); } }
// roteiro(texto): lista de [esperaMsApp, pedaço]; fim: "fecha" | "aberta" (nunca termina)
function emPartes(r, o, texto, roteiro, fim = "fecha", registro = {}) {
  registro.enviados = 0; registro.abortado = false;
  const corpo = new ReadableStream({
    start(c) {
      o.signal.addEventListener("abort", () => { registro.abortado = true; try { c.error(Object.assign(new Error("abortado"), { name: "AbortError" })); } catch (e) { /* já fechada */ } });
      (async () => {
        for (const [ms, parte] of roteiro(texto)) { await app50(ms); if (registro.abortado) return; c.enqueue(new TextEncoder().encode(parte)); registro.enviados++; }
        if (fim === "fecha" && !registro.abortado) c.close();
      })().catch(() => {});
    }
  });
  return new Response(corpo, { status: r.status });
}
const fatias = (texto, n) => Array.from({ length: n }, (_, i) => texto.slice(Math.floor(i * texto.length / n), Math.floor((i + 1) * texto.length / n)));
// aplica "resposta" só às chamadas que "quando" escolher; as demais seguem normais
function interceptar(app, srv, quando, resposta) {
  let n = 0;
  app.w.fetch = async (url, o) => { const r = await srv.fetch(url, o); return quando(String(url), o) ? resposta(r, o, JSON.stringify(await r.json().catch(() => null)), ++n) : r; };
}
const baixaMov = (url, o) => /\/movimentacoes\?/.test(url) && o.method === "GET";
const getsMov = (srv) => srv.requisicoes.filter((r) => r.metodo === "GET" && r.tabela === "movimentacoes").map((r) => r.url);
const linhaNuvem = { id: "r1", descricao: "nuvem", tipo: "ganho", categoria: "Outros", valor: 5, data: "2026-11-02" };
const comNuvem = () => { const srv = new SupabaseFake(); srv.semear("movimentacoes", "u1", [linhaNuvem]); return srv; };
const temNuvem = (app) => app.json('movimentacoes.some((m) => m.id === "r1")');
const vencer = (app) => app.ev("sessao.expires_at = 1000");
// conta os limites de requisição ainda armados (15, 30 e 180 s)
function vigiarLimites(app) {
  const vivos = new Set(), st = app.w.setTimeout, ct = app.w.clearTimeout.bind(app.w);
  app.w.setTimeout = (f, ms, ...a) => { const limite = [15000, 30000, 180000].includes(ms) && f !== app.ev("renovarSessao"); const g = (...x) => { vivos.delete(id); return f(...x); }; g.toString = () => String(f); const id = st(g, ms, ...a); if (limite) vivos.add(id); return id; };
  app.w.clearTimeout = (id) => { vivos.delete(id); ct(id); };
  return vivos;
}

/* ---- A2: recebimento ---- */
test("A2.1: resposta de 45 s que continua chegando é recebida na primeira tentativa", async () => {
  const srv = comNuvem(), app = await appRapido(srv), vivos = vigiarLimites(app);
  interceptar(app, srv, baixaMov, (r, o, txt) => emPartes(r, o, txt, (t) => fatias(t, 9).map((p) => [5000, p])));
  await comApp(app, async () => {
    app.abrir(); await ate(() => temNuvem(app), 90000, "a página lenta não foi recebida"); await app.ocioso();
    assert.equal(getsMov(srv).length, 1); assert.deepEqual(app.retries, []); assert.equal(app.json("resultadoSync.offline"), false);
    assert.equal(vivos.size, 0, "sobrou limite de tempo armado");
  });
});
test("A2.2: resposta que para no meio => encerra por inatividade, nada parcial é aplicado e a nova tentativa completa", async () => {
  const srv = comNuvem(), app = await appRapido(srv), reg = {};
  interceptar(app, srv, (u, o) => baixaMov(u, o) && !reg.enviados, (r, o, txt) => emPartes(r, o, txt, (t) => fatias(t, 4).slice(0, 2).map((p) => [1000, p]), "aberta", reg));
  await comApp(app, async () => {
    app.abrir(); await falhou(app);
    assert.equal(reg.abortado, true, "a requisição ficou aberta"); assert.equal(app.json("sincronizando"), false);
    assert.equal(temNuvem(app), false); assert.equal(app.json("estadoSync.ultimoPull.movimentacoes"), undefined, "página incompleta marcada como concluída");
    await ate(() => temNuvem(app), 20000); assert.equal(getsMov(srv).length, 2);
  });
});
test("A2.3: resposta que nunca termina, mesmo enviando dados, é encerrada pelo limite absoluto (180 s)", async () => {
  const srv = comNuvem(), app = await appRapido(srv), reg = {};
  interceptar(app, srv, (u, o) => baixaMov(u, o) && !reg.enviados, (r, o) => emPartes(r, o, "", () => Array.from({ length: 60 }, () => [10000, " "]), "aberta", reg));
  await comApp(app, async () => {
    const t0 = Date.now(); app.abrir(); await ate(() => app.retries.length, 400000, "a requisição nunca foi encerrada"); const seg = (Date.now() - t0) * 50 / 1000;
    assert.ok(seg >= 175 && seg < 260, "encerrou em ~" + Math.round(seg) + " s"); assert.ok(reg.enviados > 5); assert.equal(reg.abortado, true);
    assert.equal(app.json("sincronizando"), false); assert.equal(app.json("estadoSync.ultimoPull.movimentacoes"), undefined);
  });
});
test("A2.4: cada trecho reinicia o prazo: intervalos de 28 s (limite de 30 s) concluem", async () => {
  const srv = comNuvem(), app = await appRapido(srv);
  interceptar(app, srv, baixaMov, (r, o, txt) => emPartes(r, o, txt, (t) => fatias(t, 4).map((p) => [28000, p])));
  await comApp(app, async () => { app.abrir(); await ate(() => temNuvem(app), 160000, "encerrou antes do limite de inatividade"); assert.equal(getsMov(srv).length, 1); assert.deepEqual(app.retries, []); });
});
test("A2.5: logout, troca de conta e pausa durante a leitura cancelam na hora e nada é aplicado", async () => {
  for (const acao of ["encerrarSessaoLocal()", "guardarSessao({ access_token: 'at-u2', refresh_token: 'rt-u2', expires_in: 7200 }, { id: 'u2', email: 'b@x' })", "pausarSincronizacao()"]) {
    const srv = comNuvem(); srv.usuario("u2"); const app = await appRapido(srv), reg = {}, vivos = vigiarLimites(app);
    interceptar(app, srv, baixaMov, (r, o, txt) => emPartes(r, o, txt, (t) => fatias(t, 10).map((p) => [5000, p]), "fecha", reg));
    await comApp(app, async () => {
      app.abrir(); await ate(() => reg.enviados >= 2, 60000); const n = rest(srv).length;
      app.ev(acao); await espera(20);
      assert.equal(app.json("sincronizando"), false, acao); assert.equal(reg.abortado, true, acao); assert.equal(vivos.size, 0, acao);
      await app50(60000);
      assert.equal(temNuvem(app), false, acao); assert.equal(rest(srv).length, n, acao); assert.deepEqual(app.retries, [], acao);
      assert.equal(srv.linhas("movimentacoes", "u2").length, 0, acao);
    });
  }
});
test("A2.6: falha na 2ª página => a tentativa seguinte continua dela, sem baixar de novo a 1ª", async () => {
  const srv = new SupabaseFake(); srv.semear("movimentacoes", "u1", Array.from({ length: 2300 }, (_, i) => mov(i)), { mesmoTs: true });
  const app = await appRapido(srv, { seed: {} }); let n = 0;
  srv.falhar = (r) => (r.metodo === "GET" && r.tabela === "movimentacoes" && ++n === 2 ? "rede" : null);
  await comApp(app, async () => {
    app.abrir(); await falhou(app);
    assert.equal(app.json("estadoSync.ultimoPull.movimentacoes"), undefined, "tabela incompleta marcada como concluída");
    await ate(() => app.json("movimentacoes.length") === 2300, 100000); await app.ocioso();
    const urls = getsMov(srv); assert.equal(urls.length, 4, "1ª, 2ª (falhou), 2ª e 3ª"); assert.equal(urls[1], urls[2]); assert.equal(urls.filter((u) => u === urls[0]).length, 1);
    assert.notEqual(app.json("estadoSync.ultimoPull.movimentacoes"), undefined);
  });
});
test("A2.7: a posição da página não sobrevive a uma restauração (cursor zerado => recomeça do início)", async () => {
  const srv = new SupabaseFake(); srv.semear("movimentacoes", "u1", Array.from({ length: 1500 }, (_, i) => mov(i)), { mesmoTs: true });
  const app = await appRapido(srv, { seed: {} }); let n = 0;
  srv.falhar = (r) => (r.metodo === "GET" && r.tabela === "movimentacoes" && ++n === 2 ? "rede" : null);
  await comApp(app, async () => {
    app.abrir(); await falhou(app);
    // como no app: a restauração não é uma exclusão do usuário (a reativação zera a foto, o cursor e as marcas de exclusão)
    app.ev("estadoSync.snapshot = {}; estadoSync.ultimoPull = {}; movimentacoes = []; salvarDados(); if (typeof limparMarcas === 'function') limparMarcas(); sincronizar()");
    await ate(() => app.json("movimentacoes.length") === 1500, 100000); const urls = getsMov(srv); assert.equal(urls[2], urls[0]);
  });
});
test("A2.8: página com JSON incompleto não é concluída e é tentada de novo", async () => {
  const srv = comNuvem(), app = await appRapido(srv);
  interceptar(app, srv, baixaMov, (r, o, txt, n) => new Response(n === 1 ? txt.slice(0, -5) : txt, { status: 200 }));
  await comApp(app, async () => { app.abrir(); await falhou(app); assert.equal(app.json("estadoSync.ultimoPull.movimentacoes"), undefined); await ate(() => temNuvem(app), 20000); assert.equal(app.json("resultadoSync.erro"), ""); });
});

/* ---- A1: renovação do token ---- */
const travarToken = (app, srv, reg, vezes = Infinity) => interceptar(app, srv, (u) => ehToken(u), (r, o, txt, n) => (n > vezes ? new Response(txt, { status: 200 }) : emPartes(r, o, txt, (t) => [[0, t.slice(0, 10)]], "aberta", reg)));
test("A1.1: corpo da renovação travado => encerra em 15 s, libera a sincronização e recupera", async () => {
  const srv = new SupabaseFake(), app = await appRapido(srv), reg = {}, vivos = vigiarLimites(app); travarToken(app, srv, reg, 1);
  await comApp(app, async () => {
    vencer(app); app.abrir(); await ate(() => reg.enviados, 5000); assert.equal(app.json("sincronizando"), true);
    await falhou(app); assert.equal(reg.abortado, true); assert.equal(app.json("sincronizando"), false); assert.ok(app.json("Boolean(sessao)"));
    await ate(() => srv.linhas("movimentacoes", "u1").length === 2, 30000); await app.ocioso(); assert.equal(vivos.size, 0); assert.equal(app.json("renovacaoPendente"), null);
  });
});
test("A1.2: logout ou troca de conta com a renovação travada => interrompe na hora; nada tardio altera a sessão", async () => {
  for (const [acao, uid] of [["encerrarSessaoLocal()", null], ["guardarSessao({ access_token: 'at-u2', refresh_token: 'rt-u2', expires_in: 7200 }, { id: 'u2', email: 'b@x' })", "u2"]]) {
    const srv = new SupabaseFake(); srv.usuario("u2"); const app = await appRapido(srv), reg = {}, vivos = vigiarLimites(app); travarToken(app, srv, reg);
    await comApp(app, async () => {
      app.ev("MovixEspaco.precisaTrocar = () => false"); vencer(app); app.abrir(); await ate(() => reg.enviados, 5000);
      app.ev(acao); await espera(20);
      assert.equal(reg.abortado, true, "a renovação continuou aberta"); assert.equal(app.json("sincronizando"), false); assert.equal(vivos.size, 0); assert.equal(app.json("renovacaoPendente"), null);
      await app50(40000);
      assert.equal(app.json("sessao && sessao.user.id"), uid); assert.equal(srv.requisicoes.filter(ehToken).length, 1); assert.equal(rest(srv).length, 0); assert.deepEqual(app.retries, []);
    });
  }
});
test("A1.3: resposta tardia de uma renovação que ignora o cancelamento não altera a conta nova", async () => {
  const srv = new SupabaseFake(); srv.usuario("u2"); const app = await appRapido(srv); let solta;
  app.w.fetch = async (u, o) => { if (!ehToken(u)) return srv.fetch(u, o); await new Promise((r) => { solta = r; }); return srv.fetch(u, { ...o, signal: undefined }); };
  await comApp(app, async () => {
    app.ev("MovixEspaco.precisaTrocar = () => false"); vencer(app); app.abrir(); await ate(() => solta, 5000);
    app.ev("guardarSessao({ access_token: 'at-u2', refresh_token: 'rt-u2', expires_in: 7200 }, { id: 'u2', email: 'b@x' })"); await espera(20); assert.equal(app.json("sincronizando"), false);
    solta(); await espera(60); assert.equal(app.json("sessao.user.id"), "u2"); assert.equal(app.json("sessao.access_token"), "at-u2"); assert.equal(app.lsJson("movix:sessao").user.id, "u2");
  });
});
test("A1.4: pausar durante a renovação interrompe a requisição e mantém a sessão, que é renovada depois", async () => {
  const srv = new SupabaseFake(), app = await appRapido(srv), reg = {}; travarToken(app, srv, reg, 1);
  await comApp(app, async () => {
    await espera(20);   // abertura concluída: só o ciclo espera a renovação
    vencer(app); app.abrir(); await ate(() => reg.enviados, 5000); app.ev("pausarSincronizacao()"); await espera(20);
    assert.equal(reg.abortado, true); assert.equal(app.json("sincronizando"), false); assert.ok(app.json("Boolean(sessao)")); assert.equal(app.json("conectado"), true);
    await ate(() => app.json("sessao.expires_at") > 1000, 20000, "a sessão não foi renovada"); assert.equal(rest(srv).length, 0);
  });
});
test("A1.5: pausar não derruba a renovação que outra parte do app também espera", async () => {
  const srv = new SupabaseFake(), app = await appRapido(srv); let solta;
  app.w.fetch = async (u, o) => { if (ehToken(u)) await new Promise((r) => { solta = r; }); return srv.fetch(u, o); };
  await comApp(app, async () => {
    vencer(app); app.abrir(); await ate(() => solta, 5000); const outra = app.ev("obterTokenValido()");
    app.ev("pausarSincronizacao()"); await espera(20); assert.equal(app.json("sincronizando"), false); solta();
    assert.match(String(await outra), /^at-u1-/); assert.equal(srv.requisicoes.filter(ehToken).length, 1);
  });
});

/* ---- M1: resposta nula, truncada ou inválida ---- */
test("M1.1: resposta nula, vazia, truncada ou sem tokens => sessão e dados mantidos, sem erro interno, e recupera", async () => {
  for (const corpo of ["null", "", '{"access_token":"at', "{}", "[]", '"x"', '{"access_token":"at-u1"}', '{"refresh_token":"rt-u1"}', "<html></html>"]) {
    const srv = new SupabaseFake(), app = await appRapido(srv);
    interceptar(app, srv, (u) => ehToken(u), (r, o, txt, n) => new Response(n === 1 ? corpo : txt, { status: 200 }));
    await comApp(app, async () => {
      semBarulho(app); vencer(app); app.abrir(); await falhou(app);
      assert.ok(app.json("Boolean(sessao)"), corpo); assert.equal(app.lsJson("movix:sessao").refresh_token, "rt-u1", corpo); assert.equal(app.json("movimentacoes.length"), 2, corpo);
      assert.doesNotMatch((app.json("window.__erros") || []).join(), /Cannot read|undefined/, corpo);
      await ate(() => srv.linhas("movimentacoes", "u1").length === 2, 20000, corpo); assert.equal(app.json("resultadoSync.erro"), "", corpo);
    });
  }
});
test("M1.2: resposta inválida que não se resolve => número limitado de tentativas próprias, sem encerrar a sessão", async () => {
  const srv = new SupabaseFake(), app = await appRapido(srv); app.ev("estadoSync.ativo = false");
  interceptar(app, srv, (u) => ehToken(u), () => new Response("null", { status: 200 }));
  await comApp(app, async () => {
    vencer(app); assert.equal(await app.ev("renovarSessao()"), false); await app50(400000);
    const n = srv.requisicoes.filter(ehToken).length; assert.ok(n >= 2 && n <= 6, "tentativas: " + n); assert.ok(app.json("Boolean(sessao)"));
    await app50(120000); assert.equal(srv.requisicoes.filter(ehToken).length, n, "continuou tentando sem limite");
  });
});
test("M1.3: 408, 425, 429 e 5xx na renovação são temporários; 400, 401 e 403 encerram a sessão sem apagar dados", async () => {
  for (const [status, mantem] of [[408, true], [425, true], [429, true], [503, true], [400, false], [401, false], [403, false]]) {
    const srv = new SupabaseFake(), app = await appRapido(srv); app.ev("estadoSync.ativo = false"); srv.falhar = (r) => (ehToken(r) ? { status } : null);
    await comApp(app, async () => { vencer(app); assert.equal(await app.ev("renovarSessao()"), false); assert.equal(app.json("Boolean(sessao)"), mantem, String(status)); assert.equal(app.json("movimentacoes.length"), 2); });
  }
});
