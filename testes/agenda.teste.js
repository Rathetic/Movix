/* Agenda de horários (agenda.js), com o app real. Dados fictícios. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app");
const abertos = []; test.after(() => abertos.forEach((a) => a.fechar()));
const PERFIL = { profissao: "barbeiro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: true } };
const SEED = { "motograna:perfil": PERFIL, "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }, { id: "s2", nome: "Barba", preco: 30, ativo: true }],
  "motograna:clientes": [{ id: "c1", nome: "Marcos Exemplo", telefone: "(11) 90000-0000" }] };
async function abrir(seed = {}, op = {}) {
  const a = await criarApp({ seed: { ...SEED_BASE(), ...SEED, ...seed }, ...op }); abertos.push(a);
  a.$ = (id) => a.w.document.getElementById(id);
  a.por = (c) => Object.entries(c).forEach(([id, v]) => { a.$(id).value = v; });
  a.mudar = (id) => a.$(id).dispatchEvent(new a.w.Event("change", { bubbles: true }));
  a.enviar = async (f) => { a.$(f).dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await espera(10); await a.quieto(); await espera(10); };
  a.lista = () => [...a.$("listaAgenda").querySelectorAll(".ag-item")].map((x) => x.textContent);
  a.toque = async (texto) => { [...a.$("listaAgenda").querySelectorAll("button")].find((b) => b.textContent === texto).click(); await espera(10); await a.quieto(); await espera(20); };
  a.hoje = a.json("dataParaTexto(new Date())"); a.dia = (n) => a.json("somarDias(dataParaTexto(new Date()), " + n + ")");
  return a;
}
const h = (id, data, hora, extra = {}) => ({ id, data, hora, minutos: 30, nome: "Corte", servicoId: "s1", preco: 50, clienteId: "c1", ...extra });

test("marcar guarda o horário, em ordem de hora, e não mexe em dinheiro", async () => {
  const a = await abrir(), d = a.dia(1);
  a.por({ agServico: "s1" }); a.mudar("agServico"); assert.equal(a.$("agPreco").value, "50"); assert.equal(a.$("agData").value, a.hoje);
  a.por({ agData: d, agHora: "15:00", agMinutos: "45", agObs: "vem com o filho" }); await a.enviar("formAgenda");
  a.por({ agServico: "s2", agCliente: "__sem", agQuem: "Ana", agHora: "09:30" }); a.mudar("agServico"); await a.enviar("formAgenda");
  assert.deepEqual(a.json("extras.agenda.map(({ id, ...r }) => r)"), [{ data: d, hora: "15:00", minutos: 45, nome: "Corte", servicoId: "s1", preco: 50, clienteId: "c1", observacao: "vem com o filho" },
    { data: d, hora: "09:30", minutos: 45, nome: "Barba", servicoId: "s2", preco: 30, quem: "Ana" }]);
  assert.equal(a.lista().length, 2); assert.match(a.lista()[0], /09:30 • Ana/); assert.match(a.lista()[1], /15:00 • Marcos Exemplo/);
  assert.match(a.$("tituloDiaAgenda").textContent, /^Amanhã/); assert.match(a.$("resumoDiaAgenda").textContent, /2 horários • 1 h 30 min • previsto: R\$\s80,00/);
  assert.deepEqual(a.json("[movimentacoes.length, extras.atendimentos.length]"), [0, 0]);
});
test("campos que faltam são pedidos e nada é gravado", async () => {
  const a = await abrir(), msg = async (c, r) => { a.por(c); await a.enviar("formAgenda"); assert.match(a.$("mensagemAgenda").textContent, r); };
  await msg({ agHora: "" }, /hora/i); await msg({ agHora: "10:00", agData: "" }, /data/i); await msg({ agData: a.hoje, agPreco: "-1" }, /preço/i); await msg({ agPreco: "10", agCliente: "__sem" }, /nome de quem/i);
  await msg({ agCliente: "c1", agServico: "__avulso" }, /nome ao serviço/); assert.equal(a.json("extras.agenda.length"), 0);
});
test("horário em cima de outro pergunta antes; encostado, em falta ou atendido depois não atrapalha", async () => {
  const perguntas = []; let resposta = false;
  const a = await abrir({}, { confirmar: (t) => { perguntas.push(t); return resposta; } }), d = a.dia(1);
  a.ev("extras.agenda = " + JSON.stringify([h("h1", d, "10:00"), h("h2", d, "12:00", { faltou: true }), h("h3", a.dia(2), "23:45", { minutos: 60 })]) + "; salvarExtras('agenda'); atualizarTela()"); await a.quieto();
  a.por({ agData: d, agHora: "10:15" }); await a.enviar("formAgenda"); assert.equal(a.json("extras.agenda.length"), 3); assert.match(perguntas[0], /Corte com Marcos Exemplo às 10:00/);
  for (const hora of ["10:30", "09:30", "12:00"]) { a.por({ agData: d, agHora: hora }); await a.enviar("formAgenda"); }
  assert.equal(perguntas.length, 1); assert.equal(a.json("extras.agenda.length"), 6);
  a.por({ agData: a.dia(3), agHora: "00:15" }); await a.enviar("formAgenda"); assert.equal(perguntas.length, 2, "horário que vira a noite");
  resposta = true; await a.enviar("formAgenda"); assert.equal(a.json("extras.agenda.length"), 7);
});
test("registrar o atendimento lança o ganho uma vez; excluir o atendimento reabre o horário", async () => {
  const a = await abrir(); a.ev("extras.agenda = " + JSON.stringify([h("h1", a.hoje, "00:00", { observacao: "degradê", minutos: 1 })]) + "; salvarExtras('agenda'); atualizarTela()"); await a.quieto();
  assert.match(a.lista()[0], /Sem registro/); await a.toque("Registrar atendimento");
  assert.equal(a.w.location.hash, "#/servicos"); assert.equal(a.$("avisoHorario").hidden, false);
  assert.deepEqual(["atendServico", "atendCliente", "atendValor", "atendData", "atendObs"].map((i) => a.$(i).value), ["s1", "c1", "50", a.hoje, "degradê"]);
  a.por({ atendValor: "45" }); await a.enviar("formAtendimento");
  assert.deepEqual(a.json("movimentacoes.map(m => [m.tipo, m.valor])"), [["ganho", 45]]); assert.equal(a.json("extras.agenda[0].atendimentoId === extras.atendimentos[0].id"), true);
  assert.equal(a.$("avisoHorario").hidden, true); assert.match(a.lista()[0], /Atendido/); assert.equal(a.lista()[0].includes("Registrar atendimento"), false);
  await a.ev("excluirAtendimento ? excluirAtendimento(extras.atendimentos[0].id) : 0"); await a.quieto(); a.ev("atualizarTela()");
  assert.deepEqual(a.json("[movimentacoes.length, extras.atendimentos.length]"), [0, 0]); assert.match(a.lista()[0], /Sem registro/);
});
test("sair do formulário solta o horário: o próximo atendimento não é dele", async () => {
  const a = await abrir(); a.ev("extras.agenda = " + JSON.stringify([h("h1", a.hoje, "00:00")]) + "; salvarExtras('agenda'); atualizarTela()"); await a.quieto();
  await a.toque("Registrar atendimento"); a.w.location.hash = "#/agenda"; await espera(30); a.w.location.hash = "#/servicos"; await espera(30);
  a.ev("liberarAtendimento()"); await a.enviar("formAtendimento"); assert.equal(a.json("extras.atendimentos.length"), 1); assert.equal(a.json("extras.agenda[0].atendimentoId || null"), null);
});
test("faltou e desfazer; o horário com falta sai do previsto e dos alertas", async () => {
  const a = await abrir(); a.ev("extras.agenda = " + JSON.stringify([h("h1", a.dia(-1), "10:00"), h("h2", a.hoje, "23:59")]) + "; salvarExtras('agenda'); atualizarTela()"); await a.quieto();
  assert.match(a.json("alertasDaAgenda()").map((x) => x[1]).join("|"), /Próximo horário: 23:59.*1 horário passou sem registro/);
  a.ev("mostrarDia(somarDias(dataParaTexto(new Date()), -1))"); await a.toque("Faltou"); assert.match(a.lista()[0], /Faltou/); assert.doesNotMatch(a.$("resumoDiaAgenda").textContent, /previsto/); assert.equal(a.json("alertasDaAgenda().length"), 1);
  await a.toque("Desfazer falta"); assert.equal(a.json("'faltou' in extras.agenda[0]"), false); assert.equal(a.json("alertasDaAgenda().length"), 2);
});
test("lembrete: número com o 55 e mensagem pronta; o app só abre o WhatsApp", async () => {
  const a = await abrir(), f = (t) => a.json("telefoneDoWhats(" + JSON.stringify(t) + ")");
  assert.deepEqual(["(11) 90000-0000", "011 3000-0000", "55 11 90000-0000", "+351 912 345 678", "90000-0000", ""].map(f), ["5511900000000", "551130000000", "5511900000000", "351912345678", "", ""]);
  a.ev("extras.agenda = " + JSON.stringify([h("h1", a.dia(1), "14:00")]) + "; salvarExtras('agenda'); atualizarTela(); mostrarDia(extras.agenda[0].data); window.aberto = []; window.open = (u) => { aberto.push(u); }"); await a.toque("Lembrar no WhatsApp");
  const u = new URL(a.json("aberto[0]")); assert.equal(u.origin + u.pathname, "https://wa.me/5511900000000"); assert.match(u.searchParams.get("text"), /^Oi, Marcos! .*Corte, amanhã \(\d\d\/\d\d\), às 14:00\./);
});
test("editar muda dia, hora, serviço e cliente; excluir tira só o horário", async () => {
  const a = await abrir(), d = a.dia(1); a.ev("extras.agenda = " + JSON.stringify([h("h1", d, "14:00", { clienteId: undefined, quem: "Ana" })]) + "; salvarExtras('agenda'); atualizarTela(); mostrarDia(extras.agenda[0].data)"); await a.quieto();
  await a.toque("Editar"); a.por({ "editar-data": a.dia(2), "editar-hora": "16:30", "editar-minutos": "60", "editar-servico": "s2", "editar-cliente": "c1", "editar-preco": "35" }); await a.enviar("formEditar");
  assert.deepEqual(a.json("extras.agenda"), [{ id: "h1", data: a.dia(2), hora: "16:30", minutos: 60, nome: "Barba", servicoId: "s2", preco: 35, clienteId: "c1" }]); assert.equal(a.lista().length, 1);
  await a.toque("Excluir"); assert.equal(a.json("extras.agenda.length"), 0);
});
test("excluir cliente e serviço mantém o horário marcado, sem o vínculo", async () => {
  const a = await abrir(); a.ev("extras.agenda = " + JSON.stringify([h("h1", a.hoje, "23:59")]) + "; salvarExtras('agenda'); atualizarTela()"); await a.quieto();
  await a.ev("excluirCliente('c1')"); await a.ev("excluirServico('s1')"); await a.quieto();
  assert.deepEqual(a.json("extras.agenda"), [{ id: "h1", data: a.hoje, hora: "23:59", minutos: 30, nome: "Corte", servicoId: null, preco: 50 }]); assert.match(a.lista()[0], /Sem nome/);
});
test("reabrir e restaurar o backup trazem a agenda; registro estragado não entra", async () => {
  const bom = h("h1", "2026-11-10", "10:00"), a = await abrir({ "motograna:agenda": [bom] }); assert.deepEqual(a.json("extras.agenda"), [bom]); assert.deepEqual(a.json("montarPacoteBackup().agenda"), [bom]);
  const v = (x) => a.json("Boolean(itemExtraValido('agenda', " + JSON.stringify({ ...bom, ...x }) + "))");
  assert.equal(v({}), true); for (const x of [{ hora: "25:00" }, { hora: null }, { minutos: 0 }, { minutos: 2000 }, { preco: -1 }, { data: "x" }, { nome: "" }]) assert.equal(v(x), false, JSON.stringify(x));
});
test("sem espaço para gravar, nem o atendimento nem o horário mudam", async () => {
  const a = await abrir(); a.ev("extras.agenda = " + JSON.stringify([h("h1", a.hoje, "00:00")]) + "; salvarExtras('agenda'); atualizarTela()"); await a.quieto(); await a.toque("Registrar atendimento");
  const P = a.w.Storage.prototype, set = P.setItem; P.setItem = function (k, v) { if (/motograna:/.test(k)) throw new a.w.DOMException("cheio", "QuotaExceededError"); return set.call(this, k, v); };
  await a.enviar("formAtendimento"); P.setItem = set; assert.match(a.$("mensagemAtendimento").textContent, /espaço|salv/i);
  assert.deepEqual(a.json("[extras.atendimentos.length, movimentacoes.length, extras.agenda[0].atendimentoId || null]"), [0, 0, null]);
});
test("aparece com o módulo Serviços; na barra de baixo só para quem não usa Jornada nem Frete; raiz e www iguais", async () => {
  const css = fs.readFileSync(path.join(RAIZ, "style.css"), "utf8"); assert.match(css, /html\.sem-modulo-servicos \[data-rota="agenda"\], html\.sem-modulo-servicos \[data-pagina="agenda"\]/);
  const a = await abrir({ "motograna:perfil": { ...PERFIL, modulos: { ...PERFIL.modulos, servicos: false } }, "motograna:agenda": [h("h1", "2026-11-10", "10:00")] }); assert.deepEqual(a.json("alertasDaAgenda()"), []);
  assert.equal(fs.readFileSync(path.join(RAIZ, "agenda.js"), "utf8"), fs.readFileSync(path.join(RAIZ, "www/agenda.js"), "utf8"));
});
test("quem começa sem serviço nem cliente: ao cadastrar, a Agenda já escolhe o primeiro; o que foi digitado não se perde", async () => {
  const a = await abrir({ "motograna:servicos": [], "motograna:clientes": [] }); assert.equal(a.$("agServico").value, "__avulso");
  a.por({ agPreco: "12" }); a.ev("atualizarTela()"); assert.equal(a.$("agPreco").value, "12");
  a.ev("extras.servicos.push({ id: 's9', nome: 'Unha', preco: 40, ativo: true }); extras.clientes.push({ id: 'c9', nome: 'Bia' }); atualizarTela()");
  assert.deepEqual(["agServico", "agCliente", "agPreco"].map((i) => a.$(i).value), ["s9", "c9", "40"]); assert.equal(a.$("blocoAgNome").hidden, true);
  const b = await abrir({ "motograna:servicos": [] }); b.por({ agNome: "Trança" }); b.ev("extras.servicos.push({ id: 's9', nome: 'Unha', preco: 40, ativo: true }); atualizarTela()"); assert.equal(b.$("agServico").value, "__avulso");
});
