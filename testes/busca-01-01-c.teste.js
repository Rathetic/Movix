/* Busca de 01/01 (3ª rodada): o valor do abastecimento no outro aparelho. O banco refaz o valor com o preço do litro arredondado;
   o app acerta pelo lançamento ligado, que guarda o que foi pago. App real em dois aparelhos (jsdom) e servidor simulado. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { appLogado, veic } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const centavos = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
// O gatilho abastecimentos_calcular do banco: distância, litros e valor saem das outras colunas
function servidor() {
  const srv = new SupabaseFake(), antes = srv.aoGravar.bind(srv);
  srv.aoGravar = (tabela, linhas) => { antes(tabela, linhas); if (tabela === "abastecimentos") linhas.forEach((l) => { const km = l.km_final - l.km_inicial; l.distancia = centavos(km); l.litros = centavos(km / l.consumo_km_l); l.custo = centavos(km / l.consumo_km_l * l.preco_litro); }); };
  return srv;
}
const com = (f) => async () => {
  const srv = servidor(), abertos = [], abrir = async (seed = {}) => { const a = await appLogado(srv, "u1", { seed }); abertos.push(a); return a; };
  try { await f(srv, abrir); } finally { abertos.forEach((a) => a.fechar()); }
};
const ciclo = async (...as) => { for (const a of as) { await a.sincronizarAgora(); await a.quieto(); } };
const abastecer = async (a, km, litros, valor) => {
  const $ = (id) => a.w.document.getElementById(id);
  $("kmCombDespesa").value = km; $("litrosCombDespesa").value = litros; $("valorAbastecimento").value = valor; $("dataAbastecimento").value = "2026-12-20";
  await a.ev("aoRegistrarAbastecimento({ preventDefault() {} })"); await a.quieto();
};

test("o outro aparelho mostra o valor pago no abastecimento, não o refeito pelo banco", com(async (srv, abrir) => {
  const a = await abrir({ "motograna:veiculos": [veic("v1", { kmAtual: 1000 })] }), b = await abrir();
  await ciclo(a); await abastecer(a, "1500", "50", "294.3"); await ciclo(a);
  assert.equal(srv.linhas("abastecimentos", "u1")[0].custo, 294.5, "o banco guarda com a diferença do arredondamento");
  await ciclo(b);
  assert.equal(b.json("extras.combustivel")[0].custo, 294.3); assert.equal(b.json("movimentacoes")[0].valor, 294.3);
  assert.equal(JSON.parse(b.ls("motograna:combustivel"))[0].custo, 294.3, "gravado");
  const envios = srv.count("POST"); await ciclo(b, a, b); assert.equal(srv.count("POST"), envios, "acertar não vira envio"); assert.equal(b.ev("contarPendencias()"), 0);
}));
test("quem já tinha o valor com diferença é acertado na próxima sincronização; editar só centavos chega ao outro aparelho", com(async (srv, abrir) => {
  const a = await abrir({ "motograna:veiculos": [veic("v1", { kmAtual: 1000 })] }), b = await abrir();
  await ciclo(a); await abastecer(a, "1500", "50", "294.3"); await ciclo(a, b);
  b.ev("aplicandoRemoto = true; extras.combustivel[0].custo = 294.5; salvarExtras('combustivel', true); aplicandoRemoto = false"); await b.quieto(); await ciclo(b);
  assert.equal(b.json("extras.combustivel")[0].custo, 294.3);
  a.ev("gravarOuDesfazer(() => EDITORES.combustivel.gravar(extras.combustivel[0], { data: '2026-12-20', kmFinal: 1500, litros: 50, custo: 294.4 }))"); await a.quieto(); await ciclo(a, b);
  assert.equal(b.json("extras.combustivel")[0].custo, 294.4); assert.equal(b.json("movimentacoes")[0].valor, 294.4);
}));
test("diferença maior que a do arredondamento, ou abastecimento sem lançamento, fica como está", com(async (srv, abrir) => {
  const abast = (id, custo, km) => ({ id, data: "2026-12-10", veiculoId: "v1", kmInicial: km, kmFinal: km + 300, consumo: 30, preco: 6, distancia: 300, litros: 10, custo });
  const a = await abrir({ "motograna:combustivel": [abast("c1", 60, 1000), abast("c2", 60.01, 1300)], "motograna:movimentacoes": [{ id: "m1", descricao: "Combustível", tipo: "despesa", categoria: "Combustível", valor: 75, data: "2026-12-10", origem: { tipo: "combustivel", id: "c1" } }] });
  await ciclo(a);
  assert.deepEqual(a.json("extras.combustivel").map((c) => c.custo), [60, 60.01]);
}));
