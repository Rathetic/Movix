# Funções do PRO: produtos, comissões, relatórios e planilha

Código em `negocio.js` (cópia igual em `www/`). Só acrescenta: nenhuma função anterior mudou de regra. Vendas do PRO continuam desligadas.

## Quem vê

Conta PRO confirmada (`planos.js`: `produtos`, `comissoes`, `relatorios`, `planilha`). Sem PRO, os blocos não aparecem. Quem deixou de ser PRO e já tem
produtos ou comissões continua vendo, editando e excluindo o que gravou, sem cadastrar nada novo.

## Regras escolhidas (as mais simples; todas podem mudar)

| Assunto | Regra |
|---|---|
| Venda de produto | Lança ganho "Venda de produto" no Financeiro |
| Compra de produto | Atualiza o custo do produto. Lançar no Financeiro ("Outros") é opcional |
| Custo e lucro | O custo do produto vendido e do material usado sai do lucro no dia da venda ou do uso, com o valor guardado no registro. A compra lançada continua no Financeiro como saída de dinheiro, fora das despesas e do lucro (decisão de 24/12/2026) |
| Taxa do cartão | Vale no Free e no PRO. A porcentagem fica guardada no atendimento e sai do lucro no dia dele, só depois de recebido, na categoria "Taxa do cartão". O ganho e a comissão continuam sobre o valor cobrado |
| Perda de estoque | "Perdi ou venceu" baixa o estoque e tira o custo do lucro no dia da perda, na categoria "Perda de estoque". Não lança saída de dinheiro. É gravada como ajuste com `perda: true` |
| Registro sem custo salvo | Não desconta nada e nenhum valor é inventado. O cartão de produtos avisa quantos são; editar a venda permite informar o custo |
| Estoque | É calculado (entradas, vendas, ajustes e materiais usados), nunca digitado por cima. Pode ficar negativo, com aviso |
| Material usado no atendimento | Baixa o estoque e guarda o custo do dia. Não gera cobrança nem lançamento no Financeiro |
| Comissão | Porcentagem sobre o valor cobrado. A porcentagem fica fixada no atendimento; mudar o cadastro não altera o passado |
| Comissão e lucro | A comissão sai do lucro no dia do atendimento, paga ou não, em todas as telas, no relatório e na planilha (decisão de 24/12/2026) |
| Pagamento de comissão | Aparece no Financeiro como saída de dinheiro ("Outros", sem o nome da pessoa, porque pode ser sincronizado), mas não desconta do lucro de novo |
| Pago além do gerado | Só a diferença conta como despesa, na data do pagamento, até novas comissões a cobrirem |
| Profissional com comissão pendente | Não pode ser excluído; pode ser desativado |
| Exclusão | Excluir a venda, a compra ou o pagamento exclui o lançamento ligado, e vice-versa |
| Relatórios | Comparam com o período anterior de mesmo tamanho. Não mostram "lucro por serviço", que não está decidido |
| Planilha | CSV com ponto e vírgula, vírgula decimal e UTF-8. Texto que parece fórmula recebe um apóstrofo. Desde 25/12/2026 o padrão é um arquivo do Excel (.xlsx) formatado, com nome no topo, cor, totais e colunas à escolha; o CSV continua como opção. As escolhas ficam só no aparelho (`movix:planilha`) |

O lucro com comissão e custo é sempre calculado (`movimentosDoLucro`), nunca gravado: dados antigos se corrigem sozinhos. Na planilha de movimentações, Receita menos
Trabalho dá o lucro das telas; o pagamento da comissão sai como "Já descontado", e a compra como "Compra de estoque".

Limites:
- Outro aparelho da mesma conta não recebe atendimentos nem estoque: lá, a comissão só conta quando o pagamento é lançado, e o custo, quando a compra é lançada.
- "Corrigir a contagem" não mexe no lucro. Baixas feitas por ali antes de existir "Perdi ou venceu" continuam assim: nada do passado muda sozinho.
- Uma compra digitada à mão no Financeiro continua sendo despesa comum.

As quatro listas novas ficam no aparelho, no backup e nas cópias automáticas. Só são sincronizadas se a pessoa ligar "Sincronizar clientes e serviços" em Conta (sync.js 7.1; no servidor, tabela registros_negocio, migration 021).

## Correção junto

Num formulário do celular, tocar num botão perto do fim da tela fazia a barra de baixo voltar no meio do toque e o cobrir: o toque se perdia. A barra agora
só volta depois do toque (`nav.js`).

## Antes de vender

- Planos, Ajuda, Termos e Política já citam estas funções (24/12/2026). `testes/planos-documentos.teste.js` cobra que continuem iguais ao código.

## Testes

`node --test testes/negocio.teste.js` e `node testes/negocio_chromium.js [pasta para as telas]`.
