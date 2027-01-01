/* Busca de 31/12 (24ª): "Marcar de novo" não leva o orçamento de outra pessoa, aviso ao marcar em dia que já passou, comissão ao repetir e a Agenda no Assistente. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { criarApp, espera } = require("./_app");
const HOJE = new Date(), dia = (n) => { const d = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const PERFIL = { "motograna:perfil": { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: false } } };
const SERVICO = { id: "s1", nome: "Corte", preco: 40, ativo: true };
const horario = (id, data, hora, mais) => ({ id, data, hora, minutos: 30, nome: "Corte", servicoId: "s1", preco: 40, quem: "Maria", ...mais });
const abrir = (seed, op = {}) => criarApp({ carregarSync: false, seed: { ...PERFIL, "motograna:servicos": [SERVICO], ...seed }, ...op });
const v = (a, id) => a.w.document.getElementById(id);
const enviar = async (a, id) => { v(a, id).dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); await espera(20); await a.quieto(); await espera(20); };

test("\"Marcar de novo\" no meio de um orçamento: o horário novo não é o daquele orçamento, e a observação e a repetição dele não vão junto", async () => {
  const a = await abrir({
    "motograna:agenda": [horario("h1", dia(-1), "10:00", { faltou: true })],
    "motograna:orcamentos": [{ id: "o1", nome: "João", data: dia(-1), validade: 7, campos: [["Data", "sábado"]], itens: [{ nome: "Corte", qtd: 1, preco: 55 }], deslocamento: 0, desconto: 0, total: 55, situacao: "aprovado" }]
  });
  try {
    a.ev("marcarDoOrcamento('o1')");
    v(a, "agRepetir").value = "7"; a.ev("ajustarRepetir()");
    a.ev("marcarDeNovo(extras.agenda[0])");
    assert.equal(v(a, "agObs").value, ""); assert.equal(v(a, "agRepetir").value, "0"); assert.equal(v(a, "blocoAgVezes").hidden, true);
    v(a, "agData").value = dia(1);
    await enviar(a, "formAgenda");
    assert.equal(a.json("extras.agenda.length"), 2); assert.equal(a.json("extras.agenda[1].quem"), "Maria");
    assert.equal(a.json("extras.orcamentos[0].horarioId || null"), null);      // João continua esperando o horário dele
  } finally { a.fechar(); }
});

test("marcar em dia que já passou pergunta antes; hoje e dia futuro, não", async () => {
  let resposta = false;
  const a = await abrir({}, { confirmar: () => resposta });
  const marcar = async (data) => { Object.entries({ agServico: "s1", agCliente: "__sem", agQuem: "Maria", agHora: "10:00", agData: data, agPreco: "40" }).forEach(([id, x]) => { v(a, id).value = x; }); await enviar(a, "formAgenda"); };
  try {
    a.ev("mostrarDia('" + dia(-1) + "')");
    assert.equal(v(a, "agData").value, dia(-1));      // olhar um dia que passou já põe a data dele no formulário
    await marcar(dia(-1));
    assert.equal(a.json("extras.agenda.length"), 0); assert.match(a.dialogos.join(), /já passou/); assert.equal(v(a, "agQuem").value, "Maria");
    resposta = true; await marcar(dia(-1)); assert.equal(a.json("extras.agenda.length"), 1);
    resposta = false; const antes = a.dialogos.length; await marcar(dia(0)); await marcar(dia(2));
    assert.equal(a.json("extras.agenda.length"), 3); assert.equal(a.dialogos.length, antes);
  } finally { a.fechar(); }
});

test("repetir atendimento traz quem atendeu, e não quem ficou escolhido no formulário", async () => {
  const at = (id, mais) => ({ id, servicoId: "s1", nome: "Corte", data: dia(-3), precoTabela: 40, desconto: 0, valor: 40, ...mais });
  const a = await abrir({
    "motograna:profissionais": [{ id: "p1", nome: "Ana", percentual: 40, ativo: true }, { id: "p2", nome: "Bia", percentual: 50, ativo: true }, { id: "p3", nome: "Caio", percentual: 30, ativo: false }],
    "motograna:atendimentos": [at("a1", { comissao: { profissionalId: "p1", nome: "Ana", percentual: 40 } }), at("a2"), at("a3", { comissao: { profissionalId: "p3", nome: "Caio", percentual: 30 } })]
  });
  a.w.MovixPlanos = { liberado: () => true, podeCriar: () => ({ ok: true }) };
  try {
    a.ev("atualizarTela()");
    for (const [id, quem] of [["a1", "p1"], ["a2", ""], ["a3", ""]]) { v(a, "atendProfissional").value = "p2"; a.ev("repetirAtendimento('" + id + "')"); assert.equal(v(a, "atendProfissional").value, quem, id); }
    a.ev("repetirAtendimento('a1')"); await enviar(a, "formAtendimento");
    assert.equal(a.json("extras.atendimentos[3].comissao.profissionalId"), "p1");
  } finally { a.fechar(); }
});

test("Assistente: a agenda de um dia do mês, do próximo horário e da semana que vem, e não a de hoje", async () => {
  // quarta, 23/12/2026
  const a = await abrir({ "motograna:agenda": [horario("h0", "2026-12-23", "09:00"), horario("h1", "2026-12-28", "10:00"), horario("h2", "2026-12-30", "11:00"), horario("h3", "2027-01-05", "12:00"), horario("h4", "2027-02-10", "13:00")] });
  const r = (t) => { const x = a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", new Date(2026, 11, 23, 12))"); return [x.texto, ...(x.linhas || []).map((l) => l.nome)].join(" | "); };
  try {
    assert.match(r("quais meus horários hoje?"), /marcado hoje.*09:00/);
    assert.match(r("tenho horário dia 30?"), /quarta, 30\/12.*11:00/);
    assert.match(r("tenho horário dia 5?"), /terça, 05\/01.*12:00/);      // dia 5 de dezembro já passou: é o que vem
    assert.match(r("agenda do dia 10/02"), /quarta, 10\/02.*13:00/);
    assert.match(r("agenda do dia 10 de fevereiro"), /quarta, 10\/02.*13:00/);
    assert.match(r("agenda do dia 31/02"), /Não entendi a data/);
    assert.match(r("minha agenda na próxima quarta"), /quarta, 30\/12.*11:00/);
    assert.match(r("minha agenda na quarta"), /marcado hoje/);
    const semana = r("minha agenda da semana que vem"); assert.match(semana, /2 horários marcados na semana que vem/); assert.doesNotMatch(semana, /09:00|12:00/);
    assert.match(r("minha agenda da semana"), /nos próximos 7 dias/); assert.match(r("próximos horários da semana"), /nos próximos 7 dias/);
    assert.match(r("qual meu próximo horário?"), /próximo horário é segunda, 28\/12, às 10:00: Maria, Corte\./);      // o de hoje, às 9h, já passou
  } finally { a.fechar(); }
});

test("Assistente: o mês e a semana da pergunta seguem a data recebida", async () => {
  const a = await abrir({});
  try { assert.deepEqual(a.json("obterPeriodos(new Date(2025, 1, 12, 12)).map((p) => p.inicio + ' ' + p.fim)"), ["2025-02-12 2025-02-12", "2025-02-10 2025-02-16", "2025-02-01 2025-02-28"]); } finally { a.fechar(); }
});
