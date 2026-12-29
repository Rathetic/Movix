/* =====================================================
   Movix – gera termos.html, privacidade.html e excluir-conta.html (raiz e www/) a partir de docs/legal/*.md
     node tools/gerar-documentos-legais.js             grava as páginas
     node tools/gerar-documentos-legais.js --conferir  só confere; sai com erro se alguma página estiver diferente da origem
   Refeito em 22/12/2026, a partir das páginas publicadas, porque o gerador original não está no repositório.
   Todas usam docs/legal/molde.html. A de exclusão recebe também exclusao-de-conta.estilo.css e exclusao-de-conta.formulario.html.
   Markdown aceito: #, ##, ###, parágrafo, lista com "- " (dois espaços por nível), tabela com |, **negrito** e [texto](endereço).
   ===================================================== */
"use strict";
const fs = require("fs"), path = require("path");
const RAIZ = process.env.MOVIX_RAIZ || path.join(__dirname, ".."), PASTA = "docs/legal/", MOLDE = PASTA + "molde.html";
// só na página que pede a senha; o mesmo bloco está no <head> do index.html
const MOLDURA = `  <script>
    /* Contra clickjacking: dentro de uma moldura (iframe) de OUTRO site, a página some e tenta sair dela, para ninguém ser levado a
       tocar em botões escondidos. O cabeçalho HTTP que faria isso não existe no GitHub Pages. O app abre os documentos em moldura própria (permitido). */
    (function () {
      if (window.self === window.top) return;
      try { if (window.top.location.origin === location.origin) return; } catch (e) {}
      document.documentElement.style.setProperty("display", "none", "important");
      try { window.top.location.replace(location.href); } catch (e) {}
    })();
  </script>
`;
const DOCUMENTOS = [
  { origem: "termos-de-uso.md", pagina: "termos.html", titulo: "Termos de Uso – MOVIX",
    descricao: "Regras de uso do MOVIX: planos Free e Premium, teste gratuito, assinaturas, cancelamento, responsabilidades e contato." },
  { origem: "politica-de-privacidade.md", pagina: "privacidade.html", titulo: "Política de Privacidade – MOVIX",
    descricao: "Como o MOVIX trata os seus dados: o que é coletado, para quê, onde fica, com quem é compartilhado e como exercer seus direitos (LGPD)." },
  { origem: "exclusao-de-conta.md", pagina: "excluir-conta.html", titulo: "Exclusão de conta – MOVIX",
    descricao: "Como pedir a exclusão da sua conta do MOVIX e dos dados guardados no servidor, como a identidade é confirmada e o que acontece com os dados.",
    estilo: "exclusao-de-conta.estilo.css", anexo: "exclusao-de-conta.formulario.html",
    scripts: MOLDURA + '  <script src="config.js"></script>\n  <script src="excluir-conta.js" defer></script>\n' }
];

const escapar = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inline = (t) => escapar(t).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
const ancora = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function lista(itens, nivel) {
  let html = "<ul>";
  while (itens.length && itens[0].nivel === nivel) {
    html += "<li>" + inline(itens.shift().texto);
    if (itens.length && itens[0].nivel > nivel) html += lista(itens, itens[0].nivel);
    html += "</li>";
  }
  return html + "</ul>";
}

function tabela(b) {
  const linhas = b.split("\n").map((l) => { if (!/^\|.*\|$/.test(l)) throw new Error("Linha de tabela inválida: " + l); return l.slice(1, -1).split("|").map((c) => c.trim()); });
  if (linhas.length < 3 || !linhas[1].every((c) => /^-+$/.test(c)) || linhas.some((l) => l.length !== linhas[0].length)) throw new Error("Tabela inválida: " + b.slice(0, 60));
  const linha = (celulas, marca) => "<tr>" + celulas.map((c) => "<" + marca + ">" + inline(c) + "</" + marca + ">").join("") + "</tr>";
  return '<div class="tabela" role="region" aria-label="Tabela" tabindex="0"><table><thead>' + linha(linhas[0], "th") + "</thead><tbody>" + linhas.slice(2).map((l) => linha(l, "td")).join("") + "</tbody></table></div>";
}

function gerar(md, molde) {
  const blocos = md.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "").trim().split(/\n\s*\n/);
  const secoes = [], corpo = blocos.map((b) => {
    const t = b.match(/^(#{1,3}) (.+)$/);
    if (t && t[1].length === 1) return "<h1>" + inline(t[2]) + "</h1>";
    if (t) {
      const id = ancora(t[2]), n = t[1].length;
      if (n === 2) secoes.push('<li><a href="#' + id + '">' + inline(t[2].replace(/^\d+\. /, "")) + "</a></li>");
      return "<h" + n + ' id="' + id + '">' + inline(t[2]) + "</h" + n + ">";
    }
    if (b.startsWith("- ")) {
      const itens = b.split("\n").map((l) => { const m = l.match(/^( *)- (.+)$/); if (!m) throw new Error("Linha de lista inválida: " + l); return { nivel: m[1].length / 2, texto: m[2] }; });
      const html = lista(itens, 0);
      if (itens.length) throw new Error("Nível de lista inválido: " + itens[0].texto);
      return html;
    }
    if (b.startsWith("|")) return tabela(b);
    if (/^#|\n- /.test(b)) throw new Error("Separe os blocos com uma linha em branco: " + b.slice(0, 60));
    return "<p>" + inline(b.replace(/\n/g, " ")) + "</p>";
  });
  corpo.splice(2, 0, '<nav class="sumario" aria-label="Sumário"><p>Sumário</p><ol>' + secoes.join("") + "</ol></nav>");   // depois do título e da data
  return molde.replace("{{CONTEUDO}}", () => corpo.join("\n"));
}

// a página inteira de um documento. ler(arquivo) devolve o texto de um arquivo do projeto
function montar(doc, ler) {
  const partes = { ORIGEM: doc.origem, PAGINA: doc.pagina, TITULO: escapar(doc.titulo), DESCRICAO: escapar(doc.descricao), SCRIPTS: doc.scripts || "",
    ESTILO: doc.estilo ? ler(PASTA + doc.estilo) : "", ANEXO: doc.anexo ? ler(PASTA + doc.anexo) : "" };
  return gerar(ler(PASTA + doc.origem), ler(MOLDE).replace(/\{\{(ORIGEM|PAGINA|TITULO|DESCRICAO|SCRIPTS|ESTILO|ANEXO)\}\}/g, (_, nome) => partes[nome]));
}

module.exports = { gerar, montar, DOCUMENTOS };

if (require.main === module) {
  const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8").replace(/\r\n/g, "\n"), conferir = process.argv.includes("--conferir");
  for (const doc of DOCUMENTOS) {
    const html = montar(doc, ler);
    for (const f of [doc.pagina, "www/" + doc.pagina]) {
      if (!conferir) { fs.writeFileSync(path.join(RAIZ, f), html); console.log("gerado: " + f); continue; }
      const ok = fs.existsSync(path.join(RAIZ, f)) && ler(f) === html;
      console.log((ok ? "[OK]    " : "[FALHA] ") + f);
      if (!ok) process.exitCode = 1;
    }
  }
}
