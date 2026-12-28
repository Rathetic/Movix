/* Rodada de 28/12: horários livres, orçamento sem resposta, repetir e procurar atendimento, recebimentos sem fontes. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, espera } = require("./_app");
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const br = (t) => t.split("-").reverse().join("/"), txt = (e) => e.textContent.replace(/\u00a0/g, " ");
const servicos = ["Revisão", "Freio", "Óleo", "Correia"].map((nome, n) => ({ id: "s" + n, nome, preco: 100 + n * 10, ativo: true }));
const clientes = [{ id: "c1", nome: "João Silva", telefone: "11988887777" }, { id: "c2", nome: "Bia", telefone: "" }];
const at = (id, o) => ({ id, servicoId: "s0", nome: "Revisão", data: dia(-1), precoTabela: 100, desconto: 0, valor: 100, ...o });
async function app(seed = {}) {
  const a = await criarApp({ seed: { "motograna:perfil": { profissao: "mecanico", modulos: {}, atualizadoEm: "2026-12-01T00:00:00.000Z" }, "motograna:servicos": servicos, "motograna:clientes": clientes, ...seed } }); await espera(30);
  a.$ = (id) => a.w.document.getElementById(id); a.lista = (q) => [...a.w.document.querySelectorAll(q)];
  a.abertos = []; a.w.open = (u) => { a.abertos.push(decodeURIComponent(u)); };
  a.ir = (r) => { a.w.location.hash = "#/" + r; a.w.dispatchEvent(new a.w.Event("hashchange")); return espera(110); };
  a.mudar = (id, v, t = "change") => { a.$(id).value = v; a.$(id).dispatchEvent(new a.w.Event(t, { bubbles: true })); };
  return a;
}
const hor = (id, data, hora, minutos, o) => ({ id, data, hora, minutos, nome: "Revisão", servicoId: "s0", preco: 100, clienteId: "c1", ...o });

test("horários livres: tira o que está marcado, respeita a falta, a duração e o dia de hoje", async () => {
  const a = await app({ "motograna:agenda": [hor("h1", dia(1), "09:00", 45), hor("h2", dia(1), "11:00", 60, { faltou: true }), hor("h3", dia(1), "23:30", 60)] });
  const livres = (...p) => a.json("horariosLivres(" + p.map((x) => JSON.stringify(x)).join(",") + ")");
  assert.deepEqual(livres(dia(1), "08:00", "12:00", 60), ["08:00", "09:45", "10:45"]);
  assert.deepEqual(livres(dia(1), "08:00", "12:00", 30), ["08:00", "08:30", "09:45", "10:15", "10:45", "11:15"]);
  assert.deepEqual(livres(dia(2), "00:00", "02:00", 60), ["00:30"], "o de ontem que vira a noite também ocupa");
  assert.deepEqual(livres(dia(1), "08:00", "08:30", 60), []); assert.deepEqual(livres(dia(-1), "08:00", "18:00", 60), []);
  const agora = a.json("agoraNaAgenda().hora"); assert.ok(livres(dia(0), "00:00", "23:59", 15).every((h) => h > agora));
  a.fechar();
});

test("horários livres: a mensagem leva só as horas, a faixa fica guardada e tocar preenche a marcação", async () => {
  const a = await app({ "motograna:agenda": [hor("h1", dia(1), "09:00", 60)] });
  await a.ir("agenda"); a.ev("mostrarDia(" + JSON.stringify(dia(1)) + ")");
  a.mudar("livresDe", "08:00"); a.mudar("livresAte", "11:00"); a.mudar("livresMinutos", "60");
  assert.deepEqual(a.lista("#listaLivres button").map(txt), ["08:00", "10:00"]);
  a.$("btnLivresEnviar").click();
  assert.match(a.abertos[0], /^https:\/\/wa\.me\/\?text=/); assert.match(a.abertos[0], /livres amanhã/); assert.match(a.abertos[0], /• 08:00\n• 10:00/); assert.doesNotMatch(a.abertos[0], /João|Revisão/);
  assert.deepEqual(JSON.parse(a.w.localStorage.getItem("movix:agenda-livres")), { de: "08:00", ate: "11:00", minutos: 60 });
  a.lista("#listaLivres button")[1].click();
  assert.deepEqual([a.$("agData").value, a.$("agHora").value, a.$("agMinutos").value], [dia(1), "10:00", "60"]); assert.equal(a.json("extras.agenda.length"), 1, "nada é marcado sozinho");
  a.mudar("livresAte", "07:00"); assert.match(txt(a.$("textoLivres")), /Confira/); assert.equal(a.$("acoesLivres").hidden, true);
  a.ev("mostrarDia(" + JSON.stringify(dia(-1)) + ")"); assert.match(txt(a.$("textoLivres")), /já passou/);
  a.fechar();
});

test("Início: aviso de amanhã abre a Agenda no dia certo", async () => {
  const a = await app({ "motograna:agenda": [hor("h1", dia(1), "09:00", 60)] }); await a.ir("inicio");
  const link = a.lista("#listaAlertas a").find((x) => /Amanhã: 1 horário/.test(x.textContent)); assert.ok(link);
  link.click(); await espera(30); assert.match(txt(a.$("tituloDiaAgenda")), new RegExp(br(dia(1)))); a.fechar();
});

const orc = (id, o) => ({ id, data: dia(-3), situacao: "aberto", total: 500, nome: "João Silva", clienteId: "c1", validade: 7, campos: [["Veículo", "Gol"]], itens: [{ nome: "Embreagem", qtd: 2, preco: 250 }], deslocamento: 0, desconto: 0, ...o });
test("orçamento: aviso depois de 2 dias, pedir resposta e usar como modelo", async () => {
  const a = await app({ "motograna:orcamentos": [orc("o1"), orc("o2", { nome: "Bia", clienteId: "c2", data: dia(0) }), orc("o3", { data: dia(-40) })] });
  assert.deepEqual(a.lista("#listaAlertas a").map(txt).filter((t) => t.startsWith("📝")), ["📝 João Silva ainda não respondeu"], "nem o de hoje nem o que venceu há muito tempo");
  await a.ir("ferramentas");
  const pedir = a.lista("#listaOrcamentos button").filter((b) => b.textContent === "Pedir resposta"); assert.equal(pedir.length, 2, "o de hoje ainda não");
  pedir[0].click(); assert.match(a.abertos[0], /wa\.me\/5511988887777\?text=Oi, João! Conseguiu ver o orçamento de Embreagem/); assert.match(a.abertos[0].replace(/\u00a0/g, " "), /R\$ 500,00\? Ele vale até/);
  pedir[1].click(); assert.match(a.abertos[1], /Ele valia até/);
  a.ev("orcamentoAberto = 'o1'; renderizarOrcamentos()");
  a.lista("#listaOrcamentos button").find((b) => b.textContent === "Usar como modelo").click();
  assert.equal(a.$("orCliente").value, ""); assert.equal(txt(a.$("orTotal")), "R$ 500,00"); assert.equal(a.json("orcamentoEmEdicao"), null); assert.equal(a.json("extras.orcamentos.length"), 3);
  a.ev("orcamentoParaCliente(extras.clientes[1])"); await espera(110); assert.equal(a.$("orCliente").value, "Bia"); a.fechar();
});

test("atendimentos: procurar, mês, total e repetir sem gravar", async () => {
  const lista = [at("a1", { clienteId: "c1" }), at("a2", { recebido: false, valor: 80 }), at("a3", { servicoId: "s1", nome: "Freio", valor: 110 }), at("a4", { data: "2026-01-10" }), at("a5", { nome: "Solda", servicoId: null, valor: 70, precoTabela: 75 }), at("a6")];
  const a = await app({ "motograna:atendimentos": lista }), itens = () => a.lista("#listaAtendimentos .item").length;
  await a.ir("servicos"); assert.equal(a.$("filtrosAtend").hidden, false); assert.equal(itens(), 6);
  a.mudar("buscaAtend", "joao", "input"); assert.equal(itens(), 1); assert.equal(txt(a.$("resumoFiltroAtend")), "1 atendimento • R$ 100,00");
  a.mudar("buscaAtend", "a receber", "input"); assert.equal(itens(), 1); a.mudar("buscaAtend", "zzz", "input"); assert.match(txt(a.$("listaAtendimentos")), /Nenhum atendimento encontrado/);
  a.mudar("buscaAtend", "", "input"); a.mudar("filtroMesAtend", "2026-01"); assert.equal(itens(), 1); a.mudar("filtroMesAtend", ""); assert.equal(a.$("resumoFiltroAtend").hidden, true);
  a.ev("extras.servicos[0].preco = 130; repetirAtendimento('a1')");
  assert.deepEqual(["atendServico", "atendCliente", "atendValor", "atendData"].map((id) => a.$(id).value), ["s0", "c1", "130", dia(0)], "preço atual do catálogo, data de hoje");
  a.ev("repetirAtendimento('a5')"); assert.deepEqual([a.$("atendNome").value, a.$("atendValor").value], ["Solda", "75"]); assert.equal(a.json("extras.atendimentos.length"), 6);
  const chips = a.lista("#atalhosServico button"); assert.deepEqual(chips.map(txt), ["Revisão", "Freio"]); chips[1].click(); assert.equal(a.$("atendServico").value, "s1"); assert.equal(a.$("atendValor").value, "110");
  a.fechar();
});

test("recebimentos: sem Jornada e sem fontes, só atendimentos; com fonte cadastrada, tudo aparece", async () => {
  let a = await app({ "motograna:atendimentos": [at("a1", { recebido: false, data: dia(-5) }), at("a2", { recebido: false, data: dia(0) })] });
  assert.ok(a.$("sec-recebimentos").classList.contains("so-atendimentos")); assert.equal(txt(a.$("totalAtendAReceber")), "2 atendimentos • R$ 200,00"); assert.match(txt(a.$("listaAtendAReceber")), /há 5 dias/); a.fechar();
  a = await app({ "motograna:fontes": [{ id: "f1", nome: "Loja", dataInicio: "2026-01-01", ativa: true, atividade: "entrega", tipo: "propria" }] });
  assert.equal(a.$("sec-recebimentos").classList.contains("so-atendimentos"), false); a.fechar();
  a = await criarApp(); await espera(30); assert.equal(a.w.document.getElementById("sec-recebimentos").classList.contains("so-atendimentos"), false, "sem perfil, como sempre foi"); a.fechar();
});

test("gráficos comparam os mesmos dias; assistente responde agenda e orçamentos", async () => {
  const a = await app({ "motograna:agenda": [hor("h1", dia(1), "09:00", 60)], "motograna:orcamentos": [orc("o1")] });
  a.ev(`movimentacoes.push({ id: "x1", descricao: "a", tipo: "ganho", categoria: "Serviço prestado", valor: 300, data: "2026-11-05" }, { id: "x2", descricao: "b", tipo: "ganho", categoria: "Serviço prestado", valor: 900, data: "2026-11-25" }, { id: "x3", descricao: "c", tipo: "ganho", categoria: "Serviço prestado", valor: 500, data: "2026-12-02" })`);
  const real = a.ev("obterPeriodos"); assert.ok(real);
  a.ev(`$("filtroPeriodo").value = "tudo"`); assert.equal(a.json("compararPeriodo()"), "");
  a.ev(`$("filtroPeriodo").value = "mes"; obterPeriodos = () => [{ inicio: "2026-12-10", fim: "2026-12-10" }, { inicio: "2026-12-07", fim: "2026-12-10" }, { inicio: "2026-12-01", fim: "2026-12-10" }]`);
  assert.equal(a.json("compararPeriodo(new Date(2026, 11, 10))").replace(/\u00a0/g, " "), "Comparando com os mesmos dias do mês passado: ganhos R$ 200,00 a mais, despesas iguais e lucro R$ 200,00 a mais.");
  const diz = (t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ")").texto.replace(/\u00a0/g, " ");
  assert.equal(diz("tenho horário amanhã?"), "Você tem 1 horário marcado amanhã, com R$ 100,00 previstos."); assert.match(diz("minha agenda de hoje"), /Não há horário em aberto hoje/); assert.match(diz("agenda da semana"), /1 horário marcado nos próximos 7 dias/);
  assert.equal(diz("quantos orçamentos em aberto?"), "1 orçamento espera resposta, somando R$ 500,00.");
  a.fechar();
});
