/* =====================================================
   Movix – contas que se repetem (aluguel, internet, parcelas)
   Conta: { id, nome, categoria, valor, dia (1 a 31), inicio "AAAA-MM", vezes? (parcelas), feitos: { "AAAA-MM": id do lançamento | "pulado" } }.
   Fica em "motograna:contas" (aparelho, backup e, com a sincronização ligada, na conta da pessoa, junto com as movimentações).

   REGRAS
     • Nada é lançado sozinho: todo mês a conta aparece e a pessoa toca em Lançar, conferindo valor e data. O que ela confirma vira uma
       movimentação comum (despesa), com a categoria da conta: pessoal continua fora do lucro do trabalho, como sempre.
     • Um mês está lançado enquanto a movimentação dele existir. Excluiu a movimentação, o mês volta a ficar em aberto.
     • O primeiro lançamento de cada mês tem id fixo (conta + mês): dois aparelhos que lançam o mesmo mês não somam duas vezes.
     • Mudar a conta vale para os próximos meses. Excluir a conta não mexe no que já foi lançado.
     • Dia 29, 30 ou 31 em mês mais curto: vence no último dia do mês.
   Carregado depois do script.js, do sync.js e do editar.js.
   ===================================================== */
const PULADO = "pulado", RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MESES_ATRAS = 12;                  // em aberto há mais tempo que isso não aparece mais
const CATEGORIAS_DE_CONTA = CATEGORIAS.despesa.filter((c) => !CATEGORIAS_VEICULO.includes(c) || CATEGORIAS_OUTRAS_VEICULO.includes(c));   // combustível e manutenção têm registro próprio
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
let mesAberto = null;                    // "idDaConta|AAAA-MM" com o valor e a data à mostra

const somarMeses = (mes, n) => { const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5)) - 1 + n; return String(Math.floor(t / 12)).padStart(4, "0") + "-" + String((t % 12) + 1).padStart(2, "0"); };
const distanciaEmMeses = (de, ate) => (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(ate.slice(5)) - Number(de.slice(5));
const nomeDoMes = (mes) => MESES[Number(mes.slice(5)) - 1] + (mes.slice(0, 4) === dataParaTexto(new Date()).slice(0, 4) ? "" : " de " + mes.slice(0, 4));
const vencimentoEm = (conta, mes) => mes + "-" + String(Math.min(conta.dia, new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0).getDate())).padStart(2, "0");
const idDoLancamento = (conta, mes) => conta.id.slice(0, 50) + "-" + mes.replace("-", "");
const ultimoMes = (conta) => (conta.vezes ? somarMeses(conta.inicio, conta.vezes - 1) : "9999-12");
const parcelaDe = (conta, mes) => (conta.vezes ? " " + (distanciaEmMeses(conta.inicio, mes) + 1) + "/" + conta.vezes : "");
function situacaoDoMes(conta, mes, ids = new Set(movimentacoes.map((m) => m.id))) {
  const feito = conta.feitos[mes];
  return ids.has(idDoLancamento(conta, mes)) || (feito && ids.has(feito)) ? "lancado" : feito === PULADO ? "pulado" : "aberto";
}
// Conta parcelada: quantas ainda faltam lançar. O que ficou para trás há mais de MESES_ATRAS conta como resolvido, como na lista.
function parcelasQueFaltam(conta, ids) {
  const fim = ultimoMes(conta), limite = somarMeses(dataParaTexto(new Date()).slice(0, 7), -MESES_ATRAS);
  let faltam = 0;
  for (let mes = conta.inicio > limite ? conta.inicio : limite; mes <= fim; mes = somarMeses(mes, 1)) if (situacaoDoMes(conta, mes, ids) === "aberto") faltam++;
  return faltam;
}
const textoFaltam = (n) => (n === 1 ? "Falta 1 parcela" : "Faltam " + n + " parcelas");
// Meses em aberto até o mês atual, do vencimento mais antigo ao mais novo
function contasEmAberto() {
  const atual = dataParaTexto(new Date()).slice(0, 7), ids = new Set(movimentacoes.map((m) => m.id)), lista = [];
  extras.contas.forEach((conta) => {
    const primeiro = somarMeses(atual, -MESES_ATRAS), fim = ultimoMes(conta) < atual ? ultimoMes(conta) : atual;
    for (let mes = conta.inicio > primeiro ? conta.inicio : primeiro; mes <= fim; mes = somarMeses(mes, 1))
      if (situacaoDoMes(conta, mes, ids) === "aberto") lista.push({ conta, mes, vence: vencimentoEm(conta, mes) });
  });
  return lista.sort((a, b) => a.vence.localeCompare(b.vence) || a.conta.nome.localeCompare(b.conta.nome));
}

// Virada do mês: as do mês que vem que já vencem até "limite" (a do dia 1º aparece no fim do mês anterior, no Início e na lista)
const DIAS_DE_AVISO = 3;
const limiteDoAviso = () => { const d = new Date(); d.setDate(d.getDate() + DIAS_DE_AVISO); return dataParaTexto(d); };
function contasDaVirada(limite = limiteDoAviso()) {
  const mes = limite.slice(0, 7);
  if (mes <= dataParaTexto(new Date()).slice(0, 7)) return [];
  return extras.contas.filter((c) => c.inicio <= mes && ultimoMes(c) >= mes && vencimentoEm(c, mes) <= limite && situacaoDoMes(c, mes) === "aberto")
    .map((conta) => ({ conta, mes, vence: vencimentoEm(conta, mes) })).sort((a, b) => a.vence.localeCompare(b.vence) || a.conta.nome.localeCompare(b.conta.nome));
}

/* ---------- 1. Cadastrar e editar ---------- */
function erroDaConta({ nome, categoria, valor, dia, vezes }, atual) {
  return !nome ? "Dê um nome à conta." : !CATEGORIAS_DE_CONTA.includes(categoria) && !(atual && atual.categoria === categoria) ? "Escolha a categoria."
    : !Number.isFinite(valor) || !(arred(valor) > 0) ? "Informe um valor maior que zero." : !Number.isInteger(dia) || dia < 1 || dia > 31 ? "O dia do vencimento vai de 1 a 31."
    : vezes !== undefined && (!Number.isInteger(vezes) || vezes < 1 || vezes > 480) ? "O número de parcelas vai de 1 a 480. Deixe em branco se não tem fim." : "";
}
const erroDasPagas = (pagas, vezes) => (!pagas ? "" : !Number.isInteger(pagas) || pagas < 0 ? "Parcelas já pagas: use um número inteiro." : !vezes ? "Para informar as já pagas, diga também o total de parcelas." : pagas >= vezes ? "As parcelas já pagas precisam ser menos que o total." : "");
const numeroOuNada = (v) => (v === "" || Number.isNaN(v) ? undefined : Number(v));
async function aoCadastrarConta(ev) {
  ev.preventDefault();
  const msg = (t) => aviso("mensagemConta", t, true);
  const dados = { nome: $("contaNome").value.trim().slice(0, 50), categoria: $("contaCategoria").value, valor: valorCampo("contaValor"), dia: Number($("contaDia").value), vezes: numeroOuNada($("contaVezes").value.trim()) }, pagas = numeroInvalido($("contaPagas")) ? -1 : numeroOuNada($("contaPagas").value.trim()) || 0;
  const erro = erroDaConta(dados) || erroDasPagas(pagas, dados.vezes), primeiro = $("contaInicio").value;
  if (erro) return msg(erro);
  if (!RE_MES.test(primeiro)) return msg("Escolha o primeiro mês.");
  if (extras.contas.some((c) => c.nome.toLowerCase() === dados.nome.toLowerCase()) && !confirm("Você já tem uma conta chamada " + dados.nome + ". Cadastrar outra?")) return;
  const atual = dataParaTexto(new Date()).slice(0, 7), feitos = {};      // começou antes de hoje: os meses que já passaram podem ficar de fora
  const inicio = somarMeses(primeiro, -pagas), limite = somarMeses(atual, -MESES_ATRAS);       // parcelas já pagas contam na numeração, sem virar lançamento
  for (let mes = inicio > limite ? inicio : limite; mes < primeiro; mes = somarMeses(mes, 1)) feitos[mes] = PULADO;
  if (primeiro < atual && confirm("Esta conta começou antes deste mês. Os meses anteriores já estão resolvidos?\n\nOK: mostrar só de " + nomeDoMes(atual) + " em diante.\nCancelar: mostrar também os anteriores, para lançar."))
    for (let mes = primeiro; mes < atual; mes = somarMeses(mes, 1)) feitos[mes] = PULADO;
  $("btnCadastrarConta").disabled = true;
  if (dados.vezes === undefined) delete dados.vezes;
  const falha = await gravarOuDesfazer(() => { extras.contas.push({ id: gerarId(), ...dados, valor: arred(dados.valor), inicio, feitos }); salvarExtras("contas"); });
  $("btnCadastrarConta").disabled = false;
  if (falha) return msg(falha);
  ["contaNome", "contaValor", "contaDia", "contaVezes", "contaPagas"].forEach((id) => { $(id).value = ""; });
  aviso("mensagemConta", "Conta cadastrada. Ela aparece aqui todo mês para você lançar.", false);
  atualizarTela();
}
EDITORES.contas = {
  titulo: "Editar conta que se repete",
  campos: (c) => [entradaTexto("nome", "Nome", c.nome, { max: 50 }),
    { nome: "categoria", rotulo: "Categoria", tipo: "select", valor: c.categoria, opcoes: [...new Set([...CATEGORIAS_DE_CONTA, c.categoria])] },
    entradaNumero("valor", "Valor (R$), para os próximos lançamentos", c.valor), entradaNumero("dia", "Dia do vencimento", c.dia, "1"),
    entradaNumero("vezes", "Parcelas, contando do primeiro mês (em branco: sem fim)", c.vezes, "1")],
  conferir: (v, c) => erroDaConta({ ...v, vezes: numeroOuNada(v.vezes) }, c),
  gravar(c, v) {
    Object.assign(c, { nome: v.nome, categoria: v.categoria, valor: arred(v.valor), dia: v.dia });
    if (Number.isFinite(v.vezes)) c.vezes = v.vezes; else delete c.vezes;
    salvarExtras("contas");
  }
};

/* ---------- 2. Lançar e pular o mês ---------- */
async function lancarConta(id, mes, valor, data) {
  const conta = extras.contas.find((c) => c.id === id);
  if (!conta || situacaoDoMes(conta, mes) === "lancado") return "Este mês já foi lançado.";
  if (!Number.isFinite(valor) || !(arred(valor) > 0)) return "Informe um valor maior que zero.";
  if (!RE_DATA.test(data)) return "Informe a data.";
  const fixo = idDoLancamento(conta, mes), novoId = conta.feitos[mes] && conta.feitos[mes] !== PULADO ? gerarId() : fixo;      // lançado e excluído antes: id novo
  const falha = await gravarOuDesfazer(() => {
    movimentacoes.push({ id: novoId, descricao: cortar(conta.nome + parcelaDe(conta, mes), 60), tipo: "despesa", categoria: conta.categoria, valor: arred(valor), data });
    salvarDados();
    conta.feitos = { ...conta.feitos, [mes]: novoId };
    salvarExtras("contas");
  });
  if (falha) return falha;
  mesAberto = null;
  atualizarTela();
  const resta = conta.vezes ? parcelasQueFaltam(conta) : 0;
  toast(conta.nome + parcelaDe(conta, mes) + ": " + formatarMoeda(arred(valor)) + " lançados no Financeiro." + (conta.vezes ? " " + (resta ? textoFaltam(resta) + "." : "Era a última parcela. 🎉") : ""));
  return "";
}
async function marcarPulado(id, mes, pular) {
  const conta = extras.contas.find((c) => c.id === id);
  if (!conta) return;
  const falha = await gravarOuDesfazer(() => { const f = { ...conta.feitos }; if (pular) f[mes] = PULADO; else delete f[mes]; conta.feitos = f; salvarExtras("contas"); });
  if (falha) return toast(falha, true);
  mesAberto = null;
  atualizarTela();
  // mês que já passou não tem "Não pular" na lista: o toque errado se desfaz aqui
  if (pular) toastComBotao(conta.nome + parcelaDe(conta, mes) + ": " + nomeDoMes(mes) + " pulado.", "Desfazer", () => marcarPulado(id, mes, false));
}

/* ---------- 3. Tela ---------- */
function botaoDaConta(texto, classe, rotulo, fn) {
  const b = el("button", classe, texto);
  b.type = "button";
  b.setAttribute("aria-label", rotulo);
  b.addEventListener("click", fn);
  return b;
}
// O nome do rascunho leva o valor sugerido: se a conta for editada com o formulário aberto, vale a sugestão nova
function formularioDoMes({ conta, mes, vence }) {
  const f = el("form", "conta-lancar"), hoje = dataParaTexto(new Date()), campo = (rotulo, tipo, valor) => {
    const d = el("div"), r = el("label", "", rotulo), e = el("input");
    e.type = tipo; e.value = valor; e.id = "conta-" + tipo; r.htmlFor = e.id; e.dataset.rascunho = ["conta", conta.id, mes, tipo, valor].join(":");
    if (tipo === "number") { campoNumero(e); e.inputMode = "decimal"; }
    d.append(r, e); f.append(d);
    return e;
  };
  f.noValidate = true;
  const valor = campo("Valor pago (R$)", "number", conta.valor), data = campo("Data", "date", vence < hoje ? vence : hoje), msg = el("p", "aviso"), ok = el("button", "btn-principal", "Confirmar");
  msg.setAttribute("role", "status");
  ok.type = "submit";
  f.append(msg, ok);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    ok.disabled = true;
    const erro = await lancarConta(conta.id, mes, parseFloat(valor.value), data.value);
    ok.disabled = false;
    msg.textContent = erro; msg.classList.toggle("erro", Boolean(erro));
  });
  return f;
}
// O primeiro mês sugerido é o atual. Virou o mês com o app aberto: a lista acompanha, menos se a pessoa já começou a preencher
let mesDaLista = "";
function preencherPrimeiroMes(atual) {
  const sel = $("contaInicio");
  if (atual === mesDaLista || (mesDaLista && (sel.value !== mesDaLista || ["contaNome", "contaValor", "contaDia"].some((id) => $(id).value.trim() !== "")))) return;
  mesDaLista = atual;
  sel.innerHTML = "";
  for (let n = -MESES_ATRAS; n <= 12; n++) { const mes = somarMeses(atual, n), o = el("option", "", nomeDoMes(mes).replace(/^./, (l) => l.toUpperCase())); o.value = mes; sel.append(o); }
  sel.value = atual;
}
function renderizarContas() {
  const aLancar = $("listaContasAbertas");
  if (!aLancar) return;
  const hoje = dataParaTexto(new Date()), atual = hoje.slice(0, 7), abertas = [...contasEmAberto(), ...contasDaVirada()], lista = $("listaContas"), ids = new Set(movimentacoes.map((m) => m.id));
  preencherPrimeiroMes(atual);
  manterDigitado(aLancar, () => { aLancar.innerHTML = ""; emPartes(aLancar, abertas, (x) => {
    const { conta, mes, vence } = x, chave = conta.id + "|" + mes, nome = conta.nome + parcelaDe(conta, mes);
    const li = criarItem((vence < hoje ? "vencido" : "neutro") + " com-acoes", nome, (vence < hoje ? "Venceu em " : vence === hoje ? "Vence hoje, " : "Vence em ") + formatarData(vence) + " • " + conta.categoria, formatarMoeda(conta.valor));
    li.append(botaoDaConta(mesAberto === chave ? "Fechar" : "Lançar", "btn-alternar conta-btn-lancar", (mesAberto === chave ? "Fechar " : "Lançar ") + nome + ", " + nomeDoMes(mes), () => { mesAberto = mesAberto === chave ? null : chave; renderizarContas(); const v = $("listaContasAbertas").querySelector(".conta-lancar input"); if (v) v.focus(); }),
      botaoDaConta("Pular " + MESES[Number(mes.slice(5)) - 1], "btn-alternar", "Pular " + MESES[Number(mes.slice(5)) - 1] + ", " + nome, () => { if (confirm("Pular " + nome + " em " + nomeDoMes(mes) + "? Nada é lançado neste mês.")) marcarPulado(conta.id, mes, true); }));
    if (mesAberto === chave) li.append(formularioDoMes(x));
    return li;
  }, 4); });
  const total = arred(abertas.reduce((s, x) => s + x.conta.valor, 0));
  $("resumoContas").textContent = !extras.contas.length ? "Cadastre aluguel, internet ou parcelas uma vez só. Todo mês elas aparecem aqui para você lançar com um toque."
    : abertas.length ? (abertas.length === 1 ? "1 conta para lançar" : abertas.length + " contas para lançar") + " • " + formatarMoeda(total) : "Nenhuma conta em aberto. 👍";
  // O mês atual inteiro: o que já foi lançado (pelo valor pago) e o que ainda falta (pelo valor da conta)
  let pago = 0, falta = 0;
  extras.contas.filter((c) => c.inicio <= atual && ultimoMes(c) >= atual).forEach((c) => {
    const s = situacaoDoMes(c, atual, ids), m = s === "lancado" && movimentacoes.find((x) => x.id === c.feitos[atual] || x.id === idDoLancamento(c, atual));
    if (s === "aberto") falta += c.valor; else if (m) pago += m.valor;
  });
  pago = arred(pago); falta = arred(falta);
  $("contasDoMes").hidden = !(pago + falta > 0);
  $("barraContas").style.width = (pago / (pago + falta || 1)) * 100 + "%";
  $("textoContasMes").textContent = "Em " + nomeDoMes(atual) + ": " + formatarMoeda(pago) + " de " + formatarMoeda(arred(pago + falta)) + " já lançados.";
  $("recListaContas").hidden = !extras.contas.length;
  $("contagemContas").textContent = "Contas cadastradas (" + extras.contas.length + ")";
  lista.innerHTML = "";
  [...extras.contas].sort((a, b) => a.dia - b.dia || a.nome.localeCompare(b.nome)).forEach((c) => {
    const fim = ultimoMes(c), acabou = fim < atual, s = c.inicio <= atual && !acabou ? situacaoDoMes(c, atual) : "";
    const estado = acabou ? "terminou em " + nomeDoMes(fim) : c.inicio > atual ? "começa em " + nomeDoMes(c.inicio) : { lancado: "lançada em ", pulado: "pulada em ", aberto: "em aberto em " }[s] + nomeDoMes(atual);
    const li = criarItem("neutro com-acoes", c.nome, "Todo dia " + c.dia + " • " + c.categoria + " • " + estado, formatarMoeda(c.valor),
      () => removerExtra("contas", c.id), "Excluir esta conta? Ela para de aparecer. O que você já lançou continua no Financeiro.", () => editarRegistro("contas", c.id));
    if (c.vezes) {
      const resta = parcelasQueFaltam(c, ids), feitas = c.vezes - resta, p = el("div", "conta-parcelas"), barra = el("div", "barra"), cheio = el("div", "barra-preenchimento");
      cheio.style.width = Math.round(feitas / c.vezes * 100) + "%";
      barra.setAttribute("aria-hidden", "true"); barra.append(cheio);
      p.append(barra, el("p", "", resta ? feitas + " de " + c.vezes + " • " + textoFaltam(resta).replace(/^F/, "f") + ", " + formatarMoeda(arred(resta * c.valor)) + ", até " + nomeDoMes(fim) : "Todas as parcelas resolvidas 🎉"));
      li.querySelector(".btn-editar").before(p);
    }
    if (s === "pulado") li.insertBefore(botaoDaConta("Não pular", "btn-alternar", "Não pular " + c.nome + " em " + nomeDoMes(atual), () => marcarPulado(c.id, atual, false)), li.querySelector(".btn-editar"));
    lista.append(li);
  });
}
// Para a Central de alertas do Início (script.js): vencidas, e as que vencem até 3 dias
function alertasDasContas() {
  if (!extras.contas.length) return [];
  const hoje = dataParaTexto(new Date()), itens = [], soma = (l) => formatarMoeda(arred(l.reduce((s, x) => s + x.conta.valor, 0)));
  const limite = limiteDoAviso(), abertas = contasEmAberto(), vencidas = abertas.filter((x) => x.vence < hoje), perto = [...abertas.filter((x) => x.vence >= hoje && x.vence <= limite), ...contasDaVirada(limite)];
  const nome = (x) => x.conta.nome + parcelaDe(x.conta, x.mes);
  if (vencidas.length) itens.push(["vencido", vencidas.length === 1 ? "📄 " + nome(vencidas[0]) + " venceu em " + formatarData(vencidas[0].vence) : "📄 " + vencidas.length + " contas vencidas", soma(vencidas) + " • se já pagou, lance no Financeiro"]);
  if (perto.length) itens.push(["neutro", perto.length === 1 ? "📄 " + nome(perto[0]) + (perto[0].vence === hoje ? " vence hoje" : " vence em " + formatarData(perto[0].vence)) : "📄 " + perto.length + " contas vencem até " + formatarData(limite), soma(perto)]);
  return itens;
}

if ($("formConta")) {
  GRUPOS_DESPESA.forEach((g) => {
    const og = el("optgroup");
    og.label = g.nome;
    g.categorias.filter((c) => CATEGORIAS_DE_CONTA.includes(c)).forEach((c) => { const o = el("option", "", c); o.value = c; og.append(o); });
    $("contaCategoria").append(og);
  });
  $("contaCategoria").value = "Moradia";
  $("formConta").addEventListener("submit", aoCadastrarConta);
  window.addEventListener("hashchange", () => { if (location.hash === "#/financeiro") renderizarContas(); });      // o dia pode ter virado
  renderizarContas();
  renderizarAlertas();
}
