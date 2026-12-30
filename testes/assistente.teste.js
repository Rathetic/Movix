/* Assistente (assistente.js): responde com as contas do app e prepara registros; só o toque em Salvar grava. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, espera, RAIZ } = require("./_app");
const HOJE = "new Date(2026, 11, 23)";       // quarta-feira
const normal = (s) => String(s).replace(/\u00a0/g, " ");
const m = (id, tipo, categoria, valor, data) => ({ id, tipo, categoria, descricao: categoria, valor, data });
async function app(lista = [], relogio = true) {
  const a = await criarApp({ seed: { "motograna:movimentacoes": lista } }); a.w.HTMLElement.prototype.scrollIntoView = () => {};
  if (relogio) a.ev("window.DataReal = Date; Date = class extends DataReal { constructor(...x) { if (x.length) super(...x); else super(2026, 11, 23, 12); } static now() { return new DataReal(2026, 11, 23, 12).getTime(); } }");
  await espera(30); return a;
}
const pedir = (a, t) => a.json("MovixAssistente.entender(" + JSON.stringify(t) + ", " + HOJE + ")");
const texto = (a, t) => normal((pedir(a, t) || { texto: null }).texto);
const $ = (a, id) => a.w.document.getElementById(id);

test("frases de registro viram rascunho com valor, categoria e data certos", async () => {
  const a = await app(), casos = [
    ["Ganhei 120 no iFood", "ganho", 120, "iFood", "2026-12-23"], ["ganhei R$ 99,00 no 99 ontem", "ganho", 99, "99", "2026-12-22"], ["Recebi 1.250,50 de um serviço", "ganho", 1250.5, "Serviço prestado", "2026-12-23"],
    ["fiz 10 corridas e ganhei 230 reais na uber", "ganho", 230, "Uber", "2026-12-23"], ["ganhei 80 no 99food", "ganho", 80, "99Food", "2026-12-23"], ["recebi 2 mil", "ganho", 2000, "", "2026-12-23"],
    ["Gastei 25 no almoço", "despesa", 25, "Alimentação", "2026-12-23"], ["paguei 89,90 de internet dia 5", "despesa", 89.9, "Internet", "2026-12-05"], ["gastei 300 no mercado dia 28", "despesa", 300, "Alimentação (casa)", "2026-11-28"],
    ["paguei 900 da parcela do carro em 10/12", "despesa", 900, "Financiamento do veículo", "2026-12-10"], ["comprei um presente por 60 na segunda", "despesa", 60, "Compras pessoais", "2026-12-21"], ["gastei 40 com o joao", "despesa", 40, "", "2026-12-23"],
    ["iFood 120", "ganho", 120, "iFood", "2026-12-23"], ["vendi 3 pomadas por 90", "ganho", 90, "Venda de produto", "2026-12-23"], ["gastei 15 há 3 dias no café", "despesa", 15, "Alimentação", "2026-12-20"], ["ganhei 50 em 30/12", "ganho", 50, "", "2025-12-30"]];
  for (const [t, tipo, valor, categoria, data] of casos) assert.deepEqual(pedir(a, t).rascunho, { tipo, valor, categoria, descricao: "", data }, t);
  assert.equal(a.ev("movimentacoes.length"), 0); a.fechar();
});
test("não inventa: sem valor, dois valores, data futura e gasto do veículo não viram rascunho", async () => {
  const a = await app();
  for (const [t, re] of [["ganhei no ifood", /Qual foi o valor/], ["ganhei 100 e gastei 30", /mais de um valor/], ["ganhei 100 amanhã", /ainda não chegou/], ["gastei 50 de gasolina", /Garagem/], ["abasteci 80 reais", /Garagem/], ["paguei 120 na troca de óleo", /Garagem/], ["ganhei 100 dia 32", /data/], ["não ganhei 50 hoje", /./]]) {
    const r = pedir(a, t); assert.equal(r && r.rascunho, undefined, t); if (r) assert.match(r.texto, re, t);
  }
  assert.equal(pedir(a, "gastei 50 de gasolina").links[0][1], "#/garagem/combustivel"); a.fechar();
});
test("as respostas usam as contas do app", async () => {
  const a = await app([m("1", "ganho", "iFood", 500, "2026-12-22"), m("2", "ganho", "Uber", 200, "2026-12-10"), m("3", "despesa", "Combustível", 100, "2026-12-22"), m("4", "despesa", "Internet", 90, "2026-12-05"), m("5", "ganho", "iFood", 300, "2026-11-10"), m("6", "despesa", "Manutenção veicular", 50, "2026-11-20")]);
  a.ev("metaSemanal = 1000; metaMensal = 500");
  const casos = [["Quanto sobrou este mês?", "Sobraram R$ 510,00 neste mês, já tirando os gastos pessoais."], ["quanto ganhei mês passado", "Você ganhou R$ 300,00 no mês passado."], ["quanto gastei este mês?", "Você gastou R$ 190,00 neste mês, somando trabalho e gastos pessoais."],
    ["quanto gastei de gasolina", "Você gastou R$ 100,00 em Combustível neste mês, em 1 registro."], ["quanto ganhei no ifood em novembro", "Você ganhou R$ 300,00 em iFood em novembro, em 1 registro."], ["qual meu lucro ontem?", "Seu lucro é de R$ 400,00 ontem."],
    ["quanto gastei com manutenção em novembro?", "Você gastou R$ 50,00 em manutenção em novembro."], ["Onde gastei mais?", "Seu maior gasto neste mês é Combustível, com R$ 100,00."], ["quanto falta para a meta?", "Faltam R$ 600,00 para a meta da semana. Você já bateu a meta do mês!"],
    ["qual foi meu melhor dia?", "Seu melhor dia neste mês foi terça, 22/12/2026, com lucro de R$ 400,00."], ["qual minha média por dia", "Você teve ganhos em 2 dias neste mês. A média por dia com ganho é R$ 350,00 de ganho e R$ 300,00 de lucro."],
    ["ganhei mais que o mês passado?", "Seu lucro está R$ 350,00 acima do mês passado, comparando os mesmos dias."], ["quanto ganhei hoje?", "Não encontrei nenhum registro hoje."]];
  for (const [t, esperado] of casos) assert.equal(texto(a, t), esperado, t);
  const segue = (x) => normal(a.json("MovixAssistente.entender(" + JSON.stringify(x) + ", " + HOJE + ", 'quanto ganhei no ifood?')").texto);
  assert.equal(segue("e em novembro?"), "Você ganhou R$ 300,00 em iFood em novembro, em 1 registro."); assert.equal(segue("e mês passado?"), "Você ganhou R$ 300,00 em iFood no mês passado, em 1 registro.");
  a.ev("movimentacoes[1].descricao = 'Corrida do João'"); assert.equal(texto(a, "quanto recebi do João?"), "Encontrei R$ 200,00 em ganhos com \"joao\" na descrição neste mês.");
  assert.match(texto(a, "quanto recebi da Maria?"), /Não encontrei ganhos com "maria"/);
  a.fechar();
});
test("contas, a receber e cofrinho; e o que ela não faz", async () => {
  const a = await app();
  a.ev("extras.clientes = [{ id: 'c1', nome: 'Bia', telefone: '' }]; extras.atendimentos = [{ id: 'a1', nome: 'Corte', valor: 45, data: '2026-12-20', clienteId: 'c1', recebido: false }]; extras.objetivos = [{ id: 'o', nome: 'Moto', meta: 900, guardado: 120 }]; extras.contas = [{ id: 'k', nome: 'Internet', categoria: 'Internet', valor: 90, dia: 5, inicio: '2026-12', feitos: {} }]");
  assert.equal(texto(a, "quem me deve?"), "Você tem R$ 45,00 a receber."); assert.equal(pedir(a, "quem me deve?").linhas[0].nome, "Bia");
  assert.equal(texto(a, "quais contas vencem?"), "Você tem 1 conta em aberto até o fim do mês, somando R$ 90,00. Uma já venceu."); assert.match(texto(a, "quanto já guardei?"), /R\$ 120,00 no Cofrinho/);
  assert.match(texto(a, "onde devo investir meu dinheiro?"), /Não dou conselho/); assert.match(texto(a, "apaga o último ganho"), /não mudo nem apago/);
  assert.equal(pedir(a, "qual a capital da frança"), null); assert.equal(a.ev("movimentacoes.length"), 0); a.fechar();
});
test("só o Salvar grava; a categoria é obrigatória; Cancelar não registra", async () => {
  const a = await app([], false), doc = a.w.document, conversa = $(a, "conversaAssistente");
  $(a, "campoAssistente").value = "gastei 40 com o joao"; $(a, "formAssistente").dispatchEvent(new a.w.Event("submit", { cancelable: true })); await a.quieto();
  assert.equal(a.ev("movimentacoes.length"), 0);
  const f = conversa.querySelector("form"), envio = () => f.dispatchEvent(new a.w.Event("submit", { cancelable: true })), categoria = f.querySelectorAll("select")[1];
  assert.ok(![...categoria.options].some((o) => o.value === "Combustível"));
  envio(); await a.quieto(); assert.equal(f.querySelector(".erro").textContent, "Escolha a categoria."); assert.equal(a.ev("movimentacoes.length"), 0);
  categoria.value = "Outros"; categoria.dispatchEvent(new a.w.Event("change")); envio(); await a.quieto(); assert.match(f.querySelector(".erro").textContent, /diga o que foi/);
  f.querySelector("input[type=text]:not([data-numero])").value = "João"; envio(); envio(); await a.quieto(); await espera(30);
  assert.equal(a.ev("movimentacoes.length"), 1); assert.deepEqual(a.json("(({ tipo, categoria, valor, descricao }) => ({ tipo, categoria, valor, descricao }))(movimentacoes[0])"), { tipo: "despesa", categoria: "Outros", valor: 40, descricao: "João" });
  assert.match(conversa.textContent, /salvo/); assert.equal(a.lsJson("motograna:movimentacoes").length, 1);
  a.ev("MovixAssistente.enviar('ganhei 10 no ifood')"); [...conversa.querySelectorAll("button")].find((b) => b.textContent === "Cancelar").click(); await a.quieto();
  assert.equal(a.ev("movimentacoes.length"), 1); assert.match(conversa.textContent, /Nada foi registrado/); assert.equal(doc.querySelectorAll("#conversaAssistente form").length, 0); a.fechar();
});
test("texto digitado entra como texto, nunca como HTML", async () => {
  const a = await app([], false); a.ev("MovixAssistente.enviar('<img src=x onerror=alert(1)>')"); assert.equal($(a, "conversaAssistente").querySelector("img"), null); a.fechar();
});
test("IA: desligada não chama ninguém; ligada pede o aceite, envia só totais e confere o que volta", async () => {
  const a = await app([m("1", "ganho", "iFood", 500, "2026-12-22")]); let chamadas = [];
  a.w.fetch = async (url, o) => { chamadas.push([url, JSON.parse(o.body)]); return { ok: true, status: 200, json: async () => ({ resposta: "Resposta.", registro: { tipo: "despesa", valor: 30, categoria: "Combustível", data: "2099-01-01" } }) }; };
  assert.equal(a.ev("MOVIX_CONFIG.assistente.ia"), false);
  await a.ev("MovixAssistente.enviar('me dá uma ideia de organização')"); assert.equal(chamadas.length, 0); assert.match($(a, "conversaAssistente").textContent, /Ainda não sei/);
  a.ev("MOVIX_CONFIG.assistente.ia = true; obterTokenValido = async () => 't'; lerConfiguracao = () => ({ ok: true, url: 'https://x.supabase.co', chave: 'k' })");
  a.ev("extras.clientes = [{ id: 'c1', nome: 'Beatriz Segredo', telefone: '' }]; movimentacoes[0].descricao = 'Texto particular'");
  await a.ev("MovixAssistente.enviar('me dá uma ideia de organização')"); assert.equal(chamadas.length, 0);
  [...$(a, "conversaAssistente").querySelectorAll("button")].find((b) => /^Pode/.test(b.textContent)).click(); await espera(40);
  assert.equal(chamadas.length, 1); assert.match(chamadas[0][0], /\/functions\/v1\/assistente$/); assert.deepEqual(Object.keys(chamadas[0][1]).sort(), ["pergunta", "resumo"]);
  assert.doesNotMatch(JSON.stringify(chamadas), /Beatriz|particular/); assert.equal(chamadas[0][1].resumo.periodos.mes.ganhos, 500);
  assert.equal(a.ev("movimentacoes.length"), 1);
  assert.deepEqual(a.json("MovixAssistente.conferirRascunho({ tipo: 'despesa', valor: 30, categoria: 'Combustível', data: '2099-01-01' })"), { tipo: "despesa", valor: 30, data: "2026-12-23", descricao: "", categoria: "" });
  for (const r of ["null", "{ tipo: 'x', valor: 1 }", "{ tipo: 'ganho', valor: -5 }", "{ tipo: 'ganho', valor: 'a' }"]) assert.equal(a.ev("MovixAssistente.conferirRascunho(" + r + ")"), null);
  a.fechar();
});
test("site e app Android têm os mesmos arquivos, e a tela está no menu", () => {
  for (const f of ["assistente.js", "nav.js", "config.js", "style.css", "sw.js"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), f);
  for (const p of ["", "www/"]) assert.match(fs.readFileSync(path.join(RAIZ, p + "index.html"), "utf8"), /mais-grade">\s*<a href="#\/assistente" data-rota="assistente"/);
});
