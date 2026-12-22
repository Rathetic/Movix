# Integração da branch do site (PR 2): proposta, ainda não aplicada

Branch `web/atualizacao-site-2026-12-05`, commit `e69c10b` (MOVIX 1.1.0). Análise de 22/12/2026 contra a versão local 1.2.0.

## Conclusão

A branch não tem nada que falte na versão local. A `main` (1.2.0) já trouxe o app dela, com textos e limites mais novos, e os documentos legais já vieram para cá.
A junção dá conflito em 18 arquivos (9 na raiz e os mesmos em `www/`). Mantendo a versão local inteira nos 18, o resultado é idêntico à versão local.
Isso foi simulado num clone descartável, e os testes de planos, documentos, versão 1.2.0 e pacote Android passaram nele.

## Conflitos e resolução proposta

| Arquivo | Blocos | O que a branch tem | Resolução |
|---|---|---|---|
| `index.html` | 32 | "Serviços, clientes e fidelidade, sem limite", versão 1.1.0, "Premium" nas telas, nome e cidade do responsável fixos | Manter local |
| `script.js` | 64 | Código anterior aos limites e às correções de dados | Manter local |
| `planos.js` | 7 | Sem `LIMITES_FREE` | Manter local |
| `sync.js` | 10 | Sincronização anterior às correções do PR 3 | Manter local |
| `config.js` | 2 | Configuração antiga dos links e do responsável | Manter local |
| `style.css` | 5 | Estilos antigos | Manter local |
| `termos.html` | 4 | Termos 2.0, "sem limite de quantidade" | Manter local (2.1) |
| `privacidade.html` | 6 | Política 2.0 | Manter local (2.1) |
| `excluir-conta.html` | 2 | Página 2.0 | Manter local (2.1) |

**Não resolva bloco a bloco.** Fora dos blocos, o Git junta sozinho linhas antigas da branch. Use o arquivo local inteiro.

## Caminhos

1. **Recomendado:** levar a versão local para a `main` por um PR próprio e fechar o PR 2 sem juntar. Nada se perde, e os textos antigos não voltam.
2. **Se quiser registrar a junção no histórico:** juntar a branch na versão local, manter o arquivo local inteiro nos 18 conflitos, conferir que não há diferença
   para o commit local e rodar todas as suítes.

Não publique a branch como está: ela promete recursos sem limite e usa os Termos 2.0. Commit, push, junção e fechamento de PR dependem de autorização.
