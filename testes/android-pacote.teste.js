"use strict";
/* O que vai para o APK (pasta www/) e o plugin de backup do Android. Não substitui o teste em aparelho. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const RAIZ = path.join(__dirname, ".."), WWW = path.join(RAIZ, "www"), ler = (...p) => fs.readFileSync(path.join(...p), "utf8");
const LINHA = '  <script src="capacitor.js"></script>\n';
const arquivos = (dir, base = "") => fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(dir, path.join(base, e.name)) : [path.join(base, e.name)]));

test("www/index.html = index.html da raiz + a linha do capacitor.js, logo depois do config.js", () => {
  const www = ler(WWW, "index.html"), raiz = ler(RAIZ, "index.html");
  assert.equal(www.split(LINHA).length, 2, "www/index.html precisa carregar capacitor.js uma vez: sem ele não há GPS nativo nem exportação de backup no Android");
  assert.ok(!raiz.includes("capacitor.js"), "o site não usa capacitor.js");
  assert.ok(www.includes('<script src="config.js"></script>\n' + LINHA));
  // desde o PR 37 a política de segurança (CSP) do site é mais restritiva que a do app: só essa linha pode mudar
  const semCsp = (h) => h.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "<csp>");
  assert.ok(semCsp(raiz).includes("<csp>") && semCsp(www).includes("<csp>"));
  assert.equal(semCsp(www.replace(LINHA, "")), semCsp(raiz));
});
test("os demais arquivos de www/ são idênticos aos da raiz (só capacitor.js é exclusivo de www/)", () => {
  const lista = arquivos(WWW).filter((f) => f !== "index.html" && f !== "capacitor.js");
  assert.ok(lista.length > 15); lista.forEach((f) => assert.ok(fs.readFileSync(path.join(WWW, f)).equals(fs.readFileSync(path.join(RAIZ, f))), f));
});
test("com a ponte nativa do Capacitor e os scripts do <head>, registerPlugin existe", () => {
  const w = new JSDOM("", { runScripts: "outside-only", url: "https://localhost" }).window;
  w.eval("window.androidBridge = { postMessage() {} };" + ler(RAIZ, "node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js"));
  assert.equal(w.eval("typeof Capacitor.registerPlugin"), "undefined", "a ponte sozinha não traz registerPlugin");
  [...ler(WWW, "index.html").split("</head>")[0].matchAll(/<script src="([^"]+)"/g)].forEach((m) => w.eval(ler(WWW, m[1])));
  assert.equal(w.eval("typeof Capacitor.registerPlugin"), "function"); assert.equal(w.eval("Capacitor.getPlatform()"), "android");
});
test("documentos legais ligados no app existem em www/, com o que eles próprios carregam", () => {
  const html = ler(WWW, "index.html"), paginas = [...new Set([...html.matchAll(/href="([^"]+)"[^>]*data-documento=/g)].map((m) => m[1]))].sort();
  assert.deepEqual(paginas, ["excluir-conta.html", "manual.html", "privacidade.html", "termos.html"]);
  paginas.forEach((p) => { const t = ler(WWW, p); assert.ok(t.replace(/<[^>]*>/g, "").length > 1500, p + " sem texto");
    [...t.matchAll(/(?:src|href)="(?!mailto:|https?:|#)([^"#]+)/g)].forEach((m) => assert.ok(fs.existsSync(path.join(WWW, m[1])), `${p} usa ${m[1]}`)); });
});
test("backup no Android: o conteúdo sai dos dados da chamada antes de abrir o seletor de arquivos", () => {
  const j = ler(RAIZ, "android/app/src/main/java/br/com/movixfinance/app/BackupFilePlugin.java"), tira = j.indexOf('getData().remove("content")'), abre = j.indexOf("startActivityForResult(call");
  assert.ok(tira > 0 && tira < abre, "o Capacitor guarda os dados da chamada no estado da tela, que o Android limita a cerca de 1 MB");
  assert.ok(!j.slice(abre).includes('getString("content")'), "depois do seletor, o conteúdo vem do arquivo temporário");
});
test("GPS opcional: se um plugin exige o GPS, o app precisa trocar essa exigência na junção dos manifestos", () => {
  // Na junção, "obrigatório" de qualquer biblioteca vence; só tools:replace no manifesto do app muda isso.
  const xml = (t) => new JSDOM(t, { contentType: "text/xml" }).window.document, GPS = "android.hardware.location.gps";
  const gps = (t) => [...xml(t).getElementsByTagName("uses-feature")].filter((e) => e.getAttribute("android:name") === GPS);
  const app = ler(RAIZ, "android/app/src/main/AndroidManifest.xml"), [item, ...outros] = gps(app);
  assert.equal(outros.length, 0); assert.equal(item.getAttribute("android:required"), "false");
  const plugin = gps(ler(RAIZ, "node_modules/@capgo/background-geolocation/android/src/main/AndroidManifest.xml"));
  assert.ok(plugin.some((e) => e.getAttribute("android:required") !== "false"), "o plugin deixou de exigir: a troca pode ser revista");
  assert.equal(item.getAttributeNS("http://schemas.android.com/tools", "replace"), "android:required");
  const permissoes = [...xml(app).getElementsByTagName("uses-permission")].map((e) => e.getAttribute("android:name").replace("android.permission.", "")).sort();
  assert.deepEqual(permissoes, ["ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_LOCATION", "INTERNET", "POST_NOTIFICATIONS"], "as permissões da jornada continuam");
});
test("sw.js guarda todos os arquivos que o site carrega para abrir sem internet", () => {
  const lista = new Set(ler(RAIZ, "sw.js").match(/const ARQUIVOS = \[([\s\S]*?)\];/)[1].match(/"([^"]+)"/g).map((x) => x.slice(1, -1)));
  lista.forEach((f) => assert.ok(fs.existsSync(path.join(RAIZ, f)), f + " não existe"));
  fs.readdirSync(RAIZ).filter((f) => /\.(js|css|html)$/.test(f) && f !== "sw.js").forEach((f) => assert.ok(lista.has(f), f + " fora da cópia: o site não abriria sem internet"));
  const usados = [...lista].filter((f) => /\.(html|css)$/.test(f)).flatMap((f) => [...ler(RAIZ, f).matchAll(/(?:src|href)="((?:img|fonts)\/[^"]+)"|url\("(fonts\/[^"]+)"\)/g)].map((m) => m[1] || m[2]));
  usados.forEach((f) => assert.ok(lista.has(f), f));
});
