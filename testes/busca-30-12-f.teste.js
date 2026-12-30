/* Busca de 30/12 (14ª): sobras no formulário de atendimento, "Sem fonte" no turno, reajuste e edição de turno e atendimento. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), { criarApp, SEED_BASE, RAIZ } = require("./_app");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const HOJE = (() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, "0")).join("-"); })();
const el = (a, id) => a.w.document.getElementById(id);
const muda = (a, id, valor) => { el(a, id).value = valor; el(a, id).dispatchEvent(new a.w.Event("change", { bubbles: true })); };
const PERFIL = (profissao, ligados) => ({ profissao, modulos: Object.fromEntries(["garagem", "jornada", "frete", "servicos", "clientes", "fidelidade"].map((m) => [m, ligados.includes(m)])) });
const SALAO = { "motograna:perfil": PERFIL("barbeiro", ["servicos", "clientes"]), "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }, { id: "s2", nome: "Barba", preco: 30, ativo: true }],
  "motograna:clientes": [{ id: "c1", nome: "Lia" }], "motograna:produtos": [{ id: "p1", nome: "Pomada", custo: 10, preco: 20, ativo: true }],
  "motograna:atendimentos": [{ id: "a1", servicoId: "s2", clienteId: "c1", nome: "Barba", data: HOJE, precoTabela: 30, desconto: 0, valor: 30, pagamento: "pix" }],
  "motograna:movimentacoes": [{ id: "m1", descricao: "Barba", tipo: "ganho", categoria: "Serviço prestado", valor: 30, data: HOJE, origem: { tipo: "servico", id: "a1" } }],
  "motograna:agenda": [{ id: "h1", data: HOJE, hora: "10:00", minutos: 30, nome: "Barba", servicoId: "s2", preco: 30, quem: "Rui" }],
  "motograna:orcamentos": [{ id: "o1", nome: "Rui", data: HOJE, validade: 7, campos: [], itens: [{ nome: "Barba", qtd: 1, preco: 30 }], deslocamento: 0, desconto: 0, total: 30, situacao: "aprovado" }] };
const PRO = { plano: "premium", origem: "assinatura", valido_ate: new Date(Date.now() + 9e8).toISOString(), ciclo: "mensal", cancelar_no_fim: false, sem_anuncios: true, max_veiculos: null, teste_disponivel: false };
async function salao() {
  const a = await criarApp({ carregarSync: false, sessao: { access_token: "t", refresh_token: "r", expires_at: Date.now() + 9e8, user: { id: "u1", email: "teste@example.com" } }, seed: { ...SEED_BASE(), ...SALAO } });
  a.w.fetch = async (url) => { const ok = /meu_plano$/.test(String(url)); return { ok, status: ok ? 200 : 404, json: async () => (ok ? [PRO] : {}) }; };
  a.ev(fs.readFileSync(path.join(RAIZ, "planos.js"), "utf8")); await espera(40); a.ev("atualizarTela()");
  return a;
}
const FONTE = { id: "f1", nome: "iFood", dataInicio: "2026-01-01", ativa: true, atividade: "entrega", tipo: "plataforma", codigo: "ifood", padrao: true };
const OUTRA = { id: "f2", nome: "Pizzaria", dataInicio: "2026-01-01", ativa: true, atividade: "entrega", tipo: "propria" };
const motoboy = (mais = {}) => criarApp({ carregarSync: false, seed: { ...SEED_BASE(), "motograna:perfil": PERFIL("motoboy", ["garagem", "jornada", "frete"]), "motograna:fontes": [FONTE, OUTRA], ...mais } });

for (const [nome, abrir] of [["Repetir", 'repetirAtendimento("a1")'], ["o horário da agenda", 'registrarHorario("h1")'], ["o orçamento aprovado", 'registrarDoOrcamento("o1")']]) {
  test("o que ficou de um atendimento não passa para " + nome, async () => {
    const a = await salao();
    try {
      muda(a, "atendServico", "s1"); el(a, "atendMaterial").value = "p1"; a.ev("aoAdicionarMaterial()"); el(a, "atendMaterial").value = "p1";
      el(a, "atendObs").value = "sobra"; el(a, "atendRecebido").checked = false;
      a.ev(abrir); await espera(30);
      assert.equal(await a.ev("registrarAtendimento()"), true);
      const novo = a.json("extras.atendimentos[extras.atendimentos.length - 1]");
      assert.equal(novo.nome, "Barba"); assert.equal(novo.materiais, undefined); assert.equal(novo.recebido, undefined); assert.doesNotMatch(novo.observacao || "", /sobra/);
    } finally { a.fechar(); }
  });
}

test("turno iniciado sem fonte continua sem fonte em \"Preencher no formulário\"", async () => {
  const fim = Date.now() - 60000, a = await motoboy();
  try {
    a.ev('turnoEncerrado = { id: "t1", inicio: ' + (fim - 3600000) + ', fim: ' + fim + ', pausaMin: 0, fonteId: "", atividade: "entrega" }; aoPreencherFormularioDoResumo()');
    assert.equal(el(a, "fonteTurno").value, "");
    el(a, "ganhosTurno").value = "80"; el(a, "entregasTurno").value = "5";
    await a.ev("aoSalvarTurno({ preventDefault() {} })");
    assert.equal(a.ev("extras.turnos.length"), 1); assert.equal(a.ev('fonteDoTurno("t1")'), null);
    assert.equal(el(a, "fonteTurno").value, "f1");                          // o próximo volta a vir com a padrão
  } finally { a.fechar(); }
});

test("\"Sem fonte\" escolhido no formulário não volta para a padrão quando a tela se redesenha", async () => {
  const a = await motoboy();
  try { muda(a, "fonteTurno", ""); a.ev("atualizarTela()"); assert.equal(el(a, "fonteTurno").value, ""); muda(a, "fonteTurno", "f2"); a.ev("atualizarTela()"); assert.equal(el(a, "fonteTurno").value, "f2"); } finally { a.fechar(); }
});

test("editar o turno troca a fonte, e o saldo a receber acompanha", async () => {
  const a = await motoboy({ "motograna:turnos": [{ id: "t1", data: HOJE, inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 100, entregas: 8, pausaMin: 0 }], "motograna:turnoFontes": [{ id: "t1", fonteId: "f1" }],
    "motograna:movimentacoes": [{ id: "m1", descricao: "Ganhos do turno", tipo: "ganho", categoria: "iFood", valor: 100, data: HOJE, origem: { tipo: "turno", id: "t1" } }] });
  const editar = async (campos) => { a.ev('editarRegistro("turnos", "t1")'); Object.entries(campos).forEach(([k, v]) => { el(a, "editar-" + k).value = v; }); await a.ev("aoSalvarEdicao({ preventDefault() {} })"); };
  try {
    const sugerida = a.ev("categoriaDoTurno('t1')"); a.ev("movimentacoes[0].categoria = " + JSON.stringify(sugerida));
    await editar({ fonte: "f2" });
    assert.deepEqual(a.json('[saldoDaFonte(fontePorId("f1")).saldo, saldoDaFonte(fontePorId("f2")).saldo]'), [0, 100]);
    assert.equal(a.ev("movimentacoes[0].categoria"), "Entrega particular");     // a categoria era a sugerida: segue a fonte
    await editar({ fonte: "f1", categoria: "Outros" }); assert.equal(a.ev("movimentacoes[0].categoria"), "Outros");       // escolhida pela pessoa: fica
    await editar({ fonte: "" }); assert.equal(a.ev('fonteDoTurno("t1")'), null);
    await editar({ ganhos: "120" }); assert.equal(a.ev("movimentacoes[0].valor"), 120); assert.equal(a.ev("extras.turnoFontes.filter((x) => x.fonteId).length"), 0);
  } finally { a.fechar(); }
});

test("fonte desativada continua no turno ao editar outra coisa", async () => {
  const a = await motoboy({ "motograna:fontes": [{ ...FONTE, ativa: false, padrao: undefined }, OUTRA], "motograna:turnos": [{ id: "t1", data: HOJE, inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 100, entregas: 8, pausaMin: 0 }], "motograna:turnoFontes": [{ id: "t1", fonteId: "f1" }] });
  try { a.ev('editarRegistro("turnos", "t1")'); assert.equal(el(a, "editar-fonte").value, "f1"); el(a, "editar-entregas").value = "9"; await a.ev("aoSalvarEdicao({ preventDefault() {} })"); assert.equal(a.ev('fonteDoTurno("t1").id'), "f1"); assert.equal(a.ev("extras.turnos[0].entregas"), 9); } finally { a.fechar(); }
});

test("atendimento marcado como recebido por engano volta a ficar a receber, sem mexer no ganho", async () => {
  const a = await salao();
  try {
    a.ev('editarRegistro("atendimentos", "a1")'); assert.equal(el(a, "editar-situacao").value, "recebido");
    el(a, "editar-situacao").value = "receber"; await a.ev("aoSalvarEdicao({ preventDefault() {} })");
    assert.deepEqual(a.json("[extras.atendimentos[0].recebido, extras.atendimentos[0].pagamento === undefined, atendimentosAReceber().length, movimentacoes.length, movimentacoes[0].valor]"), [false, true, 1, 1, 30]);
    a.ev('abrirHistoricoCliente("c1")'); assert.match(el(a, "listaHistoricoCliente").textContent, /a\sreceber/);
    a.ev('editarRegistro("atendimentos", "a1")'); el(a, "editar-situacao").value = "recebido"; await a.ev("aoSalvarEdicao({ preventDefault() {} })");
    assert.equal(a.ev("extras.atendimentos[0].recebido"), undefined);
  } finally { a.fechar(); }
});

test("aumento arredondado nunca baixa o preço, e desconto arredondado nunca sobe", async () => {
  const a = await salao();
  try {
    a.ev("extras.servicos = [{ id: 's1', nome: 'Corte', preco: 11, ativo: true }, { id: 's2', nome: 'Barba', preco: 14, ativo: true }]");
    const novos = (p, passo) => a.json("precosReajustados(" + p + "," + passo + ").map((x) => [x.s.preco, x.novo])").sort((x, y) => x[0] - y[0]);
    assert.deepEqual(novos(5, 5), [[14, 15]]); assert.deepEqual(novos(-5, 5), [[11, 10]]);
  } finally { a.fechar(); }
});
