# Registro de operações (IndexedDB)

Desde esta versão, a verdade dos dados do aparelho é o banco IndexedDB `movix-registro` (`registro.js`). O `localStorage` continua com as mesmas
chaves e o mesmo formato, mas como **espelho**: leitura rápida, aviso entre abas e compatibilidade com a versão anterior.

## Gravação

1. O app calcula o que a operação muda, sem mostrar nada ainda.
2. Anota a operação na caixa de saída (`movix:pendente:<aba>`), que também garante que há espaço no espelho.
3. Uma única transação `readwrite` (durabilidade `strict`) lê o contador `seq`, soma 1, aplica todas as listas e confirma.
4. Só depois do evento `complete` a mudança aparece na tela e no espelho, e a mensagem de "salvo" é mostrada.
5. As outras abas são avisadas e leem do banco o que veio depois do último número que conheciam.

Mudanças feitas pelo próprio app ou pela sincronização vão primeiro ao espelho e logo em seguida ao banco. Se o banco recusar, continuam na fila
(nova tentativa a cada 5 s). A sincronização só envia dados e só anota "sincronizado" depois da confirmação do banco.

## Conflitos

- Duas edições sem uma ver a outra: vale a de maior `seq`, ou seja, a última transação confirmada. Relógio e velocidade não entram na conta.
- Exclusão só apaga o que ela viu. Edição que ela não viu fica.
- Edição daqui ainda não enviada vence o valor que veio da nuvem.
- Repetir uma operação não muda nada.

## Banco

| Loja | Conteúdo |
|---|---|
| `meta` | `controle` (`seq`, `formato`, `minimo`, `epoca`) e `copia-inicial` |
| `registros` | um por registro de cada lista, inclusive as exclusões |
| `operacoes` | as últimas 200 operações confirmadas |
| `preferencias` | metas, remuneração, perfil, fidelidade, veículo ativo, turno em andamento e estado da sincronização |

`epoca` aumenta a cada restauração de backup. Espelho de época menor (o navegador caiu e o `localStorage` voltou no tempo) é ignorado.

Cada gravação de configuração no espelho leva uma marca (`movix:marca:<chave>`: resumo do texto e vez). A vez vai junto para o banco. Na abertura,
vez maior no espelho = a aba fechou antes de confirmar a última gravação, e ela é aproveitada; vez igual ou menor = o espelho voltou no tempo.

## Migração

Na primeira abertura: (1) cópia integral das chaves do app, relida e conferida por SHA-256; (2) uma transação cria o registro inteiro;
(3) conferência registro por registro. Nada do `localStorage` é apagado. Interrompida em qualquer ponto, a próxima abertura recomeça.
Se falhar, o app não abre e nada é alterado.

## Versões antigas

A versão antiga só respeita a trava `movix-dados`. Enquanto houver uma janela nova, o worker `guarda.js` segura essa trava em modo exclusivo:

- antiga aberta antes: a nova espera, sem ler nem gravar, e pede para fechá-la;
- antiga aberta durante: ela não inicia;
- antiga aberta depois de fechar todas as novas: funciona; o que for criado ou editado nela entra na próxima abertura da nova;
- **registro excluído na versão antiga volta** ao abrir a nova (na dúvida, não se apaga). Detalhes em "Exclusões que podem voltar";
- se a antiga sincronizou, a nova pausa a sincronização e pede para ativá-la de novo, com a conferência completa;
- sem `SharedWorker`, uma antiga que já esperava na fila pode abrir quando a janela guardiã fecha. Ela perde a trava em seguida, não
  sincroniza, e o que gravar só alcança o espelho; a nova mostra um aviso para fechá-la.

Para uma versão futura incompatível: aumentar `FORMATO` e `MINIMO` em `registro.js`. Toda janela com formato menor para de gravar (a conferência é
feita dentro de cada transação) e pede para atualizar. Os nomes `movix-dados`, `movix-guarda` e `movix-presenca` não podem mudar.

## Recuperação

- Espelho apagado, estragado ou atrasado: refeito na abertura a partir do banco.
- Banco apagado pelo navegador com o espelho intacto: nova migração a partir do espelho.
- Os dois perdidos: cópias do `backup-local.js` (se o banco delas sobreviver), arquivo exportado ou nuvem.
- Conteúdo de antes da migração, no console do navegador: `(await MovixRegistro.copiaInicial()).chaves`.

## Volta à versão anterior

O espelho está no formato que a versão anterior lê. Basta publicar a versão anterior: nenhuma conversão é necessária. **Antes**, fechar todas as
janelas. O banco `movix-registro` fica no aparelho sem uso; ao voltar para esta versão, vale a seção "Versões antigas". Mudanças que ainda não
couberam no espelho por falta de espaço não aparecem na versão anterior: exporte um backup antes de voltar.

## Exclusões que podem voltar

Só acontece com exclusão feita **dentro da versão antiga**, em um aparelho que já abriu a nova. A antiga apenas tira o registro da lista, sem deixar
marca, e isso não se distingue de uma lista incompleta.

| Situação | Resultado |
|---|---|
| Excluído na antiga, sem sincronizar | Volta ao abrir a nova |
| Excluído na antiga **e já sincronizado por ela** | Volta na tela; ao reativar a sincronização, volta também **na nuvem** e, por ela, nos outros aparelhos |
| Excluído na nova e depois aberto na antiga | Continua excluído |
| Excluído na nova numa aba e editado em outra que não viu a exclusão | A edição é preservada (regra definida para o app) |

O que fazer: excluir de novo na versão nova. Para evitar, não voltar à versão antiga depois de abrir a nova.

## Limitações

- Sem IndexedDB ou Web Locks o app não abre (antes já exigia Web Locks).
- Uma operação interrompida antes da confirmação pode aparecer inteira ao reabrir (caixa de saída). Nunca pela metade.
- O navegador ou o usuário podem apagar todos os dados do site; `strict` reduz, mas não elimina, a perda por defeito físico ou falta de energia.
- Continuam só no `localStorage`, fora do registro, por não serem registros do usuário: sessão de login, cache do plano, "usar sem conta",
  ajustes do Frete (preço por km e última origem) e os relatórios e cópias preventivas da sincronização.

## Testes

- `npm test`: regras, falhas e milhares de ordens de execução com IndexedDB simulado.
- `NODE_PATH=$(npm root -g) node testes/registro_chromium.js`: Chromium real, com o processo do navegador morto em vários pontos.
