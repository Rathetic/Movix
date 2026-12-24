# Funções do PRO: produtos, comissões, relatórios e planilha

Código em `negocio.js` (cópia igual em `www/`). Só acrescenta: nenhuma função anterior mudou de regra. Vendas do PRO continuam desligadas.

## Quem vê

Conta PRO confirmada (`planos.js`: `produtos`, `comissoes`, `relatorios`, `planilha`). Sem PRO, os blocos não aparecem. Quem deixou de ser PRO e já tem
produtos ou comissões continua vendo, editando e excluindo o que gravou, sem cadastrar nada novo.

## Regras escolhidas (as mais simples; todas podem mudar)

| Assunto | Regra |
|---|---|
| Venda de produto | Lança ganho "Venda de produto" no Financeiro |
| Compra de produto | Atualiza o custo do produto. Lançar a despesa ("Outros") é opcional |
| Estoque | É calculado (entradas, vendas, ajustes e materiais usados), nunca digitado por cima. Pode ficar negativo, com aviso |
| Material usado no atendimento | Baixa o estoque e guarda o custo do dia. Não gera cobrança nem despesa |
| Comissão | Porcentagem sobre o valor cobrado. A porcentagem fica fixada no atendimento; mudar o cadastro não altera o passado |
| Pagamento de comissão | Lança despesa "Outros" com o texto "Pagamento de comissão", sem o nome da pessoa, porque o Financeiro pode ser sincronizado |
| Profissional com comissão pendente | Não pode ser excluído; pode ser desativado |
| Exclusão | Excluir a venda, a compra ou o pagamento exclui o lançamento ligado, e vice-versa |
| Relatórios | Comparam com o período anterior de mesmo tamanho. Não mostram "lucro por serviço", que não está decidido |
| Planilha | CSV com ponto e vírgula, vírgula decimal e UTF-8. Texto que parece fórmula recebe um apóstrofo |

As quatro listas novas ficam no aparelho, no backup e nas cópias automáticas. Não são sincronizadas: isso exige tabelas novas no servidor.

## Correção junto

Num formulário do celular, tocar num botão perto do fim da tela fazia a barra de baixo voltar no meio do toque e o cobrir: o toque se perdia. A barra agora
só volta depois do toque (`nav.js`).

## Antes de vender

- A tela Planos e os Termos ainda não citam estas funções como disponíveis ("Em breve"). Os textos dependem da revisão jurídica.
- A Política precisa citar os nomes de profissionais guardados no aparelho.
- Falta testar em celular real, inclusive salvar a planilha pelo aplicativo Android.

## Testes

`node --test testes/negocio.teste.js` e `node testes/negocio_chromium.js [pasta para as telas]`.
