/* Movix: registro único de operações (IndexedDB "movix-registro"). É a VERDADE dos dados deste aparelho.

   • Cada operação entra numa transação só: todas as listas dela, ou nada. O número de ordem ("seq") é um contador único do navegador,
     lido e aumentado DENTRO da transação: não depende de relógio nem de qual aba é mais rápida.
   • "Salvo" só é dito depois do evento "complete" da transação, com gravação forçada no disco.
   • O localStorage é um ESPELHO: leitura rápida, aviso às outras abas e formato que a versão anterior do app entende. Se ele falhar ou
     voltar no tempo (queda do navegador), é refeito daqui na abertura.
   • Caixa de saída ("movix:pendente:<aba>"): o que ainda não foi confirmado. Só sai de lá depois da confirmação; se a aba fechar no meio,
     a próxima abertura termina. Repetir uma operação não muda nada.
   • Versões antigas do app gravam direto no localStorage e não conhecem nada disto: ver entrar().
   Recuperação e volta à versão anterior: docs/REGISTRO.md */

/* ---------- 0. Um espaço por conta ----------
   Cada conta usada neste aparelho tem os SEUS dados e a SUA sincronização. A conta principal (dona dos dados que já estavam aqui; num aparelho
   novo, a primeira que entrar) usa as chaves e os bancos de sempre: nada é copiado nem movido. Cada outra conta tem um espaço próprio:
   chaves "movix@<conta>:..." no localStorage e bancos com o mesmo final. O resto do app não sabe disso: lê e grava as chaves de sempre, e aqui
   elas são levadas ao espaço em uso.
   • O espaço é escolhido UMA vez, ao abrir a página, pela conta que está na sessão; sem sessão, continua o da última conta usada.
   • Trocar de conta = guardar a sessão nova e recarregar. Se o navegador fechar no meio, a próxima abertura já escolhe o espaço certo.
   • As outras janelas recarregam quando a conta muda (evento "storage"). Até lá, cada uma só grava no espaço com que abriu. */
const MovixEspaco = (function () {
  const REGISTRO = "movix:espacos", SESSAO = "movix:sessao", MARCA = "movix@", AVISO = "movix-aviso-espaco";
  // do aparelho, não da conta
  const DO_APARELHO = new Set([REGISTRO, SESSAO, "movix:google", "movix:ir-planos", "movix:idade", "movix:modo-local", "movix:plano-cache", "movix:instalar-dispensado", "movix:ocultar-valores"]);
  if (typeof Storage === "undefined" || typeof window === "undefined") return { nome: "", sufixo: "", estreia: false, precisaTrocar: () => false, trocar() {}, trocando: () => false, entrou() {}, aviso: () => "", recarregar() {} };
  let ls = null; try { ls = window.localStorage; } catch (e) { /* bloqueado: o app avisa ao abrir */ }
  const P = Storage.prototype, get = P.getItem, set = P.setItem, rem = P.removeItem, key = P.key, tam = Object.getOwnPropertyDescriptor(P, "length").get;
  const bruto = (k) => { try { return ls ? get.call(ls, k) : null; } catch (e) { return null; } };
  const objeto = (k) => { try { const o = JSON.parse(bruto(k)); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } };
  const texto = (x) => (typeof x === "string" && x ? x : null);
  const conta = () => { const u = objeto(SESSAO).user; return texto(u && u.id); };
  // quem já usava antes desta versão: os dados são da conta que os sincronizava; sem ela, da que está na sessão
  const principal = () => { const a = texto(bruto("movix:sync-auto")); return texto(objeto(REGISTRO).principal) || texto(objeto("movix:sync").usuario) || (a === "nao" ? null : a); };
  const gravar = (dono, atual) => { const t = JSON.stringify({ principal: dono, atual }); if (dono && bruto(REGISTRO) !== t) try { set.call(ls, REGISTRO, t); } catch (e) { /* sem espaço: a próxima abertura chega à mesma conclusão */ } };

  const uid = conta(), dono = principal() || uid, atual = uid || texto(objeto(REGISTRO).atual) || dono;
  const estreia = Boolean(uid && dono !== uid && bruto(REGISTRO) === null);      // duas contas já dividiam este aparelho: avisa uma vez
  gravar(dono, atual);
  const nome = atual && atual !== dono ? atual : "", prefixo = MARCA + nome + ":";
  const meu = (k) => (nome && !DO_APARELHO.has(k) && !k.startsWith(MARCA) ? prefixo + k : k);

  if (ls && nome) {
    let lista = null;                              // as chaves deste espaço, com o nome de sempre; vale só durante o laço que as percorre
    const chaves = () => {
      if (lista) return lista;
      lista = [];
      for (let i = 0, n = tam.call(ls); i < n; i++) { const k = key.call(ls, i); if (k.startsWith(prefixo)) lista.push(k.slice(prefixo.length)); else if (DO_APARELHO.has(k)) lista.push(k); }
      Promise.resolve().then(() => { lista = null; });
      return lista;
    };
    P.getItem = function (k) { return get.call(this, this === ls ? meu(String(k)) : k); };
    P.setItem = function (k, v) { if (this === ls) lista = null; return set.call(this, this === ls ? meu(String(k)) : k, v); };
    P.removeItem = function (k) { if (this === ls) lista = null; return rem.call(this, this === ls ? meu(String(k)) : k); };
    P.key = function (i) { if (this !== ls) return key.call(this, i); const k = chaves()[i]; return k === undefined ? null : k; };
    Object.defineProperty(P, "length", { configurable: true, enumerable: true, get() { return this === ls ? chaves().length : tam.call(this); } });
  }

  let trocando = false, repassando = false;
  // Leva ao espaço da conta que entrou. aviso: o que dizer depois de recarregar
  function trocar(aviso) {
    if (trocando) return;
    trocando = true;
    if (aviso) try { sessionStorage.setItem(AVISO, aviso); } catch (e) { /* só o aviso se perde */ }
    if (document.body && !document.getElementById("movixTroca")) {
      const d = document.createElement("div");
      d.id = "movixTroca"; d.setAttribute("role", "status"); d.textContent = "Abrindo os dados da sua conta...";
      d.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:#07050d;color:#fff;font:18px/1.5 system-ui,sans-serif";
      document.body.append(d);
    }
    // termina de gravar o que a conta anterior registrou; se não der, fica na caixa de saída dela
    const fim = typeof MovixRegistro !== "undefined" ? Promise.resolve().then(() => MovixRegistro.confirmado()).catch(() => {}) : Promise.resolve();
    Promise.race([fim, new Promise((r) => setTimeout(r, 2000))]).then(() => api.recarregar());
  }
  window.addEventListener("storage", (ev) => {      // primeiro ouvinte da página: os outros só veem o próprio espaço
    if (repassando || (ls && ev.storageArea && ev.storageArea !== ls)) return;
    const k = ev.key;
    if (k === SESSAO) { if (precisaTrocar(conta())) { ev.stopImmediatePropagation(); trocar(); } return; }
    if (!k || DO_APARELHO.has(k)) return;
    if (!nome) { if (k.startsWith(MARCA)) ev.stopImmediatePropagation(); return; }
    ev.stopImmediatePropagation();
    if (!k.startsWith(prefixo)) return;
    repassando = true;
    try { window.dispatchEvent(new StorageEvent("storage", { key: k.slice(prefixo.length), oldValue: ev.oldValue, newValue: ev.newValue, url: ev.url, storageArea: ls })); } finally { repassando = false; }
  });

  // Esta conta usa outro espaço? A primeira conta de um aparelho sem dono fica com os dados que já estão aqui.
  function precisaTrocar(id) {
    if (!id) return false;
    const d = principal() || id;
    return (id === d ? "" : id) !== nome;
  }
  const api = {
    nome, sufixo: nome ? "@" + nome : "", estreia, precisaTrocar, trocar, trocando: () => trocando,
    entrou: (id) => gravar(principal() || id, id),
    aviso: () => { try { const t = sessionStorage.getItem(AVISO); sessionStorage.removeItem(AVISO); return t || ""; } catch (e) { return ""; } },
    recarregar: () => location.reload()
  };
  return api;
})();

/* ---------- 1. Regras de conflito (usadas aqui e no script.js) ----------
   Cada mudança num registro é uma OPERAÇÃO com nome próprio, "aba.número". Guardamos, por registro:
   • c = o que já foi observado: { aba: maior número visto dela };
   • s = os valores vivos: [{ d: operação que gravou, v: texto do registro, m: 1 se veio da nuvem, q: ordem de gravação }]. Vazio = excluído.
   Juntar duas cópias (unir): um valor só sai se a OUTRA cópia já o tinha observado e não o tem mais. Então:
   • exclusão só apaga o que ela viu: edição feita sem ver a exclusão (ou que a exclusão não viu) fica;
   • valor antigo que chega atrasado não volta, porque já foi observado; repetir ou trocar a ordem das entregas dá no mesmo;
   • duas edições sem uma ver a outra: ficam as duas guardadas e aparece a ÚLTIMA confirmada pelo registro (maior q). Mudança daqui vence
     a que veio da nuvem. A próxima mudança no registro, que já viu as duas, encerra a disputa. */
const ABA = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) => n.toString(36)).join("");
const MAX_ABAS_VERSAO = 20, MARCA_EXCLUSAO = "movix:excluido:";

const partesDaOperacao = (d) => { const p = d.lastIndexOf("."); return [d.slice(0, p), Number(d.slice(p + 1))]; };
const maiorNumero = (c) => Object.values(c).reduce((a, n) => Math.max(a, n), 0);
// d vazio = registro sem versão: qualquer operação posterior já o tinha visto
const observou = (c, d) => { if (!d) return Object.keys(c).length > 0; const [aba, n] = partesDaOperacao(d); return (c[aba] || 0) >= n; };
const contextoValido = (c) => Boolean(c) && typeof c === "object" && !Array.isArray(c) && Object.values(c).every((n) => Number.isSafeInteger(n) && n > 0);
const operacaoValida = (d) => typeof d === "string" && /^.+\.[1-9]\d*$/.test(d);

function unirContextos(a, b) {
  const c = { ...a };
  Object.keys(b).forEach((k) => { c[k] = Math.max(c[k] || 0, b[k]); });
  const l = Object.entries(c);         // só as abas mais recentes do registro: as de muito tempo atrás já fecharam
  return l.length <= MAX_ABAS_VERSAO ? c : Object.fromEntries(l.sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? 1 : -1)).slice(0, MAX_ABAS_VERSAO));
}
function unir(a, b) {
  if (!a || !b || a === b) return a || b;
  const s = [];
  a.s.forEach((x) => {
    const y = b.s.find((z) => z.d === x.d);
    if (!y) { if (!observou(b.c, x.d)) s.push(x); return; }
    const k = x.v >= y.v ? x : y, q = x.q || y.q;           // a ordem só é conhecida depois de confirmada
    s.push(q && k.q !== q ? { ...k, q } : k);
  });
  b.s.forEach((y) => { if (!a.s.some((z) => z.d === y.d) && !observou(a.c, y.d)) s.push(y); });
  return { c: unirContextos(a.c, b.c), s };
}
function vence(x, y) {
  if (Boolean(x.m) !== Boolean(y.m)) return !x.m;                         // mudança daqui x valor da nuvem
  if (!x.d || !y.d) return Boolean(x.d);
  if (x.q !== y.q) return (x.q || Infinity) > (y.q || Infinity);          // sem q: ainda não confirmada, será posterior a todas
  const [abaX, nX] = partesDaOperacao(x.d), [abaY, nY] = partesDaOperacao(y.d);
  return nX !== nY ? nX > nY : abaX > abaY;                               // só enquanto as duas não foram confirmadas (ou na mesma operação)
}
const valorAtual = (e) => (e && e.s.length ? e.s.reduce((a, b) => (vence(b, a) ? b : a)) : null);
function mesmoEstado(a, b) {
  const x = Object.keys(a.c), t = (e) => e.s.map((k) => k.d + k.v).sort().join("\n");
  return x.length === Object.keys(b.c).length && x.every((k) => a.c[k] === b.c[k]) && a.s.length === b.s.length && t(a) === t(b);
}
// Dois valores vivos, os dois já confirmados: o espelho tem de mostrar na frente o mesmo que o registro escolheu (sem isso as abas não teriam regra igual)
const foraDeOrdem = (e, noEspelho) => Boolean(noEspelho) && e.s.length > 1 && e.s.every((x) => x.q) && noEspelho.s[0].d !== valorAtual(e).d;
// Nova operação desta aba sobre o que ela conhece do registro. v null = exclusão. piso: maior número já gravado no aparelho.
function operar(e, v, m, piso) {
  const n = Math.max(maiorNumero(e.c), piso || 0) + 1, c = unirContextos(e.c, { [ABA]: n });
  return { c, s: v === null ? [] : [{ d: ABA + "." + n, v, ...(m ? { m } : {}) }] };
}

/* No espelho: o registro continua igual, com um campo "_v" a mais SÓ depois de editado ({ d, c, m, o: outros valores vivos }); sem "_v" é
   um registro nunca editado (ou de versão anterior do app). Quem usa as listas em memória nunca vê o "_v".
   Marca de exclusão: { em, c, nuvem }. nuvem = a exclusão já está na nuvem (ou veio dela); sem isso, ainda precisa ser enviada. */
function lerMarca(texto) {
  try { const m = JSON.parse(texto); return m && typeof m.em === "number" ? { ...m, c: contextoValido(m.c) ? m.c : {} } : null; } catch (erro) { return null; }
}
function lerListaValida(texto, valido) {        // null = nada gravado ou ilegível (não há o que juntar)
  try { const dados = JSON.parse(texto); return Array.isArray(dados) ? dados.filter(valido) : null; } catch (erro) { return null; }
}
function estadoDoItem(item) {
  const { _v, ...registro } = item, v = JSON.stringify(registro), forca = (m) => (m === 1 ? { m } : {});
  if (!_v || !operacaoValida(_v.d) || !contextoValido(_v.c)) return { c: {}, s: [{ d: "", v }] };      // sem versão (ou versão ilegível): o registro vale
  const outros = (Array.isArray(_v.o) ? _v.o : []).filter((o) => o && operacaoValida(o.d) && o.i && o.i.id === item.id);
  return { c: unirContextos(_v.c, {}), s: [{ d: _v.d, v, ...forca(_v.m) }, ...outros.map((o) => ({ d: o.d, v: JSON.stringify(o.i), ...forca(o.m) }))] };
}
function estadosDoTexto(texto, valido) {        // Map(id -> estado); null = nada gravado ou ilegível
  const lista = lerListaValida(texto, valido);
  if (!lista) return null;
  const mapa = new Map();
  lista.forEach((item) => {
    let id = item.id, e = estadoDoItem(item);
    // dois registros DIFERENTES com o mesmo id (dado antigo): os dois ficam, o segundo com outro id (sempre o mesmo)
    for (let n = 2; mapa.has(id); n++) { if (valorAtual(mapa.get(id)).v === valorAtual(e).v) return; id = item.id + "~" + n; e = estadoDoItem({ ...item, id }); }
    mapa.set(id, e);
  });
  return mapa;
}
function textoDoEstado(e) {
  const k = valorAtual(e), forca = (m) => (m ? { m } : {});
  if (!k.d) return k.v;
  const o = e.s.filter((x) => x !== k).map((x) => ({ d: x.d, ...forca(x.m), i: JSON.parse(x.v) }));
  return k.v.slice(0, -1) + ',"_v":' + JSON.stringify({ d: k.d, c: e.c, ...forca(k.m), ...(o.length ? { o } : {}) }) + "}";
}
/* Junta o que está no espelho. Mesma operação com OUTRO texto: quem mexeu foi uma versão antiga do app (ela guarda o _v sem entender).
   Vira uma operação nova, para não ser perdida nem confundida com a anterior. */
function unirComEspelho(e, lido) {
  const alheio = e && lido.s.find((x) => e.s.some((y) => y.d === x.d && y.v !== x.v));
  if (!alheio) return unir(e, lido);
  return operar(unir(e, { c: lido.c, s: lido.s.filter((x) => x !== alheio && !e.s.some((y) => y.d === x.d)) }), alheio.v);
}
// Efeito de um item de operação sobre o que está no registro (roda dentro da transação). null = apagar a anotação de exclusão
function aplicarItem(atual, item, seq, posicao) {
  if (item.esquecer) return atual && atual.s.length ? atual : null;
  const u = unir(atual && { c: atual.c, s: atual.s }, { c: item.c, s: item.s });
  const s = u.s.map((x) => (x.d && !x.q ? { ...x, q: seq } : x)), base = { nome: item.nome, id: item.id, pos: atual ? atual.pos : seq + posicao / 1e6, c: u.c, s };
  if (s.length) return base;
  const antes = atual && !atual.s.length ? atual : null;                  // a hora serve só para saber quais anotações são antigas
  return { ...base, em: item.em || (antes && antes.em) || Date.now(), nuvem: Boolean(item.nuvem || (antes && antes.nuvem)) };
}

/* ---------- 2. Registro ---------- */
const MovixRegistro = (function () {
  const BANCO = "movix-registro" + MovixEspaco.sufixo, VERSAO_BANCO = 1, MAX_OPERACOES = 200, PRAZO_MS = 20000, REPETIR_MS = 5000;
  /* Versões. FORMATO: o que este código sabe gravar. MINIMO: o menor formato que ainda pode gravar junto com ele. Uma versão futura que
     mudar o formato aumenta os dois; na primeira abertura ela anota o mínimo no banco e toda aba com formato menor para de gravar
     (a conferência é feita dentro de cada transação) e pede para atualizar. */
  const FORMATO = 1, MINIMO = 1;
  const LISTAS = ["movimentacoes", "combustivel", "estimativas", "manutencoes", "turnos", "objetivos", "veiculos", "servicos", "atendimentos", "clientes", "fontes", "turnoFontes", "pagamentosFonte",
    "produtos", "movimentosProduto", "profissionais", "pagamentosComissao", "agenda", "contas", "orcamentos"];
  const SYNC = "movix:sync", MARCA_PREF = "movix:marca:", EPOCA = "movix:epoca", MARCA_LISTA = "movix:lista:", SUMIDOS = "movix:sumidos", CAIXA = "movix:pendente:", MARCADOR_RESTAURACAO = "movix:backup-recuperacao";
  const PREFERENCIAS = ["metaSemanal", "metaMensal", "remuneracao", "perfil", "fidelidade", "veiculoAtivo", "turnoAtual", "turnoEncerrado", "atividadeJornada"].map((n) => "motograna:" + n).concat(SYNC);
  const chaveDaLista = (nome) => "motograna:" + nome;
  const valido = (i) => Boolean(i) && typeof i === "object" && typeof i.id === "string";
  const ler = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const gravarChave = (k, v) => { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); };
  const chavesCom = (prefixo) => { const l = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(prefixo)) l.push(k); } return l; };
  const resumo = (t) => { if (t === null) return "-"; let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return h.toString(36) + ":" + t.length; };
  /* Marca de quem escreveu a configuração no espelho: "resumo@vez". A vez cresce a cada gravação da chave no espelho e vai com ela para o
     registro (campo v). Resumo que confere = foi esta versão do app: vez maior que a do registro = gravação que ainda não tinha chegado lá
     (a aba fechou antes); igual ou menor = o espelho voltou no tempo. Resumo que não confere = foi uma versão antiga do app.
     v: só para um texto que veio do registro. */
  const lerMarcaPref = (k) => { const [h, v] = (ler(MARCA_PREF + k) || "").split("@"); return { h, v: Number(v) || 0 }; };
  const marcar = (k, t, v) => { const vez = v || lerMarcaPref(k).v + 1; try { localStorage.setItem(MARCA_PREF + k, resumo(t) + "@" + vez); } catch (e) { /* na dúvida, abrir() trata como versão antiga */ } return vez; };
  const erroDe = (codigo) => Object.assign(new Error(codigo), { codigo });

  let db = null, visto = 0, carregado = null, desatualizada = false, congelado = false, canal = null, numero = 0, aoReceber = null;
  const espelhoAtrasado = new Set();

  /* --- Banco --- */
  function abrirBanco() {
    return new Promise((ok, nao) => {
      if (typeof indexedDB === "undefined" || !indexedDB) return nao(erroDe("sem_indexeddb"));
      const rq = indexedDB.open(BANCO, VERSAO_BANCO), prazo = setTimeout(() => nao(erroDe("banco_nao_respondeu")), PRAZO_MS);
      rq.onupgradeneeded = () => {
        const d = rq.result;
        d.createObjectStore("meta", { keyPath: "chave" });
        d.createObjectStore("registros", { keyPath: ["nome", "id"] });
        d.createObjectStore("operacoes", { keyPath: "seq" }).createIndex("op", "op", { unique: true });
        d.createObjectStore("preferencias", { keyPath: "chave" });
      };
      rq.onerror = () => { clearTimeout(prazo); nao(rq.error && rq.error.name === "VersionError" ? erroDe("versao_antiga") : rq.error || erroDe("banco")); };
      rq.onsuccess = () => {
        clearTimeout(prazo); const d = rq.result;
        d.onversionchange = () => { d.close(); db = null; bloquear(); };       // uma versão mais nova do app vai mudar o banco
        d.onclose = () => { db = null; };
        ok(d);
      };
    });
  }
  const LOJAS = ["meta", "registros", "operacoes", "preferencias"];
  /* Uma transação. corpo(tx, saida, passo) faz os pedidos. Resolve SÓ no "complete"; qualquer erro desfaz tudo e rejeita. */
  async function transacao(modo, corpo, folgada) {
    if (!db) db = await abrirBanco();
    return new Promise((ok, nao) => {
      const saida = {}; let motivo = null, tx;
      tx = db.transaction(LOJAS, modo, modo === "readwrite" ? { durability: folgada ? "relaxed" : "strict" } : undefined);
      const falhar = (e) => { motivo = motivo || e; try { tx.abort(); } catch (x) { /* já terminou */ } };
      const prazo = setTimeout(() => falhar(erroDe("tempo_esgotado")), PRAZO_MS);
      tx.oncomplete = () => { clearTimeout(prazo); ok(saida); };
      tx.onabort = () => { clearTimeout(prazo); nao(motivo || tx.error || erroDe("transacao_desfeita")); };
      const passo = (f) => (ev) => { try { f(ev.target.result); } catch (e) { falhar(e); } };
      try { corpo(tx, saida, passo); } catch (e) { falhar(e); }
    });
  }
  function conferirVersao(controle) {
    if (!controle) throw erroDe("registro_ausente");
    if (controle.minimo > FORMATO) throw erroDe("versao_antiga");
  }
  // op: { op, itens: [{ nome, id, c, s, nuvem?, esquecer? }], prefs: [[chave, texto]] }
  function gravarOperacao(op) {
    if (desatualizada || congelado) return Promise.reject(erroDe(desatualizada ? "versao_antiga" : "restaurando"));
    const folgada = !op.itens.length && op.prefs.every(([k]) => k === "motograna:turnoAtual");       // andamento do turno: muitas vezes por minuto
    return transacao("readwrite", (tx, saida, passo) => {
      const [M, R, O, P] = LOJAS.map((n) => tx.objectStore(n));
      saida.registros = [];
      M.get("controle").onsuccess = passo((controle) => {
        conferirVersao(controle);
        O.index("op").get(op.op).onsuccess = passo((ja) => {
          const seq = saida.seq = ja ? ja.seq : controle.seq + 1;
          saida.repetida = Boolean(ja);
          op.itens.forEach((item, i) => {
            R.get([item.nome, item.id]).onsuccess = passo((atual) => {
              const novo = ja ? atual || null : aplicarItem(atual, item, seq, i);
              if (!ja) { if (novo) R.put(novo); else R.delete([item.nome, item.id]); }
              saida.registros.push(novo || { nome: item.nome, id: item.id, fora: true });
            });
          });
          if (ja) return;
          op.prefs.forEach(([chave, texto, v]) => {
            P.get(chave).onsuccess = passo((p) => P.put({ ...p, chave, texto, q: seq, v: Math.max(v || 0, ((p && p.v) || 0) + 1) }));
          });
          O.put({ seq, op: op.op, itens: op.itens.map((x) => [x.nome, x.id]), prefs: op.prefs.map(([k]) => k) });
          O.delete(IDBKeyRange.upperBound(seq - MAX_OPERACOES));
          M.put({ ...controle, seq });
        });
      });
    }, folgada);
  }
  // O que foi confirmado depois de "desde" (null = tudo)
  function lerNovidades(desde) {
    return transacao("readonly", (tx, saida, passo) => {
      const [M, R, O, P] = LOJAS.map((n) => tx.objectStore(n));
      Object.assign(saida, { seq: 0, registros: [], preferencias: [] });
      M.get("controle").onsuccess = passo((controle) => {
        saida.controle = controle;
        if (!controle) return;
        saida.seq = controle.seq;
        const tudo = () => { R.getAll().onsuccess = passo((l) => { saida.registros = l.sort((a, b) => a.pos - b.pos); }); P.getAll().onsuccess = passo((l) => { saida.preferencias = l; }); };
        if (desde === null) return tudo();
        O.getAll(IDBKeyRange.lowerBound(desde, true)).onsuccess = passo((ops) => {
          if (ops.length !== controle.seq - desde || ops.some((o) => o.tudo)) return tudo();        // ficou muito tempo parada: lê de novo
          const ids = new Map(), prefs = new Set();
          ops.forEach((o) => { o.itens.forEach(([nome, id]) => ids.set(nome + ":" + id, [nome, id])); o.prefs.forEach((k) => prefs.add(k)); });
          ids.forEach(([nome, id]) => { R.get([nome, id]).onsuccess = passo((r) => saida.registros.push(r || { nome, id, fora: true })); });
          prefs.forEach((k) => { P.get(k).onsuccess = passo((p) => { if (p) saida.preferencias.push(p); }); });
        });
      });
    });
  }

  /* --- Fila desta aba: uma transação por vez, na ordem em que o app pediu --- */
  let cadeia = Promise.resolve(), fundo = null, timer = null;
  const naCaixa = new Map();                       // op -> itens ainda não confirmados
  const serial = (f) => { const r = cadeia.then(f, f); cadeia = r.catch(() => {}); return r; };
  const novaOperacao = () => ABA + ":" + ++numero;
  function guardarCaixa() {
    const l = [...naCaixa].map(([op, itens]) => ({ op, itens: Array.isArray(itens) ? itens : [...itens.values()] })).filter((x) => x.itens.length);
    const texto = l.length ? JSON.stringify(l) : null;
    gravarChave(CAIXA + ABA, texto);
    if (localStorage.getItem(CAIXA + ABA) !== texto) throw erroDe("sem_espaco");      // aceitou e descartou
  }
  const guardarCaixaSePuder = () => { try { guardarCaixa(); } catch (e) { try { localStorage.removeItem(CAIXA + ABA); } catch (x) { /* bloqueado */ } } };
  function confirmada(r, op) {
    naCaixa.delete(op.op); guardarCaixaSePuder();
    if (r.seq === visto + 1) visto = r.seq; else if (r.seq > visto) atualizar();
    avisar(r.seq);
    return r;
  }
  const avisar = (seq) => { if (canal) try { canal.postMessage(seq); } catch (e) { /* as outras abas veem ao voltar */ } };
  function avaliar(e) { if (e && e.codigo === "versao_antiga") bloquear(); throw e; }
  async function descarregar() {
    while (fundo) {
      const f = fundo; fundo = null;
      try {
        const r = confirmada(await gravarOperacao({ op: f.op, itens: [...f.itens.values()], prefs: [...f.prefs].map(([k, x]) => [k, x.t, x.v]) }), f);
        if (aoReceber && r.registros.length) aoReceber(r.registros, []);
      } catch (e) {                                  // nada sai da fila: volta para ela, sem cobrir o que chegou depois
        if (fundo) { naCaixa.delete(fundo.op); fundo.itens.forEach((x, k) => { const a = f.itens.get(k); f.itens.set(k, a && !x.esquecer && !a.esquecer ? { ...x, ...unir(a, x), nuvem: x.nuvem || a.nuvem } : x); }); fundo.prefs.forEach((t, k) => f.prefs.set(k, t)); }
        fundo = f; naCaixa.set(f.op, f.itens); guardarCaixaSePuder();
        return avaliar(e);
      }
    }
  }
  function agendar() {
    clearTimeout(timer); timer = null;
    serial(descarregar).catch(() => { if (!congelado && !desatualizada) timer = setTimeout(agendar, REPETIR_MS); });
  }
  // Mudança feita pelo próprio app ou pela sincronização: já está no espelho; entra no registro em seguida
  function anotar(itens, prefs) {
    if (!itens.length && !(prefs && prefs.length)) return;
    if (!fundo) { fundo = { op: novaOperacao(), itens: new Map(), prefs: new Map() }; agendar(); }
    itens.forEach((x) => { const k = x.nome + ":" + x.id, a = fundo.itens.get(k); fundo.itens.set(k, { ...x, nuvem: Boolean(x.nuvem || (a && !a.esquecer && !x.esquecer && !x.s.length && a.nuvem)) }); });
    (prefs || []).forEach(([k, t]) => fundo.prefs.set(k, { t, v: marcar(k, t) }));
    if (itens.length) { naCaixa.set(fundo.op, fundo.itens); guardarCaixaSePuder(); }
  }
  // Espera o registro confirmar tudo o que foi anotado; rejeita se não conseguiu
  const confirmado = () => serial(descarregar);
  /* Operação do usuário: resolve só depois de confirmada. exigirCaixa: sem lugar na caixa de saída, recusa ANTES de gravar. */
  function gravar(itens, prefs, exigirCaixa) {
    const op = { op: novaOperacao(), itens, prefs: prefs || [] };
    if (itens.length) {
      naCaixa.set(op.op, itens);
      try { guardarCaixa(); } catch (e) { if (exigirCaixa) { naCaixa.delete(op.op); guardarCaixaSePuder(); return Promise.reject(erroDe("sem_espaco")); } guardarCaixaSePuder(); }
    }
    return serial(async () => {
      if (fundo) try { await descarregar(); } catch (e) { /* continua na fila; esta operação decide por si */ }
      try {
        const r = confirmada(await gravarOperacao(op), op);
        if (fundo) op.prefs.forEach(([k]) => fundo.prefs.delete(k));
        return r;
      } catch (e) { naCaixa.delete(op.op); guardarCaixaSePuder(); return avaliar(e); }
    });
  }
  let atualizando = false, denovo = false;
  async function atualizar() {                       // outra aba confirmou alguma coisa (ou esta ficou parada)
    if (!carregado || congelado || desatualizada) return;
    if (atualizando) { denovo = true; return; }
    atualizando = true;
    try { do { denovo = false; const r = await lerNovidades(visto); if (r.seq > visto) { visto = r.seq; if (aoReceber) aoReceber(r.registros, r.preferencias.filter((p) => p.chave !== SYNC)); } } while (denovo); }
    catch (e) { /* tenta no próximo aviso */ } finally { atualizando = false; }
  }

  /* --- Abertura --- */
  const lerEspelho = () => ({
    listas: Object.fromEntries(LISTAS.map((n) => [n, estadosDoTexto(ler(chaveDaLista(n)), valido)])),
    marcas: chavesCom(MARCA_EXCLUSAO).map((k) => { const [nome, ...r] = k.slice(MARCA_EXCLUSAO.length).split(":"), m = lerMarca(ler(k)); return m && { ...m, nome, id: r.join(":") }; }).filter((m) => m && LISTAS.includes(m.nome)),
    prefs: PREFERENCIAS.map((k) => [k, ler(k)])
  });
  const itensDoEspelho = (esp) => LISTAS.flatMap((nome) => [...(esp.listas[nome] || [])].map(([id, e]) => ({ nome, id, ...e })))
    .concat(esp.marcas.filter((m) => !(esp.listas[m.nome] && esp.listas[m.nome].has(m.id))).map((m) => ({ nome: m.nome, id: m.id, c: m.c, s: [], em: m.em, nuvem: Boolean(m.nuvem) })));
  const sha256 = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");

  /* Primeira abertura com o registro. Nada do localStorage é apagado nem convertido.
     1) cópia de tudo, conferida por SHA-256; 2) uma transação cria o registro inteiro; 3) confere registro por registro.
     Interrompida em qualquer ponto: o registro não existe (ou existe inteiro) e a próxima abertura recomeça. */
  async function migrar() {
    const chaves = {};
    chavesCom("motograna:").concat(chavesCom(MARCA_EXCLUSAO), ler(SYNC) === null ? [] : [SYNC]).sort().forEach((k) => { chaves[k] = ler(k); });
    const conteudo = JSON.stringify(chaves), hash = await sha256(conteudo);
    await transacao("readwrite", (tx) => { tx.objectStore("meta").put({ chave: "copia-inicial", criadoEm: new Date().toISOString(), conteudo, sha256: hash }); });
    if (!(await copiaInicial()).integra) throw erroDe("copia_nao_confere");
    const esp = lerEspelho(), itens = itensDoEspelho(esp);
    const r = await transacao("readwrite", (tx, saida, passo) => {
      const [M, R, O, P] = LOJAS.map((n) => tx.objectStore(n));
      M.get("controle").onsuccess = passo((ja) => {
        if (ja) { saida.jaExistia = true; return; }             // outra aba terminou antes
        R.clear(); P.clear(); O.clear();
        itens.forEach((x, i) => R.put(aplicarItem(null, x, 1, i)));
        esp.prefs.forEach(([chave, texto]) => { if (texto !== null) P.put({ chave, texto, q: 1, v: 1, ini: resumo(texto) }); });
        M.put({ chave: "controle", seq: 1, formato: FORMATO, minimo: MINIMO, copia: hash, epoca: 0 });
      });
    });
    if (r.jaExistia) return;
    const lido = await lerNovidades(null), por = new Map(lido.registros.map((x) => [x.nome + ":" + x.id, x]));
    if (lido.registros.length === itens.length && itens.every((x) => { const g = por.get(x.nome + ":" + x.id); return g && mesmoEstado(g, x); })) return;
    await transacao("readwrite", (tx) => { tx.objectStore("meta").delete("controle"); });
    throw erroDe("migracao_nao_confere");
  }
  async function copiaInicial() {
    let c = null;
    await transacao("readonly", (tx, saida, passo) => { tx.objectStore("meta").get("copia-inicial").onsuccess = passo((x) => { c = x; }); });
    return c ? { criadoEm: c.criadoEm, sha256: c.sha256, chaves: JSON.parse(c.conteudo), integra: (await sha256(c.conteudo)) === c.sha256 } : { integra: false };
  }
  // Operações que uma aba deixou sem confirmar ao fechar. Aba ainda aberta: a caixa é dela.
  async function caixasAbandonadas() {
    const vivas = temTravas() ? new Set((await navigator.locks.query()).held.map((l) => l.name)) : new Set();
    return chavesCom(CAIXA).filter((k) => k !== CAIXA + ABA && !vivas.has("movix-aba:" + k.slice(CAIXA.length))).map((chave) => {
      let l = []; try { l = JSON.parse(ler(chave)); } catch (e) { /* ilegível: nada foi confirmado dela */ }
      const bom = (x) => valido(x) && LISTAS.includes(x.nome) && (x.esquecer || (contextoValido(x.c) && Array.isArray(x.s)));
      return { chave, ops: (Array.isArray(l) ? l : []).filter((o) => o && typeof o.op === "string" && Array.isArray(o.itens)).map((o) => ({ op: o.op, itens: o.itens.filter(bom), prefs: [] })) };
    });
  }
  async function abrir() {
    let r = await lerNovidades(null);
    if (!r.controle) { await migrar(); r = await lerNovidades(null); }
    conferirVersao(r.controle);
    if (r.controle.minimo < MINIMO || r.controle.formato < FORMATO) await transacao("readwrite", (tx, s, passo) => { const M = tx.objectStore("meta"); M.get("controle").onsuccess = passo((c) => M.put({ ...c, formato: Math.max(c.formato, FORMATO), minimo: Math.max(c.minimo, MINIMO) })); });
    // Depois de uma restauração, um espelho (e uma caixa) de ANTES dela não vale mais: o navegador caiu e o localStorage voltou no tempo
    const epoca = r.controle.epoca, superado = (Number(ler(EPOCA)) || 0) < epoca;
    if (superado) chavesCom(CAIXA).forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* ignora */ } });
    const caixas = await caixasAbandonadas();
    for (const cx of caixas) for (const op of cx.ops) await gravarOperacao(op);
    if (caixas.some((c) => c.ops.length)) r = await lerNovidades(null);

    let sumidos = [];
    // O que o espelho sabe e o registro não: mudança anotada no último instante ou feita por uma versão antiga do app.
    // Restauração de backup interrompida: o espelho está pela metade e não vale nada; o registro tem o estado inteiro de antes.
    if (ler(MARCADOR_RESTAURACAO) === null && !superado) {
      const esp = lerEspelho(), por = new Map(r.registros.map((x) => [x.nome + ":" + x.id, x])), itens = [], prefs = [];
      sumidos = procurarSumidos(r.registros, esp);
      itensDoEspelho(esp).forEach((x) => {
        const g = por.get(x.nome + ":" + x.id), u = unirComEspelho(g && { c: g.c, s: g.s }, { c: x.c, s: x.s });
        if (!g || !mesmoEstado(g, u) || (x.nuvem && !g.nuvem && !g.s.length && mesmoEstado(g, x))) itens.push({ nome: x.nome, id: x.id, ...u, ...(u.s.length ? {} : { em: x.em, nuvem: x.nuvem }) });
      });
      const guardadas = new Map(r.preferencias.map((p) => [p.chave, p]));
      esp.prefs.forEach(([k, t]) => {
        const p = guardadas.get(k), { h, v } = lerMarcaPref(k), daqui = h === resumo(t);
        if (t === null || (p && (p.texto === t || (daqui ? v <= p.v : !h && p.ini === resumo(t))))) return;       // igual, ou o espelho voltou no tempo
        prefs.push([k, k === SYNC && p && !daqui ? pausarDepoisDeVersaoAntiga(t) : t]);
      });
      if (itens.length || prefs.length) { await gravarOperacao({ op: novaOperacao(), itens, prefs }); r = await lerNovidades(null); }
    }
    visto = r.seq;
    if (sumidos.length) guardarSumidos(sumidos);
    carregado = Object.fromEntries(LISTAS.map((n) => [n, new Map()]));
    r.registros.forEach((x) => { if (carregado[x.nome]) carregado[x.nome].set(x.id, { c: x.c, s: x.s }); });
    refazerEspelho(r, superado);
    caixas.forEach((c) => { try { localStorage.removeItem(c.chave); } catch (e) { /* repetir não muda nada */ } });
    if (typeof BroadcastChannel === "function") { canal = new BroadcastChannel("movix-registro"); canal.onmessage = (ev) => (ev.data === "antiga" ? avisarAntigaAberta() : atualizar()); avisar(r.seq); }      // o que esta abertura concluiu (caixas, espelho) interessa às abas já abertas
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => { if (!document.hidden) atualizar(); });
      window.addEventListener("pageshow", () => atualizar());
    }
    return "ok";
  }
  /* Registros que sumiram: esta versão gravou o espelho com eles, uma versão antiga o regravou sem eles. Pode ter sido uma exclusão da pessoa
     ou uma perda (duas abas antigas, lista corrompida): daqui não dá para saber. Os registros voltam, como sempre, e a pessoa decide um a um
     (script.js). MARCA_LISTA = "resumo@seq": o texto da lista que esta versão gravou e até qual operação ele inclui. */
  const marcarLista = (nome, texto) => { try { localStorage.setItem(MARCA_LISTA + nome, resumo(texto) + "@" + visto); } catch (e) { try { localStorage.removeItem(MARCA_LISTA + nome); } catch (x) { /* bloqueado */ } } };
  function procurarSumidos(registros, esp) {
    const marcas = new Set(esp.marcas.map((m) => m.nome + ":" + m.id)), por = {};
    LISTAS.forEach((nome) => { const [h, q] = (ler(MARCA_LISTA + nome) || "").split("@"); if (h && esp.listas[nome] && h !== resumo(ler(chaveDaLista(nome)))) por[nome] = Number(q) || 0; });
    return registros.filter((x) => x.nome in por && x.s.length && !esp.listas[x.nome].has(x.id) && !marcas.has(x.nome + ":" + x.id)
      && Math.floor(x.pos) <= por[x.nome] && x.s.every((k) => !k.d || (k.q && k.q <= por[x.nome]))).map((x) => [x.nome, x.id, resumo(valorAtual(x).v)]);
  }
  const lerSumidos = () => { try { const l = JSON.parse(ler(SUMIDOS)); return Array.isArray(l) ? l.filter((x) => Array.isArray(x) && x.length === 3 && LISTAS.includes(x[0])) : []; } catch (e) { return []; } };
  function guardarSumidos(novos) {               // sem lugar para anotar: não pergunta nada e mantém tudo
    const l = lerSumidos().filter((x) => !novos.some((y) => y[0] === x[0] && y[1] === x[1])).concat(novos);
    try { if (l.length) localStorage.setItem(SUMIDOS, JSON.stringify(l)); else localStorage.removeItem(SUMIDOS); } catch (e) { /* mantém tudo */ }
  }
  const esquecerSumidos = () => { try { localStorage.removeItem(SUMIDOS); } catch (e) { /* pergunta de novo */ } };

  /* A versão antiga sincronizou depois desta: ela não conhece as exclusões nem a ordem daqui, e o que ela anotou como "já enviado" pode não
     bater com o registro. A sincronização fica pausada até o usuário ativar de novo (com cópia de segurança e conferência completa). */
  let syncPausada = false;
  function pausarDepoisDeVersaoAntiga(texto) {
    try { const s = JSON.parse(texto); if (!s || !s.ativo) return texto; syncPausada = true; return JSON.stringify({ ...s, ativo: false, snapshot: {}, ultimoPull: {}, enviando: {}, migracao: null }); } catch (e) { return texto; }
  }
  function refazerEspelho(r, superado) {
    const excluidos = [];
    if (superado) try { localStorage.setItem(EPOCA, String(r.controle.epoca)); } catch (e) { /* tenta na próxima abertura */ }
    LISTAS.forEach((nome) => {
      const E = carregado[nome], g = estadosDoTexto(ler(chaveDaLista(nome)), valido), vivos = [...E].filter(([, e]) => e.s.length);
      if (g ? g.size === vivos.length && vivos.every(([id, e]) => g.has(id) && mesmoEstado(e, g.get(id)) && !foraDeOrdem(e, g.get(id))) : !vivos.length) { if (g) marcarLista(nome, ler(chaveDaLista(nome))); return; }
      try { localStorage.setItem(chaveDaLista(nome), "[" + vivos.map(([, e]) => textoDoEstado(e)).join(",") + "]"); marcarLista(nome, ler(chaveDaLista(nome))); } catch (e) { espelhoAtrasado.add(nome); if (superado) localStorage.removeItem(chaveDaLista(nome)); }      // sem lugar: melhor nada do que a lista de antes da restauração
    });
    r.registros.forEach((x) => { if (!x.s.length) excluidos.push(x); });
    excluidos.forEach((x) => {
      const chave = MARCA_EXCLUSAO + x.nome + ":" + x.id, m = lerMarca(ler(chave));
      if (!m || Boolean(m.nuvem) !== x.nuvem || !mesmoEstado({ c: m.c, s: [] }, x)) try { localStorage.setItem(chave, JSON.stringify({ em: x.em, c: x.c, ...(x.nuvem ? { nuvem: true } : {}) })); } catch (e) { espelhoAtrasado.add(x.nome); }
    });
    r.preferencias.forEach((p) => { if (ler(p.chave) !== p.texto) try { gravarChave(p.chave, p.texto); } catch (e) { espelhoAtrasado.add(p.chave); } marcar(p.chave, p.texto, p.v); });
  }

  /* --- Restauração de backup (backup-local.js, com a trava exclusiva: nenhuma outra aba aberta) ---
     As chaves restauradas e conferidas passam a ser a verdade, numa transação só. Se ela falhar, o registro continua como estava. */
  async function substituir() {
    if (!db && typeof indexedDB === "undefined") throw erroDe("sem_indexeddb");
    await serial(async () => {});                    // termina o que estava em curso
    const esp = lerEspelho(), itens = itensDoEspelho(esp).filter((x) => x.s.length), ids = new Set(itens.map((x) => x.nome + ":" + x.id));
    const r = await transacao("readwrite", (tx, saida, passo) => {
      const [M, R, O, P] = LOJAS.map((n) => tx.objectStore(n));
      M.get("controle").onsuccess = passo((controle) => {
        conferirVersao(controle);
        const seq = controle.seq + 1;
        R.getAll().onsuccess = passo((l) => {
          l.forEach((x) => { if (x.s.length || ids.has(x.nome + ":" + x.id)) R.delete([x.nome, x.id]); });     // a exclusão do que NÃO voltou continua valendo
          itens.forEach((x, i) => R.put(aplicarItem(null, x, seq, i)));
        });
        esp.prefs.forEach(([chave, texto]) => P.put({ chave, texto, q: seq, v: 1, ini: resumo(texto) }));      // a época nova já invalida qualquer espelho anterior
        O.put({ seq, op: novaOperacao(), tudo: true, itens: [], prefs: [] });
        saida.seq = seq; saida.epoca = (controle.epoca || 0) + 1;
        M.put({ ...controle, seq, epoca: saida.epoca });
      });
    });
    fundo = null; naCaixa.clear(); guardarCaixaSePuder();
    visto = r.seq; esp.prefs.forEach(([k, t]) => marcar(k, t, 1));
    try { localStorage.setItem(EPOCA, String(r.epoca)); } catch (e) { /* a abertura refaz o espelho pelo registro */ }
    congelado = true;                                // esta página ainda tem os dados velhos na memória: não grava mais nada até recarregar
  }

  /* --- Versões antigas ---
     A versão antiga grava direto no localStorage e só respeita uma coisa: ela não abre enquanto outra janela segura a trava "movix-dados"
     em modo exclusivo (era a trava da restauração) e a segura em modo compartilhado enquanto está aberta. Então:
     • a GUARDIÃ segura "movix-dados" exclusiva o tempo todo: nenhuma antiga abre junto. É um SharedWorker (guarda.js), que vive enquanto
       houver qualquer aba nova; onde ele não existe (Android), é a primeira aba nova;
     • se uma antiga já está aberta, a trava não é concedida e o app novo espera, sem ler nem gravar nada, pedindo para fechá-la;
     • as abas novas só entram com a guardiã de pé, e ficam na fila para substituí-la se ela cair. Uma antiga que estivesse esperando na fila pode receber a trava nesse instante: a substituta a TOMA de volta. Sem a
       trava, a antiga não sincroniza mais (regra dela mesma) e o que ela gravar só mexe no espelho; avisamos para fechar aquela janela. */
  const TRAVA_ANTIGA = "movix-dados", GUARDA = "movix-guarda", PRESENCA = "movix-presenca";
  const temTravas = () => typeof navigator !== "undefined" && Boolean(navigator.locks) && typeof navigator.locks.query === "function";
  const paraSempre = () => new Promise(() => {});
  let guarda = null;                               // a referência mantém o worker ligado a esta janela
  function iniciarGuarda() { try { guarda = typeof SharedWorker === "function" ? new SharedWorker("guarda.js", { name: "movix-guarda" }) : null; } catch (e) { guarda = null; } return guarda; }
  function entrar() {
    if (!temTravas()) return Promise.resolve();      // sem Web Locks o app nem abre (backup-local.js)
    const L = navigator.locks, presas = async () => (await L.query()).held;
    L.request("movix-aba:" + ABA, paraSempre);
    return new Promise((ok, nao) => {
      let dentro = false, verificando = false, naFila = false;
      const inicio = Date.now(), worker = iniciarGuarda();
      const tela = setTimeout(() => { if (!dentro) mostrarEspera(); }, 200);
      const guardiaDePe = (l) => { const g = l.find((x) => x.name === GUARDA); return Boolean(g) && l.some((x) => x.name === TRAVA_ANTIGA && x.mode === "exclusive" && x.clientId === g.clientId); };
      const verificar = async () => {
        if (dentro || verificando) return;
        verificando = true;
        try {
          const l = await presas();
          if (!naFila && (!worker || l.some((x) => x.name === GUARDA) || Date.now() - inicio > 3000)) { naFila = true; guardar(); }     // o worker tem a vez
          if (guardiaDePe(l)) await new Promise((segue) => {        // anuncia a presença e confere DE NOVO: a guardiã pode ter saído no meio
            L.request(PRESENCA, { mode: "shared" }, async () => {
              if (!guardiaDePe(await presas())) return segue();
              dentro = true; clearInterval(ronda); clearTimeout(tela); esconderEspera(); segue(); ok();
              return paraSempre();
            }).catch(segue);
          });
        } finally { verificando = false; }
      };
      const ronda = setInterval(verificar, 150);
      const guardar = () => L.request(GUARDA, async () => {
        const l = await presas(), tomar = dentro || l.some((x) => x.name === PRESENCA);
        if (tomar && l.some((x) => x.name === TRAVA_ANTIGA && x.mode === "shared")) avisarAntigaAberta();
        await L.request(TRAVA_ANTIGA, tomar ? { steal: true } : { mode: "exclusive" }, () => { verificar(); return paraSempre(); });
      }).catch((e) => { if (dentro) setTimeout(guardar, 1000); else nao(e); });          // perdeu a trava com o app aberto: volta para a fila
      verificar();
    });
  }

  /* --- Telas --- */
  function caixaDeTela(id, texto, cor, botao) {
    if (typeof document === "undefined" || document.getElementById(id)) return;
    const d = document.createElement("div"), p = document.createElement("div");
    d.id = id; d.setAttribute("role", "alert"); p.style.maxWidth = "34em"; p.textContent = texto; d.append(p);
    d.style.cssText = "position:fixed;z-index:2147483647;left:0;right:0;top:0;padding:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;color:#fff;font:16px/1.5 system-ui,sans-serif;background:" + cor;
    if (botao) d.style.bottom = "0"; else d.style.padding = "10px 16px";
    if (botao === "recarregar") { const b = document.createElement("button"); b.type = "button"; b.textContent = "Atualizar"; b.style.cssText = "padding:10px 20px;font:inherit;border:0;border-radius:8px"; b.addEventListener("click", () => location.reload()); d.append(b); }
    (document.body || document.documentElement).append(d);
  }
  const mostrarEspera = () => caixaDeTela("movixEspera", "Há uma janela do Movix aberta com a versão antiga, ou restaurando um backup. Conclua o que estiver fazendo nela e feche-a (ou atualize a página): esta janela abre sozinha em seguida. Nenhum dado foi alterado.", "#0f172a", "espera");
  const esconderEspera = () => { const d = document.getElementById("movixEspera"); if (d) d.remove(); };
  const avisarAntigaAberta = () => caixaDeTela("movixVersaoAntiga", "Há uma janela com a versão antiga do Movix aberta. Feche-a: o que for registrado nela pode não ser aproveitado.", "#92400e");
  const bloquear = () => { desatualizada = true; caixaDeTela("movixBloqueio", "O Movix foi atualizado em outra janela e esta ficou com a versão antiga. Para proteger seus dados, ela não grava mais nada. Atualize a página para continuar.", "#0f172a", "recarregar"); };

  return {
    FORMATO, LISTAS, PREFERENCIAS, entrar, abrir, anotar, confirmado, gravar, atualizar, substituir, copiaInicial, espelhoAtrasado,
    congelar: (sim) => { congelado = sim; if (!sim) agendar(); }, parada: () => desatualizada || congelado,
    estados: (nome) => (carregado && carregado[nome]) || new Map(),
    marcarLista, lerSumidos, esquecerSumidos, resumo, marcar, pronto: () => Boolean(carregado),
    syncPausadaPorVersaoAntiga: () => syncPausada,
    definirReceptor: (f) => { aoReceber = f; }
  };
})();
