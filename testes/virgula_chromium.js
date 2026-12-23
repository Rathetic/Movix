/* Digitação real de valores com o navegador em português e em inglês, no Chromium (a leitura de número do navegador depende do idioma).
   Uso:  NODE_PATH=$(npm root -g) node testes/virgula_chromium.js [pasta do app]      MOVIX_FOTOS=pasta guarda imagens das telas */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { chromium } = require("playwright");
const RAIZ = path.resolve(process.argv[2] || path.join(__dirname, "..")), FOTOS = process.env.MOVIX_FOTOS;
const TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
let falhas = 0;
const igual = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify(a) + " (esperado " + JSON.stringify(b) + ")")); };
const SEED = { "movix:modo-local": "1", "movix:maior-idade": "1", "motograna:movimentacoes": "[]",
  "motograna:veiculos": JSON.stringify([{ id: "v1", tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Moto", kmAtual: 10 }]) };
const VALORES = { "25,00": 25, "25.00": 25, "0,5": 0.5, "1234,56": 1234.56, "1.234,56": 1234.56, "2500": 2500, "1.234": 1234, "a2b5,5c": 25.5 };

async function rodar(idioma, base) {
  const loc = idioma.replace("-", "_") + ".UTF-8", b = await chromium.launch({ args: ["--lang=" + idioma], env: { ...process.env, LANGUAGE: idioma.replace("-", "_"), LANG: loc, LC_ALL: loc } });
  try {
    const p = await (await b.newContext({ locale: idioma, viewport: { width: 360, height: 760 }, deviceScaleFactor: 2 })).newPage(), erros = [];
    p.on("pageerror", (e) => erros.push(String(e)));
    await p.route((u) => u.origin !== base, (r) => r.abort());
    await p.goto(base + "/vazio");
    // prova de que este navegador está mesmo no idioma: como ele lê um campo type="number" comum
    await p.setContent('<input id="n" type="number" step="0.01">'); await p.locator("#n").pressSequentially("25,00");
    igual(idioma + ": leitura do próprio navegador", await p.evaluate(() => document.getElementById("n").value), idioma === "en-US" ? "2500" : "25.00");
    await p.evaluate((d) => Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, v)), SEED);
    await p.goto(base + "/index.html"); await p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido && typeof movimentacoes !== "undefined");
    const ir = async (r) => { await p.evaluate((x) => { document.documentElement.classList.remove("lobby-ativo"); location.hash = "#/" + x; }, r); await p.waitForTimeout(150); };
    // todos os campos do HTML, digitando tecla por tecla
    const ids = await p.evaluate(() => [...document.querySelectorAll('input[type="number"], input[data-numero]')].map((c, i) => { if (!c.id) c.id = "semId" + i; return c.id; }));
    const errados = [];
    for (const id of ids) {
      const alvo = await p.evaluateHandle((x) => { const c = document.getElementById(x); c.__pai = c.parentNode; c.__prox = c.nextSibling; document.body.prepend(c); c.value = ""; c.readOnly = c.disabled = false; return c; }, id);
      await alvo.focus(); await p.keyboard.type("25,75");
      const v = await alvo.evaluate((c) => { const r = c.value; c.value = ""; c.__pai.insertBefore(c, c.__prox); return r; });
      if (v !== "25.75") errados.push([id, v]);
    }
    igual(idioma + ": " + ids.length + " campos leem 25,75", errados, []);
    // valores no formulário de verdade, até a gravação
    await ir("financeiro");
    for (const [texto, certo] of Object.entries(VALORES)) {
      const antes = await p.evaluate(() => movimentacoes.length);
      await p.evaluate(() => { document.getElementById("descricao").value = "Teste"; document.getElementById("data").value = "2026-12-01"; document.getElementById("valor").value = ""; document.getElementById("valor").focus(); });
      await p.keyboard.type(texto);
      if (FOTOS && texto === "1.234,56") await p.locator("#formMovimentacao").screenshot({ path: path.join(FOTOS, "valor-" + idioma + ".png") });
      await p.keyboard.press("Enter");
      await p.waitForFunction((n) => movimentacoes.length > n, antes, { timeout: 3000 }).catch(() => {});
      igual(idioma + ": digitar " + texto, await p.evaluate((n) => movimentacoes.filter((m, i, l) => l.length > n).map((m) => m.valor).filter((v, i, l) => i === 0 || i === l.length - 1).pop(), antes), certo);
    }
    // preço da bomba, com três casas, digitado com ponto
    await p.evaluate(() => { const c = document.getElementById("precoLitro"); document.body.prepend(c); c.value = ""; c.focus(); }); await p.keyboard.type("5.899");
    igual(idioma + ": preço por litro 5.899", await p.evaluate(() => document.getElementById("precoLitro").value), "5.899");
    // colar
    await p.evaluate(() => { const c = document.getElementById("valor"); c.value = ""; c.focus(); document.execCommand("insertText", false, "R$ 1.234,56"); });
    igual(idioma + ": colar R$ 1.234,56", await p.evaluate(() => document.getElementById("valor").value), "1234.56");
    // meta: gravar, reabrir o app e gravar de novo sem mexer não muda o valor
    const meta = () => p.evaluate(() => metaSemanal);
    await p.evaluate(async () => { const c = document.getElementById("campoMeta"); document.body.prepend(c); c.value = ""; c.focus(); }); await p.keyboard.type("850,50"); await p.evaluate(() => aoSalvarMeta());
    igual(idioma + ": meta 850,50", await meta(), 850.5);
    await p.evaluate(() => typeof MovixRegistro !== "undefined" && MovixRegistro.confirmado()); await p.reload(); await p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido && typeof metaSemanal !== "undefined");
    await p.evaluate(() => aoSalvarMeta()); igual(idioma + ": meta reaberta e gravada de novo", await meta(), 850.5);
    igual(idioma + ": sem erros na página", erros, []);
  } finally { await b.close(); }
}
(async () => {
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split("?")[0]); if (u === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end("<!doctype html>"); }
    const f = path.join(RAIZ, u); if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": TIPOS[path.extname(f)] || "text/plain" }); r.end(fs.readFileSync(f)); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  try { await Promise.all(["pt-BR", "en-US"].map((i) => rodar(i, "http://127.0.0.1:" + srv.address().port))); } finally { srv.close(); }
  console.log(falhas ? falhas + " falha(s)" : "Tudo certo"); process.exit(falhas ? 1 : 0);
})();
