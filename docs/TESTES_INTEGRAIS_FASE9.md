# Relatório — Fase 9 v2.1: testes integrais (v2.7.0)

**Data:** 2026-12-20 · **Versão testada:** 2.7.0 (sem mudança de código nesta fase) · **Plano:** `PLANO_FASE9_TESTES.md`

## Resultado geral

**Nenhum defeito real encontrado.** Os 17 módulos abriram sem erro nos dois perfis; todos os números conferidos bateram com a planilha; os fluxos de escrita (venda no PDV, resolver alerta, salvar parâmetros) funcionaram e ficaram registrados na auditoria.

## Rodada A — Carlos (leitura, 17 módulos)

- Dashboard geral: vendas **R$ 1.188.088,73 · 1.142 ativas**; CR **R$ 123.101,63 · 555 vencidas**; Compras **R$ 1.984.515,00 · 150** — todos iguais aos valores calculados da planilha.
- Produtos: **200**; detalhe do PROD-000001 com a **foto visível** e saldo 34 un. Estoque: 3.496 movimentações, 79 negativos, PROD-000001 = 34 un (consistente).
- Vendas: **1.206** (na hora do teste), total R$ 1.188.088,73. Clientes: **181**, com o CLI-000181 "CONSUMIDOR FINAL (NÃO IDENTIFICADO)" ativo e sem limite. Fornecedores: 15.
- Caixa: **1.940 movimentos · entradas R$ 916.306,11 · saídas R$ 1.717.265,78 · fluxo −R$ 800.959,67** — igual ao cálculo da planilha, centavo a centavo.
- Pedidos 180 · Entregas 515 · Despesas 195 (R$ 164.534,45) · Relatórios com vendas R$ 1.188.088,73 · Documentos com o RASC-000001 "PDF gerado" e o link Abrir PDF · Alertas **372 ativos** (245 crítica, 7 alta, 1 atenção, 119 informativa) · Auditoria 6.963 eventos · Usuários: 3 ativos (Carlos, Mariana, Juliana).

## Divergências apontadas e classificadas com evidência (nenhuma é defeito)

1. **Saldos de contas diferentes entre telas** (CR: 123.101,63 no Dashboard × 125.951,09 com encargos; CP análogo): diferença **definicional documentada desde a v1** — o Dashboard usa os encargos gravados na base; Contas/Relatórios recalculam os encargos até hoje (multa 2% + 0,033%/dia). O próprio Dashboard exibe o aviso dessa diferença.
2. **Compras 1.984.515,00 × 2.316.337,61**: o primeiro é só **ativas**; o segundo é o total **geral**. Recalculado da planilha: geral 2.316.337,61 = ativas 1.984.515,00 + canceladas 331.822,61. ✓
3. **Alerta "tinta com saldo −25" × produto com saldo 34**: o alerta é do **PROD-000002** (outro produto com o mesmo nome-base, outra apresentação), saldo −25 real. O PROD-000001 (34 un) está consistente em Produtos, Estoque e no próprio alerta de "sem movimento" dele. O título do alerta não traz a apresentação do produto — observação cosmética registrada.

## Rodada B — Mariana (restrições, página limpa)

- Menu com **9 módulos**; cartão Compras **"Restrito"**; Resumo financeiro com compras/despesas/fluxo em **"—"**; Dashboard por período funcionando (30 dias: R$ 3.155,71 · 6 vendas).
- **A observação da Fase 8 está classificada**: numa página recarregada do zero já como Mariana, **nada vaza** — o valor de Compras que "piscava" era **resíduo da sessão anterior na mesma aba** (troca de usuário sem recarregar), não uma falha do servidor. Cosmético.
- Os botões Usuários/Configurações **aparecem** no menu dela, mas o clique é bloqueado. A mensagem exibida ("Entre com seu usuário para acessar…") é inadequada — ela está logada; o correto seria "só o Proprietário acessa". Cosmético de texto, pré-existente da tela v2.1.

## Rodada C — escrita

- **PDV como Mariana**: tentativa com produto de saldo negativo (PROD-000060, −33) foi **recusada pelo servidor** — nada gravado, carrinho preservado (a regra da encomenda funcionando; o motivo em linguagem simples não apareceu em destaque na área do PDV nesta vez, só o aviso genérico no topo — cosmético). Venda válida concluída: **PV-2026-0007** — Consumidor Final, Dinheiro, 1× PROD-000001 R$ 45,40, **Paga + Expedida**, saldo 34 → 33. Planilha confirma: Vendas = **1.207**.
- **Alertas como Carlos**: resolver o primeiro alerta funcionou — ALRT-000002 ficou **Resolvida por USR-0001** (auditoria AUDS-000455 ALERTA_MARCADO); ativos 372 → **371**. Salvar parâmetros funcionou no servidor (2 eventos ALERTAS_CONFIGURACAO_ATUALIZADA + reavaliações AUDS-000456–459; `ultima_avaliacao` atualizada) — a confirmação visual é um aviso temporário de poucos segundos, fácil de perder; o registro prova a gravação.
- Auditoria ao fim: **6.977 eventos**.

## Cosméticos registrados (sem correção nesta fase)

1. Resíduo de valores na troca de usuário sem recarregar a página (some com F5).
2. Mensagem de bloqueio dos menus do Proprietário com texto inadequado para quem já está logado.
3. Catálogo do PDV nem sempre carrega sozinho — precisa de "Recarregar catálogo" (~30 s). Pré-existente.
4. Tela de Estoque ainda mostra "Série detalhada pendente de endpoint (Muse)" num gráfico secundário — resto de texto da tela v2.1.
5. Títulos de alerta de produto sem a apresentação (nomes-base repetidos podem confundir).

## Estado final

Sistema íntegro na **2.7.0**. Resta no programa v2.1 apenas a **Fase 10** (pacote final). A fase futura "virada de base" segue registrada, sem data.
