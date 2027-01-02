/* =====================================================
   Movix – Assistente: conversa sobre o próprio dinheiro (#/assistente)

   REGRAS
     • Responde com as MESMAS contas do resto do app (calcularTotais, contasEmAberto, metas...). Aqui não se cria cálculo de lucro novo.
     • Registrar: a frase só prepara um cartão com os campos abertos. Nada é gravado sem o toque em "Salvar".
     • Combustível, manutenção e outros gastos do veículo continuam só na Garagem: o cartão não os oferece.
     • Primeiro tenta entender aqui no aparelho (sem internet e sem enviar nada). A conversa fica só na memória: recarregou, sumiu.
     • Inteligência artificial (MOVIX_CONFIG.assistente.ia): DESLIGADA. Ligada, atende só o que não foi entendido aqui, para quem
       entrou na conta e aceitou o aviso. Vão a pergunta e um resumo de totais (resumoParaIA), nunca os registros, nomes de clientes ou descrições.
       Ao ligar, publicar junto a Política de Privacidade e a Ajuda.
     • Não dá conselho de investimento nem apaga ou edita registros.
   Carregado depois do conforto.js, antes do nav.js.
   ===================================================== */
(function () {
  "use strict";
  const CHAVE_IA = "movix:assistenteIA";      // "sim" = aceitou o aviso (vale por conta, neste aparelho)
  const LIMITE_TEXTO = 300, MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const NOME_MES = (m) => (m === 2 ? "março" : MESES[m]), DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
  const NOME_DIA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const limpar = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  const DIA_SEMANA = "(domingo|segunda|terca|quarta|quinta|sexta|sabado)", MES = "(" + MESES.join("|") + ")";
  const QUANTOS = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, doze: 12, quinze: 15, trinta: 30 };
  const somaDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  /* ---------- 0. Jeito de falar ---------- */

  // "2k", "2 mil e 500", "20 reais e 50 centavos", "dia primeiro": viram a forma que o resto do arquivo lê
  const ABREVIADO = { jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5, jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11 };
  // "antes de ontem", "31-12", "dia 31.12", "em nov", "10/dez": viram "anteontem", "31/12" e o nome do mês. "set", "out" e "dez" soltos só valem no fim da frase ou com o ano ("em dez vezes" não é mês)
  const datasFaladas = (t) => t.replace(/\bantes de ontem\b/g, "anteontem").replace(/\b(0?[1-9]|[12]\d|3[01])-(0?[1-9]|1[0-2])(?:-(\d{4}|\d{2}))?(?=[?.! ]*$)/g, (x, d, m, a) => d + "/" + m + (a ? "/" + a : ""))
    .replace(/\b(dia|em) (0?[1-9]|[12]\d|3[01])\.(0[1-9]|1[0-2])(?:\.(\d{4}|\d{2}))?(?![\d.,])/g, (x, q, d, m, a) => q + " " + d + "/" + m + (a ? "/" + a : ""))
    .replace(/\b(\d{1,2})(?:\/| de | )(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?=(?:\/| de )20\d{2}\b|[?.! ]*$)/g, (x, d, m) => d + " de " + MESES[ABREVIADO[m]])
    .replace(/\bem (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)(?=(?:\/| de )20\d{2}\b|[?.! ]*$)/g, (x, m) => "em " + MESES[ABREVIADO[m]]).replace(/\bem (jan|fev|abr|jun|jul|ago|nov)\b/g, (x, m) => "em " + MESES[ABREVIADO[m]]);
  const falado = (t) => datasFaladas(t).replace(/\b(parcelas?|prestacao|prestacoes) (?:n[o\u00ba\u00b0]? ?)?\d{1,2}\/\d{1,3}\b(?!\/)/g, "$1").replace(/\bdia (?:primeiro|1[o\u00ba\u00b0])(?![a-z])/g, "dia 1").replace(/\b(\d+(?:[.,]\d{1,2})?) ?k\b/g, "$1 mil")
    .replace(/\b(\d{1,3}) mil e (\d{1,3})\b(?![.,]\d| ?mil\b| de (?:gorjeta|caixinha)\b)/g, (x, a, b) => String(Number(a) * 1000 + Number(b)))
    .replace(/\b(\d+)(?: reais| real)? e (\d{1,2}) centavos?\b/g, (x, a, b) => a + "," + b.padStart(2, "0") + " reais")
    .replace(/\b(\d+) (?:reais|real) e ([1-9]\d)(?= (?:no|na|nos|nas|em|hoje|ontem|anteontem|com|pra|para|pelo|pela)\b|[?.! ]*$)/g, "$1,$2 reais")      // "32 reais e 50 no mercado"
    .replace(/(^|[^\d,.])(\d{1,2}) centavos?\b/g, (x, a, b) => a + "0," + b.padStart(2, "0") + " reais");
  // Números por extenso: "cento e vinte", "mil e quinhentos", "vinte e cinco e cinquenta" (25,50)
  const UNIDADES = ["", "um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
  const EXTENSO = new Map([["uma", 1], ["duas", 2], ["catorze", 14], ["cem", 100], ["cento", 100], ...UNIDADES.map((w, n) => [w, n]).slice(1), ...["vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"].map((w, n) => [w, (n + 2) * 10]),
    ...["duzent", "trezent", "quatrocent", "quinhent", "seiscent", "setecent", "oitocent", "novecent"].flatMap((w, n) => [[w + "os", (n + 2) * 100], [w + "as", (n + 2) * 100]])]);
  const DINHEIRO = /^(reais|real|conto|contos|pila|pilas|centavos?)$/, DEPOIS_DO_VALOR = /^(de|do|da|no|na|em|com|pra|pro|para|pelo|pela|por|hoje|ontem|anteontem|dia|cada|e)$/;
  function porExtenso(t) {
    const w = t.replace(/([a-z])([,;.!?])/g, "$1 $2").split(" ").filter(Boolean), saida = [];
    const grupo = (i) => {      // até 999: cada parte menor que a anterior, ligadas por "e"
      let v = 0, teto = 1000, j = i;
      for (;;) {
        const k = v && w[j] === "e" ? j + 1 : j, n = EXTENSO.get(w[k]);
        if (!n || n >= teto || (v && k === j)) return { v, j };
        v += n; j = k + 1; teto = n >= 100 ? 100 : n >= 20 ? 10 : 0;
      }
    };
    for (let i = 0; i < w.length;) {
      let { v, j } = grupo(i);
      if (w[j] === "mil" && (v || !/\d$/.test(w[i - 1] || ""))) {
        v = (v || 1) * 1000; j++;
        const resto = grupo(w[j] === "e" || w[j] === "," ? j + 1 : j);
        if (resto.v) { v += resto.v; j = resto.j; }
      }
      const depois = w[j] || "";
      if (!v || (v < 20 && depois && /^[a-z]/.test(depois) && !DINHEIRO.test(depois) && !(v > 1 && DEPOIS_DO_VALOR.test(depois))) || (v === 1 && !DINHEIRO.test(depois))) { saida.push(w[i]); i++; continue; }      // "duas pizzas", "um cliente": não é dinheiro
      const centavos = w[j] === "e" ? grupo(j + 1) : { v: 0 };
      if (centavos.v >= 10 && centavos.v < 100 && !DINHEIRO.test(w[centavos.j] || "")) { saida.push(v + "," + centavos.v); i = centavos.j; } else { saida.push(String(v)); i = j; }
    }
    return falado(saida.join(" "));
  }
  // A frase sem o dia citado: "ganhei 100 dia 31/12" fica "ganhei 100", sem sobrar o "dia"
  const semDia = (t, dia) => { const i = dia ? t.indexOf(dia.trecho) : -1; return i < 0 ? t : (t.slice(0, i).replace(/(?:\b(?:no|do|em) )?\bdia $/, "") + " " + t.slice(i + dia.trecho.length)).replace(/\s+/g, " "); };

  /* ---------- 1. Datas ---------- */

  // Um dia citado na frase: { data, trecho } ou null
  function lerDia(t, hoje) {
    const pronto = (d, m) => ({ data: dataParaTexto(d), trecho: m[0] });
    const anoPassado = /\bano passado\b/.test(t);
    let m;
    if ((m = new RegExp("\\b(?:n[ao] )?" + DIA_SEMANA + "(?:[- ]feira)? da semana passada\\b").exec(t))) return pronto(somaDias(hoje, -((hoje.getDay() + 6) % 7) - 7 + (DIAS.indexOf(m[1]) + 6) % 7), m);
    if ((m = /\bdia (\d{1,2})[o°]? (?:do |no )?mes (passado|retrasado|anterior)\b/.exec(t))) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - (m[2] === "retrasado" ? 2 : 1), Number(m[1]));
      return d.getDate() === Number(m[1]) ? pronto(d, m) : null;
    }
    if ((m = /\banteontem\b/.exec(t))) return pronto(somaDias(hoje, -2), m);
    if ((m = /\bontem\b/.exec(t))) return pronto(somaDias(hoje, -1), m);
    if ((m = /\bhoje\b/.exec(t))) return pronto(hoje, m);
    if (/\b(resumo|balanco|relatorio|fechamento|extrato|ganhos?|gastos?|despesas?|lucro|saldo|total) (do|deste|desse) dia\b(?! \d)/.test(t)) return { data: dataParaTexto(hoje), trecho: "hoje" };
    if ((m = /\bamanha\b/.exec(t))) return pronto(somaDias(hoje, 1), m);
    if ((m = /\b(?:no|na) (?:dia (?:de |do )?)?(vespera (?:de |do )?(?:natal|ano novo)|natal|ano novo|virada(?: d[eo] ano)?|reveillon)\b(?: de (20\d{2})\b)?/.exec(t))) {      // só com "no" ou "na": "presente de natal" não diz o dia
      const [mes, dia] = m[1] === "natal" ? [11, 25] : m[1] === "ano novo" ? [0, 1] : /natal/.test(m[1]) ? [11, 24] : [11, 31];
      const ano = Number(m[2]) || hoje.getFullYear() - (anoPassado || new Date(hoje.getFullYear(), mes, dia) > hoje ? 1 : 0);
      return pronto(new Date(ano, mes, dia), m);
    }
    if ((m = /\b(?:ha|faz) (\d{1,3}) dias?\b/.exec(t)) || (m = /\b(\d{1,3}) dias? atras\b/.exec(t))) return pronto(somaDias(hoje, -Number(m[1])), m);
    if ((m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/.exec(t)) || (m = new RegExp("\\b(?:dia )?(\\d{1,2})[o°]? de (" + MESES.join("|") + ")(?: de (\\d{4}))?\\b").exec(t))) {
      const mes = /^\d/.test(m[2]) ? Number(m[2]) - 1 : MESES.indexOf(m[2]), dia = Number(m[1]);
      let ano = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : hoje.getFullYear() - (anoPassado ? 1 : 0);
      if (!m[3] && !anoPassado && new Date(ano, mes, dia) > hoje) ano -= 1;                       // sem ano: a última vez que esse dia passou
      const d = new Date(ano, mes, dia);
      return d.getMonth() === mes && d.getDate() === dia ? pronto(d, m) : null;
    }
    if ((m = /\bdia (\d{1,2})\b/.exec(t))) {
      const dia = Number(m[1]);
      for (let n = 0; n < 3; n++) { const d = new Date(hoje.getFullYear(), hoje.getMonth() - n, dia); if (d.getDate() === dia && d <= hoje) return pronto(d, m); }
      return null;
    }
    if ((m = /\b(?:n[ao]|dess[ae]|nest[ae]|ness[ae]|ultim[ao]) (domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[- ]feira)?(?: passad[ao])?\b(?! (?:parcela|quinzena|prestacao|via|vez|metade)\b)/.exec(t)))      // "na segunda parcela" não é segunda-feira
      return pronto(somaDias(hoje, -(((hoje.getDay() - DIAS.indexOf(m[1]) + 7) % 7) || 7)), m);
    // sem "na": só quando não dá para confundir com "a segunda parcela" ou "toda sexta"
    if ((m = new RegExp("\\b" + DIA_SEMANA + "(?:[- ]feira(?: passada)?\\b| passad[ao]\\b|(?=[?.! ]*$))").exec(t)) && /\b(tod[ao]|cada|para|pra|pro) $/.test(t.slice(0, m.index))) return null;
    if (m || (m = new RegExp("^" + DIA_SEMANA + "(?= (?:eu )?(?:ganhei|recebi|faturei|fiz|vendi|gastei|paguei|comprei)\\b)").exec(t)))
      return pronto(somaDias(hoje, -(((hoje.getDay() - DIAS.indexOf(m[1]) + 7) % 7) || 7)), m);
    return null;
  }

  // "de 01/12 a 10/12", "do dia 1 ao dia 10", "entre 5 e 20 de novembro", "de outubro a dezembro": { inicio, fim, nome } ou null
  function lerIntervalo(t, hoje) {
    const a = hoje.getFullYear(), x = dataParaTexto, pronto = (i, f) => ({ inicio: x(i), fim: x(f), nome: "de " + formatarData(x(i)) + " a " + formatarData(x(f)) });
    const semana = new RegExp("\\b(?:de |da )?" + DIA_SEMANA + "(?:[- ]feira)? (?:a|ate|ate a) " + DIA_SEMANA + "\\b").exec(t);
    if (semana && semana[1] !== semana[2]) {      // "de segunda a sexta": a última que já começou, ou a da semana passada
      const s = DIAS.indexOf(semana[1]), i = /\bsemana passada\b/.test(t) ? somaDias(hoje, -((hoje.getDay() + 6) % 7) - 7 + (s + 6) % 7) : somaDias(hoje, -((hoje.getDay() - s + 7) % 7));
      return pronto(i, somaDias(i, (DIAS.indexOf(semana[2]) - s + 7) % 7));
    }
    const deAno = Number((/\bde (\d{4})\b/.exec(t) || [])[1]) || (/\bano passado\b/.test(t) ? a - 1 : 0);
    let m = new RegExp("\\b(?:de|entre) " + MES + " (?:a|ate|e) " + MES + "\\b").exec(t);
    if (m) {
      const i = MESES.indexOf(m[1]), f = MESES.indexOf(m[2]), ano = deAno || (f > hoje.getMonth() ? a - 1 : a);
      return pronto(new Date(i > f ? ano - 1 : ano, i, 1), new Date(ano, f + 1, 0));
    }
    const D = "(\\d{1,2})[o°]?(?:\\/(\\d{1,2})(?:\\/(\\d{4}))?)?";
    m = new RegExp("\\b(?:de|do|entre|dias?)( (?:os? )?dias?)? " + D + " (?:a|ao|ate|e)(?: o)?( dia)? " + D + "(?: de " + MES + ")?(?![\\d/])").exec(t);
    if (!m || !(/^dia/.test(m[0]) || m[1] || m[5] || m[3] || m[7] || m[9])) return null;      // "de 10 a 20 reais" não é data
    const mesF = m[9] ? MESES.indexOf(m[9]) : m[7] ? Number(m[7]) - 1 : m[3] ? Number(m[3]) - 1 : hoje.getMonth(), mesI = m[3] ? Number(m[3]) - 1 : mesF, diaI = Number(m[2]), diaF = Number(m[6]);
    if (mesI > 11 || mesF > 11) return null;
    const certo = (ano, mes, dia) => { const d = new Date(ano, mes, dia); return d.getDate() === dia ? d : null; };
    const vira = mesI > mesF || (mesI === mesF && diaI > diaF);
    if (!m[3] && !m[7] && !m[9] && !deAno) {      // "do dia 20 ao dia 31", sem mês: a última vez que começou. Em janeiro, é dezembro, não janeiro do ano passado
      for (let n = 0; n < 4; n++) {
        const i = certo(a, hoje.getMonth() - n - (vira ? 1 : 0), diaI), f = certo(a, hoje.getMonth() - n, diaF);
        if (i && f && i <= hoje) return pronto(i, f);
      }
      return null;
    }
    let anoF = Number(m[8]) || deAno || a;
    if (!m[8] && !deAno && new Date(mesI > mesF ? anoF - 1 : anoF, mesI, diaI) > hoje) anoF -= 1;      // vale o começo: "de 20/12 a 05/01" no dia 3 de janeiro já começou
    const f = certo(anoF, mesF, diaF);
    const i = m[4] ? certo(Number(m[4]), mesI, diaI) : !vira ? certo(anoF, mesI, diaI) : m[3] ? certo(anoF - 1, mesI, diaI) : certo(anoF, mesI - 1, diaI);
    return i && f && i <= f ? pronto(i, f) : null;
  }

  // Fim de semana, quinzena, bimestre, trimestre e semestre: { inicio, fim, nome } ou null
  function lerParte(t, hoje) {
    const a = hoje.getFullYear(), mesHoje = hoje.getMonth(), x = dataParaTexto, passou = /\b(passad[ao]|anterior|ultim[ao])\b/.test(t.replace(/\b(ano|mes) (passado|anterior)\b/g, ""));
    if (/\b(fim|final) de semana\b/.test(t)) {
      const desdeSabado = (hoje.getDay() + 1) % 7, s = somaDias(hoje, -desdeSabado - (passou && desdeSabado < 2 ? 7 : 0));      // o último que já começou
      return { inicio: x(s), fim: x(somaDias(s, 1)), nome: "no fim de semana de " + formatarData(x(s)).slice(0, 5) + " e " + formatarData(x(somaDias(s, 1))).slice(0, 5) };
    }
    const m = /\b(?:(primeir[ao]|segund[ao]|terceir[ao]|quart[ao]|[1-6])[ao°º]? )?(quinzena|bimestre|trimestre|semestre)\b/.exec(t);
    if (!m) return null;
    const ordem = !m[1] ? 0 : Number(m[1]) || { p: 1, s: 2, t: 3, q: 4 }[m[1][0]], anoDito = Number((/\b(20\d{2})\b/.exec(t) || [])[1]) || (/\bano (passado|anterior)\b/.test(t) ? a - 1 : 0);
    if (m[2] === "quinzena") {
      const citado = new RegExp("\\b" + MES + "\\b").exec(t), n = citado ? MESES.indexOf(citado[1]) : mesHoje - (/\bmes (passado|anterior)\b/.test(t) ? 1 : 0);
      let ano = anoDito || (n > mesHoje ? a - 1 : a), q = ordem || (hoje.getDate() > 15 ? 2 : 1), mes = n;
      if (ordem > 2) return null;
      if (!ordem && passou) { if (q === 2) q = 1; else { q = 2; mes--; } }
      else if (!citado && mes === mesHoje && !anoDito && q === 2 && hoje.getDate() < 16) mes--;      // a segunda quinzena deste mês ainda não chegou
      const i = new Date(ano, mes, q === 1 ? 1 : 16), f = q === 1 ? new Date(ano, mes, 15) : new Date(ano, mes + 1, 0);
      return { inicio: x(i), fim: x(f), nome: "de " + formatarData(x(i)) + " a " + formatarData(x(f)) };
    }
    const tamanho = { b: 2, t: 3, s: 6 }[m[2][0]];
    if (ordem > 12 / tamanho) return null;
    const atual = Math.floor(mesHoje / tamanho), parte = ordem ? ordem - 1 : atual - (passou ? 1 : 0), ano = anoDito || (parte > atual ? a - 1 : a);
    const i = new Date(ano, parte * tamanho, 1), f = new Date(ano, (parte + 1) * tamanho, 0);
    return { inicio: x(i), fim: x(f), nome: "de " + formatarData(x(i)) + " a " + formatarData(x(f)) };
  }

  // Período de uma pergunta. Sem período na frase: este mês
  function lerPeriodo(t, hoje) {
    const [, semana, mes] = obterPeriodos(hoje), a = hoje.getFullYear(), x = dataParaTexto;
    let m;
    const doMes = (ano, n, nome) => ({ inicio: x(new Date(ano, n, 1)), fim: x(new Date(ano, n + 1, 0)), nome });
    if ((m = /\bdesde (?:o |a )?(.+)$/.exec(t))) {
      const resto = m[1].replace(/ ate (hoje|agora)\b/, ""), comeco = /^(comeco|inicio)\b/.test(resto);
      const q = comeco && !/\b(ano|mes|semana)\b/.test(resto) ? null : lerPeriodo(comeco ? resto.replace(/^(comeco|inicio) d(o|a|est[ea]|ess[ea]) /, "este ") : resto, hoje);
      return !q || q.padrao || !q.inicio ? { inicio: "", fim: "", nome: "desde o começo" } : { inicio: q.inicio, fim: x(hoje), nome: "desde " + formatarData(q.inicio) };
    }
    const intervalo = lerIntervalo(t, hoje);
    if (intervalo) return intervalo;
    const parte = lerParte(t, hoje);
    if (parte) return parte;
    if ((m = /\b(?:ha|faz) (\d{1,2}|[a-z]+) (mes|meses|anos?)\b|\b(\d{1,2}|[a-z]+) (mes|meses|anos?) atras\b/.exec(t))) {      // "há 2 meses": o mês de dois meses atrás
      const n = Number(m[1] || m[3]) || QUANTOS[m[1] || m[3]] || 0;
      if (n && (m[2] || m[4])[0] === "a") return { inicio: (a - n) + "-01-01", fim: (a - n) + "-12-31", nome: "em " + (a - n) };
      if (n) { const d = new Date(a, hoje.getMonth() - n, 1); return doMes(d.getFullYear(), d.getMonth(), "em " + NOME_MES(d.getMonth()) + (d.getFullYear() === a ? "" : " de " + d.getFullYear())); }
    }
    const doDia = (d) => ({ inicio: d.data, fim: d.data, nome: d.trecho === "hoje" || d.trecho === "ontem" || d.trecho === "anteontem" ? d.trecho : "em " + formatarData(d.data) });
    if (/\b(passad[ao]|retrasad[ao]|anterior)\b/.test(t)) { const d = lerDia(t, hoje); if (d) return doDia(d); }      // "dia 5 do mês passado": o dia vale mais que o mês
    if (/\bsemana retrasada\b/.test(t)) { const [p, q, r] = semana.inicio.split("-").map(Number), s = new Date(p, q - 1, r); return { inicio: x(somaDias(s, -14)), fim: x(somaDias(s, -8)), nome: "na semana retrasada" }; }
    if (/\bmes retrasado\b/.test(t)) return doMes(a, hoje.getMonth() - 2, "no mês retrasado");
    if (/\b(semana passada|ultima semana|semana anterior)\b/.test(t)) { const [p, q, r] = semana.inicio.split("-").map(Number), s = new Date(p, q - 1, r); return { inicio: x(somaDias(s, -7)), fim: x(somaDias(s, -1)), nome: "na semana passada" }; }
    if (/\b(mes passado|ultimo mes|mes anterior)\b/.test(t)) return doMes(a, hoje.getMonth() - 1, "no mês passado");
    const citado = new RegExp("\\b" + MES + "\\b(?:(?: de |\\/| )(\\d{4})\\b)?").exec(t);
    if (/\bano retrasado\b/.test(t)) return citado ? doMes(a - 2, MESES.indexOf(citado[1]), "em " + NOME_MES(MESES.indexOf(citado[1])) + " de " + (a - 2)) : { inicio: (a - 2) + "-01-01", fim: (a - 2) + "-12-31", nome: "em " + (a - 2) };
    if (/\bano (passado|anterior)\b|\bultimo ano\b/.test(t)) return citado ? doMes(a - 1, MESES.indexOf(citado[1]), "em " + NOME_MES(MESES.indexOf(citado[1])) + " de " + (a - 1)) : { inicio: (a - 1) + "-01-01", fim: (a - 1) + "-12-31", nome: "no ano passado" };
    if ((m = /\bultim[ao]s (\d{1,3}|[a-z]+) (dias?|semanas?|mes|meses|anos?)\b/.exec(t))) {
      const n = Number(m[1]) || QUANTOS[m[1]] || 0, u = m[2][0];      // meses: contando com este, como nos relatórios
      if (n > 1 || (n === 1 && u === "d")) return { inicio: x(u === "d" ? somaDias(hoje, 1 - n) : u === "s" ? somaDias(hoje, 1 - 7 * n) : u === "m" ? new Date(a, hoje.getMonth() - n + 1, 1) : new Date(a - n, hoje.getMonth(), hoje.getDate() + 1)), fim: x(hoje), nome: (u === "s" ? "nas últimas " : "nos últimos ") + n + " " + (u === "m" ? "meses" : m[2]) };
    }
    if (/\bsemana\b/.test(t)) return { inicio: semana.inicio, fim: semana.fim, nome: "nesta semana" };
    const dia = lerDia(t, hoje);
    if (dia) return doDia(dia);
    if ((m = /(?:^|[^\d/])(\d{1,2})\/(20\d{2})\b/.exec(t)) && Number(m[1]) >= 1 && Number(m[1]) <= 12) return doMes(Number(m[2]), Number(m[1]) - 1, "em " + NOME_MES(Number(m[1]) - 1) + " de " + m[2]);
    if (citado) {
      const n = MESES.indexOf(citado[1]), ano = citado[2] ? Number(citado[2]) : n > hoje.getMonth() ? a - 1 : a;
      return doMes(ano, n, "em " + NOME_MES(n) + (ano === a ? "" : " de " + ano));
    }
    if ((m = /\b(?:em|de|ano) (20\d{2})\b/.exec(t)) && Number(m[1]) <= a) return { inicio: m[1] + "-01-01", fim: m[1] + "-12-31", nome: Number(m[1]) === a ? "neste ano" : "em " + m[1] };
    if (/\b(este|esse|deste|desse|neste|nesse|no|do) ano\b/.test(t)) return { inicio: a + "-01-01", fim: a + "-12-31", nome: "neste ano" };
    if (/\b(ao todo|no total|desde o (comeco|inicio)|ate hoje|sempre)\b/.test(t)) return { inicio: "", fim: "", nome: "desde o começo" };
    return { inicio: mes.inicio, fim: mes.fim, nome: "neste mês", padrao: !/\bmes\b/.test(t) };
  }

  /* ---------- 2. Categorias ---------- */

  const PISTAS = {
    ganho: [["99Food", /\b99 ?food\b/], ["Uber Eats", /\buber ?eats\b/], ["iFood", /\bi ?food\b/], ["Zé Delivery", /\b(ze delivery|zé|no ze|do ze|pelo ze)\b/], ["99", /\b(no|na|do|da|pelo|pela|app|com o|com a) 99( ?pop)?\b|\b99 ?pop\b/], ["Uber", /\buber\b/],
      ["Táxi", /\btaxi\b/], ["Gorjeta", /\b(gorjetas?|caixinha)\b/], ["Entrega particular", /\bentregas?\b/], ["Corrida particular", /\b(corridas?|viage(m|ns))\b/],
      ["Pacote ou plano de cliente", /\bpacotes?\b/], ["Venda de produto", /\b(vend(a|as|i|eu)|produtos?)\b/], ["Serviço prestado", /\b(servicos?|cortes?|cabelos?|barbas?|unhas?|faxinas?|manicure|sobrancelhas?|atendimentos?|clientes?|fretes?|diarias?|obras?|reformas?|consertos?|instalac(ao|oes)|pinturas?|montage(m|ns)|aulas?|ensaios?|massage(m|ns)|tatuage(m|ns)|empreitadas?|mao de obra)\b/]],
    despesa: [["Financiamento do veículo", /\b(financiamento|(parcela|prestacao) (do|da) (carro|moto|veiculo))\b/], ["Alimentação (casa)", /\b(mercado|supermercado|feira|acougue|padaria|compras? (de|da|do) casa)\b/],
      ["Alimentação", /\b(almoco|almocei|lanches?|marmitas?|janta|jantar|jantei|cafe|comida|refeicao|agua mineral|alimentacao)\b/], ["Moradia", /\b(aluguel|condominio|iptu|moradia)\b/], ["Água", /\bagua\b/], ["Energia", /\b(luz|energia)\b/],
      ["Internet", /\b(internet|wi-?fi)\b/], ["Gás", /\bgas\b/], ["Telefone", /\b(telefone|celular|recarga|chip)\b/], ["Assinaturas e serviços", /\b(assinaturas?|netflix|spotify|streaming)\b/],
      ["Saúde", /\b(saude|farmacia|remedios?|medic[oa]|dentista|exames?|consulta)\b/], ["Educação", /\b(educacao|escola|cursos?|faculdade|livros?|material escolar)\b/],
      ["Compras pessoais", /\b(roupas?|sapatos?|tenis|presentes?|compras pessoais)\b/], ["Lazer", /\b(lazer|cinema|bar|cerveja|festa|passeio|viagem|jogos?)\b/]]
  };
  const DO_VEICULO = [["Combustível", /\b(gasolina|etanol|alcool|diesel|gnv|combustivel|abasteci(mento)?|posto)\b|\b(coloquei|botei) \d+([.,]\d+)? ?(l|litros?)\b(?! de )/], ["Manutenção", /\b(manutencao|oleo|pneus?|oficina|mecanico|revisao|freios?|lavagem|corrente da moto)\b/],
    ["Pedágio", /\bpedagios?\b/], ["Multa", /\bmultas?\b/], ["Documentação/IPVA", /\b(ipva|licenciamento|documentacao|seguro (do|da) (carro|moto))\b/], ["Aluguel do veículo", /\baluguel (do|da) (carro|moto|veiculo)\b/]];
  const achar = (lista, t) => (lista.find(([, r]) => r.test(t)) || [""])[0];
  const categoriasDoCartao = (tipo) => CATEGORIAS[tipo].filter((c) => tipo === "ganho" || !soPelaGaragem(c));
  // Sem a Garagem no perfil, o gasto com o veículo é uma despesa comum
  const categoriaDaFrase = (tipo, t) => { const v = tipo === "despesa" && !moduloAtivo("garagem") ? achar(DO_VEICULO, t) : ""; return v === "Manutenção" ? "Manutenção veicular" : v || achar(PISTAS[tipo], t) || (tipo === "despesa" && /\bpedi .*\bi ?food\b|\b(pizzas?|acai|hamburguer|salgados?|delivery)\b/.test(t) ? "Alimentação" : ""); };

  /* ---------- 3. Registrar por frase ---------- */

  const VERBOS = { ganho: /\b(ganhei|recebi|faturei|fiz|vendi|entrou|entraram|caiu|caiu na conta|tirei|ganho|ganhos|recebimento)\b/, despesa: /\b(gastei|paguei|comprei|saiu|abasteci|almocei|jantei|despesa|gasto|coloquei|botei|deixei)\b/ };
  const PERGUNTA = /\?|\b(quanto|quantos|quantas|qual|quais|quando|quem|onde|como|sera|mostra|mostre|me diz|me diga|resumo|compara|comparar|tenho|que (dia|mes|semana|hora))\b/;

  // Valores em reais citados na frase, sem datas, nomes de aplicativo e quantidades ("10 corridas", "5 litros", "3x")
  function lerValores(t, dia) {
    let s = semDia(t, dia);
    s = s.replace(/\b\d{1,2}(?::\d{2}|h\d{2})(?!\d)|\b\d{1,2}[o\u00ba\u00b0\u00aa](?![a-z])/g, " ");      // "às 15:30", "13º"
    s = s.replace(/\bdia \d{1,2}\b|\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " ").replace(/\b(no|na|do|da|pelo|pela|app|com o|com a) 99( ?pop)?\b(?![.,]\d)|\b99 ?(food|pop)\b/g, " ");
    const lista = [];
    const re = /(r\$ ?|menos |-)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d.,]*\d)( ?mil\b)?( ?(?:reais|real|conto|contos|pila|pilas)\b)?(?: ?(x|vezes|km|quilometros?|l|litros?|h|horas?|min|minutos?|dias?|corridas?|entregas?|viagens|cortes?|servicos?|clientes?|parcelas?|%|unidades?)(?![a-z]))?/g;
    for (let m; (m = re.exec(s));) {
      const dinheiro = Boolean((m[1] && m[1][0] === "r") || m[4] || /\bpor $/.test(s.slice(0, m.index)));
      if (m[5] && !dinheiro) continue;
      const antes = s.slice(0, m.index), depois = s.slice(re.lastIndex);
      if (!dinheiro && /\bcom $/.test(antes) && /^ (?!reais|real\b)[a-z]{3,}/.test(depois)) continue;      // "ganhei 1500 com 3 faxinas"
      const bruto = /\.\d{3}/.test(m[2]) ? m[2].replace(/\./g, "").replace(",", ".") : m[2].replace(",", ".");
      const valor = arred(Number(bruto) * (m[3] ? 1000 : 1));
      if (valor > 0 && valor < 1e7) lista.push({ valor, dinheiro, junto: /\be $/.test(antes) && /^ (de|do|da|no|na|em)\b/.test(depois) });      // "20 reais de gorjeta e 50 de entrega": são dois valores
    }
    const claros = lista.some((x) => x.dinheiro) ? lista.filter((x) => x.dinheiro || x.junto) : [];      // "30 no iFood e 20 na Uber": nenhum diz "reais", valem os dois
    return (claros.length ? claros : lista).map((x) => x.valor);
  }

  // "3 cortes de 40", "2 bolos a 30 cada": o ganho é a conta feita, e não o preço de um
  const PRECO_VEZES = new RegExp("\\b(\\d{1,3}|" + Object.keys(QUANTOS).join("|") + ") (?!reais|real|contos?|pilas?|mil\\b)[a-z]{3,}(?: [a-z]{2,}){0,3} (de|a|por) (?:r\\$ ?)?(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?![\\d.,/]*\\d)( ?mil\\b)?(?: (?:reais|conto|contos|pila))?( cada)?(?! ?(?:km|l|litros?|h|horas?|min|minutos?|dias?|%)\\b)");
  function precoVezesQuantidade(t) {
    const x = /\b(\d{1,2}) ?(?:x|vezes) (?:de )?(?:r\$ ?)?(\d+(?:[.,]\d{1,2})?)(?![\d.,]*\d)/.exec(t);      // "recebi 2x de 150"
    if (x && (t.match(/\d+(?:[.,]\d+)*/g) || []).length === 2) return arred(Number(x[1]) * Number(x[2].replace(",", ".")));
    const m = PRECO_VEZES.exec(t);
    const n = m ? Number(m[1]) || QUANTOS[m[1]] || 0 : 0;
    if (n < 2 || /r\$ ?$/.test(t.slice(0, m.index)) || (m[2] === "por" && !m[5])) return 0;      // "3 pomadas por 90": 90 é o total
    if ((t.match(/\d+(?:[.,]\d+)*/g) || []).length > (/^\d/.test(m[1]) ? 2 : 1)) return 0;      // há outro número na frase: não arrisca
    const preco = /\.\d{3}/.test(m[3]) ? m[3].replace(/\./g, "").replace(",", ".") : m[3].replace(",", ".");
    return arred(n * Number(preco) * (m[4] ? 1000 : 1));
  }
  // "paguei 3 parcelas de 100", "comprei 2 pizzas a 45 cada": o gasto é a conta feita. "em 3 parcelas", "a 2 parcela" e "2 sacos de 5 kg" não são
  function gastoVezesQuantidade(t) {
    const m = PRECO_VEZES.exec(t);
    if (!m || /\b(a|na|da|em|minha) $/.test(t.slice(0, m.index)) || / (parcela|prestacao)\b/.test(m[0]) || /^ ?(kg|quilos?|g|gramas?|ml|cm|m|metros?|unidades?|pessoas?)\b/.test(t.slice(m.index + m[0].length))) return 0;
    return precoVezesQuantidade(t);
  }
  const raiz = (w) => w.replace(/(?:oes|aes)$/, "ao").replace(/s$/, "");
  const temNome = (t, nome) => { const na = new Set(t.split(/[^a-z0-9]+/).map(raiz)), dele = limpar(nome).split(/[^a-z0-9]+/).filter((w) => w.length > 2).map(raiz); return dele.length > 0 && dele.every((w) => na.has(w)); };
  // Comissão paga e produto do estoque têm registro próprio: lançados soltos no Financeiro, sairiam do lucro duas vezes
  function registroDeServicos(t, tipo) {
    if (!moduloAtivo("servicos")) return null;
    if (tipo === "despesa" && /\bcomiss(ao|oes)\b/.test(t) && podePagarComissao()) return { texto: "Pagamento de comissão é registrado em Serviços, na parte Comissões. Assim ele sai do que você deve ao profissional e não desconta do lucro duas vezes.", links: [["Abrir Serviços", "#/servicos"]] };
    const p = /\b(comprei|compra|vendi|venda)\b/.test(t) && recursoLiberado("produtos") ? ativosDe("produtos").find((x) => temNome(t, x.nome)) : null;
    return p ? { texto: (tipo === "ganho" ? "A venda" : "A compra") + " de " + p.nome + " é registrada em Serviços, na parte Produtos e materiais. Assim o estoque e o lucro ficam certos.", links: [["Abrir Serviços", "#/servicos"]] } : null;
  }
  const podePagarComissao = () => recursoLiberado("comissoes") && calcularComissoes().length > 0;

  // Só valem com um número na frase e sem outro verbo: "me pagaram 150", "pedi pizza 45", "dei 20 de gorjeta"
  const SO_COM_VALOR = { ganho: /\b(me pagaram|me pagou|pagaram)\b/, despesa: /\bpeguei (?:um |uma |o |a )?(?:uber|99 ?pop|taxi)\b|\bpedi (?:um |uma )?(?:i ?food|99|uber|taxi|lanches?|comida|pizzas?|marmitas?|almoco|janta|acai|hamburguer|delivery)\b|\bdei (?:r\$ ?)?[\d.,]+ (?:reais |conto )?(?:de (?:gorjeta|caixinha|presente)|pr[oa]|para|ao?)\b/ };
  function lerRegistro(original, hoje) {
    let t = falado(limpar(original));
    if (PERGUNTA.test(t)) return null;
    if (!lerValores(t, lerDia(t, hoje)).length || /\d mil e [a-z]/.test(t)) t = porExtenso(t);
    const temValor = lerValores(t, lerDia(t, hoje)).length > 0, forte = VERBOS.ganho.test(t) || VERBOS.despesa.test(t);
    const verbo = (tipo) => VERBOS[tipo].exec(t) || (!forte && temValor ? SO_COM_VALOR[tipo].exec(t) : null), ganho = verbo("ganho"), despesa = verbo("despesa");
    if (!temValor && /^(meus? |os |as |minhas? )?(ganhos?|gastos?|despesas?|recebimentos?)\b/.test(t)) return null;      // "ganhos de hoje" é pergunta
    if (!temValor && /\b(maior(es)?|menor(es)?|total|media|ultim[ao]s?) (d[eoa]s? |meus? |minhas? )*(ganhos?|gastos?|despesas?|recebimentos?)\b/.test(t)) return null;      // "maior gasto do mês passado" também
    if (temValor && /\b(tirei|coloquei|botei|deixei|entrou|entraram|saiu|caiu)\b.*\bcofrinho\b/.test(t) && !/\b(ganhei|recebi|faturei|fiz|vendi|gastei|paguei|comprei)\b/.test(t)) return { proprio: { texto: "Guardar ou retirar do Cofrinho não é ganho nem gasto. Isso você faz no próprio Cofrinho, no objetivo.", links: [["Abrir o Cofrinho", "#/cofrinho"]] } };
    if (temValor && /\b(tirei|retirei|saquei)\b.*\b((pra|para) (mim|uso proprio)|d[oe] caixa)\b/.test(t) && !/\b(ganhei|recebi|faturei|vendi|gastei|paguei|comprei)\b/.test(t)) return { proprio: { texto: "Tirar dinheiro para você não é ganho nem despesa: o lucro continua o mesmo. Registre quando gastar, por exemplo: \"Gastei 50 no mercado\"." } };
    if (!ganho && !despesa) {      // frase curta sem verbo: "iFood 120", "almoço 25"
      const c = achar(PISTAS.ganho, t), d = achar(DO_VEICULO, t) || achar(PISTAS.despesa, t);
      if (Boolean(c) === Boolean(d) || t.split(" ").length > 6 || !lerValores(t, lerDia(t, hoje)).length) return null;
      return lerRegistro((c ? "ganhei " : "gastei ") + original.replace(/^\s*[-+]\s*/, ""), hoje);
    }
    const tipo = ganho && despesa ? (ganho.index < despesa.index ? "ganho" : "despesa") : ganho ? "ganho" : "despesa";
    const dia = lerDia(t, hoje), valores = lerValores(t, dia), data = dia ? dia.data : dataParaTexto(hoje);
    if (/\b(nao|nunca) (ganhei|recebi|gastei|paguei|comprei|fiz)\b/.test(t)) return null;
    if (tipo === "despesa" && moduloAtivo("garagem")) { const v = achar(DO_VEICULO, t); if (v && !/\bfinanciamento\b/.test(t)) return { garagem: v, valor: valores[0] || 0 }; }
    const proprio = ganho && despesa ? null : registroDeServicos(t, tipo);
    if (proprio) return { proprio };
    if (ganho && despesa && valores.length > 1) return { muitos: true };
    if (!dia && /\b(no|na) (carnaval|pascoa|feriado|black friday|dia d[aeo]s? (maes|pais|criancas|namorados|trabalho|trabalhador))\b|\bdia \d|\b\d{1,2}\/\d|\b(semana|mes|ano) (passad[ao]|retrasad[ao]|anterior)\b|\b(no|nes[st]e|es[st]e) (fim|final) de semana\b/.test(t.replace(/\bd[oa] (semana|mes|ano) \w+/g, ""))) return { semData: true };      // "a luz do mês passado" pode ter sido paga hoje
    const mesDito = dia ? null : new RegExp("\\b(?:em|no mes de) " + MES + "\\b").exec(t);
    if (mesDito && MESES.indexOf(mesDito[1]) !== hoje.getMonth() && !/\bvenc/.test(t)) return { semData: true };      // "ganhei 3000 em dezembro": sem perguntar o dia, entraria com a data de hoje
    const conta = tipo === "ganho" ? precoVezesQuantidade(semDia(t, dia)) : gastoVezesQuantidade(semDia(t, dia));
    if (conta > 0 && conta < 1e7 && data <= dataParaTexto(hoje)) return { rascunho: { tipo, valor: conta, categoria: categoriaDaFrase(tipo, t), descricao: "", data } };
    if (!valores.length) return { semValor: true, tipo };
    if (new Set(valores).size > 1) return { muitos: true };
    if (data > dataParaTexto(hoje)) return { futuro: true };
    return { rascunho: { tipo, valor: valores[0], categoria: categoriaDaFrase(tipo, t), descricao: "", data } };
  }

  /* ---------- 4. Perguntas ---------- */

  const linha = (nome, valor, classe) => ({ nome, valor, classe });
  const reais = (v) => formatarMoeda(arred(v));
  const noPeriodo = (p) => doLucro().filter((m) => (!p.inicio || m.data >= p.inicio) && (!p.fim || m.data <= p.fim));
  function porCategoria(p, quais) {
    const mapa = new Map();
    noPeriodo(p).filter(quais).forEach((m) => mapa.set(m.categoria || "Outros", arred((mapa.get(m.categoria || "Outros") || 0) + m.valor)));
    return [...mapa].sort((a, b) => b[1] - a[1]);
  }
  const vazioEm = (p) => ({ texto: "Não encontrei nenhum registro " + p.nome + ".", links: [["Registrar no Financeiro", "#/financeiro"]] });

  function responderCategoria(nome, tipo, p) {
    const lista = noPeriodo(p).filter((m) => m.tipo === tipo && m.categoria === nome), total = arred(lista.reduce((s, m) => s + m.valor, 0));
    if (!lista.length) return { texto: "Não encontrei " + (tipo === "ganho" ? "ganhos" : "gastos") + " em " + nome + " " + p.nome + "." };
    return { texto: "Você " + (tipo === "ganho" ? "ganhou " : "gastou ") + reais(total) + " em " + nome + " " + p.nome + ", em " + lista.length + (lista.length === 1 ? " registro." : " registros.") };
  }
  function responderMetas(porDia) {      // porDia: "quanto preciso ganhar por dia?", a mesma conta do Início
    const agora = new Date(), [, semana, mes] = obterPeriodos(agora), linhas = [], frases = [], dias = { semana: 7 - ((agora.getDay() + 6) % 7), "mês": new Date(agora.getFullYear(), agora.getMonth() + 1, 0).getDate() - agora.getDate() + 1 };
    [[metaSemanal, semana, "semana"], [metaMensal, mes, "mês"]].forEach(([meta, p, nome]) => {
      if (!(meta > 0)) return;
      const lucro = calcularTotais(p.inicio, p.fim).lucro, falta = arred(meta - lucro);
      linhas.push(linha("Meta " + (nome === "mês" ? "do mês" : "da semana"), reais(meta)), linha("Lucro " + (nome === "mês" ? "do mês" : "da semana"), reais(lucro), lucro < 0 ? "d" : "g"));
      if (porDia && falta > 0) return frases.push("Para a meta " + (nome === "mês" ? "do mês" : "da semana") + ", cerca de " + reais(falta / dias[nome]) + (dias[nome] === 1 ? " de lucro hoje, o último dia." : " de lucro por dia nos próximos " + dias[nome] + " dias."));
      frases.push(falta > 0 ? "Faltam " + reais(falta) + " para a meta " + (nome === "mês" ? "do mês" : "da semana") + "." : "Você já bateu a meta " + (nome === "mês" ? "do mês" : "da semana") + "!");
    });
    return frases.length ? { texto: frases.join(" "), linhas } : { texto: "Você ainda não definiu uma meta. Dá para criar a da semana ou a do mês no Início.", links: [["Ir para o Início", "#/inicio"]] };
  }
  function responderAReceber() {
    const devem = atendimentosAReceber(), fontes = totalAReceberDasFontes(), atend = arred(devem.reduce((s, a) => s + a.valor, 0));
    if (!devem.length && !(fontes > 0)) return { texto: "Não há nada marcado como a receber agora." };
    const mapa = new Map(), donos = new Map(opcoesDeCliente());      // dois clientes com o mesmo nome não se somam
    devem.forEach((a) => { const n = donos.get(a.clienteId) || a.nome; mapa.set(n, arred((mapa.get(n) || 0) + a.valor)); });
    const nomes = [...mapa].sort((a, b) => b[1] - a[1]), linhas = nomes.slice(0, 6).map(([n, v]) => linha(n, reais(v)));
    if (nomes.length > 6) linhas.push(linha("Outros", reais(nomes.slice(6).reduce((s, x) => s + x[1], 0))));
    if (fontes > 0) linhas.push(linha("Locais e aplicativos", reais(fontes)));
    return { texto: "Você tem " + reais(atend + fontes) + " a receber.", linhas, links: [["Abrir Recebimentos", "#/recebimentos"]] };
  }
  // "dia 5", "05/01", "dia 10 de fevereiro": na agenda vale o próximo que vem. { data } | { erro } | null, se a frase não cita um dia
  function diaDaFrente(t, hoje) {
    const m = new RegExp("\\bdia (\\d{1,2})[o°]?(?:\\/(\\d{1,2})| de " + MES + ")?(?![\\d/])|\\b(\\d{1,2})\\/(\\d{1,2})(?![\\d/])").exec(t);
    if (!m) return null;
    const dia = Number(m[1] || m[4]), dito = m[3] ? MESES.indexOf(m[3]) : m[2] || m[5] ? Number(m[2] || m[5]) - 1 : -1, hojeZero = somaDias(hoje, 0);
    if (dito > 11 || (dito < 0 && (m[2] || m[5]))) return { erro: true };
    for (let n = 0; n < 12; n++) {
      const d = dito < 0 ? new Date(hoje.getFullYear(), hoje.getMonth() + n, dia) : new Date(hoje.getFullYear() + n, dito, dia);
      if (d.getDate() === dia && d >= hojeZero) return { data: d };
    }
    return { erro: true };
  }
  // Agenda: hoje, amanhã, depois de amanhã, a semana, a semana que vem, um dia do mês ou um dia da semana que vem pela frente
  function responderAgenda(t, hoje) {
    if (!moduloAtivo("servicos")) return { texto: "A Agenda aparece quando o módulo Serviços está ligado no seu perfil.", links: [["Abrir o perfil", "#/conta"]] };
    const aberto = [["Abrir a Agenda", "#/agenda"]], citado = diaDaFrente(t, hoje), vem = /\b(que vem|proxim[ao])\b/.test(t), semana = !citado && /\bsemana\b/.test(t), outra = semana && /\bsemana que vem\b|\bproxima semana\b/.test(t), nomeDia = DIAS.findIndex((d) => new RegExp("\\b" + d + "\\b").test(t));
    if (citado && citado.erro) return { texto: "Não entendi a data. Escreva como \"dia 5\" ou \"05/12\".", links: aberto };
    if (!citado && !semana && nomeDia < 0 && !/\b(hoje|amanha)\b/.test(t) && /\bproxim[ao]s? (horario|compromisso|cliente|atendimento)s?\b/.test(t)) {      // "qual meu próximo horário?": pode não ser hoje
      const agora = dataParaTexto(hoje) + horaLocal(hoje.getTime()), futuros = extras.agenda.filter((h) => h.data + h.hora >= agora && horarioAberto(h)).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
      if (!futuros.length) return { texto: "Não há horário marcado daqui para a frente.", links: aberto };
      const nome = (h) => [nomeDoHorario(h), h.nome].filter(Boolean).join(", "), quandoE = (h) => (h.data === dataParaTexto(hoje) ? "hoje" : NOME_DIA[dataDoTexto(h.data).getDay()] + ", " + formatarData(h.data).slice(0, 5)) + ", às " + h.hora;
      return { texto: "Seu próximo horário é " + quandoE(futuros[0]) + ": " + nome(futuros[0]) + ".", linhas: futuros.slice(1, 5).map((h) => linha(formatarData(h.data).slice(0, 5) + " " + h.hora + ", " + (nomeDoHorario(h) || h.nome), reais(h.preco))), links: aberto };
    }
    const passos = citado ? Math.round((citado.data - somaDias(hoje, 0)) / 86400000) : /\bdepois de amanha\b/.test(t) ? 2 : /\bamanha\b/.test(t) ? 1 : nomeDia >= 0 && !/\bhoje\b/.test(t) ? (nomeDia - hoje.getDay() + 7) % 7 || (vem ? 7 : 0) : 0;
    const comeco = outra ? somaDias(hoje, 7 - ((hoje.getDay() + 6) % 7)) : semana ? hoje : somaDias(hoje, passos);      // a semana que vem começa na segunda
    const ini = dataParaTexto(comeco), fim = semana ? dataParaTexto(somaDias(comeco, 6)) : ini;
    const lista = extras.agenda.filter((h) => h.data >= ini && h.data <= fim && horarioAberto(h)).sort((a, b) => (a.data + a.hora).localeCompare(b.data + b.hora));
    const quando = outra ? "na semana que vem" : semana ? "nos próximos 7 dias" : passos === 0 ? "hoje" : passos === 1 ? "amanhã" : NOME_DIA[somaDias(hoje, passos).getDay()] + ", " + formatarData(ini).slice(0, 5);
    if (!lista.length) return { texto: "Não há horário em aberto " + quando + ".", links: aberto };
    const linhas = lista.slice(0, 8).map((h) => linha((semana ? formatarData(h.data).slice(0, 5) + " " : "") + h.hora + ", " + (nomeDoHorario(h) || h.nome), reais(h.preco)));
    if (lista.length > 8) linhas.push(linha("Outros", String(lista.length - 8)));
    return { texto: "Você tem " + lista.length + (lista.length === 1 ? " horário marcado " : " horários marcados ") + quando + ", com " + reais(lista.reduce((s, h) => s + h.preco, 0)) + " previstos.", linhas, links: aberto };
  }
  function responderOrcamentos() {
    const links = [["Abrir Ferramentas", "#/ferramentas"]], abertos = extras.orcamentos.filter((o) => o.situacao === "aberto" && !orcamentoAtendido(o));
    if (!abertos.length) return { texto: extras.orcamentos.length ? "Nenhum orçamento está esperando resposta." : "Você ainda não fez nenhum orçamento. Eles ficam em Ferramentas.", links };
    return { texto: abertos.length + (abertos.length === 1 ? " orçamento espera" : " orçamentos esperam") + " resposta, somando " + reais(abertos.reduce((s, o) => s + o.total, 0)) + ".", linhas: maisRecentes(abertos).slice(0, 8).map((o) => linha(o.nome + ", " + tituloDoOrcamento(o), reais(o.total))), links };
  }
  function responderContas(hoje) {
    if (!extras.contas.length) return { texto: "Você ainda não cadastrou contas que se repetem. Elas ficam no Financeiro.", links: [["Abrir o Financeiro", "#/financeiro"]] };
    const abertas = contasEmAberto(), dia = dataParaTexto(hoje);
    if (!abertas.length) return { texto: "Nenhuma conta em aberto até o fim deste mês." };
    const atrasadas = abertas.filter((x) => x.vence < dia).length;
    return { texto: "Você tem " + abertas.length + (abertas.length === 1 ? " conta em aberto" : " contas em aberto") + " até o fim do mês, somando " + reais(abertas.reduce((s, x) => s + x.conta.valor, 0)) + "."
      + (atrasadas ? " " + (atrasadas === 1 ? "Uma já venceu." : atrasadas + " já venceram.") : ""),
      linhas: abertas.slice(0, 8).map((x) => linha(x.conta.nome + ", " + (x.vence < dia ? "venceu " : "vence ") + formatarData(x.vence).slice(0, 5), reais(x.conta.valor), x.vence < dia ? "d" : "")), links: [["Abrir o Financeiro", "#/financeiro"]] };
  }
  function responderCofrinho() {
    const o = extras.objetivos;
    if (!o.length) return { texto: "Você ainda não criou um objetivo no Cofrinho.", links: [["Abrir o Cofrinho", "#/cofrinho"]] };
    return { texto: "Você já guardou " + reais(o.reduce((s, x) => s + x.guardado, 0)) + " no Cofrinho.", linhas: o.slice(0, 8).map((x) => linha(x.nome, reais(x.guardado) + " de " + reais(x.meta))), links: [["Abrir o Cofrinho", "#/cofrinho"]] };
  }
  // foco: "" = lucro; "pior" = menor lucro; "ganhos" e "gastos" = o dia em que mais entrou ou mais saiu
  function responderMelhorDia(p, foco = "") {
    const dias = new Map(), entra = { ganhos: (m) => m.tipo === "ganho", gastos: (m) => m.tipo !== "ganho" }[foco] || ((m) => !ehDespesaPessoal(m));
    noPeriodo(p).filter(entra).forEach((m) => { dias.set(m.data, arred((dias.get(m.data) || 0) + (m.tipo === "ganho" || foco === "gastos" ? m.valor : -m.valor))); });
    const ordem = [...dias].sort((a, b) => (foco === "pior" ? a[1] - b[1] : b[1] - a[1]));
    if (!ordem.length) return foco === "gastos" || foco === "ganhos" ? { texto: "Não encontrei " + foco + " " + p.nome + "." } : vazioEm(p);
    const [data, v] = ordem[0], quando = NOME_DIA[dataDoTexto(data).getDay()] + ", " + formatarData(data);
    return { texto: (foco === "ganhos" || foco === "gastos" ? "O dia em que você mais " + (foco === "ganhos" ? "ganhou " : "gastou ") + p.nome + " foi " + quando + ", com " + reais(v) : "Seu " + (foco || "melhor") + " dia " + p.nome + " foi " + quando + (v < 0 ? ", com prejuízo de " + reais(-v) : ", com lucro de " + reais(v))) + ".",
      linhas: ordem.slice(1, 3).map((x) => linha(formatarData(x[0]), reais(x[1]), foco === "gastos" || x[1] < 0 ? "d" : "g")) };
  }
  // A mesma conta do "Melhor dia da semana" do Desempenho, com tudo o que foi registrado
  function responderDiaDaSemana(pior) {
    const ordem = mediaPorDiaDaSemana().map((x, i) => ({ nome: NOME_DIA[i], n: x.n, media: x.n ? x.s / x.n : 0 })).filter((x) => x.n).sort((a, b) => (pior ? a.media - b.media : b.media - a.media));
    if (!ordem.length) return { texto: "Não encontrei nenhum registro para comparar.", links: [["Registrar no Financeiro", "#/financeiro"]] };
    return { texto: "Na média de tudo o que você registrou, seu " + (pior ? "pior" : "melhor") + " dia da semana é " + ordem[0].nome + ", com " + (ordem[0].media < 0 ? "prejuízo" : "lucro") + " de " + reais(Math.abs(ordem[0].media)) + ".", linhas: ordem.slice(1, 4).map((x) => linha(x.nome, reais(x.media), x.media < 0 ? "d" : "g")) };
  }
  // Melhor mês ou semana pelo lucro. Sem período na frase, olha tudo o que foi registrado
  function responderMelhorPeriodo(t, p) {
    const foco = /\bgast(ei|o|ando)\b/.test(t) ? "gastos" : /\b(ganhei|faturei|recebi)\b/.test(t) ? "ganhos" : "";
    if (foco) return responderPeriodoQueMais(t, p, foco);
    const pior = /\bpior/.test(t), qual = /\b(melhor|pior)(es)? (mes|meses)\b/.test(t) ? "mes" : "semana", grupos = agruparMovimentacoes(qual, p.padrao || (qual === "semana" && p.nome === "nesta semana") || p.nome === "neste mês" ? null : p);
    const ordem = Object.keys(grupos).map((k) => [k, arred(grupos[k].g - grupos[k].d)]).sort((x, y) => (pior ? x[1] - y[1] : y[1] - x[1]));
    if (!ordem.length) return { texto: "Não encontrei nenhum registro para comparar.", links: [["Registrar no Financeiro", "#/financeiro"]] };
    const nome = (k) => (qual === "mes" ? nomeDoMesHistorico(k).toLowerCase() : formatarData(k).slice(0, 5) + " a " + formatarData(dataParaTexto(somaDias(dataDoTexto(k), 6))));
    return { texto: (qual === "mes" ? "Seu " : "Sua ") + (pior ? "pior" : "melhor") + (qual === "mes" ? " mês foi " : " semana foi de ") + nome(ordem[0][0]) + (ordem[0][1] < 0 ? ", com prejuízo de " + reais(-ordem[0][1]) : ", com lucro de " + reais(ordem[0][1])) + ".", linhas: ordem.slice(1, 4).map(([k, v]) => linha(nome(k), reais(v), v < 0 ? "d" : "g")) };
  }
  // "qual mês gastei mais?", "em que semana ganhei menos?": só o que entrou, ou só o que saiu (trabalho e pessoal)
  function responderPeriodoQueMais(t, p, foco) {
    const menos = /\bmenos\b/.test(t), qual = /\b(mes|meses)\b/.test(t) ? "mes" : "semana", tudo = p.padrao || p.nome === "nesta semana" || p.nome === "neste mês", por = new Map();
    noPeriodo(tudo ? {} : p).filter((m) => (m.tipo === "ganho") === (foco === "ganhos")).forEach((m) => { const k = chaveGrupo(m.data, qual); por.set(k, arred((por.get(k) || 0) + m.valor)); });
    if (menos && por.size > 1) por.delete(chaveGrupo(dataParaTexto(new Date()), qual));      // o de agora ainda não acabou: seria sempre o menor
    const ordem = [...por].sort((a, b) => (menos ? a[1] - b[1] : b[1] - a[1]));
    if (!ordem.length) return { texto: "Não encontrei " + foco + " para comparar." };
    const nome = (k) => (qual === "mes" ? nomeDoMesHistorico(k).toLowerCase() : formatarData(k).slice(0, 5) + " a " + formatarData(dataParaTexto(somaDias(dataDoTexto(k), 6))));
    return { texto: (qual === "mes" ? "O mês em que você " : "A semana em que você ") + (menos ? "menos " : "mais ") + (foco === "ganhos" ? "ganhou" : "gastou") + (qual === "mes" ? " foi " : " foi de ") + nome(ordem[0][0]) + ", com " + reais(ordem[0][1]) + ".", linhas: ordem.slice(1, 4).map(([k, v]) => linha(nome(k), reais(v), foco === "ganhos" ? "g" : "d")) };
  }
  // Média por mês ou por semana: só os períodos que já terminaram, como na sugestão de meta do Início. A semana ou o mês de agora puxaria a média para baixo
  function responderMediaDoPeriodo(mensal, foco, hoje) {
    const primeira = movimentacoes.reduce((d, m) => (m.data < d ? m.data : d), "9999"), segunda = obterPeriodos(hoje)[1].inicio, achados = [];
    for (let n = 1; n <= (mensal ? 6 : 8); n++) {
      const ini = mensal ? dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth() - n, 1)) : dataParaTexto(somaDias(dataDoTexto(segunda), -7 * n));
      if (primeira > ini) break;
      achados.push(calcularTotais(ini, mensal ? dataParaTexto(new Date(hoje.getFullYear(), hoje.getMonth() - n + 1, 0)) : dataParaTexto(somaDias(dataDoTexto(segunda), -7 * n + 6))));
    }
    if (!achados.length) return { texto: "Ainda não dá para calcular: preciso de " + (mensal ? "um mês completo" : "uma semana completa") + " de registros." };
    const m = (f) => arred(achados.reduce((s, x) => s + f(x), 0) / achados.length), ganhos = m((x) => x.ganhos), lucro = m((x) => x.lucro), gastos = m((x) => x.despesas + x.pessoais), n = achados.length;
    return { texto: (foco === "gastos" ? "Você gasta em média " + reais(gastos) : "Você ganha em média " + reais(ganhos)) + (mensal ? " por mês" : " por semana") + ", contando " + (n === 1 ? (mensal ? "o último mês completo." : "a última semana completa.") : (mensal ? "os últimos " + n + " meses completos." : "as últimas " + n + " semanas completas.")),
      linhas: [linha("Ganhos", reais(ganhos), "g"), linha("Gastos", reais(gastos), "d"), linha("Lucro do trabalho", reais(lucro), lucro < 0 ? "d" : "g")] };
  }
  // O valor médio por atendimento: a mesma conta do "Ticket médio" de Serviços
  function responderTicket(p) {
    const r = resumoDosAtendimentos(p.padrao ? "" : p.inicio || "", p.padrao ? "9999-12-31" : p.fim || "9999-12-31"), links = [["Abrir Serviços", "#/servicos"]], quando = p.padrao ? "contando todos os seus atendimentos" : p.nome;
    return { texto: r.ticket > 0 ? "Cada atendimento rende em média " + reais(r.ticket) + ", " + quando + " (" + r.qtd + ")." : "Não encontrei atendimentos com valor" + (p.padrao ? "." : " " + p.nome + "."), links };
  }
  // A mesma lista "Sem visita há mais de 60 dias" de Clientes
  function responderSumidos(hoje) {
    const est = estatisticasDosClientes(), corte = dataParaTexto(somaDias(hoje, -DIAS_CLIENTE_SUMIDO)), links = [["Abrir Clientes", "#/clientes"]];
    const l = clientesOrdenados().filter((c) => est.get(c.id).ultima && est.get(c.id).ultima < corte).sort((a, b) => est.get(b.id).ultima.localeCompare(est.get(a.id).ultima)), nomes = new Map(opcoesDeCliente());
    if (!l.length) return { texto: "Nenhum cliente está há mais de " + DIAS_CLIENTE_SUMIDO + " dias sem vir.", links };
    return { texto: quantas(l.length, "cliente está", "clientes estão") + " há mais de " + DIAS_CLIENTE_SUMIDO + " dias sem vir.", linhas: l.slice(0, 8).map((c) => linha(nomes.get(c.id) || c.nome, "última visita " + formatarData(est.get(c.id).ultima))), links };
  }
  // "quando o João veio?", "última vez que a Maria veio", "telefone do João": null quando o nome não é de um cliente
  function responderSobreCliente(t) {
    const palavras = new Set(t.split(/[^a-z0-9]+/).filter((w) => w.length > 2)), quem = extras.clientes.filter((c) => limpar(c.nome).split(/[^a-z0-9]+/).some((w) => w.length > 2 && palavras.has(w)));
    if (!quem.length) return null;
    const est = estatisticasDosClientes(), nomes = new Map(opcoesDeCliente()), fone = /\b(telefone|numero|contato|whatsapp|zap)\b/.test(t), links = [["Abrir Clientes", "#/clientes"]];
    const dado = (c) => (fone ? telefoneBonito(c.telefone) || "sem telefone" : est.get(c.id).ultima ? formatarData(est.get(c.id).ultima) : "sem visita registrada");
    if (quem.length > 1) return { texto: "Encontrei mais de um cliente com esse nome:", linhas: quem.slice(0, 8).map((c) => linha(nomes.get(c.id) || c.nome, dado(c))), links };
    const c = quem[0];
    return { texto: fone ? (c.telefone ? "O telefone de " + c.nome + " é " + dado(c) + "." : c.nome + " está sem telefone no cadastro.") : est.get(c.id).ultima ? "A última visita de " + c.nome + " foi em " + dado(c) + "." : "Não há visita registrada de " + c.nome + ".", links };
  }
  // Abastecimento, consumo e km do veículo escolhido na Garagem, com os números de lá
  function responderVeiculo(t) {
    const v = extras.veiculos.find((x) => x.id === veiculoAtivo), links = [["Abrir a Garagem", "#/garagem"]];
    if (!v) return { texto: "Você ainda não cadastrou um veículo na Garagem.", links };
    const r = resumoCombustivelDoVeiculo(v.id), de = " de " + v.apelido;
    if (/\b(abasteci|abastecimento)\b/.test(t)) return { texto: r.ultimo ? "O último abastecimento" + de + " foi em " + formatarData(r.ultimo.data) + ", de " + reais(r.ultimo.custo) + "." : "Não encontrei abastecimento" + de + ".", links };
    if (/\b(consumo|por litro)\b/.test(t)) return { texto: r.consumo ? "O consumo médio" + de + " é de " + formatarNumero(arred(r.consumo)) + " km por litro." : "O consumo médio aparece com pelo menos dois abastecimentos com km e litros.", links };
    return { texto: "O km atual" + de + " é " + formatarNumero(kmDoVeiculo(v.id)) + ".", links };
  }
  // "quanto gastei com a moto?": combustível, manutenção e o resto do veículo que está no Financeiro
  function responderGastoDoVeiculo(p) {
    const lista = porCategoria(p, (m) => m.tipo !== "ganho" && (CATEGORIAS_VEICULO.includes(m.categoria) || ehCategoriaManutencao(m.categoria)));
    if (!lista.length) return { texto: "Não encontrei gastos com o veículo " + p.nome + "." };
    return { texto: "Você gastou " + reais(lista.reduce((s, x) => s + x[1], 0)) + " com o veículo " + p.nome + ".", linhas: lista.slice(0, 8).map(([n, v]) => linha(n, reais(v))) };
  }
  function responderMedia(p, gasto) {
    if (gasto) {
      const g = noPeriodo(p).filter((m) => m.tipo !== "ganho"), dias = new Set(g.map((m) => m.data)).size;
      return dias ? { texto: "Você teve gastos em " + dias + (dias === 1 ? " dia " : " dias ") + p.nome + ". A média é de " + reais(g.reduce((s, m) => s + m.valor, 0) / dias) + " por dia com gasto." } : { texto: "Não encontrei gastos " + p.nome + "." };
    }
    const t = calcularTotais(p.inicio, p.fim), n = new Set(noPeriodo(p).filter((m) => m.tipo === "ganho").map((m) => m.data)).size;
    if (!n) return vazioEm(p);
    return { texto: "Você teve ganhos em " + n + (n === 1 ? " dia " : " dias ") + p.nome + ". A média por dia com ganho é " + reais(t.ganhos / n) + " de ganho e " + reais(t.lucro / n) + " de lucro." };
  }
  // "gastei mais que no mês passado?" é sobre o que saiu, não sobre o lucro
  const soGastos = (t) => /\b(gast(ei|o|os|ando|amos)|despesas?)\b/.test(t) && !/\b(ganh\w+|lucr\w+|fatur\w+|receb\w+|sobr\w+)\b/.test(t);
  function compararGastos(a, b, nomeA, nomeB, fim) {
    const [x, y] = [a, b].map((i) => { const v = calcularTotais(i.inicio, i.fim); return arred(v.despesas + v.pessoais); }), dif = arred(x - y);
    return { texto: (dif === 0 ? "Você gastou o mesmo " + nomeA + " e " + nomeB : "Você gastou " + reais(Math.abs(dif)) + (dif > 0 ? " a mais " : " a menos ") + nomeA + " do que " + nomeB) + fim + ".", linhas: [linha("Gastos " + nomeA, reais(x), "d"), linha("Gastos " + nomeB, reais(y), "d")] };
  }
  // Dois anos ou dois meses citados ("compare 2026 com 2025", "ganhei mais em dezembro do que em novembro?"): cada um inteiro
  function compararCitados(t, hoje) {
    const anos = [...new Set(t.match(/\b20\d{2}\b/g) || [])], comAno = (m) => (/\d/.test(m) ? m : m + (anos.length === 1 ? " de " + anos[0] : /\bano passado\b/.test(t) ? " do ano passado" : ""));
    const meses = [...new Set((t.match(new RegExp("\\b" + MES + "\\b(?: de 20\\d{2}\\b)?", "g")) || []).map(comAno))];
    const p = (meses.length === 2 ? meses : meses.length || anos.length !== 2 ? [] : anos.map((x) => "em " + x)).map((x) => lerPeriodo(x, hoje));
    if (!p.length) return null;
    if (soGastos(t)) return compararGastos(p[0], p[1], p[0].nome, p[1].nome, "");
    const [x, y] = p.map((i) => calcularTotais(i.inicio, i.fim)), dif = arred(x.lucro - y.lucro), titulo = (i) => i.nome.replace(/^(em|n[eo]) ?/, "").replace(/^ste ano$/, "este ano");
    return { texto: dif === 0 ? "O lucro foi igual " + p[0].nome + " e " + p[1].nome + "." : "Seu lucro foi " + reais(Math.abs(dif)) + (dif > 0 ? " maior " : " menor ") + p[0].nome + " do que " + p[1].nome + ".",
      linhas: [[p[0], x], [p[1], y]].flatMap(([i, v]) => [linha("Ganhos, " + titulo(i), reais(v.ganhos)), linha("Lucro, " + titulo(i), reais(v.lucro), v.lucro < 0 ? "d" : "g")]) };
  }
  function responderComparacao(t, hoje) {
    const citados = compararCitados(t, hoje);
    if (citados) return citados;
    if (/\bontem\b/.test(t) && soGastos(t)) { const [h, o] = [0, -1].map((n) => { const d = dataParaTexto(somaDias(hoje, n)); return { inicio: d, fim: d }; }); return compararGastos(h, o, "hoje", "ontem", ""); }
    if (/\bontem\b/.test(t)) {
      const [x, y] = [0, -1].map((n) => { const d = dataParaTexto(somaDias(hoje, n)); return calcularTotais(d, d); }), dif = arred(x.lucro - y.lucro);
      return { texto: dif === 0 ? "Seu lucro de hoje está igual ao de ontem." : "Seu lucro de hoje está " + reais(Math.abs(dif)) + (dif > 0 ? " acima" : " abaixo") + " do de ontem.",
        linhas: [linha("Lucro hoje", reais(x.lucro), x.lucro < 0 ? "d" : "g"), linha("Lucro ontem", reais(y.lucro), y.lucro < 0 ? "d" : "g"), linha("Ganhos hoje", reais(x.ganhos)), linha("Ganhos ontem", reais(y.ganhos))] };
    }
    const semana = /\bsemana\b/.test(t), ano = !semana && /\bano\b/.test(t);
    let i;
    if (semana) { const s = obterPeriodos(hoje)[1].inicio, [a, m, d] = s.split("-").map(Number), seg = new Date(a, m - 1, d); i = { ini: s, fim: dataParaTexto(hoje), antesIni: dataParaTexto(somaDias(seg, -7)), antesFim: dataParaTexto(somaDias(hoje, -7)) }; }
    else i = intervaloPro(ano ? "ano" : "1", hoje);
    if (soGastos(t)) return compararGastos({ inicio: i.ini, fim: i.fim }, { inicio: i.antesIni, fim: i.antesFim }, semana ? "nesta semana" : ano ? "neste ano" : "neste mês", semana ? "na semana passada" : ano ? "no ano passado" : "no mês passado", ", comparando os mesmos dias");
    const agora = calcularTotais(i.ini, i.fim), antes = calcularTotais(i.antesIni, i.antesFim), dif = arred(agora.lucro - antes.lucro), nome = semana ? "da semana passada" : ano ? "do ano passado" : "do mês passado";
    return { texto: (dif === 0 ? "Seu lucro está igual ao " + nome : "Seu lucro está " + reais(Math.abs(dif)) + (dif > 0 ? " acima " : " abaixo ") + nome) + ", comparando os mesmos dias.",
      linhas: [linha("Lucro até hoje", reais(agora.lucro), agora.lucro < 0 ? "d" : "g"), linha("Lucro nos mesmos dias " + nome, reais(antes.lucro), antes.lucro < 0 ? "d" : "g"), linha("Ganhos até hoje", reais(agora.ganhos)), linha("Ganhos antes", reais(antes.ganhos))] };
  }
  function responderMaiores(p) {
    const lista = porCategoria(p, (m) => m.tipo !== "ganho");
    if (!lista.length) return { texto: "Não encontrei gastos " + p.nome + "." };
    return { texto: "Seu maior gasto " + p.nome + " é " + lista[0][0] + ", com " + reais(lista[0][1]) + ".", linhas: lista.slice(0, 5).map(([n, v]) => linha(n, reais(v))) };
  }
  function responderMaioresGanhos(p) {
    const lista = porCategoria(p, (m) => m.tipo === "ganho");
    if (!lista.length) return { texto: "Não encontrei ganhos " + p.nome + "." };
    return { texto: "Sua maior fonte de ganho " + p.nome + " é " + lista[0][0] + ", com " + reais(lista[0][1]) + ".", linhas: lista.slice(0, 5).map(([n, v]) => linha(n, reais(v))) };
  }
  function responderResumo(p, foco) {
    const t = calcularTotais(p.inicio, p.fim);
    if (foco === "pessoais" || foco === "trabalho") {
      const v = foco === "pessoais" ? t.pessoais : t.despesas, nome = foco === "pessoais" ? "gastos pessoais" : "gastos do trabalho", l = porCategoria(p, (m) => m.tipo !== "ganho" && ehDespesaPessoal(m) === (foco === "pessoais"));
      return v > 0 ? { texto: "Seus " + nome + " somam " + reais(v) + " " + p.nome + ".", linhas: l.slice(0, 6).map(([n, x]) => linha(n, reais(x))) } : { texto: "Não encontrei " + nome + " " + p.nome + "." };
    }
    if (!noPeriodo(p).length) return vazioEm(p);
    if ((foco === "ganhos" && !t.ganhos) || (foco === "gastos" && !(t.despesas + t.pessoais))) return { texto: "Não encontrei " + foco + " " + p.nome + "." };
    const linhas = [linha("Ganhos", reais(t.ganhos), "g"), linha("Gastos do trabalho", reais(t.despesas), "d"), linha("Lucro do trabalho", reais(t.lucro), t.lucro < 0 ? "d" : "g")];
    if (t.pessoais > 0) linhas.push(linha("Gastos pessoais", reais(t.pessoais), "d"), linha("Sobra", reais(t.saldo), t.saldo < 0 ? "d" : "g"));
    const texto = foco === "ganhos" ? "Você ganhou " + reais(t.ganhos) + " " + p.nome + "."
      : foco === "gastos" ? "Você gastou " + reais(t.despesas + t.pessoais) + " " + p.nome + (t.pessoais > 0 && t.despesas > 0 ? ", somando trabalho e gastos pessoais." : ".")
      : t.saldo < 0 ? "Você está no vermelho em " + reais(-t.saldo) + " " + p.nome + "." : (t.pessoais > 0 ? "Sobraram " + reais(t.saldo) + " " + p.nome + ", já tirando os gastos pessoais." : "Seu lucro é de " + reais(t.lucro) + " " + p.nome + ".");
    return { texto, linhas };
  }

  // Quantidades: "quantos atendimentos fiz hoje?" pede um número, e não o dinheiro
  const quantas = (n, um, varios) => formatarNumero(n) + " " + (n === 1 ? um : varios);
  function responderQuantidade(t, p) {
    const na = (l) => l.filter((x) => (!p.inicio || x.data >= p.inicio) && (!p.fim || x.data <= p.fim)), m = /\bquant[oa]s (?:eu )?([a-z]+)/.exec(t), tempo = /\bquanto tempo\b/.test(t) && /\b(trabalh|rodei)/.test(t);
    if (!m && !tempo) return null;
    const o = m ? m[1] : "horas", turnos = na(extras.turnos), jornada = [["Abrir a Jornada", "#/jornada"]], semTurno = { texto: "Não encontrei turnos " + p.nome + ". As horas, os km e as entregas vêm dos turnos da Jornada.", links: jornada };
    if (/^(horas?|km|quilometros|entregas|corridas|viagens|turnos)$/.test(o)) {
      if (!moduloAtivo("jornada")) return { texto: "As horas, os km e as entregas vêm dos turnos da Jornada, que está desligada no seu perfil.", links: [["Abrir o perfil", "#/conta"]] };
      if (!turnos.length) return semTurno;
      const em = " " + p.nome + ", em " + quantas(turnos.length, "turno", "turnos") + ".", minutos = turnos.reduce((s, x) => s + (x.minutos > 0 ? x.minutos : 0), 0);
      if (o === "turnos") return { texto: "Você fez " + quantas(turnos.length, "turno", "turnos") + " " + p.nome + "." };
      if (/^hora/.test(o)) return { texto: "Você trabalhou " + Math.floor(minutos / 60) + " h" + (minutos % 60 ? " e " + (minutos % 60) + " min" : "") + em };
      if (/^(km|quil)/.test(o)) { const km = arred(turnos.reduce((s, x) => s + (x.km > 0 ? x.km : 0), 0)); return { texto: km > 0 ? "Você rodou " + formatarNumero(km) + " km" + em : "Os turnos " + p.nome + " não têm km anotado.", ...(km > 0 ? {} : { links: jornada }) }; }
      const a = o === "entregas" ? "entrega" : "corrida", n = turnos.filter((x) => atividadeDoTurno(x.id) === a).reduce((s, x) => s + x.entregas, 0);
      return { texto: n ? "Você fez " + quantas(n, ATIVIDADES[a].um, ATIVIDADES[a].varios) + " " + p.nome + "." : "Não encontrei " + ATIVIDADES[a].varios + " nos turnos " + p.nome + "." };
    }
    if (o === "dias" && /\btrabalh/.test(t)) {      // a mesma regra da média por dia trabalhado: entrou dinheiro, houve turno ou atendimento
      const n = new Set([...noPeriodo(p).filter((x) => x.tipo === "ganho"), ...turnos, ...na(extras.atendimentos)].map((x) => x.data)).size;
      return { texto: n ? "Você trabalhou em " + quantas(n, "dia", "dias") + " " + p.nome + "." : "Não encontrei dias com ganho, turno ou atendimento " + p.nome + "." };
    }
    if (!moduloAtivo("servicos")) return null;
    const feitos = na(extras.atendimentos);
    if (o === "clientes") {
      if (/\b(tenho|cadastr\w+)\b/.test(t)) return { texto: "Você tem " + quantas(extras.clientes.length, "cliente cadastrado", "clientes cadastrados") + "." };
      const n = new Set(feitos.map((a) => a.clienteId).filter((id) => nomeDoCliente(id))).size, sem = feitos.filter((a) => !nomeDoCliente(a.clienteId)).length;
      return { texto: !feitos.length ? "Não encontrei atendimentos " + p.nome + "." : "Você fez " + quantas(feitos.length, "atendimento", "atendimentos") + " " + p.nome + (n ? ", de " + quantas(n, "cliente diferente", "clientes diferentes") : "") + (sem ? (n ? " e " : ", ") + sem + " sem cliente anotado" : "") + "." };
    }
    if (/^(atendimentos|servicos)$/.test(o)) return { texto: feitos.length ? "Você fez " + quantas(feitos.length, "atendimento", "atendimentos") + " " + p.nome + "." : "Não encontrei atendimentos " + p.nome + "." };
    const doNome = (l) => l.filter((x) => limpar(x.nome).split(/[^a-z0-9]+/).map(raiz).includes(raiz(o))), vendas = /\bvend/.test(t) ? doNome(vendasDe(na(extras.movimentosProduto))) : [], servicos = doNome(feitos);
    if (vendas.length) return { texto: "Você vendeu " + quantas(arredQtd(vendas.reduce((s, x) => s + x.qtd, 0)), "unidade", "unidades") + " de " + [...new Set(vendas.map((x) => x.nome))].slice(0, 3).join(", ") + " " + p.nome + "." };
    return servicos.length ? { texto: "Você fez " + quantas(servicos.length, "atendimento", "atendimentos") + " de " + [...new Set(servicos.map((x) => x.nome))].slice(0, 3).join(", ") + " " + p.nome + "." } : null;
  }
  function responderComissoes() {
    const abrir = [["Abrir Serviços", "#/servicos"]], devo = calcularComissoes().filter((c) => c.pendente > 0);
    if (!devo.length) return { texto: "Você não tem comissão a pagar.", links: abrir };
    return { texto: "Você tem " + reais(devo.reduce((s, c) => s + c.pendente, 0)) + " de comissão a pagar.", linhas: devo.slice(0, 8).map((c) => linha(c.nome, reais(c.pendente))), links: abrir };
  }
  function responderEstoque(t) {
    const abrir = [["Abrir Serviços", "#/servicos"]], e = calcularEstoques(), todos = ativosDe("produtos"), citados = todos.filter((x) => temNome(t, x.nome)), l = citados.length ? citados : todos;
    if (!todos.length) return { texto: "Você não tem produtos cadastrados.", links: abrir };
    return { texto: citados.length === 1 ? "Você tem " + qtdTexto(e.get(citados[0].id) || 0) + " de " + citados[0].nome + " em estoque." : "Este é o seu estoque agora.", ...(citados.length !== 1 ? { linhas: l.slice(0, 8).map((x) => linha(x.nome, qtdTexto(e.get(x.id) || 0))) } : {}), links: abrir };
  }
  function responderMaisFeito(p) {
    const r = resumoDosAtendimentos(p.inicio || "", p.fim || "9999-12-31").ranking;
    if (!r.length) return { texto: "Não encontrei atendimentos " + p.nome + "." };
    return { texto: "Seu serviço mais feito " + p.nome + " foi " + r[0].nome + ", " + quantas(r[0].qtd, "vez", "vezes") + ".", linhas: r.slice(1, 4).map((x) => linha(x.nome, quantas(x.qtd, "vez", "vezes"))) };
  }
  // "quanto ganhei do João?", "quanto a Maria gastou?": os atendimentos ligados ao cliente, com o que tiver o nome dele na descrição
  function responderCliente(nome, p) {
    if (!moduloAtivo("clientes")) return null;
    const quem = extras.clientes.filter((c) => limpar(c.nome).split(/[^a-z0-9]+/).includes(nome));
    if (!quem.length) return null;
    const ids = new Set(quem.map((c) => c.id)), por = new Map(), somaPor = (n, v) => por.set(n, arred((por.get(n) || 0) + v)), no = (x) => (!p.inicio || x.data >= p.inicio) && (!p.fim || x.data <= p.fim);
    const feitos = extras.atendimentos.filter((a) => ids.has(a.clienteId) && no(a)), contados = new Set(feitos.map((a) => a.id));
    const nomes = new Map(opcoesDeCliente());
    feitos.forEach((a) => somaPor(nomes.get(a.clienteId), a.valor));
    const soltos = noPeriodo(p).filter((x) => x.tipo === "ganho" && limpar(x.descricao || "").split(/[^a-z0-9]+/).includes(nome) && !(x.origem && x.origem.tipo === "servico" && contados.has(x.origem.id)));
    soltos.forEach((x) => somaPor("Outros ganhos com esse nome", x.valor));
    const chamado = quem.length === 1 ? quem[0].nome : "\"" + nome + "\"";
    if (!feitos.length && !soltos.length) return { texto: "Não encontrei ganhos com " + chamado + " " + p.nome + "." };
    return { texto: "Você ganhou " + reais([...por.values()].reduce((s, v) => s + v, 0)) + " com " + chamado + " " + p.nome + (feitos.length ? ", em " + quantas(feitos.length, "atendimento", "atendimentos") : "") + ".", ...(por.size > 1 ? { linhas: [...por].slice(0, 8).map(([n, v]) => linha(n, reais(v))) } : {}) };
  }

  // "quanto recebi do João?": nome que não é categoria nem período é procurado nas descrições, em vez de virar o total
  const COMUNS = /^(natal|vespera|ano|novo|virada|reveillon|mes|meses|semana|semanas|ano|dia|dias|hoje|ontem|anteontem|total|tudo|todo|dinheiro|trabalho|reais|lucro|ganhos?|gastos?|despesas?|ultim[ao]s?|passad[ao]|meu|minha|que|ate|agora|verdade|fato|quanto|domingo|segunda|terca|quarta|quinta|sexta|sabado|comeco|inicio|movix|app|geral|media|hora|pessoal|pessoais|servicos?|fim|final|primeir[ao]|segundo|terceir[ao]|quart[ao]|quinzena|bimestre|trimestre|semestre|retrasado|atras)$/;
  function nomeCitado(t) {
    const re = /\b(?:do|da|de|com|no|na|pro|pra|para|pelo|pela) (?:o |a )?([a-z]{3,})\b/g;
    for (let m; (m = re.exec(t));) if (!COMUNS.test(m[1]) && !MESES.includes(m[1])) return m[1];
    return "";
  }
  function responderDescricao(nome, tipo, p) {
    const doCliente = tipo === "ganho" ? responderCliente(nome, p) : null;
    if (doCliente) return doCliente;
    const lista = noPeriodo(p).filter((m) => m.tipo === tipo && limpar(m.descricao || "").includes(nome)), palavra = tipo === "ganho" ? "ganhos" : "gastos";
    return lista.length ? { texto: "Encontrei " + reais(lista.reduce((s, m) => s + m.valor, 0)) + " em " + palavra + " com \"" + nome + "\" na descrição " + p.nome + "." }
      : { texto: "Não encontrei " + palavra + " com \"" + nome + "\" na descrição " + p.nome + ".", exemplos: [tipo === "ganho" ? "Quanto ganhei este mês?" : "Quanto gastei este mês?"] };
  }

  // "Média por hora" é a mesma conta da Jornada. Por km, só os turnos com km anotado. Sem período na frase, todos os turnos, como lá
  function responderPorUnidade(p, hora) {
    const jornada = [["Abrir a Jornada", "#/jornada"]], l = extras.turnos.filter((x) => (hora || x.km > 0) && (p.padrao || ((!p.inicio || x.data >= p.inicio) && (!p.fim || x.data <= p.fim)))), total = l.reduce((s, x) => s + (hora ? x.minutos / 60 : x.km), 0), un = hora ? "hora" : "km";
    if (!(total > 0)) return { texto: "O ganho por " + un + " vem dos turnos da Jornada. Não encontrei turnos" + (hora ? "" : " com km anotado") + (p.padrao ? "." : " " + p.nome + "."), links: jornada };
    return { texto: "Você ganhou em média " + reais(l.reduce((s, x) => s + x.ganhos, 0) / total) + " por " + un + (p.padrao ? ", contando todos os seus turnos" + (hora ? "" : " com km anotado") + " (" + l.length + ")." : " " + p.nome + ", em " + quantas(l.length, "turno", "turnos") + "."), links: jornada };
  }
  // A mesma conta da "Projeção no ritmo atual" da meta mensal
  function responderProjecao(hoje) {
    const m = obterPeriodos(hoje)[2], t = calcularTotais(m.inicio, m.fim), dias = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate(), d = hoje.getDate();
    if (!t.ganhos && !t.despesas) return { texto: "Ainda não há registros do trabalho neste mês para calcular." };
    const v = arred(t.lucro + (t.lucro / d) * (dias - d));
    return { texto: "No ritmo de agora, o mês fecha com " + (v < 0 ? "prejuízo de " + reais(-v) : "lucro de " + reais(v)) + ". É só uma conta com o que já foi registrado, não uma promessa.", linhas: [linha("Lucro até hoje", reais(t.lucro), t.lucro < 0 ? "d" : "g"), linha("Dias que faltam", String(dias - d))] };
  }
  function responderUltimos(t, p) {
    const tipo = /\b(ganhos?|recebimentos?)\b/.test(t) ? "ganho" : /\b(gastos?|despesas?)\b/.test(t) ? "despesa" : "", nome = tipo === "ganho" ? "ganhos" : tipo ? "gastos" : "registros", um = /\bultim[ao]\b/.test(t), links = [["Abrir o Histórico", "#/financeiro"]];
    const l = maisRecentes(movimentacoes.filter((m) => (!tipo || m.tipo === tipo) && (p.padrao || ((!p.inicio || m.data >= p.inicio) && (!p.fim || m.data <= p.fim))))).slice(0, um ? 1 : 5);
    if (!l.length) return { texto: "Não encontrei " + nome + (p.padrao ? "." : " " + p.nome + "."), links };
    return { texto: um ? "O mais recente é este:" : "Estes são os mais recentes:", linhas: l.map((m) => linha(formatarData(m.data).slice(0, 5) + ", " + (m.descricao || m.categoria), (m.tipo === "ganho" ? "" : "−") + reais(m.valor), m.tipo === "ganho" ? "g" : "d")), links };
  }
  // "quando troco o óleo?": os lembretes da Garagem, só os do serviço citado quando a frase cita um
  function responderLembretes(t) {
    const geral = /^(troca|trocar|troco|proxima|proximo|manutencao|moto|carro|veiculo|quando|preciso|tenho|que|fazer|com|para|uma|troquei|fiz|foi|ultima|ultimo|paguei)$/, ditas = new Set(t.split(/[^a-z0-9]+/).filter((w) => w.length > 2).map(raiz).filter((w) => !geral.test(w)));
    const citada = (m) => limpar(nomeManutencao(m)).split(/[^a-z0-9]+/).some((w) => ditas.has(raiz(w))), links = [["Abrir Manutenção", "#/garagem/manutencao"]], veic = (m) => (extras.veiculos.length > 1 ? ", " + nomeDoVeiculo(m.veiculoId) : "");
    if (/\b(troquei|fiz|foi|paguei|ultim[ao])\b/.test(t)) {      // "quando troquei o óleo?": a última que foi registrada
      const geralMesmo = /\bmanutenc/.test(t), feita = maisRecentes(extras.manutencoes.filter((m) => geralMesmo || citada(m)))[0];
      return feita ? { texto: "A última foi em " + formatarData(feita.data) + ": " + nomeManutencao(feita) + veic(feita) + (feita.km > 0 ? ", com " + formatarNumero(feita.km) + " km." : "."), links } : { texto: "Não encontrei essa manutenção na Garagem.", links };
    }
    const todos = calcularLembretes(), citados = todos.filter((l) => citada(l.m)), lista = citados.length || !/\bmanutenc/.test(t) ? citados : todos;
    if (!lista.length) return { texto: "Não há lembrete para isso. Ao registrar uma manutenção, você pode dizer com quantos km ou em que data fazer a próxima.", links };
    return { texto: lista.length === 1 ? "Este é o seu lembrete:" : "Estes são os seus lembretes:", linhas: lista.slice(0, 6).map((l) => linha(nomeManutencao(l.m) + veic(l.m), l.texto, l.estado === "vencido" ? "d quebra" : "quebra")), links };
  }

  const EXEMPLOS = ["Quanto sobrou este mês?", "Onde gastei mais?", "Quanto falta para a meta?", "Quem me deve?", "Ganhei 120 no iFood"];
  const AJUDA = { texto: "Eu respondo com os números que você registrou aqui e preparo registros para você salvar. Experimente uma destas frases:", exemplos: EXEMPLOS };

  // Resposta pronta, ou null quando a frase não foi entendida aqui
  function entender(original, hoje = new Date(), anterior = "", periodo = null) {
    const t = falado(limpar(original));
    if (!t) return AJUDA;
    if (/\b(invest(ir|imentos?|e|o)|acoes|acao da|bitcoin|cripto\w*|tesouro direto|cdb|poupanca rende|emprestimo|apostas?|bet)\b/.test(t) && !VERBOS.despesa.test(t))
      return { texto: "Não dou conselho sobre investimento, empréstimo ou aposta. Posso mostrar quanto sobra por mês e quanto você já guardou, para você decidir ou conversar com um profissional.", exemplos: ["Quanto sobrou este mês?", "Quanto já guardei?"] };
    if (/\b(apag(a|ar|ue)|exclu(i|ir|a)|delet(a|ar|e)|corrig(e|ir)|edit(a|ar)|alter(a|ar))\b/.test(t)) return { texto: "Eu não mudo nem apago registros. Isso você faz no Histórico do Financeiro.", links: [["Abrir o Financeiro", "#/financeiro"]] };
    if (/\b(backup|copia de seguranca)\b/.test(t)) return { texto: "Em Backup você guarda uma cópia dos seus registros em um arquivo e também traz de volta uma cópia antiga.", links: [["Abrir Backup", "#/backup"]] };
    if (/\b(cancel\w+|desist\w+)\b.*\b(assinatura|plano|pro)\b|\bminha assinatura\b|\bassinatura do (movix|pro)\b/.test(t)) return { texto: "Sobre a sua assinatura do Movix, veja a parte \"Planos e assinaturas\" da Ajuda. Lá está como cancelar a renovação.", links: [["Abrir a Ajuda", "#/ajuda"]] };
    if (/^como (eu )?(posso |faco (pra |para )?|devo |fazer (pra |para )?)?[a-z]+r\b/.test(t)) return null;      // pede conselho, não um número
    // "e ontem?", "e em novembro?": repete a pergunta de antes com o novo período
    if (anterior && t.split(" ").length <= 5 && !VERBOS.ganho.test(t) && !VERBOS.despesa.test(t) && /^(e|mas) /.test(t)) { const novo = lerPeriodo(t, hoje); if (!novo.padrao) return entender(anterior, hoje, "", novo); }
    if (/^quanto (eu )?tenho( (de dinheiro|na conta|no banco|agora|hoje))?[?. ]*$/.test(t)) return { texto: "Eu não vejo o saldo da sua conta no banco. Posso mostrar quanto sobrou do que você registrou aqui.", exemplos: ["Quanto sobrou este mês?", "Quanto já guardei?"] };
    if (/\bpor hora\b/.test(t)) return !moduloAtivo("jornada") ? { texto: "O ganho por hora vem dos turnos da Jornada, que está desligada no seu perfil.", links: [["Abrir o perfil", "#/conta"]] } : responderPorUnidade(periodo || lerPeriodo(t, hoje), true);
    const r = periodo ? null : lerRegistro(original, hoje);
    if (r) {
      if (r.proprio) return r.proprio;
      if (r.garagem) return { texto: "Gasto de " + r.garagem.toLowerCase().replace("ipva", "IPVA") + " é registrado na Garagem, para entrar também nas contas do veículo.", links: [r.garagem === "Combustível" ? ["Registrar abastecimento", "#/garagem/combustivel"] : ["Abrir Manutenção", "#/garagem/manutencao"]] };
      if (r.muitos) return { texto: "Encontrei mais de um valor na frase. Me diga um registro de cada vez, por exemplo: \"Ganhei 120 no iFood\"." };
      if (r.semValor) return { texto: "Qual foi o valor? Escreva a frase com o número, por exemplo: \"" + (r.tipo === "ganho" ? "Ganhei 120 no iFood" : "Gastei 25 no almoço") + "\"." };
      if (r.semData) return { texto: "Não entendi a data. Escreva como \"ontem\", \"dia 5\" ou \"05/12\"." };
      if (r.futuro) return { texto: "Essa data ainda não chegou. Eu preparo só o que já aconteceu." };
      return { texto: "Confira e toque em Salvar. Antes disso, nada é registrado.", rascunho: r.rascunho };
    }
    if (/^(oi+|ola|opa|e ai|bom dia|boa tarde|boa noite|eai|fala)\b[\s!.,]*(movix)?[\s!.]*$/.test(t)) return { texto: "Oi! O que você quer saber sobre o seu dinheiro?", exemplos: EXEMPLOS.slice(0, 3) };
    if (/^(valeu|obrigad[oa]|brigad[oa]|show|beleza|tmj)\b/.test(t) && !PERGUNTA.test(t)) return { texto: "Tamo junto! Quando precisar, é só perguntar." };
    if (/\b(ajuda|o que voce (faz|sabe)|como (voce )?funciona|o que (posso|da pra) perguntar)\b/.test(t)) return AJUDA;
    if (/\borcamentos?\b/.test(t)) return responderOrcamentos();
    if (/\b(melhor|pior) horario\b/.test(t)) return { texto: "Os registros não guardam a hora de cada ganho, então não sei qual é o melhor horário. Posso mostrar o melhor dia da semana.", exemplos: ["Qual meu melhor dia da semana?"] };
    if (/\b(agenda|agendad[oa]s?|horarios?|compromissos?)\b/.test(t)) return responderAgenda(t, hoje);
    if (/\b(preciso|devo|tenho que|tenho de) (ganhar|lucrar|faturar|fazer|tirar|vender) (.* )?por dia\b/.test(t)) return responderMetas(true);
    if (/\b(metas?)\b/.test(t)) return responderMetas(/\bpor dia\b/.test(t));
    if (/\bultim[ao]s? (\d+ )?(lancamentos?|registros?|movimentac\w+|ganhos?|gastos?|despesas?|recebimentos?)\b|\bo que (eu )?(ja )?(lancei|registrei|anotei)\b/.test(t)) return responderUltimos(t, periodo || lerPeriodo(t, hoje));
    if (moduloAtivo("garagem") && (/\bquando\b/.test(t) || /\bproxim[ao]s?\b/.test(t)) && (/\b(manutenc\w+|revisao|revisoes)\b/.test(t) || achar(DO_VEICULO, t) === "Manutenção")) return responderLembretes(t);
    if (moduloAtivo("garagem") && (/\bquando (eu )?abasteci\b|\bultim[ao] abastecimento\b/.test(t) || (/\b(consumo|por litro)\b/.test(t) && !achar(PISTAS.despesa, t) && !/\b(quanto (paguei|custou)|preco)\b/.test(t)) || (/^(qual |quantos? )?(e )?(o |a )?(km|quilometragem|hodometro)( atual)? (da|do) (minha |meu )?(moto|carro|veiculo)\b/.test(t)))) return responderVeiculo(t);
    if (moduloAtivo("clientes") && /\bclientes?\b.*\b(sumi(u|ram|d[oa]s?)|sem vir|(nao|nunca mais) (volt|ve[mi]|apareceu)\w*)|\bquem (sumiu|(nao|nunca mais) (volt|ve[mi]|apareceu))/.test(t)) return responderSumidos(hoje);
    if (moduloAtivo("clientes") && (/\b(telefone|numero|contato|whatsapp|zap) d[aeo]\b/.test(t) || /\bultima (vez|visita)\b/.test(t) || /\bquando\b.*\b(veio|vieram|apareceu|atendi)\b/.test(t))) { const r = responderSobreCliente(t); if (r) return r; }
    if (/\b(quanto|o que) (eu )?(ainda )?(devo\b(?! [a-z]+[aei]r\b)|(estou|to) devendo\b)/.test(t) && !/\bcomiss/.test(t)) return responderContas(hoje);
    if (/\b((a|pra|para) receber|me dev(e|em|endo)|fiado|falta receber|devendo)\b/.test(t)) return responderAReceber();
    const servicos = moduloAtivo("servicos");
    if (servicos && /\bcomiss(ao|oes)\b/.test(t) && !/\b(paguei|gastei|recebi|ganhei)\b/.test(t) && calcularComissoes().length) return responderComissoes();
    if (servicos && /\bestoque\b/.test(t) && extras.produtos.length) return responderEstoque(t);
    if (/\b((a|pra|para|falta) pagar|contas?|boletos?|venc(e|em|er|imento|imentos|eu|ida|idas)|atrasad[oa]s?)\b/.test(t) && !/\bconta (do|da|no) /.test(t) && !(/\b(paguei|gastei|quanto (foi|deu|veio))\b/.test(t) && (achar(DO_VEICULO, t) || achar(PISTAS.despesa, t)))) return responderContas(hoje);      // "quanto paguei na conta de luz?" é sobre o que já foi pago
    if (/\b(cofrinho|guardei|guardado|objetivos?|economizei|juntei)\b/.test(t)) return responderCofrinho();
    const p = periodo || lerPeriodo(t, hoje);
    if (servicos && /\bticket\b|\b(por|cada) (atendimento|cliente)\b/.test(t) && !/\b(quantos|fiado)\b/.test(t)) return responderTicket(p);
    if (servicos && /\bservicos? (que (eu )?)?(mais|que mais) (feit|fac|fiz|saem|sai)/.test(t)) return responderMaisFeito(p);
    if (moduloAtivo("clientes") && /\bmelhor(es)? clientes?\b|\bclientes? que mais\b/.test(t)) return { texto: "Em Clientes você vê quanto cada um já gastou e quantas vezes veio.", links: [["Abrir Clientes", "#/clientes"]] };
    if (/\bpor (km|quilometro)\b/.test(t) && /\b(ganh|fatur|receb)/.test(t) && moduloAtivo("jornada")) return responderPorUnidade(p, false);
    const custo = /\b(por|cada|custo do|custa (o|um|meu)) (km|quilometro)\b/.test(t) && moduloAtivo("garagem") && !/\b(ganh|lucr|fatur|receb)/.test(t) ? custoPorKm(veiculoAtivo) : null;
    if (custo) return { texto: "Cada km custa " + reais(custo.valor) + " em combustível e manutenção, contando " + formatarNumero(custo.km) + " km de " + nomeDoVeiculo(veiculoAtivo) + ".", links: [["Abrir a Garagem", "#/garagem"]] };
    if (/\b(projecao|previsao)\b|\bvou (ganhar|lucrar|faturar)\b|\b(nesse|neste) ritmo\b/.test(t)) return p.nome === "neste mês" ? responderProjecao(hoje) : null;
    if (/\b(por|custo do|custa (o|um|meu)) (km|quilometro)\b/.test(t)) return !moduloAtivo("garagem") ? { texto: "O custo por km aparece quando o módulo Garagem está ligado no seu perfil.", links: [["Abrir o perfil", "#/conta"]] } : { texto: "O custo por km aparece na Garagem, com os abastecimentos e as manutenções do veículo.", links: [["Abrir a Garagem", "#/garagem"]] };
    if (servicos && /\bcomiss(ao|oes)\b/.test(t) && /\b(paguei|gastei)\b/.test(t) && extras.profissionais.length) {
      const pagos = extras.pagamentosComissao.filter((x) => (!p.inicio || x.data >= p.inicio) && (!p.fim || x.data <= p.fim));
      return { texto: pagos.length ? "Você pagou " + reais(pagos.reduce((s, x) => s + x.valor, 0)) + " de comissão " + p.nome + "." : "Não encontrei pagamentos de comissão " + p.nome + "." };
    }
    const n = /\b(compar\w+|do que|em relacao|media|por dia)\b/.test(t) ? null : responderQuantidade(t, p);
    if (n) return n;
    const pagou = /\bquanto (?:o |a )?([a-z]{3,})(?: [a-z]+)? (ja )?(?:me )?(?:gastou|pagou)\b/.exec(t), cliente = pagou && responderCliente(pagou[1], p.padrao && /\bja\b/.test(t) ? { inicio: "", fim: "", nome: "desde o começo" } : p);      // "já gastou" é o total, não só este mês
    if (cliente) return cliente;
    if (/\b(compar\w+|(mais|menos|melhor|pior) (do )?que|(mais|menos)( [^ ]+){1,4} do que|em relacao)\b/.test(t)) return responderComparacao(t, hoje);
    if (/\b(melhor|pior)(es)? dias? da semana\b(?! (passada|retrasada|que))/.test(t) || /\b(qual|que) dia da semana\b.*\bmais\b(?!.*\bgast)/.test(t)) return responderDiaDaSemana(/\bpior/.test(t));
    if (/\b(melhor|pior)(es)? (mes|meses|semanas?)\b|\b(qual|que) (foi )?(o |a )?(mes|semana) (em |foi )?(que )?(eu )?((mais|menos) (ganhei|faturei|recebi|gastei)|(ganhei|faturei|recebi|gastei) (mais|menos))\b/.test(t)) return responderMelhorPeriodo(t, p);
    if (/\b(melhor|pior)(es)? dias?\b/.test(t)) return responderMelhorDia(p, /\bpior/.test(t) ? "pior" : "");
    if (/\bdia (que |em que )?(eu )?(mais\b|(ganhei|faturei|recebi|gastei|lucrei) mais\b)/.test(t)) return responderMelhorDia(p, /\bgast/.test(t) ? "gastos" : /\b(ganh|fatur|receb)/.test(t) ? "ganhos" : "");
    if (/\b(por|ao) mes\b|\bmensa(l|is)\b|\b(por|a cada) semana\b|\bsemana(l|is)\b/.test(t) && /\b(media|ganho|gasto|lucro|faturo|recebo|ganhos|gastos)\b/.test(t) && !/\b\d/.test(t) && !achar(PISTAS.ganho, t) && !achar(PISTAS.despesa, t) && !achar(DO_VEICULO, t) && !nomeCitado(t)) return responderMediaDoPeriodo(!/\bsemana/.test(t), /\bgast/.test(t) ? "gastos" : "ganhos", hoje);
    if (/\bmedia\b|\b(ganho|gasto|lucro|faturamento) medio\b|\bpor dia\b/.test(t)) return responderMedia(p, /\bgast/.test(t));
    if (/\bonde (eu )?(mais )?(ganh|fatur|receb)\w+|\b(qual|que) (aplicativo|app|servico|lugar) .*\bmais\b|\bmaior(es)? (ganhos?|fontes?)\b/.test(t) && !/\bgast/.test(t)) return responderMaioresGanhos(p);
    if (/\b(maior(es)? (gastos?|despesas?)|(gast(o|ei|ando)|vai) mais|onde (eu )?(gast\w+|vai)|com o que|no que)\b/.test(t)) return responderMaiores(p);
    const ganho = /\b(ganh(ei|o|os|ando|amos)|recebi|fatur(ei|amento)|fiz|entrou|entradas?|receitas?|vend(i|as?))\b/.test(t), gasto = /\b(gast(ei|o|os|ando|amos)|paguei|saiu|saidas?|despesas?)\b/.test(t);
    if (gasto && !ganho && /\b(pessoal|pessoais)\b/.test(t)) return responderResumo(p, "pessoais");
    if (gasto && !ganho && /\b(no|do|com o|com) trabalho\b/.test(t)) return responderResumo(p, "trabalho");
    if (gasto && !ganho && /\b(com|na|no|da|do) (a |o )?(minha |meu )?(moto|carro|veiculo)\b/.test(t) && !achar(DO_VEICULO, t) && !achar(PISTAS.despesa, t)) return responderGastoDoVeiculo(p);
    const pergunta = PERGUNTA.test(t) || t.split(" ").length <= 5;
    if (pergunta && (gasto || !ganho)) { const c = achar(DO_VEICULO, t) || achar(PISTAS.despesa, t); if (c && (gasto || !/\b(lucro|sobr\w+)\b/.test(t))) return c === "Manutenção" ? manutencaoTotal(p) : responderCategoria(c, "despesa", p); }
    if (pergunta && !gasto) { const c = achar(PISTAS.ganho, t); if (c) return responderCategoria(c, "ganho", p); }
    if (/\b(lucro|lucrei|sobr(a|ou|ando|aram)|saldo|resumo|balanco|relatorio|extrato|fechamento|como (estou|to|ta|esta|foi)|no vermelho|no azul)\b/.test(t)) return responderResumo(p, "");
    if (ganho !== gasto) { const nome = nomeCitado(t); if (nome) return responderDescricao(nome, ganho ? "ganho" : "despesa", p); }
    if (ganho && !gasto) return responderResumo(p, "ganhos");
    if (gasto && !ganho) return responderResumo(p, "gastos");
    if (ganho && gasto) return responderResumo(p, "");
    return null;
  }
  function manutencaoTotal(p) {      // "Manutenção" e a antiga "Manutenção veicular" são a mesma coisa para quem pergunta
    const v = arred(noPeriodo(p).filter((m) => m.tipo === "despesa" && ehCategoriaManutencao(m.categoria)).reduce((s, m) => s + m.valor, 0));
    return { texto: v > 0 ? "Você gastou " + reais(v) + " em manutenção " + p.nome + "." : "Não encontrei gastos em manutenção " + p.nome + "." };
  }

  /* ---------- 5. Inteligência artificial (desligada em config.js) ---------- */

  const iaLigada = () => Boolean(MOVIX_CONFIG.assistente && MOVIX_CONFIG.assistente.ia === true);
  const aceitouIA = () => { try { return localStorage.getItem(CHAVE_IA) === "sim"; } catch (erro) { return false; } };
  // Tudo o que vai junto com a pergunta: só totais e nomes de categorias do próprio Movix
  function resumoParaIA(hoje = new Date()) {
    const [d, s, m] = obterPeriodos(), passado = intervaloPro("passado", hoje), conhecidas = new Set([...CATEGORIAS.ganho, ...CATEGORIAS.despesa]);
    const bloco = (inicio, fim) => { const t = calcularTotais(inicio, fim); return { ganhos: t.ganhos, gastosTrabalho: t.despesas, lucro: t.lucro, gastosPessoais: t.pessoais, sobra: t.saldo }; };
    const top = (tipo) => porCategoria({ inicio: m.inicio, fim: m.fim }, (x) => (x.tipo === "ganho") === (tipo === "ganho")).filter(([n]) => conhecidas.has(n)).slice(0, 8).map(([categoria, total]) => ({ categoria, total }));
    const abertas = contasEmAberto();
    return { hoje: d.inicio, periodos: { hoje: bloco(d.inicio, d.fim), semana: bloco(s.inicio, s.fim), mes: bloco(m.inicio, m.fim), mesPassado: bloco(passado.ini, passado.fim) },
      ganhosPorCategoriaNoMes: top("ganho"), gastosPorCategoriaNoMes: top("despesa"), metaSemanal: metaSemanal || 0, metaMensal: metaMensal || 0,
      contasEmAberto: { quantidade: abertas.length, total: arred(abertas.reduce((t, x) => t + x.conta.valor, 0)) },
      aReceber: arred(totalAReceberDasFontes() + atendimentosAReceber().reduce((t, a) => t + a.valor, 0)), guardadoNoCofrinho: arred(extras.objetivos.reduce((t, o) => t + o.guardado, 0)) };
  }
  // O que veio do servidor só vira cartão se passar pelas mesmas regras do formulário
  function conferirRascunho(r, hoje = new Date()) {
    if (!r || (r.tipo !== "ganho" && r.tipo !== "despesa")) return null;
    const valor = arred(Number(r.valor)), data = typeof r.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.data) && dataValida(r.data) && r.data <= dataParaTexto(hoje) ? r.data : dataParaTexto(hoje);
    if (!Number.isFinite(valor) || !(valor > 0) || valor >= 1e7) return null;
    return { tipo: r.tipo, valor, data, descricao: "", categoria: categoriasDoCartao(r.tipo).includes(r.categoria) ? r.categoria : "" };
  }
  const dataValida = (t) => { const [a, m, d] = t.split("-").map(Number), x = new Date(a, m - 1, d); return x.getFullYear() === a && x.getMonth() === m - 1 && x.getDate() === d; };
  async function perguntarIA(texto) {
    const cfg = lerConfiguracao(), token = cfg.ok ? await obterTokenValido() : null;
    if (!token) return { texto: "Para eu responder a isso, entre na sua conta.", links: [["Abrir Conta", "#/conta"]] };
    try {
      const r = await fetch(cfg.url + "/functions/v1/assistente", { method: "POST", headers: { apikey: cfg.chave, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ pergunta: texto.slice(0, LIMITE_TEXTO), resumo: resumoParaIA() }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || typeof j.resposta !== "string" || !j.resposta.trim()) return { texto: (j && typeof j.mensagem === "string" && j.mensagem.slice(0, 200)) || "Não consegui responder agora. Tente de novo daqui a pouco." };
      const rascunho = conferirRascunho(j.registro);
      return { texto: j.resposta.trim().slice(0, 1200), ia: true, ...(rascunho ? { rascunho } : {}) };
    } catch (erro) { return { texto: "Sem conexão com a internet. As perguntas sobre os seus totais funcionam mesmo assim.", exemplos: EXEMPLOS.slice(0, 3) }; }
  }
  const naoEntendi = () => ({ texto: "Ainda não sei responder a isso. Eu entendo perguntas sobre ganhos, gastos, lucro, metas, contas, valores a receber, turnos, manutenção, agenda e orçamentos.", exemplos: EXEMPLOS });

  /* ---------- 6. Tela ---------- */

  const conversa = $("conversaAssistente"), campo = $("campoAssistente"), formAssistente = $("formAssistente");
  let ocupada = false, perguntaAnterior = "";
  function balao(classe) { const b = el("div", "as-balao " + classe); conversa.append(b); return b; }
  const mostrarFim = (b) => b.scrollIntoView({ block: "nearest", behavior: "smooth" });
  function botoesDeExemplo(lista) {
    const area = el("div", "as-exemplos");
    lista.forEach((x) => { const b = el("button", "as-exemplo", x); b.type = "button"; b.addEventListener("click", () => enviar(x)); area.append(b); });
    return area;
  }
  function mostrarResposta(r) {
    const b = balao("as-movix" + (r.rascunho ? " as-com-cartao" : ""));
    b.append(el("p", "", r.texto));
    if (r.linhas && r.linhas.length) { const d = el("div", "as-linhas"); r.linhas.forEach((x) => { const p = el("p"); p.append(el("span", "", x.nome), el("strong", x.classe || "", x.valor)); d.append(p); }); b.append(d); }
    if (r.rascunho) b.append(cartaoDeRegistro(r.rascunho));
    if (r.links) { const d = el("div", "as-exemplos"); r.links.forEach(([nome, href]) => { const a = el("a", "as-exemplo", nome); a.href = href; d.append(a); }); b.append(d); }
    if (r.exemplos) b.append(botoesDeExemplo(r.exemplos));
    if (r.ia) b.append(el("small", "dica", "Resposta de inteligência artificial. Pode conter erros: confira os números."));
    mostrarFim(b);
    if (r.rascunho) setTimeout(() => mostrarFim(b), 380);      // o teclado fechou e a barra de baixo voltou (nav.js): o Salvar não pode ficar atrás dela
    return b;
  }

  // O registro proposto, com tudo aberto para corrigir. Só o "Salvar" grava
  let numeroDoCartao = 0;
  function cartaoDeRegistro(r) {
    const n = ++numeroDoCartao, f = el("form", "as-cartao"); f.noValidate = true;
    const par = (rotulo, c) => { const d = el("div"), l = el("label", "", rotulo); c.id = "as" + rotulo.replace(/\W/g, "") + n; l.htmlFor = c.id; d.append(l, c); return d; };
    const entrada = (tipo, valor, mais) => Object.assign(document.createElement("input"), { type: tipo, value: valor }, mais);
    const tipo = document.createElement("select"), categoria = document.createElement("select");
    [["ganho", "Ganho"], ["despesa", "Despesa"]].forEach(([v, t]) => tipo.append(new Option(t, v)));
    tipo.value = r.tipo;
    const valor = campoNumero(entrada("text", r.valor.toFixed(2), { inputMode: "decimal" })), data = entrada("date", r.data, {}), descricao = entrada("text", r.descricao, { maxLength: 60 });
    const blocoDescricao = par("Descrição", descricao), rotulo = blocoDescricao.firstChild, erro = el("p", "erro"), salvar = el("button", "btn-principal", "Salvar"), cancelar = el("button", "btn-secundario", "Cancelar");
    erro.setAttribute("role", "alert"); salvar.type = "submit"; cancelar.type = "button";
    const pintarCategorias = (escolhida) => {
      categoria.replaceChildren(new Option("Escolha a categoria", ""), ...categoriasDoCartao(tipo.value).map((c) => new Option(c, c)));
      categoria.value = escolhida; ajustar();
    };
    const ajustar = () => { rotulo.textContent = !categoria.value ? "Descrição" : rotuloDescricao(categoria.value); f.classList.toggle("as-ganho", tipo.value === "ganho"); };
    tipo.addEventListener("change", () => pintarCategorias("")); categoria.addEventListener("change", ajustar);
    const l1 = el("div", "linha-2"), l2 = el("div", "linha-2"), acoes = el("div", "as-acoes");
    l1.append(par("Tipo", tipo), par("Valor (R$)", valor)); l2.append(par("Categoria", categoria), par("Data", data)); acoes.append(salvar, cancelar);
    f.append(l1, l2, blocoDescricao, erro, acoes);
    pintarCategorias(r.categoria);
    const encerrar = (texto, classe) => { if (f.previousElementSibling) f.previousElementSibling.remove(); f.replaceWith(Object.assign(el("p", "as-feito " + classe, texto), { tabIndex: -1 })); };
    cancelar.addEventListener("click", () => encerrar("Cancelado. Nada foi registrado.", ""));
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = arred(parseFloat(valor.value)), cat = categoria.value, desc = descricao.value.trim();
      const falta = !categoriasDoCartao(tipo.value).includes(cat) ? "Escolha a categoria." : !Number.isFinite(v) || !(v > 0) ? "Informe um valor maior que zero."
        : !data.value || !dataValida(data.value) ? "Informe uma data válida." : !desc && pedeDescricao(cat) ? "Nesta categoria, diga o que foi na descrição." : "";
      if (falta) { erro.textContent = falta; return; }
      const nova = { id: gerarId(), descricao: desc || cat, tipo: tipo.value, categoria: cat, valor: v, data: data.value };
      salvar.disabled = true;
      const falha = await gravarOuDesfazer(() => { movimentacoes.push(nova); salvarDados(); });
      if (falha) { salvar.disabled = false; erro.textContent = falha; return; }
      atualizarTela();
      encerrar((nova.tipo === "ganho" ? "Ganho" : "Despesa") + " de " + reais(v) + " em " + cat + " salvo, " + formatarData(nova.data) + ".", "g");
      toast("Movimentação registrada!");
    });
    return f;
  }

  function pedirAceiteDaIA(texto) {
    const b = mostrarResposta({ texto: "Para responder a isso, uso inteligência artificial de uma empresa parceira. Envio a sua pergunta e um resumo dos seus totais, sem nomes de clientes e sem as descrições dos registros. Pode ser?" });
    const area = el("div", "as-exemplos"), sim = el("button", "as-exemplo", "Pode, e lembrar da escolha"), nao = el("button", "as-exemplo", "Agora não");
    sim.type = nao.type = "button";
    sim.addEventListener("click", () => { area.remove(); try { localStorage.setItem(CHAVE_IA, "sim"); } catch (erro) { /* pergunta de novo na próxima */ } atender(() => perguntarIA(texto)); });
    nao.addEventListener("click", () => { area.remove(); mostrarResposta({ texto: "Tudo bem, nada foi enviado.", exemplos: EXEMPLOS.slice(0, 3) }); });
    area.append(sim, nao); b.append(area); mostrarFim(b);
  }
  async function atender(buscar) {
    ocupada = true;
    const espera = balao("as-movix as-espera"); espera.append(el("p", "", "Pensando..."));
    mostrarFim(espera);
    try { const r = await buscar(); espera.remove(); mostrarResposta(r); } finally { espera.remove(); ocupada = false; }
  }
  async function enviar(texto) {
    const t = String(texto).trim().slice(0, LIMITE_TEXTO);
    if (!t || ocupada) return;
    balao("as-pessoa").append(el("p", "", t));
    campo.value = "";
    const r = entender(t, new Date(), perguntaAnterior);
    if (r && !r.rascunho && !/^(e|mas) /.test(limpar(t))) perguntaAnterior = t;
    if (r && r.rascunho) campo.blur();      // fecha o teclado: o cartão precisa caber na tela
    if (r) mostrarResposta(r);
    else if (!iaLigada()) mostrarResposta(naoEntendi());
    else if (aceitouIA()) await atender(() => perguntarIA(t));
    else pedirAceiteDaIA(t);
  }

  formAssistente.addEventListener("submit", (ev) => { ev.preventDefault(); enviar(campo.value); });
  $("exemplosAssistente").append(...botoesDeExemplo(EXEMPLOS).childNodes);
  window.MovixAssistente = Object.freeze({ entender, resumoParaIA, conferirRascunho, enviar });
})();
