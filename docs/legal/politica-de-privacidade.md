<!-- Origem de privacidade.html. Edite AQUI e rode: node tools/gerar-documentos-legais.js (grava privacidade.html e www/privacidade.html).
     Refeita em 22/12/2026 a partir da página publicada, porque o arquivo original não estava no repositório. -->

# Política de Privacidade do MOVIX

**Última atualização:** 29 de dezembro de 2026 (versão 3.4)

Esta Política explica, de forma direta, quais dados o MOVIX trata, para quê, onde eles ficam, com quem são compartilhados e como você exerce os seus direitos. Ela vale para o aplicativo MOVIX para Android e para a versão do MOVIX que funciona no navegador.

## 1. Quem é o responsável

O MOVIX é desenvolvido e mantido por **Rennan Da Silva Moreira Afonso**, pessoa física. Ele é o controlador dos dados pessoais tratados pelo MOVIX, nos termos da Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018, a "LGPD").

**Contato para privacidade e para exercer seus direitos:** [movix.privacidade@gmail.com](mailto:movix.privacidade@gmail.com)

## 2. Resumo

- Você pode usar o MOVIX **sem conta**. Nesse caso, seus registros ficam **só no seu aparelho**.
- Com uma **conta**, seus registros são guardados também no servidor, para sincronizar entre aparelhos.
- O MOVIX **não vende** seus dados.
- Os dados dos **seus clientes** (se você usar o módulo Clientes) e dos **profissionais que trabalham com você** (se você usar as Comissões) ficam **só no seu aparelho** e nos seus backups. Eles só vão para o servidor do MOVIX **se você ligar** a sincronização deles, em Conta (item 3.3).
- A **localização** só é usada durante um turno em andamento, para estimar os km rodados. Os pontos de localização **não são enviados** ao servidor do MOVIX: só o total de km do turno é salvo.
- O MOVIX é uma ferramenta de organização. Ele **não é** banco, instituição financeira nem consultoria financeira, e não acessa contas bancárias.

## 3. Quais dados o MOVIX trata e para quê

### 3.1. Conta e acesso (só se você criar uma conta)

- **Dados:** e-mail, senha, nome e sobrenome. A data de nascimento é pedida só para conferir se você tem 18 anos ou mais: o cálculo é feito no seu aparelho, e a data **não é guardada nem enviada**. O aparelho guarda apenas a resposta "18 anos ou mais".
- **Para quê:** criar e proteger a sua conta, permitir o login, enviar os e-mails de confirmação de cadastro e de recuperação de senha e identificar os seus dados no servidor.
- **Como:** o cadastro e o login são feitos pelo serviço de autenticação do Supabase (ver item 5). A senha é conferida por esse serviço. O MOVIX não guarda a sua senha no aparelho: guarda apenas a sessão de acesso, para você não precisar entrar a cada abertura. Ao criar a conta, o servidor também cria o **perfil da conta**, com o nome, e um registro de configurações ainda vazio. Os e-mails de confirmação de cadastro e de recuperação de senha são enviados pelo Resend (ver item 5).
- **Entrar com o Google (opcional):** se você escolher essa opção, o Google informa ao serviço de autenticação o seu nome, o e-mail, o endereço da foto de perfil e um identificador da sua conta Google. O MOVIX usa o nome e o e-mail para criar e identificar a sua conta, não usa a foto e **não recebe a sua senha do Google** nem tem acesso ao seu Gmail, contatos ou arquivos. Seus registros não são enviados ao Google.
- **Proteção contra robôs:** quando você entra com e-mail e senha, cria uma conta, pede uma nova senha ou o reenvio da confirmação, o MOVIX usa o Cloudflare Turnstile para conferir se o pedido vem de uma pessoa. A Cloudflare recebe sinais técnicos do aparelho e da conexão, como o endereço IP, a identificação do navegador e o endereço do site. Segundo a Cloudflare, esses sinais servem para detectar e bloquear robôs e para melhorar essa detecção (política do Turnstile, no site da Cloudflare). Quem usa o MOVIX sem conta não passa por esse teste.
- **Base legal:** execução do contrato (estes serviços são necessários para a conta funcionar) e, para a proteção contra robôs, o legítimo interesse em proteger as contas contra acessos indevidos.

### 3.2. Registros que você faz no aplicativo

- **Dados financeiros que você digita:** ganhos e despesas (descrição, tipo, categoria, valor e data), contas que se repetem (nome, categoria, valor, dia do vencimento e parcelas), metas semanal e mensal, objetivos do Cofrinho (nome, valor da meta e valor guardado) e valores de remuneração por turno (ganho fixo e valor por entrega). As despesas podem ser **pessoais** (por exemplo, moradia, contas, saúde e educação), que ficam separadas do resultado do trabalho. O MOVIX registra só a categoria, a descrição e o valor que você digitar: não pede nem trata documentos, exames ou outros detalhes dessas despesas.
- **Perfil profissional:** a profissão escolhida e os módulos ligados ou desligados (Garagem, Jornada, Frete, Serviços, Clientes e Fidelidade). O perfil só organiza as telas: trocar a profissão ou desligar um módulo não apaga dados.
- **Veículos:** tipo, marca, modelo, ano, placa (opcional), apelido e quilometragem.
- **Abastecimentos:** data, veículo, km inicial e final, consumo, preço do litro, distância, litros e custo.
- **Manutenções:** tipo, descrição, valor, km, data e lembretes (próximo km ou próxima data).
- **Jornadas (turnos):** data, horário de início e de término, duração, pausas, ganhos, número de entregas, km rodados e o veículo usado.
- **Serviços e atendimentos:** o catálogo de serviços (nome, preço sugerido e se está ativo) e cada atendimento registrado (serviço, data, preço de tabela, desconto, valor cobrado, forma de pagamento e taxa do cartão opcionais, observação opcional, cliente opcional e se foi brinde de fidelidade).
- **Agenda:** os horários que você marca (data, hora, duração, serviço, preço, cliente ou o nome de quem vem, observação opcional e se a pessoa faltou).
- **Programa de fidelidade:** a regra que você define (a cada quantos atendimentos e qual o brinde). Os selos de cada cliente são calculados a partir dos atendimentos.
- **Produtos e materiais, no Premium (no aplicativo, PRO):** nome, custo, preço de venda, estoque e o registro de compras, vendas e ajustes, além dos materiais usados em cada atendimento.
- **Comissões (Premium):** o nome dos profissionais que trabalham com você, a porcentagem de cada um, a comissão de cada atendimento e os pagamentos feitos (ver o item 3.3).
- **Planilhas (Premium):** o arquivo é gerado no seu aparelho, com os registros que você escolher, e fica onde você o salvar.
- **Recebimentos:** as fontes de recebimento que você cadastra (nome, como "iFood" ou "Empresa X", e a data de início), a fonte escolhida em cada turno, os pagamentos que você registra como recebidos de cada fonte (valor, data e observação opcional) e se cada atendimento já foi recebido ou ainda está a receber. Servem para mostrar o que você produziu, o que já recebeu e o que falta receber.
- **Para quê:** mostrar seus resumos, relatórios, gráficos, recordes, lembretes, indicadores e cálculos, que é a finalidade do aplicativo. Os indicadores de rentabilidade do Premium são calculados **no seu aparelho**, com esses mesmos dados.
- **Base legal:** execução do contrato.

Esses dados são **informados por você**. O MOVIX não os busca em bancos, cartões ou outras fontes.

### 3.3. Dados dos seus clientes e dos profissionais que trabalham com você

- **Clientes (módulo Clientes):** nome do cliente e, se você quiser, telefone e uma observação curta, além do histórico de atendimentos e dos horários marcados para ele. Na agenda, você também pode escrever só o nome de quem vem, sem cadastro.
- **Orçamentos (tela Ferramentas):** nome de quem pediu, itens, valores e o que você escrever sobre o trabalho, como endereço, veículo e placa ou aparelho. Ficam só no aparelho e nos backups: ainda não são sincronizados, nem com a opção "Sincronizar clientes e serviços" ligada.
- **Profissionais (Comissões, no Premium):** nome do profissional, porcentagem de comissão, atendimentos em que ele recebeu comissão e pagamentos feitos a ele.
- **Quem decide:** são dados de **outras pessoas**, que **você** escolhe registrar para organizar o seu trabalho. Você é responsável por ter um motivo legítimo para guardá-los, informar essas pessoas quando a lei exigir e registrar só o necessário. Não use a observação para dados sensíveis (como saúde, religião ou orientação sexual) nem para dados de crianças.
- **Onde ficam:** no seu aparelho, nas cópias de segurança automáticas do aparelho e nos arquivos de backup que você exportar.
- **No servidor, só se você quiser:** em Conta, a opção "Sincronizar clientes e serviços" guarda esses dados também no servidor, para aparecerem nos seus outros aparelhos. Ela vem **desligada**, e o aplicativo mostra o que será enviado antes de ligar. Nesse caso, você decide sobre os dados dessas pessoas e o MOVIX só os guarda para você (item 4.2). Você pode desligar quando quiser: o envio para, e o que já foi enviado continua na sua conta até você excluir os registros ou a conta.
- **O que o MOVIX não faz:** não usa esses dados para outra finalidade, não os vende e não entra em contato com essas pessoas. O pagamento de uma comissão entra no Financeiro **sem o nome do profissional**.
- **Mensagens no WhatsApp:** os botões "Lembrar no WhatsApp", "Cobrar", "Recibo", "Chamar" e o envio de orçamento só abrem o WhatsApp, no número do cliente quando houver, com a mensagem pronta. O envio é feito por você e segue as regras desse serviço.
- **Como apagar:** exclua o cliente na tela Clientes (os atendimentos, os ganhos e os horários marcados continuam, sem o nome dele). Um nome escrito direto na agenda sai quando você exclui o horário, e o de um orçamento, quando você exclui o orçamento. Um profissional sem comissão pendente pode ser excluído do cadastro; os atendimentos e pagamentos já registrados mantêm o nome dele até você editá-los ou excluí-los. Para apagar tudo do aparelho, apague os dados do aplicativo. Se a sincronização desses dados estiver ligada, excluir um registro também apaga o conteúdo dele no servidor; só o código do registro fica, para que os seus outros aparelhos também o excluam. As cópias de segurança do servidor podem mantê-lo por até 30 dias (item 4.2).

### 3.4. Localização durante o turno

- **Quando:** só quando você inicia um turno na tela Jornada e permite o acesso à localização.
- **Para quê:** estimar a distância percorrida no turno.
- **Como:** no aplicativo Android, um serviço do aparelho registra a localização enquanto o turno está em andamento, mesmo com o app em segundo plano ou a tela apagada. Nesse período, o Android mostra uma **notificação permanente** ("Movix: turno em andamento"). No navegador, é usada a localização do próprio navegador, só com a página aberta.
- **O que é guardado:** os pontos de localização são processados **no seu aparelho** apenas para somar a distância. O aparelho guarda o total parcial e o último ponto enquanto o turno está aberto. No aplicativo Android, os pontos captados ficam também num registro temporário no próprio aparelho, até o MOVIX abrir, somar a distância e apagar os que já leu. Ao registrar o turno, fica salvo só o **total de km**. Os pontos não são enviados ao servidor do MOVIX.
- **Se você negar:** o turno funciona normalmente e você informa os km à mão.
- **Base legal:** consentimento, dado pela permissão de localização do aparelho ou do navegador. Você pode retirá-lo a qualquer momento nas configurações do aparelho ou do navegador.

### 3.5. Endereços e cálculo de frete

- **Dados:** os endereços ou locais que você digita na calculadora de frete e as coordenadas desses locais.
- **Para quê:** sugerir endereços e calcular a distância pela estrada.
- **Como:** esses dados passam pelo servidor do MOVIX, que os envia ao serviço OpenRouteService, mantido pela HeiGIT (ver item 5). O servidor do MOVIX não guarda os endereços nem as coordenadas e não informa ao OpenRouteService quem fez a busca. Só são enviados quando você usa a busca pelo mapa; com a distância manual, nada é enviado. As configurações da calculadora (valor por km e opções) ficam só no seu aparelho.
- **Base legal:** execução do contrato (você pede o cálculo).

Se você usar o botão de enviar o orçamento pelo WhatsApp, o MOVIX apenas abre o WhatsApp com o texto do orçamento. O envio é feito por você, no WhatsApp, e segue as regras desse serviço.

### 3.6. Plano e assinatura

- **Contratação:** só é possível quando o aplicativo mostrar o botão de assinatura na tela Planos. Os dados de compra e de pagamento descritos abaixo só são tratados se você contratar uma assinatura.
- **Plano da conta:** o servidor do MOVIX registra o seu plano (Free, Premium, teste ou Vitalício), as datas de validade, o uso do teste de 7 dias e, quando for o caso, o resgate de código de fundador.
- **Assinatura pela Google Play (aplicativo Android):** o pagamento é feito na Google Play. O MOVIX recebe da Google Play o comprovante da compra (token de compra) e o confere na Google, para liberar o Premium. Para ligar a compra à sua conta sem expor seus dados, o app envia à Google Play um **código que representa a conta** (um resumo criptográfico, não o seu e-mail).
- **Assinatura pelo site:** o pagamento é processado pelo **Asaas** (ver item 5), por Pix, boleto ou cartão, na página segura do Asaas. Para emitir a cobrança, o Asaas pede seu **nome completo e CPF**. Você os informa na tela Planos, e o servidor do MOVIX os repassa ao Asaas, junto com o e-mail da conta, por conexão criptografada. O MOVIX **não guarda** o CPF nem o nome informados para o pagamento. O servidor do MOVIX registra só o necessário para conciliar o pagamento: identificadores, valor, datas e forma de pagamento. Dados de cartão nunca passam pelo MOVIX.
- **Para quê:** liberar e manter o plano contratado, cumprir obrigações legais e fiscais e tratar contestações.
- **Base legal:** execução do contrato e cumprimento de obrigação legal.

### 3.7. Publicidade (só no plano Free)

Ver o item 6.

### 3.8. Dados técnicos

- O aplicativo guarda no aparelho informações de funcionamento: a sessão de acesso, o estado da sincronização, uma cópia do seu plano para uso sem internet e preferências da tela.
- Na primeira vez em que os registros do aparelho são enviados para a conta, o servidor guarda um registro técnico dessa transferência (data, situação e contagem de registros), para evitar envios duplicados.
- Os provedores de servidor e de pagamento podem gerar registros técnicos de acesso no funcionamento normal dos seus serviços.
- O MOVIX **não usa** ferramentas de análise de uso (analytics) nem rastreamento próprio.

## 4. Onde os dados ficam

### 4.1. No seu aparelho

Todos os seus registros ficam guardados no armazenamento do aplicativo (ou do navegador) no seu aparelho. Isso permite usar o MOVIX sem internet.

Se mais de uma conta for usada no mesmo aparelho, os registros de cada uma ficam **separados** e só vão para a nuvem da própria conta. Essa separação organiza os dados, mas não é uma senha: ao sair de uma conta, os registros dela continuam no aparelho, e quem tiver acesso a ele e escolher "Usar sem conta" vê os da última conta usada.

O MOVIX também mantém **cópias de segurança automáticas no próprio aparelho**, para recuperar seus dados em caso de falha. Essas cópias ficam só no aparelho e seguem uma retenção definida no aplicativo: até 14 cópias diárias, 8 semanais e 6 mensais, além de cópias feitas antes de operações de risco (como restaurar um backup).

Você também pode **exportar** um arquivo de backup na tela Backup. Esse arquivo fica onde você o salvar, sob a sua responsabilidade.

Os dados do aparelho continuam nele até você apagá-los, limpar os dados do aplicativo ou do navegador ou desinstalar o app.

### 4.2. No servidor (só com conta)

Com uma conta, o servidor guarda os dados da conta e o perfil da conta (item 3.1). A sincronização liga sozinha quando você entra na conta pela primeira vez em um aparelho, e você pode pausá-la em Conta. Quem já usava a conta sem sincronizar recebe uma pergunta antes. Com a sincronização ativa, o servidor guarda também os registros do item 3.2 (veículos, abastecimentos, manutenções, turnos, movimentações, contas que se repetem, objetivos, metas, remuneração e o veículo ativo), no banco de dados do MOVIX no **Supabase**. Cada conta só tem acesso aos próprios dados, por regras de acesso no banco de dados.

**Se você ligar "Sincronizar clientes e serviços"** (item 3.3), o servidor guarda também: o catálogo de serviços, a agenda, os atendimentos, os clientes, os programas de fidelidade, os produtos e materiais, os profissionais e as comissões, as fontes de recebimento, a fonte de cada turno e os pagamentos recebidos. Sem essa escolha, eles não são enviados.

O perfil profissional (profissão e módulos) é guardado no servidor junto com as suas configurações.

**Cópias de segurança do servidor:** uma vez por dia, o MOVIX faz uma cópia do banco de dados, para recuperar os registros em caso de falha. Ela contém os dados do servidor descritos acima, o e-mail da conta e os registros de assinatura e pagamento, e **não contém senhas**. As cópias ficam em área privada, com acesso só do responsável pelo MOVIX, no serviço indicado no item 5, e são apagadas depois de **30 dias**.

Não são enviados ao servidor: os pontos de localização, as configurações da calculadora de frete, o turno ainda em andamento, as cópias de segurança automáticas do aparelho e as estimativas de combustível. Os valores que os atendimentos, os produtos e as comissões lançam no Financeiro são movimentações comuns e sincronizam como as demais, com o nome do serviço ou do produto na descrição.

## 5. Serviços de terceiros que participam

| Serviço | Para quê | Dados envolvidos |
|---|---|---|
| Supabase | Autenticação, banco de dados e funções do servidor | Dados da conta e registros sincronizados |
| Anthropic (Claude) | Execução e guarda das cópias de segurança do servidor | Dados das cópias descritas no item 4.2 |
| Resend | Envio dos e-mails de confirmação de cadastro e de recuperação de senha | E-mail da conta, conteúdo da mensagem e registros de envio, guardados nos Estados Unidos |
| Google (login) | Entrar na conta com o Google, se você escolher | Nome, e-mail, endereço da foto de perfil e identificador da conta Google |
| Cloudflare | Teste contra robôs no login e no cadastro e, se for ativada, a entrega e a proteção do site | Endereço IP e dados técnicos do aparelho, do navegador e da conexão |
| OpenRouteService (HeiGIT) | Busca de endereços e distância por estrada | Endereços digitados e coordenadas |
| Google Play (Google) | Distribuição do app e pagamento da assinatura no Android | Dados da compra, conforme a política da Google |
| Asaas | Pagamento da assinatura pelo site | Nome, CPF, e-mail e dados do pagamento |
| Google AdMob e Google AdSense | Anúncios no plano Free, se forem ativados | Ver item 6 |

Cada um desses serviços trata os dados também conforme as próprias políticas de privacidade. Alguns deles podem processar dados fora do Brasil. Quando isso ocorrer, a transferência segue as hipóteses previstas na LGPD.

## 6. Publicidade e consentimento

**Nesta versão, só o site mostra anúncios, e todos são banners do próprio MOVIX. O aplicativo Android não mostra anúncios.** As regras abaixo valem para todos os anúncios, inclusive os que ainda não foram ativados.

- Anúncios aparecem **somente** para contas no **plano Free**, com login feito e plano confirmado pelo servidor.
- Aparecem **somente** nas telas **Ajuda e suporte** e **Sobre o Movix**, com no máximo **um banner discreto** por tela.
- **Nunca** há anúncios no Início, no login, na tela Planos, na Garagem (incluindo Combustível e Manutenção), na Jornada, nas Movimentações, no Frete, em Serviços, em Clientes nem em outras ferramentas financeiras ou operacionais.
- **Nunca** há anúncios para o Premium mensal, o Premium anual, o Premium Vitalício e durante o teste Premium de 7 dias. Também não há anúncios para quem usa o app sem conta.
- Não há anúncios em tela cheia, em vídeo, por notificação ou cobrindo conteúdo e navegação.

**No aplicativo Android**, os anúncios são fornecidos pelo **Google AdMob**. Antes de qualquer anúncio, o MOVIX consulta a ferramenta de consentimento do Google (UMP). Onde a lei exigir, o Google mostra um formulário para você escolher. Sem consentimento válido, nenhum anúncio é pedido. Quando o Google exige, o botão "Privacidade dos anúncios", na tela Conta, permite mudar a escolha a qualquer momento. O AdMob pode usar o identificador de publicidade do aparelho e dados técnicos do dispositivo para exibir e medir anúncios. Você pode redefinir ou desativar o identificador de publicidade nas configurações do Android.

**No site, banners do próprio MOVIX ou de parceiros.** São uma imagem, um texto e um link guardados no próprio site. Eles não usam cookies, não identificam você e não contam visualizações nem toques. O MOVIX não envia nenhum dado seu ao parceiro. Se você tocar no link de um parceiro, abre o site dele, que segue a política de privacidade dele.

**No site, anúncios do Google.** Se forem ativados, são fornecidos pelo **Google AdSense**. O AdSense pode usar cookies e identificadores para exibir e medir anúncios.

O MOVIX **não envia** ao Google seus registros financeiros, veículos, jornadas, serviços, clientes ou localização para fins de publicidade.

## 7. Compartilhamento

O MOVIX compartilha dados somente:

- com os serviços listados no item 5, na medida necessária para cada função;
- quando houver obrigação legal ou ordem de autoridade competente;
- para proteger direitos do MOVIX ou de terceiros em processos judiciais, administrativos ou arbitrais.

O MOVIX não vende, aluga nem cede seus dados pessoais para fins comerciais de terceiros.

## 8. Por quanto tempo os dados são guardados

- **No aparelho:** até você apagar os dados, limpar o armazenamento do app ou do navegador ou desinstalar o aplicativo. As cópias de segurança automáticas seguem a retenção do item 4.1.
- **No servidor:** enquanto a conta existir. Depois do pedido de exclusão, a conta e os dados dela são apagados do servidor **em até 30 dias**:
  - pedido pela página de exclusão ou pelo aplicativo (quando a exclusão automática estiver disponível): a conta é bloqueada na hora e os dados são apagados 30 dias depois. Nesse prazo, você pode desistir: entre de novo na conta e toque em "Cancelar a exclusão";
  - pedido por e-mail: os dados são apagados em até 30 dias depois da confirmação do pedido, e você recebe a confirmação da conclusão por e-mail.
- **Nas cópias de segurança do servidor:** cada cópia é apagada depois de **30 dias**. Por isso, os dados de uma conta excluída ainda podem existir nessas cópias por até 30 dias depois de apagados do servidor. Nesse período, eles não são usados para mais nada. Se uma cópia precisar ser restaurada, as contas já excluídas são apagadas de novo.
- **E-mails enviados pelo Resend:** as mensagens e os registros de envio ficam guardados no Resend por **30 dias**.
- **Registros de assinatura e pagamento:** podem ser mantidos **sem vínculo com a sua conta do MOVIX** (o identificador da conta é apagado deles) pelo tempo necessário para cumprir obrigações legais e fiscais e tratar contestações. Esses registros continuam com os identificadores da cobrança na Google Play ou no Asaas, que guardam os dados das compras conforme as próprias políticas.
- **Nos serviços de terceiros:** conforme as políticas de cada um.

## 9. Segurança

O MOVIX adota medidas para proteger seus dados, entre elas: comunicação com o servidor por conexão criptografada (HTTPS), acesso de cada conta restrito aos próprios dados no banco e nenhuma chave de acesso privilegiado dentro do aplicativo. Nenhum sistema é totalmente imune a falhas. Se ocorrer um incidente de segurança que possa trazer risco ou dano relevante, os titulares afetados e a Autoridade Nacional de Proteção de Dados (ANPD) serão comunicados, conforme a LGPD.

Você também ajuda a proteger seus dados: use uma senha forte, não a compartilhe e proteja o acesso ao seu aparelho.

## 10. Seus direitos (LGPD)

Você pode pedir, a qualquer momento:

- confirmação de que seus dados são tratados e acesso a eles;
- correção de dados incompletos, inexatos ou desatualizados;
- anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a LGPD;
- portabilidade dos dados;
- eliminação dos dados tratados com base no consentimento;
- informação sobre com quem seus dados são compartilhados;
- informação sobre a possibilidade de não dar consentimento e as consequências disso;
- revogação do consentimento;
- revisão de decisões tomadas unicamente com base em tratamento automatizado.

Você também pode apresentar reclamação à ANPD.

## 11. Como exercer seus direitos

- **Pelo próprio aplicativo:** você vê e corrige seus registros nas telas do MOVIX, exporta uma cópia dos seus dados na tela Backup e apaga registros individuais nas listas de cada tela.
- **Revogar a localização ou os anúncios personalizados:** nas configurações do aparelho ou do navegador e, para anúncios no Android, pelo botão "Privacidade dos anúncios", quando disponível.
- **Excluir a conta:** veja a [página de exclusão de conta](excluir-conta.html), que explica o que é apagado, o que é mantido e como a sua identidade é confirmada. O pedido pode ser feito por e-mail para [movix.privacidade@gmail.com](mailto:movix.privacidade@gmail.com), a partir do e-mail da conta, ou pela tela Conta › Excluir conta e pela própria página, quando a exclusão automática estiver disponível (o aplicativo e a página avisam quando não estiver). Os dados guardados no seu aparelho não são apagados pela exclusão da conta: para removê-los, limpe os dados do aplicativo ou desinstale-o.
- **Outros pedidos:** escreva para [movix.privacidade@gmail.com](mailto:movix.privacidade@gmail.com). Para proteger seus dados, pode ser pedida a confirmação de que você é o titular da conta.

## 12. Crianças e adolescentes

O MOVIX é uma ferramenta para trabalhadores autônomos e profissionais independentes, destinada a pessoas com 18 anos ou mais. Se você souber que dados de uma criança foram cadastrados sem autorização do responsável legal, escreva para [movix.privacidade@gmail.com](mailto:movix.privacidade@gmail.com).

## 13. Mudanças nesta Política

Esta Política pode ser atualizada quando o MOVIX mudar ou quando a lei exigir. A data da última atualização fica no início do documento. Mudanças relevantes serão informadas no aplicativo ou por e-mail, antes de entrarem em vigor, quando possível.

## 14. Contato

E-mail: [movix.privacidade@gmail.com](mailto:movix.privacidade@gmail.com)
