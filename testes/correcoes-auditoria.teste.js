/* Correções da auditoria: exclusões que voltavam (reativação e versão antiga), mensagem da sincronização, abastecimento esquecido,
   edição de registros, histórico em partes, cópias automáticas e trava de vendas. App REAL no jsdom, nuvem SIMULADA. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { SupabaseFake } = require("./_supabase_fake");
const { criarApp, appLogado, mov, SEED_BASE, espera, RAIZ } = require("./_app");

const MOVS = "motograna:movimentacoes", copia = (a) => { const o = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); o[k] = a.ls(k); } return o; };
const nuvem = (s, id) => s.linhas("movimentacoes", "u1").find((l) => l.id === id);
const mudarNuvem = (s, id, c) => Object.assign(nuvem(s, id), c, { updated_at: s.ts() });
const ids = (a) => a.json("movimentacoes.map((m) => m.id).sort()");
const excluir = async (a, id) => { a.ev("movimentacoes = movimentacoes.filter((m) => m.id !== '" + id + "'); salvarDados()"); await a.quieto(); };
const pausar = async (a) => { a.ev("pausarSincronizacao()"); await a.quieto(); };
const ativar = async (a) => { a.ev("baixarJson = () => {}"); await a.ev("ativarSincronizacao()"); await a.ocioso(); await a.sincronizarAgora(); };
const lista = (n) => Array.from({ length: n }, (_, i) => mov(i + 1));
async function sincronizado(n = 4, extra = {}) {
  const s = new SupabaseFake(), a = await appLogado(s, "u1", { ...extra, seed: { [MOVS]: lista(n) } });
  await a.ocioso(); await a.sincronizarAgora();
  return { s, a };
}

/* ---------- Reativar a sincronização ---------- */
test("reativar a mesma conta: exclusão feita aqui durante a pausa chega à nuvem e não volta", async () => {
  const { s, a } = await sincronizado();
  await pausar(a); await excluir(a, "m00002"); await ativar(a);
  assert.ok(nuvem(s, "m00002").deleted_at); assert.deepEqual(ids(a), ["m00001", "m00003", "m00004"]);
  a.fechar();
});
test("reativar a mesma conta: exclusão feita em outro aparelho durante a pausa vale aqui e continua na nuvem", async () => {
  const { s, a } = await sincronizado();
  await pausar(a); mudarNuvem(s, "m00003", { deleted_at: "2026-12-01T10:00:00Z" }); await ativar(a);
  assert.ok(nuvem(s, "m00003").deleted_at, "voltou para a nuvem"); assert.deepEqual(ids(a), ["m00001", "m00002", "m00004"]);
  a.fechar();
});
test("reativar a mesma conta: excluído aqui e editado lá fica com a edição; editado aqui e excluído lá também fica", async () => {
  const { s, a } = await sincronizado();
  await pausar(a); await excluir(a, "m00001"); mudarNuvem(s, "m00001", { valor: 777 });
  a.ev("movimentacoes.find((m) => m.id === 'm00002').valor = 555; salvarDados()"); mudarNuvem(s, "m00002", { deleted_at: "2026-12-01T10:00:00Z" });
  await ativar(a);
  assert.equal(nuvem(s, "m00001").valor, 777); assert.equal(nuvem(s, "m00001").deleted_at, null); assert.equal(nuvem(s, "m00002").valor, 555); assert.equal(nuvem(s, "m00002").deleted_at, null);
  assert.deepEqual(ids(a), ["m00001", "m00002", "m00003", "m00004"]);
  a.fechar();
});
test("reativar depois de fechar e abrir o app: a exclusão feita na pausa também vale", async () => {
  const { s, a } = await sincronizado();
  await pausar(a); await excluir(a, "m00002");
  const ls = copia(a); a.fechar();
  const b = await criarApp({ servidor: s, seed: ls, idb: a.idb });
  await ativar(b);
  assert.ok(nuvem(s, "m00002").deleted_at); assert.ok(!ids(b).includes("m00002"));
  b.fechar();
});
test("ativar em OUTRA conta: começa do zero, nada é excluído na nuvem dela", async () => {
  const { s, a } = await sincronizado();
  await pausar(a); await excluir(a, "m00002");
  s.semear("movimentacoes", "u2", [mov(2), mov(40)]);
  const ls = { ...copia(a), "movix:sessao": JSON.stringify(s.usuario("u2")) }; a.fechar();
  const b = await criarApp({ servidor: s, seed: ls, idb: a.idb });
  await ativar(b);
  assert.ok(s.linhas("movimentacoes", "u2").every((l) => !l.deleted_at)); assert.ok(ids(b).includes("m00002") && ids(b).includes("m00040"));
  b.fechar();
});
/* ---------- Duas pessoas no mesmo aparelho ---------- */
// Segunda barreira: contas que já dividiam os mesmos dados (hoje cada uma tem o seu espaço: duas-contas.teste.js)
const entrar = async (a, s, uid) => { a.ev("MovixEspaco.precisaTrocar = () => false"); const u = s.usuario(uid); a.ev("guardarSessao(" + JSON.stringify({ access_token: u.access_token, refresh_token: u.refresh_token, expires_at: u.expires_at }) + "," + JSON.stringify(u.user) + ")"); await a.quieto(); };
const mudarValor = async (a, id, v) => { a.ev("movimentacoes.find((m) => m.id === '" + id + "').valor = " + v + "; salvarDados()"); await a.quieto(); };
test("outra conta usou o aparelho: nada do que ela fez vai sozinho para a nuvem da primeira", async () => {
  const { s, a } = await sincronizado();
  a.ev("encerrarSessaoLocal()"); await entrar(a, s, "u2");
  await excluir(a, "m00002"); await mudarValor(a, "m00003", 999); a.ev("movimentacoes.push(" + JSON.stringify(mov(30)) + "); salvarDados()"); await a.quieto();
  a.ev("encerrarSessaoLocal()"); const n = s.requisicoes.length; await entrar(a, s, "u1"); await espera(2500);
  assert.equal(a.ev("podeSincronizar()"), false); assert.equal(s.requisicoes.slice(n).filter((r) => r.tabela).length, 0);
  assert.match($(a, "statusSync").textContent, /Outra conta foi usada/); assert.equal($(a, "btnSyncAtivar").hidden, false);
  await ativar(a); assert.match(a.dialogos.join(), /Outra conta foi usada neste aparelho/);
  assert.equal(nuvem(s, "m00002").deleted_at, null, "exclusão da outra pessoa chegou à nuvem"); assert.equal(nuvem(s, "m00003").valor, mov(3).valor, "edição da outra pessoa chegou à nuvem");
  assert.deepEqual(ids(a), ["m00001", "m00002", "m00003", "m00004", "m00030"]); assert.equal(a.json("movimentacoes.find((m) => m.id === 'm00003').valor"), mov(3).valor);
  assert.equal(s.linhas("movimentacoes", "u2").length, 0); assert.equal(a.ev("podeSincronizar()"), true);
  await excluir(a, "m00001"); await a.sincronizarAgora(); assert.ok(nuvem(s, "m00001").deleted_at, "depois de reativar, a exclusão volta a valer"); a.fechar();
});
test("outra conta usou o aparelho: o que a primeira deixou pendente continua valendo", async () => {
  const { s, a } = await sincronizado();
  a.ev("pausarSincronizacao(); metaSemanal = 700"); await excluir(a, "m00001"); await mudarValor(a, "m00002", 222); await mudarValor(a, "m00003", 333);
  a.ev("encerrarSessaoLocal()"); await entrar(a, s, "u2"); await mudarValor(a, "m00003", 999); a.ev("encerrarSessaoLocal()"); await entrar(a, s, "u1"); await ativar(a);
  assert.ok(nuvem(s, "m00001").deleted_at); assert.equal(nuvem(s, "m00002").valor, 222); assert.equal(nuvem(s, "m00003").valor, mov(3).valor);
  assert.deepEqual(ids(a), ["m00002", "m00003", "m00004"]); assert.equal(s.linhas("configuracoes", "u1")[0].meta_semanal, 700); a.fechar();
});
test("outra conta usou o aparelho: metas trocadas por ela não vão para a nuvem da primeira", async () => {
  const { s, a } = await sincronizado(); a.ev("metaSemanal = 500"); await a.sincronizarAgora(); assert.equal(s.linhas("configuracoes", "u1")[0].meta_semanal, 500);
  a.ev("encerrarSessaoLocal()"); await entrar(a, s, "u2"); a.ev("metaSemanal = 50; encerrarSessaoLocal()"); await entrar(a, s, "u1"); await ativar(a);
  assert.equal(s.linhas("configuracoes", "u1")[0].meta_semanal, 500); assert.equal(a.json("metaSemanal"), 500); a.fechar();
});
test("outra conta já estava no aparelho ao abrir o app: ela abre no espaço dela e o da primeira não muda", async () => {
  const { s, a } = await sincronizado(); const ls = { ...copia(a), "movix:sessao": JSON.stringify(s.usuario("u2")) }; a.fechar();
  const b = await criarApp({ servidor: s, seed: ls, idb: a.idb }); assert.equal(b.ev("MovixEspaco.nome"), "u2"); assert.deepEqual(ids(b), []); await espera(2800);
  assert.equal(s.linhas("movimentacoes", "u2").length, 0); b.fechar();
});
test("sair e entrar na MESMA conta: continua sincronizando sozinho, sem pergunta", async () => {
  const { s, a } = await sincronizado(); a.ev("encerrarSessaoLocal()"); await excluir(a, "m00002"); await entrar(a, s, "u1"); await a.sincronizarAgora();
  assert.equal(a.ev("podeSincronizar()"), true); assert.ok(nuvem(s, "m00002").deleted_at); assert.equal(a.dialogos.length, 0); a.fechar();
});
test("histórico ilegível ou vazio: reativar reúne tudo, sem excluir nada na nuvem", async () => {
  for (const estrago of ["estadoSync.snapshot = null", "estadoSync.ultimoPull = {}", "estadoSync.v = 99"]) {
    const { s, a } = await sincronizado();
    await pausar(a); await excluir(a, "m00002"); a.ev(estrago);
    await ativar(a);
    assert.equal(nuvem(s, "m00002").deleted_at, null, estrago); assert.equal(ids(a).length, 4, estrago);
    a.fechar();
  }
});

/* ---------- Mensagem ---------- */
test("sincronização que não consegue gravar no aparelho diz a causa certa", async () => {
  const a = await criarApp();
  const frase = (causa) => a.ev("traduzirErroSync(erroSemEspaco(" + causa + "))");
  assert.match(frase("{ codigo: 'tempo_esgotado' }"), /demorou demais/); assert.doesNotMatch(frase("{ codigo: 'tempo_esgotado' }"), /espaço/);
  assert.match(frase("{ name: 'QuotaExceededError' }"), /Sem espaço/); assert.match(frase(""), /Sem espaço/);
  assert.match(frase("{ codigo: 'versao_antiga' }"), /desatualizada/); assert.doesNotMatch(frase("{ name: 'Qualquer' }"), /espaço/);
  for (const c of ["", "{ codigo: 'tempo_esgotado' }"]) assert.match(frase(c), /nada foi apagado da nuvem/);
  a.fechar();
});

/* ---------- Registros que uma versão antiga tirou da lista ---------- */
// "Versão antiga": regrava a lista direto no localStorage, sem marca de exclusão
async function depoisDaAntiga(a, tirar, op = {}) {
  await a.quieto();
  const ls = { ...copia(a), ...(op.ls || {}) };
  Object.entries(tirar).forEach(([k, fora]) => { ls[k] = JSON.stringify(JSON.parse(ls[k]).filter((x) => !fora.includes(x.id)).map(({ _m, ...x }) => x)); });
  a.fechar();
  return criarApp({ servidor: op.servidor || a.servidor, seed: ls, idb: a.idb });
}
const $ = (a, id) => a.w.document.getElementById(id);
const caixas = (a) => [...a.w.document.querySelectorAll("#listaSumidos input")];

test("abrir depois da versão antiga: nada é excluído sozinho; o app pergunta e o padrão é manter", async () => {
  const a = await criarApp({ seed: { ...SEED_BASE(), [MOVS]: lista(10) } });
  const b = await depoisDaAntiga(a, { [MOVS]: ["m00003"] });
  assert.equal(ids(b).length, 10); assert.equal($(b, "blocoSumidos").hidden, false);
  b.ev("abrirSumidos()");
  assert.equal(caixas(b).length, 1); assert.equal(caixas(b)[0].checked, false); assert.match($(b, "listaSumidos").textContent, /x3.*R\$/);
  await b.ev("aoConcluirSumidos()");
  assert.equal(ids(b).length, 10); assert.equal($(b, "blocoSumidos").hidden, true); assert.equal(b.ls("movix:sumidos"), null);
  const c = await depoisDaAntiga(b, {});
  assert.equal($(c, "blocoSumidos").hidden, true, "perguntou de novo"); c.fechar();
});
test("abrir depois da versão antiga: só o que a pessoa marca é excluído, e não volta ao reabrir", async () => {
  const a = await criarApp({ seed: { ...SEED_BASE(), [MOVS]: lista(10) } });
  const b = await depoisDaAntiga(a, { [MOVS]: ["m00003", "m00005"] });
  b.ev("abrirSumidos()"); caixas(b).find((c) => /m00003/.test(c.dataset.chaves)).checked = true;
  await b.ev("aoConcluirSumidos()"); await b.quieto();
  assert.ok(!ids(b).includes("m00003") && ids(b).includes("m00005"));
  const c = await depoisDaAntiga(b, {});
  assert.ok(!ids(c).includes("m00003")); assert.equal($(c, "blocoSumidos").hidden, true); c.fechar();
});
test("registro e lançamento ligados que sumiram juntos são uma pergunta só e saem juntos", async () => {
  const at = { id: "a1", nome: "Corte", data: "2026-11-10", precoTabela: 40, desconto: 0, valor: 40, servicoId: null };
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:atendimentos": [at], [MOVS]: [mov(1), { ...mov(2), valor: 40, origem: { tipo: "servico", id: "a1" } }] } });
  const b = await depoisDaAntiga(a, { [MOVS]: ["m00002"], "motograna:atendimentos": ["a1"] });
  b.ev("abrirSumidos()"); assert.equal(caixas(b).length, 1); caixas(b)[0].checked = true;
  await b.ev("aoConcluirSumidos()");
  assert.deepEqual(ids(b), ["m00001"]); assert.equal(b.json("extras.atendimentos.length"), 0); b.fechar();
});
test("lista que sumiu inteira ou ficou ilegível é perda: tudo volta, sem pergunta", async () => {
  for (const texto of [null, "{corrompido"]) {
    const a = await criarApp({ seed: { ...SEED_BASE(), [MOVS]: lista(6) } }); await a.quieto();
    const ls = copia(a); if (texto === null) delete ls[MOVS]; else ls[MOVS] = texto; a.fechar();
    const b = await criarApp({ seed: ls, idb: a.idb });
    assert.equal(ids(b).length, 6); assert.equal($(b, "blocoSumidos").hidden, true); b.fechar();
  }
});
test("uso normal nunca gera pergunta: criar, editar, excluir, fechar no meio e reabrir", async () => {
  let a = await criarApp({ seed: { ...SEED_BASE(), [MOVS]: lista(6) } });
  for (let i = 0; i < 4; i++) {
    a.ev("movimentacoes.push(" + JSON.stringify(mov(20 + i)) + "); salvarDados()"); await excluir(a, "m0000" + (i + 1));
    a.ev("movimentacoes[0].valor = " + (90 + i) + "; salvarDados()");            // sem esperar a confirmação
    const ls = copia(a); a.fechar(); a = await criarApp({ seed: ls, idb: a.idb });
    assert.equal(a.ls("movix:sumidos"), null); assert.equal(ids(a).length, 6);
  }
  a.fechar();
});
test("muitos registros sumidos: aviso de possível perda", async () => {
  const a = await criarApp({ seed: { ...SEED_BASE(), [MOVS]: lista(10) } });
  const b = await depoisDaAntiga(a, { [MOVS]: ["m00001", "m00002", "m00003"] });
  b.ev("abrirSumidos()"); assert.equal($(b, "alertaSumidos").hidden, false); b.fechar();
});
test("a versão antiga sincronizou: ativar espera a resposta, e o que foi excluído sai também da nuvem", async () => {
  const { s, a } = await sincronizado(10); await a.quieto();
  const sync = JSON.stringify({ ...a.lsJson("movix:sync"), ultimaSync: 12345 });
  const b = await depoisDaAntiga(a, { [MOVS]: ["m00003", "m00004"] }, { ls: { "movix:sync": sync } });
  assert.equal(b.json("estadoSync.ativo"), false);
  await b.ev("ativarSincronizacao()");
  assert.equal(b.json("estadoSync.ativo"), false, "ativou com a pergunta aberta"); assert.ok($(b, "dlgSumidos").hasAttribute("open"));
  caixas(b).find((c) => /m00003/.test(c.dataset.chaves)).checked = true;
  await b.ev("aoConcluirSumidos()"); await b.quieto();
  await ativar(b);
  assert.ok(nuvem(s, "m00003").deleted_at, "voltou da nuvem"); assert.equal(nuvem(s, "m00004").deleted_at, null);
  assert.ok(!ids(b).includes("m00003") && ids(b).includes("m00004")); b.fechar();
});
test("excluído na pergunta, mas editado em outro aparelho: vale a edição", async () => {
  const { s, a } = await sincronizado(10); await a.quieto();
  const b = await depoisDaAntiga(a, { [MOVS]: ["m00003"] }, { ls: { "movix:sync": JSON.stringify({ ...a.lsJson("movix:sync"), ultimaSync: 12345 }) } });
  mudarNuvem(s, "m00003", { valor: 888 });
  b.ev("abrirSumidos()"); caixas(b)[0].checked = true; await b.ev("aoConcluirSumidos()"); await ativar(b);
  assert.equal(nuvem(s, "m00003").deleted_at, null); assert.equal(b.json("movimentacoes.find((m) => m.id === 'm00003').valor"), 888); b.fechar();
});

/* ---------- Abastecimento esquecido ---------- */
const fuel = (id, ini, fim, litros, extra = {}) => ({ id, data: "2026-11-10", veiculoId: "v1", kmInicial: ini, kmFinal: fim, distancia: fim - ini, litros, consumo: Math.round((fim - ini) / litros * 100) / 100, preco: 6, custo: litros * 6, ...extra });
async function abastecer(a, km, litros, valor) {
  $(a, "kmCombDespesa").value = km; $(a, "litrosCombDespesa").value = litros; $(a, "valorAbastecimento").value = valor; $(a, "dataAbastecimento").value = "2026-11-12";
  await a.ev("aoRegistrarAbastecimento({ preventDefault() {} })"); await a.quieto();
  return $(a, "mensagemAbastecimento").textContent;
}
const comFuel = (l, op = {}) => criarApp({ seed: { ...SEED_BASE(), "motograna:combustivel": l }, ...op });
test("abastecimento esquecido entra entre dois, e a distância total não muda", async () => {
  const a = await comFuel([fuel("c1", 800, 1000, 5), fuel("c2", 1000, 1300, 10)]);
  assert.match(await abastecer(a, 1150, 4, 24), /registrado/);
  const c = a.json("extras.combustivel.slice().sort((x, y) => x.kmFinal - y.kmFinal)");
  assert.deepEqual(c.map((x) => [x.kmInicial, x.kmFinal, x.distancia]), [[800, 1000, 200], [1000, 1150, 150], [1150, 1300, 150]]);
  assert.equal(c[2].consumo, 15); assert.equal(c[2].custo, 60); assert.equal(c[2].litros, 10);
  assert.ok(a.dialogos.some((d) => /esqueceu/.test(d))); assert.equal(a.json("movimentacoes.length"), 1); a.fechar();
});
test("abastecimento esquecido: recusar a pergunta não grava nada; KM repetido é recusado", async () => {
  const a = await comFuel([fuel("c1", 1000, 1300, 10)], { confirmar: () => false });
  await abastecer(a, 1150, 4, 24); assert.equal(a.json("extras.combustivel.length"), 1); assert.equal(a.json("extras.combustivel[0].kmInicial"), 1000);
  assert.match(await abastecer(a, 1300, 4, 24), /Já existe/); a.fechar();
});
test("abastecimento antes do primeiro: o campo do KM inicial aparece", async () => {
  const a = await comFuel([fuel("c1", 1000, 1300, 10)]);
  assert.match(await abastecer(a, 900, 4, 24), /KM inicial de referência/); assert.equal($(a, "kmInicialCombDespesa").closest("div").hidden, false);
  $(a, "kmInicialCombDespesa").value = 700; assert.match(await abastecer(a, 900, 4, 24), /registrado/);
  assert.deepEqual(a.json("extras.combustivel.map((c) => [c.kmInicial, c.kmFinal])"), [[1000, 1300], [700, 900]]); a.fechar();
});

/* ---------- Editar ---------- */
async function salvar(a, nome, id, valores) {
  a.ev((nome === "movimentacoes" ? "editarMovimentacao('" + id + "')" : "editarRegistro('" + nome + "', '" + id + "')"));
  Object.entries(valores).forEach(([k, v]) => { $(a, "editar-" + k).value = v; });
  await a.ev("aoSalvarEdicao({ preventDefault() {} })"); await a.quieto();
  return $(a, "msgEditar").textContent;
}
const comOrigem = (tipo, id, extra = {}) => ({ ...mov(1), id: "mo", origem: { tipo, id }, ...extra });
test("editar movimentação comum: muda só o que foi pedido, sincroniza e valida", async () => {
  const { s, a } = await sincronizado(2);
  assert.match(await salvar(a, "movimentacoes", "m00001", { valor: "0" }), /maior que zero/); assert.notEqual(a.json("movimentacoes.find((m) => m.id === 'm00001').valor"), 0);
  assert.equal(await salvar(a, "movimentacoes", "m00001", { valor: "45.5", descricao: "Certo" }), ""); await a.sincronizarAgora();
  assert.deepEqual([nuvem(s, "m00001").valor, nuvem(s, "m00001").descricao], [45.5, "Certo"]); assert.equal(ids(a).length, 2); assert.equal(nuvem(s, "m00002").valor, a.json("movimentacoes.find((m) => m.id === 'm00002').valor"));
  a.fechar();
});
test("editar abastecimento pelo Financeiro ou pela Garagem muda os dois lados e o trecho seguinte", async () => {
  const seed = { ...SEED_BASE(), "motograna:combustivel": [fuel("c1", 1000, 1200, 10), fuel("c2", 1200, 1400, 10)], [MOVS]: [comOrigem("combustivel", "c1", { tipo: "despesa", categoria: "Combustível", valor: 60 })] };
  const a = await criarApp({ seed });
  a.ev("editarMovimentacao('mo')"); assert.match($(a, "tituloEditar").textContent, /abastecimento/); assert.equal($(a, "notaEditar").hidden, false);
  assert.match(await salvar(a, "combustivel", "c1", { kmFinal: 1400 }), /menor que o do abastecimento seguinte/); assert.match(await salvar(a, "combustivel", "c1", { kmFinal: 1000 }), /maior que o início/);
  assert.equal(await salvar(a, "combustivel", "c1", { kmFinal: 1250, custo: 75, data: "2026-11-11" }), "");
  const [c1, c2] = a.json("extras.combustivel"), m = a.json("movimentacoes[0]");
  assert.deepEqual([c1.distancia, c1.consumo, c1.preco, c2.kmInicial, c2.distancia, c2.consumo], [250, 25, 7.5, 1250, 150, 15]); assert.deepEqual([m.valor, m.data], [75, "2026-11-11"]); a.fechar();
});
test("editar manutenção: valor que vira zero tira a despesa; valor que nasce cria uma só", async () => {
  const man = { id: "x1", tipo: "Outra", descricao: "Freio", valor: 50, km: 900, data: "2026-11-01", veiculoId: "v1", proxKm: 1900 };
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:manutencoes": [man], [MOVS]: [comOrigem("manutencao", "x1", { tipo: "despesa", categoria: "Manutenção veicular", valor: 50 })] } });
  await salvar(a, "manutencoes", "x1", { valor: 0 }); assert.equal(a.json("movimentacoes.length"), 0);
  await salvar(a, "manutencoes", "x1", { valor: 80, proxKm: "" }); await salvar(a, "manutencoes", "x1", { valor: 90, descricao: "Pastilha" });
  const m = a.json("movimentacoes"); assert.equal(m.length, 1); assert.equal(m[0].valor, 90); assert.match(m[0].descricao, /^Pastilha/); assert.equal(a.json("extras.manutencoes[0].proxKm === undefined"), true); a.fechar();
});
test("editar turno: ganho lançado acompanha; duração medida só muda se o horário mudar", async () => {
  const t = { id: "t1", data: "2026-11-05", inicio: "08:00", fim: "12:00", minutos: 200, pausaMin: 30, ganhos: 100, entregas: 5, registro: "automático", veiculoId: "v1" };
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:turnos": [t, { ...t, id: "t2" }], [MOVS]: [comOrigem("turno", "t1", { valor: 100, categoria: "Outros" })] } });
  await salvar(a, "movimentacoes", "mo", { ganhos: 130 });
  assert.equal(a.json("extras.turnos[0].minutos"), 200); assert.equal(a.json("extras.turnos[0].ganhos"), 130); assert.deepEqual(a.json("[movimentacoes[0].valor, movimentacoes[0].categoria]"), [130, "Outros"]);
  await salvar(a, "turnos", "t2", { inicio: "22:00", fim: "02:00" }); assert.equal(a.json("extras.turnos[1].minutos"), 210); assert.equal(a.json("movimentacoes.length"), 1, "lançou ganho sem pedido"); a.fechar();
});
test("editar atendimento: ganho, desconto e brinde continuam coerentes", async () => {
  const at = { id: "a1", nome: "Corte", data: "2026-11-10", precoTabela: 40, desconto: 0, valor: 40, servicoId: null, recebido: false };
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:atendimentos": [at, { ...at, id: "a2", valor: 0, brinde: true, recebido: undefined }], [MOVS]: [comOrigem("servico", "a1", { valor: 40, categoria: "Serviço prestado" })] } });
  await salvar(a, "movimentacoes", "mo", { valor: 30 });
  assert.deepEqual(a.json("[extras.atendimentos[0].valor, extras.atendimentos[0].desconto, extras.atendimentos[0].recebido, movimentacoes[0].valor]"), [30, 10, false, 30]);
  a.ev("editarRegistro('atendimentos', 'a2')"); assert.equal($(a, "editar-valor"), null); a.fechar();
});
test("ganho de atendimento editado em outro aparelho: o atendimento acompanha e nada volta atrás", async () => {
  const at = { id: "a1", nome: "Corte", data: "2026-11-10", precoTabela: 60, desconto: 20, valor: 40, servicoId: null }, s = new SupabaseFake();
  const a = await appLogado(s, "u1", { seed: { "motograna:atendimentos": [at], [MOVS]: [comOrigem("servico", "a1", { descricao: "Corte", valor: 40, data: "2026-11-10", categoria: "Serviço prestado" })] } });
  const par = () => a.json("[extras.atendimentos[0].nome, extras.atendimentos[0].valor, extras.atendimentos[0].desconto, extras.atendimentos[0].data, movimentacoes[0].descricao, movimentacoes[0].valor, movimentacoes[0].data]");
  await a.ocioso(); await a.sincronizarAgora(); mudarNuvem(s, "mo", { valor: 50, data: "2026-11-12", descricao: "Corte e barba" }); await a.sincronizarAgora();
  assert.deepEqual(par(), ["Corte e barba", 50, 10, "2026-11-12", "Corte e barba", 50, "2026-11-12"]); assert.equal(a.lsJson("motograna:atendimentos")[0].valor, 50);
  assert.equal(await salvar(a, "atendimentos", "a1", { nome: "Barba" }), ""); await a.sincronizarAgora(); assert.deepEqual([nuvem(s, "mo").valor, nuvem(s, "mo").descricao], [50, "Barba"]); a.fechar();
});
test("valor menor que meio centavo é recusado em vez de virar zero", async () => {
  const seed = { ...SEED_BASE(), "motograna:combustivel": [fuel("c1", 1000, 1200, 10)], [MOVS]: [comOrigem("combustivel", "c1", { tipo: "despesa", categoria: "Combustível", valor: 60 })] };
  const a = await criarApp({ seed }), antes = a.json("[extras.combustivel, movimentacoes]");
  assert.match(await salvar(a, "combustivel", "c1", { custo: "0.004" }), /menor valor é 0,01/); assert.match(await salvar(a, "combustivel", "c1", { litros: "0.001" }), /menor valor é 0,01/);
  assert.deepEqual(a.json("[extras.combustivel, movimentacoes]"), antes); assert.equal(await salvar(a, "combustivel", "c1", { custo: "0.01" }), ""); assert.equal(a.json("movimentacoes[0].valor"), 0.01);
  a.ev("campoDescricao.value = 'x'; campoValor.value = '0.004'"); assert.match(a.ev("atualizarCategorias(); validarFormulario()"), /maior que zero/); a.fechar();
});
test("editar: falha ao gravar não muda nem a origem nem o Financeiro; registro mudado em outra janela não é sobrescrito", async () => {
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:combustivel": [fuel("c1", 1000, 1200, 10)], [MOVS]: [comOrigem("combustivel", "c1", { tipo: "despesa", categoria: "Combustível", valor: 60 })] } });
  a.ev("var gravarReal = MovixRegistro.gravar; MovixRegistro.gravar = async () => { throw { codigo: 'tempo_esgotado' }; }");
  assert.match(await salvar(a, "combustivel", "c1", { custo: 99 }), /demorou/); assert.deepEqual(a.json("[extras.combustivel[0].custo, movimentacoes[0].valor]"), [60, 60]);
  a.ev("MovixRegistro.gravar = gravarReal; editarRegistro('combustivel', 'c1'); extras.combustivel[0].custo = 61; salvarExtras('combustivel')");
  await a.ev("aoSalvarEdicao({ preventDefault() {} })"); assert.match($(a, "msgEditar").textContent, /mudou em outra janela/); assert.equal(a.json("extras.combustivel[0].custo"), 61); a.fechar();
});

/* ---------- Histórico em partes ---------- */
test("histórico: 10 e depois 50 por vez, sem esconder nada dos totais", async () => {
  const a = await criarApp({ seed: { ...SEED_BASE(), [MOVS]: lista(120) } }), n = () => $(a, "listaHistorico").querySelectorAll(".item").length;
  assert.equal(n(), 10); assert.equal($(a, "maisHistorico").hidden, false); assert.match($(a, "contagemHistorico").textContent, /10 de 120/);
  a.ev("mostrarMaisHistorico()"); assert.equal(n(), 60); a.ev("mostrarMaisHistorico(); mostrarMaisHistorico()"); assert.equal(n(), 120); assert.equal($(a, "maisHistorico").hidden, true);
  assert.equal(a.json("calcularTotais().ganhos"), lista(120).reduce((s, m) => s + m.valor, 0)); a.fechar();
});

/* ---------- Trava de vendas ---------- */
test("trava de vendas: desligada, barra compra, teste grátis e código, mesmo com o servidor respondendo", async () => {
  const a = await criarApp({ sessao: new SupabaseFake().usuario("u1") }); let pedidos = 0;
  a.ev("MOVIX_CONFIG.vendas = false");
  a.ev(fs.readFileSync(path.join(RAIZ, "planos.js"), "utf8")); a.w.fetch = async () => { pedidos++; throw new Error("rede"); }; await espera(30); pedidos = 0;
  for (const c of ["iniciarTeste()", "resgatarCodigo('X')", "assinar('mensal')", "comprarPlay('mensal')"]) { const f = c.split("(")[0]; if (a.ev("typeof MovixPlanos." + f) !== "function") continue; const r = await a.ev("MovixPlanos." + c); assert.equal(r.ok, false, c); assert.match(r.mensagem, /em breve/, c); }
  assert.equal(pedidos, 0); ["blocoAssinar", "blocoAssinarPlay", "blocoTestePremium", "blocoFundador"].forEach((id) => assert.equal($(a, id).hidden, true, id)); assert.equal($(a, "assinarIndisponivel").hidden, false); a.fechar();
});

test("raiz e www iguais nos arquivos novos", () => { ["editar.js", "copias.js"].forEach((n) => assert.equal(fs.readFileSync(path.join(RAIZ, n), "utf8"), fs.readFileSync(path.join(RAIZ, "www", n), "utf8"))); });
