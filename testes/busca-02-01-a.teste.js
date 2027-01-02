/* Busca de 02/01/2027: cobrança de outro ano diz o ano; voltar do navegador com janela aberta (a parte do navegador está em voltar_janela_chromium.js). Dados fictícios. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const abertos = [];
test.after(() => abertos.forEach((a) => a.fechar()));
async function abrir(extra) { const a = await criarApp({ seed: { ...SEED_BASE(), ...extra } }); abertos.push(a); return a; }

test("cobrança: atendimento de outro ano leva o ano na data; o deste ano, só dia e mês", async () => {
  const a = await abrir({ "motograna:clientes": [{ id: "c1", nome: "Marcos Exemplo" }] }), ano = a.json("new Date().getFullYear()");
  const de = (id, data) => ({ id, servicoId: "s1", nome: "Corte", data, precoTabela: 50, desconto: 0, valor: 50, recebido: false, clienteId: "c1" });
  a.w.eval("extras.atendimentos = " + JSON.stringify([de("a1", ano - 1 + "-01-01"), de("a2", ano + "-01-01")]));
  const texto = a.json("mensagemDeCobranca(extras.atendimentos[0])");
  assert.ok(texto.includes("Corte (01/01/" + (ano - 1) + ")"), texto); assert.ok(texto.includes("Corte (01/01):"), texto);
});

test("fechar com algo digitado: só pergunta quando se perderia; o registro rápido guarda no formulário", async () => {
  const a = await abrir({});
  assert.equal(a.json('perderiaDigitado({ id: "dlgEditar", dataset: { digitado: "1" } })'), true);
  assert.equal(a.json('perderiaDigitado({ id: "dlgEditar", dataset: {} })'), false);
  assert.equal(a.json('perderiaDigitado({ id: "dlgRegistrar", dataset: { digitado: "1" } })'), false);
});
