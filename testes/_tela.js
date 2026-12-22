/* Funções usadas DENTRO da página (Chromium) para medir a tela. */
"use strict";
module.exports = {
  // Palavras partidas no meio: a mesma palavra ocupa mais de uma linha
  partidas: (raiz) => { const ruins = [], w = document.createTreeWalker(document.querySelector(raiz), NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) { if (!t.parentElement.offsetParent) continue; for (const m of t.data.matchAll(/[\p{L}\p{N}]+/gu)) { const r = document.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); if (new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size > 1) ruins.push(m[0]); } } return ruins; },
  // Linhas "rótulo valor" coladas: menos de 6 px entre o fim de um e o começo do outro, na mesma altura
  grudados: (raiz) => [...document.querySelectorAll(raiz + " p")].filter((p) => p.offsetParent && p.children.length === 2 && [...p.children].every((s) => s.tagName === "SPAN" && s.textContent)).filter((p) => { const f = (s) => { const r = document.createRange(); r.selectNodeContents(s); return r.getBoundingClientRect(); }, a = f(p.children[0]), b = f(p.children[1]); return b.top < a.bottom - 2 && b.left - a.right < 6; }).map((p) => p.textContent),
  estouro: () => document.documentElement.scrollWidth - document.documentElement.clientWidth
};
