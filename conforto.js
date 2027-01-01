/* =====================================================
   Movix – Confortos de uso
   Atalhos de data, teclado do celular, mostrar senha, voltar ao topo, índice da Ajuda e atalhos do cliente.
   NÃO grava dados, não calcula valores do negócio e não fala com a internet: só preenche campos e move a tela.
   Usa: $, el, toast, dataParaTexto, deslocar (script.js); abrirNoWhats, mensagemDeConvite (cobranca.js).
   ===================================================== */
"use strict";

/* ---------- 1. Datas: Hoje e Ontem com um toque ---------- */
const DATAS_COM_ATALHO = ["data", "atendData", "movProdData", "despVeicData", "dataAbastecimento", "dataCombustivel", "dataManut", "dataTurno", "pagData", "pagComData"];
DATAS_COM_ATALHO.forEach((id) => {
  const campo = $(id);
  if (!campo) return;
  const grupo = el("div", "atalhos-data");
  grupo.setAttribute("role", "group");
  grupo.setAttribute("aria-label", "Atalhos de data");
  [["Hoje", 0], ["Ontem", -1]].forEach(([nome, dias]) => {
    const b = el("button", "", nome);
    b.type = "button";
    b.addEventListener("click", () => {
      campo.value = deslocar(dataParaTexto(new Date()), dias);
      ["input", "change"].forEach((e) => campo.dispatchEvent(new Event(e, { bubbles: true })));
    });
    grupo.append(b);
  });
  campo.after(grupo);
});

/* ---------- 2. Teclado do celular e números ---------- */
const COM_MAIUSCULA = ["descricao", "contaNome", "atendNome", "atendObs", "servicoNome", "servicoDescricao", "profNome", "prodNome", "agQuem", "agNome", "agObs", "clienteNome", "clienteObs", "orcNome", "apelidoVeic", "despVeicDescricao", "descManut", "pagObs", "fonteNome", "nomeObjetivo"];
COM_MAIUSCULA.forEach((id) => { const c = $(id); if (c) c.setAttribute("autocapitalize", "sentences"); });
document.querySelectorAll("form").forEach((f) => {
  const campos = [...f.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file])")];
  campos.forEach((c, i) => { if (!c.hasAttribute("enterkeyhint")) c.setAttribute("enterkeyhint", i === campos.length - 1 ? "done" : "next"); });
});
// Tocar num número já preenchido seleciona tudo: digitar troca o valor em vez de emendar
document.addEventListener("focusin", (ev) => {
  const c = ev.target;
  if (ehCampoNumero(c) && c.value && !c.readOnly && !c.dataset.voltou) setTimeout(() => { if (document.activeElement === c) c.select(); }, 0);
});

/* ---------- 3. Avisos ---------- */
$("toast").addEventListener("click", () => { clearTimeout(toast.timer); $("toast").classList.remove("mostrar"); });
// Depois de enviar, o erro que ficou fora da vista é trazido para a tela
document.addEventListener("submit", (ev) => {
  const f = ev.target;
  setTimeout(() => {
    const erro = [...f.querySelectorAll(".erro, .erro-msg")].find((e) => e.textContent.trim() && e.offsetParent);
    if (!erro) return;
    const r = erro.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight - 90) erro.scrollIntoView({ block: "center" });
  }, 60);
});

/* ---------- 4. Mostrar a senha ---------- */
["authSenha", "authConfirmar", "novaSenha", "novaSenhaConfirmar", "senhaExclusao"].forEach((id) => {
  const campo = $(id);
  if (!campo) return;
  const caixa = el("div", "campo-senha"), b = el("button", "ver-senha", "Mostrar");
  b.type = "button";
  b.setAttribute("aria-controls", id);
  const mostrar = (sim) => { campo.type = sim ? "text" : "password"; b.textContent = sim ? "Ocultar" : "Mostrar"; b.setAttribute("aria-label", (sim ? "Ocultar" : "Mostrar") + " a senha digitada"); };
  mostrar(false);
  b.addEventListener("click", () => mostrar(campo.type === "password"));
  campo.before(caixa);
  caixa.append(campo, b);
  if (campo.form) campo.form.addEventListener("submit", () => mostrar(false), true);   // nunca fica visível depois de enviar
  addEventListener("hashchange", () => mostrar(false));
});

/* ---------- 5. Cadastrar cliente sem perder o que já foi preenchido ---------- */
let esperandoCliente = null;                          // { campo, hash } de onde a pessoa saiu
// O nome que a pessoa já tinha escrito no horário ou no orçamento
function nomeJaEscrito(campo) {
  if (campo === "agCliente") return $("agCliente").value === SEM_CADASTRO ? $("agQuem").value.trim() : "";
  const h = extras.agenda.find((x) => x.id === horarioEmRegistro), o = orcamentoNoAtendimento && extras.orcamentos.find((x) => x.id === orcamentoNoAtendimento.id);
  return (h ? !h.clienteId && h.quem : o && !o.clienteId && o.nome) || "";
}
document.querySelectorAll("[data-novo-cliente]").forEach((b) => {
  const hash = b.dataset.novoCliente === "agCliente" ? "#/agenda" : "#/servicos";
  b.addEventListener("click", () => {
    const nome = nomeJaEscrito(b.dataset.novoCliente);
    if (nome && !$("clienteNome").value.trim()) $("clienteNome").value = nome;
    esperandoCliente = { campo: b.dataset.novoCliente, hash };
    location.hash = "#/clientes";
    setTimeout(() => {
      const f = $("clienteNome").closest("details");
      if (f) f.open = true;
      $("clienteNome").focus();
      $("clienteNome").scrollIntoView({ block: "center" });
    }, 80);
  });
});
document.addEventListener("movix:cliente-novo", (ev) => {
  if (!esperandoCliente) return;
  const { campo, hash } = esperandoCliente;
  esperandoCliente = null;
  escolherCliente(campo, ev.detail);
  location.hash = hash;
  setTimeout(() => $(campo).scrollIntoView({ block: "center" }), 80);
});
addEventListener("hashchange", () => { if (location.hash !== "#/clientes") esperandoCliente = null; });
function escolherCliente(campo, id) {
  if (campo === "agCliente") preencherEscolhas();       // o cliente recém-cadastrado ainda não estava na lista
  const sel = $(campo);
  if (![...sel.options].some((o) => o.value === id)) return;
  sel.value = id;
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}

/* ---------- 6. Atalhos no histórico do cliente (script.js chama ao abrir) ---------- */
function acoesDoCliente(c) {
  const caixa = el("div", "acoes-cliente"), numero = String(c.telefone || "").replace(/[^\d+]/g, "");
  const botao = (rotulo, aoTocar) => { const b = el("button", "btn-alternar", rotulo); b.type = "button"; b.addEventListener("click", aoTocar); caixa.append(b); };
  if (moduloAtivo("servicos")) botao("Marcar horário", () => {      // a Agenda aparece com o módulo Serviços
    location.hash = "#/agenda";
    setTimeout(() => { escolherCliente("agCliente", c.id); $("formAgenda").scrollIntoView({ block: "start" }); }, 80);
  });
  if (typeof orcamentoParaCliente === "function") botao("Fazer orçamento", () => orcamentoParaCliente(c));
  if (numero.replace(/\D/g, "").length >= 8) {
    if (typeof abrirNoWhats === "function") botao("WhatsApp", () => abrirNoWhats(c.telefone, ""));
    const ligar = el("a", "btn-alternar", "Ligar");
    ligar.href = "tel:" + numero;
    caixa.append(ligar);
  }
  return caixa;
}

/* ---------- 7. Preço por litro enquanto digita ---------- */
{
  const litros = $("litrosCombDespesa"), pago = $("valorAbastecimento"), saida = $("precoPorLitro");
  const mostrar = () => {
    const l = parseFloat(litros.value), v = parseFloat(pago.value);
    const preco = l > 0 && v > 0 ? arred(v / l) : 0, ultimo = maisRecentes(extras.combustivel.filter((c) => c.veiculoId === veiculoAtivo && c.preco > 0))[0];
    const dif = preco && ultimo ? arred(preco - ultimo.preco) : 0;
    saida.textContent = preco ? "Isso dá " + formatarMoeda(preco) + " por litro." + (!ultimo ? "" : dif === 0 ? " O mesmo preço do último abastecimento." : " " + formatarMoeda(Math.abs(dif)) + (dif > 0 ? " mais caro" : " mais barato") + " que no último abastecimento.") : "";
  };
  [litros, pago].forEach((c) => c.addEventListener("input", mostrar));
  $("formAbastecimento").addEventListener("submit", () => setTimeout(mostrar, 400));
}

/* ---------- 7b. Álcool ou gasolina: a regra dos 70% ---------- */
{
  const mostrar = () => {
    const a = parseFloat($("flexAlcool").value), g = parseFloat($("flexGasolina").value), certo = a > 0 && g > 0, parte = Math.round(a * 1000) / Math.round(g * 1000);
    $("flexResultado").textContent = !certo ? "" : (Math.abs(parte - .7) < 1e-9 ? "Dá no mesmo." : parte < .7 ? "Vá de álcool." : "Vá de gasolina.") + " O álcool custa " + formatarNumero(Math.round(parte * 1000) / 10) + "% do preço da gasolina."
      + (parte - .7 > 1e-9 ? " Ele compensaria até " + formatarMoeda(Math.floor(Math.round(g * 1000) * 7 / 100) / 100) + "." : "");
  };
  ["flexAlcool", "flexGasolina"].forEach((id) => $(id).addEventListener("input", mostrar));
}

/* ---------- 8. Índice da Ajuda ---------- */
document.querySelectorAll(".ajuda-topico[id]").forEach((t) => {
  const titulo = t.querySelector("h2, h3");
  if (!titulo) return;
  const b = el("button", "btn-alternar", titulo.textContent.replace(/^[^\p{L}]+/u, "").trim());
  b.type = "button";
  b.addEventListener("click", () => t.scrollIntoView({ block: "start" }));
  $("indiceAjuda").append(b);
});

// Aviso da Central de alertas que aponta para um bloco no meio da tela (Contas, Metas)
document.addEventListener("click", (ev) => {
  const a = ev.target.closest && ev.target.closest("a[data-ir-para]");
  if (a) setTimeout(() => $(a.dataset.irPara).scrollIntoView({ block: "start" }), 80);
});

/* ---------- 9. Voltar ao topo ---------- */
{
  const b = $("btnTopo");
  let marcado = false;
  const ver = () => { marcado = false; b.hidden = scrollY < innerHeight * 2; };
  addEventListener("scroll", () => { if (!marcado) { marcado = true; requestAnimationFrame(ver); } }, { passive: true });
  b.addEventListener("click", () => {
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
}

mostrarUltimoBackup();
