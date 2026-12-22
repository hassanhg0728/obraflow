/**
 * ObraFlow — Dashboard.gs (F05)
 *
 * Estado: integrado em src/ e provado no harness local (F05 80/80;
 * cumulativo F01–F07 93/93). Instalação no Apps Script real após o
 * fechamento da F02 aprovado por Hassán em 2026-12-17.
 *
 * Responsabilidade: indicadores do painel inicial (ARQ-01 F05 —
 * estrutura; indicadores definitivos de margem/CMP são da F16, após
 * o gate TAR-04B).
 *
 * Regras:
 * - Todo indicador é recalculado no backend a partir das tabelas;
 *   nenhum valor derivado é lido de cache de fórmula da planilha
 *   (ARQ-01 A6/A9). Campos armazenados que são derivados
 *   (valor_total, valor_atualizado) são recalculados dos componentes.
 * - Saldo de conta = valor_atualizado recalculado − baixas
 *   confirmadas (Recebimentos "Confirmado" / Pagamentos). Saldos
 *   negativos (recebimento a maior) são expostos, nunca ocultados.
 * - Estoque só por movimentações: saldo do produto = Σ entradas −
 *   Σ saídas. Produtos com saldo negativo são listados (79 na base
 *   sintética), sem ajuste artificial. Nenhum valor monetário de
 *   estoque é calculado nesta fase (gate TAR-04B).
 * - Cada bloco exige "visualizar" no seu módulo (matriz F03). Bloco
 *   sem permissão não é calculado nem devolvido; consta em `ocultos`.
 *   Operacional vê Compras por quantidade, sem valores (PEN-03,
 *   via Permissoes.filtrarCampos).
 * - Caixa: fluxo líquido = entradas − saídas. A base não tem saldo
 *   inicial (TAR-03), portanto o fluxo nunca é apresentado como
 *   saldo bancário.
 * - Cache de agregação (ARQ-01 §10): CacheService, TTL 300 s, chave
 *   por perfil + data de referência + versão; invalidarCache()
 *   eleva a versão. Escritas das fases F06+ devem chamá-lo.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Dashboard = (function () {
  var TTL_CACHE_SEGUNDOS = 900; // 2.7.1: 15 min (as escritas invalidam o cache)
  var CHAVE_VERSAO_CACHE = 'obraflow_dash_versao';

  var BLOCOS = [
    { bloco: 'vendas', modulo_id: 'MOD-06' },
    { bloco: 'contas_receber', modulo_id: 'MOD-10' },
    { bloco: 'contas_pagar', modulo_id: 'MOD-09' },
    { bloco: 'caixa', modulo_id: 'MOD-12' },
    { bloco: 'estoque', modulo_id: 'MOD-05' },
    { bloco: 'compras', modulo_id: 'MOD-04' },
    { bloco: 'pedidos', modulo_id: 'MOD-07' },
    { bloco: 'entregas', modulo_id: 'MOD-08' },
    { bloco: 'despesas', modulo_id: 'MOD-11' },
    { bloco: 'cadastros', modulo_id: null }
  ];

  function _num(registro, campo) {
    var valor = Number(registro[campo]);
    return isFinite(valor) ? valor : 0;
  }

  function _nomeModulo(moduloId) {
    var modulo = OBRAFLOW.Db.obterPorId('Modulos', moduloId);
    return modulo ? modulo.nome_modulo : moduloId;
  }

  function _podeVer(sessao, moduloId) {
    return OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, _nomeModulo(moduloId), 'visualizar');
  }

  function _valorAtualizadoConta(conta) {
    return OBRAFLOW.Util.round2(
      _num(conta, 'valor_original') - _num(conta, 'desconto') +
      _num(conta, 'juros') + _num(conta, 'multa'));
  }

  function _contarPor(registros, campo) {
    var contagem = {};
    registros.forEach(function (r) {
      var chave = String(r[campo] === undefined || r[campo] === '' ? '(vazio)' : r[campo]);
      contagem[chave] = (contagem[chave] || 0) + 1;
    });
    return contagem;
  }

  // Fase 8: recorte por periodo (faixa de datas AAAA-MM-DD, inclusiva).
  // So os blocos de FLUXO sao recortados; os de ESTADO (estoque, contas
  // abertas, cadastros) sao a foto de hoje e nunca sao filtrados.
  function _noPeriodo(valor, periodo) {
    if (!periodo) return true;
    // Registro sem data (ou com data ilegivel) fica fora do recorte —
    // nunca derruba o painel inteiro por causa de uma linha vazia.
    if (valor === null || valor === undefined || valor === '') return false;
    var iso;
    try {
      iso = OBRAFLOW.Util.formatarDataIso(valor);
    } catch (e) {
      return false;
    }
    return !!iso && iso >= periodo.inicio && iso <= periodo.fim;
  }

  function _blocoVendas(periodo) {
    var vendas = OBRAFLOW.Db.lerTabela('Vendas').filter(function (v) { return _noPeriodo(v.data_venda, periodo); });
    var ativas = vendas.filter(function (v) { return v.status_venda !== 'Cancelada'; });
    var total = 0, recebido = 0;
    var porMes = {};
    ativas.forEach(function (v) {
      var valorTotal = OBRAFLOW.Util.round2(_num(v, 'valor_produtos') - _num(v, 'desconto') + _num(v, 'frete'));
      total += valorTotal;
      recebido += _num(v, 'valor_recebido');
      var mes = OBRAFLOW.Util.formatarDataIso(v.data_venda).slice(0, 7);
      porMes[mes] = porMes[mes] || { mes: mes, quantidade: 0, valor_total: 0 };
      porMes[mes].quantidade++;
      porMes[mes].valor_total = OBRAFLOW.Util.round2(porMes[mes].valor_total + valorTotal);
    });
    total = OBRAFLOW.Util.round2(total);
    recebido = OBRAFLOW.Util.round2(recebido);
    return {
      quantidade_total: vendas.length,
      quantidade_ativas: ativas.length,
      quantidade_canceladas: vendas.length - ativas.length,
      valor_total_ativas: total,
      valor_recebido: recebido,
      saldo_a_receber: OBRAFLOW.Util.round2(total - recebido),
      ticket_medio: ativas.length ? OBRAFLOW.Util.round2(total / ativas.length) : 0,
      por_status: _contarPor(vendas, 'status_venda'),
      por_canal: _contarPor(ativas, 'canal_venda'),
      por_mes: Object.keys(porMes).sort().map(function (m) { return porMes[m]; }),
      fonte: 'Vendas da loja, com os valores recalculados'
    };
  }

  function _blocoContas(tabelaContas, tabelaBaixas, campoContaBaixa, campoValorBaixa, filtroBaixa, referencia) {
    var contas = OBRAFLOW.Db.lerTabela(tabelaContas);
    var baixasPorConta = {};
    var totalBaixas = 0;
    OBRAFLOW.Db.lerTabela(tabelaBaixas).forEach(function (b) {
      if (filtroBaixa && !filtroBaixa(b)) return;
      var contaId = String(b[campoContaBaixa]);
      baixasPorConta[contaId] = OBRAFLOW.Util.round2((baixasPorConta[contaId] || 0) + _num(b, campoValorBaixa));
      totalBaixas += _num(b, campoValorBaixa);
    });
    var pk = OBRAFLOW.Schema.obterTabela(tabelaContas).pk;
    var original = 0, atualizado = 0, saldoTotal = 0;
    var vencidas = { quantidade: 0, saldo: 0, clientes: {} };
    var aVencer = { quantidade: 0, saldo: 0 };
    var negativos = { quantidade: 0, valor: 0 };
    var porStatus = {};
    var proximos = [];
    contas.forEach(function (c) {
      // F10: conta Cancelada (venda cancelada) não compõe saldos nem
      // vencidos do dashboard; permanece no por_status com saldo 0.
      if (String(c.status_conta || '') === 'Cancelada') {
        porStatus.Cancelada = porStatus.Cancelada || { quantidade: 0, saldo: 0 };
        porStatus.Cancelada.quantidade++;
        return;
      }
      var atualizadoConta = _valorAtualizadoConta(c);
      var saldo = OBRAFLOW.Util.round2(atualizadoConta - (baixasPorConta[String(c[pk])] || 0));
      original += _num(c, 'valor_original');
      atualizado += atualizadoConta;
      saldoTotal += saldo;
      var status = String(c.status_conta || '(vazio)');
      porStatus[status] = porStatus[status] || { quantidade: 0, saldo: 0 };
      porStatus[status].quantidade++;
      porStatus[status].saldo = OBRAFLOW.Util.round2(porStatus[status].saldo + saldo);
      if (saldo < 0) {
        negativos.quantidade++;
        negativos.valor = OBRAFLOW.Util.round2(negativos.valor + saldo);
      }
      if (saldo > 0) {
        var dias = OBRAFLOW.Util.diferencaDias(c.data_vencimento, referencia);
        if (dias > 0) {
          vencidas.quantidade++;
          vencidas.saldo = OBRAFLOW.Util.round2(vencidas.saldo + saldo);
          if (c.cliente_id) vencidas.clientes[String(c.cliente_id)] = true;
        } else {
          aVencer.quantidade++;
          aVencer.saldo = OBRAFLOW.Util.round2(aVencer.saldo + saldo);
          proximos.push({
            conta_id: String(c[pk]),
            cliente_id: c.cliente_id || null,
            fornecedor_id: c.fornecedor_id || null,
            data_vencimento: OBRAFLOW.Util.formatarDataIso(c.data_vencimento),
            saldo: saldo
          });
        }
      }
    });
    proximos.sort(function (a, b) {
      if (a.data_vencimento !== b.data_vencimento) return a.data_vencimento < b.data_vencimento ? -1 : 1;
      return a.conta_id < b.conta_id ? -1 : 1;
    });
    return {
      quantidade_total: contas.length,
      valor_original_total: OBRAFLOW.Util.round2(original),
      valor_atualizado_total: OBRAFLOW.Util.round2(atualizado),
      baixas_confirmadas: OBRAFLOW.Util.round2(totalBaixas),
      saldo_total: OBRAFLOW.Util.round2(saldoTotal),
      vencidas: {
        quantidade: vencidas.quantidade,
        saldo: vencidas.saldo,
        clientes: Object.keys(vencidas.clientes).length
      },
      a_vencer: aVencer,
      saldos_negativos: negativos,
      por_status: porStatus,
      proximos_vencimentos: proximos.slice(0, 5),
      fonte: tabelaContas === 'Contas_a_Receber' ? 'Contas a receber e recebimentos (saldo recalculado)' : 'Contas a pagar e pagamentos (saldo recalculado)'
    };
  }

  function _blocoCaixa(periodo) {
    var caixa = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').filter(function (m) { return _noPeriodo(m.data_movimentacao, periodo); });
    var entradas = 0, saidas = 0;
    caixa.forEach(function (m) {
      entradas += _num(m, 'valor_entrada');
      saidas += _num(m, 'valor_saida');
    });
    entradas = OBRAFLOW.Util.round2(entradas);
    saidas = OBRAFLOW.Util.round2(saidas);
    return {
      movimentos: caixa.length,
      entradas: entradas,
      saidas: saidas,
      fluxo_liquido: OBRAFLOW.Util.round2(entradas - saidas),
      aviso: 'Fluxo líquido do período; não é saldo bancário (sem saldo inicial).'
    };
  }

  function _blocoEstoque() {
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque');
    var saldoPorProduto = {};
    var entradasQtd = 0, saidasQtd = 0;
    movimentos.forEach(function (m) {
      var produtoId = String(m.produto_id);
      saldoPorProduto[produtoId] = (saldoPorProduto[produtoId] || 0) +
        _num(m, 'quantidade_entrada') - _num(m, 'quantidade_saida');
      entradasQtd += _num(m, 'quantidade_entrada');
      saidasQtd += _num(m, 'quantidade_saida');
    });
    var saldoTotal = 0;
    var negativos = [];
    Object.keys(saldoPorProduto).forEach(function (produtoId) {
      var saldo = OBRAFLOW.Util.roundQuantidade(saldoPorProduto[produtoId]);
      saldoTotal += saldo;
      if (saldo < 0) negativos.push({ produto_id: produtoId, saldo: saldo });
    });
    negativos.sort(function (a, b) { return a.saldo - b.saldo; });
    return {
      produtos_total: OBRAFLOW.Db.contar('Produtos'),
      movimentos: movimentos.length,
      quantidade_entradas: OBRAFLOW.Util.roundQuantidade(entradasQtd),
      quantidade_saidas: OBRAFLOW.Util.roundQuantidade(saidasQtd),
      saldo_total_unidades: OBRAFLOW.Util.roundQuantidade(saldoTotal),
      produtos_negativos: { quantidade: negativos.length, lista: negativos },
      por_tipo: _contarPor(movimentos, 'tipo_movimentacao'),
      aviso: 'Quantidades apenas. A valorização e o custo médio aparecem nos relatórios do Proprietário.'
    };
  }

  function _blocoCompras(sessao, periodo) {
    var compras = OBRAFLOW.Db.lerTabela('Compras').filter(function (c) { return _noPeriodo(c.data_compra, periodo); });
    var totalGeral = 0, totalAtivas = 0;
    compras.forEach(function (c) {
      var valorTotal = OBRAFLOW.Util.round2(_num(c, 'valor_produtos') - _num(c, 'desconto') + _num(c, 'frete'));
      totalGeral += valorTotal;
      if (c.status_compra !== 'Cancelada') totalAtivas += valorTotal;
    });
    var idsComprasPeriodo = null;
    if (periodo) {
      idsComprasPeriodo = {};
      compras.forEach(function (c) { idsComprasPeriodo[String(c.compra_id)] = true; });
    }
    var pedida = 0, recebida = 0;
    OBRAFLOW.Db.lerTabela('Itens_Compra').forEach(function (i) {
      if (idsComprasPeriodo && !idsComprasPeriodo[String(i.compra_id)]) return;
      pedida += _num(i, 'quantidade_pedida');
      recebida += _num(i, 'quantidade_recebida');
    });
    var bloco = {
      quantidade_total: compras.length,
      por_status: _contarPor(compras, 'status_compra'),
      valor_total_geral: OBRAFLOW.Util.round2(totalGeral),
      valor_total_ativas: OBRAFLOW.Util.round2(totalAtivas),
      itens: {
        quantidade_pedida: OBRAFLOW.Util.roundQuantidade(pedida),
        quantidade_recebida: OBRAFLOW.Util.roundQuantidade(recebida),
        quantidade_pendente: OBRAFLOW.Util.roundQuantidade(pedida - recebida)
      },
      fonte: 'Compras da loja (valores recalculados)'
    };
    // PEN-03: Operacional recebe Compras por quantidade, sem valores.
    return OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, _nomeModulo('MOD-04'), bloco);
  }

  function _blocoPedidos(periodo) {
    var pedidos = OBRAFLOW.Db.lerTabela('Pedidos').filter(function (p) { return _noPeriodo(p.data_pedido, periodo); });
    var convertidos = pedidos.filter(function (p) { return !!p.venda_id; }).length;
    return {
      quantidade_total: pedidos.length,
      convertidos_em_venda: convertidos,
      por_status: _contarPor(pedidos, 'status_pedido')
    };
  }

  function _blocoEntregas(periodo) {
    var entregas = OBRAFLOW.Db.lerTabela('Entregas').filter(function (e) {
      return _noPeriodo(e.data_entrega || e.data_saida || e.data_agendamento, periodo);
    });
    return {
      quantidade_total: entregas.length,
      por_status: _contarPor(entregas, 'status_entrega')
    };
  }

  function _blocoDespesas(periodo) {
    var despesas = OBRAFLOW.Db.lerTabela('Despesas').filter(function (d) { return _noPeriodo(d.data_emissao, periodo); });
    var total = 0;
    var porCategoria = {};
    despesas.forEach(function (d) {
      var valorTotal = OBRAFLOW.Util.round2(_num(d, 'valor_original') - _num(d, 'desconto') + _num(d, 'juros') + _num(d, 'multa'));
      total += valorTotal;
      var categoria = String(d.categoria_despesa || '(vazio)');
      porCategoria[categoria] = porCategoria[categoria] || { quantidade: 0, valor_total: 0 };
      porCategoria[categoria].quantidade++;
      porCategoria[categoria].valor_total = OBRAFLOW.Util.round2(porCategoria[categoria].valor_total + valorTotal);
    });
    return {
      quantidade_total: despesas.length,
      valor_total: OBRAFLOW.Util.round2(total),
      por_categoria: porCategoria,
      fonte: 'Despesas da loja (valores recalculados)'
    };
  }

  function _blocoCadastros(sessao) {
    var bloco = {};
    if (_podeVer(sessao, 'MOD-01')) bloco.produtos = OBRAFLOW.Db.contar('Produtos');
    if (_podeVer(sessao, 'MOD-03')) bloco.clientes = OBRAFLOW.Db.contar('Clientes');
    if (_podeVer(sessao, 'MOD-02')) bloco.fornecedores = OBRAFLOW.Db.contar('Fornecedores');
    if (_podeVer(sessao, 'MOD-15')) {
      var quarentena = OBRAFLOW.Db.lerTabela('Quarentena_Migracao').filter(function (q) {
        return q.tabela_destino === 'Documentos' && q.status_quarentena === 'PENDENTE';
      });
      bloco.documentos = {
        importados: OBRAFLOW.Db.contar('Documentos'),
        quarentena: quarentena.length,
        fisicos: OBRAFLOW.Db.contar('Documentos') + quarentena.length
      };
    }
    return bloco;
  }

  function _calcular(sessao, referencia) {
    var blocos = {};
    var ocultos = [];
    var avisos = [
      'Indicadores recalculados no backend (F05 — estrutura). CMP, valorização e margem aguardam o gate TAR-04B (F16).'
    ];
    BLOCOS.forEach(function (definicao) {
      if (definicao.modulo_id && !_podeVer(sessao, definicao.modulo_id)) {
        ocultos.push({ bloco: definicao.bloco, modulo_id: definicao.modulo_id, motivo: 'PERMISSAO_NEGADA' });
        return;
      }
      switch (definicao.bloco) {
        case 'vendas': blocos.vendas = _blocoVendas(); break;
        case 'contas_receber':
          blocos.contas_receber = _blocoContas('Contas_a_Receber', 'Recebimentos', 'conta_receber_id', 'valor_recebido',
            function (b) { return String(b.status_recebimento || '').toLowerCase().indexOf('confirm') === 0; }, referencia);
          break;
        case 'contas_pagar':
          blocos.contas_pagar = _blocoContas('Contas_a_Pagar', 'Pagamentos', 'conta_pagar_id', 'valor_pago', null, referencia);
          avisos.push('TAR04-P02: encargos de contas a pagar congelados em 31/12/2025 na base; saldos abertos subavaliados até os encargos dinâmicos da F12.');
          break;
        case 'caixa': blocos.caixa = _blocoCaixa(); break;
        case 'estoque': blocos.estoque = _blocoEstoque(); break;
        case 'compras': blocos.compras = _blocoCompras(sessao); break;
        case 'pedidos': blocos.pedidos = _blocoPedidos(); break;
        case 'entregas': blocos.entregas = _blocoEntregas(); break;
        case 'despesas': blocos.despesas = _blocoDespesas(); break;
        case 'cadastros': blocos.cadastros = _blocoCadastros(sessao); break;
      }
    });
    return {
      gerado_em: new Date().toISOString(),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      perfil: sessao.perfil_acesso,
      blocos: blocos,
      ocultos: ocultos,
      avisos: avisos,
      fonte_cache: false
    };
  }

  // ---------- Fase 8: dashboard por periodo ----------

  function _vendasPorCategoria(periodo) {
    var vendas = OBRAFLOW.Db.lerTabela('Vendas').filter(function (v) {
      return v.status_venda !== 'Cancelada' && _noPeriodo(v.data_venda, periodo);
    });
    var ids = {};
    vendas.forEach(function (v) { ids[String(v.venda_id)] = true; });
    var produtos = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtos[String(p.produto_id)] = p; });
    var porCategoria = {};
    OBRAFLOW.Db.lerTabela('Itens_Venda').forEach(function (item) {
      if (!ids[String(item.venda_id)]) return;
      var produto = produtos[String(item.produto_id)];
      var categoria = produto && produto.categoria ? String(produto.categoria) : '(sem categoria)';
      porCategoria[categoria] = porCategoria[categoria] || { categoria: categoria, quantidade_itens: 0, valor_total: 0 };
      porCategoria[categoria].quantidade_itens += _num(item, 'quantidade');
      porCategoria[categoria].valor_total = OBRAFLOW.Util.round2(porCategoria[categoria].valor_total + _num(item, 'valor_total_item'));
    });
    return Object.keys(porCategoria).map(function (c) { return porCategoria[c]; })
      .sort(function (a, b) { return b.valor_total - a.valor_total; });
  }

  function _movimentacoesRecentes(periodo) {
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').filter(function (m) {
      return _noPeriodo(m.data_movimentacao, periodo);
    });
    movimentos.sort(function (a, b) {
      var da = OBRAFLOW.Util.formatarDataIso(a.data_movimentacao);
      var db = OBRAFLOW.Util.formatarDataIso(b.data_movimentacao);
      if (da !== db) return da < db ? 1 : -1;
      return String(b.movimentacao_id) < String(a.movimentacao_id) ? -1 : 1;
    });
    return movimentos.slice(0, 10).map(function (m) {
      return {
        data: OBRAFLOW.Util.formatarDataIso(m.data_movimentacao),
        produto: m.produto || String(m.produto_id),
        tipo: m.tipo_movimentacao || '',
        quantidade_entrada: _num(m, 'quantidade_entrada'),
        quantidade_saida: _num(m, 'quantidade_saida')
      };
    });
  }

  function _calcularPeriodo(sessao, periodo) {
    var hoje = OBRAFLOW.Util.normalizarData(new Date(), 'data_referencia');
    var blocos = {};
    var ocultos = [];
    var series = {};
    var avisos = [
      'Vendas, compras, caixa, despesas, pedidos e entregas mostram só o período escolhido.',
      'Estoque, contas em aberto e cadastros são a foto de hoje (não mudam com o período).'
    ];
    BLOCOS.forEach(function (definicao) {
      if (definicao.modulo_id && !_podeVer(sessao, definicao.modulo_id)) {
        ocultos.push({ bloco: definicao.bloco, modulo_id: definicao.modulo_id, motivo: 'PERMISSAO_NEGADA' });
        return;
      }
      switch (definicao.bloco) {
        case 'vendas': blocos.vendas = _blocoVendas(periodo); break;
        case 'contas_receber':
          blocos.contas_receber = _blocoContas('Contas_a_Receber', 'Recebimentos', 'conta_receber_id', 'valor_recebido',
            function (b) { return String(b.status_recebimento || '').toLowerCase().indexOf('confirm') === 0; }, hoje);
          break;
        case 'contas_pagar':
          blocos.contas_pagar = _blocoContas('Contas_a_Pagar', 'Pagamentos', 'conta_pagar_id', 'valor_pago', null, hoje);
          break;
        case 'caixa': blocos.caixa = _blocoCaixa(periodo); break;
        case 'estoque': blocos.estoque = _blocoEstoque(); break;
        case 'compras': blocos.compras = _blocoCompras(sessao, periodo); break;
        case 'pedidos': blocos.pedidos = _blocoPedidos(periodo); break;
        case 'entregas': blocos.entregas = _blocoEntregas(periodo); break;
        case 'despesas': blocos.despesas = _blocoDespesas(periodo); break;
        case 'cadastros': blocos.cadastros = _blocoCadastros(sessao); break;
      }
    });
    if (_podeVer(sessao, 'MOD-06')) series.vendas_por_categoria = _vendasPorCategoria(periodo);
    if (_podeVer(sessao, 'MOD-05')) series.movimentacoes_recentes = _movimentacoesRecentes(periodo);
    return {
      gerado_em: new Date().toISOString(),
      data_referencia: OBRAFLOW.Util.formatarDataIso(hoje),
      perfil: sessao.perfil_acesso,
      periodo: { data_inicio: periodo.inicio, data_fim: periodo.fim },
      blocos: blocos,
      series: series,
      blocos_estado: ['contas_receber', 'contas_pagar', 'estoque', 'cadastros'],
      ocultos: ocultos,
      avisos: avisos,
      fonte_cache: false
    };
  }

  /**
   * Dashboard recortado por periodo. opcoes: { data_inicio, data_fim
   * (AAAA-MM-DD ou DD/MM/AAAA), sem_cache }. Os blocos de fluxo sao
   * filtrados pela faixa; os de estado sao a foto de hoje.
   */
  function periodo(sessao, opcoes) {
    opcoes = opcoes || {};
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    if (!opcoes.data_inicio || !opcoes.data_fim) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Escolha a data inicial e a data final do período.', {});
    }
    var inicio = OBRAFLOW.Util.normalizarData(opcoes.data_inicio, 'data_inicio');
    var fim = OBRAFLOW.Util.normalizarData(opcoes.data_fim, 'data_fim');
    if (inicio.getTime() > fim.getTime()) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A data inicial precisa ser anterior à data final.', {});
    }
    var dias = Math.round((fim.getTime() - inicio.getTime()) / 86400000) + 1;
    if (dias > 366) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O período pode ter no máximo 366 dias.', {});
    }
    var faixa = {
      inicio: OBRAFLOW.Util.formatarDataIso(inicio),
      fim: OBRAFLOW.Util.formatarDataIso(fim)
    };
    var chave = 'obraflow_dashp_v' + _versaoCache() + '_' + sessao.perfil_acesso + '_' + faixa.inicio + '_' + faixa.fim;
    if (!opcoes.sem_cache) {
      try {
        var emCache = CacheService.getScriptCache().get(chave);
        if (emCache) {
          var resultadoCache = JSON.parse(emCache);
          resultadoCache.fonte_cache = true;
          return resultadoCache;
        }
      } catch (e) { /* segue sem cache */ }
    }
    var resultado = _calcularPeriodo(sessao, faixa);
    if (!opcoes.sem_cache) {
      try {
        CacheService.getScriptCache().put(chave, JSON.stringify(resultado), TTL_CACHE_SEGUNDOS);
      } catch (e) { /* resultado segue valido sem cache */ }
    }
    return resultado;
  }

  function _versaoCache() {
    try {
      return CacheService.getScriptCache().get(CHAVE_VERSAO_CACHE) || '1';
    } catch (e) {
      return '1';
    }
  }

  function invalidarCache() {
    try {
      CacheService.getScriptCache().put(CHAVE_VERSAO_CACHE, String(Date.now()), 21600);
    } catch (e) { /* cache indisponível: o próximo cálculo lê as tabelas */ }
    return { invalidado: true };
  }

  /**
   * Resumo do dashboard para a sessão. opcoes: { data_referencia
   * (AAAA-MM-DD ou DD/MM/AAAA; padrão: hoje), sem_cache }.
   */
  function resumo(sessao, opcoes) {
    opcoes = opcoes || {};
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var referencia = opcoes.data_referencia
      ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia')
      : OBRAFLOW.Util.normalizarData(new Date(), 'data_referencia');
    var chave = 'obraflow_dash_v' + _versaoCache() + '_' + sessao.perfil_acesso + '_' +
      OBRAFLOW.Util.formatarDataIso(referencia);
    if (!opcoes.sem_cache) {
      try {
        var emCache = CacheService.getScriptCache().get(chave);
        if (emCache) {
          var resultadoCache = JSON.parse(emCache);
          resultadoCache.fonte_cache = true;
          return resultadoCache;
        }
      } catch (e) { /* segue sem cache */ }
    }
    var resultado = _calcular(sessao, referencia);
    if (!opcoes.sem_cache) {
      try {
        CacheService.getScriptCache().put(chave, JSON.stringify(resultado), TTL_CACHE_SEGUNDOS);
      } catch (e) { /* resultado segue válido sem cache */ }
    }
    return resultado;
  }

  /** Validação estrutural da instalação F05 (sem escrita). */
  function validarEstrutura() {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var problemas = [];
    BLOCOS.forEach(function (definicao) {
      if (definicao.modulo_id) {
        var modulo = OBRAFLOW.Db.obterPorId('Modulos', definicao.modulo_id);
        if (!modulo) problemas.push(definicao.bloco + ': módulo não encontrado: ' + definicao.modulo_id);
      }
    });
    ['Vendas', 'Contas_a_Receber', 'Recebimentos', 'Contas_a_Pagar', 'Pagamentos',
      'Movimentacoes_Caixa', 'Movimentacoes_Estoque', 'Compras', 'Itens_Compra',
      'Pedidos', 'Entregas', 'Despesas'].forEach(function (tabela) {
      if (!OBRAFLOW.Schema.existeDefinicao(tabela)) problemas.push('Tabela não definida no esquema: ' + tabela);
    });
    return { blocos: BLOCOS.map(function (b) { return b.bloco; }), problemas: problemas, valido: problemas.length === 0 };
  }

  return {
    BLOCOS: JSON.parse(JSON.stringify(BLOCOS)),
    TTL_CACHE_SEGUNDOS: TTL_CACHE_SEGUNDOS,
    resumo: resumo,
    periodo: periodo,
    invalidarCache: invalidarCache,
    validarEstrutura: validarEstrutura
  };
})();
