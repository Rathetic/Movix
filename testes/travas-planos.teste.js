/* Travas FREE/PRO nas telas, com planos.js real, e os programas de fidelidade do PRO. A trava do servidor é testada no movix-servidor. */
"use strict";
const test = require("node:test"), abertos = [], assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE, espera, RAIZ } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const $ = (a, id) => a.w.document.getElementById(id);
const FREE = { plano: "free", origem: "free", valido_ate: null, ciclo: null, cancelar_no_fim: false, sem_anuncios: false, max_veiculos: 1, teste_disponivel: true };
const PRO = (ate = Date.now() + 9e8) => ({ ...FREE, plano: "premium", origem: "assinatura", ciclo: "mensal", sem_anuncios: true, max_veiculos: null, teste_disponivel: false, valido_ate: new Date(ate).toISOString() });
const PERFIL = { profissao: "barbeiro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } };
test.after(() => abertos.forEach((a) => a.fechar()));   // teste que falha no meio não segura o processo
const lista = (n, extra) => Array.from({ length: n }, (_, i) => ({ id: "i" + i, nome: "Item " + i, ...extra }));
const atend = (id, extra = {}) => ({ id, servicoId: "i0", clienteId: "i0", nome: "Corte", data: "2026-12-01", precoTabela: 30, desconto: 0, valor: 30, ...extra });

// plano: resposta do servidor simulado para meu_plano (null = sem internet)
async function abrir({ plano = FREE, seed = {}, vendas = false, nativo = false, conta = true } = {}) {
  const chamadas = [], a = await criarApp({ sessao: conta ? new SupabaseFake().usuario("u1") : null, seed: { ...SEED_BASE(), "motograna:perfil": PERFIL, ...seed } });
  abertos.push(a); a.plano = plano; a.chamadas = chamadas;
  a.w.fetch = async (url) => { chamadas.push(String(url)); if (!a.plano) throw new Error("rede"); const f = String(url).split("/").pop(); return { ok: f === "meu_plano", status: f === "meu_plano" ? 200 : 404, json: async () => (f === "meu_plano" ? [a.plano] : {}) }; };
  a.ev("MOVIX_CONFIG.vendas = " + vendas);
  if (nativo) a.w.Capacitor = { isNativePlatform: () => true, Plugins: {} };
  a.ev(fs.readFileSync(path.join(RAIZ, "planos.js"), "utf8")); await espera(40);
  a.ev("atualizarTela()"); a.fid = () => JSON.parse(a.ls("motograna:fidelidade"));
  a.criar = async (meta, recompensa, servico = "") => { a.ev("limparProgramaExtra()"); $(a, "fidExtraMeta").value = meta; $(a, "fidExtraRecompensa").value = recompensa; $(a, "fidExtraServico").value = servico; await a.ev("aoSalvarProgramaExtra({ preventDefault() {} })"); await a.quieto(); };
  return a;
}

test("indicadores: só com PRO vigente; vencido, sem internet e sem conta ficam travados", async () => {
  for (const [nome, op, livre] of [["free", {}, false], ["pro", { plano: PRO() }, true], ["vencido", { plano: PRO(Date.now() - 1000) }, false], ["sem internet", { plano: null }, false], ["sem conta", { conta: false, plano: PRO() }, false]]) {
    const a = await abrir(op); assert.equal(a.ev("recursoLiberado('indicadores')"), livre, nome);
    assert.equal(/Recurso PRO/.test($(a, "blocoIndicadores").textContent), !livre, nome); assert.equal(a.ev("recursoLiberado('inventado')"), false); a.fechar();
  }
});

test("o PRO que vence com o app aberto trava de novo", async () => {
  const a = await abrir({ plano: PRO(Date.now() + 700) }); assert.equal(a.ev("recursoLiberado('indicadores')"), true); await espera(800);
  assert.equal(a.ev("recursoLiberado('indicadores')"), false); assert.equal(a.ev("MovixPlanos.podeCriar('servicos', 5).ok"), false); a.fechar();
});

test("cadastros: FREE para em 1 veículo, 5 serviços, 10 clientes e 1 programa; PRO passa; nada existente some", async () => {
  const cheio = { "motograna:servicos": lista(5, { preco: 10, ativo: true }), "motograna:clientes": lista(10) };
  for (const pro of [false, true]) {
    const a = await abrir({ plano: pro ? PRO() : FREE, seed: cheio });
    $(a, "servicoNome").value = "Novo"; $(a, "servicoPreco").value = "5"; await a.ev("aoAdicionarServico({ preventDefault() {} })"); await a.quieto();
    $(a, "clienteNome").value = "Novo"; await a.ev("aoAdicionarCliente({ preventDefault() {} })"); await a.quieto(); await a.criar(5, "1 barba");
    assert.deepEqual([a.json("extras.servicos.length"), a.json("extras.clientes.length"), a.json("programasFidelidade().length"), a.ev("limiteDoPlano('veiculos', 1).ok")], pro ? [6, 11, 2, true] : [5, 10, 1, false]);
    if (!pro) { assert.match($(a, "mensagemFidelidadeExtra").textContent, /até 1 programa de fidelidade.*Conhecer o PRO/); assert.equal(a.ls("motograna:fidelidade"), null); }
    a.fechar();
  }
});

test("fidelidade PRO: cada programa conta os próprios selos, e o brinde baixa só do programa escolhido", async () => {
  const a = await abrir({ plano: PRO(), seed: { "motograna:servicos": lista(2, { preco: 30, ativo: true }), "motograna:clientes": lista(1), "motograna:fidelidade": { meta: 4, recompensa: "1 corte" },
    "motograna:atendimentos": [atend("a1"), atend("a2"), atend("a3", { servicoId: "i1" }), atend("a4", { servicoId: "i1" })] } });
  await a.criar(2, "1 barba", "i1"); const p = a.fid(); assert.deepEqual([p.meta, p.recompensa, p.extras.length, p.extras[0].servicoId], [4, "1 corte", 1, "i1"]);
  const saldo = () => a.json("programasFidelidade().map((p) => saldoFidelidade('i0', p).disponiveis)"); assert.deepEqual(saldo(), [1, 1]);
  $(a, "atendServico").value = "i0"; $(a, "atendCliente").value = "i0"; a.ev("atualizarBrinde()");
  assert.equal($(a, "blocoBrinde").hidden, false); assert.equal($(a, "blocoBrindePrograma").hidden, false); assert.equal($(a, "atendBrindePrograma").options.length, 2);
  $(a, "atendBrinde").checked = true; a.ev("aoMarcarBrinde()"); $(a, "atendBrindePrograma").value = p.extras[0].id; $(a, "atendData").value = "2026-12-02";
  assert.equal(await a.ev("registrarAtendimento()"), true); await a.quieto(); assert.deepEqual(saldo(), [1, 0]);
  const b = a.json("extras.atendimentos").find((x) => x.brinde); assert.equal(b.programaId, p.extras[0].id); assert.equal(b.valor, 0); assert.equal(a.json("movimentacoes.length"), 0);
  assert.equal($(a, "blocoBrindePrograma").hidden, true, "com um só, não pergunta"); assert.equal($(a, "textoBrinde").textContent, "1 corte");
  await a.ev("excluirServico('i1')"); assert.equal(a.json("extras.servicos.length"), 2, "o serviço de um programa não é excluído: os selos sumiriam"); a.fechar();
});

test("fidelidade: de volta ao FREE, os programas continuam contando, editáveis e excluíveis; só não cria outro", async () => {
  const a = await abrir({ seed: { "motograna:clientes": lista(1), "motograna:atendimentos": [atend("a1"), atend("a2")], "motograna:fidelidade": { meta: 10, recompensa: "1 corte", extras: [{ id: "p1", meta: 2, recompensa: "1 barba" }, { id: "p2", meta: 3, recompensa: "1 creme" }] } } });
  assert.match(a.ev("textoFidelidade('i0')"), /1 corte: selos 2\/10 • 1 barba: 🎁 1 brinde disponível • 1 creme: selos 2\/3/);
  await a.criar(5, "outro"); assert.equal(a.fid().extras.length, 2);
  a.ev("editarProgramaExtra(programasFidelidade()[1])"); $(a, "fidExtraMeta").value = "4"; await a.ev("aoSalvarProgramaExtra({ preventDefault() {} })"); await a.quieto(); assert.equal(a.fid().extras[0].meta, 4);
  await a.ev("excluirProgramaExtra('p1')"); await a.quieto(); assert.deepEqual(a.fid().extras.map((x) => x.id), ["p2"]);
  $(a, "fidMeta").value = "7"; $(a, "fidRecompensa").value = "1 corte"; await a.ev("aoSalvarFidelidade({ preventDefault() {} })"); await a.quieto(); assert.deepEqual([a.fid().meta, a.fid().extras.length], [7, 1], "salvar o principal não apaga os outros");
  a.fechar();
});

test("fidelidade: outra aba não perde programas, e o que veio estragado é ignorado", async () => {
  const a = await abrir({ plano: PRO(), seed: { "motograna:fidelidade": { meta: 10, recompensa: "x", extras: [{ id: "p1", meta: 2, recompensa: "ok" }, { id: "p1", meta: 3, recompensa: "repetido" }, { id: "p3", meta: 1, recompensa: "ruim" }, null, "a", { meta: 5, recompensa: "sem id" }] } } });
  assert.deepEqual(a.json("programasFidelidade().map((p) => p.id)"), ["", "p1"]);
  a.w.localStorage.setItem("motograna:fidelidade", JSON.stringify({ meta: 10, recompensa: "x", extras: [{ id: "p1", meta: 2, recompensa: "ok" }, { id: "p9", meta: 3, recompensa: "outra aba" }] }));
  await a.criar(6, "nesta aba"); assert.deepEqual(a.fid().extras.map((x) => x.recompensa), ["ok", "outra aba", "nesta aba"]); a.fechar();
});

test("backup: leva os programas e, ao importar, soma os que faltam sem trocar os daqui", async () => {
  const a = await abrir({ seed: { "motograna:fidelidade": { meta: 10, recompensa: "daqui", extras: [{ id: "p1", meta: 2, recompensa: "um" }] } } });
  const pacote = a.json("montarPacoteBackup()"); assert.equal(pacote.fidelidade.extras.length, 1);
  a.w.PAC = { ...pacote, fidelidade: { meta: 3, recompensa: "do arquivo", extras: [{ id: "p1", meta: 9, recompensa: "não troca" }, { id: "p2", meta: 4, recompensa: "dois" }] } };
  a.ev("importarExtras(PAC)"); await a.quieto();
  assert.deepEqual([a.fid().recompensa, a.fid().extras.map((x) => x.recompensa)], ["daqui", ["um", "dois"]]); a.fechar();
});

test("vendas desligadas: nenhum convite para testar, resgatar ou assinar, nem com o servidor oferecendo", async () => {
  for (const conta of [true, false]) {
    const a = await abrir({ conta });
    for (const id of ["blocoAssinar", "blocoAssinarPlay", "blocoTestePremium", "blocoFundador", "ajudaTeste"]) assert.equal($(a, id).hidden, true, id);
    const visivel = [...a.w.document.querySelectorAll('[data-pagina="planos"], #ajudaPlanos')].map((x) => { const c = x.cloneNode(true); c.querySelectorAll("[hidden]").forEach((h) => h.remove()); return c.textContent; }).join(" ");
    assert.doesNotMatch(visivel, /experimentar o PRO|teste grátis|código de fundador/i); a.fechar();
  }
});

test("app Android: mesmo com as vendas ligadas, não vende, não cita o site e não abre pagamento", async () => {
  const a = await abrir({ vendas: true, nativo: true }); const t = $(a, "assinarIndisponivel");
  assert.equal(t.hidden, false); assert.match(t.textContent, /não é vendido neste aplicativo/); assert.doesNotMatch(t.textContent, /site|http|movixfinance/i); assert.equal($(a, "blocoAssinar").hidden, true);
  a.chamadas.length = 0; assert.equal((await a.ev("MovixPlanos.assinar('mensal')")).ok, false); assert.deepEqual(a.chamadas, []); a.fechar();
  const s = await abrir({ vendas: true }); assert.equal($(s, "blocoAssinar").hidden, false); assert.equal($(s, "blocoTestePremium").hidden, false); assert.equal($(s, "ajudaTeste").hidden, false); s.fechar();
});

test("Free não vê formulário nem convite que não pode usar: programa extra e código de fundador", async () => {
  const f = await abrir({ vendas: true }); assert.equal($(f, "formProgramaExtra").hidden, true); assert.equal($(f, "linkProgramaExtraPro").hidden, false); assert.equal($(f, "blocoFundador").hidden, true);
  f.ev("MOVIX_CONFIG.codigoFundador = true"); await f.ev("MovixPlanos.atualizar()"); await espera(40); assert.equal($(f, "blocoFundador").hidden, false); f.fechar();
  const p = await abrir({ plano: PRO(), vendas: true }); assert.equal($(p, "formProgramaExtra").hidden, false); assert.equal($(p, "linkProgramaExtraPro").hidden, true); p.fechar();
  const v = await abrir({ seed: { "motograna:fidelidade": { meta: 10, recompensa: "1 corte", extras: [{ id: "p1", meta: 2, recompensa: "1 barba" }] } } });
  assert.equal($(v, "formProgramaExtra").hidden, true); v.ev("editarProgramaExtra(programasFidelidade()[1])"); assert.equal($(v, "formProgramaExtra").hidden, false, "quem voltou ao Free ainda edita o que criou");
  v.ev("limparProgramaExtra()"); assert.equal($(v, "formProgramaExtra").hidden, true); v.fechar();
});

test("raiz e www iguais", () => { for (const n of ["planos.js", "script.js", "style.css", "config.js"]) assert.equal(fs.readFileSync(path.join(RAIZ, n), "utf8"), fs.readFileSync(path.join(RAIZ, "www", n), "utf8"), n); });

test("renovação em atraso: 'Pagar agora' abre a fatura mesmo com as vendas desligadas; no Android e pela Google Play não aparece", async () => {
  const atraso = { ...PRO(), origem: "tolerancia" };
  const a = await abrir({ plano: atraso }), btn = $(a, "btnAssinarMensal"); assert.equal($(a, "blocoAssinar").hidden, false); assert.equal(btn.hidden, false); assert.equal(btn.textContent, "Pagar agora");
  assert.equal($(a, "btnAssinarAnual").hidden, true, "vendas desligadas: nada de contratação nova"); a.chamadas.length = 0;
  await a.ev("MovixPlanos.assinar('mensal')"); assert.ok(a.chamadas.some((u) => u.endsWith("/assinar-premium"))); a.chamadas.length = 0;
  assert.equal((await a.ev("MovixPlanos.assinar('anual')")).ok, false); assert.deepEqual(a.chamadas, []); a.fechar();
  for (const op of [{ plano: atraso, nativo: true }, { plano: { ...atraso, cancelar_no_fim: true } }, { plano: PRO() }, { plano: FREE }]) { const b = await abrir(op); if (op.nativo) b.ev("atualizarTela(); MovixPlanos.consultar && MovixPlanos.consultar()"); await espera(20); assert.equal($(b, "blocoAssinar").hidden, true); b.chamadas.length = 0; assert.equal((await b.ev("MovixPlanos.assinar('mensal')")).ok, false); assert.ok(!b.chamadas.some((u) => u.endsWith("/assinar-premium"))); b.fechar(); }
  const c = await abrir({ plano: PRO(), vendas: true }); c.ev("MovixPlanos.consultar && MovixPlanos.consultar()"); await espera(40); assert.equal($(c, "btnAssinarMensal").hidden, true, "em dia não paga de novo"); assert.equal($(c, "btnAssinarAnual").hidden, false); c.fechar();
});
