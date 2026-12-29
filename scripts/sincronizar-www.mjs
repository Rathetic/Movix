#!/usr/bin/env node
/* Sincroniza o espelho www/ (servido pelo app Android via Capacitor) com os .js da raiz.
   Copia cada arquivo .js da raiz para www/, mantendo idênticos. NÃO toca em:
   - index.html (www/ tem capacitor.js + CSP própria do app, de propósito)
   - www/capacitor.js (runtime do Capacitor, só existe em www/)
   Uso: node scripts/sincronizar-www.mjs
   O teste testes/espelho-www.teste.js falha se os .js divergirem — rode este script para corrigir. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(RAIZ, "www");

if (!fs.existsSync(WWW) || !fs.statSync(WWW).isDirectory()) {
  console.error("www/ não existe. Abortando."); process.exit(1);
}

const jsDaRaiz = fs.readdirSync(RAIZ).filter((f) => f.endsWith(".js") && fs.statSync(path.join(RAIZ, f)).isFile());
let copiados = 0, iguais = 0;
for (const f of jsDaRaiz) {
  const origem = path.join(RAIZ, f), destino = path.join(WWW, f);
  const src = fs.readFileSync(origem);
  if (fs.existsSync(destino) && fs.readFileSync(destino).equals(src)) { iguais++; continue; }
  fs.writeFileSync(destino, src);
  console.log("  atualizado: www/" + f);
  copiados++;
}
console.log(`\nwww/ sincronizado: ${copiados} atualizado(s), ${iguais} já igual(is), ${jsDaRaiz.length} .js no total.`);
