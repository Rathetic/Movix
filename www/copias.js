/* =====================================================
   Movix – registros que sumiram e cópias automáticas (telas)
   1. Registros que sumiram: uma versão antiga do app regravou uma lista sem eles (registro.js, procurarSumidos). Pode ter sido uma exclusão
      feita lá ou uma perda. Eles voltam para a lista e a pessoa decide um a um; nada é excluído sozinho e a escolha padrão é manter.
   2. Cópias automáticas: lista as cópias que o backup-local.js já faz e restaura a escolhida, mostrando antes o que muda.
   3. Restauração interrompida: mostra o aviso e as saídas possíveis.
   Carregado depois do script.js e do sync.js.
   ===================================================== */

/* ---------- 1. Registros que sumiram ---------- */
const NOMES_REGISTRO = { movimentacoes: "Movimentação", combustivel: "Abastecimento", estimativas: "Cálculo de trajeto", manutencoes: "Manutenção", turnos: "Turno", objetivos: "Objetivo do Cofrinho",
  veiculos: "Veículo", servicos: "Serviço", atendimentos: "Atendimento", clientes: "Cliente", fontes: "Fonte de recebimento", pagamentosFonte: "Pagamento de fonte",
  produtos: "Produto", movimentosProduto: "Registro de estoque", profissionais: "Profissional", pagamentosComissao: "Pagamento de comissão", agenda: "Horário marcado", contas: "Conta que se repete", orcamentos: "Orçamento" };
const TIPO_DA_LISTA = { combustivel: "combustivel", manutencoes: "manutencao", turnos: "turno", atendimentos: "servico", estimativas: "estimativa", movimentosProduto: "produto", pagamentosComissao: "comissao" };

// Só o que ainda está aqui e não mudou desde então. Ligação de turno com fonte (turnoFontes) não aparece: acompanha o turno.
function registrosSumidos() {
  return MovixRegistro.lerSumidos().map(([nome, id, h]) => {
    const item = nome !== "turnoFontes" && listaDaMemoria(nome).find((x) => x.id === id);
    return item && MovixRegistro.resumo(JSON.stringify(item)) === h ? { nome, id, item } : null;
  }).filter(Boolean);
}
// Registro e o lançamento dele no Financeiro, se os dois sumiram, são uma pergunta só
function gruposSumidos() {
  const todos = registrosSumidos(), usados = new Set(), grupos = [];
  todos.forEach((s) => {
    if (!TIPO_DA_LISTA[s.nome]) return;
    const m = todos.find((x) => x.nome === "movimentacoes" && x.item.origem && x.item.origem.tipo === TIPO_DA_LISTA[s.nome] && x.item.origem.id === s.id);
    if (m) { usados.add(m); usados.add(s); grupos.push({ principal: s, itens: [s, m] }); }
  });
  todos.forEach((s) => { if (!usados.has(s)) grupos.push({ principal: s, itens: [s] }); });
  return grupos;
}
function textoDoSumido({ principal, itens }) {
  const i = principal.item, nome = i.descricao || i.nome || i.apelido || "";
  const valor = [i.valor, i.custo, i.ganhos, i.preco, i.meta].find((v) => typeof v === "number");
  return NOMES_REGISTRO[principal.nome] + (nome ? ": " + nome : "") + [valor === undefined ? "" : formatarMoeda(valor), RE_DATA.test(i.data) ? formatarData(i.data) : "",
    itens.length > 1 ? "com o lançamento no Financeiro" : ""].filter(Boolean).map((t) => " • " + t).join("");
}
function renderizarSumidos() {
  const bloco = $("blocoSumidos");
  if (!bloco) return;
  const n = gruposSumidos().length;
  bloco.hidden = n === 0;
  $("textoSumidos").textContent = n === 1 ? "Um registro tinha sumido da lista e foi mantido. Confira se você queria excluí-lo."
    : n + " registros tinham sumido da lista e foram mantidos. Confira se você queria excluir algum.";
}
function abrirSumidos() {
  const dlg = $("dlgSumidos"), grupos = gruposSumidos(), ul = $("listaSumidos");
  if (!grupos.length || !dlg || typeof dlg.showModal !== "function") return;
  ul.innerHTML = "";
  grupos.forEach((g) => {
    const li = el("li"), r = el("label", "check"), c = el("input");
    c.type = "checkbox";
    c.dataset.chaves = JSON.stringify(g.itens.map((s) => [s.nome, s.id]));
    r.append(c, " " + textoDoSumido(g));
    li.append(r);
    ul.append(li);
  });
  const listas = [...new Set(grupos.map((g) => g.principal.nome))];
  const muitos = grupos.length > 5 || listas.some((n) => grupos.filter((g) => g.principal.nome === n).length > listaDaMemoria(n).length * .2 && listaDaMemoria(n).length >= 5);
  $("alertaSumidos").hidden = !muitos;
  aviso("msgSumidos", "", false);
  if (!dlg.open) dlg.showModal();
}
async function aoConcluirSumidos() {
  const chaves = [...$("listaSumidos").querySelectorAll("input:checked")].flatMap((c) => JSON.parse(c.dataset.chaves));
  const vivos = registrosSumidos(), excluir = vivos.filter((s) => chaves.some(([n, id]) => n === s.nome && id === s.id));   // outra janela pode já ter respondido
  if (excluir.length) {
    if (!confirm("Excluir " + (excluir.length === 1 ? "1 registro" : excluir.length + " registros") + " de vez? Os outros continuam na lista.")) return;
    if (!(await protegerAntes("pre_remocao_copias", "registros que tinham sumido"))) return;
    const erro = await gravarOuDesfazer(() => {
      [...new Set(excluir.map((s) => s.nome))].forEach((nome) => {
        const ids = new Set(excluir.filter((s) => s.nome === nome).map((s) => s.id));
        if (nome === "movimentacoes") { movimentacoes = movimentacoes.filter((m) => !ids.has(m.id)); salvarDados(); }
        else { extras[nome] = extras[nome].filter((x) => !ids.has(x.id)); salvarExtras(nome); }
        if (nome === "turnos") ids.forEach(soltarTurnoDaFonte);
      });
    });
    if (erro) return aviso("msgSumidos", erro, true);
    if (typeof anotarExclusoesConfirmadas === "function") anotarExclusoesConfirmadas(excluir);
  }
  MovixRegistro.esquecerSumidos();
  $("dlgSumidos").close();
  atualizarTela();
  renderizarSumidos();
  toast(excluir.length ? "Pronto. O que você marcou foi excluído." : "Pronto. Todos os registros foram mantidos.");
}

/* ---------- 2. Cópias automáticas ---------- */
const ORIGEM_DA_COPIA = { inicializacao: "ao abrir o app", diario: "cópia do dia", alteracao: "depois de mudanças", pre_restauracao: "antes de uma restauração", pre_importacao: "antes de importar um backup",
  pre_ativacao_sync: "antes de ativar a sincronização", pre_remocao_copias: "antes de remover registros", pre_restauracao_preventiva: "antes de uma restauração", migracao_preventivo: "backup preventivo antigo" };
const NOMES_LISTA = { movimentacoes: "Movimentações", combustivel: "Abastecimentos", estimativas: "Cálculos de trajeto", manutencoes: "Manutenções", turnos: "Turnos", veiculos: "Veículos", servicos: "Serviços",
  atendimentos: "Atendimentos", clientes: "Clientes", fontes: "Fontes de recebimento", pagamentosFonte: "Pagamentos recebidos", produtos: "Produtos", movimentosProduto: "Registros de estoque",
  profissionais: "Profissionais", pagamentosComissao: "Pagamentos de comissão", agenda: "Horários marcados", contas: "Contas que se repetem", orcamentos: "Orçamentos", objetivos: "Objetivos do Cofrinho" };
const MOTIVOS_COPIA = [[/outra_aba|operacao_exclusiva/, "Feche as outras janelas do Movix e tente de novo."], [/outra_conta|sessao_autenticada|dono_mudou/, "Esta cópia é de outra conta ou de quando o app era usado sem conta. Entre na mesma situação para restaurá-la."],
  [/dono/, "Não foi possível confirmar de quem é esta cópia. Conecte-se à internet e tente de novo."], [/integridade|nao_concluido|inexistente/, "Esta cópia está danificada e não pode ser usada."],
  [/estado_mudou/, "Os dados mudaram durante a preparação. Tente de novo."], [/recuperacao_pendente|em_andamento/, "Resolva antes a restauração interrompida."], [/quota|espaco|sem_espaco/i, "O armazenamento deste aparelho está cheio."],
  [/sync/, "A sincronização não parou a tempo. Espere um instante e tente de novo."]];
const explicarCopia = (motivos) => { const t = [].concat(motivos || []).join(" "), x = MOTIVOS_COPIA.find(([re]) => re.test(t)); return x ? x[1] : "Tente de novo."; };
const quandoFoi = (ms) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const backupAutomatico = () => (typeof MovixBackup !== "undefined" && MovixBackup && typeof MovixBackup.planejarRestauracao === "function" ? MovixBackup : null);
let copiaEscolhida = null;

async function mostrarCopias() {
  const B = backupAutomatico(), ul = $("listaCopias");
  ul.innerHTML = "";
  let lista = [];
  try { if (B) lista = (await B.listar()).filter((c) => !c.parcial); } catch (erro) { return aviso("msgCopias", "Não foi possível ler as cópias deste aparelho.", true); }
  if (!lista.length) return listaVazia(ul, "Nenhuma cópia automática neste aparelho ainda.");
  lista.forEach((c) => {
    const n = Object.keys(c.contagens || {}).reduce((s, k) => s + (c.contagens[k] || 0), 0);
    const li = criarItem("neutro com-acoes", quandoFoi(c.criadoEm), (ORIGEM_DA_COPIA[c.origem] || "cópia automática") + " • " + n + (n === 1 ? " registro" : " registros") + (c.qualidade === "suspeito" ? " • pode estar incompleta" : ""), "");
    const b = el("button", "btn-alternar", "Ver e restaurar");
    b.type = "button";
    b.setAttribute("aria-label", "Ver e restaurar a cópia de " + quandoFoi(c.criadoEm));
    b.addEventListener("click", () => abrirCopia(c));
    li.append(b);
    ul.append(li);
  });
}
async function abrirCopia(copia) {
  const dlg = $("dlgCopia");
  if (typeof dlg.showModal !== "function") return;
  let plano = null;
  try { plano = await backupAutomatico().planejarRestauracao(copia.id); } catch (erro) { /* tratado abaixo */ }
  if (!plano || !plano.ok) return aviso("msgCopias", "Não dá para restaurar esta cópia. " + explicarCopia(plano && plano.bloqueios), true);
  aviso("msgCopias", "", false);
  copiaEscolhida = copia.id;
  $("tituloCopia").textContent = "Restaurar a cópia de " + quandoFoi(copia.criadoEm) + "?";
  const box = $("comparacaoCopia"), texto = (n) => (n === null || n === undefined ? "0" : n < 0 ? "ilegível" : String(n));
  box.innerHTML = "";
  Object.keys(NOMES_LISTA).forEach((nome) => {
    const c = plano.comparativo[chaveDaLista(nome)];
    if (!c || (!c.atual && !c.snapshot)) return;
    const depois = c.aplicado === undefined ? c.snapshot : c.aplicado;
    box.append(linhaInfo(NOMES_LISTA[nome], "hoje " + texto(c.atual) + ", depois " + texto(depois), (depois || 0) < (c.atual || 0) ? "d" : ""));
  });
  aviso("msgCopia", "", false);
  $("btnCopiaRestaurar").disabled = false;
  if (!dlg.open) dlg.showModal();
}
async function aoRestaurarCopia() {
  if (!copiaEscolhida) return;
  $("btnCopiaRestaurar").disabled = true;
  aviso("msgCopia", "Restaurando. Não feche o app.", false);
  let r;
  try { r = await backupAutomatico().restaurar(copiaEscolhida); } catch (erro) { r = { ok: false, motivo: "erro" }; }
  if (r.ok) return aviso("msgCopia", "Cópia restaurada. O app vai recarregar.", false);
  $("btnCopiaRestaurar").disabled = false;
  aviso("msgCopia", (r.motivo === "recuperacao_pendente" ? "A restauração não terminou. " : "Nada foi alterado. ") + explicarCopia([r.motivo, r.detalhe].concat(r.bloqueios || [])), true);
  renderizarRecuperacao();
}

/* ---------- 3. Restauração interrompida ---------- */
function renderizarRecuperacao() {
  const bloco = $("blocoRecuperacao"), B = backupAutomatico();
  if (!bloco) return;
  const m = B ? B.estado().recuperacao : null;
  bloco.hidden = !m;
}
async function aoResolverRecuperacao(acao) {
  if (acao === "reverter" && !confirm("Voltar à cópia feita logo antes da restauração? O que foi registrado depois dela sai deste aparelho.")) return;
  let r;
  try { r = await backupAutomatico().resolverRecuperacao({ acao }); } catch (erro) { r = { ok: false, motivo: "erro" }; }
  aviso("msgRecuperacao", r.ok ? "Pronto. " + (acao === "manter" ? "Os dados deste aparelho continuam como estão." : "O app vai recarregar.") : "Nada foi alterado. " + explicarCopia(r.motivo), !r.ok);
  if (r.ok) renderizarRecuperacao();
}

/* ---------- Início ---------- */
if ($("blocoSumidos")) {
  $("btnVerSumidos").addEventListener("click", abrirSumidos);
  $("btnSumidosConcluir").addEventListener("click", aoConcluirSumidos);
  $("btnSumidosDepois").addEventListener("click", () => $("dlgSumidos").close());
  $("detalhesCopias").addEventListener("toggle", () => { if ($("detalhesCopias").open) mostrarCopias(); });
  $("btnCopiaRestaurar").addEventListener("click", aoRestaurarCopia);
  $("btnCopiaCancelar").addEventListener("click", () => { copiaEscolhida = null; $("dlgCopia").close(); });
  $("btnRecuperacaoManter").addEventListener("click", () => aoResolverRecuperacao("manter"));
  $("btnRecuperacaoReverter").addEventListener("click", () => aoResolverRecuperacao("reverter"));
  window.addEventListener("storage", (ev) => { if (ev.key === "movix:sumidos" || (ev.key || "").startsWith("movix:backup-recuperacao")) { renderizarSumidos(); renderizarRecuperacao(); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) renderizarRecuperacao(); });
  window.addEventListener("hashchange", renderizarRecuperacao);        // a interrupção é confirmada alguns segundos depois de abrir
  renderizarSumidos();
  renderizarRecuperacao();
}
