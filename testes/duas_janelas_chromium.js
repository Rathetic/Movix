/* Duas janelas do mesmo navegador (turno e sessão) e links de e-mail vencidos, no Chromium real com a nuvem simulada (nenhum acesso à rede).
   Uso: node testes/duas_janelas_chromium.js */
"use strict";
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), { SupabaseFake } = require("./_supabase_fake");
const RAIZ = path.join(__dirname, ".."), TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png" };
let certos = 0, falhas = 0; const igual = (nome, tem, quer) => { const ok = JSON.stringify(tem) === JSON.stringify(quer); ok ? certos++ : falhas++; console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : " " + JSON.stringify(tem))); };
const UID = "11111111-1111-4111-8111-111111111111", USUARIO = { id: UID, email: "ana@exemplo.com", user_metadata: { nome: "Ana" } }, agora = () => Math.floor(Date.now() / 1000);
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "Content-Type": TIPOS[path.extname(f)] || "text/plain" }); r.end(e ? "" : d); }); });
  await new Promise((r) => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}/`, b = await chromium.launch();
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, apikey, content-type, prefer, range", "access-control-allow-methods": "*" };
  const cenario = async (semente, fn) => {
    const s = new SupabaseFake(), log = { renovou: [], recusas: 0, erros: [], usuario: 200 }, c = await b.newContext({ locale: "pt-BR", serviceWorkers: "block", geolocation: { latitude: -23.5, longitude: -46.6, accuracy: 5 }, permissions: ["geolocation"] });
    let valido = "r0";                                              // só o último token de renovação vale, como no servidor depois de alguns segundos
    await c.route((u) => !u.href.startsWith(base), async (r) => {
      const q = r.request(), u = new URL(q.url()), json = (st, o) => r.fulfill({ status: st, headers: cors, json: o });
      if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      if (u.pathname.endsWith("/auth/v1/token")) {
        const t = q.postDataJSON().refresh_token; log.renovou.push(t);
        if (t !== valido) { log.recusas++; return json(400, { error_code: "refresh_token_already_used", msg: "Invalid Refresh Token: Already Used" }); }
        valido = "r" + log.renovou.length; s.tokens["a" + valido] = UID;
        return json(200, { access_token: "a" + valido, refresh_token: valido, expires_in: 3600, user: USUARIO });
      }
      if (u.pathname.endsWith("/auth/v1/user")) return json(log.usuario, log.usuario === 200 ? USUARIO : { error_code: "bad_jwt", msg: "token is expired" });
      if (u.pathname.includes("/auth/v1/")) return json(200, {});
      const x = await s.fetch(q.url(), { method: q.method(), headers: q.headers(), body: q.postData() || undefined }).catch(() => null);
      return x ? r.fulfill({ status: x.status, headers: { ...cors, "content-type": "application/json" }, body: x.status === 204 ? "" : JSON.stringify(await x.json().catch(() => null)) }) : r.abort();
    });
    s.tokens.a0 = UID;
    const ini = await c.newPage(); await ini.goto(base + "robots.txt"); await ini.evaluate((d) => Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, v)), { "movix:idade": '{"maior18":true}', ...semente }); await ini.close();
    const abrir = async (fim = "") => { const p = await c.newPage(); p.on("pageerror", (e) => log.erros.push(e.message)); p.on("dialog", (d) => d.accept()); await p.goto(base + fim); await p.waitForFunction(() => typeof aplicarTela === "function" && typeof renderizarSync === "function" && document.documentElement.classList.contains("nav-pronta")); await p.waitForTimeout(500); return p; };
    try { await fn({ c, abrir, log }); igual("  sem erros na página", log.erros, []); } catch (e) { igual("  cenário interrompido: " + String(e).slice(0, 160), 1, 0); } finally { await c.close(); }
  };
  const sessaoSalva = (s = {}) => ({ "movix:sessao": JSON.stringify({ access_token: "a0", refresh_token: "r0", expires_at: agora() + 3600, user: { id: UID, email: "ana@exemplo.com", nome: "Ana" }, ...s }) });
  const turno = (p) => p.evaluate(() => [Boolean(turnoAtual), Boolean(turnoAtual) && emPausa(), Boolean(turnoEncerrado), gpsWatchId !== null]);
  const conta = (p) => p.evaluate(() => [Boolean(sessao), sessao && sessao.refresh_token, document.documentElement.classList.contains("lobby-ativo")]);

  await cenario({ "movix:modo-local": "1" }, async ({ abrir }) => {
    const a = await abrir("#/jornada"), z = await abrir("#/jornada");
    await a.bringToFront(); await a.click("#btnTurnoPrincipal"); await z.waitForTimeout(400);
    igual("turno iniciado numa janela aparece na outra", (await turno(z)).slice(0, 3), [true, false, false]);
    igual("é o mesmo turno", await z.evaluate(() => turnoAtual && turnoAtual.inicio), await a.evaluate(() => turnoAtual.inicio));
    await z.evaluate(() => { const g = turnoAtual && turnoAtual.gps; if (g) g.m = 1500; salvarGps(true); }); await a.waitForTimeout(300); igual("os km contados na outra janela chegam aqui", await a.evaluate(() => turnoAtual.gps.m), 1500);
    await z.click("#btnTurnoPausa"); await a.waitForTimeout(400); igual("pausar numa pausa a outra e para o GPS dela", await turno(a), [true, true, false, false]);
    await a.click("#btnTurnoPausa"); await z.waitForTimeout(400); igual("retomar também", (await turno(z)).slice(0, 2), [true, false]);
    await a.click("#btnTurnoPrincipal"); await z.waitForTimeout(400); igual("encerrar numa encerra na outra", await turno(z), [false, false, true, false]);
    await z.evaluate(() => { if (turnoAtual) salvarGps(true); }); igual("o turno encerrado não volta", await a.evaluate(() => localStorage.getItem("motograna:turnoAtual")), null);
    await a.fill("#ganhosResumo", "50"); await a.evaluate(() => registrarTurnoEncerrado(false)); await z.waitForTimeout(500);
    igual("registrado uma vez só, e nada pendente na outra", await z.evaluate(() => [extras.turnos.length, turnoEncerrado, document.getElementById("btnResumoTurno").hidden]), [1, null, true]);
  });
  await cenario(sessaoSalva(), async ({ abrir, log }) => {
    const a = await abrir(), z = await abrir();
    await a.evaluate(() => renovarSessao()); await a.evaluate(() => renovarSessao()); await z.waitForTimeout(300);
    igual("a outra janela recebe a sessão renovada", await conta(z), [true, "r2", false]);
    await z.evaluate(() => renovarSessao()); await a.waitForTimeout(400);
    igual("renovar na segunda janela não derruba a conta", [await conta(z), await conta(a), log.recusas], [[true, "r3", false], [true, "r3", false], 0]);
    await a.evaluate(() => { location.hash = "#/conta"; }); await a.click("#btnSair"); await z.waitForTimeout(500);
    igual("sair numa janela sai da outra", await conta(z), [false, null, true]);
    await a.evaluate((x) => guardarSessao({ access_token: "ar3", refresh_token: "r3", expires_in: 3600 }, x), USUARIO); await z.waitForTimeout(500);
    igual("entrar numa janela entra na outra", await conta(z), [true, "r3", false]);
  });
  const VENCIDO = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
  const vendo = (p, t) => p.evaluate((x) => [...document.querySelectorAll("p, div")].some((e) => !e.children.length && e.textContent.includes(x) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" && Number(getComputedStyle(e).opacity) > 0), t);
  for (const [nome, sem] of [["sem conta", { "movix:modo-local": "1" }], ["conectado", sessaoSalva()], ["visitante", {}]]) await cenario(sem, async ({ abrir }) => { const p = await abrir(VENCIDO); igual("link vencido, " + nome + ": a pessoa vê o motivo", await vendo(p, "Link inválido ou expirado"), true); });
  await cenario({}, async ({ abrir, log }) => {
    const p = await abrir("#access_token=a0&refresh_token=r0&expires_in=3600&type=recovery"); igual("link de nova senha abre o formulário", await p.isVisible("#formNovaSenha"), true);
    log.usuario = 403; await p.fill("#novaSenha", "senha-nova-1"); await p.fill("#novaSenhaConfirmar", "senha-nova-1"); await p.click("#formNovaSenha button[type=submit]"); await p.waitForTimeout(400);
    igual("link que venceu com a tela aberta: explica e deixa pedir outro", [await vendo(p, "expirado"), await p.isVisible("#btnEsqueci")], [true, true]);
  });
  await b.close(); srv.close(); console.log(`\n${certos} certos, ${falhas} falhas`); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
