/* Busca de 01/01/2027, 21h30: emoji cortado no meio. Um emoji ocupa duas posições do texto; com a metade que sobrava, o banco recusava o
   registro ("invalid input syntax for type json", conferido no Postgres) e ele nunca chegava à nuvem; o botão do WhatsApp parava. App real no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, appLogado, veic } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const SOLTA = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]|\u0000/;
const servidor = () => { const s = new SupabaseFake(), recusa = (l) => (SOLTA.test(JSON.stringify(Object.values(l)).replace(/\\u(d[89a-f][0-9a-f]{2}|0000)/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))) ? "invalid input syntax for type json" : null);
  ["movimentacoes", "manutencoes", "registros_negocio"].forEach((t) => { s.validadores[t] = recusa; }); return s; };
const sincronizar = async (a) => { await a.sincronizarAgora(); await a.quieto(); };
// "Revisão geral da moto com troca de óleo • Moto da firma 🏍️🏍️…": a posição 60 cai no meio de um emoji
const MOTO = "Moto da firma 🏍️🏍️🏍️", SERVICO = "Revisão geral da moto com troca de óleo";

test("manutenção em veículo com emoji no nome: a despesa chega à nuvem e ao outro aparelho", async () => {
  const srv = servidor(), a = await appLogado(srv, "u1", { seed: { "motograna:veiculos": [veic("v1", { apelido: MOTO })] } }), b = await appLogado(srv, "u1"), $ = (id) => a.w.document.getElementById(id);
  try {
    await sincronizar(a);
    $("tipoManut").value = "Outra"; $("descManut").value = SERVICO; $("valorManut").value = "120"; $("kmManut").value = "1000"; $("dataManut").value = "2026-12-20";
    await a.ev("aoSalvarManutencao({ preventDefault() {} })"); await a.quieto();
    const m = a.json("movimentacoes")[0]; assert.ok(m, "despesa lançada"); assert.ok(!SOLTA.test(m.descricao), JSON.stringify(m.descricao));
    await sincronizar(a); assert.equal(srv.linhas("movimentacoes", "u1").length, 1); assert.equal(a.ev("contarPendencias()"), 0);
    await sincronizar(b); assert.equal(b.json("movimentacoes")[0].valor, 120);
  } finally { a.fechar(); b.fechar(); }
});
test("registro antigo que já ficou com meio emoji também sobe, e não fica sendo reenviado", async () => {
  const srv = servidor(), a = await appLogado(srv, "u1", { seed: { "motograna:movimentacoes": [{ id: "m1", tipo: "despesa", categoria: "Outros", descricao: "Festa \ud83c", valor: 50, data: "2026-12-20" }] } });
  try {
    await sincronizar(a); const l = srv.linhas("movimentacoes", "u1"); assert.equal(l.length, 1); assert.equal(l[0].descricao.trim(), "Festa");
    await sincronizar(a); const envios = srv.count("POST"); await sincronizar(a); await sincronizar(a); assert.equal(srv.count("POST"), envios); assert.equal(a.ev("contarPendencias()"), 0);
  } finally { a.fechar(); }
});
test("cortar não parte emoji, e o link do WhatsApp abre mesmo com texto antigo defeituoso", async () => {
  const a = await criarApp({ carregarSync: false, backup: null });
  try {
    assert.equal(a.ev("cortar('ab💇', 3)"), "ab"); assert.equal(a.ev("cortar('ab💇', 4)"), "ab💇"); assert.equal(a.ev("semMeioEmoji('a\\u0000b\\udc87c')"), "abc");
    const abertos = []; a.w.open = (u) => abertos.push(u);
    a.ev("abrirNoWhats('11999998888', 'Oi, Ana \\ud83d')"); assert.match(abertos[0], /text=Oi%2C%20Ana/);
    const nome = "Progressiva com hidratação e escova completa para festa 💇💇"; assert.equal(nome.length, 60);
    assert.ok(!SOLTA.test(a.ev("tituloDoOrcamento({ itens: [{ nome: " + JSON.stringify(nome.slice(1)) + " }, { nome: 'b' }] })")));
  } finally { a.fechar(); }
});
