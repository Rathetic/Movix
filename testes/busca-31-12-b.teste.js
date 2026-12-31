/* Busca de 31/12 (18ª): fontes de recebimento (calculadora, tarifa que sobrava no cadastro, editar fonte e pagamento). App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const el = (a, id) => a.w.document.getElementById(id);
const LOJA = (mais) => ({ id: "f1", nome: "Loja", dataInicio: "2026-12-20", ativa: true, padrao: true, atividade: "entrega", tipo: "propria", tarifa: { fixo: 20, valores: [8] }, ...mais });
const abrir = (mais) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:perfil": { profissao: "motoboy" }, "motograna:fontes": [LOJA()], ...mais } });
const digitar = (a, campo, v) => { campo.value = v; campo.dispatchEvent(new a.w.Event("input", { bubbles: true })); };
const qtd = (a, box = "calcTurno") => el(a, box).querySelector(".calc-qtd");
async function editar(a, nome, id, valores) {
  a.ev(`editarRegistro("${nome}", "${id}")`);
  Object.entries(valores).forEach(([k, v]) => { el(a, "editar-" + k).value = v; });
  await a.ev("aoSalvarEdicao({ preventDefault() {} })");
  return el(a, "msgEditar").textContent;
}

test("calculadora: apagar ou errar a quantidade tira o total antigo; o digitado à mão fica", async () => {
  const a = await abrir();
  try {
    a.ev("atualizarTela()");
    const campos = () => [el(a, "ganhosTurno").value, el(a, "entregasTurno").value];
    digitar(a, qtd(a), "10"); assert.deepEqual(campos(), ["100", "10"]);
    digitar(a, qtd(a), ""); assert.deepEqual(campos(), ["", ""]);
    digitar(a, qtd(a), "10"); digitar(a, qtd(a), "1,5"); assert.deepEqual(campos(), ["", ""]);
    digitar(a, qtd(a), "10"); digitar(a, el(a, "ganhosTurno"), "130"); digitar(a, qtd(a), "");
    assert.deepEqual(campos(), ["130", ""]);
  } finally { a.fechar(); }
});

test("resumo do turno: calculadora com erro não registra o turno com ganho zero", async () => {
  const a = await abrir({ "motograna:turnoEncerrado": { id: "t1", inicio: Date.now() - 7200000, fim: Date.now(), pausaMin: 0, veiculoId: "v1", fonteId: "f1", atividade: "entrega" } });
  try {
    a.ev("abrirResumoTurno()");
    digitar(a, qtd(a, "calcResumo"), "1,5");
    await a.ev("registrarTurnoEncerrado(true)");
    assert.equal(a.ev("extras.turnos.length"), 0); assert.match(el(a, "msgResumo").textContent, /calculadora/);
    digitar(a, qtd(a, "calcResumo"), "5");
    await a.ev("registrarTurnoEncerrado(true)");
    assert.deepEqual(a.json("extras.turnos.map((t) => [t.ganhos, t.entregas])"), [[60, 5]]);
  } finally { a.fechar(); }
});

test("cadastrar fonte limpa a tarifa do formulário", async () => {
  const a = await abrir();
  try {
    el(a, "fonteNome").value = "Outra"; el(a, "fonteInicio").value = "2026-12-20"; el(a, "fonteCalc").checked = true; el(a, "fonteFixo").value = "30";
    a.ev("adicionarCampoTarifa()"); [...el(a, "fonteTarifas").children].forEach((c, i) => { c.value = String(9 + i); });
    await a.ev("aoCriarFonte({ preventDefault() {} })");
    assert.deepEqual(a.json("extras.fontes[1].tarifa"), { fixo: 30, valores: [9, 10] });
    assert.equal(el(a, "fonteFixo").value, ""); assert.deepEqual([...el(a, "fonteTarifas").children].map((c) => c.value), [""]);
  } finally { a.fechar(); }
});

test("editar fonte: tarifa nova na calculadora, turnos antigos iguais e data que muda o saldo", async () => {
  const a = await abrir({
    "motograna:turnos": [{ id: "t1", data: "2026-12-10", inicio: "08:00", fim: "10:00", minutos: 120, ganhos: 50, entregas: 5, pausaMin: 0, registro: "manual", veiculoId: "v1" }],
    "motograna:turnoFontes": [{ id: "t1", fonteId: "f1" }],
    "motograna:movimentacoes": [{ id: "m1", descricao: "Ganhos do turno", tipo: "ganho", categoria: "Entrega particular", valor: 50, data: "2026-12-10", origem: { tipo: "turno", id: "t1" } }]
  });
  try {
    a.ev("atualizarTela()"); digitar(a, qtd(a), "10");
    assert.equal(a.ev("saldoDaFonte(extras.fontes[0]).saldo"), 0);
    assert.match(el(a, "listaSaldosFontes").textContent, /50,00 de turnos anteriores não entram/);
    assert.equal(await editar(a, "fontes", "f1", { nome: "Loja Nova", dataInicio: "2026-12-01", fixo: "", valor0: "9,50", valor1: "12" }), "");
    assert.deepEqual(a.json("extras.fontes[0]"), LOJA({ nome: "Loja Nova", dataInicio: "2026-12-01", tarifa: { fixo: 0, valores: [9.5, 12] } }));
    assert.equal(a.lsJson("motograna:fontes")[0].nome, "Loja Nova");
    assert.equal(a.ev("saldoDaFonte(extras.fontes[0]).saldo"), 50); assert.equal(a.ev("extras.turnos[0].ganhos"), 50);
    assert.doesNotMatch(el(a, "listaSaldosFontes").textContent, /anteriores/);
    assert.equal(el(a, "ganhosTurno").value, ""); digitar(a, qtd(a), "10"); assert.equal(el(a, "ganhosTurno").value, "95");
    await editar(a, "fontes", "f1", { fixo: "", valor0: "", valor1: "" });
    assert.equal(a.ev("extras.fontes[0].tarifa"), undefined); assert.equal(el(a, "calcTurno").hidden, true);
    assert.match(await editar(a, "fontes", "f1", { fixo: "10" }), /ao menos um valor/);
  } finally { a.fechar(); }
});

test("editar fonte: nome repetido é recusado e plataforma não troca de nome", async () => {
  const a = await abrir({ "motograna:fontes": [LOJA(), LOJA({ id: "f2", nome: "Bar", padrao: undefined }), { id: "f3", nome: "iFood", dataInicio: "2026-12-20", ativa: true, atividade: "entrega", tipo: "plataforma", codigo: "ifood" }] });
  try {
    assert.match(await editar(a, "fontes", "f2", { nome: "loja" }), /Já existe/);
    a.ev('editarRegistro("fontes", "f3")');
    assert.equal(el(a, "editar-nome"), null); assert.equal(el(a, "editar-fixo"), null); assert.ok(el(a, "editar-dataInicio"));
  } finally { a.fechar(); }
});

test("editar pagamento da fonte acerta o saldo sem criar ganho", async () => {
  const a = await abrir({ "motograna:pagamentosFonte": [{ id: "p1", fonteId: "f1", valor: 500, data: "2026-12-22", observacao: "semana" }] });
  try {
    assert.match(await editar(a, "pagamentosFonte", "p1", { data: "2026-12-01" }), /anterior ao início/);
    assert.equal(await editar(a, "pagamentosFonte", "p1", { valor: "50", data: "2026-12-23", observacao: "" }), "");
    assert.deepEqual(a.json("extras.pagamentosFonte"), [{ id: "p1", fonteId: "f1", valor: 50, data: "2026-12-23" }]);
    assert.equal(a.ev("saldoDaFonte(extras.fontes[0]).recebido"), 50); assert.equal(a.ev("movimentacoes.length"), 0);
  } finally { a.fechar(); }
});
