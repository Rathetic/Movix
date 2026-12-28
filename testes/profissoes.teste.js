/* Profissões do perfil: lista em grupos, módulos sugeridos, exemplos dos campos e perfis já gravados. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, espera, RAIZ } = require("./_app");
async function app(perfil) { const a = await criarApp({ seed: perfil ? { "motograna:perfil": perfil } : {} }); await espera(30); return a; }
const $ = (a, id) => a.w.document.getElementById(id);
test("lista em grupos, sem repetição, com as profissões pedidas e as antigas no lugar", async () => {
  const a = await app(), sel = $(a, "perfilProfissao"), ops = [...sel.options].slice(1);
  for (const id of ["mecanico", "pedreiro", "eletricista", "motoboy", "motorista_app", "motorista_particular", "barbeiro", "cabeleireiro", "manicure", "maquiador", "outro"]) assert.ok(ops.some((o) => o.value === id), id);
  assert.ok(ops.length >= 45); assert.equal(new Set(ops.map((o) => o.value)).size, ops.length); assert.equal(new Set(ops.map((o) => o.textContent)).size, ops.length);
  assert.equal(sel.querySelectorAll("optgroup").length, 7); assert.equal(ops.at(-1).value, "outro");
  assert.ok(a.ev("Object.values(PROFISSOES).every((p) => Object.keys(MODULOS).every((m) => typeof p.modulos[m] === 'boolean') && p.receitas.every((r) => GRUPOS_RECEITA.some((g) => g.chave === r)))"));
  assert.ok(a.ev("Object.values(PRESTADORES).flat().every((x) => x.length === 7 && /^[a-z_]+$/.test(x[0]))")); a.fechar();
});
test("escolher sugere os módulos, salva e muda os exemplos; sem perfil fica como antes", async () => {
  const a = await app(), antes = $(a, "servicoNome").placeholder; assert.equal(antes, "Ex.: Corte masculino");
  $(a, "perfilProfissao").value = "eletricista"; $(a, "perfilProfissao").dispatchEvent(new a.w.Event("change"));
  assert.deepEqual(["garagem", "jornada", "frete", "servicos", "clientes", "fidelidade"].map((m) => $(a, "modulo-" + m).checked), [true, false, false, true, true, false]);
  $(a, "formPerfil").dispatchEvent(new a.w.Event("submit", { cancelable: true })); await a.quieto();
  assert.equal(a.lsJson("motograna:perfil").profissao, "eletricista"); assert.equal($(a, "servicoNome").placeholder, "Ex.: Instalar chuveiro"); assert.equal($(a, "agNome").placeholder, "Ex.: Instalar chuveiro");
  a.ev("definirPerfil({ profissao: 'outro', modulos: {} })"); assert.equal($(a, "servicoNome").placeholder, antes);
  a.ev("definirPerfil({ profissao: 'taxista', modulos: {} })"); assert.equal(a.ev("atividadePadraoDoPerfil()"), "corrida"); a.fechar();
});
test("perfil antigo continua igual, com os módulos que a pessoa deixou", async () => {
  const p = { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: false, servicos: true, clientes: false, fidelidade: true }, atualizadoEm: "2026-12-01T00:00:00.000Z" }, a = await app(p);
  assert.deepEqual(a.json("perfilProfissional"), p); assert.equal($(a, "perfilProfissao").value, "barbeiro"); assert.equal($(a, "servicoNome").placeholder, "Ex.: Corte masculino"); a.fechar();
});
test("a Assistente entende o serviço dessas profissões", async () => {
  const a = await app(); for (const t of ["recebi 800 da obra", "ganhei 150 de uma instalação", "ganhei 90 no conserto", "recebi 60 da aula"]) assert.equal(a.ev("MovixAssistente.entender(" + JSON.stringify(t) + ").rascunho.categoria"), "Serviço prestado", t); a.fechar();
});
test("site e app Android iguais", () => { for (const f of ["script.js", "assistente.js"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8")); });
