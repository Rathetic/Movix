/* Confortos de uso (conforto.js) e as melhorias de 26/12: preenchem campos e mostram dados, sem gravar nada sozinhos. App REAL no jsdom. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { criarApp, espera, mov, RAIZ } = require("./_app");
const $ = (a, id) => a.w.document.getElementById(id);
const tocar = (a, pai, texto) => { const b = [...pai.querySelectorAll("button, a")].find((x) => x.textContent.trim() === texto); assert.ok(b, "sem o botão " + texto); b.click(); return b; };
async function app(seed) { const a = await criarApp({ seed: seed || {} }); a.w.HTMLElement.prototype.scrollIntoView = () => {}; await espera(30); return a; }

test("Hoje e Ontem preenchem a data e não registram nada", async () => {
  const a = await app(), antes = a.ev("movimentacoes.length"), grupo = $(a, "data").nextElementSibling;
  tocar(a, grupo, "Ontem"); assert.equal($(a, "data").value, a.ev("deslocar(dataParaTexto(new Date()), -1)"));
  tocar(a, grupo, "Hoje"); assert.equal($(a, "data").value, a.ev("dataParaTexto(new Date())"));
  assert.equal(a.ev("movimentacoes.length"), antes); a.fechar();
});
test("a categoria começa na última lançada à mão, por tipo", async () => {
  const a = await app(); a.ev("atualizarCategorias()");
  const cats = a.json("[...campoCategoria.options].map((o) => o.value)"), alvo = cats[2];
  a.ev("movimentacoes.push({ id: 'x1', tipo: tipoSelecionado(), descricao: 'a', categoria: " + JSON.stringify(alvo) + ", valor: 5, data: '2026-12-26', criadoEm: 1 }); campoCategoria.replaceChildren(); atualizarCategorias()");
  assert.equal(a.ev("campoCategoria.value"), alvo); a.fechar();
});
test("telefone bonito só na tela; número estranho fica como foi digitado", async () => {
  const a = await app(), t = (x) => a.ev("telefoneBonito(" + JSON.stringify(x) + ")");
  assert.equal(t("11988887777"), "(11) 98888-7777"); assert.equal(t("1133334444"), "(11) 3333-4444");
  assert.equal(t("+351 912 345 678"), "+351 912 345 678"); assert.equal(t("123"), "123"); assert.equal(t(""), ""); assert.equal(t(undefined), ""); a.fechar();
});
test("clientes: busca sem acento, por número com traço, e ordem por gasto", async () => {
  const a = await app();
  a.ev("extras.clientes = [{ id: 'c1', nome: 'José Ágil', telefone: '11988887777', obs: '' }, { id: 'c2', nome: 'Bia', telefone: '21977776666', obs: '' }]; extras.atendimentos = [{ id: 'a1', servicoId: null, nome: 'Corte', valor: 90, data: '2026-12-20', clienteId: 'c1', recebido: true }]; renderizarClientes()");
  const nomes = () => [...$(a, "listaClientes").querySelectorAll(".item strong")].map((e) => e.textContent.trim());
  const buscar = (v) => { $(a, "buscaCliente").value = v; a.ev("renderizarClientes()"); return nomes(); };
  assert.deepEqual(buscar("jose agil"), ["José Ágil"]); assert.deepEqual(buscar("98888-7777"), ["José Ágil"]); assert.deepEqual(buscar("(21) 97777"), ["Bia"]); assert.deepEqual(buscar("zz9"), []);
  assert.deepEqual(buscar(""), ["Bia", "José Ágil"]);
  $(a, "ordemClientes").value = "gasto"; a.ev("renderizarClientes()"); assert.deepEqual(nomes(), ["José Ágil", "Bia"]); a.fechar();
});
test("cofrinho: atalho soma no campo sem guardar; ritmo e edição conferem", async () => {
  const a = await app();
  a.ev("extras.objetivos = [{ id: 'o1', nome: 'Moto', meta: 1000, guardado: 100 }]; renderizarObjetivos()");
  const caixa = $(a, "listaObjetivos"), campo = caixa.querySelector("input");
  tocar(a, caixa, "+ R$ 100"); tocar(a, caixa, "+ R$ 50"); assert.equal(Number(campo.value), 150);
  assert.match(caixa.querySelector(".cof-ritmo").textContent, /faltam 6 meses/); assert.equal(a.ev("extras.objetivos[0].guardado"), 100);
  assert.match(a.ev("EDITORES.objetivos.conferir({ nome: '', meta: 5 })"), /nome/); assert.match(a.ev("EDITORES.objetivos.conferir({ nome: 'x', meta: 0 })"), /maior que zero/);
  a.ev("EDITORES.objetivos.gravar(extras.objetivos[0], { nome: 'Moto nova', meta: 1200.5 })");
  assert.deepEqual(a.json("extras.objetivos[0]"), { id: "o1", nome: "Moto nova", meta: 1200.5, guardado: 100 }); a.fechar();
});
test("agenda: hora de término e sugestão da próxima hora livre", async () => {
  const a = await app();
  assert.equal(a.ev("horaDoFim({ hora: '10:00', minutos: 45 })"), "10:45"); assert.equal(a.ev("horaDoFim({ hora: '23:40', minutos: 30 })"), "00:10");
  a.ev("diaDaAgenda = '2099-01-05'; $('agHora').value = ''; sugerirHora()"); assert.equal($(a, "agHora").value, "", "dia futuro vazio não inventa hora");
  a.ev("extras.agenda = [{ id: 'h1', data: '2099-01-05', hora: '09:00', minutos: 60, nome: 'Corte', preco: 1 }]; sugerirHora()"); assert.equal($(a, "agHora").value, "10:00");
  a.ev("$('agHora').value = '15:00'; sugerirHora()"); assert.equal($(a, "agHora").value, "15:00", "não troca a hora que a pessoa escolheu"); a.fechar();
});
test("marcar de novo só preenche: a data fica em branco e nada é marcado", async () => {
  const a = await app();
  a.ev("extras.agenda = [{ id: 'h1', data: '2026-12-20', hora: '09:00', minutos: 30, nome: 'Corte', preco: 45, quem: 'Leo', atendimentoId: 'x' }]; marcarDeNovo(extras.agenda[0])");
  assert.equal($(a, "agData").value, ""); assert.equal($(a, "agHora").value, "09:00"); assert.equal(Number($(a, "agPreco").value), 45); assert.equal(a.ev("extras.agenda.length"), 1); a.fechar();
});
test("frete vira ganho só depois de confirmar", async () => {
  const a = await app(), n = a.ev("movimentacoes.length");
  a.ev("prepararGanho({ descricao: 'Frete • 12 km', categoria: 'Corrida particular', valor: 80 })");
  assert.equal(a.ev("tipoSelecionado()"), "ganho"); assert.equal(Number($(a, "valor").value), 80); assert.equal(a.ev("movimentacoes.length"), n); a.fechar();
});
test("gráfico: os totais batem com as barras", async () => {
  const a = await app({ "motograna:movimentacoes": [mov(1), mov(2), mov(3)] }); a.ev("desenharGrafico()");
  const d = a.json("dadosGrafico()"), soma = (k) => d.reduce((s, x) => s + x[k], 0);
  const box = $(a, "resumoGrafico"); assert.equal(box.hidden, d.length === 0);
  if (d.length) assert.equal(box.children[0].lastElementChild.textContent, a.ev("formatarMoeda(" + soma("g") + ")")); a.fechar();
});
test("senha: mostrar e ocultar, e volta a ficar oculta ao enviar", async () => {
  const a = await app(), c = $(a, "authSenha"), b = c.parentElement.querySelector("button");
  b.click(); assert.equal(c.type, "text"); b.click(); assert.equal(c.type, "password"); b.click();
  c.form.addEventListener("submit", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }); c.form.dispatchEvent(new a.w.Event("submit", { cancelable: true, bubbles: true }));
  assert.equal(c.type, "password"); a.fechar();
});
test("backup: a data só aparece depois de exportar", async () => {
  const a = await app(); assert.match($(a, "ultimoBackup").textContent, /Nenhum arquivo/); a.ev("anotarBackup()");
  assert.ok($(a, "ultimoBackup").textContent.includes(a.ev("formatarData(dataParaTexto(new Date()))"))); a.fechar();
});
test("alertas levam à tela certa e o lembrete vencido abre a manutenção preenchida", async () => {
  const a = await app(), html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  for (const [rota, alvo] of Object.values(a.json("DESTINO_DO_ALERTA"))) {
    const r = rota.slice(2); assert.ok(html.includes((r.includes("/") ? 'data-aba-area="' : 'data-pagina="') + r + '"'), r); if (alvo) assert.ok($(a, alvo), alvo);
  }
  const tipo = $(a, "tipoManut").options[1].value;
  a.ev("prepararManutencao({ tipo: " + JSON.stringify(tipo) + ", descricao: " + JSON.stringify(tipo) + " })");
  assert.equal($(a, "tipoManut").value, tipo); assert.equal(a.ev("extras.manutencoes.length"), 0); a.fechar();
});
test("a cópia do app Android acompanha o site", () => {
  for (const f of ["conforto.js", "script.js", "agenda.js", "frete.js", "editar.js", "contas.js", "style.css", "sw.js"]) assert.equal(fs.readFileSync(path.join(RAIZ, f), "utf8"), fs.readFileSync(path.join(RAIZ, "www", f), "utf8"), f);
});
