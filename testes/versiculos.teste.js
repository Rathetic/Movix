/* Versículos do Início: Bíblia Livre (CC BY 3.0 BR), que exige crédito ao texto e aos autores. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarApp, SEED_BASE } = require("./_app");

test("todo versículo aparece com o nome da tradução, e a tela Sobre traz autores e licença", async () => {
  const a = await criarApp({ seed: SEED_BASE(), carregarSync: false });
  try {
    const d = a.w.document, total = a.json("VERSICULOS.length"), vistos = new Set();
    for (let i = 0; i < total; i++) { a.ev("proximoVersiculo()"); vistos.add(d.getElementById("textoVersiculo").textContent); assert.match(d.getElementById("refVersiculo").textContent, /^\S.* \d+:\d+ • Bíblia Livre$/); }
    assert.equal(total, 10); assert.equal(vistos.size, 10);
    const c = d.getElementById("creditoVersiculos");
    assert.ok(c.closest("#sec-sobre"));
    for (const t of ["Bíblia Livre", "Diego Santos", "Mario Sérgio", "Marco Teles", "Creative Commons Atribuição 3.0 Brasil"]) assert.ok(c.textContent.includes(t), t);
    assert.ok(c.querySelector('a[href="https://creativecommons.org/licenses/by/3.0/br/"]'));
  } finally { a.fechar(); }
});
