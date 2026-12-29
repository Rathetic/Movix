/* Correções da versão 1.2.0 no Chromium REAL (telas estreitas, toques, permissão de localização do navegador). Não comprova o Android.
   Uso:  NODE_PATH=$(npm root -g) node testes/versao120_chromium.js [pasta do app]      MOVIX_FOTOS=pasta guarda imagens das telas */
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { execSync } = require("node:child_process"), { chromium } = require("playwright"), T = require("./_tela");
const RAIZ = path.resolve(process.argv[2] || path.join(__dirname, "..")), FOTOS = process.env.MOVIX_FOTOS;
const TIPOS = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const res = [], ver = (n, ok, x) => { res.push(Boolean(ok)); console.log((ok ? "OK    " : "FALHA ") + n + (ok ? "" : " -> " + JSON.stringify(x ?? null).slice(0, 400))); }, igual = (n, a, b) => ver(n, JSON.stringify(a) === JSON.stringify(b), { obtido: a, esperado: b });
const D = "2026-12-01", LONGO = "Alongamento de fibra de vidro com esmaltação em gel e decoração", PALAVRA = "Otorrinolaringologista";
const cli = [["k1", "Ana Beatriz de Albuquerque Cavalcanti Vasconcelos"], ["k2", "Manicure Aparecida"], ["k3", "Maria Constantinopolitana Encarnação"], ["k4", "Zé"]].map(([id, nome]) => ({ id, nome, telefone: "(11) 98888-7777", observacao: "prefere atendimento de manhã" }));
const at = [["a1", "k1", LONGO], ["a2", "k2", "Manicure"], ["a3", "k3", "Consulta com " + PALAVRA], ["a4", "k4", "Pedicure"]].map(([id, clienteId, nome], i) => ({ id, servicoId: null, clienteId, nome, data: D, precoTabela: 1234.5, desconto: 0, valor: 1234.5, ...(i < 4 ? { recebido: false } : {}) }));
const SEED = { "motograna:movimentacoes": at.map((a) => ({ id: "g" + a.id, descricao: a.nome.slice(0, 60), tipo: "ganho", categoria: "Serviço prestado", valor: a.valor, data: D, origem: { tipo: "servico", id: a.id } })), "motograna:clientes": cli, "motograna:atendimentos": at, "motograna:servicos": [{ id: "s1", nome: "Manicure", preco: 40 }, { id: "s2", nome: LONGO.slice(0, 60), preco: 180 }],
  "motograna:veiculos": [{ id: "v1", tipo: "Motocicleta", marca: "", modelo: "", ano: "", placa: "", apelido: "Moto", kmAtual: 10 }], "motograna:perfil": { profissao: "outro", modulos: { garagem: true, jornada: true, frete: true, servicos: true, clientes: true, fidelidade: true } } };
// A origem que vinha preenchida até a 1.1 é lida do código publicado naquela versão (commit dc09b31), para testar o valor real sem repeti-lo aqui
const ORIGEM_ANTIGA = (execSync("git show dc09b31:frete.js", { cwd: path.join(__dirname, "..") }).toString().match(/ORIGEM_PADRAO = "([^"]+)"/) || [])[1];
if (!ORIGEM_ANTIGA) throw new Error("não achei a origem antiga no commit dc09b31");
let nav, base; const erros = [];
async function abrir(largura = 360, { perm, seed = SEED, antes, altura = 760, extra = {} } = {}) {
  const ctx = await nav.newContext({ viewport: { width: largura, height: altura }, deviceScaleFactor: FOTOS ? 2 : 1, hasTouch: true, ...(perm ? { permissions: ["geolocation"], geolocation: { latitude: -10, longitude: -50, accuracy: 5 } } : {}) });
  const p = await ctx.newPage(); p.on("pageerror", (e) => erros.push(String(e))); p.on("console", (m) => { if (m.type() === "error" && !/ERR_|Failed to load/.test(m.text())) erros.push(m.text()); }); p.on("dialog", (d) => d.accept());
  await p.route((u) => u.origin !== base, (r) => r.abort());
  await p.goto(base + "/vazio"); await p.evaluate((d) => { localStorage.setItem("movix:modo-local", "1"); Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v))); }, { ...seed, ...extra });
  if (antes) await p.addInitScript(antes);
  await p.goto(base + "/index.html"); await p.waitForFunction(() => window.MovixBackup && MovixBackup.estado().inicialConcluido && typeof sincronizando !== "undefined"); await p.evaluate(() => { document.documentElement.classList.remove("lobby-ativo"); });
  p.ir = async (r) => { await p.evaluate((x) => { location.hash = "#/" + x; }, r); await p.waitForTimeout(120); }; p.foto = async (n) => { if (FOTOS) await p.screenshot({ path: path.join(FOTOS, n + ".png"), fullPage: true }); }; p.fim = () => ctx.close(); return p;
}
const nAt = (p) => p.evaluate(async () => { await MovixRegistro.confirmado(); const b = await new Promise((ok) => { const r = indexedDB.open("movix-registro"); r.onsuccess = () => { const q = r.result.transaction("registros").objectStore("registros").getAll(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; }); const n = (x) => b.filter((r) => r.nome === x && r.s.length).length; return [extras.atendimentos.length, n("atendimentos"), movimentacoes.length, n("movimentacoes")]; });

const casos = {
  async "1 atendimento duplicado"() {
    const vazio = { ...SEED, "motograna:atendimentos": [], "motograna:movimentacoes": [] }, p = await abrir(360, { seed: vazio }); await p.ir("servicos");
    const b = p.locator("#formAtendimento button[type=submit]"); await p.selectOption("#atendServico", "s1"); await b.scrollIntoViewIfNeeded(); const c = await b.boundingBox(), x = c.x + c.width / 2, y = c.y + c.height / 2;
    await p.touchscreen.tap(x, y); await p.touchscreen.tap(x, y); await p.waitForTimeout(300); igual("1 dois toques reais seguidos: um atendimento e um ganho", await nAt(p), [1, 1, 1, 1]);
    for (const ms of [30, 150, 400, 1200]) { await p.waitForTimeout(ms); await b.click({ force: true }).catch(() => {}); } await p.waitForTimeout(200); igual("1 toques atrasados (até 1,2 s depois) também não duplicam", await nAt(p), [1, 1, 1, 1]);
    igual("1 chamada direta da função e envio pelo formulário, com o botão burlado", await (async () => { await p.evaluate(async () => { const f = document.getElementById("formAtendimento"); f.querySelector("[type=submit]").disabled = false; const ev = () => ({ preventDefault() {} }); await Promise.all([aoRegistrarAtendimento(ev()), aoRegistrarAtendimento(ev())]); f.requestSubmit(); }); await p.waitForTimeout(200); return nAt(p); })(), [1, 1, 1, 1]);
    ver("1 depois do sucesso o botão continua desabilitado e a mensagem confirma", await b.isDisabled() && /registrado/.test(await p.textContent("#mensagemAtendimento")), await p.textContent("#mensagemAtendimento"));
    await p.locator("#btnOutroAtendimento").click({ timeout: 2000 }).catch(() => {}); await b.click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(200); igual("1 \"Registrar outro\" libera um segundo atendimento igual, de propósito", await nAt(p), [2, 2, 2, 2]);
    await p.fill("#atendValor", "55"); await b.click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(200); igual("1 mudar um campo também libera", await nAt(p), [3, 3, 3, 3]); await p.foto("1-servicos"); await p.fim();
    const q = await abrir(360, { seed: vazio }); await q.ir("servicos"); await q.selectOption("#atendServico", "s2"); await q.fill("#atendObs", "pagou no Pix"); await q.fill("#atendValor", "170");
    await q.evaluate(() => { const o = IDBObjectStore.prototype.put; window.__volta = () => { IDBObjectStore.prototype.put = o; }; IDBObjectStore.prototype.put = function () { throw new DOMException("cheio", "QuotaExceededError"); }; });
    const bq = q.locator("#formAtendimento button[type=submit]"); await bq.click(); await q.waitForTimeout(300); igual("2 falha de gravação: nada salvo, erro na tela, campos preservados e botão liberado", [await q.evaluate(() => extras.atendimentos.length + movimentacoes.length), await q.evaluate(() => document.getElementById("mensagemAtendimento").classList.contains("erro-msg")), await q.inputValue("#atendObs"), await q.inputValue("#atendValor"), await q.inputValue("#atendServico"), await bq.isDisabled()], [0, true, "pagou no Pix", "170", "s2", false]);
    await q.evaluate(() => window.__volta()); await bq.click(); await q.waitForTimeout(300); igual("2 nova tentativa depois da falha: um só", await nAt(q), [1, 1, 1, 1]); await q.fim();
    const r = await abrir(360, { seed: vazio }); await r.ir("servicos"); await r.selectOption("#atendServico", "s1");
    igual("1 enquanto o banco não confirma: botão desabilitado e nenhuma mensagem de sucesso", await r.evaluate(async () => { const g = MovixRegistro.gravar; let soltar; const porta = new Promise((o) => { soltar = o; }); MovixRegistro.gravar = async (...a) => { await porta; return g.apply(MovixRegistro, a); }; const b = document.querySelector("#formAtendimento [type=submit]"); b.click(); const logo = b.disabled; await new Promise((o) => setTimeout(o, 200)); const m = document.getElementById("mensagemAtendimento").textContent; soltar(); await new Promise((o) => setTimeout(o, 200)); MovixRegistro.gravar = g; return [logo, m, /registrado/.test(document.getElementById("mensagemAtendimento").textContent)]; }), [true, "", true]); await r.fim();
  },
  async "3 aviso de localização"() {
    // espiona o pedido real do navegador, sem trocar o resultado
    const espiar = () => { window.__pedidos = []; const o = navigator.geolocation.watchPosition.bind(navigator.geolocation); navigator.geolocation.watchPosition = (...a) => { const d = document.getElementById("dlgGps"); window.__pedidos.push(Boolean(d && d.open)); return o(...a); }; };
    const p = await abrir(360, { antes: espiar }); await p.ir("jornada"); await p.click("#btnTurnoPrincipal"); await p.waitForTimeout(300);
    igual("3 o aviso abre e nada foi pedido ao navegador ainda; o turno já está salvo", await p.evaluate(() => [Boolean(document.getElementById("dlgGps") && document.getElementById("dlgGps").open), window.__pedidos.length, Boolean(JSON.parse(localStorage["motograna:turnoAtual"]).inicio)]), [true, 0, true]);
    const txt = (await p.textContent("#dlgGps", { timeout: 1000 }).catch(() => "")) || ""; for (const [n, re] of Object.entries({ "para que serve": /quilômetros|km/i, "tela apagada": /tela apagada/i, "depende do Android": /depende.*Android|Android.*depende/is, "autorização necessária": /sem autorizar/i, "alternativa manual": /manual/i })) ver("3 o texto informa: " + n, re.test(txt), txt); ver("3 o texto não promete garantia", txt && !/garant|sempre funciona/i.test(txt), txt); ver("3 cabe na tela de 360", await p.evaluate(T.estouro) === 0); await p.foto("3-aviso-gps");
    await p.click("#btnGpsDepois", { timeout: 1000 }).catch(() => {}); await p.waitForTimeout(150); igual("3 \"Agora não\": nenhum pedido, turno segue e o km manual é indicado", await p.evaluate(() => [window.__pedidos.length, Boolean(turnoAtual), /informe o km/.test(document.getElementById("kmTurnoAoVivo").textContent)]), [0, true, true]);
    await p.reload(); await p.waitForFunction(() => typeof turnoAtual !== "undefined" && turnoAtual); await p.waitForTimeout(300); igual("3 reabrir o app não repete o aviso de quem recusou", await p.evaluate(() => [document.getElementById("dlgGps").open, window.__pedidos.length]).catch(() => null), [false, 0]);
    await p.evaluate(() => document.documentElement.classList.remove("lobby-ativo")); await p.click("#btnAtivarGps", { timeout: 1500 }).catch(() => {}); await p.waitForTimeout(150); await p.click("#btnGpsContinuar", { timeout: 1500 }).catch(() => {}); await p.waitForTimeout(200); igual("3 dá para ativar depois: aviso de novo e só então o pedido, com o aviso já fechado", await p.evaluate(() => window.__pedidos), [false]); await p.fim();
    const q = await abrir(360, { antes: espiar, perm: true }); await q.ir("jornada"); await q.click("#btnTurnoPrincipal"); await q.waitForTimeout(600); igual("3 com a permissão já dada: sem aviso, GPS real do navegador ligado", await q.evaluate(() => [Boolean(document.getElementById("dlgGps") && document.getElementById("dlgGps").open), window.__pedidos.length, gpsEstado]), [false, 1, "ok"]); await q.fim();
  },
  async "4 e 5 versão e ajuda"() {
    const p = await abrir(360), g = fs.readFileSync(path.join(RAIZ, "android/app/build.gradle"), "utf8"), v = await p.evaluate(() => document.getElementById("versaoApp").textContent); igual("4 versionName igual à versão mostrada no app", (g.match(/versionName "([^"]+)"/) || [])[1], v); ver("4 versionCode maior que o maior já documentado (2)", Number((g.match(/versionCode (\d+)/) || [])[1]) > 2);
    await p.ir("ajuda"); await p.evaluate(() => document.querySelectorAll("#sec-ajuda details").forEach((d) => { d.open = true; })); igual("5 Ajuda sem estouro nem palavra partida", [await p.evaluate(T.estouro), await p.evaluate(T.partidas, "#ajudaConta")], [0, []]); await p.foto("5-ajuda"); await p.fim();
  },
  async "8 botões das listas não se sobrepõem"() {
    const v = { veiculoId: "v1", data: D }, extra = { "motograna:manutencoes": [{ ...v, id: "m1", tipo: "Outra", descricao: "mec", valor: 20, km: 554 }, { ...v, id: "m2", tipo: "Troca de óleo", descricao: LONGO.slice(0, 60), valor: 12345.67, km: 265.5 }],
      "motograna:combustivel": [{ ...v, id: "c1", kmInicial: 10, kmFinal: 110, distancia: 100, litros: 4, consumo: 25, preco: 6, custo: 24 }] };
    for (const largura of [360, 700, 701, 1024, 1895]) {
      const p = await abrir(largura, { extra });
      for (const [rota, lista] of [["garagem/manutencao", "listaManutencao"], ["garagem/combustivel", "listaCombustivel"], ["financeiro/historico", "listaHistorico"]]) {
        await p.ir(rota);
        const r = await p.evaluate((id) => { const itens = [...document.querySelectorAll("#" + id + " > .item")].filter((i) => i.offsetWidth), ruins = [];
          itens.forEach((i) => { const c = [...i.children].map((x) => [x.className, x.getBoundingClientRect()]).filter(([, b]) => b.width); c.forEach(([n, a], k) => c.slice(k + 1).forEach(([m, b]) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) ruins.push(n + " x " + m); })); });
          return [itens.length > 0, itens.every((i) => i.querySelector(".btn-editar") && i.querySelector(".btn-excluir")), ruins]; }, lista);
        igual("8 " + lista + " em " + largura + " px: Editar e Excluir separados", r, [true, true, []]); if (lista === "listaManutencao") await p.foto("8-manutencao-" + largura);
      }
      await p.fim();
    }
  },
  async "8b listas da Garagem têm ícone desenhado"() {
    const v = { veiculoId: "v1", data: D }, extra = { "motograna:manutencoes": [{ ...v, id: "m1", tipo: "Pneus", descricao: "Traseiro", valor: 20, km: 554, proxKm: 900 }],
      "motograna:combustivel": [{ ...v, id: "c1", kmInicial: 10, kmFinal: 110, distancia: 100, litros: 4, consumo: 25, preco: 6, custo: 24 }], "motograna:estimativas": [{ ...v, id: "e1", kmInicial: 10, kmFinal: 60, consumo: 25, preco: 6, custo: 12 }],
      "motograna:movimentacoes": [{ id: "d1", descricao: "6 parcela da moto", tipo: "despesa", categoria: "Aluguel do veículo", valor: 500, data: D }] };
    const p = await abrir(1895, { extra });
    for (const [rota, listas] of [["garagem", ["listaDespesasVeiculo"]], ["garagem/combustivel", ["listaCombustivel", "listaEstimativas"]], ["garagem/manutencao", ["listaLembretes", "listaManutencao"]], ["garagem/historico", ["listaHistoricoVeiculo"]]]) {
      await p.ir(rota); await p.evaluate(() => document.querySelectorAll(".gar details").forEach((d) => { d.open = true; })); await p.foto("8b-" + rota.replace("/", "-"));
      for (const l of listas) igual("8b " + l + ": item visível e com desenho no ícone", await p.evaluate((id) => { const i = [...document.querySelectorAll("#" + id + " > .item")]; return [i.length > 0 && i.every((x) => x.offsetWidth > 0), i.every((x) => { const e = getComputedStyle(x, "::after"); return (e.maskImage || e.webkitMaskImage || "none") !== "none"; })]; }, l), [true, true]);
    }
    await p.fim();
  },
  async "6 nomes e 7 resumos"() {
    for (const L of [320, 360, 412]) {
      const p = await abrir(L); for (const [rota, listas, resumos] of [["recebimentos", ["#listaAtendAReceber"], ["#sec-recebimentos"]], ["clientes", ["#listaClientes"], ["#sec-clientes"]], ["servicos", ["#listaAtendimentos", "#listaServicos"], ["#sec-servicos"]]]) {
        await p.ir(rota); if (rota === "clientes") { await p.locator("#listaClientes .btn-ver-cliente").first().click(); await p.waitForTimeout(80); listas.push("#listaHistoricoCliente"); }
        for (const l of listas) igual(`6 ${L}px ${l}: nenhuma palavra partida`, await p.evaluate(T.partidas, l), []);
        igual(`6 ${L}px ${rota}: sem estouro horizontal`, await p.evaluate(T.estouro), 0); for (const r of resumos) igual(`7 ${L}px ${r}: rótulo e número separados`, await p.evaluate(T.grudados, r), []); if (L === 360) await p.foto("6-" + rota);
      }
      if (L === 360) for (const rota of ["inicio", "financeiro", "jornada", "garagem", "garagem/combustivel", "recordes", "cofrinho", "conta", "graficos"]) { await p.ir(rota); igual(`7 outros resumos (${rota}): nada grudado nem estourado`, [await p.evaluate(T.grudados, "main"), await p.evaluate(T.estouro)], [[], 0]); }
      await p.fim();
    }
  },
  async "7b cartões de outras telas"() {
    const p = await abrir(360, { extra: { "motograna:turnos": [{ id: "t1", data: D, inicio: "08:00", fim: "12:00", minutos: 240, ganhos: 100, entregas: 5 }] } });
    for (const [rota, alvo] of [["jornada", "#resumoTurnos"], ["garagem", "#resumoVeiculo"]]) { await p.ir(rota); igual(`7 cartões de ${alvo} continuam alinhados à esquerda`, await p.evaluate((x) => [...new Set([...document.querySelectorAll(x + " > p:not(.dica) > span:last-child")].map((s) => getComputedStyle(s).textAlign))], alvo), ["start"]); } await p.fim();
  },
  async "8 campos e Histórico"() {
    const p = await abrir(360); await p.ir("clientes"); const est = (s) => p.evaluate((x) => { const c = getComputedStyle(document.querySelector(x)); return ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "color", "fontSize", "fontFamily", "paddingLeft", "width", "height"].map((k) => c[k]); }, s);
    const ref = await est("#clienteNome"); igual("8 telefone igual ao campo padrão", await est("#clienteTelefone"), ref); igual("8 busca igual ao campo padrão", await est("#buscaCliente"), ref);
    await p.locator("#recClienteNovo > summary").click(); for (const s of ["#clienteTelefone", "#buscaCliente"]) { await p.focus(s); await p.waitForTimeout(260); ver("8 foco visível em " + s, /rgba?\(139, 92, 246/.test(await p.evaluate((x) => { const c = getComputedStyle(document.querySelector(x)); return c.borderColor + c.boxShadow; }, s))); }
    const h = await p.evaluate(() => { const c = document.querySelector(".btn-ver-cliente"), s = getComputedStyle(c); return [s.backgroundColor, s.borderTopStyle, s.borderTopLeftRadius, c.offsetHeight >= 44, s.fontFamily.includes("Inter")]; }); igual("8 Histórico com o visual do Movix e 44 px de toque", h, ["rgba(255, 255, 255, 0.06)", "solid", "999px", true, true]);
    await p.fill("#buscaCliente", "manicure"); igual("8 a busca continua funcionando", await p.locator("#listaClientes .item").count(), 1); await p.click("#listaClientes .btn-ver-cliente"); igual("8 Histórico continua abrindo", await p.textContent("#tituloHistoricoCliente"), "Histórico de Manicure Aparecida"); await p.fim();
  },
  async "9 menu inferior"() {
    for (const L of [320, 344, 360, 390, 412, 430]) { const p = await abrir(L); await p.ir("servicos"); const m = await p.evaluate(() => { const i = [...document.querySelectorAll("#menuInferior > *")].filter((x) => x.offsetParent !== null || getComputedStyle(x).display !== "none"), t = i.map((x) => x.querySelector("span")); return { n: i.length, linhas: new Set(i.map((x) => Math.round(x.getBoundingClientRect().top))).size, alvo: Math.min(...i.map((x) => Math.min(x.offsetWidth, x.offsetHeight))) >= 44, cabe: t.every((s) => s.getBoundingClientRect().width <= s.parentElement.offsetWidth + .5 && s.getClientRects().length === 1 && s.offsetHeight < 20), fonte: Math.min(...t.map((s) => parseFloat(getComputedStyle(s).fontSize))) >= 9, altura: document.getElementById("menuInferior").offsetHeight }; });
      igual(`9 ${L}px: 6 itens numa linha, rótulo inteiro, toque ≥ 44 px`, [m.n, m.linhas, m.alvo, m.cabe, m.fonte, m.altura <= 70], [6, 1, true, true, true, true]); if (L === 320) await p.foto("9-menu-320"); await p.fim(); }
    const p = await abrir(360, { extra: { "motograna:perfil": { profissao: "outro", modulos: { garagem: false, jornada: false, frete: false, servicos: true, clientes: true, fidelidade: false } } } }); igual("9 com menos módulos os itens ocupam a barra toda", await p.evaluate(() => { const i = [...document.querySelectorAll("#menuInferior > *")].filter((x) => getComputedStyle(x).display !== "none"); return [i.length, Math.abs(i.at(-1).getBoundingClientRect().right - (innerWidth - 12)) < 1]; }), [5, true]); await p.fim();   // Início, Serviços, Agenda, Financeiro e Mais
  },
  async "10 frete"() {
    const p = await abrir(360); await p.ir("frete"); igual("10 origem e destino começam vazios", [await p.inputValue("#freteOrigem"), await p.inputValue("#freteDestino")], ["", ""]); ver("10 calcular sem origem pede para preencher", await p.evaluate(async () => { document.querySelector("#abasFrete .aba[data-modo=auto]").click(); document.getElementById("freteDestino").value = "X"; document.getElementById("freteCalcular").click(); await new Promise((o) => setTimeout(o, 50)); return /Preencha a origem/.test(document.getElementById("mensagemFrete").textContent); })); await p.foto("10-frete"); await p.fim();
    const ab = async (origem) => { const q = await abrir(360, { extra: { "motograna:frete": { precoKm: 2, origem } } }), v = await q.inputValue("#freteOrigem"); await q.fim(); return v; };
    igual("10 cidade fixa gravada pela versão anterior some; a origem digitada pelo usuário fica", [await ab({ texto: ORIGEM_ANTIGA, lon: -50, lat: -10 }), await ab({ texto: "Belém, PA" })], ["", "Belém, PA"]);
    const q = await abrir(360); await q.ir("frete"); await q.fill("#freteOrigem", ORIGEM_ANTIGA); await q.reload(); await q.waitForFunction(() => document.getElementById("freteOrigem") && typeof sincronizando !== "undefined"); await q.waitForTimeout(300); igual("10 quem digita a cidade antiga de propósito mantém a origem", await q.inputValue("#freteOrigem"), ORIGEM_ANTIGA); await q.fim();
  }
};
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(RAIZ, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (q.url === "/vazio") { r.writeHead(200, { "content-type": "text/html" }); return r.end(""); } fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TIPOS[path.extname(f)] || "text/plain" }); r.end(e ? "" : d); }); });
  await new Promise((o) => srv.listen(0, "127.0.0.1", o)); base = "http://localhost:" + srv.address().port; nav = await chromium.launch({ args: ["--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"] });
  await Promise.all(Object.entries(casos).map(([n, f]) => f().catch((e) => ver(n + ": cenário interrompido", false, String(e))))); igual("sem erros de console", erros, []);
  await nav.close(); srv.close(); console.log("\n" + res.filter(Boolean).length + "/" + res.length + " aprovados"); process.exit(res.every(Boolean) ? 0 : 1);
})();
