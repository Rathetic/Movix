/* =====================================================
   Movix – Navegação por páginas (etapa 2)
   O que este arquivo faz:
     1. Roteamento por hash: #/inicio, #/jornada, #/frete, #/servicos, #/financeiro ...
        Cada seção do index.html tem data-pagina="rota"; aqui só se mostra a página escolhida.
        Áreas dentro de uma página (sub-rotas, 04/12/2026): #/garagem/combustivel, #/garagem/manutencao, #/garagem/historico.
        Cada área tem data-area="rota/area" e cada aba data-aba-area="rota/area"; #/garagem abre a área padrão (Visão geral).
        Funciona no GitHub Pages (não precisa de servidor) e com Voltar/Avançar do navegador.
     2. Marca o item ativo (aria-current="page") na barra lateral, na barra inferior e no "Mais".
     3. Celular: abre e fecha o painel "Mais".
     4. Computador: botão para recolher a barra lateral (a escolha vale só nesta sessão do navegador).
     5. Tablet / barra recolhida: dica com o nome do destino.
   O que este arquivo NÃO faz: não mexe em login, Lobby, sincronização, cálculos, banco
   nem LocalStorage. Só mostra/esconde seções que já existem.
   Depende apenas do HTML (não usa funções dos outros .js). Carregado por último, depois do lobby.js.
   ===================================================== */
(function () {
  "use strict";

  // Páginas que existem (rota -> nome). Cada rota precisa ter ao menos uma seção com data-pagina="rota".
  const ROTAS = {
    inicio: "Início",
    jornada: "Jornada",
    frete: "Frete",
    servicos: "Serviços",
    clientes: "Clientes",
    financeiro: "Financeiro",
    recebimentos: "Recebimentos",
    graficos: "Gráficos",
    garagem: "Garagem",
    cofrinho: "Cofrinho",
    recordes: "Recordes",
    planos: "Planos",
    conta: "Conta",
    backup: "Backup",
    ajuda: "Ajuda e suporte",
    sobre: "Sobre o Movix"
  };
  // Áreas dentro de uma página. A área padrão não aparece no endereço (#/garagem = Visão geral).
  // O Combustível era página própria: agora é a área "combustivel" da Garagem.
  const AREAS = {
    garagem: { padrao: "visao", nomes: { visao: "Visão geral", combustivel: "Combustível", manutencao: "Manutenção", historico: "Histórico" } }
  };
  // Rotas que deixaram de existir e para onde levam hoje (links e favoritos antigos continuam funcionando)
  const ROTAS_ANTIGAS = { combustivel: { rota: "garagem", area: "combustivel" } };
  const ROTA_PADRAO = "inicio";
  // Rotas que no celular ficam dentro do botão "Mais" (para ele ficar destacado quando uma delas está aberta)
  const ROTAS_DO_MAIS = ["clientes", "recebimentos", "graficos", "garagem", "cofrinho", "recordes", "planos", "conta", "backup", "ajuda", "sobre"];
  // Endereços antigos (#sec-...) continuam funcionando: levam para a página que hoje contém a seção
  const ENDERECOS_ANTIGOS = {
    "sec-resumo": "inicio", "sec-alertas": "inicio", "sec-hoje": "inicio",
    "sec-graficos": "graficos", "sec-combustivel": "garagem/combustivel", "sec-frete": "frete", "sec-servicos": "servicos", "sec-clientes": "clientes", "sec-recebimentos": "recebimentos",
    "sec-manutencao": "garagem", "sec-jornada": "jornada", "sec-cofrinho": "cofrinho",
    "sec-recordes": "recordes", "sec-conta": "conta", "sec-backup": "backup",
    "sec-ajuda": "ajuda", "sec-sobre": "sobre"
  };
  const CHAVE_MENU_RECOLHIDO = "movix-menu-recolhido";   // sessionStorage (não é LocalStorage)

  const raiz = document.documentElement;
  // módulos do perfil profissional (MOVIX 2.0, etapa 2): o script.js põe estas classes no <html> quando o módulo está desligado
  const CLASSES_SEM_MODULO = { garagem: "sem-modulo-garagem", jornada: "sem-modulo-jornada", frete: "sem-modulo-frete", servicos: "sem-modulo-servicos", clientes: "sem-modulo-clientes", fidelidade: "sem-modulo-fidelidade" };
  const moduloDesligado = (rota) => Boolean(CLASSES_SEM_MODULO[rota]) && raiz.classList.contains(CLASSES_SEM_MODULO[rota]);
  let rotaAtual = null;
  let areaAtual = null;    // área aberta dentro da página (null = página sem áreas)
  let eraLobby = raiz.classList.contains("lobby-ativo");
  let temporizadorDica = null;

  const emLobby = () => raiz.classList.contains("lobby-ativo");
  const porId = (id) => document.getElementById(id);

  /* ---------- 1. Endereço (hash) ---------- */

  // Área válida da página (ou a padrão); página sem áreas: null
  function areaDe(rota, area) {
    const a = AREAS[rota];
    if (!a) return null;
    return area && a.nomes[area] ? area : a.padrao;
  }
  // Texto do endereço: a área padrão não aparece (#/garagem), as outras sim (#/garagem/combustivel)
  function enderecoDe(rota, area) {
    const a = AREAS[rota];
    return "#/" + rota + (a && area && area !== a.padrao ? "/" + area : "");
  }

  // Lê o hash e diz o que ele significa: rota válida, endereço antigo, link de e-mail ou nada.
  // "antigo" = leva a uma página válida, mas o endereço precisa ser reescrito (sem criar entrada no histórico).
  function lerEndereco() {
    const h = location.hash;
    if (/access_token|error_description/.test(h)) return { tipo: "email" };   // link de confirmação/recuperação: não mexer!
    const m = /^#\/([a-z]+)(?:\/([a-z]+))?\/?$/.exec(h);
    if (m && ROTAS[m[1]]) {
      const area = areaDe(m[1], m[2]);
      const exato = enderecoDe(m[1], area) === h.replace(/\/$/, "");   // área inválida, padrão escrita ou sub-rota em página sem áreas
      return { tipo: exato ? "rota" : "antigo", rota: m[1], area };
    }
    if (m && !m[2] && ROTAS_ANTIGAS[m[1]]) return { tipo: "antigo", rota: ROTAS_ANTIGAS[m[1]].rota, area: ROTAS_ANTIGAS[m[1]].area };
    const a = /^#(sec-[a-z-]+)$/.exec(h);
    if (a && ENDERECOS_ANTIGOS[a[1]]) {
      const [rota, area] = ENDERECOS_ANTIGOS[a[1]].split("/");
      return { tipo: "antigo", rota, area: areaDe(rota, area) };
    }
    return { tipo: "nenhum" };
  }

  // Troca o endereço SEM criar nova entrada no histórico (preserva o state usado pelo Lobby)
  function gravarEndereco(rota, area) {
    try { history.replaceState(history.state, "", enderecoDe(rota, areaDe(rota, area))); } catch (erro) { /* ignora */ }
  }

  /* ---------- 2. Mostrar a página ---------- */

  function mostrarRota(rota, area) {
    area = areaDe(rota, area);
    const mudou = rota !== rotaAtual;
    const mudouArea = !mudou && area !== areaAtual;
    rotaAtual = rota;
    areaAtual = area;
    document.querySelectorAll("[data-pagina]").forEach((el) => el.classList.toggle("pagina-ativa", el.dataset.pagina === rota));
    document.querySelectorAll("body [data-rota]").forEach((el) => {
      if (el.dataset.rota === rota) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
    });
    // áreas da página (ex.: Garagem): mostra só a escolhida e marca a aba dela
    const chave = area ? rota + "/" + area : "";
    document.querySelectorAll("[data-area]").forEach((el) => el.classList.toggle("area-ativa", el.dataset.area === chave));
    document.querySelectorAll("[data-aba-area]").forEach((el) => {
      const ativa = el.dataset.abaArea === chave;
      el.classList.toggle("ativa", ativa);
      if (ativa) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
    });
    const botaoMais = porId("btnMais");
    if (botaoMais) botaoMais.classList.toggle("tem-ativo", ROTAS_DO_MAIS.indexOf(rota) !== -1);
    raiz.dataset.rota = rota;
    if (area) raiz.dataset.area = area; else delete raiz.dataset.area;
    const nomeArea = area && area !== AREAS[rota].padrao ? AREAS[rota].nomes[area] + " – " : "";
    document.title = nomeArea + ROTAS[rota] + " – Movix";
    fecharMais(false);
    esconderDica();
    if (mudou) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    else if (mudouArea) {   // trocou só de aba: mantém as abas à vista em vez de voltar ao topo da página
      const abas = document.querySelector('[data-aba-area^="' + rota + '/"]');
      if (abas && abas.parentElement.getBoundingClientRect().top < 0) abas.parentElement.scrollIntoView({ block: "start", behavior: "instant" });
    }
    // O gráfico mede a largura da tela ao desenhar; escondido ele mede 0. Ao abrir a página, pede para redesenhar.
    if (rota === "graficos") requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }

  // Segue o endereço atual. "corrigir" = escrever a rota certa no endereço quando ele estiver vazio/antigo/inválido
  function seguirEndereco(corrigir) {
    const e = lerEndereco();
    if (e.tipo === "email") { mostrarRota(rotaAtual || "conta"); return; }   // o auth.js limpa o hash sozinho
    let rota = e.tipo === "nenhum" ? ROTA_PADRAO : e.rota;
    // módulo desligado no perfil profissional (classe sem-modulo-ROTA no <html>, posta pelo script.js): a página não abre
    if (moduloDesligado(rota)) { rota = ROTA_PADRAO; e.tipo = "antigo"; e.area = null; }
    mostrarRota(rota, e.area);
    if (corrigir && e.tipo !== "rota" && !emLobby()) gravarEndereco(rota, e.area);
  }

  /* ---------- 3. Painel "Mais" (celular) ---------- */

  function maisAberto() { const p = porId("menuMais"); return Boolean(p) && !p.hidden; }

  function abrirMais() {
    const painel = porId("menuMais"), botao = porId("btnMais");
    if (!painel || !botao) return;
    painel.hidden = false;
    porId("maisFundo").hidden = false;
    botao.setAttribute("aria-expanded", "true");
    const primeiro = painel.querySelector("a");
    if (primeiro) primeiro.focus();
  }

  function fecharMais(devolverFoco) {
    const painel = porId("menuMais"), botao = porId("btnMais");
    if (!painel || painel.hidden) return;
    painel.hidden = true;
    porId("maisFundo").hidden = true;
    botao.setAttribute("aria-expanded", "false");
    if (devolverFoco) botao.focus();
  }

  // Mantém o Tab dentro do painel enquanto ele está aberto
  function prenderFoco(ev) {
    const itens = porId("menuMais").querySelectorAll("a");
    if (!itens.length) return;
    const primeiro = itens[0], ultimo = itens[itens.length - 1];
    if (ev.shiftKey && document.activeElement === primeiro) { ev.preventDefault(); ultimo.focus(); }
    else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primeiro.focus(); }
  }

  /* ---------- 4. Barra lateral recolhível (computador) ---------- */

  function aplicarMenuRecolhido(recolhido, guardar) {
    raiz.classList.toggle("menu-recolhido", recolhido);
    const botao = porId("btnMenuRecolher");
    if (botao) {
      botao.setAttribute("aria-expanded", String(!recolhido));
      botao.setAttribute("aria-label", recolhido ? "Expandir menu" : "Recolher menu");
      const rotulo = botao.querySelector(".rotulo");
      if (rotulo) rotulo.textContent = recolhido ? "Expandir menu" : "Recolher menu";
    }
    esconderDica();
    if (guardar) { try { sessionStorage.setItem(CHAVE_MENU_RECOLHIDO, recolhido ? "1" : "0"); } catch (erro) { /* ignora */ } }
  }

  /* ---------- 5. Dica com o nome do destino (barra compacta) ---------- */

  // A barra está só com ícones? (tablet, ou computador com a barra recolhida)
  function barraCompacta() {
    if (window.matchMedia("(min-width: 701px) and (max-width: 1023px)").matches) return true;
    return window.matchMedia("(min-width: 1024px)").matches && raiz.classList.contains("menu-recolhido");
  }

  function dicaElemento() {
    let d = porId("dicaMenu");
    if (!d) { d = document.createElement("div"); d.id = "dicaMenu"; d.className = "dica-menu"; d.setAttribute("aria-hidden", "true"); document.body.appendChild(d); }
    return d;
  }

  function mostrarDica(alvo, tempoMs) {
    if (!barraCompacta()) return;
    const rotulo = alvo.querySelector(".rotulo");
    if (!rotulo) return;
    const d = dicaElemento(), r = alvo.getBoundingClientRect();
    d.textContent = rotulo.textContent;
    d.style.left = Math.round(r.right + 10) + "px";
    d.style.top = Math.round(r.top + r.height / 2) + "px";
    d.classList.add("mostrar");
    clearTimeout(temporizadorDica);
    if (tempoMs) temporizadorDica = setTimeout(esconderDica, tempoMs);   // toque: some sozinha
  }

  function esconderDica() {
    clearTimeout(temporizadorDica);
    const d = porId("dicaMenu");
    if (d) d.classList.remove("mostrar");
  }

  /* ---------- 6. Ligações ---------- */

  function iniciarNavegacao() {
    // Clique em qualquer link de rota: fecha o "Mais"; se já está nessa página (na área padrão), só volta ao topo.
    // Numa área da página (ex.: Garagem › Combustível), o link do menu leva de volta à área padrão (Visão geral).
    document.addEventListener("click", (ev) => {
      const link = ev.target.closest && ev.target.closest("a[data-rota]");
      if (link) {
        fecharMais(false);
        const naPadrao = !AREAS[rotaAtual] || areaAtual === AREAS[rotaAtual].padrao;
        if (link.dataset.rota === rotaAtual && naPadrao) { ev.preventDefault(); window.scrollTo({ top: 0, left: 0, behavior: "smooth" }); }
        return;
      }
      if (ev.target.closest && ev.target.closest("#btnMais")) { maisAberto() ? fecharMais(true) : abrirMais(); return; }
      if (ev.target === porId("maisFundo")) fecharMais(true);
    });

    // "Preencher no formulário" (resumo do turno) rola até o formulário da Jornada: garante que a página Jornada esteja aberta
    document.addEventListener("click", (ev) => {
      if (ev.target.closest && ev.target.closest("#btnResumoFormulario") && rotaAtual !== "jornada") {
        mostrarRota("jornada");
        try { history.pushState(history.state, "", "#/jornada"); } catch (erro) { /* ignora */ }
      }
    }, true);

    document.addEventListener("keydown", (ev) => {
      if (!maisAberto()) return;
      if (ev.key === "Escape") { ev.preventDefault(); fecharMais(true); }
      else if (ev.key === "Tab") prenderFoco(ev);
    });

    // Voltar / Avançar do navegador e links com #/rota
    window.addEventListener("hashchange", () => seguirEndereco(true));
    // perfil profissional mudou (módulos ligados/desligados): se a página aberta foi desligada, volta ao Início
    document.addEventListener("movix:modulos", () => { if (rotaAtual && moduloDesligado(rotaAtual)) seguirEndereco(true); });

    // Girar o celular / redimensionar: o painel "Mais" só existe no layout de celular
    window.matchMedia("(max-width: 700px)").addEventListener("change", (mq) => { if (!mq.matches) fecharMais(false); esconderDica(); });

    // Celular com o teclado na tela: a barra inferior fixa subiria junto e cobriria o formulário (caixas e botões
    // logo abaixo do campo). Enquanto um campo de texto tem o foco, ela sai; volta quando o foco sai dos campos.
    const CAMPO_TEXTO = "textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=date]):not([type=time]):not([type=range]):not([type=file])";
    const digitando = () => { const a = document.activeElement; return Boolean(a && a.matches && a.matches(CAMPO_TEXTO)); };
    // Some na hora, mas só volta depois do toque terminar: se voltasse no meio dele (o botão tocado também recebe o foco),
    // a barra cobriria o botão, o clique cairia nela e o toque se perderia.
    let voltaDaBarra = 0;
    const atualizarTeclado = () => {
      clearTimeout(voltaDaBarra);
      if (digitando()) raiz.classList.add("teclado-aberto");
      else voltaDaBarra = setTimeout(() => { if (!digitando()) raiz.classList.remove("teclado-aberto"); }, 300);
    };
    document.addEventListener("focusin", atualizarTeclado);
    document.addEventListener("focusout", () => setTimeout(atualizarTeclado, 0));   // de um campo para outro: sem piscar

    // Dicas (mouse e teclado)
    const menu = porId("menuLateral");
    menu.addEventListener("mouseover", (ev) => { const a = ev.target.closest("a, button"); if (a && menu.contains(a)) mostrarDica(a); });
    menu.addEventListener("mouseleave", esconderDica);
    menu.addEventListener("focusin", (ev) => { const a = ev.target.closest("a, button"); if (a) mostrarDica(a); });
    menu.addEventListener("focusout", esconderDica);
    menu.addEventListener("scroll", esconderDica);
    // Dica ao toque (tablet): aparece por instantes ao tocar
    menu.addEventListener("pointerdown", (ev) => { if (ev.pointerType === "touch") { const a = ev.target.closest("a, button"); if (a) mostrarDica(a, 1400); } });

    // Botão de recolher
    porId("btnMenuRecolher").addEventListener("click", () => aplicarMenuRecolhido(!raiz.classList.contains("menu-recolhido"), true));
    let guardado = null;
    try { guardado = sessionStorage.getItem(CHAVE_MENU_RECOLHIDO); } catch (erro) { /* ignora */ }
    aplicarMenuRecolhido(guardado === "1", false);

    // Saiu do Lobby/login e entrou no app (login, criar conta, "Usar sem conta"): começa no Início
    new MutationObserver(() => {
      const agora = emLobby();
      if (eraLobby && !agora) { mostrarRota(ROTA_PADRAO); gravarEndereco(ROTA_PADRAO); }
      eraLobby = agora;
    }).observe(raiz, { attributes: true, attributeFilter: ["class"] });

    // Primeira página. Se abriu por link de e-mail (confirmação/recuperação), o app mostra a página Conta.
    raiz.classList.add("nav-pronta");
    if (window.__movixLinkEmail) {
      mostrarRota("conta");
      if (!emLobby() && !/access_token|error_description/.test(location.hash)) gravarEndereco("conta");
    } else {
      seguirEndereco(true);
    }
  }

  iniciarNavegacao();
})();
