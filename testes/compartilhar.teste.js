"use strict";
/* Prévia do link: a imagem existe, tem o tamanho anunciado e é leve o bastante para o WhatsApp. */
const test = require("node:test"); const assert = require("node:assert/strict"); const fs = require("node:fs"), path = require("node:path");
const R = path.resolve(__dirname, ".."), html = fs.readFileSync(path.join(R, "index.html"), "utf8");
const meta = (n) => (html.match(new RegExp('<meta (?:property|name)="' + n + '" content="([^"]+)"')) || [])[1];
test("a imagem de compartilhar existe, com endereço completo, tamanho certo e menos de 300 KB", () => {
  const url = new URL(meta("og:image")); assert.equal(url.origin, "https://" + fs.readFileSync(path.join(R, "CNAME"), "utf8").trim());
  const j = fs.readFileSync(path.join(R, url.pathname)); assert.ok(j.length < 300000);
  let i = 2; while (!(j[i + 1] >= 0xc0 && j[i + 1] <= 0xc2)) i += 2 + j.readUInt16BE(i + 2);   // cabeçalho do JPEG com o tamanho
  assert.deepEqual([String(j.readUInt16BE(i + 7)), String(j.readUInt16BE(i + 5))], [meta("og:image:width"), meta("og:image:height")]);
});
test("título e texto da prévia não prometem preço nem plano", () => {
  for (const n of ["og:title", "og:description"]) { assert.ok(meta(n).length > 20, n); assert.doesNotMatch(meta(n), /R\$|PRO|grátis|premium/i); }
});
