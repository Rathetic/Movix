/* IndexedDB mínimo em memória para os testes em Node: transações de escrita em fila única, tudo-ou-nada, "complete" assíncrono.
   NÃO comprova durabilidade nem concorrência real: isso é do registro_chromium.js.
   banco.falhar = (loja, valor) => true faz a gravação falhar como falta de espaço (a transação inteira é desfeita). */
"use strict";
const chaveTexto = (k) => JSON.stringify(k);
const comparar = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : chaveTexto(a) < chaveTexto(b) ? -1 : chaveTexto(a) > chaveTexto(b) ? 1 : 0);
// rapido: usa microtarefas (muitos cenários). aoConfirmar(valores): registros gravados por uma transação confirmada, na ordem das confirmações.
function criarIdb({ rapido = false } = {}) {
  const depois = rapido ? queueMicrotask : setImmediate;
  const bancos = new Map(), B = { falhar: null, aoConfirmar: null, transacoes: 0, bancos };
  B.IDBKeyRange = { lowerBound: (v, aberto) => (k) => (aberto ? comparar(k, v) > 0 : comparar(k, v) >= 0), upperBound: (v, aberto) => (k) => (aberto ? comparar(k, v) < 0 : comparar(k, v) <= 0) };
  const copia = (v) => (v === undefined ? undefined : structuredClone(v));
  function transacao(banco, modo, porta) {
    const tx = { error: null, pedidos: [], fim: false, antes: null, gravados: [] };
    const pedir = (f) => { if (tx.fim) throw new Error("TransactionInactiveError"); const r = {}; tx.pedidos.push([r, f]); return r; };
    const loja = (nome) => {
      const L = banco.lojas.get(nome), dados = () => banco.dados.get(nome), chaveDe = (v) => (Array.isArray(L.chave) ? L.chave.map((c) => v[c]) : v[L.chave]);
      const casa = (q) => (typeof q === "function" ? q : (k) => chaveTexto(k) === chaveTexto(q));
      return {
        get: (k) => pedir(() => copia((dados().get(chaveTexto(k)) || [])[1])),
        getAll: (q) => pedir(() => [...dados().values()].filter(([k]) => q === undefined || casa(q)(k)).sort((a, b) => comparar(a[0], b[0])).map(([, v]) => copia(v))),
        put: (v) => { const c = copia(v); return pedir(() => { if (B.falhar && B.falhar(nome, c)) throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" }); if (nome === "registros") tx.gravados.push(c); dados().set(chaveTexto(chaveDe(c)), [chaveDe(c), c]); }); },
        delete: (q) => pedir(() => { [...dados().values()].forEach(([k]) => { if (casa(q)(k)) dados().delete(chaveTexto(k)); }); }),
        clear: () => pedir(() => { dados().clear(); }),
        index: (n) => ({ get: (v) => pedir(() => { const x = [...dados().values()].find(([, r]) => r[L.indices[n]] === v); return x && copia(x[1]); }) })
      };
    };
    tx.objectStore = loja;
    tx.abort = () => { if (tx.fim) throw new Error("InvalidStateError"); tx.fim = true; if (tx.antes) banco.dados = tx.antes; depois(() => { if (tx.onabort) tx.onabort(); tx.soltar(); }); };
    const rodar = () => {
      if (modo === "readwrite") { tx.antes = new Map([...banco.dados].map(([n, m]) => [n, new Map(m)])); B.transacoes++; }
      while (!tx.fim && tx.pedidos.length) {
        const [r, f] = tx.pedidos.shift();
        try { r.result = f(); } catch (e) { tx.error = e; tx.abort(); return; }
        if (r.onsuccess) r.onsuccess({ target: r });
      }
      if (!tx.fim) { tx.fim = true; if (modo === "readwrite" && B.aoConfirmar) B.aoConfirmar(tx.gravados); depois(() => { if (tx.oncomplete) tx.oncomplete(); tx.soltar(); }); }
    };
    const entrar = () => { banco.fila = banco.fila.then(() => new Promise((ok) => { tx.soltar = ok; depois(rodar); })); };
    if (porta) porta(entrar); else entrar();                 // porta: o teste decide quando a transação desta aba entra na fila do banco
    return tx;
  }
  B.fabrica = (porta) => ({
    open(nome, versao) {
      const rq = {};
      depois(() => {
        let b = bancos.get(nome); const novo = !b;
        if (novo) { b = { versao, lojas: new Map(), dados: new Map(), fila: Promise.resolve() }; bancos.set(nome, b); }
        if (versao < b.versao) { rq.error = Object.assign(new Error("versão"), { name: "VersionError" }); rq.onerror({ target: rq }); return; }
        rq.result = { transaction: (l, modo) => transacao(b, modo || "readonly", porta), close() {}, objectStoreNames: { contains: (n) => b.lojas.has(n) },
          createObjectStore: (n, o) => { const L = { chave: o.keyPath, indices: {} }; b.lojas.set(n, L); b.dados.set(n, new Map()); return { createIndex: (i, campo) => { L.indices[i] = campo; } }; } };
        if (novo && rq.onupgradeneeded) rq.onupgradeneeded({ target: rq });
        rq.onsuccess({ target: rq });
      });
      return rq;
    }
  });
  B.indexedDB = B.fabrica(null);
  B.tudo = (loja, nome = "movix-registro") => { const b = bancos.get(nome); return b ? [...b.dados.get(loja).values()].map(([, v]) => copia(v)) : []; };
  return B;
}
module.exports = { criarIdb };
