/* =====================================================
   Movix – agenda de horários
   Horário: { id, data, hora "HH:MM", minutos (duração), nome (cópia do serviço), servicoId | null, preco, clienteId? ou quem? (nome sem
   cadastro), observacao?, faltou?: true, atendimentoId? }. Fica em "motograna:agenda" (aparelho, backup e, com a escolha da pessoa, na conta).

   REGRAS
     • Marcar não mexe em dinheiro. O ganho só entra quando o atendimento é registrado, pelo formulário de Serviços (o mesmo de sempre:
       fidelidade, comissão e materiais continuam valendo). O horário guarda o id desse atendimento, na mesma gravação.
     • "Atendido" não é guardado: vale enquanto o atendimento existir. Excluiu o atendimento, o horário volta a ficar em aberto.
     • Horário em cima de outro é permitido (duas pessoas atendendo), mas o app pergunta antes.
     • O lembrete só abre o WhatsApp com a mensagem pronta. O app não avisa nem envia nada sozinho.
   Aparece com o módulo Serviços ligado. Carregado depois do script.js, do sync.js e do editar.js.
   ===================================================== */
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const SEM_CADASTRO = "__sem";
const DURACOES = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480];
const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DIAS_LONGOS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
let diaDaAgenda = dataParaTexto(new Date());
let diaEscolhido = false;             // sem escolha, a agenda acompanha a virada do dia
let horarioEmRegistro = null;         // id do horário cujo atendimento está aberto no formulário de Serviços

const dataDe = (texto) => { const [a, m, d] = texto.split("-").map(Number); return new Date(a, m - 1, d); };
const somarDias = (texto, n) => { const d = dataDe(texto); d.setDate(d.getDate() + n); return dataParaTexto(d); };
const textoDuracao = (min) => (min < 60 ? min + " min" : Math.floor(min / 60) + " h" + (min % 60 ? " " + (min % 60) + " min" : ""));
const nomeDoHorario = (h) => nomeDoCliente(h.clienteId) || h.quem || "";
const horarioAtendido = (h) => Boolean(h.atendimentoId) && extras.atendimentos.some((a) => a.id === h.atendimentoId);
const horarioAberto = (h) => !h.faltou && !horarioAtendido(h);
const horaDoFim = (h) => { const t = (paraMinutos(h.hora) + h.minutos) % 1440; return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"); };
const horariosDoDia = (dia) => extras.agenda.filter((h) => h.data === dia).sort((a, b) => a.hora.localeCompare(b.hora) || a.id.localeCompare(b.id));
const agoraNaAgenda = () => { const d = new Date(); return { dia: dataParaTexto(d), hora: String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") }; };
function minutosAbsolutos(data, hora) {        // sem fuso nem horário de verão: só para comparar horários entre si
  const [a, m, d] = data.split("-").map(Number), [h, min] = hora.split(":").map(Number);
  return Date.UTC(a, m - 1, d, h, min) / 60000;
}
function horarioEmCima(data, hora, minutos, idProprio) {
  const ini = minutosAbsolutos(data, hora), fim = ini + minutos;
  return extras.agenda.find((h) => { if (h.id === idProprio || h.faltou) return false; const i = minutosAbsolutos(h.data, h.hora); return i < fim && ini < i + h.minutos; });
}
const confirmarEmCima = (h) => !h || confirm("Você já tem " + h.nome + (nomeDoHorario(h) ? " com " + nomeDoHorario(h) : "") + " às " + h.hora + " (" + textoDuracao(h.minutos) + "). Marcar mesmo assim?");

/* ---------- 1. Marcar ---------- */
function preencherEscolhas() {
  const troca = (id, opcoes) => {
    const sel = $(id), estava = sel.value, escolheu = sel.options.length > 1 || $(id === "agServico" ? "agNome" : "agQuem").value !== "", antes = escolheu ? estava : "";   // com uma opção só não houve escolha
    sel.innerHTML = "";
    opcoes.forEach(([v, t]) => { const o = el("option", "", t); o.value = v; sel.append(o); });
    if (opcoes.some(([v]) => v === antes)) sel.value = antes;
    return sel.value !== estava;
  };
  const trocou = troca("agServico", [...servicosAtivos().map((s) => [s.id, s.nome + " • " + formatarMoeda(s.preco)]), [AVULSO, "Outro serviço (fora da lista)"]]);
  troca("agCliente", [...(moduloAtivo("clientes") ? opcoesDeCliente() : []), [SEM_CADASTRO, "Sem cadastro (só o nome)"]]);
  if (trocou) aoEscolherServicoAgenda();
  else {                                         // o preço mudou no catálogo: acompanha, se a pessoa não digitou outro nem veio de um orçamento
    const s = precoNaAgenda && extras.servicos.find((x) => x.id === precoNaAgenda.id);
    if (s && s.id === $("agServico").value && s.preco !== precoNaAgenda.preco) {
      if (valorCampo("agPreco") === precoNaAgenda.preco && !(typeof orcamentoNaAgenda !== "undefined" && orcamentoNaAgenda)) $("agPreco").value = s.preco;
      precoNaAgenda = { id: s.id, preco: s.preco };
    }
  }
  aoEscolherClienteAgenda();
}
let precoNaAgenda = null;                        // o preço do catálogo que o formulário recebeu
const aoEscolherClienteAgenda = () => { $("blocoAgQuem").hidden = $("agCliente").value !== SEM_CADASTRO; };
function aoEscolherServicoAgenda() {
  const id = $("agServico").value, s = extras.servicos.find((x) => x.id === id);
  $("blocoAgNome").hidden = id !== AVULSO;
  $("agPreco").value = s ? s.preco : "";
  precoNaAgenda = s ? { id: s.id, preco: s.preco } : null;
  const ultimo = s && extras.agenda.filter((h) => h.servicoId === id).sort((a, b) => b.id.localeCompare(a.id))[0];    // a duração usada da última vez
  if (ultimo && DURACOES.includes(ultimo.minutos)) $("agMinutos").value = String(ultimo.minutos);
}
async function aoMarcarHorario(ev) {
  ev.preventDefault();
  const msg = (t) => aviso("mensagemAgenda", t, true), escolha = $("agServico").value, s = extras.servicos.find((x) => x.id === escolha);
  const nome = s ? s.nome : $("agNome").value.trim(), cliente = extras.clientes.find((c) => c.id === $("agCliente").value), quem = cliente ? "" : $("agQuem").value.trim();
  const data = $("agData").value, hora = $("agHora").value.slice(0, 5), minutos = Number($("agMinutos").value), preco = valorCampo("agPreco"), observacao = $("agObs").value.trim();
  if (!nome) return msg("Dê um nome ao serviço.");
  if (!cliente && !quem) return msg("Escolha o cliente ou escreva o nome de quem vem.");
  if (!RE_DATA.test(data)) return msg("Informe a data.");
  if (!RE_HORA.test(hora)) return msg("Informe a hora.");
  if (!valorValido(preco)) return msg("Informe um preço válido (zero ou maior).");
  // Olhar um dia que passou já põe a data dele aqui: sem perguntar, o horário sumia no passado
  if (data < dataParaTexto(new Date()) && !confirm(formatarData(data) + " já passou. Marcar mesmo assim?")) return msg("Confira a data.");
  // Repetir: o mesmo horário nas próximas semanas, com uma pergunta só se algum dia já estiver ocupado
  const passo = Number($("agRepetir").value), dias = Array.from({ length: passo ? Number($("agVezes").value) : 1 }, (_, i) => somarDias(data, i * passo));
  const ocupados = dias.filter((d) => horarioEmCima(d, hora, minutos));
  if (dias.length === 1 ? !confirmarEmCima(horarioEmCima(data, hora, minutos)) : ocupados.length && !confirm("Você já tem alguém às " + hora + " em " + ocupados.map((d) => formatarData(d).slice(0, 5)).join(", ") + ". Marcar todos mesmo assim?")) return;
  $("btnMarcarHorario").disabled = true;
  const novo = { id: gerarId(), data, hora, minutos, nome: nome.slice(0, 60), servicoId: s ? s.id : null, preco: arred(preco), ...(cliente ? { clienteId: cliente.id } : { quem: quem.slice(0, 60) }),
    ...(observacao ? { observacao: observacao.slice(0, 120) } : {}) };
  const erro = await gravarOuDesfazer(() => { extras.agenda.push(novo, ...dias.slice(1).map((d) => ({ ...novo, id: gerarId(), data: d }))); salvarExtras("agenda"); if (typeof orcamentoMarcado === "function") orcamentoMarcado(novo); });
  $("btnMarcarHorario").disabled = false;
  if (erro) return msg(erro);
  if (typeof soltarOrcamento === "function") soltarOrcamento();      // veio de um orçamento (ferramentas.js)
  aoEscolherServicoAgenda();                       // o preço combinado com este cliente não fica para o próximo
  ["agNome", "agQuem", "agObs", "agHora"].forEach((id) => { $(id).value = ""; });
  $("agRepetir").value = "0"; ajustarRepetir();
  aviso("mensagemAgenda", dias.length === 1 ? "Marcado: " + formatarData(data) + " às " + hora + "." : dias.length + " horários marcados às " + hora + ", de " + formatarData(data) + " a " + formatarData(dias[dias.length - 1]) + ".", false);
  mostrarDia(data);
  renderizarAlertas();
}

const ajustarRepetir = () => { $("blocoAgVezes").hidden = $("agRepetir").value === "0"; };
// O mesmo dia da semana e hora, na semana seguinte (a primeira que ainda não passou)
function semanaSeguinte(h, { dia: hoje, hora: agora } = agoraNaAgenda()) {
  let dia = somarDias(h.data, 7);
  while (dia + h.hora < hoje + agora) dia = somarDias(dia, 7);
  return dia;
}
async function passarParaSemanaSeguinte(id) {
  const h = extras.agenda.find((x) => x.id === id);
  if (!h || !horarioAberto(h)) return;
  const dia = semanaSeguinte(h);
  if (!confirm("Passar " + (nomeDoHorario(h) || h.nome) + " para " + formatarData(dia) + " às " + h.hora + "?") || !confirmarEmCima(horarioEmCima(dia, h.hora, h.minutos, h.id))) return;
  const erro = await gravarOuDesfazer(() => { extras.agenda.find((x) => x.id === id).data = dia; salvarExtras("agenda"); });
  if (erro) return toast(erro, true);
  renderizarAgenda();
  renderizarAlertas();
  toast("Agora é " + DIAS_LONGOS[dataDe(dia).getDay()] + ", " + formatarData(dia) + ", às " + h.hora + ". Avise o cliente.");
}

// Sugere a hora: logo depois do último horário do dia ou, hoje, a próxima meia hora. Dia futuro vazio fica em branco
function sugerirHora() {
  if ($("agHora").value) return;
  const { dia: hoje, hora } = agoraNaAgenda(), doDia = horariosDoDia(diaDaAgenda).filter((h) => !h.faltou), fins = doDia.map((h) => paraMinutos(h.hora) + h.minutos);
  if (diaDaAgenda < hoje || (!doDia.length && diaDaAgenda !== hoje)) return;
  if (diaDaAgenda === hoje) fins.push(Math.ceil((paraMinutos(hora) + 1) / 30) * 30);
  const t = Math.max(...fins);
  if (t < 1440) $("agHora").value = String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
}
// O mesmo cliente, serviço, duração, preço e hora: a pessoa só escolhe a data
function marcarDeNovo(h) {
  if (typeof soltarOrcamento === "function") soltarOrcamento();      // o que estava no formulário era de outra pessoa
  $("agObs").value = ""; $("agRepetir").value = "0"; ajustarRepetir();
  aviso("mensagemAgenda", "", false);
  const noCatalogo = servicosAtivos().some((s) => s.id === h.servicoId), cadastrado = moduloAtivo("clientes") && nomeDoCliente(h.clienteId);
  $("agServico").value = noCatalogo ? h.servicoId : AVULSO;
  aoEscolherServicoAgenda();
  if (!noCatalogo) $("agNome").value = h.nome;
  $("agCliente").value = cadastrado ? h.clienteId : SEM_CADASTRO;
  aoEscolherClienteAgenda();
  $("agQuem").value = cadastrado ? "" : nomeDoHorario(h);
  if (DURACOES.includes(h.minutos)) $("agMinutos").value = String(h.minutos);
  $("agPreco").value = h.preco; $("agHora").value = h.hora; $("agData").value = "";
  $("formAgenda").scrollIntoView({ block: "start" });
  toast("Escolha a data e toque em Marcar horário.");
}

/* ---------- 1b. Horários livres do dia, para mandar ao cliente ----------
   Só conta com o que está marcado aqui. A faixa de trabalho e a duração ficam guardadas neste aparelho. */
const CHAVE_LIVRES = "movix:agenda-livres";
function lerLivres() {
  let c = null; try { c = JSON.parse(localStorage.getItem(CHAVE_LIVRES)); } catch (erro) { /* usa o padrão */ }
  const o = c && typeof c === "object" ? c : {}, hora = (v, padrao) => (typeof v === "string" && RE_HORA.test(v) ? v : padrao);
  return { de: hora(o.de, "08:00"), ate: hora(o.ate, "18:00"), minutos: DURACOES.includes(o.minutos) ? o.minutos : 60 };
}
const horaDosMinutos = (t) => String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
// Horas de início em que cabe um atendimento de "minutos" entre "de" e "ate". Hoje, só daqui para a frente
function horariosLivres(dia, de, ate, minutos) {
  const { dia: hoje, hora } = agoraNaAgenda(), fim = paraMinutos(ate), livres = [];
  if (dia < hoje) return livres;
  let t = paraMinutos(de);
  if (dia === hoje) while (t <= paraMinutos(hora)) t += 15;
  while (t + minutos <= fim) {
    const ocupado = horarioEmCima(dia, horaDosMinutos(t), minutos);
    if (!ocupado) { livres.push(horaDosMinutos(t)); t += minutos; continue; }
    const acaba = minutosAbsolutos(ocupado.data, ocupado.hora) + ocupado.minutos - minutosAbsolutos(dia, "00:00");      // pula para o fim de quem está marcado
    t = Math.ceil(acaba / 5) * 5;
  }
  return livres;
}
function mensagemDosLivres(dia, livres) {
  const hoje = dataParaTexto(new Date()), quando = dia === hoje ? "hoje" : dia === somarDias(hoje, 1) ? "amanhã" : (/^(dom|sáb)/.test(DIAS_LONGOS[dataDe(dia).getDay()]) ? "no " : "na ") + DIAS_LONGOS[dataDe(dia).getDay()];
  return "Oi! " + (livres.length === 1 ? "Tenho este horário livre " : "Tenho estes horários livres ") + quando + " (" + formatarData(dia).slice(0, 5) + "):\n" + livres.map((h) => "• " + h).join("\n") + (livres.length === 1 ? "\nServe para você?" : "\nQual fica melhor para você?");
}
function renderizarLivres() {
  const de = $("livresDe").value.slice(0, 5), ate = $("livresAte").value.slice(0, 5), minutos = Number($("livresMinutos").value), certo = RE_HORA.test(de) && RE_HORA.test(ate) && de < ate;
  const livres = certo ? horariosLivres(diaDaAgenda, de, ate, minutos) : [], passou = diaDaAgenda < dataParaTexto(new Date());
  $("textoLivres").textContent = passou ? "Este dia já passou. Escolha outro lá em cima." : !certo ? "Confira a hora de começar e a de terminar." : !livres.length ? "Nenhum horário livre neste dia, nessa faixa." : "Toque em uma hora para marcar, ou envie a lista ao cliente.";
  $("listaLivres").replaceChildren(...livres.map((h) => {
    const b = el("button", "btn-alternar", h);
    b.type = "button";
    b.setAttribute("aria-label", "Marcar às " + h);
    b.addEventListener("click", () => { $("agData").value = diaDaAgenda; $("agHora").value = h; $("agMinutos").value = String(minutos); $("formAgenda").scrollIntoView({ block: "start" }); });
    return b;
  }));
  $("acoesLivres").hidden = !livres.length;
  return livres;
}
function aoMudarLivres() {
  const c = { de: $("livresDe").value.slice(0, 5), ate: $("livresAte").value.slice(0, 5), minutos: Number($("livresMinutos").value) };
  if (RE_HORA.test(c.de) && RE_HORA.test(c.ate) && c.de < c.ate) try { localStorage.setItem(CHAVE_LIVRES, JSON.stringify(c)); } catch (erro) { /* vale só até fechar */ }
  renderizarLivres();
}
async function copiarLivres() {
  let ok = false;
  try { await navigator.clipboard.writeText(mensagemDosLivres(diaDaAgenda, renderizarLivres())); ok = true; } catch (erro) { ok = false; }
  toast(ok ? "Horários copiados!" : "Não consegui copiar.", !ok);
}

/* ---------- 2. Atender, faltou, lembrar, editar ---------- */
function registrarHorario(id) {                 // abre o formulário de Serviços já preenchido
  const h = extras.agenda.find((x) => x.id === id);
  if (!h || horarioAtendido(h)) return;
  liberarAtendimento(); limparSobrasDoAtendimento();
  aviso("mensagemAtendimento", "", false);
  horarioEmRegistro = id;
  const noCatalogo = servicosAtivos().some((s) => s.id === h.servicoId);
  $("atendServico").value = noCatalogo ? h.servicoId : AVULSO;
  aoEscolherServicoAtendimento();
  if (!noCatalogo) $("atendNome").value = h.nome;
  const cadastrado = moduloAtivo("clientes") && nomeDoCliente(h.clienteId);
  $("atendCliente").value = cadastrado ? h.clienteId : "";
  atualizarBrinde();
  $("atendPreco").value = $("atendValor").value = h.preco;
  const hoje = dataParaTexto(new Date());
  $("atendData").value = h.data > hoje ? hoje : h.data;
  $("atendObs").value = (cadastrado ? h.observacao || "" : [nomeDoHorario(h), h.observacao].filter(Boolean).join(" • ")).slice(0, 120);
  mostrarHorarioEmRegistro();
  location.hash = "#/servicos";
  requestAnimationFrame(() => $("avisoHorario").scrollIntoView({ block: "start" }));
}
function mostrarHorarioEmRegistro() {
  const h = extras.agenda.find((x) => x.id === horarioEmRegistro);
  if (!h) horarioEmRegistro = null;
  $("avisoHorario").hidden = !h;
  if (h) $("textoHorario").textContent = "Horário de " + formatarData(h.data) + " às " + h.hora + (nomeDoHorario(h) ? ", " + nomeDoHorario(h) : "") + ". Confira o valor e registre.";
}
// Foi só cadastrar o cliente pelo atalho do formulário (conforto.js) e volta para ele: o horário ou o orçamento continua ligado
const cadastrandoCliente = () => location.hash === "#/clientes" && typeof esperandoCliente !== "undefined" && Boolean(esperandoCliente);
function soltarHorario() { horarioEmRegistro = null; mostrarHorarioEmRegistro(); }
// Chamado por registrarAtendimento (script.js), dentro da mesma gravação: ou ficam o atendimento e o horário, ou nenhum dos dois
function concluirHorario(atendimento) {
  const h = extras.agenda.find((x) => x.id === horarioEmRegistro);
  if (!h) return;
  h.atendimentoId = atendimento.id;
  delete h.faltou;
  salvarExtras("agenda");
}
// Os que foram marcados junto com este ("Repetir"): mesma pessoa, serviço, hora e dia da semana, daqui para a frente
function iguaisDepois(h) {
  const quem = nomeDoHorario(h), dia = dataDe(h.data).getDay();
  return !quem ? [] : extras.agenda.filter((x) => x.id !== h.id && x.data > h.data && x.hora === h.hora && x.nome === h.nome && (x.clienteId || "") === (h.clienteId || "") && nomeDoHorario(x) === quem && dataDe(x.data).getDay() === dia && horarioAberto(x))
    .sort((a, b) => a.data.localeCompare(b.data));
}
async function desmarcarHorario(id) {
  const h = extras.agenda.find((x) => x.id === id), iguais = h ? iguaisDepois(h) : [], n = iguais.length;
  if (!h) return;
  if (!n || !confirm(nomeDoHorario(h) + " tem mais " + n + (n === 1 ? " horário igual a este, em " + formatarData(iguais[0].data) : " horários iguais a este, até " + formatarData(iguais[n - 1].data)) + ". Desmarcar também?\n\nOK: desmarcar " + (n === 1 ? "os dois." : "todos.") + "\nCancelar: desmarcar só o de " + formatarData(h.data) + ".")) return removerExtra("agenda", id);
  const fora = new Set([id, ...iguais.map((x) => x.id)]);
  const erro = await gravarOuDesfazer(() => { extras.agenda = extras.agenda.filter((x) => !fora.has(x.id)); salvarExtras("agenda"); });
  if (erro) return toast(erro, true);
  atualizarTela();
  toast(fora.size + " horários desmarcados.");
}
async function alternarFalta(id) {
  const h = extras.agenda.find((x) => x.id === id);
  if (!h) return;
  const erro = await gravarOuDesfazer(() => { if (h.faltou) delete h.faltou; else h.faltou = true; salvarExtras("agenda"); });
  if (erro) return toast(erro, true);
  renderizarAgenda();
  renderizarAlertas();
}
// Telefone brasileiro sem código do país ganha o 55; com "+" ou já completo, fica como está. Sem número, a pessoa escolhe o contato no WhatsApp.
function telefoneDoWhats(texto) {
  const t = String(texto || "").trim(), n = t.replace(/\D/g, "");
  if (t.startsWith("+")) return n.length >= 8 ? n : "";
  const semZero = n.replace(/^0+/, "");
  return semZero.length === 10 || semZero.length === 11 ? "55" + semZero : /^55\d{10,11}$/.test(semZero) ? semZero : "";
}
function mensagemDeLembrete(h) {
  const nome = nomeParaChamar(nomeDoHorario(h)), hoje = dataParaTexto(new Date());
  const dia = h.data === hoje ? "hoje" : h.data === somarDias(hoje, 1) ? "amanhã" : DIAS_LONGOS[dataDe(h.data).getDay()];
  return "Oi" + (nome ? ", " + nome : "") + "! Passando para lembrar do seu horário: " + h.nome + ", " + dia + " (" + formatarData(h.data).slice(0, 5) + "), às " + h.hora + ". Se precisar mudar, me avise.";
}
function lembrarNoWhats(id) {
  const h = extras.agenda.find((x) => x.id === id), c = h && extras.clientes.find((x) => x.id === h.clienteId);
  if (h) window.open("https://wa.me/" + telefoneDoWhats(c && c.telefone) + "?text=" + encodeURIComponent(mensagemDeLembrete(h)), "_blank", "noopener");
}
EDITORES.agenda = {
  titulo: "Editar horário",
  campos: (h) => {
    const servicos = servicosAtivos().map((s) => [s.id, s.nome]), atual = servicos.some(([id]) => id === h.servicoId) ? h.servicoId : AVULSO;
    const clientes = opcoesDeCliente(), cliente = nomeDoCliente(h.clienteId) ? h.clienteId : SEM_CADASTRO;
    return [entradaData("data", "Data", h.data), { nome: "hora", rotulo: "Hora", tipo: "time", valor: h.hora },
      { nome: "minutos", rotulo: "Duração", tipo: "select", valor: String(h.minutos), opcoes: [...new Set([...DURACOES, h.minutos])].sort((a, b) => a - b).map((m) => [String(m), textoDuracao(m)]) },
      { nome: "servico", rotulo: "Serviço", tipo: "select", valor: atual, opcoes: atual === AVULSO ? [[AVULSO, h.nome], ...servicos] : servicos },
      { nome: "cliente", rotulo: "Cliente", tipo: "select", valor: cliente, opcoes: cliente === SEM_CADASTRO ? [[SEM_CADASTRO, (h.quem || "Sem nome") + " (sem cadastro)"], ...clientes] : clientes },
      entradaNumero("preco", "Preço (R$)", h.preco), entradaTexto("observacao", "Observação (opcional)", h.observacao, { max: 120 })];
  },
  // Outro serviço, outro preço. O que a pessoa digitou fica; voltou ao serviço de antes, volta o preço combinado
  aoAbrir(h) {
    let sugerido = h.preco;
    $("editar-servico").addEventListener("change", (ev) => {
      const s = extras.servicos.find((x) => x.id === ev.target.value), campo = $("editar-preco");
      if (campo.value === "" || Number(campo.value) !== sugerido) return;
      sugerido = s && s.id !== h.servicoId ? s.preco : h.preco;
      campo.value = sugerido;
    });
  },
  conferir: (v, h) => (!RE_HORA.test(v.hora.slice(0, 5)) ? "Informe a hora." : !Number.isFinite(v.preco) || !valorValido(v.preco) ? "Informe um preço válido (zero ou maior)."
    : (v.data !== h.data || v.hora.slice(0, 5) !== h.hora || Number(v.minutos) > h.minutos) && !confirmarEmCima(horarioEmCima(v.data, v.hora.slice(0, 5), Number(v.minutos), h.id)) ? "Escolha outro horário." : ""),
  gravar(h, v) {
    const { dia: hoje, hora: agora } = agoraNaAgenda(), quando = v.data + v.hora.slice(0, 5);
    if (h.faltou && quando !== h.data + h.hora && quando >= hoje + agora) delete h.faltou;      // faltou e foi remarcado para a frente: volta a ficar em aberto
    Object.assign(h, { data: v.data, hora: v.hora.slice(0, 5), minutos: Number(v.minutos), preco: arred(v.preco) });
    const s = extras.servicos.find((x) => x.id === v.servico);
    if (s && s.id !== h.servicoId) { h.servicoId = s.id; h.nome = s.nome; }
    if (v.cliente !== SEM_CADASTRO) { h.clienteId = v.cliente; delete h.quem; }
    if (v.observacao) h.observacao = v.observacao; else delete h.observacao;
    salvarExtras("agenda");
    escolherDia(h.data);
  }
};

/* ---------- 3. Tela ---------- */
function escolherDia(dia) { diaDaAgenda = dia; diaEscolhido = dia !== dataParaTexto(new Date()); if ($("agData")) $("agData").value = dia; }
function mostrarDia(dia) { escolherDia(dia); renderizarAgenda(); }
function renderizarSemana() {
  const box = $("agSemana"), hoje = dataParaTexto(new Date()), ini = somarDias(diaDaAgenda, -dataDe(diaDaAgenda).getDay());
  box.innerHTML = "";
  for (let i = 0; i < 7; i++) {
    const dia = somarDias(ini, i), n = horariosDoDia(dia).filter((h) => !h.faltou).length, b = el("button", "ag-dia" + (dia === hoje ? " ag-hoje" : ""));
    b.type = "button";
    b.dataset.dia = dia;
    b.setAttribute("aria-pressed", String(dia === diaDaAgenda));
    b.setAttribute("aria-label", DIAS_CURTOS[i] + " " + dataDe(dia).getDate() + (n ? " " + n : "") + ", " + DIAS_LONGOS[i] + ", " + formatarData(dia) + (n ? ", " + n + (n === 1 ? " horário" : " horários") : ", livre"));
    b.append(el("small", "", DIAS_CURTOS[i]), el("strong", "", String(dataDe(dia).getDate())), el("span", "ag-qtd", n ? String(n) : ""));
    box.append(b);
  }
}
function renderizarAgenda() {
  if (!$("listaAgenda")) return;
  const { dia: hoje, hora: agora } = agoraNaAgenda();
  if (!diaEscolhido && diaDaAgenda !== hoje) escolherDia(hoje);
  preencherEscolhas();
  renderizarSemana();
  const lista = horariosDoDia(diaDaAgenda), dia = dataDe(diaDaAgenda), rotulo = diaDaAgenda === hoje ? "Hoje" : diaDaAgenda === somarDias(hoje, 1) ? "Amanhã" : DIAS_LONGOS[dia.getDay()].replace(/^./, (l) => l.toUpperCase());
  $("tituloDiaAgenda").textContent = rotulo + ", " + formatarData(diaDaAgenda);
  $("btnAgHoje").hidden = diaDaAgenda === hoje;
  const abertos = lista.filter(horarioAberto), ocupados = lista.filter((h) => !h.faltou);
  $("resumoDiaAgenda").textContent = lista.length ? [ocupados.length + (ocupados.length === 1 ? " horário" : " horários"), textoDuracao(ocupados.reduce((s, h) => s + h.minutos, 0) || 0),
    abertos.length ? "previsto: " + formatarMoeda(arred(abertos.reduce((s, h) => s + h.preco, 0))) : ""].filter(Boolean).join(" • ") : "";
  const ul = $("listaAgenda");
  ul.innerHTML = "";
  if (!lista.length) listaVazia(ul, "Nenhum horário neste dia.");
  lista.forEach((h) => {
    const atendido = horarioAtendido(h), passou = !atendido && !h.faltou && (h.data < hoje || (h.data === hoje && h.hora < agora));
    const emCurso = passou && minutosAbsolutos(h.data, h.hora) + h.minutos > minutosAbsolutos(hoje, agora);      // começou e ainda não terminou
    const estado = atendido ? "Atendido" : h.faltou ? "Faltou" : emCurso ? "Agora" : passou ? "Sem registro" : "";
    const li = criarItem("ag-item com-acoes" + (atendido ? " ag-feito" : h.faltou ? " ag-faltou" : ""), h.hora + " • " + (nomeDoHorario(h) || "Sem nome"),
      [h.nome, textoDuracao(h.minutos) + ", até " + horaDoFim(h), formatarMoeda(h.preco), h.observacao || ""].filter(Boolean).join(" • "), estado,
      () => (atendido ? removerExtra("agenda", h.id) : desmarcarHorario(h.id)), atendido ? "Excluir este horário da agenda? O atendimento e o ganho continuam." : "Desmarcar este horário?", () => editarRegistro("agenda", h.id));
    const botao = (texto, classe, fn) => { const b = el("button", classe, texto); b.type = "button"; b.setAttribute("aria-label", texto + ": " + h.hora + ", " + (nomeDoHorario(h) || h.nome)); b.addEventListener("click", fn); li.insertBefore(b, li.querySelector(".btn-editar")); };
    if (!atendido && !h.faltou) {
      botao("Registrar atendimento", "btn-alternar ag-atender", () => registrarHorario(h.id));
      if (!passou) botao("Lembrar no WhatsApp", "btn-alternar", () => lembrarNoWhats(h.id));
      botao("+ 7 dias", "btn-alternar", () => passarParaSemanaSeguinte(h.id));
    }
    if (atendido || h.faltou) botao("Marcar de novo", "btn-alternar", () => marcarDeNovo(h));
    if (!atendido && (passou || h.faltou)) botao(h.faltou ? "Desfazer falta" : "Faltou", "btn-alternar", () => alternarFalta(h.id));
    ul.append(li);
  });
  mostrarHorarioEmRegistro();
  renderizarProximos();
  renderizarLivres();
}
// Os próximos horários de todos os dias; com uma busca, também os que já passaram (do mais novo para o mais antigo)
function procurarNaAgenda(texto) {
  const { dia: hoje, hora } = agoraNaAgenda(), palavras = semAcento(texto).split(/\s+/).filter(Boolean), quando = (h) => h.data + h.hora, vem = (h) => quando(h) >= hoje + hora;
  const bate = (h) => { const alvo = semAcento([nomeDoHorario(h), h.nome, formatarData(h.data), DIAS_LONGOS[dataDe(h.data).getDay()], h.observacao || ""].join(" ")); return palavras.every((p) => alvo.includes(p)); };
  const futuros = extras.agenda.filter((h) => vem(h) && horarioAberto(h) && bate(h)).sort((a, b) => quando(a).localeCompare(quando(b)));
  return palavras.length ? [...futuros, ...extras.agenda.filter((h) => !futuros.includes(h) && bate(h)).sort((a, b) => quando(b).localeCompare(quando(a)))] : futuros;
}
function renderizarProximos() {
  const ul = $("listaProximos"), busca = $("buscaAgenda").value.trim(), lista = procurarNaAgenda(busca), { dia: hoje } = agoraNaAgenda();
  $("recProximos").hidden = !extras.agenda.length;
  ul.innerHTML = "";
  if (!lista.length) return listaVazia(ul, busca ? "Nenhum horário encontrado." : "Nenhum horário marcado daqui para a frente.");
  emPartes(ul, lista, (h) => {
    const estado = horarioAtendido(h) ? "Atendido" : h.faltou ? "Faltou" : h.data < hoje ? "Sem registro" : "", semana = DIAS_CURTOS[dataDe(h.data).getDay()];
    const li = criarItem("ag-item com-acoes", semana + ", " + formatarData(h.data).slice(0, h.data.slice(0, 4) === hoje.slice(0, 4) ? 5 : 10) + " • " + h.hora, [nomeDoHorario(h), h.nome].filter(Boolean).join(" • "), estado);
    const b = el("button", "btn-alternar", "Ver o dia");
    b.type = "button";
    b.setAttribute("aria-label", "Ver o dia " + formatarData(h.data));
    b.addEventListener("click", () => { mostrarDia(h.data); $("tituloDiaAgenda").scrollIntoView({ block: "center" }); });
    li.append(b);
    return li;
  }, 6);
}
// Para a Central de alertas do Início (script.js): o próximo de hoje e o que passou nos últimos 7 dias sem registro
function alertasDaAgenda() {
  if (!moduloAtivo("servicos") || !extras.agenda.length) return [];
  const { dia: hoje, hora } = agoraNaAgenda(), itens = [], doDia = horariosDoDia(hoje).filter(horarioAberto).filter((h) => h.hora >= hora);
  if (doDia.length) itens.push(["ok", "📅 Próximo horário: " + doDia[0].hora, [nomeDoHorario(doDia[0]), doDia[0].nome, doDia.length > 1 ? "mais " + (doDia.length - 1) + " hoje" : ""].filter(Boolean).join(" • ")]);
  const amanha = somarDias(hoje, 1), doOutro = horariosDoDia(amanha).filter(horarioAberto);      // depois do almoço, ou sem mais ninguém hoje: hora de lembrar os de amanhã
  if (doOutro.length && (hora >= "12:00" || !doDia.length)) itens.push(["neutro", "📅 Amanhã: " + doOutro.length + (doOutro.length === 1 ? " horário" : " horários"), "O primeiro é às " + doOutro[0].hora + " • abra para lembrar pelo WhatsApp", amanha]);
  const atras = extras.agenda.filter((h) => horarioAberto(h) && h.data >= somarDias(hoje, -7) && (h.data < hoje || (h.data === hoje && minutosAbsolutos(h.data, h.hora) + h.minutos < minutosAbsolutos(hoje, hora)))).length;
  if (atras) itens.push(["neutro", "📅 " + atras + (atras === 1 ? " horário passou" : " horários passaram") + " sem registro", "Na Agenda, registre o atendimento ou marque a falta."]);
  return itens;
}

if ($("formAgenda")) {
  DURACOES.forEach((m) => { const o = el("option", "", textoDuracao(m)); o.value = String(m); $("agMinutos").append(o); });
  $("agMinutos").value = "30";
  for (let n = 2; n <= 12; n++) { const o = el("option", "", n + " horários"); o.value = String(n); $("agVezes").append(o); }
  $("agVezes").value = "4";
  $("agRepetir").addEventListener("change", ajustarRepetir);
  $("buscaAgenda").addEventListener("input", () => { listaVisivel.delete($("listaProximos")); renderizarProximos(); });
  $("agData").value = diaDaAgenda;
  $("formAgenda").addEventListener("submit", aoMarcarHorario);
  $("agServico").addEventListener("change", aoEscolherServicoAgenda);
  $("agCliente").addEventListener("change", aoEscolherClienteAgenda);
  $("agSemana").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) mostrarDia(b.dataset.dia); });
  $("btnAgAntes").addEventListener("click", () => mostrarDia(somarDias(diaDaAgenda, -7)));
  $("btnAgDepois").addEventListener("click", () => mostrarDia(somarDias(diaDaAgenda, 7)));
  $("btnAgHoje").addEventListener("click", () => mostrarDia(dataParaTexto(new Date())));
  $("btnAgNovo").addEventListener("click", () => { sugerirHora(); $("formAgenda").scrollIntoView({ block: "start" }); });
  $("btnSoltarHorario").addEventListener("click", soltarHorario);
  // "Outra data": o calendário do próprio aparelho
  $("btnAgIr").addEventListener("click", () => {
    const c = $("agIr"); c.value = diaDaAgenda;
    try { c.showPicker(); } catch (erro) { c.classList.add("a-vista"); c.focus(); }                  // navegador sem showPicker: o campo aparece
  });
  $("agIr").addEventListener("change", () => { if (RE_DATA.test($("agIr").value)) { mostrarDia($("agIr").value); $("agIr").classList.remove("a-vista"); } });
  const livres = lerLivres();
  DURACOES.forEach((m) => { const o = el("option", "", textoDuracao(m)); o.value = String(m); $("livresMinutos").append(o); });
  $("livresDe").value = livres.de; $("livresAte").value = livres.ate; $("livresMinutos").value = String(livres.minutos);
  ["livresDe", "livresAte", "livresMinutos"].forEach((id) => $(id).addEventListener("change", aoMudarLivres));
  $("btnLivresCopiar").addEventListener("click", copiarLivres);
  $("btnLivresEnviar").addEventListener("click", () => window.open("https://wa.me/?text=" + encodeURIComponent(mensagemDosLivres(diaDaAgenda, renderizarLivres())), "_blank", "noopener"));
  document.addEventListener("click", (ev) => { const a = ev.target.closest && ev.target.closest("a[data-dia]"); if (a) setTimeout(() => mostrarDia(a.dataset.dia), 0); });      // aviso "Amanhã" do Início
  window.addEventListener("hashchange", () => {
    if (location.hash === "#/agenda") renderizarAgenda();                                              // a hora passou: "Sem registro" e o dia de hoje
    if (horarioEmRegistro && location.hash !== "#/servicos" && !cadastrandoCliente()) soltarHorario();     // saiu do formulário: o próximo atendimento não é deste horário
  });
  document.addEventListener("movix:modulos", renderizarAgenda);
  renderizarAgenda();
  renderizarAlertas();
}
