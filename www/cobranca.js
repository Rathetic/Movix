/* =====================================================
   Movix – mensagens prontas no WhatsApp (cobrança, recibo, convite) e forma de pagamento do atendimento

   REGRAS
     • O Movix só abre o WhatsApp com o texto pronto. Quem confere e envia é a pessoa; nada fica registrado como "enviado".
     • Cobrança: junta tudo o que o mesmo cliente tem a receber. Sem cliente cadastrado, cobra só aquele atendimento.
     • Recibo: só para o que já foi recebido. O texto diz que não substitui nota fiscal.
     • Convite: para quem está sem visita há mais de DIAS_CLIENTE_SUMIDO dias e não tem horário marcado daqui para a frente.
     • Taxa do cartão: a conta fica no negocio.js (movimentosDoLucro). Aqui ficam só os campos.
   Carregado depois do agenda.js.
   ===================================================== */
const abrirNoWhats = (telefone, texto) => window.open("https://wa.me/" + telefoneDoWhats(telefone) + "?text=" + paraLink(texto), "_blank", "noopener");
const clienteDe = (a) => extras.clientes.find((c) => c.id === a.clienteId) || null;
const saudacao = (c) => "Oi" + (c ? ", " + nomeParaChamar(c.nome) : "") + "!";

function pendentesParaCobrar(a) {
  return clienteDe(a) ? maisRecentes(atendimentosAReceber().filter((x) => x.clienteId === a.clienteId)).reverse() : [a];
}
function mensagemDeCobranca(a) {
  const lista = pendentesParaCobrar(a), ano = String(new Date().getFullYear()), item = (x) => x.nome + " (" + formatarData(x.data).slice(0, x.data.startsWith(ano) ? 5 : 10) + ")", total = formatarMoeda(arred(lista.reduce((s, x) => s + x.valor, 0)));
  return saudacao(clienteDe(a)) + " Tudo bem? " + (lista.length === 1 ? "Ficou pendente o valor de " + total + " do atendimento: " + item(a) + "."
    : "Ficaram pendentes estes atendimentos:\n" + lista.map((x) => "• " + item(x) + ": " + formatarMoeda(x.valor)).join("\n") + "\nTotal: " + total + ".") + "\nQuando puder, me avise como prefere pagar. Obrigado!";
}
function mensagemDeRecibo(a) {
  const c = clienteDe(a), p = pagamentoDe(a);
  return "*Recibo*\nRecebi" + (c ? " de " + c.nome : "") + " o valor de " + formatarMoeda(a.valor) + ".\nServiço: " + a.nome + "\nData do atendimento: " + formatarData(a.data)
    + (p ? "\nPagamento: " + FORMAS_PAGAMENTO[p] : "") + "\n\nObrigado pela preferência!\n_Este recibo não substitui a nota fiscal._";
}
const mensagemDeConvite = (c) => saudacao(c) + " Tudo bem? Faz um tempo que você não aparece por aqui. Quer marcar um horário? É só me responder com o melhor dia para você.";
// "function", e não const: o script.js, que carrega antes, procura estas com typeof
function temHorarioMarcado(c, hoje = dataParaTexto(new Date())) { return extras.agenda.some((h) => h.clienteId === c.id && h.data >= hoje && horarioAberto(h)); }

function botaoDoWhats(rotulo, nome, aoTocar) {
  const b = el("button", "btn-alternar", rotulo);
  b.type = "button";
  b.setAttribute("aria-label", rotulo + " no WhatsApp: " + nome);
  b.addEventListener("click", aoTocar);
  return b;
}
function podeTerRecibo(a) { return a.valor > 0 && a.recebido !== false; }
function botaoRecibo(a) { return botaoDoWhats("Recibo", [a.nome, nomeDoCliente(a.clienteId)].filter(Boolean).join(", "), () => abrirNoWhats((clienteDe(a) || {}).telefone, mensagemDeRecibo(a))); }
function botaoCobrar(a) { return botaoDoWhats("Cobrar", [a.nome, nomeDoCliente(a.clienteId)].filter(Boolean).join(", "), () => abrirNoWhats((clienteDe(a) || {}).telefone, mensagemDeCobranca(a))); }
function botaoChamar(c) { return botaoDoWhats("Chamar", c.nome, () => abrirNoWhats(c.telefone, mensagemDeConvite(c))); }

/* --- Forma de pagamento --- */
function preencherFormas(sel, vazio) {
  [["", vazio], ...Object.entries(FORMAS_PAGAMENTO)].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; sel.append(o); });
  return sel;
}
function ajustarPagamento(trocouForma) {
  const recebido = $("atendRecebido").checked, forma = $("atendPagamento").value, cartao = recebido && FORMAS_COM_TAXA.includes(forma);
  $("blocoAtendPagamento").hidden = !recebido;
  $("blocoAtendTaxa").hidden = !cartao;
  if (cartao && trocouForma) { const t = ultimaTaxa(forma); $("atendTaxa").value = t === null ? "" : t; }
  const taxa = valorCampo("atendTaxa"), valor = valorCampo("atendValor"), desconta = cartao && taxa > 0 && taxa <= 100 && valor > 0 ? arred(valor * taxa / 100) : 0;
  $("dicaTaxa").textContent = desconta > 0 ? "Sai do lucro: " + formatarMoeda(desconta) + ". Sobram " + formatarMoeda(arred(valor - desconta)) + "." : "Veja a taxa no aplicativo da sua maquininha. Sem ela, nada sai do lucro.";
}
// Campos do atendimento, ou { erro } se a taxa não vale
function dadosDoPagamento() {
  const forma = $("atendPagamento").value;
  if (!$("atendRecebido").checked || !FORMAS_PAGAMENTO[forma]) return {};
  if (!FORMAS_COM_TAXA.includes(forma)) return { pagamento: forma };
  const taxa = $("atendTaxa").value === "" ? 0 : Number($("atendTaxa").value || NaN);
  if (!(taxa >= 0 && taxa <= 100)) return { erro: "Informe a taxa do cartão entre 0 e 100%." };
  return { pagamento: forma, ...(taxa > 0 ? { taxa } : {}) };
}
function limparPagamento() { $("atendPagamento").value = ""; $("atendTaxa").value = ""; ajustarPagamento(false); }

if ($("atendPagamento")) {
  preencherFormas($("atendPagamento"), "Não informar");
  $("atendPagamento").addEventListener("change", () => ajustarPagamento(true));
  $("atendRecebido").addEventListener("change", () => ajustarPagamento(false));
  ["atendTaxa", "atendValor", "atendPreco", "atendDesconto"].forEach((id) => $(id).addEventListener("input", () => ajustarPagamento(false)));
  $("atendServico").addEventListener("change", () => ajustarPagamento(false));
  ajustarPagamento(false);
  renderizarServicos(); renderizarClientes(); renderizarRecebimentos();      // a primeira tela saiu antes deste arquivo carregar
}
