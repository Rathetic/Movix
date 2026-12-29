/* Busca de 29/12: orçamento começado não se perde, limite de itens, horário em andamento na agenda e parada dos atalhos no computador. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app");
const perfil = (profissao) => ({ profissao, modulos: { servicos: true, clientes: true }, atualizadoEm: "2026-12-01T00:00:00.000Z" });
const orc = (id, nome) => ({ id, nome, data: "2026-12-20", validade: 7, campos: [], itens: [{ nome: "Reboco", qtd: 2, preco: 40 }], deslocamento: 0, desconto: 0, total: 80, situacao: "aberto" });
async function app(op = {}) { const a = await criarApp({ ...op, seed: { "motograna:perfil": perfil("pedreiro"), "motograna:orcamentos": [orc("o1", "Ana"), orc("o2", "Bia")] } }); await espera(30); a.$ = (id) => a.w.document.getElementById(id); return a; }

test("orçamento com 30 itens: tirar um libera o botão, e a conta do ofício não passa do limite", async () => {
  const a = await app();
  a.ev("for (let i = 1; i < 30; i++) novaLinhaDeItem({ nome: 'Item ' + i, preco: 1 })");
  assert.equal(a.$("orItens").children.length, 30); assert.equal(a.$("btnOrItem").disabled, true);
  a.$("orItens").lastElementChild.querySelector(".or-tirar").click();
  assert.equal(a.$("btnOrItem").disabled, false, "o botão ficava travado");
  a.ev("novaLinhaDeItem({ nome: 'Outro', preco: 1 }); $('orItens').children[0].querySelector('[data-item=nome]').value = 'Primeiro'; resultadoDaConta = () => ({ item: { nome: 'Tinta', qtd: 1, preco: 9 } }); usarNoOrcamento()");
  assert.equal(a.$("orItens").children.length, 30); assert.match(a.$("toast").textContent, /30 itens/);
  a.fechar();
});

test("orçamento começado só é trocado se a pessoa quiser; sem nada escrito, não pergunta", async () => {
  let resposta = false; const perguntas = [];
  const a = await app({ confirmar: (t) => { perguntas.push(t); return resposta; } }), cliente = () => a.$("orCliente").value;
  a.ev("editarOrcamento('o1')"); assert.equal(cliente(), "Ana"); assert.equal(perguntas.length, 0);
  a.ev("editarOrcamento('o2')"); assert.equal(cliente(), "Bia"); assert.equal(perguntas.length, 0, "abriu e não mudou nada");
  a.$("orObs").value = "metade no início"; a.ev("editarOrcamento('o1')"); assert.equal(cliente(), "Bia"); assert.equal(a.$("orObs").value, "metade no início"); assert.equal(perguntas.length, 1);
  a.ev("usarComoModelo('o1')"); assert.equal(cliente(), "Bia"); assert.equal(perguntas.length, 2);
  a.ev("orcamentoParaCliente({ nome: 'Caio' })"); await espera(120); assert.equal(cliente(), "Bia"); assert.equal(perguntas.length, 3);
  resposta = true; a.ev("orcamentoParaCliente({ nome: 'Caio' })"); await espera(120); assert.equal(cliente(), "Caio"); assert.equal(a.$("orObs").value, "");
  a.ev("limparOrcamento(); $('orNegocio').value = 'Meu negócio'"); const n = perguntas.length; a.ev("editarOrcamento('o1')"); assert.equal(perguntas.length, n, "os dados de quem envia não são rascunho");
  a.fechar();
});

test("agenda: quem está sendo atendido aparece como Agora; depois do fim, Sem registro", async () => {
  const a = await criarApp({ seed: { ...SEED_BASE(), "motograna:perfil": perfil("barbeiro") } }); await espera(30);
  const linhas = () => [...a.w.document.querySelectorAll("#listaAgenda .ag-item")].map((x) => x.textContent);
  a.ev(`window.DataReal = Date; Date = class extends DataReal { constructor(...x) { if (x.length) super(...x); else { super(); this.setHours(14, 10, 0, 0); } } };
    extras.agenda = [["h1", "13:00", 60], ["h2", "14:00", 30], ["h3", "15:00", 30]].map(([id, hora, minutos]) => ({ id, data: dataParaTexto(new Date()), hora, minutos, nome: "Corte", servicoId: null, preco: 50, quem: id })); renderizarAgenda();`);
  const [antes, durante, depois] = linhas();
  assert.match(antes, /Sem registro/); assert.match(durante, /Agora/); assert.doesNotMatch(durante, /Sem registro/); assert.match(durante, /Faltou/); assert.match(durante, /Registrar atendimento/);
  assert.doesNotMatch(depois, /Agora|Sem registro/); assert.match(depois, /Lembrar no WhatsApp/);
  a.fechar();
});

test("no computador os blocos não somam margem de parada à do topo fixo", () => {
  const css = fs.readFileSync(path.join(RAIZ || path.join(__dirname, ".."), "style.css"), "utf8");
  assert.match(css, /@media \(min-width: 701px\) \{ \.jor-card, #blocoMetas[^}]*scroll-margin-top: 0; \} \}/);
});

test("backup: arquivo enorme é recusado sem ser lido e o tamanho normal segue", async () => {
  const a = await app();
  a.ev("window.leu = 0; const L = FileReader; FileReader = class extends L { constructor() { super(); window.leu++; } }; importarBackup({ name: 'video.mp4', size: 31 * 1024 * 1024 })");
  assert.equal(a.w.leu, 0); assert.match(a.$("mensagemBackup").textContent, /grande demais/);
  a.ev("importarBackup(new Blob(['isto não é um backup']))"); await espera(80);
  assert.equal(a.w.leu, 1); assert.match(a.$("mensagemBackup").textContent, /não é um backup/);
  a.fechar();
});
