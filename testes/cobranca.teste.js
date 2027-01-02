/* Cobrança, recibo e convite no WhatsApp, forma de pagamento e taxa do cartão (cobranca.js e negocio.js). Dados fictícios. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app");
const $ = (a, id) => a.w.document.getElementById(id), HOJE = "2026-12-10", abertos = [];
test.after(() => abertos.forEach((a) => a.fechar()));
const at = (id, extra = {}) => ({ id, servicoId: "s1", nome: "Corte", data: HOJE, precoTabela: 50, desconto: 0, valor: 50, ...extra });
const mov = (a) => ({ id: "m-" + a.id, descricao: a.nome, tipo: "ganho", categoria: "Serviço prestado", valor: a.valor, data: a.data, origem: { tipo: "servico", id: a.id } });
const CLIENTES = [{ id: "c1", nome: "Marcos Exemplo", telefone: "(11) 90000-0000" }, { id: "c2", nome: "Paula Exemplo" }];
async function abrir(atendimentos = [], extra = {}) {
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } },
    "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }], "motograna:clientes": CLIENTES, "motograna:atendimentos": atendimentos, "motograna:movimentacoes": atendimentos.filter((x) => x.valor > 0).map(mov), ...extra } });
  abertos.push(a); a.abertas = []; a.w.open = (u) => { a.abertas.push(decodeURIComponent(u)); return null; };
  a.por = (c) => Object.entries(c).forEach(([id, v]) => { const e = $(a, id); if (e.type === "checkbox") e.checked = v; else e.value = v; });
  a.mudar = (id, t = "change") => $(a, id).dispatchEvent(new a.w.Event(t, { bubbles: true }));
  a.registrar = async () => { $(a, "formAtendimento").dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await espera(10); await a.quieto(); await espera(10); };
  a.botao = (lista, rotulo, n = 0) => [...$(a, lista).querySelectorAll("button")].filter((b) => b.textContent === rotulo)[n];
  a.total = () => a.json("(() => { const t = calcularTotais(); return [t.ganhos, t.despesas, t.lucro]; })()");
  return a;
}

test("taxa do cartão: sai do lucro, fica fixada no atendimento e a última é lembrada; o ganho e o Financeiro não mudam", async () => {
  const a = await abrir();
  const preencher = (x) => { a.por({ atendServico: "s1" }); a.mudar("atendServico"); a.por({ atendData: HOJE, ...x }); a.mudar("atendPagamento"); };
  preencher({ atendPagamento: "pix" }); assert.equal($(a, "blocoAtendTaxa").hidden, true); await a.registrar();
  assert.deepEqual(a.total(), [50, 0, 50]); assert.equal(a.json("extras.atendimentos[0].pagamento"), "pix"); assert.equal($(a, "atendPagamento").value, "", "a próxima não herda a forma");
  preencher({ atendPagamento: "credito" }); assert.equal($(a, "blocoAtendTaxa").hidden, false); assert.equal($(a, "atendTaxa").value, "");
  a.por({ atendTaxa: "101" }); await a.registrar(); assert.match($(a, "mensagemAtendimento").textContent, /entre 0 e 100/); assert.equal(a.json("extras.atendimentos.length"), 1);
  a.por({ atendTaxa: "3.5" }); a.mudar("atendTaxa", "input"); assert.match($(a, "dicaTaxa").textContent, /1,75.*48,25/); await a.registrar();
  assert.deepEqual(a.total(), [100, 1.75, 98.25]); assert.match($(a, "mensagemAtendimento").textContent, /taxa do cartão de R\$.1,75/); assert.equal(a.json("movimentacoes.length"), 2, "nenhum lançamento a mais");
  assert.match($(a, "listaAtendimentos").textContent, /Cartão de crédito \(taxa R\$.1,75\)/); assert.match($(a, "notaRecebido").textContent, /taxas do cartão \(R\$.1,75\)/);
  preencher({ atendPagamento: "credito" }); assert.equal($(a, "atendTaxa").value, "3.5", "lembra a última"); a.por({ atendTaxa: "10" }); await a.registrar(); assert.deepEqual(a.total(), [150, 6.75, 143.25], "a taxa nova não mexe no passado");
  preencher({ atendPagamento: "debito" }); assert.equal($(a, "atendTaxa").value, "", "cada tipo de cartão tem a sua"); a.por({ atendRecebido: false }); a.mudar("atendRecebido"); assert.equal($(a, "blocoAtendPagamento").hidden, true); await a.registrar();
  assert.deepEqual(a.json("[extras.atendimentos[3].recebido, extras.atendimentos[3].pagamento === undefined]"), [false, true]);
  const r = a.json('montarRelatorio(intervaloPro("datas", new Date(), "2026-12-01", "2026-12-31"))'); assert.deepEqual(r.pagamentos.map((p) => [p.nome, p.qtd, p.total, p.taxa]), [["Cartão de crédito", 2, 100, 6.75], ["Pix", 1, 50, 0]]); assert.equal(r.despesas[0].nome, "Taxa do cartão");
  assert.match(a.json('montarPlanilha("atendimentos", "tudo").csv'), /Cartão de crédito;3,5;1,75/);
  // a conta da planilha de movimentações dá o mesmo lucro
  const linhas = a.json("movimentacoesParaPlanilha()"); assert.equal(linhas.reduce((s, m) => s + (m.foraDoLucro ? 0 : m.tipo === "ganho" ? m.valor : -m.valor), 0), a.total()[2]);
});

test("editar: valor recalcula a taxa; trocar para Pix tira a taxa; zerar o valor não deixa desconto", async () => {
  const a = await abrir([at("a1", { pagamento: "credito", taxa: 4 })]); assert.deepEqual(a.total(), [50, 2, 48]);
  const editar = async (v) => { a.ev("editarRegistro('atendimentos', 'a1')"); a.por(v); $(a, "formEditar").dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await espera(10); await a.quieto(); await espera(10); };
  await editar({ "editar-valor": "100" }); assert.deepEqual(a.total(), [100, 4, 96]);
  await editar({ "editar-pagamento": "pix" }); assert.deepEqual(a.total(), [100, 0, 100]); assert.equal(a.json("'taxa' in extras.atendimentos[0]"), false);
  await editar({ "editar-pagamento": "debito", "editar-taxa": "2" }); assert.deepEqual(a.total(), [100, 2, 98]); await editar({ "editar-valor": "0" }); assert.deepEqual(a.total(), [0, 0, 0]);
});

test("dados estranhos de um arquivo não descontam nada", async () => {
  const a = await abrir([at("a1", { pagamento: "constructor", taxa: 9 }), at("a2", { pagamento: "credito", taxa: "9" }), at("a3", { pagamento: "credito", taxa: 900 }), at("a4", { pagamento: "pix", taxa: 9 }), at("a5", { pagamento: "credito", taxa: 9, recebido: false })]);
  assert.deepEqual(a.total(), [250, 0, 250]);
});

test("cobrar: junta o que o cliente deve; receber no cartão aplica a última taxa; sem cliente, só aquele", async () => {
  const a = await abrir([at("a0", { data: "2026-12-01", pagamento: "credito", taxa: 4 }), at("a1", { data: "2026-12-05", clienteId: "c1", recebido: false }), at("a2", { clienteId: "c1", recebido: false, nome: "Barba", valor: 30 }), at("a3", { recebido: false })]);
  const cobrar = (n) => { a.abertas = []; a.ev(`botaoCobrar(extras.atendimentos[${n}]).click()`); return a.abertas[0]; };
  assert.equal([...$(a, "listaAtendAReceber").querySelectorAll("button")].filter((b) => b.textContent === "Cobrar").length, 3);
  const m = cobrar(1); assert.match(m, /wa\.me\/5511900000000\?text=Oi, Marcos!/); assert.match(m, /Corte \(05\/12(\/2026)?\): R\$.50,00\n• Barba \(10\/12(\/2026)?\): R\$.30,00\nTotal: R\$.80,00/);
  assert.match(cobrar(3), /wa\.me\/\?text=Oi! .*valor de R\$.50,00 do atendimento: Corte \(10\/12(\/2026)?\)/); assert.equal(a.json("extras.atendimentos.filter((x) => x.recebido === false).length"), 3, "cobrar não muda nada");
  await a.ev("marcarAtendimentoRecebido('a2', 'credito')"); await a.quieto(); assert.deepEqual(a.json("[extras.atendimentos[2].recebido === undefined, extras.atendimentos[2].taxa]"), [true, 4]); assert.deepEqual(a.total(), [180, 3.2, 176.8]);
  await a.ev("marcarAtendimentoRecebido('a1')"); await a.quieto(); assert.equal(a.json("'pagamento' in extras.atendimentos[1]"), false); assert.deepEqual(a.total(), [180, 3.2, 176.8]);
});

test("recibo: só do que foi recebido; brinde e pendente não têm; o texto avisa que não é nota fiscal", async () => {
  const a = await abrir([at("a1", { clienteId: "c1", pagamento: "pix" }), at("a2", { recebido: false }), at("a3", { valor: 0, brinde: true })]);
  assert.equal([...$(a, "listaAtendimentos").querySelectorAll("button")].filter((b) => b.textContent === "Recibo").length, 1);
  a.botao("listaAtendimentos", "Recibo").click();
  assert.match(a.abertas[0], /Recebi de Marcos Exemplo o valor de R\$.50,00\.\nServiço: Corte\nData do atendimento: 10\/12\/2026\nPagamento: Pix/); assert.match(a.abertas[0], /não substitui a nota fiscal/); assert.doesNotMatch(a.abertas[0], /taxa/i);
});

test("chamar: aparece para quem sumiu; quem já marcou horário não recebe convite; a lista abre inteira", async () => {
  const velhos = Array.from({ length: 7 }, (_, i) => ({ id: "v" + i, nome: "Cliente " + i, telefone: "11 9000" + i + "-0000" })), d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString("sv-SE"); };
  const a = await abrir(velhos.map((c, i) => at("a" + i, { clienteId: c.id, data: d(-70 - i) })), { "motograna:clientes": velhos, "motograna:agenda": [{ id: "h1", clienteId: "v0", data: d(1), hora: "10:00", minutos: 30, nome: "Corte", servicoId: "s1", preco: 50 }] });
  const itens = () => [...$(a, "resumoClientes").querySelectorAll(".cli-sumidos li")]; assert.equal(itens().length, 5);
  assert.match(itens()[0].textContent, /Cliente 0.*já tem horário marcado/); assert.equal(itens()[0].querySelector("button"), null);
  itens()[1].querySelector("button").click(); assert.match(a.abertas[0], /wa\.me\/5511900010000\?text=Oi, Cliente!.*Quer marcar um horário/);
  a.botao("resumoClientes", "Ver todos (7)").click(); assert.equal(itens().length, 7); a.botao("resumoClientes", "Mostrar menos").click(); assert.equal(itens().length, 5);
});

test("raiz e www iguais, e o arquivo novo está na lista do app e do uso sem internet", () => {
  for (const f of ["cobranca.js", "negocio.js", "editar.js", "script.js", "style.css", "sw.js"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), f);
  assert.match(fs.readFileSync(path.join(RAIZ, "sw.js"), "utf8"), /"cobranca\.js"/);
});
