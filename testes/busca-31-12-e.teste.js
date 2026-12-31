/* Busca de 31/12 (21ª): Assistente responde quantidades, clientes, comissões e estoque, e não prepara registro que descontaria do lucro duas vezes. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp } = require("./_app");
const HOJE = "new Date(2026, 11, 23, 12)", DIA = "2026-12-23";
const mov = (id, valor, descricao, mais) => ({ id, tipo: "ganho", categoria: "Serviço prestado", descricao, valor, data: DIA, ...mais });
const at = (id, clienteId, nome, valor, mais) => ({ id, nome, data: DIA, servicoId: null, precoTabela: valor, desconto: 0, valor, ...(clienteId ? { clienteId } : {}), ...mais });
const SEED = {
  "motograna:perfil": { profissao: "barbeiro", modulos: { servicos: true, clientes: true, jornada: true, garagem: true } },
  "motograna:clientes": [{ id: "c1", nome: "João Silva" }, { id: "c2", nome: "Maria" }],
  "motograna:atendimentos": [at("a1", "c1", "Corte", 50, { comissao: { profissionalId: "p1", nome: "Ana", percentual: 40 } }), at("a2", "c1", "Barba", 30), at("a3", "", "Corte", 45)],
  "motograna:movimentacoes": [mov("m1", 50, "Corte", { origem: { tipo: "servico", id: "a1" } }), mov("m2", 30, "Barba", { origem: { tipo: "servico", id: "a2" } }), mov("m3", 45, "Corte", { origem: { tipo: "servico", id: "a3" } }), mov("m4", 20, "pix do João")],
  "motograna:profissionais": [{ id: "p1", nome: "Ana", percentual: 40, ativo: true }],
  "motograna:produtos": [{ id: "x1", nome: "Pomada", custo: 10, preco: 30, ativo: true }],
  "motograna:movimentosProduto": [{ id: "e1", produtoId: "x1", nome: "Pomada", tipo: "ajuste", qtd: 5, valor: 0, data: "2026-12-01" }],
  "motograna:turnos": [{ id: "t1", data: "2026-12-22", inicio: "08:00", fim: "12:30", minutos: 270, ganhos: 120, entregas: 12, km: 40 }]
};
const abrir = async (mais, pro = true) => { const a = await criarApp({ carregarSync: false, seed: { ...SEED, ...mais } }); a.w.MovixPlanos = { liberado: () => pro, podeCriar: () => ({ ok: true }) }; return a; };
const pedir = (a, t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")");
const texto = (a, t) => String((pedir(a, t) || {}).texto).replace(/\u00a0/g, " ");

test("\"quantos\" responde com a quantidade, e não com dinheiro", async () => {
  const a = await abrir();
  try {
    for (const [t, r] of [["quantos atendimentos fiz hoje?", "Você fez 3 atendimentos hoje."], ["quantos cortes fiz este mês?", "Você fez 2 atendimentos de Corte neste mês."],
      ["quantos clientes atendi este mês?", "Você fez 3 atendimentos neste mês, de 1 cliente diferente e 1 sem cliente anotado."], ["quantos clientes eu tenho?", "Você tem 2 clientes cadastrados."],
      ["quantas entregas fiz ontem?", "Você fez 12 entregas ontem."], ["quantas corridas fiz ontem?", "Não encontrei corridas nos turnos ontem."], ["quantos km rodei este mês?", "Você rodou 40 km neste mês, em 1 turno."],
      ["quantas horas trabalhei este mês?", "Você trabalhou 4 h e 30 min neste mês, em 1 turno."], ["quantos dias trabalhei este mês?", "Você trabalhou em 2 dias neste mês."],
      ["qual meu serviço mais feito?", "Seu serviço mais feito neste mês foi Corte, 2 vezes."]]) assert.equal(texto(a, t), r, t);
    assert.match(texto(a, "quem é meu melhor cliente?"), /Em Clientes/); assert.match(texto(a, "quanto eu gasto por km?"), /Garagem/);
  } finally { a.fechar(); }
});

test("ganho por cliente soma os atendimentos dele e o que tem o nome na descrição, sem contar duas vezes", async () => {
  const a = await abrir();
  try {
    assert.equal(texto(a, "quanto ganhei do João?"), "Você ganhou R$ 100,00 com João Silva neste mês, em 2 atendimentos.");
    assert.equal(texto(a, "quanto o João gastou?"), "Você ganhou R$ 100,00 com João Silva neste mês, em 2 atendimentos.");
    assert.equal(texto(a, "quanto recebi da Maria?"), "Não encontrei ganhos com Maria neste mês.");
  } finally { a.fechar(); }
});

test("comissão e produto do estoque vão para o lugar deles, em vez de virar um lançamento solto", async () => {
  const a = await abrir();
  try {
    for (const t of ["paguei 50 de comissão pra Ana", "comprei 10 pomadas por 100", "vendi 2 pomadas por 60"]) { const r = pedir(a, t); assert.equal(r.rascunho, undefined, t); assert.deepEqual(r.links, [["Abrir Serviços", "#/servicos"]]); }
    assert.equal(texto(a, "quanto devo de comissão?"), "Você tem R$ 20,00 de comissão a pagar."); assert.match(texto(a, "quanto paguei de comissão?"), /^Não encontrei pagamentos/);
    assert.equal(texto(a, "quanto tem de pomada no estoque?"), "Você tem 5 de Pomada em estoque.");
    assert.equal(pedir(a, "comprei um tênis por 90").rascunho.valor, 90); assert.equal(pedir(a, "recebi 50 de comissão").rascunho.tipo, "ganho");
  } finally { a.fechar(); }
  const b = await abrir({}, false);      // sem o PRO não há onde registrar: continua como antes
  try { assert.equal(pedir(b, "comprei 10 pomadas por 100").rascunho.valor, 100); assert.equal(pedir(b, "paguei 50 de comissão").rascunho.valor, 50); } finally { b.fechar(); }
});

test("quantidade vezes preço, e dois valores na mesma frase", async () => {
  const a = await abrir({ "motograna:produtos": [] });
  try {
    for (const [t, v] of [["fiz 3 cortes de 40", 120], ["fiz 3 cortes a 40 reais", 120], ["fiz tres barbas de 25", 75], ["fiz 2 entregas de 15,50 cada no ifood", 31], ["fiz 2 cortes por 40 cada", 80], ["recebi 2 parcelas de 1.500", 3000],
      ["vendi 3 pomadas por 90", 90], ["fiz um corte de 40", 40], ["ganhei 100 reais de 2 clientes", 100], ["ganhei 1500 com 3 faxinas", 1500], ["fiz 10 corridas e ganhei 230 reais", 230]]) assert.equal((pedir(a, t).rascunho || {}).valor, v, t);
    for (const t of ["ganhei 20 reais de gorjeta e 50 de entrega", "fiz 3 cortes de 40 e 2 barbas de 20"]) assert.match(texto(a, t), /mais de um valor/, t);
    assert.match(texto(a, "fiz 2 viagens de 30 km"), /Qual foi o valor/);
  } finally { a.fechar(); }
});

test("editar atendimento: dá para escolher, trocar ou tirar quem atendeu; sem mexer nisso, a porcentagem do dia fica", async () => {
  const a = await abrir({ "motograna:profissionais": [{ id: "p1", nome: "Ana", percentual: 50, ativo: false }, { id: "p2", nome: "Bia", percentual: 30, ativo: true }] });
  const salvar = async (id, campo, valor) => {
    a.ev(`editarRegistro("atendimentos", ${JSON.stringify(id)})`);
    const e = a.w.document.getElementById("editar-" + campo); assert.ok(e, campo); e.value = valor;
    a.w.document.getElementById("formEditar").dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await a.quieto(); await a.espera(30);
    return a.json(`extras.atendimentos.find((x) => x.id === ${JSON.stringify(id)}).comissao || null`);
  };
  try {
    assert.equal((await salvar("a1", "observacao", "ok")).percentual, 40, "Ana está desativada e a porcentagem dela mudou depois");
    assert.deepEqual(await salvar("a1", "profissional", "p2"), { profissionalId: "p2", nome: "Bia", percentual: 30 });
    assert.equal(await salvar("a1", "profissional", ""), null);
    assert.equal((await salvar("a2", "profissional", "p2")).nome, "Bia"); assert.equal(a.ev("calcularComissoes().find((c) => c.id === 'p2').gerado"), 9);
  } finally { a.fechar(); }
  const b = await abrir({}, false);
  try { b.ev('editarRegistro("atendimentos", "a1")'); assert.equal(b.w.document.getElementById("editar-profissional"), null); } finally { b.fechar(); }
});
