/* Várias abas do MESMO navegador, rodando o registro.js e a gravação do script.js REAIS, com o modelo de armazenamento do Chromium:
   • cada aba tem a sua cópia do localStorage; as gravações entram numa ordem única e chegam às outras abas depois;
   • enquanto a aba tem gravação própria a confirmar numa chave, a cópia dela ignora o que chega das outras nessa chave;
   • o evento "storage" leva o texto que a outra aba gravou, mesmo que ele já tenha sido coberto;
   • cada transação do IndexedDB (_idb_fake.js) só entra na fila do banco quando o teste libera: uma aba "ocupada" confirma depois.
   Quem escolhe a ordem de tudo é o teste. relogio: "normal", "parado" ou "louco" (salta para a frente e para trás). */
"use strict";
const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const { criarIdb } = require("./_idb_fake");
const RAIZ = process.env.MOVIX_RAIZ || path.join(__dirname, "..");
const LISTA = "motograna:movimentacoes", OUTRA = "motograna:objetivos", CAIXA = "movix:pendente:";
const fonte = fs.readFileSync(path.join(RAIZ, "script.js"), "utf8");
const registro = new vm.Script(fs.readFileSync(path.join(RAIZ, "registro.js"), "utf8"), { filename: "registro.js" });
const ini = fonte.indexOf("const MAX_MARCAS_ANTIGAS"), fim = fonte.indexOf("const gravacaoConfirmada");
const codigo = new vm.Script(`
const CHAVE_STORAGE = "${LISTA}", CHAVES_EXTRAS = { objetivos: "${OUTRA}" }, extras = { objetivos: [] }; let movimentacoes = [];
const registroValido = (i) => Boolean(i) && typeof i.id === "string", itemExtraValido = (n, i) => registroValido(i);
${fonte.slice(ini, fim)}
${/* a revisão feita na abertura do app */ fonte.slice(fonte.indexOf("function revisarMarcas()"), fonte.indexOf("const limparMarcas"))}
const lista = () => movimentacoes, salvar = (nuvem) => gravarLista("movimentacoes", nuvem), chegou = aoMudarEmOutraAba;
NOMES_LISTAS().forEach(abrirLista);
{ const aplicar = aplicarConfirmados; aplicarConfirmados = (l) => { entregou(JSON.stringify(l)); return aplicar(l); }; }
MovixRegistro.definirReceptor((l) => aplicarConfirmados(l));
revisarMarcas();
`);
function sorteio(seed) {
  const r = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { r, ate: (n) => Math.floor(r() * n), chance: (p) => r() < p };
}
const folga = () => new Promise((r) => setImmediate(r));      // deixa terminar tudo o que não depende do teste
function navegador(inicial, { relogio = "normal", rnd = sorteio(1), espaco = Infinity } = {}) {
  let agora = 1.8e12; const disco = new Map([[LISTA, JSON.stringify(inicial)], [OUTRA, "[]"]]), log = [], abas = [], idb = criarIdb({ rapido: true });
  const nav = { abas, log, disco, idb, espaco, falharChave: null, gravacoes: 0, ordem: new Map(), passar(ms) { agora += ms; },
    async abrir() {
      const a = { n: abas.length, pos: log.length, cache: new Map(disco), minhas: new Map(), viva: true, entregues: new Set(), portoes: [], avisos: 0, timers: [], abrindo: true };   // entregues: valores que já chegaram a esta aba
      const valores = (t) => { for (const m of t.matchAll(/valor\\*":(\d+)/g)) a.entregues.add(Number(m[1])); };
      const anotar = (k, v) => { if (k === LISTA && v) valores(v); return v; };
      const publicar = (k, v) => { v === null ? a.cache.delete(k) : a.cache.set(k, v); a.minhas.set(k, (a.minhas.get(k) || 0) + 1); v === null ? disco.delete(k) : disco.set(k, v); log.push({ aba: a.n, k, v }); if (!k.startsWith(CAIXA)) nav.gravacoes++; };
      const ls = { getItem: (k) => anotar(k, a.cache.has(k) ? a.cache.get(k) : null), removeItem: (k) => { if (a.cache.has(k)) publicar(k, null); }, key: (i) => [...a.cache.keys()][i] ?? null, get length() { return a.cache.size; },
        setItem: (k, v) => { if (k === nav.falharChave) throw new Error("QuotaExceededError"); let t = String(v).length; a.cache.forEach((x, c) => { if (c !== k) t += x.length; }); if (t > nav.espaco) throw new Error("QuotaExceededError"); if (a.cache.get(k) !== String(v)) publicar(k, String(v)); } };
      const Relogio = class extends Date { static now() { return relogio === "parado" ? 1.8e12 : relogio === "louco" ? 1.8e12 + (rnd.ate(2e7) - 1e7) * 1000 : agora; } };
      const canal = class { postMessage() { abas.forEach((x) => { if (x !== a) x.avisos++; }); } close() {} };
      a.ctx = vm.createContext({ localStorage: ls, Date: Relogio, entregou: valores, TextEncoder, structuredClone, BroadcastChannel: canal, IDBKeyRange: idb.IDBKeyRange,
        indexedDB: idb.fabrica((entrar) => { if (a.abrindo) entrar(); else if (a.viva) a.portoes.push(entrar); }),
        navigator: { locks: { query: async () => ({ held: abas.concat(a).filter((x) => x.viva && x.nome).map((x) => ({ name: "movix-aba:" + x.nome })) }) } },
        setTimeout: (f, ms) => { const t = { f, ms }; a.timers.push(t); return t; }, clearTimeout: (t) => { a.timers = a.timers.filter((x) => x !== t); },
        crypto: { subtle: require("node:crypto").webcrypto.subtle, getRandomValues: (u) => { for (let i = 0; i < u.length; i++) u[i] = rnd.ate(4294967296); return u; } } });
      registro.runInContext(a.ctx);
      a.ev = (c) => vm.runInContext(c, a.ctx); a.json = (c) => JSON.parse(a.ev("JSON.stringify(" + c + ")"));
      a.nome = a.ev("ABA"); abas.push(a);
      await a.ev("MovixRegistro.abrir()"); valores(a.ev('JSON.stringify([...MovixRegistro.estados("movimentacoes")])')); codigo.runInContext(a.ctx); await folga(); a.abrindo = false;
      a.valor = (id) => { const l = a.json("lista()").filter((x) => x.id === id); if (l.length > 1) throw new Error("registro duplicado: " + id); return l.length ? l[0].valor : null; };
      const mudar = { editar: (id, v) => `lista().find((x) => x.id === "${id}").valor = ${v};`, criar: (id, v) => `lista().push({ id: "${id}", valor: ${v} });`, excluir: (id) => `movimentacoes = lista().filter((x) => x.id !== "${id}");` };
      a.editar = (id, v, nuvem) => a.ev(mudar.editar(id, v) + `salvar(${Boolean(nuvem)})`);
      a.criar = (id, v, nuvem) => a.ev(mudar.criar(id, v) + `salvar(${Boolean(nuvem)})`);
      a.excluir = (id, nuvem) => a.ev(mudar.excluir(id) + `salvar(${Boolean(nuvem)})`);
      /* operação do usuário, até o fim: só depois de confirmada ela aparece. falha: "lista" (a 2ª lista não cabe no espelho) ou "banco" (a transação falha) */
      a.usuario = async (acao, falha) => {
        if (falha === "lista") nav.falharChave = OUTRA; if (falha === "banco") idb.falhar = (loja) => loja === "operacoes";
        let r; a.ev("gravarOuDesfazer(() => { " + acao + " salvar(); " + (falha === "lista" ? 'extras.objetivos.push({ id: "o" }); gravarLista("objetivos");' : "") + " })").then((x) => { r = x; });
        try { for (let n = 0; r === undefined; n++) { if (n > 50) throw new Error("a operação não terminou"); await folga(); while (a.portoes.length) a.portoes.shift()(); await folga(); } } finally { nav.falharChave = null; idb.falhar = null; }
        return r;
      };
      Object.entries(mudar).forEach(([nome, f]) => { a[nome + "Confirmando"] = (id, v) => a.usuario(f(id, v)); });
      a.fechar = () => { a.viva = false; a.portoes = []; };
      a.atrasada = () => a.viva && (a.pos < log.length || a.portoes.length > 0 || a.avisos > 0);
      a.receberEspelho = () => { const m = log[a.pos++]; if (m.aba === a.n) { a.minhas.set(m.k, a.minhas.get(m.k) - 1); return; }
        if (!a.minhas.get(m.k)) { m.v === null ? a.cache.delete(m.k) : a.cache.set(m.k, m.v); }
        anotar(m.k, m.v); a.ctx.__k = m.k; a.ctx.__v = m.v; a.ev("chegou(__k, __v)"); };
      a.confirmar = async () => { await folga(); while (a.portoes.length) { a.portoes.shift()(); await folga(); } };       // libera as transações desta aba
      a.receber = async () => {
        const l = [a.pos < log.length && (() => a.receberEspelho()), a.portoes.length && (() => a.portoes.shift()()), a.avisos && (() => { a.avisos = 0; a.ev("void MovixRegistro.atualizar()"); })].filter(Boolean);
        l[rnd.ate(l.length)](); await folga();
      };
      return a;
    },
    /* entrega tudo, em ordem aleatória entre as abas. Estoura se elas não pararem de se regravar (laço). */
    async assentar(limite = 3000) {
      await folga();
      for (let n = 0; ; n++) {
        const l = abas.filter((a) => a.atrasada());
        if (!l.length) { const t = abas.filter((a) => a.viva).flatMap((a) => a.timers.filter((x) => x.ms <= 5000).map((x) => [a, x])); if (!t.length) return n; t.forEach(([a, x]) => { a.timers = a.timers.filter((y) => y !== x); x.f(); }); await folga(); continue; }   // novas tentativas agendadas
        if (n > limite) throw new Error("LAÇO: as abas não param de se regravar");
        await l[rnd.ate(l.length)].receber();
      }
    }
  };
  // ordem das confirmações, vista de fora: a primeira transação confirmada que contém o valor
  let k = 0; idb.aoConfirmar = (l) => { k++; l.forEach((x) => { if (x.nome === "movimentacoes") x.s.forEach((s) => { const v = JSON.parse(s.v).valor; if (!nav.ordem.has(v)) nav.ordem.set(v, k); }); }); };
  return nav;
}
module.exports = { navegador, sorteio, folga, RAIZ, LISTA, CAIXA };
