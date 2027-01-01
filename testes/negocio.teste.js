/* Funções do PRO (negocio.js): produtos e materiais, comissões, relatórios avançados e planilha, com planos.js real. */
"use strict";
const test = require("node:test"), abertos = [], assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, appLogado, SEED_BASE, espera, RAIZ } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const $ = (a, id) => a.w.document.getElementById(id);
const FREE = { plano: "free", origem: "free", valido_ate: null, ciclo: null, cancelar_no_fim: false, sem_anuncios: false, max_veiculos: 1, teste_disponivel: true };
const PRO = (ate = Date.now() + 9e8) => ({ ...FREE, plano: "premium", origem: "assinatura", ciclo: "mensal", sem_anuncios: true, max_veiculos: null, teste_disponivel: false, valido_ate: new Date(ate).toISOString() });
const PERFIL = { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } };
test.after(() => abertos.forEach((a) => a.fechar()));
async function abrir({ plano = PRO(), seed = {}, conta = true, ...resto } = {}) {
  const a = await criarApp({ sessao: conta ? new SupabaseFake().usuario("u1") : null, seed: { ...SEED_BASE(), "motograna:perfil": PERFIL, ...seed }, ...resto });
  abertos.push(a);
  a.w.fetch = async (url) => { const f = String(url).split("/").pop(); return { ok: f === "meu_plano", status: f === "meu_plano" ? 200 : 404, json: async () => (f === "meu_plano" ? [plano] : {}) }; };
  a.ev(fs.readFileSync(path.join(RAIZ, "planos.js"), "utf8")); await espera(40); a.ev("atualizarTela()");
  a.por = (campos) => Object.entries(campos).forEach(([id, v]) => { const c = $(a, id); if (c.type === "checkbox") c.checked = v; else c.value = v; });
  a.enviar = async (form) => { $(a, form).dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await espera(10); await a.quieto(); await espera(10); };
  a.mudar = (id) => $(a, id).dispatchEvent(new a.w.Event("change", { bubbles: true }));
  a.fin = () => a.json("movimentacoes.map((m) => [m.descricao, m.tipo, m.categoria, m.valor, m.data])");
  a.est = (id = "p1") => a.json("calcularEstoques().get(" + JSON.stringify(id) + ") || 0");
  return a;
}
const HOJE = "2026-12-10";
const produto = (id, nome, extra = {}) => ({ id, nome, custo: 10, preco: 25, ativo: true, ...extra });
const ajuste = (id, produtoId, qtd) => ({ id, produtoId, nome: "x", tipo: "ajuste", qtd, valor: 0, data: "2026-12-01" });
const prof = (id, nome, percentual, extra = {}) => ({ id, nome, percentual, ativo: true, ...extra });
const atend = (id, valor, extra = {}) => ({ id, servicoId: "s1", nome: "Corte", data: HOJE, precoTabela: valor, desconto: 0, valor, ...extra });
const SEED = { "motograna:produtos": [produto("p1", "Pomada")], "motograna:movimentosProduto": [ajuste("j1", "p1", 10)], "motograna:profissionais": [prof("f1", "João", 40)], "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }] };
const CARTOES = ["cardProdutos", "cardComissoes", "cardRelatorios", "cardPlanilha"];

test("FREE, vencido e sem conta: nada novo aparece; PRO: os quatro cartões aparecem", async () => {
  for (const [nome, op, livre] of [["free", { plano: FREE }, false], ["vencido", { plano: PRO(Date.now() - 1000) }, false], ["sem conta", { conta: false }, false], ["pro", {}, true]]) {
    const a = await abrir(op);
    CARTOES.forEach((c) => assert.equal($(a, c).hidden, !livre, nome + " " + c));
    assert.equal($(a, "blocoAtendComissao").hidden && $(a, "blocoAtendMateriais").hidden, true, "sem cadastro, o formulário do atendimento não muda");
    a.fechar();
  }
});

test("quem deixou o PRO consulta, edita e exclui; não cadastra nem movimenta, mesmo chamando direto", async () => {
  const a = await abrir({ plano: FREE, seed: SEED });
  assert.deepEqual(CARTOES.map((c) => $(a, c).hidden), [false, false, true, true]);
  assert.equal($(a, "formulariosProdutos").hidden, true); assert.equal($(a, "formulariosComissoes").hidden, true);
  a.por({ prodNome: "Gel", profNome: "Ana", profPercentual: "30", movProdQtd: "1", movProdValor: "5", movProdData: HOJE, pagComValor: "5", pagComData: HOJE });
  for (const f of ["formProduto", "formProfissional", "formMovProduto", "formPagComissao"]) await a.enviar(f);
  assert.deepEqual(a.json("[extras.produtos.length, extras.profissionais.length, extras.movimentosProduto.length, extras.pagamentosComissao.length, movimentacoes.length]"), [1, 1, 1, 0, 0]);
  assert.equal(a.json("Object.keys(dadosProDoAtendimento()).length"), 0);
  await a.ev("aoExportarPlanilha()"); assert.match($(a, "mensagemPlanilha").textContent, /do PRO/);
  await a.ev("removerExtra('produtos', 'p1')"); assert.equal(a.json("extras.produtos.length"), 0);
});

test("produto: cadastro com estoque inicial, compra, venda e ajuste; Financeiro certo", async () => {
  const a = await abrir();
  a.por({ prodNome: " Pomada ", prodCusto: "10", prodPreco: "25", prodInicial: "3", prodMinimo: "2" }); await a.enviar("formProduto");
  const id = a.json("extras.produtos[0].id"); assert.equal(a.est(id), 3); assert.deepEqual(a.fin(), []);
  a.por({ prodNome: "pomada" }); await a.enviar("formProduto"); assert.match($(a, "mensagemProduto").textContent, /já está/);
  a.por({ movProdTipo: "entrada", movProdQtd: "10", movProdValor: "120", movProdData: HOJE }); await a.enviar("formMovProduto");
  assert.equal(a.est(id), 13); assert.equal(a.json("extras.produtos[0].custo"), 12);
  a.por({ movProdTipo: "venda", movProdQtd: "2" }); a.mudar("movProdTipo"); assert.equal($(a, "movProdValor").value, "50", "sugere preço × quantidade");
  await a.enviar("formMovProduto"); assert.equal(a.est(id), 11);
  assert.deepEqual(a.fin(), [["Compra: 10 Pomada", "despesa", "Outros", 120, HOJE], ["Venda: 2 Pomada", "ganho", "Venda de produto", 50, HOJE]]);
  a.por({ movProdTipo: "ajuste", movProdQtd: "1.5" }); await a.enviar("formMovProduto"); assert.equal(a.est(id), 1.5); assert.equal(a.fin().length, 2);
  assert.match($(a, "resumoProdutos").textContent, /Estoque baixo: Pomada/);
  a.por({ movProdTipo: "entrada", movProdQtd: "1", movProdValor: "12", movProdLancar: false }); await a.enviar("formMovProduto"); assert.equal(a.fin().length, 2, "compra sem lançar"); assert.equal(a.est(id), 2.5);
});

test("produto: valores ruins e venda acima do estoque recusada não gravam nada", async () => {
  const a = await abrir({ seed: SEED, confirmar: () => false });
  for (const c of [{ movProdQtd: "0" }, { movProdQtd: "-1" }, { movProdQtd: "1", movProdValor: "-5" }, { movProdQtd: "1", movProdValor: "5", movProdData: "" }, { movProdQtd: "11", movProdValor: "5", movProdData: HOJE }]) { a.por({ movProdTipo: "venda", movProdData: HOJE, ...c }); await a.enviar("formMovProduto"); }
  assert.equal(a.json("extras.movimentosProduto.length"), 1); assert.match(a.dialogos.at(-1), /tem 10/);
  for (const c of [{ prodNome: "" }, { prodNome: "Gel", prodCusto: "-1" }]) { a.por(c); await a.enviar("formProduto"); } assert.equal(a.json("extras.produtos.length"), 1);
});

test("dois toques seguidos registram uma venda e um pagamento só", async () => {
  const a = await abrir({ seed: { ...SEED, "motograna:atendimentos": [atend("a1", 100, { comissao: { profissionalId: "f1", nome: "João", percentual: 40 } })] } });
  a.por({ movProdTipo: "venda", movProdQtd: "1", movProdValor: "25", movProdData: HOJE });
  const ev = () => new a.w.Event("submit", { cancelable: true }); $(a, "formMovProduto").dispatchEvent(ev()); $(a, "formMovProduto").dispatchEvent(ev()); await espera(30); await a.quieto();
  a.por({ pagComValor: "40", pagComData: HOJE }); $(a, "formPagComissao").dispatchEvent(ev()); $(a, "formPagComissao").dispatchEvent(ev()); await espera(30); await a.quieto();
  assert.deepEqual(a.json("[extras.movimentosProduto.length, extras.pagamentosComissao.length, movimentacoes.length]"), [2, 1, 2]);
});

test("atendimento: materiais baixam o estoque, comissão fica pendente; editar o valor e excluir acertam tudo", async () => {
  const a = await abrir({ seed: SEED });
  a.por({ atendServico: "s1" }); a.mudar("atendServico"); a.por({ atendData: HOJE, atendProfissional: "f1", atendMaterial: "p1", atendMaterialQtd: "0.5" });
  a.ev("aoAdicionarMaterial(); $('atendMaterial').value = 'p1'; $('atendMaterialQtd').value = '1.5'; aoAdicionarMaterial()");
  await a.enviar("formAtendimento");
  const at = a.json("extras.atendimentos[0]"); assert.deepEqual(at.materiais, [{ produtoId: "p1", nome: "Pomada", qtd: 2, custo: 10 }]); assert.deepEqual(at.comissao, { profissionalId: "f1", nome: "João", percentual: 40 });
  const c = () => { const x = a.json("calcularComissoes()[0]"); return [x.gerado, x.pago, x.pendente]; };
  assert.equal(a.est(), 8); assert.deepEqual(c(), [20, 0, 20]); assert.deepEqual(a.fin().map((m) => m[3]), [50], "material e comissão não mexem no Financeiro");
  assert.match($(a, "listaAtendimentos").textContent, /João \(comissão R\$.20,00\) • usou 2 Pomada/);
  a.ev("editarRegistro('atendimentos', extras.atendimentos[0].id)"); a.por({ "editar-valor": "40" }); await a.enviar("formEditar"); assert.deepEqual(c(), [16, 0, 16]);
  a.ev("editarRegistro('profissionais', 'f1')"); a.por({ "editar-percentual": "50" }); await a.enviar("formEditar"); assert.deepEqual(c(), [16, 0, 16], "porcentagem nova só vale para os próximos");
  a.por({ pagComValor: "16", pagComData: HOJE }); await a.enviar("formPagComissao"); assert.deepEqual(c(), [16, 16, 0]);
  assert.deepEqual(a.fin().at(-1), ["Pagamento de comissão", "despesa", "Outros", 16, HOJE]);
  await a.ev("excluirAtendimento(extras.atendimentos[0].id)"); await a.quieto(); assert.equal(a.est(), 10); assert.deepEqual(c(), [0, 16, -16]);
});

test("\"Registrar outro igual\" repete material e profissional; trocar o serviço limpa os materiais", async () => {
  const a = await abrir({ seed: SEED });
  a.por({ atendServico: "s1" }); a.mudar("atendServico"); a.por({ atendData: HOJE, atendProfissional: "f1", atendMaterial: "p1" }); a.ev("aoAdicionarMaterial()");
  await a.enviar("formAtendimento"); await a.enviar("formAtendimento"); assert.equal(a.json("extras.atendimentos.length"), 1);
  $(a, "btnOutroAtendimento").click(); await a.enviar("formAtendimento"); assert.equal(a.est(), 8); assert.equal(a.json("extras.atendimentos[1].comissao.nome"), "João");
  a.por({ atendServico: "__avulso" }); a.mudar("atendServico"); assert.equal(a.json("materiaisEscolhidos.length"), 0);
});

test("excluir ou editar pelo Financeiro leva junto a venda e o pagamento", async () => {
  const a = await abrir({ seed: { ...SEED, "motograna:movimentosProduto": [ajuste("j1", "p1", 10), { id: "v1", produtoId: "p1", nome: "Pomada", tipo: "venda", qtd: 2, valor: 50, custo: 10, data: HOJE }], "motograna:pagamentosComissao": [{ id: "g1", profissionalId: "f1", nome: "João", valor: 30, data: HOJE }],
    "motograna:movimentacoes": [{ id: "m1", descricao: "Venda: 2 Pomada", tipo: "ganho", categoria: "Venda de produto", valor: 50, data: HOJE, origem: { tipo: "produto", id: "v1" } }, { id: "m2", descricao: "Pagamento de comissão", tipo: "despesa", categoria: "Outros", valor: 30, data: HOJE, origem: { tipo: "comissao", id: "g1" } }] } });
  a.ev("editarMovimentacao('m1')"); a.por({ "editar-qtd": "3", "editar-valor": "75" }); await a.enviar("formEditar"); assert.equal(a.est(), 7); assert.deepEqual(a.fin()[0].slice(0, 4), ["Venda: 3 Pomada", "ganho", "Venda de produto", 75]);
  a.ev("editarMovimentacao('m2')"); a.por({ "editar-valor": "35" }); await a.enviar("formEditar"); assert.equal(a.json("extras.pagamentosComissao[0].valor"), 35); assert.equal(a.fin()[1][3], 35);
  for (const id of ["m1", "m2"]) { a.w.document.querySelector('#listaHistorico .btn-excluir[data-id="' + id + '"]').click(); await espera(20); await a.quieto(); }
  assert.match(a.dialogos.at(-2), /excluída a venda .* estoque de Pomada/); assert.match(a.dialogos.at(-1), /pendente para João/);
  assert.equal(a.est(), 10); assert.deepEqual(a.json("[extras.pagamentosComissao.length, movimentacoes.length]"), [0, 0]);
});

test("profissional com comissão a pagar não é excluído; sem pendência é, e o histórico continua", async () => {
  const at = [atend("a1", 100, { comissao: { profissionalId: "f1", nome: "João", percentual: 40 } })];
  const a = await abrir({ seed: { ...SEED, "motograna:atendimentos": at } });
  await a.ev("excluirProfissional(calcularComissoes()[0])"); assert.equal(a.json("extras.profissionais.length"), 1);
  a.por({ pagComValor: "40", pagComData: HOJE }); await a.enviar("formPagComissao"); await a.ev("excluirProfissional(calcularComissoes()[0])"); await a.quieto();
  assert.equal(a.json("extras.profissionais.length"), 0); assert.deepEqual(a.json("calcularComissoes().map((c) => [c.nome, c.gerado, c.pago])"), [["João", 40, 40]]); assert.match($(a, "listaProfissionais").textContent, /fora do cadastro/);
});

test("atendimento importado com materiais ou comissão estragados: o atendimento fica, o resto é ignorado", async () => {
  const a = await abrir({ seed: { ...SEED, "motograna:atendimentos": [atend("a1", 50, { materiais: [null, { produtoId: "p1", nome: "Pomada", qtd: "2", custo: 1 }, { produtoId: "p1", nome: "Pomada", qtd: -5, custo: 1 }], comissao: { profissionalId: "f1", nome: "João", percentual: 900 } }), atend("a2", 50, { materiais: "x", comissao: 3 })] } });
  assert.equal(a.json("extras.atendimentos.length"), 2); assert.equal(a.est(), 10); assert.equal(a.json("calcularComissoes()[0].gerado"), 0);
});

test("backup leva e traz as quatro listas; formato inválido não entra", async () => {
  const a = await abrir({ seed: { ...SEED, "motograna:pagamentosComissao": [{ id: "g1", profissionalId: "f1", nome: "João", valor: 30, data: HOJE }] } }), pacote = a.json("montarPacoteBackup()"), b = await abrir({ plano: FREE });
  pacote.produtos.push({ id: "ruim", nome: "Ruim", preco: -1, custo: 0 }); pacote.movimentosProduto.push({ id: "ruim", produtoId: "p1", nome: "x", tipo: "roubo", qtd: 1, valor: 0, data: HOJE }); pacote.profissionais.push(prof("ruim", "x", 101));
  b.w.__p = JSON.stringify(pacote); await b.ev("gravarOuDesfazer(() => importarExtras(JSON.parse(window.__p)))"); await b.quieto();
  assert.deepEqual(b.json("[extras.produtos.length, extras.movimentosProduto.length, extras.profissionais.length, extras.pagamentosComissao.length]"), [1, 1, 1, 1]);
  const c = await criarApp({ idb: b.idb, seed: {} }); abertos.push(c); assert.equal(c.json("extras.produtos[0].nome"), "Pomada", "gravado no registro, volta ao reabrir");
});

test("períodos: mesmo trecho antes, virada de ano, mês curto e datas escolhidas", async () => {
  const a = await abrir(), i = (k, d, x = "", y = "") => { const r = a.json(`intervaloPro(${JSON.stringify(k)}, new Date(${d}), "${x}", "${y}")`); return r && [r.ini, r.fim, r.antesIni, r.antesFim]; };
  assert.deepEqual(i("mes", "2026, 11, 24"), ["2026-12-01", "2026-12-24", "2026-11-01", "2026-11-24"]);
  assert.deepEqual(i("mes", "2027, 2, 31"), ["2027-03-01", "2027-03-31", "2027-02-01", "2027-02-28"]);
  assert.deepEqual(i("passado", "2027, 0, 15"), ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"]);
  assert.deepEqual(i("3", "2027, 0, 15"), ["2026-11-01", "2027-01-15", "2026-08-01", "2026-10-15"]);
  assert.deepEqual(i("ano", "2028, 1, 29"), ["2028-01-01", "2028-02-29", "2027-01-01", "2027-02-28"]);
  assert.deepEqual(i("datas", "2026, 11, 24", "2026-03-01", "2026-03-10"), ["2026-03-01", "2026-03-10", "2026-02-19", "2026-02-28"]);
  assert.equal(i("datas", "2026, 11, 24", "2026-03-10", "2026-03-01"), null);
});

test("relatório: confere com calcularTotais e soma cada quadro certo", async () => {
  const m = (id, tipo, categoria, valor, data) => ({ id, descricao: id, tipo, categoria, valor, data }), com = { comissao: { profissionalId: "f1", nome: "João", percentual: 10 } };
  const a = await abrir({ seed: { ...SEED, "motograna:clientes": [{ id: "c1", nome: "Zeca" }], "motograna:movimentacoes": [m("a", "ganho", "Uber", 100, "2026-11-10"), m("b", "ganho", "99", 300, "2026-12-02"), m("c", "despesa", "Outros", 50, "2026-12-03"), m("d", "despesa", "Moradia", 80, "2026-12-03"), m("e", "ganho", "99", 999, "2027-01-01"), m("f", "ganho", "Uber", 200, "2026-09-30")],
    "motograna:atendimentos": [atend("t1", 50, { ...com, clienteId: "c1", materiais: [{ produtoId: "p1", nome: "Pomada", qtd: 2, custo: 10 }] }), atend("t2", 30, com), atend("t3", 70, { data: "2026-08-01" })],
    "motograna:movimentosProduto": [ajuste("j1", "p1", 10), { id: "v1", produtoId: "p1", nome: "Pomada", tipo: "venda", qtd: 2, valor: 50, custo: 10, data: HOJE }] } });
  const r = a.json('montarRelatorio(intervaloPro("3", new Date(2026, 11, 24)))');
  assert.deepEqual(r.totais, a.json('calcularTotais("2026-10-01", "2026-12-24")')); assert.deepEqual([r.totais.ganhos, r.totais.despesas, r.totais.lucro, r.totais.pessoais, r.antes.ganhos, r.margem], [400, 98, 302, 80, 0, 76]);
  assert.deepEqual(r.meses.map((x) => [x.nome, x.ganhos, x.lucro]), [["10/2026", 0, 0], ["11/2026", 100, 100], ["12/2026", 300, 202]]); assert.deepEqual(r.despesas.map((x) => [x.nome, x.total]), [["Outros", 50], ["Custo de produto vendido", 20], ["Material usado", 20], ["Comissão", 8]]);
  assert.deepEqual(r.ganhos.map((x) => [x.nome, x.total]), [["99", 300], ["Uber", 100]]); assert.deepEqual(r.pessoais.map((x) => x.total), [80]);
  assert.deepEqual(r.servicos, [{ nome: "Corte", qtd: 2, total: 80, materiais: 20, comissoes: 8 }]); assert.deepEqual(r.clientes, [{ nome: "Zeca", qtd: 1, total: 50 }]);
  assert.deepEqual(r.produtos, [{ nome: "Pomada", qtd: 2, total: 50, custo: 20 }]); assert.deepEqual(r.materiais, [{ nome: "Pomada", qtd: 2, total: 20 }]); assert.deepEqual(r.comissoes.map((c) => [c.gerado, c.pago]), [[8, 0]]);
  a.por({ relPeriodo: "datas", relInicio: "2025-11-15", relFim: "2026-02-10" }); a.mudar("relPeriodo"); assert.match($(a, "relatorioAvancado").textContent, /11\/2025.*12\/2025.*01\/2026.*02\/2026/); assert.doesNotMatch($(a, "relatorioAvancado").textContent, /03\/2026/);
});

test("comissão sai do lucro no dia do atendimento, e pagar em outro mês não desconta de novo", async () => {
  const com = { comissao: { profissionalId: "f1", nome: "João", percentual: 40 } }, mov = (id, valor, data, origem) => ({ id, descricao: "Corte", tipo: "ganho", categoria: "Serviço prestado", valor, data, origem });
  const a = await abrir({ seed: { ...SEED, "motograna:atendimentos": [atend("a1", 50, com), atend("a2", 30)], "motograna:movimentacoes": [mov("m1", 50, HOJE, { tipo: "servico", id: "a1" }), mov("m2", 30, HOJE, { tipo: "servico", id: "a2" })] } });
  const t = (i = "", f = "") => { const x = a.json(`calcularTotais("${i}", "${f}")`); return [x.ganhos, x.despesas, x.lucro]; }, dez = ["2026-12-01", "2026-12-31"], jan = ["2027-01-01", "2027-01-31"];
  const planilha = () => a.json('montarPlanilha("movimentacoes", "tudo").csv').trimEnd().split("\r\n").slice(1).map((l) => l.split(";")).reduce((s, [, tipo, grupo, , , v]) => s + (grupo === "Receita" ? 1 : grupo === "Trabalho" ? -1 : 0) * Number(v.replace(",", ".")), 0);
  assert.deepEqual(t(), [80, 20, 60], "pendente já desconta"); assert.equal(planilha(), 60); assert.match($(a, "totalLucro").textContent, /60,00/); assert.match($(a, "notaRecebido").textContent, /20,00 ainda a pagar/);
  assert.deepEqual(a.json('agruparMovimentacoes("dia")'), { [HOJE]: { g: 80, d: 20 } });
  // paga em janeiro: dezembro fica igual e janeiro não perde nada
  a.por({ pagComValor: "20", pagComData: "2027-01-05" }); await a.enviar("formPagComissao"); assert.equal(a.json("movimentacoes.length"), 3);
  assert.deepEqual([t(...dez), t(...jan), t()], [[80, 20, 60], [0, 0, 0], [80, 20, 60]]); assert.equal(planilha(), 60); assert.match(a.json('montarPlanilha("movimentacoes", "tudo").csv'), /05\/01\/2027;Despesa;Já descontado;Outros;Pagamento de comissão;20/);
  assert.deepEqual(a.json('agruparMovimentacoes("mes")'), { "2026-12": { g: 80, d: 20 } }); assert.match($(a, "listaHistorico").textContent, /conta no lucro no dia do atendimento/);
  // pagou a mais: só a diferença é despesa, na data do pagamento; novo atendimento cobre o adiantamento
  a.ev("editarRegistro('pagamentosComissao', extras.pagamentosComissao[0].id)"); a.por({ "editar-valor": "32" }); await a.enviar("formEditar"); assert.deepEqual([t(...dez), t(...jan)], [[80, 20, 60], [0, 12, -12]]); assert.equal(planilha(), 48);
  a.ev("editarRegistro('atendimentos', 'a1')"); a.por({ "editar-valor": "100" }); await a.enviar("formEditar"); assert.deepEqual([t(...dez), t(...jan)], [[130, 40, 90], [0, 0, 0]]);
  // desfaz o pagamento: volta a ficar pendente, e o lucro não muda
  await a.ev("removerExtra('pagamentosComissao', extras.pagamentosComissao[0].id)"); await a.quieto(); assert.deepEqual(t(), [130, 40, 90]); assert.equal(a.json("calcularComissoes()[0].pendente"), 40); assert.equal(a.json("movimentacoes.length"), 2);
  // paga e exclui o atendimento: o dinheiro que saiu não some da conta
  a.por({ pagComValor: "40", pagComData: "2027-01-06" }); await a.enviar("formPagComissao"); await a.ev("excluirAtendimento('a1')"); await a.quieto(); assert.deepEqual([t(...dez), t(...jan)], [[30, 0, 30], [0, 40, -40]]);
});

const contaDaPlanilha = (a) => a.json('montarPlanilha("movimentacoes", "tudo").csv').trimEnd().split("\r\n").slice(1).map((l) => l.split(";")).reduce((s, [, , grupo, , , v]) => s + (grupo === "Receita" ? 1 : grupo === "Trabalho" ? -1 : 0) * Math.round(Number(v.replace(",", ".")) * 100), 0) / 100;
const total = (a, i = "", f = "") => { const x = a.json(`calcularTotais("${i}", "${f}")`); return [x.ganhos, x.despesas, x.lucro]; };

test("custo do produto e do material sai do lucro na venda e no uso; a compra aparece, mas não desconta", async () => {
  const a = await abrir({ seed: SEED }), bate = (esperado, nome) => { assert.deepEqual(total(a), esperado, nome); assert.equal(contaDaPlanilha(a), esperado[2], "planilha: " + nome); };
  a.por({ movProdTipo: "entrada", movProdQtd: "10", movProdValor: "120", movProdData: "2026-11-05" }); await a.enviar("formMovProduto");
  bate([0, 0, 0], "compra não mexe no lucro"); assert.match($(a, "mensagemMovProduto").textContent, /saída de dinheiro.*só desconta o custo quando/); assert.match($(a, "notaRecebido").textContent, /compras de estoque \(R\$.120,00\) saíram do seu caixa/); assert.match($(a, "listaHistorico").textContent, /Compra: 10 Pomada.*fora do lucro: o custo conta na venda/);
  assert.match(a.json('montarPlanilha("movimentacoes", "tudo").csv'), /Despesa;Compra de estoque;Outros;Compra: 10 Pomada;120/); assert.equal(a.est(), 20);
  a.por({ movProdTipo: "venda", movProdQtd: "3", movProdValor: "90", movProdData: HOJE }); await a.enviar("formMovProduto"); bate([90, 36, 54], "venda de 3 a custo 12"); assert.match($(a, "mensagemMovProduto").textContent, /Custo de R\$.36,00 já fora do lucro/);
  a.por({ atendServico: "s1" }); a.mudar("atendServico"); a.por({ atendData: HOJE, atendProfissional: "f1", atendMaterial: "p1", atendMaterialQtd: "0.5" }); a.ev("aoAdicionarMaterial()"); await a.enviar("formAtendimento");
  bate([140, 62, 78], "atendimento: 20 de comissão e 6 de material"); assert.match($(a, "mensagemAtendimento").textContent, /comissão de R\$.20,00 e material de R\$.6,00/);
  // o custo novo não mexe no passado
  a.por({ movProdTipo: "entrada", movProdQtd: "1", movProdValor: "30", movProdData: HOJE }); await a.enviar("formMovProduto"); a.ev("editarRegistro('produtos', 'p1')"); a.por({ "editar-custo": "99" }); await a.enviar("formEditar"); bate([140, 62, 78], "custo novo só vale para a frente");
  const r = a.json('montarRelatorio(intervaloPro("datas", new Date(), "2026-11-01", "2026-12-31"))'); assert.deepEqual([r.totais.lucro, r.compras, r.produtos[0].custo, r.materiais[0].total, r.meses.map((m) => m.lucro)], [78, [150, 0], 36, 6, [0, 78]]);
  // editar a venda: quantidade, valor e data; estoque acompanha
  const venda = a.json('extras.movimentosProduto.find((m) => m.tipo === "venda").id'), est = a.est();
  a.ev(`editarRegistro('movimentosProduto', '${venda}')`); assert.equal($(a, "editar-custo").value, "12"); a.por({ "editar-qtd": "2", "editar-valor": "60", "editar-data": "2027-01-02" }); await a.enviar("formEditar");
  assert.equal(a.est(), est + 1); assert.deepEqual([total(a, "2026-12-01", "2026-12-31"), total(a, "2027-01-01", "2027-01-31")], [[50, 26, 24], [60, 24, 36]]); bate([110, 50, 60], "venda editada");
  // uma gravação que falha desfaz lucro e estoque juntos
  a.w.console.error = () => {}; await assert.rejects(async () => a.ev(`gravarOuDesfazer(() => { removerExtraDasListas('movimentosProduto', '${venda}'); throw new Error('x'); })`)); await a.quieto(); a.ev("atualizarTela()"); bate([110, 50, 60], "desfeito"); assert.equal(a.est(), est + 1);
  await a.ev(`removerExtra('movimentosProduto', '${venda}')`); await a.quieto(); bate([50, 26, 24], "venda excluída"); assert.equal(a.est(), est + 3);
  await a.ev("excluirAtendimento(extras.atendimentos[0].id)"); await a.quieto(); bate([0, 0, 0], "atendimento excluído"); assert.equal(a.est(), 21); assert.equal(a.fin().length, 2, "as compras continuam no Financeiro");
});

test("registros antigos: venda sem custo não ganha valor inventado, avisa e pode ser corrigida; compra já lançada deixa de descontar", async () => {
  const v = (id, extra) => ({ id, produtoId: "p1", nome: "Pomada", tipo: "venda", qtd: 2, valor: 50, data: HOJE, ...extra }), l = (id, tipo, valor, o) => ({ id, descricao: id, tipo, categoria: "Outros", valor, data: HOJE, ...(o ? { origem: { tipo: "produto", id: o } } : {}) });
  const a = await abrir({ seed: { ...SEED, "motograna:movimentosProduto": [v("v1", {}), v("v2", { custo: 0 }), v("v3", { custo: "9" }), v("v4", { custo: 10 }), v("c1", { tipo: "entrada", valor: 100 })],
    "motograna:movimentacoes": [l("m1", "ganho", 50, "v1"), l("m2", "ganho", 50, "v2"), l("m3", "ganho", 50, "v3"), l("m4", "ganho", 50, "v4"), l("m5", "despesa", 100, "c1"), l("à mão", "despesa", 7), l("sem par", "despesa", 5, "sumiu")] } });
  assert.deepEqual(total(a), [200, 32, 168], "só o custo salvo, a despesa à mão e a compra que não existe mais aqui"); assert.equal(contaDaPlanilha(a), 168); assert.match($(a, "resumoProdutos").textContent, /Sem custo salvo: 3 vendas\./);
  assert.equal(a.json("extras.movimentosProduto[0].custo === undefined"), true, "nada é gravado por conta própria");
  a.ev("editarRegistro('movimentosProduto', 'v1')"); assert.equal($(a, "editar-custo").value, ""); await a.enviar("formEditar"); assert.equal(a.json("'custo' in extras.movimentosProduto[0]"), false);
  a.ev("editarRegistro('movimentosProduto', 'v1')"); a.por({ "editar-custo": "8.5" }); await a.enviar("formEditar"); assert.deepEqual(total(a), [200, 49, 151]);
});

test("custo por unidade muito pequeno não vira zero, e corrigir a compra corrige o custo das próximas vendas", async () => {
  const a = await abrir({ seed: SEED });
  a.por({ movProdTipo: "entrada", movProdQtd: "1000", movProdValor: "3", movProdData: HOJE }); await a.enviar("formMovProduto"); assert.equal(a.json("extras.produtos[0].custo"), 0.003); assert.match($(a, "listaProdutos").textContent, /custo R\$.0,003/);
  a.ev("editarRegistro('produtos', 'p1')"); await a.enviar("formEditar"); assert.equal(a.json("extras.produtos[0].custo"), 0.003);
  a.por({ movProdTipo: "venda", movProdQtd: "500", movProdValor: "20" }); await a.enviar("formMovProduto"); assert.deepEqual(total(a), [20, 1.5, 18.5]);
  a.ev("editarRegistro('movimentosProduto', extras.movimentosProduto[1].id)"); assert.equal($(a, "editar-custo"), null); a.por({ "editar-valor": "30" }); await a.enviar("formEditar"); assert.equal(a.json("extras.produtos[0].custo"), 0.03); assert.deepEqual(total(a), [20, 1.5, 18.5], "a venda feita guarda o custo dela");
  // "Registrar outro igual" usa o custo do dia
  a.por({ atendServico: "s1" }); a.mudar("atendServico"); a.por({ atendData: HOJE, atendMaterial: "p1", atendMaterialQtd: "100" }); a.ev("aoAdicionarMaterial()"); await a.enviar("formAtendimento");
  a.ev("extras.produtos[0].custo = 0.05"); $(a, "btnOutroAtendimento").click(); await a.enviar("formAtendimento"); assert.deepEqual(a.json("extras.atendimentos.map((x) => x.materiais[0].custo)"), [0.03, 0.05]);
});

test("mil registros sorteados: telas, relatório, gráfico e planilha dão o mesmo lucro de uma conta feita à parte", async () => {
  let s = 7; const n = (max) => (s = (s * 48271) % 2147483647) % max, dia = () => "2026-" + String(1 + n(12)).padStart(2, "0") + "-" + String(1 + n(28)).padStart(2, "0"), at = [], mp = [], mv = []; let cent = 0, compras = 0;
  for (let i = 0; i < 1000; i++) {
    const data = dia(), valor = (1 + n(20000)) / 100, qtd = (1 + n(9000)) / 1000, custo = n(90000) / 10000, id = "r" + i, t = n(5), c = (x) => Math.round(x * 100);
    const mov = (tipo, origem) => mv.push({ id: "m" + i, descricao: "x", tipo, categoria: "Outros", valor, data, ...(origem ? { origem: { tipo: origem, id } } : {}) });
    if (t === 0) { at.push(atend(id, valor, { data, materiais: [{ produtoId: "p1", nome: "Pomada", qtd, custo }], comissao: { profissionalId: "f1", nome: "João", percentual: 40 } })); mov("ganho", "servico"); cent += c(valor) - c(qtd * custo) - c(valor * 40 / 100); }
    else if (t === 3) { mov("despesa"); cent -= c(valor); }
    else if (t === 4) { mp.push({ id, produtoId: "p1", nome: "Pomada", tipo: "ajuste", perda: true, qtd: -qtd, valor: 0, data, custo }); cent -= c(qtd * custo); }
    else { mp.push({ id, produtoId: "p1", nome: "Pomada", tipo: t === 1 ? "venda" : "entrada", qtd, valor, data, ...(t === 1 ? { custo } : {}) }); mov(t === 1 ? "ganho" : "despesa", "produto"); if (t === 1) cent += c(valor) - c(qtd * custo); else compras += c(valor); }
  }
  const a = await abrir({ seed: { ...SEED, "motograna:atendimentos": at, "motograna:movimentosProduto": mp, "motograna:movimentacoes": mv } }), certo = Math.round(cent) / 100;
  assert.equal(total(a)[2], certo); assert.equal(contaDaPlanilha(a), certo); assert.match($(a, "totalLucro").textContent, /\d/);
  const r = a.json('montarRelatorio(intervaloPro("datas", new Date(), "2026-01-01", "2026-12-31"))'), centavos = (l, f) => Math.round(l.reduce((x, y) => x + f(y), 0) * 100) / 100; assert.equal(r.totais.lucro, certo); assert.equal(centavos(r.meses, (m) => m.lucro), certo); assert.equal(r.compras[0], Math.round(compras) / 100);
  assert.equal(centavos(r.despesas, (x) => x.total), r.totais.despesas); assert.equal(r.despesas.find((x) => x.nome === "Custo de produto vendido").total, r.produtos[0].custo); assert.equal(r.despesas.find((x) => x.nome === "Material usado").total, r.materiais[0].total); assert.equal(r.despesas.find((x) => x.nome === "Perda de estoque").total, r.perdas[0].total);
  assert.equal(centavos(Object.values(a.json('agruparMovimentacoes("mes")')), (g) => g.g - g.d), certo);
});

test("quem não usa comissão não vê mudança; o resumo do dia mostra a comissão em linha própria", async () => {
  const hoje = "2026-12-10", a = await abrir({ plano: FREE, seed: { "motograna:movimentacoes": [{ id: "m1", descricao: "x", tipo: "despesa", categoria: "Outros", valor: 7, data: hoje }] } });
  assert.equal(a.ev("movimentosDoLucro() === movimentacoes"), true); assert.doesNotMatch(a.w.document.body.textContent.replace($(a, "cardComissoes").textContent, ""), /fora do lucro; |Comissões R\$/); assert.doesNotMatch($(a, "resumoDia").textContent + $(a, "notaRecebido").textContent, /omiss/);
  const b = await abrir({ seed: SEED }); b.por({ atendServico: "s1" }); b.mudar("atendServico"); b.por({ atendProfissional: "f1" }); await b.enviar("formAtendimento");
  assert.match($(b, "mensagemAtendimento").textContent, /Já fora do lucro: comissão de R\$.20,00/); assert.match($(b, "resumoDia").textContent, /Comissões.*20,00.*Lucro líquido.*30,00/);
  const c = await abrir({ seed: SEED }), dia = c.json("dataParaTexto(new Date())"); for (const [tipo, valor] of [["entrada", "120"], ["venda", "50"]]) { c.por({ movProdTipo: tipo, movProdQtd: "2", movProdValor: valor, movProdData: dia }); await c.enviar("formMovProduto"); }
  assert.match($(c, "resumoDia").textContent, /Custo de produtos e materiais.*120,00.*Lucro líquido.*−.*70,00.*Compras de estoque \(fora do lucro\).*120,00/); assert.match($(c, "relatorio").textContent, /Compras de estoque/); assert.match($(c, "graficoCategorias").textContent + (c.ev("renderizarCategorias()"), $(c, "graficoCategorias").textContent), /fora do lucro\): R\$.120/);
});

test("planilha: formato brasileiro, aspas, e nada que começa como fórmula é executado", async () => {
  const m = (id, descricao, valor, tipo = "ganho") => ({ id, descricao, tipo, categoria: "Outros", valor, data: HOJE });
  const a = await abrir({ seed: { ...SEED, "motograna:movimentacoes": [m("1", '=HYPERLINK("http://x";"y")', 1234.5), m("2", "a;b", 2), m("3", "+55 11", 3, "despesa")] } });
  const { csv, total } = a.json('montarPlanilha("movimentacoes", "tudo")'); assert.equal(total, 3); assert.equal(csv[0], "\uFEFF");
  const l = csv.slice(1).trimEnd().split("\r\n"); assert.equal(l[0], "Data;Tipo;Grupo;Categoria;Descrição;Valor");
  assert.ok(l.includes('10/12/2026;Ganho;Receita;Outros;"\'=HYPERLINK(""http://x"";""y"")";1234,5')); assert.ok(l.includes('10/12/2026;Ganho;Receita;Outros;"a;b";2')); assert.ok(l.includes("10/12/2026;Despesa;Trabalho;Outros;'+55 11;3"));
  for (const k of a.json("Object.keys(PLANILHAS)")) for (const p of ["mes", "tudo"]) { const x = a.json(`montarPlanilha("${k}", "${p}")`); const n = x.csv.split("\r\n")[0].split(";").length; assert.ok(n > 2, k); assert.doesNotMatch(x.csv, /undefined|NaN|\[object/, k); }
});

test("no app Android a planilha usa o seletor do sistema com o tipo CSV; cancelar e falhar avisam", async () => {
  const a = await abrir({ seed: SEED }), pedidos = []; let resposta = { saved: true };
  a.w.Capacitor = { isNativePlatform: () => true, Plugins: {}, registerPlugin: (n) => ({ save: async (x) => { pedidos.push([n, x]); if (!resposta) throw new Error("x"); return resposta; } }) };
  a.w.console.error = () => {};
  a.por({ planilhaDados: "produtos", planilhaFormato: "csv" }); a.mudar("planilhaDados"); a.mudar("planilhaFormato"); assert.equal($(a, "planilhaPeriodo").disabled, true);
  for (const [r, texto] of [[{ saved: true }, /gerada com 1 linha\./], [{ cancelled: true }, /cancelada/], [null, /Não foi possível/]]) { resposta = r; await a.ev("aoExportarPlanilha()"); assert.match($(a, "mensagemPlanilha").textContent, texto); }
  assert.equal(pedidos[0][0], "BackupFile"); assert.equal(pedidos[0][1].mimeType, "text/csv"); assert.match(pedidos[0][1].fileName, /^movix-produtos-\d{4}-\d\d-\d\d\.csv$/);
  a.por({ planilhaFormato: "excel" }); a.mudar("planilhaFormato"); resposta = { saved: true }; await a.ev("aoExportarPlanilha()"); const x = pedidos.at(-1)[1];
  assert.match(x.mimeType, /spreadsheetml\.sheet$/); assert.match(x.fileName, /\.xlsx$/); assert.equal(x.encoding, "base64"); assert.equal(Buffer.from(x.content, "base64").readUInt32LE(0), 0x04034b50);
  assert.match(fs.readFileSync(path.join(RAIZ, "android/app/src/main/java/br/com/movixfinance/app/BackupFilePlugin.java"), "utf8"), /"text\/csv"\.equals\(tipo\) \|\| TIPO_XLSX\.equals\(tipo\) \? tipo : "application\/json"/);
});

test("os lançamentos que podem sincronizar não levam nome de profissional; as listas novas não sincronizam", () => {
  const sync = fs.readFileSync(path.join(RAIZ, "sync.js"), "utf8"); assert.doesNotMatch(sync, /extras\.(produtos|movimentosProduto|profissionais|pagamentosComissao)|local: "(produtos|movimentosProduto|profissionais|pagamentosComissao)"/);
  assert.match(sync, /\["servico", "estimativa", "produto", "comissao"\]/);
});

test("venda e comissão editadas em outro aparelho: o registro daqui acompanha, sem perder o vínculo", async () => {
  const s = new SupabaseFake(), VENDA = "11111111-1111-4111-8111-111111111111", PAGA = "22222222-2222-4222-8222-222222222222", com = (id, tipo, o, valor) => ({ id, descricao: "x", tipo, categoria: "Outros", valor, data: HOJE, origem: o });
  const a = await appLogado(s, "u1", { seed: { ...SEED, "motograna:movimentosProduto": [{ id: "v1", produtoId: "p1", nome: "Pomada", tipo: "venda", qtd: 2, valor: 50, data: HOJE }], "motograna:pagamentosComissao": [{ id: "g1", profissionalId: "f1", nome: "João", valor: 30, data: HOJE }],
    "motograna:movimentacoes": [com(VENDA, "ganho", { tipo: "produto", id: "v1" }, 50), com(PAGA, "despesa", { tipo: "comissao", id: "g1" }, 30)] } }); abertos.push(a);
  await a.sincronizarAgora(); await a.quieto(); assert.equal(s.linhas("movimentacoes").length, 2);
  assert.doesNotMatch(JSON.stringify([s.tabelas, s.requisicoes]), /João/);
  for (const [id, valor] of [[VENDA, 60], [PAGA, 35]]) { s.avancar(5000); Object.assign(s.linhas("movimentacoes").find((l) => l.id === id), { valor, data: "2026-12-11", updated_at: s.ts() }); }
  await a.sincronizarAgora(); await a.quieto();
  assert.deepEqual(a.json("[extras.movimentosProduto[0].valor, extras.movimentosProduto[0].data, extras.pagamentosComissao[0].valor]"), [60, "2026-12-11", 35]);
  assert.deepEqual(a.json("movimentacoes.map((m) => m.origem.tipo).sort()"), ["comissao", "produto"]);
});

test("raiz e www iguais, e o app carrega negocio.js", () => {
  for (const n of ["negocio.js", "script.js", "registro.js", "backup-local.js", "sync.js", "copias.js", "editar.js", "planos.js", "style.css"]) assert.equal(fs.readFileSync(path.join(RAIZ, n), "utf8") === fs.readFileSync(path.join(RAIZ, "www", n), "utf8"), true, n);
  for (const p of ["", "www/"]) assert.match(fs.readFileSync(path.join(RAIZ, p + "index.html"), "utf8"), /"copias\.js", "negocio\.js", "agenda\.js", "contas\.js", "cobranca\.js", "conforto\.js", "assistente\.js", "ferramentas\.js", "nav\.js"\]/);
});

test("perda de estoque: baixa o estoque e tira o custo do lucro no dia, sem mexer no Financeiro; corrigir a contagem não mexe no lucro", async () => {
  const a = await abrir({ seed: SEED }), bate = (esperado, nome) => { assert.deepEqual(total(a), esperado, nome); assert.equal(contaDaPlanilha(a), esperado[2], "planilha: " + nome); };
  a.por({ movProdTipo: "perda", movProdQtd: "2", movProdData: HOJE }); a.mudar("movProdTipo");
  assert.equal($(a, "blocoMovProdValor").hidden && $(a, "blocoMovProdLancar").hidden, true); assert.equal($(a, "rotuloMovProdQtd").textContent, "Quantidade perdida"); assert.match($(a, "dicaMovProd").textContent, /no dia da perda/);
  a.por({ movProdQtd: "0" }); await a.enviar("formMovProduto"); assert.equal(a.json("extras.movimentosProduto.length"), 1);
  a.por({ movProdQtd: "2" }); await a.enviar("formMovProduto");
  bate([0, 20, -20], "2 perdidos a custo 10"); assert.equal(a.est(), 8); assert.deepEqual(a.fin(), []); assert.match($(a, "mensagemMovProduto").textContent, /Perda registrada\. R\$.20,00 fora do lucro/);
  const p = a.json("extras.movimentosProduto[1]"); assert.deepEqual([p.tipo, p.perda, p.qtd, p.valor, p.custo], ["ajuste", true, -2, 0, 10], "as versões antigas leem um ajuste comum");
  assert.match($(a, "listaMovProdutos").textContent, /Perda • Pomada.*-2.*20,00/); assert.match($(a, "notaRecebido").textContent, /perdas de estoque \(R\$.20,00\)/);
  const r = a.json('montarRelatorio(intervaloPro("datas", new Date(), "2026-12-01", "2026-12-31"))'); assert.deepEqual([r.totais.lucro, r.perdas, r.despesas], [-20, [{ nome: "Pomada", qtd: 2, total: 20 }], [{ nome: "Perda de estoque", qtd: 1, total: 20 }]]);
  assert.match(a.json('montarPlanilha("movimentosProduto", "tudo").csv'), /Perda;Pomada;-2;0;;20/);
  a.por({ movProdTipo: "ajuste", movProdQtd: "5", movProdData: HOJE }); await a.enviar("formMovProduto"); assert.equal(a.est(), 5); bate([0, 20, -20], "contagem corrigida");
  a.ev("editarRegistro('produtos', 'p1')"); a.por({ "editar-custo": "99" }); await a.enviar("formEditar"); bate([0, 20, -20], "o custo novo não mexe no passado");
  a.ev(`editarRegistro('movimentosProduto', '${p.id}')`); assert.deepEqual([$(a, "editar-qtd").value, $(a, "editar-custo").value, $(a, "editar-valor")], ["2", "10", null]);
  a.por({ "editar-qtd": "3", "editar-custo": "", "editar-data": "2026-11-20" }); await a.enviar("formEditar"); assert.equal(a.est(), 4); bate([0, 0, 0], "sem custo não desconta"); assert.match($(a, "resumoProdutos").textContent, /Sem custo salvo: 1 perda\./);
  a.ev(`editarRegistro('movimentosProduto', '${p.id}')`); a.por({ "editar-custo": "4" }); await a.enviar("formEditar"); assert.deepEqual([total(a, "2026-11-01", "2026-11-30"), total(a, "2026-12-01", "2026-12-31")], [[0, 12, -12], [0, 0, 0]]);
  const dados = a.json("extras.movimentosProduto"); assert.equal(a.ev(`itemExtraValido("movimentosProduto", ${JSON.stringify(dados[1])})`), true); assert.equal(a.ev(`itemExtraValido("movimentosProduto", ${JSON.stringify({ ...dados[1], qtd: 3 })})`), false);
  await a.ev(`removerExtra('movimentosProduto', '${p.id}')`); await a.quieto(); bate([0, 0, 0], "perda excluída"); assert.equal(a.est(), 7);
  // no dia de hoje: Resumo do dia e "Perdido no mês"; perder mais do que há pede confirmação
  let perguntas = 0; a.w.confirm = () => { perguntas++; return false; };
  a.por({ movProdTipo: "perda", movProdQtd: "50", movProdData: a.ev("dataParaTexto(new Date())") }); await a.enviar("formMovProduto"); assert.deepEqual([perguntas, a.est()], [1, 7]);
  a.por({ movProdQtd: "1" }); await a.enviar("formMovProduto"); assert.equal(perguntas, 1);
  assert.match($(a, "resumoDia").textContent, /Custo de produtos e materiais.*99,00.*Lucro líquido/); assert.match($(a, "resumoProdutos").textContent, /Perdido no mês.*99,00/);
});
