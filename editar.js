/* =====================================================
   Movix – editar registros
   Um só diálogo (#dlgEditar) para movimentações, abastecimentos, manutenções, turnos, atendimentos, serviços, clientes e veículos (e horários: agenda.js).

   REGRAS
     • Registro que lançou algo no Financeiro: editar por qualquer um dos dois lados abre o registro de ORIGEM e grava os dois juntos,
       numa operação só (gravarOuDesfazer): ou mudam os dois, ou nenhum.
     • O id e os campos que não aparecem no diálogo não mudam. Nada é criado, a não ser o lançamento de uma manutenção ou de um
       atendimento que tinha valor zero e passou a ter valor.
     • Serviço: o nome e o preço novos valem para os próximos atendimentos; os já registrados guardam a cópia do dia.
     • Cliente: o id não muda, então o histórico, os selos e os brindes continuam com ele.
     • Abastecimento: mudar o KM acerta também o início do trecho seguinte, para a distância não ser contada duas vezes.
   Carregado depois do script.js e do sync.js.
   ===================================================== */
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const entradaTexto = (nome, rotulo, valor, extra = {}) => ({ nome, rotulo, tipo: "text", valor: valor || "", max: 60, ...extra });
const entradaNumero = (nome, rotulo, valor, passo = "0.01", extra = {}) => ({ nome, rotulo, tipo: "number", valor: typeof valor === "number" ? valor : "", passo, ...extra });
const entradaData = (nome, rotulo, valor) => ({ nome, rotulo, tipo: "date", valor: valor || "" });
const KM_A_CONFERIR = "Confira a quilometragem. Nada foi alterado.";
const valorOk = (v) => Number.isFinite(v) && v >= 0;

// A movimentação ligada acompanha a origem: valor zero a retira (o Financeiro não guarda lançamento sem valor)
function acompanharNoFinanceiro(tipo, id, mudancas) {
  const m = movimentacaoDaOrigem(tipo, id);
  if (!m) return;
  if (!(mudancas.valor > 0)) { removerMovimentacaoDaOrigem(tipo, id); return; }
  Object.assign(m, mudancas);
  salvarDados();
}

// Tarifa da calculadora no diálogo: o fixo, os valores que já existem e mais dois em branco (até 10). Tudo em branco = sem calculadora
const temTarifa = (f) => f.tipo === "propria" && f.atividade === "entrega";
const valoresDaTarifa = (v) => Object.keys(v).filter((k) => /^valor\d+$/.test(k) && Number.isFinite(v[k])).map((k) => arred(v[k]));
const tarifaDoDialogo = (v) => ({ fixo: Number.isFinite(v.fixo) ? arred(v.fixo) : 0, valores: valoresDaTarifa(v) });
const semTarifa = (v) => !valoresDaTarifa(v).length && !(v.fixo > 0);

// Fontes que cabem no turno: as ativas da mesma atividade e a que ele já tem, mesmo desativada
function fontesParaTrocar(t) { const atual = fonteDoTurno(t.id), l = fontesDaAtividade(atividadeDoTurno(t.id)); return atual && !l.includes(atual) ? [atual, ...l] : l; }

// Quem pode ter feito o atendimento: os profissionais ativos e o que já está nele, mesmo desativado ou excluído
function profissionaisParaTrocar(a) {
  const c = comissaoDe(a), l = podeComissionar() ? ativosDe("profissionais") : [];
  return c && l.length && !l.some((p) => p.id === c.profissionalId) ? [{ id: c.profissionalId, nome: c.nome }, ...l] : l;
}

/* Cada editor: lista onde está o registro, título, campos(registro), conferir(valores, registro) => texto do erro ou "", gravar(registro, valores).
   aoAbrir(registro), se houver, liga um campo a outro depois que o diálogo é montado.
   gravar roda dentro de gravarOuDesfazer. Os números chegam como Number (NaN = vazio). */
// Ganho lançado como despesa (ou o contrário): só no que foi registrado à mão. O de uma conta que se repete ou de um orçamento é sempre do mesmo tipo
const podeTrocarTipo = (m) => !m.origem && !extras.contas.some((c) => Object.values(c.feitos).includes(m.id) || m.id.startsWith(c.id.slice(0, 50) + "-")) && !extras.orcamentos.some((o) => o.ganhoId === m.id);
const categoriasParaEditar = (tipo) => CATEGORIAS[tipo].filter((c) => tipo !== "despesa" || !soPelaGaragem(c));
const EDITORES = {
  movimentacoes: {
    titulo: "Editar movimentação",
    campos: (m) => [
      ...(podeTrocarTipo(m) ? [{ nome: "tipo", rotulo: "Ganho ou despesa", tipo: "select", valor: m.tipo, opcoes: [["ganho", "Ganho (entrou)"], ["despesa", "Despesa (saiu)"]] }] : []),
      entradaTexto("descricao", "Descrição (opcional, menos em Outros)", m.descricao === m.categoria ? "" : m.descricao),
      { nome: "categoria", rotulo: "Categoria", tipo: "select", valor: m.categoria,
        opcoes: [...new Set([...categoriasParaEditar(m.tipo), m.categoria])] },
      entradaNumero("valor", "Valor (R$)", m.valor), entradaData("data", "Data", m.data)],
    // Trocou o tipo: as categorias são as do outro tipo, e quem escolhe é a pessoa. Voltou, volta a categoria de antes
    aoAbrir(m) {
      const tipo = $("editar-tipo"), categoria = $("editar-categoria");
      if (!tipo) return;
      tipo.addEventListener("change", () => {
        const mesmo = tipo.value === m.tipo, lista = [...new Set([...categoriasParaEditar(tipo.value), ...(mesmo ? [m.categoria] : [])])];
        categoria.replaceChildren(...[["", "Escolha a categoria"], ...lista.map((c) => [c, c])].slice(mesmo ? 1 : 0).map(([valor, texto]) => { const o = el("option", "", texto); o.value = valor; return o; }));
        categoria.value = mesmo ? m.categoria : "";
      });
    },
    conferir: (v) => (!v.categoria ? "Escolha a categoria." : !v.descricao && pedeDescricao(v.categoria) ? "Nesta categoria, diga o que foi na descrição." : !(v.valor > 0) ? "Informe um valor maior que zero." : ""),
    gravar: (m, v) => { Object.assign(m, { ...(v.tipo ? { tipo: v.tipo } : {}), descricao: v.descricao || v.categoria, categoria: v.categoria, valor: arred(v.valor), data: v.data }); salvarDados(); }
  },
  combustivel: {
    titulo: "Editar abastecimento",
    campos: (c) => { const med = medidaCombustivel(c); return [
      entradaData("data", "Data", c.data), entradaNumero("kmFinal", "KM no abastecimento", c.kmFinal, "0.1"),
      entradaNumero("litros", "Litros", med ? arred(med.litros) : ""), entradaNumero("custo", "Valor pago (R$)", c.custo)]; },
    conferir(v, c) {
      if (!(v.litros > 0)) return "Informe a quantidade de litros.";
      if (!(v.custo > 0)) return "Informe o valor pago.";
      if (v.kmFinal === c.kmFinal) return "";
      if (!(v.kmFinal > c.kmInicial)) return "O KM deve ser maior que o início do trecho (" + formatarNumero(c.kmInicial) + " km).";
      const prox = proximoAbastecimento(c.veiculoId, Math.min(c.kmFinal, v.kmFinal), c.id);
      return prox && v.kmFinal >= prox.kmFinal ? "O KM deve ser menor que o do abastecimento seguinte (" + formatarNumero(prox.kmFinal) + " km)." : kmConfirmado(v.kmFinal, c.veiculoId) ? "" : KM_A_CONFERIR;
    },
    gravar(c, v) {
      const seguinte = v.kmFinal === c.kmFinal ? null : extras.combustivel.find((x) => x.id !== c.id && x.veiculoId === c.veiculoId && x.kmInicial === c.kmFinal);
      const med = medidaCombustivel(c), mudouLitros = !med || arred(med.litros) !== arred(v.litros);
      const distancia = arred(v.kmFinal - c.kmInicial), litros = arred(v.litros), custo = arred(v.custo);
      Object.assign(c, { data: v.data, kmFinal: v.kmFinal, distancia, litros, custo, consumo: arred(distancia / v.litros), preco: arred(custo / v.litros) });
      if (seguinte) mudarInicioDoTrecho(seguinte, v.kmFinal);
      salvarExtras("combustivel");
      acompanharNoFinanceiro("combustivel", c.id, { valor: custo, data: v.data,
        ...(mudouLitros ? { descricao: ("Combustível • " + formatarNumero(litros) + " L • " + nomeDoVeiculo(c.veiculoId)).slice(0, 60) } : {}) });
    }
  },
  manutencoes: {
    titulo: "Editar manutenção",
    campos: (m) => [
      { nome: "tipo", rotulo: "Tipo", tipo: "select", valor: m.tipo || "Outra", opcoes: [...new Set([...TIPOS_MANUTENCAO, m.tipo || "Outra"])] },
      entradaTexto("descricao", "Descrição (opcional, menos em Outra)", m.descricao === m.tipo && !pedeDescricao(m.tipo) ? "" : m.descricao), entradaNumero("valor", "Valor (R$)", m.valor), entradaNumero("km", "Quilometragem", m.km, "0.1"), entradaData("data", "Data", m.data),
      entradaNumero("proxKm", "Próxima com quantos km (opcional)", m.proxKm, "0.1"), { ...entradaData("proxData", "Próxima em (opcional)", m.proxData), opcional: true }],
    conferir: (v, m) => (!v.descricao && pedeDescricao(v.tipo) ? "No tipo Outra, diga o que foi na descrição." : !valorOk(v.valor) ? "Informe o valor (pode ser 0)." : !valorOk(v.km) ? "Informe a quilometragem."
      : Number.isFinite(v.proxKm) && !(v.proxKm > v.km) ? "A próxima manutenção deve ter mais km que esta."
      : v.km === m.km || kmConfirmado(v.km, m.veiculoId) ? "" : KM_A_CONFERIR),
    gravar(m, v) {
      const nome = v.descricao || v.tipo, antes = m.valor, trocouNome = nome !== m.descricao || v.tipo !== m.tipo;
      Object.assign(m, { tipo: v.tipo, descricao: nome, valor: arred(v.valor), km: v.km, data: v.data });
      if (Number.isFinite(v.proxKm)) m.proxKm = v.proxKm; else delete m.proxKm;
      if (v.proxData) m.proxData = v.proxData; else delete m.proxData;
      salvarExtras("manutencoes");
      const descricao = (nomeManutencao(m) + " • " + nomeDoVeiculo(m.veiculoId)).slice(0, 60);
      if (antes === 0 && m.valor > 0) lancarDespesa(descricao, "Manutenção veicular", m.valor, m.data, { tipo: "manutencao", id: m.id });
      else acompanharNoFinanceiro("manutencao", m.id, { valor: m.valor, data: m.data, ...(trocouNome ? { descricao } : {}) });
    }
  },
  turnos: {
    titulo: "Editar turno",
    campos(t) {
      const lancado = movimentacaoDoTurno(t.id);
      return [entradaData("data", "Data de início", t.data), { nome: "inicio", rotulo: "Início", tipo: "time", valor: t.inicio }, { nome: "fim", rotulo: "Término", tipo: "time", valor: t.fim },
        entradaNumero("ganhos", "Ganhos (R$)", t.ganhos), entradaNumero("entregas", rotuloQuantidade(2, atividadeDoTurno(t.id)).replace(/^./, (l) => l.toUpperCase()), t.entregas, "1"),
        entradaNumero("km", "Km rodados (opcional)", t.km, "0.1"),
        ...(fontesParaTrocar(t).length ? [{ nome: "fonte", rotulo: "Fonte", tipo: "select", valor: (fonteDoTurno(t.id) || { id: "" }).id, opcoes: [["", "Sem fonte"], ...fontesParaTrocar(t).map((f) => [f.id, f.nome])] }] : []),
        ...(lancado ? [{ nome: "categoria", rotulo: "Categoria do ganho lançado", tipo: "select", valor: lancado.categoria, opcoes: [...new Set([...CATEGORIAS.ganho, lancado.categoria])] }] : [])];
    },
    conferir: (v, t) => (!v.inicio || !v.fim ? "Informe início e término." : v.inicio === v.fim && t.inicio !== t.fim ? "Início e término não podem ser iguais." : !valorOk(v.ganhos) ? "Informe os ganhos do turno." : !Number.isInteger(v.entregas) || v.entregas < 0 ? "Informe a quantidade (número inteiro)."
      : Number.isFinite(v.km) && v.km < 0 ? "Os km não podem ser negativos." : ""),
    gravar(t, v) {
      if (v.inicio !== t.inicio || v.fim !== t.fim) {          // sem mudar o horário, a duração medida continua
        let minutos = paraMinutos(v.fim) - paraMinutos(v.inicio);
        if (minutos <= 0) minutos += 1440;
        Object.assign(t, { inicio: v.inicio, fim: v.fim, minutos: Math.max(1, minutos - (Number(t.pausaMin) || 0)), registro: "manual" });
      }
      Object.assign(t, { data: v.data, ganhos: arred(v.ganhos), entregas: v.entregas });
      if (Number.isFinite(v.km)) t.km = v.km; else delete t.km;
      salvarExtras("turnos");
      const lancado = movimentacaoDoTurno(t.id), sugerida = categoriaDoTurno(t.id);
      let categoria = v.categoria;
      if (v.fonte !== undefined && v.fonte !== (fonteDoTurno(t.id) || { id: "" }).id) {
        definirFonteDoTurno(t.id, v.fonte, atividadeDoTurno(t.id));
        if (lancado && lancado.categoria === sugerida && categoria === sugerida) categoria = categoriaDoTurno(t.id);      // era a da fonte antiga: segue a nova
      }
      acompanharNoFinanceiro("turno", t.id, { valor: t.ganhos, data: t.data, ...(categoria ? { categoria } : {}) });
    }
  },
  atendimentos: {
    titulo: "Editar atendimento",
    campos: (a) => [
      entradaTexto("nome", "Serviço", a.nome), entradaData("data", "Data", a.data),
      ...(a.brinde || !moduloAtivo("clientes") || !extras.clientes.length ? [] : [{ nome: "cliente", rotulo: "Cliente (opcional)", tipo: "select", valor: nomeDoCliente(a.clienteId) ? a.clienteId : "",
        opcoes: [["", "Sem cliente"], ...opcoesDeCliente()] }]),       // o brinde foi ganho por aquele cliente: não troca
      ...(a.brinde ? [] : [entradaNumero("valor", "Valor cobrado (R$)", a.valor)]),       // brinde é sempre de valor zero
      ...(a.brinde || !(a.valor > 0) ? [] : [{ nome: "situacao", rotulo: "O cliente já pagou?", tipo: "select", valor: a.recebido === false ? "receber" : "recebido", opcoes: [["recebido", "Sim, já recebi"], ["receber", "Não, está a receber"]] }]),
      ...(a.brinde || a.recebido === false ? [] : [{ nome: "pagamento", rotulo: "Como o cliente pagou", tipo: "select", valor: pagamentoDe(a), opcoes: [["", "Não informado"], ...Object.entries(FORMAS_PAGAMENTO)] },
        entradaNumero("taxa", "Taxa do cartão (%), se foi no cartão", taxaDe(a) || undefined)]),
      ...(profissionaisParaTrocar(a).length ? [{ nome: "profissional", rotulo: "Quem atendeu (comissão)", tipo: "select", valor: (comissaoDe(a) || { profissionalId: "" }).profissionalId,
        opcoes: [["", "Sem comissão"], ...profissionaisParaTrocar(a).map((p) => [p.id, p.nome])] }] : []),
      entradaTexto("observacao", "Observação (opcional)", a.observacao, { max: 120 })],
    conferir: (v, a) => (!v.nome ? "Informe o serviço." : !a.brinde && !valorOk(v.valor) ? "Informe um valor válido (zero ou maior)."
      : FORMAS_COM_TAXA.includes(v.pagamento) && Number.isFinite(v.taxa) && !(v.taxa >= 0 && v.taxa <= 100) ? "Informe a taxa do cartão entre 0 e 100%." : ""),
    gravar(a, v) {
      const antes = a.valor, trocouNome = v.nome !== a.nome;
      Object.assign(a, { nome: v.nome, data: v.data });
      if (v.cliente) a.clienteId = v.cliente; else if (v.cliente === "") delete a.clienteId;
      if (!a.brinde && arred(v.valor) !== a.valor) { a.valor = arred(v.valor); a.desconto = arred(Math.max(0, a.precoTabela - a.valor)); }
      if (v.pagamento !== undefined) {
        if (v.pagamento) a.pagamento = v.pagamento; else delete a.pagamento;
        if (FORMAS_COM_TAXA.includes(v.pagamento) && v.taxa > 0) a.taxa = v.taxa; else delete a.taxa;
      }
      if (v.profissional !== undefined && v.profissional !== (comissaoDe(a) || { profissionalId: "" }).profissionalId) {      // trocou: vale a porcentagem de agora; sem trocar, fica a do dia
        const p = extras.profissionais.find((x) => x.id === v.profissional);
        if (p) a.comissao = { profissionalId: p.id, nome: p.nome, percentual: p.percentual }; else delete a.comissao;
      }
      if (v.situacao === "receber") { a.recebido = false; delete a.pagamento; delete a.taxa; } else if (v.situacao === "recebido") delete a.recebido;
      if (!(a.valor > 0)) delete a.recebido;                    // sem valor, nada a receber
      if (v.observacao) a.observacao = v.observacao; else delete a.observacao;
      salvarExtras("atendimentos");
      if (antes === 0 && a.valor > 0) registrarMovimentacaoDeOrigem({ tipo: "servico", id: a.id }, { descricao: a.nome, tipo: "ganho", categoria: CATEGORIA_SERVICO, valor: a.valor, data: a.data });
      else acompanharNoFinanceiro("servico", a.id, { valor: a.valor, data: a.data, ...(trocouNome ? { descricao: a.nome } : {}) });
    }
  },
  servicos: {
    titulo: "Editar serviço",
    campos: (x) => [entradaTexto("nome", "Nome do serviço", x.nome), entradaNumero("preco", "Preço sugerido (R$), para os próximos atendimentos", x.preco),
      entradaTexto("descricao", "Descrição (opcional)", x.descricao, { max: 120 })],
    conferir: (v, x) => (!v.nome ? "Dê um nome ao serviço." : !Number.isFinite(v.preco) || !valorValido(v.preco) ? "Informe um preço válido (zero ou maior)."
      : x.ativo !== false && extras.servicos.some((s) => s.id !== x.id && s.ativo !== false && s.nome.toLowerCase() === v.nome.toLowerCase()) ? "Já existe um serviço com esse nome." : ""),
    gravar(x, v) { Object.assign(x, { nome: v.nome, preco: arred(v.preco) }); if (v.descricao) x.descricao = v.descricao; else delete x.descricao; salvarExtras("servicos"); }
  },
  // O KM não entra aqui: só sobe, pelo hodômetro. Lançamentos antigos do Financeiro guardam o nome do dia
  veiculos: {
    titulo: "Editar veículo",
    campos: (x) => [entradaTexto("apelido", "Apelido", x.apelido, { max: 30 }),
      { nome: "tipo", rotulo: "Tipo", tipo: "select", valor: x.tipo, opcoes: [...new Set(["Motocicleta", "Carro", "Caminhão", "Outro", x.tipo])] },
      entradaTexto("marca", "Marca (opcional)", x.marca, { max: 30 }), entradaTexto("modelo", "Modelo (opcional)", x.modelo, { max: 30 }),
      entradaNumero("ano", "Ano (opcional)", x.ano ? Number(x.ano) : undefined, "1"), entradaTexto("placa", "Placa (opcional)", x.placa, { max: 8 })],
    conferir: (v) => (!v.apelido ? "Dê um apelido ao veículo." : Number.isFinite(v.ano) && !(Number.isInteger(v.ano) && v.ano >= 1950 && v.ano <= new Date().getFullYear() + 1) ? "Informe um ano válido." : ""),
    gravar(x, v) { Object.assign(x, { apelido: v.apelido, tipo: v.tipo, marca: v.marca, modelo: v.modelo, ano: Number.isFinite(v.ano) ? String(v.ano) : "", placa: v.placa.toUpperCase() }); salvarExtras("veiculos"); }
  },
  objetivos: {
    titulo: "Editar objetivo",
    campos: (o) => [entradaTexto("nome", "Objetivo", o.nome, { max: 40 }), entradaNumero("meta", "Valor desejado (R$)", o.meta)],
    conferir: (v) => (!v.nome ? "Dê um nome ao objetivo." : !(v.meta > 0) ? "Informe um valor desejado maior que zero." : ""),
    gravar(o, v) { Object.assign(o, { nome: v.nome, meta: arred(v.meta) }); salvarExtras("objetivos"); }
  },
  // Os turnos já registrados guardam o ganho do dia: a tarifa nova vale para os próximos. A data muda o que entra no saldo
  fontes: {
    titulo: "Editar fonte de recebimento",
    campos: (f) => [...(f.codigo ? [] : [entradaTexto("nome", "Nome", f.nome, { max: 40 })]), entradaData("dataInicio", "Começa a contar em", f.dataInicio),
      ...(temTarifa(f) ? [entradaNumero("fixo", "Fixo por turno (R$, opcional)", f.tarifa && f.tarifa.fixo > 0 ? f.tarifa.fixo : undefined),
        ...Array.from({ length: Math.min(10, (f.tarifa ? f.tarifa.valores.length : 0) + 2) }, (_, i) => entradaNumero("valor" + i, "Valor por entrega " + (i + 1) + " (R$, opcional)", f.tarifa ? f.tarifa.valores[i] : undefined))] : [])],
    conferir: (v, f) => (!f.codigo && !v.nome ? "Dê um nome à fonte."
      : !f.codigo && !mesmoNome(v.nome, f.nome) && extras.fontes.some((x) => x.id !== f.id && mesmoNome(x.nome, v.nome) && (grupoDaFonte(x) === grupoDaFonte(f) || !grupoDaFonte(x) || !grupoDaFonte(f))) ? "Já existe uma fonte com esse nome."
      : temTarifa(f) && !semTarifa(v) && !tarifaValida(tarifaDoDialogo(v)) ? "Confira a tarifa: informe ao menos um valor por entrega, de R$ 0,01 a R$ 10.000,00." : ""),
    gravar(f, v) {
      if (!f.codigo) f.nome = v.nome;
      f.dataInicio = v.dataInicio;
      if (temTarifa(f)) { if (semTarifa(v)) delete f.tarifa; else f.tarifa = tarifaDoDialogo(v); }
      salvarExtras("fontes");
    }
  },
  pagamentosFonte: {
    titulo: "Editar pagamento da fonte",
    campos: (p) => [{ nome: "fonte", rotulo: "Fonte", tipo: "select", valor: p.fonteId, opcoes: [...extras.fontes].filter((f) => f.ativa !== false || f.id === p.fonteId).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((f) => [f.id, f.nome]) },
      entradaNumero("valor", "Valor recebido (R$)", p.valor), entradaData("data", "Data", p.data), entradaTexto("observacao", "Observação (opcional)", p.observacao, { max: 120 })],
    conferir: (v) => { const f = fontePorId(v.fonte); return !f ? "Escolha a fonte que fez o pagamento." : !(v.valor > 0) ? "Informe um valor maior que zero."
      : v.data < f.dataInicio ? "A data é anterior ao início da fonte (" + formatarData(f.dataInicio) + "). Esse pagamento não entraria no saldo." : ""; },
    gravar(p, v) { Object.assign(p, { fonteId: v.fonte, valor: arred(v.valor), data: v.data }); if (v.observacao) p.observacao = v.observacao; else delete p.observacao; salvarExtras("pagamentosFonte"); }
  },
  clientes: {
    titulo: "Editar cliente",
    campos: (c) => [entradaTexto("nome", "Nome", c.nome), entradaTexto("telefone", "Telefone (opcional)", c.telefone, { max: 20 }),
      entradaTexto("observacao", "Observação (opcional)", c.observacao, { max: 120 })],
    conferir: (v, c) => (!v.nome ? "Informe o nome do cliente." : !TELEFONE_VALIDO.test(v.telefone) ? "Telefone com caracteres inválidos (use números, espaço, ( ), + e -)."
      : extras.clientes.some((o) => o.id !== c.id && o.nome.toLowerCase() === v.nome.toLowerCase() && (o.telefone || "") === v.telefone) ? "Já existe um cliente com esse nome e telefone." : ""),
    gravar(c, v) { c.nome = v.nome; ["telefone", "observacao"].forEach((k) => { if (v[k]) c[k] = v[k]; else delete c[k]; }); salvarExtras("clientes"); }
  }
};

let emEdicao = null;      // { nome, id, antes } do registro aberto no diálogo

// Movimentação lançada por outro registro: edita a origem. Estimativa não se edita (é o resultado de uma conta): exclua e calcule de novo.
function editarMovimentacao(id) {
  const m = movimentacoes.find((x) => x.id === id), l = m && registroLigado(m);
  if (!m) return;
  if (l && l.lista === "estimativas") { toast("Este valor vem de um cálculo de trajeto. Para mudar, exclua e calcule de novo na Garagem.", true); return; }
  if (l) editarRegistro(l.lista, m.origem.id); else editarRegistro("movimentacoes", id);
}

function editarRegistro(nome, id) {
  const editor = EDITORES[nome], registro = editor && listaDaMemoria(nome).find((x) => x.id === id), dlg = $("dlgEditar");
  if (!registro || !dlg || typeof dlg.showModal !== "function") return;
  emEdicao = { nome, id, antes: JSON.stringify(registro) };
  $("tituloEditar").textContent = editor.titulo;
  const origem = { combustivel: "combustivel", manutencoes: "manutencao", turnos: "turno", atendimentos: "servico", movimentosProduto: "produto", pagamentosComissao: "comissao" }[nome];
  $("notaEditar").hidden = !(origem && movimentacaoDaOrigem(origem, id));
  aviso("msgEditar", "", false);
  const caixa = $("camposEditar");
  caixa.innerHTML = "";
  editor.campos(registro).forEach((c) => {
    const r = el("label", "", c.rotulo), e = el(c.tipo === "select" ? "select" : "input");
    e.id = "editar-" + c.nome; r.htmlFor = e.id;
    if (c.tipo === "select") c.opcoes.forEach((o) => { const [v, t] = Array.isArray(o) ? o : [o, o], x = el("option", "", t); x.value = v; e.append(x); });
    else e.type = c.tipo;
    if (c.tipo === "number") { campoNumero(e); e.inputMode = c.passo === "1" ? "numeric" : "decimal"; }
    if (c.max) e.maxLength = c.max;
    e.value = c.valor;
    caixa.append(r, e);
  });
  if (editor.aoAbrir) editor.aoAbrir(registro);
  $("btnEditarSalvar").disabled = false;
  if (!dlg.open) dlg.showModal();
}

async function aoSalvarEdicao(ev) {
  ev.preventDefault();
  if (!emEdicao) return;
  const { nome, id, antes } = emEdicao, editor = EDITORES[nome], registro = listaDaMemoria(nome).find((x) => x.id === id);
  if (!registro) return aviso("msgEditar", "Este registro foi excluído em outra janela. Nada foi alterado.", true);
  if (JSON.stringify(registro) !== antes) return aviso("msgEditar", "Este registro mudou em outra janela ou aparelho. Feche e abra de novo para editar a versão atual.", true);
  const v = {}, campos = editor.campos(registro);
  campos.forEach((c) => { const t = $("editar-" + c.nome).value.trim(); v[c.nome] = c.tipo === "number" ? (t === "" ? NaN : Number(t)) : t; });
  if (campos.some((c) => numeroInvalido($("editar-" + c.nome)))) return aviso("msgEditar", NUMERO_INVALIDO, true);      // num campo opcional, passaria por "em branco"
  const datasRuins = campos.some((c) => c.tipo === "date" && !(RE_DATA.test(v[c.nome]) || (c.opcional && v[c.nome] === "")));
  const erro = datasRuins ? "Informe uma data válida." : editor.conferir(v, registro);
  if (erro) return aviso("msgEditar", erro, true);
  const pequeno = campos.find((c) => c.passo === "0.01" && v[c.nome] > 0 && !(arred(v[c.nome]) > 0));      // viraria zero ao arredondar
  if (pequeno) return aviso("msgEditar", pequeno.rotulo + ": o menor valor é 0,01.", true);
  $("btnEditarSalvar").disabled = true;
  const falha = await gravarOuDesfazer(() => editor.gravar(registro, v));
  $("btnEditarSalvar").disabled = false;
  if (falha) return aviso("msgEditar", falha, true);
  fecharEdicao();
  atualizarTela();
  toast("Alteração salva.");
}
function fecharEdicao() { emEdicao = null; const d = $("dlgEditar"); if (d.open) d.close(); }

if ($("dlgEditar")) {
  $("formEditar").addEventListener("submit", aoSalvarEdicao);
  $("btnEditarCancelar").addEventListener("click", fecharEdicao);
  $("dlgEditar").addEventListener("close", () => { emEdicao = null; });
}
