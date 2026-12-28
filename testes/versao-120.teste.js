"use strict";
/* Correções da versão 1.2.0: textos, versão do Android, Frete e atendimento, com o app REAL no jsdom. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, RAIZ } = require("./_app");
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const D = "2026-12-01", seed = () => ({ ...SEED_BASE(), "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 40 }], "motograna:perfil": { profissao: "outro", modulos: { servicos: true, clientes: true } } });
const novo = () => criarApp({ carregarSync: false, backup: null, seed: seed() });
const botao = (a) => a.w.document.querySelector("#formAtendimento [type=submit]"), enviar = (a) => a.w.document.getElementById("formAtendimento").dispatchEvent(new a.w.Event("submit", { cancelable: true }));
const preparar = (a) => { const s = a.w.document.getElementById("atendServico"); s.value = "s1"; s.dispatchEvent(new a.w.Event("change", { bubbles: true })); };
const total = (a) => [a.json("extras.atendimentos.length"), a.json("movimentacoes.length")];

test("atendimento: envios simultâneos e repetidos depois da confirmação gravam um só", async () => {
  const a = await novo(); try { preparar(a); enviar(a); enviar(a); assert.equal(botao(a).disabled, true, "desabilita no primeiro acionamento"); await a.quieto(); assert.deepEqual(total(a), [1, 1]); enviar(a); await a.quieto(); enviar(a); await a.quieto(); assert.deepEqual(total(a), [1, 1]); } finally { a.fechar(); }
});
test("atendimento: falha do banco preserva os campos, libera o botão e a nova tentativa grava um só", async () => {
  const a = await novo(); try { preparar(a); a.w.document.getElementById("atendObs").value = "obs"; a.ev("__g = MovixRegistro.gravar; MovixRegistro.gravar = async () => { throw new Error('cheio'); }"); enviar(a); await a.quieto(); await a.espera(20); assert.deepEqual(total(a), [0, 0]); assert.equal(a.w.document.getElementById("atendObs").value, "obs"); assert.equal(botao(a).disabled, false); assert.match(a.w.document.getElementById("mensagemAtendimento").className, /erro-msg/);
    a.ev("MovixRegistro.gravar = __g"); enviar(a); await a.quieto(); assert.deepEqual(total(a), [1, 1]); } finally { a.fechar(); }
});
test("atendimento: erro de preenchimento não prende o botão", async () => {
  const a = await novo(); try { preparar(a); a.w.document.getElementById("atendData").value = ""; enviar(a); await a.quieto(); assert.deepEqual(total(a), [0, 0]); assert.equal(botao(a).disabled, false); } finally { a.fechar(); }
});
test("localização no app Android: consulta a permissão, avisa e só depois inicia o serviço nativo", async () => {
  const a = await criarApp({ carregarSync: false, backup: null, seed: SEED_BASE() }); try {
    a.w.__n = { ordem: [], estado: "prompt" }; a.ev(`Capacitor = { isNativePlatform: () => true, isPluginAvailable: () => true, registerPlugin: () => ({ async checkPermissions() { __n.ordem.push("consulta"); return { location: __n.estado }; }, async start() { __n.ordem.push("start"); }, async stop() {}, async getLocationLog() { return { entries: [] }; }, async clearLocationLog() {} }) }`);
    a.ev("aoClicarTurnoPrincipal()"); await a.espera(30); const d = a.w.document.getElementById("dlgGps"); assert.ok(d && d.hasAttribute("open"), "aviso aberto"); assert.deepEqual([...a.w.__n.ordem], ["consulta"]);
    a.w.document.getElementById("btnGpsContinuar").click(); await a.espera(20); assert.deepEqual([...a.w.__n.ordem], ["consulta", "start"]); assert.equal(d.hasAttribute("open"), false);
  } finally { a.fechar(); }
});
test("Android: versionName é a versão do app e versionCode passa do maior documentado", () => {
  const g = ler("android/app/build.gradle"); assert.equal(g.match(/versionName "([^"]+)"/)[1], ler("index.html").match(/id="versaoApp">([^<]+)</)[1]); assert.equal(g.match(/versionName "([^"]+)"/)[1], "1.2.0"); assert.ok(Number(g.match(/versionCode (\d+)/)[1]) > 2);
});
test("Ajuda: diz o que sincroniza e o que fica só no aparelho, igual ao que sync.js faz de verdade", async () => {
  const a = await criarApp({ backup: null, seed: SEED_BASE() }); try {
    const nomes = { movimentacoes: /movimentações/i, veiculos: /veículos/i, combustivel: /abastecimentos/i, manutencoes: /manutenções/i, turnos: /turnos/i, objetivos: /Cofrinho/i, servicos: /serviços/i, agenda: /agenda/i, contas: /contas que se repetem/i, atendimentos: /atendimentos/i, clientes: /clientes/i, fontes: /fontes de recebimento/i, pagamentosFonte: /pagamentos das fontes/i, estimativas: /estimativas de combustível/i, produtos: /produtos e materiais/i, movimentosProduto: /vendas e compras de produtos/i, profissionais: /profissionais/i, pagamentosComissao: /pagamentos de comissão/i, orcamentos: /orçamentos/i };
    const sinc = a.json("TABELAS.filter(t => !t.negocio).map(t => t.local)"), escolha = a.json("LISTAS_NEGOCIO"), seLigar = a.w.document.getElementById("ajudaNegocio"), todas = a.json("NOMES_LISTAS()"), vai = a.w.document.getElementById("ajudaSincroniza"), fica = a.w.document.getElementById("ajudaSoAparelho"); assert.ok(vai && fica, "a Ajuda separa as duas listas");
    todas.filter((n) => n !== "turnoFontes").forEach((n) => { assert.ok(nomes[n], "lista nova sem texto na Ajuda: " + n); assert.match((sinc.includes(n) ? vai : escolha.includes(n) ? seLigar : fica).textContent, nomes[n], n); });
    const t = a.w.document.getElementById("ajudaConta").textContent; assert.match(t, /backup.*regularmente|regularmente.*backup/is); assert.match(t, /Ativar sincronização/);
    ["sec-ajuda", "sec-sobre", "contaVisitante"].forEach((id) => assert.doesNotMatch(a.w.document.getElementById(id).textContent, /eles são sincronizados|seus dados são sincronizados|guardar seus dados na nuvem/));
  } finally { a.fechar(); }
});
test("Frete: nenhuma cidade ou coordenada fixa", () => { const f = ler("frete.js").replace(/ORIGEM_ANTIGA = "[^"]+"/, ""); assert.doesNotMatch(f, /ORIGEM_PADRAO|-43\.66|-22\.4/); });
// Exigir index.html idêntico era erro deste teste: o de www/ tem uma linha a mais, sem a qual o APK perde o GPS nativo e o backup (android-pacote.teste.js)
test("raiz e www iguais, fora a linha do capacitor.js e a CSP no index.html", () => { fs.readdirSync(RAIZ).filter((f) => /\.(js|html|css)$/.test(f)).forEach((f) => { const config = '<script src="config.js"></script>\n', esperado = f === "index.html" ? ler(f).replace(config, config + '  <script src="capacitor.js"></script>\n') : ler(f); const semCsp = (h) => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "<csp>"); assert.equal(semCsp(ler("www/" + f)) === semCsp(esperado), true, f); }); });
