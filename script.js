/* =====================================================
   Movix - lógica da aplicação
   Organização:
   1. Configurações e estado
   2. Utilitários (dinheiro e datas)
   3. Persistência (LocalStorage)
   4. Cálculos
   5. Validação
   6. Renderização (desenhar na tela)
   7. Eventos e inicialização
   ===================================================== */

/* ---------- 1. Configurações e estado ---------- */

// ATENÇÃO: as chaves do LocalStorage mantêm o prefixo "motograna:" de propósito.
// Assim, os dados já salvos continuam sendo lidos, sem precisar de migração.
const CHAVE_STORAGE = "motograna:movimentacoes";

// Categorias disponíveis para cada tipo de movimentação
// Núcleo financeiro (MOVIX 2.0, etapa 1): as despesas se dividem em três grupos. Trabalho e Veículo são despesas
// PROFISSIONAIS (entram no lucro); Pessoal são as despesas do dia a dia (moradia, contas, saúde...), que ficam fora do
// lucro do trabalho, das metas, dos recordes e dos gráficos de lucro, e aparecem em "despesas pessoais" e na "sobra".
// Os nomes antigos não mudam (dados já gravados e sincronizados continuam com o mesmo significado).
const GRUPOS_DESPESA = Object.freeze([
  { nome: "Trabalho", categorias: ["Alimentação", "Outros"] },
  { nome: "Veículo", categorias: ["Combustível", "Manutenção", "Manutenção veicular", "Aluguel do veículo", "Financiamento do veículo", "Pedágio", "Documentação/IPVA", "Multa"] },
  { nome: "Pessoal", categorias: ["Moradia", "Água", "Energia", "Internet", "Gás", "Telefone", "Assinaturas e serviços", "Saúde", "Educação",
    "Alimentação (casa)", "Compras pessoais", "Lazer", "Outras despesas pessoais"] }
]);
const CATEGORIAS_PESSOAIS = Object.freeze(GRUPOS_DESPESA[2].categorias);
// Categorias do veículo: só os fluxos da Garagem lançam (abastecimento, manutenção e "outras despesas do veículo"). O
// formulário manual do Financeiro só oferece o financiamento (parcela não tem registro próprio, então não há lançamento em dobro). CATEGORIAS continua com todas: registros antigos e sincronizados valem.
const CATEGORIAS_VEICULO = Object.freeze(GRUPOS_DESPESA[1].categorias);
const CATEGORIAS_OUTRAS_VEICULO = Object.freeze(["Aluguel do veículo", "Financiamento do veículo", "Pedágio", "Documentação/IPVA", "Multa"]);
const CATEGORIAS_SO_DA_GARAGEM = Object.freeze(CATEGORIAS_VEICULO.filter((c) => c !== "Financiamento do veículo"));
// Com a Garagem desligada no perfil não há outro lugar para esses gastos: o formulário manual os aceita ("Manutenção" é o nome antigo de "Manutenção veicular")
const soPelaGaragem = (c) => CATEGORIAS_SO_DA_GARAGEM.includes(c) && (moduloAtivo("garagem") || c === "Manutenção");
// Recebimentos profissionais (MOVIX 2.0, etapa 3): as receitas também se dividem em grupos, e o perfil escolhe quais
// aparecem no formulário (sem perfil: todos). Toda receita entra no lucro do trabalho; os nomes antigos não mudam.
const GRUPOS_RECEITA = Object.freeze([
  { chave: "apps", nome: "Aplicativos e corridas", categorias: ["iFood", "Zé Delivery", "99Food", "Uber Eats", "99", "Uber", "Táxi", "Entrega particular", "Corrida particular"] },
  { chave: "servicos", nome: "Serviços e vendas", categorias: ["Serviço prestado", "Venda de produto", "Pacote ou plano de cliente"] },
  { chave: "geral", nome: "Geral", categorias: ["Gorjeta", "Outros"] }
]);
const CATEGORIAS = {
  ganho: GRUPOS_RECEITA.flatMap((g) => g.categorias),
  despesa: ["Combustível", "Manutenção", "Manutenção veicular", "Alimentação", "Aluguel do veículo", "Financiamento do veículo", "Pedágio", "Documentação/IPVA", "Multa", "Outros",
    ...CATEGORIAS_PESSOAIS]
};
// A descrição só é obrigatória quando a categoria (ou o tipo da manutenção) não diz o que foi. Em branco, o registro guarda a própria categoria.
const PEDEM_DESCRICAO = Object.freeze(["", "Outros", "Outras despesas pessoais", "Outra"]);
const pedeDescricao = (categoria) => PEDEM_DESCRICAO.includes(categoria || "");
const rotuloDescricao = (categoria) => "Descrição" + (pedeDescricao(categoria) ? "" : " (opcional)");
// Natureza do dinheiro (regra ÚNICA do app): "receita", "profissional" ou "pessoal". Categoria desconhecida (registro
// antigo, importado ou de outra versão) conta como profissional: assim os números de quem já usa o app não mudam.
function naturezaDaMovimentacao(m) {
  if (!m || m.tipo === "ganho") return "receita";
  return CATEGORIAS_PESSOAIS.includes(m.categoria) ? "pessoal" : "profissional";
}
const ehDespesaPessoal = (m) => naturezaDaMovimentacao(m) === "pessoal";

// Lista de movimentações em memória. Cada item:
// { id, descricao, tipo, categoria, valor, data (AAAA-MM-DD) }
let movimentacoes = [];

// Referências aos elementos da página
const form = document.getElementById("formMovimentacao");
const campoDescricao = document.getElementById("descricao");
const campoCategoria = document.getElementById("categoria");
const campoValor = document.getElementById("valor");
const campoData = document.getElementById("data");
const mensagemErro = document.getElementById("mensagemErro");
const listaHistorico = document.getElementById("listaHistorico");
const areaRelatorio = document.getElementById("relatorio");

/* ---------- 2. Utilitários ---------- */

// Formata número como moeda brasileira: 1234.5 -> "R$ 1.234,50"
function formatarMoeda(numero) {
  return (Math.abs(numero) < .005 ? 0 : numero).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace("-", "−");   // sinal de menos: com hífen, a linha quebrava entre ele e o número
}

// Um emoji ocupa duas posições do texto: cortado no meio, a metade que sobra é recusada pela nuvem e derruba o link do WhatsApp.
// semMeioEmoji: tira metades soltas (e o caractere nulo, que o banco também recusa). cortar: limita o tamanho sem partir emoji.
const semMeioEmoji = (t) => String(t).replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]|\u0000/g, (p) => (p.length === 2 ? p : ""));
const cortar = (t, tamanho) => semMeioEmoji(String(t).slice(0, tamanho));
const paraLink = (t) => encodeURIComponent(semMeioEmoji(t));

// Como chamar a pessoa numa mensagem: o primeiro nome. "Dona Maria" e "Dr. João" levam o nome junto ("Oi, Dona!" não serve)
const TRATAMENTO = /^(sr|sra|srta|senhor|senhora|seu|dona|d|dr|dra|doutor|doutora|prof|profa|professor|professora|tio|tia|pastor|pastora|padre)\.?$/i;
function nomeParaChamar(nome) {
  const p = String(nome || "").trim().split(/\s+/);
  return p.length > 1 && TRATAMENTO.test(p[0]) ? p[0] + " " + p[1] : p[0];
}

// Converte um objeto Date em texto "AAAA-MM-DD" usando o fuso local
function dataParaTexto(data) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

// A data fica no formulário para o próximo registro: quando não é a de hoje, a confirmação diz em que dia entrou
const emOutroDia = (data) => (data === dataParaTexto(new Date()) ? "" : " em " + formatarData(data));

// Converte "AAAA-MM-DD" para "DD/MM/AAAA" (sem mexer em fuso horário)
function formatarData(texto) {
  const [ano, mes, dia] = texto.split("-");
  return `${dia}/${mes}/${ano}`;
}

// Campos de número. Com type="number" quem lê é o navegador: "1.234,50" virava 1,23 e, com ele em inglês, "25,00" virava 2500.
// Por isso o app lê o texto. O resultado tem ponto ("1.234,56" -> "1234.56"); vazio continua ""; o que não é número vira "inválido",
// que nenhuma conta aceita (não é "", para não passar por campo em branco). Um ponto só, seguido de três algarismos, é milhar: "1.234" -> "1234".
// Exceção: nos campos com tresCasas (litros, km por litro, preço da bomba, medidas), "5.899" continua 5,899.
function textoParaNumero(texto, tresCasas) {
  const t = String(texto).replace(/^\s*(R\$)?\s*|\s+$/g, "");
  if (t === "") return "";
  let n = t;
  if (/^-?\d{1,3}(\.\d{3})+,\d*$/.test(t) || /^-?\d{1,3}(\.\d{3}){2,}$/.test(t)) n = t.replace(/\./g, "").replace(",", ".");   // 1.234,56
  else if (/^-?\d{1,3}(,\d{3})+\.\d*$/.test(t) || /^-?\d{1,3}(,\d{3}){2,}$/.test(t)) n = t.replace(/,/g, "");                  // 1,234.56
  else if (!tresCasas && /^-?[1-9]\d{0,2}\.\d{3}$/.test(t)) n = t.replace(".", "");                                          // 1.234
  else n = t.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(n)) return "inválido";
  return n.replace(/^(-?)\./, "$10.").replace(/\.$/, "");
}
const CAMPOS_TRES_CASAS = ["consumo", "precoLitro", "litrosCombDespesa", "fretePrecoKm", "flexAlcool", "flexGasolina", "editar-litros", "fer-litro", "fer-consumo", "fer-tarifa", "fer-largura", "fer-altura", "fer-comprimento", "fer-vaos", "fer-caixa"];
const valorNativo = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
// O resto do app lê e escreve .value como antes (com ponto); só a tela mostra a vírgula. Campo criado por código: dê o id antes de chamar.
function campoNumero(campo, tresCasas = CAMPOS_TRES_CASAS.includes(campo.id)) {
  const inicial = valorNativo.get.call(campo);
  campo.type = "text"; campo.autocomplete = "off"; campo.dataset.numero = "1";
  Object.defineProperty(campo, "value", {
    configurable: true, enumerable: true,
    get() { return textoParaNumero(valorNativo.get.call(this), tresCasas); },
    set(v) { const t = v === null || v === undefined ? "" : String(v); valorNativo.set.call(this, /^-?\d+\.\d+$/.test(t) ? t.replace(".", ",") : t); }
  });
  campo.value = inicial;
  return campo;
}
const ehCampoNumero = (c) => Boolean(c && c.dataset && c.dataset.numero === "1");
const numeroInvalido = (c) => ehCampoNumero(c) && c.value === "inválido";
const NUMERO_INVALIDO = "Confira o número digitado. Exemplo: 1234,56";
document.querySelectorAll('input[type="number"]').forEach((c) => campoNumero(c));
document.addEventListener("beforeinput", (e) => {      // como no type="number": tecla que não é de número não entra
  if (ehCampoNumero(e.target) && e.inputType === "insertText" && e.data && /[^\d.,-]/.test(e.data)) e.preventDefault();
}, true);
document.addEventListener("change", (e) => { if (numeroInvalido(e.target)) toast(NUMERO_INVALIDO, true); }, true);

// Gera um identificador único para cada registro
function gerarId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Retorna o tipo escolhido no formulário ("ganho" ou "despesa")
function tipoSelecionado() {
  return form.elements["tipo"].value;
}

/* ---------- 3. Persistência ---------- */

/* A verdade é o registro de operações (registro.js, IndexedDB); as listas no localStorage são o espelho dele.
   Várias abas abertas: cada uma tem a sua cópia das listas em memória e nenhuma enxerga na hora o que a outra gravou. Por isso nenhuma
   grava a lista "por cima": junta, registro a registro, o que as duas sabem (regras no começo do registro.js). Nada depende do relógio.
   • Ação do usuário: gravarOuDesfazer(). Primeiro o registro confirma, depois a mudança aparece na tela e no espelho.
   • Mudança do próprio app ou da sincronização: gravarLista(). Vai para o espelho e, em seguida, para o registro (MovixRegistro.confirmado()).
   Sumir da lista não é excluir: toda exclusão deixa uma marca (uma chave por registro) com o que ela viu.
   A sincronização (sync.js) só exclui na nuvem o que tem marca. */
const MAX_MARCAS_ANTIGAS = 500;
const estados = {};          // nome -> Map(id -> { c, s }): tudo o que esta aba sabe da lista
const textosLidos = {};      // nome -> texto da lista gravada que já está em "estados"
const chaveDaLista = (nome) => (nome === "movimentacoes" ? CHAVE_STORAGE : CHAVES_EXTRAS[nome]);
const listaDaMemoria = (nome) => (nome === "movimentacoes" ? movimentacoes : extras[nome]);
const definirLista = (nome, lista) => { if (nome === "movimentacoes") movimentacoes = lista; else extras[nome] = lista; };
const itemValido = (nome) => (i) => (nome === "movimentacoes" ? registroValido(i) : itemExtraValido(nome, i));
const lerListaGravada = (nome, texto) => lerListaValida(texto, itemValido(nome));
const lerEstados = (nome, texto) => estadosDoTexto(texto, itemValido(nome));
const lerChave = (chave) => { try { return localStorage.getItem(chave); } catch (erro) { return null; } };
const NOMES_LISTAS = () => ["movimentacoes", ...Object.keys(CHAVES_EXTRAS)];

const chaveDaMarca = (nome, id) => MARCA_EXCLUSAO + nome + ":" + id;
function marcaExclusao(nome, id) { try { return lerMarca(localStorage.getItem(chaveDaMarca(nome, id))); } catch (erro) { return null; } }
const gravarMarca = (nome, id, c, nuvem) => localStorage.setItem(chaveDaMarca(nome, id), JSON.stringify({ em: Date.now(), c, ...(nuvem ? { nuvem: true } : {}) }));
// Para a sincronização: anotar uma exclusão (se ainda não houver) ou confirmar que ela já está na nuvem
function marcarExclusao(nome, id, nuvem) {
  const atual = marcaExclusao(nome, id), e = estados[nome] && estados[nome].get(id);
  if (atual ? atual.nuvem || !nuvem : e && e.s.length) return;
  const c = atual ? atual.c : e ? e.c : operar({ c: {}, s: [] }, null).c;
  if (!e && estados[nome]) estados[nome].set(id, { c, s: [] });
  MovixRegistro.anotar([{ nome, id, c, s: [], nuvem: Boolean(nuvem) }]);
  gravarMarca(nome, id, c, nuvem);
}
function desmarcarExclusao(nome, id) {
  if (!marcaExclusao(nome, id)) return;
  localStorage.removeItem(chaveDaMarca(nome, id));
  MovixRegistro.anotar([{ nome, id, c: {}, s: [], esquecer: true }]);
}
function listarMarcas(nome) {      // sem nome: todas
  const prefixo = MARCA_EXCLUSAO + (nome ? nome + ":" : ""), lista = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(prefixo)) continue;
    const [tabela, ...resto] = k.slice(MARCA_EXCLUSAO.length).split(":"), m = marcaExclusao(tabela, resto.join(":"));
    if (m) lista.push({ ...m, nome: tabela, id: resto.join(":") });
  }
  return lista;
}

// A lista gravada pôde ser lida por inteiro e é a que esta aba tem em memória?
function listaLegivel(nome) {
  try {
    const texto = localStorage.getItem(chaveDaLista(nome)), lista = lerListaGravada(nome, texto);
    return Boolean(lista) && textosLidos[nome] === texto && JSON.parse(texto).length === lista.length;
  } catch (erro) { return false; }
}

// O que está no espelho agora. itens null = ilegível, ou (sem "inteiro") a mesma lista que já está em "estados"
function lerAparelho(nome, inteiro) {
  const texto = localStorage.getItem(chaveDaLista(nome));
  return { texto, itens: inteiro || texto !== textosLidos[nome] ? lerEstados(nome, texto) : null, marcas: new Map(listarMarcas(nome).map((m) => [m.id, m])) };
}
const estadoNoAparelho = (ap, id) => { const m = ap.marcas.get(id); return unir(ap.itens && ap.itens.get(id), m && { c: m.c, s: [] }); };
// Devolve os ids que uma versão antiga do app mudou (viram operação desta aba: ver unirComEspelho)
function juntarAparelho(E, ap) {
  const alheios = [];
  if (ap.itens) ap.itens.forEach((e, id) => juntarLido(E, id, e, alheios));
  ap.marcas.forEach((m, id) => { if (Object.keys(m.c).length) E.set(id, unir(E.get(id), { c: m.c, s: [] })); });
  return alheios;
}
function juntarLido(E, id, e, alheios) {
  const atual = E.get(id);
  if (atual && e.s.some((x) => atual.s.some((y) => y.d === x.d && y.v !== x.v))) alheios.push(id);
  E.set(id, unirComEspelho(atual, e));
}

// Transforma em operações o que mudou na memória desta aba. Devolve os ids { mudados, excluidos (também em mudados) }.
function registrarMudancas(nome, E, ap, m) {
  const presentes = new Set(), mudados = [], excluidos = [], piso = (id) => { const g = estadoNoAparelho(ap, id); return g ? maiorNumero(g.c) : 0; };
  listaDaMemoria(nome).forEach((item) => {
    presentes.add(item.id);
    const v = JSON.stringify(item), e = E.get(item.id), k = valorAtual(e);
    if (k && k.v === v) return;
    mudados.push(item.id);
    // registro novo não precisa de versão; se o aparelho já conhece o id (excluído e criado de novo), precisa
    E.set(item.id, e || estadoNoAparelho(ap, item.id) ? operar(e || { c: {}, s: [] }, v, m, piso(item.id)) : { c: {}, s: [{ d: "", v }] });
  });
  E.forEach((e, id) => { if (e.s.length && !presentes.has(id)) { mudados.push(id); excluidos.push(id); E.set(id, operar(e, null, m, piso(id))); } });
  return { mudados, excluidos };
}
const itensPara = (nome, E, ids, nuvem) => [...new Set(ids)].map((id) => ({ nome, id, c: E.get(id).c, s: E.get(id).s, ...(nuvem ? { nuvem: true } : {}) }));

// Grava a lista completa no espelho e confere
function gravarEstados(nome, E) {
  const ordem = new Set(listaDaMemoria(nome).map((i) => i.id)), partes = [];
  E.forEach((e, id) => ordem.add(id));
  ordem.forEach((id) => { const e = E.get(id); if (e && e.s.length) partes.push(textoDoEstado(e)); });
  const texto = "[" + partes.join(",") + "]";
  localStorage.setItem(chaveDaLista(nome), texto);
  if (localStorage.getItem(chaveDaLista(nome)) !== texto) throw new Error("não gravou");
  textosLidos[nome] = texto;
  MovixRegistro.marcarLista(nome, texto);
}
// Passa o estado para a memória, mantendo os objetos que não mudaram. Devolve true se algo mudou na lista.
function mostrarEstados(nome, E) {
  estados[nome] = E;
  const vistos = new Set(), lista = [];
  let mudou = false;
  listaDaMemoria(nome).forEach((item) => {
    const k = vistos.has(item.id) ? null : valorAtual(E.get(item.id));
    vistos.add(item.id);
    if (k && k.v === JSON.stringify(item)) lista.push(item); else { mudou = true; if (k) lista.push(JSON.parse(k.v)); }
  });
  E.forEach((e, id) => { if (e.s.length && !vistos.has(id)) { mudou = true; lista.push(JSON.parse(valorAtual(e).v)); } });
  if (mudou) definirLista(nome, lista);
  return mudou;
}

function abrirLista(nome) {          // só itens com formato válido (protege contra dados corrompidos); os outros ficam guardados no registro
  const E = new Map();
  MovixRegistro.estados(nome).forEach((e, id) => { if (!e.s.length || itemValido(nome)(JSON.parse(valorAtual(e).v))) E.set(id, e); });
  textosLidos[nome] = lerChave(chaveDaLista(nome));
  definirLista(nome, []);
  mostrarEstados(nome, E);
}

// Grava uma mudança do próprio app ou da sincronização (daNuvem). Dentro de gravarOuDesfazer, só anota a lista. Devolve false se não coube.
function gravarLista(nome, daNuvem) {
  if (operacaoEmCurso) { operacaoEmCurso.listas.set(nome, daNuvem); return true; }
  if (MovixRegistro.parada()) return false;             // restauração em andamento ou janela desatualizada
  try {
    const E = new Map(estados[nome]), ap = lerAparelho(nome), { mudados, excluidos } = registrarMudancas(nome, E, ap, daNuvem ? 1 : 0);   // primeiro o que mudou aqui...
    const alheios = juntarAparelho(E, ap);                                                                               // ...depois o que outra aba gravou
    const marcar = (id) => { const e = E.get(id); if (!e.s.length) gravarMarca(nome, id, e.c, daNuvem); }, semMarca = [];
    excluidos.forEach((id) => { try { marcar(id); } catch (erro) { semMarca.push(id); } });   // marca ANTES da lista
    gravarEstados(nome, E);
    mostrarEstados(nome, E);
    semMarca.forEach((id) => { try { marcar(id); } catch (erro) { MovixRegistro.espelhoAtrasado.add(nome); } });
    MovixRegistro.anotar(itensPara(nome, E, mudados.concat(alheios), daNuvem));
    return true;
  } catch (erro) { return false; }
}

/* Traz para a memória o que o registro confirmou ou outra aba gravou. Devolve true se algo mudou aqui.
   texto: a lista que a outra aba gravou (evento "storage"), mesmo que já coberta por outra gravação; marca: { id, c } de uma exclusão;
   confirmados: registros lidos do registro de operações. Só regrava o espelho se ele ficou sem algo que esta aba sabe. Como juntar nunca
   desfaz o que já foi juntado, isso acaba sozinho. */
function atualizarDeOutrasAbas(nome, texto, marca, confirmados) {
  if (MovixRegistro.parada()) return false;
  try {
    const recebido = typeof texto === "string" ? lerEstados(nome, texto) : null, ap = lerAparelho(nome, Boolean(recebido || marca || confirmados));
    const E = new Map(estados[nome]), { mudados, excluidos } = registrarMudancas(nome, E, ap), alheios = [];        // o que mudou aqui e ainda não foi gravado
    if (confirmados) confirmados.forEach((r) => {
      if (r.fora) { const e = E.get(r.id); if (e && !e.s.length) E.delete(r.id); return; }
      if (r.s.length && !itemValido(nome)(JSON.parse(valorAtual(r).v))) return;
      E.set(r.id, unir(E.get(r.id), { c: r.c, s: r.s }));
    });
    if (recebido) recebido.forEach((e, id) => juntarLido(E, id, e, alheios));
    if (marca) E.set(marca.id, unir(E.get(marca.id), { c: marca.c, s: [] }));
    alheios.push(...juntarAparelho(E, ap));
    if (confirmados && !ap.itens) ap.itens = new Map();             // espelho vazio ou ilegível: refaz
    if (ap.itens) {
      let regravar = mudados.length > 0;
      const remarcar = [];
      E.forEach((e, id) => {
        const g = estadoNoAparelho(ap, id), igual = Boolean(g) && mesmoEstado(e, g);
        if (e.s.length) { if (!igual || foraDeOrdem(e, ap.itens.get(id))) regravar = true; return; }
        if (!ap.itens.has(id) && !ap.marcas.has(id) && !excluidos.includes(id)) return;   // exclusão antiga, já esquecida pelo aparelho
        if (!igual) remarcar.push(id);
        if (ap.itens.has(id) && !marca) regravar = true;                                           // o excluído ainda está no texto da lista
      });
      MovixRegistro.espelhoAtrasado.delete(nome);
      const tentar = (f) => { try { f(); } catch (erro) { MovixRegistro.espelhoAtrasado.add(nome); } };      // sem espaço: tenta de novo na próxima; o registro tem tudo
      remarcar.forEach((id) => tentar(() => gravarMarca(nome, id, E.get(id).c)));
      if (regravar || remarcar.some((id) => ap.itens.has(id))) tentar(() => gravarEstados(nome, E));
      else textosLidos[nome] = ap.texto;
    }
    const mudou = mostrarEstados(nome, E);
    MovixRegistro.anotar(itensPara(nome, E, mudados.concat(alheios)));
    return mudou;
  } catch (erro) { return false; }
}
// Evento "storage" de uma lista ou de uma marca de exclusão. Devolve undefined se a chave não é de nenhuma delas.
function aoMudarEmOutraAba(chave, valor) {
  const nome = NOMES_LISTAS().find((n) => chaveDaLista(n) === chave);
  if (nome) return atualizarDeOutrasAbas(nome, valor);
  if (!chave.startsWith(MARCA_EXCLUSAO)) return undefined;
  const [tabela, ...resto] = chave.slice(MARCA_EXCLUSAO.length).split(":"), id = resto.join(":"), E = estados[tabela];
  if (!E) return false;
  if (valor === null) { const e = E.get(id); if (e && !e.s.length) E.delete(id); return false; }       // a exclusão foi esquecida de propósito
  const m = lerMarca(valor);
  return m && Object.keys(m.c).length ? atualizarDeOutrasAbas(tabela, null, { id, c: m.c }) : false;
}
function aplicarConfirmados(registros) {
  const por = new Map();
  registros.forEach((r) => { if (chaveDaLista(r.nome)) por.set(r.nome, [...(por.get(r.nome) || []), r]); });
  return [...por].map(([nome, l]) => atualizarDeOutrasAbas(nome, null, null, l)).some(Boolean);
}

/* Operação do usuário: ou o registro confirma TUDO o que ela grava (todas as listas, numa transação), ou nada muda.
   Uso: const erro = await gravarOuDesfazer(() => { ...altera as listas e chama salvarDados/salvarExtras... }); if (erro) mostra o erro.
   Devolve "" só depois da confirmação. Enquanto espera, nem a memória, nem o espelho, nem as outras abas veem a mudança. */
const ERRO_GRAVACAO = "Não foi possível salvar neste aparelho. Nada foi alterado. Tente de novo.";
const ERRO_ESPACO = "Não foi possível salvar: o armazenamento deste aparelho está cheio. Nada foi alterado. Libere espaço e tente de novo.";
const ERRO_DEMORA = "Não foi possível salvar: o aparelho demorou demais para responder. Nada foi alterado. Tente de novo.";
const ERRO_INDISPONIVEL = "Não foi possível salvar: o armazenamento do app não está disponível. Nada foi alterado. Feche o app, abra de novo e repita.";
const ERRO_PENDENTE = "A mudança ainda não foi confirmada neste aparelho. O app continua tentando: espere um instante antes de fechar.";
const ERRO_OCUPADO = "A gravação anterior ainda está terminando. Espere um instante e confira a lista antes de repetir.";
const ERRO_RESTAURANDO = "Não foi possível salvar: um backup está sendo restaurado nesta janela. Nada foi alterado.";
const ERRO_VERSAO = "Não foi possível salvar: esta janela está desatualizada. Atualize a página. Nada foi alterado.";
// Causa da falha: código do registro.js ou, sem ele, nome do erro do navegador. Causa desconhecida não vira palpite.
const MENSAGENS_FALHA = { versao_antiga: ERRO_VERSAO, restaurando: ERRO_RESTAURANDO, tempo_esgotado: ERRO_DEMORA, banco_nao_respondeu: ERRO_DEMORA,
  sem_espaco: ERRO_ESPACO, QuotaExceededError: ERRO_ESPACO, NS_ERROR_DOM_QUOTA_REACHED: ERRO_ESPACO,
  sem_indexeddb: ERRO_INDISPONIVEL, SecurityError: ERRO_INDISPONIVEL, InvalidStateError: ERRO_INDISPONIVEL };
const mensagemDaFalha = (erro) => (erro && (MENSAGENS_FALHA[erro.codigo] || MENSAGENS_FALHA[erro.name])) || ERRO_GRAVACAO;
let operacaoEmCurso = null, gravacaoEsperando = false;
async function gravarOuDesfazer(acao) {
  if (operacaoEmCurso) { acao(); return ""; }         // dentro de outra operação: quem decide é a de fora
  if (gravacaoEsperando) return ERRO_OCUPADO;         // toque duplo: não registra duas vezes
  const antes = NOMES_LISTAS().map((nome) => ({ nome, memoria: JSON.stringify(listaDaMemoria(nome)) }));
  const op = operacaoEmCurso = { listas: new Map(), prefs: new Map() }, itens = [];
  let cresce = false, coube = true, motivo = null;
  try {
    acao();
    try { localStorage.getItem(CHAVE_STORAGE); } catch (erro) { return mensagemDaFalha(erro); }     // bloqueado até para leitura
    op.listas.forEach((daNuvem, nome) => {
      const E = new Map(estados[nome]), { mudados } = registrarMudancas(nome, E, lerAparelho(nome), daNuvem ? 1 : 0);
      itens.push(...itensPara(nome, E, mudados, daNuvem));
    });
    const tamanho = (nome) => JSON.stringify(listaDaMemoria(nome)).length, falta = antes.reduce((s, a) => s + (op.listas.has(a.nome) ? tamanho(a.nome) - a.memoria.length : 0), 0);
    cresce = falta > 0;
    // o espelho aceita gravação? (regrava o mesmo texto, não muda nada). O espaço para crescer é reservado pela caixa de saída.
    try { op.listas.forEach((x, nome) => { const texto = localStorage.getItem(chaveDaLista(nome)); localStorage.setItem(chaveDaLista(nome), texto === null ? "[]" : texto); if (texto === null) localStorage.removeItem(chaveDaLista(nome)); }); } catch (erro) { coube = false; motivo = erro; }
  } finally {
    operacaoEmCurso = null;
    antes.forEach((a) => { if (JSON.stringify(listaDaMemoria(a.nome)) !== a.memoria) definirLista(a.nome, JSON.parse(a.memoria)); });
  }
  if (!coube) return mensagemDaFalha(motivo);
  if (!itens.length && !op.prefs.size) return "";
  gravacaoEsperando = true;
  try {
    const r = await MovixRegistro.gravar(itens, [...op.prefs], cresce);
    op.prefs.forEach((texto, chave) => { try { if (texto === null) localStorage.removeItem(chave); else localStorage.setItem(chave, texto); MovixRegistro.marcar(chave, texto); } catch (erro) { MovixRegistro.espelhoAtrasado.add(chave); } });
    aplicarConfirmados(r.registros);
    return "";
  } catch (erro) { return mensagemDaFalha(erro); } finally { gravacaoEsperando = false; }
}
/* Configuração de uma chave só (metas, remuneração, programa, turno em andamento): texto null = remover. Devolve false se não gravou.
   Entra no registro em seguida (ou junto com a operação em curso). Para dizer "salvo" ao usuário: salvarPreferencia.
   falhaPreferencia: o erro da última recusa, para explicar a causa (ler logo depois do false). */
let falhaPreferencia = null;
function gravarPreferencia(chave, texto) {
  falhaPreferencia = null;
  const por = (t) => { if (t === null) localStorage.removeItem(chave); else localStorage.setItem(chave, t); };
  try {
    const antes = localStorage.getItem(chave);
    por(texto);
    if (localStorage.getItem(chave) !== texto) return false;
    if (operacaoEmCurso) { por(antes); operacaoEmCurso.prefs.set(chave, texto); return true; }      // cabe; só aparece depois de confirmada
  } catch (erro) { falhaPreferencia = erro; return false; }
  MovixRegistro.anotar([], [[chave, texto]]);
  return true;
}
const gravacaoConfirmada = () => MovixRegistro.confirmado().then(() => true, () => false);
// Como gravarOuDesfazer: devolve "" só depois da confirmação; senão, a mensagem da causa, com o valor anterior de volta
async function salvarPreferencia(chave, texto) {
  const antes = lerChave(chave);
  if (!gravarPreferencia(chave, texto)) return mensagemDaFalha(falhaPreferencia);
  try { await MovixRegistro.confirmado(); return ""; } catch (erro) { gravarPreferencia(chave, antes); return mensagemDaFalha(erro); }
}
const atualizarTudoDeOutrasAbas = () => NOMES_LISTAS().map((nome) => atualizarDeOutrasAbas(nome)).some(Boolean);

// Metas, remuneração e perfil: vale a última gravação; o campo que o usuário está digitando não é trocado
function atualizarPreferencia(chave) {
  const campo = (id, v) => { const c = $(id); if (c && c !== document.activeElement) c.value = v || ""; };
  if (chave === CHAVE_META) { carregarMeta(); campo("campoMeta", metaSemanal); }
  else if (chave === CHAVE_META_MENSAL) { carregarMetaMensal(); campo("campoMetaMensal", metaMensal); }
  else if (chave === CHAVE_REMUNERACAO) { carregarRemuneracao(); campo("ganhoFixoTurno", remuneracao.fixo); campo("valorEntregaTurno", remuneracao.porEntrega); }
  else if (chave === CHAVE_PERFIL) { carregarPerfil(); aplicarModulos(); }
  else if (chave === CHAVE_FIDELIDADE) { programaFidelidade = programaGravado(); programaSalvo = lerChave(chave) !== null; }
  else if (chave === CHAVE_TURNO || chave === CHAVE_TURNO_ENCERRADO) { acompanharTurnoDeOutraJanela(chave); return false; }   // redesenha só o turno: muda a cada 15 s
  else return false;
  return true;
}

let timerTelaAbas = null;
function redesenharDepoisDeOutraAba() {
  clearTimeout(timerTelaAbas);
  timerTelaAbas = setTimeout(() => { prepararVeiculos(); atualizarTela(); }, 50);
}
function observarOutrasAbas() {
  window.addEventListener("storage", (ev) => {
    if (ev.storageArea !== localStorage || !ev.key) return;
    const mudou = aoMudarEmOutraAba(ev.key, ev.newValue);
    if (mudou === undefined ? atualizarPreferencia(ev.key) : mudou) redesenharDepoisDeOutraAba();
  });
  MovixRegistro.definirReceptor((registros, prefs) => {       // confirmado por esta ou por outra aba
    const listas = aplicarConfirmados(registros), outras = prefs.filter((p) => lerChave(p.chave) !== p.texto && !(p.chave === CHAVE_TURNO || p.chave === CHAVE_TURNO_ENCERRADO));
    outras.forEach((p) => { try { if (p.texto === null) localStorage.removeItem(p.chave); else localStorage.setItem(p.chave, p.texto); MovixRegistro.marcar(p.chave, p.texto, p.v); atualizarPreferencia(p.chave); } catch (erro) { /* o registro tem */ } });
    if (listas || outras.length) redesenharDepoisDeOutraAba();
  });
  const aoVoltar = () => { if (!document.hidden && atualizarTudoDeOutrasAbas()) redesenharDepoisDeOutraAba(); };   // aba que ficou congelada
  document.addEventListener("visibilitychange", aoVoltar);
  window.addEventListener("pageshow", aoVoltar);
}

/* Na abertura: tira do texto das listas o que já estava excluído e descarta marcas que não têm mais uso. Uma exclusão ainda não
   enviada nunca é descartada; das outras ficam as últimas (a hora serve só para ordenar, nunca para decidir um conflito). */
function revisarMarcas() {
  try {
    NOMES_LISTAS().forEach((nome) => { textosLidos[nome] = undefined; atualizarDeOutrasAbas(nome); });     // confere tudo com o aparelho
    const semSync = localStorage.getItem("movix:sync") === null;       // sem sincronização não há exclusão a enviar: as marcas só servem às outras abas
    listarMarcas().filter((m) => m.nuvem || semSync).sort((a, b) => b.em - a.em).slice(MAX_MARCAS_ANTIGAS).forEach(esquecerMarca);
  } catch (erro) { /* ignora */ }
}
function esquecerMarca(m) {
  desmarcarExclusao(m.nome, m.id);
  const E = estados[m.nome], e = E && E.get(m.id);
  if (e && !e.s.length) E.delete(m.id);
}
const limparMarcas = () => { try { listarMarcas().forEach(esquecerMarca); } catch (erro) { /* ignora */ } };

function salvarDados(daNuvem) {
  if (gravarLista("movimentacoes", daNuvem === true)) return true;
  mostrarErro("Não foi possível salvar os dados neste navegador.");
  return false;
}

function carregarDados() {
  abrirLista("movimentacoes");                        // só itens com formato válido (protege contra dados corrompidos)
}

function registroValido(item) {
  return item
    && typeof item.id === "string"
    && (item.tipo === "ganho" || item.tipo === "despesa")
    && typeof item.descricao === "string"
    && typeof item.categoria === "string"
    && typeof item.valor === "number" && isFinite(item.valor)
    && typeof item.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.data);
}

/* ---------- 3.1 Proteção das operações de risco ---------- */
// Antes de operações que alteram muitos dados de uma vez (importar, remover cópias, restaurar), pede ao backup-local.js
// o snapshot independente (IndexedDB) e AGUARDA. Se não for possível criá-lo, o usuário decide explicitamente.
async function protegerAntes(origem, descricao) {
  try {
    if (typeof MovixBackup !== "undefined" && MovixBackup && typeof MovixBackup.protegerOperacao === "function") return (await MovixBackup.protegerOperacao(origem, descricao)) === true;
  } catch (erro) { /* cai na confirmação abaixo */ }
  return confirm("Não foi possível criar a cópia de segurança independente neste aparelho.\n\nSe continuar, esta operação será feita SEM essa cópia. Deseja continuar mesmo assim?");
}

/* ---------- 4. Cálculos ---------- */

// O que entra na conta do lucro: as movimentações e, com o PRO (negocio.js), a comissão, o custo do que foi vendido e o material usado no lugar do pagamento e da compra.
const doLucro = () => (typeof movimentosDoLucro === "function" ? movimentosDoLucro() : movimentacoes);

// Compras de estoque: saíram do caixa, mas não são despesa do lucro. Linha à parte onde a tela mostra o total de despesas de um período.
const comprasForaDoLucro = (inicio, fim) => (typeof totalComprasEstoque === "function" ? totalComprasEstoque(inicio, fim) : 0);
const ROTULO_COMPRAS = "Compras de estoque (fora do lucro)";

// Soma ganhos, despesas e lucro das movimentações entre duas datas (inclusive).
// Sem datas, soma tudo. Comparar textos AAAA-MM-DD funciona em ordem cronológica.
// despesas = só as PROFISSIONAIS (trabalho e veículo), para "lucro" manter o significado de sempre;
// pessoais = despesas pessoais; saldo (a "sobra") = lucro - pessoais.
function calcularTotais(inicio, fim) {
  let ganhos = 0;
  let despesas = 0;
  let pessoais = 0;

  doLucro().forEach(function (m) {
    if (inicio && m.data < inicio) return;
    if (fim && m.data > fim) return;
    if (m.tipo === "ganho") ganhos += m.valor;
    else if (ehDespesaPessoal(m)) pessoais += m.valor;
    else despesas += m.valor;
  });

  // Arredonda para evitar erros de ponto flutuante (ex.: 0.1 + 0.2)
  ganhos = Math.round(ganhos * 100) / 100;
  despesas = Math.round(despesas * 100) / 100;
  pessoais = Math.round(pessoais * 100) / 100;
  const lucro = Math.round((ganhos - despesas) * 100) / 100;
  const saldo = Math.round((lucro - pessoais) * 100) / 100;
  return { ganhos, despesas, lucro, pessoais, saldo };
}

// Descobre início e fim de hoje, da semana (segunda a domingo) e do mês
function obterPeriodos(hoje = new Date()) {

  const semanaInicio = new Date(hoje);
  const diasDesdeSegunda = (hoje.getDay() + 6) % 7; // segunda = 0
  semanaInicio.setDate(hoje.getDate() - diasDesdeSegunda);
  const semanaFim = new Date(semanaInicio);
  semanaFim.setDate(semanaInicio.getDate() + 6);

  const mesInicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const mesFim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);

  return [
    { nome: "Hoje", inicio: dataParaTexto(hoje), fim: dataParaTexto(hoje) },
    { nome: "Esta semana", inicio: dataParaTexto(semanaInicio), fim: dataParaTexto(semanaFim) },
    { nome: "Este mês", inicio: dataParaTexto(mesInicio), fim: dataParaTexto(mesFim) }
  ];
}

/* ---------- 5. Validação ---------- */

// Retorna uma mensagem de erro, ou "" se estiver tudo certo
function ehCategoriaManutencao(categoria) {
  return categoria === "Manutenção" || categoria === "Manutenção veicular";
}

function validarFormulario() {
  const descricao = campoDescricao.value.trim();
  const valor = parseFloat(campoValor.value);

  if (descricao === "" && pedeDescricao(campoCategoria.value)) return "Nesta categoria, diga o que foi na descrição.";
  if (tipoSelecionado() === "despesa" && soPelaGaragem(campoCategoria.value)) return "Despesas do veículo são registradas na Garagem.";
  if (!CATEGORIAS[tipoSelecionado()].includes(campoCategoria.value)) return "Escolha uma categoria.";
  if (!isFinite(valor) || !(arred(valor) > 0)) return "Informe um valor maior que zero.";
  if (campoData.value === "" || isNaN(new Date(campoData.value + "T00:00:00"))) return "Informe uma data válida.";
  return "";
}

function mostrarErro(texto) {
  toast(texto, true);
  mensagemErro.textContent = texto;
}

/* ---------- 6. Renderização ---------- */

// Preenche o select de categorias conforme o tipo escolhido
function atualizarCategorias() {
  const categoriaAnterior = campoCategoria.value;
  campoCategoria.innerHTML = "";
  const opcao = (nome) => { const o = document.createElement("option"); o.value = nome; o.textContent = nome; return o; };
  const grupoNoSelect = (g) => {
    const grupo = document.createElement("optgroup");
    grupo.label = g.nome;
    g.categorias.forEach((nome) => grupo.appendChild(opcao(nome)));
    campoCategoria.appendChild(grupo);
  };
  if (tipoSelecionado() === "despesa") {
    campoDescricao.placeholder = "Ex.: Almoço na rua";
    GRUPOS_DESPESA.forEach(function (g) {            // grupos Trabalho, Veículo e Pessoal (mesmas categorias de CATEGORIAS.despesa)
      grupoNoSelect({ nome: g.nome, categorias: g.categorias.filter((c) => !soPelaGaragem(c)) });   // as outras do veículo, só pela Garagem
    });
  } else {
    const visiveis = gruposDeReceitaDoPerfil();      // etapa 3: grupos de receita conforme a profissão
    GRUPOS_RECEITA.filter((g) => visiveis.includes(g.chave)).forEach(grupoNoSelect);
    const daProfissao = perfilProfissional && (PROFISSOES[perfilProfissional.profissao] || {}).exemplos;
    campoDescricao.placeholder = visiveis.includes("apps") ? "Ex.: Corridas da noite" : "Ex.: " + (daProfissao ? daProfissao[0] : "Corte e barba, unhas, atendimento");
  }
  // mantém a categoria escolhida só se ela ainda estiver na lista (um grupo escondido deixaria o campo vazio)
  const naLista = (c) => [...campoCategoria.options].some((o) => o.value === c);
  if (naLista(categoriaAnterior)) campoCategoria.value = categoriaAnterior;
  else {                                             // trocou o tipo ou acabou de abrir: começa na última categoria lançada à mão
    const ultima = maisRecentes(movimentacoes.filter((m) => m.tipo === tipoSelecionado() && !m.origem && naLista(m.categoria)))[0];
    if (ultima) campoCategoria.value = ultima.categoria;
  }
  ajustarRotuloDescricao();
}
function ajustarRotuloDescricao() { $("rotuloDescricao").textContent = rotuloDescricao(campoCategoria.value); }

// Abastecimento por litros (Garagem > Combustível): o KM inicial vem do último abastecimento ou do hodômetro; só o
// primeiro registro do veículo pede o KM de referência
function atualizarKmInicialAbastecimento() {
  const ultimo = extras.combustivel.filter((c) => c.veiculoId === veiculoAtivo).sort((a,b) => b.data.localeCompare(a.data) || b.kmFinal-a.kmFinal)[0];
  const kmInicialCampo = $("kmInicialCombDespesa");
  if (kmInicialCampo) {
    const referencia = ultimo ? ultimo.kmFinal : (extras.veiculos.find(v => v.id === veiculoAtivo)?.kmAtual || 0);
    if (referencia > 0 || kmInicialCampo.readOnly || kmInicialCampo.dataset.veiculo !== String(veiculoAtivo)) kmInicialCampo.value = referencia > 0 ? referencia : "";      // sem referência, quem digita é a pessoa: a tela refeita não apaga
    kmInicialCampo.dataset.veiculo = String(veiculoAtivo);
    kmInicialCampo.readOnly = referencia > 0;
    kmInicialCampo.closest("div").hidden = referencia > 0;
  }
}

// Abastecimento do veículo com o menor KM acima de km (exceto o registro "menos")
const proximoAbastecimento = (vid, km, menos) => extras.combustivel.filter((c) => c.veiculoId === vid && c.id !== menos && c.kmFinal > km).sort((a, b) => a.kmFinal - b.kmFinal)[0] || null;
// Um abastecimento entrou ou mudou no meio: o trecho seguinte passa a começar nele. Litros e valor pago não mudam
function mudarInicioDoTrecho(c, km) {
  const medida = medidaCombustivel(c);
  c.kmInicial = km;
  if (c.distancia !== undefined) c.distancia = arred(c.kmFinal - km);
  if (medida) c.consumo = arred((c.kmFinal - km) / medida.litros);
}
// Um abastecimento do meio vai sair: o trecho seguinte volta a começar onde ele começava, senão esses km sumiam do consumo.
// O primeiro do veículo não entra: o início dele é uma referência digitada, que pode ser o próprio erro
function seguinteDoExcluido(c) {
  const doVeiculo = extras.combustivel.filter((x) => x.veiculoId === c.veiculoId && x.id !== c.id);
  return doVeiculo.some((x) => x.kmFinal === c.kmInicial) && !doVeiculo.some((x) => x.kmFinal === c.kmFinal) ? doVeiculo.find((x) => x.kmInicial === c.kmFinal) || null : null;
}
function juntarTrechoSeguinte(id) {
  const c = extras.combustivel.find((x) => x.id === id), seguinte = c && seguinteDoExcluido(c);
  if (seguinte) mudarInicioDoTrecho(seguinte, c.kmInicial);
}
function avisoDoTrecho(c) {
  const s = seguinteDoExcluido(c);
  return s ? " O trecho do abastecimento seguinte, de " + formatarData(s.data) + ", passa a começar em " + formatarNumero(c.kmInicial) + " km." : "";
}
function obterKmInicialAbastecimento(kmFinal) {
  const anteriores = extras.combustivel.filter((c) => c.veiculoId === veiculoAtivo && c.kmFinal < kmFinal);
  const seguinte = proximoAbastecimento(veiculoAtivo, kmFinal), base = seguinte && seguinte.kmInicial < kmFinal ? seguinte.kmInicial : null;   // esquecido: cai dentro do trecho seguinte
  if (anteriores.length) return Math.max(...anteriores.map((c) => c.kmFinal), base === null ? 0 : base);
  if (base !== null) return base;
  const kmVeiculo = extras.veiculos.find((v) => v.id === veiculoAtivo)?.kmAtual || 0;
  if (kmVeiculo > 0 && kmVeiculo < kmFinal) return kmVeiculo;
  const informado = Number($("kmInicialCombDespesa")?.value);
  return $("kmInicialCombDespesa")?.value.trim() !== "" && Number.isFinite(informado) && informado >= 0 && informado < kmFinal ? informado : null;
}

// Atualiza os 3 cards do topo
function renderizarDashboard() {
  const total = calcularTotais();
  document.getElementById("totalGanhos").textContent = formatarMoeda(total.ganhos);
  document.getElementById("totalDespesas").textContent = formatarMoeda(total.despesas);
  document.getElementById("totalLucro").textContent = formatarMoeda(total.lucro);
  document.querySelector(".card-lucro").classList.toggle("negativo", total.lucro < 0);
  const r = situacaoDosGanhos(total.ganhos);
  $("totalRecebido").textContent = formatarMoeda(r.recebido);
  $("totalPendente").textContent = formatarMoeda(r.aReceber);
  $("notaRecebido").textContent = "Recebido e a receber são partes dos ganhos: o lucro produzido conta os dois, mesmo antes de o dinheiro entrar."
    + (r.desativadas > 0 ? " Há ainda " + formatarMoeda(r.desativadas) + " de saldo em fonte desativada, fora dos dois valores." : "")
    + (typeof textoDoLucro === "function" ? textoDoLucro() : "");
  document.querySelectorAll(".card strong").forEach((e) => { const n = e.textContent.length; e.classList.toggle("valor-longo", n > 11); e.classList.toggle("valor-enorme", n > 14); });
  const pessoal = document.getElementById("resumoPessoal");          // só aparece quando há despesas pessoais
  if (pessoal) {
    pessoal.hidden = !(total.pessoais > 0);
    pessoal.textContent = total.pessoais > 0 ? "Despesas pessoais: " + formatarMoeda(total.pessoais) + " • Sobra depois delas: " + formatarMoeda(total.saldo) : "";
  }
}

// Cria uma linha do relatório (ex.: "Ganhos ........ R$ 100,00")
function criarLinhaRelatorio(classe, rotulo, valor) {
  const p = document.createElement("p");
  p.className = classe;
  const nome = document.createElement("span");
  nome.textContent = rotulo;
  const numero = document.createElement("span");
  numero.textContent = formatarMoeda(valor);
  p.append(nome, numero);
  return p;
}

// Desenha o resumo de hoje, semana e mês
function renderizarRelatorio() {
  areaRelatorio.innerHTML = "";
  obterPeriodos().forEach(function (periodo) {
    const totais = calcularTotais(periodo.inicio, periodo.fim);
    const bloco = document.createElement("div");
    bloco.className = "periodo";
    const titulo = document.createElement("h3");
    titulo.textContent = periodo.nome;
    bloco.append(
      titulo,
      criarLinhaRelatorio("g", "Ganhos", totais.ganhos),
      criarLinhaRelatorio("d", "Despesas", totais.despesas),
      criarLinhaRelatorio("l", "Lucro produzido", totais.lucro)
    );
    if (totais.pessoais > 0) bloco.append(criarLinhaRelatorio("d", "Despesas pessoais", totais.pessoais), criarLinhaRelatorio("l", "Sobra", totais.saldo));
    const compras = comprasForaDoLucro(periodo.inicio, periodo.fim);
    if (compras > 0) bloco.append(criarLinhaRelatorio("d", ROTULO_COMPRAS, compras));
    areaRelatorio.appendChild(bloco);
  });
}

// Desenha a lista de movimentações (mais recentes primeiro), em partes: o app abre rápido mesmo com milhares de registros
const HISTORICO_INICIO = 10, HISTORICO_PARTE = 50;
let historicoVisivel = HISTORICO_INICIO;
function mostrarMaisHistorico() {
  const antes = historicoVisivel;
  historicoVisivel += HISTORICO_PARTE;
  renderizarHistorico();
  const primeiro = listaHistorico.querySelectorAll(".item")[antes]?.querySelector("button");
  if (primeiro) primeiro.focus();                      // quem usa teclado ou leitor de tela continua de onde estava
}

/* As outras listas (atendimentos, turnos, abastecimentos...) também vêm em partes: nada fica escondido e a tela não cresce sem fim.
   O que a pessoa já abriu continua aberto quando a lista é redesenhada (editar, excluir, sincronizar). */
const LISTA_INICIO = 10, LISTA_PARTE = 20;
const listaVisivel = new WeakMap();
function emPartes(ul, itens, criar, inicio = LISTA_INICIO) {
  let mostrados = 0;
  const mais = el("li", "mais-historico"), contagem = el("p", "dica"), botao = el("button", "btn-secundario", "Mostrar mais");
  botao.type = "button";
  contagem.setAttribute("role", "status");
  mais.append(contagem, botao);
  const mostrarAte = (n) => {
    itens.slice(mostrados, n).forEach((x) => { const li = criar(x); if (mais.parentNode === ul) ul.insertBefore(li, mais); else ul.append(li); });
    mostrados = Math.min(n, itens.length);
    contagem.textContent = "Mostrando " + mostrados + " de " + itens.length + ".";
    if (mostrados >= itens.length) mais.remove(); else if (mais.parentNode !== ul) ul.append(mais);
  };
  botao.addEventListener("click", () => {
    const antes = mostrados;
    listaVisivel.set(ul, antes + LISTA_PARTE);
    mostrarAte(antes + LISTA_PARTE);
    const primeiro = ul.children[antes] && ul.children[antes].querySelector("button");
    if (primeiro) primeiro.focus();
  });
  mostrarAte(listaVisivel.get(ul) || inicio);
}

/* Listas com campo dentro (Cofrinho, Recebimentos, serviços prontos, contas para lançar) são refeitas quando chega algo da nuvem ou de outra janela, muitas vezes com a
   pessoa no meio da digitação. O campo com data-rascunho (um nome por registro) volta com o que já tinha, o cursor no mesmo lugar e o teclado aberto. */
const textoCru = (c) => (c.tagName === "INPUT" ? valorNativo.get.call(c) : c.value);      // como está na tela: "12," ainda não é um número
const camposComRascunho = (box) => [...box.querySelectorAll("[data-rascunho]")];
function manterDigitado(box, desenhar) {
  const ativo = document.activeElement, antes = camposComRascunho(box).map((c) => ({ c, chave: c.dataset.rascunho, texto: textoCru(c), foco: c === ativo, de: c.type === "text" ? c.selectionStart : null, ate: c.type === "text" ? c.selectionEnd : null }));
  desenhar();
  if (!antes.length) return;
  const agora = new Map(camposComRascunho(box).map((c) => [c.dataset.rascunho, c]));
  antes.forEach(({ c, chave, texto, foco, de, ate }) => {
    const novo = agora.get(chave);
    if (!novo || novo === c) return;
    if (c.type === "checkbox") novo.checked = c.checked;
    else if ((texto !== "" || novo.value !== "") && (novo.tagName !== "SELECT" || [...novo.options].some((o) => o.value === texto))) {
      if (novo.tagName === "INPUT") valorNativo.set.call(novo, texto); else novo.value = texto;
      if (typeof novo.aoVoltar === "function") novo.aoVoltar();
    }
    if (!foco) return;
    novo.dataset.voltou = "1";                         // conforto.js não seleciona tudo: a próxima tecla apagaria o que já foi digitado
    novo.focus({ preventScroll: true });
    delete novo.dataset.voltou;
    if (de !== null) novo.setSelectionRange(de, ate);
  });
}
// Campo que mostra uma configuração gravada: só acompanha a gravação enquanto a pessoa não mexeu nele
function acompanharGravado(campo, valor) {
  const v = String(valor), intocado = campo.dataset.posto === undefined || campo.value === campo.dataset.posto;
  if (campo !== document.activeElement && intocado) campo.value = v;
  if (campo.value.trim() === v) campo.dataset.posto = campo.value;
}

/* Procurar no histórico: texto, ganho ou despesa e mês. Vale só enquanto o app está aberto e não muda nenhum registro nem total. */
const FILTROS_A_PARTIR_DE = 6;                         // com poucas movimentações, a lista já se lê de uma vez
const filtroHistorico = { texto: "", tipo: "", mes: "", categoria: "" };
const semAcento = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const dataDoTexto = (t) => { const [a, m, d] = t.split("-").map(Number); return new Date(a, m - 1, d); };
// "Hoje, 26/12/2026", "Ontem, 25/12/2026", "Quinta, 24/12/2026"
function nomeDoDia(data) {
  const [a, m, d] = data.split("-").map(Number), hoje = new Date(), ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  const nome = data === dataParaTexto(hoje) ? "Hoje" : data === dataParaTexto(ontem) ? "Ontem" : ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][new Date(a, m - 1, d).getDay()];
  return nome + ", " + formatarData(data);
}
const nomeDoMesHistorico = (m) => { const [ano, mes] = m.split("-").map(Number), t = new Date(ano, mes - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
function filtrarHistorico(lista, filtro) {
  const palavras = semAcento(filtro.texto).replace(/r\$/g, " ").split(/\s+/).filter(Boolean);
  return lista.filter((m) => {
    if ((filtro.tipo && m.tipo !== filtro.tipo) || (filtro.mes && m.data.slice(0, 7) !== filtro.mes) || (filtro.categoria && m.categoria !== filtro.categoria)) return false;
    if (!palavras.length) return true;
    const valor = Number(m.valor).toFixed(2), alvo = semAcento([m.descricao, m.categoria, formatarData(m.data), formatarMoeda(m.valor), valor, valor.replace(".", ",")].join(" "));
    return palavras.every((p) => alvo.includes(p));
  });
}
function atualizarFiltrosHistorico() {
  const meses = [...new Set(movimentacoes.map((m) => m.data.slice(0, 7)))].sort().reverse(), seletor = $("filtroMesHistorico");
  if (filtroHistorico.mes && !meses.includes(filtroHistorico.mes)) filtroHistorico.mes = "";      // o último registro daquele mês foi excluído
  if ([...seletor.options].slice(1).map((o) => o.value).join() !== meses.join()) {
    seletor.length = 1;
    meses.forEach((m) => { const o = el("option", "", nomeDoMesHistorico(m)); o.value = m; seletor.append(o); });
  }
  seletor.value = filtroHistorico.mes;
  const categorias = [...new Set(movimentacoes.filter((m) => !filtroHistorico.tipo || m.tipo === filtroHistorico.tipo).map((m) => m.categoria))].sort((a, b) => a.localeCompare(b, "pt-BR")), porCategoria = $("filtroCategoriaHistorico");
  if (filtroHistorico.categoria && !categorias.includes(filtroHistorico.categoria)) filtroHistorico.categoria = "";
  if ([...porCategoria.options].slice(1).map((o) => o.value).join("|") !== categorias.join("|")) {
    porCategoria.length = 1;
    categorias.forEach((c) => { const o = el("option", "", c); o.value = c; porCategoria.append(o); });
  }
  porCategoria.value = filtroHistorico.categoria;
  $("filtroTipoHistorico").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tipo === filtroHistorico.tipo)));
  const ativo = Boolean(filtroHistorico.texto.trim() || filtroHistorico.tipo || filtroHistorico.mes || filtroHistorico.categoria);
  $("filtrosHistorico").hidden = movimentacoes.length < FILTROS_A_PARTIR_DE && !ativo;
  return ativo;
}
function mudarFiltroHistorico(parte) {
  Object.assign(filtroHistorico, parte);
  historicoVisivel = HISTORICO_INICIO;
  renderizarHistorico();
}
function limparFiltroHistorico() {
  $("buscaHistorico").value = "";
  mudarFiltroHistorico({ texto: "", tipo: "", mes: "", categoria: "" });
  $("buscaHistorico").focus({ preventScroll: true });
}
function iniciarFiltrosHistorico() {
  $("buscaHistorico").addEventListener("input", (ev) => mudarFiltroHistorico({ texto: ev.target.value }));
  $("filtroMesHistorico").addEventListener("change", (ev) => mudarFiltroHistorico({ mes: ev.target.value }));
  $("filtroCategoriaHistorico").addEventListener("change", (ev) => mudarFiltroHistorico({ categoria: ev.target.value }));
  $("filtroTipoHistorico").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) mudarFiltroHistorico({ tipo: b.dataset.tipo }); });
  $("btnLimparFiltroHistorico").addEventListener("click", limparFiltroHistorico);
}

/* Partes que recolhem (details.recolher): no celular começam fechadas, para a tela caber em menos rolagem; no computador, abertas,
   menos os formulários de cadastro (.recolher-form), que só tomariam espaço. */
function abrirRecolhido(id) { for (let d = $(id).closest("details"); d; d = d.parentElement.closest("details")) d.open = true; }
function iniciarRecolhidos() {
  if (window.matchMedia && window.matchMedia("(min-width: 900px)").matches) document.querySelectorAll("details.recolher:not(.recolher-form)").forEach((d) => { d.open = true; });
}

function renderizarHistorico() {
  const filtrando = atualizarFiltrosHistorico(), achadas = filtrando ? filtrarHistorico(movimentacoes, filtroHistorico) : movimentacoes;
  $("maisHistorico").hidden = achadas.length <= historicoVisivel;
  $("contagemHistorico").textContent = "Mostrando " + Math.min(historicoVisivel, achadas.length) + " de " + achadas.length + " movimentações.";
  $("filtroAtivoHistorico").hidden = !filtrando;
  if (filtrando) {
    const soma = (tipo) => arred(achadas.reduce((s, m) => s + (m.tipo === tipo ? m.valor : 0), 0));
    const partes = [achadas.length === 1 ? "1 movimentação" : achadas.length + " movimentações"];
    ["ganho", "despesa"].forEach((t) => { if (achadas.some((m) => m.tipo === t)) partes.push((t === "ganho" ? "ganhos " : "despesas ") + formatarMoeda(soma(t))); });
    $("resumoFiltroHistorico").textContent = partes.join(" • ");
  }
  listaHistorico.innerHTML = "";

  if (movimentacoes.length === 0) {
    const vazio = document.createElement("li");
    vazio.className = "vazio";
    vazio.textContent = "Nenhuma movimentação ainda. Registre a primeira!";
    listaHistorico.appendChild(vazio);
    return;
  }

  if (achadas.length === 0) return void listaHistorico.appendChild(el("li", "vazio", "Nada encontrado com essa busca."));

  const ordenadas = achadas.slice().sort(function (a, b) {
    return b.data.localeCompare(a.data) || b.id.localeCompare(a.id);
  });

  let diaAtual = "";
  const somaDoDia = {};
  achadas.forEach((m) => { const d = somaDoDia[m.data] || (somaDoDia[m.data] = { ganho: 0, despesa: 0 }); d[m.tipo] = arred(d[m.tipo] + m.valor); });
  ordenadas.slice(0, historicoVisivel).forEach(function (m) {
    if (m.data !== diaAtual) {                         // um título por dia, com o que entrou e saiu nele
      diaAtual = m.data;
      const dia = el("li", "dia-historico"), somas = el("span", "dia-somas");
      if (somaDoDia[m.data].ganho) somas.append(el("span", "g", "+ " + formatarMoeda(somaDoDia[m.data].ganho)));
      if (somaDoDia[m.data].despesa) somas.append(el("span", "d", "- " + formatarMoeda(somaDoDia[m.data].despesa)));
      dia.append(el("h4", "", nomeDoDia(m.data)), somas);
      listaHistorico.append(dia);
    }
    const item = document.createElement("li");
    item.className = "item " + m.tipo;

    const info = document.createElement("div");
    info.className = "info";
    const titulo = document.createElement("strong");
    titulo.textContent = m.descricao;
    const detalhe = document.createElement("small");
    detalhe.append(m.categoria === m.descricao ? (m.tipo === "ganho" ? "Ganho" : "Despesa") : m.categoria, m.origem && m.origem.tipo === "comissao" ? " • conta no lucro no dia do atendimento" : m.tipo === "despesa" && m.origem && m.origem.tipo === "produto" && registroLigado(m) ? " • fora do lucro: o custo conta na venda ou no uso" : "");
    info.append(titulo, detalhe);

    const valor = document.createElement("span");
    valor.className = "valor";
    valor.textContent = (m.tipo === "ganho" ? "+ " : "- ") + formatarMoeda(m.valor);

    const botao = document.createElement("button");
    botao.className = "btn-excluir";
    botao.type = "button";
    botao.textContent = "Excluir";
    botao.setAttribute("aria-label", "Excluir " + m.descricao);
    botao.dataset.id = m.id;

    item.append(info, valor, botao);
    if (!m.origem || m.origem.tipo !== "estimativa") {
      const editar = el("button", "btn-editar", "Editar");
      editar.type = "button";
      editar.setAttribute("aria-label", "Editar " + m.descricao);
      editar.addEventListener("click", () => editarMovimentacao(m.id));
      item.classList.add("tem-editar");
      item.insertBefore(editar, botao);
    }
    if (!m.origem) {                                   // o que veio da Garagem, da Jornada ou dos Serviços se repete lá
      const repetir = el("button", "btn-editar btn-repetir", "Repetir");
      repetir.type = "button";
      repetir.setAttribute("aria-label", "Repetir " + m.descricao);
      repetir.addEventListener("click", () => repetirMovimentacao(m.id));
      item.classList.add("tem-repetir");
      item.insertBefore(repetir, botao.previousElementSibling);
    }
    listaHistorico.appendChild(item);
  });
}

// Preenche "Nova movimentação" com os dados de uma anterior e a data de hoje. Só registra quando a pessoa confirmar.
function repetirMovimentacao(id) {
  const m = movimentacoes.find((x) => x.id === id);
  if (!m) return;
  form.querySelector('input[name="tipo"][value="' + m.tipo + '"]').checked = true;
  atualizarCategorias(); renderizarAtalhosMov();       // os atalhos são do tipo escolhido: um de ganho numa despesa entraria com o sinal trocado
  campoDescricao.value = m.descricao === m.categoria ? "" : m.descricao;
  const temCategoria = [...campoCategoria.options].some((o) => o.value === m.categoria);
  if (temCategoria) campoCategoria.value = m.categoria;
  ajustarRotuloDescricao();
  campoValor.value = m.valor;
  campoData.value = dataParaTexto(new Date());
  mostrarErro("");
  form.scrollIntoView({ block: "center" });
  campoValor.focus({ preventScroll: true });
  campoValor.select();
  toast(temCategoria ? "Confira o valor e toque em Registrar." : "Confira a categoria e o valor e toque em Registrar.");
}

// Os registros à mão que mais se repetem nos últimos 90 dias, a um toque, já com o último valor. Só preenche: quem registra é a pessoa
function maisRegistrados(tipo, hoje = dataParaTexto(new Date())) {
  const desde = deslocar(hoje, -90), grupos = new Map(), naLista = new Set([...campoCategoria.options].map((o) => o.value));
  maisRecentes(movimentacoes.filter((m) => m.tipo === tipo && !m.origem && m.data >= desde && naLista.has(m.categoria))).forEach((m) => {
    const chave = semAcento(m.descricao).trim() + "|" + m.categoria, g = grupos.get(chave) || { m, vezes: 0 };
    g.vezes++; grupos.set(chave, g);
  });
  return [...grupos.values()].filter((g) => g.vezes >= 3).sort((a, b) => b.vezes - a.vezes).slice(0, 3).map((g) => g.m);
}
function renderizarAtalhosMov() {
  const box = $("atalhosMov"), lista = maisRegistrados(tipoSelecionado());
  box.hidden = !lista.length;
  box.replaceChildren(...lista.map((m) => {
    const b = el("button", "", m.descricao);
    b.type = "button";
    b.setAttribute("aria-label", "Preencher com " + m.descricao + ", " + formatarMoeda(m.valor));
    b.addEventListener("click", () => {
      campoCategoria.value = m.categoria; ajustarRotuloDescricao();
      campoDescricao.value = m.descricao === m.categoria ? "" : m.descricao;
      campoValor.value = m.valor;
      mostrarErro("");
      campoValor.focus(); campoValor.select();
    });
    return b;
  }));
}

/* Resumo do período em texto, para mandar ou guardar. Só os números do trabalho: despesa pessoal nunca entra na mensagem. */
function periodoDoResumo(qual, hoje = new Date()) {
  if (qual === "mespassado") return { nome: "Mês passado", inicio: dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)), fim: dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth(), 0)) };
  if (qual === "anopassado") return { nome: "Ano passado", inicio: (hoje.getFullYear() - 1) + "-01-01", fim: (hoje.getFullYear() - 1) + "-12-31" };
  if (qual === "ano") return { nome: "Este ano", inicio: hoje.getFullYear() + "-01-01", fim: dataParaTexto(hoje) };
  const p = obterPeriodos()[Number(qual)], dia = dataParaTexto(hoje);
  return { ...p, fim: p.fim > dia ? dia : p.fim };
}
function mensagemDoResumo(qual) {
  const p = periodoDoResumo(qual), t = calcularTotais(p.inicio, p.fim), curta = (d) => formatarData(d).slice(0, 5), mes = nomeDoMesHistorico(p.inicio.slice(0, 7)).toLowerCase();
  const titulo = qual === "0" ? "Resumo de hoje, " + formatarData(p.inicio) : qual === "1" ? "Resumo da semana, " + curta(p.inicio) + " a " + curta(p.fim) : /^ano/.test(qual) ? "Resumo de " + p.inicio.slice(0, 4) + (qual === "ano" ? ", até " + curta(p.fim) : "") : "Resumo de " + mes + (qual === "2" ? ", até " + curta(p.fim) : "");
  const atendimentos = extras.atendimentos.filter((a) => a.data >= p.inicio && a.data <= p.fim).length, turnos = extras.turnos.filter((x) => x.data >= p.inicio && x.data <= p.fim).length;
  return ["*" + titulo + "*", "Ganhos: " + formatarMoeda(t.ganhos), "Despesas do trabalho: " + formatarMoeda(t.despesas), "Lucro: " + formatarMoeda(t.lucro),
    atendimentos ? "Atendimentos: " + atendimentos : "", turnos ? "Turnos: " + turnos : ""].filter(Boolean).join("\n");
}
function mostrarResumoParaEnviar() { $("resumoPrevia").textContent = mensagemDoResumo($("resumoPeriodo").value).replace(/\*/g, ""); }
function iniciarResumoParaEnviar() {
  $("resumoPeriodo").addEventListener("change", mostrarResumoParaEnviar);
  $("btnResumoCopiar").addEventListener("click", () => copiarParaColar(mensagemDoResumo($("resumoPeriodo").value), "Resumo copiado!"));
  $("btnResumoEnviar").addEventListener("click", () => window.open("https://wa.me/?text=" + paraLink(mensagemDoResumo($("resumoPeriodo").value)), "_blank", "noopener"));
}

// Abre "Nova movimentação" com um ganho preenchido (Frete). Só registra quando a pessoa confirmar.
function prepararGanho({ descricao, categoria, valor }) {
  form.querySelector('input[name="tipo"][value="ganho"]').checked = true;
  atualizarCategorias(); renderizarAtalhosMov();
  const existe = [...campoCategoria.options].some((o) => o.value === categoria);
  campoCategoria.value = existe ? categoria : "Outros";
  ajustarRotuloDescricao();
  campoDescricao.value = descricao; campoValor.value = valor; campoData.value = dataParaTexto(new Date());
  mostrarErro("");
  location.hash = "#/financeiro";
  setTimeout(() => form.scrollIntoView({ block: "center" }), 60);
  toast("Confira e toque em Registrar.");
}

// Atualiza tudo de uma vez após qualquer mudança
function atualizarTela() {
  renderizarDashboard();
  renderizarRelatorio();
  renderizarHistorico();
  renderizarMeta();
  atualizarExtras();
  renderizarAtalhosMov();
  mostrarResumoParaEnviar();
}

/* Virada do dia com o app aberto (comum no celular, que não fecha a página): os totais de "hoje" recomeçam e as datas que o próprio app tinha
   posto passam para o dia novo. Não muda a data que a pessoa escolheu nem um formulário começado. A Agenda cuida da dela (agenda.js). */
let diaNaTela = dataParaTexto(new Date());
const DATAS_DE_HOJE = [["data", ["descricao", "valor"]], ["dataCombustivel", ["kmFinal"]], ["dataManut", ["descManut", "valorManut"]], ["dataTurno", ["ganhosTurno", "entregasTurno", "kmTurno"]],
  ["dataAbastecimento", ["litrosCombDespesa", "valorAbastecimento"]], ["despVeicData", ["despVeicDescricao", "despVeicValor"]], ["pagData", ["pagValor", "pagObs"]], ["fonteInicio", ["fonteNome"]],
  ["movProdData", ["movProdQtd"]], ["pagComData", []], ["atendData", ["atendNome", "atendObs", "atendDesconto"]]];
function acompanharViradaDoDia() {
  const hoje = dataParaTexto(new Date()), antes = diaNaTela;
  if (hoje === antes || document.hidden) return;
  diaNaTela = hoje;
  const comecado = (id, campos) => {
    if (id === "dataTurno" && prefillTurno) return true;
    if (id === "pagComData") return $("pagComValor").value !== valorSugeridoComissao;
    if (id !== "atendData") return campos.some((c) => $(c).value.trim() !== "");
    if (atendimentoFeito !== null && atendimentoFeito === conteudoAtendimento()) return false;      // já registrado: o que ficou na tela é só o último
    return Boolean($("atendCliente").value || horarioEmRegistro || orcamentoNoAtendimento) || campos.some((c) => $(c).value.trim() !== "");
  };
  DATAS_DE_HOJE.forEach(([id, campos]) => { if ($(id) && $(id).value === antes && !comecado(id, campos)) $(id).value = hoje; });
  if (atendimentoFeito !== null) liberarAtendimento();
  atualizarTela();
}

/* ---------- 6.0 Meta semanal ---------- */

const CHAVE_META = "motograna:metaSemanal";
let metaSemanal = 0; // 0 = sem meta definida

function carregarMeta() {
  try {
    const valor = parseFloat(localStorage.getItem(CHAVE_META));
    metaSemanal = isFinite(valor) && valor > 0 ? valor : 0;
  } catch (erro) {
    metaSemanal = 0;
  }
}

async function aoSalvarMeta() {
  const campo = document.getElementById("campoMeta");
  const aviso = document.getElementById("mensagemMeta");
  const texto = campo.value.trim();
  const valor = texto === "" ? 0 : parseFloat(texto);

  if (!isFinite(valor) || valor < 0) {
    aviso.textContent = "Informe um valor válido para a meta.";
    aviso.classList.add("erro-msg");
    return;
  }

  const nova = Math.round(valor * 100) / 100;
  const falha = await salvarPreferencia(CHAVE_META, nova > 0 ? String(nova) : null);
  if (falha) {
    aviso.textContent = falha;
    aviso.classList.add("erro-msg");
    toast(falha, true);
    return;
  }
  metaSemanal = nova;

  aviso.classList.remove("erro-msg");
  aviso.textContent = metaSemanal > 0 ? "Meta salva!" : "Meta removida.";
  toast(aviso.textContent);
  renderizarMeta();
  renderizarAlertas();
}

/* Meta sugerida: a média do lucro das últimas 8 semanas (ou 6 meses) completas, com 10% a mais, em dezenas cheias.
   Conta desde o primeiro registro. Só preenche o campo: a meta vale quando a pessoa salva. */
function sugestaoDeMeta(mensal, hoje = new Date()) {
  const primeira = movimentacoes.reduce((d, m) => (m.data < d ? m.data : d), "9999"), lucros = [];
  for (let n = 1; n <= (mensal ? 6 : 8); n++) {
    const segunda = deslocar(dataParaTexto(hoje), -((hoje.getDay() + 6) % 7) - 7 * n);
    const [ini, fim] = mensal ? [new Date(hoje.getFullYear(), hoje.getMonth() - n, 1), new Date(hoje.getFullYear(), hoje.getMonth() - n + 1, 0)].map(dataParaTexto) : [segunda, deslocar(segunda, 6)];
    if (primeira > ini) break;                         // a primeira semana incompleta puxaria a média para baixo
    lucros.push(calcularTotais(ini, fim).lucro);
  }
  if (lucros.length < 2) return null;
  const media = arred(lucros.reduce((s, x) => s + x, 0) / lucros.length);
  return { media, quantos: lucros.length, meta: media > 0 ? Math.ceil(arred(media * 1.1) / 10) * 10 : 0 };
}
function aoSugerirMeta(mensal) {
  const s = sugestaoDeMeta(mensal), campo = $(mensal ? "campoMetaMensal" : "campoMeta"), msg = mensal ? "mensagemMetaMensal" : "mensagemMeta", nome = mensal ? "meses" : "semanas";
  if (!s) return aviso(msg, "Ainda não dá para calcular: preciso de " + (mensal ? "dois meses completos" : "duas semanas completas") + " de registros.", true);
  if (!s.meta) return aviso(msg, (mensal ? "Nos últimos " : "Nas últimas ") + s.quantos + " " + nome + " saiu mais do que entrou, então não tenho uma média para sugerir.", true);
  campo.value = s.meta;
  aviso(msg, "Sua média é de " + formatarMoeda(s.media) + (mensal ? " por mês" : " por semana") + ". Sugeri cerca de 10% a mais: confira e toque em Salvar meta.", false);
}

// Mostra o progresso do lucro da semana em relação à meta
function renderizarMeta() {
  const area = document.getElementById("progressoMeta");
  if (metaSemanal <= 0) {
    area.hidden = true;
    return;
  }
  area.hidden = false;

  const semana = obterPeriodos()[1];
  const lucro = calcularTotais(semana.inicio, semana.fim).lucro;
  const falta = Math.round((metaSemanal - lucro) * 100) / 100;
  const percentual = Math.max(0, Math.min(100, (lucro / metaSemanal) * 100));

  document.getElementById("barraMeta").style.width = percentual + "%";

  const textoProgresso = document.getElementById("textoProgresso");
  const textoDiario = document.getElementById("textoDiario");

  if (falta <= 0) {
    textoProgresso.textContent = "Meta batida! 🎉 Lucro da semana: " + formatarMoeda(lucro) +
      " de " + formatarMoeda(metaSemanal) + ".";
    textoDiario.textContent = "Parabéns pelo esforço! Tudo que vier agora é a mais.";
  } else {
    textoProgresso.textContent = Math.floor(percentual) + "% da meta • faltam " + formatarMoeda(falta) +
      " (lucro de " + formatarMoeda(lucro) + " em " + formatarMoeda(metaSemanal) + ").";
    // Dias que ainda restam na semana, contando hoje (semana vai de segunda a domingo)
    const diasRestantes = 7 - ((new Date().getDay() + 6) % 7);
    const porDia = falta / diasRestantes;
    textoDiario.textContent = "Para chegar lá: cerca de " + formatarMoeda(porDia) +
      (diasRestantes === 1 ? " de lucro hoje, o último dia da semana." : " de lucro por dia nos próximos " + diasRestantes + " dias.");
  }
}

/* ---------- 6.05 Palavra de incentivo ---------- */

// Textos baseados na tradução Almeida (domínio público)
const VERSICULOS = [
  { texto: "Posso todas as coisas em Cristo que me fortalece.", ref: "Filipenses 4:13" },
  { texto: "O Senhor guardará a tua saída e a tua entrada, desde agora e para sempre.", ref: "Salmos 121:8" },
  { texto: "Entrega ao Senhor as tuas obras, e teus pensamentos serão estabelecidos.", ref: "Provérbios 16:3" },
  { texto: "Esforça-te, e tem bom ânimo; o Senhor teu Deus é contigo, por onde quer que andares.", ref: "Josué 1:9" },
  { texto: "Tudo quanto fizerdes, fazei-o de coração, como ao Senhor, e não aos homens.", ref: "Colossenses 3:23" },
  { texto: "A mão dos diligentes enriquece.", ref: "Provérbios 10:4" },
  { texto: "Não nos cansemos de fazer o bem, porque a seu tempo ceifaremos, se não desfalecermos.", ref: "Gálatas 6:9" },
  { texto: "Não temas, porque eu sou contigo; eu te fortaleço, e te ajudo.", ref: "Isaías 41:10" },
  { texto: "Aos seus anjos dará ordem a teu respeito, para te guardarem em todos os teus caminhos.", ref: "Salmos 91:11" },
  { texto: "Entrega o teu caminho ao Senhor; confia nele, e ele o fará.", ref: "Salmos 37:5" }
];

let indiceVersiculo = 0;

// Escolhe um versículo diferente a cada dia (mesmo ao recarregar a página)
function indiceDoDia() {
  const agora = new Date();
  const diasDesde1970 = Math.floor((agora.getTime() - agora.getTimezoneOffset() * 60000) / 86400000);
  return diasDesde1970 % VERSICULOS.length;
}

function renderizarVersiculo() {
  const v = VERSICULOS[indiceVersiculo];
  document.getElementById("textoVersiculo").textContent = "“" + v.texto + "”";
  document.getElementById("refVersiculo").textContent = v.ref;
}

function proximoVersiculo() {
  indiceVersiculo = (indiceVersiculo + 1) % VERSICULOS.length;
  renderizarVersiculo();
}

/* ---------- 6.1 Backup (exportar / importar) ---------- */

function mostrarAvisoBackup(texto, ehErro) {
  toast(texto, ehErro);
  const aviso = document.getElementById("mensagemBackup");
  aviso.textContent = texto;
  aviso.classList.toggle("erro-msg", Boolean(ehErro));
}

// Monta o pacote completo de dados (usado no backup e na sincronização)
const CHAVE_ULTIMO_BACKUP = "movix:ultimo-backup";      // "AAAA-MM-DD" do último arquivo exportado neste aparelho
function anotarBackup() { try { localStorage.setItem(CHAVE_ULTIMO_BACKUP, dataParaTexto(new Date())); } catch (erro) { /* só informativo */ } mostrarUltimoBackup(); renderizarAlertas(); }
function mostrarUltimoBackup() {
  let d = null; try { d = localStorage.getItem(CHAVE_ULTIMO_BACKUP); } catch (erro) { /* ignora */ }
  $("ultimoBackup").textContent = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? "Último arquivo gerado neste aparelho: " + formatarData(d) + "." : "Nenhum arquivo gerado neste aparelho ainda.";
}
const textoBackupFeito = () => "Backup exportado com " + movimentacoes.length + (movimentacoes.length === 1 ? " movimentação." : " movimentações.");
function montarPacoteBackup() {
  // Remuneração é uma configuração local (não altera turnos antigos), mas precisa
  // acompanhar o backup exportado para não se perder ao trocar/restaurar aparelho.
  return { app: "Movix", versao: 2, movimentacoes, metaSemanal, combustivel: extras.combustivel, estimativas: extras.estimativas, manutencoes: extras.manutencoes, turnos: extras.turnos, objetivos: extras.objetivos, veiculos: extras.veiculos, servicos: extras.servicos, atendimentos: extras.atendimentos, clientes: extras.clientes, fontes: extras.fontes, turnoFontes: extras.turnoFontes, pagamentosFonte: extras.pagamentosFonte, produtos: extras.produtos, movimentosProduto: extras.movimentosProduto, profissionais: extras.profissionais, pagamentosComissao: extras.pagamentosComissao, agenda: extras.agenda, contas: extras.contas, orcamentos: extras.orcamentos, fidelidade: programaSalvo ? { ...programaFidelidade } : null, metaMensal, remuneracao: { ...remuneracao }, perfil: perfilProfissional ? { ...perfilProfissional, modulos: { ...perfilProfissional.modulos } } : null };
}

// Baixa um arquivo .json com todas as movimentações
async function exportarBackup() {
  if (movimentacoes.length === 0 && !temDadosExtras()) {
    mostrarAvisoBackup("Não há movimentações para exportar.", true);
    return;
  }

  const pacote = montarPacoteBackup();
  const conteudo = JSON.stringify(pacote, null, 2);
  const nomeArquivo = "movix-backup-" + dataParaTexto(new Date()) + ".json";
  const capacitor = window.Capacitor;

  // Exportação nativa pelo seletor de documentos do Android.
  if (
    capacitor &&
    typeof capacitor.isNativePlatform === "function" &&
    capacitor.isNativePlatform() &&
    typeof capacitor.getPlatform === "function" &&
    capacitor.getPlatform() === "android"
  ) {
    try {
      const plugin = capacitor.registerPlugin("BackupFile");
      const resultado = await plugin.save({
        fileName: nomeArquivo,
        content: conteudo
      });

      if (resultado && resultado.cancelled) {
        mostrarAvisoBackup("Exportação cancelada.", false);
        return;
      }

      if (!resultado || !resultado.saved) {
        mostrarAvisoBackup("Não foi possível salvar o backup.", true);
        return;
      }

      anotarBackup();
      mostrarAvisoBackup(
        textoBackupFeito(),
        false
      );
    } catch (erro) {
      console.error("Erro ao exportar backup no Android:", erro);
      mostrarAvisoBackup("Não foi possível salvar o backup no dispositivo.", true);
    }

    return;
  }

  // Download original para navegadores.
  const arquivo = new Blob([conteudo], { type: "application/json" });
  const url = URL.createObjectURL(arquivo);

  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  anotarBackup();
  mostrarAvisoBackup(textoBackupFeito(), false);
}

// Lê um arquivo de backup e adiciona os registros que ainda não existem
const TAMANHO_MAXIMO_BACKUP = 30 * 1024 * 1024; // bem acima do que o aparelho consegue guardar
function importarBackup(arquivo) {
  if (!arquivo) return;
  // um vídeo ou arquivo enorme escolhido por engano travaria a tela ao ser lido; o conteúdo é conferido logo abaixo
  if (arquivo.size > TAMANHO_MAXIMO_BACKUP) { mostrarAvisoBackup("Arquivo grande demais para ser um backup do Movix. Nada foi alterado.", true); return; }

  const leitor = new FileReader();
  leitor.onerror = function () {
    mostrarAvisoBackup("Não foi possível ler o arquivo.", true);
  };
  leitor.onload = async function () {
    let dados;
    try {
      dados = JSON.parse(leitor.result);
    } catch (erro) {
      mostrarAvisoBackup("Arquivo inválido: não é um backup do Movix.", true);
      return;
    }
    // Aceita o formato antigo (lista de movimentações) e o novo (objeto com tudo)
    const pacote = Array.isArray(dados) ? { movimentacoes: dados } : dados;
    if (!pacote || !Array.isArray(pacote.movimentacoes)) {
      mostrarAvisoBackup("Arquivo inválido: formato não reconhecido.", true);
      return;
    }
    dados = pacote.movimentacoes;
    if (!(await protegerAntes("pre_importacao", "importação de backup"))) { mostrarAvisoBackup("Importação cancelada. Nada foi alterado.", true); return; }
    const preferencias = [CHAVE_META, CHAVE_META_MENSAL, CHAVE_REMUNERACAO, CHAVE_PERFIL, CHAVE_FIDELIDADE, CHAVE_VEICULO_ATIVO].map((c) => [c, lerChave(c)]);
    const antesDaImportacao = { metaSemanal, metaMensal, remuneracao, perfilProfissional, programaFidelidade, programaSalvo, veiculoAtivo };
    let falhaRemuneracao = false, adicionados = 0, ignorados = 0, outros = 0;
    const erroGravacao = await gravarOuDesfazer(() => {
    outros = importarExtras(pacote);
    // perfil profissional (etapa 2): só preenche se este aparelho ainda não tem um (importação aditiva)
    if (!perfilProfissional && normalizarPerfil(pacote.perfil)) definirPerfil(normalizarPerfil(pacote.perfil), { manterData: true });

    // Mantém a regra de importação aditiva: só preenche a remuneração quando este
    // aparelho ainda não tem uma configuração ativa. Backups antigos sem o campo seguem válidos.
    if (!remuneracaoAtiva() && pacote.remuneracao && typeof pacote.remuneracao === "object") {
      const fixo = pacote.remuneracao.fixo, porEntrega = pacote.remuneracao.porEntrega;
      if ([fixo, porEntrega].every((v) => typeof v === "number" && isFinite(v) && v >= 0)) {
        const remuneracaoAnterior = remuneracao;
        remuneracao = { fixo: arred(fixo), porEntrega: arred(porEntrega) };
        if (!gravarPreferencia(CHAVE_REMUNERACAO, remuneracaoAtiva() ? JSON.stringify(remuneracao) : null)) { remuneracao = remuneracaoAnterior; falhaRemuneracao = true; }
        if (!falhaRemuneracao) {
          if ($("ganhoFixoTurno")) $("ganhoFixoTurno").value = remuneracao.fixo;
          if ($("valorEntregaTurno")) $("valorEntregaTurno").value = remuneracao.porEntrega;
        }
      }
    }

    const idsExistentes = new Set(movimentacoes.map(function (m) { return m.id; }));

    dados.forEach(function (item) {
      if (registroValido(item) && !idsExistentes.has(item.id)) {
        movimentacoes.push({
          id: item.id,
          descricao: cortar(item.descricao.trim(), 60),
          tipo: item.tipo,
          categoria: item.categoria,
          valor: item.valor,
          data: item.data,
          ...(item.origem && typeof item.origem.id === "string" ? { origem: { tipo: String(item.origem.tipo), id: item.origem.id } } : {})
        });
        idsExistentes.add(item.id);
        adicionados++;
      } else {
        ignorados++;
      }
    });

    salvarDados();
    });
    if (erroGravacao) {                                // volta também as preferências que a importação tenha preenchido
      ({ metaSemanal, metaMensal, remuneracao, perfilProfissional, programaFidelidade, programaSalvo, veiculoAtivo } = antesDaImportacao);
      preferencias.forEach(([c, texto]) => { if (lerChave(c) !== texto) gravarPreferencia(c, texto); });
      $("campoMeta").value = metaSemanal || ""; $("campoMetaMensal").value = metaMensal || "";
      aplicarModulos();
      atualizarTela();
      mostrarAvisoBackup(erroGravacao.replace("salvar", "importar o backup"), true);
      return;
    }
    atualizarTela();
    document.dispatchEvent(new CustomEvent("movix:backup-importado", { detail: { texto: leitor.result, adicionados, ignorados } }));
    mostrarAvisoBackup(
      adicionados + (adicionados === 1 ? " movimentação importada" : " movimentações importadas") +
      (ignorados > 0 ? " (" + ignorados + (ignorados === 1 ? " ignorada: repetida ou inválida)." : " ignoradas: repetidas ou inválidas).") : ".") +
      (outros > 0 ? " Também " + (outros === 1 ? "entrou 1 registro" : "entraram " + outros + " registros") + " das outras telas (clientes, serviços, garagem, turnos e o que mais havia no arquivo)." : "") +
      (falhaRemuneracao ? " A remuneração não foi importada porque não foi possível gravar a configuração neste aparelho." : ""),
      falhaRemuneracao
    );
  };
  leitor.readAsText(arquivo);
}

/* ---------- 6.2 Novas funções ----------
   Combustível, manutenção, gráficos, jornada, cofrinho e recordes.
   Os dados novos ficam em chaves próprias do LocalStorage; as movimentações
   (chave "motograna:movimentacoes") continuam exatamente como antes. */

const CHAVES_EXTRAS = {
  combustivel: "motograna:combustivel",      // abastecimentos (o que foi pago)
  estimativas: "motograna:estimativas",      // cálculos de trajeto (22/12/2026): não são abastecimento nem gasto; ficam neste aparelho e no backup
  manutencoes: "motograna:manutencoes",
  turnos: "motograna:turnos",
  objetivos: "motograna:objetivos",
  veiculos: "motograna:veiculos",
  servicos: "motograna:servicos",            // catálogo (MOVIX 2.0, etapa 4)
  atendimentos: "motograna:atendimentos",    // serviços realizados (etapa 4)
  clientes: "motograna:clientes",            // clientes (etapa 6)
  fontes: "motograna:fontes",                // fontes de recebimento (etapa 3b)
  turnoFontes: "motograna:turnoFontes",      // turno ↔ fonte (etapa 3b)
  pagamentosFonte: "motograna:pagamentosFonte",   // pagamentos recebidos das fontes (etapa 3b)
  // funções do PRO (negocio.js): ficam neste aparelho e no backup, como serviços e clientes
  produtos: "motograna:produtos",
  movimentosProduto: "motograna:movimentosProduto",      // compras, vendas e ajustes de estoque
  profissionais: "motograna:profissionais",              // quem recebe comissão
  pagamentosComissao: "motograna:pagamentosComissao",
  agenda: "motograna:agenda",                // horários marcados (agenda.js)
  contas: "motograna:contas",                // contas que se repetem (contas.js)
  orcamentos: "motograna:orcamentos"         // orçamentos enviados aos clientes (ferramentas.js): só aparelho e backup
};
// Campos numéricos obrigatórios de cada tipo (valida dados salvos e importados)
const CAMPOS_NUM = {
  combustivel: ["kmInicial", "kmFinal", "consumo", "preco", "custo"],
  estimativas: ["kmInicial", "kmFinal", "consumo", "preco", "custo"],
  manutencoes: ["valor", "km"],
  turnos: ["minutos", "ganhos", "entregas"],
  objetivos: ["meta", "guardado"],
  veiculos: ["kmAtual"],
  servicos: ["preco"],
  atendimentos: ["precoTabela", "desconto", "valor"],
  clientes: [],
  fontes: [],
  turnoFontes: [],
  pagamentosFonte: ["valor"],
  produtos: ["preco", "custo"],
  movimentosProduto: ["qtd", "valor"],
  profissionais: ["percentual"],
  pagamentosComissao: ["valor"],
  agenda: ["minutos", "preco"],
  contas: ["valor", "dia"],
  orcamentos: ["validade", "deslocamento", "desconto", "total"]
};
const TIPOS_MANUTENCAO = ["Troca de óleo", "Pneus", "Kit relação", "Freios", "Corrente", "Outra"];
const extras = { combustivel: [], estimativas: [], manutencoes: [], turnos: [], objetivos: [], veiculos: [], servicos: [], atendimentos: [], clientes: [], fontes: [], turnoFontes: [], pagamentosFonte: [], produtos: [], movimentosProduto: [], profissionais: [], pagamentosComissao: [], agenda: [], contas: [], orcamentos: [] };

const COR_VERDE = "#34d399", COR_VERMELHO = "#f87171", COR_VIOLETA = "#a78bfa", COR_TEXTO = "#a79fc2", COR_GRADE = "#2b2050";
let tipoGrafico = "barras";
let layoutGrafico = null; // posições do gráfico, usadas pelo balão de valores

/* --- Utilitários --- */
const $ = (id) => document.getElementById(id);
const arred = (n) => Math.round(n * 100) / 100 + 0;      // + 0: a sobra negativa da soma de centavos vira zero, e não "menos zero" (a tela mostrava −R$ 0,00)
const formatarNumero = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const num = (id) => parseFloat($(id).value);
const numInformado = (v) => (typeof v === "number" && isFinite(v) ? v : null);   // campo numérico opcional: ausente/inválido => null

// Cria um elemento com classe e texto (textContent evita injeção de HTML)
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

// Aviso rápido que aparece na tela e some sozinho
function toast(texto, erro) {
  if (!texto) return;
  const t = $("toast");
  t.textContent = texto;
  t.className = "toast mostrar" + (erro ? " erro" : "");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("mostrar"), Math.min(7000, Math.max(2800, String(texto).length * 60)));   // texto comprido fica mais tempo
}

// Aviso com um botão (ex.: Desfazer). Fica mais tempo na tela, para dar tempo de tocar
function toastComBotao(texto, rotulo, aoTocar) {
  toast(texto);
  const b = el("button", "toast-botao", rotulo);
  b.type = "button";
  b.addEventListener("click", aoTocar, { once: true });      // o toque também fecha o aviso (conforto.js)
  $("toast").append(b);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("toast").classList.remove("mostrar"), 8000);
}
async function copiarParaColar(texto, certo) {
  let ok = false;
  try { await navigator.clipboard.writeText(texto); ok = true; } catch (erro) { ok = false; }
  toast(ok ? certo : "Não consegui copiar.", !ok);
}

function aviso(id, texto, erro) {
  toast(texto, erro);
  const a = $(id);
  a.textContent = texto;
  a.classList.toggle("erro-msg", Boolean(erro));
}

/* Limites do plano (Free x Premium): a regra fica SÓ no planos.js (MovixPlanos.podeCriar). Aqui só se pergunta antes de criar.
   Nunca apaga nada: o que já existe continua para consultar, editar, exportar e excluir. */
function limiteDoPlano(recurso, total) {
  const p = window.MovixPlanos;
  return p && typeof p.podeCriar === "function" ? p.podeCriar(recurso, total) : { ok: true, limite: null, total, mensagem: "" };
}
// Mostra o aviso do limite com o caminho para conhecer o Premium. Devolve false (para "return avisoLimite(...)").
function avisoLimite(id, r) {
  aviso(id, r.mensagem, true);
  const a = el("a", "link-premium", "Conhecer o PRO");
  a.href = "#/planos";
  $(id).append(" ", a);
  return false;
}

const ganhosDoDia = (data) => (data ? calcularTotais(data, data).ganhos : 0);

/* --- Lançamentos gerados por um registro profissional (MOVIX 2.0, etapa 3) ---
   ÚNICA rotina que cria a movimentação de um registro (turno, abastecimento, manutenção). Cada registro gera no máximo
   UMA movimentação, ligada por origem { tipo, id }; excluir o registro remove essa movimentação. turno, combustivel e
   manutencao têm coluna no servidor; "servico" (atendimento, etapa 4) só terá depois da migration 009 em produção: até
   lá a sincronização envia esse ganho como um ganho comum e o vínculo fica neste aparelho (sync.js preserva). */
const TIPOS_ORIGEM = Object.freeze(["turno", "combustivel", "manutencao", "servico", "estimativa", "produto", "comissao"]);
const movimentacaoDaOrigem = (tipo, id) => movimentacoes.find((m) => m.origem && m.origem.tipo === tipo && m.origem.id === id);

// dados: { descricao, tipo: "ganho"|"despesa", categoria, valor, data }. Devolve "criado", "existente" ou "sem_valor"
// (com { atualizar: true }, um lançamento existente recebe os dados novos e devolve "atualizado").
function registrarMovimentacaoDeOrigem(origem, dados, opcoes = {}) {
  if (!origem || !TIPOS_ORIGEM.includes(origem.tipo) || typeof origem.id !== "string" || !origem.id) return "invalido";
  const campos = { descricao: cortar(dados.descricao, 60), tipo: dados.tipo === "despesa" ? "despesa" : "ganho",
    categoria: dados.categoria, valor: arred(dados.valor), data: dados.data };
  const atual = movimentacaoDaOrigem(origem.tipo, origem.id);
  if (atual) {
    if (!opcoes.atualizar || !(campos.valor > 0)) return "existente";
    Object.assign(atual, campos);
    salvarDados();
    return "atualizado";
  }
  if (!(campos.valor > 0)) return "sem_valor";
  movimentacoes.push({ id: gerarId(), ...campos, origem: { tipo: origem.tipo, id: origem.id } });
  salvarDados();
  return "criado";
}

// Remove a movimentação ligada a um registro (se houver). Devolve quantas foram removidas.
function removerMovimentacaoDaOrigem(tipo, id) {
  const antes = movimentacoes.length;
  movimentacoes = movimentacoes.filter((m) => !(m.origem && m.origem.tipo === tipo && m.origem.id === id));
  const removidas = antes - movimentacoes.length;
  if (removidas) salvarDados();
  return removidas;
}

// Registra uma despesa na lista principal (usada pelas opções "lançar também como despesa")
function lancarDespesa(descricao, categoria, valor, data, origem) {
  if (origem) return registrarMovimentacaoDeOrigem(origem, { descricao, tipo: "despesa", categoria, valor, data });   // liga ao abastecimento/manutenção
  movimentacoes.push({ id: gerarId(), descricao: cortar(descricao, 60), tipo: "despesa", categoria, valor: arred(valor), data });
  salvarDados();
  return "criado";
}

/* --- Remuneração do turno: ganho fixo + entregas x valor por entrega ---
   Fica só neste aparelho (chave própria; não é enviada ao Supabase). Não é gravada nos turnos:
   cada turno guarda apenas o total já calculado em "ganhos", então mudar a configuração
   nunca altera turnos antigos. Valores 0 e 0 = desligado (lançamento manual, como antes). */
const CHAVE_REMUNERACAO = "motograna:remuneracao";
let remuneracao = { fixo: 0, porEntrega: 0 };
const remuneracaoAtiva = () => remuneracao.fixo > 0 || remuneracao.porEntrega > 0;
const calcularRemuneracao = (entregas, cfg = remuneracao) => arred(cfg.fixo + (Number.isInteger(entregas) && entregas > 0 ? entregas : 0) * cfg.porEntrega);

function carregarRemuneracao() {
  try {
    const r = JSON.parse(localStorage.getItem(CHAVE_REMUNERACAO));
    const ok = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? arred(v) : 0);
    remuneracao = r ? { fixo: ok(r.fixo), porEntrega: ok(r.porEntrega) } : { fixo: 0, porEntrega: 0 };
  } catch (erro) { remuneracao = { fixo: 0, porEntrega: 0 }; }
}

async function aoSalvarRemuneracao() {
  const ler = (id) => ($(id).value.trim() === "" ? 0 : parseFloat($(id).value));
  const fixo = ler("ganhoFixoTurno"), porEntrega = ler("valorEntregaTurno");
  if (!isFinite(fixo) || fixo < 0 || !isFinite(porEntrega) || porEntrega < 0) return aviso("mensagemRemuneracao", "Informe valores válidos (zero ou maiores).", true);
  const nova = { fixo: arred(fixo), porEntrega: arred(porEntrega) };
  const falha = await salvarPreferencia(CHAVE_REMUNERACAO, nova.fixo > 0 || nova.porEntrega > 0 ? JSON.stringify(nova) : null);
  if (falha) return aviso("mensagemRemuneracao", falha, true);
  remuneracao = nova;
  aviso("mensagemRemuneracao", remuneracaoAtiva() ? "Remuneração salva! Vale para os próximos turnos." : "Remuneração removida. Os ganhos voltam a ser digitados à mão.", false);
}

// Preenche o campo de ganhos com o total calculado (só se a configuração estiver ativa; o usuário ainda pode editar).
// A tarifa global antiga vale SÓ para turno de entrega sem fonte: nunca para plataforma, fonte própria ou corrida.
function tarifaGlobalVale(idFonte) {
  const sel = $(idFonte);
  return remuneracaoAtiva() && atividadeDoSelect(idFonte) === "entrega" && !(sel && sel.value);
}
function aplicarRemuneracao(idGanhos, idEntregas, idFonte) {
  if (idFonte ? !tarifaGlobalVale(idFonte) : !remuneracaoAtiva()) return false;
  const texto = $(idEntregas).value.trim(), entregas = texto === "" ? 0 : Number(texto);
  if (!Number.isInteger(entregas) || entregas < 0) return false;
  $(idGanhos).value = calcularRemuneracao(entregas);
  return true;
}

/* --- Ganho do turno como movimentação (fechamento inteligente de turno) --- */
// REGRA DE DATA: o ganho pertence ao DIA EM QUE O TURNO COMEÇOU (turno.data),
// mesmo quando o turno termina no dia seguinte.
const CATEGORIA_GANHO_TURNO = "Entrega particular";
const DESCRICAO_GANHO_TURNO = "Ganhos do turno";
const movimentacaoDoTurno = (turnoId) => movimentacaoDaOrigem("turno", turnoId);

// Ganhos lançados à mão (sem origem) numa data: servem para avisar de possível duplicidade
const ganhosManuaisDaData = (data) => arred(movimentacoes
  .filter((m) => m.tipo === "ganho" && !m.origem && m.data === data)
  .reduce((soma, m) => soma + m.valor, 0));

// Ganho de um turno: passa pela rotina única (registrarMovimentacaoDeOrigem).
// Idempotente: se o turno já tem ganho lançado, não cria outro.
function sincronizarMovimentacaoDoTurno(turno, categoria) {
  return registrarMovimentacaoDeOrigem({ tipo: "turno", id: turno.id }, {
    descricao: DESCRICAO_GANHO_TURNO, tipo: "ganho",
    categoria: CATEGORIAS.ganho.includes(categoria) ? categoria : CATEGORIA_GANHO_TURNO,
    valor: turno.ganhos, data: turno.data
  });
}

// Antes de lançar, avisa se já há ganhos manuais na mesma data (evita contar o mesmo dinheiro duas vezes)
function confirmarPossivelDuplicidade(turno) {
  const ja = ganhosManuaisDaData(turno.data);
  if (ja <= 0) return true;
  return confirm("Você já registrou " + formatarMoeda(ja) + " de ganhos em " + formatarData(turno.data)
    + ". Lançar mais " + formatarMoeda(turno.ganhos) + " pode contar o mesmo dinheiro duas vezes. Lançar mesmo assim?");
}

// Linha "rótulo ........ valor" dentro de um bloco .periodo
function linhaInfo(rotulo, texto, classe) {
  const p = el("p", "linha-info" + (classe ? " " + classe : ""));
  p.append(el("span", "", rotulo), el("span", "", texto));
  return p;
}

// Item de lista no mesmo estilo do histórico principal
function criarItem(classe, titulo, detalhe, direita, aoExcluir, perguntaExcluir = "Excluir este registro?", aoEditar) {
  const li = el("li", "item " + classe);
  const info = el("div", "info");
  info.append(el("strong", "", titulo), el("small", "", detalhe));
  li.append(info, el("span", "valor", direita));
  if (aoEditar) {
    const b = el("button", "btn-editar", "Editar");
    b.type = "button";
    b.setAttribute("aria-label", "Editar " + titulo);
    b.addEventListener("click", aoEditar);
    li.classList.add("tem-editar");
    li.append(b);
  }
  if (aoExcluir) {
    const b = el("button", "btn-excluir", "Excluir");
    b.type = "button";
    b.setAttribute("aria-label", "Excluir " + titulo);
    b.addEventListener("click", () => { if (confirm(typeof perguntaExcluir === "function" ? perguntaExcluir() : perguntaExcluir)) aoExcluir(); });
    li.appendChild(b);
  }
  return li;
}

const listaVazia = (ul, texto) => ul.append(el("li", "vazio", texto));
const maisRecentes = (lista) => [...lista].sort((a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id));

/* --- Persistência dos dados novos --- */
function itemExtraValido(nome, i) {
  return Boolean(i) && typeof i.id === "string"
    && (["objetivos", "veiculos", "servicos", "clientes", "fontes", "turnoFontes", "produtos", "profissionais", "contas"].includes(nome) || /^\d{4}-\d{2}-\d{2}$/.test(i.data))
    && (!["servicos", "atendimentos", "clientes", "fontes", "produtos", "movimentosProduto", "profissionais", "pagamentosComissao", "agenda", "contas", "orcamentos"].includes(nome) || (typeof i.nome === "string" && i.nome.trim() !== ""))
    && !(nome === "atendimentos" && i.brinde === true && i.valor !== 0)   // brinde de fidelidade sempre tem valor zero
    && !(nome === "atendimentos" && i.recebido !== undefined && typeof i.recebido !== "boolean")
    && (nome !== "fontes" || (/^\d{4}-\d{2}-\d{2}$/.test(i.dataInicio) && typeof i.ativa === "boolean"
      && (i.atividade === undefined || atividadeValida(i.atividade)) && (i.tipo === undefined || TIPOS_FONTE.includes(i.tipo))
      && (i.codigo === undefined || FONTES_PREDEFINIDAS.some((p) => p.codigo === i.codigo))
      && (i.tarifa === undefined || (tarifaValida(i.tarifa) && i.tipo === "propria" && i.atividade === "entrega"))))
    // ligação turno ↔ fonte, ou turno sem fonte com a atividade guardada (05/12/2026)
    && (nome !== "turnoFontes" || (((typeof i.fonteId === "string" && i.fonteId !== "") || (i.fonteId === undefined && atividadeValida(i.atividade)))
      && (i.atividade === undefined || atividadeValida(i.atividade))))
    && (nome !== "pagamentosFonte" || (typeof i.fonteId === "string" && i.fonteId !== "" && i.valor > 0))
    && (nome !== "produtos" || (i.preco >= 0 && i.custo >= 0))
    && (nome !== "movimentosProduto" || (typeof i.produtoId === "string" && i.valor >= 0 && (i.tipo === "ajuste" ? i.qtd !== 0 && (i.perda === undefined || (i.perda === true && i.qtd < 0)) : ["entrada", "venda"].includes(i.tipo) && i.qtd > 0)))
    && (nome !== "profissionais" || (i.percentual >= 0 && i.percentual <= 100))
    && (nome !== "pagamentosComissao" || (typeof i.profissionalId === "string" && i.valor > 0))
    && (nome !== "agenda" || (/^([01]\d|2[0-3]):[0-5]\d$/.test(i.hora) && Number.isInteger(i.minutos) && i.minutos > 0 && i.minutos <= 1440 && i.preco >= 0))
    && (nome !== "contas" || (i.valor > 0 && Number.isInteger(i.dia) && i.dia >= 1 && i.dia <= 31 && /^\d{4}-(0[1-9]|1[0-2])$/.test(i.inicio) && typeof i.categoria === "string"
      && (i.vezes === undefined || (Number.isInteger(i.vezes) && i.vezes >= 1 && i.vezes <= 480)) && Boolean(i.feitos) && typeof i.feitos === "object" && !Array.isArray(i.feitos)
      && Object.values(i.feitos).every((v) => typeof v === "string")))
    && (nome !== "orcamentos" || (["aberto", "aprovado", "recusado"].includes(i.situacao) && Number.isInteger(i.validade) && i.validade >= 1 && i.validade <= 365 && i.deslocamento >= 0 && i.desconto >= 0 && i.total >= 0
      && Array.isArray(i.campos) && i.campos.every((c) => Array.isArray(c) && c.length === 2 && c.every((t) => typeof t === "string"))
      && Array.isArray(i.itens) && i.itens.length > 0 && i.itens.every((x) => Boolean(x) && typeof x.nome === "string" && typeof x.qtd === "number" && x.qtd > 0 && typeof x.preco === "number" && x.preco >= 0)))
    && CAMPOS_NUM[nome].every((c) => typeof i[c] === "number" && isFinite(i[c]));
}

function carregarExtras() {
  Object.keys(CHAVES_EXTRAS).forEach(abrirLista);
}

const salvarExtras = (nome, daNuvem) => gravarLista(nome, daNuvem === true);   // sem espaço ou bloqueado: devolve false e o app continua em memória

async function removerExtra(nome, id) {
  const erro = await gravarOuDesfazer(() => removerExtraDasListas(nome, id));
  if (erro) return toast(erro, true);
  atualizarTela();
  toast("Registro excluído.");
}
function removerExtraDasListas(nome, id) {
  if (nome === "combustivel") juntarTrechoSeguinte(id);
  extras[nome] = extras[nome].filter((i) => i.id !== id);
  salvarExtras(nome);
  // apaga SOMENTE o lançamento ligado a este registro (despesa do abastecimento/manutenção ou ganho do turno)
  const tipoOrigem = { combustivel: "combustivel", manutencoes: "manutencao", turnos: "turno", atendimentos: "servico", estimativas: "estimativa", movimentosProduto: "produto", pagamentosComissao: "comissao" }[nome];
  if (tipoOrigem) removerMovimentacaoDaOrigem(tipoOrigem, id);
  if (nome === "turnos") soltarTurnoDaFonte(id);   // etapa 3b: a ligação com a fonte (e a atividade) sai junto
}

/* --- 1. Combustível --- */
function calcularCombustivel() {
  const kmInicial = num("kmInicial"), kmFinal = num("kmFinal"), consumo = num("consumo"), preco = num("precoLitro");
  if (![kmInicial, kmFinal, consumo, preco].every(isFinite)) return null;
  if (kmInicial < 0 || kmFinal <= kmInicial || consumo <= 0 || preco <= 0) return null;
  const distancia = kmFinal - kmInicial;
  const litros = distancia / consumo;
  return { kmInicial, kmFinal, consumo, preco, distancia: arred(distancia), litros: arred(litros), custo: arred(litros * preco) };
}

// Reaproveita o último abastecimento DO VEÍCULO selecionado para agilizar o próximo cálculo. O preço do litro serve para qualquer um
function prepararCalculoDeTrajeto() {
  const ultimo = maisRecentes(doVeiculoAtivo(extras.combustivel))[0], km = kmAtual();
  $("kmInicial").value = ultimo ? ultimo.kmFinal : km > 0 ? km : "";
  $("kmFinal").value = "";
  $("consumo").value = ultimo ? ultimo.consumo : "";
  if (ultimo) $("precoLitro").value = ultimo.preco;
  renderizarResultadoCombustivel();
}

function renderizarResultadoCombustivel() {
  const area = $("resultadoCombustivel");
  area.innerHTML = "";
  const r = calcularCombustivel();
  if (!r) {
    area.append(el("p", "dica", "Preencha km inicial, km final (maior que o inicial), consumo e preço para ver o cálculo."));
    return;
  }
  const ganhos = ganhosDoDia($("dataCombustivel").value);
  const lucro = arred(ganhos - r.custo);
  area.append(
    linhaInfo("Distância percorrida", formatarNumero(r.distancia) + " km"),
    linhaInfo("Litros consumidos", formatarNumero(r.litros) + " L"),
    linhaInfo("Custo do combustível", formatarMoeda(r.custo), "d"),
    linhaInfo("Ganhos do dia (registrados)", formatarMoeda(ganhos), "g"),
    linhaInfo("Lucro após combustível", formatarMoeda(lucro), lucro < 0 ? "l d" : "l g")
  );
}

// Estimativa e abastecimento falam do mesmo combustível? Mesmo veículo e mesmo dia, ou trechos de km que se cruzam
const mesmoCombustivel = (a, b) => a.veiculoId === b.veiculoId && (a.data === b.data || (a.kmInicial < b.kmFinal && b.kmInicial < a.kmFinal));
async function aoSalvarCombustivel(ev) {
  ev.preventDefault();
  const r = calcularCombustivel(), data = $("dataCombustivel").value;
  if (!r || !data) {
    aviso("mensagemCombustivel", "Confira os campos: o km final deve ser maior que o inicial e os demais valores devem ser positivos.", true);
    return;
  }
  const id = gerarId(), estimativa = { id, data, veiculoId: veiculoAtivo, ...r }, lancar = $("lancarCombustivel").checked;
  if (lancar) {                                        // o mesmo combustível já foi pago num abastecimento?
    const pagos = extras.combustivel.filter((c) => mesmoCombustivel(c, estimativa));
    if (pagos.length && !confirm("Já existe abastecimento registrado para este veículo no mesmo dia ou trecho (" + formatarMoeda(arred(pagos.reduce((s, c) => s + c.custo, 0)))
      + "). Lançar também a estimativa de " + formatarMoeda(r.custo) + " pode contar o mesmo combustível duas vezes. Lançar mesmo assim?")) return;
  }
  const erro = await gravarOuDesfazer(() => {
    extras.estimativas.push(estimativa);
    salvarExtras("estimativas");
    if (lancar) lancarDespesa("Combustível (estimado) • " + formatarNumero(r.distancia) + " km • " + nomeVeiculo(), "Combustível", r.custo, data, { tipo: "estimativa", id });
  });
  if (erro) return aviso("mensagemCombustivel", erro, true);
  $("lancarCombustivel").checked = false;              // cada lançamento é uma escolha
  $("kmInicial").value = r.kmFinal; // o próximo trajeto começa onde este terminou
  $("kmFinal").value = "";
  aviso("mensagemCombustivel", lancar ? "Estimativa salva e " + formatarMoeda(r.custo) + " lançados nas despesas. Ao registrar o abastecimento deste trecho, o app avisa para não contar duas vezes."
    : "Estimativa salva (nada foi lançado nas despesas).", false);
  atualizarTela();
}

// Abastecimento por litros (Garagem > Combustível). Mesma regra que ficava no formulário do Financeiro: 1 abastecimento +
// 1 despesa "Combustível" ligada a ele (origem), encadeado no maior KM conhecido do veículo.
function validarAbastecimento(valor, data) {
  const km = Number($("kmCombDespesa").value), litros = Number($("litrosCombDespesa").value);
  if (!veiculoAtivo) return "Cadastre ou selecione um veículo na Garagem antes de registrar o abastecimento.";
  if ($("kmCombDespesa").value.trim() === "" || !Number.isFinite(km) || km <= 0) return "Informe o KM atual do veículo.";
  if (!Number.isFinite(litros) || litros <= 0) return "Informe a quantidade de litros abastecidos.";
  if (extras.combustivel.some((c) => c.veiculoId === veiculoAtivo && c.kmFinal === km)) return "Já existe um abastecimento com este KM neste veículo.";
  const campoInicial = $("kmInicialCombDespesa");
  if (campoInicial.readOnly && Number(campoInicial.value) >= km) {     // esquecido, de antes do último KM: a referência preenchida pelo app não serve
    if (obterKmInicialAbastecimento(km) === null) { campoInicial.value = ""; campoInicial.readOnly = false; campoInicial.closest("div").hidden = false; }
  } else if (campoInicial.value.trim() !== "") {
    const inicial = Number($("kmInicialCombDespesa").value);
    if (!Number.isFinite(inicial) || inicial < 0) return "O KM inicial não pode ser negativo.";
    if (inicial >= km) return "O KM inicial deve ser menor que o KM atual.";
  }
  if (obterKmInicialAbastecimento(km) === null) return "Informe o KM inicial de referência para o primeiro abastecimento.";
  if (obterKmInicialAbastecimento(km) >= km) return "O KM atual deve ser maior que o último KM registrado.";
  if (!Number.isFinite(valor) || valor <= 0) return "Informe o valor pago.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return "Informe a data do abastecimento.";
  return "";
}
async function aoRegistrarAbastecimento(ev) {
  ev.preventDefault();
  const valor = arred(parseFloat($("valorAbastecimento").value)), data = $("dataAbastecimento").value;
  const erro = validarAbastecimento(valor, data);
  if (erro) return aviso("mensagemAbastecimento", erro, true);
  const id = gerarId(), kmFinal = Number($("kmCombDespesa").value), kmInicial = obterKmInicialAbastecimento(kmFinal);
  const litros = Number($("litrosCombDespesa").value), distancia = arred(kmFinal - kmInicial);
  if (!kmConfirmado(kmFinal)) return aviso("mensagemAbastecimento", "Confira o KM atual. Nada foi registrado.", true);
  const seguinte = proximoAbastecimento(veiculoAtivo, kmFinal), noMeio = seguinte && seguinte.kmInicial < kmFinal;
  if (kmFinal < kmAtual() && !confirm(formatarNumero(kmFinal) + " km é menor que o último KM deste veículo (" + formatarNumero(kmAtual()) + " km). É um abastecimento que você esqueceu de registrar?"
    + (noMeio ? " O trecho do abastecimento seguinte, de " + formatarData(seguinte.data) + ", passa a começar em " + formatarNumero(kmFinal) + " km." : ""))) return;
  const abastecimento = { id, data, veiculoId: veiculoAtivo, kmInicial, kmFinal, consumo: arred(distancia / litros), preco: arred(valor / litros),
    distancia, litros: arred(litros), custo: valor };
  const lancadas = extras.estimativas.map((e) => mesmoCombustivel(e, abastecimento) && movimentacaoDaOrigem("estimativa", e.id)).filter(Boolean);
  if (lancadas.length && !confirm("Você já lançou " + formatarMoeda(arred(lancadas.reduce((s, m) => s + m.valor, 0))) + " de combustível ESTIMADO deste veículo no mesmo dia ou trecho. "
    + "Registrar também este abastecimento de " + formatarMoeda(valor) + " pode contar o mesmo combustível duas vezes. Se for o mesmo, cancele e exclua antes a estimativa em Cálculos de trajeto. Registrar mesmo assim?")) return;
  const falha = await gravarOuDesfazer(() => {
    if (noMeio) mudarInicioDoTrecho(seguinte, kmFinal);
    extras.combustivel.push(abastecimento);
    salvarExtras("combustivel");
    lancarDespesa("Combustível • " + formatarNumero(litros) + " L • " + nomeVeiculo(), "Combustível", valor, data, { tipo: "combustivel", id });
  });
  if (falha) return aviso("mensagemAbastecimento", falha, true);
  ["kmCombDespesa", "litrosCombDespesa", "valorAbastecimento"].forEach((c) => { $(c).value = ""; });
  aviso("mensagemAbastecimento", "Abastecimento registrado" + emOutroDia(data) + "! " + formatarMoeda(valor) + " lançados no Financeiro.", false);
  atualizarTela();
}
// Outras despesas do veículo (aluguel, financiamento, pedágio, documentação/IPVA, multa): lançamento simples no Financeiro
async function aoRegistrarDespesaVeiculo(ev) {
  ev.preventDefault();
  const categoria = $("despVeicCategoria").value, valor = parseFloat($("despVeicValor").value), data = $("despVeicData").value;
  if (!CATEGORIAS_OUTRAS_VEICULO.includes(categoria)) return aviso("mensagemDespesaVeiculo", "Escolha a categoria.", true);
  if (!Number.isFinite(valor) || !(arred(valor) > 0)) return aviso("mensagemDespesaVeiculo", "Informe um valor maior que zero.", true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return aviso("mensagemDespesaVeiculo", "Informe a data.", true);
  const descricao = $("despVeicDescricao").value.trim() || categoria + (extras.veiculos.length ? " • " + nomeVeiculo() : "");
  const erro = await gravarOuDesfazer(() => lancarDespesa(descricao, categoria, valor, data));
  if (erro) return aviso("mensagemDespesaVeiculo", erro, true);
  $("despVeicValor").value = ""; $("despVeicDescricao").value = "";
  aviso("mensagemDespesaVeiculo", "Despesa registrada" + emOutroDia(data) + "! " + formatarMoeda(arred(valor)) + " lançados no Financeiro.", false);
  atualizarTela();
}
function renderizarDespesasVeiculo() {
  const ul = $("listaDespesasVeiculo");
  if (!ul) return;
  ul.innerHTML = "";
  const lista = maisRecentes(movimentacoes.filter((m) => m.tipo === "despesa" && CATEGORIAS_OUTRAS_VEICULO.includes(m.categoria)));
  if (!lista.length) return listaVazia(ul, "Nenhuma outra despesa do veículo registrada.");
  emPartes(ul, lista, (m) => criarItem("despesa", m.descricao, formatarData(m.data) + (m.descricao.startsWith(m.categoria) ? "" : " • " + m.categoria), formatarMoeda(m.valor), async () => {
    const erro = await gravarOuDesfazer(() => { movimentacoes = movimentacoes.filter((x) => x.id !== m.id); salvarDados(); });
    if (erro) return toast(erro, true);
    atualizarTela();
    toast("Despesa excluída.");
  }, "Excluir esta despesa? Ela sai também do Financeiro.", () => editarMovimentacao(m.id)));
}

function renderizarListaCombustivel() {
  const ul = $("listaCombustivel");
  ul.innerHTML = "";
  const doVeiculo = extras.combustivel.filter((c) => c.veiculoId === veiculoAtivo);
  atualizarKmInicialAbastecimento();
  renderizarDespesasVeiculo();
  renderizarEstimativas();
  if (!doVeiculo.length) return listaVazia(ul, "Nenhum abastecimento deste veículo ainda.");
  emPartes(ul, maisRecentes(doVeiculo), (c) => {
    // Registros antigos podem não ter distancia/litros: mostra só o que foi gravado (nada é inventado nem salvo)
    const distancia = numInformado(c.distancia), litros = numInformado(c.litros);
    return criarItem(
      "despesa",
      formatarData(c.data) + " • " + (distancia !== null ? formatarNumero(distancia) + " km" : "km " + formatarNumero(c.kmInicial) + " → " + formatarNumero(c.kmFinal)),
      (litros !== null ? formatarNumero(litros) + " L a " : "") + formatarMoeda(c.preco) + "/L • " + formatarNumero(c.consumo) + "\u00a0km/L",
      formatarMoeda(c.custo),
      () => removerExtra("combustivel", c.id),
      perguntaExcluirComDespesa("este abastecimento", "combustivel", c.id) + avisoDoTrecho(c), () => editarRegistro("combustivel", c.id)
    );
  });
}
// Pergunta de exclusão de um registro que pode ter despesa ligada no Financeiro
function perguntaExcluirComDespesa(oque, tipo, id) {
  const m = movimentacaoDaOrigem(tipo, id);
  return "Excluir " + oque + "?" + (m ? " A despesa de " + formatarMoeda(m.valor) + " lançada por ele no Financeiro também será excluída." : "");
}
function renderizarEstimativas() {
  const ul = $("listaEstimativas");
  if (!ul) return;
  ul.innerHTML = "";
  const lista = extras.estimativas.filter((e) => e.veiculoId === veiculoAtivo);
  if (!lista.length) return listaVazia(ul, "Nenhum cálculo de trajeto salvo.");
  emPartes(ul, maisRecentes(lista), (e) => {
    const lancada = Boolean(movimentacaoDaOrigem("estimativa", e.id));
    return criarItem("neutro", formatarData(e.data) + " • " + formatarNumero(arred(e.kmFinal - e.kmInicial)) + " km",
      (lancada ? "Estimativa lançada nas despesas" : "Estimativa • não lançada nas despesas") + " • " + formatarNumero(e.consumo) + " km/L",
      "≈ " + formatarMoeda(e.custo), () => removerExtra("estimativas", e.id), perguntaExcluirComDespesa("este cálculo", "estimativa", e.id));
  });
}

/* --- 2. Manutenção --- */
// Maior quilometragem já registrada (abastecimentos e manutenções)
// (kmAtual agora é calculado por veículo, na seção 6.3)

// Um dígito a mais no km (450000 no lugar de 45000) venceria todos os lembretes: salto grande pede confirmação
function kmConfirmado(km, vid = veiculoAtivo) {
  const ultimo = kmDoVeiculo(vid);
  return !(ultimo > 0 && km - ultimo > KM_SALTO_CONFIRMAR) || confirm(formatarNumero(km) + " km fica " + formatarNumero(arred(km - ultimo)) + " km acima do último KM deste veículo (" + formatarNumero(ultimo) + " km). O número está certo?");
}

async function aoSalvarManutencao(ev) {
  ev.preventDefault();
  const tipo = $("tipoManut").value, desc = $("descManut").value.trim();
  const valor = num("valorManut"), km = num("kmManut"), data = $("dataManut").value;
  const intervaloKm = num("lembreteKm"), proxData = $("lembreteData").value;

  if (desc === "" && pedeDescricao(tipo)) return aviso("mensagemManut", "No tipo Outra, diga o que foi na descrição.", true);
  if (!isFinite(valor) || valor < 0) return aviso("mensagemManut", "Informe o valor (pode ser 0).", true);
  if (!isFinite(km) || km < 0) return aviso("mensagemManut", "Informe a quilometragem do veículo.", true);
  if (!data) return aviso("mensagemManut", "Informe a data.", true);
  if (!kmConfirmado(km)) return aviso("mensagemManut", "Confira a quilometragem. Nada foi registrado.", true);

  const item = { id: gerarId(), tipo, descricao: desc || tipo, valor: arred(valor), km, data, veiculoId: veiculoAtivo };
  if (isFinite(intervaloKm) && intervaloKm > 0) item.proxKm = (km > 0 ? km : kmAtual()) + intervaloKm;      // km 0 = a pessoa não sabia: conta do km atual, senão o aviso já nasceria vencido
  if (proxData) item.proxData = proxData;

  const erro = await gravarOuDesfazer(() => {
    extras.manutencoes.push(item);
    salvarExtras("manutencoes");
    if (item.valor > 0) lancarDespesa(cortar(nomeManutencao(item) + " • " + nomeVeiculo(), 60), "Manutenção veicular", item.valor, data, { tipo: "manutencao", id: item.id });
  });
  if (erro) return aviso("mensagemManut", erro, true);

  ["descManut", "valorManut", "lembreteKm", "lembreteData"].forEach((id) => { $(id).value = ""; });
  aviso("mensagemManut", "Manutenção registrada" + emOutroDia(data) + "!", false);
  atualizarTela();
}

// Nome nas listas: o tipo escolhido e a descrição ("Pneus: traseiro"). Registros antigos sem descrição têm só o tipo
const nomeManutencao = (m) => (!m.tipo || m.tipo === "Outra" || m.tipo === m.descricao ? m.descricao : m.tipo + ": " + m.descricao);

const kmDaManutencao = (m) => (m.km > 0 ? formatarNumero(m.km) + " km" : "km não informado");

// Peça que existe na frente e atrás (pneu, freio, suspensão): "dianteiro" e "traseiro" são serviços diferentes do mesmo tipo
function ladoDaManutencao(m) {
  const t = semAcento(m.descricao), frente = /diant|(^|\W)frente/.test(t), tras = /trasei|(^|\W)tras(\W|$)/.test(t);
  return frente === tras ? "" : frente ? "frente" : "tras";      // os dois, ou nenhum dito: vale para o tipo todo
}
// Considera só a manutenção mais recente de cada tipo (e lado) e verifica se o lembrete venceu
function calcularLembretes() {
  const ultimos = {};
  [...extras.manutencoes].sort((a, b) => a.data.localeCompare(b.data) || a.km - b.km).forEach((m) => {
    const chave = m.veiculoId + "|" + (m.tipo === "Outra" ? semAcento(m.descricao).trim().replace(/\s+/g, " ") : m.tipo);   // "Trocar vela" e "trocar vela" são o mesmo serviço
    const lado = m.tipo === "Outra" ? "" : ladoDaManutencao(m);
    // sem lado dito, encerra o aviso dos dois; um lado encerra o dele e o aviso sem lado, nunca o do outro
    ultimos[chave] = lado ? { ...ultimos[chave], "": undefined, [lado]: m } : { "": m };
  });
  const hoje = dataParaTexto(new Date());
  const limite = new Date();
  limite.setDate(limite.getDate() + 7);
  const em7dias = dataParaTexto(limite);
  const ordem = { vencido: 0, breve: 1, ok: 2 };

  return Object.values(ultimos).flatMap((lados) => Object.values(lados).filter(Boolean))
    .filter((m) => m.proxKm !== undefined || m.proxData)
    .map((m) => {
      let estado = "ok";
      const motivos = [];
      if (m.proxData) {
        if (m.proxData < hoje) { estado = "vencido"; motivos.push("venceu em " + formatarData(m.proxData)); }
        else { motivos.push("até " + formatarData(m.proxData)); if (m.proxData <= em7dias) estado = "breve"; }
      }
      if (m.proxKm !== undefined) {
        const falta = m.proxKm - kmDoVeiculo(m.veiculoId);
        if (falta <= 0) { estado = "vencido"; motivos.push("passou de " + formatarNumero(m.proxKm) + " km"); }
        else { motivos.push("faltam " + formatarNumero(falta) + " km"); if (falta <= 300 && estado === "ok") estado = "breve"; }
      }
      return { m, estado, texto: motivos.join(" • ") };
    })
    .sort((a, b) => ordem[a.estado] - ordem[b.estado]);
}

function prepararManutencao(m) {
  $("tipoManut").value = m.tipo;
  $("tipoManut").dispatchEvent(new Event("change", { bubbles: true }));
  $("descManut").value = m.descricao === m.tipo ? "" : m.descricao;
  if (kmAtual() > 0) $("kmManut").value = kmAtual();
  $("dataManut").value = dataParaTexto(new Date());
  // o próximo aviso vem com o mesmo intervalo do anterior: sem isso, registrar "Já fiz" apagava o lembrete
  const passoKm = m.km > 0 ? arred(m.proxKm - m.km) : 0, passoDias = m.proxData && m.data ? Math.round((dataDoTexto(m.proxData) - dataDoTexto(m.data)) / 86400000) : 0;
  $("lembreteKm").value = passoKm > 0 ? passoKm : "";
  $("lembreteData").value = passoDias > 0 ? deslocar(dataParaTexto(new Date()), passoDias) : "";
  $("formManutencao").scrollIntoView({ block: "center" });
  $("valorManut").focus({ preventScroll: true });
}
function renderizarManutencao() {
  ["kmManut", "kmCombDespesa"].forEach((id) => { $(id).placeholder = kmAtual() > 0 ? "Último: " + formatarNumero(kmAtual()) : "Ex.: 37450"; });
  $("kmAtual").textContent = kmAtual() > 0
    ? "Km atual estimado: " + formatarNumero(kmAtual()) + " km (maior quilometragem registrada)."
    : "Registre abastecimentos ou manutenções com quilometragem para acompanhar o km do veículo.";
  $("kmHodometro").placeholder = kmAtual() > 0 ? String(kmAtual()) : "";
  // trocou o veículo ativo: o valor digitado, o aviso e a confirmação pendente eram do veículo anterior
  const formKm = $("formHodometro");
  if (formKm.dataset.veiculo !== veiculoAtivo) {
    formKm.dataset.veiculo = veiculoAtivo;
    $("kmHodometro").value = "";
    $("hodometroMsg").textContent = "";
    $("hodometroMsg").className = "aviso";
    kmAguardandoConfirmacao = null;
    ["kmManut", "kmCombDespesa"].forEach((id) => { $(id).value = ""; });
    prepararCalculoDeTrajeto();
  }

  const todos = calcularLembretes(), lembretes = todos.filter((l) => l.m.veiculoId === veiculoAtivo), ul = $("listaLembretes");
  ul.innerHTML = "";
  if (!lembretes.length) listaVazia(ul, "Nenhum lembrete programado.");
  const rotulos = { vencido: "Vencido", breve: "Em breve", ok: "Em dia" };
  lembretes.forEach((l) => {
    const li = criarItem(l.estado, nomeManutencao(l.m), l.texto, rotulos[l.estado]);
    if (l.estado !== "ok") {                         // já fez? abre o formulário com o mesmo serviço
      const b = el("button", "btn-alternar gar-feita", "Já fiz, registrar");
      b.type = "button";
      b.setAttribute("aria-label", "Já fiz, registrar: " + nomeManutencao(l.m));
      b.addEventListener("click", () => prepararManutencao(l.m));
      li.append(b);
    }
    ul.append(li);
  });

  const urgentes = todos.filter((l) => l.estado !== "ok").length;
  const alerta = $("alertaManutencao");
  alerta.hidden = urgentes === 0;
  alerta.textContent = "🔧 " + urgentes + (urgentes === 1 ? " manutenção vencida ou perto de vencer" : " manutenções vencidas ou perto de vencer") + ". Veja em Garagem › Manutenção.";

  const hist = $("listaManutencao");
  hist.innerHTML = "";
  const doVeiculo = extras.manutencoes.filter((m) => m.veiculoId === veiculoAtivo);
  if (!doVeiculo.length) return listaVazia(hist, "Nenhuma manutenção deste veículo ainda.");
  emPartes(hist, maisRecentes(doVeiculo), (m) => criarItem(
    "neutro", nomeManutencao(m), formatarData(m.data) + " • " + kmDaManutencao(m), formatarMoeda(m.valor),
    () => removerExtra("manutencoes", m.id), perguntaExcluirComDespesa("esta manutenção", "manutencao", m.id), () => editarRegistro("manutencoes", m.id)
  ));
}

/* --- 3. Gráficos (canvas, sem bibliotecas) --- */
function intervaloFiltro() {
  const periodo = $("filtroPeriodo").value, p = obterPeriodos();
  if (periodo === "semana") return p[1];
  if (periodo === "mes") return p[2];
  const hoje = new Date(), dia = dataParaTexto(hoje);
  if (periodo === "mespassado" || periodo === "anopassado") return periodoDoResumo(periodo);
  if (periodo === "30dias") return { inicio: deslocar(dia, -29), fim: dia };
  if (periodo === "ano") return { inicio: hoje.getFullYear() + "-01-01", fim: hoje.getFullYear() + "-12-31" };
  return { inicio: "", fim: "" };
}
const foraDoIntervalo = (data, i) => (i.inicio && data < i.inicio) || (i.fim && data > i.fim);

// Início da semana (segunda), mês ou o próprio dia
function chaveGrupo(data, agrup) {
  if (agrup === "mes") return data.slice(0, 7);
  if (agrup === "semana") {
    const [a, m, d] = data.split("-").map(Number);
    const dt = new Date(a, m - 1, d);
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return dataParaTexto(dt);
  }
  return data;
}

function rotuloGrupo(chave, agrup) {
  const [a, m, d] = chave.split("-");
  if (agrup === "mes") return m + "/" + a;
  return (agrup === "semana" ? "sem " : "") + d + "/" + m;
}

// Soma ganhos e despesas por grupo, respeitando o filtro de período
function agruparMovimentacoes(agrup, intervalo) {
  const grupos = {};
  doLucro().forEach((m) => {
    if (intervalo && foraDoIntervalo(m.data, intervalo)) return;
    const k = chaveGrupo(m.data, agrup);
    if (ehDespesaPessoal(m)) return;                    // gráficos de lucro, recordes e desempenho: só o dinheiro do trabalho
    grupos[k] = grupos[k] || { g: 0, d: 0 };
    if (m.tipo === "ganho") grupos[k].g += m.valor; else grupos[k].d += m.valor;
  });
  return grupos;
}

function dadosGrafico() {
  const agrup = $("filtroAgrupar").value;
  const grupos = agruparMovimentacoes(agrup, intervaloFiltro());
  const chaves = Object.keys(grupos).sort(), variosAnos = agrup !== "mes" && chaves.length > 1 && chaves[0].slice(0, 4) !== chaves[chaves.length - 1].slice(0, 4);
  let acumulado = 0;
  return chaves.map((k) => {
    const lucro = arred(grupos[k].g - grupos[k].d);
    acumulado = arred(acumulado + lucro);
    return { rotulo: rotuloGrupo(k, agrup), nome: rotuloGrupo(k, agrup) + (variosAnos ? "/" + k.slice(0, 4) : ""), g: arred(grupos[k].g), d: arred(grupos[k].d), l: lucro, a: acumulado };
  });
}

// Número do eixo vertical: com passo pequeno mostra as casas (0,5 e 1, não "1" duas vezes); milhões abreviados, para caber na margem
function rotuloDoEixo(v, passo) {
  if (Math.abs(v) >= 1e6) return formatarNumero(arred(v / 1e6)) + " mi";
  return formatarNumero((passo < 2 ? arred(v) : Math.round(v)) || 0);
}
function desenharGrafico() {
  const canvas = $("canvasGrafico"), categorias = tipoGrafico === "categorias";
  canvas.hidden = categorias;
  $("graficoCategorias").hidden = !categorias;
  $("legendaGrafico").hidden = categorias;
  resumirGrafico();
  $("tooltipGrafico").hidden = true;
  if (categorias) return renderizarCategorias();

  const pts = dadosGrafico();
  const larg = canvas.clientWidth || 300, alt = 260, dpr = window.devicePixelRatio || 1;
  canvas.width = larg * dpr;
  canvas.height = alt * dpr;
  const c = canvas.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.font = "12px system-ui, sans-serif";
  c.textBaseline = "middle";

  const esq = 56, dir = 8, topo = 10, base = 30;
  layoutGrafico = { pts, esq, larg, slot: 1 };
  if (!pts.length) {
    c.fillStyle = COR_TEXTO; c.textAlign = "center";
    c.fillText("Sem movimentações neste período.", larg / 2, alt / 2);
    return;
  }

  const series = tipoGrafico === "barras" ? [(p) => p.g, (p) => p.d] : tipoGrafico === "lucro" ? [(p) => p.l] : [(p) => p.a];
  const valores = pts.flatMap((p) => series.map((f) => f(p)));
  let max = Math.max(0, ...valores);
  const min = Math.min(0, ...valores);
  if (max === min) max = 1;
  const w = larg - esq - dir, h = alt - topo - base, slot = w / pts.length;
  layoutGrafico.slot = slot;
  const y = (v) => topo + ((max - v) / (max - min)) * h;

  // Linhas de grade e valores do eixo vertical
  c.textAlign = "right"; c.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4;
    c.strokeStyle = COR_GRADE; c.fillStyle = COR_TEXTO;
    c.beginPath(); c.moveTo(esq, y(v)); c.lineTo(larg - dir, y(v)); c.stroke();
    c.fillText(rotuloDoEixo(v, (max - min) / 4), esq - 6, y(v));
  }
  c.strokeStyle = "#5b4b8a";
  c.beginPath(); c.moveTo(esq, y(0)); c.lineTo(larg - dir, y(0)); c.stroke();

  // Rótulos do eixo horizontal (pula alguns quando há muitos)
  c.textAlign = "center"; c.fillStyle = COR_TEXTO;
  const passo = Math.ceil(pts.length / Math.max(1, Math.floor(w / 52)));
  pts.forEach((p, i) => { if (i % passo === 0) c.fillText(p.rotulo, esq + (i + 0.5) * slot, alt - base / 2); });

  if (tipoGrafico === "evolucao") {
    c.strokeStyle = COR_VIOLETA; c.lineWidth = 2.5; c.beginPath();
    pts.forEach((p, i) => { const px = esq + (i + 0.5) * slot; if (i) c.lineTo(px, y(p.a)); else c.moveTo(px, y(p.a)); });
    c.stroke();
    c.fillStyle = COR_VIOLETA;
    pts.forEach((p, i) => { c.beginPath(); c.arc(esq + (i + 0.5) * slot, y(p.a), 3.5, 0, Math.PI * 2); c.fill(); });
  } else {
    const largBarra = (slot * 0.7) / series.length;
    pts.forEach((p, i) => series.forEach((f, j) => {
      const v = f(p);
      c.fillStyle = tipoGrafico === "barras" ? (j === 0 ? COR_VERDE : COR_VERMELHO) : (v >= 0 ? COR_VERDE : COR_VERMELHO);
      c.fillRect(esq + i * slot + slot * 0.15 + j * largBarra, Math.min(y(v), y(0)), largBarra, Math.abs(y(v) - y(0)) || 1);
    }));
  }
}

// Balão com os valores do grupo tocado ou sob o mouse
function mostrarTooltip(ev) {
  const t = $("tooltipGrafico"), L = layoutGrafico;
  if (!L || !L.pts.length || tipoGrafico === "categorias") return;
  const x = ev.clientX - $("canvasGrafico").getBoundingClientRect().left;
  const i = Math.floor((x - L.esq) / L.slot);
  if (i < 0 || i >= L.pts.length) { t.hidden = true; return; }
  const p = L.pts[i];
  const linhas = [el("strong", "", p.nome), el("span", "", "Ganhos: " + formatarMoeda(p.g)), el("span", "", "Despesas: " + formatarMoeda(p.d)), el("span", "", "Lucro: " + formatarMoeda(p.l))];
  if (tipoGrafico === "evolucao") linhas.push(el("span", "", "Acumulado: " + formatarMoeda(p.a)));
  t.replaceChildren(...linhas);
  t.hidden = false;
  t.style.left = Math.min(Math.max(L.esq + (i + 0.5) * L.slot, 80), L.larg - 80) + "px";
}

// Despesas por categoria, da maior para a menor (respeita o filtro de período)
// Ganhos, despesas e lucro do período escolhido, com a mesma conta das barras
function resumirGrafico() {
  const d = dadosGrafico(), soma = (k) => arred(d.reduce((s, x) => s + x[k], 0)), box = $("resumoGrafico");
  box.hidden = !d.length;
  box.replaceChildren(linhaInfo("Ganhos", formatarMoeda(soma("g")), "g"), linhaInfo("Despesas", formatarMoeda(soma("d")), "d"), linhaInfo("Lucro", formatarMoeda(arred(soma("g") - soma("d")))));
  const texto = d.length ? compararPeriodo() : "";
  $("comparaGrafico").textContent = texto;
  $("comparaGrafico").hidden = !texto;
}
// O período escolhido contra os mesmos dias do anterior (dia 1 a 28 contra dia 1 a 28). Sem nada no anterior, não compara
function mesmosDias(periodo, hoje = new Date()) {
  const p = obterPeriodos(), dia = dataParaTexto(hoje);
  let agora, antes, nome;
  if (periodo === "semana") { agora = [p[1].inicio, dia]; antes = [deslocar(p[1].inicio, -7), deslocar(dia, -7)]; nome = "da semana passada"; }
  else if (periodo === "mes") {
    const ultimo = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
    agora = [p[2].inicio, dia]; nome = "do mês passado";
    antes = [dataParaTexto(new Date(ultimo.getFullYear(), ultimo.getMonth(), 1)), dataParaTexto(new Date(ultimo.getFullYear(), ultimo.getMonth(), Math.min(hoje.getDate(), ultimo.getDate())))];
  } else return null;
  const a = calcularTotais(...agora), b = calcularTotais(...antes);
  return b.ganhos > 0 || b.despesas > 0 ? { a, b, nome } : null;
}
function compararPeriodo(hoje = new Date()) {
  const c = mesmosDias($("filtroPeriodo").value, hoje);
  if (!c) return "";
  const { a, b, nome } = c;
  const dif = (rotulo, x, y) => { const v = arred(x - y); return rotulo + (v === 0 ? (rotulo === "lucro" ? " igual" : " iguais") : " " + formatarMoeda(Math.abs(v)) + (v > 0 ? " a mais" : " a menos")); };
  return "Comparando com os mesmos dias " + nome + ": " + dif("ganhos", a.ganhos, b.ganhos) + ", " + dif("despesas", a.despesas, b.despesas) + " e " + dif("lucro", a.lucro, b.lucro) + ".";
}
function renderizarCategorias() {
  const box = $("graficoCategorias"), intervalo = intervaloFiltro();
  box.innerHTML = "";
  const temGanhos = categoriasDoGrafico(box, "ganho", intervalo);
  if (temGanhos) box.append(el("h4", "cat-titulo", "Para onde foi"));
  categoriasDoGrafico(box, "despesa", intervalo);
  if (temGanhos) box.prepend(el("h4", "cat-titulo", "De onde veio"));
}
function categoriasDoGrafico(box, tipo, intervalo) {
  const totais = {}, ganho = tipo === "ganho";
  let soma = 0;
  doLucro().forEach((m) => {
    if (m.tipo !== tipo || foraDoIntervalo(m.data, intervalo)) return;
    const nome = !ganho && ehDespesaPessoal(m) ? m.categoria + " (pessoal)" : m.categoria;
    totais[nome] = (totais[nome] || 0) + m.valor;
    soma += m.valor;
  });
  const ordem = Object.keys(totais).sort((a, b) => totais[b] - totais[a]);
  if (ganho && !ordem.length) return false;
  const compras = !ganho && typeof comprasLancadas === "function" ? arred(comprasLancadas().filter((m) => !foraDoIntervalo(m.data, intervalo)).reduce((s, m) => s + m.valor, 0)) : 0;
  if (compras > 0) box.append(el("p", "dica", ROTULO_COMPRAS + ": " + formatarMoeda(compras) + "."));
  if (!ordem.length) { box.append(el("p", "dica", "Sem despesas neste período.")); return false; }
  ordem.forEach((cat) => {
    const pct = (totais[cat] / soma) * 100;
    const topo = el("div", "cat-topo");
    topo.append(el("span", "", cat), el("span", "", formatarMoeda(arred(totais[cat])) + " • " + Math.round(pct) + "%"));
    const barra = el("div", "barra"), cheio = el("div", "barra-preenchimento");
    cheio.style.width = pct + "%";
    cheio.style.background = ganho ? "var(--verde)" : "var(--vermelho)";
    barra.append(cheio);
    const linha = el("div", "cat-linha" + (ganho ? " cat-ganho" : ""));
    linha.append(topo, barra);
    box.append(linha);
  });
  return true;
}

/* --- 4. Jornada de trabalho --- */
const paraMinutos = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const horasTexto = (min) => Math.floor(min / 60) + "h" + String(min % 60).padStart(2, "0");

async function aoSalvarTurno(ev) {
  ev.preventDefault();
  const data = $("dataTurno").value, ini = $("inicioTurno").value, fim = $("fimTurno").value;
  const ganhos = num("ganhosTurno"), entregas = num("entregasTurno"), km = num("kmTurno");

  if (!data || !ini || !fim) return aviso("mensagemTurno", "Informe data, início e término.", true);
  let minutos = paraMinutos(fim) - paraMinutos(ini);
  if (minutos === 0) return aviso("mensagemTurno", "Início e término não podem ser iguais.", true);
  if (minutos < 0) minutos += 1440; // turno que passa da meia-noite
  // o turno encerrado pelo cronômetro, com ou sem correção; com outra data e outro horário já é outro turno, e o encerrado continua guardado
  const doCronometro = prefillTurno && (prefillTurno.data === data || (prefillTurno.ini === ini && prefillTurno.fim === fim)) ? prefillTurno : null;
  if (prefillTurno && !doCronometro) pausaPendente = 0;
  if (doCronometro && extras.turnos.some((x) => x.id === doCronometro.id)) { soltarFormularioDoTurno(); return aviso("mensagemTurno", "Este turno já foi registrado.", true); }
  minutos = Math.max(1, minutos - pausaPendente); // desconta as pausas (duração efetiva)
  if (!isFinite(ganhos) || ganhos < 0) return aviso("mensagemTurno", "Informe os ganhos do turno.", true);
  if (!Number.isInteger(entregas) || entregas < 0) return aviso("mensagemTurno", "Informe a quantidade de " + rotuloQuantidade(2) + " (número inteiro).", true);

  const automatico = prefillTurno && prefillTurno.data === data && prefillTurno.ini === ini && prefillTurno.fim === fim;
  const novoTurno = { id: doCronometro ? doCronometro.id : gerarId(), data, inicio: ini, fim, minutos, ganhos: arred(ganhos), entregas, pausaMin: pausaPendente, registro: automatico ? "automático" : "manual", veiculoId: veiculoIdValido(doCronometro && doCronometro.veiculoId) || veiculoIdValido(veiculoAtivo), ...(isFinite(km) && km >= 0 ? { km } : {}) };
  const erro = await gravarOuDesfazer(() => {
    extras.turnos.push(novoTurno);
    salvarExtras("turnos");
    definirFonteDoTurno(novoTurno.id, $("fonteTurno") ? $("fonteTurno").value : "", atividadeDoSelect("fonteTurno"));   // etapa 3b + atividade
  });
  if (erro) return aviso("mensagemTurno", erro, true);
  atividadeFormTurno = undefined;
  if ($("calcTurno")) delete $("calcTurno").dataset.fonte;
  marcarPreenchidoPeloApp(CALCULADORAS.fonteTurno, false);
  soltarFormularioDoTurno();
  if (turnoEncerrado && turnoEncerrado.id === novoTurno.id) { turnoEncerrado = null; salvarTurnoEncerrado(); }   // só agora ele deixa de estar guardado
  aviso("mensagemTurno", "Turno registrado" + emOutroDia(data) + "!", false);
  atualizarTela();
  renderizarCalculadora("fonteTurno");
}

function soltarFormularioDoTurno() {
  pausaPendente = 0;
  prefillTurno = null;
  marcarSemFonte("fonteTurno", false);                // o próximo turno volta a vir com a fonte padrão
  ["ganhosTurno", "entregasTurno", "kmTurno"].forEach((id) => { $(id).value = ""; });
}

function renderizarTurnos() {
  const resumo = $("resumoTurnos"), ul = $("listaTurnos");
  resumo.innerHTML = "";
  ul.innerHTML = "";
  if (!extras.turnos.length) {
    resumo.append(el("p", "dica", "Registre um turno para ver suas médias."));
    return listaVazia(ul, "Nenhum turno registrado ainda.");
  }
  const t = extras.turnos.reduce((s, x) => ({ min: s.min + x.minutos, g: s.g + x.ganhos }), { min: 0, g: 0 });
  // média por entrega e por corrida separadas: cada turno conta na sua atividade (da fonte, da ligação ou da profissão)
  const porAtividade = { entrega: { g: 0, q: 0, n: 0 }, corrida: { g: 0, q: 0, n: 0 } };
  extras.turnos.forEach((x) => { const p = porAtividade[atividadeDoTurno(x.id)]; p.g += x.ganhos; p.q += x.entregas; p.n++; });
  const medias = ["entrega", "corrida"].filter((a) => porAtividade[a].n > 0);
  resumo.append(
    linhaInfo("Horas trabalhadas (total)", horasTexto(t.min)),
    linhaInfo("Ganhos nos turnos", formatarMoeda(arred(t.g)), "g"),
    linhaInfo("Média por hora", formatarMoeda(arred(t.g / (t.min / 60))), "g"),
    ...medias.map((a, i) => linhaInfo("Média por " + ATIVIDADES[a].um + (medias.length > 1 ? " (" + porAtividade[a].q + ")" : ""),
      porAtividade[a].q > 0 ? formatarMoeda(arred(porAtividade[a].g / porAtividade[a].q)) : "—", i === 0 ? "l g" : "g"))
  );
  emPartes(ul, maisRecentes(extras.turnos), (x) => {
    const ganhoLancado = movimentacaoDoTurno(x.id), lancado = Boolean(ganhoLancado);
    const li = criarItem(
      "ganho",
      formatarData(x.data) + " • " + x.inicio + " às " + x.fim + " (" + horasTexto(x.minutos) + ")",
      (moduloAtivo("garagem") ? (veiculoIdValido(x.veiculoId) ? nomeDoVeiculo(x.veiculoId) : "Sem veículo associado") + " • " : "") + formatarMoeda(arred(x.ganhos / (x.minutos / 60))) + "/h • " + x.entregas + " " + rotuloQuantidade(x.entregas, atividadeDoTurno(x.id)) + (x.entregas > 0 ? " • " + formatarMoeda(arred(x.ganhos / x.entregas)) + "/" + rotuloQuantidade(1, atividadeDoTurno(x.id)) : "") + (fonteDoTurno(x.id) ? " • " + fonteDoTurno(x.id).nome : "") + (x.registro === "manual" ? " • horário manual" : "") + (lancado ? " • ganho lançado" : ""),
      formatarMoeda(x.ganhos),
      () => removerExtra("turnos", x.id),
      lancado ? "Excluir este turno? O ganho de " + formatarMoeda(ganhoLancado.valor) + " lançado por ele no Financeiro também será excluído." : undefined, () => editarRegistro("turnos", x.id)
    );
    if (!lancado && x.ganhos > 0) {   // permite lançar depois (turno finalizado sem lançar)
      const b = el("button", "btn-lancar", "Lançar ganho");
      b.type = "button";
      b.addEventListener("click", () => lancarGanhoDoHistorico(x));
      li.insertBefore(b, li.querySelector(".btn-excluir"));
    }
    return li;
  });
}

async function lancarGanhoDoHistorico(turno) {
  if (!confirmarPossivelDuplicidade(turno)) return;
  let r = "";
  const erro = await gravarOuDesfazer(() => { r = sincronizarMovimentacaoDoTurno(turno, categoriaDoTurno(turno.id)); });   // a categoria segue a fonte e a atividade
  if (erro) return toast(erro, true);
  if (r === "criado") toast(formatarMoeda(turno.ganhos) + " lançados em " + formatarData(turno.data) + ".");
  atualizarTela();
}

/* --- 5. Cofrinho de objetivos --- */
async function aoCriarObjetivo(ev) {
  ev.preventDefault();
  const nome = $("nomeObjetivo").value.trim(), meta = num("metaObjetivo");
  if (nome === "") return aviso("mensagemCofrinho", "Dê um nome ao objetivo.", true);
  if (!isFinite(meta) || meta <= 0) return aviso("mensagemCofrinho", "Informe um valor desejado maior que zero.", true);
  const erro = await gravarOuDesfazer(() => { extras.objetivos.push({ id: gerarId(), nome: nome.slice(0, 40), meta: arred(meta), guardado: 0 }); salvarExtras("objetivos"); });
  if (erro) return aviso("mensagemCofrinho", erro, true);
  $("nomeObjetivo").value = "";
  $("metaObjetivo").value = "";
  aviso("mensagemCofrinho", "Objetivo criado!", false);
  atualizarExtras();
}

// sinal = 1 (guardar) ou -1 (retirar)
async function movimentarObjetivo(id, sinal, valor) {
  const o = extras.objetivos.find((x) => x.id === id);
  if (!o) return;
  if (!isFinite(valor) || !(arred(valor) > 0)) return aviso("mensagemCofrinho", "Informe um valor maior que zero.", true);
  if (valor > NUMERO_MAX || o.guardado + sinal * valor > NUMERO_MAX) return aviso("mensagemCofrinho", "Número alto demais. O máximo é 9.999.999,99.", true);
  if (sinal < 0 && valor > o.guardado) return aviso("mensagemCofrinho", "Você só pode retirar até " + formatarMoeda(o.guardado) + ".", true);
  const erro = await gravarOuDesfazer(() => { o.guardado = arred(o.guardado + sinal * valor); salvarExtras("objetivos"); });
  if (erro) return aviso("mensagemCofrinho", erro, true);
  aviso("mensagemCofrinho", "", false);
  camposComRascunho($("listaObjetivos")).filter((c) => c.dataset.rascunho === "objetivo:" + id).forEach((c) => { c.value = ""; });      // este valor já foi usado
  toast(sinal > 0 ? "Valor guardado no cofrinho!" : "Valor retirado do cofrinho.");
  atualizarExtras();
}

function renderizarObjetivos() { manterDigitado($("listaObjetivos"), desenharObjetivos); }
function desenharObjetivos() {
  const somaObj = (k) => formatarMoeda(arred(extras.objetivos.reduce((s, o) => s + o[k], 0)));
  $("cofTotal").hidden = extras.objetivos.length < 2;
  $("cofTotal").textContent = "Guardado nos " + extras.objetivos.length + " objetivos: " + somaObj("guardado") + " de " + somaObj("meta");
  const box = $("listaObjetivos");
  box.innerHTML = "";
  if (!extras.objetivos.length) { box.append(el("p", "dica", "Nenhum objetivo ainda. Crie o primeiro acima!")); return; }
  extras.objetivos.forEach((o) => {
    const pct = Math.min(100, (o.guardado / o.meta) * 100), falta = Math.max(0, arred(o.meta - o.guardado));
    const barra = el("div", "barra"), cheio = el("div", "barra-preenchimento");
    cheio.style.width = pct + "%";
    barra.append(cheio);

    const campo = el("input");
    campoNumero(campo); campo.placeholder = "Valor (R$)"; campo.inputMode = "decimal"; campo.dataset.rascunho = "objetivo:" + o.id; campo.setAttribute("aria-label", "Valor para " + o.nome);
    const guardar = el("button", "btn-secundario", "+ Guardar");
    const retirar = el("button", "btn-secundario", "− Retirar");
    const excluir = el("button", "btn-excluir", "Excluir"), editar = el("button", "btn-editar", "Editar"), ritmo = el("p", "dica cof-ritmo"), atalhos = el("div", "cof-atalhos");
    excluir.setAttribute("aria-label", "Excluir " + o.nome); editar.setAttribute("aria-label", "Editar " + o.nome); ritmo.setAttribute("role", "status");
    [10, 50, 100].forEach((n) => { const b = el("button", "btn-alternar", "+ R$ " + n); b.type = "button"; b.setAttribute("aria-label", "+ R$ " + n + " no valor de " + o.nome); b.onclick = () => { campo.value = arred((parseFloat(campo.value) || 0) + n); mostrarRitmo(); }; atalhos.append(b); });
    const mostrarRitmo = () => { const v = parseFloat(campo.value), meses = v > 0 && falta > 0 ? Math.ceil(arred(falta / v)) : 0; ritmo.textContent = meses ? "Guardando " + formatarMoeda(arred(v)) + " por mês, " + (meses === 1 ? "falta 1 mês." : "faltam " + formatarNumero(meses) + " meses.") : ""; };
    campo.addEventListener("input", mostrarRitmo); campo.aoVoltar = mostrarRitmo;
    editar.onclick = () => editarRegistro("objetivos", o.id);
    [guardar, retirar, excluir, editar].forEach((b) => { b.type = "button"; });
    guardar.onclick = () => movimentarObjetivo(o.id, 1, parseFloat(campo.value));
    retirar.onclick = () => movimentarObjetivo(o.id, -1, parseFloat(campo.value));
    excluir.onclick = () => { if (confirm("Excluir este objetivo?" + (o.guardado > 0 ? " O registro de " + formatarMoeda(o.guardado) + " guardados nele também será apagado (seus ganhos e despesas não mudam)." : ""))) removerExtra("objetivos", o.id); };
    const acoes = el("div", "acoes-objetivo");
    acoes.append(campo, guardar, retirar, editar, excluir, atalhos, ritmo);

    const card = el("div", "objetivo");
    card.append(
      el("h3", "", o.nome + (falta === 0 ? " 🎉" : "")),
      barra,
      el("p", "progresso-texto", Math.floor(pct) + "% • " + formatarMoeda(o.guardado) + " de " + formatarMoeda(o.meta)),
      el("p", "dica", falta === 0 ? "Objetivo alcançado!" : "Faltam " + formatarMoeda(falta)),
      acoes
    );
    box.append(card);
  });
}

/* --- 6. Recordes pessoais --- */
// Encontra o maior valor de um objeto de grupos: devolve { chave, valor } ou null
function melhorDe(obj, valorFn) {
  let melhor = null;
  Object.keys(obj).forEach((k) => {
    const v = valorFn(obj[k]);
    if (melhor === null || v > melhor.valor) melhor = { chave: k, valor: v };
  });
  return melhor;
}

function renderizarRecordes() {
  const dias = agruparMovimentacoes("dia"), semanas = agruparMovimentacoes("semana"), meses = agruparMovimentacoes("mes");
  const quantos = { entrega: {}, corrida: {} }, porHora = {}, atendimentosDia = {};
  extras.atendimentos.forEach((a) => { atendimentosDia[a.data] = (atendimentosDia[a.data] || 0) + 1; });
  extras.turnos.forEach((t) => {
    const q = quantos[atividadeDoTurno(t.id)];
    q[t.data] = (q[t.data] || 0) + t.entregas;
    if (t.minutos > 0) porHora[t.id] = { v: t.ganhos / (t.minutos / 60), data: t.data };
  });
  const moeda = (v) => formatarMoeda(arred(v));
  const lista = [
    ["🏆 Melhor dia de faturamento", melhorDe(dias, (x) => x.g), moeda, formatarData],
    ["📅 Melhor semana", melhorDe(semanas, (x) => x.g), moeda, (k) => formatarData(k).slice(0, 5) + " a " + formatarData(deslocar(k, 6))],
    ["🗓️ Melhor mês", melhorDe(meses, (x) => x.g), moeda, nomeDoMesHistorico],
    ...["entrega", "corrida"].filter((a) => Object.keys(quantos[a]).length || (!extras.turnos.length && atividadeJornada() === a))
      .map((a) => [(a === "entrega" ? "📦" : "🚗") + " Mais " + ATIVIDADES[a].varios + " em um dia", melhorDe(quantos[a], (x) => x), (v) => v + " " + rotuloQuantidade(v, a), formatarData]),
    ["💰 Maior lucro líquido diário", melhorDe(dias, (x) => x.g - x.d), moeda, formatarData],
    ["⚡ Recorde de ganhos por hora", melhorDe(porHora, (x) => x.v), (v) => moeda(v) + "/h", (k) => formatarData(porHora[k].data)],
    ["✂️ Mais atendimentos em um dia", melhorDe(atendimentosDia, (x) => x), (v) => v + (v === 1 ? " atendimento" : " atendimentos"), formatarData]
  ].filter(([titulo]) => {   // etapa 5: recordes de um módulo desligado saem da grade (os dados continuam guardados)
    if (/^(📦|🚗|⚡)/u.test(titulo)) return moduloAtivo("jornada");
    if (titulo.startsWith("✂️")) return moduloAtivo("servicos");
    return true;
  });
  const grade = $("gradeRecordes");
  grade.innerHTML = "";
  lista.forEach(([titulo, m, formatarValor, formatarChave]) => {
    const ok = m && m.valor > 0;
    const card = el("div", "stat");
    card.append(el("span", "", titulo), el("strong", "", ok ? formatarValor(m.valor) : "—"), el("small", "", ok ? formatarChave(m.chave) : "Sem dados ainda"));
    grade.append(card);
  });
}

/* --- Backup: inclui os dados novos (e continua aceitando backups antigos) --- */
const temDadosExtras = () => Object.keys(extras).some((n) => extras[n].length > 0) || metaSemanal > 0;

/* --- Hodômetro nas restaurações e importações: o km nunca diminui automaticamente ---
   Candidatos por veículo: kmAtual (estado atual e backup), kmFinal dos abastecimentos e km das manutenções (atuais e do backup).
   Só valem números finitos >= 0; sem nenhum válido, 0. Um veículo nunca é descartado por ter km inválido. */
const kmCandidato = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);
function maioresKmPorVeiculo(...fontes) {                     // fontes: { veiculos, combustivel, manutencoes }
  const maiores = new Map();
  const considerar = (id, valor) => { const km = kmCandidato(valor); if (typeof id === "string" && km !== null && !(maiores.get(id) >= km)) maiores.set(id, km); };
  fontes.forEach((f) => {
    if (!f) return;
    (Array.isArray(f.veiculos) ? f.veiculos : []).forEach((v) => { if (v) considerar(v.id, v.kmAtual); });
    (Array.isArray(f.combustivel) ? f.combustivel : []).forEach((c) => { if (c) considerar(c.veiculoId, c.kmFinal); });
    (Array.isArray(f.manutencoes) ? f.manutencoes : []).forEach((m) => { if (m) considerar(m.veiculoId, m.km); });
  });
  return maiores;
}
const comMaiorKm = (v, maiores) => ({ ...v, kmAtual: maiores.has(v.id) ? maiores.get(v.id) : 0 });
// Veículo padrão criado automaticamente e nunca usado (mesma regra da importação e da sincronização)
const ehVeiculoPadraoVazio = (v, ...fontes) => v.apelido === "Minha moto" && !v.marca && !v.modelo && !v.placa && !(kmCandidato(v.kmAtual) > 0)
  && !fontes.some((f) => f && [...(Array.isArray(f.combustivel) ? f.combustivel : []), ...(Array.isArray(f.estimativas) ? f.estimativas : []), ...(Array.isArray(f.manutencoes) ? f.manutencoes : [])].some((r) => r && r.veiculoId === v.id));
// Restauração (substitui o estado): veículos do backup com o maior km conhecido + veículos que só existem no estado atual.
function mesclarVeiculosRestaurados(restaurado, atual) {      // restaurado/atual: { veiculos, combustivel, manutencoes }
  const maiores = maioresKmPorVeiculo(atual, restaurado);
  const doBackup = (Array.isArray(restaurado.veiculos) ? restaurado.veiculos : []).filter((v) => v && typeof v === "object" && typeof v.id === "string").map((v) => comMaiorKm(v, maiores));
  const ids = new Set(doBackup.map((v) => v.id));
  const soAqui = (Array.isArray(atual.veiculos) ? atual.veiculos : []).filter((v) => v && typeof v.id === "string" && !ids.has(v.id) && !(doBackup.length && ehVeiculoPadraoVazio(v, atual, restaurado)))
    .map((v) => comMaiorKm(v, maiores));
  return [...doBackup, ...soAqui];
}

function importarExtras(pacote) {
  // Hodômetro: maior km válido entre o estado atual e o backup (calculado antes de qualquer alteração)
  const maioresKm = maioresKmPorVeiculo(extras, pacote);
  const veiculosDoBackup = (Array.isArray(pacote.veiculos) ? pacote.veiculos : []).filter((v) => v && typeof v === "object" && typeof v.id === "string").map((v) => comMaiorKm(v, maioresKm));
  // Se o app só tem o veículo padrão vazio, ele sai para dar lugar aos veículos do backup
  const padrao = extras.veiculos[0];
  if (Array.isArray(pacote.veiculos) && pacote.veiculos.length && extras.veiculos.length === 1 && padrao.apelido === "Minha moto" && !padrao.marca && padrao.kmAtual === 0
      && !extras.combustivel.some((c) => c.veiculoId === padrao.id) && !extras.estimativas.some((c) => c.veiculoId === padrao.id) && !extras.manutencoes.some((m) => m.veiculoId === padrao.id)) {
    extras.veiculos = [];
  }
  let entraram = 0;
  Object.keys(extras).forEach((nome) => {
    const lista = nome === "veiculos" ? veiculosDoBackup : Array.isArray(pacote[nome]) ? pacote[nome] : [];
    const ids = new Set(extras[nome].map((i) => i.id));
    lista.forEach((i) => {
      if (itemExtraValido(nome, i) && !ids.has(i.id)) { extras[nome].push(i); ids.add(i.id); if (nome !== "turnoFontes") entraram++; }
    });
    if (nome === "veiculos") {                       // veículo que já existia e veio no backup: o km só sobe, os demais campos não mudam
      const noBackup = new Set(veiculosDoBackup.map((v) => v.id));
      extras.veiculos.forEach((v) => { if (noBackup.has(v.id) && maioresKm.get(v.id) > v.kmAtual) v.kmAtual = maioresKm.get(v.id); });
    }
    if (nome === "fontes") {                         // uma padrão por atividade: vale a daqui, e a do arquivo entra como fonte comum
      const comPadrao = new Set();
      extras.fontes.forEach((f) => { if (f.padrao !== true) return; if (comPadrao.has(grupoDaFonte(f))) delete f.padrao; else comPadrao.add(grupoDaFonte(f)); });
    }
    salvarExtras(nome);
  });
  const meta = parseFloat(pacote.metaSemanal);
  if (metaSemanal <= 0 && isFinite(meta) && meta > 0) {
    metaSemanal = meta;
    gravarPreferencia(CHAVE_META, String(meta));
    $("campoMeta").value = meta;
  }
  const prog = normalizarPrograma(pacote.fidelidade);   // etapa 7: só preenche se este aparelho ainda não tem programa
  if (prog) {                                            // os programas adicionais que faltam aqui entram (nada é trocado nem apagado)
    const aqui = programaSalvo ? programaGravado() : null, tenho = new Set(aqui ? extrasDoPrograma(aqui).map((p) => p.id) : []);
    const novos = extrasDoPrograma(prog).filter((p) => !tenho.has(p.id));
    if (!aqui) salvarPrograma(prog); else if (novos.length) salvarPrograma(comExtras(aqui, [...extrasDoPrograma(aqui), ...novos]));
  }
  const mensal = parseFloat(pacote.metaMensal);
  if (metaMensal <= 0 && isFinite(mensal) && mensal > 0) {
    metaMensal = mensal;
    gravarPreferencia(CHAVE_META_MENSAL, String(mensal));
    $("campoMetaMensal").value = mensal;
  }
  const idsVeiculos = new Set(extras.veiculos.map((v) => v.id));
  let soltos = false;
  extras.turnos.forEach((t) => { if (t.veiculoId && !idsVeiculos.has(t.veiculoId)) { t.veiculoId = null; soltos = true; } });
  if (soltos) salvarExtras("turnos");                // turno importado de um veículo que não veio no backup
  prepararVeiculos(); // liga registros importados sem veículo ao veículo padrão
  return entraram;
}

/* ---------- 6.3 Passo 2: garagem, turno ao vivo, metas, resumo e alertas ---------- */

// Planos (etapa 4): o limite de 1 veículo ativo do Free é decidido pelo SERVIDOR; o planos.js só repassa o que a tela precisa.
// null = sem limite conhecido (Premium, regra desligada, sem conta, sem internet ou servidor sem planos): nada é bloqueado
// aqui, e o banco continua garantindo a regra. Nunca apaga dados: veículos fora do limite só ficam "arquivados" na tela.
const regraPlano = () => (window.MovixPlanos && typeof window.MovixPlanos.regraVeiculos === "function" ? window.MovixPlanos.regraVeiculos() : null);

const CHAVE_VEICULO_ATIVO = "motograna:veiculoAtivo";
const CHAVE_TURNO = "motograna:turnoAtual";
const CHAVE_META_MENSAL = "motograna:metaMensal";
let veiculoAtivo = "";
let turnoAtual = null;   // { inicio: ms, pausas: [{ de: ms, ate: ms | null }] }
let metaMensal = 0;
let pausaPendente = 0;   // minutos de pausa do turno encerrado, usados ao registrar o turno
const CHAVE_TURNO_ENCERRADO = "motograna:turnoEncerrado";
let turnoEncerrado = null; // { id, inicio: ms, fim: ms, pausaMin } - encerrado, aguardando o resumo (não se perde se a página fechar)
let prefillTurno = null; // horários preenchidos pelo cronômetro (para saber se foram corrigidos à mão)

const moeda = (v) => formatarMoeda(arred(v));
const veiculoAtivoId = () => veiculoAtivo;
const veiculoIdValido = (id) => id && extras.veiculos.some((v) => v.id === id) ? id : null;
const nomeDoVeiculo = (id) => { const v = extras.veiculos.find((x) => x.id === id); return v ? v.apelido : "Veículo"; };
const nomeVeiculo = () => nomeDoVeiculo(veiculoAtivo);
const kmDoVeiculo = (vid) => Math.max(0,
  ...extras.veiculos.filter((v) => v.id === vid).map((v) => v.kmAtual),
  ...extras.combustivel.filter((c) => c.veiculoId === vid).map((c) => c.kmFinal),
  ...extras.manutencoes.filter((m) => m.veiculoId === vid).map((m) => m.km));
const kmAtual = () => kmDoVeiculo(veiculoAtivo);

/* --- Garagem --- */
// Garante um veículo padrão e liga a ele os registros antigos (sem veículo)
function prepararVeiculos() {
  if (!extras.veiculos.length) {
    extras.veiculos.push({ id: gerarId(), tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Minha moto", kmAtual: 0 });
    salvarExtras("veiculos");
  }
  const padrao = extras.veiculos[0].id;
  ["combustivel", "manutencoes"].forEach((nome) => {
    let mudou = false;
    extras[nome].forEach((i) => { if (!i.veiculoId) { i.veiculoId = padrao; mudou = true; } });
    if (mudou) salvarExtras(nome);
  });
  let salvo = "";
  try { salvo = localStorage.getItem(CHAVE_VEICULO_ATIVO) || ""; } catch (erro) { /* ignora */ }
  veiculoAtivo = extras.veiculos.some((v) => v.id === salvo) ? salvo : padrao;
}

function definirVeiculoAtivo(id) {
  veiculoAtivo = id;
  gravarPreferencia(CHAVE_VEICULO_ATIVO, id);
}

/* ---------- cadastro de veículo: listas de marca, modelo e ano ----------
   A lista (catalogo-veiculos.js) só é baixada quando o formulário é aberto. Cada campo tem uma lista (select) e a caixa de
   texto de sempre: escolher na lista copia o nome para a caixa (que fica oculta), e "Outra marca" / "Outro modelo" /
   "Mais antigo" mostram a caixa para digitar. O salvamento continua lendo só as caixas: mesmos campos e formato de antes.
   Sem a lista (não carregou, arquivo com erro, tipo "Outro"), os três campos ficam em texto livre, como antes. */
const VEIC_OUTRO = "__outro", CATALOGO_VEIC_VERSAO = "1", ANO_VEIC_MIN_LISTA = 1980;
let catalogoVeicPedido = false;
const catalogoVeiculos = () => {
  const c = window.CATALOGO_VEICULOS;
  const ok = c && typeof c === "object" && Object.values(c).every((marcas) => marcas && typeof marcas === "object"
    && Object.values(marcas).every((m) => Array.isArray(m) && m.length && m.every((x) => typeof x === "string" && x.trim())));
  return ok ? c : null;
};
function carregarCatalogoVeiculos() {
  if (catalogoVeiculos()) return atualizarListasVeiculo();
  if (catalogoVeicPedido) return;
  catalogoVeicPedido = true;
  const s = document.createElement("script");
  s.src = "catalogo-veiculos.js?v=" + CATALOGO_VEIC_VERSAO;
  s.onload = () => atualizarListasVeiculo();
  s.onerror = () => { catalogoVeicPedido = false; s.remove(); };       // segue em texto livre; tenta de novo na próxima abertura
  document.head.append(s);
}
function opcoesVeic(sel, primeira, valores, outro) {
  sel.replaceChildren();
  const add = (valor, texto) => { const o = el("option", "", texto); o.value = valor; sel.append(o); };
  add("", primeira);
  valores.forEach((v) => add(v, v));
  if (outro) add(VEIC_OUTRO, outro);
}
// mostra a lista ou a caixa de texto de um campo (e aponta o rótulo para o que estiver visível)
function modoCampoVeic(idSel, idCaixa, usarLista) {
  const sel = $(idSel), caixa = $(idCaixa), rotulo = caixa.closest("div").querySelector("label");
  sel.hidden = !usarLista;
  const digitar = !usarLista || sel.value === VEIC_OUTRO;
  caixa.hidden = !digitar;
  if (usarLista && !digitar) caixa.value = sel.value;                  // nome escolhido na lista (ou vazio)
  if (usarLista && digitar) caixa.setAttribute("aria-label", "Digite: " + rotulo.textContent); else caixa.removeAttribute("aria-label");
  rotulo.htmlFor = usarLista ? idSel : idCaixa;
}
function atualizarListasVeiculo() {
  const c = catalogoVeiculos(), marcas = c ? c[$("tipoVeic").value] : null;
  const anoSel = $("anoSel");
  if (c && anoSel.options.length === 0) {
    const anos = []; for (let a = new Date().getFullYear() + 1; a >= ANO_VEIC_MIN_LISTA; a--) anos.push(String(a));
    opcoesVeic(anoSel, "Selecione o ano", anos, "Mais antigo");
  }
  if (!marcas) {                                                        // sem lista para este tipo: texto livre
    if (!$("marcaSel").hidden) { $("marcaVeic").value = ""; $("modeloVeic").value = ""; }   // não leva o nome da lista do outro tipo
    modoCampoVeic("marcaSel", "marcaVeic", false); modoCampoVeic("modeloSel", "modeloVeic", false); modoCampoVeic("anoSel", "anoVeic", false);
    return;
  }
  const nomes = Object.keys(marcas).sort((a, b) => a.localeCompare(b, "pt-BR"));
  opcoesVeic($("marcaSel"), "Selecione a marca", nomes, "Outra marca");
  $("marcaVeic").value = "";
  modoCampoVeic("marcaSel", "marcaVeic", true);
  atualizarModelosVeiculo();
  if (anoSel.hidden) { anoSel.value = ""; $("anoVeic").value = ""; }    // voltando do texto livre: começa sem ano
  modoCampoVeic("anoSel", "anoVeic", true);
}
function atualizarModelosVeiculo() {
  const c = catalogoVeiculos(), marcas = c && c[$("tipoVeic").value], marca = $("marcaSel").value;
  const modeloSel = $("modeloSel");
  $("modeloVeic").value = "";
  if (!marcas || marca === VEIC_OUTRO) { modoCampoVeic("modeloSel", "modeloVeic", false); return; }   // marca fora da lista: modelo digitado
  opcoesVeic(modeloSel, marca ? "Selecione o modelo" : "Escolha a marca primeiro", marca && marcas[marca] ? marcas[marca] : [], marca ? "Outro modelo" : "");
  modeloSel.disabled = !marca;
  modoCampoVeic("modeloSel", "modeloVeic", true);
}
function aoEscolherNaListaVeic(idSel, idCaixa) {
  modoCampoVeic(idSel, idCaixa, true);
  if ($(idSel).value === VEIC_OUTRO) { $(idCaixa).value = ""; $(idCaixa).focus(); }
}
function iniciarListasVeiculo() {
  const det = $("formVeiculo").closest("details");
  det.addEventListener("toggle", () => { if (det.open) carregarCatalogoVeiculos(); });
  $("tipoVeic").addEventListener("change", () => { if (catalogoVeiculos()) atualizarListasVeiculo(); });
  $("marcaSel").addEventListener("change", () => { aoEscolherNaListaVeic("marcaSel", "marcaVeic"); atualizarModelosVeiculo(); });
  $("modeloSel").addEventListener("change", () => aoEscolherNaListaVeic("modeloSel", "modeloVeic"));
  $("anoSel").addEventListener("change", () => aoEscolherNaListaVeic("anoSel", "anoVeic"));
}

async function aoSalvarVeiculo(ev) {
  ev.preventDefault();
  const apelido = $("apelidoVeic").value.trim(), km = num("kmVeic"), ano = $("anoVeic").value.trim();
  if (apelido === "") return aviso("mensagemVeiculo", "Dê um apelido ao veículo.", true);
  if (ano !== "" && !(Number(ano) >= 1950 && Number(ano) <= new Date().getFullYear() + 1)) return aviso("mensagemVeiculo", "Informe um ano válido.", true);
  if (isFinite(km) && km < 0) return aviso("mensagemVeiculo", "A quilometragem não pode ser negativa.", true);
  if (km > KM_MAXIMO) return aviso("mensagemVeiculo", "Quilometragem acima do limite aceito (" + formatarNumero(KM_MAXIMO) + " km). Confira o número: depois de gravado ele não diminui.", true);
  // Limite do plano. O veículo padrão vazio (criado sozinho e nunca usado) é substituído, sem contar no limite.
  // Com conta, vale a situação do servidor (regraPlano); sem ela (sem conta, sem internet), a regra central do planos.js.
  const so = extras.veiculos.length === 1 ? extras.veiculos[0] : null;
  const usado = (id) => extras.turnos.some((t) => t.veiculoId === id) || (turnoAtual && turnoAtual.veiculoId === id) || (turnoEncerrado && turnoEncerrado.veiculoId === id);
  const regra = regraPlano(), lim = regra ? null : limiteDoPlano("veiculos", extras.veiculos.length);
  const limitado = Boolean(regra) || lim.limite !== null;
  const substituir = limitado && so && ehVeiculoPadraoVazio(so, extras) && !usado(so.id) ? so.id : null;
  if (!substituir) {
    if (regra && !regra.podeCadastrar && extras.veiculos.length > 0) return avisoLimite("mensagemVeiculo", { mensagem: regra.mensagem });
    if (lim && !lim.ok) return avisoLimite("mensagemVeiculo", lim);
  }
  const v = { id: gerarId(), tipo: $("tipoVeic").value, marca: $("marcaVeic").value.trim(), modelo: $("modeloVeic").value.trim(), ano, placa: $("placaVeic").value.trim().toUpperCase(), apelido: apelido.slice(0, 30), kmAtual: isFinite(km) ? km : 0 };
  const erro = await gravarOuDesfazer(() => {
    if (substituir) extras.veiculos = extras.veiculos.filter((x) => x.id !== substituir);
    extras.veiculos.push(v);
    salvarExtras("veiculos");
  });
  if (erro) return aviso("mensagemVeiculo", erro, true);
  definirVeiculoAtivo(v.id);
  $("formVeiculo").reset();
  if (catalogoVeiculos()) atualizarListasVeiculo();                     // as listas voltam ao início para o próximo cadastro
  $("formVeiculo").closest("details").open = false;
  aviso("mensagemVeiculo", "Veículo cadastrado!", false);
  atualizarTela();
}

async function aoExcluirVeiculo() {
  const id = veiculoAtivo;
  if (extras.veiculos.length <= 1) return toast("Mantenha ao menos um veículo cadastrado.", true);
  if (["combustivel", "estimativas", "manutencoes"].some((n) => extras[n].some((r) => r.veiculoId === id))) {
    return toast("Exclua antes os abastecimentos, cálculos de trajeto e manutenções deste veículo.", true);
  }
  if ((turnoAtual && turnoAtual.veiculoId === id) || (turnoEncerrado && turnoEncerrado.veiculoId === id)) {
    return toast("Encerre e registre o turno deste veículo antes de excluí-lo.", true);
  }
  const vinculados = extras.turnos.filter((t) => t.veiculoId === id).length;
  if (!confirm("Excluir o veículo " + nomeVeiculo() + "?" + (vinculados === 1 ? " O turno registrado com ele continua salvo, só fica sem veículo." : vinculados ? " Os " + vinculados + " turnos registrados com ele continuam salvos, só ficam sem veículo." : ""))) return;
  const erro = await gravarOuDesfazer(() => {
    if (vinculados) {                                // o histórico de turnos é preservado; só o vínculo é solto
      extras.turnos.forEach((t) => { if (t.veiculoId === id) t.veiculoId = null; });
      salvarExtras("turnos");
    }
    extras.veiculos = extras.veiculos.filter((v) => v.id !== id);
    salvarExtras("veiculos");
  });
  if (erro) return toast(erro, true);
  definirVeiculoAtivo(extras.veiculos[0].id);
  atualizarTela();
  toast("Veículo excluído.");
}

// Custo por km: SEMPRE uma estimativa parcial (só combustível e manutenção do veículo)
function custoPorKm(vid) {
  const comb = extras.combustivel.filter((c) => c.veiculoId === vid), man = extras.manutencoes.filter((m) => m.veiculoId === vid);
  const kms = [...comb.flatMap((c) => [c.kmInicial, c.kmFinal]), ...man.map((m) => m.km).filter((k) => k > 0)];   // manutenção com km 0: quem não sabia o km
  const km = kms.length ? Math.max(...kms) - Math.min(...kms) : 0;
  const custo = comb.reduce((s, c) => s + c.custo, 0) + man.reduce((s, m) => s + m.valor, 0);
  return km > 0 && custo > 0 ? { valor: custo / km, km } : null;
}

/* --- Hodômetro e consumo médio do veículo (núcleo da Garagem) ---
   Regras únicas do app: a Garagem usa estas funções. */
// atualiza o hodômetro manualmente: número válido, não negativo e nunca menor que o maior km já conhecido do veículo
// (hodômetro, abastecimentos e manutenções). Grava no próprio veículo (extras.veiculos), que segue pela sincronização e pelo
// backup como sempre. Não cria registros nem movimentações financeiras.
// Como o hodômetro nunca diminui, um erro de digitação para cima não teria volta: acima de KM_MAXIMO o valor é recusado e um
// salto maior que KM_SALTO_CONFIRMAR sobre o maior km conhecido só é gravado se o MESMO valor for enviado de novo para o
// mesmo veículo (segunda confirmação). Vale para qualquer formulário que use esta regra.
const KM_MAXIMO = 2000000, KM_SALTO_CONFIRMAR = 10000;
let kmAguardandoConfirmacao = null;   // { vid, km } do salto grande avisado e ainda não confirmado
async function atualizarKmDoVeiculo(vid, valor) {
  const pendente = kmAguardandoConfirmacao;
  kmAguardandoConfirmacao = null;
  const v = extras.veiculos.find((x) => x.id === vid);
  if (!v) return { ok: false, texto: "Veículo não encontrado." };
  const km = Math.round(Number(valor) * 10) / 10;
  if (valor === "" || valor === null || (typeof valor === "string" && !valor.trim()) || !isFinite(km) || km < 0) return { ok: false, texto: "Informe uma quilometragem válida." };
  if (km > KM_MAXIMO) return { ok: false, texto: "Quilometragem acima do limite aceito (" + formatarNumero(KM_MAXIMO) + " km). Confira o número." };
  const maior = kmDoVeiculo(vid);
  if (km < maior) return { ok: false, texto: "O hodômetro não pode ser menor que o maior valor já registrado (" + formatarNumero(maior) + " km)." };
  if (km === Number(v.kmAtual)) return { ok: true, igual: true, texto: "A quilometragem já está em " + formatarNumero(km) + " km." };
  if (km - maior > KM_SALTO_CONFIRMAR && !(pendente && pendente.vid === vid && pendente.km === km)) {
    kmAguardandoConfirmacao = { vid, km };
    return { ok: false, confirmar: true, texto: formatarNumero(km) + " km fica " + formatarNumero(Math.round((km - maior) * 10) / 10) + " km acima do maior valor já registrado (" +
      formatarNumero(maior) + " km). Depois de gravado ele não pode ser reduzido: confira o número e envie de novo para confirmar." };
  }
  const erro = await gravarOuDesfazer(() => { v.kmAtual = km; salvarExtras("veiculos"); });
  if (erro) return { ok: false, texto: erro };
  atualizarExtras();
  return { ok: true, texto: "Quilometragem atualizada para " + formatarNumero(km) + " km." };
}
// distância e litros de um abastecimento; registro antigo sem distancia/litros usa o kmInicial, o kmFinal e o consumo gravados.
// Sem dados que permitam calcular: null (o registro fica fora da média, nada é inventado)
function medidaCombustivel(c) {
  const dist = Number(c.distancia) > 0 ? Number(c.distancia) : Number(c.kmFinal) - Number(c.kmInicial);
  const litros = Number(c.litros) > 0 ? Number(c.litros) : dist / Number(c.consumo);
  return dist > 0 && litros > 0 && isFinite(litros) ? { dist, litros } : null;
}
// média do veículo = distância acumulada ÷ litros acumulados dos abastecimentos com medida válida; com menos de dois: null
function consumoMedioDoVeiculo(vid) {
  const medidas = extras.combustivel.filter((c) => c.veiculoId === vid).map(medidaCombustivel).filter(Boolean);
  if (medidas.length < 2) return null;
  const litros = medidas.reduce((s, m) => s + m.litros, 0);
  return litros > 0 ? medidas.reduce((s, m) => s + m.dist, 0) / litros : null;
}
async function aoAtualizarHodometro(ev) {
  ev.preventDefault();
  const r = await atualizarKmDoVeiculo(veiculoAtivo, $("kmHodometro").value);
  $("hodometroMsg").textContent = r.texto;
  $("hodometroMsg").className = r.ok ? "aviso" : "aviso erro-msg";       // erro-msg: o vermelho de aviso do app (como nos outros formulários)
  if (!r.ok) toast(r.texto, true);
  if (r.ok) { if (!r.igual) $("kmHodometro").value = ""; toast(r.texto); }
}

function renderizarGaragem() {
  const sel = $("veiculoAtivo"), box = $("resumoVeiculo");
  sel.innerHTML = "";
  box.innerHTML = "";
  const regra = regraPlano();
  extras.veiculos.forEach((v) => {
    const arquivado = Boolean(regra && regra.arquivado(v.id, extras.veiculos));       // Free: fora do limite, com todo o histórico preservado
    const o = el("option", "", v.apelido + (v.placa ? " • " + v.placa : "") + (arquivado ? " (arquivado)" : ""));
    o.value = v.id; o.disabled = arquivado && v.id !== veiculoAtivo; sel.append(o);
  });
  sel.value = veiculoAtivo;
  const v = extras.veiculos.find((x) => x.id === veiculoAtivo);
  if (!v) return;
  const c = custoPorKm(v.id);
  box.append(
    linhaInfo(v.tipo, [v.marca, v.modelo, v.ano].filter(Boolean).join(" ") || v.apelido),
    linhaInfo("Km atual", formatarNumero(kmDoVeiculo(v.id)) + " km"),
    linhaInfo("Custo por km (parcial)", c ? moeda(c.valor) + "/km" : "dados insuficientes", "l")
  );
  box.append(el("p", "dica", c ? "Estimativa parcial: usa combustível e manutenção de " + formatarNumero(c.km) + " km registrados. Outras despesas não entram." : "Registre abastecimentos e manutenções com quilometragem para estimar."));
}

/* --- Garagem reorganizada (04/12/2026): Visão geral, Combustível, Manutenção e Histórico ---
   Só LEEM os dados que já existem (extras.combustivel, extras.manutencoes, movimentacoes): não criam, não alteram e não
   apagam registros, não mexem no km e não lançam nada nas despesas. Tudo é do veículo selecionado; nada se mistura entre veículos. */
const doVeiculoAtivo = (lista) => lista.filter((i) => i.veiculoId === veiculoAtivo);
// ids de abastecimentos/manutenções que têm despesa vinculada (para mostrar "nas despesas" no histórico)
function idsComDespesa(tipo) {
  return new Set(movimentacoes.filter((m) => m.origem && m.origem.tipo === tipo).map((m) => m.origem.id));
}
// totais do combustível do veículo: litros, km e preço médio só com registros que têm medida válida (nada é inventado)
function resumoCombustivelDoVeiculo(vid) {
  const lista = extras.combustivel.filter((c) => c.veiculoId === vid);
  const total = lista.reduce((s, c) => s + c.custo, 0);
  const comMedida = lista.map((c) => ({ c, m: medidaCombustivel(c) })).filter((x) => x.m);
  const litros = comMedida.reduce((s, x) => s + x.m.litros, 0);
  const km = comMedida.reduce((s, x) => s + x.m.dist, 0);
  const custoComMedida = comMedida.reduce((s, x) => s + x.c.custo, 0);
  return { quantidade: lista.length, total, litros, km, precoMedio: litros > 0 ? custoComMedida / litros : null, consumo: consumoMedioDoVeiculo(vid), ultimo: maisRecentes(lista)[0] || null };
}

function renderizarVisaoGaragem() {
  const ativo = $("garVeiculoAtual"), box = $("resumoGaragem");
  const v = extras.veiculos.find((x) => x.id === veiculoAtivo);
  ativo.textContent = v ? "Veículo selecionado: " + v.apelido + (v.placa ? " • " + v.placa : "") + " • " + formatarNumero(kmDoVeiculo(v.id)) + " km" : "";
  box.innerHTML = "";
  if (!v) return;
  const r = resumoCombustivelDoVeiculo(v.id);
  const manut = doVeiculoAtivo(extras.manutencoes);
  const pendentes = calcularLembretes().filter((l) => l.m.veiculoId === v.id && l.estado !== "ok").length;
  box.append(
    linhaInfo("Último abastecimento", r.ultimo ? formatarData(r.ultimo.data) + " • " + formatarMoeda(r.ultimo.custo) : "nenhum ainda"),
    linhaInfo("Consumo médio", r.consumo ? formatarNumero(arred(r.consumo)) + " km/L" : "faltam dados"),
    linhaInfo("Lembretes pendentes", pendentes ? String(pendentes) : "nenhum", pendentes ? "d" : ""),
    linhaInfo("Gasto registrado", formatarMoeda(arred(r.total + manut.reduce((s, m) => s + m.valor, 0))))
  );
  if (!r.consumo) box.append(el("p", "dica", "O consumo médio aparece com pelo menos dois abastecimentos com km e litros."));
}

function renderizarResumoCombustivel() {
  const box = $("resumoCombustivel");
  box.innerHTML = "";
  const r = resumoCombustivelDoVeiculo(veiculoAtivo);
  if (!r.quantidade) return box.append(el("p", "dica", "Nenhum abastecimento deste veículo ainda. Registre o primeiro logo abaixo."));
  box.append(
    linhaInfo("Abastecimentos", String(r.quantidade)),
    linhaInfo("Total gasto", formatarMoeda(arred(r.total))),
    linhaInfo("Litros", r.litros > 0 ? formatarNumero(arred(r.litros)) + " L" : "—"),
    linhaInfo("Preço médio do litro", r.precoMedio ? formatarMoeda(arred(r.precoMedio)) : "—"),
    linhaInfo("Km rodados", r.km > 0 ? formatarNumero(arred(r.km)) + " km" : "—"),
    linhaInfo("Consumo médio", r.consumo ? formatarNumero(arred(r.consumo)) + " km/L" : "faltam dados")
  );
}

// Histórico do veículo: abastecimentos e manutenções juntos, só leitura (excluir continua nas listas de cada área)
function renderizarHistoricoVeiculo() {
  const ul = $("listaHistoricoVeiculo"), totais = $("totaisHistoricoVeiculo");
  ul.innerHTML = "";
  totais.innerHTML = "";
  const comb = doVeiculoAtivo(extras.combustivel), manut = doVeiculoAtivo(extras.manutencoes);
  const lancadosComb = idsComDespesa("combustivel"), lancadosManut = idsComDespesa("manutencao");
  const itens = [
    ...comb.map((c) => ({ tipo: "combustivel", data: c.data, id: c.id, r: c })),
    ...manut.map((m) => ({ tipo: "manutencao", data: m.data, id: m.id, r: m }))
  ];
  totais.append(
    linhaInfo("Registros", String(itens.length)),
    linhaInfo("Combustível", formatarMoeda(arred(comb.reduce((s, c) => s + c.custo, 0)))),
    linhaInfo("Manutenção", formatarMoeda(arred(manut.reduce((s, m) => s + m.valor, 0))))
  );
  if (!itens.length) return listaVazia(ul, "Nenhum registro deste veículo ainda.");
  emPartes(ul, maisRecentes(itens), (i) => {
    if (i.tipo === "combustivel") {
      const c = i.r, distancia = numInformado(c.distancia), litros = numInformado(c.litros);
      return criarItem("neutro hist-comb", "Abastecimento • " + formatarData(c.data),
        (distancia !== null ? formatarNumero(distancia) + " km" : "km " + formatarNumero(c.kmInicial) + " → " + formatarNumero(c.kmFinal)) +
        (litros !== null ? " • " + formatarNumero(litros) + " L" : "") + (lancadosComb.has(c.id) ? " • nas despesas" : ""),
        formatarMoeda(c.custo));
    } else {
      const m = i.r;
      return criarItem("neutro hist-manut", nomeManutencao(m) + " • " + formatarData(m.data),
        "Manutenção • " + kmDaManutencao(m) + (lancadosManut.has(m.id) ? " • nas despesas" : ""), formatarMoeda(m.valor));
    }
  });
}

/* --- Documentos e contato (Ajuda, Sobre e cadastro) ---
   A Política de Privacidade e os Termos de Uso (privacidade.html e termos.html, gerados de docs/legal/ por
   tools/gerar-documentos-legais.js) vêm com o app e abrem no leitor interno (dlgDocumento), sem sair do app nem perder o
   que foi digitado no cadastro. No site, se MOVIX_CONFIG.links tiver o endereço público https de um documento, o link vai para ele.
   O e-mail de contato vem de MOVIX_CONFIG.links.suporteEmail; o HTML já traz o oficial, caso o config falte. */
const DOCUMENTOS_LEGAIS = Object.freeze({
  privacidade: { pagina: "privacidade.html", titulo: "Política de Privacidade" },
  termos: { pagina: "termos.html", titulo: "Termos de Uso" },
  exclusao: { pagina: "excluir-conta.html", titulo: "Exclusão de conta" },
  manual: { pagina: "manual.html", titulo: "Manual rápido" }
});
function linksInstitucionais() {
  const l = typeof MOVIX_CONFIG !== "undefined" && MOVIX_CONFIG && MOVIX_CONFIG.links && typeof MOVIX_CONFIG.links === "object" ? MOVIX_CONFIG.links : {};
  const url = (v) => (typeof v === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>]*)?$/i.test(v.trim()) ? v.trim() : "");
  const email = typeof l.suporteEmail === "string" && /^[^\s@"'<>]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(l.suporteEmail.trim()) ? l.suporteEmail.trim() : "";
  return { email, privacidade: url(l.privacidade), termos: url(l.termos), exclusao: url(l.exclusaoConta), manual: url(l.manual) };
}
// Dentro do app Android (Capacitor), as cópias dos documentos vêm junto. No site, só existe o que foi publicado: sem endereço
// público em MOVIX_CONFIG.links, o link (e o trecho que depende dele) fica escondido, em vez de levar a uma página inexistente.
const appNativo = () => { const c = window.Capacitor; return Boolean(c && typeof c.isNativePlatform === "function" && c.isNativePlatform()); };
function renderizarLinksInstitucionais() {
  const l = linksInstitucionais(), nativo = appNativo();
  document.querySelectorAll("a[data-documento]").forEach((a) => {
    const doc = DOCUMENTOS_LEGAIS[a.dataset.documento];
    if (!doc) return;
    const publico = nativo ? "" : l[a.dataset.documento];   // no app Android abre a cópia, que funciona sem internet
    a.href = publico || doc.pagina;
    if (publico) { a.target = "_blank"; a.rel = "noopener"; a.dataset.externo = "1"; }
    else { a.removeAttribute("target"); a.removeAttribute("rel"); delete a.dataset.externo; }
    const semPagina = !publico && !nativo;
    if (a.closest("[data-documento-texto]")) {                 // aviso de aceite no cadastro: o texto fica; só o link vira texto
      a.classList.toggle("doc-sem-link", semPagina);
      if (semPagina) { a.removeAttribute("href"); a.setAttribute("aria-disabled", "true"); } else a.removeAttribute("aria-disabled");
      return;
    }
    const bloco = a.closest("[data-documento-bloco]") || a.closest("li") || a;
    bloco.classList.toggle("doc-indisponivel", semPagina);
  });
  document.querySelectorAll("ul.links-institucionais").forEach((ul) => {     // lista sem nenhum documento: some com o título
    const vazia = ![...ul.children].some((li) => !li.classList.contains("doc-indisponivel"));
    ul.classList.toggle("doc-indisponivel", vazia);
    const titulo = ul.previousElementSibling;
    if (titulo && /^H[2-4]$/.test(titulo.tagName)) titulo.classList.toggle("doc-indisponivel", vazia);
  });
  if (l.email) document.querySelectorAll("a[data-contato-email]").forEach((a) => { a.href = "mailto:" + l.email; a.textContent = l.email; });
  // Responsável (tela Sobre): só aparece o que estiver em MOVIX_CONFIG.responsavel. Vazio = a linha fica escondida.
  const r = typeof MOVIX_CONFIG !== "undefined" && MOVIX_CONFIG && MOVIX_CONFIG.responsavel && typeof MOVIX_CONFIG.responsavel === "object" ? MOVIX_CONFIG.responsavel : {};
  document.querySelectorAll("[data-responsavel]").forEach((par) => {
    const v = typeof r[par.dataset.responsavel] === "string" ? r[par.dataset.responsavel].trim().slice(0, 120) : "";
    par.querySelector("dd").textContent = v;
    par.hidden = !v;
  });
}
// moldura nova a cada leitura: trocar (ou tirar) o endereço da mesma deixaria no "voltar" do navegador um passo que não faz nada
function trocarQuadro(pagina) {
  const velho = $("quadroDocumento"), quadro = velho.cloneNode(false);
  if (pagina) quadro.src = pagina; else quadro.removeAttribute("src");
  velho.replaceWith(quadro);
}
// abre o documento no leitor interno; sem suporte a <dialog>, devolve false e o link abre a página normalmente
function abrirDocumento(nome) {
  const doc = DOCUMENTOS_LEGAIS[nome], dlg = $("dlgDocumento");
  if (!doc || !dlg || typeof dlg.showModal !== "function") return false;
  $("tituloDocumento").textContent = doc.titulo;
  trocarQuadro(doc.pagina);
  if (!dlg.open) dlg.showModal();
  return true;
}
function fecharDocumento() {
  const dlg = $("dlgDocumento");
  if (dlg.open) dlg.close();                       // o "close" esvazia a moldura
}
function iniciarDocumentos() {
  renderizarLinksInstitucionais();
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest && ev.target.closest("a[data-documento]");
    if (!a || a.dataset.externo || a.classList.contains("doc-sem-link") || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button > 0) return;
    if (abrirDocumento(a.dataset.documento)) ev.preventDefault();
  });
  $("btnFecharDocumento").addEventListener("click", fecharDocumento);
  $("dlgDocumento").addEventListener("close", () => trocarQuadro(""));
}

/* --- Perfil profissional e módulos (MOVIX 2.0, etapa 2) ---
   A profissão escolhe os módulos iniciais; o usuário liga e desliga cada um quando quiser. Desligar um módulo só esconde
   o menu e a página: nenhum dado é apagado. Sem perfil escolhido (quem já usava o app), tudo continua ligado, como antes.
   Fica em "motograna:perfil" (entra no backup local, que guarda as chaves motograna:*) e vai para a nuvem em configuracoes.preferencias.perfil (sync.js), sem migration. */
const CHAVE_PERFIL = "motograna:perfil";
const MODULOS = Object.freeze({ garagem: "Garagem (veículo, combustível e manutenção)", jornada: "Jornada (turnos e entregas)", frete: "Frete (calculadora por km)",
  servicos: "Serviços (catálogo e atendimentos)", clientes: "Clientes (cadastro e histórico)", fidelidade: "Fidelidade (brinde a cada N atendimentos)" });
// Sem perfil escolhido: o app de sempre (Garagem, Jornada e Frete ligados). Serviços é novo e só aparece com o perfil.
const MODULOS_SEM_PERFIL = Object.freeze({ garagem: true, jornada: true, frete: true, servicos: false, clientes: false, fidelidade: false });
// Cada linha: [id, nome, veículo?, fidelidade?, serviço de exemplo, detalhe do serviço, observação do cliente]. O id fica gravado no perfil e na nuvem: não mude nem apague.
// Prestador de serviço começa com Serviços e Clientes; a Garagem entra para quem costuma ir até o cliente. Os exemplos aparecem nos campos de Serviços, Agenda e Clientes.
const PRESTADORES = Object.freeze({
  "Construção e reforma": [
    ["pedreiro", "Pedreiro(a)", 1, 0, "Assentar piso", "por metro, sem material", "obra no quintal"], ["eletricista", "Eletricista", 1, 0, "Instalar chuveiro", "sem a peça", "casa 220 V"], ["encanador", "Encanador(a)", 1, 0, "Consertar vazamento", "sem a peça", "registro atrás da casa"],
    ["pintor", "Pintor(a)", 1, 0, "Pintar quarto", "duas demãos, sem a tinta", "prefere cor clara"], ["gesseiro", "Gesseiro(a) / drywall", 1, 0, "Forro de gesso", "por metro", "apartamento no 3º andar"], ["marceneiro", "Marceneiro(a)", 1, 0, "Armário sob medida", "com instalação", "quer porta de correr"],
    ["serralheiro", "Serralheiro(a) / soldador(a)", 1, 0, "Portão de ferro", "com instalação", "medidas anotadas"], ["vidraceiro", "Vidraceiro(a)", 1, 0, "Box de banheiro", "com instalação", "vidro fumê"], ["montador", "Montador(a) de móveis", 1, 0, "Montar guarda-roupa", "até 6 portas", "prédio sem elevador"],
    ["jardineiro", "Jardineiro(a)", 1, 0, "Podar jardim", "leva o entulho", "tem cachorro no quintal"], ["marido_aluguel", "Pequenos reparos em casa", 1, 0, "Instalar prateleira", "até 3 furos", "só de manhã"]] ,
  "Oficina e consertos": [
    ["mecanico", "Mecânico(a)", 0, 0, "Troca de óleo", "inclui o filtro", "Gol 2012 prata"], ["borracheiro", "Borracheiro(a)", 0, 0, "Remendo de pneu", "carro ou moto", "caminhonete preta"], ["funileiro", "Funileiro(a) / pintura automotiva", 0, 0, "Pintar para-choque", "com polimento", "Onix 2018 branco"],
    ["lava_jato", "Lava-jato / estética automotiva", 0, 1, "Lavagem completa", "inclui aspirar", "carro prata, toda sexta"], ["chaveiro", "Chaveiro(a)", 1, 0, "Cópia de chave", "chave simples", "porta de ferro"], ["tecnico_celular", "Técnico(a) de celular e informática", 0, 0, "Trocar tela", "com a peça", "Galaxy A14"],
    ["tecnico_refrigeracao", "Ar-condicionado e refrigeração", 1, 0, "Limpeza de ar-condicionado", "até 12.000 BTUs", "aparelho no quarto"], ["tecnico_eletro", "Técnico(a) de eletrodomésticos", 1, 0, "Conserto de máquina de lavar", "sem a peça", "máquina de 11 kg"]],
  "Beleza e bem-estar": [
    ["barbeiro", "Barbeiro(a)", 0, 1, "Corte masculino", "inclui lavagem", "prefere máquina 2"], ["cabeleireiro", "Cabeleireiro(a)", 0, 1, "Escova", "inclui lavagem", "cabelo longo"], ["manicure", "Manicure", 0, 1, "Pé e mão", "com esmalte", "prefere cor clara"], ["maquiador", "Maquiador(a)", 0, 1, "Maquiagem para festa", "com cílios", "pele sensível"],
    ["esteticista", "Esteticista / depilação", 0, 1, "Limpeza de pele", "cerca de 1 hora", "pele sensível"], ["sobrancelha", "Designer de sobrancelhas e cílios", 0, 1, "Design de sobrancelha", "com henna", "volta a cada 20 dias"], ["massagista", "Massagista", 0, 1, "Massagem relaxante", "50 minutos", "prefere à noite"], ["tatuador", "Tatuador(a) / piercing", 0, 0, "Tatuagem pequena", "até 5 cm", "quer no braço"]],
  "Casa e cuidados": [
    ["diarista", "Diarista / faxineiro(a)", 0, 0, "Faxina completa", "casa de 2 quartos", "chave com a vizinha"], ["cuidador", "Cuidador(a) de idosos", 0, 0, "Diária de cuidador", "12 horas", "horário da caminhada: 9h"], ["baba", "Babá", 0, 0, "Diária de babá", "8 horas", "duas crianças"],
    ["costureira", "Costureiro(a)", 0, 0, "Barra de calça", "por peça", "medidas anotadas"], ["pet", "Banho e tosa / cuidador(a) de pets", 0, 1, "Banho e tosa", "porte pequeno", "Thor, poodle"]],
  "Comida e vendas": [
    ["confeiteiro", "Confeiteiro(a) / doces e salgados", 0, 0, "Bolo de aniversário", "por quilo", "sem lactose"], ["cozinheiro", "Marmitas / cozinheiro(a)", 0, 1, "Marmita média", "com entrega no bairro", "sem cebola"], ["ambulante", "Vendedor(a) ambulante / feirante", 0, 0, "Venda do dia", "barraca da feira", "compra toda semana"],
    ["revendedor", "Revendedor(a)", 0, 0, "Pedido de cosméticos", "entrega em 7 dias", "paga no dia 10"], ["artesao", "Artesão(ã)", 0, 0, "Peça personalizada", "pronta em 5 dias", "gosta de azul"]],
  "Aulas, eventos e digital": [
    ["professor", "Professor(a) particular", 0, 0, "Aula de reforço", "1 hora", "7º ano, matemática"], ["personal", "Personal trainer", 0, 0, "Aula de treino", "1 hora", "treina às 6h"], ["fotografo", "Fotógrafo(a) / filmagem", 0, 0, "Ensaio de fotos", "20 fotos editadas", "aniversário em maio"],
    ["musico", "Músico(a) / DJ", 0, 0, "Apresentação", "2 horas", "festa em local aberto"], ["designer", "Designer / redes sociais", 0, 0, "Arte para post", "até 2 ajustes", "loja de roupas"], ["programador", "Programador(a) / sites", 0, 0, "Página para empresa", "até 5 seções", "já tem domínio"]]
});
const transporte = (nome, frete, receitas) => ({ grupo: "Transporte e entregas", nome, modulos: { garagem: true, jornada: true, frete, servicos: false, clientes: false, fidelidade: false }, receitas });
const PROFISSOES = Object.freeze({
  motoboy: transporte("Motoboy / entregador(a)", true, ["apps", "geral"]),
  motorista_app: transporte("Motorista de aplicativo", false, ["apps", "geral"]),
  motorista_particular: transporte("Motorista particular", true, ["apps", "servicos", "geral"]),
  taxista: transporte("Taxista", false, ["apps", "geral"]),
  mototaxista: transporte("Mototaxista", false, ["apps", "geral"]),
  freteiro: transporte("Fretes e mudanças / caminhoneiro(a)", true, ["apps", "servicos", "geral"]),
  ...Object.fromEntries(Object.entries(PRESTADORES).flatMap(([grupo, lista]) => lista.map(([id, nome, veiculo, fidelidade, ...exemplos]) =>
    [id, { grupo, nome, modulos: { garagem: Boolean(veiculo), jornada: false, frete: false, servicos: true, clientes: true, fidelidade: Boolean(fidelidade) }, receitas: ["servicos", "geral"], exemplos }]))),
  outro: { nome: "Outra profissão por conta própria", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: false }, receitas: ["apps", "servicos", "geral"] }
});
// classe posta no <html> quando o módulo está desligado (nomes explícitos: o CSS e o nav.js usam os mesmos)
const CLASSES_SEM_MODULO = Object.freeze({ garagem: "sem-modulo-garagem", jornada: "sem-modulo-jornada", frete: "sem-modulo-frete", servicos: "sem-modulo-servicos", clientes: "sem-modulo-clientes", fidelidade: "sem-modulo-fidelidade" });
// grupos de receita (GRUPOS_RECEITA) que aparecem no Financeiro: sem perfil, todos (como antes)
function gruposDeReceitaDoPerfil() { return perfilProfissional && PROFISSOES[perfilProfissional.profissao] ? PROFISSOES[perfilProfissional.profissao].receitas : GRUPOS_RECEITA.map((g) => g.chave); }
let perfilProfissional = null;   // { profissao, modulos: { garagem, jornada, frete }, atualizadoEm } ou null (nunca escolhido)

// Valida um perfil (do aparelho, do backup ou da nuvem). Inválido: null (nunca quebra o app)
function normalizarPerfil(p) {
  if (!p || typeof p !== "object" || !PROFISSOES[p.profissao] || !p.modulos || typeof p.modulos !== "object") return null;
  const modulos = {};
  Object.keys(MODULOS).forEach((m) => { modulos[m] = typeof p.modulos[m] === "boolean" ? p.modulos[m] : PROFISSOES[p.profissao].modulos[m]; });
  const data = typeof p.atualizadoEm === "string" && !isNaN(Date.parse(p.atualizadoEm)) ? new Date(p.atualizadoEm).toISOString() : new Date(0).toISOString();
  return { profissao: p.profissao, modulos, atualizadoEm: data };
}
// Módulo ligado? Sem perfil: o app de sempre (MODULOS_SEM_PERFIL)
function moduloAtivo(nome) {
  if (!perfilProfissional) return MODULOS_SEM_PERFIL[nome] !== false;
  return perfilProfissional.modulos[nome] !== false;
}
function carregarPerfil() {
  try { perfilProfissional = normalizarPerfil(JSON.parse(localStorage.getItem(CHAVE_PERFIL))); } catch (erro) { perfilProfissional = null; }
}
// Grava e aplica. opcoes.manterData: perfil vindo da nuvem/backup mantém a data original (desempate da sincronização)
function definirPerfil(p, opcoes = {}) {
  const novo = normalizarPerfil(p);
  if (!novo) return false;
  if (!opcoes.manterData) novo.atualizadoEm = new Date().toISOString();
  if (!gravarPreferencia(CHAVE_PERFIL, JSON.stringify(novo))) return false;
  perfilProfissional = novo;
  aplicarModulos();
  return true;
}
// Classes no <html> (sem-modulo-garagem...) escondem menus e páginas pelo CSS; o nav.js tira o usuário da página desligada
function aplicarModulos() {
  const raiz = document.documentElement;
  Object.keys(MODULOS).forEach((m) => raiz.classList.toggle(CLASSES_SEM_MODULO[m], !moduloAtivo(m)));
  renderizarPerfil();
  if (typeof campoCategoria !== "undefined" && campoCategoria) atualizarCategorias();
  document.dispatchEvent(new CustomEvent("movix:modulos"));
}
function renderizarPerfil() {
  const sel = $("perfilProfissao");
  if (!sel) return;
  if (!sel.options.length) {
    const vazio = el("option", "", "Escolha sua profissão"); vazio.value = ""; sel.append(vazio);
    const grupos = new Map();
    Object.entries(PROFISSOES).forEach(([id, p]) => {
      const o = el("option", "", p.nome); o.value = id;
      if (p.grupo && !grupos.has(p.grupo)) { const g = el("optgroup"); g.label = p.grupo; grupos.set(p.grupo, g); sel.append(g); }
      (grupos.get(p.grupo) || sel).append(o);
    });
  }
  sel.value = perfilProfissional ? perfilProfissional.profissao : "";
  Object.keys(MODULOS).forEach((m) => { const c = $("modulo-" + m); if (c) c.checked = moduloAtivo(m); });
  const dica = $("dicaPerfil");
  if (dica) dica.hidden = Boolean(perfilProfissional);
  ajustarExemplos();
  renderizarPassos();
}
// "Ex.: ..." dos campos conforme a profissão. Sem exemplos próprios (ou sem perfil), volta o texto do index.html
const CAMPOS_DE_EXEMPLO = Object.freeze({ servicoNome: 0, atendNome: 0, agNome: 0, servicoDescricao: 1, clienteObs: 2 });
function ajustarExemplos() {
  const p = perfilProfissional && PROFISSOES[perfilProfissional.profissao], exemplos = p && p.exemplos;
  const por = (id, texto) => { const c = $(id); if (!c) return; if (c.dataset.exemplo === undefined) c.dataset.exemplo = c.placeholder; c.placeholder = texto ? "Ex.: " + texto : c.dataset.exemplo; };
  Object.entries(CAMPOS_DE_EXEMPLO).forEach(([id, n]) => por(id, exemplos && exemplos[n]));
  const brinde = exemplos && !["barbeiro", "cabeleireiro"].includes(perfilProfissional.profissao) ? "1 " + (exemplos[0].charAt(0).toLowerCase() + exemplos[0].slice(1)) + " grátis" : "";
  por("fidRecompensa", brinde); por("fidExtraRecompensa", brinde && "10% de desconto");
}
function aoEscolherProfissao() {   // ao trocar a profissão, sugere os módulos dela (o usuário ainda pode mudar antes de salvar)
  const p = PROFISSOES[$("perfilProfissao").value];
  if (p) Object.keys(MODULOS).forEach((m) => { const c = $("modulo-" + m); if (c) c.checked = p.modulos[m]; });
}
async function aoSalvarPerfil(ev) {
  if (ev) ev.preventDefault();
  const profissao = $("perfilProfissao").value;
  if (!PROFISSOES[profissao]) return aviso("mensagemPerfil", "Escolha sua profissão.", true);
  const modulos = {};
  Object.keys(MODULOS).forEach((m) => { modulos[m] = Boolean($("modulo-" + m) && $("modulo-" + m).checked); });
  // a Jornada é a única tela que encerra e registra o turno: desligada, ele ficaria contando sem saída
  if (!modulos.jornada && moduloAtivo("jornada") && (turnoAtual || turnoEncerrado)) return aviso("mensagemPerfil", turnoAtual ? "Você tem um turno em andamento. Encerre e registre o turno na Jornada antes de desligá-la." : "Você tem um turno encerrado sem registro. Registre o turno na Jornada antes de desligá-la.", true);
  if (!definirPerfil({ profissao, modulos })) return aviso("mensagemPerfil", "Não foi possível salvar neste aparelho.", true);
  if (!await gravacaoConfirmada()) return aviso("mensagemPerfil", ERRO_PENDENTE, true);
  const desligados = Object.keys(MODULOS).filter((m) => !modulos[m]);
  aviso("mensagemPerfil", "Perfil salvo!" + (desligados.length ? " Os dados dos módulos desligados continuam guardados e voltam quando você ligá-los." : ""), false);
}
function iniciarPerfil() {
  carregarPerfil();
  if ($("formPerfil")) {
    $("formPerfil").addEventListener("submit", aoSalvarPerfil);
    $("perfilProfissao").addEventListener("change", aoEscolherProfissao);
  }
  aplicarModulos();
}

/* --- Serviços (MOVIX 2.0, etapa 4): catálogo e atendimentos ---
   Catálogo: { id, nome, preco (sugerido), ativo }. Atendimento: { id, servicoId (ou null = avulso), nome e precoTabela
   (cópias do momento), desconto, valor (cobrado), data, observacao? }. O preço sugerido NUNCA limita o valor cobrado.
   Cada atendimento com valor > 0 gera UM ganho "Serviço prestado" pela rotina única (origem servico); excluir o
   atendimento exclui o ganho, e excluir o ganho no Financeiro exclui o atendimento. Fica neste aparelho e no backup;
   a sincronização dos serviços depende da migration 009 em produção. */
const CATEGORIA_SERVICO = "Serviço prestado";
const AVULSO = "__avulso";
const valorCampo = (id) => { const t = $(id).value.trim(); return t === "" ? 0 : Number(t); };
const valorValido = (v) => isFinite(v) && v >= 0 && v <= 1000000;
const servicosAtivos = () => extras.servicos.filter((x) => x.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

async function aoAdicionarServico(ev) {
  ev.preventDefault();
  const nome = $("servicoNome").value.trim(), preco = valorCampo("servicoPreco"), descricao = $("servicoDescricao") ? $("servicoDescricao").value.trim() : "";
  if (!nome) return aviso("mensagemServico", "Dê um nome ao serviço.", true);
  if (!valorValido(preco)) return aviso("mensagemServico", "Informe um preço válido (zero ou maior).", true);
  if (extras.servicos.some((x) => x.ativo !== false && x.nome.toLowerCase() === nome.toLowerCase())) return aviso("mensagemServico", "Esse serviço já está na lista.", true);
  const lim = limiteDoPlano("servicos", extras.servicos.length);          // conta todo o catálogo (ativos e desativados)
  if (!lim.ok) return avisoLimite("mensagemServico", lim);
  const novo = { id: gerarId(), nome: nome.slice(0, 60), preco: arred(preco), ativo: true, ...(descricao ? { descricao: descricao.slice(0, 120) } : {}) };
  const erro = await gravarOuDesfazer(() => { extras.servicos.push(novo); salvarExtras("servicos"); });
  if (erro) return aviso("mensagemServico", erro, true);
  $("servicoNome").value = ""; $("servicoPreco").value = ""; if ($("servicoDescricao")) $("servicoDescricao").value = "";
  aviso("mensagemServico", "Serviço adicionado!", false);
  atualizarTela();                                // a Fidelidade e os orçamentos também oferecem os serviços
  $("atendServico").value = novo.id; aoEscolherServicoAtendimento();
}
// Reativar não pode deixar dois ativos com o mesmo nome: na escolha, ninguém saberia qual é qual
const jaTemAtivo = (lista, x) => x.ativo === false && extras[lista].some((y) => y.id !== x.id && y.ativo !== false && mesmoNome(y.nome, x.nome));
const avisarNomeRepetido = (x) => toast("Já existe outro ativo com o nome " + x.nome + ". Mude o nome de um dos dois antes de ativar.", true);
async function alternarServico(id) {             // desativar tira da lista de escolha; o histórico continua igual
  const x = extras.servicos.find((s) => s.id === id);
  if (!x) return;
  if (jaTemAtivo("servicos", x)) return avisarNomeRepetido(x);
  const erro = await gravarOuDesfazer(() => { x.ativo = x.ativo === false; salvarExtras("servicos"); });
  if (erro) return toast(erro, true);
  atualizarTela();
}
function soltarDaAgenda(campo, id) {              // os horários marcados continuam, sem o vínculo com o que foi excluído
  const ligados = extras.agenda.filter((h) => h[campo] === id);
  ligados.forEach((h) => { if (campo === "servicoId") h.servicoId = null; else delete h[campo]; });
  if (ligados.length) salvarExtras("agenda");
}
async function excluirServico(id) {              // sai do catálogo; os atendimentos guardam nome e preço e ficam como avulsos
  if (extrasDoPrograma(programaGravado()).some((p) => p.servicoId === id)) return toast("Este serviço tem um programa de fidelidade só dele. Para não apagar os selos dos clientes, desative o serviço ou exclua o programa antes.", true);
  const erro = await gravarOuDesfazer(() => {
    extras.servicos = extras.servicos.filter((s) => s.id !== id);
    salvarExtras("servicos");
    let soltos = false;
    extras.atendimentos.forEach((a) => { if (a.servicoId === id) { a.servicoId = null; soltos = true; } });
    if (soltos) salvarExtras("atendimentos");
    soltarDaAgenda("servicoId", id);
  });
  if (erro) return toast(erro, true);
  atualizarTela();
  toast("Serviço excluído. Os atendimentos já registrados continuam.");
}

let precoNoFormulario = null;                     // o preço do catálogo que o formulário recebeu
function aoEscolherServicoAtendimento() {
  const id = $("atendServico").value, x = extras.servicos.find((s) => s.id === id);
  precoNoFormulario = x ? { id, preco: x.preco } : null;
  $("blocoAtendNome").hidden = id !== AVULSO;
  $("atendPreco").value = x ? x.preco : "";
  $("atendDesconto").value = "";
  $("atendValor").value = x ? x.preco : "";
  if ($("atendBrinde")) $("atendBrinde").checked = false;
}
// O preço do serviço escolhido mudou no catálogo: o formulário acompanha, a não ser que a pessoa tenha digitado outro ou ele venha da agenda ou de um orçamento
function acompanharPrecoDoCatalogo() {
  const x = precoNoFormulario && $("atendServico").value === precoNoFormulario.id ? extras.servicos.find((s) => s.id === precoNoFormulario.id) : null, antes = precoNoFormulario && precoNoFormulario.preco;
  if (!x || x.preco === antes) return;
  precoNoFormulario = { id: x.id, preco: x.preco };
  const combinado = (typeof horarioEmRegistro !== "undefined" && horarioEmRegistro) || (typeof orcamentoNoAtendimento !== "undefined" && orcamentoNoAtendimento);
  if (combinado || valorCampo("atendPreco") !== antes) return;
  const seguia = valorCampo("atendValor") === arred(Math.max(0, antes - valorCampo("atendDesconto")));
  $("atendPreco").value = x.preco;
  if (seguia && !$("atendBrinde").checked) recalcularValorAtendimento();
  if (atendimentoFeito !== null) liberarAtendimento();
}
function recalcularValorAtendimento() {    // preço - desconto (o usuário ainda pode digitar outro valor cobrado)
  if ($("atendBrinde") && $("atendBrinde").checked) { $("atendValor").value = 0; return; }      // brinde não é cobrado, mesmo mexendo no preço
  const preco = valorCampo("atendPreco"), desconto = valorCampo("atendDesconto");
  if (valorValido(preco) && valorValido(desconto)) $("atendValor").value = arred(Math.max(0, preco - desconto));
}

/* Um toque = um atendimento. "gravando" barra chamadas simultâneas. Depois da confirmação, o formulário fica com o mesmo serviço e valor:
   "atendimentoFeito" guarda esse conteúdo, e reenviá-lo sem mudar nada (segundo toque atrasado) não grava de novo. Libera ao mudar
   qualquer campo ou em "Registrar outro igual". Nada disso depende de tempo. */
let atendimentoGravando = false, atendimentoFeito = null;
const conteudoAtendimento = () => JSON.stringify([...$("formAtendimento").querySelectorAll("input, select")].map((c) => (c.type === "checkbox" ? c.checked : c.value)));
function liberarAtendimento() {
  if (atendimentoGravando) return;
  atendimentoFeito = null;
  $("btnRegistrarAtendimento").disabled = false;
  $("btnOutroAtendimento").hidden = true;
}
async function aoRegistrarAtendimento(ev) {
  ev.preventDefault();
  $("btnRegistrarAtendimento").disabled = true;
  if (atendimentoGravando || (atendimentoFeito !== null && atendimentoFeito === conteudoAtendimento())) return;
  atendimentoGravando = true;
  let ok = false;
  try { ok = await registrarAtendimento() === true; } finally { atendimentoGravando = false; if (!ok) liberarAtendimento(); }
  if (!ok) return;
  atendimentoFeito = conteudoAtendimento();
  $("btnOutroAtendimento").hidden = false;
}
async function registrarAtendimento() {      // devolve true só depois da confirmação do registro
  const escolha = $("atendServico").value, doCatalogo = extras.servicos.find((s) => s.id === escolha);
  const nome = doCatalogo ? doCatalogo.nome : $("atendNome").value.trim();
  const precoTabela = valorCampo("atendPreco"), desconto = valorCampo("atendDesconto"), valor = valorCampo("atendValor");
  const data = $("atendData").value, observacao = $("atendObs").value.trim();
  if (!doCatalogo && escolha !== AVULSO) return aviso("mensagemAtendimento", "Escolha um serviço.", true);
  if (!nome) return aviso("mensagemAtendimento", "Dê um nome ao serviço avulso.", true);
  if (![precoTabela, desconto, valor].every(valorValido)) return aviso("mensagemAtendimento", "Informe valores válidos (zero ou maiores).", true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return aviso("mensagemAtendimento", "Informe a data do atendimento.", true);
  if (typeof incluirMaterialEscolhido === "function" && !incluirMaterialEscolhido()) return;
  const cliente = moduloAtivo("clientes") ? extras.clientes.find((c) => c.id === $("atendCliente").value) : null;
  const brinde = Boolean(cliente && fidelidadeAtiva() && $("atendBrinde").checked);   // etapa 7: brinde = valor zero, sem lançamento
  const progBrinde = brinde ? programasFidelidade().find((p) => p.id === $("atendBrindePrograma").value) : null;
  if (brinde && (!progBrinde || saldoFidelidade(cliente.id, progBrinde).disponiveis < 1)) return aviso("mensagemAtendimento", "Este cliente não tem brinde disponível.", true);
  const pagamento = !brinde && valor > 0 && typeof dadosDoPagamento === "function" ? dadosDoPagamento() : {};      // forma e taxa (cobranca.js)
  if (pagamento.erro) return aviso("mensagemAtendimento", pagamento.erro, true);
  const ganhosDe = () => (cliente && fidelidadeAtiva() ? programasFidelidade().map((p) => saldoFidelidade(cliente.id, p).ganhos) : []), antes = ganhosDe();
  const at = { id: gerarId(), servicoId: doCatalogo ? doCatalogo.id : null, ...(cliente ? { clienteId: cliente.id } : {}), nome: nome.slice(0, 60), data,
    precoTabela: arred(precoTabela), desconto: brinde ? 0 : arred(desconto), valor: brinde ? 0 : arred(valor), ...(brinde ? { brinde: true, ...(progBrinde.id ? { programaId: progBrinde.id } : {}) } : {}),
    ...(!brinde && valor > 0 && $("atendRecebido") && !$("atendRecebido").checked ? { recebido: false } : {}),   // etapa 3b: a receber
    ...pagamento,
    ...(observacao ? { observacao: observacao.slice(0, 120) } : {}),
    ...(typeof dadosProDoAtendimento === "function" ? dadosProDoAtendimento() : {}) };   // PRO: materiais usados e comissão (negocio.js)
  let r = "";
  const erro = await gravarOuDesfazer(() => {
    extras.atendimentos.push(at);
    salvarExtras("atendimentos");
    r = registrarMovimentacaoDeOrigem({ tipo: "servico", id: at.id }, { descricao: at.nome, tipo: "ganho", categoria: CATEGORIA_SERVICO, valor: at.valor, data: at.data });
    if (typeof concluirHorario === "function") concluirHorario(at);      // veio da agenda (agenda.js)
    if (typeof concluirOrcamento === "function") concluirOrcamento(at);  // veio de um orçamento (ferramentas.js)
  });
  if (erro) return aviso("mensagemAtendimento", erro, true);
  if (typeof soltarHorario === "function") soltarHorario();
  if (typeof soltarOrcamento === "function") soltarOrcamento();
  $("atendObs").value = ""; $("atendNome").value = "";
  if ($("atendRecebido")) $("atendRecebido").checked = true;
  if (typeof limparPagamento === "function") limparPagamento();
  aoEscolherServicoAtendimento();
  const depois = brinde ? [] : ganhosDe(), ganhou = programasFidelidade().filter((p, i) => depois[i] > antes[i]).map((p) => p.recompensa);
  aviso("mensagemAtendimento", (brinde ? "Brinde de fidelidade registrado (nada lançado no Financeiro)."
    : r === "criado" ? "Atendimento registrado" + emOutroDia(at.data) + "! " + formatarMoeda(at.valor) + " lançados no Financeiro" + (at.recebido === false ? " (a receber: acompanhe em Recebimentos)." : ".") : "Atendimento registrado (sem valor, nada lançado no Financeiro).")
    + (typeof textoDescontosDoAtendimento === "function" ? textoDescontosDoAtendimento(at) : "")
    + (ganhou.length ? " 🎁 " + cliente.nome + " completou os selos e ganhou: " + ganhou.join(" e ") + "." : ""), false);
  atualizarTela();
  return true;
}
async function excluirAtendimento(id) {
  const erro = await gravarOuDesfazer(() => removerExtraDasListas("atendimentos", id));
  if (erro) return toast(erro, true);
  atualizarTela();
  toast("Atendimento excluído.");
}

// Resumo do mês (atendimentos, faturado, ticket médio, descontos) e serviços mais feitos
function resumoDosAtendimentos(inicio, fim) {
  const lista = extras.atendimentos.filter((a) => a.data >= inicio && a.data <= fim);
  const faturado = arred(lista.reduce((s, a) => s + a.valor, 0)), descontos = arred(lista.reduce((s, a) => s + (a.brinde ? 0 : a.desconto), 0));
  const brindes = lista.filter((a) => a.brinde).length, pagaveis = lista.length - brindes;
  const porServico = new Map();
  lista.forEach((a) => { const p = porServico.get(a.nome) || { nome: a.nome, qtd: 0, total: 0 }; p.qtd++; p.total = arred(p.total + a.valor); porServico.set(a.nome, p); });
  const ranking = [...porServico.values()].sort((a, b) => b.qtd - a.qtd || b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"));
  return { qtd: lista.length, faturado, descontos, brindes, ticket: pagaveis ? arred(faturado / pagaveis) : 0, ranking };
}

function renderizarServicos() {
  const sel = $("atendServico");
  if (!sel) return;
  const escolhido = sel.value;
  sel.innerHTML = "";
  servicosAtivos().forEach((x) => { const o = el("option", "", x.nome + " • " + formatarMoeda(x.preco)); o.value = x.id; sel.append(o); });
  const avulso = el("option", "", "Serviço avulso (fora da lista)"); avulso.value = AVULSO; sel.append(avulso);
  if ([...sel.options].some((o) => o.value === escolhido)) sel.value = escolhido;
  else aoEscolherServicoAtendimento();
  acompanharPrecoDoCatalogo();
  $("blocoAtendNome").hidden = sel.value !== AVULSO;
  if (!$("atendData").value) $("atendData").value = dataParaTexto(new Date());
  const selCli = $("atendCliente"), clienteEscolhido = selCli.value;   // etapa 6: cliente do atendimento (opcional)
  selCli.innerHTML = "";
  const semCliente = el("option", "", "Sem cliente"); semCliente.value = ""; selCli.append(semCliente);
  opcoesDeCliente().forEach(([id, nome]) => { const o = el("option", "", nome); o.value = id; selCli.append(o); });
  if ([...selCli.options].some((o) => o.value === clienteEscolhido)) selCli.value = clienteEscolhido;
  atualizarBrinde();

  const hoje = new Date(), ini = dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), fim = dataParaTexto(hoje);
  const r = resumoDosAtendimentos(ini, fim), box = $("resumoServicos");
  box.innerHTML = "";
  box.append(
    linhaInfo("Atendimentos no mês", String(r.qtd)),
    linhaInfo("Faturado no mês", formatarMoeda(r.faturado), "g"),
    linhaInfo("Ticket médio", r.qtd ? formatarMoeda(r.ticket) : "—"),
    linhaInfo("Descontos concedidos", formatarMoeda(r.descontos), "l"),
    ...(r.brindes ? [linhaInfo("Brindes de fidelidade", String(r.brindes))] : [])
  );
  if (r.ranking.length) {
    const ul = el("ul", "serv-ranking");
    r.ranking.slice(0, 5).forEach((p) => { const li = el("li"); li.append(el("span", "", p.nome + " (" + p.qtd + "x)"), el("span", "", formatarMoeda(p.total))); ul.append(li); });
    box.append(el("p", "dica", "Mais feitos no mês:"), ul);
  }

  renderizarAtalhosDeServico();

  const ul = $("listaAtendimentos"), filtrando = atualizarFiltrosAtendimento(), achados = maisRecentes(filtrarAtendimentos());
  ul.innerHTML = "";
  if (!extras.atendimentos.length) listaVazia(ul, "Nenhum atendimento registrado ainda.");
  else if (!achados.length) listaVazia(ul, "Nenhum atendimento encontrado.");
  $("resumoFiltroAtend").hidden = !filtrando;
  $("resumoFiltroAtend").textContent = filtrando && achados.length ? achados.length + (achados.length === 1 ? " atendimento" : " atendimentos") + " • " + formatarMoeda(arred(achados.reduce((s, a) => s + a.valor, 0))) : "";
  emPartes(ul, achados, (a) => {
    const detalhe = [formatarData(a.data), nomeDoCliente(a.clienteId), a.brinde ? "🎁 brinde" : "", a.recebido === false ? "a\u00a0receber" : "", a.desconto > 0 ? "desconto de " + formatarMoeda(a.desconto) : "", a.servicoId ? "" : "avulso", typeof textoProDoAtendimento === "function" ? textoProDoAtendimento(a) : "", a.observacao || ""].filter(Boolean).join(" • ");
    const li = criarItem("ganho com-acoes", a.nome, detalhe, formatarMoeda(a.valor), () => excluirAtendimento(a.id),
      a.valor > 0 ? "Excluir este atendimento? O ganho de " + formatarMoeda(a.valor) + " lançado por ele no Financeiro também será excluído." : undefined, () => editarRegistro("atendimentos", a.id));
    if (typeof botaoRecibo === "function" && podeTerRecibo(a)) li.insertBefore(botaoRecibo(a), li.querySelector(".btn-editar"));
    const repetir = el("button", "btn-alternar", "Repetir");
    repetir.type = "button";
    repetir.setAttribute("aria-label", "Repetir com a data de hoje: " + [a.nome, nomeDoCliente(a.clienteId)].filter(Boolean).join(", "));
    repetir.addEventListener("click", () => repetirAtendimento(a.id));
    li.insertBefore(repetir, li.querySelector(".btn-editar"));
    return li;
  });

  const cat = $("listaServicos"), feitos = new Map();
  extras.atendimentos.forEach((a) => { if (!a.servicoId) return; const f = feitos.get(a.servicoId) || { vezes: 0, total: 0 }; f.vezes++; f.total = arred(f.total + a.valor); feitos.set(a.servicoId, f); });
  cat.innerHTML = "";
  renderizarAcoesDoCatalogo();
  if (!extras.servicos.length) listaVazia(cat, "Cadastre os serviços que você faz para registrar atendimentos mais rápido.");
  [...extras.servicos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).forEach((x) => {
    const inativo = x.ativo === false, f = feitos.get(x.id);
    const li = criarItem(inativo ? "serv-item com-acoes serv-inativo" : "serv-item com-acoes", x.nome, (inativo ? "Desativado (não aparece na escolha)" : "Preço sugerido") + (x.descricao ? " • " + x.descricao : "") + (f ? " • feito " + f.vezes + (f.vezes === 1 ? " vez" : " vezes") + ", " + formatarMoeda(f.total) : ""), formatarMoeda(x.preco), () => excluirServico(x.id),
      "Excluir este serviço do catálogo? Os atendimentos já registrados continuam.", () => editarRegistro("servicos", x.id));
    const b = el("button", "btn-alternar", inativo ? "Ativar" : "Desativar");
    b.type = "button";
    b.addEventListener("click", () => alternarServico(x.id));
    li.insertBefore(b, li.querySelector(".btn-editar"));
    cat.append(li);
  });
}

/* Tabela de preços para mandar ao cliente e reajuste de uma vez. O reajuste só muda o preço sugerido do catálogo. */
function mensagemDaTabela() {
  return "*Tabela de preços*\n" + servicosAtivos().map((s) => "• " + s.nome + ": " + (s.preco > 0 ? formatarMoeda(s.preco) : "a combinar")).join("\n");
}
function precosReajustados(pct, passo) {
  if (!Number.isFinite(pct) || pct === 0 || pct < -90 || pct > 500) return [];
  return servicosAtivos().filter((s) => s.preco > 0).map((s) => {
    const cheio = arred(s.preco * (1 + pct / 100)), redondo = arred(Math.round(cheio / passo) * passo);
    return { s, novo: redondo > 0 ? redondo : cheio };
  }).filter((x) => (pct > 0 ? x.novo > x.s.preco : x.novo < x.s.preco) && x.novo <= 1000000);      // o arredondamento nunca vira o sentido: aumento não baixa preço
}
const reajusteDaTela = () => precosReajustados(parseFloat($("reajustePct").value), Number($("reajusteArredondar").value));
function mostrarReajuste() {
  const lista = reajusteDaTela();
  $("previaReajuste").replaceChildren(...lista.map(({ s, novo }) => { const li = el("li"); li.append(el("span", "", s.nome), el("span", "", formatarMoeda(s.preco) + " → " + formatarMoeda(novo))); return li; }));
  $("btnReajustar").disabled = !lista.length;
}
async function aplicarReajuste() {
  const lista = reajusteDaTela();
  if (!lista.length || !confirm("Mudar o preço de " + (lista.length === 1 ? "1 serviço" : lista.length + " serviços") + "? O que já foi registrado e marcado não muda.")) return;
  const erro = await gravarOuDesfazer(() => { lista.forEach(({ s, novo }) => { extras.servicos.find((x) => x.id === s.id).preco = novo; }); salvarExtras("servicos"); });
  if (erro) return toast(erro, true);
  $("reajustePct").value = "";
  renderizarServicos();
  if (typeof renderizarAgenda === "function") renderizarAgenda();
  toast(lista.length === 1 ? "Preço atualizado." : lista.length + " preços atualizados.");
}
function renderizarAcoesDoCatalogo() {
  $("acoesCatalogo").hidden = !servicosAtivos().length;
  $("previaTabela").textContent = mensagemDaTabela().replace(/\*/g, "");
  mostrarReajuste();
}

/* Procurar nos atendimentos: serviço, cliente, data, valor, forma de pagamento, profissional, material, observação ou "a receber". Só mostra; não muda nada. */
const filtroAtend = { texto: "", mes: "" };
function filtrarAtendimentos() {
  const palavras = semAcento(filtroAtend.texto).replace(/r\$/g, " ").split(/\s+/).filter(Boolean);
  return extras.atendimentos.filter((a) => {
    if (filtroAtend.mes && a.data.slice(0, 7) !== filtroAtend.mes) return false;
    if (!palavras.length) return true;
    const alvo = semAcento([a.nome, nomeDoCliente(a.clienteId), formatarData(a.data), formatarMoeda(a.valor), a.valor.toFixed(2), a.valor.toFixed(2).replace(".", ","), typeof textoProDoAtendimento === "function" ? textoProDoAtendimento(a) : "", a.brinde ? "brinde" : "", a.recebido === false ? "a receber" : "", a.observacao || ""].join(" "));
    return palavras.every((p) => alvo.includes(p));
  });
}
function atualizarFiltrosAtendimento() {
  const meses = [...new Set(extras.atendimentos.map((a) => a.data.slice(0, 7)))].sort().reverse(), seletor = $("filtroMesAtend");
  if (filtroAtend.mes && !meses.includes(filtroAtend.mes)) filtroAtend.mes = "";
  if ([...seletor.options].slice(1).map((o) => o.value).join() !== meses.join()) {
    seletor.length = 1;
    meses.forEach((m) => { const o = el("option", "", nomeDoMesHistorico(m)); o.value = m; seletor.append(o); });
  }
  seletor.value = filtroAtend.mes;
  const ativo = Boolean(filtroAtend.texto.trim() || filtroAtend.mes);
  $("filtrosAtend").hidden = extras.atendimentos.length < FILTROS_A_PARTIR_DE && !ativo;
  return ativo;
}
// Os três serviços do catálogo mais feitos nos últimos 60 dias, a um toque. Com poucos serviços, a lista já basta
function renderizarAtalhosDeServico() {
  const box = $("atalhosServico"), ativos = servicosAtivos(), desde = deslocar(dataParaTexto(new Date()), -60), vezes = new Map();
  extras.atendimentos.forEach((a) => { if (a.servicoId && a.data >= desde) vezes.set(a.servicoId, (vezes.get(a.servicoId) || 0) + 1); });
  const top = ativos.length < 4 ? [] : ativos.filter((s) => vezes.has(s.id)).sort((a, b) => vezes.get(b.id) - vezes.get(a.id)).slice(0, 3);
  box.hidden = top.length < 2;
  box.replaceChildren(...top.map((s) => {
    const b = el("button", "btn-alternar", s.nome);
    b.type = "button"; b.dataset.servico = s.id;
    b.setAttribute("aria-pressed", String($("atendServico").value === s.id));
    b.addEventListener("click", () => { const sel = $("atendServico"); sel.value = s.id; sel.dispatchEvent(new Event("change", { bubbles: true })); });
    return b;
  }));
}
// Outro atendimento vai entrar no formulário: materiais, pagamento e observação do que estava na tela não passam para ele
function limparSobrasDoAtendimento() {
  $("atendObs").value = "";
  $("atendRecebido").checked = true;
  if (typeof limparPagamento === "function") limparPagamento();
  if (typeof limparMateriaisDoAtendimento === "function") limparMateriaisDoAtendimento();
}
// Preenche o formulário com o mesmo serviço, cliente e preço, na data de hoje. A pessoa confere e registra
function repetirAtendimento(id) {
  const a = extras.atendimentos.find((x) => x.id === id);
  if (!a) return;
  if (typeof soltarHorario === "function") soltarHorario();
  if (typeof soltarOrcamento === "function") soltarOrcamento();
  liberarAtendimento(); limparSobrasDoAtendimento();
  aviso("mensagemAtendimento", "", false);
  const noCatalogo = servicosAtivos().some((s) => s.id === a.servicoId);
  $("atendServico").value = noCatalogo ? a.servicoId : AVULSO;
  aoEscolherServicoAtendimento();
  if (!noCatalogo) { $("atendNome").value = a.nome; $("atendPreco").value = $("atendValor").value = Math.max(a.precoTabela, a.valor); }      // no catálogo vale o preço de agora; no avulso, o preço de tabela pode ter ficado em branco
  $("atendCliente").value = nomeDoCliente(a.clienteId) ? a.clienteId : "";
  atualizarBrinde();
  if (typeof escolherQuemAtendeu === "function") escolherQuemAtendeu(a);      // a comissão é de quem fez este, e não de quem ficou escolhido
  $("atendData").value = dataParaTexto(new Date());
  $("atendServico").dispatchEvent(new Event("input", { bubbles: true }));
  renderizarAtalhosDeServico();
  $("formAtendimento").scrollIntoView({ block: "start" });
  toast("Confira e toque em Registrar atendimento.");
}

function iniciarServicos() {
  if (!$("formAtendimento")) return;
  $("buscaAtend").addEventListener("input", () => { filtroAtend.texto = $("buscaAtend").value; listaVisivel.delete($("listaAtendimentos")); renderizarServicos(); });
  $("filtroMesAtend").addEventListener("change", () => { filtroAtend.mes = $("filtroMesAtend").value; listaVisivel.delete($("listaAtendimentos")); renderizarServicos(); });
  $("atendServico").addEventListener("change", () => renderizarAtalhosDeServico());
  $("formServico").addEventListener("submit", aoAdicionarServico);
  $("formAtendimento").addEventListener("submit", aoRegistrarAtendimento);
  ["input", "change"].forEach((t) => $("formAtendimento").addEventListener(t, () => { if (atendimentoFeito !== null) liberarAtendimento(); }));
  $("btnOutroAtendimento").addEventListener("click", () => { liberarAtendimento(); aviso("mensagemAtendimento", "", false); });
  $("atendServico").addEventListener("change", aoEscolherServicoAtendimento);
  $("atendCliente").addEventListener("change", atualizarBrinde);
  $("atendBrinde").addEventListener("change", aoMarcarBrinde);
  $("btnTabelaCopiar").addEventListener("click", () => copiarParaColar(mensagemDaTabela(), "Tabela copiada!"));
  $("btnTabelaEnviar").addEventListener("click", () => window.open("https://wa.me/?text=" + paraLink(mensagemDaTabela()), "_blank", "noopener"));
  ["reajustePct", "reajusteArredondar"].forEach((id) => $(id).addEventListener("input", mostrarReajuste));
  $("btnReajustar").addEventListener("click", aplicarReajuste);
  $("atendPreco").addEventListener("input", recalcularValorAtendimento);
  $("atendDesconto").addEventListener("input", recalcularValorAtendimento);
  renderizarServicos();
}

/* --- Clientes (MOVIX 2.0, etapa 6): cadastro simples e histórico por cliente ---
   Cliente: { id, nome, telefone?, observacao? }. O atendimento guarda clienteId (opcional). Excluir o cliente só solta
   o vínculo: atendimentos e ganhos continuam. Dados de terceiros: ficam neste aparelho e no backup (a sincronização
   depende da migration 010 e de a Política de Privacidade cobrir esse tratamento). */
const DIAS_CLIENTE_SUMIDO = 60;
const TELEFONE_VALIDO = /^[0-9 ()+-]{0,20}$/;
const clientesOrdenados = () => [...extras.clientes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
// Dois clientes podem ter o mesmo nome: onde a pessoa escolhe um ou recebe dele, o telefone (ou a observação) diz quem é quem
function opcoesDeCliente() {                        // [[id, texto]] em ordem alfabética
  const lista = clientesOrdenados(), chave = (c) => semAcento(c.nome).trim(), vezes = new Map();
  lista.forEach((c) => vezes.set(chave(c), (vezes.get(chave(c)) || 0) + 1));
  return lista.map((c) => [c.id, vezes.get(chave(c)) > 1 ? c.nome + " • " + (telefoneBonito(c.telefone) || cortar(c.observacao || "", 30) || "sem telefone") : c.nome]);
}
const clienteParaDistinguir = (id) => (opcoesDeCliente().find(([x]) => x === id) || ["", ""])[1];
const nomeDoCliente = (id) => { const c = id ? extras.clientes.find((x) => x.id === id) : null; return c ? c.nome : ""; };
let clienteAberto = null, sumidosAbertos = false;

async function aoAdicionarCliente(ev) {
  ev.preventDefault();
  const nome = $("clienteNome").value.trim(), telefone = $("clienteTelefone").value.trim(), observacao = $("clienteObs").value.trim();
  if (!nome) return aviso("mensagemCliente", "Informe o nome do cliente.", true);
  if (!TELEFONE_VALIDO.test(telefone)) return aviso("mensagemCliente", "Telefone com caracteres inválidos (use números, espaço, ( ), + e -).", true);
  if (extras.clientes.some((c) => c.nome.toLowerCase() === nome.toLowerCase() && (c.telefone || "") === telefone))
    return aviso("mensagemCliente", "Esse cliente já está cadastrado.", true);
  const lim = limiteDoPlano("clientes", extras.clientes.length);
  if (!lim.ok) return avisoLimite("mensagemCliente", lim);
  const novoId = gerarId(), erro = await gravarOuDesfazer(() => {
    extras.clientes.push({ id: novoId, nome: nome.slice(0, 60), ...(telefone ? { telefone } : {}), ...(observacao ? { observacao: observacao.slice(0, 120) } : {}) });
    salvarExtras("clientes");
  });
  if (erro) return aviso("mensagemCliente", erro, true);
  ["clienteNome", "clienteTelefone", "clienteObs"].forEach((id) => { $(id).value = ""; });
  aviso("mensagemCliente", "Cliente adicionado!", false);
  renderizarClientes();
  renderizarServicos();
  document.dispatchEvent(new CustomEvent("movix:cliente-novo", { detail: novoId }));
}
// O que fica sem dono se o cliente sair do cadastro
function perguntaExcluirCliente(id) {
  const deve = arred(atendimentosAReceber().filter((a) => a.clienteId === id).reduce((s, a) => s + a.valor, 0)), hoje = dataParaTexto(new Date());
  const marcados = typeof horarioAberto === "function" ? extras.agenda.filter((h) => h.clienteId === id && h.data >= hoje && horarioAberto(h)).length : 0;
  const perde = [deve > 0 ? formatarMoeda(deve) + " a receber" : "", marcados ? marcados + (marcados === 1 ? " horário marcado" : " horários marcados") : ""].filter(Boolean);
  return "Excluir este cliente? Os atendimentos, os ganhos e os horários marcados dele continuam, só sem o nome do cliente."
    + (perde.length ? "\n\nAtenção: há " + perde.join(" e ") + " neste nome. Sem o cadastro, você não vai ver de quem é." : "");
}
async function excluirCliente(id) {
  const erro = await gravarOuDesfazer(() => {
    extras.clientes = extras.clientes.filter((c) => c.id !== id);
    salvarExtras("clientes");
    let soltos = false;
    extras.atendimentos.forEach((a) => { if (a.clienteId === id) { delete a.clienteId; soltos = true; } });
    if (soltos) salvarExtras("atendimentos");
    soltarDaAgenda("clienteId", id);
  });
  if (erro) return toast(erro, true);
  if (clienteAberto === id) clienteAberto = null;
  atualizarTela();
  toast("Cliente excluído. Os atendimentos continuam.");
}
// Números por cliente: atendimentos, total gasto e última visita
function estatisticasDosClientes() {
  const mapa = new Map(extras.clientes.map((c) => [c.id, { qtd: 0, total: 0, ultima: "", brindes: 0, devendo: 0, datas: new Set(), servicos: new Map() }]));
  extras.atendimentos.forEach((a) => {
    const e = a.clienteId && mapa.get(a.clienteId);
    if (!e) return;
    e.qtd++; e.total = arred(e.total + a.valor); if (a.brinde) e.brindes++; if (a.data > e.ultima) e.ultima = a.data;
    if (a.recebido === false) e.devendo = arred(e.devendo + a.valor);
    e.datas.add(a.data); e.servicos.set(a.nome, (e.servicos.get(a.nome) || 0) + 1);
  });
  mapa.forEach((e) => { e.costume = costumeDeVoltar([...e.datas]); e.volta = e.costume ? deslocar(e.ultima, e.costume) : ""; });
  return mapa;
}
// De quantos em quantos dias o cliente costuma voltar: o intervalo do meio entre as visitas. Precisa de 3 dias diferentes
function costumeDeVoltar(datas) {
  if (datas.length < 3) return 0;
  const d = datas.sort(), saltos = d.slice(1).map((x, i) => Math.round((dataDoTexto(x) - dataDoTexto(d[i])) / 86400000)).sort((a, b) => a - b), meio = saltos.length >> 1;
  return saltos.length % 2 ? saltos[meio] : Math.round((saltos[meio - 1] + saltos[meio]) / 2);
}
const proximoHorarioDe = (id) => { const { dia, hora } = agoraNaAgenda(); return extras.agenda.filter((h) => h.clienteId === id && horarioAberto(h) && (h.data > dia || (h.data === dia && h.hora >= hora))).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora))[0] || null; };
function abrirHistoricoCliente(id) {
  clienteAberto = clienteAberto === id ? null : id;
  renderizarClientes();
  if (clienteAberto) $("blocoHistoricoCliente").scrollIntoView({ block: "start" });   // no celular ele fica depois da lista inteira
}
// Só para mostrar: (11) 98888-7777. O que a pessoa digitou continua gravado como está
function telefoneBonito(t) {
  const n = String(t || "").replace(/\D/g, "");
  return /^\d+$/.test(String(t || "").trim()) && (n.length === 10 || n.length === 11) ? "(" + n.slice(0, 2) + ") " + n.slice(2, -4) + "-" + n.slice(-4) : t || "";
}

function renderizarClientes() {
  const ul = $("listaClientes");
  if (!ul) return;
  const est = estatisticasDosClientes(), hoje = new Date();
  const corte = dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - DIAS_CLIENTE_SUMIDO));
  const inicioMes = dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
  const sumidos = clientesOrdenados().filter((c) => est.get(c.id).ultima && est.get(c.id).ultima < corte).sort((a, b) => est.get(b.id).ultima.localeCompare(est.get(a.id).ultima));   // quem sumiu há menos tempo primeiro
  const box = $("resumoClientes");
  box.innerHTML = "";
  box.append(
    linhaInfo("Clientes cadastrados", String(extras.clientes.length)),
    linhaInfo("Atendidos neste mês", String(clientesOrdenados().filter((c) => est.get(c.id).ultima >= inicioMes).length), "g"),
    linhaInfo("Sem visita há mais de " + DIAS_CLIENTE_SUMIDO + " dias", String(sumidos.length), "l")
  );
  if (sumidos.length) {
    const lista = el("ul", "cli-sumidos");
    const linha = (c) => {
      const li = el("li"), marcado = typeof temHorarioMarcado === "function" && temHorarioMarcado(c);
      li.append(el("span", "", c.nome + " • última visita " + formatarData(est.get(c.id).ultima) + (marcado ? " • já tem horário marcado" : "")));
      if (typeof botaoChamar === "function" && !marcado) li.append(botaoChamar(c));
      return li;
    };
    sumidos.slice(0, sumidosAbertos ? sumidos.length : 5).forEach((c) => lista.append(linha(c)));
    box.append(lista);
    if (sumidos.length > 5) {
      const b = el("button", "btn-link", sumidosAbertos ? "Mostrar menos" : "Ver todos (" + sumidos.length + ")");
      b.type = "button";
      b.addEventListener("click", () => { sumidosAbertos = !sumidosAbertos; renderizarClientes(); });
      box.append(b);
    }
  }

  const termo = semAcento($("buscaCliente").value.trim()), digitos = termo.replace(/\D/g, ""), soNumero = digitos !== "" && !/[a-z]/.test(termo);
  const filtrados = clientesOrdenados().filter((c) => !termo || semAcento(c.nome).includes(termo) || (soNumero && (c.telefone || "").replace(/\D/g, "").includes(digitos)));
  const ordem = $("ordemClientes").value;            // o nome já desempata: a lista vem em ordem alfabética
  if (ordem === "gasto") filtrados.sort((a, b) => est.get(b.id).total - est.get(a.id).total);
  if (ordem === "visita") filtrados.sort((a, b) => est.get(b.id).ultima.localeCompare(est.get(a.id).ultima));
  const jaMarcou = (c) => typeof temHorarioMarcado === "function" && temHorarioMarcado(c), dia = dataParaTexto(hoje), naHora = (c) => est.get(c.id).volta && est.get(c.id).volta <= dia && !jaMarcou(c);
  if (ordem === "volta") {                           // quem já passou do costume vem primeiro; quem tem horário marcado ou ainda não tem costume, no fim
    const chave = new Map(filtrados.map((c) => [c.id, !est.get(c.id).volta ? "3" : (jaMarcou(c) ? "2" : "1") + est.get(c.id).volta]));
    filtrados.sort((a, b) => chave.get(a.id).localeCompare(chave.get(b.id)));
  }
  $("blocoOrdemClientes").hidden = extras.clientes.length < 2;
  ul.innerHTML = "";
  if (!extras.clientes.length) listaVazia(ul, "Nenhum cliente cadastrado ainda.");
  else if (!filtrados.length) listaVazia(ul, "Nenhum cliente encontrado.");
  emPartes(ul, filtrados, (c) => {
    const e = est.get(c.id);
    const partes = [telefoneBonito(c.telefone), e.qtd ? e.qtd + (e.qtd === 1 ? " atendimento" : " atendimentos") : "sem atendimentos", e.ultima ? "última visita " + formatarData(e.ultima) : "", naHora(c) ? "na hora de voltar" : "", e.devendo > 0 ? formatarMoeda(e.devendo) + " a receber" : "", textoFidelidade(c.id)].filter(Boolean);
    const li = criarItem("cli-item com-acoes", c.nome, partes.join(" • "), formatarMoeda(e.total), () => excluirCliente(c.id),
      () => perguntaExcluirCliente(c.id), () => editarRegistro("clientes", c.id));
    const b = el("button", "btn-ver-cliente", clienteAberto === c.id ? "Fechar" : "Histórico");
    b.type = "button";
    b.addEventListener("click", () => abrirHistoricoCliente(c.id));
    li.querySelector("small").replaceChildren(...partes.flatMap((t, n) => [n ? " • " : "", el("span", "parte", t)]));      // quebra a linha entre as partes, nunca no meio de uma
    li.insertBefore(b, li.querySelector(".btn-editar"));
    return li;
  });

  const cliente = extras.clientes.find((c) => c.id === clienteAberto);
  $("blocoHistoricoCliente").hidden = !cliente;
  if (!cliente) return;
  const e = est.get(cliente.id), atend = maisRecentes(extras.atendimentos.filter((a) => a.clienteId === cliente.id));
  const proximo = typeof agoraNaAgenda === "function" ? proximoHorarioDe(cliente.id) : null, maisFeito = (m) => { const [nome, n] = [...m].sort((a, b) => b[1] - a[1])[0]; return nome + " (" + n + "x)"; };
  $("tituloHistoricoCliente").textContent = "Histórico de " + cliente.nome;
  const info = $("infoCliente");
  info.innerHTML = "";
  info.append(
    ...(cliente.telefone ? [linhaInfo("Telefone", telefoneBonito(cliente.telefone))] : []),
    ...(cliente.observacao ? [linhaInfo("Observação", cliente.observacao)] : []),
    linhaInfo("Atendimentos", String(e.qtd)),
    linhaInfo("Total gasto", formatarMoeda(e.total), "g"),
    linhaInfo("Ticket médio", e.qtd - e.brindes ? formatarMoeda(arred(e.total / (e.qtd - e.brindes))) : "—", "l"),
    ...(fidelidadeAtiva() ? [linhaInfo("Fidelidade", textoFidelidade(cliente.id))] : []),
    ...(e.qtd > 1 ? [linhaInfo("Mais feito", maisFeito(e.servicos))] : []),
    ...(e.costume ? [linhaInfo("Costuma voltar", e.costume === 1 ? "todo dia" : "a cada " + e.costume + " dias")] : []),
    ...(proximo ? [linhaInfo("Próximo horário", formatarData(proximo.data).slice(0, 5) + " às " + proximo.hora)] : []),
    ...(e.devendo > 0 ? [linhaInfo("A receber", formatarMoeda(e.devendo), "d")] : [])
  );
  if (typeof acoesDoCliente === "function") info.append(acoesDoCliente(cliente));
  const deve = e.devendo > 0 && atend.find((a) => a.recebido === false && a.valor > 0);
  if (deve && typeof botaoCobrar === "function") info.querySelector(".acoes-cliente").prepend(botaoCobrar(deve));      // a mensagem junta tudo o que está pendente
  const hist = $("listaHistoricoCliente");
  hist.innerHTML = "";
  if (!atend.length) listaVazia(hist, "Nenhum atendimento ligado a este cliente.");
  emPartes(hist, atend, (a) => criarItem("ganho com-acoes", a.nome, formatarData(a.data) + (a.brinde ? " • 🎁 brinde" : "") + (a.recebido === false ? " • a\u00a0receber" : "") + (a.desconto > 0 ? " • desconto de " + formatarMoeda(a.desconto) : ""), formatarMoeda(a.valor)));
}

function iniciarClientes() {
  if (!$("formCliente")) return;
  $("formCliente").addEventListener("submit", aoAdicionarCliente);
  $("buscaCliente").addEventListener("input", renderizarClientes);
  $("ordemClientes").addEventListener("change", renderizarClientes);
  renderizarClientes();
}

/* --- Fidelidade (MOVIX 2.0, etapa 7): "a cada N atendimentos pagos, um brinde", por cliente ---
   SEM efeito financeiro: o brinde é um atendimento com valor zero e brinde: true (não lança ganho, despesa nem desconto).
   Os selos são calculados dos atendimentos (nada de saldo guardado à parte). A regra fica em "motograna:fidelidade"
   (aparelho e backup). Depende do módulo Clientes.
   Programas adicionais (PRO): ficam em "extras" dentro da mesma chave, então versões antigas do app e backups antigos seguem
   lendo o programa principal. Cada programa conta os próprios selos (todos os atendimentos ou só os de um serviço); o brinde
   usado guarda programaId (sem programaId = principal). No Free vale o limite do planos.js, só para CRIAR: os programas que já
   existem continuam contando selos e podem ser editados e excluídos. */
const CHAVE_FIDELIDADE = "motograna:fidelidade";
const PROGRAMA_PADRAO = Object.freeze({ meta: 10, recompensa: "1 atendimento grátis" });
let programaFidelidade = { ...PROGRAMA_PADRAO };
let programaSalvo = false;   // o usuário (ou o backup) já definiu um programa neste aparelho
let programaEmEdicao = "";   // id do programa adicional aberto no formulário ("" = novo)
const fidelidadeAtiva = () => moduloAtivo("fidelidade") && moduloAtivo("clientes");

function normalizarRegra(p) {
  if (!p || typeof p !== "object") return null;
  const meta = Number(p.meta), recompensa = typeof p.recompensa === "string" ? p.recompensa.trim() : "";
  if (!Number.isInteger(meta) || meta < 2 || meta > 50 || !recompensa) return null;
  return { meta, recompensa: recompensa.slice(0, 60) };
}
function normalizarPrograma(p) {
  const regra = normalizarRegra(p);
  if (!regra) return null;
  const vistos = new Set(), extrasOk = [];
  (Array.isArray(p.extras) ? p.extras : []).forEach((x) => {
    const r = normalizarRegra(x);
    if (!r || typeof x.id !== "string" || !x.id || vistos.has(x.id)) return;
    vistos.add(x.id);
    extrasOk.push({ id: x.id, ...r, ...(typeof x.servicoId === "string" && x.servicoId ? { servicoId: x.servicoId } : {}) });
  });
  return comExtras(regra, extrasOk);
}
const extrasDoPrograma = (p) => (Array.isArray(p.extras) ? p.extras : []);
const comExtras = (p, lista) => ({ meta: p.meta, recompensa: p.recompensa, ...(lista.length ? { extras: lista } : {}) });
// O que está gravado agora (outra aba pode ter mudado): toda alteração parte daqui, para uma aba não desfazer a outra
function programaGravado() {
  try { return normalizarPrograma(JSON.parse(localStorage.getItem(CHAVE_FIDELIDADE))) || programaFidelidade; } catch (erro) { return programaFidelidade; }
}
// todos os programas, o principal primeiro (id "")
const programasFidelidade = () => [{ id: "", meta: programaFidelidade.meta, recompensa: programaFidelidade.recompensa }, ...extrasDoPrograma(programaFidelidade)];
function nomeDoServicoDoPrograma(p) {
  if (!p.servicoId) return "Todos os serviços";
  const s = extras.servicos.find((x) => x.id === p.servicoId);
  return s ? "Só " + s.nome : "Serviço que saiu do catálogo";
}
function salvarPrograma(p) {
  if (!gravarPreferencia(CHAVE_FIDELIDADE, JSON.stringify(p))) return false;
  programaFidelidade = p; programaSalvo = true;
  return true;
}
// pagos: atendimentos com valor ligados ao cliente; ganhos: brindes conquistados; disponiveis: ainda não usados
function saldoFidelidade(clienteId, programa = programasFidelidade()[0]) {
  let pagos = 0, usados = 0;
  extras.atendimentos.forEach((a) => {
    if (a.clienteId !== clienteId) return;
    if (a.brinde) { if ((a.programaId || "") === programa.id) usados++; }
    else if (a.valor > 0 && (!programa.servicoId || a.servicoId === programa.servicoId)) pagos++;
  });
  const meta = programa.meta, ganhos = Math.floor(pagos / meta);
  return { pagos, usados, ganhos, disponiveis: Math.max(0, ganhos - usados), selos: pagos % meta, meta };
}
function textoFidelidade(clienteId) {
  if (!fidelidadeAtiva()) return "";
  const todos = programasFidelidade();
  return todos.map((p) => {
    const s = saldoFidelidade(clienteId, p);
    return (todos.length > 1 ? p.recompensa + ": " : "") + (s.disponiveis ? "🎁 " + s.disponiveis + (s.disponiveis === 1 ? " brinde disponível" : " brindes disponíveis") : "selos " + s.selos + "/" + s.meta);
  }).join(" • ");
}
// No atendimento: a opção de brinde só aparece para cliente com brinde disponível
function atualizarBrinde() {
  const bloco = $("blocoBrinde");
  if (!bloco) return;
  const id = $("atendCliente").value, sel = $("atendBrindePrograma"), antes = sel.value;
  const comBrinde = id && fidelidadeAtiva() ? programasFidelidade().filter((p) => saldoFidelidade(id, p).disponiveis > 0) : [];
  bloco.hidden = !comBrinde.length;
  sel.innerHTML = "";
  comBrinde.forEach((p) => { const o = el("option", "", p.recompensa); o.value = p.id; sel.append(o); });
  if (comBrinde.some((p) => p.id === antes)) sel.value = antes;
  $("blocoBrindePrograma").hidden = comBrinde.length < 2;
  $("textoBrinde").textContent = comBrinde.length === 1 ? comBrinde[0].recompensa : "escolha qual";
  if (bloco.hidden && $("atendBrinde").checked) { $("atendBrinde").checked = false; aoMarcarBrinde(); }
}
function aoMarcarBrinde() {   // brinde: valor cobrado zero; desmarcado: volta ao preço menos desconto
  if ($("atendBrinde").checked) $("atendValor").value = 0;
  else recalcularValorAtendimento();
}
// Grava e só confirma na tela depois da gravação. Devolve true se deu certo.
async function gravarFidelidade(p, idMensagem, texto) {
  const antes = programaFidelidade, antesSalvo = programaSalvo;
  if (!salvarPrograma(p)) { aviso(idMensagem, mensagemDaFalha(falhaPreferencia), true); return false; }
  if (!await gravacaoConfirmada()) { programaFidelidade = antes; programaSalvo = antesSalvo; aviso(idMensagem, ERRO_PENDENTE, true); return false; }
  aviso(idMensagem, texto, false);
  renderizarFidelidade();
  renderizarClientes();
  renderizarServicos();
  return true;
}
async function aoSalvarFidelidade(ev) {
  ev.preventDefault();
  const p = normalizarRegra({ meta: Number($("fidMeta").value), recompensa: $("fidRecompensa").value });
  if (!p) return aviso("mensagemFidelidade", "Informe de 2 a 50 atendimentos e descreva o brinde.", true);
  await gravarFidelidade(comExtras(p, extrasDoPrograma(programaGravado())), "mensagemFidelidade", "Programa salvo! Os selos de cada cliente foram recalculados.");
}
async function aoSalvarProgramaExtra(ev) {
  ev.preventDefault();
  const atual = programaGravado(), lista = extrasDoPrograma(atual), editando = programaEmEdicao;
  const regra = normalizarRegra({ meta: Number($("fidExtraMeta").value), recompensa: $("fidExtraRecompensa").value });
  if (!regra) return aviso("mensagemFidelidadeExtra", "Informe de 2 a 50 atendimentos e descreva o brinde.", true);
  if (editando && !lista.some((x) => x.id === editando)) { limparProgramaExtra(); return aviso("mensagemFidelidadeExtra", "Esse programa foi excluído em outra aba.", true); }
  if (!editando) {
    const lim = limiteDoPlano("fidelidade", 1 + lista.length);          // o principal sempre existe e conta como 1
    if (!lim.ok) return avisoLimite("mensagemFidelidadeExtra", lim);
  }
  const servicoId = $("fidExtraServico").value, novo = { id: editando || gerarId(), ...regra, ...(servicoId ? { servicoId } : {}) };
  const nova = editando ? lista.map((x) => (x.id === editando ? novo : x)) : [...lista, novo];
  if (await gravarFidelidade(comExtras(atual, nova), "mensagemFidelidadeExtra", editando ? "Programa alterado! Os selos foram recalculados." : "Programa adicionado! Os atendimentos já registrados também contam.")) limparProgramaExtra();
}
async function excluirProgramaExtra(id) {
  const atual = programaGravado();
  if (await gravarFidelidade(comExtras(atual, extrasDoPrograma(atual).filter((x) => x.id !== id)), "mensagemFidelidadeExtra", "Programa excluído. Os atendimentos e brindes já registrados continuam.") && programaEmEdicao === id) limparProgramaExtra();
}
function limparProgramaExtra() {
  programaEmEdicao = "";
  $("fidExtraMeta").value = ""; $("fidExtraRecompensa").value = "";
  preencherServicosDoPrograma("");
  $("btnSalvarProgramaExtra").textContent = "Adicionar programa";
  $("btnCancelarProgramaExtra").hidden = true;
  mostrarFormProgramaExtra();
}
// Sem vaga no plano, o formulário só aparece para editar um programa que já existe
function mostrarFormProgramaExtra() {
  const cabe = limiteDoPlano("fidelidade", 1 + extrasDoPrograma(programaFidelidade).length).ok;
  $("formProgramaExtra").hidden = !cabe && !programaEmEdicao;
  $("linkProgramaExtraPro").hidden = cabe;
}
function editarProgramaExtra(p) {
  programaEmEdicao = p.id;
  $("fidExtraMeta").value = p.meta; $("fidExtraRecompensa").value = p.recompensa;
  preencherServicosDoPrograma(p.servicoId || "");
  $("btnSalvarProgramaExtra").textContent = "Salvar alterações";
  $("btnCancelarProgramaExtra").hidden = false;
  mostrarFormProgramaExtra();
  aviso("mensagemFidelidadeExtra", "", false);
  $("fidExtraMeta").focus();
}
function preencherServicosDoPrograma(escolhido) {
  const sel = $("fidExtraServico"), opcao = (v, t) => { const o = el("option", "", t); o.value = v; sel.append(o); };
  sel.innerHTML = "";
  opcao("", "Todos os serviços");
  extras.servicos.filter((s) => s.ativo !== false || s.id === escolhido).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).forEach((s) => opcao(s.id, "Só " + s.nome));
  if (escolhido && !extras.servicos.some((s) => s.id === escolhido)) opcao(escolhido, "Serviço que saiu do catálogo");
  sel.value = escolhido;
}
function renderizarFidelidade() {
  if (!$("formFidelidade")) return;
  acompanharGravado($("fidMeta"), programaFidelidade.meta);
  acompanharGravado($("fidRecompensa"), programaFidelidade.recompensa);
  const ul = $("listaProgramasFidelidade");
  ul.innerHTML = "";
  extrasDoPrograma(programaFidelidade).forEach((p) => ul.append(criarItem("com-acoes", p.recompensa, "A cada " + p.meta + " atendimentos • " + nomeDoServicoDoPrograma(p), "", () => excluirProgramaExtra(p.id),
    "Excluir este programa de fidelidade? Os selos dele deixam de contar. Os atendimentos continuam.", () => editarProgramaExtra(p))));
  if (document.activeElement !== $("fidExtraServico")) preencherServicosDoPrograma($("fidExtraServico").value);
  mostrarFormProgramaExtra();
}
function iniciarFidelidade() {
  try {
    const p = normalizarPrograma(JSON.parse(localStorage.getItem(CHAVE_FIDELIDADE)));
    if (p) { programaFidelidade = p; programaSalvo = true; }
  } catch (erro) { /* programa padrão */ }
  if (!$("formFidelidade")) return;
  $("formFidelidade").addEventListener("submit", aoSalvarFidelidade);
  $("formProgramaExtra").addEventListener("submit", aoSalvarProgramaExtra);
  $("btnCancelarProgramaExtra").addEventListener("click", () => { limparProgramaExtra(); aviso("mensagemFidelidadeExtra", "", false); });
  renderizarFidelidade();
  renderizarClientes();
  renderizarServicos();
}

/* --- Indicadores de rentabilidade (MOVIX 2.0, etapa 8): o primeiro recurso Premium ---
   Regra (docs/assinaturas/LEIA-ME.md): tudo o que já existia continua grátis; o Premium ganha só recursos NOVOS. Estes
   indicadores são novos e usam só dados do aparelho: o plano vem do planos.js e serve só para exibir (não há nada a proteger
   no servidor). Sem conta, ou com o plano não confirmado, a pessoa vê o que o recurso mostra, sem números. Cada indicador
   aparece só com o módulo dele ligado. Período: do dia 1º do mês até hoje. */
const recursoLiberado = (nome) => Boolean(window.MovixPlanos && typeof window.MovixPlanos.liberado === "function" && window.MovixPlanos.liberado(nome));
function indicadoresDoMes(hoje = new Date()) {
  const ini = dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), fim = dataParaTexto(hoje), noMes = (d) => d >= ini && d <= fim;
  const t = calcularTotais(ini, fim);
  const turnos = extras.turnos.filter((x) => noMes(x.data));
  const minutos = turnos.reduce((s, x) => s + (x.minutos > 0 ? x.minutos : 0), 0);
  const km = turnos.reduce((s, x) => s + (isFinite(x.km) && x.km > 0 ? x.km : 0), 0);
  const custoVeiculo = arred(movimentacoes.filter((m) => m.tipo === "despesa" && noMes(m.data) && GRUPOS_DESPESA[1].categorias.includes(m.categoria)).reduce((s, m) => s + m.valor, 0));
  const atend = extras.atendimentos.filter((a) => noMes(a.data)), pagos = atend.filter((a) => !a.brinde && a.valor > 0).length;
  const existe = new Set(extras.clientes.map((c) => c.id)), porCliente = new Map();
  atend.forEach((a) => { if (existe.has(a.clienteId)) porCliente.set(a.clienteId, arred((porCliente.get(a.clienteId) || 0) + a.valor)); });
  const voltaram = [...porCliente.keys()].filter((id) => extras.atendimentos.some((a) => a.clienteId === id && a.data < ini)).length;
  const melhores = [...porCliente.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => ({ nome: nomeDoCliente(id), total: v }));
  return {
    ...t,
    margem: t.ganhos > 0 ? Math.round((t.lucro / t.ganhos) * 100) : null,
    equilibrioDia: arred(t.despesas / hoje.getDate()),
    lucroHora: minutos > 0 ? arred(t.lucro / (minutos / 60)) : null,
    lucroKm: km > 0 ? arred(t.lucro / km) : null,
    custoKm: km > 0 && custoVeiculo > 0 ? arred(custoVeiculo / km) : null,
    lucroAtendimento: pagos ? arred(t.lucro / pagos) : null,
    clientesMes: porCliente.size, voltaram, melhores
  };
}
// [nome, condição do módulo] na ordem da tela
function indicadoresDisponiveis() {
  const j = moduloAtivo("jornada"), g = moduloAtivo("garagem");
  return [["Margem de lucro", true], ["Ponto de equilíbrio do dia", true], ["Lucro por hora trabalhada", j], ["Lucro por km rodado", j],
    ["Custo por km completo", j && g], ["Lucro por atendimento", moduloAtivo("servicos")], ["Clientes que voltaram", moduloAtivo("clientes")],
    ["Melhores clientes do mês", moduloAtivo("clientes")]].filter(([, ok]) => ok).map(([n]) => n);
}
function renderizarIndicadores() {
  const box = $("blocoIndicadores");
  if (!box) return;
  box.innerHTML = "";
  const nomes = indicadoresDisponiveis();
  if (!recursoLiberado("indicadores")) {
    box.append(el("p", "dica", "Recurso PRO: veja quanto o seu trabalho rende de verdade neste mês."));
    const ul = el("ul", "ind-lista");
    nomes.forEach((n) => ul.append(el("li", "", n)));
    const a = el("a", "btn-secundario", "Conhecer o PRO");
    a.href = "#/planos";
    box.append(ul, a);
    return;
  }
  const i = indicadoresDoMes(), sem = "—";
  const linhas = {
    "Margem de lucro": () => linhaInfo("Margem de lucro", i.margem === null ? sem : i.margem + "% do que entrou", i.margem > 0 ? "g" : ""),
    "Ponto de equilíbrio do dia": () => linhaInfo("Ponto de equilíbrio do dia", formatarMoeda(i.equilibrioDia) + " por dia"),
    "Lucro por hora trabalhada": () => linhaInfo("Lucro por hora trabalhada", i.lucroHora === null ? sem : formatarMoeda(i.lucroHora)),
    "Lucro por km rodado": () => linhaInfo("Lucro por km rodado", i.lucroKm === null ? sem : formatarMoeda(i.lucroKm)),
    "Custo por km completo": () => linhaInfo("Custo por km completo", i.custoKm === null ? sem : formatarMoeda(i.custoKm)),
    "Lucro por atendimento": () => linhaInfo("Lucro por atendimento", i.lucroAtendimento === null ? sem : formatarMoeda(i.lucroAtendimento)),
    "Clientes que voltaram": () => linhaInfo("Clientes que voltaram", i.clientesMes ? i.voltaram + " de " + i.clientesMes : sem),
    "Melhores clientes do mês": () => {
      if (!i.melhores.length) return linhaInfo("Melhores clientes do mês", sem);
      const ul = el("ul", "ind-melhores");
      i.melhores.forEach((m) => { const li = el("li"); li.append(el("span", "", m.nome), el("span", "", formatarMoeda(m.total))); ul.append(li); });
      const bloco = el("div");
      bloco.append(el("p", "dica", "Melhores clientes do mês:"), ul);
      return bloco;
    }
  };
  nomes.forEach((n) => box.append(linhas[n]()));
  box.append(el("p", "dica", "Do dia 1º até hoje. Ponto de equilíbrio: quanto ganhar por dia para cobrir as despesas do trabalho do mês. Custo por km completo: todas as despesas do veículo divididas pelo km dos turnos."));
}
document.addEventListener("movix:plano", () => { renderizarIndicadores(); renderizarFidelidade(); });

/* --- Turno ao vivo (iniciar, pausar, encerrar) --- */
let turnoNoAparelho = false;   // o turno em andamento já esteve gravado: se sumir de lá, foi outra janela que encerrou
function carregarTurnoAtual() {
  try {
    const t = JSON.parse(localStorage.getItem(CHAVE_TURNO));
    turnoAtual = t && typeof t.inicio === "number" && Array.isArray(t.pausas) ? { ...t, gps: normalizarGps(t.gps) } : null;
    if (turnoAtual && typeof turnoAtual.fonteId !== "string") delete turnoAtual.fonteId;   // turno antigo: a fonte padrão vale no resumo
    if (turnoAtual && !atividadeValida(turnoAtual.atividade)) delete turnoAtual.atividade;  // turno antigo: vale a atividade da Jornada
  } catch (erro) { turnoAtual = null; }
  turnoNoAparelho = Boolean(turnoAtual);
}
function salvarTurnoAtual() {
  const ok = gravarPreferencia(CHAVE_TURNO, turnoAtual ? JSON.stringify(turnoAtual) : null);
  if (ok) turnoNoAparelho = Boolean(turnoAtual);
  return ok;
}
/* O turno é um só, em qualquer janela do navegador: iniciar, pausar ou encerrar numa vale nas outras. Total e último ponto do GPS vêm juntos,
   então o mesmo trecho não conta duas vezes. */
function acompanharTurnoDeOutraJanela(chave) {
  if (chave === CHAVE_TURNO_ENCERRADO) {
    carregarTurnoEncerrado();
    if (!turnoEncerrado && $("dlgTurno").open) $("dlgTurno").close();      // já registrado na outra
  } else {
    carregarTurnoAtual();
    if (!turnoAtual || emPausa()) pararGps();
    else retomarGpsDaJanela();
  }
  renderizarTurnoAtual();
}
// Janela escondida só liga o GPS quando a pessoa volta a ela. Negado ou indisponível: não insiste
function retomarGpsDaJanela() { if (turnoAtual && !emPausa() && !document.hidden && gpsEstado === "parado") iniciarGps(); }
// A janela pode estar atrasada em relação à outra: true se o turno daqui já foi encerrado ou trocado lá
function turnoMudouEmOutraJanela() {
  const salvo = lerChave(CHAVE_TURNO);
  if (salvo === null || !turnoAtual) return salvo === null ? Boolean(turnoAtual) && turnoNoAparelho : true;
  try { return JSON.parse(salvo).inicio !== turnoAtual.inicio; } catch (erro) { return false; }
}
const emPausa = () => Boolean(turnoAtual) && turnoAtual.pausas.some((p) => p.ate === null);
const msPausado = (agora) => turnoAtual.pausas.reduce((s, p) => s + ((p.ate === null ? agora : p.ate) - p.de), 0);
const horaLocal = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
const formatarCrono = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":"); };

function renderizarTurnoAtual() {
  protegerSaidaNoTurno();
  const agora = Date.now(), principal = $("btnTurnoPrincipal"), pausa = $("btnTurnoPausa");
  $("btnResumoTurno").hidden = Boolean(turnoAtual) || !turnoEncerrado;
  renderizarKmAoVivo();
  if (!turnoAtual) {
    $("cronometro").textContent = "00:00:00";
    $("estadoTurno").textContent = turnoEncerrado ? "Turno encerrado aguardando registro." : "Nenhum turno em andamento.";
    principal.textContent = "▶ Iniciar turno";
    pausa.hidden = true;
    return;
  }
  $("cronometro").textContent = formatarCrono(agora - turnoAtual.inicio - msPausado(agora));
  $("estadoTurno").textContent = (emPausa() ? "⏸ Em pausa • " : "Em andamento • ") + "iniciado às " + horaLocal(turnoAtual.inicio) + " de " + formatarData(dataParaTexto(new Date(turnoAtual.inicio)));
  principal.textContent = "⏹ Encerrar turno";
  pausa.hidden = false;
  pausa.textContent = emPausa() ? "▶ Retomar" : "⏸ Pausar";
}

function salvarTurnoEncerrado() {
  return gravarPreferencia(CHAVE_TURNO_ENCERRADO, turnoEncerrado ? JSON.stringify(turnoEncerrado) : null);
}
function carregarTurnoEncerrado() {
  try {
    const t = JSON.parse(localStorage.getItem(CHAVE_TURNO_ENCERRADO));
    turnoEncerrado = t && typeof t.id === "string" && isFinite(t.inicio) && isFinite(t.fim) && t.fim >= t.inicio
      ? { id: t.id, inicio: t.inicio, fim: t.fim, pausaMin: Math.max(0, Number(t.pausaMin) || 0), veiculoId: veiculoIdValido(t.veiculoId),
          ...(typeof t.kmAuto === "number" && isFinite(t.kmAuto) && t.kmAuto >= 0 ? { kmAuto: t.kmAuto } : {}), ...(t.kmLacuna === true ? { kmLacuna: true } : {}),
          ...(typeof t.fonteId === "string" ? { fonteId: t.fonteId } : {}), ...(atividadeValida(t.atividade) ? { atividade: t.atividade } : {}) } : null;
  } catch (erro) { turnoEncerrado = null; }
}

// Caminho manual (reserva): leva os dados do turno encerrado para o formulário de turno
function preencherFormularioDoTurno(t) {
  pausaPendente = t.pausaMin;
  $("dataTurno").value = dataParaTexto(new Date(t.inicio));
  $("inicioTurno").value = horaLocal(t.inicio);
  $("fimTurno").value = horaLocal(t.fim);
  prefillTurno = { id: t.id, data: $("dataTurno").value, ini: $("inicioTurno").value, fim: $("fimTurno").value, veiculoId: veiculoIdValido(t.veiculoId) };
  if (typeof t.kmAuto === "number") $("kmTurno").value = t.kmAuto;   // km medido pelo GPS
  atividadeFormTurno = atividadeValida(t.atividade) ? t.atividade : undefined;   // a atividade do turno encerrado
  escolherFonteNoSelect("fonteTurno", t.fonteId);                     // a fonte escolhida no início do turno
  renderizarCalculadora("fonteTurno");
  abrirRecolhido("formTurno");
  $("formTurno").scrollIntoView({ behavior: "smooth", block: "center" });
}

function aoClicarTurnoPrincipal() { comLogGpsAtualizado(aoClicarTurnoPrincipalAgora); }
function aoClicarTurnoPrincipalAgora() {
  if (!turnoAtual) {
    if (turnoEncerrado) { toast("Registre o turno encerrado antes de iniciar outro."); abrirResumoTurno(); return; }
    turnoAtual = { inicio: Date.now(), pausas: [], veiculoId: veiculoIdValido(veiculoAtivo), gps: normalizarGps(null), fonteId: fonteEscolhidaAoVivo(), atividade: atividadeJornada() };   // etapa 3b: fonte escolhida no início
    if (!salvarTurnoAtual()) { turnoAtual = null; return toast(mensagemDaFalha(falhaPreferencia), true); }   // sem gravar, o turno sumiria ao fechar o app
    fonteAoVivoEscolhida = undefined;
    iniciarGps();                                    // km automático: começa a contar junto com o turno
    gravacaoConfirmada().then((ok) => toast(ok ? "Turno iniciado!" : ERRO_PENDENTE, !ok));
  } else {
    if (!confirm("Encerrar o turno agora?")) return; // nunca encerra sem confirmação
    const agora = Date.now();                        // data e hora do encerramento
    turnoAtual.pausas.forEach((p) => { if (p.ate === null) p.ate = agora; });
    pararGps();
    const g = turnoAtual.gps || normalizarGps(null);
    turnoEncerrado = { id: gerarId(), inicio: turnoAtual.inicio, fim: Math.max(agora, turnoAtual.inicio), pausaMin: Math.max(0, Math.round(msPausado(agora) / 60000)),      // o relógio do aparelho pode ter sido acertado para trás no meio do turno: com fim antes do início, ele era descartado ao reabrir
      veiculoId: veiculoIdValido(turnoAtual.veiculoId),
      ...(g.m > 0 ? { kmAuto: Math.round(g.m / 100) / 10 } : {}), ...(g.lacuna ? { kmLacuna: true } : {}),
      ...(typeof turnoAtual.fonteId === "string" ? { fonteId: turnoAtual.fonteId } : {}), ...(atividadeValida(turnoAtual.atividade) ? { atividade: turnoAtual.atividade } : {}) };
    if (!salvarTurnoEncerrado()) {                   // guardado antes de qualquer coisa: nada se perde. Sem espaço, o turno em andamento continua
      const falha = mensagemDaFalha(falhaPreferencia);
      turnoEncerrado = null; turnoAtual.pausas.forEach((p) => { if (p.ate === agora) p.ate = null; }); if (!emPausa()) iniciarGps();
      return toast(falha, true);
    }
    turnoAtual = null;
    salvarTurnoAtual();
    if (!abrirResumoTurno()) {                       // navegador sem <dialog>: segue o formulário, como antes
      preencherFormularioDoTurno(turnoEncerrado);
      turnoEncerrado = null;
      salvarTurnoEncerrado();
      toast("Turno encerrado. Informe ganhos e entregas e registre.");
    }
  }
  atualizarExtras();
}

/* --- Km automático pelo GPS ---
   Conta os km enquanto o turno está em andamento e fora de pausa. Só guarda o TOTAL em metros e o último ponto
   (nunca o trajeto). Todo ponto de localização entra por registrarPontoGps(): é a única porta de entrada, então um
   serviço em segundo plano do Android pode alimentar a mesma função no futuro. */
const GPS_PRECISAO_MAX_M = 40;   // pontos com erro maior que isso são ignorados
const GPS_LIMIAR_MIN_M = 8;      // deslocamentos menores (ou menores que a precisão) são ruído do GPS parado
const GPS_VEL_MAX_MS = 55;       // ~200 km/h: acima disso o ponto é um salto falso
const GPS_LACUNA_S = 120;        // sem pontos por mais de 2 min e com deslocamento grande = houve uma lacuna
const GPS_LACUNA_MIN_M = 200;
const GPS_SALTOS_PARA_REINICIAR = 3;
const GPS_LOG_INTERVALO_MS = 5000;   // no app Android: a cada 5 s lê os pontos que o serviço nativo guardou
let gpsWatchId = null, gpsEstado = "parado", gpsUltimoSave = 0, gpsSaltos = 0;   // estado: parado | buscando | ok | semsinal | negado | indisponivel
let gpsPlugin = null, gpsNativoAtivo = false, gpsLeitura = null, gpsLogUltimoId = 0, gpsTimerLog = null;

const normalizarGps = (g) => ({
  m: g && isFinite(g.m) && g.m >= 0 ? g.m : 0,
  ult: g && g.ult && isFinite(g.ult.lat) && isFinite(g.ult.lon) && isFinite(g.ult.t) ? { lat: g.ult.lat, lon: g.ult.lon, t: g.ult.t, prec: isFinite(g.ult.prec) ? g.ult.prec : 999 } : null,
  lacuna: Boolean(g && g.lacuna)
});

function distanciaMetros(a, b) {   // fórmula de haversine
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function salvarGps(forcar) {   // grava no máximo a cada 15 s, para não sobrecarregar o LocalStorage
  const agora = Date.now();
  if (!forcar && agora - gpsUltimoSave < 15000) return;
  gpsUltimoSave = agora;
  if (turnoMudouEmOutraJanela()) return acompanharTurnoDeOutraJanela(CHAVE_TURNO);   // sem isto, o turno encerrado na outra voltaria
  salvarTurnoAtual();
}

function registrarPontoGps(p) {   // p = { lat, lon, prec (m), t (ms) }
  if (!turnoAtual || !p || !isFinite(p.lat) || !isFinite(p.lon)) return;
  const g = turnoAtual.gps || (turnoAtual.gps = normalizarGps(null));
  if (emPausa()) { g.ult = null; return; }                   // pausa não conta km
  const prec = isFinite(p.prec) ? p.prec : 999;
  if (prec > GPS_PRECISAO_MAX_M) return;                     // sinal ruim: espera um ponto melhor
  const ponto = { lat: p.lat, lon: p.lon, t: isFinite(p.t) ? p.t : Date.now(), prec };
  if (!g.ult) { g.ult = ponto; salvarGps(true); return; }    // primeiro ponto: só marca a posição de partida
  const d = distanciaMetros(g.ult, ponto), dt = (ponto.t - g.ult.t) / 1000;
  if (dt <= 0) return;                                       // ponto repetido ou fora de ordem
  const vel = d / dt;
  if (dt > GPS_LACUNA_S && d >= GPS_LACUNA_MIN_M) {          // andou bastante sem receber pontos
    g.lacuna = true;
    if (vel <= GPS_VEL_MAX_MS) g.m += d;                     // reta entre os dois pontos (pode ser menor que o trajeto real)
    g.ult = ponto; gpsSaltos = 0; salvarGps(true);
    return;
  }
  if (d < Math.max(GPS_LIMIAR_MIN_M, Math.min(prec, g.ult.prec))) return;   // parado ou ruído
  if (vel > GPS_VEL_MAX_MS) {                                // salto impossível: ignora; se se repetir, reinicia a referência
    if (++gpsSaltos >= GPS_SALTOS_PARA_REINICIAR) { g.ult = ponto; gpsSaltos = 0; salvarGps(true); }
    return;
  }
  gpsSaltos = 0;
  g.m += d;
  g.ult = ponto;
  salvarGps(false);
}

/* Plugin nativo de GPS em segundo plano (só existe no app Android; no navegador/site usa o GPS comum). */
function obterPluginGps() {
  if (gpsPlugin) return gpsPlugin;
  try {
    const c = window.Capacitor;
    if (!c || typeof c.registerPlugin !== "function" || typeof c.isNativePlatform !== "function" || !c.isNativePlatform()) return null;
    if (typeof c.isPluginAvailable === "function" && !c.isPluginAvailable("BackgroundGeolocation")) return null;
    gpsPlugin = c.registerPlugin("BackgroundGeolocation");
    return gpsPlugin;
  } catch (erro) { return null; }
}

function gpsNegado() {
  pararGps();
  gpsLiberado = false;
  gpsEstado = "negado";
  toast("Localização negada. Informe o km manualmente ao encerrar o turno.", true);
}

/* Aviso antes do pedido de localização: o navegador ou o Android só pergunta depois que o usuário lê e toca em "Continuar".
   Permissão já dada = liga direto. "Agora não" vale para o turno todo (também ao reabrir); o botão "Ativar km automático" pergunta de novo. */
let gpsLiberado = false, gpsPerguntando = false;
async function permissaoGps(bg) {            // só consulta, nunca pede: "granted", "denied", "prompt" ou "" (não dá para saber)
  try {
    if (bg) return (await bg.checkPermissions()).location || "";
    return (await navigator.permissions.query({ name: "geolocation" })).state;
  } catch (erro) { return ""; }
}
function avisarUsoDaLocalizacao(noApp) {
  const dlg = $("dlgGps");
  if (!dlg || typeof dlg.showModal !== "function") return Promise.resolve(confirm("O Movix usa a sua localização para contar os km do turno, o que pode continuar com a tela apagada. Isso depende das permissões e das condições do Android. Sem autorizar, informe o km manualmente ao encerrar.\n\nContinuar para o pedido de permissão?"));
  $("gpsNoApp").hidden = !noApp;
  $("gpsNoNavegador").hidden = noApp;
  return new Promise((ok) => {
    let resposta = false;
    const fim = () => { if (dlg.open) dlg.close(); ok(resposta); };
    $("btnGpsContinuar").onclick = () => { resposta = true; fim(); };
    $("btnGpsDepois").onclick = fim;
    dlg.onclose = fim;                        // Esc ou Voltar = agora não
    dlg.showModal();
  });
}
async function iniciarGps() {
  const podeLigar = () => turnoAtual && !emPausa() && gpsWatchId === null && !gpsNativoAtivo;
  if (!podeLigar() || gpsPerguntando) return;
  if (turnoAtual.semGps) { gpsEstado = "recusado"; return; }
  const bg = obterPluginGps(), geo = navigator.geolocation;
  if (gpsLiberado || (!bg && (!geo || typeof geo.watchPosition !== "function"))) return ligarGps();
  gpsPerguntando = true;
  try {
    const p = await permissaoGps(bg);
    if (!podeLigar()) return;
    if (p !== "granted" && p !== "denied") {   // negada antes: o sistema não pergunta de novo, só responde que não
      gpsEstado = "recusado";
      if (!await avisarUsoDaLocalizacao(Boolean(bg))) {
        if (turnoAtual) { turnoAtual.semGps = true; salvarTurnoAtual(); }
        return;
      }
      if (!podeLigar()) return;
    }
    gpsLiberado = true;
    ligarGps();
  } finally { gpsPerguntando = false; renderizarTurnoAtual(); }
}
function aoAtivarGps() {
  if (!turnoAtual) return;
  delete turnoAtual.semGps;
  gpsEstado = "parado";
  salvarTurnoAtual();
  iniciarGps();
}
function ligarGps() {
  if (!turnoAtual || gpsWatchId !== null || gpsNativoAtivo) return;
  const bg = obterPluginGps();
  if (bg) { iniciarGpsNativo(bg); return; }
  const geo = typeof navigator !== "undefined" ? navigator.geolocation : null;
  if (!geo || typeof geo.watchPosition !== "function") { gpsEstado = "indisponivel"; return; }
  gpsEstado = "buscando";
  gpsSaltos = 0;
  try {
    gpsWatchId = geo.watchPosition(
      (pos) => {
        gpsEstado = "ok";
        registrarPontoGps({ lat: pos.coords.latitude, lon: pos.coords.longitude, prec: pos.coords.accuracy, t: pos.timestamp });
      },
      (erro) => {
        if (erro && erro.code === 1) gpsNegado();            // permissão negada
        else gpsEstado = "semsinal";
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 60000 }
    );
  } catch (erro) { gpsWatchId = null; gpsEstado = "indisponivel"; }
}

/* App Android: um serviço nativo (com notificação) segue gravando a localização num log do aparelho mesmo com o app em
   segundo plano ou a tela apagada. O app lê esse log, em ordem, e passa cada ponto por registrarPontoGps(). Ler só o log
   (e não também o callback) evita contar o mesmo ponto duas vezes. */
function iniciarGpsNativo(bg) {
  gpsNativoAtivo = true;
  gpsEstado = "buscando";
  gpsSaltos = 0;
  gpsTimerLog = setInterval(lerLogGps, GPS_LOG_INTERVALO_MS);
  lerLogGps();                                               // pontos guardados enquanto o app estava fechado
  let iniciando;
  try {
    iniciando = bg.start(
      { backgroundTitle: "Movix: turno em andamento", backgroundMessage: "Contando os km do seu turno.", requestPermissions: true, stale: false, distanceFilter: 10, locationLog: true },
      (pos, erro) => {                                       // aqui só cuidamos do estado e dos erros
        if (!gpsNativoAtivo) return;
        if (erro) { if (erro.code === "NOT_AUTHORIZED") gpsNegado(); else gpsEstado = "semsinal"; return; }
        if (pos) gpsEstado = "ok";
      }
    );
  } catch (erro) { iniciando = Promise.reject(erro); }
  Promise.resolve(iniciando).catch(() => { if (gpsNativoAtivo) { pararGps(); gpsEstado = "indisponivel"; } });
}

function lerLogGps() {
  if (!gpsPlugin || !gpsNativoAtivo) return Promise.resolve();
  if (gpsLeitura) return gpsLeitura;                         // já tem uma leitura em andamento
  const bg = gpsPlugin;
  gpsLeitura = (async () => {
    try {
      for (let pagina = 0; pagina < 20; pagina++) {
        const r = await bg.getLocationLog({ afterId: gpsLogUltimoId, limit: 1000 });
        const lista = r && Array.isArray(r.entries) ? r.entries : [];
        lista.forEach((e) => {
          if (isFinite(e.id) && e.id > gpsLogUltimoId) gpsLogUltimoId = e.id;
          if (turnoAtual && isFinite(e.time) && e.time >= turnoAtual.inicio) registrarPontoGps({ lat: e.latitude, lon: e.longitude, prec: e.accuracy, t: e.time });
        });
        if (lista.length) { if (gpsEstado !== "negado") gpsEstado = "ok"; Promise.resolve(bg.clearLocationLog({ upToId: gpsLogUltimoId })).catch(() => {}); }
        if (lista.length < 1000) break;
      }
    } catch (erro) { /* mantém o que já foi contado */ }
  })().finally(() => { gpsLeitura = null; });
  return gpsLeitura;
}

// Antes de pausar ou encerrar, no app Android, lê os últimos pontos do log para não perder o fim do trecho.
function comLogGpsAtualizado(acao) {
  if (!gpsNativoAtivo) { acao(); return; }
  lerLogGps().then(acao, acao);
}

function pararGps() {
  if (gpsWatchId !== null) {
    try { navigator.geolocation.clearWatch(gpsWatchId); } catch (erro) { /* ignora */ }
    gpsWatchId = null;
  }
  if (gpsNativoAtivo) {
    gpsNativoAtivo = false;
    if (gpsTimerLog !== null) { clearInterval(gpsTimerLog); gpsTimerLog = null; }
    try { Promise.resolve(gpsPlugin.stop()).catch(() => {}); } catch (erro) { /* ignora */ }
  }
  if (!["negado", "indisponivel", "recusado"].includes(gpsEstado)) gpsEstado = "parado";
}

function renderizarKmAoVivo() {
  const box = $("kmTurnoAoVivo");
  if (!box) return;
  $("btnAtivarGps").hidden = !turnoAtual || emPausa() || gpsPerguntando || !["recusado", "negado"].includes(gpsEstado);
  if (!turnoAtual) { box.hidden = true; return; }
  const km = (turnoAtual.gps ? turnoAtual.gps.m : 0) / 1000;
  const estado = emPausa() ? "GPS em pausa"
    : { ok: "GPS ativo", buscando: "buscando sinal do GPS…", semsinal: "sem sinal do GPS", negado: "localização negada: informe o km ao encerrar", recusado: "km automático desligado: informe o km ao encerrar", indisponivel: "GPS indisponível: informe o km ao encerrar", parado: "GPS parado" }[gpsEstado];
  box.textContent = "📍 " + formatarNumero(Math.round(km * 10) / 10) + " km • " + estado + (turnoAtual.gps && turnoAtual.gps.lacuna ? " • houve trecho sem sinal" : "");
  box.hidden = false;
}

/* --- Botão voltar do Android ---
   Voltar fecha o que estiver por cima, depois leva à tela inicial, e só dela sai do app. Com turno aberto, sair pode parar o GPS: a página
   pergunta antes. O plugin VoltarNoTurno só entrega o "voltar" à página quando ela tem o que fazer; na tela inicial, sem turno e sem nada
   aberto (e no site), o Android segue o próprio caminho. */
const SAIR_ESPERA_GPS_MS = 1500;     // tempo máximo para ler os últimos pontos antes de sair
let voltarPlugin = null, saidaProtegida = false, saindo = false;

function obterPluginVoltar() {
  if (voltarPlugin) return voltarPlugin;
  try {
    const c = window.Capacitor;
    if (!c || !c.isNativePlatform() || !c.isPluginAvailable("VoltarNoTurno")) return null;
    const p = c.registerPlugin("VoltarNoTurno");
    p.addListener("voltar", aoVoltarNoTurno);
    return (voltarPlugin = p);   // só vale com o ouvinte ligado
  } catch (erro) { return null; }
}
const naEntrada = () => document.documentElement.classList.contains("lobby-ativo");   // Lobby ou formulário de login (lobby.js)
const foraDaTelaInicial = () => { const r = document.documentElement; return naEntrada() ? r.classList.contains("tela-auth") : Boolean(r.dataset.rota) && r.dataset.rota !== "inicio"; };
// avisa o Android só quando muda; se ele recusar, tenta de novo na próxima atualização da tela
function protegerSaidaNoTurno() {
  const ativo = Boolean(turnoAtual) || foraDaTelaInicial() || Boolean(document.querySelector("dialog[open]")) || Boolean($("menuMais") && !$("menuMais").hidden);
  if (ativo === saidaProtegida) return;
  const p = obterPluginVoltar();
  if (!p) return;
  saidaProtegida = ativo;
  Promise.resolve().then(() => p.proteger({ ativo })).catch(() => { if (saidaProtegida === ativo) saidaProtegida = !ativo; });
}
function aoVoltarNoTurno() {
  // primeiro fecha o que estiver por cima: janela aberta (inclusive a própria pergunta) ou o menu "Mais", que já trata Esc
  const janela = [...document.querySelectorAll("dialog[open]")].pop();
  if (janela) {
    if (janela.dataset.digitado && !confirm("Fechar sem salvar o que você digitou?")) return;
    janela.close(); return;
  }
  if (!document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))) return;
  // as páginas ficam montadas: ir para a tela inicial não apaga o que foi digitado num formulário
  if (foraDaTelaInicial()) { if (naEntrada()) voltarParaLobby(); else location.hash = "#/inicio"; return; }
  if (!turnoAtual) { voltarPlugin.sair().catch(() => {}); return; }
  const dlg = $("dlgSair");
  if (typeof dlg.showModal === "function") dlg.showModal();
  else if (confirm("Sair com o turno aberto?\n\nIsso pode interromper o registro da jornada e o GPS, e os quilômetros podem ficar menores que os reais. O turno não será encerrado.")) sairComTurnoAberto();
}
/* No navegador: "voltar" com uma janela ou o menu "Mais" aberto fecha só o que está por cima, como no app. O navegador já trocou o endereço quando avisa, então a página
   vai para a frente de novo e as outras partes do app nem ficam sabendo (um horário ou orçamento em registro não se solta). */
let paginaDaJanela = null, linkDaJanela = 0;      // endereço a que se está voltando; quando foi tocado um link de dentro da janela
const janelaAberta = () => [...document.querySelectorAll("dialog[open]")].pop();
const perderiaDigitado = (janela) => Boolean(janela.dataset.digitado) && janela.id !== "dlgRegistrar";      // o registro rápido guarda no formulário o que foi digitado
const maisNaTela = () => Boolean($("menuMais")) && !$("menuMais").hidden;
const fecharMaisPeloVoltar = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));      // o nav.js já trata o Esc
function fecharPeloVoltar() {
  const janela = janelaAberta();
  if (!janela && maisNaTela()) return fecharMaisPeloVoltar();
  if (janela && (!perderiaDigitado(janela) || confirm("Fechar sem salvar o que você digitou?"))) janela.close();
}
function aoMudarEnderecoComJanela(ev) {
  if (paginaDaJanela !== null) {
    if (location.hash !== paginaDaJanela) { paginaDaJanela = null; return; }
    paginaDaJanela = null; ev.stopImmediatePropagation(); fecharPeloVoltar(); return;
  }
  const janela = janelaAberta();                   // os links do "Mais" já o fecham no toque: aberto aqui, foi o voltar
  if (!(janela || maisNaTela()) || !ev.oldURL || Date.now() - linkDaJanela < 1000) return;
  ev.stopImmediatePropagation();
  const destino = location.hash;
  paginaDaJanela = new URL(ev.oldURL).hash;
  history.forward();
  setTimeout(() => {                               // não havia página à frente (foi o "avançar"): segue o endereço novo
    if (paginaDaJanela === null || location.hash !== destino) return;
    paginaDaJanela = null;
    if (janela) janela.close(); else fecharMaisPeloVoltar();
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, 1000);
}
// Mudou de página, abriu ou fechou uma janela ou o "Mais": revê se o voltar interessa à página. E marca as janelas em que a pessoa digitou.
function vigiarVoltar() {
  const vigia = new MutationObserver(protegerSaidaNoTurno), janelas = [...document.querySelectorAll("dialog")];
  vigia.observe(document.documentElement, { attributes: true, attributeFilter: ["data-rota", "class"] });
  janelas.forEach((d) => { vigia.observe(d, { attributes: true, attributeFilter: ["open"] }); d.addEventListener("input", () => { d.dataset.digitado = "1"; }); d.addEventListener("close", () => { delete d.dataset.digitado; }); });
  janelas.forEach((d) => d.addEventListener("cancel", (ev) => { if (ev.target === d && perderiaDigitado(d) && !confirm("Fechar sem salvar o que você digitou?")) ev.preventDefault(); }));      // Esc, ou o voltar do Chrome no celular
  document.addEventListener("click", (ev) => { if (ev.target.closest && ev.target.closest('dialog a[href^="#"]')) linkDaJanela = Date.now(); }, true);
  window.addEventListener("hashchange", aoMudarEnderecoComJanela);      // antes dos outros: é este que decide se a página mudou mesmo
  if ($("menuMais")) vigia.observe($("menuMais"), { attributes: true, attributeFilter: ["hidden"] });
  protegerSaidaNoTurno();
}
async function sairComTurnoAberto() {
  if (saindo) return;
  saindo = true;
  try {
    if ($("dlgSair").open) $("dlgSair").close();
    await Promise.race([lerLogGps(), new Promise((ok) => setTimeout(ok, SAIR_ESPERA_GPS_MS))]);
    if (turnoAtual) salvarGps(true);   // grava os km contados até aqui; o turno continua aberto
    await voltarPlugin.sair();
  } catch (erro) { toast("Não foi possível sair agora. O turno continua aberto.", true); }
  finally { saindo = false; }
}

/* --- Resumo de encerramento do turno --- */
function calcularEncerramento(t) {
  const efetivo = Math.round((t.fim - t.inicio) / 60000) - t.pausaMin;   // duração sem as pausas
  return {
    efetivo: Math.min(1440, Math.max(1, efetivo)),
    passou24h: efetivo > 1440,
    dataInicio: dataParaTexto(new Date(t.inicio)),   // a data do turno é SEMPRE a do início
    dataFim: dataParaTexto(new Date(t.fim))
  };
}

function abrirResumoTurno() {
  const dlg = $("dlgTurno");
  if (!turnoEncerrado || typeof dlg.showModal !== "function") return false;
  const t = turnoEncerrado, c = calcularEncerramento(t), info = $("resumoEncerramento");
  info.innerHTML = "";
  info.append(
    linhaInfo("Início", formatarData(c.dataInicio) + " às " + horaLocal(t.inicio)),
    linhaInfo("Término", formatarData(c.dataFim) + " às " + horaLocal(t.fim)),
    linhaInfo("Duração efetiva", horasTexto(c.efetivo) + (t.pausaMin > 0 ? " (pausas: " + horasTexto(t.pausaMin) + ")" : ""))
  );
  const notas = [];
  if (c.dataFim !== c.dataInicio) notas.push("O turno terminou em outro dia. Os ganhos serão contabilizados em " + formatarData(c.dataInicio) + ", a data de início.");
  if (c.passou24h) notas.push("O turno passou de 24 h: a duração será registrada como 24 h.");
  if (typeof t.kmAuto === "number") notas.push("Km medido pelo GPS: " + formatarNumero(t.kmAuto) + " km. Confira e ajuste se precisar.");
  if (t.kmLacuna) notas.push("O GPS ficou sem sinal ou o app ficou em segundo plano em parte do turno, então o km pode estar menor que o real.");
  $("notaEncerramento").textContent = notas.join(" ");
  ["ganhosResumo", "entregasResumo", "kmResumo"].forEach((id) => { $(id).value = ""; });
  if (typeof t.kmAuto === "number") $("kmResumo").value = t.kmAuto;
  marcarPreenchidoPeloApp(CALCULADORAS.fonteResumo, false);
  escolherFonteNoSelect("fonteResumo", t.fonteId);   // etapa 3b: a do início do turno; sem ela, a padrão da atividade
  sugerirCategoriaNoResumo();   // segue a fonte e a atividade; continua editável
  delete $("calcResumo").dataset.fonte;                // turno novo: calculadora zerada
  renderizarCalculadora("fonteResumo");
  if (aplicarRemuneracao("ganhosResumo", "entregasResumo", "fonteResumo")) $("ganhosResumo").dataset.auto = "1";   // tarifa global: só entrega sem fonte
  mostrarAvisoSemFonte();
  aviso("msgResumo", "", false);
  if (!dlg.open) dlg.showModal();
  return true;
}

async function registrarTurnoEncerrado(lancar) {
  if (!turnoEncerrado) return;
  if ($("calcResumo") && $("calcResumo").dataset.erro && $("ganhosResumo").value.trim() === "") return aviso("msgResumo", "Confira a calculadora: quantidade inteira e valor por entrega.", true);
  const lerNum = (id) => ($(id).value.trim() === "" ? 0 : num(id));   // vazio = 0
  const ganhos = lerNum("ganhosResumo"), entregas = lerNum("entregasResumo");
  const km = $("kmResumo").value.trim() === "" ? NaN : num("kmResumo");
  if (!isFinite(ganhos) || ganhos < 0) return aviso("msgResumo", "Informe um valor de ganhos válido.", true);
  if (!Number.isInteger(entregas) || entregas < 0) return aviso("msgResumo", "Informe a quantidade de " + rotuloQuantidade(2) + " (número inteiro).", true);

  const t = turnoEncerrado, c = calcularEncerramento(t);
  const turno = { id: t.id, data: c.dataInicio, inicio: horaLocal(t.inicio), fim: horaLocal(t.fim), minutos: c.efetivo, ganhos: arred(ganhos), entregas, pausaMin: t.pausaMin, registro: "automático", veiculoId: veiculoIdValido(t.veiculoId) || veiculoIdValido(veiculoAtivo), ...(isFinite(km) && km >= 0 ? { km } : {}) };
  const vaiLancar = lancar && turno.ganhos > 0;
  if (vaiLancar && !confirmarPossivelDuplicidade(turno)) return;   // o usuário decide; nada foi gravado ainda

  let resultado = "";
  const erro = await gravarOuDesfazer(() => {
    if (!extras.turnos.some((x) => x.id === turno.id)) { extras.turnos.push(turno); salvarExtras("turnos"); }   // mesmo id: nunca duplica o turno
    definirFonteDoTurno(turno.id, $("fonteResumo") ? $("fonteResumo").value : "", atividadeDoSelect("fonteResumo"));   // etapa 3b (idempotente)
    if (vaiLancar) resultado = sincronizarMovimentacaoDoTurno(turno, $("categoriaResumo").value);
  });
  if (erro) return aviso("msgResumo", erro, true);     // o turno encerrado continua guardado para tentar de novo
  turnoEncerrado = null;
  salvarTurnoEncerrado();
  if (prefillTurno && prefillTurno.id === t.id) { soltarFormularioDoTurno(); $("inicioTurno").value = $("fimTurno").value = ""; }      // estava também no formulário: não entra duas vezes
  $("dlgTurno").close();
  toast(resultado === "criado" ? "Turno registrado e " + moeda(turno.ganhos) + " lançados em " + formatarData(turno.data) + "!" : "Turno registrado!");
  atualizarTela();
}

function aoUsarGanhosNoResumo() {
  if (!turnoEncerrado) return;
  const g = ganhosDoDia(calcularEncerramento(turnoEncerrado).dataInicio);
  $("ganhosResumo").value = g > 0 ? g : "";
  aviso("msgResumo", g > 0 ? "Esse valor já está nas suas movimentações. Use \"Registrar sem lançar ganhos\" para não contar de novo." : "Não há ganhos registrados nesta data.", g <= 0);
}

function aoPreencherFormularioDoResumo() {
  if (!turnoEncerrado) return;
  $("dlgTurno").close();
  preencherFormularioDoTurno(turnoEncerrado);        // o turno continua guardado até ser registrado: fechar o app agora não perde nada
  toast("Informe ganhos e entregas e registre.");
  atualizarExtras();
}

function aoClicarPausa() { comLogGpsAtualizado(aoClicarPausaAgora); }
function aoClicarPausaAgora() {
  if (!turnoAtual) return;
  const agora = Date.now();
  if (emPausa()) {
    turnoAtual.pausas.forEach((p) => { if (p.ate === null) p.ate = agora; });
    iniciarGps();                                    // volta a contar km
  } else {
    turnoAtual.pausas.push({ de: agora, ate: null });
    if (turnoAtual.gps) turnoAtual.gps.ult = null;   // o trecho da pausa não conta
    pararGps();
  }
  salvarTurnoAtual();
  renderizarTurnoAtual();
}

/* --- Meta mensal inteligente (usa só dados reais) --- */
function carregarMetaMensal() {
  try {
    const v = parseFloat(localStorage.getItem(CHAVE_META_MENSAL));
    metaMensal = isFinite(v) && v > 0 ? v : 0;
  } catch (erro) { metaMensal = 0; }
}

async function aoSalvarMetaMensal() {
  const texto = $("campoMetaMensal").value.trim(), v = texto === "" ? 0 : parseFloat(texto);
  if (!isFinite(v) || v < 0) return aviso("mensagemMetaMensal", "Informe um valor válido.", true);
  const nova = arred(v);
  const falha = await salvarPreferencia(CHAVE_META_MENSAL, nova > 0 ? String(nova) : null);
  if (falha) return aviso("mensagemMetaMensal", falha, true);
  metaMensal = nova;
  aviso("mensagemMetaMensal", metaMensal > 0 ? "Meta mensal salva!" : "Meta mensal removida.", false);
  renderizarMetaMensal();
  renderizarAlertas();
}

function renderizarMetaMensal() {
  const box = $("resultadoMetaMensal");
  box.innerHTML = "";
  if (metaMensal <= 0) { box.append(el("p", "dica", "Defina uma meta mensal de lucro para ver as projeções.")); return; }
  const hoje = new Date(), p = obterPeriodos()[2], t = calcularTotais(p.inicio, p.fim);
  const diasMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const decorridos = hoje.getDate(), restantes = diasMes - decorridos + 1;
  const falta = arred(metaMensal - t.lucro), compras = comprasForaDoLucro(p.inicio, p.fim);
  const linhas = [
    linhaInfo("Faturamento bruto", moeda(t.ganhos), "g"),
    linhaInfo("Despesas", moeda(t.despesas), "d"),
    linhaInfo("Lucro líquido", moeda(t.lucro), t.lucro < 0 ? "d" : "g"),
    linhaInfo("Margem (lucro ÷ bruto)", t.ganhos > 0 ? Math.round((t.lucro / t.ganhos) * 100) + "%" : "—"),
    ...(compras > 0 ? [linhaInfo(ROTULO_COMPRAS, moeda(compras), "d")] : [])
  ];
  if (falta > 0) {
    linhas.push(linhaInfo("Falta para a meta", moeda(falta), "l"),
      linhaInfo("Lucro por dia (" + restantes + (restantes === 1 ? " dia)" : " dias)"), moeda(falta / restantes)),
      ...(restantes > 7 ? [linhaInfo("Lucro por semana", moeda(falta / (restantes / 7)))] : []));      // na última semana, passaria do que falta
  } else linhas.push(linhaInfo("Meta batida! 🎉", "", "l g"));
  const temDados = t.ganhos > 0 || t.despesas > 0;
  linhas.push(linhaInfo("Projeção no ritmo atual", temDados ? moeda(t.lucro + (t.lucro / decorridos) * (diasMes - decorridos)) : "sem dados"));
  const barra = el("div", "barra"), cheio = el("div", "barra-preenchimento");
  cheio.style.width = Math.max(0, Math.min(100, (t.lucro / metaMensal) * 100)) + "%";
  barra.append(cheio);
  box.append(...linhas, barra);
}

/* --- Resumo do dia e lucro real --- */
function renderizarResumoDia() {
  const hoje = dataParaTexto(new Date()), box = $("resumoDia");
  let ganhos = 0, comb = 0, manut = 0, outras = 0, comissoes = 0, custos = 0, taxas = 0, pessoais = 0;
  box.innerHTML = "";
  doLucro().forEach((m) => {
    if (m.data !== hoje) return;
    if (m.tipo === "ganho") ganhos += m.valor;
    else if (ehDespesaPessoal(m)) pessoais += m.valor;
    else if (m.categoria === "Combustível") comb += m.valor;
    else if (m.categoria.startsWith("Manutenção")) manut += m.valor;
    else if (m.categoria === "Comissão") comissoes += m.valor;
    else if (m.categoria === "Taxa do cartão") taxas += m.valor;
    else if (["Custo de produto vendido", "Material usado", "Perda de estoque"].includes(m.categoria)) custos += m.valor;
    else outras += m.valor;
  });
  const turnos = extras.turnos.filter((t) => t.data === hoje);
  const soma = (campo) => turnos.reduce((s, t) => s + (t[campo] || 0), 0);
  const kmAbast = extras.combustivel.filter((c) => c.data === hoje).reduce((s, c) => s + (numInformado(c.distancia) || 0), 0);   // sem distancia: não soma
  const km = soma("km") > 0 ? soma("km") : kmAbast;
  const lucro = arred(ganhos - comb - manut - outras - comissoes - custos - taxas);
  // Etapa 5: linhas de um módulo desligado só aparecem se houver valor no dia (nada some com dinheiro dentro)
  const veiculo = moduloAtivo("garagem") || comb > 0 || manut > 0;
  const jornada = moduloAtivo("jornada") || turnos.length > 0;
  const atendimentos = extras.atendimentos.filter((a) => a.data === hoje), compras = comprasForaDoLucro(hoje, hoje);
  box.append(
    linhaInfo("Ganhos brutos", moeda(ganhos), "g"),
    ...(veiculo ? [linhaInfo("Combustível", moeda(comb), "d"), linhaInfo("Manutenção", moeda(manut), "d")] : []),
    linhaInfo(veiculo ? "Outras despesas" : "Despesas do trabalho", moeda(outras), "d"),
    ...(comissoes > 0 ? [linhaInfo("Comissões", moeda(comissoes), "d")] : []),
    ...(custos > 0 ? [linhaInfo("Custo de produtos e materiais", moeda(custos), "d")] : []),
    ...(taxas > 0 ? [linhaInfo("Taxa do cartão", moeda(taxas), "d")] : []),
    linhaInfo("Lucro líquido", moeda(lucro), lucro < 0 ? "l d" : "l g"),
    ...(pessoais > 0 ? [linhaInfo("Despesas pessoais (fora do lucro)", moeda(pessoais), "d")] : []),
    ...(compras > 0 ? [linhaInfo(ROTULO_COMPRAS, moeda(compras), "d")] : []),
    ...(moduloAtivo("servicos") || atendimentos.length ? [linhaInfo("Atendimentos", String(atendimentos.length))] : []),
    ...(jornada ? ["entrega", "corrida"].filter((a) => (turnos.length ? turnos.some((t) => atividadeDoTurno(t.id) === a) : atividadeJornada() === a))
      .map((a) => linhaInfo(ATIVIDADES[a].nome, String(turnos.reduce((s, t) => s + (atividadeDoTurno(t.id) === a ? t.entregas || 0 : 0), 0)))) : []),
    ...(jornada || km > 0 ? [linhaInfo("Km rodados", km > 0 ? formatarNumero(km) + " km" : "—")] : []),
    ...(jornada ? [linhaInfo("Tempo trabalhado", soma("minutos") > 0 ? horasTexto(soma("minutos")) : "—")] : [])
  );
  renderizarOla();
  renderizarPassos();
}

/* --- Primeiros passos: guia do Início para quem está começando ---
   Aparece enquanto faltar o primeiro ganho ou o primeiro gasto. Sem nenhum registro, os cartões zerados saem da tela
   (classe "sem-registros" no <html>). Só lê os dados: nada é criado nem alterado. */
const CHAVE_PASSOS = "movix:passos-pulados";      // "1" = a pessoa preferiu o Início completo neste aparelho
const POUCOS_REGISTROS = 5;                        // com mais do que isso, já não é quem está começando
let passosPulados = false;

function renderizarPassos() {
  const caixa = $("primeirosPassos");
  if (!caixa) return;
  const { veiculos, ...registros } = extras;       // o veículo padrão é criado sozinho: não conta
  const total = movimentacoes.length + Object.values(registros).reduce((s, lista) => s + lista.length, 0) + (turnoAtual ? 1 : 0);
  const feitos = { Perfil: Boolean(perfilProfissional), Ganho: movimentacoes.some((m) => m.tipo === "ganho"), Despesa: movimentacoes.some((m) => m.tipo === "despesa") };
  const mostrar = !passosPulados && total < POUCOS_REGISTROS && !(feitos.Ganho && feitos.Despesa);
  caixa.hidden = !mostrar;
  document.documentElement.classList.toggle("sem-registros", mostrar && total === 0);
  if (!mostrar) return;
  Object.entries(feitos).forEach(([nome, feito]) => {
    const item = $("passo" + nome), link = item.querySelector("a"), titulo = item.querySelector("b").textContent;
    item.classList.toggle("feito", feito);
    if (feito) link.setAttribute("aria-label", "Feito: " + titulo); else link.removeAttribute("aria-label");
  });
  $("passosTitulo").textContent = total ? "Boa! Falta pouco" : "Vamos começar?";
  $("passosFrase").textContent = feitos.Ganho ? "Seu primeiro ganho já está aqui embaixo. Agora me conta um gasto do trabalho."
    : feitos.Despesa ? "Já anotei o seu gasto. Agora me conta quanto entrou."
    : "Eu sou o seu parceiro de contas. Com estes passos, eu já te mostro quanto sobra do seu trabalho.";
}

// O passo abre a tela e já deixa o formulário certo na frente
function aoTocarPasso(ev) {
  const link = ev.target.closest("[data-passo]");
  if (!link) return;
  const passo = link.dataset.passo;
  setTimeout(() => {
    if (passo !== "perfil") { const tipo = document.querySelector('input[name="tipo"][value="' + passo + '"]'); if (!tipo.checked) tipo.click(); }
    $(passo === "perfil" ? "formPerfil" : "formMovimentacao").scrollIntoView({ block: "center" });
    $(passo === "perfil" ? "perfilProfissao" : "descricao").focus({ preventScroll: true });
  }, 250);
}

function iniciarPassos() {
  try { passosPulados = localStorage.getItem(CHAVE_PASSOS) === "1"; } catch (erro) { /* mostra o guia */ }
  $("primeirosPassos").addEventListener("click", aoTocarPasso);
  $("btnPularPassos").addEventListener("click", () => {
    passosPulados = true;
    try { localStorage.setItem(CHAVE_PASSOS, "1"); } catch (erro) { /* vale só até fechar */ }
    renderizarPassos();
    window.scrollTo({ top: 0, left: 0 });
  });
  renderizarPassos();
}

/* --- Instalar o site no celular ---
   O Chrome avisa quando dá para instalar (beforeinstallprompt). O iPhone não avisa: lá o cartão só explica o caminho.
   No app Android e no site já instalado, nada aparece. */
const CHAVE_INSTALAR = "movix:instalar-dispensado";   // "1" = tocou em "Agora não" neste aparelho
function iniciarInstalar() {
  const cartao = $("cartaoInstalar"); let pedido = null;
  $("ajudaInstalar").hidden = appNativo();
  const instalado = navigator.standalone === true || Boolean(window.matchMedia && matchMedia("(display-mode: standalone)").matches);
  let dispensado = false; try { dispensado = localStorage.getItem(CHAVE_INSTALAR) === "1"; } catch (erro) { /* mostra */ }
  if (appNativo() || instalado) return;
  const esconder = () => { cartao.hidden = true; pedido = null; };
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();                               // sem a faixa do navegador: quem decide a hora é a pessoa
    pedido = ev;
    cartao.hidden = dispensado;
  });
  window.addEventListener("appinstalled", () => { esconder(); toast("Movix instalado na tela inicial!"); });
  $("btnInstalar").addEventListener("click", () => { if (!pedido) return; const p = pedido; esconder(); p.prompt(); });   // o pedido só vale uma vez
  $("btnInstalarNao").addEventListener("click", () => {
    dispensado = true; esconder();
    try { localStorage.setItem(CHAVE_INSTALAR, "1"); } catch (erro) { /* vale só até fechar */ }
  });
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent)) {
    $("instalarTexto").textContent = 'Toque em Compartilhar e em "Adicionar à Tela de Início". Lá o Movix começa vazio: leve seus registros pela conta ou por um backup.';
    $("btnInstalar").hidden = true;
    cartao.hidden = dispensado;
  }
}

/* --- O mascote abre o Início: saudação, lucro do período escolhido e um recado --- */
const CHAVE_OCULTAR = "movix:ocultar-valores";   // "1" = valores borrados neste aparelho
let periodoOla = 0;                               // 0 hoje, 1 semana, 2 mês (posições de obterPeriodos)

function renderizarOla() {
  const h = new Date().getHours(), p = obterPeriodos()[periodoOla], t = calcularTotais(p.inicio, p.fim);
  const nome = typeof sessao !== "undefined" && sessao && sessao.user ? String(sessao.user.nome || "").trim().split(/\s+/)[0] : "";
  const quando = ["hoje", "esta semana", "este mês"][periodoOla], semNada = t.ganhos === 0 && t.despesas === 0;
  $("olaOi").textContent = (h < 5 || h >= 18 ? "Boa noite" : h < 12 ? "Bom dia" : "Boa tarde") + (nome ? ", " + nome : "");
  $("olaData").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }).replace(/^./, (l) => l.toUpperCase());
  $("olaRotulo").textContent = "Lucro " + ["de hoje", "da semana", "do mês"][periodoOla];
  $("olaLucro").textContent = moeda(t.lucro);
  $("olaLucro").classList.toggle("d", t.lucro < 0);
  $("olaGanhos").textContent = moeda(t.ganhos);
  $("olaDespesas").textContent = moeda(t.despesas);
  $("olaFrase").textContent = semNada && t.pessoais > 0 ? "Do trabalho, nada registrado " + quando + ". De gastos pessoais, " + moeda(t.pessoais) + "."
    : semNada ? "Nada registrado " + quando + ". Me conta o primeiro ganho que eu faço as contas."
    : t.lucro < 0 ? "Por enquanto, " + quando + " saiu mais do que entrou."
    : t.ganhos > 0 ? "De cada R$ 10 que entraram " + quando + ", sobraram " + moeda((t.lucro / t.ganhos) * 10) + "." : "";
  document.querySelectorAll("#olaAbas button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.periodo) === periodoOla)));
  const compara = compararOla();
  $("olaCompara").textContent = compara; $("olaCompara").hidden = !compara;
  renderizarDias();
}
// Hoje contra ontem; semana e mês contra os mesmos dias do período anterior. Sem nada antes, não aparece
function compararOla() {
  if (periodoOla === 0) {
    const ontem = deslocar(dataParaTexto(new Date()), -1), t = calcularTotais(ontem, ontem);
    return t.ganhos > 0 || t.despesas > 0 ? "Ontem o lucro foi de " + moeda(t.lucro) + "." : "";
  }
  const c = mesmosDias(["", "semana", "mes"][periodoOla]);
  if (!c) return "";
  const dif = arred(c.a.lucro - c.b.lucro);
  return dif === 0 ? "O mesmo lucro dos mesmos dias " + c.nome + "." : moeda(Math.abs(dif)) + (dif > 0 ? " a mais" : " a menos") + " que nos mesmos dias " + c.nome + ".";
}
// Uma barra por dia: para cima, lucro; para baixo, prejuízo. Com registro em um dia só, não há o que comparar
function renderizarDias() {
  const hoje = dataParaTexto(new Date()), dias = Array.from({ length: 7 }, (_, i) => deslocar(hoje, i - 6)), grupos = agruparMovimentacoes("dia", { inicio: dias[0], fim: hoje });
  $("olaDias").hidden = Object.keys(grupos).length < 2;
  if ($("olaDias").hidden) return;
  const lucros = dias.map((d) => (grupos[d] ? arred(grupos[d].g - grupos[d].d) : 0)), teto = Math.max(0, ...lucros), chao = Math.min(0, ...lucros), faixa = teto - chao || 1;
  $("olaDiasTotal").textContent = moeda(arred(lucros.reduce((s, x) => s + x, 0)));
  $("olaDiasBarras").replaceChildren(...dias.map((d, i) => {
    const b = el("button", "ola-dia" + (lucros[i] < 0 ? " negativo" : "") + (d === hoje ? " ola-hoje" : "")), trilho = el("span", "ola-trilho"), cheio = el("span", "ola-cheio");
    b.type = "button"; b.disabled = !grupos[d];
    cheio.style.height = Math.max(grupos[d] ? 4 : 0, (Math.abs(lucros[i]) / faixa) * 100) + "%";
    cheio.style.bottom = ((lucros[i] < 0 ? lucros[i] - chao : -chao) / faixa) * 100 + "%";
    trilho.append(cheio);
    const curto = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][dataDoTexto(d).getDay()];
    b.append(trilho, el("small", "", curto));
    b.setAttribute("aria-label", curto + ", " + nomeDoDia(d) + ": " + (grupos[d] ? (lucros[i] < 0 ? "prejuízo de " : "lucro de ") + moeda(Math.abs(lucros[i])) + ". Ver os registros" : "sem registros"));
    b.addEventListener("click", () => verDiaNoHistorico(d));
    return b;
  }));
}
function verDiaNoHistorico(dia) {
  $("buscaHistorico").value = formatarData(dia);
  mudarFiltroHistorico({ texto: formatarData(dia), tipo: "", mes: "", categoria: "" });
  location.hash = "#/financeiro";
  setTimeout(() => $("filtrosHistorico").scrollIntoView({ block: "start" }), 80);
}

function aplicarOcultar(oculto) {
  document.documentElement.classList.toggle("valores-ocultos", oculto);
  $("btnOcultar").setAttribute("aria-pressed", String(oculto));
  $("btnOcultar").setAttribute("aria-label", oculto ? "Mostrar valores" : "Esconder valores");
}

function iniciarOla() {
  // atalho para Planos só no site com as vendas ligadas: o app Android não oferece compra
  $("topoPlanos").hidden = !(typeof MOVIX_CONFIG !== "undefined" && MOVIX_CONFIG.vendas === true && !appNativo());
  $("olaAbas").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b) { periodoOla = Number(b.dataset.periodo); renderizarOla(); } });
  $("btnOcultar").addEventListener("click", () => {
    const oculto = !document.documentElement.classList.contains("valores-ocultos");
    aplicarOcultar(oculto);
    try { localStorage.setItem(CHAVE_OCULTAR, oculto ? "1" : "0"); } catch (erro) { /* vale só até fechar */ }
  });
  let guardado = null; try { guardado = localStorage.getItem(CHAVE_OCULTAR); } catch (erro) { /* ignora */ }
  aplicarOcultar(guardado === "1");
  document.addEventListener("movix:auth", () => renderizarOla());   // entrou ou saiu da conta: atualiza o nome
}

/* --- Desempenho: comparações e médias --- */
const deslocar = (texto, dias) => { const [a, m, d] = texto.split("-").map(Number); const dt = new Date(a, m - 1, d + dias); return dataParaTexto(dt); };

function linhaComparacao(rotulo, atual, anterior) {
  const variacao = atual === anterior ? (atual ? ", igual" : "") : anterior !== 0 ? (atual >= anterior ? " ▲ " : " ▼ ") + Math.abs(Math.round(((atual - anterior) / Math.abs(anterior)) * 100)) + "%" : "";
  return linhaInfo(rotulo, moeda(atual) + " (antes " + moeda(anterior) + ")" + variacao, atual >= anterior ? "g" : "d");
}

// Soma do lucro (s) e quantidade de dias com registro (n) de cada dia da semana, de domingo a sábado
function mediaPorDiaDaSemana(dias = agruparMovimentacoes("dia")) {
  const porDia = Array.from({ length: 7 }, () => ({ s: 0, n: 0 }));
  Object.keys(dias).forEach((k) => { const x = porDia[dataDoTexto(k).getDay()]; x.s += dias[k].g - dias[k].d; x.n++; });
  return porDia;
}
function renderizarDesempenho() {
  const box = $("blocoDesempenho"), p = obterPeriodos(), hoje = dataParaTexto(new Date());
  box.innerHTML = "";
  const lucro = (i, f) => calcularTotais(i, f).lucro;
  // semana e mês ainda estão correndo: comparam com os mesmos dias do anterior, como no Início e nos Gráficos
  const parcial = (rotulo, qual, inicio) => { const c = mesmosDias(qual); return linhaComparacao(rotulo, c ? c.a.lucro : lucro(inicio, hoje), c ? c.b.lucro : 0); };
  box.append(
    linhaComparacao("Hoje x ontem", lucro(hoje, hoje), lucro(deslocar(hoje, -1), deslocar(hoje, -1))),
    parcial("Semana x mesmos dias da anterior", "semana", p[1].inicio),
    parcial("Mês x mesmos dias do anterior", "mes", p[2].inicio)
  );
  const dias = agruparMovimentacoes("dia"), chaves = Object.keys(dias);
  if (!chaves.length) return box.append(el("p", "dica", "Registre movimentações para ver médias e o melhor dia da semana."));
  const nomes = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"], porDia = mediaPorDiaDaSemana(dias), total = porDia.reduce((s, x) => s + x.s, 0);
  // dia trabalhado = entrou dinheiro, houve turno ou atendimento. Dia só com uma conta paga entra na soma, não na quantidade de dias
  const trabalhados = new Set([...chaves.filter((k) => dias[k].g > 0), ...extras.turnos.map((t) => t.data), ...extras.atendimentos.map((a) => a.data)]).size;
  let melhor = -1;
  porDia.forEach((x, i) => { if (x.n && (melhor < 0 || x.s / x.n > porDia[melhor].s / porDia[melhor].n)) melhor = i; });
  box.append(linhaInfo("Média de lucro por dia trabalhado", trabalhados ? moeda(total / trabalhados) : "sem dados"),
    linhaInfo("Melhor dia da semana (média)", nomes[melhor] + " • " + moeda(porDia[melhor].s / porDia[melhor].n), "l g"));
}

/* --- Central de alertas --- */
const DESTINO_DO_ALERTA = Object.freeze({ "📅": ["#/agenda"], "📄": ["#/financeiro", "cardContas"], "🔧": ["#/garagem/manutencao"], "⏱️": ["#/jornada"], "🎯": ["#/financeiro", "blocoMetas"], "💰": ["#/recebimentos"], "💾": ["#/backup"], "📝": ["#/ferramentas"] });
const ALERTAS_A_VISTA = 4;
let todosAlertas = false;
function renderizarAlertas() {
  const ul = $("listaAlertas"), itens = [], p = obterPeriodos();
  ul.innerHTML = "";
  if (typeof alertasDaAgenda === "function") itens.push(...alertasDaAgenda());
  if (typeof alertasDosOrcamentos === "function") itens.push(...alertasDosOrcamentos());
  if (typeof alertasDasContas === "function") itens.push(...alertasDasContas());
  if (moduloAtivo("garagem")) calcularLembretes().filter((l) => l.estado !== "ok").forEach((l) => itens.push([l.estado, "🔧 " + nomeManutencao(l.m) + " • " + nomeDoVeiculo(l.m.veiculoId), l.texto]));
  itens.push(...alertasDeCuidado());
  if (turnoAtual) {
    // Tempo EFETIVO (sem pausas): só passa de 12 h quem realmente trabalhou mais que isso. Turno aberto há mais de 24 h
    // (mesmo com pausas) provavelmente foi esquecido; 24 h também é o teto usado ao registrar o turno.
    const agora = Date.now(), aberto = (agora - turnoAtual.inicio) / 3600000, h = (agora - turnoAtual.inicio - msPausado(agora)) / 3600000;
    const longo = h > 12, esquecido = aberto > 24;
    itens.push([longo || esquecido ? "vencido" : "ok", "⏱️ Turno " + (emPausa() ? "pausado" : "em andamento"),
      !moduloAtivo("jornada") ? "A Jornada está desligada neste perfil. Ligue em Conta para encerrar o turno."
        : longo ? "Trabalhado há " + Math.floor(h) + " h (sem pausas). Encerre se já terminou."
        : esquecido ? "Aberto há " + Math.floor(aberto) + " h (com pausas). Encerre se já terminou." : "Iniciado às " + horaLocal(turnoAtual.inicio)]);
  }
  const semana = calcularTotais(p[1].inicio, p[1].fim), mes = calcularTotais(p[2].inicio, p[2].fim);
  if (metaSemanal > 0) itens.push([semana.lucro >= metaSemanal ? "ok" : "neutro", "🎯 Meta semanal", Math.max(0, Math.floor((semana.lucro / metaSemanal) * 100)) + "% • lucro " + moeda(semana.lucro) + " de " + moeda(metaSemanal), "", semana.lucro / metaSemanal]);
  if (metaMensal > 0) itens.push([mes.lucro >= metaMensal ? "ok" : "neutro", "🎯 Meta mensal", Math.max(0, Math.floor((mes.lucro / metaMensal) * 100)) + "% • lucro " + moeda(mes.lucro) + " de " + moeda(metaMensal), "", mes.lucro / metaMensal]);
  $("sec-alertas").hidden = !itens.length;   // os totais da semana e do mês estão nos botões do topo do Início
  itens.sort((a, b) => (b[0] === "vencido") - (a[0] === "vencido"));   // o que já venceu vem primeiro; o resto fica na ordem de sempre
  const sobra = itens.length - ALERTAS_A_VISTA, mais = $("btnTodosAlertas");
  ul.classList.toggle("so-primeiros", sobra > 1 && !todosAlertas);
  mais.hidden = sobra <= 1;
  mais.textContent = todosAlertas ? "Mostrar menos" : "Ver mais " + sobra + " avisos";
  mais.setAttribute("aria-expanded", String(todosAlertas));
  itens.forEach(([estado, titulo, detalhe, dia, parte]) => {
    const li = criarItem(estado, titulo, detalhe, ""), destino = titulo.startsWith("⏱️") && !moduloAtivo("jornada") ? ["", ["#/conta", "formPerfil"]] : Object.entries(DESTINO_DO_ALERTA).find(([e]) => titulo.startsWith(e));
    if (destino) {                                   // tocar no aviso leva à tela dele
      const a = el("a", "alerta-link", titulo);
      a.href = destino[1][0]; if (destino[1][1]) a.dataset.irPara = destino[1][1];
      if (dia) a.dataset.dia = dia;                  // agenda.js abre já neste dia
      li.querySelector("strong").replaceChildren(a); li.classList.add("com-link");
    }
    if (parte !== undefined) {                       // metas: o quanto já andou, à vista
      const barra = el("div", "barra alerta-barra"), cheio = el("div", "barra-preenchimento");
      cheio.style.width = Math.max(0, Math.min(100, parte * 100)) + "%";
      barra.setAttribute("aria-hidden", "true"); barra.append(cheio); li.querySelector(".info").append(barra);
    }
    ul.append(li);
  });
}

// Dinheiro parado e registros que só existem neste aparelho
const DIAS_PARA_COBRAR = 15, DIAS_SEM_BACKUP = 30, REGISTROS_PARA_BACKUP = 20;
function alertasDeCuidado(hoje = dataParaTexto(new Date())) {
  const itens = [], limite = deslocar(hoje, -DIAS_PARA_COBRAR), parados = moduloAtivo("servicos") ? atendimentosAReceber().filter((a) => a.data < limite) : [];
  if (parados.length) itens.push(["neutro", "💰 " + (parados.length === 1 ? "1 atendimento" : parados.length + " atendimentos") + " sem receber", "Há mais de " + DIAS_PARA_COBRAR + " dias • " + moeda(arred(parados.reduce((s, a) => s + a.valor, 0))) + " • abra para cobrar"]);
  const naNuvem = typeof estadoSync !== "undefined" && Boolean(estadoSync && estadoSync.ativo);
  if (!naNuvem && movimentacoes.length >= REGISTROS_PARA_BACKUP) {
    let ultimo = null; try { ultimo = localStorage.getItem(CHAVE_ULTIMO_BACKUP); } catch (erro) { /* ignora */ }
    if (!ultimo || ultimo < deslocar(hoje, -DIAS_SEM_BACKUP)) itens.push(["neutro", "💾 Guarde uma cópia dos seus registros", (ultimo ? "O último arquivo é de " + formatarData(ultimo) : "Eles estão só neste aparelho") + " • gere um backup"]);
  }
  return itens;
}

function iniciarNovos() {
  $("btnTodosAlertas").addEventListener("click", () => { todosAlertas = !todosAlertas; renderizarAlertas(); });
  $("formVeiculo").addEventListener("submit", aoSalvarVeiculo);
  iniciarListasVeiculo();
  $("veiculoAtivo").addEventListener("change", (ev) => { definirVeiculoAtivo(ev.target.value); atualizarExtras(); });
  $("formHodometro").addEventListener("submit", aoAtualizarHodometro);
  $("btnExcluirVeiculo").addEventListener("click", aoExcluirVeiculo);
  $("btnEditarVeiculo").addEventListener("click", () => editarRegistro("veiculos", veiculoAtivo));
  $("btnTurnoPrincipal").addEventListener("click", aoClicarTurnoPrincipal);
  $("btnTurnoPausa").addEventListener("click", aoClicarPausa);
  CATEGORIAS.ganho.forEach((nome) => { const o = el("option", "", nome); o.value = nome; $("categoriaResumo").append(o); });
  $("btnResumoTurno").addEventListener("click", abrirResumoTurno);
  $("btnResumoLancar").addEventListener("click", () => registrarTurnoEncerrado(true));
  $("btnResumoSemLancar").addEventListener("click", () => registrarTurnoEncerrado(false));
  $("btnResumoGanhosDia").addEventListener("click", aoUsarGanhosNoResumo);
  $("btnResumoFormulario").addEventListener("click", aoPreencherFormularioDoResumo);
  vigiarVoltar();
  $("btnResumoDepois").addEventListener("click", () => { $("dlgTurno").close(); atualizarExtras(); });
  $("btnSalvarMetaMensal").addEventListener("click", aoSalvarMetaMensal);
  if (metaMensal > 0) $("campoMetaMensal").value = metaMensal;
  $("btnSalvarRemuneracao").addEventListener("click", aoSalvarRemuneracao);
  $("entregasResumo").addEventListener("input", () => aoDigitarQuantidade("fonteResumo"));
  $("entregasTurno").addEventListener("input", () => aoDigitarQuantidade("fonteTurno"));
  ["ganhosResumo", "ganhosTurno", "entregasResumo", "entregasTurno"].forEach((id) => $(id).addEventListener("input", () => { delete $(id).dataset.auto; }));   // digitou: é do usuário
  if (remuneracao.fixo > 0) $("ganhoFixoTurno").value = remuneracao.fixo;
  if (remuneracao.porEntrega > 0) $("valorEntregaTurno").value = remuneracao.porEntrega;
  setInterval(() => { renderizarTurnoAtual(); acompanharViradaDoDia(); }, 1000);
  document.addEventListener("visibilitychange", acompanharViradaDoDia);
}

/* --- Atualização e eventos das novas funções --- */
/* --- Recebimentos profissionais (MOVIX 2.0, etapa 3b) ---
   Separa o que foi PRODUZIDO (ganho lançado no Financeiro por um turno ou por um atendimento) do que já foi RECEBIDO.
   - Fonte de recebimento: { id, nome, dataInicio, ativa, padrao? }: quem paga o profissional (iFood, Uber, uma empresa,
     uma cooperativa). NÃO é categoria. dataInicio é global: só ganhos e pagamentos a partir dela entram no saldo.
     A fonte padrão vem escolhida no turno; o turno pode trocar (substituição por turno).
   - turnoFontes: { id = id do turno, fonteId }: a associação oficial turno ↔ fonte (espelha turno_fontes da 012).
     Fica fora do turno para não se perder quando o turno volta da nuvem (o servidor ainda não tem a tabela).
   - pagamentosFonte: { id, fonteId, valor, data, observacao? }: dinheiro que a fonte repassou. NÃO é receita nova e
     nunca cria movimentação: a receita já entrou quando o ganho do turno foi lançado.
   - Atendimento a receber: recebido === false. O ganho já está no Financeiro (produzido); "Marcar como recebido" só
     muda a situação. Atendimento antigo (sem o campo) conta como recebido.
   A receber de uma fonte = produzido (ganhos lançados dos turnos ligados a ela, desde dataInicio) − recebido
   (pagamentos dela desde dataInicio). O total soma só os saldos POSITIVOS das fontes ATIVAS.
   Nada aqui altera ganhos, despesas, lucro ou despesas pessoais. */
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/* --- Atividade da Jornada: entregas x corridas (05/12/2026) ---
   A atividade decide campos, rótulos, calculadora e categoria do ganho. Ela NÃO fica no turno (o turno volta da nuvem
   sem campos extras): vem da fonte ligada ao turno; sem fonte (ou com fonte antiga sem atividade), fica guardada na
   própria ligação turnoFontes { id, atividade }. Turnos antigos sem nada disso usam a atividade padrão da profissão.
   - Fonte: { id, nome, dataInicio, ativa, padrao?, atividade?, tipo?, codigo?, tarifa? }
     atividade "entrega" | "corrida"; tipo "plataforma" (iFood, 99...: ganho REAL) | "propria" (personalizada);
     codigo = id da predefinida; tarifa = { fixo, valores: [R$ por entrega, ...] } só em fonte PRÓPRIA de ENTREGA.
     Fonte antiga (sem atividade) continua valendo nas duas atividades e pode ser classificada na lista.
   - Uma fonte padrão por atividade; nome único dentro da atividade.
   - Tarifa global antiga (remuneracao): mantida, vale SÓ em turno de entrega sem fonte. */
const ATIVIDADES = Object.freeze({
  entrega: { nome: "Entregas", um: "entrega", varios: "entregas", campo: "Entregas realizadas", categoria: "Entrega particular" },
  corrida: { nome: "Corridas", um: "corrida", varios: "corridas", campo: "Corridas realizadas", categoria: "Corrida particular" }
});
const FONTES_PREDEFINIDAS = Object.freeze([
  { codigo: "ifood", nome: "iFood", atividade: "entrega", categoria: "iFood" },
  { codigo: "ze_delivery", nome: "Zé Delivery", atividade: "entrega", categoria: "Zé Delivery" },
  { codigo: "99food", nome: "99Food", atividade: "entrega", categoria: "99Food" },
  { codigo: "uber_eats", nome: "Uber Eats", atividade: "entrega", categoria: "Uber Eats" },
  { codigo: "99", nome: "99", atividade: "corrida", categoria: "99" },
  { codigo: "uber", nome: "Uber", atividade: "corrida", categoria: "Uber" },
  { codigo: "taxi", nome: "Táxi", atividade: "corrida", categoria: "Táxi" }
]);
const atividadeValida = (a) => a === "entrega" || a === "corrida";
const TIPOS_FONTE = ["plataforma", "propria"];
const CHAVE_ATIVIDADE = "motograna:atividadeJornada";   // escolha do aparelho (como o veículo ativo)
const PROFISSOES_CORRIDA = ["motorista_app", "motorista_particular", "taxista", "mototaxista"];   // padrão "corridas" (como antes da escolha)
const PROFISSOES_ESCOLHEM_ATIVIDADE = ["motorista_particular", "outro"];
const mesmoNome = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
function tarifaValida(t) {
  return Boolean(t) && typeof t === "object" && typeof t.fixo === "number" && isFinite(t.fixo) && t.fixo >= 0 && t.fixo <= 100000
    && Array.isArray(t.valores) && t.valores.length >= 1 && t.valores.length <= 10
    && t.valores.every((v) => typeof v === "number" && isFinite(v) && v > 0 && v <= 10000);
}
// grupo da fonte para "uma padrão" e "nome único": a atividade (fonte antiga = grupo próprio)
const grupoDaFonte = (f) => (atividadeValida(f.atividade) ? f.atividade : "");
const predefinidaDe = (f) => (f ? FONTES_PREDEFINIDAS.find((p) => p.codigo === f.codigo) || null : null);
const fonteComCalculadora = (f) => Boolean(f && f.ativa !== false && f.tipo === "propria" && f.atividade === "entrega" && tarifaValida(f.tarifa));

const fontesAtivas = () => extras.fontes.filter((f) => f.ativa !== false).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
const fontesDaAtividade = (a) => fontesAtivas().filter((f) => !atividadeValida(a) || !atividadeValida(f.atividade) || f.atividade === a);
const fontePorId = (id) => (id ? extras.fontes.find((f) => f.id === id) || null : null);
// sem atividade: qualquer padrão (como antes); com atividade: a padrão dela, senão uma padrão antiga (sem atividade)
const fontePadrao = (a) => {
  const vivas = extras.fontes.filter((f) => f.padrao === true && f.ativa !== false);
  if (!atividadeValida(a)) return vivas[0] || null;
  return vivas.find((f) => f.atividade === a) || vivas.find((f) => !atividadeValida(f.atividade)) || null;
};
const fonteDoTurno = (turnoId) => { const v = extras.turnoFontes.find((x) => x.id === turnoId); return v ? fontePorId(v.fonteId) : null; };

const atividadePadraoDoPerfil = () => (perfilProfissional && PROFISSOES_CORRIDA.includes(perfilProfissional.profissao) ? "corrida" : "entrega");
const profissaoEscolheAtividade = () => !perfilProfissional || PROFISSOES_ESCOLHEM_ATIVIDADE.includes(perfilProfissional.profissao);
// a escolha aparece para quem a profissão não define, ou para quem já tem fontes das duas atividades
const mostrarEscolhaAtividade = () => profissaoEscolheAtividade()
  || (fontesAtivas().some((f) => f.atividade === "entrega") && fontesAtivas().some((f) => f.atividade === "corrida"));
function atividadeJornada() {
  if (turnoAtual && atividadeValida(turnoAtual.atividade)) return turnoAtual.atividade;   // o turno em andamento manda
  if (mostrarEscolhaAtividade()) {
    let salva = null;
    try { salva = localStorage.getItem(CHAVE_ATIVIDADE); } catch (erro) { /* ignora */ }
    if (atividadeValida(salva)) return salva;
  }
  return atividadePadraoDoPerfil();
}
function escolherAtividadeJornada(a) {
  if (!atividadeValida(a) || turnoAtual) return;   // durante o turno a atividade não muda
  gravarPreferencia(CHAVE_ATIVIDADE, a);
  marcarSemFonte("fonteTurno", false);
  fonteAoVivoEscolhida = undefined;                 // a lista de fontes muda: volta para a padrão da atividade
  atualizarExtras();
}
// atividade de um turno registrado: da fonte; senão a guardada na ligação; senão a padrão da profissão
function atividadeDoTurno(turnoId) {
  const v = extras.turnoFontes.find((x) => x.id === turnoId), f = v ? fontePorId(v.fonteId) : null;
  if (f && atividadeValida(f.atividade)) return f.atividade;
  if (v && atividadeValida(v.atividade)) return v.atividade;
  return atividadePadraoDoPerfil();
}
// o turno guarda a quantidade no mesmo campo "entregas"; o rótulo segue a atividade
const rotuloQuantidade = (n, a = atividadeJornada()) => { const x = ATIVIDADES[atividadeValida(a) ? a : "entrega"]; return n === 1 ? x.um : x.varios; };
const contaCorridas = () => atividadeJornada() === "corrida";

// Categoria sugerida para o ganho do turno (o usuário pode trocar no resumo): plataforma = a dela;
// fonte própria ou turno sem fonte = "Entrega particular" / "Corrida particular" conforme a atividade.
function categoriaSugerida(fonte, atividade) {
  if (fonte && fonte.tipo !== "propria") {
    const pre = predefinidaDe(fonte) || FONTES_PREDEFINIDAS.find((p) => mesmoNome(p.nome, fonte.nome) && (!atividadeValida(fonte.atividade) || p.atividade === fonte.atividade));
    if (pre) return pre.categoria;
  }
  const a = fonte && atividadeValida(fonte.atividade) ? fonte.atividade : atividade;
  return atividadeValida(a) ? ATIVIDADES[a].categoria : CATEGORIA_GANHO_TURNO;
}
const categoriaDoTurno = (turnoId) => categoriaSugerida(fonteDoTurno(turnoId), atividadeDoTurno(turnoId));

// Liga (ou solta, com fonteId vazio) o turno a uma fonte. Idempotente: nunca cria duas ligações para o mesmo turno.
// atividade: guardada só quando não sai da fonte (sem fonte, ou fonte antiga sem atividade); omitida = mantém a que havia.
function definirFonteDoTurno(turnoId, fonteId, atividade) {
  if (typeof turnoId !== "string" || !turnoId) return "invalido";
  const fonte = fontePorId(fonteId), atual = extras.turnoFontes.find((x) => x.id === turnoId);
  const pedida = atividade !== undefined ? atividade : atual ? atual.atividade : undefined;
  const guardar = atividadeValida(pedida) && !(fonte && atividadeValida(fonte.atividade)) ? pedida : undefined;
  if (!fonte && !guardar) {
    if (!atual) return "sem_fonte";
    extras.turnoFontes = extras.turnoFontes.filter((x) => x.id !== turnoId);
    salvarExtras("turnoFontes");
    return "removido";
  }
  const novo = { id: turnoId, ...(fonte ? { fonteId: fonte.id } : {}), ...(guardar ? { atividade: guardar } : {}) };
  if (atual) {
    if (atual.fonteId === novo.fonteId && atual.atividade === novo.atividade) return "existente";
    delete atual.fonteId; delete atual.atividade;
    Object.assign(atual, novo);
    salvarExtras("turnoFontes");
    return "atualizado";
  }
  extras.turnoFontes.push(novo);
  salvarExtras("turnoFontes");
  return "criado";
}
// Turno excluído: a ligação inteira sai (fonte e atividade)
function soltarTurnoDaFonte(turnoId) {
  if (!extras.turnoFontes.some((x) => x.id === turnoId)) return;
  extras.turnoFontes = extras.turnoFontes.filter((x) => x.id !== turnoId);
  salvarExtras("turnoFontes");
}

/* --- Jornada por atividade: selects de fonte, dica dos ganhos e calculadora da fonte própria --- */
let atividadeFormTurno;   // formulário manual preenchido por um turno encerrado: a atividade dele
function atividadeDoSelect(id) {
  if (id === "fonteResumo" && turnoEncerrado && atividadeValida(turnoEncerrado.atividade)) return turnoEncerrado.atividade;
  if (id === "fonteTurno" && atividadeValida(atividadeFormTurno)) return atividadeFormTurno;
  return atividadeJornada();
}
const CALCULADORAS = {
  fonteTurno: { box: "calcTurno", ganhos: "ganhosTurno", qtd: "entregasTurno", dica: "dicaGanhosTurno", rotulo: "labelEntregasTurno" },
  fonteResumo: { box: "calcResumo", ganhos: "ganhosResumo", qtd: "entregasResumo", dica: "dicaGanhosResumo", rotulo: "labelEntregasResumo" }
};
function textoDicaGanhos(fonte, atividade, idFonte) {
  if (atividade === "corrida") return "Informe a quantidade de " + (fonte && fonte.codigo === "taxi" ? "viagens" : "corridas") + " e o valor real recebido no turno.";
  if (fonte && fonte.tipo !== "propria" && (fonte.tipo === "plataforma" || predefinidaDe(fonte)))
    return "Plataforma: digite o ganho real do turno (o que o app mostra). Não há tarifa fixa.";
  if (fonteComCalculadora(fonte)) return "Use a calculadora abaixo ou digite o total. O total continua editável.";
  if (!fonte && tarifaGlobalVale(idFonte)) return "Sem fonte: o ganho usa a tarifa global antiga. Cadastre uma fonte própria de entrega em Recebimentos para ter a tarifa por fonte.";
  return "Digite o total recebido no turno.";
}
// ganhos/quantidade preenchidos pelo app (calculadora ou tarifa global) saem quando a fonte muda
function marcarPreenchidoPeloApp(c, sim) {
  [c.ganhos, c.qtd].forEach((id) => { if ($(id)) { if (sim) $(id).dataset.auto = "1"; else delete $(id).dataset.auto; } });
}
function limparPreenchidoPeloApp(c) { [c.ganhos, c.qtd].forEach((id) => { if ($(id) && $(id).dataset.auto) { $(id).value = ""; delete $(id).dataset.auto; } }); }
function linhaCalculadora(valor) {
  const linha = el("div", "calc-linha"), q = el("input", "calc-qtd"), x = el("span", "calc-x", "×"), v = el("input", "calc-valor");
  campoNumero(q); q.inputMode = "numeric"; q.placeholder = "Qtd."; q.setAttribute("aria-label", "Quantidade de entregas");
  campoNumero(v); v.inputMode = "decimal"; v.placeholder = "R$ por entrega"; v.setAttribute("aria-label", "Valor por entrega");
  if (typeof valor === "number") v.value = valor;
  linha.append(q, x, v);
  return linha;
}
function renderizarCalculadora(idFonte) {
  const c = CALCULADORAS[idFonte];
  if (!c || !$(idFonte)) return;
  const atividade = atividadeDoSelect(idFonte), fonte = fontePorId($(idFonte).value), box = $(c.box);
  if ($(c.rotulo)) $(c.rotulo).textContent = ATIVIDADES[atividade].campo;
  if ($(c.dica)) $(c.dica).textContent = textoDicaGanhos(fonte, atividade, idFonte);
  if (!box) return;
  const usar = fonteComCalculadora(fonte) && atividade === "entrega";
  box.hidden = !usar;
  if (!usar) { box.innerHTML = ""; delete box.dataset.fonte; delete box.dataset.erro; return; }
  const tarifa = JSON.stringify(fonte.tarifa);
  if (box.dataset.fonte === fonte.id) {
    if (box.dataset.tarifa === tarifa) return;           // a mesma fonte: mantém o que já foi digitado
    limparPreenchidoPeloApp(c);                          // a tarifa mudou (Editar): a conta antiga não vale mais
  }
  box.dataset.fonte = fonte.id; box.dataset.tarifa = tarifa; delete box.dataset.erro;
  box.innerHTML = "";
  box.append(el("p", "calc-titulo", "Calculadora de " + fonte.nome));
  if (fonte.tarifa.fixo > 0) box.append(el("p", "dica", "Fixo do turno: " + formatarMoeda(fonte.tarifa.fixo)));
  const linhas = el("div", "calc-linhas");
  fonte.tarifa.valores.forEach((v) => linhas.append(linhaCalculadora(v)));
  const mais = el("button", "btn-secundario calc-mais", "+ Outra tarifa");
  mais.type = "button";
  mais.addEventListener("click", () => { if (linhas.children.length < 10) linhas.append(linhaCalculadora()); });
  box.append(linhas, mais, el("p", "calc-total", ""));
}
// total = fixo + Σ quantidade × valor; preenche ganhos e quantidade (os dois continuam editáveis)
function calcularPelaCalculadora(idFonte) {
  const c = CALCULADORAS[idFonte], box = c && $(c.box), fonte = fontePorId($(idFonte).value);
  if (!box || !fonteComCalculadora(fonte)) return null;
  let qtd = 0, total = fonte.tarifa.fixo, ok = true, algum = false;
  box.querySelectorAll(".calc-linha").forEach((l) => {
    const qt = l.querySelector(".calc-qtd").value.trim(), vt = l.querySelector(".calc-valor").value.trim();
    if (qt === "") return;
    const q = Number(qt), v = vt === "" ? NaN : Number(vt);
    if (!Number.isInteger(q) || q < 0 || !isFinite(v) || v < 0) { ok = false; return; }
    algum = true; qtd += q; total += q * v;
  });
  const saida = box.querySelector(".calc-total");
  if (ok) delete box.dataset.erro; else box.dataset.erro = "1";
  if (!ok || !algum) limparPreenchidoPeloApp(c);         // o total da conta anterior não pode ficar no campo
  if (!ok) { if (saida) saida.textContent = "Confira: quantidade inteira e valor por entrega."; return null; }
  if (!algum) { if (saida) saida.textContent = ""; return null; }
  total = arred(total);
  if (saida) saida.textContent = "Total: " + formatarMoeda(total) + " (" + qtd + " " + rotuloQuantidade(qtd, "entrega") + ")";
  $(c.ganhos).value = total;
  $(c.qtd).value = qtd;
  marcarPreenchidoPeloApp(c, true);
  return { total, qtd };
}
// troca de fonte no formulário/resumo: limpa o que o app preencheu, refaz calculadora, dica, categoria e tarifa global
function aoTrocarFonteDoTurno(idFonte) {
  const c = CALCULADORAS[idFonte];
  if (!c) return;
  limparPreenchidoPeloApp(c);
  renderizarCalculadora(idFonte);
  if (idFonte === "fonteResumo") sugerirCategoriaNoResumo();
  if (aplicarRemuneracao(c.ganhos, c.qtd, idFonte)) marcarPreenchidoPeloApp(c, true);
}
// categoria fora das opções do perfil: cai para a da atividade e, por fim, para a de sempre
function sugerirCategoriaNoResumo() {
  const sel = $("categoriaResumo");
  if (!sel) return;
  const a = atividadeDoSelect("fonteResumo");
  for (const c of [categoriaSugerida(fontePorId($("fonteResumo").value), a), ATIVIDADES[a].categoria, CATEGORIA_GANHO_TURNO]) {
    if ([...sel.options].some((o) => o.value === c)) { sel.value = c; return; }
  }
}
function aoDigitarQuantidade(idFonte) {
  const c = CALCULADORAS[idFonte];
  if (fonteComCalculadora(fontePorId($(idFonte).value))) return;   // a calculadora manda na quantidade
  if (aplicarRemuneracao(c.ganhos, c.qtd, idFonte)) $(c.ganhos).dataset.auto = "1";
}

const ganhosDeOrigem = (tipo) => movimentacoes.filter((m) => m.tipo === "ganho" && m.origem && m.origem.tipo === tipo);
function saldoDaFonte(fonte) {
  const turnosDaFonte = new Set(extras.turnoFontes.filter((x) => x.fonteId === fonte.id).map((x) => x.id));
  const produzido = arred(ganhosDeOrigem("turno").filter((m) => turnosDaFonte.has(m.origem.id) && m.data >= fonte.dataInicio).reduce((s, m) => s + m.valor, 0));
  const recebido = arred(extras.pagamentosFonte.filter((p) => p.fonteId === fonte.id && p.data >= fonte.dataInicio).reduce((s, p) => s + p.valor, 0));
  return { produzido, recebido, saldo: arred(produzido - recebido) };
}
const totalAReceberDasFontes = () => arred(fontesAtivas().reduce((s, f) => s + Math.max(0, saldoDaFonte(f).saldo), 0));
const atendimentosAReceber = () => extras.atendimentos.filter((a) => a.recebido === false && a.valor > 0);

// Ganhos do Financeiro divididos em "a receber" (saldo das fontes ativas + atendimentos pendentes) e "recebido" (o resto).
// Só leitura: não muda ganhos, despesas nem lucro.
function situacaoDosGanhos(ganhos) {
  const aReceber = arred(totalAReceberDasFontes() + atendimentosAReceber().reduce((s, a) => s + a.valor, 0));
  const desativadas = arred(extras.fontes.filter((f) => f.ativa === false).reduce((s, f) => s + Math.max(0, saldoDaFonte(f).saldo), 0));
  return { aReceber, desativadas, recebido: arred(ganhos - aReceber - desativadas) };
}

// Resumo de um período. Produzido = ganhos LANÇADOS no Financeiro pelos turnos e pelos atendimentos (a mesma
// movimentação que entra no lucro, contada uma vez). Recebido = pagamentos das fontes no período.
function resumoRecebimentos(inicio, fim) {
  const dentro = (d) => d >= inicio && d <= fim, soma = (l) => arred(l.reduce((s, m) => s + m.valor, 0));
  const doTurno = ganhosDeOrigem("turno").filter((m) => dentro(m.data)), doServico = ganhosDeOrigem("servico").filter((m) => dentro(m.data));
  const idsTurnos = new Set(doTurno.map((m) => m.origem.id)), idsAtend = new Set(doServico.map((m) => m.origem.id));
  const turnos = extras.turnos.filter((t) => idsTurnos.has(t.id));
  const pendentes = extras.atendimentos.filter((a) => idsAtend.has(a.id) && a.recebido === false);
  return {
    produzidoTurnos: soma(doTurno), turnos: turnos.length,
    entregas: turnos.filter((t) => atividadeDoTurno(t.id) === "entrega").reduce((s, t) => s + t.entregas, 0),   // a quantidade segue a atividade do turno
    corridas: turnos.filter((t) => atividadeDoTurno(t.id) === "corrida").reduce((s, t) => s + t.entregas, 0),
    produzidoAtendimentos: soma(doServico), atendimentos: idsAtend.size,
    atendimentosAReceber: arred(pendentes.reduce((s, a) => s + a.valor, 0)),
    recebidoFontes: soma(extras.pagamentosFonte.filter((p) => dentro(p.data)))
  };
}

// Uma padrão por atividade: marcar uma tira a marca só das fontes do mesmo grupo
function marcarPadrao(fonte) {
  extras.fontes.forEach((f) => { if (f !== fonte && grupoDaFonte(f) === grupoDaFonte(fonte)) delete f.padrao; });
  fonte.padrao = true;
}
// Fonte já existente com o mesmo nome na mesma atividade (uma fonte antiga, sem atividade, também conta)
const fonteComNome = (nome, atividade) => extras.fontes.find((f) => mesmoNome(f.nome, nome) && (!atividadeValida(f.atividade) || f.atividade === atividade)) || null;
// Fonte antiga sem atividade, com o mesmo nome: é classificada em vez de criar outra (nunca duplica)
function classificarFonte(f, dados) {
  Object.assign(f, dados);
  if (!(f.tipo === "propria" && f.atividade === "entrega")) delete f.tarifa;
  if (f.padrao) marcarPadrao(f);
}

// Plataforma predefinida: um toque adiciona (ou reaproveita a que já existe)
async function adicionarFontePredefinida(codigo) {
  const pre = FONTES_PREDEFINIDAS.find((p) => p.codigo === codigo);
  if (!pre) return "invalido";
  const dataInicio = DATA_ISO.test($("fonteInicio").value) ? $("fonteInicio").value : dataParaTexto(new Date()), padrao = $("fontePadrao").checked;
  const jaTem = extras.fontes.find((f) => f.codigo === codigo) || fonteComNome(pre.nome, pre.atividade);
  if (jaTem && atividadeValida(jaTem.atividade) && (jaTem.codigo === codigo || jaTem.tipo !== "propria")) {
    if (!jaTem.codigo && jaTem.tipo !== "propria") {
      const erro = await gravarOuDesfazer(() => { classificarFonte(jaTem, { codigo, tipo: "plataforma" }); salvarExtras("fontes"); });
      if (erro) { aviso("mensagemFonte", erro, true); return "erro"; }
      atualizarExtras();
    }
    aviso("mensagemFonte", pre.nome + " já está nas suas fontes" + (jaTem.ativa === false ? " (desativada: ative-a na lista)." : "."), false);
    return "existente";
  }
  if (jaTem && atividadeValida(jaTem.atividade)) return aviso("mensagemFonte", "Você já tem uma fonte própria chamada " + jaTem.nome + " em " + ATIVIDADES[jaTem.atividade].nome.toLowerCase() + ".", true), "conflito";
  if (jaTem) {                                    // fonte antiga com o mesmo nome: vira a plataforma, sem duplicar
    const erro = await gravarOuDesfazer(() => { classificarFonte(jaTem, { atividade: pre.atividade, tipo: "plataforma", codigo, ...(padrao ? { padrao: true } : {}) }); salvarExtras("fontes"); });
    if (erro) { aviso("mensagemFonte", erro, true); return "erro"; }
    aviso("mensagemFonte", pre.nome + " já existia e agora está marcada como plataforma de " + ATIVIDADES[pre.atividade].nome.toLowerCase() + ".", false);
    atualizarExtras();
    return "classificada";
  }
  const nova = { id: gerarId(), nome: pre.nome, dataInicio, ativa: true, atividade: pre.atividade, tipo: "plataforma", codigo };
  const erro = await gravarOuDesfazer(() => { extras.fontes.push(nova); if (padrao) marcarPadrao(nova); salvarExtras("fontes"); });
  if (erro) { aviso("mensagemFonte", erro, true); return "erro"; }
  $("fontePadrao").checked = false;
  aviso("mensagemFonte", pre.nome + " adicionada" + (padrao ? " como padrão de " + ATIVIDADES[pre.atividade].nome.toLowerCase() : "") + ".", false);
  atualizarExtras();
  return "criada";
}

// valores da calculadora digitados no cadastro (campos .fonte-tarifa) e o fixo opcional
function lerTarifaDoFormulario() {
  const valores = [...document.querySelectorAll("#fonteTarifas .fonte-tarifa")].map((i) => i.value.trim()).filter((v) => v !== "").map(Number);
  const fixoTxt = $("fonteFixo") ? $("fonteFixo").value.trim() : "", fixo = fixoTxt === "" ? 0 : Number(fixoTxt);
  const tarifa = { fixo: isFinite(fixo) ? arred(fixo) : NaN, valores: valores.map((v) => (isFinite(v) ? arred(v) : NaN)) };
  return tarifaValida(tarifa) ? tarifa : null;
}

async function aoCriarFonte(ev) {
  ev.preventDefault();
  const nome = $("fonteNome").value.trim(), dataInicio = $("fonteInicio").value, padrao = $("fontePadrao").checked;
  const atividade = $("fonteAtividade") && atividadeValida($("fonteAtividade").value) ? $("fonteAtividade").value : "entrega";
  const querCalc = atividade === "entrega" && Boolean($("fonteCalc") && $("fonteCalc").checked);
  if (!nome) return aviso("mensagemFonte", "Dê um nome à fonte (ex.: Restaurante do bairro, Empresa X).", true);
  if (!DATA_ISO.test(dataInicio)) return aviso("mensagemFonte", "Informe a data de início da fonte.", true);
  const pre = FONTES_PREDEFINIDAS.find((p) => mesmoNome(p.nome, nome) && p.atividade === atividade);
  const tarifa = querCalc && !pre ? lerTarifaDoFormulario() : null;
  if (querCalc && !pre && !tarifa) return aviso("mensagemFonte", "Informe ao menos um valor por entrega (maior que zero) para a calculadora.", true);
  const igual = fonteComNome(nome, atividade);
  if (igual && atividadeValida(igual.atividade)) return aviso("mensagemFonte", "Essa fonte já existe em " + ATIVIDADES[atividade].nome.toLowerCase() + (igual.ativa === false ? " e está desativada: ative-a na lista." : ". Para mudar a tarifa ou a data, toque em Editar na lista."), true);
  const dados = pre ? { atividade, tipo: "plataforma", codigo: pre.codigo } : { atividade, tipo: "propria", ...(tarifa ? { tarifa } : {}) };
  if (igual) {                                     // fonte antiga com o mesmo nome: classifica, não duplica
    const erro = await gravarOuDesfazer(() => { classificarFonte(igual, { ...dados, ...(padrao ? { padrao: true } : {}) }); salvarExtras("fontes"); });
    if (erro) return aviso("mensagemFonte", erro, true);
    aviso("mensagemFonte", igual.nome + " já existia e agora está em " + ATIVIDADES[atividade].nome.toLowerCase() + ".", false);
    atualizarExtras();
    return;
  }
  const nova = { id: gerarId(), nome: pre ? pre.nome : nome.slice(0, 40), dataInicio, ativa: true, ...dados };
  const erro = await gravarOuDesfazer(() => { extras.fontes.push(nova); if (padrao) marcarPadrao(nova); salvarExtras("fontes"); });
  if (erro) return aviso("mensagemFonte", erro, true);
  $("fonteNome").value = ""; $("fontePadrao").checked = false;
  if ($("fonteCalc")) { $("fonteCalc").checked = false; mostrarCamposCalcFonte(); }
  if ($("fonteTarifas")) { $("fonteFixo").value = ""; [...$("fonteTarifas").children].forEach((i, n) => { if (n) i.remove(); else i.value = ""; }); }      // a tarifa era daquela fonte
  aviso("mensagemFonte", "Fonte criada!" + (padrao ? " Ela vem escolhida nos próximos turnos de " + ATIVIDADES[atividade].nome.toLowerCase() + "." : "")
    + (pre && querCalc ? " " + pre.nome + " é plataforma: registre o ganho real, sem tarifa fixa." : ""), false);
  atualizarExtras();
}
async function alternarFonte(id) {                 // desativar tira da escolha e do total a receber; o histórico fica
  const f = fontePorId(id);
  if (!f) return;
  const erro = await gravarOuDesfazer(() => { f.ativa = f.ativa === false; if (!f.ativa) delete f.padrao; salvarExtras("fontes"); });
  if (erro) return toast(erro, true);
  atualizarTela();
}
async function tornarFontePadrao(id) {
  const f = fontePorId(id);
  if (!f || f.ativa === false) return;
  const erro = await gravarOuDesfazer(() => { marcarPadrao(f); salvarExtras("fontes"); });
  if (erro) return toast(erro, true);
  atualizarExtras();
}
// Fonte antiga (sem atividade): a pessoa diz se é entrega de plataforma, entrega própria ou corrida
async function classificarFonteAntiga(id, escolha) {
  const f = fontePorId(id), mapa = { entrega_plataforma: ["entrega", "plataforma"], entrega_propria: ["entrega", "propria"], corrida_plataforma: ["corrida", "plataforma"], corrida_propria: ["corrida", "propria"] };
  if (!f || atividadeValida(f.atividade) || !mapa[escolha]) return;
  const [atividade, tipo] = mapa[escolha];
  if (extras.fontes.some((x) => x !== f && x.atividade === atividade && mesmoNome(x.nome, f.nome))) return toast("Já existe outra fonte com esse nome em " + ATIVIDADES[atividade].nome.toLowerCase() + ".", true);
  const pre = tipo === "plataforma" ? FONTES_PREDEFINIDAS.find((p) => p.atividade === atividade && mesmoNome(p.nome, f.nome)) : null;
  const erro = await gravarOuDesfazer(() => { classificarFonte(f, { atividade, tipo, ...(pre && !extras.fontes.some((x) => x.codigo === pre.codigo) ? { codigo: pre.codigo } : {}) }); salvarExtras("fontes"); });
  if (erro) return toast(erro, true);
  atualizarExtras();
}
async function excluirFonte(id) {                  // só sem turnos nem pagamentos ligados: senão, desative
  if (extras.turnoFontes.some((x) => x.fonteId === id) || extras.pagamentosFonte.some((p) => p.fonteId === id)) {
    toast("Esta fonte tem turnos ou pagamentos ligados. Desative-a para tirá-la da lista sem perder o histórico.", true);
    return;
  }
  const erro = await gravarOuDesfazer(() => { extras.fontes = extras.fontes.filter((f) => f.id !== id); salvarExtras("fontes"); });
  if (erro) return toast(erro, true);
  atualizarExtras();
  toast("Fonte excluída.");
}

async function aoRegistrarPagamentoFonte(ev) {
  ev.preventDefault();
  const fonte = fontePorId($("pagFonte").value), valor = valorCampo("pagValor"), data = $("pagData").value, observacao = $("pagObs").value.trim();
  if (!fonte || fonte.ativa === false) return aviso("mensagemPagamento", "Escolha a fonte que fez o pagamento.", true);
  if (!(isFinite(valor) && arred(valor) > 0)) return aviso("mensagemPagamento", "Informe um valor maior que zero.", true);
  if (!DATA_ISO.test(data)) return aviso("mensagemPagamento", "Informe a data do pagamento.", true);
  if (data < fonte.dataInicio) return aviso("mensagemPagamento", "A data é anterior ao início da fonte (" + formatarData(fonte.dataInicio) + "). Esse pagamento não entraria no saldo.", true);
  const v = arred(valor);
  if (extras.pagamentosFonte.some((p) => p.fonteId === fonte.id && p.data === data && p.valor === v)
      && !confirm("Já existe um pagamento de " + formatarMoeda(v) + " de " + fonte.nome + " em " + formatarData(data) + ". Registrar outro igual?")) return;
  const erro = await gravarOuDesfazer(() => {
    extras.pagamentosFonte.push({ id: gerarId(), fonteId: fonte.id, valor: v, data, ...(observacao ? { observacao: observacao.slice(0, 120) } : {}) });
    salvarExtras("pagamentosFonte");
  });
  if (erro) return aviso("mensagemPagamento", erro, true);
  $("pagValor").value = ""; $("pagObs").value = "";
  aviso("mensagemPagamento", "Pagamento registrado. Ele baixa o valor a receber e não é lançado como ganho novo.", false);
  atualizarTela();
}
async function excluirPagamentoFonte(id) {
  const erro = await gravarOuDesfazer(() => { extras.pagamentosFonte = extras.pagamentosFonte.filter((p) => p.id !== id); salvarExtras("pagamentosFonte"); });
  if (erro) return toast(erro, true);
  atualizarTela();
  toast("Pagamento excluído.");
}
async function marcarAtendimentoRecebido(id, forma = "") {     // só muda a situação: o ganho já está no Financeiro
  const a = extras.atendimentos.find((x) => x.id === id);
  if (!a || a.recebido !== false) return;
  const cartao = FORMAS_COM_TAXA.includes(forma), taxa = cartao ? ultimaTaxa(forma) : null;      // a mesma taxa da última vez; Editar muda
  const erro = await gravarOuDesfazer(() => { delete a.recebido; if (forma) a.pagamento = forma; if (taxa) a.taxa = taxa; salvarExtras("atendimentos"); });
  if (erro) return toast(erro, true);
  atualizarTela();
  toast("Atendimento marcado como recebido." + (taxa ? " Taxa de " + formatarNumero(taxa) + "% (" + formatarMoeda(valorDaTaxa(a)) + ") fora do lucro." : cartao ? " Para descontar a taxa do cartão, toque em Editar em Serviços." : ""));
}

// Quem tem dois ou mais atendimentos pendentes paga tudo de uma vez: um toque, uma forma de pagamento
function renderizarReceberTudo(pendentes) { manterDigitado($("receberTudo"), () => desenharReceberTudo(pendentes)); }
function desenharReceberTudo(pendentes) {
  const box = $("receberTudo"), grupos = new Map();
  pendentes.forEach((a) => { if (nomeDoCliente(a.clienteId)) grupos.set(a.clienteId, [...(grupos.get(a.clienteId) || []), a]); });
  const varios = [...grupos].filter(([, l]) => l.length > 1).sort((a, b) => nomeDoCliente(a[0]).localeCompare(nomeDoCliente(b[0]), "pt-BR"));
  box.hidden = !varios.length;
  if (!varios.length) return box.replaceChildren();
  const ul = el("ul", "historico");
  varios.forEach(([id, l]) => {
    const nome = clienteParaDistinguir(id), li = criarItem("ganho com-acoes", nome, l.length + " atendimentos pendentes", formatarMoeda(arred(l.reduce((s, a) => s + a.valor, 0))));
    let sel = null;
    if (typeof preencherFormas === "function") {
      sel = preencherFormas(el("select", "rec-forma"), "Como pagou? (opcional)");
      sel.dataset.rascunho = "tudo:" + id; sel.setAttribute("aria-label", "Como o cliente pagou tudo: " + nome);
      li.append(sel);
    }
    const b = el("button", "btn-lancar", "Receber tudo");
    b.type = "button";
    b.setAttribute("aria-label", "Receber tudo de " + nome);
    b.addEventListener("click", () => receberTudoDe(id, sel ? sel.value : ""));
    li.append(b);
    ul.append(li);
  });
  box.replaceChildren(el("h4", "subtitulo", "Receber de uma vez"), ul, el("h4", "subtitulo", "Um por um"));
}
async function receberTudoDe(clienteId, forma) {
  const lista = atendimentosAReceber().filter((a) => a.clienteId === clienteId), total = formatarMoeda(arred(lista.reduce((s, a) => s + a.valor, 0)));
  if (!lista.length || !confirm("Marcar " + lista.length + " atendimentos de " + clienteParaDistinguir(clienteId) + " como recebidos? Total: " + total + ".")) return;
  const taxa = FORMAS_COM_TAXA.includes(forma) ? ultimaTaxa(forma) : null;
  const erro = await gravarOuDesfazer(() => { lista.forEach((x) => { const a = extras.atendimentos.find((y) => y.id === x.id); delete a.recebido; if (forma) a.pagamento = forma; if (taxa) a.taxa = taxa; }); salvarExtras("atendimentos"); });
  if (erro) return toast(erro, true);
  atualizarTela();
  toast(lista.length + " atendimentos recebidos: " + total + "." + (taxa ? " A taxa de " + formatarNumero(taxa) + "% saiu do lucro." : ""));
}

// Opções de fonte num select de turno: "Sem fonte" + fontes ativas; sem escolha anterior válida, vem a padrão
function preencherSelectFontes(id, escolhido, atividade) {
  const sel = $(id);
  if (!sel) return;
  const atual = escolhido !== undefined ? escolhido : sel.value;
  const a = atividadeValida(atividade) ? atividade : CALCULADORAS[id] || id === "fonteAoVivo" ? atividadeDoSelect(id) : undefined;
  sel.innerHTML = "";
  const nenhuma = el("option", "", "Sem fonte"); nenhuma.value = ""; sel.append(nenhuma);
  fontesDaAtividade(a).forEach((f) => { const o = el("option", "", f.nome); o.value = f.id; sel.append(o); });   // só as da atividade (e as antigas)
  const padrao = escolhido === undefined && sel.dataset.semFonte ? null : fontePadrao(a);      // "Sem fonte" escolhido de propósito: não volta para a padrão
  sel.value = [...sel.options].some((o) => o.value === atual && atual !== "") ? atual : padrao ? padrao.id : "";
}
// Escolha guardada num turno: fonteId de uma fonte = ela (se ainda ativa); "" = "Sem fonte" de propósito; ausente = padrão
function escolherFonteNoSelect(id, fonteId) {
  preencherSelectFontes(id, typeof fonteId === "string" ? fonteId : "");
  if (fonteId === "" && $(id)) $(id).value = "";
  marcarSemFonte(id, fonteId === "");
}
function marcarSemFonte(id, sim) { if (!$(id)) return; if (sim) $(id).dataset.semFonte = "1"; else delete $(id).dataset.semFonte; }
// Fonte do turno ao vivo: antes de iniciar, o que a pessoa escolheu no select (undefined = ainda não mexeu: vale a
// padrão); com o turno em andamento, a gravada nele. Trocar durante o turno é a substituição por turno.
let fonteAoVivoEscolhida;
const fonteEscolhidaAoVivo = () => ($("fonteAoVivo") ? $("fonteAoVivo").value : "");
function preencherFonteAoVivo() {
  escolherFonteNoSelect("fonteAoVivo", turnoAtual ? turnoAtual.fonteId : fonteAoVivoEscolhida);
}
function aoTrocarFonteAoVivo() {
  fonteAoVivoEscolhida = fonteEscolhidaAoVivo();
  if (turnoAtual) { turnoAtual.fonteId = fonteAoVivoEscolhida; salvarTurnoAtual(); }
}
// Sem fonte ativa, os selects de turno mostram só "Sem fonte": o aviso leva ao cadastro em Recebimentos
function mostrarAvisoSemFonte() {
  document.querySelectorAll(".aviso-sem-fonte").forEach((p) => {
    const id = p.dataset.select, a = id ? atividadeDoSelect(id) : atividadeJornada();
    p.hidden = fontesDaAtividade(a).length > 0;   // sem fonte desta atividade: leva ao cadastro
  });
}
function irParaCadastroDeFontes() {
  if ($("dlgTurno") && $("dlgTurno").open) $("dlgTurno").close();   // o turno encerrado fica guardado ("Registrar turno encerrado")
  setTimeout(() => {
    const form = $("formFonte");
    if (!form) return;
    abrirRecolhido("fonteNome");
    $("fonteNome").scrollIntoView({ behavior: "smooth", block: "center" });
    $("fonteNome").focus({ preventScroll: true });
  }, 250);
}

const PERIODOS_RECEBIMENTO = { dia: 0, semana: 1, mes: 2 };
function renderizarRecebimentos() {
  const box = $("resumoRecebimentos");
  preencherSelectFontes("fonteTurno");
  renderizarCalculadora("fonteTurno");
  if ($("labelEntregasResumo")) $("labelEntregasResumo").textContent = ATIVIDADES[atividadeDoSelect("fonteResumo")].campo;
  preencherFonteAoVivo();
  renderizarAtividadeJornada();
  mostrarAvisoSemFonte();
  renderizarFontesPredefinidas();
  if (!box) return;
  const p = obterPeriodos()[PERIODOS_RECEBIMENTO[$("recPeriodo").value] ?? 2], r = resumoRecebimentos(p.inicio, p.fim);
  const jornada = moduloAtivo("jornada"), servicos = moduloAtivo("servicos");
  // sem Jornada não há turnos, e as fontes só existem para eles: os cartões saem da frente, a menos que já tenham dados
  const semFontes = !moduloAtivo("jornada") && servicos && !extras.fontes.length && !extras.pagamentosFonte.length;
  box.innerHTML = "";
  box.append(
    ...(jornada ? [linhaInfo("Produzido nos turnos", formatarMoeda(r.produzidoTurnos), "g"),
      linhaInfo("Turnos com ganho lançado", [r.turnos + "", r.entregas || !r.corridas ? r.entregas + " " + rotuloQuantidade(r.entregas, "entrega") : "",
        r.corridas ? r.corridas + " " + rotuloQuantidade(r.corridas, "corrida") : ""].filter(Boolean).join(" • "))] : []),
    ...(servicos ? [linhaInfo("Produzido em atendimentos", formatarMoeda(r.produzidoAtendimentos), "g"),
      linhaInfo("Atendimentos com valor", String(r.atendimentos)),
      linhaInfo("Desses, ainda a receber", formatarMoeda(r.atendimentosAReceber))] : []),
    ...(semFontes ? [] : [linhaInfo("Recebido das fontes", formatarMoeda(r.recebidoFontes), "l")])
  );
  if (!semFontes) box.append(el("p", "dica", "Produzido é o que já está no Financeiro como ganho. Pagamentos das fontes não entram de novo: só baixam o valor a receber."));

  const saldos = $("listaSaldosFontes");
  saldos.innerHTML = "";
  const ativas = fontesAtivas();
  if (!ativas.length) listaVazia(saldos, "Cadastre uma fonte para acompanhar o que ela ainda deve repassar.");
  ativas.forEach((f) => {
    const s = saldoDaFonte(f), antes = arred(ganhosDeOrigem("turno").filter((m) => m.data < f.dataInicio && extras.turnoFontes.some((x) => x.id === m.origem.id && x.fonteId === f.id)).reduce((t, m) => t + m.valor, 0));
    saldos.append(criarItem(s.saldo > 0 ? "ganho" : "rec-quitado", f.nome, "Produzido " + formatarMoeda(s.produzido) + " • recebido " + formatarMoeda(s.recebido) + " • desde " + formatarData(f.dataInicio)
      + (antes > 0 ? " • " + formatarMoeda(antes) + " de turnos anteriores não entram (para contar, edite a data na lista de fontes)" : ""),
      s.saldo > 0 ? formatarMoeda(s.saldo) : s.saldo < 0 ? "recebeu " + formatarMoeda(-s.saldo) + " a mais" : "em dia"));
  });
  $("totalAReceber").textContent = formatarMoeda(totalAReceberDasFontes());

  const selPag = $("pagFonte"), escolhida = selPag.value;
  selPag.innerHTML = "";
  ativas.forEach((f) => { const o = el("option", "", f.nome); o.value = f.id; selPag.append(o); });
  if (ativas.some((f) => f.id === escolhida)) selPag.value = escolhida;
  if (!$("pagData").value) $("pagData").value = dataParaTexto(new Date());
  if (!$("fonteInicio").value) $("fonteInicio").value = dataParaTexto(new Date());

  const pags = $("listaPagamentosFonte");
  pags.innerHTML = "";
  if (!extras.pagamentosFonte.length) listaVazia(pags, "Nenhum pagamento registrado ainda.");
  emPartes(pags, maisRecentes(extras.pagamentosFonte), (x) => {
    const f = fontePorId(x.fonteId);
    return criarItem("rec-pagamento com-acoes", f ? f.nome : "Fonte excluída", [formatarData(x.data), x.observacao || ""].filter(Boolean).join(" • "), formatarMoeda(x.valor),
      () => excluirPagamentoFonte(x.id), "Excluir este pagamento? O valor volta a contar como a receber.", () => editarRegistro("pagamentosFonte", x.id));
  });

  const ulF = $("listaFontes");
  ulF.innerHTML = "";
  if (!extras.fontes.length) listaVazia(ulF, "Nenhuma fonte cadastrada.");
  [...extras.fontes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).forEach((f) => {
    const inativa = f.ativa === false;
    const li = criarItem(inativa ? "serv-item rec-fonte com-acoes serv-inativo" : "serv-item rec-fonte com-acoes", f.nome + (f.padrao ? " (padrão)" : ""),
      [inativa ? "Desativada" : "Ativa", descricaoDaFonte(f), "desde " + formatarData(f.dataInicio)].filter(Boolean).join(" • "), "", () => excluirFonte(f.id), "Excluir esta fonte?", () => editarRegistro("fontes", f.id));
    const b = el("button", "btn-alternar", inativa ? "Ativar" : "Desativar");
    b.type = "button";
    b.addEventListener("click", () => alternarFonte(f.id));
    li.insertBefore(b, li.querySelector(".btn-excluir"));
    if (!inativa && !f.padrao) {
      const bp = el("button", "btn-alternar", "Tornar padrão");
      bp.type = "button";
      bp.addEventListener("click", () => tornarFontePadrao(f.id));
      li.insertBefore(bp, b);
    }
    if (!atividadeValida(f.atividade)) li.querySelector(".info").append(seletorClassificacao(f));   // fonte antiga: classificar
    ulF.append(li);
  });

  const ulA = $("listaAtendAReceber");
  const pendentes = maisRecentes(atendimentosAReceber());
  $("totalAtendAReceber").textContent = pendentes.length ? pendentes.length + (pendentes.length === 1 ? " atendimento" : " atendimentos") + " • " + formatarMoeda(arred(pendentes.reduce((s, a) => s + a.valor, 0))) : "";
  $("sec-recebimentos").classList.toggle("so-atendimentos", semFontes);
  $("dicaSemFontes").hidden = !semFontes;
  const esperando = (d) => { const n = Math.round((dataDoTexto(dataParaTexto(new Date())) - dataDoTexto(d)) / 86400000); return n > 0 ? "há " + n + (n === 1 ? " dia" : " dias") : "hoje"; };
  const nomes = new Map(opcoesDeCliente());
  renderizarReceberTudo(pendentes);
  manterDigitado(ulA, () => { ulA.innerHTML = ""; if (!pendentes.length) listaVazia(ulA, "Nenhum atendimento a receber."); pendentes.forEach((a) => {
    const li = criarItem("ganho com-acoes", a.nome, [formatarData(a.data), nomes.get(a.clienteId), esperando(a.data)].filter(Boolean).join(" • "), formatarMoeda(a.valor));
    const b = el("button", "btn-lancar", "Marcar como recebido");
    b.type = "button";
    let sel = null;
    if (typeof preencherFormas === "function") {
      sel = preencherFormas(el("select", "rec-forma"), "Como pagou? (opcional)");
      sel.dataset.rascunho = "atendimento:" + a.id; sel.setAttribute("aria-label", "Como o cliente pagou: " + a.nome);
      li.append(sel);
    }
    b.addEventListener("click", () => marcarAtendimentoRecebido(a.id, sel ? sel.value : ""));
    if (typeof botaoCobrar === "function") li.append(botaoCobrar(a));
    li.append(b);
    ulA.append(li);
  }); });
}

// "Entrega • plataforma", "Entrega • própria • 10 × R$ 8,00 + R$ 10,00", "Corrida • plataforma"; antiga = "sem atividade"
function descricaoDaFonte(f) {
  if (!atividadeValida(f.atividade)) return "sem atividade definida";
  const partes = [ATIVIDADES[f.atividade].um[0].toUpperCase() + ATIVIDADES[f.atividade].um.slice(1), f.tipo === "propria" ? "própria" : "plataforma"];
  if (fonteComCalculadora(f) || (f.tipo === "propria" && tarifaValida(f.tarifa))) {
    partes.push("tarifa " + f.tarifa.valores.map(formatarMoeda).join(" / ") + (f.tarifa.fixo > 0 ? " + fixo " + formatarMoeda(f.tarifa.fixo) : ""));
  }
  return partes.join(" • ");
}
function seletorClassificacao(f) {
  const sel = el("select", "fonte-classificar");
  sel.setAttribute("aria-label", "Classificar a fonte " + f.nome);
  [["", "Classificar: de que é esta fonte?"], ["entrega_plataforma", "Entrega • plataforma"], ["entrega_propria", "Entrega • própria"],
    ["corrida_plataforma", "Corrida • plataforma"], ["corrida_propria", "Corrida • própria"]].forEach(([v, t]) => { const o = el("option", "", t); o.value = v; sel.append(o); });
  sel.addEventListener("change", () => { if (sel.value) classificarFonteAntiga(f.id, sel.value); });
  return sel;
}
// Chips das plataformas predefinidas: as já adicionadas aparecem marcadas (e não duplicam)
function renderizarFontesPredefinidas() {
  ["entrega", "corrida"].forEach((a) => {
    const box = $(a === "entrega" ? "preEntregas" : "preCorridas");
    if (!box) return;
    box.innerHTML = "";
    FONTES_PREDEFINIDAS.filter((p) => p.atividade === a).forEach((p) => {
      const ja = extras.fontes.some((f) => f.codigo === p.codigo);
      const b = el("button", "chip-fonte" + (ja ? " chip-ja" : ""), (ja ? "✓ " : "+ ") + p.nome);
      b.type = "button";
      b.dataset.codigo = p.codigo;
      b.setAttribute("aria-pressed", ja ? "true" : "false");
      b.addEventListener("click", () => adicionarFontePredefinida(p.codigo));
      box.append(b);
    });
  });
}
// Escolha da atividade na Jornada (motorista particular, outro, ou quem tem fontes das duas)
function renderizarAtividadeJornada() {
  const bloco = $("blocoAtividade"), a = atividadeJornada();
  document.documentElement.dataset.atividade = a;
  if (!bloco) return;
  bloco.hidden = !mostrarEscolhaAtividade();
  bloco.querySelectorAll("[data-atividade]").forEach((b) => {
    const sim = b.dataset.atividade === a;
    b.classList.toggle("ativo", sim);
    b.setAttribute("aria-pressed", sim ? "true" : "false");
    b.disabled = Boolean(turnoAtual) && !sim;     // durante o turno a atividade fica travada
  });
  if ($("avisoTarifaGlobal")) $("avisoTarifaGlobal").hidden = !remuneracaoAtiva();   // tarifa global antiga em uso: sugere fonte própria
  const nota = $("notaAtividade");
  if (nota) nota.textContent = turnoAtual ? "A atividade fica fixa até encerrar o turno." : "";
}
// Formulário de fonte: campos da calculadora só para entrega própria
function mostrarCamposCalcFonte() {
  const ent = !$("fonteAtividade") || $("fonteAtividade").value === "entrega";
  if ($("blocoCalcFonte")) $("blocoCalcFonte").hidden = !ent;
  if ($("camposCalcFonte")) $("camposCalcFonte").hidden = !(ent && $("fonteCalc") && $("fonteCalc").checked);
}
function adicionarCampoTarifa() {
  const box = $("fonteTarifas");
  if (!box || box.children.length >= 10) return;
  const i = el("input", "fonte-tarifa");
  campoNumero(i); i.inputMode = "decimal"; i.placeholder = "R$ por entrega";
  i.setAttribute("aria-label", "Valor por entrega");
  box.append(i);
}

function iniciarRecebimentos() {
  if (!$("formFonte")) return;
  if ($("fonteAtividade")) $("fonteAtividade").addEventListener("change", mostrarCamposCalcFonte);
  if ($("fonteCalc")) $("fonteCalc").addEventListener("change", mostrarCamposCalcFonte);
  if ($("btnMaisTarifa")) $("btnMaisTarifa").addEventListener("click", adicionarCampoTarifa);
  if ($("blocoAtividade")) $("blocoAtividade").addEventListener("click", (e) => { const b = e.target.closest("[data-atividade]"); if (b) escolherAtividadeJornada(b.dataset.atividade); });
  ["fonteTurno", "fonteResumo"].forEach((id) => { if ($(id)) $(id).addEventListener("change", () => { marcarSemFonte(id, $(id).value === ""); aoTrocarFonteDoTurno(id); }); });
  ["fonteTurno", "fonteResumo"].forEach((id) => { const box = $(CALCULADORAS[id].box); if (box) box.addEventListener("input", (e) => { if (e.target.matches(".calc-qtd, .calc-valor")) calcularPelaCalculadora(id); }); });
  mostrarCamposCalcFonte();
  $("formFonte").addEventListener("submit", aoCriarFonte);
  $("formPagamentoFonte").addEventListener("submit", aoRegistrarPagamentoFonte);
  $("recPeriodo").addEventListener("change", renderizarRecebimentos);
  if ($("fonteAoVivo")) $("fonteAoVivo").addEventListener("change", aoTrocarFonteAoVivo);
  document.querySelectorAll("[data-ir-fontes]").forEach((a) => a.addEventListener("click", irParaCadastroDeFontes));
}

function atualizarExtras() {
  renderizarResultadoCombustivel();
  renderizarListaCombustivel();
  renderizarManutencao();
  renderizarTurnos();
  renderizarObjetivos();
  renderizarRecordes();
  desenharGrafico();
  renderizarGaragem();
  renderizarVisaoGaragem();
  renderizarResumoCombustivel();
  renderizarHistoricoVeiculo();
  renderizarTurnoAtual();
  renderizarMetaMensal();
  renderizarResumoDia();
  renderizarServicos();
  renderizarClientes();
  renderizarFidelidade();
  renderizarRecebimentos();
  renderizarDesempenho();
  renderizarIndicadores();
  renderizarAlertas();
  if (typeof renderizarNegocio === "function") renderizarNegocio();   // funções do PRO (negocio.js)
  if (typeof renderizarAgenda === "function") renderizarAgenda();
  if (typeof renderizarContas === "function") renderizarContas();
  if (typeof renderizarFerramentas === "function") renderizarFerramentas();
}

function iniciarExtras() {
  carregarExtras();
  revisarMarcas();
  observarOutrasAbas();
  prepararVeiculos();
  carregarTurnoAtual();
  carregarTurnoEncerrado();
  $("btnAtivarGps").addEventListener("click", aoAtivarGps);
  $("btnSairFicar").addEventListener("click", () => $("dlgSair").close());
  $("btnSairMesmo").addEventListener("click", sairComTurnoAberto);
  if (turnoAtual && !emPausa()) iniciarGps();   // turno em andamento: retoma o km automático
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    lerLogGps();
    if (turnoMudouEmOutraJanela()) acompanharTurnoDeOutraJanela(CHAVE_TURNO); else retomarGpsDaJanela();
  });   // voltou ao app: recupera os pontos do segundo plano
  carregarMetaMensal();
  carregarRemuneracao();
  const hoje = dataParaTexto(new Date());
  ["dataCombustivel", "dataManut", "dataTurno", "dataAbastecimento", "despVeicData"].forEach((id) => { $(id).value = hoje; });
  CATEGORIAS_OUTRAS_VEICULO.forEach((c) => { const o = el("option", "", c); o.value = c; $("despVeicCategoria").append(o); });
  TIPOS_MANUTENCAO.forEach((t) => {
    const o = el("option", "", t); o.value = t; $("tipoManut").append(o);
  });

  iniciarDocumentos();
  iniciarPerfil();
  iniciarServicos();
  iniciarClientes();
  iniciarFidelidade();
  iniciarRecebimentos();
  document.addEventListener("movix:modulos", () => { atualizarExtras(); renderizarAtalhosMov(); });   // etapa 5: alertas, resumo e recordes seguem os módulos
  $("formCombustivel").addEventListener("submit", aoSalvarCombustivel);
  ["kmInicial", "kmFinal", "consumo", "precoLitro", "dataCombustivel"].forEach((id) => $(id).addEventListener("input", renderizarResultadoCombustivel));
  $("formManutencao").addEventListener("submit", aoSalvarManutencao);
  $("tipoManut").addEventListener("change", () => { $("rotuloDescManut").textContent = rotuloDescricao($("tipoManut").value); });
  $("formAbastecimento").addEventListener("submit", aoRegistrarAbastecimento);
  $("formDespesaVeiculo").addEventListener("submit", aoRegistrarDespesaVeiculo);
  $("formTurno").addEventListener("submit", aoSalvarTurno);
  $("btnGanhosDoDia").addEventListener("click", () => {
    const g = ganhosDoDia($("dataTurno").value);
    $("ganhosTurno").value = g > 0 ? g : "";
    aviso("mensagemTurno", g > 0 ? "" : "Não há ganhos registrados nesta data.", g <= 0);
  });
  $("formObjetivo").addEventListener("submit", aoCriarObjetivo);

  $("abasGrafico").addEventListener("click", (ev) => {
    const aba = ev.target.closest(".aba");
    if (!aba) return;
    tipoGrafico = aba.dataset.grafico;
    $("abasGrafico").querySelectorAll(".aba").forEach((a) => a.classList.toggle("ativa", a === aba));   // só este grupo
    desenharGrafico();
  });
  let agruparAntes = "";                               // "Este ano" abre por mês (365 barras não se leem) e devolve a escolha ao sair
  $("filtroPeriodo").addEventListener("change", () => {
    const ano = $("filtroPeriodo").value === "ano", sel = $("filtroAgrupar");
    if (ano && sel.value !== "mes") { agruparAntes = sel.value; sel.value = "mes"; } else if (!ano && agruparAntes) { sel.value = agruparAntes; agruparAntes = ""; }
    desenharGrafico();
  });
  $("filtroAgrupar").addEventListener("change", () => { agruparAntes = ""; desenharGrafico(); });
  const canvas = $("canvasGrafico");
  canvas.addEventListener("pointermove", mostrarTooltip);
  canvas.addEventListener("pointerdown", mostrarTooltip);
  canvas.addEventListener("pointerleave", () => { $("tooltipGrafico").hidden = true; });
  window.addEventListener("resize", desenharGrafico);
  iniciarNovos();
  iniciarMenu();
}

// Destaca no menu a seção que está visível na tela
function iniciarMenu() {
  if (!("IntersectionObserver" in window)) return;
  const links = document.querySelectorAll(".menu a");
  const observador = new IntersectionObserver((entradas) => {
    entradas.forEach((e) => {
      if (!e.isIntersecting) return;
      links.forEach((l) => l.classList.toggle("ativo", l.getAttribute("href") === "#" + e.target.id));
    });
  }, { rootMargin: "-30% 0px -60% 0px" });
  document.querySelectorAll("section[id^='sec-']").forEach((s) => observador.observe(s));
}

/* ---------- 7. Eventos e inicialização ---------- */

async function aoEnviarFormulario(evento) {
  evento.preventDefault(); // impede a página de recarregar

  const erro = validarFormulario();
  if (erro) {
    mostrarErro(erro);
    return;
  }
  mostrarErro("");

  const idMovimentacao = gerarId();
  const novaMovimentacao = {
    id: idMovimentacao,
    descricao: campoDescricao.value.trim() || campoCategoria.value,
    tipo: tipoSelecionado(),
    categoria: campoCategoria.value,
    valor: Math.round(parseFloat(campoValor.value) * 100) / 100,
    data: campoData.value
  };

  const falha = await gravarOuDesfazer(() => { movimentacoes.push(novaMovimentacao); salvarDados(); if (typeof concluirGanhoDoOrcamento === "function") concluirGanhoDoOrcamento(novaMovimentacao); });
  if (falha) { mostrarErro(falha); return; }           // o formulário continua preenchido
  if (typeof soltarOrcamento === "function") soltarOrcamento();
  mostrarErro("");
  atualizarTela();

  // Limpa descrição e valor, mantendo tipo e data para agilizar novos registros
  campoDescricao.value = "";
  campoValor.value = "";
  toast("Movimentação registrada" + emOutroDia(novaMovimentacao.data) + "!");
  if ($("dlgRegistrar").open) $("dlgRegistrar").close(); else campoDescricao.focus();
}

/* Registro rápido: o formulário do Financeiro (o mesmo, com o que já estava digitado) abre por cima do Início e volta para o lugar ao fechar. */
function abrirRegistro(ev) {
  const janela = $("dlgRegistrar");
  if (typeof janela.showModal !== "function") return;   // navegador antigo: o link leva ao Financeiro
  ev.preventDefault();
  $("vagaRegistro").append(form);
  janela.showModal();
  campoValor.focus();
}
function iniciarRegistroRapido() {
  const janela = $("dlgRegistrar"), casa = form.parentElement, fechar = () => { if (janela.open) janela.close(); };
  [["btnRegistrarAqui", "ganho"], ["btnRegistrarDespesa", "despesa"]].forEach(([id, tipo]) => $(id).addEventListener("click", (ev) => {
    form.querySelector('input[name="tipo"][value="' + tipo + '"]').checked = true;
    atualizarCategorias(); renderizarAtalhosMov();
    if (campoDescricao.value.trim() === "" && campoValor.value.trim() === "") campoData.value = dataParaTexto(new Date());      // nada começado: a data do registro anterior não vale para este
    abrirRegistro(ev);
  }));
  $("btnRegistrarFechar").addEventListener("click", fechar);
  janela.addEventListener("close", () => { mostrarErro(""); casa.append(form); });
  window.addEventListener("hashchange", fechar);   // link da Garagem dentro do formulário
}

/* Busca da Ajuda: mostra só as perguntas em que todas as palavras aparecem, na pergunta ou na resposta. */
function buscarNaAjuda() {
  const palavras = semAcento($("buscaAjuda").value).split(/\s+/).filter(Boolean);
  let achadas = 0;
  document.querySelectorAll(".ajuda-topico").forEach((topico) => {
    const itens = [...topico.querySelectorAll(".ajuda-item")];
    let noTopico = 0;
    itens.forEach((item) => {
      const texto = semAcento(item.textContent), fica = palavras.every((p) => texto.includes(p));
      item.classList.toggle("fora-da-busca", !fica);
      if (fica && !item.hidden && !topico.hidden) noTopico++;
    });
    topico.classList.toggle("fora-da-busca", itens.length > 0 && !noTopico);
    achadas += noTopico;
  });
  $("sec-ajuda").classList.toggle("buscando", palavras.length > 0);
  $("semRespostaAjuda").textContent = !palavras.length ? "" : achadas ? (achadas === 1 ? "1 resposta." : achadas + " respostas.") : "Nada encontrado. Tente outra palavra ou escreva para nós, no fim da página.";
}

async function aoClicarNoHistorico(evento) {
  const botao = evento.target.closest(".btn-excluir");
  if (!botao) return;
  const removida = movimentacoes.find((m) => m.id === botao.dataset.id);
  if (!removida || !confirm(perguntaExcluirMovimentacao(removida))) return;
  const ligado = registroLigado(removida);
  const erro = await gravarOuDesfazer(() => {
    if (ligado && ligado.sai) { if (ligado.lista === "combustivel") juntarTrechoSeguinte(removida.origem.id); extras[ligado.lista] = extras[ligado.lista].filter((r) => r.id !== removida.origem.id); salvarExtras(ligado.lista); }
    movimentacoes = movimentacoes.filter((m) => m.id !== removida.id);
    salvarDados();
  });
  if (erro) return toast(erro, true);
  atualizarTela();
  if (ligado && ligado.sai) return toast("Movimentação e " + ligado.nome + " excluídos.");
  if (removida.origem) return toast("Movimentação excluída.");
  toastComBotao("Movimentação excluída.", "Desfazer", () => desfazerExclusao(removida));
}
// Volta como um registro novo, igual ao excluído: o id antigo já pode ter sido apagado nos outros aparelhos
async function desfazerExclusao(m) {
  const volta = { ...m, id: gerarId() };
  const erro = await gravarOuDesfazer(() => {
    movimentacoes.push(volta);
    salvarDados();
    const conta = extras.contas.find((c) => Object.values(c.feitos).includes(m.id));      // era o lançamento de uma conta que se repete: o mês volta a ficar lançado
    if (conta) { conta.feitos = Object.fromEntries(Object.entries(conta.feitos).map(([mes, id]) => [mes, id === m.id ? volta.id : id])); salvarExtras("contas"); }
    if (typeof ganhoVoltou === "function") ganhoVoltou(m.id, volta.id);      // era o ganho de um orçamento (ferramentas.js)
  });
  if (erro) return toast(erro, true);
  atualizarTela();
  toast("Movimentação de volta.");
}

// Registro de onde a movimentação veio, se ele existe neste aparelho. sai = é excluído junto com ela
const LIGADOS = Object.freeze({
  manutencao: { lista: "manutencoes", nome: "manutenção", sai: true }, combustivel: { lista: "combustivel", nome: "abastecimento", sai: true },
  servico: { lista: "atendimentos", nome: "atendimento", sai: true },   // o ganho É o atendimento
  turno: { lista: "turnos", nome: "turno", sai: false }, estimativa: { lista: "estimativas", nome: "cálculo de trajeto", sai: false },
  produto: { lista: "movimentosProduto", nome: "registro do estoque", sai: true }, comissao: { lista: "pagamentosComissao", nome: "pagamento de comissão", sai: true }
});
function registroLigado(m) {
  const l = m.origem && LIGADOS[m.origem.tipo], registro = l && extras[l.lista].find((r) => r.id === m.origem.id);
  return registro ? { ...l, registro } : null;
}
function perguntaExcluirMovimentacao(m) {
  const base = "Excluir esta movimentação?\n\n" + m.descricao + " • " + formatarMoeda(m.valor) + " • " + formatarData(m.data), l = registroLigado(m);
  if (!l) return base;
  const r = l.registro;
  if (m.origem.tipo === "manutencao") return base + "\n\nTambém será excluída a manutenção ligada a ela: " + nomeManutencao(r) + " (" + kmDaManutencao(r) + ")" + (r.proxKm !== undefined || r.proxData ? ", com o lembrete da próxima." : ".");
  if (m.origem.tipo === "combustivel") return base + "\n\nTambém será excluído o abastecimento ligado a ela (km " + formatarNumero(r.kmInicial) + " a " + formatarNumero(r.kmFinal) + "), que sai do histórico e do consumo do veículo." + avisoDoTrecho(r);
  if (m.origem.tipo === "servico") return base + "\n\nTambém será excluído o atendimento ligado a ela: " + r.nome + (nomeDoCliente(r.clienteId) ? " de " + nomeDoCliente(r.clienteId) + " (sai do histórico e dos selos do cliente)" : "") + ".";
  if (m.origem.tipo === "turno") { const f = fonteDoTurno(r.id); return base + "\n\nO turno continua registrado na Jornada, sem ganho lançado." + (f ? " O valor deixa de contar no saldo a receber de " + f.nome + "." : ""); }
  if (m.origem.tipo === "produto") return base + "\n\nTambém será excluída a " + (r.tipo === "venda" ? "venda" : "compra") + " ligada a ela, e o estoque de " + r.nome + " muda.";
  if (m.origem.tipo === "comissao") return base + "\n\nTambém será excluído o pagamento de comissão ligado a ela: o valor volta a ficar pendente para " + r.nome + ".";
  return base + "\n\nO cálculo de trajeto continua salvo na Garagem, fora das despesas.";
}

/* --- Limites do que se digita ---
   Barra erro de digitação (valor gigante, ano 9999) antes de gravar, em qualquer formulário. Não mexe no que já está salvo.
   Ficam de fora o login e a exclusão de conta. Cada tela continua com as suas próprias regras. */
const NUMERO_MAX = 9999999.99, DATA_MIN = "2000-01-01", ANOS_A_FRENTE = 10;
function foraDoLimite(raiz) {
  const hoje = new Date(), dataMax = dataParaTexto(new Date(hoje.getFullYear() + ANOS_A_FRENTE, hoje.getMonth(), hoje.getDate()));
  for (const c of raiz.querySelectorAll("input[data-numero], input[type=date]")) {
    if (c.value === "" || c.disabled || c.closest("[hidden]")) continue;
    if (numeroInvalido(c)) return { campo: c, texto: NUMERO_INVALIDO };      // também o opcional: não some calado
    if (ehCampoNumero(c) && Math.abs(Number(c.value)) > NUMERO_MAX) return { campo: c, texto: "Número alto demais. O máximo é 9.999.999,99." };
    if (c.type === "date" && (c.value.length !== 10 || c.value < DATA_MIN || c.value > dataMax)) return { campo: c, texto: "Confira o ano da data." };
  }
  return null;
}
function barrarForaDoLimite(ev, raiz) {
  const f = foraDoLimite(raiz); if (f) recusarEnvio(ev, raiz, f.texto, f.campo);
}
function recusarEnvio(ev, raiz, texto, campo) {
  ev.preventDefault(); ev.stopImmediatePropagation();
  toast(texto, true);
  const a = raiz.querySelector(".aviso[id], .erro[id]"); if (a) { a.textContent = texto; if (a.classList.contains("aviso")) a.classList.add("erro-msg"); }
  campo.focus();
}
/* O que já aconteceu com data que ainda não chegou: quase sempre é o ano errado (em janeiro, "30/12" com o ano novo). Sem perguntar, o registro
   sumia das telas do mês e, na Garagem, virava o "último" do veículo. Só pergunta: lançar adiantado continua podendo. Agenda, lembretes e
   filtros ficam de fora. A mesma data já confirmada no campo não é perguntada de novo. */
const DATAS_DO_QUE_JA_FOI = ["data", "atendData", "pagComData", "movProdData", "despVeicData", "dataAbastecimento", "dataCombustivel", "dataManut", "dataTurno", "pagData"];
function dataQueNaoChegou(raiz) {
  const hoje = dataParaTexto(new Date()), noDialogo = raiz.id === "formEditar";
  if (noDialogo && (!emEdicao || emEdicao.nome === "agenda")) return null;
  const c = [...raiz.querySelectorAll("input[type=date]")].find((x) => (noDialogo ? x.id === "editar-data" : DATAS_DO_QUE_JA_FOI.includes(x.id) || x.closest(".as-cartao")));
  return !c || !(c.value > hoje) || c.dataset.confirmada === c.value || (noDialogo && JSON.parse(emEdicao.antes).data === c.value) ? null : c;
}
function perguntarDataFutura(ev, raiz) {
  const c = dataQueNaoChegou(raiz); if (!c) return;
  const anoAntes = Number(c.value.slice(0, 4)) - 1, umAnoAntes = anoAntes + c.value.slice(4), anoErrado = umAnoAntes <= dataParaTexto(new Date()) && !umAnoAntes.endsWith("-02-29");
  if (confirm(formatarData(c.value) + " ainda não chegou. Salvar com essa data mesmo assim?" + (anoErrado ? "\n\nSe foi em " + formatarData(umAnoAntes) + ", toque em Cancelar e troque o ano para " + anoAntes + "." : ""))) { c.dataset.confirmada = c.value; return; }
  recusarEnvio(ev, raiz, "Confira a data. Nada foi salvo.", c);
}
const FORMS_DA_CONTA = ["formAuth", "formNovaSenha", "formExcluirConta"];
/* Toque duplo: a pessoa toca duas vezes e quer uma ação só.
   • Formulário: o segundo envio, sem nada mudado nele, é ignorado. Sem isso, o "registrado!" virava erro de campo vazio (parecia que não
     tinha salvado) e a venda de produto, que volta com o valor sugerido, entrava duas vezes.
   • Botão de lista: a tela é refeita no primeiro toque e o segundo caía no botão que apareceu no mesmo lugar (outro registro, ou o contrário
     do que se pediu). detail = quantos toques seguidos no mesmo ponto, contados pelo navegador; teclado e leitor de tela ficam em 0. */
const TOQUE_DUPLO_MS = 700;
let ultimoEnvio = { form: null, em: 0 }, botaoTocado = null;      // botaoTocado: undefined = mexeu num campo depois do toque, então o próximo toque é outro
document.addEventListener("submit", (ev) => {
  const f = ev.target, agora = Date.now();
  if (!ev.isTrusted || f.id === "formAtendimento" || FORMS_DA_CONTA.includes(f.id)) return;      // o atendimento tem a própria trava, com "Registrar outro"
  const comErro = [...f.querySelectorAll(".erro, .erro-msg"), ...[...f.parentElement.children].filter((e) => e.matches(".erro-msg"))].some((e) => e.textContent.trim());      // não salvou: pode tentar de novo na hora
  const repetido = !comErro && ultimoEnvio.form === f && agora - ultimoEnvio.em < TOQUE_DUPLO_MS;
  ultimoEnvio = { form: f, em: agora };
  if (repetido) { ev.preventDefault(); ev.stopImmediatePropagation(); }
}, true);
["input", "change"].forEach((tipo) => document.addEventListener(tipo, (ev) => { botaoTocado = undefined; if (ev.target.form && ev.target.form === ultimoEnvio.form) ultimoEnvio.form = null; }, true));
document.addEventListener("click", (ev) => {
  const b = ev.target.closest && ev.target.closest("button");
  if (ev.detail >= 2 && b && botaoTocado !== undefined && b !== botaoTocado) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
  if (ev.detail === 1) botaoTocado = b;      // 0 = clique feito pelo próprio app (baixar arquivo): não conta
}, true);
document.addEventListener("submit", (ev) => { if (!FORMS_DA_CONTA.includes(ev.target.id)) barrarForaDoLimite(ev, ev.target); }, true);
document.addEventListener("submit", (ev) => { if (!FORMS_DA_CONTA.includes(ev.target.id)) perguntarDataFutura(ev, ev.target); }, true);
document.addEventListener("click", (ev) => { if (ev.target.closest && ev.target.closest("#btnResumoLancar, #btnResumoSemLancar")) barrarForaDoLimite(ev, $("dlgTurno")); }, true);

function iniciar() {
  campoData.value = dataParaTexto(new Date()); // data padrão: hoje
  atualizarCategorias();
  carregarDados();
  carregarMeta();
  iniciarExtras();
  if (metaSemanal > 0) document.getElementById("campoMeta").value = metaSemanal;
  indiceVersiculo = indiceDoDia();
  renderizarVersiculo();
  atualizarTela();

  form.addEventListener("submit", aoEnviarFormulario);
  form.elements["tipo"].forEach(function (radio) {
    radio.addEventListener("change", () => { atualizarCategorias(); renderizarAtalhosMov(); });
  });
  campoCategoria.addEventListener("change", ajustarRotuloDescricao);
  listaHistorico.addEventListener("click", aoClicarNoHistorico);
  $("btnMaisHistorico").addEventListener("click", mostrarMaisHistorico);
  iniciarFiltrosHistorico();
  iniciarRecolhidos();
  iniciarRegistroRapido();
  $("buscaAjuda").addEventListener("input", buscarNaAjuda);

  // Meta semanal e palavra de incentivo
  document.getElementById("btnSalvarMeta").addEventListener("click", aoSalvarMeta);
  $("btnSugerirMeta").addEventListener("click", () => aoSugerirMeta(false));
  $("btnSugerirMetaMensal").addEventListener("click", () => aoSugerirMeta(true));
  iniciarResumoParaEnviar();
  document.getElementById("btnOutroVersiculo").addEventListener("click", proximoVersiculo);

  // Backup
  const campoArquivo = document.getElementById("arquivoImportar");
  document.getElementById("btnExportar").addEventListener("click", exportarBackup);
  iniciarOla();
  iniciarPassos();
  iniciarInstalar();
  document.getElementById("btnImportar").addEventListener("click", function () {
    campoArquivo.click();
  });
  campoArquivo.addEventListener("change", function () {
    importarBackup(campoArquivo.files[0]);
    campoArquivo.value = ""; // permite importar o mesmo arquivo de novo
  });
}

iniciar();

/* --- Abrir o site sem internet (sw.js) ---
   Só no site publicado (https). No app Android os arquivos já vêm junto. A cópia é feita depois que o app abriu, sem atrasar nada. */
if ("serviceWorker" in navigator && location.protocol === "https:" && !appNativo()) {
  navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then((r) => {
    setTimeout(() => { if (navigator.onLine) r.active.postMessage("guardar-copia"); }, 4000);
  }).catch(() => { /* sem este recurso, o site funciona como antes */ });
}
