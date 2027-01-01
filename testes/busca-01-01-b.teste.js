/* Busca de 01/01 (26ª): data que ainda não chegou no registro do que já aconteceu (em janeiro, "30/12" com o ano novo). App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, espera, veic } = require("./_app");
const HOJE = new Date(), txt = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"), dia = (n) => txt(new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() + n));
const br = (t) => t.split("-").reverse().join("/"), FUTURO = dia(300), ANO_ANTES = (Number(FUTURO.slice(0, 4)) - 1) + FUTURO.slice(4), PERGUNTA = new RegExp("^" + br(FUTURO) + " ainda não chegou\\.");
const SEED = { "motograna:veiculos": [veic()], "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } }, "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 40 }], "motograna:clientes": [{ id: "c1", nome: "Ana" }] };
const com = async (confirmar, f, seed = {}) => { const a = await criarApp({ carregarSync: false, confirmar, seed: { ...SEED, ...seed } }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const enviar = async (a, f) => { f.dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await espera(20); await a.quieto(); await espera(20); };
const mudar = (a, c, v, tipo = "input") => { c.value = v; c.dispatchEvent(new a.w.Event(tipo, { bubbles: true })); };
const FORMS = [
  ["formMovimentacao", "data", (a, $) => { $("valor").value = "25"; }, "movimentacoes.length"],
  ["formAtendimento", "atendData", (a, $) => mudar(a, $("atendServico"), "s1", "change"), "extras.atendimentos.length"],
  ["formAbastecimento", "dataAbastecimento", (a, $) => { $("kmCombDespesa").value = "1200"; $("litrosCombDespesa").value = "5"; $("valorAbastecimento").value = "30"; }, "extras.combustivel.length"],
  ["formManutencao", "dataManut", (a, $) => { $("valorManut").value = "50"; $("kmManut").value = "1100"; }, "extras.manutencoes.length"],
  ["formDespesaVeiculo", "despVeicData", (a, $) => { $("despVeicValor").value = "15"; }, "movimentacoes.length"],
  ["formTurno", "dataTurno", (a, $) => { $("inicioTurno").value = "08:00"; $("fimTurno").value = "12:00"; $("ganhosTurno").value = "90"; $("entregasTurno").value = "9"; }, "extras.turnos.length"]
];

for (const [form, campo, preencher, quantos] of FORMS) test(form + ": data que não chegou pergunta; Cancelar não grava e Confirmar grava", () => {
  let resposta = false;
  return com(() => resposta, async (a, $) => {
    preencher(a, $); $(campo).value = FUTURO;
    await enviar(a, $(form));
    assert.equal(a.json(quantos), 0); assert.equal(a.dialogos.length, 1); assert.match(a.dialogos[0], PERGUNTA);
    if (!ANO_ANTES.endsWith("-02-29")) assert.ok(a.dialogos[0].includes("Se foi em " + br(ANO_ANTES)), a.dialogos[0]);
    assert.match($("toast").textContent, /Confira a data/);
    resposta = true; await enviar(a, $(form));
    assert.equal(a.json(quantos), 1); assert.equal(a.dialogos.length, 2);
  });
});

test("data de hoje ou que já passou não pergunta, e o aviso diz o dia", () => com(false, async (a, $) => {
  for (const [form, campo, preencher, quantos] of FORMS.slice(1, 4)) { preencher(a, $); $(campo).value = dia(-1); await enviar(a, $(form)); assert.equal(a.json(quantos), 1, form); }
  assert.equal($("mensagemAbastecimento").textContent.split("!")[0], "Abastecimento registrado em " + br(dia(-1)));
  assert.equal($("mensagemManut").textContent, "Manutenção registrada em " + br(dia(-1)) + "!"); assert.deepEqual(a.dialogos, []);
}));

test("vários lançamentos adiantados no mesmo dia: pergunta uma vez só; outra data pergunta de novo", () => com(true, async (a, $) => {
  for (const [v, d] of [["10", FUTURO], ["20", FUTURO], ["30", dia(301)]]) { $("valor").value = v; $("data").value = d; await enviar(a, $("formMovimentacao")); }
  assert.equal(a.json("movimentacoes.length"), 3); assert.equal(a.dialogos.length, 2);
}));

test("editar: só pergunta quando a data muda para uma que não chegou", () => com(false, async (a, $) => {
  a.ev("editarRegistro('movimentacoes', 'm1')"); $("editar-valor").value = "35"; await enviar(a, $("formEditar"));
  assert.equal(a.json("movimentacoes[0].valor"), 35); assert.deepEqual(a.dialogos, []);
  a.ev("editarRegistro('movimentacoes', 'm2')"); $("editar-data").value = FUTURO; await enviar(a, $("formEditar"));
  assert.equal(a.json("movimentacoes[1].data"), dia(-1)); assert.equal(a.dialogos.length, 1); assert.match($("msgEditar").textContent, /Confira a data/);
}, { "motograna:movimentacoes": [{ id: "m1", descricao: "Extra", tipo: "ganho", categoria: "Outros", valor: 30, data: FUTURO }, { id: "m2", descricao: "Extra", tipo: "ganho", categoria: "Outros", valor: 30, data: dia(-1) }] }));

test("marcar na agenda e o lembrete da manutenção continuam aceitando datas futuras sem perguntar", () => com(false, async (a, $) => {
  mudar(a, $("agServico"), "s1", "change"); mudar(a, $("agCliente"), "c1", "change"); $("agData").value = dia(5); $("agHora").value = "10:00"; await enviar(a, $("formAgenda"));
  assert.equal(a.json("extras.agenda.length"), 1);
  a.ev("editarRegistro('agenda', extras.agenda[0].id)"); $("editar-data").value = dia(6); await enviar(a, $("formEditar")); assert.equal(a.json("extras.agenda[0].data"), dia(6));
  $("valorManut").value = "50"; $("kmManut").value = "1100"; $("lembreteData").value = dia(60); await enviar(a, $("formManutencao"));
  assert.equal(a.json("extras.manutencoes.length"), 1); assert.deepEqual(a.dialogos, []);
}));
