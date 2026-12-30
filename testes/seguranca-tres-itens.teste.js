"use strict";
/* Chave de rotas no servidor e teste contra robôs (29/12). Os dois nascem desligados no config.js. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const resp = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
async function app(config, rota) {
  const servidor = new SupabaseFake(), pedidos = [], original = servidor.fetch.bind(servidor);
  servidor.fetch = async (url, o) => { const r = rota(String(url), o); if (!r) return original(url, o); pedidos.push([String(url), o]); return r; };
  const a = await criarApp({ carregarSync: false, backup: null, servidor, sessao: null, seed: SEED_BASE() });
  a.ev("Object.assign(MOVIX_CONFIG, " + JSON.stringify(config) + ")");
  a.pedidos = pedidos; a.$ = (id) => a.w.document.getElementById(id); return a;
}
const ligarFrete = async (a) => { if (!a.w.document.querySelector("#sec-frete")) return; a.ev(fs.readFileSync(path.join(RAIZ, "frete.js"), "utf8")); await espera(30); };
const rotas = (url, o) => {
  if (!/functions\/v1\/rotas|heigit/.test(url)) return null;
  const c = o && o.body ? JSON.parse(o.body) : {};
  return c.op === "rota" ? resp(200, { features: [{ properties: { summary: { distance: 12340 } } }] }) : resp(200, { features: [{ geometry: { coordinates: [-46.6, -23.5] }, properties: { label: "Praça" } }] });
};

test("rotas pelo servidor: a calculadora funciona sem chave no site e nada vai direto ao serviço de rotas", async () => {
  const a = await app({ supabaseUrl: "https://teste.supabase.co", rotasServidor: true, orsApiKey: "" }, rotas); await ligarFrete(a);
  a.$("freteOrigem").value = "Rua A"; a.$("freteDestino").value = "Rua B"; a.$("freteCalcular").click(); await espera(150);
  assert.match(a.$("resultadoFrete").textContent, /12,3/);
  assert.deepEqual(a.pedidos.map(([u]) => u), Array(3).fill("https://teste.supabase.co/functions/v1/rotas"));
  assert.deepEqual(a.pedidos.map(([, o]) => JSON.parse(o.body)), [{ op: "search", texto: "Rua A" }, { op: "search", texto: "Rua B", perto: { lon: -46.6, lat: -23.5 } }, { op: "rota", de: { lon: -46.6, lat: -23.5 }, para: { lon: -46.6, lat: -23.5 } }]);
  a.fechar();
});
test("rotas pelo servidor: muitas buscas ou serviço fora levam à distância manual com aviso claro", async () => {
  for (const [status, texto] of [[429, /Espere um minuto/], [503, /indisponível/]]) {
    const a = await app({ supabaseUrl: "https://teste.supabase.co", rotasServidor: true, orsApiKey: "" }, (u) => (/rotas/.test(u) ? resp(status, { erro: "x" }) : null)); await ligarFrete(a);
    a.$("freteOrigem").value = "Rua A"; a.$("freteDestino").value = "Rua B"; a.$("freteCalcular").click(); await espera(100);
    assert.match(a.$("mensagemFrete").textContent, texto); assert.equal(a.$("freteBlocoManual").hidden, false); a.fechar();
  }
});

const login = (url) => (/auth\/v1\/(token|recover)/.test(url) ? resp(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" }) : null);
const entrar = async (a) => { a.$("authEmail").value = "a@b.com"; a.$("authSenha").value = "senha1234"; a.$("formAuth").dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await espera(60); };
test("captcha desligado: nada de fora é carregado e o pedido segue como antes", async () => {
  const a = await app({ captchaChaveSite: "" }, login); await entrar(a);
  assert.deepEqual(JSON.parse(a.pedidos[0][1].body), { email: "a@b.com", password: "senha1234" }); assert.equal(a.w.document.querySelector("script[src*=cloudflare]"), null); a.fechar();
});
test("captcha ligado: cada pedido leva uma resposta nova; se o teste falhar, o servidor decide", async () => {
  const a = await app({ captchaChaveSite: "chave" }, login);
  a.ev("window.n = 0; window.falhar = false; window.turnstile = { render(el, o) { setTimeout(() => falhar ? o['error-callback']() : o.callback('t' + (++n)), 0); return 'id'; }, remove() { window.tirou = true; } }");
  await entrar(a); a.ev("aoEsqueciSenha()"); await espera(60);
  assert.deepEqual(a.pedidos.map(([, o]) => JSON.parse(o.body).gotrue_meta_security.captcha_token), ["t1", "t2"]); assert.equal(a.w.document.querySelector(".captcha"), null); assert.equal(a.w.tirou, true);
  a.ev("falhar = true"); await entrar(a); assert.equal(a.pedidos.length, 3); assert.deepEqual(JSON.parse(a.pedidos[2][1].body), { email: "a@b.com", password: "senha1234" }); assert.equal(a.$("btnAuth").disabled, false);
  a.fechar();
});
test("captcha: ligar no config exige liberar a Cloudflare na CSP e citar na Política", () => {
  const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8"), c = new Function(ler("config.js") + "; return MOVIX_CONFIG;")();
  if (!c.captchaChaveSite) return;
  assert.match(ler("index.html"), /script-src[^;]*challenges\.cloudflare\.com[^>]*frame-src[^;"]*challenges\.cloudflare\.com/);
  assert.doesNotMatch(ler("www/index.html"), /(script|frame|default)-src/, "a CSP do app não limita scripts; se passar a limitar, libere a Cloudflare nela também");
  assert.match(ler("privacidade.html"), /Turnstile/);
});
