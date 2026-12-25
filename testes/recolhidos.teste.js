"use strict";
/* Partes que recolhem: no celular começam fechadas; quem é levado a um formulário fechado o encontra aberto. */
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");
const com = async (f) => { const a = await criarApp({ carregarSync: false, backup: null, seed: SEED_BASE() }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
const IDS = ["recClienteNovo", "recFidelidade", "recTarifa", "recTurno", "recServico", "recPagamento", "recFonte", "recHoje", "recDesempenho", "recMeta", "recMetaMensal"];
test("cada parte tem título, começa fechada e guarda o formulário certo", () => com((a, $) => {
  IDS.forEach((id) => { assert.equal($(id).open, false, id); assert.equal($(id).firstElementChild.tagName, "SUMMARY"); assert.ok($(id).firstElementChild.textContent.trim().length > 4, id); });
  for (const [form, id] of [["formCliente", "recClienteNovo"], ["formFidelidade", "recFidelidade"], ["formProgramaExtra", "recFidelidade"], ["btnSalvarRemuneracao", "recTarifa"], ["formTurno", "recTurno"], ["formServico", "recServico"], ["formPagamentoFonte", "recPagamento"], ["fonteNome", "recFonte"], ["campoMeta", "recMeta"], ["campoMetaMensal", "recMetaMensal"], ["resumoDia", "recHoje"], ["blocoDesempenho", "recDesempenho"]]) assert.equal($(form).closest("details").id, id);
  for (const id of ["formAtendimento", "formMovimentacao", "preEntregas", "mensagemFonte", "listaServicos", "listaPagamentosFonte", "listaClientes", "sec-alertas", "progressoMeta", "resultadoMetaMensal", "mensagemMeta", "mensagemMetaMensal"]) assert.equal($(id).closest("details"), null, id + " fica sempre à vista");
}));
test("cadastrar fonte e registrar o turno encerrado abrem o formulário", () => com(async (a, $) => {
  a.w.Element.prototype.scrollIntoView = () => {}; a.ev("irParaCadastroDeFontes()"); await new Promise((r) => setTimeout(r, 300)); assert.equal($("recFonte").open, true); assert.equal(a.w.document.activeElement.id, "fonteNome");
  a.ev("preencherFormularioDoTurno({ inicio: Date.now() - 36e5, fim: Date.now(), pausaMin: 0 })"); assert.equal($("recTurno").open, true);
}));
