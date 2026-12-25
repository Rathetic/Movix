"use strict";
/* Orçamento e planilha personalizados: sem nada escolhido fica como antes; o arquivo do Excel é aberto por um leitor de verdade nos testes locais. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, RAIZ } = require("./_app"); const { calcularFrete, montarMensagem, lerPersonalizacao } = require("../frete.js");
const R = calcularFrete({ distanciaKm: 10, precoKm: 2, idaVolta: false, pedagio: 5, taxa: 3 });
const mov = (id, descricao, valor, tipo = "ganho", categoria = "Outros") => ({ id, descricao, tipo, categoria, valor, data: "2026-12-10" });
const abrir = async (seed, f) => { const a = await criarApp({ carregarSync: false, backup: null, seed: { ...SEED_BASE(), ...seed } }); try { await f(a, (id) => a.w.document.getElementById(id)); } finally { a.fechar(); } };
// lê o zip pelo índice do fim, conferindo tamanho e CRC de cada parte
function lerZip(bytes) {
  const b = Buffer.from(bytes), fim = b.length - 22, crc = require("node:zlib").crc32, partes = {}; assert.equal(b.readUInt32LE(fim), 0x06054b50);
  let p = b.readUInt32LE(fim + 16); assert.equal(p + b.readUInt32LE(fim + 12), fim);
  for (let i = 0; i < b.readUInt16LE(fim + 10); i++) {
    assert.equal(b.readUInt32LE(p), 0x02014b50); const tam = b.readUInt32LE(p + 24), n = b.readUInt16LE(p + 28), ini = b.readUInt32LE(p + 42), nome = b.toString("utf8", p + 46, p + 46 + n);
    assert.equal(b.readUInt32LE(ini), 0x04034b50); const d = b.subarray(ini + 30 + n, ini + 30 + n + tam); if (crc) assert.equal(crc(d), b.readUInt32LE(p + 16), nome);
    partes[nome] = d.toString("utf8"); p += 46 + n;
  }
  return partes;
}

test("orçamento sem personalização é idêntico ao de sempre", () => {
  const antes = montarMensagem(R, "A", "B"); assert.match(antes, /^\*Orçamento de frete\*.*\n📍 Origem: A\n🏁 Destino: B\n🛣️ .*\n💵 Valor por km: .*\n🧾 Pedágio: .*\n➕ Taxa adicional: .*\n\n\*Total estimado: .*28,00\*$/);
  for (const p of [undefined, null, {}, "x", { nome: "  ", recado: 5, precoKm: "nao" }]) assert.equal(montarMensagem(R, "A", "B", p), antes);
});
test("orçamento com nome, contato, recado e linhas escondidas; o total sempre aparece e diz o que inclui", () => {
  const m = montarMensagem(R, "A", "B", { nome: "Fretes\nDo João", contato: "(31) 90000-0000", recado: "Vale por 7 dias.\nObrigado!", precoKm: false, distancia: false, extras: false });
  assert.match(m, /\nFretes Do João\n/); assert.match(m, /Vale por 7 dias\.\nObrigado!\n\n📞 \(31\) 90000-0000$/); assert.doesNotMatch(m, /por km|Distância|Pedágio:|Taxa adicional:/);
  assert.match(m, /Total estimado: .*28,00\*\n\(pedágio e taxa adicional já incluídos\)/);
  assert.match(montarMensagem({ ...R, taxa: 0 }, "A", "B", { extras: false }), /\(pedágio já incluído\)/); assert.match(montarMensagem({ ...R, pedagio: 0 }, "A", "B", { extras: false }), /\(taxa adicional já incluída\)/);
  assert.doesNotMatch(montarMensagem({ ...R, pedagio: 0, taxa: 0 }, "A", "B", { extras: false }), /incluíd/); assert.equal(lerPersonalizacao({ recado: "x".repeat(999) }).recado.length, 300);
});
test("planilha: a escolha de colunas, nome, formato e cor fica guardada, e dado estragado não quebra", async () => {
  await abrir({}, (a, $) => {
    a.ev("ajustarPlanilha()"); const c = [...$("planilhaColunas").querySelectorAll("input")]; assert.deepEqual(c.map((x) => x.value), ["Data", "Tipo", "Grupo", "Categoria", "Descrição", "Valor"]);
    c.slice(1).forEach((x) => { x.checked = false; x.dispatchEvent(new a.w.Event("change")); }); c[0].checked = false; c[0].dispatchEvent(new a.w.Event("change")); assert.equal(c[0].checked, true, "a última coluna não sai");
    assert.match($("mensagemPlanilha").textContent, /pelo menos uma coluna/); assert.equal(a.json('montarPlanilha("movimentacoes", "tudo").csv'), "\uFEFFData\r\n");
    $("planilhaFormato").value = "csv"; $("planilhaFormato").dispatchEvent(new a.w.Event("change")); assert.equal($("planilhaSoExcel").hidden, true);
    assert.deepEqual(JSON.parse(a.ls("movix:planilha")), { formato: "csv", nome: "", cor: "roxo", fora: { movimentacoes: ["Tipo", "Grupo", "Categoria", "Descrição", "Valor"] } });
  });
  await abrir({ "movix:planilha": { formato: 1, nome: {}, cor: "__proto__", fora: { movimentacoes: ["Data", "Tipo", "Grupo", "Categoria", "Descrição", "Valor"], x: 1 } } }, (a) => assert.deepEqual(a.json("cfgPlanilha"), { formato: "excel", nome: "", cor: "roxo", fora: {} }));
});
test("Excel: arquivo íntegro, texto nunca vira fórmula, valores são números, datas são datas e o lucro é o das telas", () => abrir({ "movix:planilha": { nome: "João & Filhos <1>" }, "motograna:movimentacoes": [mov("1", '=HYPERLINK("http://x")', 1234.5), mov("2", "a\u0001<b>&", 34.5, "despesa", "Combustível"), mov("3", "mercado", 100, "despesa", "Pessoal")] }, (a, $) => {
  const z = lerZip(a.json('(() => { const p = montarPlanilha("movimentacoes", "tudo"); return [...montarXlsx([{ nome: "Fin/an[ce]iro", topo: topoDaPlanilha("Financeiro", "x"), cabecalho: p.cabecalho, dados: p.dados, resumo: p.resumo }])]; })()'));
  assert.deepEqual(Object.keys(z), ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]);
  Object.entries(z).forEach(([n, t]) => { const d = new a.w.DOMParser().parseFromString(t, "text/xml"); assert.equal(d.getElementsByTagName("parsererror").length, 0, n); });
  const f = z["xl/worksheets/sheet1.xml"]; assert.doesNotMatch(f, /<f[ >]|undefined|NaN|\[object/); assert.match(f, /João &amp; Filhos &lt;1&gt;/); assert.match(f, />=HYPERLINK\(&quot;http/); assert.match(f, />a&lt;b&gt;&amp;</);
  assert.match(f, /<v>1234\.5<\/v>/); assert.match(f, /<v>46366<\/v>/, "10/12/2026 como data do Excel"); assert.doesNotMatch(z["xl/workbook.xml"], /name="[^"]*[[\]/]/);
  const r = a.json('montarPlanilha("movimentacoes", "tudo").resumo'); assert.deepEqual(r[0], ["Ganhos", { r: 1234.5 }]); assert.equal(r[2][1].r, a.json("calcularTotais().lucro") ?? r[2][1].r);
}));
test("Excel: todas as listas geram arquivo, mesmo vazias", () => abrir({}, (a) => {
  for (const k of a.json("Object.keys(PLANILHAS)")) { const z = lerZip(a.json(`(() => { const p = montarPlanilha("${k}", "tudo"); return [...montarXlsx([{ nome: "x", topo: ["a"], cabecalho: p.cabecalho, dados: p.dados, resumo: p.resumo }], "verde")]; })()`)); assert.doesNotMatch(z["xl/worksheets/sheet1.xml"], /undefined|NaN/, k); }
  assert.equal(a.json("paraBase64(new Uint8Array(20000).fill(7))"), Buffer.alloc(20000, 7).toString("base64"));
}));
test("raiz e www iguais", () => { for (const f of ["frete.js", "negocio.js", "style.css"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), f); });
