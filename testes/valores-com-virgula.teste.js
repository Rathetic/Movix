/* Valores digitados com vírgula (23/12/2026). Com o navegador em inglês, <input type="number"> descarta a vírgula e "25,00" virava 2500.
   O app passou a ler ele mesmo o texto digitado, igual em qualquer idioma. A digitação real, em português e em inglês, é conferida
   em testes/virgula_chromium.js (o jsdom não tem idioma). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");

const com = (fn, seed = {}) => async () => { const a = await criarApp({ seed: { ...SEED_BASE(), ...seed }, carregarSync: false }); try { await fn(a); } finally { a.fechar(); } };
const $ = (a, id) => a.w.document.getElementById(id);
const cru = (a, el) => Object.getOwnPropertyDescriptor(a.w.HTMLInputElement.prototype, "value").get.call(el);
const quieto = (a) => (a.quieto ? a.quieto() : a.espera(20));      // a versão do site não tem o registro novo
const temEdicao = require("node:fs").existsSync(require("node:path").join(__dirname, "..", "editar.js"));
// o que a pessoa digita: texto cru, sem passar pelo app
function digitar(a, el, texto) {
  Object.getOwnPropertyDescriptor(a.w.HTMLInputElement.prototype, "value").set.call(el, texto);
  el.dispatchEvent(new a.w.Event("input", { bubbles: true }));
  el.dispatchEvent(new a.w.Event("change", { bubbles: true }));
}
const enviar = (a, form) => $(a, form).dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true }));

test("leitura: vírgula, ponto, milhar e texto colado", com(async (a) => {
  const casos = {
    "25,00": "25.00", "25.00": "25.00", "0,5": "0.5", ",5": "0.5", "12,": "12", "1234,5": "1234.5", "1234.5": "1234.5", "2500": "2500",
    "1.234,56": "1234.56", "1,234.56": "1234.56", "12.345.678,9": "12345678.9", "1.234.567": "1234567", " R$ 1.234,56 ": "1234.56", "R$\u00a025,00": "25.00",
    "-5": "-5", "-5,5": "-5.5", "": "", "   ": "",
    // um ponto só com três algarismos depois é milhar
    "1.234": "1234", "12.345": "12345", "-1.234": "-1234", "0.123": "0.123", "1.23": "1.23", "1.2345": "1.2345", "1234.567": "1234.567"
  };
  for (const [entra, sai] of Object.entries(casos)) assert.equal(a.json("textoParaNumero(" + JSON.stringify(entra) + ")"), sai, JSON.stringify(entra));
  for (const ruim of ["abc", "1,2,3", "10 a 20", "7e2", "1.23.4", "1,234,56", "-", ",", "1.2,3.4", "12.34,5", "--5"]) {
    const lido = a.json("textoParaNumero(" + JSON.stringify(ruim) + ")");
    assert.ok(lido !== "" && Number.isNaN(Number(lido)) && Number.isNaN(parseFloat(lido)), JSON.stringify(ruim) + " não pode virar número nem campo vazio: " + lido);
  }
}));

test("litros, km por litro, preço por litro e por km: 5.899 continua 5,899; dinheiro e km rodado: é milhar", com(async (a) => {
  for (const [id, certo] of Object.entries({ precoLitro: "5.899", litrosCombDespesa: "5.899", consumo: "5.899", fretePrecoKm: "5.899", valor: "5899", campoMeta: "5899", kmHodometro: "5899", kmVeic: "5899", valorAbastecimento: "5899", freteDistManual: "5899" })) {
    digitar(a, $(a, id), "5.899"); assert.equal($(a, id).value, certo, id);
    $(a, id).value = 5.899; assert.equal($(a, id).value, "5.899", id + ": número posto pelo app nunca vira milhar");
  }
  digitar(a, $(a, "precoLitro"), "1.234,56"); assert.equal($(a, "precoLitro").value, "1234.56");
}));

test("nenhum campo de número fica na leitura do navegador, nem os criados pelo app", com(async (a) => {
  const ids = [...a.w.document.querySelectorAll("input[inputmode=decimal], input[inputmode=numeric]")].filter((i) => i.id !== "authCodigo");
  assert.ok(ids.length >= 39, "campos encontrados: " + ids.length);
  a.ev("extras.objetivos.push({ id: 'o1', nome: 'Pneu', meta: 100, guardado: 0 }); renderizarObjetivos()");
  a.ev("document.body.append(linhaCalculadora(7.5))");
  a.ev("adicionarCampoTarifa()");
  assert.equal(a.w.document.querySelectorAll('input[type="number"]').length, 0);
  const v = a.w.document.querySelector("body > .calc-linha .calc-valor");
  assert.equal(cru(a, v), "7,5"); assert.equal(v.value, "7.5"); assert.equal(v.inputMode, "decimal");
}));

test("campo: o código continua lendo com ponto, a tela mostra com vírgula", com(async (a) => {
  const c = $(a, "campoMeta");
  c.value = 1234.5;
  assert.equal(c.value, "1234.5"); assert.equal(cru(a, c), "1234,5");
  c.value = "";
  assert.equal(c.value, ""); assert.equal(cru(a, c), "");
}));

test("ganho de 25,00 é gravado como 25", com(async (a) => {
  $(a, "descricao").value = "Entrega"; digitar(a, $(a, "valor"), "25,00"); $(a, "data").value = "2026-12-01";
  enviar(a, "formMovimentacao"); await quieto(a);
  assert.equal(a.json("movimentacoes.length"), 1);
  assert.equal(a.json("movimentacoes[0].valor"), 25);
}));

test("abastecimento com vírgula grava litros, valor e km certos", com(async (a) => {
  digitar(a, $(a, "kmCombDespesa"), "1100,5"); digitar(a, $(a, "litrosCombDespesa"), "8,5"); digitar(a, $(a, "valorAbastecimento"), "1.050,25");
  $(a, "dataAbastecimento").value = "2026-12-01";
  enviar(a, "formAbastecimento"); await quieto(a);
  const m = a.json("movimentacoes[0]"), c = a.json("extras.combustivel[0]");
  assert.equal(m.valor, 1050.25); assert.equal(c.litros, 8.5); assert.equal(c.kmFinal, 1100.5);
}));

test("texto que não é número não grava e não conta como campo vazio", com(async (a) => {
  // no formulário: a quilometragem é opcional, e não pode sumir calada
  $(a, "apelidoVeic").value = "Moto nova"; digitar(a, $(a, "kmVeic"), "1,2,3");
  const antes = a.json("extras.veiculos.length");
  enviar(a, "formVeiculo"); await quieto(a);
  assert.equal(a.json("extras.veiculos.length"), antes);
  assert.match($(a, "toast").textContent, /número/i);
  assert.equal(cru(a, $(a, "kmVeic")), "1,2,3", "o que a pessoa digitou fica na tela");
  // fora de formulário: a meta vazia apaga a meta; a inválida não pode apagar
  a.ev("metaSemanal = 800");
  digitar(a, $(a, "campoMeta"), "8,0,0"); await a.ev("aoSalvarMeta()"); await quieto(a);
  assert.equal(a.json("metaSemanal"), 800);
}));

test("janela de edição: abre com vírgula, lê milhar e recusa número errado em campo opcional", { skip: !temEdicao && "esta versão não tem a janela de edição" }, com(async (a) => {
  a.ev("HTMLDialogElement.prototype.showModal = function () { this.open = true; }; HTMLDialogElement.prototype.close = function () { this.open = false; }");
  a.ev("editarRegistro('manutencoes', 'm1')");
  const v = $(a, "editar-valor"), p = $(a, "editar-proxKm"), form = v.closest("form");
  assert.equal(cru(a, v), "80,5"); assert.equal(v.type, "text");
  digitar(a, v, "1.250"); digitar(a, p, "1,2,3");
  form.dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await quieto(a);
  assert.equal(a.json("extras.manutencoes[0].valor"), 80.5, "não grava com o opcional errado");
  digitar(a, p, "3.000");
  form.dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await quieto(a);
  assert.equal(a.json("extras.manutencoes[0].valor"), 1250); assert.equal(a.json("extras.manutencoes[0].proxKm"), 3000);
}, { "motograna:manutencoes": [{ id: "m1", tipo: "Outra", descricao: "Revisão", valor: 80.5, km: 1000, data: "2026-12-01", veiculoId: "v1", proxKm: 2000 }] }));
