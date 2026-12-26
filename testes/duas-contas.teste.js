/* Duas contas no mesmo aparelho: cada uma tem os seus registros e a sua sincronização. App REAL no jsdom (aparelho = localStorage + banco
   que passam de uma abertura para a outra), nuvem SIMULADA. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { SupabaseFake } = require("./_supabase_fake"), { criarApp, mov, SEED_BASE, espera } = require("./_app"), { criarIdb } = require("./_idb_fake");
const MOVS = "motograna:movimentacoes", ids = (a) => a.ev("movimentacoes.map((m) => m.id)").sort().join();
const nuvem = (s, u) => s.linhas("movimentacoes", u).filter((l) => !l.deleted_at).map((l) => l.id).sort().join();
const calmo = async (a) => { await espera(80); await a.ocioso(); await a.quieto(); await a.ocioso(); };
let abertos = []; test.afterEach(() => { abertos.forEach((a) => a.fechar()); abertos = []; });
const tudo = (a) => { const K = a.w.eval("Object.keys(localStorage)"), pega = a.w.eval("(k) => { const f = document.createElement('iframe'); document.body.append(f); const v = f.contentWindow.Storage.prototype.getItem.call(localStorage, k); f.remove(); return v; }"); return Object.fromEntries(K.map((k) => [k, pega(k)])); };
function aparelho(seed = SEED_BASE()) { return { idb: criarIdb(), guardado: seed, app: null, recargas: 0 }; }
async function abrir(p, s, online = true) {
  const a = await criarApp({ servidor: s, idb: p.idb, seed: p.guardado });
  a.online = online; a.ev("baixarJson = () => {}"); a.w.__recarregou = 0; a.ev("MovixEspaco.recarregar = () => { window.__recarregou++; }"); p.app = a; abertos.push(a); await calmo(a); return a;
}
async function reabrir(p, s, online) { p.guardado = tudo(p.app); p.app.fechar(); return abrir(p, s, online); }
// O login de verdade (guardarSessao); recarrega como a página faria
async function entrar(p, s, uid, online) {
  const u = s.usuario(uid); p.app.ev("guardarSessao(" + JSON.stringify(u) + "," + JSON.stringify(u.user) + ",'Oi')");
  for (let i = 0; i < 40 && p.app.ev("MovixEspaco.trocando()") && !p.app.w.__recarregou; i++) await espera(50);
  if (p.app.w.__recarregou) { p.recargas++; await reabrir(p, s, online); await p.app.ev("ligarSozinha()"); }
  await calmo(p.app); return p.app;
}
const sair = async (p) => { p.app.ev("encerrarSessaoLocal()"); await calmo(p.app); };
const lancar = async (p, id) => { p.app.ev("movimentacoes.push(" + JSON.stringify(mov(1, { id, descricao: id })) + "); salvarDados()"); await calmo(p.app); };

test("aparelho com registros: a primeira conta fica com eles; a segunda começa vazia e nada se mistura, indo e voltando", async () => {
  const s = new SupabaseFake(), p = aparelho({ ...SEED_BASE(), [MOVS]: [mov(1)] });
  await abrir(p, s); await entrar(p, s, "u1"); assert.equal(p.recargas, 0, "a primeira conta não troca de espaço"); assert.equal(nuvem(s, "u1"), "m00001");
  await sair(p); await entrar(p, s, "u2"); assert.equal(p.recargas, 1); assert.equal(ids(p.app), ""); assert.equal(p.app.ev("podeSincronizar()"), true, "liga sozinha"); assert.deepEqual(p.app.dialogos, []);
  await lancar(p, "b1"); await calmo(p.app); await p.app.sincronizarAgora(); assert.equal(nuvem(s, "u2"), "b1"); assert.equal(nuvem(s, "u1"), "m00001");
  await sair(p); await entrar(p, s, "u1"); assert.equal(ids(p.app), "m00001"); assert.equal(p.app.ev("podeSincronizar()"), true, "continua ligada, sem pedir nada");
  await lancar(p, "a2"); await p.app.sincronizarAgora(); await sair(p); await entrar(p, s, "u2"); assert.equal(ids(p.app), "b1"); assert.equal(nuvem(s, "u1"), "a2,m00001"); assert.equal(nuvem(s, "u2"), "b1"); p.app.fechar();
});
test("o que a primeira conta registrou sem internet espera por ela e vai para a nuvem dela", async () => {
  const s = new SupabaseFake(), p = aparelho(); await abrir(p, s); await entrar(p, s, "u1");
  p.app.online = false; await lancar(p, "a1"); await sair(p); p.app.online = true; await entrar(p, s, "u2"); await lancar(p, "b1"); await p.app.sincronizarAgora();
  assert.equal(nuvem(s, "u1"), ""); assert.equal(nuvem(s, "u2"), "b1");
  await sair(p); await entrar(p, s, "u1"); await p.app.sincronizarAgora(); assert.equal(nuvem(s, "u1"), "a1"); assert.equal(ids(p.app), "a1"); assert.equal(nuvem(s, "u2"), "b1"); p.app.fechar();
});
test("metas, turno em andamento e listas do trabalho também são de cada conta", async () => {
  const s = new SupabaseFake(), p = aparelho(); await abrir(p, s); await entrar(p, s, "u1");
  p.app.ev("localStorage.setItem('motograna:metaSemanal','700'); localStorage.setItem('motograna:turnoAtual', JSON.stringify({ inicio: 1 })); localStorage.setItem('motograna:clientes', JSON.stringify([{ id: 'c1', nome: 'Ana' }])); localStorage.setItem('movix:idade','1')"); await calmo(p.app);
  await sair(p); await entrar(p, s, "u2");
  assert.equal(p.app.ls("motograna:metaSemanal"), null); assert.equal(p.app.ls("motograna:turnoAtual"), null); assert.ok(!/Ana/.test(p.app.ls("motograna:clientes") || "")); assert.equal(p.app.ls("movix:idade"), "1", "o que é do aparelho continua valendo"); p.app.fechar();
});
test("saiu da conta: quem usa sem conta continua no espaço da última; fechar no meio da troca não mistura", async () => {
  const s = new SupabaseFake(), p = aparelho({ ...SEED_BASE(), [MOVS]: [mov(1)] }); await abrir(p, s); await entrar(p, s, "u1"); await sair(p); await entrar(p, s, "u2"); await lancar(p, "b1"); await sair(p);
  await reabrir(p, s); assert.equal(ids(p.app), "b1");
  p.app.ev("localStorage.setItem('movix:sessao'," + JSON.stringify(JSON.stringify(s.usuario("u1"))) + ")"); await reabrir(p, s); assert.equal(ids(p.app), "m00001"); p.app.fechar();
});
test("quem já usava com sincronização e entrou com outra conta: os registros ficam com a dona e aparece um aviso só", async () => {
  const s = new SupabaseFake(), p = aparelho({ ...SEED_BASE(), [MOVS]: [mov(1)], "movix:sync": { ativo: true, usuario: "u1", ultimoPull: {}, snapshot: {}, ultimaSync: null, migracao: null }, "movix:sessao": s.usuario("u2") });
  await abrir(p, s); assert.equal(ids(p.app), ""); assert.equal(p.app.ev("MovixEspaco.estreia"), true); await reabrir(p, s); assert.equal(p.app.ev("MovixEspaco.estreia"), false);
  await sair(p); await entrar(p, s, "u1"); assert.equal(ids(p.app), "m00001"); assert.equal(nuvem(s, "u2"), ""); p.app.fechar();
});
test("outra janela: recarrega quando a conta muda, e só recebe os avisos do próprio espaço", async () => {
  const s = new SupabaseFake(), p = aparelho(); await abrir(p, s); await entrar(p, s, "u1"); await sair(p); const b = await entrar(p, s, "u2");
  b.ev("window.__v = []; window.addEventListener('storage', (e) => window.__v.push(e.key)); window.__manda = (k, n) => window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: n || null, storageArea: localStorage }))");
  b.ev("__manda('motograna:movimentacoes'); __manda('movix@u3:motograna:turnos'); __manda('movix@u2:motograna:turnos'); __manda('movix:idade')");
  assert.equal(b.json("window.__v").join(), "motograna:turnos,movix:idade"); assert.equal(b.w.__recarregou, 0);
  b.ev("localStorage.setItem('movix:sessao', " + JSON.stringify(JSON.stringify(s.usuario("u1"))) + "); __manda('movix:sessao')"); await espera(300); assert.equal(b.w.__recarregou, 1); b.fechar();
});
