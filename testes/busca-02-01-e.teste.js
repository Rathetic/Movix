/* Busca de 02/01/2027, 12h30: quem pagava e voltava antes da confirmação do Asaas ficava vendo o plano Free até sair e voltar de novo; e quem tocava em "Testar o PRO" perdia o caminho
   para Planos quando a página abria de novo (Google ou link do e-mail). App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const FREE = { plano: "free", origem: "free", valido_ate: null, ciclo: null, cancelar_no_fim: false, sem_anuncios: false, max_veiculos: 1, teste_disponivel: false };
const PRO = (extra = {}) => ({ ...FREE, plano: "premium", origem: "assinatura", ciclo: "mensal", sem_anuncios: true, max_veiculos: null, valido_ate: new Date(Date.now() + 9e8).toISOString(), ...extra });
const abertos = []; test.after(() => abertos.forEach((a) => a.fechar()));
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8"), $ = (a, id) => a.w.document.getElementById(id);

// As esperas de 4 a 30 s das conferências viram poucos milissegundos; checkout: o que ficou anotado nesta aba
async function abrir({ plano = FREE, conta = true, checkout, seed = {}, lobby = false } = {}) {
  const a = await criarApp({ sessao: conta ? new SupabaseFake().usuario("u1") : null, seed: { ...SEED_BASE(), ...seed } }); abertos.push(a);
  a.plano = plano; a.consultas = 0; a.escondida = false; a.abertas = [];
  Object.defineProperty(a.w.document, "visibilityState", { get: () => (a.escondida ? "hidden" : "visible"), configurable: true });
  a.w.open = (u) => { a.abertas.push(u); return { opener: 1 }; };
  const st = a.w.setTimeout; a.w.setTimeout = (f, ms, ...r) => st(f, [4, 6, 10, 15, 20, 30].includes(ms / 1000) ? 15 : ms, ...r);
  a.w.fetch = async (url) => { const f = String(url).split("/").pop(); if (f === "meu_plano") a.consultas++;
    const r = { meu_plano: [a.plano], "assinar-premium": { resultado: "checkout", url: "https://www.asaas.com/i/teste" } }[f]; return { ok: Boolean(r), status: r ? 200 : 404, json: async () => r || {} }; };
  if (checkout) a.w.sessionStorage.setItem("movix:checkout", JSON.stringify(checkout));
  a.ev("MOVIX_CONFIG.vendas = true"); a.ev(ler("planos.js")); if (lobby) a.ev(ler("lobby.js")); await espera(40);
  return a;
}
const avisoNaTela = (a) => [...a.w.document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ");

test("pagamento confirmado depois que a pessoa já voltou: o PRO aparece sozinho, com aviso, e as conferências param", async () => {
  const a = await abrir(); $(a, "btnAssinarMensal").click(); await espera(60);
  assert.deepEqual(a.abertas, ["https://www.asaas.com/i/teste"]); assert.match($(a, "mensagemAssinatura").textContent, /Pagamento aberto/);
  assert.match($(a, "planoAtual").textContent, /Free/); a.plano = PRO(); await espera(150);
  assert.match($(a, "planoAtual").textContent, /PRO mensal/); assert.match(avisoNaTela(a), /Pagamento confirmado! O PRO está liberado/); assert.equal($(a, "mensagemAssinatura").textContent, "");
  const n = a.consultas; await espera(120); assert.equal(a.consultas, n); assert.equal(a.w.sessionStorage.getItem("movix:checkout"), null);
});
test("com a página escondida não consulta; ao voltar, confere de novo; sem pagamento, desiste depois de um tempo", async () => {
  const a = await abrir(); $(a, "btnAssinarMensal").click(); await espera(10); a.escondida = true; await espera(60);
  const n = a.consultas; await espera(100); assert.equal(a.consultas, n);
  a.escondida = false; a.w.document.dispatchEvent(new a.w.Event("visibilitychange")); await espera(1500);
  const fim = a.consultas; assert.ok(fim > n + 5 && fim <= n + 40, String(fim - n)); await espera(150); assert.equal(a.consultas, fim);
});
test("do mensal para o anual: só avisa quando o anual é confirmado", async () => {
  const mensal = PRO(), a = await abrir({ plano: mensal }); $(a, "btnAssinarAnual").click(); await espera(100);
  assert.doesNotMatch(avisoNaTela(a), /Pagamento confirmado/); a.plano = PRO({ ciclo: "anual", valido_ate: new Date(Date.now() + 3e10).toISOString() }); await espera(150);
  assert.match(avisoNaTela(a), /Pagamento confirmado/); assert.match($(a, "planoAtual").textContent, /PRO anual/);
});
test("fatura aberta no lugar do Movix: a página recarregada continua esperando; anotação de outra conta ou antiga não vale", async () => {
  const antes = "free||", a = await abrir({ checkout: { uid: "u1", em: Date.now() - 60000, antes } }); a.plano = PRO(); await espera(120); assert.match(avisoNaTela(a), /Pagamento confirmado/);
  for (const checkout of [{ uid: "u2", em: Date.now(), antes }, { uid: "u1", em: Date.now() - 3 * 3600000, antes }]) { const b = await abrir({ checkout }), n = b.consultas; await espera(100); assert.equal(b.consultas, n); }
});
test("\"Testar o PRO\" continua valendo quando a página abre de novo, por um dia, e some depois de usado ou com outra escolha", async () => {
  const v = await abrir({ conta: false, lobby: true }); $(v, "lobbyQueroPro").click(); const guardado = v.ls("movix:ir-planos"); assert.ok(Number(guardado) > 0);
  $(v, "lobbyCriar").click(); assert.equal(v.ls("movix:ir-planos"), null); v.w.document.querySelector("#planoVisitante a").click(); assert.ok(v.ls("movix:ir-planos"), "foi da tela Planos para o login");
  const e = await abrir({ conta: false, lobby: true, seed: { "movix:ir-planos": guardado } }), s = JSON.stringify(new SupabaseFake().usuario("u1"));      // voltou do Google ou do e-mail
  e.ev("sessao = " + s + "; avisarMudancaDeSessao()"); await espera(30); assert.equal(e.w.location.hash, "#/planos"); assert.equal(e.ls("movix:ir-planos"), null);
  const r = await abrir({ lobby: true, seed: { "movix:ir-planos": guardado } }); assert.equal(r.w.location.hash, "#/planos", "a sessão chegou antes do lobby.js"); assert.equal(r.ls("movix:ir-planos"), null);
  const velho = await abrir({ conta: false, lobby: true, seed: { "movix:ir-planos": String(Date.now() - 25 * 3600000) } }); assert.equal(velho.ev("irParaPlanos"), false);
});
