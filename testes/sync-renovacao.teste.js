"use strict";
const test = require("node:test"); const assert = require("node:assert/strict");
const { SupabaseFake } = require("./_supabase_fake");
const { appLogado, mov, espera } = require("./_app");

/* Renovação do token com falha temporária: sem rajada (M1) e 401 com nova tentativa controlada (M2).
   Relógio 50x mais rápido: 1000 ms do app = 20 ms reais. "app.renov" = esperas agendadas pelo auth.js após uma falha;
   "app.retries" = novas tentativas da sincronização. Os casos de cada teste rodam em paralelo, cada um no seu app. */
const rest = (srv) => srv.requisicoes.filter((r) => r.tabela && r.tabela !== "migracoes");
const ehToken = (r) => /\/auth\/v1\/token/.test(r.url || r);
const nTokens = (srv) => srv.requisicoes.filter(ehToken).length;
const ciclos = (srv) => srv.requisicoes.filter((r) => r.metodo === "GET" && r.tabela === "veiculos" && /select=\*/.test(decodeURIComponent(r.url))).length;
const app50 = (ms) => espera(ms / 50);
const linhas = (srv, uid = "u1") => srv.linhas("movimentacoes", uid).length;
// Casos que agem DURANTE a espera de 2 s: a 50x ela dura 40 ms reais e pode vencer antes de o teste agir. A 2x sobra 1 s real.
// ASSENTAR: 2 s reais, mais que essa espera, para provar que nada dispara depois.
const DEVAGAR = 2, ASSENTAR = 100000;
async function comApp(app, fn) { try { await fn(app); } finally { app.fechar(); } }
// Volta assim que a condição vale. O prazo é só para não travar: em computador ocupado, o trabalho real (montar a tela, gravar) não anda 50x mais rápido,
// então há um piso de 15 s reais. Os tempos do app são conferidos por app.renov e app.retries, não por este prazo.
const PISO_MS = 15000;
async function ate(cond, msApp, texto) { const fim = Date.now() + Math.max(PISO_MS, msApp / 50); while (!cond()) { if (Date.now() > fim) assert.fail(texto || "condição não atingida a tempo"); await espera(2); } }
async function criar(srv, extra = {}) {
  const app = await appLogado(srv, "u1", { backup: "pendente", seed: { "motograna:movimentacoes": [mov(1), mov(2)] }, ...extra });
  const original = app.w.setTimeout; app.retries = []; app.renov = []; app.vel = 50;
  app.w.setTimeout = (f, ms, ...a) => {
    if (/document\.hidden/.test(String(f))) app.retries.push(Math.round(ms));
    if (/^\(\) => \{ esperaRenovacao/.test(String(f))) app.renov.push(Math.round(ms));
    return original(f, ms / app.vel, ...a);
  };
  app.w.Math.random = () => 0.5;
  app.abrir = () => { app.backup.autorizada = true; app.ev("sincronizar()"); };
  app.vencer = (seg = -10) => app.ev("sessao.expires_at = Math.floor(Date.now() / 1000) + " + seg);
  await espera(20);   // abertura concluída
  return app;
}
const semSync = (app) => app.ev("estadoSync.ativo = false");
const evento = (app, nome, alvo) => (alvo || app.w).dispatchEvent(new app.w.Event(nome));
// MESMO: a troca na mesma página (segunda barreira; na vida real a página recarrega no espaço da outra conta: duas-contas.teste.js)
const MESMO = "MovixEspaco.precisaTrocar = () => false";
const TROCA = "guardarSessao({ access_token: 'at-u2', refresh_token: 'rt-u2', expires_in: 7200 }, { id: 'u2', email: 'b@x' })";
const respostaToken = (app, srv, fn) => { app.w.fetch = async (u, o) => { const r = await srv.fetch(u, o); return ehToken(u) ? (fn(nTokens(srv)) || r) : r; }; };

/* ---- M1: sem rajada ---- */
test("M1a: token quase vencendo + 429 na renovação => 1 renovação no ciclo (eram 11) e a sincronização conclui", async () => {
  const srv = new SupabaseFake(), app = await criar(srv); srv.falhar = (r) => (ehToken(r) ? { status: 429 } : null);
  respostaToken(app, srv, () => new Response("{}", { status: 429, headers: { "Retry-After": "600" } }));
  await comApp(app, async () => {
    app.vencer(50); app.abrir(); await ate(() => ciclos(srv) === 1, 20000); await app.ocioso();
    assert.equal(nTokens(srv), 1); assert.equal(linhas(srv), 2); assert.ok(app.json("Boolean(sessao)")); assert.equal(app.json("movimentacoes.length"), 2);
  });
});
test("M1b: falhas temporárias seguidas (rede, 408, 425, 429, 500, 503) => espera progressiva, número limitado, sessão mantida", async () => {
  await Promise.all(["rede", { status: 408 }, { status: 425 }, { status: 429 }, { status: 500 }, { status: 503 }].map(async (falha) => {
    const srv = new SupabaseFake(), app = await criar(srv), nome = JSON.stringify(falha); semSync(app); srv.falhar = (r) => (ehToken(r) ? falha : null);
    await comApp(app, async () => {
      app.vencer(); assert.equal(await app.ev("renovarSessao()"), false); await app50(200000);
      assert.deepEqual(app.renov, [2000, 5000, 15000, 30000, 60000, 60000], nome); assert.equal(nTokens(srv), 6, nome);
      await app50(100000); assert.equal(nTokens(srv), 6, nome + ": continuou sem limite");
      assert.ok(app.json("Boolean(sessao)"), nome); assert.equal(app.json("movimentacoes.length"), 2, nome);
      srv.falhar = null; assert.match(String(await app.ev("obterTokenValido()")), /^at-u1-/, nome + ": não voltou a renovar quando preciso");
    });
  }));
});
test("M1c: pedidos durante a espera não geram requisição; depois dela, uma só", async () => {
  const srv = new SupabaseFake(), app = await criar(srv); semSync(app); srv.falhar = (r) => (ehToken(r) && nTokens(srv) === 1 ? { status: 503 } : null);
  await comApp(app, async () => {
    app.vencer(); await app.ev("renovarSessao()");
    assert.deepEqual(Array.from(await app.ev("Promise.all([renovarSessao(), renovarSessao(), obterTokenValido()])")), [false, false, null]); assert.equal(nTokens(srv), 1);
    await ate(() => app.json("sessao.expires_at") * 1000 > Date.now(), 20000); await app50(20000); assert.equal(nTokens(srv), 2); assert.equal(app.json("conectado"), true);
  });
});
test("M1d: Retry-After em segundos ou data é respeitado; inválido ou menor é ignorado; exagerado é limitado", async () => {
  const agora = 1800000000000, data = (s) => new Date(agora + s * 1000).toUTCString();   // relógio parado: valores exatos
  await Promise.all([["120", 120000], [data(300), 300000], ["1", 2000], ["abc", 2000], ["-5", 2000], ["", 2000], ["1.5", 2000], [data(-60), 2000], ["99999999", 3600000]].map(async ([valor, esperado]) => {
    const srv = new SupabaseFake(), app = await criar(srv); semSync(app); respostaToken(app, srv, () => new Response("{}", { status: 429, headers: { "Retry-After": valor } }));
    await comApp(app, async () => { app.ev("Date.now = () => " + agora); await app.ev("renovarSessao()"); assert.deepEqual(app.renov, [esperado], valor); });
  }));
});
test("M1e: internet de volta ou retomada encurta a espera de uma queda de rede, mas não a de um 429", async () => {
  await Promise.all([["online", "rede", 2], ["visibilitychange", "rede", 2], ["online", { status: 429 }, 1], ["visibilitychange", { status: 429 }, 1]].map(async ([gatilho, falha, total]) => {
    const srv = new SupabaseFake(), app = await criar(srv); semSync(app); srv.falhar = (r) => (ehToken(r) && nTokens(srv) === 1 ? falha : null);
    await comApp(app, async () => { app.vel = DEVAGAR;
      app.vencer(); await app.ev("renovarSessao()"); evento(app, gatilho, gatilho === "online" ? app.w : app.w.document); await espera(10);
      assert.equal(nTokens(srv), total, gatilho + " " + JSON.stringify(falha));
    });
  }));
});
test("M1f: duas renovações simultâneas => uma requisição, mesmo quando ela falha", async () => {
  const srv = new SupabaseFake(), app = await criar(srv); semSync(app); srv.falhar = (r) => (ehToken(r) ? { status: 429 } : null);
  await comApp(app, async () => { app.vencer(); assert.deepEqual(Array.from(await app.ev("Promise.all([renovarSessao(), renovarSessao(), obterTokenValido()])")), [false, false, null]); assert.equal(nTokens(srv), 1); });
});
test("M1g: 400, 401, 403, 404, 409 e 422 na renovação são permanentes: sessão encerrada, sem nova tentativa, dados mantidos", async () => {
  await Promise.all([400, 401, 403, 404, 409, 422].map(async (status) => {
    const srv = new SupabaseFake(), app = await criar(srv); srv.falhar = (r) => (ehToken(r) ? { status } : null);
    await comApp(app, async () => {
      app.vencer(); app.abrir(); await ate(() => app.json("sessao === null"), 10000); await app50(60000);
      assert.equal(nTokens(srv), 1, String(status)); assert.deepEqual(app.renov, [], String(status)); assert.deepEqual(app.retries, [], String(status));
      assert.equal(rest(srv).length, 0); assert.equal(app.json("sincronizando"), false); assert.equal(app.json("movimentacoes.length"), 2);
    });
  }));
});
test("M1h: logout ou troca de conta durante a espera => a espera é descartada e nada da conta anterior é enviado", async () => {
  await Promise.all([["encerrarSessaoLocal()", null], [TROCA, "u2"]].map(async ([acao, uid]) => {
    const srv = new SupabaseFake(); srv.usuario("u2"); const app = await criar(srv); srv.falhar = (r) => (ehToken(r) && nTokens(srv) === 1 ? { status: 429 } : null);
    await comApp(app, async () => {
      app.ev(MESMO); app.vel = DEVAGAR; app.vencer(); app.abrir(); await ate(() => app.renov.length && app.retries.length, 10000); app.ev(acao); await app50(ASSENTAR);
      assert.equal(nTokens(srv), 1); assert.equal(rest(srv).length, 0); assert.equal(app.json("sessao && sessao.user.id"), uid); assert.equal(app.json("sincronizando"), false);
      if (uid) { app.vencer(); assert.equal(await app.ev("renovarSessao()"), true, "a espera da conta anterior bloqueou a nova"); assert.equal(app.json("sessao.user.id"), "u2"); }
    });
  }));
});

/* ---- M2: 401 + falha temporária na renovação ---- */
test("M2a: 401 e renovação com falha temporária => tenta de novo sozinho, sem pedir login e sem duplicar", async () => {
  await Promise.all(["rede", { status: 408 }, { status: 425 }, { status: 429 }, { status: 500 }, { status: 503 }].map(async (falha) => {
    const srv = new SupabaseFake(), app = await criar(srv), nome = JSON.stringify(falha); let recusou = false;
    srv.falhar = (r) => (r.metodo === "POST" && r.tabela === "movimentacoes" && !recusou ? (recusou = true, { status: 401 }) : ehToken(r) && nTokens(srv) === 1 ? falha : null);
    await comApp(app, async () => {
      app.abrir(); await ate(() => app.retries.length, 10000, nome + ": nenhuma nova tentativa"); assert.doesNotMatch(app.json("resultadoSync.erro"), /Entre novamente/, nome);
      await ate(() => linhas(srv) === 2, 12000, nome); await app.ocioso(); await app50(20000);
      assert.equal(linhas(srv), 2, nome); assert.equal(ciclos(srv), 1, nome + ": ciclo duplicado"); assert.equal(nTokens(srv), 2, nome); assert.equal(app.json("resultadoSync.erro"), "", nome); assert.equal(app.json("contarPendencias()"), 0, nome); assert.deepEqual(app.retries, [2000], nome);
    });
  }));
});
test("M2b: 401 que não se resolve => número limitado de tentativas rápidas e nenhuma gravação", async () => {
  const srv = new SupabaseFake(), app = await criar(srv); srv.falhar = (r) => (r.tabela ? { status: 401 } : ehToken(r) ? { status: 503 } : null);
  await comApp(app, async () => {
    app.abrir(); await app50(300000);
    assert.deepEqual(app.retries, [2000, 5000, 15000, 30000]); assert.ok(rest(srv).length <= 5, "REST: " + rest(srv).length); assert.ok(nTokens(srv) <= 6, "renovações: " + nTokens(srv));
    assert.equal(linhas(srv), 0); assert.ok(app.json("Boolean(sessao)")); assert.equal(app.json("movimentacoes.length"), 2); assert.equal(app.json("sincronizando"), false);
  });
});
test("M2c: 401 mesmo com o token renovado => repete uma vez e trata como erro permanente", async () => {
  const srv = new SupabaseFake(), app = await criar(srv); srv.falhar = (r) => (r.tabela ? { status: 401 } : null);
  await comApp(app, async () => {
    app.abrir(); await ate(() => app.json("resultadoSync.erro"), 10000); await espera(20);
    assert.equal(rest(srv).length, 2); assert.equal(nTokens(srv), 1); assert.deepEqual(app.retries, []); assert.match(app.json("resultadoSync.erro"), /Entre novamente/);
  });
});
test("M2d: 401 e renovação recusada => sessão encerrada, sem nova tentativa e dados mantidos", async () => {
  const srv = new SupabaseFake(), app = await criar(srv); srv.falhar = (r) => (r.tabela ? { status: 401 } : ehToken(r) ? { status: 400 } : null);
  await comApp(app, async () => { app.abrir(); await ate(() => app.json("sessao === null"), 10000); await app50(60000); assert.equal(rest(srv).length, 1); assert.equal(nTokens(srv), 1); assert.deepEqual(app.retries, []); assert.equal(app.json("movimentacoes.length"), 2); });
});
test("M2e: logout ou troca de conta durante a espera após o 401 => nada é enviado, muito menos para a outra conta", async () => {
  await Promise.all(["encerrarSessaoLocal()", TROCA].map(async (acao) => {
    const srv = new SupabaseFake(); srv.usuario("u2"); const app = await criar(srv); let ligado = true; srv.falhar = (r) => (!ligado ? null : r.tabela ? { status: 401 } : ehToken(r) ? { status: 429 } : null);
    await comApp(app, async () => { app.vel = DEVAGAR;
      app.abrir(); await ate(() => app.retries.length, 10000); ligado = false; const n = rest(srv).length, t = nTokens(srv); app.ev(acao); await app50(ASSENTAR);
      assert.equal(rest(srv).length, n, acao); assert.equal(nTokens(srv), t, acao); assert.equal(linhas(srv, "u2"), 0); assert.equal(linhas(srv, "u1"), 0); assert.equal(app.json("movimentacoes.length"), 2);
    });
  }));
});

/* ---- Retomada do app depois de uma falha na renovação ---- */
const retomar = (app) => evento(app, "visibilitychange", app.w.document);
const REDE = "rede", QUEDA_1 = (srv) => (r) => (ehToken(r) && nTokens(srv) === 1 ? REDE : null);
// quantas renovações automáticas estão agendadas agora (tem de ser no máximo 1)
function vigiarAgenda(app) {
  const vivos = new Map(), st = app.w.setTimeout, ct = app.w.clearTimeout.bind(app.w);
  app.w.setTimeout = (f, ms, ...a) => {
    if (f !== app.ev("renovarSessao") && !/^\(\) => \{ esperaRenovacao/.test(String(f))) return st(f, ms, ...a);
    const g = (...x) => { vivos.delete(id); return f(...x); }; g.toString = () => String(f);
    const id = st(g, ms, ...a); vivos.set(id, ms); return id;
  };
  app.w.clearTimeout = (id) => { vivos.delete(id); ct(id); };
  return vivos;
}
test("R1: falha por falta de rede + retomada com token válido => a próxima renovação continua agendada e recupera", async () => {
  const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); semSync(app); srv.falhar = QUEDA_1(srv);
  await comApp(app, async () => {
    await app.ev("renovarSessao()"); assert.equal(app.json("conectado"), false); assert.equal(agenda.size, 1);
    retomar(app); assert.equal(agenda.size, 1, "a renovação deixou de ser agendada"); assert.equal(nTokens(srv), 1, "token válido não precisa de renovação imediata");
    await ate(() => app.json("conectado"), 20000, "não recuperou sozinho"); assert.equal(nTokens(srv), 2); assert.equal(agenda.size, 1);
  });
});
test("R2: retomada com token vencido => renova na hora, uma vez, e deixa a próxima agendada", async () => {
  const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); semSync(app); srv.falhar = QUEDA_1(srv);
  await comApp(app, async () => {
    app.vencer(); await app.ev("renovarSessao()"); retomar(app); retomar(app); await espera(15);
    assert.equal(nTokens(srv), 2); assert.equal(app.json("conectado"), true); assert.equal(agenda.size, 1); await app50(30000); assert.equal(nTokens(srv), 2);
  });
});
test("R3: retomadas repetidas sem internet de fato => não viram uma requisição por retomada", async () => {
  for (const vencido of [true, false]) {
    const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); semSync(app); srv.falhar = (r) => (ehToken(r) ? REDE : null);
    await comApp(app, async () => { app.vel = DEVAGAR;
      if (vencido) app.vencer(); await app.ev("renovarSessao()");
      for (let i = 0; i < 10; i++) { retomar(app); await espera(1); }
      assert.ok(nTokens(srv) <= (vencido ? 2 : 1), "requisições: " + nTokens(srv)); assert.equal(agenda.size, 1); assert.ok(app.json("Boolean(sessao)"));
    });
  }
});
test("R4: aparelho sem conexão => a retomada mantém a espera; a volta da internet renova uma vez", async () => {
  const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); semSync(app); srv.falhar = QUEDA_1(srv);
  await comApp(app, async () => { app.vel = DEVAGAR;
    app.vencer(); app.online = false; await app.ev("renovarSessao()"); retomar(app); retomar(app); await espera(5);
    assert.equal(nTokens(srv), 1, "renovou sem conexão"); assert.equal(agenda.size, 1);
    app.online = true; evento(app, "online"); await espera(15); assert.equal(nTokens(srv), 2); assert.equal(app.json("conectado"), true); assert.equal(agenda.size, 1);
  });
});
test("R5: reconexão antes, depois ou junto da retomada => uma única renovação, sem registro duplicado", async () => {
  await Promise.all([["online", "retomar"], ["retomar", "online"]].map(async (ordem) => {
    const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); srv.falhar = QUEDA_1(srv);
    await comApp(app, async () => { app.vel = DEVAGAR;
      app.vencer(); app.online = true; app.abrir(); await ate(() => app.renov.length && app.retries.length, 10000); assert.equal(ciclos(srv), 0);
      for (const g of ordem) (g === "online" ? evento(app, "online") : retomar(app));
      await ate(() => linhas(srv) === 2, 20000); await app.ocioso(); await app50(ASSENTAR);
      assert.equal(nTokens(srv), 2, ordem.join()); assert.equal(linhas(srv), 2); assert.equal(agenda.size, 1); assert.ok(ciclos(srv) <= 2, "ciclos: " + ciclos(srv));   // dois gatilhos no mesmo instante: o sync.js pode repetir o ciclo uma vez
    });
  }));
});
test("R6: logout ou troca de conta durante a espera, seguido de retomada => nada da sessão anterior volta", async () => {
  await Promise.all([["encerrarSessaoLocal()", null, 0], [TROCA, "u2", 1]].map(async ([acao, uid, agendados]) => {
    const srv = new SupabaseFake(); srv.usuario("u2"); const app = await criar(srv), agenda = vigiarAgenda(app); semSync(app); srv.falhar = QUEDA_1(srv);
    await comApp(app, async () => {
      app.ev(MESMO); app.vel = DEVAGAR; app.vencer(); await app.ev("renovarSessao()"); app.ev(acao); retomar(app); retomar(app); assert.equal(agenda.size, agendados); await app50(ASSENTAR);
      assert.equal(nTokens(srv), 1); assert.equal(app.json("sessao && sessao.user.id"), uid); assert.equal(app.json("sessao && sessao.access_token"), uid && "at-u2"); assert.equal(rest(srv).length, 0);
    });
  }));
});
test("R7: 429 com Retry-After => a retomada não encurta nem perde a espera, com token válido ou vencido", async () => {
  await Promise.all([true, false].map(async (vencido) => {
    const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); semSync(app);
    respostaToken(app, srv, (n) => n === 1 && new Response("{}", { status: 429, headers: { "Retry-After": "60" } }));
    await comApp(app, async () => {
      if (vencido) app.vencer(); await app.ev("renovarSessao()"); for (let i = 0; i < 5; i++) { retomar(app); await app50(5000); }
      assert.equal(nTokens(srv), 1); assert.deepEqual([...agenda.values()], [60000]);
      await ate(() => app.json("conectado"), 60000, "não renovou depois do Retry-After"); assert.equal(nTokens(srv), 2); assert.equal(agenda.size, 1);
    });
  }));
});
test("R8: tentativas esgotadas => a retomada volta a agendar a renovação normal, uma só", async () => {
  const srv = new SupabaseFake(), app = await criar(srv), agenda = vigiarAgenda(app); semSync(app); srv.falhar = (r) => (ehToken(r) ? REDE : null);
  await comApp(app, async () => {
    await app.ev("renovarSessao()"); await app50(250000); const n = nTokens(srv); assert.equal(n, 6); assert.equal(agenda.size, 0);
    retomar(app); retomar(app); assert.equal(agenda.size, 1); assert.ok([...agenda.values()][0] > 60000, "deve seguir o vencimento do token"); await espera(10); assert.equal(nTokens(srv), n);
  });
});
test("R9: um único gatilho (retomada ou reconexão) durante a espera => uma renovação e um ciclo de sincronização", async () => {
  await Promise.all(["retomar", "online"].map(async (g) => {
    const srv = new SupabaseFake(), app = await criar(srv); srv.falhar = QUEDA_1(srv);
    await comApp(app, async () => { app.vel = DEVAGAR;
      app.vencer(); app.abrir(); await ate(() => app.renov.length && app.retries.length, 10000);
      if (g === "online") evento(app, "online"); else retomar(app);
      await ate(() => linhas(srv) === 2, 20000); await app.ocioso(); await app50(ASSENTAR);
      assert.equal(nTokens(srv), 2, g); assert.equal(ciclos(srv), 1, g); assert.equal(linhas(srv), 2, g);
    });
  }));
});
