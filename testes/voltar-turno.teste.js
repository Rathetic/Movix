"use strict";
/* Botão voltar do Android com turno aberto. O lado Java (VoltarNoTurnoPlugin) é simulado: aqui se testa o que a página decide. */
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { criarApp, SEED_BASE } = require("./_app");
const CHAVE = "motograna:turnoAtual";
const turno = (extra = {}) => ({ inicio: Date.now() - 3600000, pausas: [], veiculoId: "v1", gps: { m: 4200, ult: null, lacuna: false }, ...extra });

// Android de mentira: anota se a saída está protegida e entrega o "voltar" à página, como o plugin faz
function android(app, { local = "granted", semPlugin = false } = {}) {
  const gps = { iniciado: 0, parado: 0, log: [], demora: 0, async start() { this.iniciado++; }, async stop() { this.parado++; }, async checkPermissions() { return { location: local }; },
    async getLocationLog(o) { if (this.demora) await new Promise((r) => setTimeout(r, this.demora)); return { entries: this.log.filter((x) => x.id > o.afterId) }; }, async clearLocationLog() {} };
  const volta = { protegido: false, pedidos: [], ouvintes: [], saiu: 0, turnoAoSair: null, falhar: 0,
    async proteger({ ativo }) { this.pedidos.push(ativo); if (this.falhar) { this.falhar--; throw new Error("falha"); } this.protegido = ativo; },
    addListener(nome, f) { assert.equal(nome, "voltar"); this.ouvintes.push(f); return Promise.resolve({ remove() {} }); },
    async sair() { this.saiu++; this.turnoAoSair = app.lsJson(CHAVE); },
    // sem proteção, o Android segue o próprio caminho e a página nem fica sabendo
    async apertar() { if (!this.protegido || !this.ouvintes.length) return "android"; this.ouvintes.forEach((f) => f({})); await app.espera(5); return "pagina"; } };
  app.w.Capacitor = { isNativePlatform: () => true, isPluginAvailable: (n) => n === "BackgroundGeolocation" || (n === "VoltarNoTurno" && !semPlugin), registerPlugin: (n) => (n === "VoltarNoTurno" ? volta : gps) };
  // como no navegador: fechar a janela dispara "close"
  app.w.HTMLDialogElement.prototype.close = function () { if (!this.hasAttribute("open")) return; this.removeAttribute("open"); this.dispatchEvent(new app.w.Event("close")); };
  return { gps, volta };
}
const caso = (nome, fn, op = {}) => test("voltar: " + nome, async () => {
  const app = await criarApp({ carregarSync: false, backup: null, confirmar: op.confirmar, seed: { ...SEED_BASE(), ...(op.turno ? { [CHAVE]: op.turno() } : {}) } });
  try { const a = android(app, op); app.ev("renderizarTurnoAtual()"); if (op.turno) app.ev("iniciarGps()"); await app.espera(10); await fn({ app, ...a, aberto: (id) => app.w.document.getElementById(id).open || app.w.document.getElementById(id).hasAttribute("open"), clicar: (id) => app.w.document.getElementById(id).click() }); } finally { app.fechar(); }
});

caso("sem turno, o app não protege a saída e o Android segue o caminho normal", async ({ volta, aberto }) => {
  assert.deepEqual(volta.pedidos, []); assert.equal(await volta.apertar(), "android"); assert.equal(aberto("dlgSair"), false);
});
caso("iniciar o turno liga a proteção; encerrar desliga", async ({ app, volta }) => {
  app.ev("aoClicarTurnoPrincipal()"); await app.espera(20); assert.equal(volta.protegido, true);
  app.ev("aoClicarTurnoPrincipal()"); await app.espera(20); assert.equal(app.json("turnoAtual"), null); assert.equal(await volta.apertar(), "pagina", "fecha o resumo do turno"); await app.espera(5); assert.equal(volta.protegido, false); assert.notEqual(app.json("turnoEncerrado"), null);
  assert.equal(await volta.apertar(), "android"); assert.deepEqual(volta.pedidos, [true, false]); assert.equal(volta.ouvintes.length, 1);
});
caso("turno aberto encontrado ao abrir o app também é protegido, e o pedido não se repete a cada segundo", async ({ app, volta }) => {
  for (let i = 0; i < 5; i++) app.ev("renderizarTurnoAtual()"); assert.deepEqual(volta.pedidos, [true]);
}, { turno });
caso("com turno aberto, pergunta e explica; nada muda até a resposta", async ({ app, volta, gps, aberto }) => {
  const antes = app.ls(CHAVE); await volta.apertar(); assert.equal(aberto("dlgSair"), true);
  const t = app.w.document.getElementById("dlgSair").textContent; assert.match(t, /interromper o registro da jornada/); assert.match(t, /GPS/); assert.match(t, /quilômetros/); assert.match(t, /não será encerrado/);
  assert.equal(volta.saiu, 0); assert.equal(gps.parado, 0); assert.equal(app.ls(CHAVE), antes);
}, { turno });
caso("cancelar mantém o turno e o GPS contando", async ({ app, volta, gps, aberto, clicar }) => {
  await volta.apertar(); clicar("btnSairFicar"); await app.espera(5); assert.equal(aberto("dlgSair"), false); assert.equal(volta.saiu, 0);
  assert.equal(gps.iniciado, 1); assert.equal(gps.parado, 0); assert.equal(app.ev("gpsNativoAtivo"), true); assert.equal(volta.protegido, true);
  const t = Date.now(); for (let i = 0; i < 4; i++) gps.log.push({ id: i + 1, latitude: -10 + i * 0.001, longitude: -50, accuracy: 5, time: t + i * 10000 });
  await app.ev("lerLogGps()"); assert.ok(app.json("turnoAtual.gps.m") > 4500, "os km continuam somando");
}, { turno });
caso("voltar de novo com a pergunta aberta é o mesmo que cancelar, e dá para perguntar outra vez", async ({ volta, aberto }) => {
  await volta.apertar(); await volta.apertar(); assert.equal(aberto("dlgSair"), false); assert.equal(volta.saiu, 0); await volta.apertar(); assert.equal(aberto("dlgSair"), true);
}, { turno });
caso("sair lê os últimos pontos, grava os km e não encerra o turno", async ({ app, volta, gps, aberto, clicar }) => {
  const inicio = app.json("turnoAtual.inicio"), t = Date.now(); for (let i = 0; i < 4; i++) gps.log.push({ id: i + 1, latitude: -10 + i * 0.001, longitude: -50, accuracy: 5, time: t + i * 10000 });
  await volta.apertar(); clicar("btnSairMesmo"); await app.espera(30); assert.equal(volta.saiu, 1); assert.equal(aberto("dlgSair"), false);
  assert.equal(volta.turnoAoSair.inicio, inicio); assert.ok(volta.turnoAoSair.gps.m > 4500, "km gravados antes de sair: " + volta.turnoAoSair.gps.m);
  assert.equal(app.json("turnoAtual.inicio"), inicio); assert.equal(app.json("turnoEncerrado"), null); assert.equal(app.json("extras.turnos.length"), 0); assert.equal(gps.parado, 0);
}, { turno });
caso("se o GPS demorar a responder, a saída acontece mesmo assim, e uma vez só", async ({ app, volta, gps, clicar }) => {
  gps.demora = 4000; await volta.apertar(); clicar("btnSairMesmo"); clicar("btnSairMesmo"); await app.espera(2300); assert.equal(volta.saiu, 1); assert.equal(volta.turnoAoSair.gps.m, 4200);
}, { turno });
caso("turno em pausa também pergunta, e sair mantém a pausa", async ({ app, volta, aberto, clicar }) => {
  await volta.apertar(); assert.equal(aberto("dlgSair"), true); clicar("btnSairMesmo"); await app.espera(20); assert.equal(volta.saiu, 1); assert.equal(volta.turnoAoSair.pausas[0].ate, null);
}, { turno: () => turno({ pausas: [{ de: Date.now() - 60000, ate: null }] }) });
const pagina = async (app, r) => { app.w.location.hash = "#/" + r; app.w.document.documentElement.dataset.rota = r; await app.espera(5); };   // o nav.js faz isto
caso("com turno, em outra página: vai à tela inicial, e só dela pergunta", async ({ app, volta, aberto, clicar }) => {
  for (const r of ["garagem", "graficos", "conta", "jornada"]) { await pagina(app, r); await volta.apertar(); assert.equal(aberto("dlgSair"), false, r); assert.equal(app.w.location.hash, "#/inicio"); await pagina(app, "inicio"); await volta.apertar(); assert.equal(aberto("dlgSair"), true, r); clicar("btnSairFicar"); }
  assert.equal(volta.saiu, 0);
}, { turno });
caso("sem turno, em outra página: vai à tela inicial; nela, o Android minimiza", async ({ app, volta }) => {
  await pagina(app, "backup"); assert.equal(volta.protegido, true); assert.equal(await volta.apertar(), "pagina"); assert.equal(app.w.location.hash, "#/inicio");
  await pagina(app, "inicio"); assert.equal(volta.protegido, false); assert.equal(await volta.apertar(), "android"); assert.equal(volta.saiu, 0);
  app.ev("aoVoltarNoTurno()"); await app.espera(5); assert.equal(volta.saiu, 1, "voltar que chegou atrasado também sai");
});
for (const resposta of [false, true]) caso("janela com algo digitado pergunta antes de fechar (" + (resposta ? "fecha" : "fica") + ")", async ({ app, volta, aberto }) => {
  app.ev('movimentacoes.push({ id: "m1", descricao: "x", tipo: "ganho", categoria: "Outros", valor: 5, data: "2026-12-01" })'); const abrir = async () => { app.ev('editarRegistro("movimentacoes", movimentacoes[0].id)'); await app.espera(5); }; await abrir(); assert.equal(aberto("dlgEditar"), true); assert.equal(volta.protegido, true);
  const c = app.w.document.getElementById("editar-valor"); c.value = "99"; c.dispatchEvent(new app.w.Event("input", { bubbles: true })); await volta.apertar(); assert.equal(aberto("dlgEditar"), !resposta);
  if (resposta) { await abrir(); app.w.confirm = () => { throw new Error("não digitou nada: não pergunta"); }; await volta.apertar(); assert.equal(aberto("dlgEditar"), false); await app.espera(5); assert.equal(volta.protegido, false); }
}, { confirmar: () => resposta });
caso("documento aberto: voltar fecha o documento; só o próximo pergunta", async ({ app, volta, aberto }) => {
  app.ev('abrirDocumento("termos")'); await volta.apertar(); assert.equal(aberto("dlgDocumento"), false); assert.equal(aberto("dlgSair"), false); await volta.apertar(); assert.equal(aberto("dlgSair"), true);
}, { turno });
caso("menu Mais aberto (que trata Esc): voltar fecha o menu, sem perguntar", async ({ app, volta, aberto }) => {
  app.ev('var __mais = true; document.addEventListener("keydown", (ev) => { if (__mais && ev.key === "Escape") { ev.preventDefault(); __mais = false; } })');
  await volta.apertar(); assert.equal(app.ev("__mais"), false); assert.equal(aberto("dlgSair"), false); await volta.apertar(); assert.equal(aberto("dlgSair"), true);
}, { turno });
caso("aviso do GPS aberto: voltar vale como 'Agora não', e o turno continua", async ({ app, volta, gps, aberto }) => {
  app.ev("aoClicarTurnoPrincipal()"); await app.espera(20); assert.equal(aberto("dlgGps"), true); await volta.apertar(); await app.espera(20);
  assert.equal(aberto("dlgGps"), false); assert.equal(aberto("dlgSair"), false); assert.equal(app.json("turnoAtual.semGps"), true); assert.equal(gps.iniciado, 0); assert.equal(app.json("gpsPerguntando"), false);
}, { local: "prompt" });
caso("se o Android recusar a proteção, o app tenta de novo", async ({ app, volta }) => {
  volta.falhar = 1; app.ev("aoClicarTurnoPrincipal()"); await app.espera(20); app.ev("renderizarTurnoAtual()"); await app.espera(5); assert.equal(volta.protegido, true);
});
caso("APK sem o plugin (ou site): o turno funciona e nada quebra", async ({ app, volta }) => {
  app.ev("aoClicarTurnoPrincipal()"); await app.espera(20); assert.notEqual(app.json("turnoAtual"), null); assert.deepEqual(volta.pedidos, []);
}, { semPlugin: true });

caso("plugin com defeito não atrapalha o turno nem o GPS", async ({ app, volta, gps }) => {
  volta.addListener = () => { throw new Error("falha"); }; app.ev("aoClicarTurnoPrincipal()"); await app.espera(20); app.ev("renderizarTurnoAtual()");
  assert.notEqual(app.json("turnoAtual"), null); assert.equal(gps.iniciado, 1); assert.deepEqual(volta.pedidos, []);
});

test("voltar: o lado Android usa o caminho do AndroidX, começa desligado e é registrado antes da ponte", () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, "../android/app/src/main/java/br/com/movixfinance/app", f), "utf8"), j = ler("VoltarNoTurnoPlugin.java"), m = ler("MainActivity.java");
  assert.ok(m.indexOf("registerPlugin(VoltarNoTurnoPlugin.class)") > 0 && m.indexOf("registerPlugin(VoltarNoTurnoPlugin.class)") < m.indexOf("super.onCreate"));
  assert.match(j, /new OnBackPressedCallback\(false\)/, "começa desligado"); assert.match(j, /getOnBackPressedDispatcher\(\)/);
  assert.doesNotMatch(j, /void onBackPressed\(|KEYCODE_BACK/, "com targetSdk 36, o Android 16 não chama mais esses caminhos"); assert.match(j, /hasListeners\("voltar"\)/, "página sem ouvinte não prende o usuário"); assert.match(j, /moveTaskToBack\(true\)/, "até o Android 11, minimiza em vez de fechar");
});
