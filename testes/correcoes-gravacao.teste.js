/* Correções de 22/12/2026, problema 3: sucesso só depois de gravar; na falha, nada muda (memória e aparelho). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { criarApp, veic, SEED_BASE } = require("./_app");

const D = "2026-12-01";
const novo = (seed = {}, o = {}) => criarApp({ seed: { ...SEED_BASE(), ...seed }, carregarSync: false, ...o });
const val = (a, campos) => Object.entries(campos).forEach(([id, v]) => { a.w.document.getElementById(id).value = String(v); });
const txt = (a, id) => a.w.document.getElementById(id).textContent;
const enviar = (a, form) => a.w.document.getElementById(form).dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true }));
const foto = (a) => { const o = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); o[k] = a.w.localStorage.getItem(k); } return o; };
const memoria = (a) => a.json("({ movimentacoes, extras, metaSemanal, metaMensal, remuneracao, programaFidelidade })");
// armazenamento cheio: recusa gravar as chaves que casam com o filtro (padrão: todas); os avisos ficam em _avisos
function encher(a, filtro = /./) {
  const P = a.w.Storage.prototype, set = P.setItem;
  P.setItem = function (k, v) { if (filtro.test(k)) throw new a.w.DOMException("cheio", "QuotaExceededError"); return set.call(this, k, v); };
  return () => { P.setItem = set; };
}
// registro editado leva a versão ("_v", para juntar abas) no FIM do texto; todo o resto tem de ser idêntico à memória
const semVersao = (t) => JSON.stringify(JSON.parse(t).map(({ _v, ...i }) => i));
const ouvir = (a) => a.ev("var _avisos = []; const _t = toast; toast = (x, e) => { if (x) _avisos.push({ x, erro: Boolean(e) }); _t(x, e); }");
const com = (fn, seed, o) => async () => { const a = await novo(seed, o); try { await fn(a); } finally { a.fechar(); } };
const atend = (id, extra = {}) => ({ id, servicoId: null, nome: "Corte", data: D, precoTabela: 50, desconto: 0, valor: 50, ...extra });
const ganhoDe = (tipo, id, valor, extra = {}) => ({ id: "g-" + id, descricao: "Ganho " + id, tipo: "ganho", categoria: "Serviço prestado", valor, data: D, origem: { tipo, id }, ...extra });
const trajeto = { kmInicial: 1000, kmFinal: 1100, consumo: 20, precoLitro: 6, dataCombustivel: D };
const abastecer = (a, o = {}) => { val(a, { kmCombDespesa: 1100, litrosCombDespesa: 5, valorAbastecimento: 30, dataAbastecimento: D, ...o }); enviar(a, "formAbastecimento"); };

/* ---------- Problema 3: falso sucesso ---------- */
const SEED_RICO = {
  "motograna:objetivos": [{ id: "o1", nome: "Moto", meta: 100, guardado: 20 }],
  "motograna:servicos": [{ id: "s1", nome: "Corte", preco: 50, ativo: true }], "motograna:clientes": [{ id: "k1", nome: "Ana" }],
  "motograna:atendimentos": [atend("a1", { recebido: false, clienteId: "k1", servicoId: "s1" })],
  "motograna:movimentacoes": [ganhoDe("servico", "a1", 50), ganhoDe("turno", "t1", 80), { id: "m1", descricao: "Lanche", tipo: "despesa", categoria: "Alimentação", valor: 10, data: D },
    { id: "d1", descricao: "Óleo", tipo: "despesa", categoria: "Manutenção veicular", valor: 40, data: D, origem: { tipo: "manutencao", id: "k9" } }],
  "motograna:manutencoes": [{ id: "k9", tipo: "Outra", descricao: "Óleo", valor: 40, km: 1000, data: D, veiculoId: "v1" }],
  "motograna:turnos": [{ id: "t1", data: D, inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 80, entregas: 4, pausaMin: 0, registro: "manual", veiculoId: "v1" },
    { id: "t2", data: D, inicio: "13:00", fim: "14:00", minutos: 60, ganhos: 15, entregas: 1, pausaMin: 0, registro: "manual", veiculoId: "v1" }],
  "motograna:fontes": [{ id: "f1", nome: "Empresa X", dataInicio: "2026-01-01", ativa: true, atividade: "entrega", tipo: "propria" }],
  "motograna:turnoFontes": [{ id: "t1", fonteId: "f1" }],
  "motograna:pagamentosFonte": [{ id: "p1", fonteId: "f1", valor: 30, data: D }],
  "motograna:perfil": { profissao: "outro", modulos: {} }
};
const ACOES = {
  "movimentação": (a) => { val(a, { descricao: "Bico", valor: 9, data: D }); enviar(a, "formMovimentacao"); },
  "criar objetivo": (a) => { val(a, { nomeObjetivo: "Viagem", metaObjetivo: 500 }); enviar(a, "formObjetivo"); },
  "guardar no cofrinho": (a) => a.ev("movimentarObjetivo('o1', 1, 40)"),
  "retirar do cofrinho": (a) => a.ev("movimentarObjetivo('o1', -1, 5)"),
  "excluir objetivo": (a) => a.ev("removerExtra('objetivos', 'o1')"),
  "cálculo de trajeto": (a) => { val(a, trajeto); a.w.document.getElementById("lancarCombustivel").checked = true; enviar(a, "formCombustivel"); },
  "abastecimento": (a) => abastecer(a),
  "despesa do veículo": (a) => { val(a, { despVeicValor: 12, despVeicData: D }); enviar(a, "formDespesaVeiculo"); },
  "manutenção": (a) => { val(a, { tipoManut: "Pneus", descManut: "Traseiro", valorManut: 80, kmManut: 1100, dataManut: D }); enviar(a, "formManutencao"); },
  "excluir manutenção": (a) => a.ev("removerExtra('manutencoes', 'k9')"),
  "excluir pelo Financeiro": (a) => a.w.document.querySelector("#listaHistorico .btn-excluir[data-id=d1]").click(),
  "turno manual": (a) => { val(a, { dataTurno: D, inicioTurno: "08:00", fimTurno: "10:00", ganhosTurno: 50, entregasTurno: 2 }); enviar(a, "formTurno"); },
  "excluir turno": (a) => a.ev("removerExtra('turnos', 't1')"),
  "lançar ganho do turno": (a) => a.ev("lancarGanhoDoHistorico(extras.turnos[1])"),
  "cadastrar veículo": (a) => { val(a, { apelidoVeic: "Carro", tipoVeic: "Carro" }); enviar(a, "formVeiculo"); },
  "hodômetro": (a) => { val(a, { kmHodometro: 1500 }); enviar(a, "formHodometro"); },
  "serviço": (a) => { val(a, { servicoNome: "Barba", servicoPreco: 20 }); enviar(a, "formServico"); },
  "excluir serviço": (a) => a.ev("excluirServico('s1')"),
  "desativar serviço": (a) => a.ev("alternarServico('s1')"),
  "atendimento": (a) => { val(a, { atendServico: "__avulso", atendNome: "Extra", atendPreco: 30, atendDesconto: 0, atendValor: 30, atendData: D }); enviar(a, "formAtendimento"); },
  "excluir atendimento": (a) => a.ev("excluirAtendimento('a1')"),
  "marcar recebido": (a) => a.ev("marcarAtendimentoRecebido('a1')"),
  "cliente": (a) => { val(a, { clienteNome: "Beto" }); enviar(a, "formCliente"); },
  "excluir cliente": (a) => a.ev("excluirCliente('k1')"),
  "fonte": (a) => { val(a, { fonteNome: "Loja Y", fonteInicio: D }); enviar(a, "formFonte"); },
  "plataforma": (a) => a.ev("adicionarFontePredefinida(FONTES_PREDEFINIDAS[0].codigo)"),
  "desativar fonte": (a) => a.ev("alternarFonte('f1')"),
  "fonte padrão": (a) => a.ev("tornarFontePadrao('f1')"),
  "pagamento": (a) => { a.ev("renderizarRecebimentos()"); val(a, { pagFonte: "f1", pagValor: 11, pagData: D }); enviar(a, "formPagamentoFonte"); },
  "excluir pagamento": (a) => a.ev("excluirPagamentoFonte('p1')"),
  "fidelidade": (a) => { val(a, { fidMeta: 7, fidRecompensa: "Corte grátis" }); enviar(a, "formFidelidade"); },
  "meta semanal": (a) => { val(a, { campoMeta: 700 }); a.ev("aoSalvarMeta()"); },
  "meta mensal": (a) => { val(a, { campoMetaMensal: 900 }); a.ev("aoSalvarMetaMensal()"); },
  "remuneração": (a) => { val(a, { ganhoFixoTurno: 10, valorEntregaTurno: 2 }); a.ev("aoSalvarRemuneracao()"); }
};
for (const [nome, agir] of Object.entries(ACOES)) {
  test("gravação: " + nome + " com armazenamento cheio só mostra erro e não muda nada; com espaço, grava", com(async (a) => {
    ouvir(a);
    const antes = foto(a), mem = memoria(a), liberar = encher(a);
    agir(a); await a.quieto();
    liberar();
    const avisos = a.json("_avisos");
    assert.ok(avisos.length > 0, "nenhum aviso");
    assert.deepEqual(avisos.filter((v) => !v.erro), [], "aviso de sucesso");
    assert.match(avisos.at(-1).x, /não foi possível/i);
    assert.deepEqual(foto(a), antes, "aparelho mudou"); assert.deepEqual(memoria(a), mem, "memória mudou");
    a.ev("_avisos = []");                            // com espaço de novo: a mesma ação funciona e fica gravada
    agir(a); await a.quieto();
    assert.deepEqual(a.json("_avisos").filter((v) => v.erro), []);
    assert.notDeepEqual(foto(a), antes);
    a.json("NOMES_LISTAS()").forEach((n) => { const t = a.ls(a.json("chaveDaLista('" + n + "')")); if (t !== null) assert.equal(semVersao(t), a.ev("JSON.stringify(listaDaMemoria('" + n + "'))"), n); });
  }, SEED_RICO));
}
// falha na SEGUNDA lista da mesma operação: a primeira volta atrás
for (const [nome, chave] of [["abastecimento", /movimentacoes/], ["manutenção", /movimentacoes/], ["atendimento", /movimentacoes/], ["excluir manutenção", /motograna:movimentacoes/], ["excluir atendimento", /motograna:movimentacoes/],
  ["excluir pelo Financeiro", /motograna:movimentacoes/], ["excluir turno", /motograna:movimentacoes/], ["excluir cliente", /motograna:atendimentos/], ["excluir serviço", /motograna:atendimentos/]]) {
  test("gravação pela metade: " + nome + " desfaz a parte já gravada", com(async (a) => {
    ouvir(a);
    const antes = foto(a), mem = memoria(a), liberar = encher(a, chave);
    ACOES[nome](a); await a.quieto();
    liberar();
    assert.ok(a.json("_avisos").every((v) => v.erro), JSON.stringify(a.json("_avisos")));
    assert.deepEqual(foto(a), antes); assert.deepEqual(memoria(a), mem);
    ACOES[nome](a); await a.quieto();                                  // repetir depois de liberar espaço funciona, sem duplicar
    assert.equal(a.json("_avisos.at(-1).erro"), false);
  }, SEED_RICO));
}
test("gravação: armazenamento que aceita e descarta não vira sucesso", com(async (a) => {
  ouvir(a); a.w.Storage.prototype.setItem = () => {};
  ACOES["criar objetivo"](a); await a.quieto();
  assert.ok(a.json("_avisos").every((v) => v.erro)); assert.equal(a.json("extras.objetivos.length"), 1);
}, SEED_RICO));
test("gravação: armazenamento bloqueado (leitura e escrita) não vira sucesso", com(async (a) => {
  ouvir(a); const P = a.w.Storage.prototype; P.setItem = P.getItem = P.removeItem = () => { throw new Error("bloqueado"); };
  ACOES["guardar no cofrinho"](a); await a.quieto();
  assert.ok(a.json("_avisos").every((v) => v.erro)); assert.equal(a.json("extras.objetivos[0].guardado"), 20);
}, SEED_RICO));
test("gravação: falha não desfaz o que outra aba gravou", com(async (a) => {
  const outra = [...SEED_RICO["motograna:objetivos"], { id: "o2", nome: "Outra aba", meta: 9, guardado: 1 }];
  a.w.localStorage.setItem("motograna:objetivos", JSON.stringify(outra));
  const liberar = encher(a); ACOES["guardar no cofrinho"](a); await a.quieto(); liberar();
  assert.deepEqual(a.lsJson("motograna:objetivos"), outra);
  ACOES["guardar no cofrinho"](a); await a.quieto();
  assert.deepEqual(a.lsJson("motograna:objetivos").map((o) => [o.id, o.guardado]), [["o1", 60], ["o2", 1]]);
}, SEED_RICO));
test("gravação: o formulário continua preenchido depois da falha", com(async (a) => {
  const liberar = encher(a); ACOES["movimentação"](a); await a.quieto(); liberar();
  assert.equal(a.w.document.getElementById("descricao").value, "Bico"); assert.match(txt(a, "mensagemErro"), /não foi possível/i);
}, SEED_RICO));
test("turno ao vivo: iniciar sem conseguir gravar avisa que ele pode se perder", com(async (a) => {
  ouvir(a); const liberar = encher(a); a.ev("aoClicarTurnoPrincipalAgora()"); await a.quieto(); liberar();
  assert.equal(a.json("_avisos.at(-1).erro"), true); assert.equal(a.json("turnoAtual"), null);
}, SEED_RICO));
test("importação de backup sem espaço: erro claro e nada importado", com(async (a) => {
  ouvir(a);
  const pacote = { movimentacoes: [{ id: "n1", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 5, data: D }], metaMensal: 300, objetivos: [{ id: "o9", nome: "N", meta: 5, guardado: 0 }] };
  const antes = foto(a), mem = memoria(a), liberar = encher(a, /motograna:movimentacoes/);
  a.w._arq = new a.w.File([JSON.stringify(pacote)], "b.json"); a.ev("importarBackup(_arq)");
  for (let i = 0; i < 100 && !a.json("_avisos.length"); i++) await a.espera(10);
  liberar();
  assert.ok(a.json("_avisos").every((v) => v.erro)); assert.deepEqual(memoria(a), mem); assert.deepEqual(foto(a), antes);
}, SEED_RICO));

