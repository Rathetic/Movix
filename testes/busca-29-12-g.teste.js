/* Busca de 29/12 (7ª): virada do dia com o app aberto, preço novo no formulário, turno encerrado que não se perde e cliente excluído. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const texto = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return texto(d); };
const com = (seed, f, opcoes = {}) => async () => {
  const a = await criarApp({ carregarSync: false, backup: null, comTelas: true, ...opcoes, seed: { ...SEED_BASE(), ...seed } }), $ = (id) => a.w.document.getElementById(id);
  try { await f(a, $); } finally { a.fechar(); }
};
const enviar = async (a, f) => { await a.ev(f + "({ preventDefault() {} })"); await a.quieto(); };
// O relógio do app anda um dia e a pessoa volta para a tela
const amanhecer = (a) => a.ev("{ const D = Date; Date = class extends D { constructor(...x) { x.length ? super(...x) : super(D.now() + 86400000); } static now() { return D.now() + 86400000; } }; document.dispatchEvent(new Event('visibilitychange')); }");
const DATAS = ["data", "atendData", "despVeicData", "dataAbastecimento", "dataManut", "dataTurno", "pagData"];
const CORTE = { id: "s1", nome: "Corte", preco: 40, ativo: true };

test("app aberto de um dia para o outro: os formulários vazios passam para hoje e o resumo do dia recomeça", com({}, async (a, $) => {
  a.ev("movimentacoes.push({ id: 'm1', tipo: 'ganho', categoria: 'Outros', descricao: 'x', valor: 100, data: '" + dia(0) + "' }); atualizarTela()");
  assert.match($("olaLucro").textContent, /100,00/);
  amanhecer(a);
  assert.deepEqual(DATAS.map((id) => $(id).value), DATAS.map(() => dia(1)));
  assert.match($("olaLucro").textContent, /0,00/); assert.doesNotMatch($("olaLucro").textContent, /100/);
}));

test("virada do dia: o que estava sendo preenchido e a data escolhida pela pessoa não mudam", com({}, async (a, $) => {
  $("valor").value = "50"; $("dataManut").value = dia(-3);
  amanhecer(a);
  assert.deepEqual([$("data").value, $("dataManut").value, $("atendData").value], [dia(0), dia(-3), dia(1)]);
}));

test("preço novo do serviço vale no próximo atendimento, sem precisar escolher o serviço de novo", com({ "motograna:servicos": [CORTE] }, async (a, $) => {
  assert.equal($("atendPreco").value, "40");
  $("reajustePct").value = "25"; $("reajusteArredondar").value = "1"; await a.ev("aplicarReajuste()"); await a.quieto();
  assert.deepEqual(["atendPreco", "atendValor"].map((c) => $(c).value), ["50", "50"]);
  $("atendPreco").value = "70"; $("atendValor").value = "65";          // combinado com o cliente: não se mexe
  a.ev("extras.servicos[0].preco = 80; renderizarServicos()");
  assert.deepEqual(["atendPreco", "atendValor"].map((c) => $(c).value), ["70", "65"]);
}));

test("preço novo também chega ao formulário da Agenda", com({ "motograna:servicos": [CORTE] }, async (a, $) => {
  assert.equal($("agPreco").value, "40");
  a.ev("extras.servicos[0].preco = 50; renderizarAgenda()"); assert.equal($("agPreco").value, "50");
  $("agPreco").value = "45"; a.ev("extras.servicos[0].preco = 60; renderizarAgenda()"); assert.equal($("agPreco").value, "45");
}));

const inicio = new Date(); inicio.setDate(inicio.getDate() - 1); inicio.setHours(9, 0, 0, 0);
const ENCERRADO = { id: "t1", inicio: inicio.getTime(), fim: inicio.getTime() + 4 * 3600000, pausaMin: 30, veiculoId: "v1", kmAuto: 12.5 };
const guardado = (a) => a.lsJson("motograna:turnoEncerrado");

test("'Preencher no formulário' guarda o turno até ele ser registrado", com({ "motograna:turnoEncerrado": ENCERRADO }, async (a, $) => {
  a.ev("abrirResumoTurno()"); $("btnResumoFormulario").click(); await a.quieto();
  assert.equal(guardado(a).id, "t1"); assert.equal($("btnResumoTurno").hidden, false);      // fechar o app agora não perde nada
  $("ganhosTurno").value = "90"; $("entregasTurno").value = "5"; await enviar(a, "aoSalvarTurno");
  const t = a.json("extras.turnos"); assert.equal(t.length, 1); assert.deepEqual([t[0].id, t[0].minutos, t[0].km, t[0].registro], ["t1", 210, 12.5, "automático"]);
  assert.equal(guardado(a), null); assert.equal($("btnResumoTurno").hidden, true);
}));

test("registrar pelo resumo depois de preencher o formulário não deixa o turno pronto para entrar duas vezes", com({ "motograna:turnoEncerrado": ENCERRADO }, async (a, $) => {
  a.ev("abrirResumoTurno()"); $("btnResumoFormulario").click(); await a.quieto();
  a.ev("abrirResumoTurno()"); $("ganhosResumo").value = "90"; $("entregasResumo").value = "5"; await a.ev("registrarTurnoEncerrado(false)"); await a.quieto();
  $("ganhosTurno").value = "90"; $("entregasTurno").value = "5"; await enviar(a, "aoSalvarTurno");
  assert.equal(a.ev("extras.turnos.length"), 1);
}));

test("outro turno registrado à mão não gasta o encerrado nem herda a pausa dele", com({ "motograna:turnoEncerrado": ENCERRADO }, async (a, $) => {
  a.ev("abrirResumoTurno()"); $("btnResumoFormulario").click(); await a.quieto();
  Object.entries({ dataTurno: dia(-5), inicioTurno: "14:00", fimTurno: "16:00", ganhosTurno: "30", entregasTurno: "2" }).forEach(([k, v]) => { $(k).value = v; });
  await enviar(a, "aoSalvarTurno");
  assert.deepEqual(a.json("extras.turnos.map((t) => [t.minutos, t.pausaMin, t.id === 't1'])"), [[120, 0, false]]);
  assert.equal(guardado(a).id, "t1");
}));

test("excluir o cliente tira o nome dele de Recebimentos na hora", com({ "motograna:clientes": [{ id: "c1", nome: "Zuleica" }], "motograna:atendimentos": [{ id: "a1", servicoId: null, clienteId: "c1", nome: "Corte", data: dia(0), precoTabela: 40, desconto: 0, valor: 40, recebido: false }] }, async (a) => {
  const tela = () => a.ev("[...document.querySelectorAll('[data-pagina=recebimentos]')].map((e) => e.textContent).join()");
  assert.match(tela(), /Zuleica/); await a.ev("excluirCliente('c1')"); await a.quieto(); assert.doesNotMatch(tela(), /Zuleica/);
}));
