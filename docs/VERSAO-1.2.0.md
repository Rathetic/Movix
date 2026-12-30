# Versão 1.2.0

Situação em 22/12/2026: pronta para gerar um APK **de teste**. Nada aqui foi testado em aparelho real nem compilado com o SDK do Android.

## Impedimentos encontrados na auditoria e corrigidos

1. **`www/index.html` não carregava `capacitor.js`**, e sem ele não há GPS nativo nem exportação de backup no APK. A linha voltou.
   Regra: `www/index.html` = `index.html` da raiz **mais** `<script src="capacitor.js"></script>` depois de `config.js`; `www/capacitor.js` só existe em
   `www/`; o resto é idêntico. Nunca copie o `index.html` da raiz por cima do de `www/` sem recolocar a linha. `npm test` confere.
2. **Privacidade, Termos e Exclusão de conta abriam em branco no app.** Os arquivos vieram, sem mudança de texto, da branch
   `web/atualizacao-site-2026-12-05` (versão 2.0, de 05/12/2026), com o `excluir-conta.js`, que a página de exclusão usa.
3. **Exportar backup grande podia fechar o app.** O conteúdo agora espera num arquivo temporário privado, apagado ao terminar, e não passa pelo
   estado salvo da tela, limitado a cerca de 1 MB. Também é gravado se o Android encerrar o app com o seletor aberto.

## Valores com vírgula (23/12/2026)

Com o navegador em inglês, os campos `type="number"` descartavam a vírgula: `25,00` era gravado como 2500. Agora o app lê o texto digitado
(`textoParaNumero` e `campoNumero`, em `script.js`), igual em qualquer idioma. Campo novo de número: no HTML, use `type="number"` com `inputmode`; criado por código,
passe por `campoNumero(campo)`. `1.234` é lido como 1234, menos em litros, km por litro, preço por litro
e preço por km (`CAMPOS_TRES_CASAS`), em que três casas depois do ponto fazem sentido. Registros já gravados não são alterados.
Digitação real: `node testes/virgula_chromium.js`.

## Limites dos planos (decisões de 22/12/2026)

| Recurso | Free | PRO hoje |
|---|---|---|
| Serviços | até 5 | ilimitados |
| Clientes | até 10 | ilimitados |
| Programas de fidelidade | 1 | 1 (mais de um é funcionalidade futura, "Em breve") |

`testes/planos-documentos.teste.js` (em `npm test`) confere se código, tela Planos, Ajuda e Termos dizem o mesmo, e se nada de "Em breve" aparece como disponível.

## Como mudar Termos, Privacidade e Exclusão de conta

1. Edite o `.md` em `docs/legal/`. Nunca edite `termos.html`, `privacidade.html` ou `excluir-conta.html` direto.
2. Rode `node tools/gerar-documentos-legais.js`, que grava as páginas na raiz e em `www/`.
3. Rode `npm test`: ele falha se uma página não for igual ao que a origem gera.

As origens e o gerador originais não estão em nenhuma branch. Os daqui foram refeitos a partir das páginas publicadas e reproduzem a versão 2.0 das três byte a byte.
Se os originais aparecerem, não os coloque por cima destes: eles têm o texto antigo. Integração da branch do site: `docs/INTEGRACAO-BRANCH-SITE.md`.

## Pendências para publicar

Jurídicas:
- Revisão por advogado de Termos, Privacidade e Exclusão de conta (2.1), sobretudo Termos 7.2, 7.5, 8 e 9 e Privacidade 3.4, 3.6 e 6.
- Exposição mínima (22/12/2026): o nome do responsável fica só no item 1 dos Termos e no item 1 da Política; cidade e endereço saíram. Confirmar com advogado.
- Antes de vender, conferir a identificação exigida do fornecedor (Decreto 7.962/2013: nome, CNPJ ou CPF e endereço físico), inclusive se mostrar preços já conta como oferta.
- A Política não cita quem hospeda o site, que pode registrar o IP de quem o acessa.
- Se assinatura ou anúncios forem ativados, tirar as ressalvas dos textos. `npm test` cobra a dos anúncios quando `config.js` mudar.

Técnicas:
- Confirmar se a exclusão automática (`excluir-conta`), o teste de 7 dias e a assinatura estão publicados no servidor.
- No site, com login feito e plano confirmado pelo servidor, a tela Planos mostra os botões de assinatura mesmo se o serviço de pagamento não estiver publicado;
  ao tocar, a resposta é "A assinatura ainda não está disponível". Esconder os botões exige mudar código.
- No app Android sem login, a tela Planos cita "usar um código de fundador", mas o campo não existe no app. Avaliar por causa das regras da Google Play.
- `docs/legal/PROCEDIMENTO-exclusao-por-email.md` é citado num comentário do `index.html` e não está no repositório.
- Preencher `MOVIX_CONFIG.links` só depois que as páginas estiverem públicas. A Google Play exige endereço público da Política e da exclusão de conta.

## Configuração do Android

| Item | Valor | Situação |
|---|---|---|
| `versionName` / `versionCode` | 1.2.0 / 3 | Conferir no Play Console o maior já enviado. O projeto estava em 1, e `docs/historico` cita um pacote com 2 |
| `minSdk` / `targetSdk` / `compileSdk` | 24 / 36 / 36 | Android 7 ou superior |
| Gradle / plugin Android / Java | 8.14.3 / 8.13.0 / 21 | Não compilado nesta auditoria (sem SDK) |
| Capacitor / plugin de localização | 8.6.2 / 8.6.5 | `npx cap sync android` roda sem alterar arquivos versionados |
| `useLegacyBridge` | true | Exigido pelo plugin para receber pontos em segundo plano |
| `allowBackup` | false | Desinstalar apaga os dados locais |
| Assinatura de release | não configurada no Gradle | Assinar pelo Android Studio, com a chave já usada na Play |

Permissões: localização aproximada e precisa, serviço em primeiro plano (e do tipo localização), notificações e internet. O plugin acrescenta
`WAKE_LOCK` e `RECEIVE_BOOT_COMPLETED`. Não há `ACCESS_BACKGROUND_LOCATION`. Confirme no manifesto final do pacote.

O plugin declara o GPS como obrigatório, e na junção dos manifestos "obrigatório" prevalece. O manifesto do app troca essa exigência com
`tools:replace="android:required"`. Confirme no pacote final: `aapt2 dump badging app.apk` deve mostrar `uses-feature-not-required` para
`android.hardware.location.gps`. Sem GPS não há km automático: o km é informado à mão.

### Comportamento esperado da localização (lido no código do plugin)
- O app consulta a permissão e explica o uso antes de pedir. "Agora não" vale para o turno todo.
- **Só localização aproximada é tratada como negada**: o plugin exige a precisa. O km fica manual.
- **Localização do aparelho desligada** mostra a mesma mensagem de permissão negada.
- **Tela apagada ou outro app aberto**: o serviço segue e guarda os pontos; o app os soma ao voltar.
- **App retirado da lista de recentes ou celular reiniciado**: o serviço para e não volta sozinho. Ao reabrir com turno em andamento, a contagem
  recomeça, e o trecho perdido entra como linha reta, menor que o percurso real.
- O app não pede exclusão da economia de bateria. Alguns fabricantes podem encerrar o serviço.

## Roteiro em aparelho real

Preparação: `npm ci`, `npx cap sync android`; instalar em aparelho **sem** o Movix oficial, ou usar outro `applicationId`.
Anotar modelo, versão do Android e do WebView. Fazer em pelo menos dois fabricantes e incluir Android 14 ou superior.

| # | Teste | Como fazer | Aprovado se |
|---|---|---|---|
| 0 | Ponte nativa | Em `chrome://inspect`, avaliar `typeof Capacitor.registerPlugin` | `"function"` |
| 1 | Instalação limpa | Instalar, criar 3 lançamentos, fechar e reabrir | Abre sem erro; os 3 continuam |
| 2 | Atualização | Aparelho separado, mesmo `applicationId` e assinatura: versão anterior com dados de teste, backup exportado, instalar a nova por cima | Totais e registros iguais; gravar e reabrir funciona |
| 3 | Encerramento forçado | Salvar e, em seguida, `adb shell am force-stop <pacote>`; 20 vezes | Tudo o que mostrou sucesso continua; nada pela metade |
| 4 | Importação grande | Importar 5.000 registros; repetir encerrando no meio | Entram todos ou nenhum |
| 5 | Backup grande | Exportar com 500, 1.000 e 3.000 registros | O app não fecha; o arquivo não fica vazio e reimporta igual |
| 6 | Dois toques | Tocar duas vezes rápido em "Registrar atendimento", 10 vezes | Um atendimento por vez; "Registrar outro igual" libera outro |
| 7 | Permissão concedida | Iniciar turno, "Continuar", "Durante o uso", precisa | Aviso antes do pedido; notificação "Movix: turno em andamento" |
| 8 | "Só desta vez" | Como o 7; fechar, esperar e reabrir | Pergunta de novo, sem travar |
| 9 | Permissão recusada | Recusar; depois recusar duas vezes | O turno segue; km manual; sem repetir pedidos |
| 10 | Aproximada | Escolher "Aproximada" | O turno segue com km manual e mensagem compreensível |
| 11 | Localização desligada | Desligar nas configurações rápidas e iniciar | O turno segue; mensagem compreensível |
| 12 | Tela apagada | Percurso conhecido de 30 min ou mais, tela apagada | Km perto do real (definir a margem aceita antes) |
| 13 | Economia de bateria | Repetir o 12 com economia ligada | Registrar a diferença e se o serviço foi encerrado |
| 14 | Notificação recusada | Android 13 ou superior: recusar notificação e repetir o 12 | Registrar se a contagem continua |
| 15 | Retirar dos recentes | Durante o turno, tirar o app dos recentes e reabrir | Turno preservado; contagem retomada; trecho perdido anotado |
| 16 | Reinicialização | Reiniciar durante o turno; reabrir | Turno e dados preservados; contagem retomada ao abrir |
| 17 | Pausa e encerramento | Pausar, andar, retomar, encerrar | Nada contado na pausa; a notificação some |
| 18 | Tela | Fonte do sistema no máximo, teclado aberto, barras do sistema | Menu em uma linha; nada coberto |
| 19 | Documentos | Abrir Privacidade, Termos e Exclusão de conta | Texto completo |

Com o Supabase, só em Dev e com autorização: ativar a sincronização com operações pendentes; cair a rede no meio do envio; dois aparelhos editando e
excluindo o mesmo registro; usar a versão publicada e depois esta.

## Conferir na Google Play

Regras consultadas em 22/12/2026; confirme no Play Console, porque mudam.
1. **Maior `versionCode`** já enviado em qualquer faixa, inclusive rascunhos e testes. O novo tem de ser maior.
2. **API de destino**: 36, a exigida desde 31/08/2026 para apps novos e atualizações.
3. **Serviço em primeiro plano (localização)**: declarar em Conteúdo do app, com descrição, impacto e vídeo do uso.
4. **Localização em segundo plano**: a declaração própria se aplica a quem pede `ACCESS_BACKGROUND_LOCATION`, que o projeto não pede. A Google pode exigir
   o mesmo rigor se considerar o uso equivalente; o turno iniciado e encerrado pelo usuário é o argumento a apresentar.
5. **Política de Privacidade**: endereço público no Play Console e acesso dentro do app, descrevendo a localização durante o turno.
6. **Exclusão de conta**: caminho no app e página pública, com o endereço informado em Segurança dos dados. Falta confirmar se a função
   `excluir-conta` está publicada no servidor; sem ela, o app oferece pedido por e-mail.
7. **Segurança dos dados**: declarar dados financeiros, conta, clientes e localização conforme o uso real.
8. **Compatibilidade**: catálogo de aparelhos (exigência de GPS), páginas de memória de 16 KB e relatório de pré-lançamento.
9. **Assinatura e conta**: mesma chave de envio; se a conta for pessoal e recente, conferir a exigência de teste fechado.
10. **Compras e anúncios**: manter fora desta versão, e a ficha não deve prometer o que não está ativo.
