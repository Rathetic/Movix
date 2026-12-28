/* Ferramentas da profissão: serviços prontos, orçamento e contas do ofício. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, espera, RAIZ } = require("./_app");
const perfil = (profissao) => ({ profissao, modulos: {}, atualizadoEm: "2026-12-01T00:00:00.000Z" });
async function app(profissao, seed = {}, op = {}) { const a = await criarApp({ ...op, seed: { ...(profissao ? { "motograna:perfil": perfil(profissao) } : {}), ...seed } }); await espera(30);
  a.$ = (id) => a.w.document.getElementById(id); a.lista = (q) => [...a.w.document.querySelectorAll(q)];
  a.toque = async (el) => { el.click(); await a.quieto(); }; a.enviar = async (id) => { a.$(id).dispatchEvent(new a.w.Event("submit", { cancelable: true })); await a.quieto(); };
  a.botao = (t) => a.lista("#listaOrcamentos button").find((b) => b.textContent === t); a.ir = (r) => { a.w.location.hash = "#/" + r; a.w.dispatchEvent(new a.w.Event("hashchange")); return espera(20); };
  a.item = (n, nome, qtd, preco) => { const li = a.$("orItens").children[n]; [["nome", nome], ["qtd", qtd], ["preco", preco]].forEach(([k, v]) => { li.querySelector("[data-item=" + k + "]").value = v; }); };
  return a; }
const conta = (a, id, v) => a.json("fazerConta(" + JSON.stringify(id) + "," + JSON.stringify(v) + ")");
const reais = (t) => t.replace(/\u00a0/g, " ");

test("toda profissão tem campos, contas que existem e, para quem presta serviço, serviços sem repetir", async () => {
  const a = await app();
  const r = a.json(`Object.entries(PROFISSOES).map(([id, p]) => { const [campos, contas] = ofertaDaProfissao(id); return { id, transporte: p.grupo === "Transporte e entregas", campos: campos.map((c) => c[0]), contas, faltam: contas.filter((c) => !CONTAS_DO_OFICIO[c]), servicos: SERVICOS_PRONTOS[id] || [] }; })`);
  for (const p of r) {
    assert.deepEqual(p.faltam, [], p.id); assert.ok(p.contas.length >= 2 && p.campos.length >= 1, p.id);
    assert.equal(new Set(p.contas).size, p.contas.length, p.id); assert.equal(new Set(p.campos).size, p.campos.length, p.id);
    if (!p.transporte && p.id !== "outro") assert.ok(p.servicos.length >= 5, p.id);
    assert.equal(new Set(p.servicos.map((s) => s.toLowerCase())).size, p.servicos.length, p.id); assert.ok(p.servicos.every((s) => s.length <= 60));
  }
  assert.deepEqual(a.json("[...Object.keys(SERVICOS_PRONTOS), ...Object.keys(DA_PROFISSAO)].filter((id) => !PROFISSOES[id])"), []);
  assert.deepEqual(a.json("Object.keys(CONTAS_DO_OFICIO).filter((c) => !Object.keys(PROFISSOES).some((p) => ofertaDaProfissao(p)[1].includes(c)))"), []);
  assert.deepEqual(a.json("Object.values(PRESTADORES).flat().filter((x) => !SERVICOS_PRONTOS[x[0]].includes(x[4])).map((x) => x[0])"), [], "o exemplo dos campos está na lista");
  a.fechar();
});

test("contas: valores conferidos à mão", async () => {
  const a = await app(), linha = (id, v, n = 0) => { const r = conta(a, id, v); assert.ok(r.linhas, id + ": " + r.erro); return reais(r.linhas[n][1]); };
  assert.equal(linha("hora", { ganhar: 3000, gastos: 600, dias: 20, horas: 6 }), "R$ 30,00"); assert.equal(linha("hora", { ganhar: 3000, dias: 20, horas: 6 }, 1), "R$ 150,00");
  assert.equal(linha("pecas", { pecas: 100, ganho: 20, horas: 2, hora: 50 }), "R$ 220,00"); assert.equal(linha("pecas", { pecas: 100, ganho: 20, horas: 2, hora: 50 }, 3), "R$ 120,00"); assert.equal(linha("pecas", { horas: 2, hora: 50 }), "R$ 100,00");
  assert.equal(linha("metro", { largura: 4, altura: 2.5, vezes: 2, preco: 35 }), "R$ 700,00");
  assert.equal(linha("tinta", { largura: 14, altura: 2.5, vaos: 5, demaos: 2, rende: 10, preco: 30 }), "6 litros"); assert.equal(linha("tinta", { largura: 14, altura: 2.5, vaos: 5, demaos: 2, rende: 10, preco: 30 }, 2), "R$ 180,00");
  assert.equal(linha("piso", { largura: 4, comprimento: 5, sobra: 10, caixa: 2, preco: 60 }), "11 caixas ou placas"); assert.equal(linha("piso", { largura: 4, comprimento: 5, sobra: 10, caixa: 2, preco: 60 }, 3), "R$ 660,00"); assert.equal(linha("piso", { largura: 1, comprimento: 1, caixa: 2 }), "1 caixa ou placa");
  assert.equal(linha("concreto", { largura: 3, comprimento: 4, altura: 5, sobra: 10 }), "0,66 m³"); assert.equal(linha("energia", { watts: 1000, horas: 2, dias: 30, tarifa: 1 }), "R$ 60,00"); assert.equal(linha("corrente", { watts: 5500, volts: 220 }), "25 A");
  assert.equal(linha("receita", { ingredientes: 45, outros: 5, rende: 20, ganho: 100 }), "R$ 5,00"); assert.equal(linha("receita", { ingredientes: 45, outros: 5, rende: 20, ganho: 100 }, 2), "R$ 50,00");
  assert.equal(linha("venda", { custo: 30, ganho: 50, taxa: 10 }), "R$ 50,00"); assert.equal(linha("venda", { custo: 30, ganho: 50, taxa: 10 }, 2), "R$ 15,00");
  assert.equal(linha("atendimento", { preco: 50, produto: 5, taxa: 0, parte: 40, minutos: 30 }), "R$ 25,00"); assert.equal(linha("atendimento", { preco: 50, produto: 5, parte: 40, minutos: 30 }, 1), "R$ 50,00");
  assert.equal(linha("diaria", { valor: 180, ida: 20, comida: 16, horas: 9 }, 1), "R$ 16,00"); assert.equal(linha("pacote", { valor: 60, vezes: 8, desconto: 10 }), "R$ 432,00");
  assert.equal(linha("sinal", { total: 1000, sinal: 30, vezes: 3 }), "R$ 300,00"); assert.equal(linha("sinal", { total: 1000, sinal: 30, vezes: 3 }, 2), "3 de R$ 233,33 (a última, R$ 233,34)");
  assert.equal(linha("km", { km: 24, consumo: 12, litro: 6 }), "R$ 12,00"); assert.equal(linha("corrida", { valor: 25, km: 10, minutos: 30, consumo: 40, litro: 6 }), "R$ 23,50"); assert.equal(linha("corrida", { valor: 25, km: 10, minutos: 30, consumo: 40, litro: 6 }, 2), "R$ 47,00");
  assert.match(conta(a, "hora", { ganhar: 3000 }).erro, /Preencha: Dias/); assert.match(conta(a, "hora", { ganhar: -1, dias: 20, horas: 6 }).erro, /Confira/); assert.match(conta(a, "tinta", { largura: 1, altura: 1, vaos: 5, demaos: 2, rende: 10 }).erro, /maiores que a parede/);
  assert.match(conta(a, "venda", { custo: 1, ganho: 1, taxa: 100 }).erro, /menor que 100/); assert.match(conta(a, "pacote", { valor: 1, vezes: 1.5 }).erro, /inteiro/); a.fechar();
});

test("a tela muda com a profissão e a conta aparece enquanto a pessoa digita", async () => {
  const a = await app("pintor"); assert.equal(a.$("ferContas").children[0].textContent, "Quanta tinta comprar"); assert.ok(a.$("ferUsar").hidden);
  const por = (v) => Object.entries(v).forEach(([k, x]) => { const c = a.$("fer-" + k); c.value = x; c.dispatchEvent(new a.w.Event("input", { bubbles: true })); });
  por({ largura: 14, altura: 2.5, rende: 10 }); assert.match(a.$("ferResultado").textContent, /7 litros/);
  a.ev("abrirConta('metro')"); por({ largura: 4, altura: 3, preco: 35 }); a.$("ferUsar").click();
  assert.ok(a.$("recOrcamento").open); assert.equal(a.$("orItens").children.length, 1); assert.equal(reais(a.$("orTotal").textContent), "R$ 420,00");
  a.ev("abrirConta('km')"); por({ km: 24, consumo: 12, litro: 6 }); a.$("ferUsar").click(); assert.equal(reais(a.$("orTotal").textContent), "R$ 432,00");
  a.ev("definirPerfil({ profissao: 'mecanico', modulos: {} })"); assert.equal(a.$("ferContas").children[0].textContent, "Material + mão de obra"); assert.ok(a.lista("#orCampos label").some((l) => l.textContent === "Placa")); assert.match(a.$("listaProntos").textContent, /Troca de óleo/);
  a.ev("definirPerfil({ profissao: 'motoboy', modulos: {} })"); assert.ok(a.$("cardProntos").hidden); assert.equal(a.$("ferContas").children[0].textContent, "Esta corrida vale a pena?"); a.fechar();
  const b = await app(); assert.match(b.$("ferProfissao").textContent, /Escolha sua profissão/); assert.ok(b.$("cardProntos").hidden); assert.ok(b.$("ferContas").children.length >= 4); b.fechar();
});

test("serviços prontos: pede o preço, não repete e respeita o limite do plano", async () => {
  const a = await app("mecanico", { "motograna:servicos": [{ id: "s1", nome: "troca de óleo", preco: 90, ativo: true }] });
  assert.ok(!a.lista("#listaProntos li").some((l) => l.dataset.nome === "Troca de óleo"));
  const marcar = (nome, preco) => { const li = a.lista("#listaProntos li").find((l) => l.dataset.nome === nome); li.querySelector("[type=checkbox]").checked = true; li.querySelector("[type=checkbox]").dispatchEvent(new a.w.Event("change")); li.querySelector("[type=number]").value = preco; };
  await a.toque(a.$("btnAddProntos")); assert.match(a.$("mensagemProntos").textContent, /Marque/);
  marcar("Revisão", ""); await a.toque(a.$("btnAddProntos")); assert.match(a.$("mensagemProntos").textContent, /preço em Revisão/); assert.equal(a.lsJson("motograna:servicos").length, 1);
  a.ev("window.MovixPlanos = { ...(window.MovixPlanos || {}), podeCriar: (r, t) => ({ ok: t < 2, limite: 2, total: t, mensagem: 'LIMITE' }) }");
  marcar("Revisão", "200"); marcar("Suspensão", "300"); await a.toque(a.$("btnAddProntos")); assert.match(a.$("mensagemProntos").textContent, /LIMITE/); assert.equal(a.lsJson("motograna:servicos").length, 1, "nada pela metade");
  a.ev("window.MovixPlanos.podeCriar = () => ({ ok: true })"); await a.toque(a.$("btnAddProntos"));
  assert.deepEqual(a.lsJson("motograna:servicos").slice(1).map((s) => [s.nome, s.preco, s.ativo]), [["Revisão", 200, true], ["Suspensão", 300, true]]); assert.match(a.$("listaServicos").textContent, /Suspensão/); a.fechar();
});

test("orçamento: confere, salva, monta o texto, e aprovado vira horário e atendimento uma vez só", async () => {
  const a = await app("mecanico", { "motograna:clientes": [{ id: "c1", nome: "Ana Lima", telefone: "(31) 98888-7777" }] });
  const abertos = []; a.w.open = (u) => { abertos.push(u); };
  await a.enviar("formOrcamento"); assert.match(a.$("mensagemOrcamento").textContent, /nome do cliente/);
  a.$("orCliente").value = "ana lima"; await a.enviar("formOrcamento"); assert.match(a.$("mensagemOrcamento").textContent, /pelo menos um item/);
  a.item(0, "Pastilha", "2", "45.5"); a.$("btnOrItem").click(); a.item(1, "Mão de obra", "1", "100"); a.$("orDeslocamento").value = "10"; a.$("orDesconto").value = "500";
  await a.enviar("formOrcamento"); assert.match(a.$("mensagemOrcamento").textContent, /desconto é maior/); a.$("orDesconto").value = "1";
  a.lista("#orCampos input").find((e) => e.dataset.rotulo === "Placa").value = "ABC1D23"; a.$("orNegocio").value = "Oficina Z"; a.$("orNegocio").dispatchEvent(new a.w.Event("input"));
  await a.enviar("formOrcamento"); const o = a.lsJson("motograna:orcamentos")[0];
  assert.equal(o.total, 200); assert.equal(o.clienteId, "c1"); assert.equal(o.nome, "Ana Lima"); assert.deepEqual(o.campos, [["Placa", "ABC1D23"]]); assert.equal(o.situacao, "aberto"); assert.equal(a.lsJson("motograna:movimentacoes"), null, "não mexe em dinheiro");
  const texto = reais(a.ev("mensagemDoOrcamento(extras.orcamentos[0])"));
  for (const t of ["Oficina Z", "Placa: ABC1D23", "2 × Pastilha (R$ 45,50 cada): R$ 91,00", "Mão de obra: R$ 100,00", "Deslocamento: R$ 10,00", "Desconto: R$ 1,00", "*Total: R$ 200,00*", "Válido até"]) assert.ok(texto.includes(t), t);
  a.botao("Enviar no WhatsApp").click(); assert.match(abertos[0], /^https:\/\/wa\.me\/5531988887777\?text=/);
  await a.toque(a.botao("Aprovado")); a.botao("Marcar horário").click(); await espera(20); assert.equal(a.$("agCliente").value, "c1"); assert.equal(a.$("agPreco").value, "200");
  a.$("agHora").value = "10:00"; await a.enviar("formAgenda"); const h = a.lsJson("motograna:agenda")[0]; assert.equal(a.lsJson("motograna:orcamentos")[0].horarioId, h.id);
  await a.ir("ferramentas"); assert.match(a.$("listaOrcamentos").textContent, /marcado para/); assert.ok(!a.botao("Marcar horário"));
  a.botao("Registrar atendimento").click(); await espera(20); assert.equal(a.$("atendValor").value, "200"); await a.enviar("formAtendimento");
  assert.equal(a.lsJson("motograna:atendimentos").length, 1); assert.equal(a.lsJson("motograna:movimentacoes")[0].valor, 200); assert.match(a.$("listaOrcamentos").textContent, /atendimento registrado/); assert.ok(!a.botao("Registrar atendimento"));
  await a.ev("removerExtra('atendimentos', extras.atendimentos[0].id)"); await a.quieto(); assert.ok(a.botao("Registrar atendimento"), "excluiu o atendimento: volta a ficar em aberto"); a.fechar();
});

test("orçamento direto para Serviços; sair do formulário solta a ligação; editar e excluir", async () => {
  const base = { id: "o1", nome: "Beto", data: "2026-12-20", validade: 7, campos: [["Defeito", "não liga"]], itens: [{ nome: "Trocar tela", qtd: 1, preco: 300 }], deslocamento: 0, desconto: 50, total: 250, situacao: "aprovado" };
  const a = await app("tecnico_celular", { "motograna:orcamentos": [base, { ...base, id: "ruim", itens: [] }] }); assert.equal(a.json("extras.orcamentos.length"), 1);
  a.botao("Registrar atendimento").click(); await espera(20); assert.equal(a.$("atendNome").value, "Trocar tela"); assert.equal(a.$("atendPreco").value, "300"); assert.equal(a.$("atendDesconto").value, "50");
  await a.ir("inicio"); await a.enviar("formAtendimento"); assert.equal(a.lsJson("motograna:orcamentos")[0].atendimentoId, undefined, "saiu: não liga");
  a.ev("registrarDoOrcamento('o1')"); await espera(20); a.ev("liberarAtendimento()"); await a.enviar("formAtendimento"); assert.ok(a.lsJson("motograna:orcamentos")[0].atendimentoId);
  a.ev("editarOrcamento('o1')"); assert.equal(a.$("orCliente").value, "Beto"); assert.equal(a.lista("#orCampos input").find((e) => e.dataset.rotulo === "Defeito").value, "não liga"); a.item(0, "Trocar tela", "2", "300"); await a.enviar("formOrcamento");
  assert.equal(a.lsJson("motograna:orcamentos").length, 1); assert.equal(a.lsJson("motograna:orcamentos")[0].total, 550); assert.ok(a.lsJson("motograna:orcamentos")[0].atendimentoId);
  await a.toque(a.botao("Excluir")); assert.deepEqual(a.lsJson("motograna:orcamentos"), []); a.fechar();
});

test("orçamentos vão no backup, voltam na importação e não vão para a nuvem", async () => {
  const o = { id: "o1", nome: "Beto", data: "2026-12-20", validade: 7, campos: [], itens: [{ nome: "Aula", qtd: 1, preco: 60 }], deslocamento: 0, desconto: 0, total: 60, situacao: "aberto" };
  const a = await app("professor", { "motograna:orcamentos": [o] }), pacote = a.ev("JSON.stringify(montarPacoteBackup())"); assert.deepEqual(JSON.parse(pacote).orcamentos, [o]);
  assert.equal(a.ev("chaveQueSincroniza('motograna:orcamentos')"), false); a.fechar();
  const b = await app("professor"); b.ev("importarExtras(" + pacote + ")"); await b.quieto(); assert.deepEqual(b.json("extras.orcamentos"), [o]); b.fechar();
  for (const [f, t] of [["registro.js", '"orcamentos"'], ["backup-local.js", 'sufixo: "orcamentos"'], ["copias.js", 'orcamentos: "Orçamentos"']]) assert.ok(fs.readFileSync(path.join(RAIZ, f), "utf8").includes(t), f);
});

test("site e app Android iguais", () => { for (const f of ["ferramentas.js", "script.js", "agenda.js", "nav.js", "copias.js", "registro.js", "backup-local.js", "style.css", "sw.js"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), f); });
