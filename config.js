/* =====================================================
   Movix – configuração da conexão com o Supabase
   Onde encontrar: painel do Supabase > Project Settings > API
     supabaseUrl     -> "Project URL"  (ex.: https://abcdefgh.supabase.co)
     supabaseAnonKey -> chave "anon" (ou "publishable"). Ela PODE ficar aqui:
                        é pública por natureza e protegida pelo RLS.

   ⚠️ NUNCA cole aqui a chave "service_role" (ou "secret").
      Ela dá acesso total ao banco. O app recusa essas chaves.
   Deixe os dois campos vazios para usar o Movix só neste aparelho.

   Calculadora de frete por km (OpenRouteService, plano gratuito):
     orsApiKey  -> chave gratuita: crie uma conta em https://account.heigit.org, gere
                   um token (API key) no painel e cole aqui entre as aspas.
                   Fica visível no navegador, como a chave "anon" do Supabase:
                   use só a chave gratuita do ORS, nunca uma chave paga.
                   Vazia = a calculadora funciona só com distância manual.
     rotasServidor -> true = o site pede as rotas à função "rotas" do Supabase, que guarda a chave (segredo ORS_API_KEY),
                   e orsApiKey pode ficar vazia. Só ligue depois de gravar o segredo e conferir a função.
     orsBaseUrl -> (opcional) endereço da API de rotas. Já vem pronto.
     orsGeocodeUrl -> (opcional) endereço da busca de endereços. Já vem pronto.
                   Só mude estes dois se o ORS mudar os endereços.

   Anúncios (só no plano Free; Premium, teste e vitalício nunca veem anúncio):
     anuncios.fonte          -> site: de onde vem o anúncio. "" = nenhum anúncio no site (desligado); "proprio" = banner próprio,
                                da lista anuncios.proprios; "google" = AdSense. Ao ligar ou desligar, atualize na mesma
                                publicação os Termos (item 9), a Política (item 6) e a Ajuda: um teste cobra isso.
     anuncios.proprios       -> site: banners próprios ou de parceiros. Aparece um por tela, o primeiro válido da lista.
                                Todos os campos são obrigatórios: anunciante, titulo, texto, botao, imagem (arquivo da pasta
                                img/ deste site, até 30 KB), link ("#/planos" ou https), telas ("ajuda", "sobre"), inicio e fim
                                (AAAA-MM-DD, inclusive). Campo errado ou fora das datas = o banner não aparece.
     anuncios.adsenseCliente -> site: id do AdSense ("ca-pub-0000000000000000"). Vazio = sem anúncios no site.
     anuncios.adsenseBlocos  -> site: id de cada bloco de anúncio criado no AdSense (só números).
     anuncios.admobBanner    -> app Android: id do bloco de banner do AdMob ("ca-app-pub-.../..."). Vazio = sem anúncios
                                no app. Precisa do plugin do AdMob instalado no projeto Android.
     anuncios.admobTeste     -> true enquanto o app estiver em teste (anúncios de teste do Google).

   Vendas do PRO:
     vendas -> false = nenhum botão de assinar, teste grátis ou código de fundador aparece ou funciona, no site e no Android,
               mesmo que o servidor responda. Quem já é assinante continua podendo cancelar.

   Teste contra robôs no login e no cadastro (Cloudflare Turnstile):
     captchaChaveSite -> chave PÚBLICA do widget. Vazia = desligado. Para ligar: 1) na mesma publicação, liberar https://challenges.cloudflare.com
                         em script-src e frame-src da CSP (index.html e www/index.html) e atualizar a Política; 2) gerar o APK novo;
                         3) só então ligar a proteção no Supabase, porque ela recusa o login de versões sem o teste.

   Contato e documentos (telas Ajuda e suporte, Sobre o Movix e cadastro):
     links.suporteEmail -> e-mail oficial do responsável pelo Movix.
     links.privacidade  -> endereço https PÚBLICO da Política de Privacidade, quando estiver publicada
                           (ex.: "https://movixfinance.com.br/privacidade.html"). Vazio = abre a cópia que vem com o app.
     links.termos       -> o mesmo, para os Termos de Uso.
     links.manual       -> o mesmo, para o manual rápido de 1 página (manual.html), mostrado em Ajuda e suporte.
     links.exclusaoConta -> o mesmo, para a página de exclusão de conta (ex.: "https://movixfinance.com.br/excluir-conta.html").
                           Só preencha com endereços REAIS, já publicados e conferidos (abrem sem login, com https).
                           No site, documento sem endereço aqui não aparece (o link ficaria quebrado); no app Android, abre a cópia.
     responsavel.nome / responsavel.localidade -> exibidos na tela Sobre. Vazios = a linha não aparece. Só preencha depois
                           da revisão jurídica e da decisão de publicar esses dados pessoais.
   ===================================================== */
const MOVIX_CONFIG = {
  supabaseUrl: "https://ddszhuueuvgshicplfft.supabase.co",
  supabaseAnonKey: "sb_publishable_WG_h0cNt25Yqv3vqVmjhlg_jS-ngaFk",
  orsApiKey: "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6IjE1Y2E2NDc5MjQzMzQ1ZjdiYWY3MzFjYTM0ZWM1MTlmIiwiaCI6Im11cm11cjY0In0=",
  rotasServidor: false,
  orsBaseUrl: "https://api.heigit.org/openrouteservice",
  orsGeocodeUrl: "https://api.heigit.org/pelias/v1",
  anuncios: {
    fonte: "proprio",           // "" = desligado, "proprio" ou "google"
    proprios: [
      { anunciante: "MOVIX", titulo: "Trabalhe sem limite com o PRO", texto: "Veículos, serviços, clientes e programas de fidelidade ilimitados, e nenhum anúncio.", botao: "Conhecer o PRO", imagem: "img/banner-pro.webp", link: "#/planos", telas: ["ajuda", "sobre"], inicio: "2026-12-26", fim: "2027-12-31" }
    ],
    adsenseCliente: "",
    adsenseBlocos: {},   // só as telas autorizadas pela política visual (planos.js): "ajuda" e "sobre". Planos e o resto, nunca
    admobBanner: "",
    admobTeste: true
  },
  vendas: true,   // trava única das vendas do PRO: ligada em 24/12/2026 com autorização. Para fechar a venda, volte para false (e feche também no servidor)
  assistente: { ia: false },   // inteligência artificial da tela Assistente. Só ligue com a função "assistente" publicada no servidor e, na mesma publicação, a Política e a Ajuda
  captchaChaveSite: "0x4AAAAAAHHHQpEAANi0OWmh",   // pública. O segredo dela fica só no Supabase
  links: {
    suporteEmail: "movix.privacidade@gmail.com",
    privacidade: "https://movixfinance.com.br/privacidade.html",
    termos: "https://movixfinance.com.br/termos.html",
    exclusaoConta: "https://movixfinance.com.br/excluir-conta.html",
    manual: "https://movixfinance.com.br/manual.html"
  },
  responsavel: {
    nome: "",
    localidade: ""
  }
};
