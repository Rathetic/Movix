/* Entrar com o Google no Chromium, com Supabase e Google simulados (nenhum acesso à rede). Uso: node testes/google_chromium.js [pasta das fotos] */
"use strict";
const { chromium, devices } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const RAIZ = path.join(__dirname, ".."), FOTOS = process.argv[2], TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let certos = 0, falhas = 0; const igual = (nome, tem, quer) => { const ok = JSON.stringify(tem) === JSON.stringify(quer); ok ? certos++ : falhas++; console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : " " + JSON.stringify(tem))); };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(0); await new Promise((r) => srv.on("listening", r));
  const base = `http://localhost:${srv.address().port}/`, b = await chromium.launch();
  const abrir = async ({ google = true, resposta = "code=abc123", idade = false, local = false, tokenErro = 0, nativo = false } = {}) => {
    const c = await b.newContext({ ...devices["Pixel 5"], locale: "pt-BR", serviceWorkers: "block" }), p = await c.newPage(), log = { settings: 0, token: [], authorize: null, erros: [] };
    p.on("pageerror", (e) => log.erros.push(e.message));
    await c.route((u) => !u.href.startsWith(base), async (r) => {
      const q = r.request(), u = new URL(q.url()), json = (s, o) => r.fulfill({ status: s, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: JSON.stringify(o) });
      if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
      if (u.pathname.endsWith("/auth/v1/settings")) { log.settings++; return json(200, { external: { google, email: true } }); }
      if (u.pathname.endsWith("/auth/v1/authorize")) { log.authorize = Object.fromEntries(u.searchParams); return r.fulfill({ status: 302, headers: { location: u.searchParams.get("redirect_to") + "?" + resposta } }); }
      if (u.pathname.endsWith("/auth/v1/token")) { log.token.push([u.search, q.postDataJSON()]); if (tokenErro) return json(tokenErro, { error_code: "bad_code_verifier" });
        return json(200, { access_token: "t", refresh_token: "r", expires_in: 3600, user: { id: "11111111-1111-4111-8111-111111111111", email: "ana@exemplo.com", app_metadata: { providers: ["google"] }, user_metadata: { full_name: "Ana Souza", avatar_url: "https://x/y" } } }); }
      return json(404, {});
    });
    await p.addInitScript(([i, l, n]) => { if (i) localStorage.setItem("movix:idade", '{"maior18":true}'); if (l) localStorage.setItem("movix:modo-local", "1"); if (n) window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "android", Plugins: {}, registerPlugin: () => new Proxy({}, { get: () => async () => ({}) }) }; }, [idade, local, nativo]);
    await p.goto(base); await p.waitForFunction(() => typeof aplicarTela === "function"); await p.waitForTimeout(400); return { c, p, log };
  };
  const sessao = (p) => p.evaluate(() => { const s = JSON.parse(localStorage.getItem("movix:sessao")); return s && [s.user.nome, s.user.email, s.user.google]; });
  const texto = (p, id) => p.evaluate((i) => document.getElementById(i).textContent, id), resto = (p) => p.evaluate(() => [location.search, localStorage.getItem("movix:google"), /access_token|code=/.test(location.href)]);

  let { c, p, log } = await abrir(); igual("a página inicial não consulta o servidor", log.settings, 0);
  await p.click("#lobbyEntrar"); await p.waitForSelector("#btnGoogle", { state: "visible" }); if (FOTOS) await p.screenshot({ path: path.join(FOTOS, "google-entrar.png"), fullPage: true });
  await p.click("#btnGoogle"); igual("sem confirmar a idade não sai do Movix", [await texto(p, "mensagemGoogle"), log.authorize], ["Confirme que você tem 18 anos ou mais.", null]);
  await p.check("#googleMaior18"); await p.click("#btnGoogle"); await p.waitForFunction(() => !!localStorage.getItem("movix:sessao")); await p.waitForTimeout(500);
  igual("entra com nome e e-mail da conta Google", await sessao(p), ["Ana Souza", "ana@exemplo.com", true]); igual("cai no Início", await p.evaluate(() => [document.documentElement.classList.contains("lobby-ativo"), location.hash]), [false, "#/inicio"]);
  const [q, corpo] = log.token[0]; igual("troca o código com a prova certa (PKCE)", [q, corpo.auth_code, crypto.createHash("sha256").update(corpo.code_verifier).digest("base64url") === log.authorize.code_challenge, log.authorize.provider, log.authorize.redirect_to], ["?grant_type=pkce", "abc123", true, "google", base]);
  igual("nada da volta fica no endereço nem no aparelho", await resto(p), ["", null, false]); igual("a idade ficou confirmada", await p.evaluate(() => maioridadeDeclarada()), true); igual("sem erros na página", log.erros, []);
  await p.reload(); await p.waitForTimeout(600); igual("continua conectado depois de recarregar", await sessao(p), ["Ana Souza", "ana@exemplo.com", true]); await c.close();

  ({ c, p, log } = await abrir({ resposta: "error=access_denied&error_description=x", idade: true })); await p.click("#lobbyEntrar"); await p.waitForSelector("#btnGoogle", { state: "visible" }); igual("quem já confirmou a idade não confirma de novo", await p.isVisible("#rotuloGoogleIdade"), false);
  await p.click("#btnGoogle"); await p.waitForFunction(() => document.getElementById("mensagemGoogle")?.textContent); await p.waitForSelector("#formAuth", { state: "visible", timeout: 6000 }).catch(() => {}); igual("desistir no Google volta ao login com aviso", [await texto(p, "mensagemGoogle"), await p.isVisible("#formAuth"), await sessao(p), (await resto(p))[0]], ["O login com o Google não foi concluído.", true, null, ""]); await c.close();

  ({ c, p, log } = await abrir({ tokenErro: 400, idade: true, local: true })); await p.evaluate(() => { location.hash = "#/conta"; }); await p.waitForSelector("#btnGoogle", { state: "visible" }); await p.click("#btnGoogle"); await p.waitForFunction(() => document.getElementById("mensagemGoogle")?.textContent);
  igual("código recusado: avisa e segue no modo sem conta", [/Não foi possível entrar com o Google/.test(await texto(p, "mensagemGoogle")), await sessao(p), await p.isVisible("#formAuth"), (await resto(p))[1]], [true, null, true, null]); await c.close();

  ({ c, p, log } = await abrir({ idade: true })); await p.goto(base + "?code=roubado"); await p.waitForTimeout(700); igual("código que este navegador não pediu é ignorado", [log.token.length, await sessao(p)], [0, null]); await c.close();
  ({ c, p, log } = await abrir({ idade: true })); await p.click("#lobbyEntrar"); await p.waitForSelector("#btnGoogle", { state: "visible" });
  igual("dois toques com o Google demorando usam a mesma prova", await p.evaluate(async () => { const idas = []; irParaEndereco = (u) => idas.push(new URL(u).searchParams.get("code_challenge")); const b = document.getElementById("btnGoogle"); for (let i = 0; i < 2; i++) { b.disabled = false; b.click(); await new Promise((r) => setTimeout(r, 200)); } return [idas.length, idas[0] === idas[1]]; }), [2, true]); await c.close();
  ({ c, p, log } = await abrir()); const velha = (min) => p.evaluate((m) => localStorage.setItem("movix:google", JSON.stringify({ prova: "x".repeat(43), em: Date.now() - m * 60000 })), min), guardada = () => p.evaluate(() => localStorage.getItem("movix:google") !== null);
  await velha(11); await p.reload(); await p.waitForTimeout(500); igual("tentativa abandonada: a prova vencida some na próxima abertura", await guardada(), false);
  await velha(2); await p.reload(); await p.waitForTimeout(500); igual("tentativa recente continua valendo", await guardada(), true);
  await velha(11); await p.goto(base + "?code=tarde"); await p.waitForTimeout(700); igual("volta depois do prazo não entra e limpa tudo", [log.token.length, await sessao(p), ...(await resto(p))], [0, null, "", null, false]); await c.close();
  ({ c, p, log } = await abrir({ google: false })); await p.click("#lobbyEntrar"); await p.waitForTimeout(500); igual("provedor desligado no servidor: sem botão, e-mail e senha normais", [log.settings, await p.isVisible("#blocoGoogle"), await p.isVisible("#formAuth")], [1, false, true]); await c.close();
  ({ c, p, log } = await abrir({ idade: true })); await p.click("#lobbyQueroPro"); await p.waitForSelector("#btnGoogle", { state: "visible" }); await p.click("#btnGoogle"); await p.waitForFunction(() => location.hash === "#/planos", null, { timeout: 6000 }).catch(() => {});
  igual("quem tocou em Testar o PRO volta do Google na tela Planos", [await p.evaluate(() => location.hash), await p.isVisible("#sec-planos"), await p.evaluate(() => localStorage.getItem("movix:ir-planos")), log.erros], ["#/planos", true, null, []]); await c.close();
  ({ c, p, log } = await abrir({ nativo: true })); await p.evaluate(() => aplicarTela("auth")); await p.waitForTimeout(400); igual("no app Android o botão não aparece", [await p.isVisible("#blocoGoogle"), log.settings], [false, 0]); await c.close();
  await b.close(); srv.close(); console.log(`\n${certos} certos, ${falhas} falhas`); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
