/* Busca de 30/12 (13ª): o caminho entre Orçamento, Agenda, Clientes e Serviços. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); };
const app = (mais = {}) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: true } },
  "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }], ...mais } });
const el = (a, id) => a.w.document.getElementById(id);
const ir = async (a, rota) => { a.w.location.hash = "#/" + rota; await espera(30); };
const cadastrar = async (a, campo) => { a.w.document.querySelector('[data-novo-cliente="' + campo + '"]').click(); await espera(120); };
const H = (m = {}) => ({ id: "h1", data: dia(0), hora: "10:00", minutos: 30, nome: "Corte", servicoId: "s1", preco: 45, quem: "Rui", ...m });

test("cadastrar o cliente no meio do atendimento não solta o horário da agenda", async () => {
  const a = await app({ "motograna:agenda": [H()] });
  try {
    a.ev('registrarHorario("h1")'); await espera(30);
    await cadastrar(a, "atendCliente");
    assert.equal(a.w.location.hash, "#/clientes"); assert.equal(el(a, "clienteNome").value, "Rui");      // o nome já escrito na agenda
    await a.ev("aoAdicionarCliente({ preventDefault() {} })"); await espera(30);
    assert.equal(a.w.location.hash, "#/servicos"); assert.equal(el(a, "avisoHorario").hidden, false); assert.equal(Number(el(a, "atendPreco").value), 45);
    assert.equal(await a.ev("registrarAtendimento()"), true);
    assert.equal(a.json("extras.agenda[0].atendimentoId"), a.json("extras.atendimentos[0].id"));
    assert.equal(a.json("extras.atendimentos[0].clienteId"), a.json("extras.clientes[0].id"));
  } finally { a.fechar(); }
});

test("saiu do cadastro para outra tela: o próximo atendimento não é daquele horário", async () => {
  const a = await app({ "motograna:agenda": [H()] });
  try {
    a.ev('registrarHorario("h1")'); await espera(30);
    await cadastrar(a, "atendCliente"); await ir(a, "inicio");
    assert.equal(a.ev("horarioEmRegistro"), null);
  } finally { a.fechar(); }
});

const ORC = { id: "o1", nome: "Rui", data: dia(0), validade: 7, campos: [], itens: [{ nome: "Reforma", qtd: 1, preco: 500 }], deslocamento: 0, desconto: 0, total: 500, situacao: "aprovado" };
test("cadastrar o cliente ao marcar ou registrar um orçamento não solta o orçamento", async () => {
  const a = await app({ "motograna:orcamentos": [ORC, { ...ORC, id: "o2" }] });
  try {
    a.ev('marcarDoOrcamento("o1")'); await espera(30);
    await cadastrar(a, "agCliente"); await a.ev("aoAdicionarCliente({ preventDefault() {} })"); await espera(30);
    el(a, "agHora").value = "09:00"; await a.ev("aoMarcarHorario({ preventDefault() {} })");
    assert.equal(a.json("extras.orcamentos[0].horarioId"), a.json("extras.agenda[0].id"));
    a.ev('registrarDoOrcamento("o2")'); await espera(30);
    await cadastrar(a, "atendCliente"); el(a, "clienteNome").value = "Lia"; await a.ev("aoAdicionarCliente({ preventDefault() {} })"); await espera(30);
    await a.ev("registrarAtendimento()");
    assert.equal(a.json("extras.orcamentos[1].atendimentoId"), a.json("extras.atendimentos[0].id"));
  } finally { a.fechar(); }
});

test("depois de marcar, o preço combinado com um cliente não fica para o próximo", async () => {
  const a = await app();
  try {
    const marcar = async (hora) => { el(a, "agQuem").value = "Rui"; el(a, "agHora").value = hora; await a.ev("aoMarcarHorario({ preventDefault() {} })"); };
    el(a, "agServico").value = "s1"; a.ev("aoEscolherServicoAgenda()"); el(a, "agCliente").value = "__sem";
    el(a, "agPreco").value = "20"; await marcar("08:00"); assert.equal(Number(el(a, "agPreco").value), 50); await marcar("09:00");
    assert.deepEqual(a.json("extras.agenda.map((h) => h.preco)"), [20, 50]);
  } finally { a.fechar(); }
});

test("+ 7 dias nunca cai numa hora que já passou", async () => {
  const a = await app({ "motograna:agenda": [H({ data: dia(-7) }), H({ id: "h2", data: dia(-7), hora: "14:00" })] });
  try {
    assert.equal(a.ev('semanaSeguinte({ data: "' + dia(-7) + '", hora: "10:00" }, { dia: "' + dia(0) + '", hora: "12:00" })'), dia(7));
    assert.equal(a.ev('semanaSeguinte({ data: "' + dia(-7) + '", hora: "14:00" }, { dia: "' + dia(0) + '", hora: "12:00" })'), dia(0));
    assert.equal(a.ev('semanaSeguinte({ data: "' + dia(2) + '", hora: "14:00" }, { dia: "' + dia(0) + '", hora: "12:00" })'), dia(9));
  } finally { a.fechar(); }
});

test("quem faltou e foi remarcado para a frente volta a ocupar a agenda; corrigir o passado mantém a falta", async () => {
  const a = await app({ "motograna:agenda": [H({ data: dia(-1), faltou: true }), H({ id: "h2", data: dia(-1), hora: "15:00", faltou: true })] });
  try {
    const editar = async (id, data) => { a.ev('editarRegistro("agenda", "' + id + '")'); el(a, "editar-data").value = data; await a.ev("aoSalvarEdicao({ preventDefault() {} })"); };
    await editar("h1", dia(3)); await editar("h2", dia(-2));
    assert.equal(a.json("extras.agenda[0].faltou === undefined && horarioAberto(extras.agenda[0])"), true);
    assert.equal(a.json("extras.agenda[1].faltou"), true);
  } finally { a.fechar(); }
});

test("número digitado errado num campo opcional avisa, em vez de apagar o que estava salvo", async () => {
  const a = await app({ "motograna:atendimentos": [{ id: "a1", servicoId: "s1", nome: "Corte", data: dia(0), precoTabela: 50, desconto: 0, valor: 50, pagamento: "credito", taxa: 3.5 }] });
  try {
    a.ev('editarRegistro("atendimentos", "a1")');
    Object.getOwnPropertyDescriptor(a.w.HTMLInputElement.prototype, "value").set.call(el(a, "editar-taxa"), "3,5,1");
    await a.ev("aoSalvarEdicao({ preventDefault() {} })");
    assert.match(el(a, "msgEditar").textContent, /Confira o número/); assert.equal(a.json("extras.atendimentos[0].taxa"), 3.5);
    // parcelas já pagas com erro de digitação: não vira zero
    el(a, "contaNome").value = "TV"; el(a, "contaValor").value = "100"; el(a, "contaDia").value = "5"; el(a, "contaVezes").value = "10";
    Object.getOwnPropertyDescriptor(a.w.HTMLInputElement.prototype, "value").set.call(el(a, "contaPagas"), "3-1");
    await a.ev("aoCadastrarConta({ preventDefault() {} })");
    assert.equal(a.json("extras.contas.length"), 0); assert.match(el(a, "mensagemConta").textContent, /já pagas/);
  } finally { a.fechar(); }
});
