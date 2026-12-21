# ObraFlow

**Sistema de Gestão Comercial e Inteligência Empresarial para lojas de materiais de construção.**

Um ERP completo, feito para quem não é de tecnologia: telas simples, linguagem do balcão e nenhuma terminologia técnica. Roda hoje sobre Google Apps Script + Google Sheets + Google Drive, com dados de demonstração da loja fictícia **Casa Forte Materiais de Construção** (São Miguel/RN).

![Dashboard do ObraFlow](docs/images/dashboard.png)

## O que o sistema faz

- **PDV (ponto de venda)** — venda em segundos, com catálogo com fotos, baixa de estoque e expedição registradas; cliente não identificado ("Consumidor Final") só à vista.
- **Vendas, Compras e Pedidos** — ciclo completo, com itens, status e auditoria de cada passo.
- **Estoque** — saldos calculados das movimentações (nada é "editado na mão"); produto sem saldo **não vende**, salvo encomenda aprovada pelo Proprietário.
- **Contas a Receber e a Pagar** — encargos recalculados dinamicamente (multa de 2% + 0,033% ao dia, com tetos), recebimentos e pagamentos parciais.
- **Caixa** — entradas, saídas e fluxo, amarrados às vendas e contas.
- **Central de Alertas** — motor de regras que vigia estoque negativo, contas vencidas, produtos parados e mais (428 alertas gerados na base de demonstração).
- **Documentos e PDF** — arquivo real por documento e biblioteca de modelos com geração de PDF.
- **Dashboard por período** — hoje, 7/30/90 dias, mês atual/anterior ou período personalizado, com gráficos.
- **Produtos com fotos** — os 200 produtos do catálogo têm foto, exibida no PDV, na lista e no detalhe.
- **Auditoria total** — tudo o que acontece vira um evento imutável (7.195 eventos na base de demonstração): quem fez, o quê, quando.

## Regras de negócio em destaque

- Dois perfis apenas: **Proprietário** (acesso total e aprovações) e **Vendedor** (operação do dia a dia).
- Venda, recebimento e saída de estoque são coisas **separadas** — o sistema nunca confunde as três.
- Operações sensíveis (estorno, venda acima do limite de crédito, encomenda sem saldo) exigem a **alçada do Proprietário** e ficam registradas.
- Nenhum número é inventado para "fechar conta": saldos e totais são sempre derivados das movimentações reais.

## Arquitetura

Três peças, uma responsabilidade cada:

| Peça | Hoje | Papel |
|---|---|---|
| Dados | Google Sheets (planilha mestra, 48 tabelas) | Guarda tudo; o modelo é relacional, com chaves e contadores próprios |
| Regras | Google Apps Script (47 arquivos de serviço + API) | O servidor: valida, calcula, audita e responde num envelope único `{ok, dados}` / `{ok:false, erro}` |
| Tela | HTML/CSS/JS servido pelo Apps Script (3 arquivos) | 17 módulos, pensados para quem "não sabe quase de tecnologia" |

Detalhes em [docs/ARQUITETURA.md](docs/ARQUITETURA.md). Instalação e implantação passo a passo em [docs/SETUP.md](docs/SETUP.md). Números e estado do fechamento em [docs/RELATORIO_FINAL_V21.md](docs/RELATORIO_FINAL_V21.md); a rodada de testes integrais (17 módulos conferidos tela a tela contra a planilha) em [docs/TESTES_INTEGRAIS_FASE9.md](docs/TESTES_INTEGRAIS_FASE9.md).

## Telas

**PDV com catálogo e fotos**

![PDV](docs/images/pdv.png)

**Produtos**

![Produtos](docs/images/produtos.png)

## Como foi construído

O projeto foi desenvolvido em **fases auditadas**, cada uma com plano, instalação no ambiente real, provas ao vivo e relatório — primeiro até a v1.0.0 (18 fases) e depois no programa v2.1 (10 fases), que integrou uma interface nova e completou PDV, fotos, alertas, documentos/PDF e o dashboard por período. Versão atual: **2.7.13**.

## Próximos passos

- Migração de plataforma (planejada, sem custo): PostgreSQL (Supabase) + API + aplicativo web (PWA), reaproveitando o modelo de dados e as regras — o desenho já está feito.
- "Virada de base": congelar a planilha como histórico e abrir uma nova com saldos de abertura quando ela se aproximar do limite.

## Testes

```bash
npm test
```

Suíte em Node (sem conta Google): sintaxe de todos os arquivos de `src/`, política de acesso do manifesto e testes das funções puras de cálculo e utilidades sobre um ambiente simulado do Apps Script. O GitHub Actions roda a suíte a cada push e pull request.

## Estrutura deste repositório
- `src/` — o código completo em produção (51 arquivos).
- `test/` — a suíte de testes e o ambiente simulado (`mockRuntime.js`).
- `docs/` — arquitetura, guia de instalação (`SETUP.md`), relatório final e a rodada de testes integrais.
- `docs/images/` — capturas das telas.
- `sample-data/` — amostra dos dados de demonstração (loja fictícia).


## Licença

MIT — ver [LICENSE](LICENSE).

---

**Desenvolvido por José Hassán Herrera García.**
