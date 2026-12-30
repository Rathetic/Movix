/* Movix – abrir o SITE sem internet (não é usado no app Android, que já traz os arquivos).
   Regra única: com internet, a página vem SEMPRE da rede, como antes. A cópia guardada só é usada quando a rede falha ao
   abrir a página. Por isso ninguém fica preso em versão antiga.
   - Uma página aberta sem internet usa só a cópia (nunca mistura arquivos de duas versões).
   - A cópia é trocada inteira ou não é trocada: se faltar um arquivo, ou se eles forem de publicações diferentes, fica a anterior.
   - Só guarda arquivos públicos do app. Nenhum lançamento, conta ou resposta do servidor passa por aqui.
   Para desligar: publicar um sw.js que apague os caches "movix-offline-" e chame registration.unregister(). */
"use strict";
const PREFIXO = "movix-offline-", COMPLETO = "/__copia-completa";
const ARQUIVOS = ["index.html", "style.css", "config.js", "registro.js", "guarda.js", "backup-local.js", "catalogo-veiculos.js", "script.js", "auth.js", "sync.js", "planos.js", "frete.js", "lobby.js", "editar.js", "copias.js", "negocio.js", "agenda.js", "contas.js", "cobranca.js", "conforto.js", "assistente.js", "ferramentas.js", "nav.js",
  "privacidade.html", "termos.html", "excluir-conta.html", "excluir-conta.js", "manual.html", "404.html", "fonts/inter-400.woff2", "fonts/inter-600.woff2", "fonts/inter-700.woff2", "fonts/inter-800.woff2",
  "img/logo-movix-finance-540.webp", "img/mascote-topo.webp", "img/mascote-abastecer.webp", "img/mascote-meta.webp", "img/mascote-jornada.webp", "img/mascote-motorista.webp", "img/mascote-barbeira.webp", "img/mascote-descanso.webp",
  "img/tela-inicio.webp", "img/tela-jornada.webp", "img/tela-servicos.webp", "img/tela-clientes.webp", "img/tela-agenda.webp", "img/tela-financeiro.webp", "img/tela-recebimentos.webp", "img/tela-graficos.webp", "img/tela-cofrinho.webp", "img/tela-recordes.webp", "img/tela-frete.webp", "img/tela-garagem.webp", "img/tela-planos.webp", "img/tela-conta.webp", "img/tela-backup.webp", "img/tela-ajuda.webp",
  "manifest.webmanifest", "img/icon-192.png", "img/apple-touch-icon.png", "img/favicon-16.png", "img/favicon-32.png", "img/favicon.ico"];
const MESMA_PUBLICACAO_MS = 60000;   // o GitHub Pages marca todos os arquivos de uma publicação com poucos segundos de diferença
const semRede = new Set();           // páginas abertas a partir da cópia
const endereco = (arquivo) => new URL(arquivo, self.registration.scope).href;
const versao = (r) => r.headers.get("last-modified") || r.headers.get("etag") || "";

async function copiaAtual() {
  const nomes = (await caches.keys()).filter((n) => n.startsWith(PREFIXO)).sort().reverse();
  for (const n of nomes) { const c = await caches.open(n); if (await c.match(COMPLETO)) return { nome: n, cache: c }; }
  return null;
}
let guardando = null;
async function guardar() {
  const atual = await copiaAtual(), pagina = await fetch(endereco("index.html"), { cache: "no-cache" });
  if (!pagina.ok) return "pagina indisponivel";
  const antiga = atual && await atual.cache.match(endereco("index.html"));
  const lista = atual && await atual.cache.match(COMPLETO).then((r) => r.text());
  // cada publicação renova a data de todos os arquivos: mesma versão do index = mesma publicação
  if (antiga && lista === ARQUIVOS.join() && versao(antiga) && versao(antiga) === versao(pagina)) return "ja guardada";
  const respostas = await Promise.all(ARQUIVOS.map((a) => (a === "index.html" ? pagina : fetch(endereco(a), { cache: "no-cache" }))));
  if (respostas.some((r) => !r.ok || r.redirected)) return "arquivo indisponivel";
  const datas = respostas.map((r) => Date.parse(r.headers.get("last-modified"))).filter((t) => !isNaN(t));
  if (datas.length && Math.max(...datas) - Math.min(...datas) > MESMA_PUBLICACAO_MS) return "publicacoes diferentes";
  const nome = PREFIXO + String(Date.now()).padStart(15, "0"), cache = await caches.open(nome);
  try {
    await Promise.all(respostas.map((r, i) => cache.put(endereco(ARQUIVOS[i]), r)));
    await cache.put(COMPLETO, new Response(ARQUIVOS.join()));      // por último: sem esta marca a cópia não vale
  } catch (erro) { await caches.delete(nome); return "sem espaco"; }
  await Promise.all((await caches.keys()).filter((n) => n.startsWith(PREFIXO) && n !== nome).map((n) => caches.delete(n)));
  return "guardada";
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("message", (ev) => {
  if (ev.data !== "guardar-copia") return;
  if (!guardando) guardando = guardar().catch(() => "sem rede").finally(() => { guardando = null; });
  ev.waitUntil(guardando.then((r) => { if (ev.ports[0]) ev.ports[0].postMessage(r); }));
});

async function daCopia(url) {
  const c = await copiaAtual(); if (!c) return null;
  const u = new URL(url), base = new URL(self.registration.scope).pathname, caminho = u.pathname === base ? base + "index.html" : u.pathname;
  return (await c.cache.match(u.origin + caminho)) || null;
}
// Saiu versão nova: a cópia antiga é apagada na hora, para nunca abrir uma versão anterior à que já foi usada com estes dados.
async function descartarSeMudou(url, resposta) {
  const u = new URL(url), base = new URL(self.registration.scope).pathname;
  if (!resposta.ok || (u.pathname !== base && u.pathname !== base + "index.html")) return;
  const c = await copiaAtual(), antiga = c && await c.cache.match(endereco("index.html"));
  if (antiga && versao(antiga) !== versao(resposta)) await caches.delete(c.nome);
}
self.addEventListener("fetch", (ev) => {
  const q = ev.request, u = new URL(q.url);
  if (q.method !== "GET" || u.origin !== self.location.origin) return;          // Supabase, mapas e pagamento: nunca passam por aqui
  if (q.mode === "navigate") {
    const rede = fetch(q);
    ev.waitUntil(rede.then((r) => descartarSeMudou(q.url, r)).catch(() => {}));
    ev.respondWith(rede.catch(async (erro) => {
      const r = await daCopia(q.url); if (!r) throw erro;
      if (ev.resultingClientId) semRede.add(ev.resultingClientId);
      return r;
    }));
  } else if (semRede.has(ev.clientId)) {
    ev.respondWith(daCopia(q.url).then((r) => r || fetch(q)));
  } else if (q.destination === "image" || q.destination === "font") {
    // fotos das telas e letras só são pedidas quando a tela abre: a internet pode ter caído depois, ou o navegador ter encerrado este arquivo e esvaziado semRede
    ev.respondWith(fetch(q).catch(async (erro) => { const r = await daCopia(q.url); if (!r) throw erro; return r; }));
  } else if (q.destination === "sharedworker") {                                // a guarda das abas (guarda.js) não informa a página que a pediu
    ev.respondWith(fetch(q).catch(async (erro) => { const r = await daCopia(q.url); if (!r) throw erro; return r; }));
  }
});
