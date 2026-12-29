"use strict";
/* Protege o espelho www/: o app Android (Capacitor) serve os arquivos de www/, que precisam ser
   cópia fiel dos .js da raiz. Se alguém corrigir um .js só num lado, o site e o app divergem em
   silêncio — inclusive uma correção de segurança pode ficar só na web. Este teste falha antes disso.
   Para sincronizar: `node scripts/sincronizar-www.mjs` (copia os .js da raiz para www/).

   Exceções intencionais (NÃO precisam ser iguais):
   - index.html: www/ tem a linha do capacitor.js e CSP própria do app (ver /topics/melhorias-site-3.md).
   - www/capacitor.js: runtime do Capacitor, só existe em www/. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const RAIZ = path.join(__dirname, "..");
const WWW = path.join(RAIZ, "www");

const SO_WWW = new Set(["capacitor.js"]); // .js que existe só em www/, sem fonte na raiz

const jsDaRaiz = () => fs.readdirSync(RAIZ).filter((f) => f.endsWith(".js") && fs.statSync(path.join(RAIZ, f)).isFile());
const jsDoWww = () => fs.readdirSync(WWW).filter((f) => f.endsWith(".js") && fs.statSync(path.join(WWW, f)).isFile());

test("www/ existe e tem index.html próprio do app", () => {
  assert.ok(fs.existsSync(WWW) && fs.statSync(WWW).isDirectory(), "pasta www/ precisa existir");
  assert.ok(fs.existsSync(path.join(WWW, "index.html")), "www/index.html precisa existir");
});

test("cada .js da raiz tem cópia FIEL em www/", () => {
  const faltando = [], diferentes = [];
  for (const f of jsDaRaiz()) {
    const alvo = path.join(WWW, f);
    if (!fs.existsSync(alvo)) { faltando.push(f); continue; }
    if (!fs.readFileSync(path.join(RAIZ, f)).equals(fs.readFileSync(alvo))) diferentes.push(f);
  }
  assert.deepEqual(faltando, [], "faltam em www/ (rode: node scripts/sincronizar-www.mjs): " + faltando.join(", "));
  assert.deepEqual(diferentes, [], "divergem de www/ (rode: node scripts/sincronizar-www.mjs): " + diferentes.join(", "));
});

test("todo .js de www/ tem origem na raiz (fora as exceções)", () => {
  const orfaos = jsDoWww().filter((f) => !SO_WWW.has(f) && !fs.existsSync(path.join(RAIZ, f)));
  assert.deepEqual(orfaos, [], "www/ tem .js sem fonte na raiz (atualize SO_WWW ou remova): " + orfaos.join(", "));
});
