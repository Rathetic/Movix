/* 22/12/2026: o plano pago aparece como "PRO". Os identificadores internos continuam "premium" (servidor, chaves gravadas e classes). */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const RAIZ = process.env.MOVIX_RAIZ || path.join(__dirname, "..");
const { JSDOM } = require("jsdom");
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentarios = (js) => js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

for (const pasta of ["", "www/"]) {
  test("tela " + (pasta || "raiz") + ": nenhum texto visível diz Premium; preços, teste e limites aprovados aparecem", () => {
    const d = new JSDOM(ler(pasta + "index.html")).window.document;
    d.querySelectorAll("script,style").forEach((x) => x.remove());
    const texto = d.body.textContent.replace(/\s+/g, " ");
    assert.doesNotMatch(texto, /premium/i); assert.match(texto, /PRO/);
    d.querySelectorAll("[aria-label],[title],[placeholder]").forEach((x) => assert.doesNotMatch([x.getAttribute("aria-label"), x.title, x.getAttribute("placeholder")].join(" "), /premium/i));
    for (const parte of [/12,90/, /119,90/, /7 dias/, /1 veículo/, /5 serviços/, /10 clientes/, /1 programa de fidelidade/]) assert.match(texto, parte);
    assert.ok(d.getElementById("btnTestePremium"), "o identificador interno não muda");
  });
  test("mensagens " + (pasta || "raiz") + ": os scripts não mostram Premium e mantêm o código interno do plano", () => {
    for (const f of ["script.js", "planos.js"]) {
      const textos = semComentarios(ler(pasta + f)).match(/"[^"\n]*"/g) || [];
      assert.deepEqual(textos.filter((t) => /\bPremium\b/.test(t)), [], f);
    }
    assert.match(ler(pasta + "planos.js"), /"premium"/);
  });
}
