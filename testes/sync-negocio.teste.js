/* Sincronização de clientes, serviços e das outras listas do trabalho (sync.js 7.1): só com a escolha da pessoa.
   App real em dois aparelhos (jsdom) e servidor simulado. Dados fictícios. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { criarApp, appLogado, mov, SEED_BASE } = require("./_app"), { SupabaseFake } = require("./_supabase_fake");
const LISTAS = ["servicos", "clientes", "atendimentos", "fontes", "turnoFontes", "pagamentosFonte", "produtos", "movimentosProduto", "profissionais", "pagamentosComissao", "agenda"];
const dia = "2026-11-10";
const SEMENTE = () => ({
  "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }], "motograna:clientes": [{ id: "c1", nome: "Cliente Um", telefone: "11900000000", obs: "" }],
  "motograna:atendimentos": [{ id: "a1", servicoId: "s1", nome: "Corte", clienteId: "c1", data: dia, precoTabela: 50, desconto: 0, valor: 50, obs: "", recebido: true, comissao: { profissionalId: "p1", nome: "Ajudante", percentual: 10, valor: 5 } }],
  "motograna:fontes": [{ id: "f1", nome: "Empresa X", dataInicio: dia, ativa: true }], "motograna:turnoFontes": [{ id: "t1", fonteId: "f1" }], "motograna:pagamentosFonte": [{ id: "pf1", fonteId: "f1", valor: 30, data: dia, obs: "" }],
  "motograna:produtos": [{ id: "pr1", nome: "Pomada", custo: 10, preco: 25, estoque: 3 }], "motograna:movimentosProduto": [{ id: "mp1", produtoId: "pr1", nome: "Pomada", tipo: "venda", qtd: 1, valor: 25, custo: 10, data: dia }],
  "motograna:profissionais": [{ id: "p1", nome: "Ajudante", percentual: 10, ativo: true }], "motograna:pagamentosComissao": [{ id: "pc1", profissionalId: "p1", nome: "Ajudante", valor: 5, data: dia }],
  "motograna:agenda": [{ id: "h1", data: dia, hora: "09:00", minutos: 30, nome: "Corte", servicoId: "s1", preco: 50, clienteId: "c1", atendimentoId: "a1" }],
  "motograna:fidelidade": { meta: 8, recompensa: "Um corte", extras: [{ id: "x1", meta: 5, recompensa: "Barba" }] },
  "motograna:movimentacoes": [mov(1), mov(2, { descricao: "Corte", valor: 50, data: dia, origem: { tipo: "servico", id: "a1" } }), mov(3, { descricao: "Pomada", valor: 25, data: dia, origem: { tipo: "produto", id: "mp1" } }),
    mov(4, { tipo: "despesa", descricao: "Comissão", valor: 5, data: dia, origem: { tipo: "comissao", id: "pc1" } })]
});
const aparelho = (srv, seed = {}, extra = {}) => appLogado(srv, "u1", { seed, ...extra });
const ligar = async (a) => { await a.ev("ligarNegocio()"); await a.ocioso(); await a.sincronizarAgora(); await a.quieto(); };
const ciclo = async (...as) => { for (const a of as) { await a.sincronizarAgora(); await a.quieto(); } };
const ordenada = (a, n) => a.json("LISTAS_NEGOCIO.includes('" + n + "') ? extras['" + n + "'].map(emOrdem).sort((x, y) => x.id < y.id ? -1 : 1) : null");
const igual = (a, b) => { for (const n of LISTAS) assert.deepEqual(ordenada(b, n), ordenada(a, n), n); assert.deepEqual(b.json("programaFidelidade"), a.json("programaFidelidade")); };
const com = (f) => async () => { const abertos = [], srv = new SupabaseFake(), abrir = async (s, e) => { const a = await aparelho(srv, s, e); abertos.push(a); return a; }; try { await f(srv, abrir); } finally { abertos.forEach((a) => a.fechar()); } };
const naNuvem = (srv, lista) => srv.linhas("registros_negocio", "u1").filter((l) => l.lista === lista);

test("sem a escolha nada das listas do trabalho sai do aparelho, nem a ligação dos lançamentos", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()); await ciclo(a); await ciclo(a);
  assert.deepEqual(srv.linhas("registros_negocio"), []); assert.ok(srv.requisicoes.filter((r) => r.tabela === "registros_negocio").every((r) => r.metodo === "GET")); assert.equal(srv.linhas("movimentacoes", "u1").length, 4);
  assert.ok(srv.requisicoes.filter((r) => r.tabela === "movimentacoes" && r.metodo === "POST").every((r) => r.corpo.every((l) => !("origem_tipo" in l))));
  assert.equal(a.ev("contarPendencias()"), 0); assert.equal(a.w.document.getElementById("blocoSyncNegocio").hidden, false);
}));
test("recusar o aviso, estar sem a tabela no servidor ou sem a cópia de segurança: nada é enviado", com(async (srv, abrir) => {
  const nao = await abrir(SEMENTE(), { confirmar: () => false }); await ciclo(nao); await ligar(nao); assert.equal(nao.ev("negocioLigado()"), false);
  const a = await abrir(SEMENTE()); a.backup.proximoGarantir = { ok: false }; await ligar(a); assert.equal(a.ev("negocioLigado()"), false); a.backup.proximoGarantir = { ok: true };
  srv.falhar = (r) => r.tabela === "registros_negocio" && !/eq\.contas/.test(JSON.stringify(r)) && { status: 404 }; await ligar(a); assert.equal(a.ev("negocioLigado()"), false);
  assert.equal(srv.linhas("registros_negocio").length, 0); assert.equal(a.ev("resultadoSync.erro") || null, null);
}));
test("os dois aparelhos ficam iguais: todas as listas, fidelidade e a ligação de cada lançamento", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()), b = await abrir(); await ciclo(a); await ligar(a); await ciclo(b); await ligar(b); igual(a, b);
  const org = (x) => x.json("movimentacoes.map(m => [m.id, m.origem || null]).sort()"); assert.deepEqual(org(b), org(a)); assert.deepEqual(org(b)[1], ["m00002", { tipo: "servico", id: "a1" }]);
  for (const x of [a, b]) { assert.equal(x.ev("contarPendencias()"), 0); assert.deepEqual(x.json("resultadoSync.rejeitados"), []); }
  const antes = srv.count("POST"); await ciclo(a, b, a, b); assert.equal(srv.count("POST"), antes, "sem mudança, nada é reenviado");
  assert.match(b.w.document.getElementById("listaClientes").textContent, /Cliente Um/);
}));
test("editar num aparelho aparece no outro; excluir tira dos dois e apaga o conteúdo do servidor", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()), b = await abrir(); await ciclo(a); await ligar(a); await ciclo(b); await ligar(b);
  b.ev("extras.clientes = extras.clientes.map(c => ({ ...c, telefone: '11911111111' })); salvarExtras('clientes')"); await b.quieto(); await ciclo(b, a); assert.equal(a.json("extras.clientes")[0].telefone, "11911111111");
  a.ev("salvarPrograma({ meta: 12, recompensa: 'Outro' })"); await a.quieto(); await ciclo(a, b); assert.equal(b.json("programaFidelidade").meta, 12);
  await a.ev("excluirCliente('c1')"); await a.quieto(); await ciclo(a, b);
  assert.deepEqual(b.json("extras.clientes"), []); assert.deepEqual(naNuvem(srv, "clientes").map((l) => l.dados), [{}]); igual(a, b);
}));
test("os dois aparelhos vieram do mesmo backup: vale o que já está na nuvem, sem duplicar, e a exclusão antiga não vai junto", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()), velho = SEMENTE(); velho["motograna:clientes"][0].nome = "Nome antigo"; const b = await abrir(velho); await ciclo(a); await ligar(a);
  await b.ev("excluirServico('s1')"); await b.quieto(); await ciclo(b); await ligar(b); await ciclo(a);
  assert.equal(a.json("extras.clientes")[0].nome, "Cliente Um"); assert.equal(b.json("extras.clientes")[0].nome, "Cliente Um"); assert.equal(b.json("extras.clientes").length, 1); assert.equal(a.json("extras.servicos").length, 1); assert.equal(b.json("extras.servicos").length, 1);
}));
test("ligar não desfaz um lançamento que outro aparelho editou, e a edição daqui ainda não enviada vale", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()); await ciclo(a); const m = srv.linhas("movimentacoes", "u1").find((l) => l.id === "m00002"); Object.assign(m, { valor: 77, updated_at: srv.ts() });
  a.ev("clearTimeout(timerSync)"); await ligar(a); assert.equal(a.json("movimentacoes.find(m => m.id === 'm00002').valor"), 77); assert.equal(a.json("extras.atendimentos")[0].valor, 77);
  const l = srv.linhas("movimentacoes", "u1").find((x) => x.id === "m00002"); assert.equal(Number(l.valor), 77); assert.deepEqual([l.origem_tipo, l.origem_id], ["servico", "a1"]);
  const p = srv.linhas("movimentacoes", "u1").find((x) => x.id === "m00003"); assert.deepEqual([p.origem_tipo, p.origem_id], ["produto", "mp1"]);
}));
test("parar: o aparelho e a conta mantêm tudo, nada mais é enviado; ligar de novo junta as mudanças", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()), b = await abrir(); await ciclo(a); await ligar(a); await ciclo(b); await ligar(b);
  a.ev("desligarNegocio()"); const n = srv.count("POST", "registros_negocio"), posts = srv.count("POST", "movimentacoes");
  a.ev("extras.clientes.push({ id: 'c2', nome: 'Novo', telefone: '', obs: '' }); salvarExtras('clientes')"); await a.quieto(); await ciclo(a, a);
  assert.equal(srv.count("POST", "registros_negocio"), n); assert.equal(srv.count("POST", "movimentacoes"), posts, "parar não reenvia lançamentos"); assert.equal(a.ev("contarPendencias()"), 0);
  b.ev("extras.servicos[0].preco = 60; salvarExtras('servicos')"); await b.quieto(); await ciclo(b); await ligar(a); await ciclo(b);
  assert.equal(a.json("extras.servicos")[0].preco, 60); assert.equal(b.json("extras.clientes").length, 2); igual(a, b);
}));
test("aparelho sem a opção (ou versão antiga) edita o lançamento e a ligação continua no servidor", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()), b = await abrir(); await ciclo(a); await ligar(a); await ciclo(b);
  b.ev("movimentacoes.find(m => m.id === 'm00002').valor = 65; gravarLista('movimentacoes')"); await b.quieto(); await ciclo(b, a);
  const l = srv.linhas("movimentacoes", "u1").find((x) => x.id === "m00002"); assert.deepEqual([Number(l.valor), l.origem_tipo, l.origem_id], [65, "servico", "a1"]); assert.equal(a.json("extras.atendimentos")[0].valor, 65);
}));
test("dados inválidos vindos do servidor são descartados; emoji cortado não trava o envio; fidelidade dos dois lados se junta", com(async (srv, abrir) => {
  srv.semear("registros_negocio", "u1", [{ lista: "clientes", id: "ruim", dados: { nome: 5 } }, { lista: "fidelidade", id: "programa", dados: { id: "programa", meta: 6, recompensa: "Da nuvem", extras: [{ id: "n1", meta: 3, recompensa: "N" }] } }]);
  const s = SEMENTE(); s["motograna:clientes"][0].obs = "oi \ud83d"; const a = await abrir(s); await ciclo(a); await ligar(a);
  assert.equal(a.json("extras.clientes").length, 1); assert.equal(naNuvem(srv, "clientes").find((l) => l.id === "c1").dados.obs, "oi "); assert.deepEqual(a.json("programaFidelidade"), { meta: 6, recompensa: "Da nuvem", extras: [{ id: "n1", meta: 3, recompensa: "N" }, { id: "x1", meta: 5, recompensa: "Barba" }] });
  assert.equal(a.ev("contarPendencias()"), 0);
}));
test("resposta perdida no meio do envio: tenta de novo e não duplica", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()); await ciclo(a); let quebrou = false; srv.depois = (r) => { if (!quebrou && r.metodo === "POST" && r.tabela === "registros_negocio") { quebrou = true; throw new TypeError("Failed to fetch"); } };
  await ligar(a); await ciclo(a); assert.ok(quebrou); assert.equal(a.ev("contarPendencias()"), 0); assert.equal(srv.linhas("registros_negocio", "u1").length, 12);
}));
test("a escolha é da conta: outra pessoa no mesmo aparelho escolhe de novo", com(async (srv, abrir) => {
  const a = await abrir(SEMENTE()); await ciclo(a); await ligar(a); const s = srv.usuario("u2");
  a.ev("sessao = " + JSON.stringify(s)); await a.ev("ativarSincronizacao()"); await a.ocioso(); assert.equal(a.ev("usuarioAtual()"), "u2"); assert.equal(a.ev("negocioLigado()"), false); assert.equal(srv.linhas("registros_negocio", "u2").length, 0);
}));
