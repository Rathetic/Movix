/* =====================================================
   Movix – funções do PRO: produtos e materiais, comissões, relatórios avançados e planilha (Excel ou CSV)
   Carregado depois do script.js, do editar.js e do copias.js.

   REGRAS
     • Só acrescenta: nenhum cálculo que já existia muda. Sem PRO e sem dados destas funções, nada aparece na tela.
     • Quem deixa de ser PRO não perde nada: consulta, edita e exclui o que já tem. Só não cadastra mais (planos.js, RECURSOS).
     • Estoque e comissão pendente são sempre CALCULADOS a partir dos registros, nunca guardados como saldo: excluir ou editar um
       atendimento, uma venda ou um pagamento acerta tudo sozinho.
     • Dinheiro no Financeiro: venda = ganho; compra (se a pessoa quiser) e comissão PAGA = saída de dinheiro. O lucro é outra conta: desconta
       a comissão e o custo do que foi vendido, usado ou perdido, no dia, e não a compra nem o pagamento (movimentosDoLucro).
     • Os lançamentos do Financeiro podem ser sincronizados, os registros daqui não. Por isso o lançamento de comissão não leva o nome
       da pessoa.
     • Atendimento ganha dois campos opcionais: materiais [{ produtoId, nome, qtd, custo }] e comissao { profissionalId, nome, percentual }.
   ===================================================== */

/* ---------- 1. Contas ---------- */
const arredQtd = (n) => Math.round(n * 1000) / 1000;
const arredCusto = (n) => Math.round(n * 10000) / 10000;   // custo por unidade: 4 casas, para 1.000 ml por R$ 3 não virar custo zero
const custoTexto = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
const qtdTexto = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const ehNumero = (n) => typeof n === "number" && isFinite(n);
const somar = (lista, f) => arred(lista.reduce((s, x) => s + f(x), 0));
const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR");
const ativosDe = (nome) => extras[nome].filter((x) => x.ativo !== false).sort(porNome);
const noPeriodo = (lista, ini, fim) => lista.filter((x) => x.data >= ini && x.data <= fim);

// Os campos do atendimento podem vir de um arquivo importado: só vale o que tem o formato certo
const materiaisDe = (a) => (Array.isArray(a.materiais) ? a.materiais : []).filter((m) => m && typeof m.produtoId === "string" && typeof m.nome === "string" && ehNumero(m.qtd) && m.qtd > 0 && ehNumero(m.custo) && m.custo >= 0);
const comissaoDe = (a) => { const c = a.comissao; return c && typeof c.profissionalId === "string" && typeof c.nome === "string" && ehNumero(c.percentual) && c.percentual >= 0 && c.percentual <= 100 ? c : null; };
const valorDaComissao = (a) => { const c = comissaoDe(a); return c ? arred(a.valor * c.percentual / 100) : 0; };
/* Forma de pagamento do atendimento: { pagamento, taxa? }. A taxa (%) fica fixada no registro, como a comissão; a comissão continua sobre o valor cobrado */
const FORMAS_PAGAMENTO = Object.freeze({ pix: "Pix", dinheiro: "Dinheiro", debito: "Cartão de débito", credito: "Cartão de crédito" });
const FORMAS_COM_TAXA = Object.freeze(["debito", "credito"]);
const pagamentoDe = (a) => (a.recebido !== false && typeof a.pagamento === "string" && Object.prototype.hasOwnProperty.call(FORMAS_PAGAMENTO, a.pagamento) ? a.pagamento : "");
const taxaDe = (a) => (FORMAS_COM_TAXA.includes(pagamentoDe(a)) && ehNumero(a.taxa) && a.taxa > 0 && a.taxa <= 100 ? a.taxa : 0);
const valorDaTaxa = (a) => arred(a.valor * taxaDe(a) / 100);
// Sugestão: a taxa do atendimento mais recente nessa forma (null = nunca informada)
function ultimaTaxa(forma) { const a = maisRecentes(extras.atendimentos.filter((x) => pagamentoDe(x) === forma && taxaDe(x) > 0))[0]; return a ? a.taxa : null; }
const custoDoMaterial = (m) => arred(m.qtd * m.custo);
const custoDosMateriais = (a) => somar(materiaisDe(a), custoDoMaterial);

function calcularEstoques() {                      // Map(produtoId -> quantidade)
  const e = new Map(), mais = (id, q) => e.set(id, arredQtd((e.get(id) || 0) + q));
  extras.movimentosProduto.forEach((m) => mais(m.produtoId, m.tipo === "venda" ? -m.qtd : m.qtd));
  extras.atendimentos.forEach((a) => materiaisDe(a).forEach((m) => mais(m.produtoId, -m.qtd)));
  return e;
}
// Por profissional: gerado nos atendimentos, pago e pendente. Quem foi excluído do cadastro continua aparecendo se tiver histórico.
function calcularComissoes(ini = "", fim = "9999-12-31") {
  const por = new Map(extras.profissionais.map((p) => [p.id, { id: p.id, nome: p.nome, cadastro: p, qtd: 0, gerado: 0, pago: 0 }]));
  const de = (id, nome) => { if (!por.has(id)) por.set(id, { id, nome, cadastro: null, qtd: 0, gerado: 0, pago: 0 }); return por.get(id); };
  noPeriodo(extras.atendimentos, ini, fim).forEach((a) => { const c = comissaoDe(a); if (!c) return; const p = de(c.profissionalId, c.nome); p.qtd++; p.gerado = arred(p.gerado + valorDaComissao(a)); });
  noPeriodo(extras.pagamentosComissao, ini, fim).forEach((x) => { const p = de(x.profissionalId, x.nome); p.pago = arred(p.pago + x.valor); });
  return [...por.values()].map((p) => ({ ...p, pendente: arred(p.gerado - p.pago) })).sort(porNome);
}

/* O LUCRO com comissões, produtos e materiais. Nada aqui é gravado: editar, excluir ou restaurar dados acerta a conta sozinho.
     • Comissão: conta no dia do ATENDIMENTO, paga ou não, porque a parte do profissional nunca foi lucro. O pagamento é só a saída do
       dinheiro e não desconta de novo. O que foi pago além do gerado conta como despesa na data do pagamento, até novas comissões o cobrirem.
     • Produto vendido e material usado: o custo guardado no próprio registro conta no dia da venda ou do uso. A compra lançada é a troca de
       dinheiro por estoque: continua no Financeiro, mas não desconta do lucro.
     • Taxa do cartão: porcentagem do valor cobrado, guardada no atendimento. Conta no dia do atendimento, só depois de recebido.
     • Perda (produto vencido, quebrado ou sumido): o custo guardado no registro conta no dia da perda. É um ajuste de estoque marcado com
       perda: true, para as versões antigas do app continuarem com o estoque certo. "Corrigir o estoque" é só contagem: não mexe no lucro.
     • Registro sem custo salvo não desconta nada (nenhum valor é inventado): registrosSemCusto() conta quantos são, e a tela avisa.
   Sem nada disso, devolve a própria lista de movimentações. */
const CATEGORIA_TAXA = "Taxa do cartão";
const linhaDoLucro = (id, descricao, categoria, valor, data) => ({ id, descricao, tipo: "despesa", categoria, valor, data });
const custoDaVenda = (m) => (m.tipo === "venda" && ehNumero(m.custo) && m.custo > 0 ? arred(m.qtd * m.custo) : 0);
const ehPerda = (m) => m.tipo === "ajuste" && m.perda === true && m.qtd < 0;
const temCusto = (m) => ehNumero(m.custo) && m.custo > 0;
const custoDaPerda = (m) => (ehPerda(m) && temCusto(m) ? arred(-m.qtd * m.custo) : 0);
const tipoDoMovimento = (m) => (ehPerda(m) ? "Perda" : { venda: "Venda", entrada: "Compra", ajuste: "Ajuste" }[m.tipo]);
const vendasDe = (lista) => lista.filter((m) => m.tipo === "venda");
function comprasLancadas(ini = "", fim = "9999-12-31") {   // as movimentações do Financeiro que são compra de estoque
  const ids = new Set(extras.movimentosProduto.filter((m) => m.tipo === "entrada").map((m) => m.id));
  return ids.size ? noPeriodo(movimentacoes, ini, fim).filter((m) => m.tipo === "despesa" && m.origem && m.origem.tipo === "produto" && ids.has(m.origem.id)) : [];
}
function totalComprasEstoque(ini, fim) { return somar(comprasLancadas(ini, fim), (m) => m.valor); }   // "function": o script.js, que carrega antes, a procura com typeof
function movimentosDoLucro() {
  const pagos = extras.pagamentosComissao, idsPagos = new Set(pagos.map((x) => x.id)), fora = new Set(comprasLancadas()), linhas = [], cobertura = new Map();
  if (idsPagos.size) movimentacoes.forEach((m) => { if (m.origem && m.origem.tipo === "comissao" && idsPagos.has(m.origem.id)) fora.add(m); });
  extras.atendimentos.forEach((a) => {
    const v = valorDaComissao(a);
    if (v > 0) {
      const id = comissaoDe(a).profissionalId;
      cobertura.set(id, arred((cobertura.get(id) || 0) + v));
      linhas.push(linhaDoLucro("comissao:" + a.id, "Comissão: " + a.nome, "Comissão", v, a.data));
    }
    if (valorDaTaxa(a) > 0) linhas.push(linhaDoLucro("taxa:" + a.id, "Taxa do cartão: " + a.nome, CATEGORIA_TAXA, valorDaTaxa(a), a.data));
    materiaisDe(a).forEach((m, n) => { if (custoDoMaterial(m) > 0) linhas.push(linhaDoLucro("material:" + a.id + ":" + n, "Material: " + qtdTexto(m.qtd) + " " + m.nome, "Material usado", custoDoMaterial(m), a.data)); });
  });
  vendasDe(extras.movimentosProduto).forEach((m) => { if (custoDaVenda(m) > 0) linhas.push(linhaDoLucro("custo:" + m.id, "Custo: " + qtdTexto(m.qtd) + " " + m.nome, "Custo de produto vendido", custoDaVenda(m), m.data)); });
  extras.movimentosProduto.forEach((m) => { if (custoDaPerda(m) > 0) linhas.push(linhaDoLucro("perda:" + m.id, "Perda: " + qtdTexto(-m.qtd) + " " + m.nome, "Perda de estoque", custoDaPerda(m), m.data)); });
  [...pagos].sort((a, b) => a.data.localeCompare(b.data)).forEach((x) => {
    const resta = cobertura.get(x.profissionalId) || 0, alem = arred(Math.max(0, x.valor - resta));
    cobertura.set(x.profissionalId, arred(Math.max(0, resta - x.valor)));
    if (alem > 0) linhas.push(linhaDoLucro("adiantamento:" + x.id, "Adiantamento de comissão", "Comissão", alem, x.data));
  });
  return linhas.length || fora.size ? [...movimentacoes.filter((m) => !fora.has(m)), ...linhas] : movimentacoes;
}
const registrosSemCusto = () => ({ vendas: vendasDe(extras.movimentosProduto).filter((m) => !temCusto(m)).length, perdas: extras.movimentosProduto.filter((m) => ehPerda(m) && !temCusto(m)).length, materiais: extras.atendimentos.filter((a) => materiaisDe(a).some((m) => !(m.custo > 0))).length });
function textoDoLucro() {                          // completa a nota dos totais; vazio para quem não usa estas funções
  const comissoes = somar(extras.atendimentos, valorDaComissao), pendente = somar(calcularComissoes(), (c) => Math.max(0, c.pendente));
  const custos = arred(somar(extras.movimentosProduto, custoDaVenda) + somar(extras.atendimentos, custoDosMateriais)), perdas = somar(extras.movimentosProduto, custoDaPerda), taxas = somar(extras.atendimentos, valorDaTaxa), compras = totalComprasEstoque();
  return (comissoes > 0 ? " As comissões dos atendimentos (" + formatarMoeda(comissoes) + ") já estão nas despesas e fora do lucro" + (pendente > 0 ? "; " + formatarMoeda(pendente) + " ainda a pagar." : ".") : "")
    + (custos > 0 ? " O custo dos produtos vendidos e dos materiais usados (" + formatarMoeda(custos) + ") também." : "")
    + (taxas > 0 ? " As taxas do cartão (" + formatarMoeda(taxas) + ") estão nas despesas e fora do lucro." : "")
    + (perdas > 0 ? " As perdas de estoque (" + formatarMoeda(perdas) + ") estão nas despesas e fora do lucro." : "")
    + (compras > 0 ? " As compras de estoque (" + formatarMoeda(compras) + ") saíram do seu caixa, mas não entram nas despesas nem no lucro: o custo desconta quando você vende, usa ou perde." : "");
}
// Frase para a mensagem de quem acabou de registrar um atendimento
function textoDescontosDoAtendimento(a) {
  const c = valorDaComissao(a), m = custoDosMateriais(a), t = valorDaTaxa(a), partes = [c > 0 ? "comissão de " + formatarMoeda(c) : "", m > 0 ? "material de " + formatarMoeda(m) : "", t > 0 ? "taxa do cartão de " + formatarMoeda(t) : ""].filter(Boolean);
  return (partes.length ? " Já fora do lucro: " + partes.join(partes.length > 2 ? ", " : " e ") + "." : "") + (materiaisDe(a).some((x) => !(x.custo > 0)) ? " Há material sem custo cadastrado: ele não desconta do lucro." : "");
}

/* ---------- 2. Atendimento: materiais usados e comissão ---------- */
let materiaisEscolhidos = [];
const podeUsarMateriais = () => recursoLiberado("produtos") && ativosDe("produtos").length > 0;
const podeComissionar = () => recursoLiberado("comissoes") && ativosDe("profissionais").length > 0;

function limparMateriaisDoAtendimento() { materiaisEscolhidos = []; $("atendMaterial").value = ""; $("atendMaterialQtd").value = ""; mostrarMateriaisEscolhidos(); }
function mostrarMateriaisEscolhidos() {
  const ul = $("listaAtendMateriais");
  if (!ul) return;
  ul.innerHTML = "";
  materiaisEscolhidos.forEach((m) => {
    const li = el("li"), b = el("button", "btn-alternar", "Tirar");
    b.type = "button";
    b.setAttribute("aria-label", "Tirar " + m.nome);
    b.addEventListener("click", () => { materiaisEscolhidos = materiaisEscolhidos.filter((x) => x !== m); mostrarMateriaisEscolhidos(); liberarAtendimento(); });
    li.append(el("span", "", m.nome + " • " + qtdTexto(m.qtd)), b);
    ul.append(li);
  });
}
function aoAdicionarMaterial() {
  const p = extras.produtos.find((x) => x.id === $("atendMaterial").value), texto = $("atendMaterialQtd").value.trim(), qtd = texto === "" ? 1 : arredQtd(Number(texto));
  if (!p) return aviso("mensagemAtendimento", "Escolha o material.", true);
  if (!(qtd > 0) || qtd > 1000000) return aviso("mensagemAtendimento", "Informe uma quantidade maior que zero.", true);
  const ja = materiaisEscolhidos.find((m) => m.produtoId === p.id);
  if (ja) ja.qtd = arredQtd(ja.qtd + qtd); else materiaisEscolhidos.push({ produtoId: p.id, nome: p.nome, qtd, custo: p.custo });
  $("atendMaterialQtd").value = ""; $("atendMaterial").value = "";
  aviso("mensagemAtendimento", "", false);
  liberarAtendimento();
  mostrarMateriaisEscolhidos();
  return true;
}
// Escolheu o material e registrou sem tocar em Adicionar: ele entra junto. false = a quantidade não vale, com o aviso na tela
function incluirMaterialEscolhido() { return !podeUsarMateriais() || !$("atendMaterial").value || aoAdicionarMaterial() === true; }
// Repetir um atendimento (script.js): o mesmo profissional, se ainda estiver ativo
function escolherQuemAtendeu(a) { const c = comissaoDe(a); $("atendProfissional").value = c && ativosDe("profissionais").some((p) => p.id === c.profissionalId) ? c.profissionalId : ""; }
// Chamada pelo registrarAtendimento (script.js): o que acrescentar ao atendimento. Guarda nome, custo e porcentagem DESTE momento.
function dadosProDoAtendimento() {
  const p = podeComissionar() ? extras.profissionais.find((x) => x.id === $("atendProfissional").value) : null;
  const materiais = podeUsarMateriais() ? materiaisEscolhidos.map((m) => { const x = extras.produtos.find((i) => i.id === m.produtoId); return { ...m, custo: x ? x.custo : m.custo }; }) : [];
  return { ...(materiais.length ? { materiais } : {}), ...(p ? { comissao: { profissionalId: p.id, nome: p.nome, percentual: p.percentual } } : {}) };
}
function textoProDoAtendimento(a) {
  const m = materiaisDe(a), c = comissaoDe(a);
  return [pagamentoDe(a) ? FORMAS_PAGAMENTO[pagamentoDe(a)] + (valorDaTaxa(a) > 0 ? " (taxa " + formatarMoeda(valorDaTaxa(a)) + ")" : "") : "", c ? c.nome + (valorDaComissao(a) > 0 ? " (comissão " + formatarMoeda(valorDaComissao(a)) + ")" : "") : "", m.length ? "usou " + m.map((x) => qtdTexto(x.qtd) + " " + x.nome).join(", ") : ""].filter(Boolean).join(" • ");
}

/* ---------- 3. Produtos e materiais ---------- */
async function aoCadastrarProduto(ev) {
  ev.preventDefault();
  if (!recursoLiberado("produtos")) return aviso("mensagemProduto", "Cadastrar produtos é do PRO.", true);
  const nome = $("prodNome").value.trim().slice(0, 60), custo = valorCampo("prodCusto"), preco = valorCampo("prodPreco"), inicial = valorCampo("prodInicial"), minimo = valorCampo("prodMinimo");
  if (!nome) return aviso("mensagemProduto", "Dê um nome ao produto.", true);
  if (![custo, preco, inicial, minimo].every(valorValido)) return aviso("mensagemProduto", "Informe valores válidos (zero ou maiores).", true);
  if (extras.produtos.some((p) => p.ativo !== false && mesmoNome(p.nome, nome))) return aviso("mensagemProduto", "Esse produto já está na lista.", true);
  const p = { id: gerarId(), nome, custo: arredCusto(custo), preco: arred(preco), ativo: true, ...(arredQtd(minimo) > 0 ? { minimo: arredQtd(minimo) } : {}) };
  const erro = await gravarOuDesfazer(() => {
    extras.produtos.push(p); salvarExtras("produtos");
    if (arredQtd(inicial) > 0) { extras.movimentosProduto.push({ id: gerarId(), produtoId: p.id, nome, tipo: "ajuste", qtd: arredQtd(inicial), valor: 0, data: dataParaTexto(new Date()), observacao: "Estoque inicial" }); salvarExtras("movimentosProduto"); }
  });
  if (erro) return aviso("mensagemProduto", erro, true);
  ["prodNome", "prodCusto", "prodPreco", "prodInicial", "prodMinimo"].forEach((id) => { $(id).value = ""; });
  atualizarTela();
  aviso("mensagemProduto", "Produto cadastrado!", false);
}
async function alternarAtivo(lista, id) {
  const x = extras[lista].find((i) => i.id === id);
  if (!x) return;
  if (jaTemAtivo(lista, x)) return avisarNomeRepetido(x);
  const erro = await gravarOuDesfazer(() => { x.ativo = x.ativo === false; salvarExtras(lista); });
  if (erro) return toast(erro, true);
  atualizarTela();
}

const DICA_DO_MOVIMENTO = {
  venda: "O custo do produto sai do lucro no dia da venda.",
  entrada: "O lucro desconta o custo no dia em que você vende, usa ou perde, não na compra. Não lance a mesma compra de novo à mão.",
  perda: "Venceu, quebrou ou sumiu: o custo sai do lucro no dia da perda. Não é uma saída de dinheiro, porque a compra já foi paga.",
  ajuste: "Só acerta a contagem, sem mexer no lucro. Se o produto foi perdido, escolha Perdi ou venceu."
};
function ajustarFormMovProduto(sugerir) {
  const tipo = $("movProdTipo").value, p = extras.produtos.find((x) => x.id === $("movProdProduto").value), semValor = tipo === "ajuste" || tipo === "perda";
  $("blocoMovProdValor").hidden = semValor;
  $("blocoMovProdLancar").hidden = tipo !== "entrada";
  $("rotuloMovProdQtd").textContent = tipo === "ajuste" ? "Quantidade que você tem agora" : tipo === "perda" ? "Quantidade perdida" : "Quantidade";
  $("dicaMovProd").textContent = DICA_DO_MOVIMENTO[tipo];
  if (!sugerir || !p || semValor) return;
  const t = $("movProdQtd").value.trim(), qtd = t === "" ? 1 : Number(t), unidade = tipo === "venda" ? p.preco : p.custo;
  $("movProdValor").value = qtd > 0 && unidade > 0 ? arred(qtd * unidade) : "";
}
// Um toque = um registro: enquanto grava, o botão fica desligado e uma segunda chamada não passa
let negocioGravando = false;
const umaVez = (idBotao, f) => async (ev) => {
  ev.preventDefault();
  if (negocioGravando) return;
  negocioGravando = true; $(idBotao).disabled = true;
  try { await f(); } finally { negocioGravando = false; $(idBotao).disabled = false; }
};
async function registrarMovProduto() {
  const id = "mensagemMovProduto";
  if (!recursoLiberado("produtos")) return aviso(id, "Movimentar produtos é do PRO.", true);
  const tipo = $("movProdTipo").value, p = extras.produtos.find((x) => x.id === $("movProdProduto").value), data = $("movProdData").value, t = $("movProdQtd").value.trim();
  const digitada = t === "" ? (tipo === "ajuste" ? NaN : 1) : arredQtd(Number(t)), valor = tipo === "ajuste" || tipo === "perda" ? 0 : valorCampo("movProdValor");
  if (!p) return aviso(id, "Escolha o produto.", true);
  if (!valorValido(digitada) || (tipo !== "ajuste" && !(digitada > 0))) return aviso(id, tipo === "ajuste" ? "Informe quantas unidades você tem agora." : "Informe uma quantidade maior que zero.", true);
  if (!valorValido(valor)) return aviso(id, "Informe um valor válido (zero ou maior).", true);
  if (!RE_DATA.test(data)) return aviso(id, "Informe a data.", true);
  const estoque = calcularEstoques().get(p.id) || 0, qtd = tipo === "ajuste" ? arredQtd(digitada - estoque) : digitada;
  if (tipo === "ajuste" && qtd === 0) return aviso(id, "O estoque já está com essa quantidade.", false);
  if (tipo === "venda" && qtd > estoque && !confirm("O estoque de " + p.nome + " tem " + qtdTexto(estoque) + ". Registrar a venda de " + qtdTexto(qtd) + " mesmo assim?")) return;
  if (tipo === "perda" && qtd > estoque && !confirm("O estoque de " + p.nome + " tem " + qtdTexto(estoque) + ". Registrar a perda de " + qtdTexto(qtd) + " mesmo assim?")) return;
  const lancar = tipo === "venda" || (tipo === "entrada" && $("movProdLancar").checked);
  const m = { id: gerarId(), produtoId: p.id, nome: p.nome, ...(tipo === "perda" ? { tipo: "ajuste", perda: true, qtd: -qtd } : { tipo, qtd }), valor: arred(valor), data, ...(tipo === "venda" || tipo === "perda" ? { custo: p.custo } : {}) };
  const erro = await gravarOuDesfazer(() => {
    extras.movimentosProduto.push(m); salvarExtras("movimentosProduto");
    if (tipo === "entrada" && m.valor > 0) { p.custo = arredCusto(m.valor / qtd); salvarExtras("produtos"); }
    if (lancar) registrarMovimentacaoDeOrigem({ tipo: "produto", id: m.id }, lancamentoDoProduto(m));
  });
  if (erro) return aviso(id, erro, true);
  $("movProdQtd").value = ""; $("movProdValor").value = "";
  atualizarTela();
  ajustarFormMovProduto(true);
  if (tipo === "perda") return aviso(id, "Perda registrada. " + (custoDaPerda(m) > 0 ? formatarMoeda(custoDaPerda(m)) + " fora do lucro." : "Este produto está sem custo: nada saiu do lucro."), false);
  aviso(id, tipo === "ajuste" ? "Estoque corrigido." : (tipo === "venda" ? "Venda registrada!" : "Compra registrada!") + (lancar && m.valor > 0 ? " " + formatarMoeda(m.valor) + " no Financeiro como " + (tipo === "venda" ? "ganho." : "saída de dinheiro.") : " Nada foi lançado no Financeiro.")
    + (tipo === "entrada" ? " O lucro só desconta o custo quando você vender, usar ou perder." : custoDaVenda(m) > 0 ? " Custo de " + formatarMoeda(custoDaVenda(m)) + " já fora do lucro." : " Este produto está sem custo: o lucro conta o valor inteiro."), false);
}
const lancamentoDoProduto = (m) => ({ descricao: (m.tipo === "venda" ? "Venda: " : "Compra: ") + qtdTexto(m.qtd) + " " + m.nome, tipo: m.tipo === "venda" ? "ganho" : "despesa", categoria: m.tipo === "venda" ? "Venda de produto" : "Outros", valor: m.valor, data: m.data });

function preencherSelect(id, itens, vazio) {
  const sel = $(id), escolhido = sel.value;
  sel.innerHTML = "";
  if (vazio) { const o = el("option", "", vazio); o.value = ""; sel.append(o); }
  itens.forEach((x) => { const o = el("option", "", x.nome); o.value = x.id; sel.append(o); });
  if (itens.some((x) => x.id === escolhido)) sel.value = escolhido;
}
function botaoAlternar(li, lista, x) {
  const b = el("button", "btn-alternar", x.ativo === false ? "Ativar" : "Desativar");
  b.type = "button";
  b.addEventListener("click", () => alternarAtivo(lista, x.id));
  li.insertBefore(b, li.querySelector(".btn-excluir"));
  return li;
}
function renderizarProdutos() {
  const pro = recursoLiberado("produtos"), estoques = calcularEstoques(), ativos = ativosDe("produtos");
  $("cardProdutos").hidden = !(pro || extras.produtos.length || extras.movimentosProduto.length);
  $("formulariosProdutos").hidden = !pro; $("somenteLeituraProdutos").hidden = pro;
  $("blocoMovProduto").hidden = !ativos.length;
  $("blocoAtendMateriais").hidden = !podeUsarMateriais();
  preencherSelect("movProdProduto", ativos); preencherSelect("atendMaterial", ativos, "Nenhum");
  if (!$("movProdData").value) $("movProdData").value = dataParaTexto(new Date());
  ajustarFormMovProduto(false);

  const box = $("resumoProdutos"), hoje = dataParaTexto(new Date()), doMes = noPeriodo(extras.movimentosProduto, hoje.slice(0, 8) + "01", hoje), vendas = vendasDe(doMes), perdido = somar(doMes, custoDaPerda);
  const baixos = ativos.filter((p) => (estoques.get(p.id) || 0) <= (p.minimo || 0) && (p.minimo > 0 || (estoques.get(p.id) || 0) < 0));
  box.innerHTML = "";
  box.append(linhaInfo("Vendido no mês", formatarMoeda(somar(vendas, (m) => m.valor)), "g"), linhaInfo("Estoque a preço de custo", formatarMoeda(somar(extras.produtos, (p) => Math.max(0, estoques.get(p.id) || 0) * p.custo))));
  if (perdido > 0) box.append(linhaInfo("Perdido no mês", formatarMoeda(perdido), "d"));
  if (baixos.length) box.append(el("p", "dica", "Estoque baixo: " + baixos.map((p) => p.nome).join(", ") + "."));

  const sem = registrosSemCusto(), conta = (n, um, varios) => (n ? [n + " " + (n === 1 ? um : varios)] : []), faltam = [...conta(sem.vendas, "venda", "vendas"), ...conta(sem.perdas, "perda", "perdas"), ...conta(sem.materiais, "atendimento com material", "atendimentos com material")];
  if (faltam.length) box.append(el("p", "dica", "Sem custo salvo: " + (faltam.length > 1 ? faltam.slice(0, -1).join(", ") + " e " + faltam[faltam.length - 1] : faltam[0]) + ". Ali o lucro não desconta o custo." + (sem.vendas || sem.perdas ? " Para corrigir uma venda ou perda, toque em Editar e informe o custo." : "")));

  const ul = $("listaProdutos");
  ul.innerHTML = "";
  if (!extras.produtos.length) listaVazia(ul, "Nenhum produto cadastrado ainda.");
  [...extras.produtos].sort(porNome).forEach((p) => {
    const q = estoques.get(p.id) || 0, inativo = p.ativo === false;
    ul.append(botaoAlternar(criarItem("pro-item com-acoes" + (inativo ? " serv-inativo" : baixos.includes(p) ? " pro-baixo" : ""), p.nome,
      [inativo ? "desativado" : "", p.preco > 0 ? "vende a " + formatarMoeda(p.preco) : "só para uso", "custo " + custoTexto(p.custo), q < 0 ? "estoque negativo: confira" : ""].filter(Boolean).join(" • "), qtdTexto(q) + " em estoque",
      () => removerExtra("produtos", p.id), "Excluir este produto? As vendas, as compras e os atendimentos já registrados continuam.", () => editarRegistro("produtos", p.id)), "produtos", p));
  });

  const movs = $("listaMovProdutos");
  movs.innerHTML = "";
  if (!extras.movimentosProduto.length) listaVazia(movs, "Nada registrado ainda.");
  emPartes(movs, maisRecentes(extras.movimentosProduto), (m) => {
    const lancado = movimentacaoDaOrigem("produto", m.id);
    return criarItem("pro-item com-acoes", tipoDoMovimento(m) + " • " + m.nome, [formatarData(m.data), (m.tipo !== "venda" && m.qtd > 0 ? "+" : m.tipo === "venda" ? "-" : "") + qtdTexto(m.qtd), m.observacao || ""].filter(Boolean).join(" • "),
      ehPerda(m) ? (custoDaPerda(m) > 0 ? "- " + formatarMoeda(custoDaPerda(m)) : "sem custo") : m.tipo === "ajuste" ? "" : formatarMoeda(m.valor), () => removerExtra("movimentosProduto", m.id), "Excluir este registro? O estoque muda" + (lancado ? " e o lançamento de " + formatarMoeda(lancado.valor) + " no Financeiro também será excluído." : "."),
      m.tipo === "ajuste" && !ehPerda(m) ? undefined : () => editarRegistro("movimentosProduto", m.id));
  });
}

/* ---------- 4. Comissões ---------- */
async function aoCadastrarProfissional(ev) {
  ev.preventDefault();
  const id = "mensagemProfissional", nome = $("profNome").value.trim().slice(0, 60), t = $("profPercentual").value.trim(), percentual = t === "" ? NaN : arred(Number(t));
  if (!recursoLiberado("comissoes")) return aviso(id, "Cadastrar profissionais é do PRO.", true);
  if (!nome) return aviso(id, "Informe o nome do profissional.", true);
  if (!(percentual >= 0 && percentual <= 100)) return aviso(id, "Informe a comissão, de 0 a 100%.", true);
  if (extras.profissionais.some((p) => p.ativo !== false && mesmoNome(p.nome, nome))) return aviso(id, "Esse profissional já está na lista.", true);
  const erro = await gravarOuDesfazer(() => { extras.profissionais.push({ id: gerarId(), nome, percentual, ativo: true }); salvarExtras("profissionais"); });
  if (erro) return aviso(id, erro, true);
  $("profNome").value = ""; $("profPercentual").value = "";
  atualizarTela();
  aviso(id, "Profissional cadastrado! Escolha quem atendeu ao registrar o atendimento.", false);
}
let valorSugeridoComissao = "";   // o que o app sugeriu: só isso (ou o campo vazio) é atualizado sozinho, nunca o que a pessoa digitou
function sugerirPagamentoComissao() {
  const c = calcularComissoes().find((x) => x.id === $("pagComProfissional").value);
  $("pagComValor").value = c && c.pendente > 0 ? c.pendente : "";
  valorSugeridoComissao = $("pagComValor").value;
}
async function registrarPagComissao() {
  const id = "mensagemPagComissao";
  if (!recursoLiberado("comissoes")) return aviso(id, "Pagar comissões é do PRO.", true);
  const c = calcularComissoes().find((x) => x.id === $("pagComProfissional").value), valor = arred(valorCampo("pagComValor")), data = $("pagComData").value;
  if (!c) return aviso(id, "Escolha o profissional.", true);
  if (!valorValido(valor) || !(valor > 0)) return aviso(id, "Informe um valor maior que zero.", true);
  if (!RE_DATA.test(data)) return aviso(id, "Informe a data.", true);
  if (valor > c.pendente && !confirm("A comissão pendente de " + c.nome + " é " + formatarMoeda(Math.max(0, c.pendente)) + ". Registrar " + formatarMoeda(valor) + " mesmo assim? A diferença fica como adiantamento.")) return;
  const pg = { id: gerarId(), profissionalId: c.id, nome: c.nome, valor, data };
  const erro = await gravarOuDesfazer(() => {
    extras.pagamentosComissao.push(pg); salvarExtras("pagamentosComissao");
    registrarMovimentacaoDeOrigem({ tipo: "comissao", id: pg.id }, { descricao: "Pagamento de comissão", tipo: "despesa", categoria: "Outros", valor, data });
  });
  if (erro) return aviso(id, erro, true);
  atualizarTela();
  sugerirPagamentoComissao();
  aviso(id, "Pagamento registrado! " + formatarMoeda(valor) + " no Financeiro. O lucro não muda de novo: a comissão já conta no dia do atendimento.", false);
}
const situacaoDaComissao = (p) => (p.pendente > 0 ? "a pagar" : p.pendente < 0 ? "adiantado" : "em dia");
function excluirProfissional(c) {
  if (c.pendente > 0) return toast("Ainda há " + formatarMoeda(c.pendente) + " de comissão a pagar para " + c.nome + ". Registre o pagamento ou desative o profissional.", true);
  return removerExtra("profissionais", c.id);
}
function renderizarComissoes() {
  const pro = recursoLiberado("comissoes"), ativos = ativosDe("profissionais"), todos = calcularComissoes();
  $("cardComissoes").hidden = !(pro || todos.length);
  $("formulariosComissoes").hidden = !pro; $("somenteLeituraComissoes").hidden = pro;
  $("blocoAtendComissao").hidden = !podeComissionar();
  preencherSelect("atendProfissional", ativos, "Sem comissão");
  const pagaveis = todos.filter((c) => (c.cadastro && c.cadastro.ativo !== false) || c.pendente > 0), antes = $("pagComProfissional").value;
  $("blocoPagComissao").hidden = !pagaveis.length;
  preencherSelect("pagComProfissional", pagaveis);
  const campoPago = $("pagComValor"), intocado = campoPago.value === valorSugeridoComissao && document.activeElement !== campoPago;
  if ($("pagComProfissional").value !== antes || intocado) sugerirPagamentoComissao();
  if (!$("pagComData").value) $("pagComData").value = dataParaTexto(new Date());

  const ul = $("listaProfissionais");
  ul.innerHTML = "";
  if (!todos.length) listaVazia(ul, "Cadastre quem trabalha com você para calcular a comissão de cada atendimento.");
  todos.forEach((c) => {
    const p = c.cadastro, detalhe = [p ? formatarNumero(p.percentual) + "%" : "fora do cadastro", p && p.ativo === false ? "desativado" : "", c.qtd + (c.qtd === 1 ? " atendimento" : " atendimentos"), "gerado " + formatarMoeda(c.gerado), "pago " + formatarMoeda(c.pago)].filter(Boolean).join(" • ");
    const li = criarItem("pro-item com-acoes" + (p && p.ativo === false ? " serv-inativo" : ""), c.nome, detalhe, c.pendente === 0 ? situacaoDaComissao(c) : formatarMoeda(Math.abs(c.pendente)) + " " + situacaoDaComissao(c),
      p ? () => excluirProfissional(c) : undefined, "Excluir este profissional? Os atendimentos e os pagamentos já registrados continuam.", p ? () => editarRegistro("profissionais", c.id) : undefined);
    ul.append(p ? botaoAlternar(li, "profissionais", p) : li);
  });
  const pags = $("listaPagComissoes");
  pags.innerHTML = "";
  if (!extras.pagamentosComissao.length) listaVazia(pags, "Nenhum pagamento registrado ainda.");
  emPartes(pags, maisRecentes(extras.pagamentosComissao), (x) => criarItem("pro-item com-acoes", x.nome, formatarData(x.data), formatarMoeda(x.valor), () => removerExtra("pagamentosComissao", x.id),
    "Excluir este pagamento? O valor volta a ficar pendente e o lançamento no Financeiro também será excluído.", () => editarRegistro("pagamentosComissao", x.id)));
}

/* ---------- 5. Edição (mesmo diálogo do editar.js) ---------- */
Object.assign(EDITORES, {
  produtos: {
    titulo: "Editar produto",
    campos: (p) => [entradaTexto("nome", "Nome", p.nome), entradaNumero("custo", "Custo por unidade (R$), para as próximas vendas e usos", p.custo, "0.0001"), entradaNumero("preco", "Preço de venda (R$)", p.preco), entradaNumero("minimo", "Avisar quando chegar a (opcional)", p.minimo, "0.001")],
    conferir: (v, p) => (!v.nome ? "Dê um nome ao produto." : !valorOk(v.custo) || !valorOk(v.preco) ? "Informe custo e preço (podem ser 0)." : v.minimo < 0 ? "O aviso de estoque não pode ser negativo."
      : extras.produtos.some((x) => x.id !== p.id && x.ativo !== false && mesmoNome(x.nome, v.nome)) ? "Já existe um produto com esse nome." : ""),
    gravar(p, v) { Object.assign(p, { nome: v.nome, custo: arredCusto(v.custo), preco: arred(v.preco) }); if (arredQtd(v.minimo) > 0) p.minimo = arredQtd(v.minimo); else delete p.minimo; salvarExtras("produtos"); }
  },
  movimentosProduto: {
    titulo: "Editar registro de estoque",
    campos: (m) => (ehPerda(m) ? [entradaNumero("qtd", "Quantidade perdida", -m.qtd, "0.001"), entradaNumero("custo", "Custo por unidade (R$)", m.custo, "0.0001"), entradaData("data", "Data", m.data)] : [entradaNumero("qtd", "Quantidade", m.qtd, "0.001"), entradaNumero("valor", "Valor total (R$)", m.valor),
      ...(m.tipo === "venda" ? [entradaNumero("custo", "Custo por unidade nesta venda (R$)", m.custo, "0.0001")] : []), entradaData("data", "Data", m.data)]),
    conferir: (v, m) => (!(arredQtd(v.qtd) > 0) ? "Informe uma quantidade maior que zero." : !ehPerda(m) && !valorOk(v.valor) ? "Informe o valor (pode ser 0)." : v.custo < 0 ? "O custo não pode ser negativo." : ""),
    gravar(m, v) {
      if (ehPerda(m)) {
        Object.assign(m, { qtd: -arredQtd(v.qtd), data: v.data });
        if (Number.isFinite(v.custo)) m.custo = arredCusto(v.custo); else delete m.custo;
        salvarExtras("movimentosProduto");
        return;
      }
      const antes = m.valor, unidade = m.valor / m.qtd, p = extras.produtos.find((x) => x.id === m.produtoId);
      Object.assign(m, { qtd: arredQtd(v.qtd), valor: arred(v.valor), data: v.data });
      if (m.tipo === "venda") { if (Number.isFinite(v.custo)) m.custo = arredCusto(v.custo); else delete m.custo; }   // vazio = sem custo salvo
      salvarExtras("movimentosProduto");
      // compra corrigida: se o custo atual do produto veio dela, ele acompanha; as vendas já feitas guardam o custo delas
      if (m.tipo === "entrada" && p && m.valor > 0 && unidade > 0 && [arredCusto(unidade), arred(unidade)].includes(p.custo)) { p.custo = arredCusto(m.valor / m.qtd); salvarExtras("produtos"); }
      if (m.tipo === "venda" && antes === 0 && m.valor > 0) registrarMovimentacaoDeOrigem({ tipo: "produto", id: m.id }, lancamentoDoProduto(m));
      else { const { descricao, valor, data } = lancamentoDoProduto(m); acompanharNoFinanceiro("produto", m.id, { descricao: descricao.slice(0, 60), valor, data }); }
    }
  },
  profissionais: {
    titulo: "Editar profissional",
    campos: (p) => [entradaTexto("nome", "Nome", p.nome), entradaNumero("percentual", "Comissão (%), para os próximos atendimentos", p.percentual)],
    conferir: (v, p) => (!v.nome ? "Informe o nome." : !(v.percentual >= 0 && v.percentual <= 100) ? "Informe a comissão, de 0 a 100%."
      : extras.profissionais.some((x) => x.id !== p.id && x.ativo !== false && mesmoNome(x.nome, v.nome)) ? "Já existe um profissional com esse nome." : ""),
    gravar(p, v) { Object.assign(p, { nome: v.nome, percentual: arred(v.percentual) }); salvarExtras("profissionais"); }
  },
  pagamentosComissao: {
    titulo: "Editar pagamento de comissão",
    campos: (x) => [entradaNumero("valor", "Valor pago (R$)", x.valor), entradaData("data", "Data", x.data)],
    conferir: (v) => (!(v.valor > 0) ? "Informe um valor maior que zero." : ""),
    gravar(x, v) { Object.assign(x, { valor: arred(v.valor), data: v.data }); salvarExtras("pagamentosComissao"); acompanharNoFinanceiro("comissao", x.id, { valor: x.valor, data: x.data }); }
  }
});

/* ---------- 6. Relatórios avançados ---------- */
const PERIODOS_PRO = Object.freeze([["mes", "Este mês"], ["passado", "Mês passado"], ["3", "Últimos 3 meses"], ["6", "Últimos 6 meses"], ["12", "Últimos 12 meses"], ["ano", "Este ano"], ["anopassado", "Ano passado"]]);
const diaLimitado = (ano, mes, dia) => dataParaTexto(new Date(ano, mes, Math.min(dia, new Date(ano, mes + 1, 0).getDate())));   // 31 de um mês curto = último dia dele
/* Devolve { ini, fim, antesIni, antesFim }. O período anterior tem o mesmo tamanho: meses comparam com o mesmo trecho dos meses anteriores
   (dia 1 a 24 com dia 1 a 24); o ano, com o mesmo trecho do ano anterior; datas escolhidas, com os dias imediatamente antes. */
function intervaloPro(chave, hoje = new Date(), de = "", ate = "") {
  const a = hoje.getFullYear(), m = hoje.getMonth(), d = hoje.getDate(), texto = dataParaTexto;
  if (chave === "datas") {
    if (!RE_DATA.test(de) || !RE_DATA.test(ate) || de > ate) return null;
    const [x, y] = [de, ate].map((t) => { const [p, q, r] = t.split("-").map(Number); return Date.UTC(p, q - 1, r); }), dias = Math.round((y - x) / 86400000) + 1;
    return { ini: de, fim: ate, antesIni: deslocar(de, -dias), antesFim: deslocar(de, -1) };
  }
  if (chave === "passado") return { ini: texto(new Date(a, m - 1, 1)), fim: texto(new Date(a, m, 0)), antesIni: texto(new Date(a, m - 2, 1)), antesFim: texto(new Date(a, m - 1, 0)) };
  if (chave === "ano") return { ini: a + "-01-01", fim: texto(hoje), antesIni: (a - 1) + "-01-01", antesFim: diaLimitado(a - 1, m, d) };
  if (chave === "anopassado") return { ini: (a - 1) + "-01-01", fim: (a - 1) + "-12-31", antesIni: (a - 2) + "-01-01", antesFim: (a - 2) + "-12-31" };
  const n = Number(chave) || 1;
  return { ini: texto(new Date(a, m - n + 1, 1)), fim: texto(hoje), antesIni: texto(new Date(a, m - 2 * n + 1, 1)), antesFim: diaLimitado(a, m - n, d) };
}
function agrupar(lista, chave, zero, acumular) {
  const por = new Map();
  lista.forEach((x) => { const k = chave(x); if (!por.has(k)) por.set(k, { nome: k, ...zero }); acumular(por.get(k), x); });
  return [...por.values()];
}
const porCategoria = (lista) => agrupar(lista, (m) => m.categoria, { qtd: 0, total: 0 }, (g, m) => { g.qtd++; g.total = arred(g.total + m.valor); }).sort((a, b) => b.total - a.total || porNome(a, b));
function montarRelatorio(i) {
  const movs = noPeriodo(movimentosDoLucro(), i.ini, i.fim), at = noPeriodo(extras.atendimentos, i.ini, i.fim), t = calcularTotais(i.ini, i.fim), vendas = noPeriodo(extras.movimentosProduto, i.ini, i.fim).filter((m) => m.tipo === "venda");
  const meses = [];
  for (let [a, m] = i.ini.split("-").map(Number), k = i.ini.slice(0, 7); k <= i.fim.slice(0, 7) && meses.length < 120; m++) {
    if (m > 12) { m = 1; a++; }
    k = a + "-" + String(m).padStart(2, "0");
    if (k > i.fim.slice(0, 7)) break;
    const x = calcularTotais(k + "-01" < i.ini ? i.ini : k + "-01", k + "-31" > i.fim ? i.fim : k + "-31");
    meses.push({ nome: String(m).padStart(2, "0") + "/" + a, ...x });
  }
  const materiaisUsados = at.flatMap(materiaisDe);
  return {
    ...i, totais: t, antes: calcularTotais(i.antesIni, i.antesFim), compras: [totalComprasEstoque(i.ini, i.fim), totalComprasEstoque(i.antesIni, i.antesFim)], margem: t.ganhos > 0 ? Math.round(t.lucro / t.ganhos * 100) : null, meses,
    ganhos: porCategoria(movs.filter((m) => m.tipo === "ganho")), despesas: porCategoria(movs.filter((m) => naturezaDaMovimentacao(m) === "profissional")), pessoais: porCategoria(movs.filter(ehDespesaPessoal)),
    servicos: agrupar(at, (a) => a.nome, { qtd: 0, total: 0, materiais: 0, comissoes: 0 }, (g, a) => { g.qtd++; g.total = arred(g.total + a.valor); g.materiais = arred(g.materiais + custoDosMateriais(a)); g.comissoes = arred(g.comissoes + valorDaComissao(a)); }).sort((a, b) => b.total - a.total || porNome(a, b)),
    clientes: agrupar(at.filter((a) => nomeDoCliente(a.clienteId)), (a) => a.clienteId, { qtd: 0, total: 0 }, (g, a) => { g.qtd++; g.total = arred(g.total + a.valor); }).map((g) => ({ ...g, nome: nomeDoCliente(g.nome) })).sort((a, b) => b.total - a.total || porNome(a, b)).slice(0, 10),
    produtos: agrupar(vendas, (m) => m.nome, { qtd: 0, total: 0, custo: 0 }, (g, m) => { g.qtd = arredQtd(g.qtd + m.qtd); g.total = arred(g.total + m.valor); g.custo = arred(g.custo + custoDaVenda(m)); }).sort((a, b) => b.total - a.total || porNome(a, b)),
    materiais: agrupar(materiaisUsados, (m) => m.nome, { qtd: 0, total: 0 }, (g, m) => { g.qtd = arredQtd(g.qtd + m.qtd); g.total = arred(g.total + custoDoMaterial(m)); }).sort((a, b) => b.total - a.total || porNome(a, b)),
    pagamentos: agrupar(at.filter(pagamentoDe), pagamentoDe, { qtd: 0, total: 0, taxa: 0 }, (g, a) => { g.qtd++; g.total = arred(g.total + a.valor); g.taxa = arred(g.taxa + valorDaTaxa(a)); }).map((g) => ({ ...g, nome: FORMAS_PAGAMENTO[g.nome] })).sort((a, b) => b.total - a.total || porNome(a, b)),
    perdas: agrupar(noPeriodo(extras.movimentosProduto, i.ini, i.fim).filter(ehPerda), (m) => m.nome, { qtd: 0, total: 0 }, (g, m) => { g.qtd = arredQtd(g.qtd - m.qtd); g.total = arred(g.total + custoDaPerda(m)); }).sort((a, b) => b.total - a.total || porNome(a, b)),
    comissoes: calcularComissoes(i.ini, i.fim).filter((c) => c.qtd || c.pago)
  };
}
const variacao = (agora, antes) => (antes > 0 ? (agora >= antes ? "+" : "") + Math.round((agora - antes) / antes * 100) + "%" : "—");
const porcento = (parte, todo) => (todo > 0 ? Math.round(parte / todo * 100) + "%" : "—");
/* Tabelas do relatório: [título, cabeçalho, linhas]. Células: texto, número de quantidade ou { r: reais }. A tela e a planilha saem daqui. */
function tabelasDoRelatorio(r) {
  const R = (v) => ({ r: v }), t = r.totais, a = r.antes, linhas = [];
  const linha = (nome, k) => linhas.push([nome, R(t[k]), R(a[k]), variacao(t[k], a[k])]);
  linha("Ganhos", "ganhos"); linha("Despesas do trabalho", "despesas"); linha("Lucro produzido", "lucro");
  if (t.pessoais > 0 || a.pessoais > 0) { linha("Despesas pessoais", "pessoais"); linha("Sobra", "saldo"); }
  const [compras, comprasAntes] = r.compras;
  if (compras > 0 || comprasAntes > 0) linhas.push(["Compras de estoque (fora do lucro)", R(compras), R(comprasAntes), variacao(compras, comprasAntes)]);
  const cat = (lista) => { const total = somar(lista, (g) => g.total); return lista.map((g) => [g.nome, g.qtd, R(g.total), porcento(g.total, total)]); };
  return [
    ["Resumo", ["", "Período", "Anterior", "Variação"], linhas],
    ["Mês a mês", ["Mês", "Ganhos", "Despesas", "Lucro"], r.meses.length > 1 ? r.meses.map((m) => [m.nome, R(m.ganhos), R(m.despesas), R(m.lucro)]) : []],
    ["Ganhos por categoria", ["Categoria", "Qtd.", "Total", "Parte"], cat(r.ganhos)],
    ["Despesas do trabalho por categoria", ["Categoria", "Qtd.", "Total", "Parte"], cat(r.despesas)],
    ["Despesas pessoais por categoria", ["Categoria", "Qtd.", "Total", "Parte"], cat(r.pessoais)],
    ["Serviços", ["Serviço", "Qtd.", "Faturado", "Material", "Comissão"], r.servicos.map((s) => [s.nome, s.qtd, R(s.total), R(s.materiais), R(s.comissoes)])],
    ["Formas de pagamento", ["Forma", "Qtd.", "Recebido", "Taxa"], r.pagamentos.map((p) => [p.nome, p.qtd, R(p.total), R(p.taxa)])],
    ["Clientes que mais gastaram", ["Cliente", "Visitas", "Total"], r.clientes.map((c) => [c.nome, c.qtd, R(c.total)])],
    ["Produtos vendidos", ["Produto", "Qtd.", "Vendido", "Custo"], r.produtos.map((p) => [p.nome, p.qtd, R(p.total), R(p.custo)])],
    ["Materiais usados", ["Material", "Qtd.", "Custo"], r.materiais.map((m) => [m.nome, m.qtd, R(m.total)])],
    ["Perdas de estoque", ["Produto", "Qtd.", "Custo"], r.perdas.map((m) => [m.nome, m.qtd, R(m.total)])],
    ["Comissões", ["Profissional", "Atend.", "Gerado", "Pago"], r.comissoes.map((c) => [c.nome, c.qtd, R(c.gerado), R(c.pago)])]
  ].filter(([, , l]) => l.length);
}
const textoDaCelula = (c) => (c && typeof c === "object" ? c.r.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : typeof c === "number" ? qtdTexto(c) : c);
const intervaloDoRelatorio = () => intervaloPro($("relPeriodo").value, new Date(), $("relInicio").value, $("relFim").value);
function renderizarRelatorios() {
  const pro = recursoLiberado("relatorios"), box = $("relatorioAvancado");
  $("cardRelatorios").hidden = !pro;
  box.innerHTML = "";
  if (!pro) return;
  $("relDatas").hidden = $("relPeriodo").value !== "datas";
  $("btnRelatorioPlanilha").hidden = !recursoLiberado("planilha");
  const i = intervaloDoRelatorio();
  $("btnRelatorioPlanilha").disabled = !i;
  aviso("mensagemRelatorio", i ? "" : "Escolha as duas datas, com a primeira antes da segunda.", false);
  if (!i) return;
  const r = montarRelatorio(i);
  box.append(el("p", "dica", "De " + formatarData(i.ini) + " a " + formatarData(i.fim) + ", comparado com " + formatarData(i.antesIni) + " a " + formatarData(i.antesFim) + "." + (r.margem === null ? "" : " Margem de lucro: " + r.margem + "%.") + " Valores em reais."));
  tabelasDoRelatorio(r).forEach(([titulo, cabecalho, linhas]) => {
    const bloco = el("div", "pro-rel"), tab = el("table"), cab = el("thead"), corpo = el("tbody"), tr = el("tr");
    cabecalho.forEach((c) => { const th = el("th", "", c); th.scope = "col"; tr.append(th); });
    linhas.forEach((l) => { const x = el("tr"); l.forEach((c) => x.append(el("td", "", textoDaCelula(c)))); corpo.append(x); });
    cab.append(tr); tab.append(cab, corpo); bloco.append(el("h4", "", titulo), tab); box.append(bloco);
  });
  if (r.materiais.length || r.comissoes.length || r.produtos.length || r.compras[0] > 0) box.append(el("p", "dica", "O lucro desconta a comissão e o material no dia do atendimento, e o custo do produto no dia da venda. Compras de estoque e pagamentos de comissão são saída de dinheiro e não descontam de novo."));
}

/* ---------- 7. Planilha (CSV) ---------- */
// Ponto e vírgula, vírgula decimal e marca UTF-8: é o que o Excel em português abre direto. Texto que começa como fórmula recebe um
// apóstrofo na frente, para a planilha nunca executar o que alguém digitou num nome ou numa descrição.
function celulaCsv(c) {
  const v = c && typeof c === "object" ? c.r : c;
  if (typeof v === "number") return isFinite(v) ? String(v).replace(".", ",") : "";
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !/^[+-]?\d+%$/.test(t)) t = "'" + t;
  return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
const paraCsv = (linhas) => "\uFEFF" + linhas.map((l) => l.map(celulaCsv).join(";")).join("\r\n") + "\r\n";
const simNao = (v) => (v ? "Sim" : "Não");
/* chave: [nome, tem período, cabeçalho, linhas(registros do período)] */
const PLANILHAS = Object.freeze({
  movimentacoes: ["Movimentações do Financeiro", true, ["Data", "Tipo", "Grupo", "Categoria", "Descrição", "Valor"], (l) => l.map((m) => [formatarData(m.data), m.tipo === "ganho" ? "Ganho" : "Despesa", m.foraDoLucro || { receita: "Receita", profissional: "Trabalho", pessoal: "Pessoal" }[naturezaDaMovimentacao(m)], m.categoria, m.descricao, m.valor])],
  atendimentos: ["Atendimentos", true, ["Data", "Serviço", "Cliente", "Preço de tabela", "Desconto", "Valor cobrado", "Recebido", "Brinde", "Profissional", "Comissão (%)", "Comissão", "Materiais", "Custo dos materiais", "Observação", "Forma de pagamento", "Taxa do cartão (%)", "Taxa do cartão"],
    (l) => l.map((a) => { const c = comissaoDe(a); return [formatarData(a.data), a.nome, nomeDoCliente(a.clienteId), a.precoTabela, a.desconto, a.valor, simNao(a.recebido !== false), simNao(a.brinde), c ? c.nome : "", c ? c.percentual : "", c ? valorDaComissao(a) : "", materiaisDe(a).map((m) => qtdTexto(m.qtd) + " " + m.nome).join(", "), custoDosMateriais(a), a.observacao, FORMAS_PAGAMENTO[pagamentoDe(a)] || "", taxaDe(a) || "", valorDaTaxa(a) || ""]; })],
  turnos: ["Turnos", true, ["Data", "Início", "Término", "Minutos", "Ganhos", "Entregas ou corridas", "Km"], (l) => l.map((t) => [formatarData(t.data), t.inicio, t.fim, t.minutos, t.ganhos, t.entregas, t.km])],
  combustivel: ["Abastecimentos", true, ["Data", "Veículo", "Km inicial", "Km final", "Km por litro", "Preço por litro", "Valor"], (l) => l.map((c) => [formatarData(c.data), nomeDoVeiculo(c.veiculoId), c.kmInicial, c.kmFinal, c.consumo, c.preco, c.custo])],
  manutencoes: ["Manutenções", true, ["Data", "Veículo", "Descrição", "Km", "Valor"], (l) => l.map((m) => [formatarData(m.data), nomeDoVeiculo(m.veiculoId), nomeManutencao(m), m.km, m.valor])],
  clientes: ["Clientes", false, ["Nome", "Telefone", "Observação", "Atendimentos", "Total gasto", "Última visita"], () => { const e = estatisticasDosClientes(); return clientesOrdenados().map((c) => { const x = e.get(c.id); return [c.nome, c.telefone, c.observacao, x.qtd, x.total, x.ultima ? formatarData(x.ultima) : ""]; }); }],
  produtos: ["Produtos e estoque", false, ["Produto", "Estoque", "Custo", "Preço de venda", "Avisar em", "Ativo"], () => { const e = calcularEstoques(); return [...extras.produtos].sort(porNome).map((p) => [p.nome, e.get(p.id) || 0, p.custo, p.preco, p.minimo, simNao(p.ativo !== false)]); }],
  movimentosProduto: ["Vendas, compras, perdas e ajustes de estoque", true, ["Data", "Tipo", "Produto", "Quantidade", "Valor", "Observação", "Custo do que foi vendido ou perdido"], (l) => l.map((m) => [formatarData(m.data), tipoDoMovimento(m), m.nome, m.tipo === "venda" ? -m.qtd : m.qtd, m.valor, m.observacao, (m.tipo === "venda" || ehPerda(m)) && ehNumero(m.custo) ? arred(Math.abs(m.qtd) * m.custo) : ""])],
  pagamentosComissao: ["Pagamentos de comissão", true, ["Data", "Profissional", "Valor"], (l) => l.map((x) => [formatarData(x.data), x.nome, x.valor])]
});
// Receita menos Trabalho dá o mesmo lucro das telas. O dinheiro que saiu sem entrar nessa conta continua na lista, com o grupo que diz por quê.
function movimentacoesParaPlanilha() {
  const l = movimentosDoLucro(), no = new Set(l);
  return l === movimentacoes ? l : [...l, ...movimentacoes.filter((m) => !no.has(m)).map((m) => ({ ...m, foraDoLucro: m.origem.tipo === "comissao" ? "Já descontado" : "Compra de estoque" }))];
}
function montarPlanilha(chave, periodo, hoje = new Date()) {
  const [, temPeriodo, cabecalho, linhas] = PLANILHAS[chave], i = periodo === "tudo" ? { ini: "", fim: "9999-12-31" } : intervaloPro(periodo, hoje), lista = chave === "movimentacoes" ? movimentacoesParaPlanilha() : listaDaMemoria(chave), dados = linhas(temPeriodo ? maisRecentes(noPeriodo(lista, i.ini, i.fim)) : []);
  const fora = cfgPlanilha.fora[chave] || [], fica = cabecalho.map((c, n) => n).filter((n) => !fora.includes(cabecalho[n])), so = (l) => fica.map((n) => l[n]);
  return { total: dados.length, csv: paraCsv([cabecalho, ...dados].map(so)), cabecalho: so(cabecalho), dados: dados.map(so), resumo: resumoDaPlanilha(chave, cabecalho, dados), ...i };
}

/* --- Personalização: { formato, nome, cor, fora: { lista: [colunas escondidas] } }, só neste aparelho --- */
const CHAVE_PLANILHA = "movix:planilha";
const CORES_PLANILHA = Object.freeze({ roxo: ["Roxo do Movix", "5B21B6", "F3EEFF"], azul: ["Azul", "1D4ED8", "EEF4FF"], verde: ["Verde", "047857", "ECFDF5"], grafite: ["Grafite", "374151", "F3F4F6"] });
let cfgPlanilha = normalizarCfgPlanilha(null);
function normalizarCfgPlanilha(c) {
  const o = c && typeof c === "object" ? c : {}, fora = {};
  Object.keys(PLANILHAS).forEach((k) => {
    const l = o.fora && Array.isArray(o.fora[k]) ? PLANILHAS[k][2].filter((x) => o.fora[k].includes(x)) : [];
    if (l.length && l.length < PLANILHAS[k][2].length) fora[k] = l;      // nunca uma planilha sem coluna
  });
  return { formato: o.formato === "csv" ? "csv" : "excel", nome: typeof o.nome === "string" ? o.nome.trim().slice(0, 60) : "", cor: Object.prototype.hasOwnProperty.call(CORES_PLANILHA, o.cor) ? o.cor : "roxo", fora };
}
function lerCfgPlanilha() { try { return normalizarCfgPlanilha(JSON.parse(localStorage.getItem(CHAVE_PLANILHA))); } catch (erro) { return normalizarCfgPlanilha(null); } }
function mudarCfgPlanilha(parte) {
  cfgPlanilha = normalizarCfgPlanilha({ ...cfgPlanilha, ...parte });
  try { localStorage.setItem(CHAVE_PLANILHA, JSON.stringify(cfgPlanilha)); } catch (erro) { /* vale só até fechar */ }
  $("planilhaSoExcel").hidden = cfgPlanilha.formato === "csv";
}
function mostrarColunasPlanilha() {
  const chave = $("planilhaDados").value, box = $("planilhaColunas"), fora = cfgPlanilha.fora[chave] || [];
  box.innerHTML = "";
  PLANILHAS[chave][2].forEach((nome) => {
    const l = el("label", "check"), c = el("input");
    c.type = "checkbox"; c.value = nome; c.checked = !fora.includes(nome);
    c.addEventListener("change", () => {
      const marcadas = [...box.querySelectorAll("input")].filter((x) => x.checked).length;
      if (!marcadas) { c.checked = true; return aviso("mensagemPlanilha", "Deixe pelo menos uma coluna.", true); }
      aviso("mensagemPlanilha", "", false);
      mudarCfgPlanilha({ fora: { ...cfgPlanilha.fora, [chave]: [...box.querySelectorAll("input")].filter((x) => !x.checked).map((x) => x.value) } });
    });
    l.append(c, document.createTextNode(" " + nome)); box.append(l);
  });
}

/* --- Excel (.xlsx): um zip sem compressão com os XML do formato, montado aqui, sem biblioteca nem internet ---
   Todo texto vai como texto (inlineStr): nada que alguém digitou vira fórmula. */
const COLUNAS_REAIS = new Set(["Valor", "Preço de tabela", "Desconto", "Valor cobrado", "Comissão", "Custo dos materiais", "Ganhos", "Preço por litro", "Total gasto", "Custo", "Preço de venda", "Custo do que foi vendido ou perdido", "Taxa do cartão"]);
const COLUNAS_SOMADAS = Object.freeze({ atendimentos: ["Desconto", "Valor cobrado", "Comissão", "Custo dos materiais", "Taxa do cartão"], turnos: ["Minutos", "Ganhos", "Entregas ou corridas", "Km"], combustivel: ["Valor"], manutencoes: ["Valor"], clientes: ["Atendimentos", "Total gasto"], pagamentosComissao: ["Valor"] });
// Linhas de total. No Financeiro, a mesma conta das telas: Receita menos Trabalho = lucro. Listas que misturam entradas e saídas não têm soma.
function resumoDaPlanilha(chave, cabecalho, dados) {
  const total = (n, filtro = () => true) => arred(dados.filter(filtro).reduce((s, l) => s + (ehNumero(l[n]) ? l[n] : 0), 0));
  if (chave === "movimentacoes") {
    const g = (nome) => total(5, (l) => l[2] === nome), receita = g("Receita"), trabalho = g("Trabalho"), pessoal = g("Pessoal");
    return [["Ganhos", { r: receita }], ["Despesas do trabalho", { r: trabalho }], ["Lucro", { r: arred(receita - trabalho) }], ...(pessoal > 0 ? [["Despesas pessoais", { r: pessoal }]] : [])];
  }
  return (COLUNAS_SOMADAS[chave] || []).map((c) => { const v = total(cabecalho.indexOf(c)); return ["Total: " + c, COLUNAS_REAIS.has(c) ? { r: v } : v]; });
}
const xmlTexto = (t) => String(t).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const letraColuna = (n) => (n > 25 ? letraColuna(Math.floor(n / 26) - 1) : "") + String.fromCharCode(65 + n % 26);
// estilos (posição em cellXfs): 0 comum, 1 nome, 2 subtítulo, 3 cabeçalho, 4 texto, 5 número, 6 reais, 7 data; +4 = linha com fundo; 12 rótulo do total, 13 total em reais, 14 total em número, 15 cabeçalho de coluna de números
function estilosXlsx(cor) {
  const [, forte, claro] = CORES_PLANILHA[cor], borda = '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE5E7EB"/></bottom><diagonal/></border>';
  const xf = (num, fonte, fundo, bordaId, extra = "") => `<xf numFmtId="${num}" fontId="${fonte}" fillId="${fundo}" borderId="${bordaId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${extra ? ` applyAlignment="1">${extra}</xf>` : "/>"}`;
  const quebra = '<alignment horizontal="left" vertical="top" wrapText="1" indent="1"/>', topo = '<alignment vertical="top"/>', corpo = (f) => xf(0, 0, f, 1, quebra) + xf(0, 0, f, 1, topo) + xf(164, 0, f, 1, topo) + xf(165, 0, f, 1, '<alignment horizontal="left" vertical="top" indent="1"/>');
  return '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="[$R$-416]\\ #,##0.00;[Red]\\-[$R$-416]\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>'
    + `<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="18"/><color rgb="FF${forte}"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF${forte}"/><name val="Calibri"/></font></fonts>`
    + `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${forte}"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${claro}"/></patternFill></fill></fills>`
    + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${borda}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="16">`
    + xf(0, 0, 0, 0) + xf(0, 1, 0, 0) + xf(0, 2, 0, 0) + xf(0, 3, 2, 0, '<alignment horizontal="left" vertical="center" wrapText="1" indent="1"/>') + corpo(0) + corpo(3) + xf(0, 4, 3, 1, '<alignment horizontal="left" indent="1"/>') + xf(164, 4, 3, 1) + xf(0, 4, 3, 1) + xf(0, 3, 2, 0, '<alignment horizontal="right" vertical="center" wrapText="1"/>')
    + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}
/* folha: { nome, topo: [linhas de texto], cabecalho, dados, resumo } */
function folhaXlsx(f) {
  const linhas = [], larguras = f.cabecalho.map((c) => Math.min(24, String(c).length + 4));
  const celula = (n, linha, v, estilo) => {
    const ref = `r="${letraColuna(n)}${linha}" s="${estilo}"`;
    return typeof v === "number" ? `<c ${ref}><v>${v}</v></c>` : v === "" ? `<c ${ref}/>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${xmlTexto(v)}</t></is></c>`;
  };
  const linha = (celulas, altura) => { const n = linhas.length + 1; linhas.push(`<row r="${n}"${altura ? ` ht="${altura}" customHeight="1"` : ""}>${celulas(n)}</row>`); };
  f.topo.forEach((t, i) => linha((n) => celula(0, n, t, i ? 2 : 1), i ? 0 : 27));
  linha(() => "");
  const cab = linhas.length + 1;
  linha((n) => f.cabecalho.map((c, i) => celula(i, n, c, f.dados.some((l) => typeof l[i] === "number" || (l[i] && typeof l[i] === "object")) ? 15 : 3)).join(""), 24);
  f.dados.forEach((l, k) => linha((n) => l.map((c, i) => {
    let v = c && typeof c === "object" ? c.r : c, tipo = 0;
    if (v === null || v === undefined || (typeof v === "number" && !isFinite(v))) v = "";
    if (typeof v === "number") tipo = typeof c === "object" || COLUNAS_REAIS.has(f.cabecalho[i]) ? 2 : 1;
    else { const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(v); if (m && ["Data", "Última visita"].includes(f.cabecalho[i])) { v = Date.UTC(+m[3], m[2] - 1, +m[1]) / 86400000 + 25569; tipo = 3; } }
    larguras[i] = Math.max(larguras[i], Math.min(42, tipo === 2 ? textoDaCelula({ r: v }).length + 6 : tipo === 3 ? 13 : String(v).length + 4));
    return celula(i, n, v, 4 + tipo + (k % 2 ? 4 : 0));
  }).join("")));
  const fim = linhas.length;
  if (f.resumo && f.resumo.length) { linha(() => ""); f.resumo.forEach(([nome, v]) => linha((n) => celula(0, n, nome, 12) + celula(1, n, typeof v === "object" ? v.r : v, typeof v === "object" ? 13 : 14))); larguras[0] = Math.max(larguras[0], ...f.resumo.map(([nome]) => nome.length + 3)); larguras[1] = Math.max(larguras[1] || 0, 16); }
  return '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
    + `<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${cab}" topLeftCell="A${cab + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    + `<sheetData>${linhas.join("")}</sheetData>${f.dados.length ? `<autoFilter ref="A${cab}:${letraColuna(f.cabecalho.length - 1)}${fim}"/>` : ""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${f.cabecalho.length > 6 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}
function montarXlsx(folhas, cor = cfgPlanilha.cor) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', P = "http://schemas.openxmlformats.org/", nomes = folhas.map((f) => f.nome.replace(/[[\]:*?/\\]/g, " ").slice(0, 31));
  return zipSemCompressao([
    ["[Content_Types].xml", X + `<Types xmlns="${P}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${folhas.map((f, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", X + `<Relationships xmlns="${P}package/2006/relationships"><Relationship Id="rId1" Type="${P}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", X + `<workbook xmlns="${P}spreadsheetml/2006/main" xmlns:r="${P}officeDocument/2006/relationships"><sheets>${nomes.map((n, i) => `<sheet name="${xmlTexto(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", X + `<Relationships xmlns="${P}package/2006/relationships">${folhas.map((f, i) => `<Relationship Id="rId${i + 1}" Type="${P}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${folhas.length + 1}" Type="${P}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", X + estilosXlsx(cor)],
    ...folhas.map((f, i) => ["xl/worksheets/sheet" + (i + 1) + ".xml", X + folhaXlsx(f)])
  ]);
}
const TABELA_CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABELA_CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipSemCompressao(arquivos) {
  const cod = new TextEncoder(), partes = [], indice = []; let pos = 0;
  const cabecalho = (assinatura, campos) => { const v = new DataView(new ArrayBuffer(4 + campos.reduce((s, [t]) => s + t, 0))); let p = 4; v.setUint32(0, assinatura, true); campos.forEach(([t, x]) => { if (t === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += t; }); return new Uint8Array(v.buffer); };
  const DATA = 0x21;                                   // 01/01/1980: o arquivo não precisa contar a hora em que foi feito
  arquivos.forEach(([nome, texto]) => {
    const n = cod.encode(nome), b = cod.encode(texto), crc = crc32(b), comum = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, DATA], [4, crc], [4, b.length], [4, b.length], [2, n.length], [2, 0]];
    partes.push(cabecalho(0x04034b50, comum), n, b);
    indice.push(cabecalho(0x02014b50, [[2, 20], ...comum, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]), n);
    pos += 30 + n.length + b.length;
  });
  const tam = indice.reduce((s, x) => s + x.length, 0), tudo = [...partes, ...indice, cabecalho(0x06054b50, [[2, 0], [2, 0], [2, arquivos.length], [2, arquivos.length], [4, tam], [4, pos], [2, 0]])];
  const saida = new Uint8Array(tudo.reduce((s, x) => s + x.length, 0)); let p = 0;
  tudo.forEach((x) => { saida.set(x, p); p += x.length; });
  return saida;
}
const paraBase64 = (b) => { let t = ""; for (let i = 0; i < b.length; i += 8190) t += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return t; };   // 8190 é múltiplo de 3: os pedaços se juntam sem sobra
const TIPO_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const topoDaPlanilha = (titulo, detalhe) => [cfgPlanilha.nome || "Movix", titulo + (detalhe ? " • " + detalhe : ""), "Gerado em " + formatarData(dataParaTexto(new Date()))];
// No app Android, o seletor de arquivos do sistema (mesmo plugin do backup); no navegador, download. Devolve "salvo", "cancelado" ou "erro".
async function salvarPlanilha(nome, conteudo) {          // texto (CSV) ou bytes (Excel)
  const excel = typeof conteudo !== "string";
  if (appNativo()) {
    try {
      const r = await window.Capacitor.registerPlugin("BackupFile").save(excel ? { fileName: nome, content: paraBase64(conteudo), encoding: "base64", mimeType: TIPO_XLSX } : { fileName: nome, content: conteudo, mimeType: "text/csv" });
      return r && r.saved ? "salvo" : r && r.cancelled ? "cancelado" : "erro";
    } catch (erro) { console.error("Erro ao salvar a planilha:", erro); return "erro"; }
  }
  const url = URL.createObjectURL(new Blob([conteudo], { type: excel ? TIPO_XLSX : "text/csv;charset=utf-8" })), a = el("a");
  a.href = url; a.download = nome;
  document.body.append(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  return "salvo";
}
const MENSAGEM_PLANILHA = Object.freeze({ salvo: "Planilha gerada", cancelado: "Exportação cancelada.", erro: "Não foi possível salvar a planilha." });
async function aoExportarPlanilha() {
  const id = "mensagemPlanilha", chave = $("planilhaDados").value;
  if (!recursoLiberado("planilha")) return aviso(id, "Exportar em planilha é do PRO.", true);
  const p = montarPlanilha(chave, $("planilhaPeriodo").value);
  if (!p.total) return aviso(id, "Não há nada para exportar nesse período.", true);
  const excel = cfgPlanilha.formato === "excel", ate = p.fim === "9999-12-31";
  const r = await salvarPlanilha("movix-" + chave.toLowerCase() + "-" + dataParaTexto(new Date()) + (excel ? ".xlsx" : ".csv"),
    excel ? montarXlsx([{ nome: PLANILHAS[chave][0], topo: topoDaPlanilha(PLANILHAS[chave][0], !PLANILHAS[chave][1] ? "" : ate ? "todo o período" : "de " + formatarData(p.ini) + " a " + formatarData(p.fim)), cabecalho: p.cabecalho, dados: p.dados, resumo: p.resumo }]) : p.csv);
  aviso(id, MENSAGEM_PLANILHA[r] + (r === "salvo" ? " com " + p.total + (p.total === 1 ? " linha." : " linhas.") : ""), r === "erro");
}
async function aoExportarRelatorio() {
  const i = intervaloDoRelatorio();
  if (!i || !recursoLiberado("planilha") || !recursoLiberado("relatorios")) return;
  if (cfgPlanilha.formato === "excel") {
    const periodo = "de " + formatarData(i.ini) + " a " + formatarData(i.fim) + ", comparado com " + formatarData(i.antesIni) + " a " + formatarData(i.antesFim);
    const folhas = tabelasDoRelatorio(montarRelatorio(i)).map(([titulo, cabecalho, dados]) => ({ nome: titulo, topo: topoDaPlanilha(titulo, periodo), cabecalho, dados }));
    const x = await salvarPlanilha("movix-relatorio-" + i.ini + "-a-" + i.fim + ".xlsx", montarXlsx(folhas));
    return aviso("mensagemRelatorio", MENSAGEM_PLANILHA[x] + (x === "salvo" ? "." : ""), x === "erro");
  }
  const linhas = [["Relatório do Movix", formatarData(i.ini) + " a " + formatarData(i.fim)], ["Comparado com", formatarData(i.antesIni) + " a " + formatarData(i.antesFim)]];
  tabelasDoRelatorio(montarRelatorio(i)).forEach(([titulo, cabecalho, l]) => linhas.push([], [titulo], cabecalho, ...l));
  const r = await salvarPlanilha("movix-relatorio-" + i.ini + "-a-" + i.fim + ".csv", paraCsv(linhas));
  aviso("mensagemRelatorio", MENSAGEM_PLANILHA[r] + (r === "salvo" ? "." : ""), r === "erro");
}
function ajustarPlanilha() {
  const chave = $("planilhaDados").value, temPeriodo = PLANILHAS[chave][1], nota = $("notaPlanilha");
  $("planilhaPeriodo").disabled = !temPeriodo;
  const pessoas = ["clientes", "atendimentos", "pagamentosComissao"].includes(chave);
  nota.textContent = [temPeriodo ? "" : "Esta lista sai completa, sem período.", pessoas ? "O arquivo leva nomes de outras pessoas e não tem senha: guarde em um lugar só seu." : ""].filter(Boolean).join(" ");
  nota.hidden = !nota.textContent;
  mostrarColunasPlanilha();
}

/* ---------- 8. Tela e início ---------- */
function renderizarNegocio() {
  if (!$("cardProdutos")) return;
  renderizarProdutos();
  renderizarComissoes();
  renderizarRelatorios();
  $("cardPlanilha").hidden = !recursoLiberado("planilha");
}
function iniciarNegocio() {
  if (!$("cardProdutos")) return;
  const opcoes = (id, itens) => itens.forEach(([v, t]) => { const o = el("option", "", t); o.value = v; $(id).append(o); });
  opcoes("relPeriodo", [...PERIODOS_PRO, ["datas", "Escolher as datas"]]);
  opcoes("planilhaPeriodo", [...PERIODOS_PRO, ["tudo", "Todo o período"]]);
  opcoes("planilhaDados", Object.entries(PLANILHAS).map(([k, p]) => [k, p[0]]));
  $("formProduto").addEventListener("submit", aoCadastrarProduto);
  $("formMovProduto").addEventListener("submit", umaVez("btnMovProduto", registrarMovProduto));
  ["movProdTipo", "movProdProduto"].forEach((id) => $(id).addEventListener("change", () => ajustarFormMovProduto(true)));
  $("movProdQtd").addEventListener("input", () => ajustarFormMovProduto(true));
  $("atendServico").addEventListener("change", limparMateriaisDoAtendimento);   // outro serviço, outros materiais; "Registrar outro igual" repete os mesmos
  $("btnAddMaterial").addEventListener("click", aoAdicionarMaterial);
  $("formProfissional").addEventListener("submit", aoCadastrarProfissional);
  $("formPagComissao").addEventListener("submit", umaVez("btnPagComissao", registrarPagComissao));
  $("pagComProfissional").addEventListener("change", sugerirPagamentoComissao);
  ["relPeriodo", "relInicio", "relFim"].forEach((id) => $(id).addEventListener("change", renderizarRelatorios));
  $("btnRelatorioPlanilha").addEventListener("click", aoExportarRelatorio);
  $("planilhaDados").addEventListener("change", ajustarPlanilha);
  opcoes("planilhaCor", Object.entries(CORES_PLANILHA).map(([k, c]) => [k, c[0]]));
  cfgPlanilha = lerCfgPlanilha();
  $("planilhaFormato").value = cfgPlanilha.formato; $("planilhaNome").value = cfgPlanilha.nome; $("planilhaCor").value = cfgPlanilha.cor;
  $("planilhaSoExcel").hidden = cfgPlanilha.formato === "csv";
  $("planilhaFormato").addEventListener("change", (ev) => mudarCfgPlanilha({ formato: ev.target.value }));
  $("planilhaCor").addEventListener("change", (ev) => mudarCfgPlanilha({ cor: ev.target.value }));
  $("planilhaNome").addEventListener("input", (ev) => mudarCfgPlanilha({ nome: ev.target.value }));
  $("btnPlanilha").addEventListener("click", aoExportarPlanilha);
  document.addEventListener("movix:plano", renderizarNegocio);
  ajustarPlanilha();
  renderizarServicos();                            // os atendimentos já mostrados ganham o texto de comissão e materiais
  // a primeira tela saiu antes deste arquivo carregar, sem as comissões: quem as usa vê tudo de novo com o lucro certo
  if (movimentosDoLucro() !== movimentacoes) atualizarTela(); else renderizarNegocio();
}
iniciarNegocio();
