/* Busca de 01/01 (25ª): data do registro rápido, como chamar o cliente nas mensagens, sinal de menos, brinde com preço mexido e Frete sem a distância antiga. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), { criarApp, espera } = require("./_app");
const HOJE = new Date(), dia = (n) => { const d = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const br = (t) => t.split("-").reverse().join("/");
const PERFIL = { "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: true, servicos: true, clientes: true, fidelidade: true } }, "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 40, ativo: true }] };
const com = async (seed, f) => { const a = await criarApp({ carregarSync: false, seed: { ...PERFIL, ...seed } }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const enviar = async (a, $, id) => { $(id).dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await espera(20); await a.quieto(); await espera(20); };
const mudar = (a, $, id, v, tipo = "input") => { $(id).value = v; $(id).dispatchEvent(new a.w.Event(tipo, { bubbles: true })); };

test("registro rápido: depois de lançar algo de ontem, o próximo abre com a data de hoje; o que já estava começado não muda", () => com({}, async (a, $) => {
  $("btnRegistrarAqui").click(); $("valor").value = "25"; $("data").value = dia(-1);
  await enviar(a, $, "formMovimentacao");
  assert.equal(a.json("movimentacoes[0].data"), dia(-1)); assert.equal($("toast").textContent, "Movimentação registrada em " + br(dia(-1)) + "!");
  $("btnRegistrarDespesa").click(); assert.equal($("data").value, dia(0));
  $("valor").value = "10"; $("data").value = dia(-2); $("btnRegistrarFechar").click();
  $("btnRegistrarAqui").click(); assert.equal($("data").value, dia(-2)); assert.equal($("valor").value, "10");
  $("data").value = dia(0); await enviar(a, $, "formMovimentacao"); assert.equal($("toast").textContent, "Movimentação registrada!");
}));

test("no Financeiro, a data continua no formulário para lançar vários do mesmo dia", () => com({}, async (a, $) => {
  $("valor").value = "25"; $("data").value = dia(-1); await enviar(a, $, "formMovimentacao"); assert.equal($("data").value, dia(-1));
}));

test("atendimento de outro dia: a confirmação diz a data", () => com({}, async (a, $) => {
  mudar(a, $, "atendServico", "s1", "change"); $("atendData").value = dia(-1); await enviar(a, $, "formAtendimento");
  assert.match($("mensagemAtendimento").textContent, new RegExp("^Atendimento registrado em " + br(dia(-1)) + "! "));
}));

test("mensagens: \"Dona Maria\" e \"Dr. João\" levam o nome junto com o tratamento", () => com({}, (a) => {
  const nome = (n) => a.ev("nomeParaChamar(" + JSON.stringify(n) + ")");
  assert.deepEqual(["Dona Maria Aparecida", "Sr. João Batista", "DRA ana lima", "Maria Souza", " Ana ", "Dona", "Drica Alves", ""].map(nome), ["Dona Maria", "Sr. João", "DRA ana", "Maria", "Ana", "Dona", "Drica", ""]);
  assert.match(a.ev("mensagemDeConvite({ nome: 'Dona Maria Aparecida' })"), /^Oi, Dona Maria! /);
  assert.match(a.ev("mensagemDeLembrete({ quem: 'Sr. João Batista', nome: 'Corte', data: '" + dia(1) + "', hora: '10:00' })"), /^Oi, Sr\. João! /);
  assert.match(a.ev("mensagemPedindoResposta({ nome: 'Dona Maria', data: '" + dia(0) + "', validade: 7, itens: [{ nome: 'Corte', qtd: 1, preco: 5 }], total: 5 })"), /^Oi, Dona Maria! /);
}));

test("valor negativo usa o sinal de menos, que não se separa do número no fim da linha", () => com({}, (a) => {
  assert.equal(a.ev("formatarMoeda(-1234.5)").replace(/\u00a0/g, " "), "−R$ 1.234,50"); assert.equal(a.ev("formatarMoeda(5)").replace(/\u00a0/g, " "), "R$ 5,00");
}));

test("brinde marcado: mexer no preço ou no desconto não põe valor a cobrar na tela", () => com({
  "motograna:clientes": [{ id: "c1", nome: "Ana" }], "motograna:fidelidade": { meta: 2, recompensa: "Corte grátis" },
  "motograna:atendimentos": [1, 2].map((n) => ({ id: "a" + n, servicoId: "s1", clienteId: "c1", nome: "Corte", data: dia(-n), precoTabela: 40, desconto: 0, valor: 40 }))
}, (a, $) => {
  mudar(a, $, "atendServico", "s1", "change"); mudar(a, $, "atendCliente", "c1", "change"); assert.equal($("blocoBrinde").hidden, false);
  $("atendBrinde").checked = true; $("atendBrinde").dispatchEvent(new a.w.Event("change", { bubbles: true })); assert.equal($("atendValor").value, "0");
  mudar(a, $, "atendDesconto", "5"); assert.equal($("atendValor").value, "0");
  $("atendBrinde").checked = false; $("atendBrinde").dispatchEvent(new a.w.Event("change", { bubbles: true })); assert.equal($("atendValor").value, "35");
}));

test("Frete: a busca da rota falhou, e a distância digitada para outro trajeto não vira o preço deste", () => com({}, async (a, $) => {
  a.ev("MOVIX_CONFIG.orsApiKey = 'x'; MOVIX_CONFIG.rotasServidor = false"); a.w.fetch = () => Promise.reject(new Error("sem rede"));
  a.ev(fs.readFileSync(path.join(a.raiz, "frete.js"), "utf8"));
  const modo = (m) => a.w.document.querySelector("#abasFrete [data-modo=" + m + "]").click();
  modo("manual"); mudar(a, $, "freteDistManual", "12"); assert.equal($("acoesFrete").hidden, false);
  modo("auto"); mudar(a, $, "freteOrigem", "Rua A"); mudar(a, $, "freteDestino", "Rua B"); $("freteCalcular").click(); await espera(40);
  assert.equal($("freteBlocoManual").hidden, false); assert.equal($("freteDistManual").value, ""); assert.equal($("acoesFrete").hidden, true); assert.match($("mensagemFrete").textContent, /informar a distância/);
}));
