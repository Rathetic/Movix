/* Mensagem de falha ao gravar: cada causa com a sua explicação. Em todas: nada salvo, formulário preenchido e repetir grava uma vez só. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");

const D = "2026-12-01";
const com = (fn, seed = {}) => async () => { const a = await criarApp({ seed: { ...SEED_BASE(), ...seed }, carregarSync: false }); try { await fn(a); } finally { a.fechar(); } };
const campo = (a, id) => a.w.document.getElementById(id);
const val = (a, campos) => Object.entries(campos).forEach(([id, v]) => { campo(a, id).value = String(v); });
const enviar = (a, form) => campo(a, form).dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true }));
const lancar = async (a) => { enviar(a, "formMovimentacao"); await a.quieto(); return campo(a, "mensagemErro").textContent; };
const preencher = (a) => val(a, { descricao: "Bico", categoria: "Outros", valor: 12.34, data: D });
const preenchido = (a) => ["descricao", "categoria", "valor", "data"].map((id) => campo(a, id).value);
const ESPACO = /armazenamento deste aparelho está cheio/, DEMORA = /demorou demais para responder/, INDISPONIVEL = /armazenamento do app não está disponível/;
// o registro recusa a gravação com esta falha (código do registro.js ou nome do erro do navegador)
const recusar = (a, codigo, nome) => a.ev(`var __g = MovixRegistro.gravar; MovixRegistro.gravar = async () => { throw Object.assign(new Error("falha"), ${JSON.stringify({ ...(codigo ? { codigo } : {}), ...(nome ? { name: nome } : {}) })}); }`);
const liberar = (a) => a.ev("MovixRegistro.gravar = __g");
// o localStorage recusa gravar
const semGravar = (a, nome) => { const P = a.w.Storage.prototype, set = P.setItem; P.setItem = () => { throw new a.w.DOMException("falha", nome); }; return () => { P.setItem = set; }; };

const CAUSAS = [["tempo_esgotado", null, DEMORA], ["banco_nao_respondeu", null, DEMORA], ["sem_espaco", null, ESPACO], [null, "QuotaExceededError", ESPACO],
  ["sem_indexeddb", null, INDISPONIVEL], [null, "InvalidStateError", INDISPONIVEL], [null, "SecurityError", INDISPONIVEL], ["transacao_desfeita", null, /^Não foi possível salvar neste aparelho\./], [null, null, /^Não foi possível salvar neste aparelho\./]];
for (const [codigo, nome, esperada] of CAUSAS) {
  test("falha ao gravar (" + (codigo || nome || "desconhecida") + "): mensagem da causa, formulário preenchido, nada salvo; repetir grava um só", com(async (a) => {
    preencher(a); const antes = preenchido(a), lista = a.ls("motograna:movimentacoes"); recusar(a, codigo, nome);
    const m = await lancar(a);
    assert.match(m, esperada); assert.match(m, /Nada foi alterado/);
    if (esperada !== ESPACO) assert.doesNotMatch(m, /cheio|espaço/i, "não culpa a falta de espaço");
    assert.deepEqual(preenchido(a), antes); assert.equal(a.json("movimentacoes.length"), 0); assert.equal(a.ls("motograna:movimentacoes"), lista);
    liberar(a); assert.equal(await lancar(a), ""); assert.equal(a.json("movimentacoes.length"), 1); assert.equal(campo(a, "descricao").value, "");
  }));
}
for (const [nome, esperada] of [["QuotaExceededError", ESPACO], ["SecurityError", INDISPONIVEL]]) {
  test("espelho recusa gravar (" + nome + "): lançamento, metas, remuneração, fidelidade e turno dizem a causa certa", com(async (a) => {
    a.ev("var _avisos = []; const _t = toast; toast = (x, e) => { if (x) _avisos.push(x); _t(x, e); }");
    preencher(a); val(a, { campoMeta: 100, campoMetaMensal: 200, ganhoFixoTurno: 10, valorEntregaTurno: 2, fidMeta: 10, fidRecompensa: "Corte grátis" });
    const volta = semGravar(a, nome);
    assert.match(await lancar(a), esperada);
    for (const [acao, id] of [["aoSalvarMeta()", "mensagemMeta"], ["aoSalvarMetaMensal()", "mensagemMetaMensal"], ["aoSalvarRemuneracao()", "mensagemRemuneracao"], ["aoSalvarFidelidade({ preventDefault() {} })", "mensagemFidelidade"]]) {
      a.ev(acao); await a.quieto(); assert.match(campo(a, id).textContent, esperada, acao);
    }
    a.ev("_avisos = []; aoClicarTurnoPrincipalAgora()"); await a.quieto(); assert.match(a.json("_avisos").at(-1), esperada); assert.equal(a.json("turnoAtual"), null);
    volta(); assert.equal(await lancar(a), ""); assert.equal(a.json("movimentacoes.length"), 1);
  }));
}
test("meta: se o registro não confirma a tempo, a mensagem fala da demora e a meta anterior continua", com(async (a) => {
  a.ev(`var __c = MovixRegistro.confirmado; MovixRegistro.confirmado = async () => { throw Object.assign(new Error("tempo_esgotado"), { codigo: "tempo_esgotado" }); }`);
  val(a, { campoMeta: 900 }); a.ev("aoSalvarMeta()"); await a.quieto();
  assert.match(campo(a, "mensagemMeta").textContent, DEMORA); assert.equal(a.json("metaSemanal"), 500); assert.equal(a.ls("motograna:metaSemanal"), "500"); assert.equal(campo(a, "campoMeta").value, "900");
  a.ev("MovixRegistro.confirmado = __c; aoSalvarMeta()"); await a.quieto(); assert.equal(a.json("metaSemanal"), 900);
}, { "motograna:metaSemanal": "500" }));
test("mudança ainda não confirmada: não diz que salvou nem afirma que o aparelho está cheio", com(async (a) => {
  assert.match(a.ev("ERRO_PENDENTE"), /ainda não foi confirmada/); assert.doesNotMatch(a.ev("ERRO_PENDENTE"), /cheio|bloqueado|Nada foi alterado/);
}));
