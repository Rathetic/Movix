/* Anúncios do site: só para o Free confirmado pelo servidor e só em Ajuda e Sobre. PRO, Vitalício e teste nunca veem.
   Usa o planos.js real com o servidor simulado. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), abertos = [];
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8"), PLANOS = ler("planos.js"), CONFIG = new Function(ler("config.js") + "; return MOVIX_CONFIG;")();
const FREE = { plano: "free", origem: "free", valido_ate: null, ciclo: null, cancelar_no_fim: false, sem_anuncios: false, max_veiculos: 1, teste_disponivel: true };
const pago = (origem, extra = {}) => ({ ...FREE, plano: "premium", origem, sem_anuncios: true, max_veiculos: null, teste_disponivel: false, valido_ate: new Date(Date.now() + 9e8).toISOString(), ...extra });
const PAGOS = { "PRO mensal": pago("assinatura", { ciclo: "mensal" }), "PRO anual": pago("assinatura", { ciclo: "anual" }), "tolerância de pagamento": pago("tolerancia", { ciclo: "mensal" }), "Vitalício": pago("vitalicio", { valido_ate: null }), "teste de 7 dias": pago("teste") };
const PARCEIRO = { anunciante: "Oficina Exemplo", titulo: "Revisão para motos", texto: "Agende a sua revisão.", botao: "Ver horários", imagem: "img/tela-garagem.webp", link: "https://exemplo.invalid/moto", telas: ["ajuda", "sobre"], inicio: "2020-01-01", fim: "2099-12-31" };
test.after(() => abertos.forEach((a) => a.fechar()));

async function abrir({ plano = FREE, conta = true, fonte = "proprio", proprios = [PARCEIRO], vendas = true, nativo = false, seed = {}, google = false, largura = 1024 } = {}) {
  const a = await criarApp({ sessao: conta ? new SupabaseFake().usuario("u1") : null, seed: { ...SEED_BASE(), ...seed } });
  abertos.push(a); a.plano = plano; a.consultas = 0; a.enderecos = [];
  a.w.fetch = async (url) => { a.enderecos.push(String(url)); if (!a.plano) throw new Error("rede"); const f = String(url).split("/").pop(), meu = f === "meu_plano"; if (meu) a.consultas++; return { ok: meu, status: meu ? 200 : 404, json: async () => (meu ? [a.plano] : {}) }; };
  a.w.innerWidth = largura; a.w.innerHeight = 768;
  a.w.__anuncios = { ...CONFIG.anuncios, fonte, proprios, ...(google ? { adsenseCliente: "ca-pub-1234567890123456", adsenseBlocos: { ajuda: "1234567890", sobre: "1234567891" } } : {}) };
  a.ev("MOVIX_CONFIG.vendas = " + vendas + "; MOVIX_CONFIG.anuncios = window.__anuncios");
  if (nativo) a.w.Capacitor = { isNativePlatform: () => true, Plugins: {} };
  a.ev(PLANOS); await espera(40);
  a.ir = async (tela) => { a.w.document.documentElement.classList.remove("lobby-ativo", "tela-auth"); a.w.document.documentElement.dataset.rota = tela; await espera(90); };
  a.banners = () => [...a.w.document.querySelectorAll(".anuncio-proprio, ins.adsbygoogle")];
  a.visiveis = () => [...a.w.document.querySelectorAll("[data-anuncio]")].filter((s) => !s.hidden).map((s) => s.dataset.anuncio);
  return a;
}
const TELAS = [...new Set([...ler("index.html").matchAll(/data-pagina="([a-z-]+)"/g)].map((m) => m[1]))];
async function nadaEmNenhumaTela(a, nome) { for (const t of TELAS) { await a.ir(t); assert.equal(a.banners().length, 0, nome + " em " + t); assert.deepEqual(a.visiveis(), [], nome + " em " + t); } }

for (const [nome, plano] of Object.entries(PAGOS)) test(nome + ": nenhum anúncio em nenhuma tela, nem próprio nem do Google", async () => {
  for (const op of [{}, { fonte: "google", google: true }]) {
    const a = await abrir({ plano, ...op }); assert.equal(a.w.MovixPlanos.atual().plano, "premium"); assert.equal(a.w.MovixPlanos.anuncios().mostrar, false);
    await nadaEmNenhumaTela(a, nome); assert.equal(a.w.document.querySelectorAll('script[src*="googlesyndication"]').length, 0); a.fechar();
  }
});
test("as duas travas valem sozinhas: plano pago sem a marca e a marca sem plano pago", async () => {
  for (const plano of [{ ...PAGOS["PRO mensal"], sem_anuncios: false }, { ...FREE, sem_anuncios: true }]) { const a = await abrir({ plano }); await a.ir("ajuda"); assert.equal(a.banners().length, 0); a.fechar(); }
});
test("sem plano confirmado pelo servidor não há anúncio: sem conta, sem internet, cópia local e resposta inválida", async () => {
  for (const [nome, op] of [["sem conta", { conta: false }], ["sem internet", { plano: null }], ["resposta inválida", { plano: { plano: "free", origem: "outra" } }]]) { const a = await abrir(op); for (const t of ["ajuda", "sobre"]) { await a.ir(t); assert.equal(a.banners().length, 0, nome); } a.fechar(); }
  const a = await abrir(), copia = Object.fromEntries(Object.keys(a.w.localStorage).filter((k) => /plano/i.test(k)).map((k) => [k, JSON.parse(a.ls(k))])); a.fechar();
  assert.ok(Object.keys(copia).length, "a cópia local do plano existe");
  const b = await abrir({ plano: null, seed: copia }); assert.equal(b.w.MovixPlanos.atual().fonte, "cache"); await b.ir("ajuda"); assert.equal(b.banners().length, 0, "cópia local"); b.fechar();
});
test("Free confirmado: um banner em Ajuda, um em Sobre e nenhum nas outras telas", async () => {
  const a = await abrir();
  for (const t of TELAS) { await a.ir(t); const certo = t === "ajuda" || t === "sobre"; assert.equal(a.banners().length, certo ? 1 : 0, t); assert.deepEqual(a.visiveis(), certo ? [t] : [], t); }
  await a.ir("ajuda"); a.w.document.documentElement.classList.add("lobby-ativo"); await espera(90); assert.equal(a.banners().length, 0, "página inicial por cima");
});
test("o banner diz Publicidade e o anunciante; o link de parceiro abre fora e não informa a origem", async () => {
  const a = await abrir({ proprios: [{ ...PARCEIRO, titulo: "<img src=x onerror=alert(1)>" }] }); await a.ir("sobre");
  const b = a.banners()[0], link = b.querySelector("a");
  assert.equal(b.querySelector(".anuncio-rotulo").textContent, "Publicidade • Oficina Exemplo"); assert.equal(b.querySelectorAll("img").length, 1, "texto nunca vira código");
  assert.equal(link.target, "_blank"); assert.equal(link.rel, "sponsored noopener noreferrer"); assert.equal(link.getAttribute("href"), "https://exemplo.invalid/moto");
  assert.equal(a.enderecos.some((u) => /exemplo\.invalid/.test(u)), false);
});
test("virou PRO com o banner aberto: ele some", async () => {
  const a = await abrir(); await a.ir("ajuda"); assert.equal(a.banners().length, 1);
  a.plano = PAGOS["PRO mensal"]; await a.w.MovixPlanos.atualizar(); await espera(20); assert.equal(a.banners().length, 0); assert.deepEqual(a.visiveis(), []);
});
test("plano confirmado há mais de 1 minuto: pergunta de novo ao servidor antes de mostrar", async () => {
  for (const [plano, quantos] of [[PAGOS["PRO anual"], 0], [null, 0], [FREE, 1]]) {
    const a = await abrir(), antes = a.consultas, real = a.w.Date.now, vistos = []; a.plano = plano;
    a.w.Date.now = () => real() + 120000;
    const obs = new a.w.MutationObserver(() => vistos.push(a.banners().length)); obs.observe(a.w.document.getElementById("sec-sobre"), { childList: true, subtree: true });
    await a.ir("sobre"); await espera(90); obs.disconnect();
    assert.equal(a.banners().length, quantos); if (plano) assert.equal(a.consultas, antes + 1); if (!quantos) assert.ok(vistos.every((n) => n === 0), "não pode piscar");
    a.fechar();
  }
});
test("desligado, fora das datas ou com campo errado: nenhum banner", async () => {
  const ruim = (x) => ({ proprios: [{ ...PARCEIRO, ...x }] });
  const casos = [{ fonte: "" }, { fonte: "outra" }, { proprios: [] }, { proprios: null }, ruim({ fim: "2020-01-02" }), ruim({ inicio: "2099-01-01" }), ruim({ fim: "2026-02-31" }), ruim({ fim: undefined }), ruim({ imagem: "https://outro.invalid/a.png" }), ruim({ imagem: "//outro.invalid/a.png" }), ruim({ imagem: "img/../config.js" }),
    ruim({ link: "javascript:alert(1)" }), ruim({ link: "http://exemplo.invalid" }), ruim({ link: "https://a:b@exemplo.invalid" }), ruim({ link: "#/financeiro" }), ruim({ telas: ["ajuda", "inicio"] }), ruim({ telas: [] }), ruim({ anunciante: "" }), ruim({ titulo: "x".repeat(61) }), { nativo: true }, { largura: 300 }];
  for (const op of casos) { const a = await abrir(op); await a.ir("ajuda"); assert.equal(a.banners().length, 0, JSON.stringify(op)); a.fechar(); }
});
test("uma fonte por vez: Google só com fonte google, e nunca junto com o banner próprio", async () => {
  for (const [fonte, proprio, ins] of [["", 0, 0], ["proprio", 1, 0], ["google", 0, 1]]) {
    const a = await abrir({ fonte, google: true }); await a.ir("ajuda");
    assert.deepEqual([a.w.document.querySelectorAll(".anuncio-proprio").length, a.w.document.querySelectorAll("ins.adsbygoogle").length], [proprio, ins], fonte);
    assert.equal(a.w.document.querySelectorAll('script[src*="googlesyndication"]').length, ins, fonte); a.fechar();
  }
});
test("banner do PRO: a campanha do config.js é válida e some quando a venda está fechada", async () => {
  for (const vendas of [true, false]) { const a = await abrir({ proprios: CONFIG.anuncios.proprios, vendas }); await a.ir("ajuda"); assert.equal(a.banners().length, vendas ? 1 : 0); if (vendas) { const l = a.banners()[0].querySelector("a"); assert.equal(l.getAttribute("href"), "#/planos"); assert.equal(l.target, ""); } a.fechar(); }
});
test("imagens dos banners existem no site e no www e têm até 30 KB", () => {
  for (const c of CONFIG.anuncios.proprios) for (const p of ["", "www/"]) assert.ok(fs.statSync(path.join(RAIZ, p + c.imagem)).size <= 30 * 1024, p + c.imagem);
  for (const f of ["config.js", "planos.js", "style.css"]) assert.equal(ler(f), ler("www/" + f), f);
});
