/* Busca de 29/12 (5ª): lembrete de manutenção que se renova, km com dígito a mais, Desempenho com os mesmos dias e mensagem da importação. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const texto = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return texto(d); };
const com = (seed, f, opcoes = {}) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, ...opcoes, seed: { ...SEED_BASE(), ...seed } }), $ = (id) => a.w.document.getElementById(id);
  try { await f(a, $); } finally { a.fechar(); }
};
const enviar = async (a, f) => { await a.ev(f + "({ preventDefault() {} })"); await a.quieto(); };
const oleo = (extra) => ({ id: "x1", tipo: "Troca de óleo", descricao: "Troca de óleo", valor: 50, km: 400, data: dia(-91), veiculoId: "v1", ...extra });

test("'Já fiz, registrar' marca o próximo aviso com o mesmo intervalo, e o lembrete não some", com({ "motograna:manutencoes": [oleo({ proxKm: 900, proxData: dia(-1) })] }, async (a, $) => {
  $("listaLembretes").querySelector(".gar-feita").click();
  assert.deepEqual(["kmManut", "lembreteKm", "lembreteData"].map((c) => $(c).value), ["1000", "500", dia(90)]);
  $("valorManut").value = "60"; await enviar(a, "aoSalvarManutencao");
  const nova = a.json("extras.manutencoes[1]"); assert.deepEqual([nova.proxKm, nova.proxData], [1500, dia(90)]);
  assert.match($("listaLembretes").textContent, /faltam 500 km.*Em dia/);
}));

test("lembrete só por km não inventa data, e o intervalo de outro serviço não fica no formulário", com({ "motograna:manutencoes": [oleo({ proxKm: 900 })] }, (a, $) => {
  $("lembreteData").value = dia(5); $("listaLembretes").querySelector(".gar-feita").click();
  assert.deepEqual([$("lembreteKm").value, $("lembreteData").value], ["500", ""]);
}));

let responder = false;
test("km com um dígito a mais pede confirmação na manutenção e no abastecimento; o normal não pergunta", com({}, async (a, $) => {
  const manut = async (km) => { $("valorManut").value = "0"; $("kmManut").value = km; $("dataManut").value = dia(0); await enviar(a, "aoSalvarManutencao"); };
  await manut("10500"); assert.equal(a.dialogos.length, 0); assert.equal(a.ev("extras.manutencoes.length"), 1);
  await manut("105000"); assert.match(a.dialogos[0], /94\.500 km acima/); assert.equal(a.ev("extras.manutencoes.length"), 1); assert.match($("mensagemManut").textContent, /Nada foi registrado/);
  Object.entries({ kmCombDespesa: "106000", litrosCombDespesa: "10", valorAbastecimento: "60", kmInicialCombDespesa: "10500", dataAbastecimento: dia(0) }).forEach(([k, v]) => { $(k).value = v; });
  await enviar(a, "aoRegistrarAbastecimento"); assert.equal(a.dialogos.length, 2); assert.equal(a.ev("extras.combustivel.length + movimentacoes.length"), 0);
  responder = true; await enviar(a, "aoRegistrarAbastecimento"); assert.equal(a.ev("extras.combustivel.length"), 1);
}, { confirmar: () => responder }));

test("Desempenho compara a semana e o mês com os mesmos dias do período anterior", com({}, (a, $) => {
  const h = new Date(), fimAntes = new Date(h.getFullYear(), h.getMonth(), 0), igual = new Date(fimAntes.getFullYear(), fimAntes.getMonth(), Math.min(h.getDate(), fimAntes.getDate()));
  a.ev("movimentacoes = " + JSON.stringify([[100, dia(0)], [40, texto(igual)], ...(igual < fimAntes ? [[900, texto(fimAntes)]] : [])].map(([valor, data], i) => ({ id: "m" + i, tipo: "ganho", categoria: "Outros", descricao: "x", valor, data }))) + "; renderizarDesempenho()");
  const linha = [...$("blocoDesempenho").querySelectorAll("p")].map((p) => p.textContent.replace(/\s/g, " ")).find((t) => t.startsWith("Mês x mesmos dias"));
  assert.match(linha, /R\$ 100,00 \(antes R\$ 40,00\) ▲ 150%/);
}));

test("importar um backup sem movimentações diz que os outros registros entraram", com({}, async (a, $) => {
  const pacote = { movimentacoes: [], clientes: [{ id: "c1", nome: "Ana" }, { id: "c2", nome: "Bia" }] };
  const importar = async () => { $("mensagemBackup").textContent = ""; a.w.pacoteTeste = new a.w.File([JSON.stringify(pacote)], "b.json"); a.ev("importarBackup(pacoteTeste)"); for (let i = 0; i < 200 && !$("mensagemBackup").textContent; i++) await a.espera(10); return $("mensagemBackup").textContent; };
  assert.match(await importar(), /^0 movimentações importadas\. Também entraram 2 registros das outras telas/);
  assert.doesNotMatch(await importar(), /Também/);          // de novo: nada novo entrou
}));
