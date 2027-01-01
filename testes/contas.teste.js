/* Contas que se repetem (contas.js), com o app real e o servidor simulado. Dados fictícios. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, appLogado, SEED_BASE, espera, RAIZ } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const abertos = []; test.after(() => abertos.forEach((a) => a.fechar()));
const PERGUNTAS = [];
function preparar(a) {
  abertos.push(a); a.$ = (id) => a.w.document.getElementById(id); a.por = (c) => Object.entries(c).forEach(([id, v]) => { a.$(id).value = v; });
  a.submeter = async (f) => { f.dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true })); await espera(10); await a.quieto(); await espera(10); };
  a.linhas = (id) => [...a.$(id).querySelectorAll(".item")].map((x) => x.textContent);
  a.toque = async (id, texto, n = 0) => { [...a.$(id).querySelectorAll("button")].filter((b) => b.textContent === texto)[n].click(); await espera(10); await a.quieto(); await espera(10); };
  // o relógio do app anda sempre a partir do dia 15 deste mês: nos últimos dias, a conta do mês que vem também aparece (busca-29-12-b.teste.js)
  a.ev("{ const Real = Date, d = new Real(), salto = new Real(d.getFullYear(), d.getMonth(), 15, 12).getTime() - d.getTime(); Date = class extends Real { constructor(...x) { if (x.length) super(...x); else super(Real.now() + salto); } static now() { return Real.now() + salto; } }; }");
  a.ev("if (typeof sessao !== 'undefined' && sessao) sessao.expires_at += 40 * 86400");      // a sessão acompanha o salto: no começo do mês ela venceria no meio do teste
  a.mes = a.json("dataParaTexto(new Date()).slice(0, 7)"); a.hoje = a.json("dataParaTexto(new Date())"); a.mais = (n) => a.json("somarMeses(" + JSON.stringify(a.mes) + "," + n + ")");
  a.guardar = async (l) => { a.ev("extras.contas = " + JSON.stringify(l) + "; salvarExtras('contas'); atualizarTela()"); await a.quieto(); };
  return a;
}
const abrir = async (seed = {}, op = {}) => preparar(await criarApp({ seed: { ...SEED_BASE(), ...seed }, confirmar: (t) => { PERGUNTAS.push(t); return true; }, ...op }));
const conta = (id, inicio, x = {}) => ({ id, nome: "Aluguel", categoria: "Moradia", valor: 900, dia: 1, inicio, feitos: {}, ...x });

test("cadastrar não lança nada; a conta do mês aparece para lançar", async () => {
  const a = await abrir(); a.por({ contaNome: " Internet ", contaCategoria: "Internet", contaValor: "99.9", contaDia: "10" }); await a.submeter(a.$("formConta"));
  assert.deepEqual(a.json("extras.contas.map(({ id, ...r }) => r)"), [{ nome: "Internet", categoria: "Internet", valor: 99.9, dia: 10, inicio: a.mes, feitos: {} }]);
  assert.equal(a.json("movimentacoes.length"), 0); assert.equal(a.linhas("listaContasAbertas").length, 1); assert.match(a.$("resumoContas").textContent, /1 conta para lançar • R\$\s99,90/);
});
test("campos errados são recusados; combustível e manutenção não são contas", async () => {
  const a = await abrir(), msg = async (c, r) => { a.por(c); await a.submeter(a.$("formConta")); assert.match(a.$("mensagemConta").textContent, r); };
  await msg({ contaDia: "10", contaValor: "50" }, /nome/i); await msg({ contaNome: "X", contaValor: "0" }, /maior que zero/); await msg({ contaValor: "5", contaDia: "32" }, /1 a 31/); await msg({ contaDia: "5", contaVezes: "0" }, /parcelas/); await msg({ contaVezes: "", contaInicio: "" }, /primeiro mês/);
  assert.equal(a.json("extras.contas.length"), 0); const c = [...a.$("contaCategoria").options].map((o) => o.value); assert.ok(c.includes("Aluguel do veículo") && !c.includes("Combustível") && !c.includes("Manutenção veicular"));
});
test("lançar confere valor e data, cria uma despesa comum e tira o mês da lista; pessoal fica fora do lucro", async () => {
  const a = await abrir(); await a.guardar([conta("k1", a.mes)]); await a.toque("listaContasAbertas", "Lançar"); const f = a.$("listaContasAbertas").querySelector("form"), [v, d] = f.querySelectorAll("input");
  assert.deepEqual([v.value, d.value], ["900", a.mes + "-01"]); v.value = "0"; await a.submeter(f); assert.match(f.textContent, /maior que zero/); v.value = "950.5"; await a.submeter(f);
  assert.deepEqual(a.json("movimentacoes"), [{ id: "k1-" + a.mes.replace("-", ""), descricao: "Aluguel", tipo: "despesa", categoria: "Moradia", valor: 950.5, data: a.mes + "-01" }]);
  assert.equal(a.linhas("listaContasAbertas").length, 0); assert.match(a.linhas("listaContas")[0], /lançada em/); assert.equal(a.json("extras.contas[0].valor"), 900); assert.equal(a.json("calcularTotais(null, null).lucro") || 0, 0);
  assert.equal(await a.ev("lancarConta('k1', '" + a.mes + "', 900, '" + a.hoje + "')"), "Este mês já foi lançado."); assert.equal(a.json("movimentacoes.length"), 1);
});
test("excluir o lançamento reabre o mês, e dá para lançar de novo", async () => {
  const a = await abrir(); await a.guardar([conta("k1", a.mes)]); await a.ev("lancarConta('k1', '" + a.mes + "', 900, '" + a.hoje + "')"); a.ev("movimentacoes = []; salvarDados(); atualizarTela()"); await a.quieto();
  assert.equal(a.linhas("listaContasAbertas").length, 1); await a.ev("lancarConta('k1', '" + a.mes + "', 900, '" + a.hoje + "')"); assert.equal(a.json("movimentacoes.length"), 1); assert.notEqual(a.json("movimentacoes[0].id"), "k1-" + a.mes.replace("-", "")); assert.equal(a.linhas("listaContasAbertas").length, 0);
});
test("meses atrasados aparecem um a um; pular tira só aquele mês e dá para desfazer no mês atual", async () => {
  const a = await abrir(); await a.guardar([conta("k1", a.mais(-2))]); assert.equal(a.linhas("listaContasAbertas").length, 3); PERGUNTAS.length = 0;
  await a.toque("listaContasAbertas", "Pular " + a.json("MESES")[Number(a.mais(-2).slice(5)) - 1]); assert.match(PERGUNTAS[0], /Nada é lançado/); assert.equal(a.linhas("listaContasAbertas").length, 2); assert.equal(a.json("movimentacoes.length"), 0);
  await a.ev("marcarPulado('k1', '" + a.mes + "', true)"); assert.equal(a.linhas("listaContasAbertas").length, 1); await a.toque("listaContas", "Não pular"); assert.equal(a.linhas("listaContasAbertas").length, 2);
  await a.guardar([conta("k1", "2001-01")]); assert.equal(a.json("contasEmAberto().length"), 13, "só os últimos 12 meses e o atual"); assert.equal(a.linhas("listaContasAbertas").length, 4, "as mais antigas primeiro");
  await a.toque("listaContasAbertas", "Mostrar mais"); assert.equal(a.linhas("listaContasAbertas").length, 13);
});
test("parcelas numeradas que acabam; conta que começa depois; dia 31 em mês curto", async () => {
  const a = await abrir(); await a.guardar([conta("k1", a.mais(-1), { vezes: 2, nome: "Moto" }), conta("k2", a.mais(1)), conta("k3", a.mais(-5), { vezes: 2, nome: "Velha", feitos: { [a.mais(-5)]: "pulado", [a.mais(-4)]: "pulado" } })]);
  assert.deepEqual(a.linhas("listaContasAbertas").map((t) => /Moto (\d\/\d)/.exec(t)[1]), ["1/2", "2/2"]); const t = a.linhas("listaContas").join("|"); assert.match(t, /começa em/); assert.match(t, /terminou em/);
  assert.deepEqual(a.json("['2026-02', '2028-02', '2026-04', '2026-12'].map((m) => vencimentoEm({ dia: 31 }, m))"), ["2026-02-28", "2028-02-29", "2026-04-30", "2026-12-31"]);
  assert.deepEqual(a.json("[somarMeses('2026-12', 1), somarMeses('2026-01', -1), distanciaEmMeses('2025-11', '2026-02')]"), ["2027-01", "2025-12", 3]);
});
test("alertas do Início: vencidas somadas e as que vencem em até 3 dias", async () => {
  const a = await abrir(); assert.deepEqual(a.json("alertasDasContas()"), []); await a.guardar([conta("k1", a.mais(-1), { vezes: 1 })]); let l = a.json("alertasDasContas()"); assert.equal(l[0][0], "vencido"); assert.match(l[0][1], /Aluguel 1\/1 venceu em/);
  await a.guardar([conta("k1", a.mais(-1), { vezes: 1 }), conta("k2", a.mais(-1), { vezes: 1 }), conta("k3", a.mes, { nome: "Luz", dia: Number(a.hoje.slice(8)) })]); l = a.json("alertasDasContas()"); assert.match(l[0][1], /2 contas vencidas/); assert.match(l[1][1], /Luz vence hoje/); assert.match(a.$("listaAlertas").textContent, /2 contas vencidas/);
});
test("editar vale para os próximos; excluir a conta mantém o que foi lançado; backup leva e traz", async () => {
  const a = await abrir(); await a.guardar([conta("k1", a.mes)]); await a.ev("lancarConta('k1', '" + a.mes + "', 900, '" + a.hoje + "')"); await a.toque("listaContas", "Editar");
  a.por({ "editar-valor": "1000", "editar-vezes": "12", "editar-dia": "31" }); await a.submeter(a.$("formEditar")); assert.deepEqual(a.json("[extras.contas[0].valor, extras.contas[0].vezes, extras.contas[0].dia, movimentacoes[0].valor]"), [1000, 12, 31, 900]);
  const pacote = a.json("montarPacoteBackup().contas"); assert.equal(pacote.length, 1); const b = await abrir({ "motograna:contas": pacote }); assert.deepEqual(b.json("extras.contas"), pacote);
  await a.toque("listaContas", "Excluir"); assert.deepEqual(a.json("[extras.contas.length, movimentacoes.length]"), [0, 1]);
  const v = (x) => a.json("itemExtraValido('contas', " + JSON.stringify({ ...conta("k", "2026-01"), ...x }) + ")"); assert.equal(v({}), true); for (const x of [{ dia: 0 }, { dia: 1.5 }, { valor: 0 }, { inicio: "2026-13" }, { feitos: null }, { feitos: { a: 1 } }, { vezes: 0 }, { nome: "" }]) assert.equal(v(x), false, JSON.stringify(x));
});
test("sincroniza com as movimentações, sem a escolha das listas do trabalho; dois aparelhos que lançam o mesmo mês não somam duas vezes", async () => {
  const srv = new SupabaseFake(), a = preparar(await appLogado(srv, "u1", {})), b = preparar(await appLogado(srv, "u1", {})), ciclo = async (...l) => { for (const x of l) { await x.sincronizarAgora(); await x.quieto(); } };
  await a.guardar([conta("k1", a.mes)]); await ciclo(a, b); assert.equal(a.ev("negocioLigado()"), false); assert.deepEqual(b.json("extras.contas"), a.json("extras.contas")); assert.deepEqual(srv.linhas("registros_negocio", "u1").map((l) => l.lista), ["contas"]);
  const n = a.json("movimentacoes.length"); for (const x of [a, b]) await x.ev("lancarConta('k1', '" + a.mes + "', 900, '" + a.hoje + "')"); await a.quieto(); await b.quieto(); await ciclo(a, b, a);
  for (const x of [a, b]) { assert.equal(x.json("movimentacoes.length"), n + 1); assert.equal(x.linhas("listaContasAbertas").length, 0); assert.equal(x.ev("contarPendencias()"), 0); assert.deepEqual(x.json("resultadoSync.rejeitados"), []); }
  await a.ev("removerExtra('contas', 'k1')"); await a.quieto(); await ciclo(a, b); assert.equal(b.json("extras.contas.length"), 0); assert.deepEqual(srv.linhas("registros_negocio", "u1")[0].dados, {});
});
test("parcela que já estava em andamento: os meses anteriores podem ficar de fora, e a numeração continua certa", async () => {
  for (const [ok, n] of [[true, 1], [false, 3]]) { const a = await abrir({}, { confirmar: () => ok }); a.por({ contaNome: "Moto", contaCategoria: "Outros", contaValor: "300", contaDia: "5", contaVezes: "6", contaInicio: a.mais(-2) }); await a.submeter(a.$("formConta")); const l = a.linhas("listaContasAbertas"); assert.equal(l.length, n); assert.match(l[n - 1], /Moto 3\/6/); }
});
test("raiz e www iguais", () => { for (const f of ["contas.js", "agenda.js", "sync.js", "script.js", "style.css"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8") === fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), true, f); });
