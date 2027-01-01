/* =====================================================
   Movix – ferramentas da profissão (#/ferramentas)
   O que aparece depende da profissão escolhida em Conta > Perfil profissional:
     1. Orçamento: itens, dados do trabalho (veículo, aparelho, obra...), total e texto pronto para o WhatsApp.
     2. Contas do ofício: tinta, piso, peças, receita, hora de trabalho...
     3. Serviços prontos: nomes comuns da profissão para pôr em "Meus serviços" com o preço da pessoa.

   REGRAS
     • Nada aqui mexe em dinheiro. O ganho só entra quando o atendimento é registrado em Serviços, ou o ganho no Financeiro.
     • O Movix não sugere preço, rendimento nem medida: toda conta usa só os números que a pessoa digita.
     • Orçamento: { id, nome (de quem), clienteId?, data, validade (dias), campos: [[rótulo, texto]], itens: [{ nome, qtd, preco }], deslocamento,
       desconto, total, observacao?, situacao: "aberto" | "aprovado" | "recusado", horarioId?, atendimentoId?, ganhoId? (sem o módulo Serviços) }.
       Fica em "motograna:orcamentos": neste aparelho e no backup. Não vai para a nuvem.
     • "Marcado", "atendido" e "ganho lançado" valem enquanto o horário, o atendimento e a movimentação existirem. Excluiu, o orçamento volta a ficar só aprovado.
   Carregado depois do script.js, do agenda.js, do contas.js e do cobranca.js.
   ===================================================== */

/* ---------- 1. O que cada profissão usa ---------- */
// Serviços comuns, sem preço: quem define o valor é a pessoa. O primeiro nome costuma ser o exemplo dos campos (PRESTADORES, no script.js)
const SERVICOS_PRONTOS = Object.freeze({
  pedreiro: ["Assentar piso", "Levantar parede", "Reboco", "Contrapiso", "Assentar azulejo", "Telhado", "Calçada", "Pequena reforma"],
  eletricista: ["Instalar chuveiro", "Trocar tomada ou interruptor", "Instalar luminária", "Instalar ventilador de teto", "Trocar disjuntor", "Passar fiação", "Achar curto-circuito", "Visita técnica"],
  encanador: ["Consertar vazamento", "Desentupir pia ou ralo", "Trocar torneira", "Consertar descarga", "Instalar caixa d'água", "Limpar caixa d'água", "Instalar filtro", "Visita técnica"],
  pintor: ["Pintar quarto", "Pintar sala", "Pintar fachada", "Pintar teto", "Massa corrida", "Textura", "Pintar portas e janelas", "Pintar portão"],
  gesseiro: ["Forro de gesso", "Parede de drywall", "Sanca", "Moldura", "Conserto de gesso", "Nicho em drywall", "Cortineiro"],
  marceneiro: ["Armário sob medida", "Guarda-roupa", "Cozinha planejada", "Painel de TV", "Porta de madeira", "Prateleira", "Conserto de móvel"],
  serralheiro: ["Portão de ferro", "Grade de janela", "Solda no local", "Corrimão", "Estrutura metálica", "Conserto de portão", "Cobertura"],
  vidraceiro: ["Box de banheiro", "Troca de vidro", "Espelho sob medida", "Janela de vidro", "Porta de vidro", "Tampo de mesa", "Manutenção de box"],
  montador: ["Montar guarda-roupa", "Montar cama", "Montar cozinha", "Montar mesa ou rack", "Desmontar móvel", "Instalar painel de TV", "Desmontar e montar na mudança"],
  jardineiro: ["Podar jardim", "Cortar grama", "Limpar terreno", "Plantar mudas", "Podar árvore", "Adubar", "Manutenção mensal"],
  marido_aluguel: ["Instalar prateleira", "Instalar suporte de TV", "Instalar cortina ou persiana", "Trocar fechadura", "Trocar torneira", "Instalar varal", "Vedar box ou pia"],
  mecanico: ["Troca de óleo", "Revisão", "Troca de pastilhas de freio", "Troca de correia", "Suspensão", "Embreagem", "Diagnóstico", "Troca de bateria"],
  borracheiro: ["Remendo de pneu", "Troca de pneu", "Balanceamento", "Rodízio de pneus", "Troca de câmara", "Desempenar roda", "Socorro no local"],
  funileiro: ["Pintar para-choque", "Pintar uma peça", "Martelinho de ouro", "Polimento", "Conserto de lataria", "Retocar risco", "Pintura completa"],
  lava_jato: ["Lavagem completa", "Lavagem simples", "Higienização interna", "Polimento", "Enceramento", "Lavagem de motor", "Lavagem de moto"],
  chaveiro: ["Cópia de chave", "Abertura de porta", "Troca de segredo", "Instalar fechadura", "Abertura de veículo", "Chave codificada", "Conserto de fechadura"],
  tecnico_celular: ["Trocar tela", "Trocar bateria", "Trocar conector de carga", "Formatar computador", "Limpeza interna", "Recuperar aparelho molhado", "Diagnóstico", "Instalar programas"],
  tecnico_refrigeracao: ["Limpeza de ar-condicionado", "Instalar ar-condicionado", "Desinstalar ar-condicionado", "Recarga de gás", "Conserto de geladeira", "Conserto de freezer", "Visita técnica"],
  tecnico_eletro: ["Conserto de máquina de lavar", "Conserto de micro-ondas", "Conserto de fogão", "Conserto de geladeira", "Conserto de televisão", "Conversão de gás", "Visita técnica"],
  barbeiro: ["Corte masculino", "Barba", "Corte e barba", "Sobrancelha", "Corte infantil", "Pigmentação", "Acabamento"],
  cabeleireiro: ["Escova", "Corte feminino", "Coloração", "Mechas", "Hidratação", "Progressiva", "Penteado", "Corte infantil"],
  manicure: ["Pé e mão", "Mão", "Pé", "Esmaltação em gel", "Alongamento de unhas", "Manutenção de alongamento", "Spa dos pés"],
  maquiador: ["Maquiagem para festa", "Maquiagem de noiva", "Maquiagem de madrinha", "Prova de maquiagem", "Curso de automaquiagem", "Maquiagem e penteado"],
  esteticista: ["Limpeza de pele", "Depilação de perna", "Depilação de axila", "Depilação de virilha", "Drenagem", "Hidratação facial", "Depilação de buço"],
  sobrancelha: ["Design de sobrancelha", "Design com henna", "Extensão de cílios", "Manutenção de cílios", "Lifting de cílios", "Micropigmentação"],
  massagista: ["Massagem relaxante", "Massagem com pedras quentes", "Drenagem", "Quick massage", "Massagem nos pés", "Pacote de sessões"],
  tatuador: ["Tatuagem pequena", "Tatuagem média", "Fechamento por sessão", "Retoque", "Cobertura", "Piercing", "Criação do desenho"],
  diarista: ["Faxina completa", "Meia diária", "Faxina pesada", "Limpeza pós-obra", "Passar roupa", "Limpeza de escritório", "Limpar vidros"],
  cuidador: ["Diária de cuidador", "Plantão de 12 horas", "Plantão noturno", "Acompanhar em consulta", "Fim de semana", "Mensal"],
  baba: ["Diária de babá", "Meio período", "Noite", "Fim de semana", "Buscar na escola", "Mensal"],
  costureira: ["Barra de calça", "Ajuste de cintura", "Trocar zíper", "Roupa sob medida", "Ajuste de vestido", "Consertar rasgo", "Uniforme"],
  pet: ["Banho e tosa", "Banho", "Tosa higiênica", "Corte de unhas", "Passeio", "Hospedagem por dia", "Visita em casa"],
  confeiteiro: ["Bolo de aniversário", "Cento de doces", "Cento de salgados", "Bolo de pote", "Torta", "Kit festa", "Bolo simples"],
  cozinheiro: ["Marmita média", "Marmita pequena", "Marmita grande", "Pacote da semana", "Marmita fitness", "Almoço para evento", "Diária de cozinheiro"],
  ambulante: ["Venda do dia", "Venda em evento", "Encomenda", "Bebida", "Lanche", "Combo"],
  revendedor: ["Pedido de cosméticos", "Pedido de roupas", "Pedido de perfume", "Entrega", "Kit presente"],
  artesao: ["Peça personalizada", "Lembrancinha", "Encomenda", "Kit presente", "Conserto de peça", "Oficina de artesanato"],
  professor: ["Aula de reforço", "Aula on-line", "Aula em dupla", "Pacote mensal", "Preparação para prova", "Ajuda com trabalho escolar"],
  personal: ["Aula de treino", "Pacote mensal", "Treino em dupla", "Avaliação física", "Planilha de treino", "Aula on-line"],
  fotografo: ["Ensaio de fotos", "Aniversário", "Casamento", "Fotos de produto", "Vídeo curto", "Evento por hora", "Edição de fotos"],
  musico: ["Apresentação", "Hora extra", "Casamento", "Som e iluminação", "Aula de instrumento", "Gravação"],
  designer: ["Arte para post", "Pacote de posts", "Logotipo", "Cartão de visita", "Gestão de redes sociais", "Vídeo curto", "Cardápio digital"],
  programador: ["Página para empresa", "Loja virtual", "Manutenção mensal", "Correção de erro", "Sistema sob medida", "Hora técnica"]
});
const VEICULO = [["Veículo", "Gol 2012 prata"], ["Placa", "ABC1D23"], ["Km", "85.000"], ["O que o cliente relatou", "barulho ao frear"]], OBRA = [["Endereço do serviço", "rua, número e bairro"], ["Ambiente e medidas", "sala, 4 × 3 m"], ["Material", "por conta do cliente"], ["Prazo", "3 dias"]],
  APARELHO = [["Aparelho", "marca e modelo"], ["Defeito", "não liga"], ["Garantia do serviço", "a que você combina"], ["Prazo", "2 dias"]], EVENTO = [["Data do evento", "sábado, 14/03"], ["Local", "bairro e cidade"], ["Duração", "2 horas"]],
  DIGITAL = [["Projeto", "o que será entregue"], ["Prazo", "10 dias"], ["Ajustes incluídos", "até 2"]], VIAGEM = [["Saída", "bairro e cidade"], ["Destino", "bairro e cidade"], ["Data e hora", "sábado, às 8h"]];
// [campos do orçamento, contas do ofício] por grupo; as profissões que precisam de algo próprio vêm depois
const DO_GRUPO = Object.freeze({
  "Transporte e entregas": [VIAGEM, ["corrida", "km", "hora"]],
  "Construção e reforma": [OBRA, ["metro", "pecas", "hora", "sinal", "km"]],
  "Oficina e consertos": [VEICULO, ["pecas", "hora", "sinal"]],
  "Beleza e bem-estar": [[["Local do atendimento", "no salão"], ["Data", "sábado, às 14h"]], ["atendimento", "hora", "pacote", "venda"]],
  "Casa e cuidados": [[["Endereço", "rua, número e bairro"], ["Dias e horário", "terça, das 8h às 16h"]], ["diaria", "hora", "pacote"]],
  "Comida e vendas": [[["Entrega", "data e local"], ["Detalhes do pedido", "sabor, cor ou tamanho"]], ["receita", "venda", "sinal", "hora"]],
  "Aulas, eventos e digital": [[["Dias e horário", "terça e quinta, às 18h"], ["Local", "on-line"]], ["pacote", "hora", "diaria"]]
});
const DA_PROFISSAO = Object.freeze({
  pedreiro: [OBRA, ["piso", "concreto", "metro", "pecas", "hora", "sinal", "km"]],
  eletricista: [OBRA, ["corrente", "energia", "pecas", "hora", "sinal", "km"]],
  encanador: [OBRA, ["pecas", "hora", "sinal", "km"]],
  pintor: [OBRA, ["tinta", "metro", "pecas", "hora", "sinal", "km"]],
  gesseiro: [OBRA, ["piso", "metro", "pecas", "hora", "sinal", "km"]],
  montador: [[["Endereço", "rua, número e bairro"], ["Móveis", "guarda-roupa de 6 portas"], ["Prazo", "no mesmo dia"]], ["hora", "km", "diaria", "sinal"]],
  jardineiro: [[["Endereço", "rua, número e bairro"], ["Área", "jardim da frente"], ["Prazo", "1 dia"]], ["metro", "diaria", "pecas", "hora", "km"]],
  marido_aluguel: [[["Endereço", "rua, número e bairro"], ["O que fazer", "3 prateleiras no quarto"], ["Prazo", "no mesmo dia"]], ["pecas", "hora", "km", "sinal"]],
  lava_jato: [[["Veículo", "Gol 2012 prata"], ["Placa", "ABC1D23"]], ["atendimento", "pacote", "hora"]],
  chaveiro: [[["Endereço", "rua, número e bairro"], ["Porta ou veículo", "porta de ferro"]], ["pecas", "km", "hora"]],
  tecnico_celular: [APARELHO, ["pecas", "hora", "sinal"]],
  tecnico_refrigeracao: [[["Endereço", "rua, número e bairro"], ...APARELHO], ["energia", "corrente", "pecas", "hora", "km"]],
  tecnico_eletro: [[["Endereço", "rua, número e bairro"], ...APARELHO], ["pecas", "energia", "hora", "km"]],
  tatuador: [[["Desenho", "flor em traço fino"], ["Tamanho e lugar", "5 cm, no braço"], ["Sessões", "1"]], ["atendimento", "sinal", "hora"]],
  maquiador: [EVENTO, ["atendimento", "sinal", "km", "hora"]],
  costureira: [[["Peça", "calça social"], ["Medidas", "barra em 98 cm"], ["Entrega", "sexta"]], ["pecas", "hora", "sinal"]],
  pet: [[["Pet", "Thor, poodle"], ["Porte", "pequeno"], ["Data e hora", "sábado, às 10h"]], ["atendimento", "pacote", "hora"]],
  confeiteiro: [[["Data da festa", "sábado, 14/03"], ["Pessoas", "30"], ["Sabor e tema", "chocolate, dinossauro"], ["Entrega", "retirar no local"]], ["receita", "sinal", "venda", "hora"]],
  revendedor: [[["Entrega", "em 7 dias"], ["Detalhes do pedido", "tamanho e cor"]], ["venda", "sinal"]],
  ambulante: [[["Entrega", "data e local"], ["Detalhes do pedido", "sabor ou quantidade"]], ["venda", "receita", "diaria"]],
  professor: [[["Aluno e série", "7º ano"], ["Matéria", "matemática"], ["Dias e horário", "terça e quinta, às 18h"]], ["pacote", "hora", "diaria"]],
  fotografo: [EVENTO, ["hora", "sinal", "diaria", "km"]], musico: [EVENTO, ["diaria", "sinal", "hora", "km"]],
  designer: [DIGITAL, ["hora", "pacote", "sinal"]], programador: [DIGITAL, ["hora", "sinal", "pacote"]]
});
const SEM_PROFISSAO = [[["Detalhes do trabalho", "o que foi combinado"], ["Prazo", "3 dias"]], ["hora", "pecas", "venda", "sinal", "km"]];
const profissaoAtual = () => (perfilProfissional ? perfilProfissional.profissao : "");
const ofertaDaProfissao = (id = profissaoAtual()) => DA_PROFISSAO[id] || DO_GRUPO[(PROFISSOES[id] || {}).grupo] || SEM_PROFISSAO;

/* ---------- 2. Contas do ofício ---------- */
/* Cada conta: nome, campos [id, rótulo, exemplo, opções { padrao, livre: pode ficar em branco (= 0), inteiro, zero: aceita zero }], fazer(v) => { linhas: [[rótulo, texto, destaque?]], nota?, item? }.
   item { nome, qtd, preco } é o que "Usar no orçamento" leva. Texto devolvido no lugar do objeto = erro. */
const numeroBr = (n, casas = 2) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
const livre = { livre: true }, inteiro = { inteiro: true };
const CONTAS_DO_OFICIO = Object.freeze({
  hora: { nome: "Minha hora de trabalho", campos: [["ganhar", "Quanto quero ganhar por mês (R$)", "3000"], ["gastos", "Gastos do trabalho por mês (R$)", "600", livre], ["dias", "Dias de trabalho no mês", "22"], ["horas", "Horas pagas por dia", "6"]],
    fazer(v) { const h = (v.ganhar + v.gastos) / (v.dias * v.horas); if (v.dias > 31 || v.horas > 24) return "Confira os dias e as horas."; return { linhas: [["Por hora", formatarMoeda(arred(h)), 1], ["Por dia", formatarMoeda(arred(h * v.horas))]], nota: "Conte só as horas em que alguém está pagando: ida, compra de material e espera ficam de fora.", item: { nome: "Hora de trabalho", qtd: 1, preco: arred(h) } }; } },
  pecas: { nome: "Material + mão de obra", campos: [["pecas", "Quanto paguei nas peças ou no material (R$)", "120", livre], ["ganho", "Quero ganhar sobre as peças (%)", "20", livre], ["horas", "Horas de serviço", "2", livre], ["hora", "Valor da minha hora (R$)", "50", livre]],
    fazer(v) { const p = arred(v.pecas * (1 + v.ganho / 100)), m = arred(v.horas * v.hora); if (p + m <= 0) return "Preencha o material ou as horas e o valor da hora."; return { linhas: [["Total a cobrar", formatarMoeda(arred(p + m)), 1], ["Peças ou material", formatarMoeda(p)], ["Mão de obra", formatarMoeda(m)], ["Fica para você", formatarMoeda(arred(p + m - v.pecas))]], item: { nome: "Peças e mão de obra", qtd: 1, preco: arred(p + m) } }; } },
  metro: { nome: "Preço por metro quadrado", campos: [["largura", "Largura (m)", "4"], ["altura", "Altura ou comprimento (m)", "3"], ["vezes", "Quantas partes iguais", "1", { padrao: 1, inteiro: true }], ["preco", "Meu preço por m² (R$)", "35"]],
    fazer(v) { const area = arred(v.largura * v.altura * v.vezes); return { linhas: [["Total a cobrar", formatarMoeda(arred(area * v.preco)), 1], ["Área", numeroBr(area) + " m²"]], item: { nome: "Serviço por m²", qtd: area, preco: arred(v.preco) } }; } },
  tinta: { nome: "Quanta tinta comprar", campos: [["largura", "Soma da largura das paredes (m)", "14"], ["altura", "Altura das paredes (m)", "2.7"], ["vaos", "Portas e janelas (m²)", "3", livre], ["demaos", "Demãos", "2", { padrao: 2, inteiro: true }], ["rende", "Um litro cobre quantos m² em uma demão", "veja na lata"], ["preco", "Preço do litro (R$)", "30", livre]],
    fazer(v) { const area = v.largura * v.altura - v.vaos; if (area <= 0) return "Portas e janelas não podem ser maiores que a parede."; const l = Math.ceil(area * v.demaos / v.rende * 10 - 1e-9) / 10; return { linhas: [["Tinta", numeroBr(l, 1) + " litros", 1], ["Área a pintar", numeroBr(arred(area)) + " m²"], ...(v.preco ? [["Custo da tinta", formatarMoeda(arred(l * v.preco))]] : [])], nota: "O rendimento vem na lata e muda com a parede. Compre um pouco a mais para retoques." }; } },
  piso: { nome: "Piso, azulejo, forro ou placas", campos: [["largura", "Largura (m)", "4"], ["comprimento", "Comprimento (m)", "5"], ["sobra", "Sobra para recortes (%)", "10", livre], ["caixa", "Uma caixa ou placa cobre (m²)", "veja na caixa"], ["preco", "Preço da caixa ou placa (R$)", "60", livre]],
    fazer(v) { const area = v.largura * v.comprimento, com = area * (1 + v.sobra / 100), n = Math.ceil(arred(com) / v.caixa - 1e-9); return { linhas: [["Comprar", n + (n === 1 ? " caixa ou placa" : " caixas ou placas"), 1], ["Área", numeroBr(arred(area)) + " m²"], ["Área com a sobra", numeroBr(arred(com)) + " m²"], ...(v.preco ? [["Custo", formatarMoeda(arred(n * v.preco))]] : [])], ...(v.preco ? { item: { nome: "Material (caixas ou placas)", qtd: n, preco: arred(v.preco) } } : {}) }; } },
  concreto: { nome: "Volume de concreto ou contrapiso", campos: [["largura", "Largura (m)", "3"], ["comprimento", "Comprimento (m)", "4"], ["altura", "Espessura (cm)", "5"], ["sobra", "Sobra (%)", "10", livre], ["preco", "Preço do m³ (R$)", "400", livre]],
    fazer(v) { const m3 = v.largura * v.comprimento * v.altura / 100, com = m3 * (1 + v.sobra / 100); return { linhas: [["Volume com a sobra", numeroBr(com, 3) + " m³", 1], ["Volume exato", numeroBr(m3, 3) + " m³"], ...(v.preco ? [["Custo", formatarMoeda(arred(com * v.preco))]] : [])], nota: "A conta é só do volume. O traço e a estrutura são com o responsável pela obra." }; } },
  energia: { nome: "Gasto de energia de um aparelho", campos: [["watts", "Potência (W)", "5500"], ["horas", "Horas ligado por dia", "0.5"], ["dias", "Dias no mês", "30", { padrao: 30 }], ["tarifa", "Preço do kWh na conta de luz (R$)", "0.95"]],
    fazer(v) { if (v.horas > 24 || v.dias > 31) return "Confira as horas e os dias."; const k = v.watts * v.horas * v.dias / 1000; return { linhas: [["Custo por mês", formatarMoeda(arred(k * v.tarifa)), 1], ["Consumo", numeroBr(k) + " kWh por mês"]] }; } },
  corrente: { nome: "Corrente do aparelho", campos: [["watts", "Potência (W)", "5500"], ["volts", "Tensão (V)", "220"]],
    fazer(v) { return { linhas: [["Corrente", numeroBr(v.watts / v.volts, 1) + " A", 1]], nota: "É só a potência dividida pela tensão. O cabo e o disjuntor dependem também da distância e da instalação: siga a norma técnica." }; } },
  receita: { nome: "Custo e preço da receita", campos: [["ingredientes", "Ingredientes ou materiais (R$)", "45"], ["outros", "Gás, embalagem e entrega (R$)", "10", livre], ["rende", "Quantas unidades rende", "20"], ["ganho", "Quero ganhar sobre o custo (%)", "100", livre]],
    fazer(v) { const c = (v.ingredientes + v.outros) / v.rende, p = arred(c * (1 + v.ganho / 100)); return { linhas: [["Preço por unidade", formatarMoeda(p), 1], ["Custo por unidade", formatarMoeda(arred(c))], ["Vendendo tudo, sobra", formatarMoeda(arred(p * v.rende - v.ingredientes - v.outros))]], nota: "O seu tempo não está no custo. Inclua em \"Quero ganhar\".", item: { nome: "Encomenda", qtd: 1, preco: p } }; } },
  venda: { nome: "Preço de venda", campos: [["custo", "Quanto paguei (R$)", "30"], ["ganho", "Quero ganhar sobre o custo (%)", "50"], ["taxa", "Taxa da maquininha ou do site (%)", "4", livre]],
    fazer(v) { if (v.taxa >= 100) return "A taxa precisa ser menor que 100%."; const p = arred(v.custo * (1 + v.ganho / 100) / (1 - v.taxa / 100)), t = arred(p * v.taxa / 100); return { linhas: [["Vender por", formatarMoeda(p), 1], ...(v.taxa ? [["Taxa", formatarMoeda(t)]] : []), ["Sobra para você", formatarMoeda(arred(p - t - v.custo))]], item: { nome: "Produto", qtd: 1, preco: p } }; } },
  atendimento: { nome: "Quanto sobra no atendimento", campos: [["preco", "Preço cobrado (R$)", "50"], ["produto", "Produto gasto (R$)", "5", livre], ["taxa", "Taxa da maquininha (%)", "3", livre], ["parte", "Parte do salão ou do espaço (%)", "40", livre], ["minutos", "Minutos de atendimento", "40"]],
    fazer(v) { const s = arred(v.preco * (1 - (v.taxa + v.parte) / 100) - v.produto); return { linhas: [["Sobra para você", formatarMoeda(s), 1], ["Por hora de trabalho", formatarMoeda(arred(s / v.minutos * 60))]], nota: s < 0 ? "Neste preço, o atendimento dá prejuízo." : "As duas porcentagens foram contadas sobre o preço cheio." }; } },
  diaria: { nome: "Quanto sobra na diária", campos: [["valor", "Valor da diária (R$)", "180"], ["ida", "Transporte de ida e volta (R$)", "20", livre], ["comida", "Alimentação e outros gastos (R$)", "20", livre], ["horas", "Horas, contando o caminho", "9"]],
    fazer(v) { const s = arred(v.valor - v.ida - v.comida); return { linhas: [["Sobra para você", formatarMoeda(s), 1], ["Por hora", formatarMoeda(arred(s / v.horas))]], item: { nome: "Diária", qtd: 1, preco: arred(v.valor) } }; } },
  pacote: { nome: "Pacote com desconto", campos: [["valor", "Preço de uma vez (R$)", "60"], ["vezes", "Quantas no pacote", "8", inteiro], ["desconto", "Desconto do pacote (%)", "10", livre]],
    fazer(v) { if (v.desconto > 100) return "O desconto vai até 100%."; const t = arred(v.valor * v.vezes * (1 - v.desconto / 100)); return { linhas: [["Preço do pacote", formatarMoeda(t), 1], ["Cada uma sai por", formatarMoeda(arred(t / v.vezes))], ["Desconto dado", formatarMoeda(arred(v.valor * v.vezes - t))]], item: { nome: "Pacote com " + v.vezes, qtd: 1, preco: t } }; } },
  sinal: { nome: "Sinal e parcelas", campos: [["total", "Valor combinado (R$)", "1000"], ["sinal", "Sinal (%)", "30", livre], ["vezes", "Restante em quantas vezes", "2", { padrao: 1, inteiro: true }]],
    fazer(v) { if (v.sinal > 100) return "O sinal vai até 100%."; const s = arred(v.total * v.sinal / 100), r = arred(v.total - s), p = arred(r / v.vezes), ultima = arred(r - p * (v.vezes - 1)); return { linhas: [["Sinal", formatarMoeda(s), 1], ["Restante", formatarMoeda(r)], ...(v.vezes > 1 ? [["Parcelas", v.vezes + " de " + formatarMoeda(p) + (ultima !== p ? " (a última, " + formatarMoeda(ultima) + ")" : "")]] : [])] }; } },
  km: { nome: "Custo do deslocamento", campos: [["km", "Km de ida e volta", "24"], ["consumo", "Km por litro", "12"], ["litro", "Preço do litro (R$)", "6"], ["extra", "Pedágio e estacionamento (R$)", "0", livre]],
    fazer(v) { const c = arred(v.km / v.consumo * v.litro + v.extra); return { linhas: [["Custo da ida e volta", formatarMoeda(c), 1], ["Combustível", numeroBr(v.km / v.consumo) + " litros"]], nota: "Só combustível, pedágio e estacionamento. Pneu, óleo e desgaste ficam de fora.", item: { deslocamento: c } }; } },
  corrida: { nome: "Esta corrida vale a pena?", campos: [["valor", "Quanto pagam (R$)", "25"], ["km", "Km no total, contando ir até o início", "12"], ["minutos", "Minutos no total", "35"], ["consumo", "Km por litro", "35"], ["litro", "Preço do litro (R$)", "6"]],
    fazer(v) { const c = v.km / v.consumo * v.litro, s = v.valor - c; return { linhas: [["Sobra depois do combustível", formatarMoeda(arred(s)), 1], ["Por km", formatarMoeda(arred(s / v.km))], ["Por hora", formatarMoeda(arred(s / v.minutos * 60))], ["Combustível", formatarMoeda(arred(c))]], ...(s < 0 ? { nota: "O combustível custa mais do que a corrida paga." } : {}) }; } }
});
// v: { campo: número }. Devolve { erro } ou o resultado da conta
function fazerConta(id, v) {
  const conta = CONTAS_DO_OFICIO[id], valores = {};
  for (const [campo, rotulo, , op = {}] of conta.campos) {
    const n = v[campo], vazio = n === undefined || n === null || n === "" || Number.isNaN(n), nome = rotulo.replace(/ \([^)]*\)$/, "");
    if (vazio && !op.livre) return { erro: "Preencha: " + nome + ".", falta: true };
    valores[campo] = vazio ? 0 : Number(n);
    if (!Number.isFinite(valores[campo]) || valores[campo] < 0 || valores[campo] > 1e7 || (valores[campo] === 0 && !op.livre)) return { erro: "Confira: " + nome + "." };
    if (op.inteiro && !Number.isInteger(valores[campo])) return { erro: nome + ": use um número inteiro." };
  }
  const r = conta.fazer(valores);
  return typeof r === "string" ? { erro: r, falta: /^Preencha/.test(r) } : r;
}
let contaAberta = null;                        // id da conta à mostra
function abrirConta(id) {
  contaAberta = id;
  const c = CONTAS_DO_OFICIO[id], box = $("ferConta");
  $("ferContas").querySelectorAll("button").forEach((b) => { const sim = b.dataset.conta === id; b.classList.toggle("ativa", sim); b.setAttribute("aria-pressed", String(sim)); });
  const grade = el("div", "fer-campos");
  c.campos.forEach(([campo, rotulo, exemplo, op = {}]) => {
    const d = el("div"), r = el("label", "", rotulo + (op.livre ? ", se tiver" : "")), e = el("input");
    e.id = "fer-" + campo; r.htmlFor = e.id;
    campoNumero(e); e.inputMode = op.inteiro ? "numeric" : "decimal"; e.dataset.campo = campo;
    e.placeholder = /^[\d.]+$/.test(exemplo) ? "Ex.: " + exemplo.replace(".", ",") : exemplo;
    if (op.padrao !== undefined) e.value = op.padrao;
    d.append(r, e); grade.append(d);
  });
  box.replaceChildren(el("h4", "orc-titulo", c.nome), grade);
  mostrarConta();
}
function resultadoDaConta() {
  const v = {};
  $("ferConta").querySelectorAll("input").forEach((e) => { v[e.dataset.campo] = numeroInvalido(e) ? -1 : e.value.trim() === "" ? undefined : Number(e.value); });
  return fazerConta(contaAberta, v);
}
function mostrarConta() {
  const r = resultadoDaConta(), box = $("ferResultado");
  box.replaceChildren(...(r.erro ? [el("p", r.falta ? "dica" : "aviso erro-msg", r.falta ? "Preencha os campos e o resultado aparece aqui." : r.erro)]
    : [...r.linhas.map(([a, b, forte]) => linhaInfo(a, b, forte ? "fer-forte" : "")), ...(r.nota ? [el("p", "dica", r.nota)] : [])]));
  $("ferUsar").hidden = !r.item;
}
function usarNoOrcamento() {
  const r = resultadoDaConta();
  if (!r.item) return;
  $("recOrcamento").open = true;
  if (r.item.deslocamento !== undefined) $("orDeslocamento").value = r.item.deslocamento;
  else {
    const vazia = [...$("orItens").children].find((l) => !l.querySelector("[data-item=nome]").value.trim() && !l.querySelector("[data-item=preco]").value);
    if (vazia) vazia.remove();
    if ($("orItens").children.length >= MAX_ITENS) return toast("O orçamento já tem " + MAX_ITENS + " itens. Tire um para colocar este.", true);
    novaLinhaDeItem(r.item);
  }
  mostrarTotalDoOrcamento();
  $("recOrcamento").scrollIntoView({ block: "start" });
  toast(r.item.deslocamento !== undefined ? "Deslocamento no orçamento." : "Item no orçamento. Ajuste o nome, se quiser.");
}

/* ---------- 3. Orçamento ---------- */
const MAX_ITENS = 30, SITUACOES = Object.freeze({ aberto: "esperando resposta", aprovado: "aprovado", recusado: "não fechou" });
let orcamentoEmEdicao = null, orcamentoAberto = null, orcamentoNaAgenda = null, orcamentoNoAtendimento = null, orcamentoNoGanho = null;
const totalDoItem = (i) => arred(i.qtd * i.preco), somaDosItens = (itens) => arred(itens.reduce((s, i) => s + totalDoItem(i), 0));
const tituloDoOrcamento = (o) => (o.itens[0].nome + (o.itens.length > 1 ? " e mais " + (o.itens.length - 1) : "")).slice(0, 60).trim();
function validoAte(o) { const [a, m, d] = o.data.split("-").map(Number); return dataParaTexto(new Date(a, m - 1, d + o.validade)); }
const horarioDoOrcamento = (o) => (o.horarioId && extras.agenda.find((h) => h.id === o.horarioId && !h.faltou)) || null;
const ganhoDoOrcamento = (o) => (o.ganhoId && movimentacoes.find((m) => m.id === o.ganhoId)) || null;
function orcamentoAtendido(o) { const h = horarioDoOrcamento(o), existe = (id) => Boolean(id) && extras.atendimentos.some((a) => a.id === id); return existe(o.atendimentoId) || Boolean(h && existe(h.atendimentoId)) || Boolean(ganhoDoOrcamento(o)); }
// Quem envia: os mesmos campos do Frete (frete.js guarda). Assim a pessoa preenche uma vez só
const DE_QUEM_ENVIA = [["orNegocio", "orcNome"], ["orContato", "orcContato"], ["orRecado", "orcRecado"]];
const lerDeQuemEnvia = () => DE_QUEM_ENVIA.forEach(([aqui, la]) => { $(aqui).value = $(la).value; });
function mensagemDoOrcamento(o) {
  const umaLinha = (id) => $(id).value.trim().replace(/\s+/g, " "), nome = umaLinha("orcNome"), contato = umaLinha("orcContato"), recado = $("orcRecado").value.trim(), l = ["*Orçamento*"];
  if (nome) l.push(nome);
  l.push("", "Cliente: " + o.nome, ...o.campos.map(([a, b]) => a + ": " + b), "");
  o.itens.forEach((i) => l.push("• " + (i.qtd === 1 ? i.nome + ": " + formatarMoeda(i.preco) : numeroBr(i.qtd, 3) + " × " + i.nome + " (" + formatarMoeda(i.preco) + " cada): " + formatarMoeda(totalDoItem(i)))));
  if (o.deslocamento > 0) l.push("• Deslocamento: " + formatarMoeda(o.deslocamento));
  if (o.desconto > 0) l.push("Desconto: " + formatarMoeda(o.desconto));
  l.push("", "*Total: " + formatarMoeda(o.total) + "*");
  if (o.observacao) l.push("", o.observacao);
  l.push("", "Válido até " + formatarData(validoAte(o)) + ".");
  if (recado) l.push(recado);
  if (contato) l.push("", "📞 " + contato);
  return l.join("\n");
}
let numeroDoItem = 0;
function novaLinhaDeItem(i = {}) {
  numeroDoItem++;
  const li = el("li", "or-item"), campo = (nome, rotulo, tipo, valor, extra) => {
    const d = el("div", "or-" + nome), r = el("label", "", rotulo), e = el("input");
    e.type = tipo; e.dataset.item = nome; e.id = "or-" + nome + "-" + numeroDoItem; r.htmlFor = e.id;
    if (valor !== undefined) e.value = valor;
    if (tipo === "number") { campoNumero(e); e.inputMode = "decimal"; }
    Object.assign(e, extra); d.append(r, e); li.append(d); return e;
  };
  const nome = campo("nome", "Serviço ou material", "text", i.nome, { maxLength: 60, placeholder: "Ex.: " + ((ofertaDeServicos()[0]) || "Mão de obra") });
  nome.setAttribute("list", "orServicos");
  campo("qtd", "Quantidade", "number", i.qtd === undefined ? 1 : i.qtd);
  const preco = campo("preco", "Preço de cada (R$)", "number", i.preco, { placeholder: "0,00" });
  nome.addEventListener("change", () => { const s = servicosAtivos().find((x) => x.nome.toLowerCase() === nome.value.trim().toLowerCase()); if (s && !preco.value) { preco.value = s.preco; mostrarTotalDoOrcamento(); } });
  const tirar = el("button", "btn-link or-tirar", "Tirar");
  tirar.type = "button"; tirar.setAttribute("aria-label", "Tirar este item");
  tirar.addEventListener("click", () => { li.remove(); if (!$("orItens").children.length) novaLinhaDeItem(); ajustarLimiteDeItens(); mostrarTotalDoOrcamento(); });
  li.append(tirar);
  $("orItens").append(li);
  ajustarLimiteDeItens();
  return li;
}
const ajustarLimiteDeItens = () => { $("btnOrItem").disabled = $("orItens").children.length >= MAX_ITENS; };
function camposDoOrcamento(valores = []) {
  const modelo = ofertaDaProfissao()[0], extrasDele = valores.filter(([r]) => !modelo.some(([m]) => m === r)).map(([r]) => [r, ""]);     // a profissão mudou depois: o que já estava escrito continua
  $("orCampos").replaceChildren(...[...modelo, ...extrasDele].map(([rotulo, exemplo], n) => {
    const d = el("div"), r = el("label", "", rotulo), e = el("input");
    e.type = "text"; e.id = "orCampo" + n; r.htmlFor = e.id; e.maxLength = 80; e.dataset.rotulo = rotulo; if (exemplo) e.placeholder = "Ex.: " + exemplo;
    const v = valores.find(([x]) => x === rotulo); if (v) e.value = v[1];
    d.append(r, e); return d;
  }));
}
// O formulário como está: { erro } ou o orçamento sem id
function lerOrcamento() {
  const nome = $("orCliente").value.trim(), itens = [], campos = [...$("orCampos").querySelectorAll("input")].map((e) => [e.dataset.rotulo, e.value.trim()]).filter(([, t]) => t);
  const deslocamento = valorCampo("orDeslocamento"), desconto = valorCampo("orDesconto"), validade = valorCampo("orValidade"), observacao = $("orObs").value.trim();
  for (const li of $("orItens").children) {
    const de = (n) => li.querySelector("[data-item=" + n + "]"), texto = de("nome").value.trim(), preco = de("preco").value.trim(), qtd = Number(de("qtd").value);
    if (!texto && !preco) continue;
    if (!texto) return { erro: "Dê um nome a cada item." };
    if (!(qtd > 0) || qtd > 1e6) return { erro: "Confira a quantidade de " + texto + "." };
    if (preco === "" || !valorValido(Number(preco))) return { erro: "Confira o preço de " + texto + "." };
    itens.push({ nome: texto.slice(0, 60), qtd: Math.round(qtd * 1000) / 1000, preco: arred(Number(preco)) });
  }
  const bruto = arred(somaDosItens(itens) + (valorValido(deslocamento) ? deslocamento : 0)), total = arred(bruto - (valorValido(desconto) ? desconto : 0));
  const erro = !nome ? "Escreva o nome do cliente." : !itens.length ? "Coloque pelo menos um item com preço." : itens.some((i) => !(i.qtd > 0)) ? "Confira as quantidades." : !valorValido(deslocamento) ? "Confira o deslocamento." : !valorValido(desconto) ? "Confira o desconto."
    : total < 0 ? "O desconto é maior que o total." : !valorValido(bruto) ? "O total passou do limite de " + formatarMoeda(1000000) + "." : !Number.isInteger(validade) || validade < 1 || validade > 365 ? "A validade vai de 1 a 365 dias." : "";
  const igual = (t) => t.trim().toLowerCase() === nome.toLowerCase(), daLista = moduloAtivo("clientes") ? opcoesDeCliente().filter(([, t]) => igual(t)).map(([id]) => id) : [];      // com o telefone, quando há dois com o mesmo nome
  const cliente = !moduloAtivo("clientes") ? [] : extras.clientes.filter((c) => (daLista.length ? daLista.includes(c.id) : igual(c.nome)));
  return { ...(erro ? { erro } : {}), total, nome: (cliente.length === 1 ? cliente[0].nome : nome).slice(0, 60), ...(cliente.length === 1 ? { clienteId: cliente[0].id } : {}), validade, campos, itens, deslocamento: arred(deslocamento), desconto: arred(desconto), ...(observacao ? { observacao: observacao.slice(0, 300) } : {}) };
}
function mostrarTotalDoOrcamento() { const o = lerOrcamento(); $("orTotal").textContent = formatarMoeda(Number.isFinite(o.total) ? Math.max(0, o.total) : 0); }
function limparOrcamento() {
  orcamentoEmEdicao = null;
  ["orCliente", "orDeslocamento", "orDesconto", "orObs"].forEach((id) => { $(id).value = ""; });
  $("orValidade").value = "7";
  $("orItens").replaceChildren(); novaLinhaDeItem(); camposDoOrcamento();
  $("btnSalvarOrcamento").textContent = "Salvar orçamento"; $("btnOrCancelar").hidden = true; $("orResumo").textContent = "Novo orçamento";
  mostrarTotalDoOrcamento();
  orcamentoAoAbrir = textoDoFormulario();
}
async function aoSalvarOrcamento(ev) {
  ev.preventDefault();
  const { erro, ...dados } = lerOrcamento();
  if (erro) return aviso("mensagemOrcamento", erro, true);
  const velho = orcamentoEmEdicao && extras.orcamentos.find((o) => o.id === orcamentoEmEdicao), hoje = dataParaTexto(new Date());
  if (!velho && orcamentoEmEdicao) return aviso("mensagemOrcamento", "Este orçamento foi excluído. Cancele a edição e comece outro.", true);
  const novo = { id: velho ? velho.id : gerarId(), data: hoje, situacao: velho ? velho.situacao : "aberto", ...dados, ...(velho && velho.horarioId ? { horarioId: velho.horarioId } : {}), ...(velho && velho.atendimentoId ? { atendimentoId: velho.atendimentoId } : {}), ...(velho && velho.ganhoId ? { ganhoId: velho.ganhoId } : {}) };
  // Já marcado e ainda não atendido: o preço do horário é o que vira ganho, então acompanha o orçamento. Outro preço combinado na agenda fica
  const marcado = velho && horarioDoOrcamento(velho), acompanha = Boolean(marcado) && horarioAberto(marcado) && marcado.preco === velho.total && novo.total !== velho.total;
  $("btnSalvarOrcamento").disabled = true;
  const falha = await gravarOuDesfazer(() => { extras.orcamentos = velho ? extras.orcamentos.map((o) => (o.id === velho.id ? novo : o)) : [...extras.orcamentos, novo]; salvarExtras("orcamentos"); if (acompanha) { marcado.preco = novo.total; salvarExtras("agenda"); } });
  $("btnSalvarOrcamento").disabled = false;
  if (falha) return aviso("mensagemOrcamento", falha, true);
  limparOrcamento();
  aviso("mensagemOrcamento", "", false);
  $("recOrcamento").open = false;
  orcamentoAberto = novo.id;
  renderizarOrcamentos();
  if (acompanha) renderizarAgenda();
  $("listaOrcamentos").scrollIntoView({ block: "nearest" });
  toast(acompanha ? "Orçamento salvo. O horário marcado também ficou em " + formatarMoeda(novo.total) + "." : "Orçamento salvo. Confira o texto e envie.");
}
// O que foi escrito e ainda não foi salvo só sai da tela se a pessoa quiser
let orcamentoAoAbrir = "";
const textoDoFormulario = () => JSON.stringify([...$("formOrcamento").querySelectorAll("input, textarea")].filter((e) => !DE_QUEM_ENVIA.some(([id]) => id === e.id)).map((e) => e.value.trim()).filter(Boolean));      // campos vazios variam com a profissão
const podeTrocarOrcamento = () => textoDoFormulario() === orcamentoAoAbrir || confirm("Você tem um orçamento começado e ainda não salvo. Descartar o que foi escrito?");
function editarOrcamento(id) {
  const o = extras.orcamentos.find((x) => x.id === id);
  if (!o || !podeTrocarOrcamento()) return;
  limparOrcamento();
  orcamentoEmEdicao = id;
  const dono = clienteDoOrcamento(o);
  $("orCliente").value = dono && dono.nome === o.nome ? clienteParaDistinguir(dono.id) : o.nome; $("orDeslocamento").value = o.deslocamento || ""; $("orDesconto").value = o.desconto || ""; $("orObs").value = o.observacao || ""; $("orValidade").value = o.validade;
  camposDoOrcamento(o.campos);
  $("orItens").replaceChildren(); o.itens.forEach(novaLinhaDeItem);
  $("btnSalvarOrcamento").textContent = "Salvar mudanças"; $("btnOrCancelar").hidden = false; $("orResumo").textContent = "Editar orçamento de " + o.nome;
  aviso("mensagemOrcamento", "", false);
  mostrarTotalDoOrcamento();
  orcamentoAoAbrir = textoDoFormulario();
  $("recOrcamento").open = true;
  $("recOrcamento").scrollIntoView({ block: "start" });
}
async function mudarSituacao(id, situacao) {
  const o = extras.orcamentos.find((x) => x.id === id);
  if (!o) return;
  const falha = await gravarOuDesfazer(() => { o.situacao = situacao; salvarExtras("orcamentos"); });
  if (falha) return toast(falha, true);
  renderizarOrcamentos();
}
async function excluirOrcamento(id) {
  if (orcamentoEmEdicao === id) limparOrcamento();
  const falha = await gravarOuDesfazer(() => { extras.orcamentos = extras.orcamentos.filter((o) => o.id !== id); salvarExtras("orcamentos"); });
  if (falha) return toast(falha, true);
  renderizarOrcamentos();
  toast("Orçamento excluído.");
}
// Aprovado: leva os dados para a Agenda ou para Serviços. A pessoa confere e confirma lá
const servicoDoOrcamento = (o) => (o.itens.length === 1 && servicosAtivos().find((s) => s.nome.toLowerCase() === o.itens[0].nome.toLowerCase())) || null;
const clienteDoOrcamento = (o) => (moduloAtivo("clientes") && extras.clientes.find((c) => c.id === o.clienteId)) || null;
const resumoDosCampos = (o) => o.campos.map(([a, b]) => a + ": " + b).join(" • ").slice(0, 120);
function marcarDoOrcamento(id) {
  const o = extras.orcamentos.find((x) => x.id === id), s = o && servicoDoOrcamento(o), c = o && clienteDoOrcamento(o);
  if (!o) return;
  $("agServico").value = s ? s.id : AVULSO; aoEscolherServicoAgenda();
  if (!s) $("agNome").value = tituloDoOrcamento(o);
  $("agCliente").value = c ? c.id : SEM_CADASTRO; aoEscolherClienteAgenda();
  $("agQuem").value = c ? "" : o.nome;
  $("agPreco").value = o.total; $("agObs").value = resumoDosCampos(o); $("agHora").value = "";
  orcamentoNaAgenda = { id, nome: s ? s.nome : tituloDoOrcamento(o) };
  location.hash = "#/agenda";
  requestAnimationFrame(() => $("formAgenda").scrollIntoView({ block: "start" }));
  toast("Escolha o dia e a hora e toque em Marcar horário.");
}
function registrarDoOrcamento(id) {
  const o = extras.orcamentos.find((x) => x.id === id), h = o && horarioDoOrcamento(o);
  if (!o) return;
  if (h && !horarioAtendido(h)) return registrarHorario(h.id);           // já está na agenda: o horário também fica atendido
  const s = servicoDoOrcamento(o), c = clienteDoOrcamento(o);
  soltarHorario(); liberarAtendimento(); limparSobrasDoAtendimento();
  aviso("mensagemAtendimento", "", false);
  $("atendServico").value = s ? s.id : AVULSO; aoEscolherServicoAtendimento();
  if (!s) $("atendNome").value = tituloDoOrcamento(o);
  $("atendCliente").value = c ? c.id : ""; atualizarBrinde();
  $("atendPreco").value = arred(o.total + o.desconto); $("atendDesconto").value = o.desconto || ""; $("atendValor").value = o.total;
  $("atendData").value = dataParaTexto(new Date());
  $("atendObs").value = (c ? resumoDosCampos(o) : [o.nome, resumoDosCampos(o)].filter(Boolean).join(" • ")).slice(0, 120);
  orcamentoNoAtendimento = { id, nome: s ? s.nome : tituloDoOrcamento(o) };
  location.hash = "#/servicos";
  requestAnimationFrame(() => $("formAtendimento").scrollIntoView({ block: "start" }));
  toast("Confira e toque em Registrar atendimento.");
}
// Chamadas pelo agenda.js e pelo script.js dentro da mesma gravação. Nome trocado no formulário = já não é o deste orçamento
function ligarAoOrcamento(ponte, campo, registro) {
  const o = ponte && ponte.nome === registro.nome && extras.orcamentos.find((x) => x.id === ponte.id);
  if (o) { o[campo] = registro.id; salvarExtras("orcamentos"); }
}
function orcamentoMarcado(horario) { ligarAoOrcamento(orcamentoNaAgenda, "horarioId", horario); }
function concluirOrcamento(atendimento) { ligarAoOrcamento(orcamentoNoAtendimento, "atendimentoId", atendimento); }
// Sem o módulo Serviços: o ganho registrado pelo formulário do Financeiro (script.js), na mesma gravação. Descrição trocada = já não é o deste orçamento
function concluirGanhoDoOrcamento(m) { if (m.tipo === "ganho") ligarAoOrcamento(orcamentoNoGanho, "ganhoId", { id: m.id, nome: m.descricao }); }
function ganhoVoltou(antigo, novo) {               // a pessoa desfez a exclusão: o id mudou
  const o = extras.orcamentos.find((x) => x.ganhoId === antigo);
  if (o) { o.ganhoId = novo; salvarExtras("orcamentos"); }
}
function lancarGanhoDoOrcamento(o) {
  prepararGanho({ descricao: tituloDoOrcamento(o), categoria: (PROFISSOES[profissaoAtual()] || {}).grupo === "Transporte e entregas" ? "Corrida particular" : CATEGORIA_SERVICO, valor: o.total });
  orcamentoNoGanho = { id: o.id, nome: tituloDoOrcamento(o) };
}
function soltarOrcamento() { orcamentoNaAgenda = orcamentoNoAtendimento = orcamentoNoGanho = null; }

/* Quem ainda não respondeu: a mensagem curta de lembrete. Nada é enviado sozinho. */
function mensagemPedindoResposta(o) {
  const nome = nomeParaChamar(o.nome), ate = validoAte(o), hoje = dataParaTexto(new Date());
  return "Oi, " + nome + "! Conseguiu ver o orçamento de " + tituloDoOrcamento(o) + ", no valor de " + formatarMoeda(o.total) + "? "
    + (ate < hoje ? "Ele valia até " + formatarData(ate).slice(0, 5) + ". Se ainda tiver interesse, me avise que eu confirmo o valor." : "Ele vale até " + formatarData(ate).slice(0, 5) + ". Qualquer dúvida, é só me chamar.");
}
// Novo orçamento com os mesmos itens; o cliente fica em branco
function usarComoModelo(id) {
  const o = extras.orcamentos.find((x) => x.id === id);
  if (!o || !podeTrocarOrcamento()) return;
  limparOrcamento();
  $("orDeslocamento").value = o.deslocamento || ""; $("orObs").value = o.observacao || ""; $("orValidade").value = o.validade;
  $("orItens").replaceChildren(); o.itens.forEach(novaLinhaDeItem);
  mostrarFormularioDeOrcamento();
  toast("Itens copiados. Coloque o nome do cliente e confira.");
}
function orcamentoParaCliente(c) {                       // atalho do histórico do cliente (conforto.js)
  location.hash = "#/ferramentas";
  setTimeout(() => { if (!podeTrocarOrcamento()) return mostrarFormularioDeOrcamento(); limparOrcamento(); $("orCliente").value = clienteParaDistinguir(c.id) || c.nome; mostrarFormularioDeOrcamento(); }, 80);
}
function mostrarFormularioDeOrcamento() {
  aviso("mensagemOrcamento", "", false);
  mostrarTotalDoOrcamento();
  $("recOrcamento").open = true;
  $("recOrcamento").scrollIntoView({ block: "start" });
}
// Para a Central de alertas do Início: sem resposta há 2 dias ou mais. O que venceu há mais de uma semana sai do aviso
function alertasDosOrcamentos() {
  const hoje = dataParaTexto(new Date()), esperando = extras.orcamentos.filter((o) => o.situacao === "aberto" && !orcamentoAtendido(o) && o.data <= deslocar(hoje, -2) && validoAte(o) >= deslocar(hoje, -7));
  if (!esperando.length) return [];
  const total = formatarMoeda(arred(esperando.reduce((s, o) => s + o.total, 0)));
  return [["neutro", esperando.length === 1 ? "📝 " + esperando[0].nome + " ainda não respondeu" : "📝 " + esperando.length + " orçamentos sem resposta", (esperando.length === 1 ? "Orçamento de " : "") + total + " • abra para pedir uma resposta"]];
}

function previaDaMensagem(texto) {               // *assim* vira negrito, como no WhatsApp
  const box = el("div", "orc-previa");
  box.append(...texto.split(/(\*[^*\n]+\*)/).map((t) => (/^\*[^*\n]+\*$/.test(t) ? el("strong", "", t.slice(1, -1)) : document.createTextNode(t))));
  return box;
}
async function copiarOrcamento(o) {
  let ok = false;
  try { await navigator.clipboard.writeText(mensagemDoOrcamento(o)); ok = true; } catch (erro) { ok = false; }
  toast(ok ? "Orçamento copiado!" : "Não consegui copiar. Selecione o texto e copie.", !ok);
}
function renderizarOrcamentos() {
  const ul = $("listaOrcamentos");
  if (!ul) return;
  const hoje = dataParaTexto(new Date()), abertos = extras.orcamentos.filter((o) => o.situacao === "aberto"), comServicos = moduloAtivo("servicos");
  $("resumoOrcamentos").textContent = !extras.orcamentos.length ? "Monte o orçamento, envie pelo WhatsApp e acompanhe a resposta aqui."
    : abertos.length ? (abertos.length === 1 ? "1 orçamento esperando resposta" : abertos.length + " orçamentos esperando resposta") + " • " + formatarMoeda(arred(abertos.reduce((s, o) => s + o.total, 0))) + "." : "Nenhum orçamento esperando resposta.";
  const fechou = extras.orcamentos.filter((o) => o.situacao === "aprovado" || orcamentoAtendido(o)).length, nao = extras.orcamentos.filter((o) => o.situacao === "recusado" && !orcamentoAtendido(o)).length;
  if (fechou + nao >= 3) $("resumoOrcamentos").textContent += " Dos " + (fechou + nao) + " já respondidos, " + fechou + (fechou === 1 ? " fechou." : " fecharam.");
  ul.replaceChildren(...maisRecentes(extras.orcamentos).slice(0, limiteDeOrcamentos).map((o) => {
    const h = horarioDoOrcamento(o), feito = orcamentoAtendido(o), ate = validoAte(o), aberto = orcamentoAberto === o.id, de = o.nome;
    const estado = feito ? (ganhoDoOrcamento(o) ? "ganho lançado" : "atendimento registrado") : h ? "marcado para " + formatarData(h.data).slice(0, 5) + " às " + h.hora : o.situacao === "aberto" ? (ate < hoje ? "venceu em " + formatarData(ate).slice(0, 5) : SITUACOES.aberto + ", vale até " + formatarData(ate).slice(0, 5)) : SITUACOES[o.situacao];
    const li = criarItem("neutro com-acoes", de, tituloDoOrcamento(o) + " • " + formatarData(o.data) + " • " + estado, formatarMoeda(o.total), () => excluirOrcamento(o.id), "Excluir o orçamento de " + de + "? O que já foi marcado ou registrado continua.", () => editarOrcamento(o.id));
    const botao = (texto, fn, classe = "btn-alternar") => botaoDaConta(texto, classe, texto + ", orçamento de " + de, fn), antes = li.querySelector(".btn-editar"), por = (...b) => b.forEach((x) => li.insertBefore(x, antes));
    por(botao(aberto ? "Fechar" : "Ver e enviar", () => { orcamentoAberto = aberto ? null : o.id; renderizarOrcamentos(); }, "btn-alternar conta-btn-lancar"));
    if (!feito && o.situacao === "aberto") por(botao("Aprovado", () => mudarSituacao(o.id, "aprovado")), botao("Não fechou", () => mudarSituacao(o.id, "recusado")));
    if (!feito && o.situacao === "aberto" && o.data < hoje) por(botao("Pedir resposta", () => { const c = clienteDoOrcamento(o); abrirNoWhats(c ? c.telefone : "", mensagemPedindoResposta(o)); }));
    if (!feito && o.situacao === "aprovado") {
      if (comServicos && !h) por(botao("Marcar horário", () => marcarDoOrcamento(o.id)));
      por(comServicos ? botao("Registrar atendimento", () => registrarDoOrcamento(o.id)) : botao("Lançar como ganho", () => lancarGanhoDoOrcamento(o)));
    }
    if (!feito && !h && o.situacao !== "aberto") por(botao("Voltar para em aberto", () => mudarSituacao(o.id, "aberto")));
    if (aberto) {
      const caixa = el("div", "or-ver"), acoes = el("div", "botoes-backup"), copiar = el("button", "btn-secundario", "Copiar"), enviar = el("button", "btn-principal", "Enviar no WhatsApp"), cliente = clienteDoOrcamento(o);
      copiar.type = enviar.type = "button";
      copiar.addEventListener("click", () => copiarOrcamento(o));
      enviar.addEventListener("click", () => abrirNoWhats(cliente ? cliente.telefone : "", mensagemDoOrcamento(o)));
      acoes.append(copiar, enviar, botao("Usar como modelo", () => usarComoModelo(o.id), "btn-secundario"));
      caixa.append(el("p", "orc-titulo", "Como o cliente recebe"), previaDaMensagem(mensagemDoOrcamento(o)), acoes);
      li.append(caixa);
    }
    return li;
  }));
  $("btnMaisOrcamentos").hidden = extras.orcamentos.length <= limiteDeOrcamentos;
  renderizarAlertas();                                   // "ainda não respondeu", no Início
}
let limiteDeOrcamentos = 20;

/* ---------- 4. Serviços prontos ---------- */
const ofertaDeServicos = () => SERVICOS_PRONTOS[profissaoAtual()] || [];
const jaTenhoServico = (nome) => extras.servicos.some((s) => s.ativo !== false && s.nome.toLowerCase() === nome.toLowerCase());
function renderizarProntos() {
  const lista = ofertaDeServicos(), faltam = lista.filter((n) => !jaTenhoServico(n)), box = $("listaProntos");
  $("cardProntos").hidden = !lista.length || !moduloAtivo("servicos");
  if ($("linkProntos")) $("linkProntos").hidden = !faltam.length;
  const digitado = new Map([...box.querySelectorAll("li")].map((li) => [li.dataset.nome, [li.querySelector("[type=checkbox]").checked, li.querySelector("[data-numero]").value]]));
  manterDigitado(box, () => box.replaceChildren(...faltam.map((nome, n) => {
    const li = el("li", "pronto"), r = el("label", "check"), c = el("input"), p = el("input"), [marcado, preco] = digitado.get(nome) || [false, ""];
    li.dataset.nome = nome; c.type = "checkbox"; c.id = "pronto" + n; c.checked = marcado;
    campoNumero(p); p.inputMode = "decimal"; p.placeholder = "Preço (R$)"; p.value = preco; p.setAttribute("aria-label", "Preço de " + nome + ", em reais"); p.hidden = !marcado;
    c.addEventListener("change", () => { p.hidden = !c.checked; if (c.checked) p.focus(); });
    c.dataset.rascunho = "marcado:" + nome; p.dataset.rascunho = "preco:" + nome;
    r.append(c, " " + nome); li.append(r, p); return li;
  })));
  $("textoProntos").textContent = faltam.length ? "Marque o que você faz, coloque o seu preço e adicione em Meus serviços." : "Tudo daqui já está em Meus serviços. 👍";
  $("btnAddProntos").hidden = !faltam.length;
}
async function adicionarProntos() {
  const msg = (t) => aviso("mensagemProntos", t, true), novos = [];
  for (const li of $("listaProntos").querySelectorAll("li")) {
    if (!li.querySelector("[type=checkbox]").checked) continue;
    const nome = li.dataset.nome, texto = li.querySelector("[data-numero]").value.trim(), preco = Number(texto);
    if (texto === "" || !valorValido(preco)) return msg("Coloque o seu preço em " + nome + ".");
    if (!jaTenhoServico(nome)) novos.push({ id: gerarId(), nome, preco: arred(preco), ativo: true });
  }
  if (!novos.length) return msg("Marque pelo menos um serviço.");
  const lim = limiteDoPlano("servicos", extras.servicos.length + novos.length - 1);      // o último também precisa caber
  if (!lim.ok) return avisoLimite("mensagemProntos", lim);
  $("btnAddProntos").disabled = true;
  const falha = await gravarOuDesfazer(() => { extras.servicos.push(...novos); salvarExtras("servicos"); });
  $("btnAddProntos").disabled = false;
  if (falha) return msg(falha);
  atualizarTela();
  renderizarProntos();
  aviso("mensagemProntos", novos.length === 1 ? novos[0].nome + " está em Meus serviços." : novos.length + " serviços adicionados em Meus serviços.", false);
}

/* ---------- 5. Tela ---------- */
let profissaoNaTela = null;
function renderizarFerramentas() {
  if (!$("sec-ferramentas")) return;
  const p = profissaoAtual(), nome = p && p !== "outro" ? PROFISSOES[p].nome : "";
  $("ferProfissao").textContent = nome || (p ? "Seu trabalho" : "Escolha sua profissão para ver o que combina com ela.");
  $("ferTrocar").textContent = p ? "Trocar profissão" : "Escolher profissão";
  if (profissaoNaTela !== p) {
    profissaoNaTela = p;
    const contas = ofertaDaProfissao()[1];
    $("ferContas").replaceChildren(...contas.map((id) => { const b = el("button", "aba", CONTAS_DO_OFICIO[id].nome); b.type = "button"; b.dataset.conta = id; b.addEventListener("click", () => abrirConta(id)); return b; }));
    abrirConta(contas[0]);
    if (!orcamentoEmEdicao) { camposDoOrcamento([...$("orCampos").querySelectorAll("input")].map((e) => [e.dataset.rotulo, e.value]).filter(([, t]) => t.trim())); if (!$("orItens").children.length) novaLinhaDeItem(); }
    aviso("mensagemProntos", "", false);
  }
  const opcoes = (id, lista) => $(id).replaceChildren(...lista.map((t) => { const o = el("option"); o.value = t; return o; }));
  opcoes("orServicos", [...new Set([...servicosAtivos().map((s) => s.nome), ...ofertaDeServicos()])]);
  opcoes("orClientes", moduloAtivo("clientes") ? opcoesDeCliente().map(([, nome]) => nome) : []);
  renderizarProntos();
  renderizarOrcamentos();
}
if ($("sec-ferramentas")) {
  $("ferConta").addEventListener("input", mostrarConta);
  $("ferUsar").addEventListener("click", usarNoOrcamento);
  $("formOrcamento").addEventListener("submit", aoSalvarOrcamento);
  $("formOrcamento").addEventListener("input", mostrarTotalDoOrcamento);
  $("btnOrItem").addEventListener("click", () => novaLinhaDeItem().querySelector("input").focus());
  $("btnOrCancelar").addEventListener("click", () => { limparOrcamento(); aviso("mensagemOrcamento", "", false); $("recOrcamento").open = false; });
  $("btnMaisOrcamentos").addEventListener("click", () => { limiteDeOrcamentos += 20; renderizarOrcamentos(); });
  $("btnAddProntos").addEventListener("click", adicionarProntos);
  DE_QUEM_ENVIA.forEach(([aqui, la]) => { $(aqui).addEventListener("input", () => { $(la).value = $(aqui).value; $(la).dispatchEvent(new Event("input")); if (orcamentoAberto) renderizarOrcamentos(); }); });
  window.addEventListener("hashchange", () => {
    if (orcamentoNaAgenda && location.hash !== "#/agenda" && !cadastrandoCliente()) orcamentoNaAgenda = null;            // saiu do formulário: o próximo já não é deste orçamento
    if (orcamentoNoAtendimento && location.hash !== "#/servicos" && !cadastrandoCliente()) orcamentoNoAtendimento = null;
    if (orcamentoNoGanho && location.hash !== "#/financeiro") orcamentoNoGanho = null;
    if (location.hash === "#/ferramentas") { lerDeQuemEnvia(); renderizarFerramentas(); }
  });
  document.addEventListener("movix:modulos", renderizarFerramentas);
  lerDeQuemEnvia();
  limparOrcamento();
  renderizarFerramentas();
}
