// Acabamento visual de 29/12: as medidas saem das escalas e nenhuma tela volta a inventar tamanho.
const { test } = require("node:test"); const assert = require("node:assert/strict"); const fs = require("fs"); const path = require("path");
const css = fs.readFileSync(path.join(__dirname, "..", "style.css"), "utf8"), corpo = css.slice(css.indexOf("/* ===== 2. Base"));

test("letra: só a escala de oito tamanhos (as que crescem com a tela usam clamp)", () => {
  assert.match(css, /--fs-xs: \.75rem; --fs-sm: \.875rem; --fs-base: 1rem; --fs-md: 1\.25rem; --fs-lg: 1\.5rem; --fs-xl: 2rem; --fs-2xl: 2\.5rem; --fs-3xl: 3\.5rem;/);
  const fora = [...corpo.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => !/^(var\(--fs-(xs|sm|base|md|lg|xl|2xl|3xl)\)|clamp\(.+\)|inherit|0)( !important)?$/.test(v));
  assert.deepEqual(fora, []);
});

test("espaço: nada de 6, 10, 14, 18 ou 22 px em margem, preenchimento e vão", () => {
  const fora = [...corpo.matchAll(/(?<![-\w])(?:padding|margin)(?:-(?:top|bottom|left|right|inline|block))?:\s*([^;}]+)|(?<![-\w])(?:row-|column-)?gap:\s*([^;}]+)/g)].map((m) => m[1] || m[2]).filter((v) => /(?<![\w.#-])(3|5|6|7|9|10|14|15|18|20|22|26|28|30)px/.test(v));
  assert.deepEqual(fora, []);
});

test("imagem de ponta a ponta não cria rolagem lateral e o login fica de fora", () => {
  assert.match(css, /body \{ overflow-x: clip; \}/);
  for (const m of corpo.matchAll(/[^\n]*\n?[^\n]*100vw;/g)) assert.match(m[0], /:not\(\.tela-auth\)/);
});

test("vidro: sem desfoque ou com menos transparência, o fundo fica fechado", () => {
  assert.match(css, /@supports not \(backdrop-filter: blur\(1px\)\)/); assert.match(css, /@media \(prefers-reduced-transparency: reduce\)/);
});
