/**
 * ObraFlow — Relatorios.gs (F16)
 *
 * Relatórios e indicadores (MOD-16, rota 'relatorios'): camada de
 * leitura consolidada sobre os módulos donos. Nenhum indicador é
 * lido de célula derivada: cada bloco é recalculado no backend a
 * partir dos registros primários, reutilizando as funções puras
 * donas de cada regra — vendas CB-04/CB-06/CB-18 (mesma semântica
 * de gerações da F10), margem CB-12 sobre o CMP vigente da F09
 * (Compras.cmpValorProduto, CB-10), compras CB-01/CB-02 via
 * validação da F09, contas CB-15/CB-16/CB-17 com ENCARGOS
 * DINÂMICOS até a data de referência (TAR04-P02: multa 2% + juros
 * 0,033%/dia, tetos 90d pagar / 120d receber) e aging CB-22, caixa
 * CB-21 e valorização de estoque CB-11. A F16 não duplica nenhuma
 * dessas regras: chama os CBs.
 *
 * Decisões delegadas F16 (regra de 2026-12-17, razões no
 * RELATORIO_F16):
 * - SOMENTE LEITURA: nenhuma função cria, edita ou apaga registros
 *   e não há rota de escrita na API F16. Consultar não registra
 *   evento de auditoria (mesma razão da F15: não contaminar as
 *   contagens R-AUD).
 * - Permissões por bloco (matriz TAR-05/PEN-02, MOD-16
 *   Relatórios): Proprietário tudo, Vendedor só visualizar,
 *   Operacional nada. A porta da fase é "visualizar" em
 *   Relatórios; os blocos de MARGEM e de ESTOQUE/valorização
 *   (custo) são restritos ao Proprietário (PEN-01, como
 *   custo/margem na F06 e CMP/valorização na F09): para os demais
 *   perfis os blocos voltam null com margem_visivel=false e
 *   nenhum valor de custo/margem vaza — nem nos indicadores
 *   CB-25, que para o Vendedor são calculados sem custo
 *   (custo_mercadorias omitido → margem 0 sinalizada como não
 *   visível, nunca um número inventado).
 * - Receita da margem = receita líquida de produtos (Σ
 *   valor_total_item CB-04, sem o frete da venda); custo ao CMP
 *   vigente (não ao CMP da data de cada venda histórica, que não
 *   foi gravado item a item) — composição declarada no resultado.
 * - Contas: o bloco expõe saldo_base_aberto (Σ saldos base das
 *   contas abertas), saldo_base_liquido (Σ base − baixas de todas
 *   as contas — a composição do saldo gravado da F12) E o saldo
 *   com encargos dinâmicos na referência. No corte 31/12/2025 o
 *   líquido a receber fecha com o TAR-06 (R$ 117.015,54) e o
 *   líquido a pagar fecha com o gravado TAR-04B somando os
 *   encargos gravados (que vivem no valor_atualizado); o aging
 *   CB-22 é conferido like-for-like contra o da F12 no mesmo
 *   corte. Nada é forçado onde a composição difere.
 * - Período (data_inicio/data_fim) filtra vendas, compras, caixa e
 *   despesas por data do registro; contas e estoque são POSIÇÃO na
 *   data de referência (data_referencia, padrão hoje), não fluxo
 *   do período — declarado em cada bloco.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Relatorios = (function () {
  var MODULO_ID = 'MOD-16';
  var MODULO = 'Relatórios';

  // ---------- extensão de domínios ----------

  /**
   * A F16 não estende nenhum domínio (relatório não cria valores
   * novos). Mantém o ponto de entrada do padrão das fases apenas
   * encadeando a F15, para que uma entrada pela F16 registre as
   * extensões aditivas anteriores na sessão. Sem escrita de dados.
   */
  function registrarExtensaoF16() {
    OBRAFLOW.ConsultaAuditoria.registrarExtensaoF15();
    return { extensao: 'F16', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _ehProprietario(sessao) {
    return sessao.perfil_acesso === 'Proprietário';
  }

  function _dataIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    if (valor instanceof Date) return valor.toISOString();
    try { return OBRAFLOW.Util.dataHora(valor, 'data').toISOString(); } catch (e) { return String(valor); }
  }

  function _tempo(valor) {
    if (valor instanceof Date) return valor.getTime();
    if (valor === null || valor === undefined || valor === '') return NaN;
    var t = new Date(valor).getTime();
    return isFinite(t) ? t : NaN;
  }

  function _periodo(opcoes) {
    opcoes = opcoes || {};
    var inicio = opcoes.data_inicio ? OBRAFLOW.Util.normalizarData(opcoes.data_inicio, 'data_inicio') : null;
    var fim = null;
    if (opcoes.data_fim) {
      fim = OBRAFLOW.Util.normalizarData(opcoes.data_fim, 'data_fim');
      fim.setHours(23, 59, 59, 999);
    }
    if (inicio && fim && fim.getTime() < inicio.getTime()) {
      throw _erroValidacao('A data final do período não pode ser anterior à inicial.', { campo: 'data_fim' });
    }
    return { inicio: inicio, fim: fim };
  }

  function _noPeriodo(valor, periodo) {
    if (!periodo.inicio && !periodo.fim) return true;
    var t = _tempo(valor);
    if (!isFinite(t)) return false;
    if (periodo.inicio && t < periodo.inicio.getTime()) return false;
    if (periodo.fim && t > periodo.fim.getTime()) return false;
    return true;
  }

  function _referencia(opcoes) {
    opcoes = opcoes || {};
    return opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
  }

  function _ehErp(registro) {
    return !!(registro && registro.criado_em);
  }

  /**
   * Contexto de UMA chamada pública: a validação da F09
   * (Compras.validarCompras, que recalcula o CMP dos 200 produtos
   * sobre o Kardex inteiro), o mapa de CMP e os blocos calculados
   * são compartilhados entre os blocos da mesma chamada — sem
   * isso, cada resumo repetia a validação F09 e o CMP produto a
   * produto várias vezes (a 1ª corrida local da F16 estourou o
   * tempo do harness por esse custo acumulado). O contexto nasce
   * e morre em cada chamada pública (nunca é cache entre
   * chamadas: relatórios são somente leitura, mas outras fases
   * escrevem na mesma base).
   */
  function _novoContexto() {
    return { validacaoCompras: null, cmpPorProduto: null, blocos: {} };
  }

  function _validacaoCompras(ctx) {
    if (!ctx.validacaoCompras) ctx.validacaoCompras = OBRAFLOW.Compras.validarCompras();
    return ctx.validacaoCompras;
  }

  function _chavePeriodo(periodo) {
    return (periodo.inicio ? periodo.inicio.getTime() : 'INI') + '|' + (periodo.fim ? periodo.fim.getTime() : 'FIM');
  }

  function _blocoCache(ctx, chave, construir) {
    if (!ctx.blocos[chave]) ctx.blocos[chave] = construir();
    return ctx.blocos[chave];
  }

  /**
   * Mapa produto → CMP vigente PRECISO (o cmp_final_preciso da
   * F09), construído UMA vez por chamada: com sessão do
   * Proprietário, pela valorização em bloco da F09 usando o
   * cmp_preciso que ela expõe; sem sessão, por
   * Compras.cmpValorProduto produto a produto. Correção da
   * corrida F16: usar o CMP exibido (6 casas) na
   * valorização/margem somava R$ 0,01 a mais que o total da F09
   * (2.273.169,56 × 2.273.169,55) — o arredondamento de exibição
   * não é fonte de cálculo; com o CMP preciso as duas vias
   * fecham ao centavo com a validação dona.
   */
  function _mapaCmp(ctx, sessao) {
    if (ctx.cmpPorProduto) return ctx.cmpPorProduto;
    var mapa = {};
    if (sessao && _ehProprietario(sessao)) {
      // Via rápida em bloco (mapas únicos da F09), usando o
      // cmp_preciso que a valorização expõe desde a F16 — nunca o
      // cmp de exibição (6 casas).
      OBRAFLOW.Compras.valorizacaoEstoque(sessao).itens.forEach(function (i) {
        var preciso = (i.cmp_preciso !== undefined && i.cmp_preciso !== null) ? i.cmp_preciso : i.cmp;
        mapa[String(i.produto_id)] = { cmp: preciso, saldo: i.saldo };
      });
    } else {
      OBRAFLOW.Db.lerTabela('Produtos').forEach(function (produto) {
        var valor = OBRAFLOW.Compras.cmpValorProduto(produto.produto_id);
        if (valor && isFinite(valor.cmp)) {
          mapa[String(produto.produto_id)] = { cmp: valor.cmp, saldo: valor.saldo };
        }
      });
    }
    ctx.cmpPorProduto = mapa;
    return mapa;
  }

  // ---------- vendas (CB-04/CB-06/CB-18, semântica da F10) ----------

  function _mapasVendas() {
    var itensPorVenda = {};
    OBRAFLOW.Db.lerTabela('Itens_Venda').forEach(function (i) {
      var id = String(i.venda_id);
      itensPorVenda[id] = itensPorVenda[id] || [];
      itensPorVenda[id].push(i);
    });
    var contasPorVenda = {};
    OBRAFLOW.Db.lerTabela('Contas_a_Receber').forEach(function (c) {
      var id = String(c.venda_id);
      contasPorVenda[id] = contasPorVenda[id] || [];
      contasPorVenda[id].push(c);
    });
    var recebimentosPorConta = {};
    OBRAFLOW.Db.lerTabela('Recebimentos').forEach(function (r) {
      var id = String(r.conta_receber_id);
      recebimentosPorConta[id] = recebimentosPorConta[id] || [];
      recebimentosPorConta[id].push(r);
    });
    return { itensPorVenda: itensPorVenda, contasPorVenda: contasPorVenda, recebimentosPorConta: recebimentosPorConta };
  }

  // Totais de uma venda com a mesma semântica de gerações da F10
  // (histórica TAR-06: valor_produtos = Σ líquido dos itens e o
  // desconto é o do cabeçalho; ERP: bruto dos itens e desconto =
  // Σ desconto_item), sempre recalculados dos itens (CB-04).
  function _totaisVenda(venda, itens) {
    var valorProdutos = 0;
    var descontoItens = 0;
    var receitaProdutos = 0;
    (itens || []).forEach(function (i) {
      var quantidade = Number(i.quantidade) || 0;
      if (!(quantidade > 0)) return;
      var calculado = OBRAFLOW.Calculos.calcularTotalItemVenda({
        quantidade: quantidade,
        preco_unitario: Number(i.preco_unitario) || 0,
        desconto_item: Number(i.desconto_item) || 0,
        fator_conversao_venda_estoque: Number(i.fator_conversao) || 1
      });
      descontoItens += calculado.desconto_item;
      receitaProdutos += calculado.valor_total_item;
      valorProdutos += _ehErp(venda) ? calculado.valor_bruto_item : calculado.valor_total_item;
    });
    valorProdutos = OBRAFLOW.Util.round2(valorProdutos);
    descontoItens = OBRAFLOW.Util.round2(descontoItens);
    var desconto = _ehErp(venda) ? descontoItens : OBRAFLOW.Util.round2(Number(venda.desconto) || 0);
    var frete = OBRAFLOW.Util.round2(Number(venda.frete) || 0);
    return {
      valor_produtos: valorProdutos,
      desconto: desconto,
      frete: frete,
      valor_total: OBRAFLOW.Util.round2(valorProdutos - desconto + frete),
      receita_produtos: OBRAFLOW.Util.round2(receitaProdutos)
    };
  }

  function _consolidadoVenda(venda, totais, contas, recebimentosPorConta) {
    var recebimentos = [];
    (contas || []).forEach(function (conta) {
      (recebimentosPorConta[String(conta.conta_receber_id)] || []).forEach(function (r) { recebimentos.push(r); });
    });
    return OBRAFLOW.Calculos.calcularRecebidoConsolidado({
      valor_total: totais.valor_total,
      contas: (contas || []).map(function (c) {
        return { valor_original: Number(c.valor_original) || 0, status_conta: c.status_conta };
      }),
      recebimentos: recebimentos.map(function (r) {
        return { valor_recebido: Number(r.valor_recebido) || 0, status_recebimento: r.status_recebimento };
      }),
      cancelada: String(venda.status_venda) === 'Cancelada'
    });
  }

  function _blocoVendas(periodo, ctx) {
    if (ctx) {
      return _blocoCache(ctx, 'vendas:' + _chavePeriodo(periodo), function () { return _calcularBlocoVendas(periodo); });
    }
    return _calcularBlocoVendas(periodo);
  }

  function _calcularBlocoVendas(periodo) {
    var mapas = _mapasVendas();
    var quantidade = 0;
    var canceladas = 0;
    var valorProdutos = 0;
    var desconto = 0;
    var frete = 0;
    var valorTotal = 0;
    var recebido = 0;
    var receitaProdutos = 0;
    var porStatus = {};
    var porMes = {};
    OBRAFLOW.Db.lerTabela('Vendas').forEach(function (venda) {
      if (!_noPeriodo(venda.data_venda, periodo)) return;
      var itens = mapas.itensPorVenda[String(venda.venda_id)] || [];
      var totais = _totaisVenda(venda, itens);
      var consolidado = _consolidadoVenda(venda, totais, mapas.contasPorVenda[String(venda.venda_id)] || [], mapas.recebimentosPorConta);
      var status = String(venda.status_venda) === 'Cancelada' ? 'Cancelada'
        : (consolidado.saldo_bruto <= 0 ? 'Paga' : (consolidado.recebido_consolidado > 0 ? 'Parcialmente paga' : 'Pendente'));
      porStatus[status] = (porStatus[status] || 0) + 1;
      if (status === 'Cancelada') { canceladas++; return; }
      quantidade++;
      valorProdutos += totais.valor_produtos;
      desconto += totais.desconto;
      frete += totais.frete;
      valorTotal += totais.valor_total;
      recebido += consolidado.recebido_consolidado;
      receitaProdutos += totais.receita_produtos;
      var mes = _dataIso(venda.data_venda).substring(0, 7);
      if (mes) {
        porMes[mes] = porMes[mes] || { mes: mes, quantidade: 0, valor_total: 0, recebido: 0, receita_produtos: 0 };
        porMes[mes].quantidade++;
        porMes[mes].valor_total = OBRAFLOW.Util.round2(porMes[mes].valor_total + totais.valor_total);
        porMes[mes].recebido = OBRAFLOW.Util.round2(porMes[mes].recebido + consolidado.recebido_consolidado);
        porMes[mes].receita_produtos = OBRAFLOW.Util.round2(porMes[mes].receita_produtos + totais.receita_produtos);
      }
    });
    valorTotal = OBRAFLOW.Util.round2(valorTotal);
    recebido = OBRAFLOW.Util.round2(recebido);
    return {
      quantidade: quantidade,
      canceladas: canceladas,
      por_status: porStatus,
      valor_produtos: OBRAFLOW.Util.round2(valorProdutos),
      desconto: OBRAFLOW.Util.round2(desconto),
      frete: OBRAFLOW.Util.round2(frete),
      valor_total: valorTotal,
      recebido_consolidado: recebido,
      saldo_a_receber: OBRAFLOW.Util.round2(valorTotal - recebido),
      receita_produtos: OBRAFLOW.Util.round2(receitaProdutos),
      por_mes: Object.keys(porMes).sort().map(function (m) { return porMes[m]; }),
      fonte: 'Vendas + Itens_Venda + Contas_a_Receber + Recebimentos recalculados (CB-04/CB-06/CB-18)'
    };
  }

  // ---------- margem (CB-12 sobre o CMP da F09) ----------

  function _itensMargem(periodo, ctx, sessao) {
    var mapas = _mapasVendas();
    var mapaCmp = _mapaCmp(ctx, sessao);
    function cmpDe(produtoId) {
      var id = String(produtoId);
      return (id in mapaCmp) ? mapaCmp[id].cmp : null;
    }
    var itens = [];
    var semCmp = 0;
    OBRAFLOW.Db.lerTabela('Vendas').forEach(function (venda) {
      if (String(venda.status_venda) === 'Cancelada') return;
      if (!_noPeriodo(venda.data_venda, periodo)) return;
      (mapas.itensPorVenda[String(venda.venda_id)] || []).forEach(function (i) {
        var quantidade = Number(i.quantidade) || 0;
        if (!(quantidade > 0)) return;
        var calculado = OBRAFLOW.Calculos.calcularTotalItemVenda({
          quantidade: quantidade,
          preco_unitario: Number(i.preco_unitario) || 0,
          desconto_item: Number(i.desconto_item) || 0,
          fator_conversao_venda_estoque: Number(i.fator_conversao) || 1
        });
        var cmp = cmpDe(i.produto_id);
        if (cmp === null) { semCmp++; return; }
        itens.push({
          item_venda_id: i.item_venda_id,
          venda_id: i.venda_id,
          produto_id: i.produto_id,
          receita: calculado.valor_total_item,
          custo: OBRAFLOW.Util.round2(calculado.quantidade_estoque * cmp)
        });
      });
    });
    return { itens: itens, itens_sem_cmp: semCmp };
  }

  function _blocoMargem(periodo, ctx, sessao) {
    if (ctx) {
      return _blocoCache(ctx, 'margem:' + _chavePeriodo(periodo), function () { return _calcularBlocoMargem(periodo, ctx, sessao); });
    }
    return _calcularBlocoMargem(periodo, _novoContexto(), sessao);
  }

  function _calcularBlocoMargem(periodo, ctx, sessao) {
    var base = _itensMargem(periodo, ctx, sessao);
    var margem = OBRAFLOW.Calculos.calcularMargemBruta({ itens: base.itens });
    var porProduto = {};
    margem.itens.forEach(function (item) {
      var id = String(item.produto_id);
      porProduto[id] = porProduto[id] || { produto_id: item.produto_id, itens: 0, receita: 0, custo: 0 };
      porProduto[id].itens++;
      porProduto[id].receita = OBRAFLOW.Util.round2(porProduto[id].receita + item.receita);
      porProduto[id].custo = OBRAFLOW.Util.round2(porProduto[id].custo + item.custo);
    });
    var produtos = Object.keys(porProduto).map(function (id) {
      var p = porProduto[id];
      p.margem = OBRAFLOW.Util.round2(p.receita - p.custo);
      p.margem_pct = p.receita > 0 ? OBRAFLOW.Util.roundCasas(p.margem / p.receita * 100, 2) : 0;
      return p;
    }).sort(function (a, b) { return b.margem - a.margem; });
    return {
      receita_produtos: margem.receita_produtos,
      custo_mercadorias: margem.custo_mercadorias,
      margem_bruta: margem.margem_bruta,
      margem_pct: margem.margem_pct,
      quantidade_itens: margem.quantidade_itens,
      itens_sem_cmp: base.itens_sem_cmp,
      por_produto: produtos,
      base_custo: margem.base_custo,
      aviso: margem.aviso
    };
  }

  // ---------- compras (totais da validação F09 + período) ----------

  function _blocoCompras(periodo, ctx) {
    if (ctx) {
      return _blocoCache(ctx, 'compras:' + _chavePeriodo(periodo), function () { return _calcularBlocoCompras(periodo, ctx); });
    }
    return _calcularBlocoCompras(periodo, _novoContexto());
  }

  function _calcularBlocoCompras(periodo, ctx) {
    var quantidade = 0;
    var valorProdutos = 0;
    var desconto = 0;
    var frete = 0;
    var valorTotal = 0;
    OBRAFLOW.Db.lerTabela('Compras').forEach(function (compra) {
      if (!_noPeriodo(compra.data_pedido, periodo)) return;
      quantidade++;
      valorProdutos += Number(compra.valor_produtos) || 0;
      desconto += Number(compra.desconto) || 0;
      frete += Number(compra.frete) || 0;
    });
    // valor_total recalculado dos componentes (nunca da célula
    // derivada), como no Dashboard/F09.
    valorTotal = OBRAFLOW.Util.round2(OBRAFLOW.Util.round2(valorProdutos) - OBRAFLOW.Util.round2(desconto) + OBRAFLOW.Util.round2(frete));
    var validacao = _validacaoCompras(ctx);
    return {
      quantidade: quantidade,
      valor_produtos: OBRAFLOW.Util.round2(valorProdutos),
      desconto: OBRAFLOW.Util.round2(desconto),
      frete: OBRAFLOW.Util.round2(frete),
      valor_total: valorTotal,
      validacao_f09: {
        valido: validacao.valido,
        compras: validacao.contagens.compras,
        itens_compra: validacao.contagens.itens_compra,
        contas_a_pagar: validacao.contagens.contas_a_pagar,
        pagamentos: validacao.contagens.pagamentos,
        valor_total_compras: validacao.contagens.valor_total_compras,
        total_pago: validacao.contagens.total_pago,
        saldo_aberto_gravado: validacao.contagens.saldo_aberto_gravado
      },
      fonte: 'Compras recalculadas dos componentes; posição de contas/pagamentos da validação F09 (CB-01/02/13)'
    };
  }

  // ---------- contas (CB-15/17 dinâmicos + aging CB-22) ----------

  function _pagamentosPorConta() {
    var mapa = {};
    OBRAFLOW.Db.lerTabela('Pagamentos').forEach(function (p) {
      var id = String(p.conta_pagar_id);
      mapa[id] = mapa[id] || [];
      mapa[id].push(p);
    });
    return mapa;
  }

  function _recebimentosPorConta() {
    var mapa = {};
    OBRAFLOW.Db.lerTabela('Recebimentos').forEach(function (r) {
      var id = String(r.conta_receber_id);
      mapa[id] = mapa[id] || [];
      mapa[id].push(r);
    });
    return mapa;
  }

  function _blocoContasTipo(tipo, referencia) {
    var ehPagar = tipo === 'PAGAR';
    var contas = OBRAFLOW.Db.lerTabela(ehPagar ? 'Contas_a_Pagar' : 'Contas_a_Receber');
    var porConta = ehPagar ? _pagamentosPorConta() : _recebimentosPorConta();
    var abertas = [];
    var quantidade = 0;
    var quitadas = 0;
    var saldoBaseAberto = 0;
    var saldoBaseLiquido = 0;
    var encargosGravadosTotal = 0;
    var saldoDinamicoAberto = 0;
    var encargosAbertos = 0;
    contas.forEach(function (conta) {
      if (!ehPagar && String(conta.status_conta) === 'Cancelada') return;
      quantidade++;
      encargosGravadosTotal += (Number(conta.juros) || 0) + (Number(conta.multa) || 0);
      var id = ehPagar ? conta.conta_pagar_id : conta.conta_receber_id;
      var baixas = porConta[String(id)] || [];
      var saldo = ehPagar
        ? OBRAFLOW.Calculos.calcularSaldoConta({
            valor_original: Number(conta.valor_original) || 0,
            desconto: Number(conta.desconto) || 0,
            pagamentos: baixas.filter(function (p) { return String(p.status_pagamento) !== 'Estornado'; })
              .map(function (p) { return { valor_pago: Number(p.valor_pago) || 0, data_pagamento: p.data_pagamento }; }),
            data_vencimento: conta.data_vencimento, data_referencia: referencia,
            tipo_conta: 'PAGAR', juros_gravado: Number(conta.juros) || 0, multa_gravado: Number(conta.multa) || 0
          })
        : OBRAFLOW.Calculos.calcularSaldoConta({
            valor_original: Number(conta.valor_original) || 0,
            desconto: Number(conta.desconto) || 0,
            pagamentos: baixas.filter(function (r) { return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0; })
              .map(function (r) { return { valor_pago: Number(r.valor_recebido) || 0, data_pagamento: r.data_recebimento }; }),
            data_vencimento: conta.data_vencimento, data_referencia: referencia,
            tipo_conta: 'RECEBER', juros_gravado: Number(conta.juros) || 0, multa_gravado: Number(conta.multa) || 0
          });
      saldoBaseLiquido += saldo.saldo_base;
      if (saldo.saldo > 0) {
        abertas.push({ saldo: saldo.saldo, data_vencimento: conta.data_vencimento });
        saldoBaseAberto += saldo.saldo_base > 0 ? saldo.saldo_base : 0;
        saldoDinamicoAberto += saldo.saldo;
        encargosAbertos += saldo.multa + saldo.juros;
      } else {
        quitadas++;
      }
    });
    var aging = OBRAFLOW.Calculos.calcularInadimplencia({ contas: abertas, data_referencia: referencia });
    return {
      quantidade: quantidade,
      quitadas: quitadas,
      abertas: abertas.length,
      saldo_base_aberto: OBRAFLOW.Util.round2(saldoBaseAberto),
      saldo_base_liquido: OBRAFLOW.Util.round2(saldoBaseLiquido),
      encargos_gravados_total: OBRAFLOW.Util.round2(encargosGravadosTotal),
      saldo_aberto: OBRAFLOW.Util.round2(saldoDinamicoAberto),
      encargos_dinamicos_abertos: OBRAFLOW.Util.round2(encargosAbertos),
      aging: aging
    };
  }

  function _blocoContas(referencia, ctx) {
    if (ctx) {
      return _blocoCache(ctx, 'contas:' + OBRAFLOW.Util.formatarDataIso(referencia), function () { return _calcularBlocoContas(referencia); });
    }
    return _calcularBlocoContas(referencia);
  }

  function _calcularBlocoContas(referencia) {
    return {
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      pagar: _blocoContasTipo('PAGAR', referencia),
      receber: _blocoContasTipo('RECEBER', referencia),
      fonte: 'Contas recalculadas com encargos dinâmicos até a referência (CB-15/17, TAR04-P02) e aging CB-22; saldo_base é o saldo sem encargos'
    };
  }

  // ---------- caixa (CB-21) e despesas ----------

  function _blocoCaixa(periodo, ctx) {
    if (ctx) {
      return _blocoCache(ctx, 'caixa:' + _chavePeriodo(periodo), function () { return _calcularBlocoCaixa(periodo); });
    }
    return _calcularBlocoCaixa(periodo);
  }

  function _calcularBlocoCaixa(periodo) {
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
    var inicio = periodo.inicio;
    var fim = periodo.fim;
    if (!inicio || !fim) {
      var menor = null;
      var maior = null;
      movimentos.forEach(function (m) {
        var t = _tempo(m.data_movimentacao);
        if (!isFinite(t)) return;
        if (menor === null || t < menor) menor = t;
        if (maior === null || t > maior) maior = t;
      });
      if (!inicio) inicio = menor === null ? new Date() : new Date(menor);
      if (!fim) fim = maior === null ? new Date() : new Date(maior);
    }
    var fluxo = OBRAFLOW.Calculos.calcularFluxoCaixa({
      movimentos: movimentos, data_inicio: inicio, data_fim: fim
    });
    return {
      data_inicio: fluxo.data_inicio,
      data_fim: fluxo.data_fim,
      entradas: fluxo.entradas,
      saidas: fluxo.saidas,
      fluxo_liquido: fluxo.fluxo_liquido,
      quantidade_movimentos: fluxo.quantidade_movimentos,
      movimentos_excluidos_status: fluxo.movimentos_excluidos_status,
      por_origem: fluxo.por_origem,
      aviso: fluxo.aviso
    };
  }

  function _blocoDespesas(periodo, ctx) {
    if (ctx) {
      return _blocoCache(ctx, 'despesas:' + _chavePeriodo(periodo), function () { return _calcularBlocoDespesas(periodo); });
    }
    return _calcularBlocoDespesas(periodo);
  }

  function _calcularBlocoDespesas(periodo) {
    var total = 0;
    var somaTotal = 0;
    var original = 0;
    var pagas = 0;
    var valorPagas = 0;
    var porStatus = {};
    var porCategoria = {};
    OBRAFLOW.Db.lerTabela('Despesas').forEach(function (d) {
      if (!_noPeriodo(d.data_emissao || d.data_vencimento, periodo)) return;
      var valorTotal = OBRAFLOW.Util.round2((Number(d.valor_original) || 0) - (Number(d.desconto) || 0) +
        (Number(d.juros) || 0) + (Number(d.multa) || 0));
      total++;
      somaTotal += valorTotal;
      original += Number(d.valor_original) || 0;
      var st = String(d.status_despesa);
      porStatus[st] = (porStatus[st] || 0) + 1;
      var cat = String(d.categoria_despesa);
      porCategoria[cat] = porCategoria[cat] || { quantidade: 0, valor_total: 0 };
      porCategoria[cat].quantidade++;
      porCategoria[cat].valor_total = OBRAFLOW.Util.round2(porCategoria[cat].valor_total + valorTotal);
      if (st === 'Paga') { pagas++; valorPagas += valorTotal; }
    });
    return {
      quantidade: total,
      valor_original: OBRAFLOW.Util.round2(original),
      valor_total: OBRAFLOW.Util.round2(somaTotal),
      pagas: pagas,
      valor_pagas: OBRAFLOW.Util.round2(valorPagas),
      por_status: porStatus,
      por_categoria: porCategoria,
      fonte: 'Despesas recalculadas dos componentes (original − desconto + juros + multa), como na F13'
    };
  }

  // ---------- estoque (CB-11 sobre o CMP da F09) ----------

  function _blocoEstoque(ctx, sessao) {
    if (ctx) {
      return _blocoCache(ctx, 'estoque', function () { return _calcularBlocoEstoque(ctx, sessao); });
    }
    return _calcularBlocoEstoque(_novoContexto(), sessao);
  }

  function _calcularBlocoEstoque(ctx, sessao) {
    var mapaCmp = _mapaCmp(ctx, sessao);
    var itens = Object.keys(mapaCmp).map(function (id) {
      return { produto_id: id, saldo: mapaCmp[id].saldo, cmp: mapaCmp[id].cmp };
    }).filter(function (i) { return i.cmp > 0; });
    var valorizacao = OBRAFLOW.Calculos.valorizarEstoque({ itens: itens });
    var validacao = _validacaoCompras(ctx);
    return {
      valor_total: valorizacao.valor_total,
      produtos_negativos: valorizacao.produtos_negativos,
      valor_negativos: valorizacao.valor_negativos,
      origem_custo_inicial: valorizacao.origem_custo_inicial,
      cmp_validacao_f09: {
        valor_inicial: validacao.contagens.cmp_valor_inicial,
        valor_entradas: validacao.contagens.cmp_valor_entradas,
        valor_saidas: validacao.contagens.cmp_valor_saidas,
        valor_final: validacao.contagens.cmp_valor_final,
        resets: validacao.contagens.cmp_resets
      },
      aviso: valorizacao.aviso
    };
  }

  // ---------- composição CB-25 ----------

  function _resumo(opcoes, incluirMargem, ctx, sessao) {
    ctx = ctx || _novoContexto();
    var periodo = _periodo(opcoes);
    var referencia = _referencia(opcoes);
    var vendas = _blocoVendas(periodo, ctx);
    var compras = _blocoCompras(periodo, ctx);
    var contas = _blocoContas(referencia, ctx);
    var caixa = _blocoCaixa(periodo, ctx);
    var despesas = _blocoDespesas(periodo, ctx);
    // Margem (CB-12) e valorização de estoque (CB-11) são dados de
    // custo: só o Proprietário os recebe (PEN-01, como na F09);
    // para os demais perfis os blocos voltam null, sem valores.
    var estoque = incluirMargem ? _blocoEstoque(ctx, sessao) : null;
    var margem = incluirMargem ? _blocoMargem(periodo, ctx, sessao) : null;
    var indicadores = OBRAFLOW.Calculos.calcularIndicadores({
      quantidade_vendas: vendas.quantidade,
      valor_vendas: vendas.valor_total,
      recebido: vendas.recebido_consolidado,
      receita_produtos: margem ? margem.receita_produtos : 0,
      custo_mercadorias: margem ? margem.custo_mercadorias : 0,
      despesas: despesas.valor_total,
      entradas_caixa: caixa.entradas,
      saidas_caixa: caixa.saidas,
      saldo_receber: contas.receber.saldo_base_liquido,
      saldo_pagar: contas.pagar.saldo_base_liquido,
      valor_estoque: estoque ? estoque.valor_total : 0
    });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      periodo: {
        data_inicio: periodo.inicio ? OBRAFLOW.Util.formatarDataIso(periodo.inicio) : null,
        data_fim: periodo.fim ? OBRAFLOW.Util.formatarDataIso(periodo.fim) : null,
        data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
      },
      margem_visivel: incluirMargem,
      vendas: vendas,
      margem: margem,
      compras: compras,
      contas: contas,
      caixa: caixa,
      despesas: despesas,
      estoque: estoque,
      indicadores: indicadores
    };
  }

  // ---------- catálogo / consultas ----------

  function catalogo(sessao) {
    registrarExtensaoF16();
    _exigir(sessao, 'visualizar');
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      visualizar: true,
      margem_visivel: _ehProprietario(sessao),
      blocos: ['vendas', 'margem', 'compras', 'contas', 'caixa', 'despesas', 'estoque', 'indicadores'],
      faixas_aging: ['A_VENCER', 'VENCIDO_1_30', 'VENCIDO_31_60', 'VENCIDO_61_90', 'VENCIDO_ACIMA_90'],
      aviso: 'Relatórios são somente leitura e recalculados no backend a cada consulta (nada é lido de células derivadas nem gravado). Margem e custo (CB-12) só para o Proprietário (PEN-01); contas são posição na data de referência com encargos dinâmicos (TAR04-P02); fluxo de caixa (CB-21) não é saldo de conta.'
    };
  }

  function resumoRelatorios(sessao, opcoes) {
    registrarExtensaoF16();
    _exigir(sessao, 'visualizar');
    return _resumo(opcoes || {}, _ehProprietario(sessao), _novoContexto(), sessao);
  }

  function vendasPorPeriodo(sessao, opcoes) {
    registrarExtensaoF16();
    _exigir(sessao, 'visualizar');
    var periodo = _periodo(opcoes || {});
    var bloco = _blocoVendas(periodo);
    return {
      periodo: {
        data_inicio: periodo.inicio ? OBRAFLOW.Util.formatarDataIso(periodo.inicio) : null,
        data_fim: periodo.fim ? OBRAFLOW.Util.formatarDataIso(periodo.fim) : null
      },
      quantidade: bloco.quantidade,
      valor_total: bloco.valor_total,
      recebido_consolidado: bloco.recebido_consolidado,
      saldo_a_receber: bloco.saldo_a_receber,
      por_mes: bloco.por_mes
    };
  }

  function margemDetalhe(sessao, opcoes) {
    registrarExtensaoF16();
    _exigir(sessao, 'visualizar');
    if (!_ehProprietario(sessao)) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'Margem e custo são restritos ao Proprietário (PEN-01).',
        { perfil: sessao.perfil_acesso, modulo: MODULO });
    }
    var periodo = _periodo(opcoes || {});
    var bloco = _blocoMargem(periodo, _novoContexto(), sessao);
    bloco.periodo = {
      data_inicio: periodo.inicio ? OBRAFLOW.Util.formatarDataIso(periodo.inicio) : null,
      data_fim: periodo.fim ? OBRAFLOW.Util.formatarDataIso(periodo.fim) : null
    };
    return bloco;
  }

  // ---------- validação histórica / integridade ----------

  /**
   * Validação consolidada da F16 (somente leitura): recalcula todos
   * os blocos sem período, com a referência no corte histórico
   * 31/12/2025, e confere cada total contra a fonte já validada
   * nas fases donas (F09/F10/F12/F13) — divergências são relatadas,
   * nunca ajustadas. A margem é conferida por consistência interna
   * do CB-12 (receita = Σ itens das vendas ativas; margem =
   * receita − custo) e sua composição é devolvida nas contagens.
   */
  function validarRelatorios() {
    registrarExtensaoF16();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    function conferir(tipo, registroId, esperado, obtido) {
      if (OBRAFLOW.Util.round2(Number(esperado) || 0) !== OBRAFLOW.Util.round2(Number(obtido) || 0)) {
        divergir(tipo, registroId, OBRAFLOW.Util.round2(Number(esperado) || 0), OBRAFLOW.Util.round2(Number(obtido) || 0));
      }
    }
    var corte = OBRAFLOW.Util.normalizarData('2025-12-31', 'data_referencia');
    var periodoVazio = { inicio: null, fim: null };
    var ctx = _novoContexto();

    var vendasValidacao = OBRAFLOW.Vendas.validarVendas();
    if (!vendasValidacao.valido) divergir('VALIDACAO_F10', 'Vendas', true, vendasValidacao.valido);
    var vendas = _blocoVendas(periodoVazio, ctx);
    conferir('VENDAS_VALOR_TOTAL', 'Vendas', vendasValidacao.contagens.valor_total_vendas, vendas.valor_total);
    conferir('VENDAS_RECEBIDO', 'Vendas', vendasValidacao.contagens.valor_recebido_consolidado, vendas.recebido_consolidado);
    conferir('VENDAS_SALDO', 'Vendas', vendasValidacao.contagens.saldo_a_receber, vendas.saldo_a_receber);
    conferir('VENDAS_VALOR_TOTAL_ESPERADO', 'Vendas', 1184933.02, vendas.valor_total);
    conferir('VENDAS_RECEBIDO_ESPERADO', 'Vendas', 1067917.48, vendas.recebido_consolidado);
    conferir('VENDAS_SALDO_ESPERADO', 'Vendas', 117015.54, vendas.saldo_a_receber);
    if (vendas.quantidade + vendas.canceladas !== vendasValidacao.contagens.vendas) {
      divergir('VENDAS_QUANTIDADE', 'Vendas', vendasValidacao.contagens.vendas, vendas.quantidade + vendas.canceladas);
    }

    var comprasValidacao = _validacaoCompras(ctx);
    if (!comprasValidacao.valido) divergir('VALIDACAO_F09', 'Compras', true, comprasValidacao.valido);
    var compras = _blocoCompras(periodoVazio, ctx);
    conferir('COMPRAS_VALOR_TOTAL', 'Compras', comprasValidacao.contagens.valor_total_compras, compras.valor_total);
    conferir('COMPRAS_ESPERADO', 'Compras', 2316337.61, compras.valor_total);
    conferir('COMPRAS_PAGO_ESPERADO', 'Pagamentos', 1576352.38, comprasValidacao.contagens.total_pago);
    conferir('CMP_FINAL_ESPERADO', 'Estoque', 2273169.55, comprasValidacao.contagens.cmp_valor_final);
    conferir('CMP_INICIAL_ESPERADO', 'Estoque', 1307701.72, comprasValidacao.contagens.cmp_valor_inicial);
    conferir('CMP_ENTRADAS_ESPERADO', 'Estoque', 1962583.28, comprasValidacao.contagens.cmp_valor_entradas);
    if (comprasValidacao.contagens.cmp_resets !== 107) {
      divergir('CMP_RESETS', 'Estoque', 107, comprasValidacao.contagens.cmp_resets);
    }

    var contasValidacao = OBRAFLOW.Contas.validarContas();
    if (!contasValidacao.valido) divergir('VALIDACAO_F12', 'Contas', true, contasValidacao.valido);
    var contas = _blocoContas(corte, ctx);
    // Composições conferidas contra a F12 sem misturar definições:
    // (a) aging CB-22 no corte, calculado pela própria F12 com os
    // mesmos CB-15/CB-17 — comparação like-for-like;
    // (b) saldo_base_liquido (Σ base − baixas de TODAS as contas,
    // composição do saldo gravado da F12): a receber fecha direto
    // com R$ 117.015,54; a pagar fecha somando os encargos
    // GRAVADOS, que na TAR-04B vivem no valor_atualizado.
    // A primeira corrida da F16 comparou a soma das contas abertas
    // com o líquido gravado e gerou divergências espúrias
    // (358.381,87/376.720,42/117.079,05) — corrigido aqui, sem
    // ajustar número algum da fonte.
    conferir('PAGAR_AGING_TOTAL_CORTE', 'Contas_a_Pagar',
      contasValidacao.contagens.aging_pagar_corte_2025_12_31.total_aberto, contas.pagar.aging.total_aberto);
    conferir('PAGAR_AGING_VENCIDO_CORTE', 'Contas_a_Pagar',
      contasValidacao.contagens.aging_pagar_corte_2025_12_31.total_vencido, contas.pagar.aging.total_vencido);
    conferir('RECEBER_AGING_TOTAL_CORTE', 'Contas_a_Receber',
      contasValidacao.contagens.aging_receber_corte_2025_12_31.total_aberto, contas.receber.aging.total_aberto);
    conferir('RECEBER_AGING_VENCIDO_CORTE', 'Contas_a_Receber',
      contasValidacao.contagens.aging_receber_corte_2025_12_31.total_vencido, contas.receber.aging.total_vencido);
    conferir('RECEBER_SALDO_BASE_LIQUIDO', 'Contas_a_Receber', 117015.54, contas.receber.saldo_base_liquido);
    conferir('RECEBER_SALDO_BASE_LIQUIDO_F12', 'Contas_a_Receber',
      contasValidacao.contagens.receber_saldo_aberto_gravado, contas.receber.saldo_base_liquido);
    conferir('PAGAR_SALDO_LIQUIDO_GRAVADO', 'Contas_a_Pagar',
      contasValidacao.contagens.pagar_saldo_aberto_gravado,
      OBRAFLOW.Util.round2(contas.pagar.saldo_base_liquido + contas.pagar.encargos_gravados_total));

    var caixaValidacao = OBRAFLOW.Caixa.validarCaixa();
    if (!caixaValidacao.valido) divergir('VALIDACAO_F13', 'Caixa', true, caixaValidacao.valido);
    var caixa = _blocoCaixa(periodoVazio, ctx);
    conferir('CAIXA_ENTRADAS', 'Movimentacoes_Caixa', caixaValidacao.contagens.caixa_entradas_historico, caixa.entradas);
    conferir('CAIXA_SAIDAS', 'Movimentacoes_Caixa', caixaValidacao.contagens.caixa_saidas_historico, caixa.saidas);
    conferir('CAIXA_ENTRADAS_ESPERADO', 'Movimentacoes_Caixa', 913150.40, caixa.entradas);
    conferir('CAIXA_SAIDAS_ESPERADO', 'Movimentacoes_Caixa', 1717265.78, caixa.saidas);

    var despesas = _blocoDespesas(periodoVazio, ctx);
    conferir('DESPESAS_ORIGINAL', 'Despesas', caixaValidacao.contagens.despesas_valor_original_historico, despesas.valor_original);
    conferir('DESPESAS_ORIGINAL_ESPERADO', 'Despesas', 161825.63, despesas.valor_original);
    if (despesas.quantidade !== caixaValidacao.contagens.despesas_historicas) {
      divergir('DESPESAS_QUANTIDADE', 'Despesas', caixaValidacao.contagens.despesas_historicas, despesas.quantidade);
    }

    var estoque = _blocoEstoque(ctx, null);
    conferir('ESTOQUE_VALOR_FINAL', 'Estoque', comprasValidacao.contagens.cmp_valor_final, estoque.valor_total);
    conferir('ESTOQUE_ESPERADO', 'Estoque', 2273169.55, estoque.valor_total);

    var margem = _blocoMargem(periodoVazio, ctx, null);
    conferir('MARGEM_RECEITA_X_VENDAS', 'Relatorios', vendas.receita_produtos, margem.receita_produtos);
    conferir('MARGEM_IDENTIDADE', 'Relatorios',
      OBRAFLOW.Util.round2(margem.receita_produtos - margem.custo_mercadorias), margem.margem_bruta);
    if (margem.itens_sem_cmp !== 0) {
      divergir('MARGEM_ITENS_SEM_CMP', 'Relatorios', 0, margem.itens_sem_cmp);
    }

    var resumo = _resumo({ data_referencia: '2025-12-31' }, true, ctx, null);
    conferir('CB25_TICKET_X_VENDAS', 'Relatorios',
      resumo.vendas.quantidade > 0 ? OBRAFLOW.Util.round2(resumo.vendas.valor_total / resumo.vendas.quantidade) : 0,
      resumo.indicadores.ticket_medio);
    conferir('CB25_MARGEM_X_CB12', 'Relatorios', margem.margem_bruta, resumo.indicadores.margem_bruta);
    conferir('CB25_FLUXO_X_CB21', 'Relatorios', caixa.fluxo_liquido, resumo.indicadores.fluxo_liquido_caixa);

    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        vendas: {
          quantidade: vendas.quantidade, canceladas: vendas.canceladas,
          valor_total: vendas.valor_total, recebido_consolidado: vendas.recebido_consolidado,
          saldo_a_receber: vendas.saldo_a_receber, receita_produtos: vendas.receita_produtos,
          por_status: vendas.por_status
        },
        margem: {
          receita_produtos: margem.receita_produtos, custo_mercadorias: margem.custo_mercadorias,
          margem_bruta: margem.margem_bruta, margem_pct: margem.margem_pct,
          quantidade_itens: margem.quantidade_itens, itens_sem_cmp: margem.itens_sem_cmp,
          produtos_com_margem: margem.por_produto.length,
          base_custo: margem.base_custo
        },
        compras: {
          quantidade: compras.quantidade, valor_total: compras.valor_total,
          total_pago: comprasValidacao.contagens.total_pago,
          saldo_aberto_gravado: comprasValidacao.contagens.saldo_aberto_gravado
        },
        contas_corte_2025_12_31: {
          pagar_saldo_base_aberto: contas.pagar.saldo_base_aberto,
          pagar_saldo_base_liquido: contas.pagar.saldo_base_liquido,
          pagar_encargos_gravados_total: contas.pagar.encargos_gravados_total,
          pagar_saldo_aberto_dinamico: contas.pagar.saldo_aberto,
          pagar_encargos_dinamicos: contas.pagar.encargos_dinamicos_abertos,
          pagar_aging_total: contas.pagar.aging.total_aberto,
          receber_saldo_base_aberto: contas.receber.saldo_base_aberto,
          receber_saldo_base_liquido: contas.receber.saldo_base_liquido,
          receber_encargos_gravados_total: contas.receber.encargos_gravados_total,
          receber_saldo_aberto_dinamico: contas.receber.saldo_aberto,
          receber_encargos_dinamicos: contas.receber.encargos_dinamicos_abertos,
          receber_aging_total: contas.receber.aging.total_aberto
        },
        caixa: { entradas: caixa.entradas, saidas: caixa.saidas, fluxo_liquido: caixa.fluxo_liquido, movimentos: caixa.quantidade_movimentos },
        despesas: { quantidade: despesas.quantidade, valor_original: despesas.valor_original, valor_total: despesas.valor_total, valor_pagas: despesas.valor_pagas },
        estoque: {
          valor_total: estoque.valor_total, produtos_negativos: estoque.produtos_negativos,
          valor_negativos: estoque.valor_negativos, cmp_resets: estoque.cmp_validacao_f09.resets
        },
        indicadores_corte: resumo.indicadores
      }
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    registrarExtensaoF16: registrarExtensaoF16,
    catalogo: catalogo,
    resumoRelatorios: resumoRelatorios,
    vendasPorPeriodo: vendasPorPeriodo,
    margemDetalhe: margemDetalhe,
    validarRelatorios: validarRelatorios
  };
})();
