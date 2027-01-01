/* Rodada de 29/12: as 30 melhorias (Início, Financeiro, Gráficos, Agenda, Serviços, Clientes, Recebimentos, Garagem, Frete e "Mais"). App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, espera } = require("./_app");
const texto = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return texto(d); };
const br = (t) => t.split("-").reverse().join("/"), txt = (e) => e.textContent.replace(/\u00a0/g, " ");
const servicos = ["Revisão", "Freio", "Óleo"].map((nome, n) => ({ id: "s" + n, nome, preco: 100 + n * 15, ativo: true }));
const clientes = [{ id: "c1", nome: "João Silva", telefone: "11988887777" }, { id: "c2", nome: "Bia", telefone: "" }, { id: "c3", nome: "Ana", telefone: "" }];
const at = (id, o) => ({ id, servicoId: "s0", clienteId: "c1", nome: "Revisão", data: dia(-1), precoTabela: 100, desconto: 0, valor: 100, ...o });
const mov = (id, tipo, valor, data, o) => ({ id, descricao: tipo === "ganho" ? "Venda" : "Almoço", tipo, categoria: tipo === "ganho" ? "Outros" : "Alimentação", valor, data, ...o });
const hor = (id, data, hora, o) => ({ id, data, hora, minutos: 60, nome: "Revisão", servicoId: "s0", preco: 100, clienteId: "c1", ...o });
async function app(seed = {}) {
  const a = await criarApp({ seed: { "motograna:perfil": { profissao: "mecanico", modulos: { garagem: true, frete: true }, atualizadoEm: "2026-12-01T00:00:00.000Z" }, "motograna:servicos": servicos, "motograna:clientes": clientes, ...seed } }); await espera(30);
  a.$ = (id) => a.w.document.getElementById(id); a.lista = (q) => [...a.w.document.querySelectorAll(q)];
  a.abertos = []; a.w.open = (u) => { a.abertos.push(decodeURIComponent(u)); }; a.perguntas = []; a.w.confirm = (t) => { a.perguntas.push(t); return true; };
  a.ir = (r) => { a.w.location.hash = "#/" + r; a.w.dispatchEvent(new a.w.Event("hashchange")); return espera(110); };
  a.mudar = (id, v, t = "change") => { a.$(id).value = v; a.$(id).dispatchEvent(new a.w.Event(t, { bubbles: true })); };
  a.enviar = (id) => { a.$(id).dispatchEvent(new a.w.Event("submit", { bubbles: true, cancelable: true })); return espera(80); };
  return a;
}

test("Início: Ganho e Despesa abrem o formulário certo; os 7 dias somam igual ao lucro e levam ao Histórico do dia", async () => {
  const a = await app({ "motograna:movimentacoes": [mov("1", "ganho", 200, dia(0)), mov("2", "despesa", 50, dia(-1)), mov("3", "ganho", 80, dia(-3)), mov("4", "ganho", 999, dia(-9)), mov("5", "despesa", 30, dia(-3), { categoria: "Moradia" })] });
  a.$("btnRegistrarDespesa").click(); assert.equal(a.ev("tipoSelecionado()"), "despesa"); assert.ok(a.$("dlgRegistrar").open); a.$("btnRegistrarFechar").click();
  a.$("btnRegistrarAqui").click(); assert.equal(a.ev("tipoSelecionado()"), "ganho"); a.$("btnRegistrarFechar").click();
  assert.equal(txt(a.$("olaDiasTotal")), "R$ 230,00", "despesa pessoal fica fora"); assert.equal(a.ev("calcularTotais('" + dia(-6) + "','" + dia(0) + "').lucro"), 230);
  const dias = a.lista(".ola-dia"); assert.equal(dias.length, 7); assert.deepEqual(dias.map((b) => b.disabled), [true, true, true, false, true, false, false]);
  assert.ok(dias[5].classList.contains("negativo")); assert.match(txt(a.$("olaCompara")), /Ontem o lucro foi de −R\$ 50,00/);
  dias[3].click(); await espera(110);
  assert.equal(a.w.location.hash, "#/financeiro"); assert.equal(a.$("buscaHistorico").value, br(dia(-3))); assert.equal(a.lista("#listaHistorico .item").length, 2);
  a.fechar();
  const b = await app({ "motograna:movimentacoes": [mov("1", "ganho", 200, dia(0))] }); assert.ok(b.$("olaDias").hidden, "um dia só não vira gráfico"); b.fechar();
});

test("Alertas: dinheiro parado, cópia dos registros e a barra da meta", async () => {
  const muitos = Array.from({ length: 20 }, (_, n) => mov("m" + n, "ganho", 10, dia(-1)));
  const seed = { "motograna:movimentacoes": muitos, "motograna:atendimentos": [at("a1", { data: dia(-16), recebido: false }), at("a2", { data: dia(-15), recebido: false }), at("a3", { data: dia(-40) })], "motograna:metaMensal": "100000000" };
  const a = await app(seed), t = () => a.lista("#listaAlertas .item").map(txt).join("|");
  assert.match(t(), /1 atendimento sem receber/); assert.match(t(), /Guarde uma cópia/); assert.equal(a.lista("#listaAlertas .alerta-barra").length, 1);
  assert.equal(a.lista("#listaAlertas a").find((x) => /sem receber/.test(x.textContent)).getAttribute("href"), "#/recebimentos");
  a.w.localStorage.setItem("movix:ultimo-backup", dia(-30)); a.ev("renderizarAlertas()"); assert.doesNotMatch(t(), /Guarde uma cópia/);
  a.w.localStorage.setItem("movix:ultimo-backup", dia(-31)); a.ev("renderizarAlertas()"); assert.match(t(), /O último arquivo é de/);
  a.fechar();
});

test("Financeiro: mais usados preenchem sem gravar; filtro por categoria; excluir e desfazer", async () => {
  const a = await app({ "motograna:movimentacoes": [mov("1", "despesa", 20, dia(-5)), mov("2", "despesa", 21, dia(-4)), mov("3", "despesa", 25, dia(-2)), mov("4", "despesa", 9, dia(-2), { descricao: "Café" }), mov("5", "ganho", 90, dia(-1)), mov("6", "ganho", 90, dia(-1), { origem: { tipo: "turno", id: "x" } }), mov("7", "despesa", 60, dia(-1), { categoria: "Outros", descricao: "Corda" })] });
  assert.ok(a.$("atalhosMov").hidden, "ganho: nada se repete 3 vezes");
  a.$("btnRegistrarDespesa").click(); const b = a.lista("#atalhosMov button"); assert.deepEqual(b.map(txt), ["Almoço"]);
  b[0].click(); assert.deepEqual([a.$("descricao").value, a.$("valor").value, a.$("categoria").value], ["Almoço", "25", "Alimentação"]); assert.equal(a.json("movimentacoes.length"), 7);
  a.$("btnRegistrarFechar").click(); await a.ir("financeiro");
  a.mudar("filtroCategoriaHistorico", "Alimentação"); assert.equal(a.lista("#listaHistorico .item").length, 4); a.$("btnLimparFiltroHistorico").click(); assert.equal(a.$("filtroCategoriaHistorico").value, "");
  a.w.document.querySelector('#listaHistorico .btn-excluir[data-id="7"]').click(); await espera(80); assert.equal(a.json("movimentacoes.length"), 6);
  a.w.document.querySelector(".toast-botao").click(); await espera(80);
  const volta = a.json("movimentacoes.find((m) => m.descricao === 'Corda')"); assert.notEqual(volta.id, "7"); assert.deepEqual({ ...volta, id: "7" }, mov("7", "despesa", 60, dia(-1), { categoria: "Outros", descricao: "Corda" }));
  a.fechar();
});

test("Desfazer o lançamento de uma conta que se repete mantém o mês lançado", async () => {
  const mes = dia(0).slice(0, 7), a = await app({ "motograna:contas": [{ id: "k1", nome: "Aluguel", categoria: "Moradia", valor: 900, dia: 1, inicio: mes, feitos: {} }, { id: "k2", nome: "Net", categoria: "Moradia", valor: 100, dia: 1, inicio: mes, feitos: {} }] });
  await a.ev("lancarConta('k1','" + mes + "',850,'" + dia(0) + "')"); await espera(60);
  assert.match(txt(a.$("textoContasMes")), /R\$ 850,00 de R\$ 950,00/);
  a.w.document.querySelector("#listaHistorico .btn-excluir").click(); await espera(80); assert.match(txt(a.$("textoContasMes")), /R\$ 0,00 de R\$ 1\.000,00/);
  a.w.document.querySelector(".toast-botao").click(); await espera(80);
  assert.equal(a.ev("situacaoDoMes(extras.contas[0],'" + mes + "')"), "lancado"); assert.match(txt(a.$("textoContasMes")), /R\$ 850,00 de R\$ 950,00/);
  a.fechar();
});

test("Resumo para enviar: só o trabalho, sem despesa pessoal; meta sugerida pela média, sem salvar", async () => {
  const segunda = (n) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * n); return texto(d); };
  const a = await app({ "motograna:movimentacoes": [mov("1", "ganho", 200, dia(0)), mov("2", "despesa", 30, dia(0), { categoria: "Moradia", descricao: "Segredo" }), mov("3", "ganho", 300, segunda(1)), mov("4", "ganho", 100, segunda(2)), mov("5", "ganho", 7, segunda(3))] });
  a.mudar("resumoPeriodo", "0"); a.$("btnResumoEnviar").click();
  assert.match(txt({ textContent: a.abertos[0] }), /\*Resumo de hoje, .*\*\nGanhos: R\$ 200,00\nDespesas do trabalho: R\$ 0,00\nLucro: R\$ 200,00$/); assert.doesNotMatch(a.abertos[0], /Segredo|30,00/);
  a.$("btnSugerirMeta").click(); assert.equal(a.$("campoMeta").value, "150", "média de 135,67 mais 10%, em dezena cheia"); assert.equal(a.ev("metaSemanal"), 0);
  a.fechar();
});

test("Gráficos: períodos novos e ganhos por categoria", async () => {
  const h = new Date(), a = await app({ "motograna:movimentacoes": [mov("1", "ganho", 200, dia(0)), mov("2", "despesa", 50, dia(-29)), mov("3", "ganho", 80, dia(-30)), mov("4", "ganho", 5, texto(new Date(h.getFullYear(), h.getMonth() - 1, 1)))] });
  a.mudar("filtroPeriodo", "30dias"); assert.deepEqual(a.json("intervaloFiltro()"), { inicio: dia(-29), fim: dia(0) });
  a.mudar("filtroPeriodo", "mespassado"); const i = a.json("intervaloFiltro()"); assert.equal(i.inicio, texto(new Date(h.getFullYear(), h.getMonth() - 1, 1))); assert.equal(i.fim, texto(new Date(h.getFullYear(), h.getMonth(), 0)));
  a.mudar("filtroPeriodo", "ano"); assert.equal(a.$("filtroAgrupar").value, "mes"); a.mudar("filtroPeriodo", "30dias"); assert.equal(a.$("filtroAgrupar").value, "dia");
  a.lista('[data-grafico="categorias"]')[0].click();
  assert.deepEqual(a.lista(".cat-titulo").map(txt), ["De onde veio", "Para onde foi"]); assert.equal(a.lista(".cat-ganho").length, 1);
  a.fechar();
});

test("Agenda: repetir marca todos de uma vez, avisa o dia ocupado, passa 7 dias e procura em todos os dias", async () => {
  const a = await app({ "motograna:agenda": [hor("h1", dia(8), "10:00", { clienteId: "c2" }), hor("h0", dia(-10), "10:00")] });
  await a.ir("agenda"); a.$("agCliente").value = "c1"; a.$("agServico").value = "s0"; a.$("agData").value = dia(1); a.$("agHora").value = "10:30"; a.$("agMinutos").value = "30";
  a.mudar("agRepetir", "7"); assert.equal(a.$("blocoAgVezes").hidden, false); a.mudar("agVezes", "3"); await a.enviar("formAgenda");
  assert.match(a.perguntas[0], new RegExp("em " + br(dia(8)).slice(0, 5) + "\\."));
  const novos = a.json("extras.agenda.filter((h) => h.hora === '10:30')"); assert.deepEqual(novos.map((h) => h.data), [dia(1), dia(8), dia(15)]); assert.equal(new Set(novos.map((h) => h.id)).size, 3); assert.equal(a.$("agRepetir").value, "0");
  assert.equal(a.lista("#listaProximos .item").length, 4, "o que já passou não entra");
  a.mudar("buscaAgenda", "joão " + br(dia(-10)), "input"); assert.equal(a.lista("#listaProximos .item").length, 1); assert.match(txt(a.lista("#listaProximos .item")[0]), /Sem registro/);
  await a.ev("passarParaSemanaSeguinte('h0')"); await espera(60); assert.equal(a.json("extras.agenda.find((h) => h.id === 'h0').data"), dia(4), "pula para a primeira semana que ainda não passou");
  a.fechar();
});

test("Serviços: tabela, reajuste só no catálogo e quantas vezes foi feito", async () => {
  const a = await app({ "motograna:atendimentos": [at("a1"), at("a2", { valor: 90 })], "motograna:agenda": [hor("h1", dia(1), "10:00")], "motograna:servicos": [...servicos, { id: "s9", nome: "Visita", preco: 0, ativo: true }, { id: "s8", nome: "Velho", preco: 10, ativo: false }] });
  await a.ir("servicos"); assert.match(txt(a.lista("#listaServicos .item").find((l) => /Revisão/.test(l.textContent))), /feito 2 vezes, R\$ 190,00/);
  a.$("btnTabelaEnviar").click(); const m = txt({ textContent: a.abertos[0] }); assert.match(m, /• Revisão: R\$ 100,00/); assert.match(m, /• Visita: a combinar/); assert.doesNotMatch(m, /Velho/);
  a.mudar("reajustePct", "10", "input"); assert.equal(a.lista("#previaReajuste li").length, 3); a.$("btnReajustar").click(); await espera(80);
  assert.deepEqual(a.json("extras.servicos.map((s) => s.preco)"), [110, 127, 143, 0, 10]); assert.equal(a.json("extras.atendimentos[0].valor"), 100); assert.equal(a.json("extras.agenda[0].preco"), 100);
  a.fechar();
});

test("Clientes: costume de voltar, ordem, a receber, próximo horário e mais feito", async () => {
  const a = await app({ "motograna:atendimentos": [at("a1", { data: dia(-50) }), at("a2", { data: dia(-40) }), at("a3", { data: dia(-28), recebido: false }), at("a4", { data: dia(-28), nome: "Freio", recebido: false }), at("b1", { clienteId: "c3", data: dia(-1) })], "motograna:agenda": [hor("h1", dia(2), "15:00", { clienteId: "c3" })] });
  assert.equal(a.json("costumeDeVoltar(['2026-01-01','2026-01-11','2026-01-13'])"), 6); assert.equal(a.json("costumeDeVoltar(['2026-01-01','2026-01-11'])"), 0);
  await a.ir("clientes"); a.mudar("ordemClientes", "volta"); const itens = a.lista("#listaClientes .item");
  assert.match(txt(itens[0]), /João Silva.*na hora de voltar.*R\$ 200,00 a receber/);
  itens[0].querySelector(".btn-ver-cliente").click(); const info = txt(a.$("infoCliente"));
  assert.match(info, /Mais feitoRevisão \(3x\)/); assert.match(info, /Costuma voltara cada 11 dias/); assert.match(info, /A receberR\$ 200,00/);
  a.lista("#infoCliente .acoes-cliente button")[0].click(); assert.match(a.abertos[0], /Total: R\$.200,00/);
  a.ev("abrirHistoricoCliente('c3')"); assert.match(txt(a.$("infoCliente")), new RegExp("Próximo horário" + br(dia(2)).slice(0, 5) + " às 15:00"));
  a.fechar();
});

test("Recebimentos: receber tudo de um cliente não muda os outros nem os ganhos", async () => {
  const a = await app({ "motograna:atendimentos": [at("a1", { recebido: false }), at("a2", { recebido: false, valor: 50 }), at("b1", { clienteId: "c2", recebido: false })], "motograna:movimentacoes": [mov("m", "ganho", 250, dia(-1))] });
  await a.ir("recebimentos"); assert.equal(a.lista("#receberTudo .item").length, 1);
  a.lista("#receberTudo select")[0].value = "pix"; a.lista("#receberTudo .btn-lancar")[0].click(); await espera(80); assert.match(txt({ textContent: a.perguntas[0] }), /2 atendimentos de João Silva.*R\$ 150,00/);
  assert.deepEqual(a.json("extras.atendimentos.map((x) => [x.recebido !== false, x.pagamento || ''])"), [[true, "pix"], [true, "pix"], [false, ""]]); assert.equal(a.json("movimentacoes.length"), 1); assert.ok(a.$("receberTudo").hidden);
  a.fechar();
});

test("Garagem e Frete: álcool ou gasolina, preço contra o último e combustível do frete fora do orçamento", async () => {
  const ab = (id, n) => ({ id, data: dia(-20 + n), veiculoId: "v1", kmInicial: 1000 + n * 30, kmFinal: 1300 + n * 30, consumo: 30, preco: 6.2, distancia: 300, litros: 10, custo: 62 });
  const a = await app({ "motograna:veiculos": [{ id: "v1", tipo: "Moto", apelido: "CG", kmInicial: 1000 }], "motograna:veiculoAtivo": "v1", "motograna:combustivel": [ab("c1", 0), ab("c2", 10)] });
  const flex = (x, g) => { a.mudar("flexAlcool", x, "input"); a.mudar("flexGasolina", g, "input"); return txt(a.$("flexResultado")); };
  assert.match(flex("4.2", "6"), /^Dá no mesmo/); assert.match(flex("4", "6"), /^Vá de álcool/); assert.match(flex("4.5", "6"), /^Vá de gasolina.*75%.*até R\$ 4,20/); assert.equal(flex("", "6"), "");
  a.ev("definirVeiculoAtivo('v1')"); a.mudar("litrosCombDespesa", "10", "input"); a.mudar("valorAbastecimento", "65", "input"); assert.match(txt(a.$("precoPorLitro")), /R\$ 6,50 por litro\. R\$ 0,30 mais caro/);
  a.ev(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "frete.js"), "utf8")); await a.ir("frete"); a.lista('#abasFrete [data-modo="manual"]')[0].click(); a.mudar("freteDistManual", "60", "input");
  assert.match(txt(a.$("resultadoFrete")), /Combustível estimadoR\$ 12,40/); assert.doesNotMatch(txt(a.$("orcPrevia")), /ombustível|Sobra/);
  a.fechar();
});

test("Mais: procurar uma função mostra só o que combina, respeita módulo desligado e volta ao normal", async () => {
  const a = await app({ "motograna:perfil": { profissao: "mecanico", modulos: { garagem: false }, atualizadoEm: "2026-12-01T00:00:00.000Z" } });
  a.w.matchMedia = () => ({ matches: false, addEventListener() {} }); a.w.scrollTo = () => {}; a.w.Element.prototype.getClientRects = () => [1];
  a.ev(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "nav.js"), "utf8")); await espera(30);
  a.$("btnMais").click(); const achados = (t) => { a.mudar("buscaMais", t, "input"); return a.lista("#achadosMais a").map(txt); };
  assert.equal(achados("conta")[0], "Conta"); assert.ok(achados("fiado").includes("Atendimentos a receber")); assert.deepEqual(achados("gasolina"), [], "Garagem desligada"); assert.match(txt(a.$("achadosMais")), /Nada com esse nome/);
  achados(""); assert.ok(a.$("achadosMais").hidden); achados("metas"); a.lista("#achadosMais a")[0].click(); await espera(110); assert.ok(a.$("menuMais").hidden); assert.equal(a.w.location.hash, "#/financeiro");
  a.$("btnMais").click(); assert.equal(a.$("buscaMais").value, "");
  a.fechar();
});
