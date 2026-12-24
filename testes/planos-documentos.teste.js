/* Código, tela Planos, Ajuda e Termos têm de dizer o mesmo sobre os planos (decisões de 22/12/2026).
   Free: 5 serviços, 10 clientes, 1 programa de fidelidade. PRO (24/12/2026): sem esses limites, com indicadores, produtos e materiais,
   comissões, relatórios e planilha. Nenhum texto promete o que o código não libera, nem deixa de citar o que ele libera.
   Se um teste daqui falhar porque o APP mudou, atualize os textos: docs/legal/*.md + node tools/gerar-documentos-legais.js. */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const RAIZ = process.env.MOVIX_RAIZ || path.join(__dirname, "..");
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), "utf8"), limpo = (t) => t.replace(/\s+/g, " ").trim();
const doc = (f) => { const d = new JSDOM(ler(f)).window.document; d.querySelectorAll("script,style").forEach((x) => x.remove()); return d; };
// o texto entre um título dos Termos ("7.1.", "8.") e o próximo do mesmo nível ou acima
function item(d, numero) {
  const h = [...d.querySelectorAll("h2,h3")].find((x) => x.textContent.startsWith(numero + " ")); assert.ok(h, "falta o item " + numero);
  let t = h.textContent, e = h.nextElementSibling;
  for (; e && !/^H[23]$/.test(e.tagName); e = e.nextElementSibling) t += " " + e.textContent;
  return limpo(t);
}

test("código: limites do Free aplicados nos quatro cadastros", () => {
  const m = ler("planos.js").match(/LIMITES_FREE = Object\.freeze\(\{ veiculos: (\d+), servicos: (\d+), clientes: (\d+), fidelidade: (\d+) \}\)/);
  assert.deepEqual(m.slice(1).map(Number), [1, 5, 10, 1]);
  assert.match(ler("script.js"), /limiteDoPlano\("servicos"/); assert.match(ler("script.js"), /limiteDoPlano\("clientes"/);
  assert.match(ler("script.js"), /limiteDoPlano\("fidelidade"/); assert.match(ler("script.js"), /limiteDoPlano\("veiculos"/);
  assert.match(ler("config.js"), /vendas: false/, "ao ligar as vendas, revise antes os textos de fidelidade (Planos, Ajuda e Termos)");
});

for (const pasta of ["", "www/"]) {
  const onde = pasta || "raiz", app = doc(pasta + "index.html"), termos = doc(pasta + "termos.html");
  const futuros = [...app.querySelectorAll("#premiumPlanejado li")].map((x) => limpo(x.textContent));
  const cartoes = [...app.querySelectorAll(".plano-card")].map((x) => { const c = x.cloneNode(true); c.querySelectorAll("#premiumPlanejado").forEach((y) => y.remove()); return limpo(c.textContent); });
  const ajuda = (pergunta) => limpo([...app.querySelectorAll('[data-pagina="ajuda"] details')].find((x) => x.querySelector("summary").textContent.includes(pergunta)).textContent);
  const planos = limpo(app.querySelector('[data-pagina="planos"]').textContent);

  test(onde + ": os limites do Free são os mesmos na tela Planos, na Ajuda e nos Termos", () => {
    assert.match(cartoes[0], /Até 5 serviços, 10 clientes e 1 programa de fidelidade/); assert.match(cartoes[0], /até 1 veículo/);
    assert.match(ajuda("O que o Free inclui"), /até 1 veículo, 5 serviços, 10 clientes e 1 programa de fidelidade/);
    const free = item(termos, "7.1.");
    for (const parte of [/até 5 serviços/, /até 10 clientes/, /1 programa de fidelidade/, /um veículo ativo/]) assert.match(free, parte);
    assert.doesNotMatch(free, /sem limite|ilimitad/i);
  });
  test(onde + ": os benefícios PRO já disponíveis são os mesmos nos três", () => {
    assert.match(cartoes[1], /Veículos, serviços e clientes ilimitados/); assert.match(ajuda("O que o PRO acrescenta"), /veículos, serviços e clientes ilimitados/);
    assert.match(item(termos, "7.2."), /veículos, serviços e clientes ilimitados/);
    for (const t of [cartoes[1], ajuda("O que o PRO acrescenta"), item(termos, "7.2.")]) { assert.match(t, /rentabilidade/); assert.match(t, /12,90/); assert.match(t, /119,90/); }
  });
  test(onde + ": tudo o que o código libera no PRO está nos três textos, e nada do que já existe continua como Em breve", () => {
    const recursos = Object.keys(new Function("return " + ler(pasta + "planos.js").match(/RECURSOS = Object\.freeze\((\{[^}]*\})\)/)[1])());
    const nomes = { indicadores: /indicadores (avançados )?de rentabilidade|indicadores avançados/i, produtos: /produtos e materiais/i, comissoes: /comissões/i, relatorios: /relatórios avançados/i, planilha: /planilha.{0,3}\(CSV\)/i };
    assert.deepEqual(recursos.sort(), Object.keys(nomes).sort(), "função nova no PRO: cite em Planos, Ajuda e Termos 7.2");
    for (const t of [cartoes[1], ajuda("O que o PRO acrescenta"), item(termos, "7.2.")]) {
      for (const k of recursos) assert.match(t, nomes[k], k);
      assert.match(t, /programas de fidelidade ilimitados/i); assert.doesNotMatch(t, /1 programa de fidelidade/);
      for (const f of futuros) assert.equal(t.toLowerCase().includes(f.toLowerCase()), false, f);
    }
    assert.doesNotMatch(planos.replace("A contratação do PRO estará disponível em breve", ""), /em breve/i);
  });
  test(onde + ": Planos, Ajuda e Termos avisam que as listas do trabalho não são sincronizadas, nem no PRO", () => {
    assert.match(cartoes[1], /ficam só neste aparelho e no backup/); assert.match(ajuda("O que o PRO acrescenta"), /ficam só no aparelho e no backup/);
    assert.match(item(termos, "7.2."), /não são sincronizados com a conta, nem no Premium/);
    const sync = ler(pasta + "sync.js"); for (const k of ["produtos", "movimentosProduto", "profissionais", "pagamentosComissao"]) assert.doesNotMatch(sync, new RegExp("motograna:" + k), k + " passou a sincronizar: revise os textos");
  });
  test(onde + ": os Termos separam as funcionalidades futuras e não prometem data", () => {
    const f = item(termos, "7.5.");
    for (const parte of [/Em breve/, /não estão disponíveis/, /não fazem parte do que é contratado/, /sem data/]) assert.match(f, parte);
  });
  test(onde + ": idade mínima e direito de arrependimento", () => {
    assert.match(item(termos, "4."), /18 anos ou mais/); assert.doesNotMatch(item(termos, "4."), /responsável legal/); assert.match(ler(pasta + "auth.js"), /idade < 18/);
    assert.match(item(termos, "8."), /desistir em até 7 dias.*devolvido por inteiro/); assert.match(ajuda("Posso desistir"), /até 7 dias.*devolvido por inteiro/);
    assert.match(limpo(app.getElementById("blocoAssinar").textContent), /desistir em até 7 dias/);
  });
  test(onde + ": enquanto o app disser que a assinatura chega em breve, os Termos não a dão como disponível", () => {
    const emBreve = /vendas: false/.test(ler(pasta + "config.js")) && /estará disponível em breve/.test(app.getElementById("assinarIndisponivel").textContent);
    assert.equal(/só é possível quando o aplicativo mostrar o botão de assinatura/.test(item(termos, "8.")), emBreve);
  });
  test(onde + ": Premium é ligado a PRO na primeira vez que aparece e no título do item 7.2", () => {
    termos.querySelectorAll("nav").forEach((x) => x.remove());
    const t = limpo(termos.body.textContent), i = t.indexOf("Premium");
    assert.match(t.slice(i, i + 60), /^Premium \(no aplicativo, PRO\)/); assert.match(item(termos, "7.2."), /^7\.2\. Premium \(PRO\)/);
    assert.match(item(termos, "7.2."), /Premium e PRO são o mesmo plano/);
  });
}

const { DOCUMENTOS, montar } = require("../tools/gerar-documentos-legais.js");
const paginas = DOCUMENTOS.map((d) => d.pagina);
const config = new Function(ler("config.js") + "; return MOVIX_CONFIG;")();

test("as páginas dos três documentos são exatamente o que docs/legal/*.md gera", () => {
  assert.deepEqual(paginas, ["termos.html", "privacidade.html", "excluir-conta.html"]);
  for (const d of DOCUMENTOS) for (const f of [d.pagina, "www/" + d.pagina]) assert.equal(ler(f) === montar(d, ler), true, f + ": edite docs/legal/" + d.origem + " e rode node tools/gerar-documentos-legais.js");
});
for (const pasta of ["", "www/"]) {
  const onde = pasta || "raiz", d = Object.fromEntries(paginas.map((p) => [p, doc(pasta + p)])), app = doc(pasta + "index.html");
  const texto = (p) => { const c = d[p].body.cloneNode(true); c.querySelectorAll("nav").forEach((x) => x.remove()); return limpo(c.textContent); };
  test(onde + ": cada documento explica que Premium é o PRO na primeira vez que o cita", () => {
    for (const p of paginas) assert.match(texto(p).slice(texto(p).indexOf("Premium")), /^Premium \(no aplicativo, PRO\)/, p);
  });
  test(onde + ": links, âncoras, itens citados e e-mail dos documentos existem", () => {
    for (const p of paginas) {
      for (const a of d[p].querySelectorAll("a[href]")) {
        const h = a.getAttribute("href");
        if (h.startsWith("#")) assert.ok(d[p].getElementById(h.slice(1)), p + " " + h);
        else if (h.startsWith("mailto:")) assert.equal(h, "mailto:" + config.links.suporteEmail, p);
        else { assert.match(h, /^[a-z-]+\.html$/, p + " " + h); assert.ok(fs.existsSync(path.join(RAIZ, pasta, h)), p + " " + h); }
      }
      const titulos = [...d[p].querySelectorAll("h2,h3")].map((x) => x.textContent);
      for (const m of texto(p).matchAll(/\b(?:item|itens) (\d+(?:\.\d+)?)/g)) assert.ok(titulos.some((x) => x.startsWith(m[1] + ".")), p + ": " + m[0]);
    }
    for (const a of app.querySelectorAll("a[data-documento]")) assert.ok([...paginas, "manual.html"].includes(a.getAttribute("href")), a.outerHTML);
    const manual = doc(pasta + "manual.html"); assert.deepEqual([...manual.querySelectorAll("a[href^=mailto]")].map((a) => a.getAttribute("href")), ["mailto:" + config.links.suporteEmail]);
    assert.match(limpo(app.getElementById("ajudaPrazo").textContent), /em até 3 dias/); assert.match(limpo(manual.body.textContent), /em até 3 dias/);
  });
  test(onde + ": sem anúncios configurados, nenhum texto dá a entender que eles já aparecem", () => {
    const desligados = !config.anuncios.adsenseCliente && !config.anuncios.admobBanner;
    const ajuda = limpo([...app.querySelectorAll('[data-pagina="ajuda"] details')].find((x) => /anúncios\?/.test(x.querySelector("summary").textContent)).textContent);
    for (const t of [item(d["termos.html"], "9."), item(d["privacidade.html"], "6."), ajuda]) assert.equal(/Nesta versão, nenhum anúncio é exibido/.test(t), desligados, t.slice(0, 80));
  });
  test(onde + ": a contratação só é apresentada junto com a condição do botão de assinatura", () => {
    const pro = [...app.querySelectorAll('[data-pagina="ajuda"] details')].find((x) => /O que o PRO acrescenta/.test(x.textContent)).textContent;
    for (const t of [item(d["termos.html"], "8."), item(d["privacidade.html"], "3.6."), pro]) assert.match(limpo(t), /só é possível quando o aplicativo mostrar o botão de assinatura/);
  });
  test(onde + ": desistir da exclusão exige tocar no botão; entrar de novo não basta", () => {
    const botao = limpo(app.getElementById("btnCancelarExclusao").textContent), naPagina = limpo(d["excluir-conta.html"].getElementById("btnDesistir").textContent);
    assert.equal(botao, "Cancelar a exclusão"); assert.equal(naPagina, "Desistir da exclusão");
    for (const t of [limpo(app.getElementById("formExcluirConta").textContent), item(d["privacidade.html"], "8."), item(d["excluir-conta.html"], "5.")]) { assert.ok(t.includes(botao), t.slice(0, 90)); assert.doesNotMatch(t, /basta entrar de novo\.|entrando de novo na conta[;.]/); }
    assert.ok(item(d["excluir-conta.html"], "5.").includes(naPagina));
  });
  test(onde + ": a Política descreve o registro temporário do GPS enquanto o app o usar, e o que não vai ao servidor", () => {
    const js = ler(pasta + "script.js"); assert.match(js, /clearLocationLog/);
    assert.equal(/registro temporário/.test(item(d["privacidade.html"], "3.4.")), /locationLog: true/.test(js));
    assert.match(item(d["privacidade.html"], "3.3."), /Profissionais.*porcentagem de comissão/); assert.match(item(d["privacidade.html"], "4.2."), /produtos e materiais, os profissionais e as comissões/);
    assert.match(item(d["privacidade.html"], "3.6."), /servidor do MOVIX os repassa ao Asaas/); assert.doesNotMatch(item(d["privacidade.html"], "3.6."), /diretamente ao Asaas/);
    for (const k of ["servicos", "atendimentos", "clientes", "fidelidade", "recebimentos"]) assert.doesNotMatch(ler(pasta + "sync.js"), new RegExp("motograna:" + k), k + " passou a sincronizar: revise a Política 3.3 e 4.2");
    assert.match(ler("android/app/src/main/AndroidManifest.xml"), /allowBackup="false"/);
  });
}
test("exposição pessoal mínima: CPF e endereço do vendedor só no item 1 dos Termos, uma vez; Política e Exclusão não os repetem", () => {
  for (const pasta of ["", "www/"]) {
    const vezes = (p) => (doc(pasta + p).body.textContent.match(/pessoa física/g) || []).length;
    assert.deepEqual(paginas.map(vezes), [1, 1, 0]);
    assert.match(item(doc(pasta + "termos.html"), "1."), /mantido por \p{Lu}[\p{L} ]+, pessoa física \(o "responsável"\)/u);
    assert.match(item(doc(pasta + "privacidade.html"), "1."), /mantido por \p{Lu}[\p{L} ]+, pessoa física\. Ele é o controlador/u);
    for (const [p, n] of [["termos.html", "17."], ["privacidade.html", "14."]]) assert.match(item(doc(pasta + p), n), /^\d+\. Contato E-mail: \S+@\S+ MOVIX • Sua jornada/, p);   // só o e-mail, e já vem o rodapé
    // identificação do vendedor (Decreto 7.962/2013): decisão do responsável em 24/12/2026
    const dados = /\bCEP\b|\d{3}\.\d{3}\.\d{3}-\d{2}/g, termos = doc(pasta + "termos.html");
    assert.match(item(termos, "1."), /CPF: \d{3}\.\d{3}\.\d{3}-\d{2} Endereço: .+ CEP \d{5}-\d{3} Contato:/); assert.equal(termos.body.textContent.match(dados).length, 2);
    for (const p of ["privacidade.html", "excluir-conta.html", "index.html"]) assert.doesNotMatch(doc(pasta + p).body.textContent, dados, p);
  }
});
test("o gerador recusa texto que não sabe converter, em vez de publicar errado", () => {
  const { gerar } = require("../tools/gerar-documentos-legais.js");
  assert.throws(() => gerar("# T\n\nData\n\nTexto\n- item", "{{CONTEUDO}}")); assert.throws(() => gerar("# T\n\nData\n\n- a\nsolto", "{{CONTEUDO}}"));
  assert.throws(() => gerar("# T\n\nData\n\n| a | b |\n|---|---|\n| só um |", "{{CONTEUDO}}"));
  assert.match(gerar("# T\n\nData\n\n## 1. A & \"b\"\n\n- x\n  - **y**\n- z", "{{CONTEUDO}}"), /<h2 id="1-a-b">1\. A &amp; &quot;b&quot;<\/h2>\n<ul><li>x<ul><li><strong>y<\/strong><\/li><\/ul><\/li><li>z<\/li><\/ul>$/);
});
