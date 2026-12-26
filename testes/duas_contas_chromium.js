/* Duas contas no mesmo navegador, pelo formulário de verdade, com IndexedDB, Web Locks e recarga reais e a nuvem simulada (nenhum acesso
   à rede). Uso: node testes/duas_contas_chromium.js [pasta das fotos] */
"use strict";
const { chromium, devices } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), { SupabaseFake } = require("./_supabase_fake");
const RAIZ = path.join(__dirname, ".."), FOTOS = process.argv[2], TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".woff": "font/woff" };
let certos = 0, falhas = 0; const igual = (nome, tem, quer) => { const ok = JSON.stringify(tem) === JSON.stringify(quer); ok ? certos++ : falhas++; console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : " " + JSON.stringify(tem))); };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "Content-Type": TIPOS[path.extname(f)] || "text/plain" }); r.end(e ? "" : d); }); });
  await new Promise((r) => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}/`, b = await chromium.launch(), s = new SupabaseFake(), erros = [];
  const c = await b.newContext({ ...devices["Pixel 5"], locale: "pt-BR", serviceWorkers: "block" }), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, apikey, content-type, prefer, range", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  const contas = { "ana@exemplo.com": "11111111-1111-4111-8111-111111111111", "bia@exemplo.com": "22222222-2222-4222-8222-222222222222" };
  await c.route((u) => !u.href.startsWith(base), async (r) => {
    const q = r.request(), u = new URL(q.url());
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    if (u.pathname.endsWith("/auth/v1/token") && u.search.includes("password")) { const e = q.postDataJSON().email; return r.fulfill({ status: 200, headers: cors, json: s.usuario(contas[e], e) }); }
    const x = await s.fetch(q.url(), { method: q.method(), headers: q.headers(), body: q.postData() || undefined });
    const h = {}; try { x.headers.forEach((v, k) => { h[k] = v; }); } catch (e) { /* sem cabeçalhos */ }
    return r.fulfill({ status: x.status, headers: { ...h, ...cors, "content-type": "application/json" }, body: x.status === 204 ? "" : JSON.stringify(await x.json().catch(() => null)) });
  });
  const pagina = async () => { const p = await c.newPage(); p.on("pageerror", (e) => erros.push(e.message)); p.on("dialog", (d) => { p.perguntas = (p.perguntas || []).concat(d.message()); d.accept(); }); await p.goto(base); await pronto(p); return p; };
  const pronto = (p) => p.waitForFunction(() => typeof aplicarTela === "function" && typeof renderizarSync === "function" && typeof MovixRegistro !== "undefined" && MovixRegistro.pronto());
  const entrar = async (p, email) => {
    await p.click("#lobbyEntrar"); await p.fill("#authEmail", email); await p.fill("#authSenha", "senha-de-teste1"); await p.click("#btnAuth");
    await p.waitForFunction((e) => { try { return typeof sessao !== "undefined" && sessao && sessao.user.email === e && typeof podeSincronizar === "function" && podeSincronizar() && !sincronizando; } catch (x) { return false; } }, email, { timeout: 20000 }); await p.waitForTimeout(300);
  };
  const sair = async (p) => { await p.evaluate(() => { location.hash = "#/conta"; }); await p.click("#btnSair"); await p.waitForSelector("#lobbyEntrar", { state: "visible" }); };
  const lancar = async (p, n) => { await p.evaluate(async (d) => { movimentacoes.push({ id: d, descricao: d, tipo: "ganho", categoria: "Outros", valor: 10, data: dataParaTexto(new Date()) }); salvarDados(); atualizarTela(); await MovixRegistro.confirmado(); await sincronizar(); }, n); await p.waitForFunction(() => !sincronizando); };
  const tela = (p) => p.evaluate(() => [movimentacoes.map((m) => m.id).sort().join(), sessao ? sessao.user.email : null, document.documentElement.classList.contains("lobby-ativo")]);
  const nuvem = (e) => s.linhas("movimentacoes", contas[e]).filter((l) => !l.deleted_at).map((l) => l.id).sort().join();

  const p = await pagina(); await entrar(p, "ana@exemplo.com"); await lancar(p, "da-ana"); igual("Ana: registro na nuvem dela", nuvem("ana@exemplo.com"), "da-ana");
  await sair(p); await entrar(p, "bia@exemplo.com"); igual("Bia começa vazia", await tela(p), ["", "bia@exemplo.com", false]); igual("sem pergunta para Bia", (p.perguntas || []).filter((t) => !/^Sair da conta/.test(t)), []);
  await lancar(p, "da-bia"); igual("cada nuvem com o que é seu", [nuvem("ana@exemplo.com"), nuvem("bia@exemplo.com")], ["da-ana", "da-bia"]); if (FOTOS) { await p.evaluate(() => { location.hash = "#/conta"; }); await p.waitForTimeout(500); await p.screenshot({ path: path.join(FOTOS, "conta-bia.png") }); await p.locator("#dicaContas").scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await p.screenshot({ path: path.join(FOTOS, "conta-dica.png") }); }
  igual("bancos separados", await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort().map((n) => n.replace(/@.*/, "@")).join()), "movix-backup-local,movix-backup-local@,movix-registro,movix-registro@");
  await p.reload(); await pronto(p); igual("recarregar continua na Bia", (await tela(p))[0], "da-bia");
  const q = await pagina(); igual("segunda janela abre na mesma conta", (await tela(q))[0], "da-bia"); await lancar(q, "da-bia-2"); await p.waitForFunction(() => movimentacoes.length === 2, null, { timeout: 5000 }).catch(() => {}); igual("a primeira janela recebe o registro da segunda", (await tela(p))[0], "da-bia,da-bia-2");
  await sair(p); await entrar(p, "ana@exemplo.com"); igual("Ana volta com o que era dela", (await tela(p))[0], "da-ana");
  await q.waitForFunction(() => typeof movimentacoes !== "undefined" && typeof sessao !== "undefined" && sessao && movimentacoes.length === 1, null, { timeout: 8000 }).catch(() => {}); igual("a outra janela também trocou de conta", await tela(q), ["da-ana", "ana@exemplo.com", false]);
  await c.setOffline(true); await p.evaluate(() => { movimentacoes.push({ id: "da-ana-2", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 5, data: dataParaTexto(new Date()) }); salvarDados(); return MovixRegistro.confirmado(); }); igual("sem internet nada sai", nuvem("ana@exemplo.com"), "da-ana"); await q.close();
  await sair(p); await c.setOffline(false); await entrar(p, "bia@exemplo.com"); igual("Bia não vê nem envia o que Ana registrou sem internet", [(await tela(p))[0], nuvem("bia@exemplo.com"), nuvem("ana@exemplo.com")], ["da-bia,da-bia-2", "da-bia,da-bia-2", "da-ana"]);
  await sair(p); await entrar(p, "ana@exemplo.com"); await p.evaluate(() => sincronizar()); await p.waitForTimeout(500); igual("de volta, Ana envia o que faltava", nuvem("ana@exemplo.com"), "da-ana,da-ana-2");
  // restaurar uma cópia no espaço da Bia não encosta no da Ana
  await sair(p); await entrar(p, "bia@exemplo.com"); const feita = await p.evaluate(() => MovixBackup.garantir({ origem: "pre_importacao", motivo: "teste" })); await lancar(p, "da-bia-3");
  const copia = await p.evaluate(async () => { const l = await MovixBackup.listar(); return (l[0] || {}).id; });
  const resp = await p.evaluate((id) => Promise.race([MovixBackup.restaurar(id).then((r) => [r.ok, r.motivo]), new Promise((r) => setTimeout(() => r(["demorou"]), 6000))]), copia).catch(() => ["recarregou"]);
  await p.waitForTimeout(1500); await p.reload(); await pronto(p); igual("restaurar na Bia volta a cópia dela", [Boolean(copia), (await tela(p))[0]], [true, "da-bia,da-bia-2"]); if (falhas) console.log(resp, copia, feita);
  await sair(p); await entrar(p, "ana@exemplo.com"); igual("e Ana continua igual", (await tela(p))[0], "da-ana,da-ana-2");
  // quem tocou em "Testar o PRO" antes de entrar com outra conta cai em Planos depois da troca
  await sair(p); await p.evaluate(() => { abrirAuth("entrar"); irParaPlanos = true; }); await p.fill("#authEmail", "bia@exemplo.com"); await p.fill("#authSenha", "senha-de-teste1"); await p.click("#btnAuth");
  await p.waitForFunction(() => typeof sessao !== "undefined" && sessao && location.hash === "#/planos", null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(800); igual("vai para Planos depois da troca", await p.evaluate(() => [location.hash, MovixEspaco.nome !== ""]), ["#/planos", true]);
  igual("sem erros na página", erros, []);
  await b.close(); srv.close(); console.log(`\n${certos} certos, ${falhas} falhas`); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
