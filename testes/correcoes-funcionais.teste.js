/* Correções de 22/12/2026: combustível estimado x pago, falso sucesso de gravação, exclusão de vinculados,
   quilometragem zero, abas independentes e lucro produzido x recebido x a receber. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarApp, veic, SEED_BASE } = require("./_app");

const D = "2026-12-01";
const novo = (seed = {}, o = {}) => criarApp({ seed: { ...SEED_BASE(), ...seed }, carregarSync: false, ...o });
const val = (a, campos) => Object.entries(campos).forEach(([id, v]) => { a.w.document.getElementById(id).value = String(v); });
const txt = (a, id) => a.w.document.getElementById(id).textContent;
const enviar = (a, form) => a.w.document.getElementById(form).dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true }));
const foto = (a) => { const o = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); o[k] = a.w.localStorage.getItem(k); } return o; };
const memoria = (a) => a.json("({ movimentacoes, extras, metaSemanal, metaMensal, remuneracao, programaFidelidade })");
// armazenamento cheio: recusa gravar as chaves que casam com o filtro (padrão: todas); os avisos ficam em _avisos
function encher(a, filtro = /./) {
  const P = a.w.Storage.prototype, set = P.setItem;
  P.setItem = function (k, v) { if (filtro.test(k)) throw new a.w.DOMException("cheio", "QuotaExceededError"); return set.call(this, k, v); };
  return () => { P.setItem = set; };
}
const ouvir = (a) => a.ev("var _avisos = []; const _t = toast; toast = (x, e) => { if (x) _avisos.push({ x, erro: Boolean(e) }); _t(x, e); }");
const com = (fn, seed, o) => async () => { const a = await novo(seed, o); try { await fn(a); } finally { a.fechar(); } };
const atend = (id, extra = {}) => ({ id, servicoId: null, nome: "Corte", data: D, precoTabela: 50, desconto: 0, valor: 50, ...extra });
const ganhoDe = (tipo, id, valor, extra = {}) => ({ id: "g-" + id, descricao: "Ganho " + id, tipo: "ganho", categoria: "Serviço prestado", valor, data: D, origem: { tipo, id }, ...extra });
const trajeto = { kmInicial: 1000, kmFinal: 1100, consumo: 20, precoLitro: 6, dataCombustivel: D };
const abastecer = (a, o = {}) => { val(a, { kmCombDespesa: 1100, litrosCombDespesa: 5, valorAbastecimento: 30, dataAbastecimento: D, ...o }); enviar(a, "formAbastecimento"); };

/* ---------- Problema 2: estimado x pago ---------- */
test("combustível: salvar o cálculo não lança despesa sem a pessoa marcar", com(async (a) => {
  val(a, trajeto); enviar(a, "formCombustivel"); await a.quieto();
  assert.equal(a.json("movimentacoes.length"), 0);
  assert.equal(a.json("extras.combustivel.length"), 0, "estimativa não é abastecimento");
  assert.equal(a.json("extras.estimativas.length"), 1);
  assert.equal(a.lsJson("motograna:estimativas")[0].custo, 30);
  assert.match(txt(a, "mensagemCombustivel"), /estimativa/i);
  assert.match(txt(a, "listaEstimativas"), /não lançad/i);
}));
test("combustível: estimativa não entra em gasto, consumo, km nem no encadeamento do abastecimento", com(async (a) => {
  val(a, trajeto); enviar(a, "formCombustivel"); await a.quieto();
  assert.equal(a.json("kmDoVeiculo('v1')"), 1000);
  assert.equal(a.json("custoPorKm('v1')"), null);
  abastecer(a); await a.quieto();
  const c = a.json("extras.combustivel");
  assert.equal(c.length, 1); assert.equal(c[0].kmInicial, 1000); assert.equal(c[0].distancia, 100); assert.equal(c[0].custo, 30);
  assert.equal(a.json("calcularTotais().despesas"), 30, "o combustível foi contado uma vez");
  assert.equal(a.json("resumoCombustivelDoVeiculo('v1').total"), 30);
}));
test("combustível: estimativa lançada + abastecimento do mesmo trecho pergunta antes; recusar não grava nada", com(async (a) => {
  val(a, trajeto); a.w.document.getElementById("lancarCombustivel").checked = true; enviar(a, "formCombustivel"); await a.quieto();
  assert.equal(a.json("calcularTotais().despesas"), 30);
  assert.match(a.json("movimentacoes[0].descricao"), /estimad/i);
  a.w.confirm = (t) => { a.dialogos.push(t); return false; };
  abastecer(a); await a.quieto();
  assert.match(a.dialogos.at(-1), /duas vezes/); assert.match(a.dialogos.at(-1), /30,00/);
  assert.equal(a.json("extras.combustivel.length"), 0); assert.equal(a.json("calcularTotais().despesas"), 30);
}));
test("combustível: lançar estimativa de trecho já abastecido pergunta; sem relação não pergunta", com(async (a) => {
  abastecer(a); await a.quieto();
  a.w.confirm = (t) => { a.dialogos.push(t); return false; };
  val(a, trajeto); a.w.document.getElementById("lancarCombustivel").checked = true; enviar(a, "formCombustivel"); await a.quieto();
  assert.equal(a.dialogos.length, 1); assert.equal(a.json("movimentacoes.length"), 1);
  val(a, { kmInicial: 1200, kmFinal: 1300, dataCombustivel: "2026-12-09" }); a.w.document.getElementById("lancarCombustivel").checked = true; enviar(a, "formCombustivel"); await a.quieto();
  assert.equal(a.dialogos.length, 1, "trecho e dia diferentes"); assert.equal(a.json("movimentacoes.length"), 2);
}));
test("combustível: excluir a estimativa lançada avisa e remove só a despesa dela", com(async (a) => {
  abastecer(a); await a.quieto();
  val(a, { ...trajeto, kmInicial: 1200, kmFinal: 1300, dataCombustivel: "2026-12-09" }); a.w.document.getElementById("lancarCombustivel").checked = true; enviar(a, "formCombustivel"); await a.quieto();
  a.w.document.querySelector("#listaEstimativas .btn-excluir").click(); await a.quieto();
  assert.match(a.dialogos.at(-1), /30,00/); assert.match(a.dialogos.at(-1), /Financeiro/);
  assert.equal(a.json("extras.estimativas.length"), 0); assert.equal(a.json("extras.combustivel.length"), 1); assert.equal(a.json("calcularTotais().despesas"), 30);
}));
const antigo = { id: "c0", data: D, veiculoId: "v1", kmInicial: 0, kmFinal: 1100, consumo: 20, preco: 6, distancia: 100, litros: 5, custo: 30 };
test("combustível: histórico antigo não muda ao abrir o app", com(async (a) => {
  assert.deepEqual(a.lsJson("motograna:combustivel"), [antigo]); assert.equal(a.json("extras.combustivel.length"), 1);
}, { "motograna:combustivel": [antigo] }));
test("combustível: estimativas vão e voltam no backup; veículo com estimativa não é excluído", com(async (a) => {
  val(a, trajeto); enviar(a, "formCombustivel"); await a.quieto();
  const pacote = a.json("montarPacoteBackup()");
  assert.equal(pacote.estimativas.length, 1);
  a.ev("extras.veiculos.push({ ...extras.veiculos[0], id: 'v2', apelido: 'Outra' }); salvarExtras('veiculos'); aoExcluirVeiculo()"); await a.quieto();
  assert.equal(a.json("extras.veiculos.length"), 2);
  const b = await novo();
  try { b.ev("importarExtras(" + JSON.stringify(pacote) + ")"); assert.equal(b.lsJson("motograna:estimativas").length, 1); } finally { b.fechar(); }
}));

const SEED_RICO = {
  "motograna:objetivos": [{ id: "o1", nome: "Moto", meta: 100, guardado: 20 }],
  "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }], "motograna:clientes": [{ id: "k1", nome: "Ana" }],
  "motograna:atendimentos": [atend("a1", { recebido: false, clienteId: "k1", servicoId: "s1" })],
  "motograna:movimentacoes": [ganhoDe("servico", "a1", 50), ganhoDe("turno", "t1", 80), { id: "m1", descricao: "Lanche", tipo: "despesa", categoria: "Alimentação", valor: 10, data: D },
    { id: "d1", descricao: "Óleo", tipo: "despesa", categoria: "Manutenção veicular", valor: 40, data: D, origem: { tipo: "manutencao", id: "k9" } }],
  "motograna:manutencoes": [{ id: "k9", tipo: "Outra", descricao: "Óleo", valor: 40, km: 1000, data: D, veiculoId: "v1" }],
  "motograna:turnos": [{ id: "t1", data: D, inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 80, entregas: 4, pausaMin: 0, registro: "manual", veiculoId: "v1" },
    { id: "t2", data: D, inicio: "13:00", fim: "14:00", minutos: 60, ganhos: 15, entregas: 1, pausaMin: 0, registro: "manual", veiculoId: "v1" }],
  "motograna:fontes": [{ id: "f1", nome: "Empresa X", dataInicio: "2026-01-01", ativa: true, atividade: "entrega", tipo: "propria" }],
  "motograna:turnoFontes": [{ id: "t1", fonteId: "f1" }],
  "motograna:pagamentosFonte": [{ id: "p1", fonteId: "f1", valor: 30, data: D }],
  "motograna:perfil": { profissao: "outro", modulos: {} }
};
/* ---------- Problema 4: exclusão de vinculados ---------- */
const clicarExcluir = (a, id) => a.w.document.querySelector("#listaHistorico .btn-excluir[data-id=" + id + "]").click();
test("exclusão: o Financeiro diz quais registros ligados saem junto", com(async (a) => {
  a.w.confirm = (t) => { a.dialogos.push(t); return false; };
  const antes = foto(a);
  clicarExcluir(a, "d1"); await a.quieto(); assert.match(a.dialogos.at(-1), /manutenção/i); assert.match(a.dialogos.at(-1), /Óleo/); assert.match(a.dialogos.at(-1), /também/i);
  clicarExcluir(a, "g-a1"); await a.quieto(); assert.match(a.dialogos.at(-1), /atendimento/i); assert.match(a.dialogos.at(-1), /Ana/);
  clicarExcluir(a, "g-t1"); await a.quieto(); assert.match(a.dialogos.at(-1), /turno continua/i); assert.match(a.dialogos.at(-1), /Empresa X/);
  clicarExcluir(a, "m1"); await a.quieto(); assert.doesNotMatch(a.dialogos.at(-1), /também/i);
  assert.deepEqual(foto(a), antes, "cancelar não apaga nada");
}, SEED_RICO));
test("exclusão: abastecimento e estimativa ligados são citados no Financeiro", com(async (a) => {
  abastecer(a); await a.quieto(); clicarExcluir(a, a.json("movimentacoes[0].id")); await a.quieto(); assert.match(a.dialogos.at(-1), /abastecimento/i);
  assert.equal(a.json("extras.combustivel.length"), 0);
  val(a, trajeto); a.w.document.getElementById("lancarCombustivel").checked = true; enviar(a, "formCombustivel"); await a.quieto();
  clicarExcluir(a, a.json("movimentacoes[0].id")); await a.quieto(); assert.match(a.dialogos.at(-1), /cálculo .*continua/i);
  assert.equal(a.json("extras.estimativas.length"), 1, "a estimativa volta a ser só cálculo");
}));
test("exclusão: vínculo com registro que não existe aqui não promete apagar nada", com(async (a) => {
  clicarExcluir(a, "x1"); await a.quieto(); assert.doesNotMatch(a.dialogos.at(-1), /também/i); assert.equal(a.json("movimentacoes.length"), 0);
}, { "motograna:movimentacoes": [{ id: "x1", descricao: "Óleo", tipo: "despesa", categoria: "Manutenção veicular", valor: 40, data: D, origem: { tipo: "manutencao", id: "sumiu" } }] }));
test("exclusão: na Garagem e no Cofrinho o aviso diz o que mais sai", com(async (a) => {
  a.w.confirm = (t) => { a.dialogos.push(t); return false; };
  a.w.document.querySelector("#listaManutencao .btn-excluir").click(); await a.quieto(); assert.match(a.dialogos.at(-1), /40,00/); assert.match(a.dialogos.at(-1), /Financeiro/);
  [...a.w.document.querySelectorAll("#listaObjetivos .btn-excluir")][0].click(); await a.quieto(); assert.match(a.dialogos.at(-1), /20,00/);
}, SEED_RICO));

/* ---------- Problema 5: quilometragem zero ---------- */
const semKm = { "motograna:veiculos": [veic("v1", { kmAtual: 0 })] };
test("km zero: primeiro abastecimento com km inicial 0 é aceito", com(async (a) => {
  abastecer(a, { kmInicialCombDespesa: 0, kmCombDespesa: 120 }); await a.quieto();
  const c = a.json("extras.combustivel[0]"); assert.equal(c.kmInicial, 0); assert.equal(c.distancia, 120);
}, semKm));
for (const [nome, campos, erro] of [["vazio", { kmInicialCombDespesa: "" }, /KM inicial de referência/], ["negativo", { kmInicialCombDespesa: -5 }, /KM inicial/], ["maior que o atual", { kmInicialCombDespesa: 500 }, /KM inicial/],
  ["km atual zero", { kmInicialCombDespesa: 0, kmCombDespesa: 0 }, /KM atual/]])
  test("km inicial " + nome + ": recusado com mensagem própria", com(async (a) => {
    abastecer(a, { kmCombDespesa: 120, ...campos }); await a.quieto(); assert.match(txt(a, "mensagemAbastecimento"), erro); assert.equal(a.json("extras.combustivel.length"), 0);
  }, semKm));

/* ---------- Problema 6: abas independentes ---------- */
test("abas: o gráfico não mexe nas abas de login nem nos outros grupos, e vice-versa", com(async (a) => {
  const ativas = (id) => [...a.w.document.querySelectorAll("#" + id + " .aba.ativa")].map((b) => b.textContent.trim());
  const outros = () => [...a.w.document.querySelectorAll(".abas")].filter((g) => g.id !== "abasGrafico").map((g) => [...g.querySelectorAll(".aba.ativa")].map((b) => b.textContent.trim()));
  const antes = outros(); assert.equal(ativas("abasConta").length, 1);
  a.w.document.querySelectorAll("#abasGrafico .aba")[2].click();
  assert.deepEqual(ativas("abasGrafico"), ["Evolução"]); assert.deepEqual(outros(), antes);
  a.w.document.querySelectorAll("#abasConta .aba")[1].click();
  assert.deepEqual(ativas("abasGrafico"), ["Evolução"]); assert.equal(ativas("abasConta").length, 1);
}));

/* ---------- Lucro produzido x recebido x a receber ---------- */
test("painel: separa lucro produzido, recebido e a receber sem mudar o lucro", com(async (a) => {
  assert.equal(a.json("calcularTotais().lucro"), 80); assert.match(txt(a, "totalLucro"), /80,00/);
  assert.match(a.w.document.getElementById("totalLucro").previousElementSibling.textContent, /Lucro produzido/);
  assert.match(txt(a, "totalPendente"), /100,00/);        // atendimento 50 + fonte 80 - 30
  assert.match(txt(a, "totalRecebido"), /30,00/);         // 130 produzidos - 100 a receber
  a.ev("marcarAtendimentoRecebido('a1')"); await a.quieto();
  assert.match(txt(a, "totalPendente"), /50,00/); assert.match(txt(a, "totalRecebido"), /80,00/); assert.match(txt(a, "totalLucro"), /80,00/);
}, SEED_RICO));
test("painel: saldo de fonte desativada não aparece como recebido", com(async (a) => {
  a.ev("alternarFonte('f1')"); await a.quieto();
  assert.match(txt(a, "totalPendente"), /50,00/); assert.match(txt(a, "totalRecebido"), /30,00/);
  assert.match(txt(a, "notaRecebido"), /50,00.*desativada/);
}, SEED_RICO));
