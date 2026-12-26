"use strict";
/* Protege a CSP do index.html: os hashes sha256 dos scripts inline precisam bater com os declarados em script-src.
   Se um script inline mudar sem atualizar a CSP, o navegador BLOQUEIA o script e o site quebra. Este teste falha antes disso.
   Para recalcular um hash: sha256 (base64) do conteúdo exato entre <script> e </script> do bloco inline. */
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const RAIZ = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");

function cspDoHtml(h) {
  // o atributo content é delimitado por aspas duplas mas contém aspas simples ('self', 'sha256-...'),
  // então capturamos a aspa de abertura e fechamos com backreference (\2), não com [^"'].
  const m = h.match(/<meta[^>]*http-equiv=(["'])Content-Security-Policy\1[^>]*content=(["'])([\s\S]*?)\2/i);
  assert.ok(m, "index.html precisa ter a meta Content-Security-Policy");
  return m[3];
}
function scriptSrc(csp) {
  const m = csp.match(/script-src([^;]*)/i);
  assert.ok(m, "a CSP precisa ter a diretiva script-src");
  return m[1];
}
function hashesInline(h) {
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m, out = [];
  while ((m = re.exec(h))) {
    if (/\bsrc\s*=/.test(m[1] || "")) continue; // tem src -> script local/externo, não precisa de hash
    out.push(crypto.createHash("sha256").update(m[2], "utf8").digest("base64"));
  }
  return out;
}

test("CSP: script-src não usa 'unsafe-inline' (senão o hash não protege nada)", () => {
  assert.ok(!/'unsafe-inline'/.test(scriptSrc(cspDoHtml(html))), "script-src não deve conter 'unsafe-inline'");
});

test("CSP: todo script inline do index.html tem hash declarado em script-src", () => {
  const sd = scriptSrc(cspDoHtml(html));
  const hs = hashesInline(html);
  assert.ok(hs.length > 0, "esperava ao menos um script inline no index.html");
  for (const h of hs) {
    assert.ok(
      sd.includes("sha256-" + h),
      "Hash de script inline ausente na CSP: 'sha256-" + h + "'. Um bloco <script> inline do index.html mudou; recalcule e atualize a meta Content-Security-Policy."
    );
  }
});
