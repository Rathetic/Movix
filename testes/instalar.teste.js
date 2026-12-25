"use strict";
/* Site instalável: o manifesto é válido e o convite só aparece quando faz sentido. */
const test = require("node:test"); const assert = require("node:assert/strict"); const fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE } = require("./_app");
const R = path.resolve(__dirname, "..");
const abrir = (seed = {}) => criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), ...seed } });
const oferecer = (a) => { const ev = new a.w.Event("beforeinstallprompt", { cancelable: true }); ev.prompt = () => { ev.pediu = (ev.pediu || 0) + 1; }; a.w.dispatchEvent(ev); return ev; };
test("manifesto: abre como app, na mesma pasta, e cada ícone existe no tamanho anunciado", () => {
  const m = JSON.parse(fs.readFileSync(path.join(R, "manifest.webmanifest"), "utf8"));
  assert.equal(m.display, "standalone"); assert.equal(m.start_url, "./"); assert.ok(m.icons.some((i) => i.purpose === "maskable"));
  for (const i of m.icons) for (const p of ["", "www/"]) { const b = fs.readFileSync(path.join(R, p + i.src)); assert.equal(b.readUInt32BE(16) + "x" + b.readUInt32BE(20), i.sizes, p + i.src); }
  for (const p of ["", "www/"]) assert.match(fs.readFileSync(path.join(R, p + "index.html"), "utf8"), /<link rel="manifest" href="manifest\.webmanifest">/);
});
test("o convite nasce escondido, aparece quando o navegador permite e chama a instalação uma vez", async () => {
  const a = await abrir(), $ = (id) => a.w.document.getElementById(id);
  try {
    assert.ok($("cartaoInstalar").hidden); const ev = oferecer(a); assert.ok(ev.defaultPrevented); assert.ok(!$("cartaoInstalar").hidden);
    $("btnInstalar").click(); $("btnInstalar").click(); assert.equal(ev.pediu, 1); assert.ok($("cartaoInstalar").hidden);
  } finally { a.fechar(); }
});
test('"Agora não" fica guardado', async () => {
  const a = await abrir(); try { oferecer(a); a.w.document.getElementById("btnInstalarNao").click(); assert.equal(a.ls("movix:instalar-dispensado"), "1"); oferecer(a); assert.ok(a.w.document.getElementById("cartaoInstalar").hidden); } finally { a.fechar(); }
  const b = await abrir({ "movix:instalar-dispensado": "1" }); try { oferecer(b); assert.ok(b.w.document.getElementById("cartaoInstalar").hidden); } finally { b.fechar(); }
});
