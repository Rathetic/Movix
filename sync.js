/* =====================================================
   Movix – Sincronização com o Supabase (Fase 3.4)
   Modelo "local primeiro": o app continua usando o LocalStorage; a nuvem
   é um espelho sincronizado em segundo plano (e funciona offline).
   Depende de config.js, script.js e auth.js (usa funções e variáveis de lá).

   Como funciona (resumo):
   1. ENVIAR: compara cada registro local com a "foto" da última sincronização
      (snapshot). Novos/alterados viram upsert; o que o usuário EXCLUIU (marca de
      exclusão, ver script.js) vira exclusão lógica (deleted_at) na nuvem. Registro
      que apenas sumiu da lista é buscado de volta. A ordem respeita as chaves
      estrangeiras: veículos -> abastecimentos/manutenções -> movimentações.
   2. RECEBER: busca na nuvem o que mudou desde a última vez (updated_at) e
      aplica no aparelho. Exclusões de outros aparelhos chegam via deleted_at.
   3. Conflito: se o mesmo registro mudou nos dois lados, vale o que este
      aparelho tem pendente (ele é enviado antes de receber). Isso vale também
      para exclusões remotas: uma alteração local ainda não enviada NUNCA é
      apagada por uma exclusão vinda da nuvem (será reenviada na rodada seguinte).
   Segurança dos dados: a sincronização NUNCA apaga nada daqui por conta
   própria; só remove um registro quando a nuvem diz explicitamente que ele
   foi excluído em outro aparelho e não há alteração local pendente nele.
   Proteções (revisão de confiabilidade):
   • Nada é enviado nem recebido sem a autorização do backup independente
     (MovixBackup.syncAutorizada()); ela é consultada ANTES de cada etapa e
     qualquer falha/dúvida significa "bloqueado" (falha fechada). A sincronização
     retoma sozinha quando a autorização volta.
   • Recebimento paginado por (updated_at, id): estável com timestamps iguais.
   • Exclusão lógica só é confirmada (e só some do snapshot) quando a nuvem
     devolve as linhas realmente atualizadas.
   • Cada ciclo pertence a UMA conta: troca de conta/logout/pausa cancela o ciclo
     e descarta respostas atrasadas.
   • App fechado no meio do ciclo: o estado é gravado a cada lote e a cada página. ANTES de enviar, fica anotado o que vai
     ser enviado (E.enviando) e, ANTES de aplicar uma página, o que vai ser aplicado (E.aplicando). Ao reabrir, a nuvem
     é consultada antes de reenviar: se o envio já tinha chegado e outro aparelho mudou o registro depois, vale a nuvem.
   • Várias abas: só uma sincroniza por vez (Web Lock) e o estado gravado por outra aba é relido no início do ciclo.
   • Clientes, serviços e as outras listas do trabalho (têm dados de terceiros) só entram quando a pessoa liga isso em Conta
     (estadoSync.negocio, seção 7.1). Sem essa escolha, tudo funciona como antes e nada delas sai do aparelho.
   • Ao entrar na conta pela primeira vez num aparelho, ela liga sozinha (seção 7.2); pausada, só volta pelo botão.
   Organização: 1 Estado • 2 Tabelas • 3 API REST • 4 Enviar • 5 Receber
                • 6 Orquestração • 7 Ativação • 8 Tela • 9 Inicialização
   ===================================================== */

const SYNC_CHAVE = "movix:sync";               // estado da sincronização (não vai nos backups)
const BACKUP_PREVENTIVO_CHAVE = "movix:backup-preventivo";
const LOTE = 200, ESPERA_MS = 2500, JANELA_SEGURANCA_MS = 10000, LIMITE_PAGINA = 1000;
const ESPERA_BACKUP_MS = 2000, ESPERA_BACKUP_MAX_MS = 30000;   // nova consulta à autorização do backup (recuo progressivo)
const ESPERAS_RETRY_MS = [2000, 5000, 15000, 30000];   // novas tentativas após falha temporária; depois, só os gatilhos normais (60 s)
// Limites de cada requisição. Inatividade: 30 s sem chegar nada. Absoluto: 180 s mesmo com dados chegando; uma página de 1000
// registros (~343 KB sem compressão) cabe nele a partir de ~16 kbit/s, e uma conexão que "pinga" para sempre não prende o ciclo.
const INATIVIDADE_MS = 30000, LIMITE_TOTAL_MS = 180000;
// Chaves do LocalStorage que representam dados sincronizáveis. As demais chaves "motograna:" (veiculoAtivo, frete,
// turnoAtual, turnoEncerrado) são preferências/estado do aparelho: gravá-las não dispara envio.
const CHAVES_DADOS = ["motograna:movimentacoes", "motograna:combustivel", "motograna:manutencoes", "motograna:turnos", "motograna:objetivos",
  "motograna:veiculos", "motograna:metaSemanal", "motograna:metaMensal", "motograna:remuneracao", "motograna:perfil", "motograna:contas"];

// Listas do trabalho: vão inteiras para registros_negocio (migration 021), só com a escolha da pessoa
const LISTAS_NEGOCIO = ["servicos", "clientes", "atendimentos", "fontes", "turnoFontes", "pagamentosFonte", "produtos", "movimentosProduto", "profissionais", "pagamentosComissao", "agenda"];
const ORIGENS_NEGOCIO = ["servico", "produto", "comissao"];
const chaveQueSincroniza = (k) => CHAVES_DADOS.includes(k) || (negocioLigado() && (k === CHAVE_FIDELIDADE || LISTAS_NEGOCIO.some((n) => CHAVES_EXTRAS[n] === k)));

const TRAVA_SYNC = "movix-sync", ESTADO_V = 2;
let textoEstado = null;     // o estado como esta aba o leu ou gravou pela última vez (diferente do gravado = outra aba mexeu)
let aplicacaoAoLer = false; // o estado lido tinha uma página pela metade: precisa ser relido depois das listas
let estadoSync = null;      // { v, ativo, negocio (true, false = "agora não" ou ausente = não escolheu), usuario, ultimoPull:{}, snapshot:{}, enviando:{}, aplicando, ultimaSync }
let sincronizando = false, refazer = false, timerSync = null, aplicandoRemoto = false;
let ultimoErroAvisado = "";
let falhasSeguidas = 0;       // falhas temporárias consecutivas (posição em ESPERAS_RETRY_MS)
let cicloAtual = null;       // { estado, usuario, ctrl, cancelado } do ciclo em andamento (um por vez)
const ESPERA_OUTRA_ABA_MS = 8000;
let timerOutraAba = null;
let timerBackup = null, tentativasBackup = 0, usuarioVisto = null, ativando = false;
// Última página já aplicada de uma tabela que falhou no meio, para a tentativa seguinte continuar dali. A chave é o próprio
// objeto ultimoPull: ativação, restauração e recarga criam outro objeto e, com isso, recomeçam do cursor gravado.
const paginasAplicadas = new WeakMap();   // ultimoPull -> { [tabela]: { ultima, maior, mudou } }
let resultadoSync = { erro: "", offline: false, rejeitados: [], descartados: [], enviados: {}, recebidos: {} };

/* ---------- 1. Estado ---------- */
const negocioLigado = () => Boolean(estadoSync && estadoSync.negocio === true);
const hashTexto = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h.toString(36) + ":" + s.length; };
const hashLinha = (t, item) => hashTexto(JSON.stringify(t.paraLinha(item)));
const numOuNulo = (v) => (typeof v === "number" && isFinite(v) ? v : null);
// Hodômetro nunca diminui pela sincronização: entre os valores válidos conhecidos (número finito >= 0) vale o MAIOR.
// Os demais campos do veículo continuam seguindo a regra normal (alteração local pendente vence; senão, a nuvem).
const kmValido = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);
const maiorKmValido = (...valores) => { const ok = valores.map(kmValido).filter((v) => v !== null); return ok.length ? Math.max(...ok) : null; };

function carregarEstadoSync() {
  try { textoEstado = localStorage.getItem(SYNC_CHAVE); estadoSync = JSON.parse(textoEstado); } catch (erro) { estadoSync = null; }
  if (!estadoSync || typeof estadoSync.usuario !== "string") { estadoSync = null; return; }
  estadoSync.snapshot = estadoSync.snapshot || {}; estadoSync.ultimoPull = estadoSync.ultimoPull || {}; estadoSync.enviando = estadoSync.enviando || {};
  if (estadoSync.v !== ESTADO_V) adotarEstadoAntigo(estadoSync);
  aplicacaoAoLer = Boolean(estadoSync.aplicando);
  concluirAplicacao(estadoSync);
}
const outraAbaMudouEstado = () => { try { return localStorage.getItem(SYNC_CHAVE) !== textoEstado; } catch (erro) { return false; } };
// Sempre depois de reler as listas: concluirAplicacao confere o que a outra aba chegou a gravar nelas
function atualizarEstadoDeOutraAba() { if (outraAbaMudouEstado() || aplicacaoAoLer) carregarEstadoSync(); }
function salvarEstadoSync() {
  if (!estadoSync) return false;
  try { const texto = JSON.stringify(estadoSync); localStorage.setItem(SYNC_CHAVE, texto); MovixRegistro.anotar([], [[SYNC_CHAVE, texto]]); textoEstado = texto; aplicacaoAoLer = false; return true; } catch (erro) { return false; }
}
// Grava o andamento do ciclo. Sem gravar não é seguro continuar: ao reabrir, o app não saberia o que já foi feito.
function gravarProgresso(E) {
  if (estadoSync !== E) throw erroInterrompido("sessao_ou_estado");
  if (outraAbaMudouEstado()) { if (cicloAtual) cicloAtual.cancelado = "outra_aba"; refazer = true; throw erroInterrompido("outra_aba"); }
  if (!salvarEstadoSync()) throw erroSemEspaco();
}
// O que já foi anotado está mesmo no registro? Antes de falar com a nuvem e antes de dizer "sincronizado"
async function confirmarNoAparelho() { try { await MovixRegistro.confirmado(); } catch (erro) { throw erroSemEspaco(erro); } checar(); }
const erroSemEspaco = (causa) => { const e = new Error("não gravou no aparelho"); e.semEspaco = true; e.causa = causa; return e; };

// Estado gravado por versões anteriores (sem marcas de exclusão nem anotações de envio):
// • o que estava na foto e não está na lista era uma exclusão pendente;
// • registro sem foto numa tabela já recebida: ou é novo daqui (não existe na nuvem) ou veio da nuvem e o app fechou antes de
//   anotar. Fica como "envio incerto": se a nuvem tiver outra versão, vale a da nuvem.
function adotarEstadoAntigo(E) {
  TABELAS.forEach((t) => {
    const snap = E.snapshot[t.nome] || {}, ids = new Set(t.lista().map((i) => i.id));
    // lista ausente, ilegível ou ainda não carregada não é exclusão: nesse caso os registros voltam da nuvem
    if (listaLegivel(t.local)) Object.keys(snap).forEach((id) => { if (!ids.has(id)) { try { marcarExclusao(t.local, id); } catch (erro) { /* sem espaço: o registro volta da nuvem */ } } });
    if (!E.ultimoPull[t.nome]) return;
    const env = (E.enviando[t.nome] = E.enviando[t.nome] || {});
    t.lista().forEach((i) => { if (snap[i.id] === undefined) env[i.id] = { h: hashLinha(t, i) }; });
  });
  E.v = ESTADO_V;
}

// Página que estava sendo aplicada quando o app fechou: o que chegou a ser gravado na lista entra na foto; o resto volta a ser recebido
function concluirAplicacao(E) {
  const a = E.aplicando, t = a && TABELAS.find((x) => x.nome === a.tabela);
  delete E.aplicando;
  if (!t || !Array.isArray(a.marcas)) return;
  const snap = (E.snapshot[t.nome] = E.snapshot[t.nome] || {}), mapa = new Map(t.lista().map((i) => [i.id, i]));
  a.marcas.forEach(([id, h]) => {
    const local = mapa.get(id);
    if (h === null) { if (!local) delete snap[id]; }
    else if (local && hashLinha(t, local) === h) snap[id] = h;
  });
}
const usuarioAtual = () => (typeof sessao !== "undefined" && sessao ? sessao.user.id : null);
// Conta com exclusão pendente (planos.js, Etapa 9): o banco recusa gravações dessa conta até ela desistir. A sync fica
// parada (nada local se perde) e volta sozinha se a exclusão for cancelada (evento "movix:plano").
const contaEmExclusao = () => Boolean(typeof window !== "undefined" && window.MovixPlanos && typeof window.MovixPlanos.exclusao === "function" && window.MovixPlanos.exclusao());
const podeSincronizar = () => Boolean(estadoSync && estadoSync.ativo && usuarioAtual() === estadoSync.usuario && lerConfiguracao().ok && !contaEmExclusao());

/* ---------- 2. Tabelas: como cada registro local vira linha do banco ---------- */
// paraLinha: local -> banco (só colunas gravávelis; colunas calculadas ficam de fora)
// paraLocal: banco -> local.  Ordem importa por causa das chaves estrangeiras
// (turnos vem ANTES de movimentacoes: o ganho do turno aponta para o turno por turno_id).
// A ligação do lançamento só entra na linha quando existe: a nuvem mantém a que já tem se este aparelho não a conhece.
const origemNaLinha = (m) => (negocioLigado() && m.origem && ORIGENS_NEGOCIO.includes(m.origem.tipo) ? { origem_tipo: m.origem.tipo, origem_id: m.origem.id } : {});
// O banco (jsonb) devolve as chaves em outra ordem: a comparação usa sempre a ordem alfabética. Metade de um emoji cortado o banco recusa.
const emOrdem = (v) => (Array.isArray(v) ? v.map(emOrdem) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, emOrdem(v[k])]))
  : typeof v === "string" ? v.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]|\u0000/g, "$1") : v);
const linhaNegocio = (i) => ({ id: i.id, dados: emOrdem(i) });
const doNegocio = (nome) => ({ nome, local: nome, negocio: true, lista: () => extras[nome], gravar: (l, daNuvem) => { extras[nome] = l; return salvarExtras(nome, daNuvem); },
  validar: (i) => itemExtraValido(nome, i), paraLinha: linhaNegocio, paraLocal: (r) => ({ ...r.dados, id: r.id }) });
// Contas que se repetem (contas.js): dividem a tabela registros_negocio (migration 023), mas vão com as movimentações, sem a escolha
// das listas do trabalho, porque são do mesmo tipo de dado que já sincroniza
const CONTAS = { ...doNegocio("contas"), negocio: false, naUnica: true };
const naTabelaUnica = (t) => Boolean(t.negocio || t.naUnica);
// Programa de fidelidade: uma configuração só, tratada como uma lista de um registro
const programaNoAparelho = () => { try { return normalizarPrograma(JSON.parse(localStorage.getItem(CHAVE_FIDELIDADE))); } catch (erro) { return null; } };
const FIDELIDADE = { nome: "fidelidade", local: "fidelidade", negocio: true, lista: () => { const p = programaNoAparelho(); return p ? [{ id: "programa", ...p }] : []; },
  gravar: (l) => { const p = normalizarPrograma(l[0]); return p ? salvarPrograma(p) : true; }, validar: (i) => i.id === "programa" && Boolean(normalizarPrograma(i)),
  paraLinha: linhaNegocio, paraLocal: (r) => ({ id: r.id, ...normalizarPrograma(r.dados) }) };
const TABELAS = [
  { nome: "veiculos", local: "veiculos", lista: () => extras.veiculos, gravar: (l, daNuvem) => { extras.veiculos = l; return salvarExtras("veiculos", daNuvem); },
    validar: (i) => itemExtraValido("veiculos", i),
    paraLinha: (v) => ({ id: v.id, tipo: v.tipo, marca: v.marca || "", modelo: v.modelo || "", ano: v.ano ? Number(v.ano) : null, placa: v.placa || null, apelido: v.apelido, km_atual: v.kmAtual }),
    paraLocal: (r) => ({ id: r.id, tipo: r.tipo, marca: r.marca, modelo: r.modelo, ano: r.ano == null ? "" : String(r.ano), placa: r.placa || "", apelido: r.apelido, kmAtual: Number(r.km_atual) }) },
  { nome: "abastecimentos", local: "combustivel", lista: () => extras.combustivel, gravar: (l, daNuvem) => { extras.combustivel = l; return salvarExtras("combustivel", daNuvem); },
    validar: (i) => itemExtraValido("combustivel", i),
    paraLinha: (c) => ({ id: c.id, veiculo_id: c.veiculoId, data: c.data, km_inicial: c.kmInicial, km_final: c.kmFinal, consumo_km_l: Math.round(c.consumo * 100) / 100, preco_litro: Math.round(c.preco * 1000) / 1000 }),
    paraLocal: (r) => ({ id: r.id, data: r.data, veiculoId: r.veiculo_id, kmInicial: Number(r.km_inicial), kmFinal: Number(r.km_final), consumo: Number(r.consumo_km_l), preco: Number(r.preco_litro), distancia: Number(r.distancia), litros: Number(r.litros), custo: Number(r.custo) }) },
  { nome: "manutencoes", local: "manutencoes", lista: () => extras.manutencoes, gravar: (l, daNuvem) => { extras.manutencoes = l; return salvarExtras("manutencoes", daNuvem); },
    validar: (i) => itemExtraValido("manutencoes", i),
    paraLinha: (m) => ({ id: m.id, veiculo_id: m.veiculoId, tipo: String(m.tipo).slice(0, 40), descricao: String(m.descricao).trim().slice(0, 60) || String(m.tipo).slice(0, 40), valor: m.valor, km: m.km, data: m.data, prox_km: numOuNulo(m.proxKm), prox_data: m.proxData || null }),
    paraLocal: (r) => { const m = { id: r.id, tipo: r.tipo, descricao: r.descricao, valor: Number(r.valor), km: Number(r.km), data: r.data, veiculoId: r.veiculo_id }; if (r.prox_km != null) m.proxKm = Number(r.prox_km); if (r.prox_data) m.proxData = r.prox_data; return m; } },
  { nome: "turnos", local: "turnos", lista: () => extras.turnos, gravar: (l, daNuvem) => { extras.turnos = l; return salvarExtras("turnos", daNuvem); },
    validar: (i) => itemExtraValido("turnos", i),
    paraLinha: (t) => ({ id: t.id, data: t.data, inicio: t.inicio, fim: t.fim, minutos: t.minutos, ganhos: t.ganhos, entregas: t.entregas, pausa_min: t.pausaMin || 0, registro: t.registro === "automático" ? "automatico" : "manual", km: numOuNulo(t.km), veiculo_id: typeof t.veiculoId === "string" && t.veiculoId ? t.veiculoId : null }),
    paraLocal: (r) => { const t = { id: r.id, data: r.data, inicio: String(r.inicio).slice(0, 5), fim: String(r.fim).slice(0, 5), minutos: Number(r.minutos), ganhos: Number(r.ganhos), entregas: Number(r.entregas), pausaMin: Number(r.pausa_min), registro: r.registro === "automatico" ? "automático" : "manual", veiculoId: r.veiculo_id || null }; if (r.km != null) t.km = Number(r.km); return t; } },
  CONTAS, ...LISTAS_NEGOCIO.map(doNegocio), FIDELIDADE,      // antes das movimentações: o lançamento encontra o registro que o criou
  { nome: "movimentacoes", local: "movimentacoes", lista: () => movimentacoes, gravar: (l, daNuvem) => { movimentacoes = l; return salvarDados(daNuvem); },
    validar: (i) => registroValido(i),
    paraLinha: (m) => ({ id: m.id, descricao: String(m.descricao).trim().slice(0, 60) || "Sem descrição", tipo: m.tipo, categoria: String(m.categoria).slice(0, 40), valor: m.valor, data: m.data,
      abastecimento_id: m.origem && m.origem.tipo === "combustivel" ? m.origem.id : null, manutencao_id: m.origem && m.origem.tipo === "manutencao" ? m.origem.id : null,
      turno_id: m.origem && m.origem.tipo === "turno" ? m.origem.id : null, ...origemNaLinha(m) }),
    paraLocal: (r) => { const m = { id: r.id, descricao: r.descricao, tipo: r.tipo, categoria: r.categoria, valor: Number(r.valor), data: r.data }; if (r.abastecimento_id) m.origem = { tipo: "combustivel", id: r.abastecimento_id }; else if (r.manutencao_id) m.origem = { tipo: "manutencao", id: r.manutencao_id }; else if (r.turno_id) m.origem = { tipo: "turno", id: r.turno_id }; else if (negocioLigado() && ORIGENS_NEGOCIO.includes(r.origem_tipo) && r.origem_id) m.origem = { tipo: r.origem_tipo, id: r.origem_id }; return m; } },
  { nome: "objetivos", local: "objetivos", lista: () => extras.objetivos, gravar: (l, daNuvem) => { extras.objetivos = l; return salvarExtras("objetivos", daNuvem); },
    validar: (i) => itemExtraValido("objetivos", i),
    paraLinha: (o) => ({ id: o.id, nome: String(o.nome).slice(0, 40), meta: o.meta, guardado: o.guardado }),
    paraLocal: (r) => ({ id: r.id, nome: r.nome, meta: Number(r.meta), guardado: Number(r.guardado) }) }
];
const tabelasEmUso = () => TABELAS.filter((t) => !t.negocio || negocioLigado());
// Endereço de uma tabela na API: as listas do trabalho dividem uma tabela só
const rota = (t, filtro) => (naTabelaUnica(t) ? "registros_negocio?lista=eq." + t.nome + "&" : t.nome + "?") + filtro;

/* ---------- 3. Chamadas à API REST do Supabase (PostgREST) ---------- */
// Valor entre aspas para filtros do PostgREST: ids com vírgula, parêntese ou aspas não conseguem alterar a consulta
const aspasFiltro = (v) => '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
const listaFiltro = (ids) => encodeURIComponent("(" + ids.map(aspasFiltro).join(",") + ")");

function erroInterrompido(motivo) {
  const e = new Error("sincronização interrompida: " + motivo);
  e.interrompido = true; e.motivo = motivo;
  return e;
}

// Compara timestamps do banco (microssegundos, "+00:00" ou "Z") sem perder precisão: -1, 0 ou 1
function normalizarTs(texto) {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(String(texto));
  if (!m) return String(texto);
  const base = Date.parse(m[1] + (m[3] || "Z"));
  return isNaN(base) ? String(texto) : new Date(base).toISOString().slice(0, 19) + "." + (m[2] || "").padEnd(6, "0").slice(0, 6);
}
const compararTs = (a, b) => { const x = normalizarTs(a), y = normalizarTs(b); return x < y ? -1 : x > y ? 1 : 0; };
const tsParaMs = (texto) => { const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3})\d*)?(Z|[+-]\d{2}:\d{2})?$/.exec(String(texto)); return m ? Date.parse(m[1] + (m[2] ? "." + m[2].padEnd(3, "0") : "") + (m[3] || "Z")) : Date.parse(texto); };

// "usuario": a conta dona da operação. Se a sessão mudar (antes, durante ou depois da chamada) nada é enviado
// e a resposta é descartada: uma resposta atrasada da conta anterior nunca chega ao aparelho.
// foraDoCiclo: registro administrativo (ex.: marcar a migração como "falhou") disparado quando o ciclo já terminou ou está
// terminando; não pertence ao ciclo, mas continua exigindo a mesma conta e a autorização do backup.
async function restFetch(caminho, { metodo = "GET", corpo, prefer, usuario, foraDoCiclo = false } = {}, repetir = true) {
  const ciclo = foraDoCiclo ? null : cicloAtual;
  const dono = usuario || (ciclo && ciclo.usuario) || usuarioAtual();
  if (dono && usuarioAtual() !== dono) throw erroInterrompido("sessao_mudou");
  const cfg = lerConfiguracao(), token = await obterTokenValido(ciclo && ciclo.ctrl.signal);
  // A renovação do token pode demorar. Nesse intervalo o usuário pode pausar a sync,
  // sair da conta ou o backup pode perder autorização. Revalidar ANTES de criar/enviar
  // a requisição impede que uma escrita atrasada chegue à nuvem depois do cancelamento.
  if (ciclo && (cicloAtual !== ciclo || ciclo.cancelado || ciclo.ctrl.signal.aborted))
    throw erroInterrompido(ciclo.cancelado || "ciclo_substituido");
  if (dono && usuarioAtual() !== dono) throw erroInterrompido("sessao_mudou");
  if (!cfg.ok || !token) { const e = new Error("Sessão indisponível."); e.semSessao = true; throw e; }
  if (ciclo) checar();
  else if (!backupAutoriza()) throw erroInterrompido("backup"); // inclui o registro da migração na ativação manual
  if (dono && usuarioAtual() !== dono) throw erroInterrompido("sessao_mudou");
  let resp, dados, completo;
  try {
    ({ resp, dados, completo } = await buscarJson(cfg.url + "/rest/v1/" + caminho, {
      method: metodo,
      headers: { apikey: cfg.chave, Authorization: "Bearer " + token, "Content-Type": "application/json", ...(prefer ? { Prefer: prefer } : {}) },
      body: corpo ? JSON.stringify(corpo, (k, v) => (typeof v === "string" ? semMeioEmoji(v) : v)) : undefined   // meio emoji (registro antigo, cortado) faz o banco recusar o registro
    }, { sinal: ciclo && ciclo.ctrl.signal, inatividadeMs: INATIVIDADE_MS, totalMs: LIMITE_TOTAL_MS }));
    if (metodo === "GET" && resp.ok && !completo) throw new Error("resposta incompleta");   // leitura sempre traz JSON: não é uma página vazia
  } catch (erro) {
    if (ciclo && ciclo.cancelado) throw erroInterrompido(ciclo.cancelado);
    const e = new Error("rede"); e.rede = true; throw e;
  }
  if ((dono && usuarioAtual() !== dono) || (ciclo && ciclo.cancelado)) throw erroInterrompido((ciclo && ciclo.cancelado) || "sessao_mudou");   // resposta atrasada: descartada
  if (resp.status === 401 && repetir) {
    // Se outra chamada já renovou a sessão enquanto esta resposta chegava,
    // basta repetir com o token novo; caso contrário, compartilha o refresh.
    const tokenJaRenovado = Boolean(sessao && sessao.access_token !== token);
    const renovou = tokenJaRenovado || await renovarSessao(ciclo && ciclo.ctrl.signal);
    if ((dono && usuarioAtual() !== dono) || (ciclo && ciclo.cancelado))
      throw erroInterrompido((ciclo && ciclo.cancelado) || "sessao_mudou");
    if (renovou) return restFetch(caminho, { metodo, corpo, prefer, usuario, foraDoCiclo }, false);
    // A sessão continua guardada (recusa definitiva a teria encerrado, acima): a renovação falhou por ora. Não é pedido de login.
    const e = new Error("Sessão não renovada."); e.status = 401; e.semSessao = true; throw e;
  }
  if (!resp.ok) {
    const e = new Error((dados && (dados.message || dados.hint)) || "erro " + resp.status);
    e.status = resp.status;
    e.rejeicao = [400, 409, 422].includes(resp.status); // problema no DADO (não na conexão)
    throw e;
  }
  return dados;
}

/* ---------- 4. Enviar (local -> nuvem) ---------- */
async function enviarLote(t, lote, E) {
  const snap = E.snapshot[t.nome], env = E.enviando[t.nome];
  try {
    await restFetch(naTabelaUnica(t) ? "registros_negocio?on_conflict=user_id,lista,id" : t.nome + "?on_conflict=user_id,id", { metodo: "POST", prefer: "resolution=merge-duplicates,return=minimal",
      corpo: lote.map((x) => ({ ...(naTabelaUnica(t) ? { lista: t.nome } : {}), ...x.linha, deleted_at: null })) });
    checar();
    lote.forEach((x) => { snap[x.linha.id] = x.h; delete env[x.linha.id]; });
    contar("enviados", t.nome, lote.length);
  } catch (e) {
    if (!e.rejeicao) {   // recusado antes de gravar: não é um envio incerto (rede, 408 e 5xx são)
      if (e.semSessao || (e.status >= 400 && e.status < 500 && e.status !== 408)) lote.forEach((x) => { delete env[x.linha.id]; });
      throw e;
    }
    if (lote.length > 1) { for (const x of lote) await enviarLote(t, [x], E); return; } // isola o registro problemático
    delete env[lote[0].linha.id];
    resultadoSync.rejeitados.push({ tabela: t.nome, id: lote[0].linha.id, motivo: e.message, tipo: "envio" });
  }
}

// Situação atual destes registros na nuvem: Map(id -> linha)
async function lerDaNuvem(t, ids) {
  const mapa = new Map();
  for (let k = 0; k < ids.length; k += 100) {
    const linhas = await restFetch(rota(t, "select=*&id=in." + listaFiltro(ids.slice(k, k + 100))));
    if (!Array.isArray(linhas)) throw new Error("resposta inesperada do servidor ao conferir " + t.nome);
    linhas.forEach((r) => { if (r && typeof r.id === "string") mapa.set(r.id, r); });
  }
  checar();
  return mapa;
}
const linhaDaNuvem = (t, r) => { try { const i = t.paraLocal(r); return i && t.validar(i) ? t.paraLinha(i) : null; } catch (erro) { return null; } };

// Um envio anterior ficou sem resposta. Ele chegou à nuvem e alguém mudou o registro DEPOIS dele? (então vale a nuvem)
// anotado: { h, v, b } = o que foi enviado, a versão (updated_at) e a linha que a nuvem tinha antes.
function envioChegouEMudou(anotado, nossa, h, r, naNuvem) {
  if (!anotado || anotado.h !== h) return false;            // nada incerto, ou houve nova edição aqui: a alteração local continua pendente
  if (anotado.v !== undefined && r.updated_at === anotado.v) return false;   // a nuvem não mudou desde antes do envio
  if (!anotado.b || !naNuvem) return true;                  // não existia lá: se existe agora, foi este envio que chegou
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b), mudados = Object.keys(nossa).filter((c) => !igual(nossa[c], anotado.b[c]));
  return mudados.length > 0 && !mudados.some((c) => igual(naNuvem[c], anotado.b[c]));   // algum campo nosso ainda está como antes = não chegou
}

function confirmarExclusao(t, id, snap, env) {
  delete snap[id]; delete env[id];
  try { marcarExclusao(t.local, id, true); } catch (erro) { /* a marca pendente continua: será confirmada de novo */ }
}

// Exclusão lógica CONFIRMADA: o PATCH devolve as linhas realmente atualizadas (RLS pode filtrar linhas em silêncio).
// Só o que a nuvem confirma (ou já tinha como excluído) sai do snapshot; o resto continua pendente e é reportado.
async function excluirLogicamente(t, ids, E) {
  const snap = E.snapshot[t.nome], env = E.enviando[t.nome];
  const atualizadas = await restFetch(rota(t, "select=id&deleted_at=is.null&id=in." + listaFiltro(ids)),
    { metodo: "PATCH", prefer: "return=representation", corpo: { deleted_at: new Date().toISOString() } });
  const feitos = new Set(Array.isArray(atualizadas) ? atualizadas.map((r) => String(r.id)) : []);
  const faltando = ids.filter((id) => !feitos.has(id));
  const jaExcluidos = new Set();
  if (faltando.length) {              // não foram atualizadas agora: já estavam excluídas, não existem, ou o acesso foi negado
    const vistas = await restFetch(rota(t, "select=id,deleted_at&id=in." + listaFiltro(faltando)));
    (Array.isArray(vistas) ? vistas : []).forEach((r) => { if (r.deleted_at) jaExcluidos.add(String(r.id)); });
  }
  checar();
  ids.forEach((id) => {
    if (feitos.has(id) || jaExcluidos.has(id)) { confirmarExclusao(t, id, snap, env); return; }
    resultadoSync.rejeitados.push({ tabela: t.nome, id, motivo: "exclusão não confirmada pela nuvem", tipo: "exclusao" });
  });
}

// Aparelho com cópia antiga não derruba o hodômetro da nuvem: antes do upsert, lê o km_atual que a nuvem já tem para os
// veículos que serão enviados e, se ele for maior que o local, adota o maior (aqui e na linha enviada). Só o km muda.
async function protegerKmAntesDeEnviar(t, sujos, nuvem) {
  const remotos = new Map([...nuvem].map(([id, r]) => [id, Number(r.km_atual)])), faltam = sujos.map((x) => x.linha.id).filter((id) => !remotos.has(id));
  for (let k = 0; k < faltam.length; k += 100) {
    const ids = faltam.slice(k, k + 100);
    const linhas = await restFetch(t.nome + "?select=id,km_atual&id=in." + listaFiltro(ids));
    (Array.isArray(linhas) ? linhas : []).forEach((r) => { if (r && typeof r.id === "string") remotos.set(r.id, Number(r.km_atual)); });
  }
  checar();
  let mudou = false;
  sujos.forEach((x) => {
    const maior = maiorKmValido(x.linha.km_atual, remotos.get(x.linha.id));
    if (maior === null || maior === x.linha.km_atual) return;
    const local = t.lista().find((v) => v.id === x.linha.id);
    if (local) { local.kmAtual = maior; mudou = true; }
    x.linha = { ...x.linha, km_atual: maior };
    x.h = hashTexto(JSON.stringify(x.linha));
  });
  if (mudou) { aplicandoRemoto = true; try { t.gravar(t.lista()); } finally { aplicandoRemoto = false; } }
}

// Devolve true se algo daqui mudou (registro que valeu o da nuvem ou que tinha sumido da lista)
async function enviarTabela(t, E) {
  const snap = (E.snapshot[t.nome] = E.snapshot[t.nome] || {}), env = (E.enviando[t.nome] = E.enviando[t.nome] || {});
  const ids = new Set(), sujos = [], trazer = [];
  t.lista().forEach((i) => { ids.add(i.id); const linha = t.paraLinha(i), h = hashTexto(JSON.stringify(linha)); if (snap[i.id] !== h) sujos.push({ linha, h }); else delete env[i.id]; });
  const marcas = new Map(listarMarcas(t.local).filter((m) => !ids.has(m.id)).map((m) => [m.id, m]));
  const excluir = [...marcas.values()].filter((m) => !m.nuvem).map((m) => m.id);
  const sumidos = Object.keys(snap).filter((id) => !ids.has(id) && !(marcas.has(id) && !marcas.get(id).nuvem));   // sem exclusão pendente do usuário

  // Confere a nuvem antes de enviar ou excluir. Primeiro envio de uma tabela, sem nada incerto: não há o que conferir.
  const conferir = sujos.map((x) => x.linha.id).filter((id) => env[id] || snap[id] !== undefined || E.ultimoPull[t.nome]).concat(excluir, sumidos);
  const nuvem = conferir.length ? await lerDaNuvem(t, conferir) : new Map();

  sumidos.forEach((id) => { delete snap[id]; delete env[id]; const r = nuvem.get(id); if (r && !r.deleted_at) trazer.push(r); });
  let enviar = [];
  sujos.forEach((x) => {
    const id = x.linha.id, r = nuvem.get(id), naNuvem = r ? linhaDaNuvem(t, r) : null;
    if (naNuvem && !r.deleted_at && hashTexto(JSON.stringify(naNuvem)) === x.h) { snap[id] = x.h; delete env[id]; return; }   // já está lá, igual
    if (r && envioChegouEMudou(env[id], x.linha, x.h, r, naNuvem)) { snap[id] = x.h; delete env[id]; trazer.push(r); return; }
    enviar.push({ ...x, v: r ? r.updated_at : undefined, b: naNuvem });
  });
  const excluirNaNuvem = excluir.filter((id) => {
    const r = nuvem.get(id);
    if (!r || r.deleted_at) { confirmarExclusao(t, id, snap, env); return false; }
    const naNuvem = linhaDaNuvem(t, r), h = naNuvem && hashTexto(JSON.stringify(naNuvem)), conhecida = snap[id] !== undefined ? snap[id] : env[id] && env[id].h;
    if (h === null || conhecida === undefined || h === conhecida || (env[id] && h === env[id].h)) return true;
    // outro aparelho editou o registro sem este aparelho ter visto: a edição vence a exclusão
    try { desmarcarExclusao(t.local, id); } catch (erro) { /* ignora */ }
    delete snap[id]; delete env[id]; trazer.push(r);
    return false;
  });
  const mudou = trazer.length ? aplicarLinhas(t, trazer, E) : false;
  if (conferir.length) gravarProgresso(E);

  if (t.nome === "veiculos" && enviar.length) await protegerKmAntesDeEnviar(t, enviar, nuvem);
  // a API exige as mesmas colunas em todas as linhas de um envio: as que levam a ligação com o trabalho vão à parte
  const comLigacao = enviar.filter((x) => x.linha.origem_tipo), semLigacao = enviar.filter((x) => !x.linha.origem_tipo), lotes = [];
  [semLigacao, comLigacao].forEach((l) => { for (let k = 0; k < l.length; k += LOTE) lotes.push(l.slice(k, k + LOTE)); });
  for (const lote of lotes) {
    lote.forEach((x) => { env[x.linha.id] = { h: x.h, ...(x.v !== undefined ? { v: x.v } : {}), ...(x.b ? { b: x.b } : {}) }; });
    gravarProgresso(E);                                   // anotado ANTES de enviar
    await confirmarNoAparelho();
    try { await enviarLote(t, lote, E); } finally { if (estadoSync === E && !outraAbaMudouEstado()) salvarEstadoSync(); }
  }
  for (let k = 0; k < excluirNaNuvem.length; k += 100) { await excluirLogicamente(t, excluirNaNuvem.slice(k, k + 100), E); gravarProgresso(E); }
  return mudou;
}

// Metas ficam na tabela configuracoes (1 linha por usuário)
const linhaConfig = () => ({ meta_semanal: metaSemanal > 0 ? metaSemanal : null, meta_mensal: metaMensal > 0 ? metaMensal : null });

// Remuneração por turno (ganho fixo + valor por entrega) também fica em configuracoes.
// Precisa das colunas ganho_fixo_turno e valor_por_entrega. Se elas ainda não existem no banco,
// o app cai para o comportamento anterior (só as metas), sem travar a sincronização,
// e tenta de novo na próxima vez que o app for aberto.
let colunasRemuneracao = true;
const linhaRemuneracao = () => ({ ganho_fixo_turno: remuneracao.fixo > 0 ? remuneracao.fixo : null, valor_por_entrega: remuneracao.porEntrega > 0 ? remuneracao.porEntrega : null });
// Perfil profissional (MOVIX 2.0, etapa 2): vai em configuracoes.preferencias.perfil (coluna jsonb que já existe; sem migration).
// Só é enviado quando este aparelho tem um perfil: aparelho novo, sem perfil, nunca apaga o perfil da nuvem. As outras chaves
// de preferencias que vierem da nuvem são preservadas no envio.
let preferenciasNuvem = {};
const linhaPreferencias = () => (typeof perfilProfissional !== "undefined" && perfilProfissional ? { preferencias: { ...preferenciasNuvem, perfil: perfilProfissional } } : {});
const linhaConfigCompleta = () => ({ ...linhaConfig(), ...(colunasRemuneracao ? { ...linhaRemuneracao(), ...linhaPreferencias() } : {}) });
const erroColunaRemuneracao = (e) => Boolean(e) && e.status === 400 && /ganho_fixo_turno|valor_por_entrega|preferencias|column|coluna/i.test(e.message || "");

async function enviarConfig(E) {
  const snap = (E.snapshot.configuracoes = E.snapshot.configuracoes || {});
  const l = linhaConfigCompleta(), h = hashTexto(JSON.stringify(l));
  const sujo = snap.hash === undefined ? Object.values(l).some((v) => v !== null) : snap.hash !== h;
  snap.sujo = sujo;
  if (!sujo) return;
  // Envio anterior sem resposta e a nuvem mudou depois dele: vale a nuvem (receberConfig a traz). Mesma regra dos registros.
  const env = E.enviando, anterior = env.configuracoes;
  const simples = (o) => ["meta_semanal", "meta_mensal", "ganho_fixo_turno", "valor_por_entrega"].reduce((r, c) => { if (l[c] !== undefined) r[c] = Number(o[c]) > 0 ? Number(o[c]) : null; return r; }, {});
  let v, b = null;
  if (anterior || snap.hash !== undefined) {
    const linhas = await restFetch("configuracoes?select=*&user_id=eq." + encodeURIComponent(E.usuario));
    checar();
    if (Array.isArray(linhas) && linhas.length) { v = linhas[0].updated_at; b = simples(linhas[0]); }
    if (b && envioChegouEMudou(anterior, simples(l), h, { updated_at: v }, b)) { snap.hash = h; snap.sujo = false; delete env.configuracoes; gravarProgresso(E); return; }
  }
  env.configuracoes = { h, ...(v !== undefined ? { v } : {}), ...(b ? { b } : {}) };
  gravarProgresso(E);
  const enviar = (campos) => restFetch("configuracoes?on_conflict=user_id", { metodo: "POST", prefer: "resolution=merge-duplicates,return=minimal", corpo: { user_id: E.usuario, ...campos } });
  try {
    await enviar(l);
    checar();
    snap.hash = h; delete env.configuracoes; gravarProgresso(E);
  } catch (e) {
    if (!colunasRemuneracao || !erroColunaRemuneracao(e)) throw e;
    colunasRemuneracao = false;               // colunas ainda não existem: segue só com as metas
    const base = linhaConfig();
    await enviar(base);
    checar();
    snap.hash = hashTexto(JSON.stringify(base)); delete env.configuracoes; gravarProgresso(E);
  }
}

// Veículo ativo da conta (Planos, etapa 4): no Free, "se não escolher, fica o último veículo ativo"; para o servidor saber
// qual é, o app envia o veículo ativo deste aparelho para configuracoes.veiculo_ativo_id. Só ENVIA: nunca muda o veículo
// ativo deste aparelho nem as metas. É opcional: se a coluna não existir, se o veículo ainda não estiver confirmado na
// nuvem ou se a nuvem recusar, nada quebra; tenta de novo no próximo ciclo.
async function enviarVeiculoAtivo(E) {
  const id = typeof veiculoAtivo === "string" ? veiculoAtivo : "";
  const snap = (E.snapshot.veiculoAtivo = E.snapshot.veiculoAtivo || {});
  if (!id || snap.id === id || !(E.snapshot.veiculos && E.snapshot.veiculos[id])) return;
  try {
    await restFetch("configuracoes?on_conflict=user_id", { metodo: "POST", prefer: "resolution=merge-duplicates,return=minimal", corpo: { user_id: E.usuario, veiculo_ativo_id: id } });
    checar();
    snap.id = id;
  } catch (e) {
    if (e.interrompido || e.rede || e.semSessao) throw e;   // conta trocada, pausa, sem rede: o ciclo trata como sempre
  }
}

/* ---------- 5. Receber (nuvem -> local) ---------- */
// Aplica UMA página de linhas, de forma síncrona (nada do usuário pode se intercalar) e idempotente (mapa por id).
// O que vai ser aplicado é anotado (E.aplicando) antes de gravar os dados e entra no snapshot, também gravado, logo depois.
function aplicarLinhas(t, linhas, E) {
  const snap = (E.snapshot[t.nome] = E.snapshot[t.nome] || {});
  if (t.local !== "fidelidade") atualizarDeOutrasAbas(t.local);          // parte do que as outras abas já gravaram
  const mapa = new Map(t.lista().map((i) => [i.id, i]));
  const ganhos = [];                       // [antes, depois] de ganhos de atendimento que a nuvem mudou
  const marcas = [];                       // [id, hash | null]: aplicadas ao snapshot só depois de gravar
  let mudou = false;
  linhas.forEach((r) => {
    if (!r || typeof r.id !== "string") { resultadoSync.descartados.push({ tabela: t.nome, id: String(r && r.id), motivo: "registro da nuvem sem id válido" }); return; }
    const local = mapa.get(r.id), hashLocal = local ? hashLinha(t, local) : null;
    if (r.deleted_at) {                    // excluído em outro aparelho
      if (local && (snap[r.id] === undefined || hashLocal !== snap[r.id])) return;   // alteração local ainda não enviada: NÃO é apagada (será reenviada)
      if (mapa.delete(r.id)) mudou = true;
      marcas.push([r.id, null]);
      return;
    }
    let novo;
    try { novo = t.paraLocal(r); } catch (erro) { novo = null; }
    if (!novo || !t.validar(novo)) { resultadoSync.descartados.push({ tabela: t.nome, id: r.id, motivo: "registro da nuvem em formato inválido" }); return; }
    const hNuvem = hashLinha(t, novo);           // o que a nuvem tem: se a ligação só existe aqui, ela ainda será enviada
    // sem a sincronização do trabalho (ou com o lançamento gravado antes dela), a linha volta sem a ligação com o atendimento, a venda ou
    // a comissão: o vínculo local é mantido para excluir os dois juntos.
    if (t.nome === "movimentacoes" && !novo.origem && local && local.origem && ["servico", "estimativa", "produto", "comissao"].includes(local.origem.tipo)) novo.origem = { ...local.origem };
    const h = hashLinha(t, novo);
    const ehVeiculo = t.nome === "veiculos" && local;
    const kmMaior = ehVeiculo ? maiorKmValido(novo.kmAtual, local.kmAtual) : null;
    if (local && snap[r.id] !== undefined && hashLocal !== snap[r.id]) {         // alteração local pendente vence...
      if (kmMaior !== null && kmMaior !== local.kmAtual) { mapa.set(r.id, { ...local, kmAtual: kmMaior }); mudou = true; refazer = true; }   // ...mas o km nunca diminui
      return;
    }
    const marca = local ? null : marcaExclusao(t.local, r.id);
    if (marca && !marca.nuvem) return;                                           // exclusão local ainda não confirmada na nuvem: não ressuscita
    if (kmMaior !== null && kmMaior !== novo.kmAtual) {                          // nuvem com km menor (ex.: aparelho com cópia antiga)
      const corrigido = { ...novo, kmAtual: kmMaior };                           // demais campos vêm da nuvem; o km local maior é mantido
      if (hashLocal !== hashLinha(t, corrigido)) { mapa.set(r.id, corrigido); mudou = true; }
      marcas.push([r.id, h]);                                                    // snapshot = linha da nuvem => o km maior é reenviado
      refazer = true;
      return;
    }
    if (!local || hashLocal !== h) { mapa.set(r.id, novo); mudou = true; if (!local) contar("recebidos", t.nome, 1); else if (novo.origem && ["servico", "produto", "comissao"].includes(novo.origem.tipo)) ganhos.push([local, novo]); }
    marcas.push([r.id, hNuvem]);
    if (hNuvem !== h) refazer = true;
  });
  if (mudou) {
    E.aplicando = { tabela: t.nome, marcas };
    gravarProgresso(E);
    aplicandoRemoto = true;
    try { acertarAtendimentos(ganhos.filter(([, d]) => d.origem.tipo === "servico")); acertarNegocio(ganhos); if (!t.gravar([...mapa.values()], true)) throw erroSemEspaco(); } finally { aplicandoRemoto = false; }
  }
  const env = E.enviando[t.nome] || {};
  marcas.forEach(([id, h]) => { if (h === null) delete snap[id]; else snap[id] = h; delete env[id]; });
  delete E.aplicando;
  if (marcas.length) gravarProgresso(E);
  return mudou;
}

// O ganho de um atendimento sincroniza e pode ter sido editado num aparelho que não sincroniza os atendimentos: o atendimento acompanha.
// Só muda o que a nuvem mudou. Vai antes do ganho: se o app fechar entre os dois, a página é aplicada de novo e dá no mesmo.
function acertarAtendimentos(ganhos) {
  if (!ganhos.length) return;
  atualizarDeOutrasAbas("atendimentos");
  let mudou = false;
  ganhos.forEach(([antes, depois]) => {
    const a = extras.atendimentos.find((x) => x.id === depois.origem.id);
    if (!a) return;
    const texto = JSON.stringify(a);
    if (depois.valor !== antes.valor && !a.brinde) { a.valor = depois.valor; a.desconto = arred(Math.max(0, a.precoTabela - a.valor)); }
    if (depois.data !== antes.data) a.data = depois.data;
    if (depois.descricao !== antes.descricao && antes.descricao === a.nome) a.nome = depois.descricao;
    if (JSON.stringify(a) !== texto) mudou = true;
  });
  if (mudou && !salvarExtras("atendimentos", true)) throw erroSemEspaco();
}

// O banco refaz o valor do abastecimento com o preço do litro arredondado e volta com centavos de diferença: vale o que foi pago, que está no
// lançamento ligado a ele. Só acerta diferença de arredondamento, e o valor não faz parte do que é enviado. Devolve true se mudou algo.
function acertarAbastecimentos() {
  const pagos = new Map(movimentacoes.filter((m) => m.origem && m.origem.tipo === "combustivel").map((m) => [m.origem.id, m.valor])), novos = new Map();
  extras.combustivel.forEach((c) => {
    const pago = pagos.get(c.id), medida = medidaCombustivel(c), dif = pago === undefined ? 0 : Math.abs(pago - c.custo);
    if (medida && dif >= 0.005 && dif <= medida.litros * 0.005 + pago * 0.005 / c.consumo + 0.02) novos.set(c.id, pago);
  });
  if (!novos.size) return false;
  extras.combustivel.forEach((c) => { if (novos.has(c.id)) c.custo = novos.get(c.id); });
  aplicandoRemoto = true;
  try { if (!salvarExtras("combustivel", true)) throw erroSemEspaco(); } finally { aplicandoRemoto = false; }
  return true;
}

// O mesmo dos atendimentos para vendas e compras de produto e pagamentos de comissão (negocio.js): valor e data acompanham o lançamento
function acertarNegocio(ganhos) {
  [["produto", "movimentosProduto"], ["comissao", "pagamentosComissao"]].forEach(([tipo, nome]) => {
    const l = ganhos.filter(([antes, depois]) => depois.origem.tipo === tipo && (depois.valor !== antes.valor || depois.data !== antes.data));
    if (!l.length) return;
    atualizarDeOutrasAbas(nome);
    let mudou = false;
    l.forEach(([, depois]) => { const x = extras[nome].find((i) => i.id === depois.origem.id); if (x) { x.valor = depois.valor; x.data = depois.data; mudou = true; } });
    if (mudou && !salvarExtras(nome, true)) throw erroSemEspaco();
  });
}

// Paginação por (updated_at, id): ordem total e determinística. Com mais de LIMITE_PAGINA registros no mesmo
// updated_at a próxima página começa DEPOIS do último (updated_at, id) recebido, sem repetir nem pular nada.
// O cursor gravado (ultimoPull) só avança quando a tabela inteira foi lida e aplicada; falha = nada avança.
// As páginas já aplicadas não são baixadas de novo: a tentativa seguinte continua da última (ver paginasAplicadas).
async function receberTabela(t, E) {
  const ultimo = E.ultimoPull[t.nome] || "1970-01-01T00:00:00.000Z";
  // Recua alguns segundos: transações que terminaram depois não ficam para trás. Reaplicar é seguro (idempotente).
  const inicio = new Date(Math.max(0, tsParaMs(ultimo) - JANELA_SEGURANCA_MS)).toISOString();
  const cursores = E.ultimoPull, parciais = paginasAplicadas.get(cursores) || {};
  paginasAplicadas.set(cursores, parciais);
  let { ultima, mudou, maior } = parciais[t.nome] || { ultima: null, mudou: false, maior: ultimo };
  for (;;) {
    checar();
    const filtro = ultima
      ? "&or=" + encodeURIComponent("(updated_at.gt." + ultima.updated_at + ",and(updated_at.eq." + ultima.updated_at + ",id.gt." + aspasFiltro(ultima.id) + "))")
      : "&updated_at=gte." + encodeURIComponent(inicio);
    const linhas = await restFetch(rota(t, "select=*&order=updated_at.asc,id.asc&limit=" + LIMITE_PAGINA + filtro));
    if (!Array.isArray(linhas)) throw new Error("resposta inesperada do servidor ao receber " + t.nome);
    if (!linhas.length) break;
    if (linhas.some((r) => !r || typeof r.id !== "string" || typeof r.updated_at !== "string")) throw new Error("página sem id/updated_at em " + t.nome + ": não é seguro avançar");
    checar();
    mudou = aplicarLinhas(t, linhas, E) || mudou;
    const fim = linhas[linhas.length - 1];
    if (ultima) { const c = compararTs(fim.updated_at, ultima.updated_at); if (c < 0 || (c === 0 && !(fim.id > ultima.id))) throw new Error("paginação não avançou em " + t.nome); }
    ultima = { updated_at: fim.updated_at, id: fim.id };
    if (compararTs(fim.updated_at, maior) > 0) maior = fim.updated_at;
    parciais[t.nome] = { ultima, mudou, maior };
    if (linhas.length < LIMITE_PAGINA) break;
  }
  delete parciais[t.nome];
  E.ultimoPull[t.nome] = maior;
  gravarProgresso(E);
  return mudou;
}

async function receberConfig(E) {
  const snap = E.snapshot.configuracoes;
  if (snap.sujo) { snap.sujo = false; return false; } // acabou de enviar: o local é a verdade
  if (snap.hash !== undefined && hashTexto(JSON.stringify(linhaConfigCompleta())) !== snap.hash) return false;   // metas/remuneração alteradas aqui durante o ciclo: não sobrescrever
  const buscar = () => restFetch("configuracoes?select=meta_semanal,meta_mensal" + (colunasRemuneracao ? ",ganho_fixo_turno,valor_por_entrega,preferencias" : "") + "&user_id=eq." + encodeURIComponent(E.usuario));
  let linhas;
  try { linhas = await buscar(); }
  catch (e) {
    if (!colunasRemuneracao || !erroColunaRemuneracao(e)) throw e;
    colunasRemuneracao = false;               // colunas ainda não existem: busca só as metas
    linhas = await buscar();
  }
  checar();
  if (!linhas.length) return false;
  if (snap.hash !== undefined && hashTexto(JSON.stringify(linhaConfigCompleta())) !== snap.hash) return false;   // (nada muda entre o await e aqui; mantido por segurança)
  const sem = Number(linhas[0].meta_semanal) > 0 ? Number(linhas[0].meta_semanal) : 0, men = Number(linhas[0].meta_mensal) > 0 ? Number(linhas[0].meta_mensal) : 0;
  const positivo = (v) => (Number(v) > 0 ? arred(Number(v)) : 0);
  const fixo = colunasRemuneracao ? positivo(linhas[0].ganho_fixo_turno) : remuneracao.fixo;
  const porEntrega = colunasRemuneracao ? positivo(linhas[0].valor_por_entrega) : remuneracao.porEntrega;
  let mudou = false;
  aplicandoRemoto = true;
  try {
    if (sem !== metaSemanal) { metaSemanal = sem; gravarPreferencia(CHAVE_META, sem ? String(sem) : null); $("campoMeta").value = sem || ""; mudou = true; }
    if (men !== metaMensal) { metaMensal = men; gravarPreferencia(CHAVE_META_MENSAL, men ? String(men) : null); $("campoMetaMensal").value = men || ""; mudou = true; }
    // perfil profissional da nuvem: vale o mais recente (atualizadoEm); aparelho sem perfil adota o da nuvem
    const prefs = colunasRemuneracao && linhas[0].preferencias && typeof linhas[0].preferencias === "object" && !Array.isArray(linhas[0].preferencias) ? linhas[0].preferencias : null;
    if (prefs) {
      preferenciasNuvem = { ...prefs }; delete preferenciasNuvem.perfil;
      const remoto = typeof normalizarPerfil === "function" ? normalizarPerfil(prefs.perfil) : null;
      if (remoto && (!perfilProfissional || Date.parse(remoto.atualizadoEm) > Date.parse(perfilProfissional.atualizadoEm))) {
        if (definirPerfil(remoto, { manterData: true })) mudou = true;
      }
    }
    if (fixo !== remuneracao.fixo || porEntrega !== remuneracao.porEntrega) {   // vale só para turnos futuros; turnos antigos não são tocados
      remuneracao = { fixo, porEntrega };
      gravarPreferencia(CHAVE_REMUNERACAO, remuneracaoAtiva() ? JSON.stringify(remuneracao) : null);
      $("ganhoFixoTurno").value = fixo || ""; $("valorEntregaTurno").value = porEntrega || "";
      mudou = true;
    }
  } finally { aplicandoRemoto = false; }
  snap.hash = hashTexto(JSON.stringify(linhaConfigCompleta()));
  gravarProgresso(E);
  return mudou;
}

// O veículo padrão vazio criado em cada aparelho novo some quando a nuvem já tem veículos de verdade
function removerVeiculoPadraoVazio() {
  if (extras.veiculos.length < 2) return false;
  const usado = (v) => extras.combustivel.some((c) => c.veiculoId === v.id) || extras.estimativas.some((c) => c.veiculoId === v.id) || extras.manutencoes.some((m) => m.veiculoId === v.id);
  const sobra = extras.veiculos.find((v) => v.apelido === "Minha moto" && !v.marca && !v.modelo && !v.placa && v.kmAtual === 0 && !usado(v));
  if (!sobra) return false;
  // turnos feitos com ele antes de entrar na conta ficam sem veículo: o banco recusa turno de um veículo que não existe lá
  const soltos = extras.turnos.filter((t) => t.veiculoId === sobra.id);
  soltos.forEach((t) => { t.veiculoId = null; });
  extras.veiculos = extras.veiculos.filter((v) => v.id !== sobra.id);
  aplicandoRemoto = true; try { if (soltos.length) salvarExtras("turnos"); salvarExtras("veiculos"); } finally { aplicandoRemoto = false; }
  if (soltos.length) refazer = true;                     // o próximo ciclo envia os turnos
  return true;
}

/* ---------- 6. Orquestração ---------- */
const CAUSAS_SYNC = { [ERRO_ESPACO]: "Sem espaço neste aparelho para salvar com segurança.", [ERRO_DEMORA]: "O aparelho demorou demais para salvar.",
  [ERRO_INDISPONIVEL]: "O armazenamento do app não está disponível.", [ERRO_VERSAO]: "Esta janela está desatualizada: atualize a página.", [ERRO_RESTAURANDO]: "Um backup está sendo restaurado." };
function traduzirErroSync(e) {
  if (e.semEspaco) return (CAUSAS_SYNC[mensagemDaFalha(e.causa)] || (e.causa ? "Não foi possível salvar neste aparelho com segurança." : CAUSAS_SYNC[ERRO_ESPACO]))
    + " A sincronização parou; nada foi apagado da nuvem.";
  if (e.rede) return "";
  if (e.semSessao) return usuarioAtual() ? "Não foi possível renovar a sessão agora. O app tenta de novo sozinho." : "Sessão indisponível. Entre novamente.";
  if (e.status === 401) return "O servidor não reconheceu a sessão. Entre novamente.";
  if (e.status === 403) return "O servidor negou o acesso (RLS). Confira se o SQL da etapa 3.1 foi executado inteiro.";
  if (e.status === 404) return "Tabela não encontrada no Supabase. Execute o SQL da etapa 3.1.";
  return "Erro do servidor: " + e.message;
}

/* Autorização do backup independente (backup-local.js). FALHA FECHADA: só o valor exato true libera; módulo ausente,
   exceção, undefined ou qualquer outro valor significam "bloqueado". Uma falha do backup nunca vira autorização. */
function backupAutoriza() {
  try { return typeof MovixBackup !== "undefined" && Boolean(MovixBackup) && typeof MovixBackup.syncAutorizada === "function" && MovixBackup.syncAutorizada() === true; }
  catch (erro) { return false; }
}

// Só vale repetir o que pode se resolver sozinho. semSessao com sessão ainda guardada = a renovação do token teve uma falha temporária.
const erroTemporario = (e) => Boolean(e.rede) || [408, 425, 429].includes(e.status) || e.status >= 500 || Boolean(e.semSessao && usuarioAtual());

// Usa o MESMO timer do agendar(): no máximo uma tentativa futura. Devolve false quando não agendou.
function agendarNovaTentativa() {
  if (!podeSincronizar() || !navigator.onLine || falhasSeguidas >= ESPERAS_RETRY_MS.length) return false;
  const espera = ESPERAS_RETRY_MS[falhasSeguidas++] * (0.8 + Math.random() * 0.4);
  clearTimeout(timerSync);
  timerSync = setTimeout(() => { timerSync = null; if (!document.hidden) sincronizar(); }, espera);   // em 2º plano, espera a retomada
  return true;
}

// Sincronização bloqueada pelo backup: consulta de novo (recuo progressivo) e retoma sozinha quando a autorização volta
function aguardarBackup() {
  if (timerBackup || !podeSincronizar()) return;
  const espera = Math.min(ESPERA_BACKUP_MAX_MS, ESPERA_BACKUP_MS * Math.pow(2, Math.min(tentativasBackup, 4)));
  timerBackup = setTimeout(() => {
    timerBackup = null; tentativasBackup++;
    if (!podeSincronizar()) return;
    if (backupAutoriza()) { tentativasBackup = 0; sincronizar(); } else aguardarBackup();
  }, espera);
}

function cancelarCiclo(motivo) {
  if (!cicloAtual || cicloAtual.cancelado) return;
  cicloAtual.cancelado = motivo;
  try { cicloAtual.ctrl.abort(); } catch (erro) { /* ignora */ }
}

// Revalida, nos pontos críticos do ciclo, que ele ainda pode continuar: mesma conta, mesmo estado, sync ativa e backup autorizado
function checar() {
  const c = cicloAtual;
  if (!c) return;
  if (c.cancelado) throw erroInterrompido(c.cancelado);
  if (estadoSync !== c.estado || !podeSincronizar() || usuarioAtual() !== c.usuario) { c.cancelado = "sessao_ou_estado"; throw erroInterrompido(c.cancelado); }
  if (!backupAutoriza()) { c.cancelado = "backup"; throw erroInterrompido("backup"); }
}

// Uma aba por vez. Se outra estiver sincronizando, esta não espera nem perde nada: as mudanças daqui já estão gravadas no
// aparelho (a outra aba as recebe pelo evento "storage") e, enquanto houver pendência, esta tenta de novo.
async function comTravaDeAbas(rodar) {
  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") { await rodar(); return true; }
  let entrou = false, livre = true;
  try { await navigator.locks.request(TRAVA_SYNC, { ifAvailable: true }, async (trava) => { livre = Boolean(trava); if (trava) { entrou = true; await rodar(); } }); }
  catch (erro) { if (entrou) throw erro; await rodar(); return true; }   // trava indisponível neste navegador
  return livre;
}

async function sincronizar() {
  if (!podeSincronizar()) return;
  if (!backupAutoriza()) { aguardarBackup(); renderizarSync(); return; }   // nunca contorna a proteção (eventos, timers, botão, auth)
  clearTimeout(timerBackup); timerBackup = null; tentativasBackup = 0;   // autorizada: a reconsulta pendente não é mais necessária
  clearTimeout(timerSync); timerSync = null;                              // este ciclo substitui qualquer tentativa agendada
  if (sincronizando) { refazer = true; return; }
  if (!navigator.onLine) { resultadoSync.offline = true; renderizarSync(); return; }
  sincronizando = true;
  let rodou = false;
  try { rodou = await comTravaDeAbas(executarCiclo); }
  finally {
    if (!rodou) {
      sincronizando = false; cicloAtual = null;
      const repetir = refazer; refazer = false;
      if (repetir || contarPendencias() > 0) agendar();
      renderizarSync();
    }
  }
}

async function executarCiclo() {
  const mudouEmOutraAba = atualizarTudoDeOutrasAbas();
  atualizarEstadoDeOutraAba();
  if (!podeSincronizar()) { sincronizando = false; refazer = false; renderizarSync(); return; }   // pausada ou trocada de conta em outra aba
  const E = estadoSync, ciclo = { estado: E, usuario: usuarioAtual(), ctrl: new AbortController(), cancelado: "" };
  cicloAtual = ciclo;
  let temporario = false;
  resultadoSync = { erro: "", offline: false, rejeitados: [], descartados: [], enviados: {}, recebidos: {} };
  renderizarSync();
  try {
    let mudou = mudouEmOutraAba;
    for (const t of tabelasEmUso()) { checar(); mudou = (await enviarTabela(t, E)) || mudou; }
    checar(); await enviarConfig(E);
    checar(); await enviarVeiculoAtivo(E);
    for (const t of tabelasEmUso()) mudou = (await receberTabela(t, E)) || mudou;
    checar(); mudou = (await receberConfig(E)) || mudou;
    checar(); if (removerVeiculoPadraoVazio()) mudou = true;
    if (acertarAbastecimentos()) mudou = true;
    await confirmarNoAparelho();
    E.ultimaSync = Date.now();
    if (mudou) { prepararVeiculos(); atualizarTela(); }
    acumularMigracao(E);
    checar(); await concluirMigracao(E);
    falhasSeguidas = 0;
  } catch (e) {
    temporario = !e.interrompido && erroTemporario(e);
    acumularMigracao(E);
    if (e.interrompido) { /* conta trocada, pausa ou backup revogado: não é erro; nada foi aplicado depois da interrupção */ }
    else if (e.rede) resultadoSync.offline = true;
    else { resultadoSync.erro = traduzirErroSync(e); await marcarMigracaoFalha(E, e); }
  } finally {
    sincronizando = false; cicloAtual = null;
    const vigente = estadoSync === E && !outraAbaMudouEstado();
    if (vigente) {
      if (resultadoSync.erro && resultadoSync.erro !== ultimoErroAvisado) toast("Sincronização com problema. Veja os detalhes na seção Conta.", true);
      ultimoErroAvisado = resultadoSync.erro;
      salvarEstadoSync();
    }
    renderizarSync();
    if (ciclo.cancelado === "backup") aguardarBackup();
    const reagendou = temporario && !ciclo.cancelado && vigente && agendarNovaTentativa();
    if (refazer) { refazer = false; if (!reagendou) agendar(); }
  }
}

function agendar() {
  if (aplicandoRemoto || !podeSincronizar()) return;
  if (!backupAutoriza()) { aguardarBackup(); return; }
  if (sincronizando) { refazer = true; return; }
  clearTimeout(timerSync);
  timerSync = setTimeout(sincronizar, ESPERA_MS);
}

/* ---------- 7. Ativação (com backup preventivo) ---------- */
function baixarJson(nome, objeto) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(objeto, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function criarBackupPreventivo(comArquivo = true) {
  const pacote = montarPacoteBackup();
  // Cópias COMPLEMENTARES (a proteção que vale é o snapshot independente no IndexedDB, criado antes): falha de espaço
  // ou de download não impede a ativação.
  let copiaInterna = false, arquivo = false;
  try { localStorage.setItem(BACKUP_PREVENTIVO_CHAVE, JSON.stringify({ criadoEm: new Date().toISOString(), usuario: usuarioAtual(), pacote })); copiaInterna = true; } catch (erro) { /* sem espaço */ }
  if (comArquivo) try { baixarJson("movix-backup-preventivo-" + dataParaTexto(new Date()) + ".json", pacote); arquivo = true; } catch (erro) { /* download bloqueado */ }
  return { pacote, copiaInterna, arquivo };
}

// Pede ao módulo de backup o snapshot independente "pre_ativacao_sync" e AGUARDA. Sem fallback permissivo:
// só segue se o snapshot foi concluído e a autorização de sincronização está de pé.
async function garantirBackupAtivacao() {
  try {
    if (typeof MovixBackup === "undefined" || !MovixBackup) return { ok: false, motivo: "modulo_ausente" };
    let r;
    if (typeof MovixBackup.garantirAtivacaoSync === "function") r = await MovixBackup.garantirAtivacaoSync("ativação da sincronização");
    else if (typeof MovixBackup.garantir === "function") r = await MovixBackup.garantir({ origem: "pre_ativacao_sync", motivo: "ativação da sincronização" });
    else return { ok: false, motivo: "api_indisponivel" };
    if (!r || r.ok !== true) return { ok: false, motivo: (r && r.motivo) || "falha" };
    return backupAutoriza() ? { ok: true } : { ok: false, motivo: "sync_nao_autorizada" };
  } catch (erro) { return { ok: false, motivo: "erro" }; }
}

// sozinha = ligada ao entrar na conta (seção 7.2): as mesmas proteções, sem a pergunta e sem baixar arquivo
async function ativarSincronizacao(sozinha = false) {
  const uid = usuarioAtual();
  if (!uid || ativando) return;
  if (outraAbaMudouEstado()) {
    carregarEstadoSync();
    if (podeSincronizar()) { renderizarSync(); sincronizar(); return; }   // acabou de ser ativada em outra aba
  }
  if (contaEmExclusao()) { toast("Esta conta tem exclusão agendada. Cancele a exclusão para sincronizar.", true); return; }
  if (typeof registrosSumidos === "function" && registrosSumidos().length) { if (sozinha) return; toast("Antes de ativar, responda o que fazer com os registros que sumiram.", true); abrirSumidos(); return; }
  ativando = true;
  try {
    const email = sessao.user.email, outraConta = Boolean(estadoSync) && estadoSync.usuario !== uid;
    const voltou = Boolean(estadoSync) && !outraConta && estadoSync.outraConta === true;
    const mensagem = "Ativar a sincronização?\n\n"
      + "• Antes de tudo, será criada uma cópia de segurança independente deste aparelho (e um arquivo, se o navegador permitir).\n"
      + "• Os dados deste aparelho serão ENVIADOS para a conta " + email + ".\n"
      + "• Os dados que já estiverem nessa conta serão TRAZIDOS para cá.\n"
      + (voltou ? "\n⚠️ Outra conta foi usada neste aparelho depois da sua. O que foi editado ou excluído nesse período não muda o que está na sua nuvem, mas o que foi criado aqui será enviado para a sua conta. Continue só se forem seus dados.\n" : "")
      + (outraConta ? "\n⚠️ Este aparelho estava sincronizado com OUTRA conta. Os dados que estão aqui serão enviados para ESTA conta (" + email + "). Continue só se forem seus dados.\n" : "")
      + "\nNada é apagado deste aparelho.";
    if (!sozinha && !confirm(mensagem)) return;

    const prot = await garantirBackupAtivacao();
    if (!prot.ok) { if (sozinha) return; toast("Não foi possível criar a cópia de segurança independente. A sincronização NÃO foi ativada e nada foi enviado.", true); renderizarSync(); return; }
    if (usuarioAtual() !== uid) { toast("A conta mudou durante a ativação. Nada foi enviado.", true); return; }
    const { pacote, copiaInterna, arquivo } = criarBackupPreventivo(!sozinha);
    if (sozinha) toast("Sincronização ligada: seus registros ficam guardados na sua conta. Para pausar, veja em Conta.");
    else toast(copiaInterna || arquivo ? "Backup de segurança salvo. Sincronizando..." : "Cópia de segurança independente criada. Sincronizando...");

    const local = Object.fromEntries(TABELAS.filter((t) => !t.negocio).map((t) => [t.nome, t.lista().length]));
    const migracao = { id: null, checksum: await calcularChecksum(JSON.stringify(pacote)), local, enviados: {}, recebidos: {}, rejeitados: [], descartados: [], jaFeita: false, rodadas: 0, iniciadaEm: new Date().toISOString() };
    if (usuarioAtual() !== uid) { toast("A conta mudou durante a ativação. Nada foi enviado.", true); return; }
    try {                                   // sem internet? o registro é criado na primeira sincronização completa
      const reg = await registrarMigracao("localstorage", migracao.checksum, { local }, uid);
      if (reg.jaFeita) { migracao.jaFeita = true; toast("Estes dados já tinham sido migrados para esta conta. Seguindo com a sincronização normal."); }
      else migracao.id = reg.id;
    } catch (e) { /* tenta de novo depois */ }
    if (usuarioAtual() !== uid) { toast("A conta mudou durante a ativação. Nada foi enviado.", true); return; }
    if (temHistoricoDaConta(uid)) { estadoSync.ativo = true; estadoSync.migracao = migracao; }   // continua de onde parou
    else {
      const anterior = estadoSync && estadoSync.usuario === uid ? estadoSync : {}, confirmadas = Array.isArray(anterior.exclusoes) ? anterior.exclusoes : [];
      limparMarcas();                       // começa do zero: nada excluído antes da ativação é excluído na nuvem...
      estadoSync = { v: ESTADO_V, ativo: true, usuario: uid, ...(typeof anterior.negocio === "boolean" ? { negocio: anterior.negocio } : {}),   // a escolha é da conta: outra conta escolhe de novo
        ultimoPull: {}, snapshot: {}, enviando: {}, ultimaSync: null, migracao };
      retomarExclusoes(confirmadas);        // ...a não ser o que a pessoa confirmou uma a uma (script.js, registros que sumiram)
      if (anterior.outraConta) retomarEdicoes(anterior.pendentes);
    }
    salvarEstadoSync();
    await sincronizar();
  } finally { ativando = false; }
}

/* Reativar a MESMA conta continua do histórico guardado (o que este aparelho já enviou e recebeu): sem ele, o que foi excluído durante a
   pausa, aqui ou em outro aparelho, voltaria. Conta trocada (mesmo que a primeira volte depois), backup restaurado ou histórico ausente: recomeça do zero, reunindo tudo. */
function temHistoricoDaConta(uid) {
  const E = estadoSync, objeto = (o) => Boolean(o) && typeof o === "object" && !Array.isArray(o);
  return Boolean(E) && !E.outraConta && E.usuario === uid && E.v === ESTADO_V && objeto(E.snapshot) && objeto(E.ultimoPull) && Object.keys(E.ultimoPull).length > 0;
}
// Exclusões escolhidas pela pessoa quando não havia histórico: { tabela, id, h }. A nuvem só exclui se o registro lá ainda for o mesmo (h)
function anotarExclusoesConfirmadas(itens) {
  if (!estadoSync || temHistoricoDaConta(estadoSync.usuario)) return;           // com histórico, as marcas de exclusão bastam
  const novas = itens.map(({ nome, item }) => { const t = TABELAS.find((x) => x.local === nome); return t && { tabela: t.nome, id: item.id, h: hashLinha(t, item) }; }).filter(Boolean);
  if (!novas.length) return;
  estadoSync.exclusoes = (Array.isArray(estadoSync.exclusoes) ? estadoSync.exclusoes : []).concat(novas);
  salvarEstadoSync();
}
function retomarExclusoes(lista) {
  lista.forEach((x) => {
    const t = x && TABELAS.find((y) => y.nome === x.tabela);
    if (!t || typeof x.id !== "string" || t.lista().some((i) => i.id === x.id)) return;       // criado de novo depois: vale o que está aqui
    try { marcarExclusao(t.local, x.id); } catch (erro) { return; }
    (estadoSync.snapshot[t.nome] = estadoSync.snapshot[t.nome] || {})[x.id] = x.h;
  });
}

/* Outra conta entrou neste aparelho: o que ela mudar aqui não pode ir para a nuvem da conta anterior. A sincronização da anterior para e
   só volta quando ela ativar de novo, reunindo tudo do zero: na dúvida vale a nuvem, e nada é excluído lá.
   "presenciou": a troca aconteceu agora, então o que está pendente ainda é da conta anterior e fica anotado para ela. */
function separarDeOutraConta(presenciou) {
  const uid = usuarioAtual();
  if (!uid) return;
  atualizarEstadoDeOutraAba();
  const E = estadoSync;
  if (!E || E.usuario === uid || E.outraConta) return;
  if (presenciou && temHistoricoDaConta(E.usuario)) {
    const exclusoes = [], edicoes = [];
    TABELAS.forEach((t) => {
      const snap = E.snapshot[t.nome] || {}, ids = new Set();
      t.lista().forEach((i) => { ids.add(i.id); const h = hashLinha(t, i); if (snap[i.id] !== undefined && snap[i.id] !== h) edicoes.push({ tabela: t.nome, id: i.id, h, base: snap[i.id] }); });
      Object.keys(snap).forEach((id) => { const m = ids.has(id) ? null : marcaExclusao(t.local, id); if (m && !m.nuvem) exclusoes.push({ tabela: t.nome, id, h: snap[id] }); });
    });
    E.exclusoes = (Array.isArray(E.exclusoes) ? E.exclusoes : []).concat(exclusoes);
    E.pendentes = { edicoes, config: { h: hashTexto(JSON.stringify(linhaConfigCompleta())), base: (E.snapshot.configuracoes || {}).hash } };
  }
  E.outraConta = true; E.ativo = false;
  salvarEstadoSync();
}
// A conta anterior voltou: suas edições pendentes continuam valendo se ninguém mexeu nelas; metas mudadas nesse meio-tempo cedem à nuvem
function retomarEdicoes(p) {
  const snap = estadoSync.snapshot, env = estadoSync.enviando, agora = hashTexto(JSON.stringify(linhaConfigCompleta()));
  TABELAS.forEach((t) => {
    const minhas = new Map(((p && p.edicoes) || []).filter((x) => x.tabela === t.nome).map((x) => [x.id, x]));
    t.lista().forEach((i) => {
      const h = hashLinha(t, i), x = minhas.get(i.id);
      if (x && x.h === h) (snap[t.nome] = snap[t.nome] || {})[i.id] = x.base;
      else (env[t.nome] = env[t.nome] || {})[i.id] = { h };        // "envio incerto": se já existe na nuvem, vale o que está lá; se não, é enviado
    });
  });
  const c = p && p.config;
  if (!c || c.h !== agora) snap.configuracoes = { hash: agora };
  else if (c.base !== undefined) snap.configuracoes = { hash: c.base };
}

/* ---------- 7.2 Ligar sozinha ao entrar na conta ---------- */
// Só na PRIMEIRA vez da conta neste aparelho (sem estado gravado). Quem pausou, restaurou um backup ou dividiu o aparelho com outra
// conta continua decidindo no botão. AUTO_CHAVE guarda a conta que entrou, ou "nao" se a pessoa recusou.
const AUTO_CHAVE = "movix:sync-auto";
const autoGravado = () => { try { return localStorage.getItem(AUTO_CHAVE); } catch (erro) { return "nao"; } };
const gravarAuto = (v) => { try { localStorage.setItem(AUTO_CHAVE, v); return true; } catch (erro) { return false; } };
function anotarEntrada(uid) { if (uid && !estadoSync && autoGravado() === null) gravarAuto(uid); }
async function ligarSozinha() {
  const uid = usuarioAtual();
  if (estadoSync || !uid || ativando || !navigator.onLine || !lerConfiguracao().ok || !backupAutoriza() || contaEmExclusao() || typeof registrosSumidos !== "function") return;
  if (outraAbaMudouEstado()) carregarEstadoSync();     // só relê quando esta aba não tem estado: nunca troca o de um ciclo em andamento
  if (estadoSync) { renderizarSync(); return; }
  if (autoGravado() === null) {                       // já estava na conta antes desta versão, sem sincronizar: pergunta uma vez só
    const sim = confirm("Guardar seus registros na sua conta?\n\n"
      + "• Movimentações, contas que se repetem, veículos, turnos, Cofrinho, metas e perfil deste aparelho vão para a conta " + sessao.user.email + " e aparecem nos seus outros aparelhos.\n"
      + "• Depois disso a sincronização é automática. Você pode pausar em Conta.\n• Clientes e serviços só vão se você ligar essa opção em Conta.\n\nNada é apagado deste aparelho.");
    if (!gravarAuto(sim ? uid : "nao")) return;
  }
  if (autoGravado() === uid) await ativarSincronizacao(true);
}

/* ---------- 7.1 Clientes, serviços e as outras listas do trabalho ---------- */
// Mesmas proteções da ativação: cópia de segurança antes; na primeira vez, o que já está na nuvem vale mais que a cópia daqui
// (os dois aparelhos podem ter vindo do mesmo backup) e nada excluído antes de ligar é excluído lá.
let ligandoNegocio = false;
// A escolha muda o formato dos lançamentos ligados a um atendimento, venda ou comissão. Os que não tinham mudança por enviar continuam
// assim: sem isto, uma cópia antiga daqui passaria por cima do que outro aparelho editou.
function trocarNegocio(E, ligar) {
  const t = TABELAS.find((x) => x.nome === "movimentacoes"), snap = (E.snapshot.movimentacoes = E.snapshot.movimentacoes || {}), env = (E.enviando.movimentacoes = E.enviando.movimentacoes || {});
  const limpos = t.lista().filter((m) => m.origem && ORIGENS_NEGOCIO.includes(m.origem.tipo) && snap[m.id] === hashLinha(t, m));
  E.negocio = ligar;
  limpos.forEach((m) => { const h = hashLinha(t, m); if (ligar) env[m.id] = { h }; else { snap[m.id] = h; delete env[m.id]; } });
}
async function ligarNegocio() {
  const uid = usuarioAtual();
  if (ligandoNegocio || !podeSincronizar() || negocioLigado()) return;
  if (!confirm("Sincronizar clientes, serviços e as listas do trabalho?\n\n"
    + "• Vão para a sua conta: clientes (nome, telefone e observação), serviços, agenda, atendimentos, fidelidade, fontes e pagamentos recebidos, produtos, profissionais e comissões.\n"
    + "• Eles aparecem nos seus outros aparelhos em que você também ligar esta opção.\n"
    + "• Cada conta só vê os próprios dados. Você continua responsável pelos dados dos seus clientes e profissionais.\n"
    + "• Se você cadastrou o mesmo cliente ou serviço em dois aparelhos, ele aparece duas vezes: exclua um.\n\nNada é apagado deste aparelho.")) return;
  ligandoNegocio = true;
  try {
    if (!navigator.onLine) return toast("Sem internet. Conecte-se e tente de novo.", true);
    const prot = await garantirBackupAtivacao();
    if (!prot.ok) return toast("Não foi possível criar a cópia de segurança deste aparelho. Nada foi enviado.", true);
    let nuvem;
    try { nuvem = await restFetch(rota(FIDELIDADE, "select=dados,deleted_at&limit=1"), { usuario: uid, foraDoCiclo: true }); }
    catch (e) { return toast(e.status === 404 ? "Esta opção ainda não está disponível no servidor. Nada foi enviado." : "Não foi possível falar com o servidor agora. Nada foi enviado. Tente de novo.", true); }
    if (usuarioAtual() !== uid || !podeSincronizar()) return toast("A conta mudou. Nada foi enviado.", true);
    cancelarCiclo("listas_mudaram");
    atualizarTudoDeOutrasAbas(); atualizarEstadoDeOutraAba();
    const E = estadoSync, primeira = LISTAS_NEGOCIO.every((n) => !E.ultimoPull[n]);
    trocarNegocio(E, true);
    if (primeira) {
      LISTAS_NEGOCIO.forEach((n) => { try { listarMarcas(n).forEach(esquecerMarca); } catch (erro) { /* ignora */ } });
      juntarFidelidade(nuvem && nuvem[0] && !nuvem[0].deleted_at ? nuvem[0].dados : null);
      TABELAS.filter((t) => t.negocio && t !== FIDELIDADE).forEach((t) => { const env = (E.enviando[t.nome] = {}); E.snapshot[t.nome] = {}; t.lista().forEach((i) => { env[i.id] = { h: hashLinha(t, i) }; }); });
    }
    E.ultimoPull = { ...E.ultimoPull }; delete E.ultimoPull.movimentacoes;      // relê os lançamentos para trazer a ligação de cada um
    if (!salvarEstadoSync()) { trocarNegocio(E, false); return toast("Sem espaço neste aparelho para ligar. Nada foi enviado.", true); }
    renderizarSync();
    await sincronizar();
    if (!sincronizando && !resultadoSync.erro && !resultadoSync.offline) toast("Clientes e serviços sincronizados com a sua conta.");
  } finally { ligandoNegocio = false; renderizarSync(); }
}
// A regra principal da nuvem vale; os programas adicionais dos dois lados ficam
function juntarFidelidade(daNuvem) {
  const la = normalizarPrograma(daNuvem), aqui = programaNoAparelho();
  if (!la || !aqui) return;
  const tem = new Set(extrasDoPrograma(la).map((p) => p.id));
  salvarPrograma(comExtras(la, [...extrasDoPrograma(la), ...extrasDoPrograma(aqui).filter((p) => !tem.has(p.id))]));
}
function desligarNegocio() {
  if (!estadoSync) return;
  if (negocioLigado() && !confirm("Parar de sincronizar clientes, serviços e as listas do trabalho neste aparelho?\n\n• O que está neste aparelho continua aqui.\n• O que já foi enviado continua na sua conta. Para apagar de lá, exclua os registros antes de parar.")) return;
  if (!sincronizando) atualizarEstadoDeOutraAba();
  if (!estadoSync) return;
  if (negocioLigado()) { cancelarCiclo("listas_mudaram"); trocarNegocio(estadoSync, false); }
  estadoSync.negocio = false;
  salvarEstadoSync();
  renderizarSync();
}
function renderizarSyncNegocio(ativo) {
  const b = $("blocoSyncNegocio"), ligado = negocioLigado();
  if (b) {
    b.hidden = !ativo;
    $("textoSyncNegocio").textContent = ligado ? "Clientes, serviços, agenda, atendimentos, fidelidade, recebimentos, produtos e comissões também são sincronizados."
      : "Clientes, serviços, agenda, atendimentos, fidelidade, recebimentos, produtos e comissões estão só neste aparelho. Você pode guardá-los também na sua conta para usar em outro aparelho.";
    $("btnNegocioLigar").hidden = ligado; $("btnNegocioDepois").hidden = ligado || (estadoSync && estadoSync.negocio === false); $("btnNegocioParar").hidden = !ligado;
    $("btnNegocioLigar").disabled = ligandoNegocio;
  }
  document.querySelectorAll("[data-onde-negocio]").forEach((x) => { x.textContent = ativo && ligado ? "Sincronizados com a sua conta." : "Ficam neste aparelho e no seu backup."
    + (usuarioAtual() ? " Para usar em outro aparelho, ligue a sincronização deles em Conta." : ""); });
}

function pausarSincronizacao() {
  if (!sincronizando) atualizarEstadoDeOutraAba();   // não grava por cima do progresso de outra aba
  if (!estadoSync) return;
  estadoSync.ativo = false;
  cancelarCiclo("pausada");
  clearTimeout(timerSync); timerSync = null; clearTimeout(timerBackup); timerBackup = null;
  salvarEstadoSync();
  toast("Sincronização pausada neste aparelho.");
  renderizarSync();
}

/* ---------- 8. Tela ---------- */
function contarPendencias() {
  if (!estadoSync) return 0;
  let n = 0;
  tabelasEmUso().forEach((t) => {
    const snap = estadoSync.snapshot[t.nome] || {}, ids = new Set();
    t.lista().forEach((i) => { ids.add(i.id); if (snap[i.id] !== hashLinha(t, i)) n++; });
    Object.keys(snap).forEach((id) => { if (!ids.has(id)) n++; });
    const env = (estadoSync.enviando || {})[t.nome] || {};       // enviado sem resposta e excluído em seguida
    Object.keys(env).forEach((id) => { if (!ids.has(id) && snap[id] === undefined) n++; });
  });
  return n;
}

function renderizarSync() {
  const status = $("statusSync");
  if (!status) return;
  const logado = Boolean(usuarioAtual()), ativo = podeSincronizar(), emExclusao = logado && contaEmExclusao();
  renderizarSyncNegocio(ativo);
  const outraConta = estadoSync && estadoSync.usuario !== usuarioAtual();
  status.innerHTML = "";
  $("btnSyncAtivar").hidden = !logado || ativo || emExclusao;
  $("botoesSync").hidden = !ativo;
  const temPreventivo = Boolean(lerJson(BACKUP_PREVENTIVO_CHAVE));
  $("btnDuplicatas").hidden = !ativo;
  $("btnRestaurarPreventivo").hidden = !temPreventivo;
  $("botoesMigracao").hidden = !logado || !(ativo || temPreventivo);
  if (!logado) { $("relatorioMigracao").hidden = $("tituloRelatorio").hidden = $("blocoDuplicatas").hidden = true; return; }
  renderizarRelatorioMigracao();
  if (emExclusao) {
    status.append(linhaInfo("Sincronização", "Parada: exclusão da conta agendada", "d"));
    status.append(el("p", "dica", "Os dados deste aparelho continuam aqui. Se você cancelar a exclusão, a sincronização volta sozinha."));
    $("erroSync").textContent = "";
    return;
  }

  let estado = "Desativada neste aparelho";
  if (ativo) estado = !backupAutoriza() ? "Aguardando a cópia de segurança do aparelho" : sincronizando ? "Sincronizando..." : resultadoSync.offline ? "Sem internet (sincroniza ao voltar)" : "Ativa";
  else if (estadoSync && estadoSync.usuario === usuarioAtual()) estado = "Pausada";
  status.append(linhaInfo("Sincronização", estado, ativo && !resultadoSync.erro && backupAutoriza() ? "g" : ""));
  if (ativo) {
    status.append(linhaInfo("Última sincronização", estadoSync.ultimaSync ? new Date(estadoSync.ultimaSync).toLocaleString("pt-BR") : "ainda não"));
    const p = contarPendencias();
    status.append(linhaInfo("Alterações pendentes", String(p), p > 0 ? "d" : "g"));
  }
  if (!ativo) status.append(el("p", "dica", "⚠️ Seus dados ainda NÃO estão na nuvem. Para guardá-los na sua conta, toque em \"Ativar sincronização\"."));
  if (!ativo && estadoSync && !outraConta && estadoSync.outraConta) status.append(el("p", "dica", "Outra conta foi usada neste aparelho, por isso a sincronização da sua foi pausada. Confira se os dados daqui são seus antes de ativar."));
  if (outraConta) status.append(el("p", "dica", "Este aparelho estava sincronizado com outra conta. Ao ativar, os dados que estão aqui serão enviados para esta conta."));
  const rej = resultadoSync.rejeitados, desc = resultadoSync.descartados || [];
  $("erroSync").textContent = resultadoSync.erro || (rej.length ? rej.length + " registro(s) não aceito(s) ou não confirmado(s) pelo servidor (ficam salvos aqui). Primeiro motivo: " + rej[0].motivo
    : desc.length ? desc.length + " registro(s) da nuvem em formato inválido foram ignorados." : "");
}

/* ---------- 10. Migração (Fase 3.5) ---------- */
// Cada migração é registrada na tabela "migracoes" (checksum único por conta),
// gera um relatório e pode ser desfeita localmente com o backup preventivo.
const RELATORIO_CHAVE = "movix:relatorio-migracao";
const BACKUP_ANTES_RESTAURAR_CHAVE = "movix:backup-antes-restauracao";
const NOMES_TABELAS = { veiculos: "Veículos", abastecimentos: "Abastecimentos", manutencoes: "Manutenções", movimentacoes: "Movimentações", turnos: "Turnos", objetivos: "Objetivos", contas: "Contas que se repetem", servicos: "Serviços", clientes: "Clientes", atendimentos: "Atendimentos",
  fontes: "Fontes de recebimento", turnoFontes: "Fonte de cada turno", pagamentosFonte: "Pagamentos das fontes", produtos: "Produtos e materiais", movimentosProduto: "Vendas e compras de produtos",
  profissionais: "Profissionais", pagamentosComissao: "Pagamentos de comissão", agenda: "Horários marcados", fidelidade: "Programa de fidelidade" };

const lerJson = (chave) => { try { return JSON.parse(localStorage.getItem(chave)); } catch (erro) { return null; } };
const contar = (tipo, nome, n) => { resultadoSync[tipo][nome] = (resultadoSync[tipo][nome] || 0) + n; };

// "Impressão digital" do conteúdo (SHA-256); se o navegador não oferecer, usa uma alternativa simples
async function calcularChecksum(texto) {
  try {
    if (window.crypto && crypto.subtle) {
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
      return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch (erro) { /* usa a alternativa */ }
  return ("alt" + hashTexto(texto) + hashTexto([...texto].reverse().join("")) + texto.length).padEnd(16, "0");
}

// Já existe uma migração com esse conteúdo? Concluída -> avisa; pendente/parcial -> reaproveita; nova -> cria.
async function registrarMigracao(fonte, checksum, resumo, usuario) {
  const achadas = await restFetch("migracoes?select=id,status,created_at&checksum=eq." + encodeURIComponent(checksum), { usuario });
  if (achadas.length && achadas[0].status === "concluida") return { jaFeita: true, quando: achadas[0].created_at };
  if (achadas.length) {
    await restFetch("migracoes?id=eq." + encodeURIComponent(achadas[0].id), { metodo: "PATCH", prefer: "return=minimal", usuario, corpo: { status: "iniciada", erro: null, resumo } });
    return { id: achadas[0].id };
  }
  const criada = await restFetch("migracoes", { metodo: "POST", prefer: "return=representation", usuario, corpo: { fonte, checksum, status: "iniciada", resumo } });
  return { id: criada[0].id };
}

const finalizarMigracao = (id, status, resumo, erro, usuario, foraDoCiclo = false) => restFetch("migracoes?id=eq." + encodeURIComponent(id), {
  metodo: "PATCH", prefer: "return=minimal", usuario, foraDoCiclo,
  corpo: { status, resumo, erro: erro || null, concluida_em: status === "concluida" ? new Date().toISOString() : null }
});

// Soma as contagens de cada rodada de sincronização enquanto a migração não termina.
// As rejeições NÃO se perdem entre rodadas: ficam em m.rejeitados até serem resolvidas (aceitas depois ou removidas daqui).
function acumularMigracao(E) {
  const m = E && E.migracao;
  if (!m) return;
  ["enviados", "recebidos"].forEach((tipo) => Object.keys(resultadoSync[tipo]).forEach((n) => { m[tipo][n] = (m[tipo][n] || 0) + resultadoSync[tipo][n]; resultadoSync[tipo][n] = 0; }));
  resultadoSync.rejeitados.forEach((r) => {
    const i = m.rejeitados.findIndex((x) => x.id === r.id && x.tabela === r.tabela);
    const reg = { tabela: r.tabela, id: r.id, motivo: r.motivo, tipo: r.tipo || "envio" };
    if (i < 0) m.rejeitados.push(reg); else m.rejeitados[i] = reg;
  });
  m.descartados = m.descartados || [];
  (resultadoSync.descartados || []).forEach((r) => { if (m.descartados.length < 50 && !m.descartados.some((x) => x.id === r.id && x.tabela === r.tabela)) m.descartados.push(r); });
}

// A rejeição continua valendo? (envio: o registro ainda existe aqui e a nuvem ainda não o aceitou; exclusão: ainda pendente)
function rejeicaoPersiste(E, r) {
  const t = TABELAS.find((x) => x.nome === r.tabela);
  if (!t) return false;
  const snap = E.snapshot[r.tabela] || {}, local = t.lista().find((i) => i.id === r.id);
  if (r.tipo === "exclusao") return !local && snap[r.id] !== undefined;
  return Boolean(local) && snap[r.id] !== hashLinha(t, local);
}

// Relatório da migração (guardado só neste aparelho). situacao: concluida | parcial | falhou | pendente | ja_realizada
function montarRelatorioMigracao(E, situacao, erro) {
  const m = E.migracao, rej = m.rejeitados.filter((r) => rejeicaoPersiste(E, r)), motivos = {};
  rej.forEach((r) => { motivos[r.motivo] = (motivos[r.motivo] || 0) + 1; });
  const tabelas = Object.keys(NOMES_TABELAS).filter((n) => (m.enviados[n] || 0) + (m.recebidos[n] || 0) + rej.filter((r) => r.tabela === n).length > 0);
  return { quando: new Date().toISOString(), situacao, rodadas: m.rodadas || 0, iniciadaEm: m.iniciadaEm || null, enviados: m.enviados, recebidos: m.recebidos,
    rejeitados: rej.slice(0, 50), totalRejeitados: rej.length, resolvidos: m.rejeitados.length - rej.length, motivos, tabelas, descartados: (m.descartados || []).slice(0, 50),
    duplicatas: detectarDuplicatas().length, jaMigrado: Boolean(m.jaFeita), erro: erro || null };
}

// Fecha a migração depois de uma sincronização completa. Com registros recusados ela fica PARCIAL (não "concluída")
// e continua sendo acompanhada: se os registros forem aceitos depois, vira concluída.
async function concluirMigracao(E) {
  const m = E && E.migracao;
  if (!m) return;
  m.rodadas = (m.rodadas || 0) + 1;
  if (!m.id && !m.jaFeita) {              // o registro não pôde ser criado na ativação (estava sem internet)
    const r = await registrarMigracao("localstorage", m.checksum, { local: m.local }, E.usuario);
    if (r.jaFeita) m.jaFeita = true; else m.id = r.id;
  }
  const rel = montarRelatorioMigracao(E, "concluida");
  rel.situacao = m.jaFeita ? "ja_realizada" : rel.totalRejeitados > 0 ? "parcial" : "concluida";
  try { localStorage.setItem(RELATORIO_CHAVE, JSON.stringify(rel)); } catch (erro) { /* ignora */ }
  if (m.id && m.situacaoRemota !== rel.situacao) {
    const resumo = { situacao: rel.situacao, enviados: rel.enviados, recebidos: rel.recebidos, rejeitados: rel.totalRejeitados, duplicatas: rel.duplicatas, motivos: rel.motivos };
    // O banco só conhece iniciada/concluida/falhou: a migração parcial fica "iniciada" (continua pendente) e a situação real vai em resumo.situacao
    await finalizarMigracao(m.id, rel.situacao === "concluida" ? "concluida" : "iniciada", resumo, rel.situacao === "parcial" ? rel.totalRejeitados + " registro(s) recusado(s)" : null, E.usuario);
    m.situacaoRemota = rel.situacao;
  }
  if (rel.situacao !== "parcial") E.migracao = null;   // parcial: segue acompanhando as rejeições
  gravarProgresso(E);
}

async function marcarMigracaoFalha(E, e) {
  const m = E && E.migracao;
  if (!m) return;
  try { localStorage.setItem(RELATORIO_CHAVE, JSON.stringify(montarRelatorioMigracao(E, "falhou", e.message))); } catch (erro) { /* ignora */ }
  if (m.id) {
    try {
      await finalizarMigracao(m.id, "falhou", { situacao: "falhou", enviados: m.enviados, recebidos: m.recebidos }, e.message, E.usuario, true);
      m.situacaoRemota = "falhou";
    } catch (erro) { /* mantém a atualização remota pendente para uma nova tentativa */ }
  }
}

/* --- Possíveis duplicatas (nunca remove sozinho) --- */
function detectarDuplicatas() {
  const grupos = [], norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");
  const agrupar = (tabela, lista, chave, titulo) => {
    const mapa = new Map();
    lista.forEach((i) => { const k = chave(i); mapa.set(k, [...(mapa.get(k) || []), i]); });
    mapa.forEach((itens) => { if (itens.length > 1) grupos.push({ tabela, itens, titulo: titulo(itens[0]) }); });
  };
  // Movimentações ligadas a abastecimento/manutenção ficam de fora (têm vínculo)
  agrupar("movimentacoes", movimentacoes.filter((m) => !m.origem), (m) => [m.tipo, m.data, m.valor, norm(m.categoria), norm(m.descricao)].join("|"),
    (m) => m.descricao + " • " + m.categoria + " • " + formatarMoeda(m.valor) + " • " + formatarData(m.data));
  agrupar("turnos", extras.turnos, (t) => [t.data, t.inicio, t.fim, t.ganhos, t.entregas].join("|"),
    (t) => "Turno " + formatarData(t.data) + " • " + t.inicio + " às " + t.fim + " • " + formatarMoeda(t.ganhos));
  return grupos;
}

async function removerCopias(grupo) {
  const n = grupo.itens.length - 1;
  if (!confirm("Remover " + n + " cópia(s) e manter 1?\n\nSe forem lançamentos legítimos repetidos, cancele.")) return;
  if (!(await protegerAntes("pre_remocao_copias", "remoção de cópias duplicadas"))) return;
  // fica a que tem ligação: o turno com ganho lançado ou o lançamento de uma conta que se repete
  const ligada = (i) => (grupo.tabela === "turnos" ? Boolean(movimentacaoDaOrigem("turno", i.id)) : extras.contas.some((c) => Object.values(c.feitos).includes(i.id)));
  const fica = grupo.itens.find(ligada) || grupo.itens[0], remover = new Set(grupo.itens.filter((i) => i !== fica).map((i) => i.id));
  const erro = await gravarOuDesfazer(() => {
    if (grupo.tabela === "movimentacoes") { movimentacoes = movimentacoes.filter((m) => !remover.has(m.id)); salvarDados(); }
    else remover.forEach((id) => removerExtraDasListas("turnos", id));      // o ganho lançado pela cópia sai junto, senão contaria em dobro
  });
  if (erro) return toast(erro, true);
  atualizarTela();
  mostrarDuplicatas();
  toast("Cópias removidas.");
}

function mostrarDuplicatas() {
  const box = $("blocoDuplicatas"), grupos = detectarDuplicatas();
  box.hidden = false;
  box.innerHTML = "";
  if (!grupos.length) { box.append(el("p", "dica", "Nenhuma possível duplicata encontrada. 👍")); return; }
  box.append(el("p", "dica", "Itens com exatamente os mesmos dados. Podem ser repetições legítimas (ex.: duas corridas iguais no mesmo dia), então confira antes de remover."));
  const ul = el("ul", "historico");
  grupos.forEach((g) => {
    const li = criarItem("breve", g.titulo, g.itens.length + " registros idênticos", "");
    const b = el("button", "btn-excluir", "Remover " + (g.itens.length - 1) + (g.itens.length > 2 ? " cópias" : " cópia"));
    b.type = "button";
    b.addEventListener("click", () => removerCopias(g));
    li.append(b);
    ul.append(li);
  });
  box.append(ul);
}

/* --- Restaurar o backup preventivo (somente neste aparelho) --- */
async function restaurarBackupPreventivo() {
  const b = lerJson(BACKUP_PREVENTIVO_CHAVE);
  if (!b || !b.pacote) { toast("Nenhum backup preventivo encontrado.", true); return; }
  const quando = new Date(b.criadoEm).toLocaleString("pt-BR");
  if (!confirm("Restaurar o backup preventivo de " + quando + "?\n\n• Os dados DESTE aparelho voltam ao estado daquele momento.\n• O estado atual é salvo antes (arquivo + cópia interna).\n• A sincronização será pausada; ao reativar, os dados são reunidos de novo com a nuvem.\n\nA nuvem não é alterada.")) return;
  if (!(await protegerAntes("pre_restauracao_preventiva", "restauração do backup preventivo"))) return;
  try {
    const atual = montarPacoteBackup();
    localStorage.setItem(BACKUP_ANTES_RESTAURAR_CHAVE, JSON.stringify({ criadoEm: new Date().toISOString(), pacote: atual }));
    baixarJson("movix-backup-antes-da-restauracao-" + dataParaTexto(new Date()) + ".json", atual);
  } catch (e) { toast("Não foi possível salvar o estado atual. Nada foi alterado.", true); return; }

  if (estadoSync) { estadoSync.ativo = false; cancelarCiclo("restauracao"); estadoSync.snapshot = {}; estadoSync.ultimoPull = {}; estadoSync.enviando = {}; estadoSync.migracao = null; salvarEstadoSync(); }
  const p = b.pacote;
  // Hodômetro: o km nunca diminui e veículos que só existem aqui são mantidos (capturado ANTES de substituir os dados)
  const atualKm = { veiculos: extras.veiculos.slice(), combustivel: extras.combustivel.slice(), manutencoes: extras.manutencoes.slice() };
  const erro = await gravarOuDesfazer(() => {
  movimentacoes = (Array.isArray(p.movimentacoes) ? p.movimentacoes : []).filter(registroValido);
  salvarDados();
  Object.keys(extras).forEach((nome) => {
    if (nome !== "veiculos" && !Array.isArray(p[nome])) return;      // lista que ainda não existia quando o backup foi feito: fica como está
    const lista = nome === "veiculos" ? mesclarVeiculosRestaurados(p, atualKm) : p[nome];
    extras[nome] = lista.filter((i) => itemExtraValido(nome, i)); salvarExtras(nome);
  });
  });
  if (erro) { atualizarTela(); renderizarSync(); return toast(erro + " A sincronização ficou pausada.", true); }
  metaSemanal = Number(p.metaSemanal) > 0 ? Number(p.metaSemanal) : 0;
  metaMensal = Number(p.metaMensal) > 0 ? Number(p.metaMensal) : 0;
  gravarPreferencia(CHAVE_META, metaSemanal ? String(metaSemanal) : null);
  gravarPreferencia(CHAVE_META_MENSAL, metaMensal ? String(metaMensal) : null);
  $("campoMeta").value = metaSemanal || "";
  $("campoMetaMensal").value = metaMensal || "";
  if (p.remuneracao && typeof p.remuneracao === "object") {
    gravarPreferencia(CHAVE_REMUNERACAO, JSON.stringify(p.remuneracao)); carregarRemuneracao();
    $("ganhoFixoTurno").value = remuneracao.fixo || ""; $("valorEntregaTurno").value = remuneracao.porEntrega || "";
  }
  prepararVeiculos();
  atualizarTela();
  renderizarSync();
  toast(await gravacaoConfirmada() ? "Backup restaurado. Sincronização pausada neste aparelho." : ERRO_PENDENTE);
}

/* --- Relatório da migração --- */
const SITUACOES_MIGRACAO = { concluida: "Concluída integralmente", parcial: "Concluída parcialmente (há registros recusados)", falhou: "Falhou", pendente: "Pendente", ja_realizada: "Já realizada anteriormente" };
function renderizarRelatorioMigracao() {
  const box = $("relatorioMigracao"), r = lerJson(RELATORIO_CHAVE);
  box.hidden = $("tituloRelatorio").hidden = !r;
  box.innerHTML = "";
  if (!r) return;
  const situacao = r.situacao || ((r.rejeitados || []).length ? "parcial" : "concluida");    // relatórios antigos não tinham "situacao"
  const total = r.totalRejeitados !== undefined ? r.totalRejeitados : (r.rejeitados || []).length;
  box.append(linhaInfo("Situação", SITUACOES_MIGRACAO[situacao] || situacao, situacao === "concluida" || situacao === "ja_realizada" ? "g" : "d"),
    linhaInfo("Data e hora", new Date(r.quando).toLocaleString("pt-BR")));
  Object.keys(NOMES_TABELAS).forEach((n) => {
    const env = (r.enviados && r.enviados[n]) || 0, rec = (r.recebidos && r.recebidos[n]) || 0;
    if (env || rec) box.append(linhaInfo(NOMES_TABELAS[n], env + " enviados • " + rec + " trazidos"));
  });
  box.append(linhaInfo("Recusados pelo servidor", String(total), total ? "d" : "g"), linhaInfo("Possíveis duplicatas", String(r.duplicatas || 0), r.duplicatas ? "d" : "g"));
  Object.keys(r.motivos || {}).forEach((motivo) => box.append(linhaInfo("Motivo", r.motivos[motivo] + "× " + motivo, "d")));
  if (r.erro) box.append(linhaInfo("Erro", r.erro, "d"));
  if (r.jaMigrado) box.append(el("p", "dica", "Estes mesmos dados já tinham sido migrados antes para esta conta."));
}

/* ---------- 9. Inicialização ---------- */
// Observa gravações do app no LocalStorage para agendar o envio. Só as chaves de DADOS disparam; instalada uma única vez;
// um erro aqui nunca pode atrapalhar a gravação do aplicativo (o armazenamento já foi gravado antes de observar).
function instalarObservadorStorage() {
  if (Storage.prototype.setItem.__movixSync) return;
  const setOriginal = Storage.prototype.setItem, removeOriginal = Storage.prototype.removeItem;
  const observar = (alvo, k) => { try { if (alvo === localStorage && chaveQueSincroniza(String(k))) agendar(); } catch (erro) { /* ignora */ } };
  const novoSet = function (k, v) { setOriginal.call(this, k, v); observar(this, k); };
  const novoRemove = function (k) { removeOriginal.call(this, k); observar(this, k); };
  novoSet.__movixSync = novoRemove.__movixSync = true;
  Storage.prototype.setItem = novoSet; Storage.prototype.removeItem = novoRemove;
}

// Mudança de usuário (logout, login de outra conta): cancela o ciclo em andamento, os timers e o "refazer" da conta anterior.
// Renovação de token da MESMA conta não é mudança de usuário.
function aoMudarSessao() {
  const atual = usuarioAtual();
  const trocou = atual !== usuarioVisto;
  if (trocou) {
    usuarioVisto = atual;
    cancelarCiclo("conta_mudou");
    clearTimeout(timerSync); timerSync = null; clearTimeout(timerBackup); timerBackup = null; tentativasBackup = 0;
    refazer = false; ultimoErroAvisado = ""; falhasSeguidas = 0;
    separarDeOutraConta(true);
    anotarEntrada(atual);
    if (atual && estadoSync && estadoSync.usuario === atual && estadoSync.outraConta) toast("Outra conta foi usada neste aparelho. A sincronização da sua está pausada: veja em Conta.", true);
  }
  renderizarSync();
  if (podeSincronizar() && (trocou || !sincronizando)) sincronizar();   // renovação de token durante o ciclo não pede outro
  else if (trocou) ligarSozinha();
}

function iniciarSync() {
  carregarEstadoSync();
  instalarObservadorStorage();
  usuarioVisto = usuarioAtual();
  separarDeOutraConta(false);
  if (MovixEspaco.nome) anotarEntrada(usuarioVisto);       // espaço próprio desta conta: não há dados de mais ninguém, liga sem perguntar
  if (MovixRegistro.syncPausadaPorVersaoAntiga()) toast("Uma versão antiga do Movix sincronizou este aparelho. Por segurança, a sincronização foi pausada: ative de novo na seção Conta para conferir tudo.", true);

  $("btnSyncAtivar").addEventListener("click", () => ativarSincronizacao());
  $("btnSyncAgora").addEventListener("click", () => { falhasSeguidas = 0; sincronizar(); });
  $("btnSyncPausar").addEventListener("click", pausarSincronizacao);
  if ($("blocoSyncNegocio")) { $("btnNegocioLigar").addEventListener("click", ligarNegocio); $("btnNegocioDepois").addEventListener("click", desligarNegocio); $("btnNegocioParar").addEventListener("click", desligarNegocio); }
  // plano/exclusão atualizados pelo servidor: exclusão agendada para a sync; cancelada, ela volta
  // (só reage quando a situação da exclusão muda: as consultas normais do plano não disparam sincronização)
  let exclusaoVista = false;
  document.addEventListener("movix:plano", () => {
    const agora = contaEmExclusao();
    if (agora === exclusaoVista) return;
    exclusaoVista = agora;
    if (agora) { cancelarCiclo("exclusao_pendente"); clearTimeout(timerSync); timerSync = null; }
    renderizarSync();
    if (!agora && podeSincronizar() && !sincronizando) sincronizar();
  });
  $("btnDuplicatas").addEventListener("click", mostrarDuplicatas);
  $("btnRestaurarPreventivo").addEventListener("click", restaurarBackupPreventivo);
  // Backup JSON importado: registra a importação na conta (melhor esforço) e avisa se já foi feita
  document.addEventListener("movix:backup-importado", async (ev) => {
    const dono = usuarioAtual();
    if (!dono || !lerConfiguracao().ok || !navigator.onLine) return;
    try {
      const checksum = await calcularChecksum(ev.detail.texto);
      const resumo = { adicionados: ev.detail.adicionados, ignorados: ev.detail.ignorados };
      const r = await registrarMigracao("backup_json", checksum, resumo, dono);
      if (r.jaFeita) toast("Este backup já tinha sido importado nesta conta em " + new Date(r.quando).toLocaleDateString("pt-BR") + ". Nada foi duplicado.");
      else await finalizarMigracao(r.id, "concluida", { ...resumo, situacao: "concluida" }, null, dono);
    } catch (e) { /* registro é opcional */ }
  });
  document.addEventListener("movix:auth", aoMudarSessao);
  // Outra aba gravou o estado (progresso, pausa, ativação) ou os dados
  window.addEventListener("storage", (ev) => {
    if (ev.storageArea !== localStorage || !ev.key) return;
    if (ev.key === SYNC_CHAVE && outraAbaMudouEstado()) {
      if (cicloAtual) { cancelarCiclo("outra_aba"); refazer = true; }
      carregarEstadoSync();
      renderizarSync();
    }
    // Quem gravou envia. Se aquela aba fechar antes, esta envia o que tiver sobrado.
    if (chaveQueSincroniza(ev.key)) { clearTimeout(timerOutraAba); timerOutraAba = setTimeout(() => { if (podeSincronizar() && contarPendencias() > 0) agendar(); }, ESPERA_OUTRA_ABA_MS); }
  });
  window.addEventListener("online", () => { falhasSeguidas = 0; sincronizar(); ligarSozinha(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { falhasSeguidas = 0; sincronizar(); } });
  setInterval(() => { if (!document.hidden) { sincronizar(); ligarSozinha(); } }, 60000);
  setTimeout(ligarSozinha, 2500);          // depois de os outros arquivos carregarem e de o plano responder

  renderizarSync();
  sincronizar();
}

iniciarSync();
