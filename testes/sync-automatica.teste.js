/* A sincronização liga sozinha ao entrar na conta: só na primeira vez da conta no aparelho, com a cópia de segurança antes, e nunca
   por cima de uma escolha da pessoa (pausa, recusa, outra conta). App REAL no jsdom, nuvem SIMULADA. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { SupabaseFake } = require("./_supabase_fake"), { criarApp, mov, SEED_BASE, espera } = require("./_app");
const MOVS = "motograna:movimentacoes", seed = () => ({ ...SEED_BASE(), [MOVS]: [mov(1), mov(2)] });
const nuvem = (s, u) => s.linhas("movimentacoes", u).filter((l) => !l.deleted_at).length;
const calmo = async (a) => { await espera(80); await a.ocioso(); await a.quieto(); await a.ocioso(); };
async function app(o) { const baixou = [], a = await criarApp({ ...o, seed: o.seed || seed() }); a.w.__baixou = baixou; a.ev("baixarJson = (n) => { window.__baixou.push(n); }"); a.baixou = baixou; return a; }
async function entrar(a, s, uid) { a.ev("sessao = " + JSON.stringify(s.usuario(uid)) + "; document.dispatchEvent(new CustomEvent('movix:auth', { detail: { logado: true } }))"); await calmo(a); }
async function sair(a) { a.ev("sessao = null; document.dispatchEvent(new CustomEvent('movix:auth', { detail: { logado: false } }))"); await calmo(a); }

test("entrou na conta: liga sozinha, sem pergunta e sem baixar arquivo, com a cópia de segurança antes", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s }); await entrar(a, s, "u1");
  assert.equal(a.ev("podeSincronizar()"), true); assert.equal(nuvem(s, "u1"), 2); assert.deepEqual(a.dialogos, []); assert.deepEqual(a.baixou, []);
  assert.ok(a.backup.garantirChamadas.some((c) => c.origem === "pre_ativacao_sync")); assert.equal(a.ev("negocioLigado()"), false, "clientes e serviços continuam sendo escolha"); a.fechar();
});
test("sem a cópia de segurança não liga e nada é enviado; tenta de novo depois", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s }); a.backup.proximoGarantir = { ok: false, motivo: "x" }; await entrar(a, s, "u1");
  assert.equal(a.ev("podeSincronizar()"), false); assert.equal(nuvem(s, "u1"), 0);
  a.backup.proximoGarantir = { ok: true }; await a.ev("ligarSozinha()"); await calmo(a); assert.equal(nuvem(s, "u1"), 2); a.fechar();
});
test("quem pausou continua pausado, mesmo saindo e entrando de novo", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s }); await entrar(a, s, "u1"); a.ev("pausarSincronizacao()"); await calmo(a);
  await sair(a); await entrar(a, s, "u1"); await a.ev("ligarSozinha()"); assert.equal(a.ev("podeSincronizar()"), false); a.fechar();
});
test("outra conta no mesmo aparelho não recebe os dados sozinha", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s }); await entrar(a, s, "u1"); await sair(a); await entrar(a, s, "u2"); await a.ev("ligarSozinha()"); await calmo(a);
  assert.equal(a.ev("podeSincronizar()"), false); assert.equal(nuvem(s, "u2"), 0); assert.equal(nuvem(s, "u1"), 2); a.fechar();
});
test("outra conta que entrou antes de a primeira conseguir ligar também não recebe nada", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s }); a.online = false; await entrar(a, s, "u1"); await sair(a); a.online = true; await entrar(a, s, "u2"); await a.ev("ligarSozinha()"); await calmo(a);
  assert.equal(nuvem(s, "u2"), 0); a.fechar();
});
test("entrou sem internet: liga quando ela volta", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s }); a.online = false; await entrar(a, s, "u1"); assert.equal(nuvem(s, "u1"), 0);
  a.online = true; a.w.dispatchEvent(new a.w.Event("online")); await calmo(a); assert.equal(nuvem(s, "u1"), 2); a.fechar();
});
for (const resposta of [true, false]) test("já estava na conta sem sincronizar: pergunta uma vez só (" + (resposta ? "sim" : "não") + ")", async () => {
  const s = new SupabaseFake(), a = await app({ servidor: s, sessao: s.usuario("u1"), confirmar: resposta });
  await a.ev("ligarSozinha()"); await calmo(a); await a.ev("ligarSozinha()"); await calmo(a);
  assert.equal(a.dialogos.length, 1); assert.match(a.dialogos[0], /Guardar seus registros/); assert.equal(nuvem(s, "u1"), resposta ? 2 : 0); a.fechar();
});
test("sem conta, nada liga", async () => { const s = new SupabaseFake(), a = await app({ servidor: s }); await a.ev("ligarSozinha()"); assert.equal(a.ls("movix:sync"), null); assert.deepEqual(a.dialogos, []); a.fechar(); });
