/* C1: regras de conflito entre abas (22/12/2026). Código real do registro.js e do script.js sobre o modelo de _abas_simuladas.js; o Chromium real é
   coberto por abas_chromium.js e registro_chromium.js.
   MOVIX_CASOS=20000 aumenta o número de cenários aleatórios; MOVIX_SEMENTE=n muda o sorteio. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { navegador, sorteio, LISTA, CAIXA } = require("./_abas_simuladas");
const base = () => ["a", "b", "c"].map((id) => ({ id, valor: 1 }));
const duas = async (o) => { const n = navegador(base(), o); return [n, await n.abrir(), await n.abrir()]; };
/* Repete o caso com muitas ordens de entrega e com o relógio normal, parado e saltando */
function emVariasOrdens(nome, caso) {
  test(nome, async () => { for (const relogio of ["normal", "parado", "louco"]) for (let s = 1; s <= 60; s++) { const rnd = sorteio(s); try { await caso({ relogio, rnd }, rnd); } catch (e) { e.message = `relógio ${relogio}, ordem ${s}: ` + e.message; throw e; } } });
}
const iguais = async (nav, esperado) => nav.abas.filter((a) => a.viva).concat(await nav.abrir()).forEach((a) => Object.entries(esperado).forEach(([id, v]) => assert.equal(a.valor(id), v, "aba " + a.n + ", registro " + id)));

for (const ms of [50, 1900, 2500, 60000]) emVariasOrdens("editar e a outra aba desfazer após " + ms + " ms: vale o desfazer, sem laço", async (o) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); await n.assentar(); n.passar(ms); b.editar("a", 1); await n.assentar(); await iguais(n, { a: 1, b: 1 }); assert.ok(n.gravacoes < 12, "gravações: " + n.gravacoes); });
emVariasOrdens("exclusão x edição que não a viu: a edição fica, nas duas ordens", async (o, r) => {
  const [n, a, b] = await duas(o); if (r.chance(0.5)) { a.excluir("a"); b.editar("a", 22); } else { b.editar("a", 22); a.excluir("a"); } await n.assentar(); await iguais(n, { a: 22, b: 1 }); });
emVariasOrdens("edita e exclui numa aba, edita na outra sem ver: fica a edição que a exclusão não viu", async (o) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); a.excluir("a"); b.editar("a", 22); await n.assentar(); await iguais(n, { a: 22 }); });
emVariasOrdens("exclusão que VIU a edição vale, mesmo com cópias antigas ainda chegando", async (o, r) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); a.editar("a", 12); await n.assentar(); b.excluir("a"); for (let i = r.ate(3); i > 0; i--) a.atrasada() && await a.receber(); a.editar("b", 5); await n.assentar(); await iguais(n, { a: null, b: 5 }); });
emVariasOrdens("as duas abas excluem o que cada uma viu: não volta", async (o) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); b.editar("a", 22); a.excluir("a"); b.excluir("a"); await n.assentar(); await iguais(n, { a: null }); });
emVariasOrdens("duas edições simultâneas do mesmo registro: vale a última CONFIRMADA, em todas as abas", async (o) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); b.editar("a", 22); await n.assentar(); const v = n.ordem.get(11) > n.ordem.get(22) ? 11 : 22; await iguais(n, { a: v }); });
emVariasOrdens("edição feita depois de a gravação da outra estar no aparelho: vale a última", async (o) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); while (b.pos < n.log.length) b.receberEspelho(); b.editar("a", 22); await n.assentar(); await iguais(n, { a: 22 }); });
emVariasOrdens("registros diferentes, abas ocupadas por muito tempo: nada se perde", async (o) => {
  const [n, a, b] = await duas(o); for (let i = 1; i <= 5; i++) { a.editar("a", 10 + i); b.editar("b", 20 + i); n.passar(9000); } a.criar("d", 4); b.criar("e", 5); await n.assentar(); await iguais(n, { a: 15, b: 25, c: 1, d: 4, e: 5 }); });
emVariasOrdens("a aba fecha logo depois de gravar e a gravação dela é coberta: a outra recupera", async (o) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); a.excluir("c"); b.editar("b", 22); a.fechar(); await n.assentar(); await iguais(n, { a: 11, b: 22, c: null }); });
emVariasOrdens("exclusão seguida de nova criação do mesmo registro: a nova fica e a antiga não volta", async (o) => {
  const [n, a, b] = await duas(o); a.excluir("a"); b.editar("b", 3); a.criar("a", 77); await n.assentar(); await iguais(n, { a: 77, b: 3 }); b.excluir("a"); await n.assentar(); await iguais(n, { a: null }); b.criar("a", 78); await n.assentar(); await iguais(n, { a: 78 }); });
emVariasOrdens("valor da nuvem recebido por uma aba não apaga a edição que a outra ainda não enviou", async (o, r) => {
  const [n, a, b] = await duas(o); const x = () => a.editar("a", 500, true), y = () => b.editar("a", 22); if (r.chance(0.5)) { x(); y(); } else { y(); x(); } await n.assentar(); await iguais(n, { a: 22 }); });
emVariasOrdens("exclusão vinda da nuvem x edição local que não a viu: a edição fica", async (o) => {
  const [n, a, b] = await duas(o); a.excluir("a", true); b.editar("a", 22); await n.assentar(); await iguais(n, { a: 22 }); });
emVariasOrdens("operações repetidas e avisos repetidos ou antigos não mudam nada nem geram gravação", async (o, r) => {
  const [n, a, b] = await duas(o); a.editar("a", 11); b.excluir("b"); a.excluir("c"); a.criar("c", 9); await n.assentar(); const antes = n.gravacoes, copia = n.log.slice();
  for (let i = 0; i < 40; i++) { const m = copia[r.ate(copia.length)]; if (m.v === null) continue; for (const x of [a, b]) { x.ctx.__k = m.k; x.ctx.__v = m.v; x.ev("chegou(__k, __v)"); } }
  assert.equal(n.gravacoes, antes); await iguais(n, { a: 11, b: null, c: 9 }); });
emVariasOrdens("aba aberta no meio da disputa chega ao mesmo resultado", async (o, r) => {
  const [n, a, b] = await duas(o); a.excluir("a"); b.editar("b", 22); for (let i = r.ate(6); i > 0; i--) { const x = [a, b][r.ate(2)]; if (x.atrasada()) await x.receber(); } await n.abrir(); await n.assentar(); await iguais(n, { a: null, b: 22 }); });

emVariasOrdens("as DUAS abas fecham no mesmo instante, antes de uma saber da outra: nada se perde ao reabrir", async (o) => {
  let [n, a, b] = await duas(o); a.editar("a", 11); a.criar("d", 4); b.editar("b", 22); a.fechar(); b.fechar(); await n.abrir(); await n.assentar(); await iguais(n, { a: 11, b: 22, c: 1, d: 4 });
  [n, a, b] = await duas(o); a.editar("a", 11); await n.assentar(); a.excluir("a"); b.excluir("c"); a.fechar(); b.fechar(); await n.abrir(); await n.assentar(); await iguais(n, { a: null, b: 1, c: null }); });
emVariasOrdens("aba ocupada: ela editou antes, mas confirmou depois; vale a última confirmada, não a mais rápida", async (o, r) => {
  const [n, a, b] = await duas(o), [x, y] = r.chance(0.5) ? [a, b] : [b, a]; for (let i = 0; i < 5; i++) x.editar("a", 10 + i); y.editar("a", 22); await y.confirmar(); for (let i = r.ate(5); i > 0; i--) y.atrasada() && await y.receber(); await x.confirmar(); await n.assentar(); await iguais(n, { a: 14 });
  y.editar("b", 30); for (let i = 0; i < 5; i++) x.editar("b", 40 + i); await x.confirmar(); await y.confirmar(); await n.assentar(); await iguais(n, { a: 14, b: 30 }); });
emVariasOrdens("operações do usuário: só aparecem confirmadas; a última confirmada vale", async (o) => {
  const [n, a, b] = await duas(o); assert.equal(await a.editarConfirmando("a", 11), ""); assert.equal(await b.editarConfirmando("a", 22), ""); assert.equal(await a.excluirConfirmando("c"), ""); assert.equal(await b.criarConfirmando("d", 4), "");
  a.fechar(); b.fechar(); await iguais(n, { a: 22, c: null, d: 4, b: 1 }); });
emVariasOrdens("caixa de saída: 40 abas fecham sem confirmar; nada se perde nem fica para trás", async (o) => {
  const n = navegador(base(), o); for (let i = 0; i < 12; i++) { const x = await n.abrir(); x.editar("a", 100 + i); if (i === 5) x.excluir("b"); x.criar("n" + i, 1000 + i); x.fechar(); }
  await iguais(n, { a: 111, b: null, c: 1, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["n" + i, 1000 + i])) }); const x = n.abas.at(-1); assert.equal([...n.disco.keys()].filter((k) => k.startsWith(CAIXA)).length, 0, "sobrou caixa " + x.n); });
test("5.000 registros novos numa aba que fecha antes de confirmar, com a lista coberta pela outra: voltam todos", async () => {
  const [n, a, b] = await duas({}); a.ev('for (let i = 0; i < 5000; i++) lista().push({ id: "g" + i, valor: 5 }); salvar()'); b.editar("a", 2); a.fechar(); b.fechar();
  const c = await n.abrir(); assert.equal(c.json("lista().length"), 5003); assert.equal(c.valor("a"), 2); });
test("operação que falhou não volta pela outra aba, nem fechando a aba em seguida", async () => {
  for (let s = 1; s <= 60; s++) for (const falha of ["lista", "banco"]) for (const fecha of [false, true]) { const rnd = sorteio(s), n = navegador(base(), { rnd }), a = await n.abrir(), b = await n.abrir();
    const erro = await a.usuario(`lista()[0].valor = 99; lista().push({ id: "novo", valor: 1 }); movimentacoes = lista().filter((x) => x.id !== "b");`, falha);
    assert.match(erro, /Nada foi alterado/); assert.deepEqual([a.valor("a"), a.valor("b"), a.valor("novo")], [1, 1, null]); if (fecha) a.fechar(); await n.assentar(); assert.equal(b.valor("a"), 1); await iguais(n, { a: 1, b: 1, novo: null }); } });
test("mudança do próprio app com o banco falhando: fica na fila e entra quando ele volta", async () => {
  const n = navegador(base()), a = await n.abrir(), b = await n.abrir(); n.idb.falhar = (loja) => loja === "operacoes"; a.editar("a", 7); await a.confirmar(); assert.ok(!n.ordem.has(7)); assert.ok(a.timers.some((t) => t.ms <= 5000), "não reagendou");
  a.criar("d", 8); await a.confirmar(); n.idb.falhar = null; await n.assentar(); assert.ok(n.ordem.has(7) && n.ordem.has(8)); assert.equal(b.valor("a"), 7); await iguais(n, { a: 7, d: 8 }); });
test("aparelho cheio: a operação é recusada ANTES de publicar qualquer parte", async () => {
  const n = navegador(base()), a = await n.abrir(), b = await n.abrir(), antes = n.disco.get(LISTA), de = n.log.length; n.espaco = 5000;
  assert.match(await a.usuario(`lista()[0].valor = 99; extras.objetivos.push({ id: "x", t: "y".repeat(9000) }); gravarLista("objetivos");`), /Nada foi alterado/);
  assert.ok(!n.log.slice(de).some((m) => m.k === LISTA), "publicou parte da operação"); assert.equal(n.disco.get(LISTA), antes); assert.ok(!n.ordem.has(99)); await n.assentar(); await iguais(n, { a: 1 }); assert.equal(b.valor("a"), 1); assert.ok(![...n.disco.keys()].some((k) => k.startsWith(CAIXA)));
});
test("formato: registros antigos não são regravados com versão; a versão não aparece para o app; formato antigo é lido", async () => {
  const n = navegador(base()), a = (await n.abrir()); a.criar("d", 4); assert.equal(n.disco.get(LISTA), JSON.stringify([...base(), { id: "d", valor: 4 }]));
  a.editar("a", 2); const l = JSON.parse(n.disco.get(LISTA)); assert.deepEqual(l.map((x) => Boolean(x._v)), [true, false, false, false]); assert.deepEqual(a.json("lista()"), [{ id: "a", valor: 2 }, { id: "b", valor: 1 }, { id: "c", valor: 1 }, { id: "d", valor: 4 }]);
  const ruim = (await navegador([{ id: "a", valor: 1, _v: 7 }, { id: "b", valor: 2, _v: { d: "x" } }, { id: "c", valor: 3, _v: null }]).abrir()); assert.deepEqual(ruim.json("lista()"), [{ id: "a", valor: 1 }, { id: "b", valor: 2 }, { id: "c", valor: 3 }]);
});
test("registro editado por uma versão ANTIGA do app (mantém o _v sem entender): vale o que está na lista", async () => {
  for (const v of [0, 100, 9, 500]) { const n = navegador(base()), a = (await n.abrir()); a.editar("a", 10); a.fechar(); n.disco.set(LISTA, n.disco.get(LISTA).replace('"valor":10', '"valor":' + v)); const b = (await n.abrir()); (await n.assentar()); assert.equal(b.valor("a"), v); }
});
test("a versão não cresce sem limite: 200 sessões editando o mesmo registro", async () => {
  const n = navegador(base()); for (let i = 0; i < 200; i++) { const a = (await n.abrir()); a.editar("a", i + 10); a.fechar(); }
  assert.ok(n.disco.get(LISTA).length < 1500, "tamanho: " + n.disco.get(LISTA).length); assert.equal((await n.abrir()).valor("a"), 209);
});

/* Aleatório: cada edição tem valor único, então dá para saber o que cada operação tinha visto (tudo o que já tinha chegado à aba, mesmo que
   na tela aparecesse a edição que venceu). O resultado tem de ser uma edição que
   ninguém substituiu depois de ver, ou a exclusão, se nenhuma edição escapou dela. */
async function cenario(semente, relogio) {
  const rnd = sorteio(semente), n = navegador(base(), { rnd, relogio }), ids = ["a", "b", "c"], hist = {}, passos = []; ids.forEach((i) => { hist[i] = [{ v: 1, viu: new Set() }]; });
  for (let i = 2 + rnd.ate(2); i > 0; i--) await n.abrir();
  let prox = 10; const viu = new Map();       // aba -> id -> operações observadas
  const conhece = (a, id) => { const v = a.valor(id); const reg = v === null ? null : hist[id].find((h) => h.v === v); return { v, reg }; };
  for (let k = 2 + rnd.ate(9); k > 0; k--) {
    const vivas = n.abas.filter((a) => a.viva), a = vivas[rnd.ate(vivas.length)], id = ids[rnd.ate(3)], { v, reg } = conhece(a, id), nuvem = rnd.chance(0.15), chave = a.n + id;
    if (v !== null && rnd.chance(0.1) && !hist[id].some((h) => h.desfeita)) {      // operação que falhou (espelho cheio ou banco): não pode deixar rastro em nenhuma aba
      const u = prox++, visto = [reg, ...reg.viu, ...(viu.get(chave) || [])]; hist[id].push({ v: u, viu: new Set(visto), desfeita: true }); passos.push(`${a.n}:${id}=${u}DESFEITA`);
      assert.match(await a.usuario(`lista().find((x) => x.id === "${id}").valor = ${u};`, rnd.chance(0.5) ? "lista" : "banco"), /Nada foi alterado/); assert.notEqual(a.valor(id), u, passos.join(" "));      // (o valor pode ter mudado por uma confirmação de outra aba)
    } else if (v !== null) {
      if (rnd.chance(0.25)) await a.confirmar();
      const { v, reg } = conhece(a, id); if (v === null) continue;      // confirmar pode ter trazido a mudança de outra aba
      const usuario = rnd.chance(0.3), passado = new Set([...(viu.get(chave) || []), reg, ...reg.viu, ...hist[id].filter((h) => a.entregues.has(h.v))]);
      if (rnd.chance(0.3)) { const op = { v: null, viu: passado, exclusao: true }; hist[id].push(op); viu.set(chave, new Set([...passado, op])); usuario ? assert.equal(await a.excluirConfirmando(id), "") : a.excluir(id, nuvem); passos.push(`${a.n}:-${id}${usuario ? "u" : ""}`); }
      else { const op = { v: prox++, viu: passado, nuvem: nuvem && !usuario }; hist[id].push(op); viu.set(chave, new Set([...passado, op])); usuario ? assert.equal(await a.editarConfirmando(id, op.v), "") : a.editar(id, op.v, nuvem); passos.push(`${a.n}:${id}=${op.v}${usuario ? "u" : nuvem ? "n" : ""}`); }
    } else if (rnd.chance(0.5)) { const op = { v: prox++, viu: new Set(viu.get(chave) || []), nuvem: false, criacao: true }; hist[id].push(op); viu.set(chave, new Set([...op.viu, op])); a.criar(id, op.v); passos.push(`${a.n}:+${id}=${op.v}`); }
    if (rnd.chance(0.12) && vivas.length > 1) { a.fechar(); passos.push("fecha " + a.n); }
    if (rnd.chance(0.12)) { await n.abrir(); passos.push("abre"); }
    for (let e = rnd.ate(8); e > 0; e--) { const x = n.abas[rnd.ate(n.abas.length)]; if (x.atrasada()) { await x.receber(); } }
    n.passar(rnd.ate(6000));
  }
  const texto = `semente ${semente}, relógio ${relogio}: ${passos.join(" ")}`; let total;
  try { total = await n.assentar(); } catch (e) { throw new Error(texto + " => " + e.message); }
  const vivas = n.abas.filter((a) => a.viva); vivas.push(await n.abrir()); total += await n.assentar();
  ids.forEach((id) => {
    const vs = vivas.map((a) => a.valor(id)); assert.equal(new Set(vs).size, 1, `${texto} => ${id} diferente entre abas: ${vs}`);
    const reais = hist[id].filter((h) => !h.desfeita), edicoes = reais.filter((h) => !h.exclusao), livres = edicoes.filter((e) => !reais.some((h) => h.viu.has(e)));
    assert.ok(!hist[id].some((h) => h.desfeita && h.v === vs[0]), `${texto} => ${id}: voltou o valor desfeito ${vs[0]}`);
    if (vs[0] === null) assert.equal(livres.length, 0, `${texto} => ${id}: edição perdida ${livres.map((e) => e.v)}`);
    else { assert.ok(livres.some((e) => e.v === vs[0]), `${texto} => ${id}: ficou ${vs[0]}, já substituído ou excluído; esperado um de ${livres.map((e) => e.v)}`);
      if (livres.some((e) => !e.nuvem)) assert.ok(!livres.find((e) => e.v === vs[0]).nuvem, `${texto} => ${id}: a nuvem cobriu uma edição local`);
      const f = livres.some((e) => !e.nuvem) ? livres.filter((e) => !e.nuvem) : livres, ultima = f.reduce((x, y) => (n.ordem.get(y.v) > n.ordem.get(x.v) ? y : x));
      assert.equal(vs[0], ultima.v, `${texto} => ${id}: não é a última confirmada (${f.map((e) => e.v + "@" + n.ordem.get(e.v))})`); }
  });
  return total;
}
const CASOS = Number(process.env.MOVIX_CASOS) || 2000, SEMENTE = Number(process.env.MOVIX_SEMENTE) || 1;
for (const relogio of (process.env.MOVIX_RELOGIO || "normal,parado,louco").split(",")) test(`${CASOS} cenários aleatórios, relógio ${relogio}`, async () => { for (let s = 0; s < CASOS; s++) await cenario(SEMENTE * 1e6 + s, relogio); });
