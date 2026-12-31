/* Busca de 31/12 (22ª): módulos desligados no perfil não deixam gasto, turno, horário nem cliente sem saída. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp } = require("./_app");
const DIA = "2026-12-23", HOJE = "new Date(2026, 11, 23, 12)";
const perfil = (profissao, m) => ({ "motograna:perfil": { profissao, modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: false, ...m } } });
const abrir = (seed) => criarApp({ carregarSync: false, seed });
const v = (a, id) => a.w.document.getElementById(id);
const opcoes = (a, id) => [...v(a, id).options].map((o) => o.value);
const enviar = async (a, id) => { v(a, id).dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await a.espera(60); };
const pedir = (a, t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")");
const despesa = (a) => { const r = a.w.document.querySelector('input[name="tipo"][value="despesa"]'); r.checked = true; r.dispatchEvent(new a.w.Event("change", { bubbles: true })); };

test("sem a Garagem no perfil, combustível e pedágio são lançados no Financeiro", async () => {
  const a = await abrir(perfil("barbeiro"));
  try {
    despesa(a);
    const l = opcoes(a, "categoria");
    ["Combustível", "Manutenção veicular", "Pedágio", "Multa"].forEach((c) => assert.ok(l.includes(c), c));
    assert.ok(!l.includes("Manutenção"), "o nome antigo não volta");
    assert.equal(a.w.document.querySelector("#formMovimentacao .dica[data-modulo=garagem] a").getAttribute("href"), "#/garagem");
    v(a, "categoria").value = "Combustível"; v(a, "valor").value = "50"; v(a, "data").value = DIA;
    await enviar(a, "formMovimentacao");
    assert.deepEqual(a.json("movimentacoes.map((m) => [m.tipo, m.categoria, m.valor])"), [["despesa", "Combustível", 50]]);
    assert.equal(a.json("calcularTotais().despesas"), 50);
  } finally { a.fechar(); }
});

test("com a Garagem ligada, continua tudo pela Garagem", async () => {
  const a = await abrir(perfil("motoboy", { garagem: true }));
  try {
    despesa(a);
    assert.ok(!opcoes(a, "categoria").includes("Combustível")); assert.ok(opcoes(a, "categoria").includes("Financiamento do veículo"));
    assert.match(pedir(a, "gastei 50 de gasolina").texto, /Garagem/);
  } finally { a.fechar(); }
});

test("Assistente sem a Garagem prepara o registro em vez de mandar para uma tela escondida", async () => {
  const a = await abrir(perfil("barbeiro"));
  try {
    assert.deepEqual([pedir(a, "gastei 50 de gasolina"), pedir(a, "paguei 90 de oleo"), pedir(a, "gastei 25 no almoço")].map((r) => [r.rascunho.tipo, r.rascunho.valor, r.rascunho.categoria]),
      [["despesa", 50, "Combustível"], ["despesa", 90, "Manutenção veicular"], ["despesa", 25, "Alimentação"]]);
    assert.deepEqual(pedir(a, "quanto ganho por hora?").links, [["Abrir o perfil", "#/conta"]]);
  } finally { a.fechar(); }
});

test("a Jornada não desliga com turno aberto ou sem registro", async () => {
  const mod = { jornada: true, servicos: false, clientes: false };
  for (const [seed, re] of [[{ "motograna:turnoAtual": { inicio: Date.now() - 3600000, pausas: [] } }, /em andamento/], [{ "motograna:turnoEncerrado": { id: "t9", inicio: Date.now() - 7200000, fim: Date.now() - 3600000, pausaMin: 0 } }, /sem registro/]]) {
    const a = await abrir({ ...perfil("motoboy", mod), ...seed });
    try {
      assert.ok(a.json("Boolean(turnoAtual || turnoEncerrado)"), "o turno abriu");
      v(a, "modulo-jornada").checked = false;
      await enviar(a, "formPerfil");
      assert.match(v(a, "mensagemPerfil").textContent, re); assert.equal(a.json("moduloAtivo('jornada')"), true);
    } finally { a.fechar(); }
  }
});

test("perfil que veio de outro aparelho sem a Jornada: o aviso do turno leva à Conta", async () => {
  const a = await abrir({ ...perfil("motoboy"), "motograna:turnoAtual": { inicio: Date.now() - 3600000, pausas: [] } });
  try {
    const link = [...v(a, "listaAlertas").querySelectorAll("a")].find((x) => /Turno/.test(x.textContent));
    assert.equal(link.getAttribute("href"), "#/conta"); assert.match(link.closest("li").textContent, /Ligue em Conta/);
  } finally { a.fechar(); }
});

test("histórico do cliente só oferece Marcar horário quando a Agenda existe", async () => {
  for (const servicos of [false, true]) {
    const a = await abrir({ ...perfil("motoboy", { servicos }), "motograna:clientes": [{ id: "c1", nome: "Ana Lima" }] });
    try { assert.equal(a.json("[...acoesDoCliente(extras.clientes[0]).querySelectorAll('button')].some((b) => b.textContent === 'Marcar horário')"), servicos); } finally { a.fechar(); }
  }
});

test("horário de cliente cadastrado, com Clientes desligado: o nome vai para a observação do atendimento", async () => {
  const a = await abrir({ ...perfil("barbeiro", { clientes: false }), "motograna:clientes": [{ id: "c1", nome: "Ana Lima" }],
    "motograna:agenda": [{ id: "h1", data: DIA, hora: "10:00", minutos: 30, nome: "Corte", servicoId: null, preco: 40, clienteId: "c1", observacao: "franja" }] });
  try {
    a.json("(registrarHorario('h1'), 1)");
    assert.equal(v(a, "atendObs").value, "Ana Lima • franja"); assert.equal(v(a, "atendCliente").value, "");
  } finally { a.fechar(); }
});

test("pular o mês de uma conta por engano tem Desfazer", async () => {
  const a = await abrir({ ...perfil("barbeiro"), "motograna:contas": [{ id: "k1", nome: "Internet", categoria: "Internet", valor: 100, dia: 10, inicio: "2020-01", feitos: {} }] });
  try {
    const mes = a.json("somarMeses(dataParaTexto(new Date()).slice(0, 7), -1)");
    a.json("(marcarPulado('k1', '" + mes + "', true), 1)"); await a.espera(80);
    assert.equal(a.json("situacaoDoMes(extras.contas[0], '" + mes + "')"), "pulado");
    a.w.document.querySelector("#toast .toast-botao").click(); await a.espera(80);
    assert.equal(a.json("situacaoDoMes(extras.contas[0], '" + mes + "')"), "aberto");
  } finally { a.fechar(); }
});

test("campo do Assistente gruda no rodapé: a regra da foto de cabeçalho não troca a posição dele", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "style.css"), "utf8");
  const regra = css.split("\n").find((l) => l.includes(".jor-cabecalho ~ ") && l.includes("position: relative; z-index: 1"));
  assert.ok(regra, "a regra da foto existe"); assert.match(regra, /~ :where\(:not\(\.as-escrever\)\) \{/);
  assert.match(css, /\.assistente:has\(\.as-cartao\) \.as-escrever \{ position: static; \}/);
});
