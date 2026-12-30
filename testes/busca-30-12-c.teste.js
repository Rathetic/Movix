/* Busca de 30/12 (11ª): sincronização e cópias. App REAL no jsdom com Supabase SIMULADO. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), { SupabaseFake } = require("./_supabase_fake"), { appLogado, mov, veic } = require("./_app");
const PADRAO = veic("padrao", { tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", kmAtual: 0 });
const turno = (id, extra = {}) => ({ id, data: "2026-12-20", inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 150, entregas: 8, pausaMin: 0, registro: "manual", veiculoId: "padrao", ...extra });
const ganho = (id, turnoId) => mov(1, { id, valor: 150, data: "2026-12-20", origem: { tipo: "turno", id: turnoId } });

test("turnos feitos antes de entrar na conta: o veículo padrão sai e os turnos chegam à nuvem (plano com um veículo só)", async () => {
  const s = new SupabaseFake();
  s.semear("veiculos", "u1", [{ id: "v9", tipo: "Motocicleta", marca: "Honda", modelo: "CG", ano: 2020, placa: null, apelido: "CG", km_atual: 5000 }]);
  const existe = (id) => s.linhas("veiculos", "u1").some((v) => v.id === id);
  s.validadores.veiculos = (l) => (existe(l.id) ? null : "limite_veiculos_free");                    // gatilho da migration 005
  s.validadores.turnos = (l) => (!l.veiculo_id || existe(l.veiculo_id) ? null : "turnos_veiculo_fk");   // chave estrangeira do banco
  s.validadores.movimentacoes = (l) => (!l.turno_id || s.linhas("turnos", "u1").some((t) => t.id === l.turno_id) ? null : "movimentacoes_turno_fk");
  const a = await appLogado(s, "u1", { seed: { "motograna:veiculos": [PADRAO], "motograna:turnos": [turno("t1")], "motograna:movimentacoes": [ganho("g1", "t1")] } });
  try {
    await a.ocioso(); await a.sincronizarAgora(); await a.sincronizarAgora();
    assert.deepEqual(a.json("extras.veiculos.map((v) => v.id)"), ["v9"]);
    assert.equal(a.json("extras.turnos[0].veiculoId"), null, "turno preso a um veículo que não existe mais");
    assert.deepEqual([s.linhas("turnos", "u1").length, s.linhas("movimentacoes", "u1").length], [1, 1]);
    assert.equal(a.json("contarPendencias()"), 0);
  } finally { a.fechar(); }
});

test("remover cópia de turno leva junto o ganho da cópia e fica com o turno que tem ganho", async () => {
  const a = await appLogado(new SupabaseFake(), "u1", { sync: null, seed: { "motograna:veiculos": [PADRAO], "motograna:turnos": [turno("t0"), turno("t1"), turno("t2")], "motograna:movimentacoes": [ganho("g1", "t1"), ganho("g2", "t2")],
    "motograna:turnoFontes": [{ id: "t2", atividade: "entrega" }] } });
  try {
    a.ev("protegerAntes = async () => true"); await a.ev("removerCopias(detectarDuplicatas()[0])");
    assert.deepEqual(a.json("[extras.turnos.map((t) => t.id), movimentacoes.map((m) => m.id), extras.turnoFontes.length]"), [["t1"], ["g1"], 0]);
  } finally { a.fechar(); }
});

test("remover cópia de lançamento fica com o que está ligado à conta que se repete", async () => {
  const conta = { id: "c1", nome: "Aluguel", categoria: "Outros", valor: 11, dia: 5, inicio: "2026-12", feitos: { "2026-12": "p2" } };
  const a = await appLogado(new SupabaseFake(), "u1", { sync: null, seed: { "motograna:movimentacoes": [mov(1, { id: "p1" }), mov(1, { id: "p2" })], "motograna:contas": [conta] } });
  try {
    a.ev("protegerAntes = async () => true"); await a.ev("removerCopias(detectarDuplicatas()[0])");
    assert.deepEqual(a.json("movimentacoes.map((m) => m.id)"), ["p2"]);
  } finally { a.fechar(); }
});

test("restaurar um backup preventivo antigo não apaga as listas que ele não conhecia e traz a remuneração dele", async () => {
  const orc = { id: "o1", nome: "Ana", data: "2026-12-20", situacao: "aberto", validade: 7, deslocamento: 0, desconto: 0, total: 50, campos: [], itens: [{ nome: "Troca", qtd: 1, preco: 50 }] };
  const a = await appLogado(new SupabaseFake(), "u1", { sync: null, seed: { "motograna:movimentacoes": [mov(2)], "motograna:orcamentos": [orc], "motograna:remuneracao": { fixo: 90, porEntrega: 9 },
    "movix:backup-preventivo": { criadoEm: "2026-12-10T10:00:00.000Z", usuario: "u1", pacote: { app: "Movix", versao: 2, movimentacoes: [mov(1)], turnos: [], veiculos: [veic()], metaSemanal: 0, metaMensal: 0, remuneracao: { fixo: 40, porEntrega: 2 } } } } });
  try {
    assert.equal(a.json("extras.orcamentos.length"), 1, "o orçamento do teste é válido");
    a.ev("protegerAntes = async () => true; baixarJson = () => {}"); await a.ev("restaurarBackupPreventivo()");
    assert.deepEqual(a.json("[movimentacoes.map((m) => m.id), extras.orcamentos.length, remuneracao]"), [["m00001"], 1, { fixo: 40, porEntrega: 2 }]);
    assert.deepEqual(a.lsJson("motograna:remuneracao"), { fixo: 40, porEntrega: 2 });
  } finally { a.fechar(); }
});
