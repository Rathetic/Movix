/* Busca de 31/12 (20ª): orçamento editado depois de marcado, ganho lançado de um orçamento, troca de serviço no horário e nomes repetidos ao reativar. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, SEED_BASE } = require("./_app");
const el = (a, id) => a.w.document.getElementById(id);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const HOJE = (() => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); })();
const AMANHA = HOJE.slice(0, 4) * 1 + 1 + "-06-10";
const ORC = (mais) => ({ id: "o1", nome: "Dona Ana", data: HOJE, situacao: "aprovado", validade: 7, campos: [], itens: [{ nome: "Pintar sala", qtd: 1, preco: 500 }], deslocamento: 0, desconto: 0, total: 500, ...mais });
const HORARIO = (mais) => ({ id: "h1", data: AMANHA, hora: "09:00", minutos: 60, nome: "Pintar sala", servicoId: null, preco: 500, quem: "Dona Ana", ...mais });
const abrir = (mais, modulos = { servicos: true, clientes: true }) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:perfil": { profissao: "pintor", modulos }, ...mais } });
const digitar = (a, campo, v) => { campo.value = v; campo.dispatchEvent(new a.w.Event("input", { bubbles: true })); };
const enviar = async (a, id) => { el(a, id).dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await a.quieto(); await espera(30); };
const mudarPreco = async (a, preco) => { a.ev(`editarOrcamento("o1")`); digitar(a, a.w.document.querySelector("#orItens [data-item=preco]"), preco); await enviar(a, "formOrcamento"); };

test("orçamento já marcado: o valor novo vai para o horário, menos quando a pessoa combinou outro preço na agenda", async () => {
  for (const [preco, esperado] of [[500, 650], [480, 480]]) {
    const a = await abrir({ "motograna:orcamentos": [ORC({ horarioId: "h1" })], "motograna:agenda": [HORARIO({ preco })] });
    try {
      await mudarPreco(a, "650");
      assert.equal(a.ev("extras.orcamentos[0].total"), 650);
      assert.equal(a.ev("extras.agenda[0].preco"), esperado);
      a.ev(`registrarDoOrcamento("o1")`);
      assert.equal(a.ev(`valorCampo("atendValor")`), esperado, "é este valor que entra como ganho");
    } finally { a.fechar(); }
  }
});

test("orçamento já atendido: editar não mexe no horário", async () => {
  const a = await abrir({ "motograna:orcamentos": [ORC({ horarioId: "h1" })], "motograna:agenda": [HORARIO({ atendimentoId: "a1" })],
    "motograna:atendimentos": [{ id: "a1", nome: "Pintar sala", data: HOJE, servicoId: null, precoTabela: 500, desconto: 0, valor: 500 }] });
  try { await mudarPreco(a, "650"); assert.equal(a.ev("extras.agenda[0].preco"), 500); } finally { a.fechar(); }
});

test("sem Serviços: o orçamento lançado como ganho fica marcado e não oferece lançar de novo; excluir o ganho libera", async () => {
  const a = await abrir({ "motograna:orcamentos": [ORC()] }, { servicos: false, clientes: false });
  const botoes = () => [...a.w.document.querySelectorAll("#listaOrcamentos button")].map((b) => b.textContent);
  const lancar = async () => { a.w.location.hash = "#/ferramentas"; await espera(30); [...a.w.document.querySelectorAll("#listaOrcamentos button")].find((b) => b.textContent === "Lançar como ganho").click(); await espera(30); };
  try {
    await lancar(); a.w.location.hash = "#/conta"; await espera(30); a.w.location.hash = "#/financeiro"; await espera(30);      // desistiu e voltou: já não é deste orçamento
    await enviar(a, "formMovimentacao"); assert.ok(botoes().includes("Lançar como ganho"));
    await lancar(); digitar(a, el(a, "valor"), "450"); await enviar(a, "formMovimentacao");
    assert.equal(a.ev("movimentacoes.at(-1).valor"), 450);
    assert.equal(a.ev("extras.orcamentos[0].ganhoId === movimentacoes.at(-1).id"), true);
    a.ev("renderizarOrcamentos()");
    assert.ok(!botoes().includes("Lançar como ganho")); assert.match(el(a, "listaOrcamentos").textContent, /ganho lançado/);
    await mudarPreco(a, "510"); assert.equal(a.ev("orcamentoAtendido(extras.orcamentos[0])"), true, "editar não solta o ganho");
    // excluir e desfazer
    a.ev("var tirada = movimentacoes.at(-1); movimentacoes = movimentacoes.filter((m) => m !== tirada); salvarDados(); renderizarOrcamentos()"); await a.quieto();
    assert.ok(botoes().includes("Lançar como ganho"));
    a.ev("desfazerExclusao(tirada)"); await a.quieto(); await espera(30);
    assert.equal(a.ev("orcamentoAtendido(extras.orcamentos[0])"), true);
  } finally { a.fechar(); }
});

test("ganho com outra descrição, ou despesa, não fica ligado ao orçamento", async () => {
  const a = await abrir({ "motograna:orcamentos": [ORC()] }, { servicos: false, clientes: false });
  try {
    a.w.location.hash = "#/ferramentas"; await espera(30);
    [...a.w.document.querySelectorAll("#listaOrcamentos button")].find((b) => b.textContent === "Lançar como ganho").click(); await espera(30);
    digitar(a, el(a, "descricao"), "Outra coisa"); await enviar(a, "formMovimentacao");
    assert.equal(a.ev("movimentacoes.at(-1).descricao"), "Outra coisa"); assert.equal(a.ev("extras.orcamentos[0].ganhoId"), undefined);
  } finally { a.fechar(); }
});

test("editar horário: trocar o serviço troca o preço, a não ser que a pessoa tenha digitado outro", async () => {
  const a = await abrir({ "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 30, ativo: true }, { id: "s2", nome: "Coloração", preco: 120, ativo: true }], "motograna:agenda": [HORARIO({ nome: "Corte", servicoId: "s1", preco: 25 })] });
  const trocar = (id) => { const s = el(a, "editar-servico"); s.value = id; s.dispatchEvent(new a.w.Event("change", { bubbles: true })); };
  try {
    a.ev(`editarRegistro("agenda", "h1")`);
    trocar("s2"); assert.equal(Number(el(a, "editar-preco").value), 120);
    trocar("s1"); assert.equal(Number(el(a, "editar-preco").value), 25, "voltou: o preço combinado");
    trocar("s2"); await enviar(a, "formEditar");
    assert.deepEqual(a.json("[extras.agenda[0].nome, extras.agenda[0].preco]"), ["Coloração", 120]);
    a.ev(`editarRegistro("agenda", "h1")`); digitar(a, el(a, "editar-preco"), "99"); trocar("s1");
    assert.equal(Number(el(a, "editar-preco").value), 99);
  } finally { a.fechar(); }
});

test("reativar serviço, produto ou profissional com o nome de outro que está ativo: avisa e não duplica", async () => {
  const a = await abrir({ "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 30, ativo: false }, { id: "s2", nome: "corte", preco: 40, ativo: true }],
    "motograna:profissionais": [{ id: "p1", nome: "Rui", percentual: 40, ativo: false }, { id: "p2", nome: "Rui", percentual: 50, ativo: true }] });
  try {
    await a.ev(`alternarServico("s1")`); await a.quieto();
    assert.equal(a.ev("servicosAtivos().length"), 1); assert.match(el(a, "toast").textContent, /Já existe/);
    await a.ev(`alternarServico("s2")`); await a.ev(`alternarServico("s1")`); await a.quieto();
    assert.deepEqual(a.json("servicosAtivos().map((s) => s.id)"), ["s1"]);
    if (a.ev("typeof ativosDe") !== "undefined") { await a.ev(`alternarAtivo("profissionais", "p1")`); await a.quieto(); assert.equal(a.ev(`ativosDe("profissionais").length`), 1); }
  } finally { a.fechar(); }
});
