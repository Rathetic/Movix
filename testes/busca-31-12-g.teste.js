/* Busca de 31/12 (23ª): clientes com o mesmo nome, exclusão de cliente que deve e horários que se repetem. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp } = require("./_app");
const HOJE = new Date(), dia = (n) => { const d = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const PERFIL = { "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: false } } };
const CLIENTES = [{ id: "j1", nome: "João", telefone: "11988887777" }, { id: "j2", nome: "Joao", telefone: "11955554444" }, { id: "m", nome: "Maria", telefone: "11900001111" }];
const at = (id, clienteId, valor, extra = {}) => ({ id, servicoId: null, clienteId, nome: "Corte", data: dia(-2), precoTabela: valor, desconto: 0, valor, ...extra });
const abrir = (seed, opcoes = {}) => criarApp({ carregarSync: false, seed: { ...PERFIL, "motograna:clientes": CLIENTES, ...seed }, ...opcoes });
const v = (a, id) => a.w.document.getElementById(id);
const textos = (a, id) => [...v(a, id).options].map((o) => o.textContent);

test("dois clientes com o mesmo nome aparecem com o telefone nas escolhas; os outros, só com o nome", async () => {
  const a = await abrir({ "motograna:atendimentos": [at("a1", "j2", 40)] });
  try {
    ["atendCliente", "agCliente"].forEach((id) => {
      const l = textos(a, id);
      assert.ok(l.includes("João • (11) 98888-7777"), id); assert.ok(l.includes("Joao • (11) 95555-4444"), id); assert.ok(l.includes("Maria"), id);
    });
    a.ev('editarRegistro("atendimentos", "a1")');
    assert.equal(v(a, "editar-cliente").selectedOptions[0].textContent, "Joao • (11) 95555-4444");
  } finally { a.fechar(); }
});

test("sem telefone, vale a observação; sem nada, diz que falta", async () => {
  const a = await abrir({ "motograna:clientes": [{ id: "a", nome: "Ana", observacao: "vizinha" }, { id: "b", nome: "Ana" }] });
  try { assert.deepEqual(a.json("opcoesDeCliente().map((x) => x[1]).sort()"), ["Ana • sem telefone", "Ana • vizinha"]); } finally { a.fechar(); }
});

test("orçamento do cliente com nome repetido continua ligado a ele, também depois de editado", async () => {
  const a = await abrir({ "motograna:clientes": CLIENTES.map((c) => (c.id === "j2" ? { ...c, nome: "João" } : c)) });
  try {
    a.ev('orcamentoParaCliente(extras.clientes.find((c) => c.id === "j2"))'); await a.espera(150);
    const li = a.w.document.querySelector("#orItens li");
    li.querySelector("[data-item=nome]").value = "Corte"; li.querySelector("[data-item=preco]").value = "50";
    const salvar = async () => { v(a, "formOrcamento").dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await a.espera(80); return a.json("extras.orcamentos.map((o) => [o.nome, o.clienteId, o.total])"); };
    assert.deepEqual(await salvar(), [["João", "j2", 50]]);
    a.ev("editarOrcamento(extras.orcamentos[0].id)");
    assert.deepEqual(await salvar(), [["João", "j2", 50]]);
    assert.match(a.json("mensagemDoOrcamento(extras.orcamentos[0])"), /Cliente: João\n/, "o telefone não vai na mensagem");
  } finally { a.fechar(); }
});

test("a receber: cada pessoa com a sua dívida, na tela e no Assistente", async () => {
  const deve = { recebido: false };
  const a = await abrir({ "motograna:clientes": CLIENTES.map((c) => (c.id === "j2" ? { ...c, nome: "João" } : c)), "motograna:atendimentos": [at("a1", "j1", 40, deve), at("a2", "j1", 10, deve), at("a3", "j2", 30, deve)] });
  try {
    const r = JSON.stringify(a.json('MovixAssistente.entender("quem me deve?", new Date())'));
    assert.match(r, /98888-7777[^\]}]*50,00/); assert.match(r, /95555-4444[^\]}]*30,00/);
    assert.match(v(a, "receberTudo").textContent, /João • \(11\) 98888-7777/);
    assert.match(v(a, "listaAtendAReceber").textContent, /95555-4444/);
  } finally { a.fechar(); }
});

test("excluir cliente avisa do que ele deve e dos horários marcados", async () => {
  const a = await abrir({ "motograna:atendimentos": [at("a1", "m", 80, { recebido: false })], "motograna:agenda": [{ id: "h1", data: dia(3), hora: "10:00", minutos: 30, nome: "Corte", servicoId: null, preco: 40, clienteId: "m" }] }, { confirmar: false });
  try {
    const excluir = (nome) => [...a.w.document.querySelectorAll("#listaClientes .btn-excluir")].find((b) => b.getAttribute("aria-label") === "Excluir " + nome).click();
    excluir("Maria"); excluir("João");
    assert.match(a.dialogos[0], /R\$\s80,00 a receber e 1 horário marcado neste nome/);
    assert.doesNotMatch(a.dialogos[1], /Atenção/);
    assert.equal(a.json("extras.clientes.length"), 3);
  } finally { a.fechar(); }
});

const horario = (id, n, extra = {}) => ({ id, data: dia(n), hora: "10:00", minutos: 30, nome: "Corte", servicoId: null, preco: 40, clienteId: "m", ...extra });
const SERIE = [horario("h1", 1), horario("h2", 8), horario("h3", 15), horario("outraHora", 8, { hora: "11:00" }), horario("outroCliente", 8, { clienteId: "j1" }), horario("outroDia", 9)];
const desmarcar = async (a) => { a.ev('mostrarDia("' + dia(1) + '")'); a.w.document.querySelector("#listaAgenda .btn-excluir").click(); await a.espera(80); return a.json("extras.agenda.map((h) => h.id)"); };

test("desmarcar um horário que se repete oferece desmarcar os próximos iguais", async () => {
  const a = await abrir({ "motograna:agenda": SERIE });
  try {
    assert.deepEqual(await desmarcar(a), ["outraHora", "outroCliente", "outroDia"]);
    assert.match(a.dialogos[1], /Maria tem mais 2 horários iguais a este/);
  } finally { a.fechar(); }
});

test("Cancelar na segunda pergunta desmarca só aquele", async () => {
  const a = await abrir({ "motograna:agenda": SERIE }, { confirmar: (t) => !/iguais a este/.test(t) });
  try { assert.deepEqual(await desmarcar(a), ["h2", "h3", "outraHora", "outroCliente", "outroDia"]); } finally { a.fechar(); }
});

test("horário sem repetição é desmarcado com uma pergunta só", async () => {
  const a = await abrir({ "motograna:agenda": [horario("h1", 1), horario("outroDia", 9)] });
  try { assert.deepEqual(await desmarcar(a), ["outroDia"]); assert.equal(a.dialogos.length, 1); } finally { a.fechar(); }
});
