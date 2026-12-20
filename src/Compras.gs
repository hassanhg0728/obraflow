/**
 * ObraFlow — Compras.gs (F09)
 *
 * Responsabilidade: compras e contas a pagar (ARQ-01 F09 — Compras e
 * contas a pagar; critério: ciclo completo, parcial só do recebido).
 * Gate TAR-04B aprovado por Hassán em 2026-12-17 (Modelo A): os
 * valores definitivos são os da geração TAR-04B; o CMP (CB-10) e a
 * valorização (CB-11) são derivados recalculados, nunca verdade
 * gravada, com a premissa do estoque inicial sinalizada.
 *
 * Ciclo em três eventos separados (ARQ-01 §9.2):
 * 1. Confirmação grava Compra + Itens (CB-01/CB-02). Não gera entrada
 *    de estoque nem conta: compra ≠ recebimento ≠ pagamento.
 * 2. Recebimento (parcial ou total) registra as quantidades
 *    recebidas, gera as Contas a Pagar proporcionais ao faturado
 *    (CB-13) e a entrada de estoque só do recebido, pelo serviço da
 *    F08 (Estoque.registrarEntradaCompra), em transação própria
 *    sequencial e idempotente — transações aninhadas são proibidas
 *    (Transacao.comLock). Se a entrada falhar após a gravação do
 *    recebimento, a repetição com a mesma chave conclui a entrada
 *    sem duplicar movimento nem conta (recuperação idempotente).
 * 3. Pagamento baixa a conta (CB-15/CB-16/CB-20) e gera o movimento
 *    de caixa PAGAMENTO_FORNECEDOR na mesma operação, rastreável à
 *    origem (F12 consolida contas a receber/encargos; F13 consolida
 *    o caixa — decisão de modelagem registrada no relatório F09).
 *
 * Regras:
 * - Status de compra/item/conta são derivados pelo backend
 *   (quantidades e baixas), nunca aceitos do cliente. Os campos
 *   gravados são o cache da derivação na última operação; leituras
 *   recalculam saldo/status com encargos dinâmicos (CB-17, TAR04-P02:
 *   multa 2% + 0,033%/dia, teto 90 dias) até a data de referência.
 * - Item de compra exige relação Produto_Fornecedor (F07) com o
 *   fornecedor como principal ou alternativo, ativo e atendendo à
 *   categoria do produto. O custo do item nasce do custo da relação
 *   e é o custo real da compra (editável na confirmação).
 * - Desconto acima da alçada configurada exige aprovador com
 *   "aprovar" em Compras e criador ≠ aprovador (CB-24).
 * - Cancelamento é ato registrado (motivo, data, usuário em
 *   auditoria + observações; PEN-T08-09 sem campos novos): compra
 *   Pendente cancela inteira; Parcialmente recebida cancela só o
 *   saldo pendente (o recebido e suas contas permanecem); Recebida
 *   não cancela (devolução é operação futura). Nada é apagado.
 * - Recebimento é operação física: exige "editar" em Compras ou
 *   "visualizar" em Compras + "criar" em Estoque (matriz TAR-05:
 *   Operacional recebe por quantidade, sem valores — PEN-03).
 *   Criar/editar compra e pagar seguem os módulos donos (Compras /
 *   Contas a Pagar e Pagamentos).
 * - Formas de pagamento: o texto é preservado; forma_pagamento_id é
 *   resolvido só por sinônimo MAPEADO ou nome canônico. "Débito em
 *   conta" e "À vista" (forma) seguem sem FK até as formas
 *   canônicas próprias da F12 (decisão delegada de 2026-12-17) —
 *   nunca mapeadas para Dinheiro/Cartão de débito.
 * - Escritas passam por Transacao (lock + idempotência + Operacoes),
 *   com auditoria antes/depois e invalidação do cache do dashboard.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Compras = (function () {
  var MODULO_ID = 'MOD-04';
  var MODULO = 'Compras';
  var MODULO_CONTAS_ID = 'MOD-09';
  var MODULO_CONTAS = 'Contas a Pagar e Pagamentos';
  var MODULO_ESTOQUE = 'Estoque';
  var FORMAS_COMPRA = ['Boleto bancário', 'Cartão de crédito empresarial', 'Dinheiro', 'Débito em conta', 'PIX', 'Transferência TED/DOC'];
  var FORMAS_PAGAMENTO = ['Boleto', 'Dinheiro', 'PIX', 'Transferência'];
  var CONTAS_ORIGEM = ['CTA-01 Banco do Brasil (Operacional)', 'CTA-02 Itaú Empresas (Movimento)', 'CTA-03 Caixa Econômica (Reserva)', 'CX-01 Caixa Físico Loja'];
  var STATUS_COMPRA = ['Pendente', 'Parcialmente recebida', 'Recebida', 'Cancelada'];
  var STATUS_CONTA = ['Pendente', 'Parcialmente paga', 'Paga', 'Vencida'];
  var DIAGNOSTICO_ERP = 'REGISTRADO_ERP';

  // ---------- extensão de domínios (padrão F03–F08) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F09 (somente aditivas):
   * diagnóstico de conciliação dos movimentos de caixa gerados pelo
   * ERP e unidades de compra dos produtos nos itens. Encadeia a F08.
   */
  function registrarExtensaoF09() {
    OBRAFLOW.Estoque.registrarExtensaoF08();
    _estender('Movimentacoes_Caixa', 'diagnostico_conciliacao', [DIAGNOSTICO_ERP]);
    _estender('Compras', 'forma_pagamento', FORMAS_COMPRA);
    _estender('Pagamentos', 'forma_pagamento', FORMAS_PAGAMENTO);
    _estender('Pagamentos', 'conta_origem', CONTAS_ORIGEM);
    try {
      var produtos = OBRAFLOW.Db.lerTabela('Produtos');
      _estender('Itens_Compra', 'unidade_compra', produtos.map(function (p) { return p.unidade_compra; }));
    } catch (e) {
      if (e.codigo !== 'TABELA_AUSENTE' && e.codigo !== 'CONFIG_AUSENTE' && e.codigo !== 'CONFIG_INVALIDA') throw e;
    }
    return { extensao: 'F09', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _normalizar(texto) {
    return OBRAFLOW.Util.normalizarTextoBusca(texto === null || texto === undefined ? '' : String(texto));
  }

  function _texto(dados, campo, obrigatorio, maximo) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return '';
    }
    var texto = String(valor).trim();
    if (maximo && texto.length > maximo) {
      throw _erroValidacao('O campo "' + campo + '" deve ter no máximo ' + maximo + ' caracteres.', { campo: campo, tamanho: texto.length });
    }
    return texto;
  }

  function _inteiro(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    var numero = OBRAFLOW.Util.numeroObrigatorio(valor, campo);
    if (Math.floor(numero) !== numero) {
      throw _erroValidacao('O campo "' + campo + '" deve ser um número inteiro.', { campo: campo, valor: valor });
    }
    return numero;
  }

  function _decimal(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.round2(OBRAFLOW.Util.numeroObrigatorio(valor, campo));
  }

  function _data(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.normalizarData(valor, campo);
  }

  function _auditarSeguro(evento) {
    try {
      OBRAFLOW.Auditoria.registrarSucesso(evento);
      return true;
    } catch (e) {
      return false;
    }
  }

  function _invalidarDashboard() {
    try { OBRAFLOW.Dashboard.invalidarCache(); } catch (e) { /* cache é otimização */ }
  }

  function _chave(dados) {
    var chave = dados && dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    if (!chave) {
      throw _erroValidacao('A operação exige chave_idempotencia para proteger contra reenvio duplicado.', { campo: 'chave_idempotencia' });
    }
    return chave;
  }

  function _repetidaSeConcluida(chave) {
    var existente = OBRAFLOW.Transacao.obterOperacaoPorChave(chave);
    if (existente && existente.status === 'CONCLUIDA') {
      var resultado = OBRAFLOW.Util.clonarProfundo(existente.resultado_json || {});
      resultado.repetida = true;
      resultado.operacao_id = existente.operacao_id;
      return resultado;
    }
    return null;
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _exigirContas(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_CONTAS, acao, { modulo_id: MODULO_CONTAS_ID, usuario_id: sessao.usuario_id });
  }

  /**
   * Recebimento (operação física): "editar" em Compras, ou
   * "visualizar" em Compras + "criar" em Estoque (Operacional recebe
   * por quantidade, sem valores — PEN-03; matriz TAR-05).
   */
  function _exigirRecebimento(sessao) {
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar')) return true;
    _exigir(sessao, 'visualizar');
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_ESTOQUE, 'criar', { modulo_id: 'MOD-05', usuario_id: sessao.usuario_id });
  }

  function _filtrar(sessao, registro) {
    return OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, MODULO, registro);
  }

  function _proximoIdNumerico(tabela, campoPk, padrao, prefixo, largura) {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
      var m = padrao.exec(String(r[campoPk] || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador(tabela, maximo, prefixo);
    return OBRAFLOW.Db.gerarProximoId(tabela, prefixo, largura);
  }

  function _proximaCompraId() {
    return _proximoIdNumerico('Compras', 'compra_id', /^COMP-(\d+)$/, 'COMP', 6);
  }

  function _proximoItemId() {
    return _proximoIdNumerico('Itens_Compra', 'item_compra_id', /^ICOMP-(\d+)$/, 'ICOMP', 6);
  }

  function _proximaContaId() {
    return _proximoIdNumerico('Contas_a_Pagar', 'conta_pagar_id', /^CPAG-(\d+)$/, 'CPAG', 6);
  }

  function _proximoPagamentoId() {
    return _proximoIdNumerico('Pagamentos', 'pagamento_id', /^PAG-(\d+)$/, 'PAG', 6);
  }

  function _proximaMovimentacaoCaixaId() {
    return _proximoIdNumerico('Movimentacoes_Caixa', 'movimentacao_caixa_id', /^CXM-(\d+)$/, 'CXM', 6);
  }

  function _numeroCompra(dataPedido) {
    var ano = dataPedido.getFullYear();
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Compras').forEach(function (c) {
      var m = /^PC-(\d{4})-(\d+)$/.exec(String(c.numero_compra || ''));
      if (m && parseInt(m[1], 10) === ano) maximo = Math.max(maximo, parseInt(m[2], 10));
    });
    return 'PC-' + ano + '-' + OBRAFLOW.Util.preencherZeros(maximo + 1, 4);
  }

  function _numeroDocumentoBase(dataEmissao) {
    var ano = dataEmissao.getFullYear();
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Contas_a_Pagar').forEach(function (c) {
      var m = /^NF-(\d{4})-(\d{4})/.exec(String(c.numero_documento || ''));
      if (m && parseInt(m[1], 10) === ano) maximo = Math.max(maximo, parseInt(m[2], 10));
    });
    return 'NF-' + ano + '-' + OBRAFLOW.Util.preencherZeros(maximo + 1, 4);
  }

  function _somarDias(data, dias) {
    return new Date(data.getFullYear(), data.getMonth(), data.getDate() + dias);
  }

  function _dataIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    try {
      return OBRAFLOW.Util.formatarDataIso(valor);
    } catch (e) {
      return String(valor);
    }
  }

  // ---------- leitura e derivações ----------

  function _compra(compraId) {
    var id = _texto({ compra_id: compraId }, 'compra_id', true, 30);
    var compra = OBRAFLOW.Db.obterPorId('Compras', id);
    if (!compra) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Compra não encontrada: ' + id, { campo: 'compra_id', valor: id });
    }
    return compra;
  }

  function _itensDaCompra(compraId) {
    return OBRAFLOW.Db.lerTabela('Itens_Compra').filter(function (i) {
      return String(i.compra_id) === String(compraId);
    }).sort(function (a, b) {
      return String(a.item_compra_id) < String(b.item_compra_id) ? -1 : 1;
    });
  }

  function _contasDaCompra(compraId) {
    return OBRAFLOW.Db.lerTabela('Contas_a_Pagar').filter(function (c) {
      return String(c.compra_id) === String(compraId);
    }).sort(function (a, b) {
      return String(a.conta_pagar_id) < String(b.conta_pagar_id) ? -1 : 1;
    });
  }

  function _pagamentosPorConta() {
    var mapa = {};
    OBRAFLOW.Db.lerTabela('Pagamentos').forEach(function (p) {
      var id = String(p.conta_pagar_id);
      mapa[id] = mapa[id] || [];
      mapa[id].push(p);
    });
    Object.keys(mapa).forEach(function (id) {
      mapa[id].sort(function (a, b) { return String(a.pagamento_id) < String(b.pagamento_id) ? -1 : 1; });
    });
    return mapa;
  }

  /**
   * Itens que compõem os totais: itens cancelados por edição (compra
   * Pendente, sem recebimento) saem dos totais; depois do primeiro
   * recebimento — e na compra Cancelada histórica — todos os itens
   * contam (o cabeçalho TAR-04/TAR-04B inclui os cancelados e o
   * faturado CB-13 usa o líquido total original).
   */
  function _itensParaTotais(compra, itens) {
    var incluirCancelados = String(compra.status_compra) === 'Cancelada' || !!compra.data_recebimento;
    return incluirCancelados ? itens : itens.filter(function (i) { return String(i.status_item) !== 'Cancelado'; });
  }

  /** Totais CB-01/CB-02 recalculados dos itens (nunca do gravado). */
  function _totaisCompra(compra, itens) {
    var calculo = OBRAFLOW.Calculos.calcularTotalCompra({
      frete: Number(compra.frete) || 0,
      itens: _itensParaTotais(compra, itens).map(function (i) {
        return {
          item_compra_id: i.item_compra_id,
          produto_id: i.produto_id,
          quantidade_pedida: Number(i.quantidade_pedida) || 0,
          quantidade_recebida: Number(i.quantidade_recebida) || 0,
          custo_unitario: Number(i.custo_unitario) || 0,
          desconto_item: Number(i.desconto_item) || 0,
          fator_conversao_compra_estoque: Number(i.fator_conversao) || 1
        };
      })
    });
    var porItem = {};
    calculo.itens.forEach(function (ci) { porItem[String(ci.item_compra_id)] = ci; });
    return { calculo: calculo, porItem: porItem };
  }

  /**
   * Líquidos para o CB-13 (semântica TAR-04/TAR-04B, ao centavo):
   * líquido do item = round2(pedida × custo − desconto_item);
   * líquido recebido do item = round2(recebida × custo −
   * desconto_item × recebida/pedida); os líquidos da compra são as
   * somas dos líquidos de item já arredondados. Faturado =
   * round2(valor_total × líquido_recebido / líquido_total).
   */
  function _liquidosCompra(compra, itens) {
    var liquidoTotal = 0;
    var liquidoRecebido = 0;
    _itensParaTotais(compra, itens).forEach(function (i) {
      var pedida = Number(i.quantidade_pedida) || 0;
      var recebida = Number(i.quantidade_recebida) || 0;
      var custo = Number(i.custo_unitario) || 0;
      var desconto = Number(i.desconto_item) || 0;
      liquidoTotal += OBRAFLOW.Util.round2(pedida * custo - desconto);
      if (pedida > 0 && recebida > 0) {
        liquidoRecebido += OBRAFLOW.Util.round2(recebida * custo - desconto * recebida / pedida);
      }
    });
    return {
      liquido_total: OBRAFLOW.Util.round2(liquidoTotal),
      liquido_recebido_acumulado: OBRAFLOW.Util.round2(liquidoRecebido)
    };
  }

  function _statusItemDerivado(item, itens) {
    if (String(item.status_item) === 'Cancelado') return 'Cancelado';
    var pedida = Number(item.quantidade_pedida) || 0;
    var recebida = Number(item.quantidade_recebida) || 0;
    if (recebida >= pedida && pedida > 0) return 'Recebido';
    if (recebida > 0) return 'Recebido parcialmente';
    var algumRecebido = itens.some(function (i) {
      return String(i.status_item) !== 'Cancelado' && (Number(i.quantidade_recebida) || 0) > 0;
    });
    return algumRecebido ? 'Pendente' : 'Aguardando recebimento';
  }

  function _statusCompraDerivado(itens) {
    var ativos = itens.filter(function (i) { return String(i.status_item) !== 'Cancelado'; });
    if (!ativos.length) return 'Cancelada';
    var pedida = 0;
    var recebida = 0;
    ativos.forEach(function (i) {
      pedida += Number(i.quantidade_pedida) || 0;
      recebida += Number(i.quantidade_recebida) || 0;
    });
    if (recebida >= pedida && pedida > 0) return 'Recebida';
    if (recebida > 0) return 'Parcialmente recebida';
    return 'Pendente';
  }

  function _saldoConta(conta, pagamentos, referencia) {
    return OBRAFLOW.Calculos.calcularSaldoConta({
      valor_original: Number(conta.valor_original) || 0,
      desconto: Number(conta.desconto) || 0,
      pagamentos: (pagamentos || []).filter(function (p) {
        // F12: pagamento estornado não baixa a conta (o estorno é o
        // evento documentado que reabre o saldo; a baixa original
        // permanece visível com status Estornado).
        return String(p.status_pagamento) !== 'Estornado';
      }).map(function (p) {
        return { valor_pago: Number(p.valor_pago) || 0, data_pagamento: p.data_pagamento };
      }),
      data_vencimento: conta.data_vencimento,
      data_referencia: referencia,
      tipo_conta: 'PAGAR',
      // Corte histórico TAR-04/06: conta paga pelo atualizado gravado
      // permanece quitada (TAR04-P02); em aberto, encargos dinâmicos.
      juros_gravado: Number(conta.juros) || 0,
      multa_gravado: Number(conta.multa) || 0
    });
  }

  function _resumoConta(conta, pagamentos, referencia) {
    var saldo = _saldoConta(conta, pagamentos, referencia);
    var status = OBRAFLOW.Calculos.derivarStatusConta(saldo);
    return {
      conta_pagar_id: conta.conta_pagar_id,
      compra_id: conta.compra_id,
      fornecedor_id: conta.fornecedor_id,
      descricao: conta.descricao,
      numero_documento: conta.numero_documento,
      data_emissao: _dataIso(conta.data_emissao),
      data_vencimento: _dataIso(conta.data_vencimento),
      valor_original: saldo.valor_original,
      desconto: saldo.desconto,
      multa: saldo.multa,
      juros: saldo.juros,
      valor_atualizado: saldo.valor_atualizado,
      total_pago: saldo.total_pago,
      saldo: saldo.saldo,
      dias_atraso: saldo.dias_atraso,
      status_conta: status.status_conta,
      status_conta_gravado: conta.status_conta,
      pagamentos: (pagamentos || []).length,
      observacoes: conta.observacoes
    };
  }

  function _resumoItem(sessao, item, itens, porItem) {
    var calculado = porItem[String(item.item_compra_id)] || {};
    var resumo = {
      item_compra_id: item.item_compra_id,
      compra_id: item.compra_id,
      produto_id: item.produto_id,
      sku: item.sku,
      quantidade_pedida: Number(item.quantidade_pedida) || 0,
      quantidade_recebida: Number(item.quantidade_recebida) || 0,
      quantidade_pendente: OBRAFLOW.Util.roundQuantidade((Number(item.quantidade_pedida) || 0) - (Number(item.quantidade_recebida) || 0)),
      unidade_compra: item.unidade_compra,
      fator_conversao: Number(item.fator_conversao) || 0,
      quantidade_estoque: calculado.quantidade_estoque !== undefined ? calculado.quantidade_estoque
        : OBRAFLOW.Util.roundQuantidade((Number(item.quantidade_recebida) || 0) * (Number(item.fator_conversao) || 0)),
      custo_unitario: Number(item.custo_unitario) || 0,
      desconto_item: Number(item.desconto_item) || 0,
      valor_total_item: calculado.valor_total_item,
      status_item: _statusItemDerivado(item, itens),
      status_item_gravado: item.status_item,
      observacoes: item.observacoes
    };
    return _filtrar(sessao, resumo);
  }

  function _resumoCompra(sessao, compra, itens, totais, contasResumo) {
    var calculo = totais.calculo;
    var liquidos = _liquidosCompra(compra, itens);
    var faturado = OBRAFLOW.Calculos.gerarContasPagar({
      valor_total: calculo.valor_total,
      liquido_total: liquidos.liquido_total,
      liquido_recebido_acumulado: liquidos.liquido_recebido_acumulado,
      ja_faturado: 0,
      condicao_pagamento: compra.condicao_pagamento,
      data_emissao: compra.data_recebimento || compra.data_pedido
    });
    var resumo = {
      compra_id: compra.compra_id,
      fornecedor_id: compra.fornecedor_id,
      numero_compra: compra.numero_compra,
      data_pedido: _dataIso(compra.data_pedido),
      data_prevista_entrega: _dataIso(compra.data_prevista_entrega),
      data_recebimento: _dataIso(compra.data_recebimento),
      status_compra: _statusCompraDerivado(itens),
      status_compra_gravado: compra.status_compra,
      condicao_pagamento: compra.condicao_pagamento,
      forma_pagamento: compra.forma_pagamento,
      valor_produtos: calculo.valor_produtos,
      desconto: calculo.desconto,
      frete: calculo.frete,
      valor_total: calculo.valor_total,
      valor_faturado: faturado.valor_faturado_acumulado,
      percentual_recebido: faturado.percentual_recebido,
      itens: itens.length,
      observacoes: compra.observacoes
    };
    // Saldo de contas só para quem pode ver Contas a Pagar (MOD-09):
    // sem esta porta, o Operacional (Compras por quantidade, PEN-03)
    // veria valores financeiros na listagem/detalhe da compra.
    if (contasResumo && OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar')) {
      resumo.contas = contasResumo.length;
      resumo.saldo_contas = OBRAFLOW.Util.round2(contasResumo.reduce(function (acc, c) { return acc + (c.saldo > 0 ? c.saldo : 0); }, 0));
    }
    return _filtrar(sessao, resumo);
  }

  function _resolverFormaId(textoForma) {
    var texto = String(textoForma || '').trim();
    if (!texto) return null;
    var sinonimos = OBRAFLOW.Db.lerTabela('Formas_Pagamento_Sinonimos');
    for (var i = 0; i < sinonimos.length; i++) {
      if (String(sinonimos[i].texto_original) === texto && String(sinonimos[i].status_mapeamento) === 'MAPEADO' && sinonimos[i].forma_pagamento_id) {
        return sinonimos[i].forma_pagamento_id;
      }
    }
    var formas = OBRAFLOW.Db.lerTabela('Formas_Pagamento');
    for (var j = 0; j < formas.length; j++) {
      if (String(formas[j].forma_pagamento) === texto) return formas[j].forma_pagamento_id;
    }
    return null;
  }

  function _resolverCondicaoId(descricao) {
    var texto = String(descricao || '').trim();
    var condicoes = OBRAFLOW.Db.lerTabela('Condicoes_Pagamento');
    for (var i = 0; i < condicoes.length; i++) {
      if (String(condicoes[i].descricao) === texto || String(condicoes[i].texto_original || '') === texto) {
        return condicoes[i].condicao_pagamento_id;
      }
    }
    return null;
  }

  // ---------- consultas ----------

  function catalogo(sessao) {
    registrarExtensaoF09();
    _exigir(sessao, 'visualizar');
    var fornecedores = OBRAFLOW.Db.lerTabela('Fornecedores')
      .filter(function (f) { return ['Ativo', 'Ativo na simulação'].indexOf(String(f.status)) !== -1; })
      .map(function (f) {
        return {
          fornecedor_id: f.fornecedor_id,
          nome_fantasia_ficticio: f.nome_fantasia_ficticio,
          razao_social_ficticia: f.razao_social_ficticia,
          condicao_pagamento_simulada: f.condicao_pagamento_simulada,
          prazo_entrega_dias_simulado: Number(f.prazo_entrega_dias_simulado) || 0
        };
      })
      .sort(function (a, b) { return String(a.fornecedor_id) < String(b.fornecedor_id) ? -1 : 1; });
    var produtosPorId = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtosPorId[String(p.produto_id)] = p; });
    var produtos = OBRAFLOW.Db.lerTabela('Produto_Fornecedor').map(function (r) {
      var produto = produtosPorId[String(r.produto_id)] || {};
      return _filtrar(sessao, {
        produto_id: r.produto_id,
        sku: r.sku,
        produto: produto.produto || '',
        status: produto.status || '',
        categoria_id: produto.categoria_id || '',
        unidade_compra: r.unidade_compra,
        fator_conversao_compra_estoque: Number(produto.fator_conversao_compra_estoque) || 0,
        fornecedor_principal_id: r.fornecedor_principal_id,
        fornecedor_alternativo_id: r.fornecedor_alternativo_id || '',
        custo_referencia: Number(r['custo_compra_simulado_R$']) || 0,
        prazo_entrega_dias: Number(r.prazo_entrega_dias_simulado) || 0
      });
    }).sort(function (a, b) { return String(a.produto_id) < String(b.produto_id) ? -1 : 1; });
    var condicoes = OBRAFLOW.Db.lerTabela('Condicoes_Pagamento')
      .filter(function (c) { return String(c.status_condicao || 'Ativa') === 'Ativa'; })
      .map(function (c) { return c.descricao; });
    ['À vista', '7 dias', '14 dias', '21 dias', '28 dias', 'Parcelado 2x (14/28 dias)', 'Parcelado 3x (30/60/90 dias)'].forEach(function (c) {
      if (condicoes.indexOf(c) === -1) condicoes.push(c);
    });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar'),
        aprovar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar'),
        receber: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar') ||
          (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar') &&
            OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_ESTOQUE, 'criar')),
        contas_visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar'),
        contas_criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'criar'),
        valores_visiveis: sessao.perfil_acesso === 'Proprietário',
        cmp_visivel: sessao.perfil_acesso === 'Proprietário'
      },
      fornecedores: fornecedores,
      produtos: produtos,
      condicoes_pagamento: condicoes,
      formas_pagamento_compra: FORMAS_COMPRA.slice(),
      formas_pagamento: FORMAS_PAGAMENTO.slice(),
      contas_origem: CONTAS_ORIGEM.slice(),
      status_compra: STATUS_COMPRA.slice(),
      status_conta: STATUS_CONTA.slice(),
      aviso: 'Totais, saldos e status são recalculados pelo backend (CB-01/02/13/15/16/17). CMP/valorização (CB-10/11) só para o Proprietário, com a premissa do estoque inicial sinalizada.'
    };
  }

  function resumo(sessao, opcoes) {
    registrarExtensaoF09();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var compras = OBRAFLOW.Db.lerTabela('Compras');
    var itensPorCompra = {};
    OBRAFLOW.Db.lerTabela('Itens_Compra').forEach(function (i) {
      var id = String(i.compra_id);
      itensPorCompra[id] = itensPorCompra[id] || [];
      itensPorCompra[id].push(i);
    });
    var porStatus = {};
    var valorTotal = 0;
    var valorFaturado = 0;
    var pendentesRecebimento = [];
    compras.forEach(function (compra) {
      var itens = itensPorCompra[String(compra.compra_id)] || [];
      var status = _statusCompraDerivado(itens);
      porStatus[status] = (porStatus[status] || 0) + 1;
      if (status !== 'Cancelada') {
        var totais = _totaisCompra(compra, itens);
        valorTotal += totais.calculo.valor_total;
        var liquidos = _liquidosCompra(compra, itens);
        var faturado = OBRAFLOW.Calculos.gerarContasPagar({
          valor_total: totais.calculo.valor_total,
          liquido_total: liquidos.liquido_total,
          liquido_recebido_acumulado: liquidos.liquido_recebido_acumulado,
          ja_faturado: 0,
          condicao_pagamento: compra.condicao_pagamento,
          data_emissao: compra.data_recebimento || compra.data_pedido
        });
        valorFaturado += faturado.valor_faturado_acumulado;
        if (status === 'Pendente' || status === 'Parcialmente recebida') {
          pendentesRecebimento.push({
            compra_id: compra.compra_id, numero_compra: compra.numero_compra,
            fornecedor_id: compra.fornecedor_id, status_compra: status,
            percentual_recebido: faturado.percentual_recebido,
            data_prevista_entrega: _dataIso(compra.data_prevista_entrega)
          });
        }
      }
    });
    var saida = {
      compras_total: compras.length,
      por_status: porStatus,
      pendentes_recebimento: { quantidade: pendentesRecebimento.length, lista: pendentesRecebimento },
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      aviso: 'Status derivados das quantidades; valores recalculados (CB-01/02/13). Parcial fatura só o recebido.'
    };
    if (sessao.perfil_acesso === 'Proprietário') {
      saida.valor_total_compras = OBRAFLOW.Util.round2(valorTotal);
      saida.valor_faturado = OBRAFLOW.Util.round2(valorFaturado);
      saida.valor_nao_faturado = OBRAFLOW.Util.round2(valorTotal - valorFaturado);
    }
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar')) {
      var pagamentos = _pagamentosPorConta();
      var saldoAberto = 0;
      var saldoVencido = 0;
      var contasAbertas = 0;
      var contasVencidas = 0;
      OBRAFLOW.Db.lerTabela('Contas_a_Pagar').forEach(function (conta) {
        var saldo = _saldoConta(conta, pagamentos[String(conta.conta_pagar_id)], referencia);
        if (saldo.saldo > 0) {
          saldoAberto += saldo.saldo;
          contasAbertas++;
          if (saldo.vencida) {
            saldoVencido += saldo.saldo;
            contasVencidas++;
          }
        }
      });
      saida.contas_a_pagar = {
        saldo_aberto: OBRAFLOW.Util.round2(saldoAberto),
        saldo_vencido: OBRAFLOW.Util.round2(saldoVencido),
        contas_abertas: contasAbertas,
        contas_vencidas: contasVencidas,
        fonte: 'Contas_a_Pagar + Pagamentos com encargos dinâmicos (CB-15/17) até a data de referência.'
      };
    }
    return saida;
  }

  function listarCompras(sessao, opcoes) {
    registrarExtensaoF09();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var ordenarPor = String(opcoes.ordenar_por || 'data_pedido');
    if (['data_pedido', 'numero_compra', 'compra_id', 'valor_total'].indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor });
    }
    var ordem = String(opcoes.ordem || 'desc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('A ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: opcoes.ordem });
    }
    var statusFiltro = opcoes.status_compra ? String(opcoes.status_compra) : '';
    if (statusFiltro && STATUS_COMPRA.indexOf(statusFiltro) === -1) {
      throw _erroValidacao('Status de compra inválido: ' + statusFiltro, { campo: 'status_compra', dominio: STATUS_COMPRA.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var pagamentos = _pagamentosPorConta();
    var resumos = OBRAFLOW.Db.lerTabela('Compras').map(function (compra) {
      var itens = _itensDaCompra(compra.compra_id);
      var totais = _totaisCompra(compra, itens);
      var contasResumo = _contasDaCompra(compra.compra_id).map(function (conta) {
        return _resumoConta(conta, pagamentos[String(conta.conta_pagar_id)], referencia);
      });
      var resumoCompra = _resumoCompra(sessao, compra, itens, totais, contasResumo);
      resumoCompra._valor_ordenacao = totais.calculo.valor_total;
      return resumoCompra;
    }).filter(function (resumoCompra) {
      if (statusFiltro && resumoCompra.status_compra !== statusFiltro) return false;
      if (opcoes.fornecedor_id && String(resumoCompra.fornecedor_id) !== String(opcoes.fornecedor_id)) return false;
      if (busca) {
        var texto = _normalizar([resumoCompra.compra_id, resumoCompra.numero_compra, resumoCompra.fornecedor_id, resumoCompra.status_compra].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      var comparacao;
      if (ordenarPor === 'valor_total') comparacao = a._valor_ordenacao - b._valor_ordenacao;
      else {
        var va = _normalizar(a[ordenarPor]);
        var vb = _normalizar(b[ordenarPor]);
        comparacao = va < vb ? -1 : (va > vb ? 1 : 0);
      }
      if (comparacao === 0) comparacao = String(a.compra_id) < String(b.compra_id) ? -1 : 1;
      return ordem === 'desc' ? -comparacao : comparacao;
    });
    var total = resumos.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    var itensPagina = resumos.slice(inicio, inicio + tamanho).map(function (r) {
      var copia = OBRAFLOW.Util.clonarProfundo(r);
      delete copia._valor_ordenacao;
      return copia;
    });
    return {
      total: total, pagina: pagina, tamanho: tamanho, paginas: paginas,
      pagina_ajustada: paginaAjustada, ordenar_por: ordenarPor, ordem: ordem,
      busca: opcoes.busca || '', itens: itensPagina
    };
  }

  function detalheCompra(sessao, compraId, opcoes) {
    registrarExtensaoF09();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var compra = _compra(compraId);
    var itens = _itensDaCompra(compra.compra_id);
    var totais = _totaisCompra(compra, itens);
    var pagamentos = _pagamentosPorConta();
    var contas = _contasDaCompra(compra.compra_id).map(function (conta) {
      return _resumoConta(conta, pagamentos[String(conta.conta_pagar_id)], referencia);
    });
    var detalhe = {
      compra: _resumoCompra(sessao, compra, itens, totais, contas),
      itens: itens.map(function (item) { return _resumoItem(sessao, item, itens, totais.porItem); }),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar')) {
      detalhe.contas = contas;
      detalhe.pagamentos = [];
      contas.forEach(function (contaResumo) {
        (pagamentos[String(contaResumo.conta_pagar_id)] || []).forEach(function (p) {
          detalhe.pagamentos.push(_resumoPagamento(p));
        });
      });
    }
    return detalhe;
  }

  function _resumoPagamento(pagamento) {
    return {
      pagamento_id: pagamento.pagamento_id,
      conta_pagar_id: pagamento.conta_pagar_id,
      fornecedor_id: pagamento.fornecedor_id,
      data_pagamento: _dataIso(pagamento.data_pagamento),
      valor_pago: Number(pagamento.valor_pago) || 0,
      forma_pagamento: pagamento.forma_pagamento,
      conta_origem: pagamento.conta_origem,
      comprovante_referencia: pagamento.comprovante_referencia,
      status_pagamento: pagamento.status_pagamento,
      observacoes: pagamento.observacoes
    };
  }

  function listarContas(sessao, opcoes) {
    registrarExtensaoF09();
    _exigirContas(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var statusFiltro = opcoes.status_conta ? String(opcoes.status_conta) : '';
    if (statusFiltro && STATUS_CONTA.indexOf(statusFiltro) === -1) {
      throw _erroValidacao('Status de conta inválido: ' + statusFiltro, { campo: 'status_conta', dominio: STATUS_CONTA.slice() });
    }
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var busca = _normalizar(opcoes.busca || '');
    var pagamentos = _pagamentosPorConta();
    var resumos = OBRAFLOW.Db.lerTabela('Contas_a_Pagar').map(function (conta) {
      return _resumoConta(conta, pagamentos[String(conta.conta_pagar_id)], referencia);
    }).filter(function (resumoConta) {
      if (statusFiltro && resumoConta.status_conta !== statusFiltro) return false;
      if (opcoes.fornecedor_id && String(resumoConta.fornecedor_id) !== String(opcoes.fornecedor_id)) return false;
      if (opcoes.compra_id && String(resumoConta.compra_id) !== String(opcoes.compra_id)) return false;
      if (opcoes.somente_abertas && !(resumoConta.saldo > 0)) return false;
      if (busca) {
        var texto = _normalizar([resumoConta.conta_pagar_id, resumoConta.numero_documento, resumoConta.compra_id, resumoConta.fornecedor_id, resumoConta.descricao].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      if (a.data_vencimento !== b.data_vencimento) return a.data_vencimento < b.data_vencimento ? -1 : 1;
      return String(a.conta_pagar_id) < String(b.conta_pagar_id) ? -1 : 1;
    });
    var total = resumos.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    return {
      total: total, pagina: pagina, tamanho: tamanho, paginas: paginas,
      pagina_ajustada: paginaAjustada, data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      itens: resumos.slice(inicio, inicio + tamanho)
    };
  }

  function detalheConta(sessao, contaId, opcoes) {
    registrarExtensaoF09();
    _exigirContas(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var id = _texto({ conta_pagar_id: contaId }, 'conta_pagar_id', true, 30);
    var conta = OBRAFLOW.Db.obterPorId('Contas_a_Pagar', id);
    if (!conta) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Conta a pagar não encontrada: ' + id, { campo: 'conta_pagar_id', valor: id });
    }
    var pagamentos = _pagamentosPorConta()[String(id)] || [];
    return {
      conta: _resumoConta(conta, pagamentos, referencia),
      pagamentos: pagamentos.map(_resumoPagamento),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
  }

  // ---------- escritas: compra ----------

  function _validarItensCompra(fornecedorId, itensDados) {
    if (!Array.isArray(itensDados) || !itensDados.length) {
      throw _erroValidacao('A compra deve possuir ao menos um item.', { campo: 'itens' });
    }
    var vistos = {};
    return itensDados.map(function (itemDados, indice) {
      itemDados = itemDados || {};
      var produtoId = _texto(itemDados, 'produto_id', true, 30);
      if (vistos[produtoId]) {
        throw _erroValidacao('Produto repetido nos itens da compra: ' + produtoId + '. Some as quantidades em um único item.', { campo: 'itens', indice: indice, produto_id: produtoId });
      }
      vistos[produtoId] = true;
      var validacao = OBRAFLOW.Fornecedores.validarFornecedorParaCompra(fornecedorId, produtoId);
      var produto = validacao.produto;
      if (produto.status !== 'Ativo') {
        throw _erroValidacao('Produto inativo não pode ser comprado: ' + produtoId, { campo: 'produto_id', valor: produtoId, status: produto.status });
      }
      var quantidade = _inteiro(itemDados, 'quantidade_pedida', true);
      if (!(quantidade > 0)) {
        throw _erroValidacao('A quantidade pedida deve ser maior que zero.', { campo: 'quantidade_pedida', indice: indice, valor: quantidade });
      }
      var custoPadrao = Number(validacao.relacao['custo_compra_simulado_R$']) || 0;
      var custo = _decimal(itemDados, 'custo_unitario', false, OBRAFLOW.Util.round2(custoPadrao));
      if (!(custo > 0)) {
        throw _erroValidacao('O custo unitário deve ser maior que zero.', { campo: 'custo_unitario', indice: indice, valor: custo });
      }
      var desconto = _decimal(itemDados, 'desconto_item', false, 0);
      return {
        item_compra_id: itemDados.item_compra_id ? String(itemDados.item_compra_id).trim() : '',
        produto: produto,
        relacao: validacao.relacao,
        quantidade_pedida: quantidade,
        custo_unitario: custo,
        desconto_item: desconto,
        observacoes: _texto(itemDados, 'observacoes', false, 500)
      };
    });
  }

  function _verificarAlcadaDesconto(sessao, dados, calculo) {
    var pct = calculo.valor_produtos > 0 ? OBRAFLOW.Util.roundCasas(calculo.desconto / calculo.valor_produtos * 100, 4) : 0;
    var alcada = OBRAFLOW.Permissoes.verificarAlcada(sessao, 'desconto', {
      desconto_pct: pct,
      criador_id: sessao.usuario_id,
      aprovador_id: dados.aprovador_id ? String(dados.aprovador_id).trim() : '',
      modulo: MODULO
    });
    if (alcada.exige_aprovacao && !alcada.aprovado) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', alcada.motivo,
        { desconto_pct: pct, limite: OBRAFLOW.Permissoes.limiteDescontoAlcada(), modulo: MODULO });
    }
    return { desconto_pct: pct, alcada: alcada };
  }

  function _cabecalhoCompra(sessao, dados, fornecedor, itensValidados) {
    var dataPedido = _data(dados, 'data_pedido', false, new Date());
    var prazoMaximo = 0;
    itensValidados.forEach(function (item) {
      prazoMaximo = Math.max(prazoMaximo, Number(item.relacao.prazo_entrega_dias_simulado) || 0);
    });
    if (!prazoMaximo) prazoMaximo = Number(fornecedor.prazo_entrega_dias_simulado) || 0;
    var dataPrevista = _data(dados, 'data_prevista_entrega', false, _somarDias(dataPedido, prazoMaximo));
    if (dataPrevista.getTime() < dataPedido.getTime()) {
      throw _erroValidacao('A data prevista de entrega não pode ser anterior à data do pedido.', { campo: 'data_prevista_entrega' });
    }
    var condicao = _texto(dados, 'condicao_pagamento', false, 60) || String(fornecedor.condicao_pagamento_simulada || '').trim();
    if (!condicao) {
      throw _erroValidacao('Informe a condição de pagamento da compra.', { campo: 'condicao_pagamento' });
    }
    OBRAFLOW.Calculos.planoParcelasCondicao(condicao);
    var forma = _texto(dados, 'forma_pagamento', false, 60) || 'Boleto bancário';
    if (FORMAS_COMPRA.indexOf(forma) === -1) {
      throw _erroValidacao('Forma de pagamento da compra inválida: ' + forma, { campo: 'forma_pagamento', dominio: FORMAS_COMPRA.slice() });
    }
    var frete = _inteiro(dados, 'frete', false, 0);
    if (frete < 0) {
      throw _erroValidacao('O frete não pode ser negativo.', { campo: 'frete', valor: frete });
    }
    return {
      data_pedido: dataPedido,
      data_prevista_entrega: dataPrevista,
      condicao_pagamento: condicao,
      forma_pagamento: forma,
      frete: frete,
      observacoes: _texto(dados, 'observacoes', false, 500) || 'Compra registrada no ObraFlow (F09).'
    };
  }

  /**
   * Cria a compra (confirmação CB-01/CB-02): grava Compra + Itens com
   * status Pendente/Aguardando recebimento. Não gera entrada de
   * estoque nem contas — isso é do recebimento. Exige "criar" em
   * Compras. dados: { fornecedor_id, data_pedido?,
   * data_prevista_entrega?, condicao_pagamento?, forma_pagamento?,
   * frete?, observacoes?, aprovador_id?, itens: [{ produto_id,
   * quantidade_pedida, custo_unitario?, desconto_item? }],
   * chave_idempotencia }.
   */
  function criarCompra(sessao, dados) {
    registrarExtensaoF09();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var fornecedorId = _texto(dados, 'fornecedor_id', true, 30);
    var fornecedor = OBRAFLOW.Db.obterPorId('Fornecedores', fornecedorId);
    if (!fornecedor) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Fornecedor não encontrado: ' + fornecedorId, { campo: 'fornecedor_id', valor: fornecedorId });
    }
    if (['Ativo', 'Ativo na simulação'].indexOf(String(fornecedor.status)) === -1) {
      throw _erroValidacao('Fornecedor inativo não recebe compras novas: ' + fornecedorId, { campo: 'fornecedor_id', valor: fornecedorId, status: fornecedor.status });
    }
    var itensValidados = _validarItensCompra(fornecedorId, dados.itens);
    var cabecalho = _cabecalhoCompra(sessao, dados, fornecedor, itensValidados);
    var calculo = OBRAFLOW.Calculos.calcularTotalCompra({
      frete: cabecalho.frete,
      itens: itensValidados.map(function (item) {
        return {
          produto_id: item.produto.produto_id,
          quantidade_pedida: item.quantidade_pedida,
          custo_unitario: item.custo_unitario,
          desconto_item: item.desconto_item,
          fator_conversao_compra_estoque: Number(item.produto.fator_conversao_compra_estoque) || 1
        };
      })
    });
    var alcadaInfo = _verificarAlcadaDesconto(sessao, dados, calculo);
    var transacao = OBRAFLOW.Transacao.executar('COMPRA_CRIAR', chave, function (ctx) {
      var agora = new Date();
      var compra = OBRAFLOW.Db.inserir('Compras', {
        compra_id: _proximaCompraId(),
        fornecedor_id: fornecedorId,
        numero_compra: _numeroCompra(cabecalho.data_pedido),
        data_pedido: cabecalho.data_pedido,
        data_prevista_entrega: cabecalho.data_prevista_entrega,
        data_recebimento: null,
        status_compra: 'Pendente',
        condicao_pagamento: cabecalho.condicao_pagamento,
        forma_pagamento: cabecalho.forma_pagamento,
        valor_produtos: calculo.valor_produtos,
        desconto: calculo.desconto,
        frete: calculo.frete,
        valor_total: calculo.valor_total,
        observacoes: cabecalho.observacoes,
        forma_pagamento_id: _resolverFormaId(cabecalho.forma_pagamento),
        condicao_pagamento_id: _resolverCondicaoId(cabecalho.condicao_pagamento),
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var itensInseridos = itensValidados.map(function (item) {
        return OBRAFLOW.Db.inserir('Itens_Compra', {
          item_compra_id: _proximoItemId(),
          compra_id: compra.compra_id,
          produto_id: item.produto.produto_id,
          sku: item.produto.sku,
          quantidade_pedida: item.quantidade_pedida,
          quantidade_recebida: 0,
          unidade_compra: item.produto.unidade_compra,
          fator_conversao: Number(item.produto.fator_conversao_compra_estoque) || 1,
          quantidade_estoque: 0,
          custo_unitario: item.custo_unitario,
          desconto_item: item.desconto_item,
          valor_total_item: OBRAFLOW.Calculos.calcularTotalItemCompra({
            quantidade_pedida: item.quantidade_pedida,
            custo_unitario: item.custo_unitario,
            desconto_item: item.desconto_item,
            fator_conversao_compra_estoque: Number(item.produto.fator_conversao_compra_estoque) || 1
          }).valor_total_item,
          status_item: 'Aguardando recebimento',
          observacoes: item.observacoes || 'Item de compra registrado na F09.',
          criado_em: agora, criado_por: sessao.usuario_id,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'COMPRA_CRIADA',
        entidade: 'Compras', registro_id: compra.compra_id,
        valor_depois: {
          numero_compra: compra.numero_compra, fornecedor_id: fornecedorId,
          valor_total: calculo.valor_total, itens: itensInseridos.length,
          desconto_pct: alcadaInfo.desconto_pct,
          alcada: alcadaInfo.alcada.exige_aprovacao ? alcadaInfo.alcada.motivo : null
        },
        motivo: 'Compra confirmada na F09 (CB-01/CB-02); sem entrada de estoque nem contas até o recebimento.',
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDaCompra(compra.compra_id);
      return {
        compra: _resumoCompra(sessao, compra, itens, _totaisCompra(compra, itens), []),
        itens: itens.map(function (item) { return _resumoItem(sessao, item, itens, _totaisCompra(compra, itens).porItem); }),
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Compras', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Edita uma compra ainda Pendente (sem recebimento e sem contas):
   * cabeçalho e itens. Itens enviados com item_compra_id são
   * atualizados; sem ID, inseridos; itens existentes omitidos são
   * marcados Cancelado (IDs preservados, nada apagado). Exige
   * "editar" em Compras.
   */
  function editarCompra(sessao, compraId, dados) {
    registrarExtensaoF09();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var compra = _compra(compraId);
    var itensAtuais = _itensDaCompra(compra.compra_id);
    if (_statusCompraDerivado(itensAtuais) !== 'Pendente' || _contasDaCompra(compra.compra_id).length) {
      throw _erroValidacao('Só compra Pendente, sem recebimento e sem contas, pode ser editada. Recebimento e cancelamento têm operações próprias.',
        { campo: 'compra_id', valor: compra.compra_id, status_compra: _statusCompraDerivado(itensAtuais) });
    }
    var fornecedorId = _texto(dados, 'fornecedor_id', false, 30) || String(compra.fornecedor_id);
    var fornecedor = OBRAFLOW.Db.obterPorId('Fornecedores', fornecedorId);
    if (!fornecedor) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Fornecedor não encontrado: ' + fornecedorId, { campo: 'fornecedor_id', valor: fornecedorId });
    }
    if (['Ativo', 'Ativo na simulação'].indexOf(String(fornecedor.status)) === -1) {
      throw _erroValidacao('Fornecedor inativo não recebe compras novas: ' + fornecedorId, { campo: 'fornecedor_id', valor: fornecedorId, status: fornecedor.status });
    }
    var itensDados = dados.itens !== undefined ? dados.itens : itensAtuais.filter(function (i) {
      return String(i.status_item) !== 'Cancelado';
    }).map(function (i) {
      return {
        item_compra_id: i.item_compra_id, produto_id: i.produto_id,
        quantidade_pedida: Number(i.quantidade_pedida) || 0,
        custo_unitario: Number(i.custo_unitario) || 0,
        desconto_item: Number(i.desconto_item) || 0
      };
    });
    var itensValidados = _validarItensCompra(fornecedorId, itensDados);
    var dadosCabecalho = {
      data_pedido: dados.data_pedido !== undefined ? dados.data_pedido : compra.data_pedido,
      data_prevista_entrega: dados.data_prevista_entrega !== undefined ? dados.data_prevista_entrega : compra.data_prevista_entrega,
      condicao_pagamento: dados.condicao_pagamento !== undefined ? dados.condicao_pagamento : compra.condicao_pagamento,
      forma_pagamento: dados.forma_pagamento !== undefined ? dados.forma_pagamento : compra.forma_pagamento,
      frete: dados.frete !== undefined ? dados.frete : compra.frete,
      observacoes: dados.observacoes !== undefined ? dados.observacoes : compra.observacoes
    };
    var cabecalho = _cabecalhoCompra(sessao, dadosCabecalho, fornecedor, itensValidados);
    var calculo = OBRAFLOW.Calculos.calcularTotalCompra({
      frete: cabecalho.frete,
      itens: itensValidados.map(function (item) {
        return {
          produto_id: item.produto.produto_id,
          quantidade_pedida: item.quantidade_pedida,
          custo_unitario: item.custo_unitario,
          desconto_item: item.desconto_item,
          fator_conversao_compra_estoque: Number(item.produto.fator_conversao_compra_estoque) || 1
        };
      })
    });
    var alcadaInfo = _verificarAlcadaDesconto(sessao, dados, calculo);
    var transacao = OBRAFLOW.Transacao.executar('COMPRA_EDITAR', chave, function (ctx) {
      var agora = new Date();
      var compraAtual = _compra(compra.compra_id);
      var itensAgora = _itensDaCompra(compra.compra_id);
      if (_statusCompraDerivado(itensAgora) !== 'Pendente' || _contasDaCompra(compra.compra_id).length) {
        throw _erroValidacao('A compra deixou de estar Pendente sem contas: edição bloqueada.', { campo: 'compra_id', valor: compra.compra_id });
      }
      var porId = {};
      itensAgora.forEach(function (i) { porId[String(i.item_compra_id)] = i; });
      var mantidos = {};
      itensValidados.forEach(function (item) {
        var valores = {
          produto_id: item.produto.produto_id,
          sku: item.produto.sku,
          quantidade_pedida: item.quantidade_pedida,
          quantidade_recebida: 0,
          unidade_compra: item.produto.unidade_compra,
          fator_conversao: Number(item.produto.fator_conversao_compra_estoque) || 1,
          quantidade_estoque: 0,
          custo_unitario: item.custo_unitario,
          desconto_item: item.desconto_item,
          valor_total_item: OBRAFLOW.Calculos.calcularTotalItemCompra({
            quantidade_pedida: item.quantidade_pedida,
            custo_unitario: item.custo_unitario,
            desconto_item: item.desconto_item,
            fator_conversao_compra_estoque: Number(item.produto.fator_conversao_compra_estoque) || 1
          }).valor_total_item,
          status_item: 'Aguardando recebimento',
          observacoes: item.observacoes || 'Item de compra registrado na F09.',
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        };
        if (item.item_compra_id && porId[String(item.item_compra_id)]) {
          OBRAFLOW.Db.atualizar('Itens_Compra', item.item_compra_id, valores);
          mantidos[String(item.item_compra_id)] = true;
        } else {
          valores.item_compra_id = _proximoItemId();
          valores.compra_id = compra.compra_id;
          valores.criado_em = agora;
          valores.criado_por = sessao.usuario_id;
          OBRAFLOW.Db.inserir('Itens_Compra', valores);
          mantidos[String(valores.item_compra_id)] = true;
        }
      });
      itensAgora.forEach(function (i) {
        if (!mantidos[String(i.item_compra_id)] && String(i.status_item) !== 'Cancelado') {
          OBRAFLOW.Db.atualizar('Itens_Compra', i.item_compra_id, {
            status_item: 'Cancelado',
            observacoes: 'Item removido na edição da compra (F09); ID preservado.',
            atualizado_em: agora, atualizado_por: sessao.usuario_id
          });
        }
      });
      var compraEditada = OBRAFLOW.Db.atualizar('Compras', compra.compra_id, {
        fornecedor_id: fornecedorId,
        data_pedido: cabecalho.data_pedido,
        data_prevista_entrega: cabecalho.data_prevista_entrega,
        condicao_pagamento: cabecalho.condicao_pagamento,
        forma_pagamento: cabecalho.forma_pagamento,
        valor_produtos: calculo.valor_produtos,
        desconto: calculo.desconto,
        frete: calculo.frete,
        valor_total: calculo.valor_total,
        observacoes: cabecalho.observacoes,
        forma_pagamento_id: _resolverFormaId(cabecalho.forma_pagamento),
        condicao_pagamento_id: _resolverCondicaoId(cabecalho.condicao_pagamento),
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'COMPRA_EDITADA',
        entidade: 'Compras', registro_id: compra.compra_id,
        valor_antes: { valor_total: Number(compraAtual.valor_total) || null, fornecedor_id: compraAtual.fornecedor_id },
        valor_depois: { valor_total: calculo.valor_total, fornecedor_id: fornecedorId, desconto_pct: alcadaInfo.desconto_pct },
        motivo: 'Compra Pendente editada na F09 (totais recalculados CB-01/CB-02).',
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDaCompra(compra.compra_id);
      return {
        compra: _resumoCompra(sessao, compraEditada, itens, _totaisCompra(compraEditada, itens), []),
        itens: itens.map(function (item) { return _resumoItem(sessao, item, itens, _totaisCompra(compraEditada, itens).porItem); }),
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Compras', registro_id: compra.compra_id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- escritas: recebimento ----------

  function _gerarContasDoRecebimento(sessao, compra, itensApos, dataRecebimento, numeroDocumentoInformado, operacaoId) {
    var totais = _totaisCompra(compra, itensApos);
    var liquidos = _liquidosCompra(compra, itensApos);
    var jaFaturado = OBRAFLOW.Util.round2(_contasDaCompra(compra.compra_id).reduce(function (acc, c) {
      return acc + (Number(c.valor_original) || 0);
    }, 0));
    var geracao = OBRAFLOW.Calculos.gerarContasPagar({
      valor_total: totais.calculo.valor_total,
      liquido_total: liquidos.liquido_total,
      liquido_recebido_acumulado: liquidos.liquido_recebido_acumulado,
      ja_faturado: jaFaturado,
      condicao_pagamento: compra.condicao_pagamento,
      data_emissao: dataRecebimento
    });
    var contasGeradas = [];
    if (geracao.valor_faturado_delta > 0) {
      var baseDocumento = numeroDocumentoInformado || _numeroDocumentoBase(dataRecebimento);
      var completa = geracao.percentual_recebido >= 100;
      geracao.parcelas.forEach(function (parcela) {
        var numeroDocumento = geracao.parcelas.length > 1 ? baseDocumento + '-P' + parcela.numero : baseDocumento;
        var descricao = 'Obrigação ref. ' + compra.numero_compra + ' (' + compra.compra_id + ') — ' +
          (completa ? 'Compra recebida' : 'Recebimento parcial (' + geracao.percentual_recebido.toFixed(1) + '%)') +
          ' — Parc. ' + parcela.numero + '/' + parcela.total_parcelas;
        var agora = new Date();
        var conta = OBRAFLOW.Db.inserir('Contas_a_Pagar', {
          conta_pagar_id: _proximaContaId(),
          compra_id: compra.compra_id,
          fornecedor_id: compra.fornecedor_id,
          descricao: descricao,
          numero_documento: numeroDocumento,
          data_emissao: dataRecebimento,
          data_vencimento: OBRAFLOW.Util.normalizarData(parcela.data_vencimento, 'data_vencimento'),
          valor_original: parcela.valor,
          desconto: 0,
          juros: 0,
          multa: 0,
          valor_atualizado: parcela.valor,
          status_conta: 'Pendente',
          observacoes: 'Conta gerada automaticamente no recebimento da compra (F09, CB-13: proporcional ao recebido líquido).',
          criado_em: agora, criado_por: sessao.usuario_id,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        contasGeradas.push(conta);
        _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, operacao: 'CONTA_PAGAR_GERADA',
          entidade: 'Contas_a_Pagar', registro_id: conta.conta_pagar_id,
          valor_depois: {
            compra_id: compra.compra_id, numero_documento: numeroDocumento,
            valor_original: parcela.valor, data_vencimento: parcela.data_vencimento,
            parcela: parcela.numero + '/' + parcela.total_parcelas
          },
          motivo: 'Conta a pagar gerada pelo recebimento da compra (CB-13).',
          operacao_id: operacaoId || ''
        });
      });
    }
    return { geracao: geracao, contas: contasGeradas };
  }

  /**
   * Registra o recebimento (parcial ou total) de itens da compra:
   * atualiza quantidades/status derivados, gera as contas do delta
   * faturado (CB-13) e, em seguida, a entrada de estoque de cada
   * item pela F08 (transação sequencial idempotente). Repetir com a
   * mesma chave não duplica conta nem movimento e conclui entradas
   * pendentes. dados: { itens: [{ item_compra_id,
   * quantidade_recebida (delta) }], data_recebimento?,
   * numero_documento?, observacoes?, chave_idempotencia }.
   */
  function receberCompra(sessao, compraId, dados) {
    registrarExtensaoF09();
    _exigirRecebimento(sessao);
    dados = dados || {};
    var chave = _chave(dados);
    var compra = _compra(compraId);
    if (!Array.isArray(dados.itens) || !dados.itens.length) {
      throw _erroValidacao('O recebimento deve informar ao menos um item.', { campo: 'itens' });
    }
    var dataRecebimento = _data(dados, 'data_recebimento', false, new Date());
    if (dataRecebimento.getTime() < OBRAFLOW.Util.normalizarData(compra.data_pedido, 'data_pedido').getTime()) {
      throw _erroValidacao('A data de recebimento não pode ser anterior à data do pedido.', { campo: 'data_recebimento' });
    }
    var numeroDocumento = _texto(dados, 'numero_documento', false, 40);
    var observacoes = _texto(dados, 'observacoes', false, 500);

    var repetida = _repetidaSeConcluida(chave);
    var resultado;
    if (repetida) {
      resultado = repetida;
    } else {
      var transacao = OBRAFLOW.Transacao.executar('COMPRA_RECEBIMENTO', chave, function (ctx) {
        var compraAgora = _compra(compra.compra_id);
        var itensAgora = _itensDaCompra(compra.compra_id);
        var statusAntes = _statusCompraDerivado(itensAgora);
        if (statusAntes === 'Cancelada') {
          throw _erroValidacao('Compra cancelada não recebe mercadoria nem gera contas.', { campo: 'compra_id', valor: compra.compra_id });
        }
        if (statusAntes === 'Recebida') {
          throw _erroValidacao('A compra já está totalmente recebida: não há saldo a receber.', { campo: 'compra_id', valor: compra.compra_id });
        }
        var porId = {};
        itensAgora.forEach(function (i) { porId[String(i.item_compra_id)] = i; });
        var vistos = {};
        var deltas = dados.itens.map(function (itemDados, indice) {
          itemDados = itemDados || {};
          var itemId = _texto(itemDados, 'item_compra_id', true, 30);
          if (vistos[itemId]) {
            throw _erroValidacao('Item repetido no recebimento: ' + itemId, { campo: 'itens', indice: indice, item_compra_id: itemId });
          }
          vistos[itemId] = true;
          var item = porId[itemId];
          if (!item) {
            throw _erroValidacao('Item não pertence à compra ' + compra.compra_id + ': ' + itemId, { campo: 'item_compra_id', valor: itemId });
          }
          if (String(item.status_item) === 'Cancelado') {
            throw _erroValidacao('Item cancelado não pode ser recebido: ' + itemId, { campo: 'item_compra_id', valor: itemId });
          }
          if (String(item.observacoes || '').indexOf('Saldo pendente cancelado') === 0) {
            throw _erroValidacao('O saldo pendente do item ' + itemId + ' foi cancelado: recebimento bloqueado (cancelamento registrado na F09).',
              { campo: 'item_compra_id', valor: itemId });
          }
          var delta = _inteiro(itemDados, 'quantidade_recebida', true);
          if (!(delta > 0)) {
            throw _erroValidacao('A quantidade recebida do item deve ser maior que zero.', { campo: 'quantidade_recebida', indice: indice, valor: delta });
          }
          var recebidaApos = (Number(item.quantidade_recebida) || 0) + delta;
          if (recebidaApos > (Number(item.quantidade_pedida) || 0)) {
            throw _erroValidacao('O recebimento excede a quantidade pedida do item ' + itemId +
              ' (pedida ' + item.quantidade_pedida + ', já recebida ' + item.quantidade_recebida + ', delta ' + delta + ').',
              { campo: 'quantidade_recebida', item_compra_id: itemId, quantidade_pedida: Number(item.quantidade_pedida) || 0, quantidade_recebida: Number(item.quantidade_recebida) || 0, delta: delta });
          }
          return { item: item, delta: delta, recebida_apos: recebidaApos };
        });
        var agora = new Date();
        deltas.forEach(function (d) {
          OBRAFLOW.Db.atualizar('Itens_Compra', d.item.item_compra_id, {
            quantidade_recebida: d.recebida_apos,
            quantidade_estoque: OBRAFLOW.Util.roundQuantidade(d.recebida_apos * (Number(d.item.fator_conversao) || 0)),
            atualizado_em: agora, atualizado_por: sessao.usuario_id
          });
        });
        var itensApos = _itensDaCompra(compra.compra_id);
        itensApos.forEach(function (i) {
          var derivado = _statusItemDerivado(i, itensApos);
          if (derivado !== String(i.status_item)) {
            OBRAFLOW.Db.atualizar('Itens_Compra', i.item_compra_id, {
              status_item: derivado, atualizado_em: agora, atualizado_por: sessao.usuario_id
            });
          }
        });
        itensApos = _itensDaCompra(compra.compra_id);
        var statusApos = _statusCompraDerivado(itensApos);
        var compraAtualizada = OBRAFLOW.Db.atualizar('Compras', compra.compra_id, {
          status_compra: statusApos,
          data_recebimento: dataRecebimento,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        var geracaoContas = _gerarContasDoRecebimento(sessao, compraAtualizada, itensApos, dataRecebimento, numeroDocumento, ctx.operacao_id);
        var auditoriaOk = _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO,
          operacao: statusApos === 'Recebida' ? 'COMPRA_RECEBIDA' : 'COMPRA_RECEBIMENTO_PARCIAL',
          entidade: 'Compras', registro_id: compra.compra_id,
          valor_antes: { status_compra: statusAntes },
          valor_depois: {
            status_compra: statusApos,
            data_recebimento: OBRAFLOW.Util.formatarDataIso(dataRecebimento),
            itens_recebidos: deltas.map(function (d) { return { item_compra_id: d.item.item_compra_id, delta: d.delta, recebida_apos: d.recebida_apos }; }),
            valor_faturado_delta: geracaoContas.geracao.valor_faturado_delta,
            contas_geradas: geracaoContas.contas.map(function (c) { return c.conta_pagar_id; })
          },
          motivo: 'Recebimento registrado na F09' + (observacoes ? ': ' + observacoes : '.'),
          operacao_id: ctx.operacao_id
        });
        var totais = _totaisCompra(compraAtualizada, itensApos);
        return {
          compra: _resumoCompra(sessao, compraAtualizada, itensApos, totais, []),
          itens_recebidos: deltas.map(function (d) {
            return {
              item_compra_id: d.item.item_compra_id,
              produto_id: d.item.produto_id,
              delta_recebido: d.delta,
              quantidade_recebida: d.recebida_apos,
              quantidade_pedida: Number(d.item.quantidade_pedida) || 0,
              quantidade_estoque_delta: OBRAFLOW.Util.roundQuantidade(d.delta * (Number(d.item.fator_conversao) || 0))
            };
          }),
          contas_geradas: geracaoContas.contas.map(function (c) {
            return _resumoConta(c, [], dataRecebimento);
          }),
          valor_faturado_delta: geracaoContas.geracao.valor_faturado_delta,
          valor_faturado_acumulado: geracaoContas.geracao.valor_faturado_acumulado,
          percentual_recebido: geracaoContas.geracao.percentual_recebido,
          auditoria_registrada: auditoriaOk,
          entradas_estoque: []
        };
      }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Compras', registro_id: compra.compra_id, auditar: false });
      resultado = transacao.resultado;
      resultado.repetida = transacao.repetida;
      resultado.operacao_id = transacao.operacao_id;
    }

    // Entradas de estoque (F08) em transações sequenciais idempotentes:
    // a chave derivada do evento garante que repetir o recebimento não
    // duplica movimento e que uma entrada pendente é concluída.
    var entradas = [];
    (resultado.itens_recebidos || []).forEach(function (itemRecebido) {
      var entrada = OBRAFLOW.Estoque.registrarEntradaCompra(sessao, {
        item_compra_id: itemRecebido.item_compra_id,
        quantidade_estoque: itemRecebido.quantidade_estoque_delta,
        documento_origem: compra.numero_compra,
        observacoes: 'Entrada por recebimento da compra ' + compra.numero_compra + ' (F09).',
        chave_idempotencia: chave + ':ENTRADA:' + itemRecebido.item_compra_id
      });
      entradas.push({
        item_compra_id: itemRecebido.item_compra_id,
        movimentacao_id: entrada.movimento.movimentacao_id,
        saldo: entrada.saldo,
        repetida: !!entrada.repetida
      });
    });
    resultado.entradas_estoque = entradas;
    _invalidarDashboard();
    return resultado;
  }

  /**
   * Cancela a compra (ato registrado, nunca exclusão): Pendente
   * cancela inteira; Parcialmente recebida cancela só o saldo
   * pendente (itens sem recebimento viram Cancelado; o recebido e
   * suas contas permanecem); Recebida não cancela. Exige "aprovar"
   * em Compras (ação derivada cancelar, CB-24) e motivo.
   */
  function cancelarCompra(sessao, compraId, dados) {
    registrarExtensaoF09();
    _exigir(sessao, 'aprovar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var motivo = _texto(dados, 'motivo', true, 500);
    var compra = _compra(compraId);
    var transacao = OBRAFLOW.Transacao.executar('COMPRA_CANCELAR', chave, function (ctx) {
      var compraAgora = _compra(compra.compra_id);
      var itens = _itensDaCompra(compra.compra_id);
      var statusAntes = _statusCompraDerivado(itens);
      if (statusAntes === 'Cancelada') {
        throw _erroValidacao('A compra já está cancelada.', { campo: 'compra_id', valor: compra.compra_id });
      }
      if (statusAntes === 'Recebida') {
        throw _erroValidacao('Compra totalmente recebida não pode ser cancelada: a devolução ao fornecedor é uma operação futura, com retorno físico comprovado.',
          { campo: 'compra_id', valor: compra.compra_id });
      }
      var agora = new Date();
      var registro = 'Cancelamento registrado em ' + OBRAFLOW.Util.formatarDataBr(agora) + ' por ' + sessao.usuario_id + ': ' + motivo;
      var itensCancelados = [];
      itens.forEach(function (item) {
        if (String(item.status_item) === 'Cancelado') return;
        if ((Number(item.quantidade_recebida) || 0) === 0) {
          OBRAFLOW.Db.atualizar('Itens_Compra', item.item_compra_id, {
            status_item: 'Cancelado',
            observacoes: registro,
            atualizado_em: agora, atualizado_por: sessao.usuario_id
          });
          itensCancelados.push(item.item_compra_id);
        } else {
          OBRAFLOW.Db.atualizar('Itens_Compra', item.item_compra_id, {
            observacoes: 'Saldo pendente cancelado. ' + registro,
            atualizado_em: agora, atualizado_por: sessao.usuario_id
          });
          itensCancelados.push(item.item_compra_id);
        }
      });
      var itensApos = _itensDaCompra(compra.compra_id);
      var statusApos = _statusCompraDerivado(itensApos);
      var compraAtualizada = OBRAFLOW.Db.atualizar('Compras', compra.compra_id, {
        status_compra: statusApos,
        observacoes: (compraAgora.observacoes ? compraAgora.observacoes + ' ' : '') + registro,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      if (statusApos === 'Cancelada') {
        // Compra cancelada: o cabeçalho volta a somar todos os itens
        // (semântica histórica TAR-04: Cancelada inclui os itens
        // cancelados, inclusive os removidos por edição anterior).
        var totaisCancelada = _totaisCompra(compraAtualizada, itensApos);
        compraAtualizada = OBRAFLOW.Db.atualizar('Compras', compra.compra_id, {
          valor_produtos: totaisCancelada.calculo.valor_produtos,
          desconto: totaisCancelada.calculo.desconto,
          valor_total: totaisCancelada.calculo.valor_total,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
      }
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO,
        operacao: statusApos === 'Cancelada' ? 'COMPRA_CANCELADA' : 'COMPRA_SALDO_CANCELADO',
        entidade: 'Compras', registro_id: compra.compra_id,
        valor_antes: { status_compra: statusAntes },
        valor_depois: { status_compra: statusApos, itens_afetados: itensCancelados },
        motivo: 'Cancelamento com motivo registrado (PEN-T08-09): ' + motivo,
        operacao_id: ctx.operacao_id
      });
      var totais = _totaisCompra(compraAtualizada, itensApos);
      return {
        compra: _resumoCompra(sessao, compraAtualizada, itensApos, totais, []),
        status_antes: statusAntes,
        itens_afetados: itensCancelados,
        contas_mantidas: _contasDaCompra(compra.compra_id).map(function (c) { return c.conta_pagar_id; }),
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Compras', registro_id: compra.compra_id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- escritas: pagamento (baixa) ----------

  function _ultimoSaldoCaixa() {
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
    var ultimo = null;
    var maiorNumero = -1;
    movimentos.forEach(function (m) {
      var match = /^CXM-(\d+)$/.exec(String(m.movimentacao_caixa_id || ''));
      var numero = match ? parseInt(match[1], 10) : 0;
      if (numero >= maiorNumero) {
        maiorNumero = numero;
        ultimo = m;
      }
    });
    return ultimo ? (Number(ultimo.saldo_resultante) || 0) : 0;
  }

  /**
   * Registra o pagamento (baixa) de uma conta a pagar: valida o
   * saldo com encargos dinâmicos na data do pagamento (CB-15/17),
   * bloqueia excesso, grava o Pagamento com status derivado
   * (CB-20), o movimento de caixa PAGAMENTO_FORNECEDOR rastreável
   * (cadeia de saldos mantida) e o cache de status/encargos da
   * conta — tudo na mesma operação. Exige "criar" em Contas a
   * Pagar e Pagamentos. dados: { valor_pago, data_pagamento?,
   * forma_pagamento, conta_origem, comprovante_referencia?,
   * observacoes?, chave_idempotencia }.
   */
  function registrarPagamento(sessao, contaId, dados) {
    registrarExtensaoF09();
    _exigirContas(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ conta_pagar_id: contaId }, 'conta_pagar_id', true, 30);
    var conta = OBRAFLOW.Db.obterPorId('Contas_a_Pagar', id);
    if (!conta) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Conta a pagar não encontrada: ' + id, { campo: 'conta_pagar_id', valor: id });
    }
    var valorPago = _decimal(dados, 'valor_pago', true);
    if (!(valorPago > 0)) {
      throw _erroValidacao('O valor pago deve ser maior que zero.', { campo: 'valor_pago', valor: valorPago });
    }
    var dataPagamento = _data(dados, 'data_pagamento', false, new Date());
    if (dataPagamento.getTime() < OBRAFLOW.Util.normalizarData(conta.data_emissao, 'data_emissao').getTime()) {
      throw _erroValidacao('A data do pagamento não pode ser anterior à emissão da conta.', { campo: 'data_pagamento' });
    }
    var forma = _texto(dados, 'forma_pagamento', true, 40);
    if (FORMAS_PAGAMENTO.indexOf(forma) === -1) {
      throw _erroValidacao('Forma de pagamento inválida: ' + forma, { campo: 'forma_pagamento', dominio: FORMAS_PAGAMENTO.slice() });
    }
    var contaOrigem = _texto(dados, 'conta_origem', true, 80);
    if (CONTAS_ORIGEM.indexOf(contaOrigem) === -1) {
      throw _erroValidacao('Conta de origem inválida: ' + contaOrigem, { campo: 'conta_origem', dominio: CONTAS_ORIGEM.slice() });
    }
    var comprovante = _texto(dados, 'comprovante_referencia', false, 60);
    var observacoes = _texto(dados, 'observacoes', false, 500);

    var transacao = OBRAFLOW.Transacao.executar('PAGAMENTO_REGISTRAR', chave, function (ctx) {
      var contaAgora = OBRAFLOW.Db.obterPorId('Contas_a_Pagar', id);
      var pagamentos = _pagamentosPorConta()[String(id)] || [];
      var saldo = _saldoConta(contaAgora, pagamentos, dataPagamento);
      var baixa = OBRAFLOW.Calculos.derivarStatusPagamento({
        saldo_antes: saldo.saldo,
        valor_pago: valorPago,
        data_pagamento: dataPagamento,
        data_vencimento: contaAgora.data_vencimento
      });
      var agora = new Date();
      var pagamentoId = _proximoPagamentoId();
      var numeroPagamento = parseInt(/^PAG-(\d+)$/.exec(pagamentoId)[1], 10);
      var pagamento = OBRAFLOW.Db.inserir('Pagamentos', {
        pagamento_id: pagamentoId,
        conta_pagar_id: id,
        fornecedor_id: contaAgora.fornecedor_id,
        data_pagamento: dataPagamento,
        valor_pago: valorPago,
        forma_pagamento: forma,
        conta_origem: contaOrigem,
        comprovante_referencia: comprovante || ('COMP-PAG-' + OBRAFLOW.Util.preencherZeros(numeroPagamento, 5)),
        status_pagamento: baixa.status_pagamento,
        observacoes: observacoes || 'Pagamento registrado na F09 (CB-20).',
        forma_pagamento_id: _resolverFormaId(forma),
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var saldoAnteriorCaixa = _ultimoSaldoCaixa();
      var movimentoCaixa = OBRAFLOW.Db.inserir('Movimentacoes_Caixa', {
        movimentacao_caixa_id: _proximaMovimentacaoCaixaId(),
        data_movimentacao: dataPagamento,
        tipo_movimentacao: 'Saída',
        natureza_movimentacao: 'SAIDA_FINANCEIRA',
        origem_movimentacao: 'PAGAMENTO_FORNECEDOR',
        documento_origem: String(contaAgora.numero_documento) + ' (' + id + ')',
        pagamento_id: pagamentoId,
        recebimento_id: '',
        conta_pagar_id: id,
        conta_receber_id: '',
        compra_id: contaAgora.compra_id,
        venda_id: '',
        despesa_id: '',
        fornecedor_id: contaAgora.fornecedor_id,
        cliente_id: '',
        descricao: 'Pagamento ao fornecedor ' + contaAgora.fornecedor_id + ' ref. ' + contaAgora.numero_documento + ' (' + id + ')',
        forma_pagamento: forma,
        conta_financeira: contaOrigem,
        valor_entrada: 0,
        valor_saida: valorPago,
        saldo_anterior: saldoAnteriorCaixa,
        saldo_resultante: OBRAFLOW.Util.round2(saldoAnteriorCaixa - valorPago),
        status_movimentacao: 'Confirmada',
        diagnostico_conciliacao: DIAGNOSTICO_ERP,
        observacoes: 'Pagamento registrado na F09 (CB-20); movimento de caixa gerado na mesma operação.',
        forma_pagamento_id: _resolverFormaId(forma),
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var pagamentosApos = _pagamentosPorConta()[String(id)] || [];
      var saldoApos = _saldoConta(contaAgora, pagamentosApos, dataPagamento);
      var statusApos = OBRAFLOW.Calculos.derivarStatusConta(saldoApos);
      var contaAtualizada = OBRAFLOW.Db.atualizar('Contas_a_Pagar', id, {
        juros: saldoApos.juros,
        multa: saldoApos.multa,
        valor_atualizado: saldoApos.valor_atualizado,
        status_conta: statusApos.status_conta,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, operacao: 'PAGAMENTO_REGISTRADO',
        entidade: 'Pagamentos', registro_id: pagamentoId,
        valor_antes: { conta_pagar_id: id, saldo: saldo.saldo },
        valor_depois: {
          conta_pagar_id: id, valor_pago: valorPago, status_pagamento: baixa.status_pagamento,
          saldo_apos: baixa.saldo_apos, movimentacao_caixa_id: movimentoCaixa.movimentacao_caixa_id,
          multa: saldoApos.multa, juros: saldoApos.juros
        },
        motivo: 'Baixa de conta a pagar com movimento de caixa (CB-15/16/20).',
        operacao_id: ctx.operacao_id
      });
      return {
        pagamento: _resumoPagamento(pagamento),
        conta: _resumoConta(contaAtualizada, pagamentosApos, dataPagamento),
        movimentacao_caixa: {
          movimentacao_caixa_id: movimentoCaixa.movimentacao_caixa_id,
          valor_saida: valorPago,
          saldo_anterior: saldoAnteriorCaixa,
          saldo_resultante: movimentoCaixa.saldo_resultante
        },
        saldo_antes: baixa.saldo_antes,
        saldo_apos: baixa.saldo_apos,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, entidade: 'Pagamentos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- CMP e valorização (CB-10/CB-11) ----------

  function _exigirProprietarioCmp(sessao) {
    if (sessao.perfil_acesso !== 'Proprietário') {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'CMP e valorização são restritos ao Proprietário (custo, PEN-01).',
        { perfil: sessao.perfil_acesso, modulo: MODULO });
    }
  }

  function _numeroMovimentacao(movimentacaoId) {
    var m = /^MOV-(\d+)$/.exec(String(movimentacaoId || ''));
    return m ? parseInt(m[1], 10) : 0;
  }

  function _ordenarKardex(movimentos) {
    return movimentos.slice().sort(function (a, b) {
      var da = a.data_movimentacao instanceof Date ? a.data_movimentacao.getTime() : 0;
      var db = b.data_movimentacao instanceof Date ? b.data_movimentacao.getTime() : 0;
      if (da !== db) return da - db;
      var ha = String(a.hora_movimentacao || ''), hb = String(b.hora_movimentacao || '');
      if (ha !== hb) return ha < hb ? -1 : 1;
      return _numeroMovimentacao(a.movimentacao_id) - _numeroMovimentacao(b.movimentacao_id);
    });
  }

  function _cmpDoProduto(produto, movimentos, itensPorId) {
    var fatorCompra = Number(produto.fator_conversao_compra_estoque) || 1;
    var cmpInicial = (Number(produto['custo_compra_simulado_R$']) || 0) / fatorCompra;
    var ordenados = _ordenarKardex(movimentos).map(function (m) {
      var custoEntrada = null;
      if ((Number(m.quantidade_entrada) || 0) > 0 && String(m.tipo_movimentacao) !== 'ESTOQUE_INICIAL') {
        var item = itensPorId[String(m.item_origem_id || '')];
        if (item) {
          custoEntrada = (Number(item.custo_unitario) || 0) / (Number(item.fator_conversao) || 1);
        }
      }
      return {
        movimentacao_id: m.movimentacao_id,
        tipo_movimentacao: m.tipo_movimentacao,
        quantidade_entrada: Number(m.quantidade_entrada) || 0,
        quantidade_saida: Number(m.quantidade_saida) || 0,
        custo_entrada: custoEntrada
      };
    });
    return OBRAFLOW.Calculos.calcularCmp({ cmp_inicial: cmpInicial, movimentos: ordenados });
  }

  function cmpProduto(sessao, produtoId) {
    registrarExtensaoF09();
    _exigir(sessao, 'visualizar');
    _exigirProprietarioCmp(sessao);
    var id = _texto({ produto_id: produtoId }, 'produto_id', true, 30);
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { campo: 'produto_id', valor: id });
    }
    var itensPorId = {};
    OBRAFLOW.Db.lerTabela('Itens_Compra').forEach(function (i) { itensPorId[String(i.item_compra_id)] = i; });
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').filter(function (m) {
      return String(m.produto_id) === id;
    });
    var cmp = _cmpDoProduto(produto, movimentos, itensPorId);
    return {
      produto_id: produto.produto_id,
      sku: produto.sku,
      produto: produto.produto,
      unidade_estoque: produto.unidade_estoque,
      cmp_inicial: cmp.cmp_inicial,
      origem_custo_inicial: cmp.origem_custo_inicial,
      cmp_final: cmp.cmp_final,
      saldo_final: cmp.saldo_final,
      valor_final: cmp.valor_final,
      resets_cmp: cmp.resets_cmp,
      valor_inicial: cmp.valor_inicial,
      valor_entradas: cmp.valor_entradas,
      valor_saidas: cmp.valor_saidas,
      movimentos: cmp.movimentos
    };
  }

  /**
   * CMP atual do produto por unidade de estoque (serviço interno da
   * F10 para o custo_unitario_referencia do item de venda): mesma
   * derivação de cmpProduto, sem a porta de sessão — o valor só é
   * gravado no item e a leitura continua restrita ao Proprietário
   * pelos campos de custo (PEN-01). Retorna null sem produto.
   */
  function cmpValorProduto(produtoId) {
    var produto = OBRAFLOW.Db.obterPorId('Produtos', String(produtoId || ''));
    if (!produto) return null;
    var itensPorId = {};
    OBRAFLOW.Db.lerTabela('Itens_Compra').forEach(function (i) { itensPorId[String(i.item_compra_id)] = i; });
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').filter(function (m) {
      return String(m.produto_id) === String(produto.produto_id);
    });
    var cmp = _cmpDoProduto(produto, movimentos, itensPorId);
    return {
      produto_id: produto.produto_id,
      cmp: cmp.cmp_final_preciso !== undefined ? cmp.cmp_final_preciso : cmp.cmp_final,
      saldo: cmp.saldo_final,
      origem_custo_inicial: cmp.origem_custo_inicial
    };
  }

  function valorizacaoEstoque(sessao) {
    registrarExtensaoF09();
    _exigir(sessao, 'visualizar');
    _exigirProprietarioCmp(sessao);
    var itensPorId = {};
    OBRAFLOW.Db.lerTabela('Itens_Compra').forEach(function (i) { itensPorId[String(i.item_compra_id)] = i; });
    var movimentosPorProduto = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var id = String(m.produto_id);
      movimentosPorProduto[id] = movimentosPorProduto[id] || [];
      movimentosPorProduto[id].push(m);
    });
    var resets = 0;
    var valorInicial = 0;
    var valorEntradas = 0;
    var valorSaidas = 0;
    var itensCmp = OBRAFLOW.Db.lerTabela('Produtos').map(function (produto) {
      var cmp = _cmpDoProduto(produto, movimentosPorProduto[String(produto.produto_id)] || [], itensPorId);
      resets += cmp.resets_cmp;
      valorInicial += cmp.valor_inicial;
      valorEntradas += cmp.valor_entradas;
      valorSaidas += cmp.valor_saidas;
      return {
        produto_id: produto.produto_id,
        sku: produto.sku,
        produto: produto.produto,
        saldo: cmp.saldo_final,
        cmp: cmp.cmp_final_preciso,
        resets_cmp: cmp.resets_cmp
      };
    });
    var valorizacao = OBRAFLOW.Calculos.valorizarEstoque({ itens: itensCmp });
    var porProduto = {};
    valorizacao.itens.forEach(function (i) { porProduto[String(i.produto_id)] = i; });
    return {
      valor_total: valorizacao.valor_total,
      produtos_negativos: valorizacao.produtos_negativos,
      valor_negativos: valorizacao.valor_negativos,
      resets_cmp: resets,
      valor_inicial: OBRAFLOW.Util.round2(valorInicial),
      valor_entradas: OBRAFLOW.Util.round2(valorEntradas),
      valor_saidas: OBRAFLOW.Util.round2(valorSaidas),
      origem_custo_inicial: valorizacao.origem_custo_inicial,
      aviso: valorizacao.aviso,
      itens: itensCmp.map(function (i) {
        return {
          produto_id: i.produto_id, sku: i.sku, produto: i.produto,
          saldo: i.saldo, cmp: porProduto[String(i.produto_id)].cmp,
          cmp_preciso: i.cmp,
          valor: porProduto[String(i.produto_id)].valor, resets_cmp: i.resets_cmp
        };
      })
    };
  }

  // ---------- validação histórica (critério F09) ----------

  /**
   * Validação do ciclo de compras sobre a base migrada: totais
   * CB-01/CB-02 por compra, status derivados × gravados, contas
   * contra o faturado CB-13 (recebida = total; parcial proporcional
   * ao recebido líquido), vencimentos pela condição, pagamentos
   * contra o atualizado gravado e vínculo pagamento→caixa 1:1.
   * Sem escrita: divergências são relatadas, nunca corrigidas. Os
   * totais devolvidos permitem conferir a geração (TAR-04 ou
   * TAR-04B) sem misturar gerações.
   */
  function validarCompras() {
    registrarExtensaoF09();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var compras = OBRAFLOW.Db.lerTabela('Compras');
    var itens = OBRAFLOW.Db.lerTabela('Itens_Compra');
    var contas = OBRAFLOW.Db.lerTabela('Contas_a_Pagar');
    var pagamentos = OBRAFLOW.Db.lerTabela('Pagamentos');
    var caixa = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
    var produtosPorId = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtosPorId[String(p.produto_id)] = p; });
    var itensPorCompra = {};
    itens.forEach(function (i) {
      var id = String(i.compra_id);
      itensPorCompra[id] = itensPorCompra[id] || [];
      itensPorCompra[id].push(i);
    });
    var contasPorCompra = {};
    contas.forEach(function (c) {
      var id = String(c.compra_id);
      contasPorCompra[id] = contasPorCompra[id] || [];
      contasPorCompra[id].push(c);
    });
    var pagamentosPorConta = _pagamentosPorConta();
    var caixaPorPagamento = {};
    caixa.forEach(function (m) {
      // F12: só o movimento original (PAGAMENTO_FORNECEDOR) é o vínculo
      // 1:1 da baixa; o movimento compensatório do estorno
      // (ESTORNO_PAGAMENTO) referencia o mesmo pagamento sem ser baixa.
      if (m.pagamento_id && String(m.origem_movimentacao) === 'PAGAMENTO_FORNECEDOR') {
        var id = String(m.pagamento_id);
        caixaPorPagamento[id] = caixaPorPagamento[id] || [];
        caixaPorPagamento[id].push(m);
      }
    });

    var totalProdutos = 0;
    var totalDesconto = 0;
    var totalFrete = 0;
    var totalCompras = 0;
    compras.forEach(function (compra) {
      var itensCompra = itensPorCompra[String(compra.compra_id)] || [];
      var totais = _totaisCompra(compra, itensCompra);
      totalProdutos += totais.calculo.valor_produtos;
      totalDesconto += totais.calculo.desconto;
      totalFrete += totais.calculo.frete;
      totalCompras += totais.calculo.valor_total;
      if (OBRAFLOW.Util.round2(Number(compra.valor_produtos) || 0) !== totais.calculo.valor_produtos) {
        divergir('VALOR_PRODUTOS', compra.compra_id, totais.calculo.valor_produtos, Number(compra.valor_produtos) || 0);
      }
      if (OBRAFLOW.Util.round2(Number(compra.desconto) || 0) !== totais.calculo.desconto) {
        divergir('DESCONTO_COMPRA', compra.compra_id, totais.calculo.desconto, Number(compra.desconto) || 0);
      }
      if (compra.valor_total !== null && compra.valor_total !== undefined && compra.valor_total !== '' &&
        OBRAFLOW.Util.round2(Number(compra.valor_total) || 0) !== totais.calculo.valor_total) {
        divergir('VALOR_TOTAL', compra.compra_id, totais.calculo.valor_total, Number(compra.valor_total) || 0);
      }
      var statusDerivado = _statusCompraDerivado(itensCompra);
      if (statusDerivado !== String(compra.status_compra)) {
        divergir('STATUS_COMPRA', compra.compra_id, statusDerivado, String(compra.status_compra));
      }
      itensCompra.forEach(function (item) {
        var calculado = totais.porItem[String(item.item_compra_id)];
        if (!produtosPorId[String(item.produto_id)]) {
          divergir('PRODUTO_INEXISTENTE', item.item_compra_id, 'produto cadastrado', String(item.produto_id));
        }
        if (calculado) {
          if (item.valor_total_item !== null && item.valor_total_item !== undefined && item.valor_total_item !== '' &&
            OBRAFLOW.Util.round2(Number(item.valor_total_item) || 0) !== calculado.valor_total_item) {
            divergir('VALOR_TOTAL_ITEM', item.item_compra_id, calculado.valor_total_item, Number(item.valor_total_item) || 0);
          }
          if (item.quantidade_estoque !== null && item.quantidade_estoque !== undefined && item.quantidade_estoque !== '' &&
            Math.abs((Number(item.quantidade_estoque) || 0) - calculado.quantidade_estoque) > 1e-9) {
            divergir('QUANTIDADE_ESTOQUE', item.item_compra_id, calculado.quantidade_estoque, Number(item.quantidade_estoque) || 0);
          }
        }
        var statusItem = _statusItemDerivado(item, itensCompra);
        if (statusItem !== String(item.status_item)) {
          divergir('STATUS_ITEM', item.item_compra_id, statusItem, String(item.status_item));
        }
      });
      var contasCompra = contasPorCompra[String(compra.compra_id)] || [];
      var liquidos = _liquidosCompra(compra, itensCompra);
      var faturado = OBRAFLOW.Calculos.gerarContasPagar({
        valor_total: totais.calculo.valor_total,
        liquido_total: liquidos.liquido_total,
        liquido_recebido_acumulado: liquidos.liquido_recebido_acumulado,
        ja_faturado: 0,
        condicao_pagamento: compra.condicao_pagamento,
        data_emissao: compra.data_recebimento || compra.data_pedido
      });
      var somaContas = OBRAFLOW.Util.round2(contasCompra.reduce(function (acc, c) {
        return acc + (Number(c.valor_original) || 0);
      }, 0));
      if (somaContas !== faturado.valor_faturado_acumulado) {
        divergir('CONTAS_FATURADO_CB13', compra.compra_id, faturado.valor_faturado_acumulado, somaContas);
      }
      var plano = OBRAFLOW.Calculos.planoParcelasCondicao(compra.condicao_pagamento);
      contasCompra.forEach(function (conta) {
        var m = /Parc\. (\d+)\/(\d+)/.exec(String(conta.descricao || ''));
        if (!m) {
          divergir('PARCELA_SEM_NUMERO', conta.conta_pagar_id, 'descricao com Parc. n/m', String(conta.descricao || ''));
          return;
        }
        var numero = parseInt(m[1], 10);
        var emissao = OBRAFLOW.Util.normalizarData(conta.data_emissao, 'data_emissao');
        var vencimentoEsperado = OBRAFLOW.Util.formatarDataIso(_somarDias(emissao, plano[numero - 1] || 0));
        if (_dataIso(conta.data_vencimento) !== vencimentoEsperado) {
          divergir('VENCIMENTO_PARCELA', conta.conta_pagar_id, vencimentoEsperado, _dataIso(conta.data_vencimento));
        }
      });
    });

    var totalOriginal = 0;
    var totalAtualizadoGravado = 0;
    var totalPago = 0;
    var saldoAbertoGravado = 0;
    contas.forEach(function (conta) {
      var atualizadoGravado = OBRAFLOW.Util.round2((Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) +
        (Number(conta.juros) || 0) + (Number(conta.multa) || 0));
      var pago = OBRAFLOW.Util.round2((pagamentosPorConta[String(conta.conta_pagar_id)] || []).filter(function (p) {
        return String(p.status_pagamento) !== 'Estornado'; // F12: estornado não baixa
      }).reduce(function (acc, p) {
        return acc + (Number(p.valor_pago) || 0);
      }, 0));
      totalOriginal += Number(conta.valor_original) || 0;
      totalAtualizadoGravado += atualizadoGravado;
      totalPago += pago;
      var saldoGravado = OBRAFLOW.Util.round2(atualizadoGravado - pago);
      if (saldoGravado > 0) saldoAbertoGravado += saldoGravado;
      if (pago > atualizadoGravado + 0.005) {
        divergir('PAGAMENTO_EXCEDE_ATUALIZADO', conta.conta_pagar_id, atualizadoGravado, pago);
      }
      if (String(conta.status_conta) === 'Paga' && saldoGravado !== 0) {
        divergir('CONTA_PAGA_COM_SALDO', conta.conta_pagar_id, 0, saldoGravado);
      }
      if (String(conta.status_conta) !== 'Paga' && saldoGravado === 0 && pago > 0) {
        divergir('CONTA_QUITADA_SEM_STATUS_PAGA', conta.conta_pagar_id, 'Paga', String(conta.status_conta));
      }
    });
    pagamentos.forEach(function (pagamento) {
      var movimentos = caixaPorPagamento[String(pagamento.pagamento_id)] || [];
      if (String(pagamento.status_pagamento) === 'Estornado') {
        // F12: a baixa estornada mantém o movimento original, que deve
        // estar marcado Estornada; sem movimento original (baixa
        // histórica), nada é inventado.
        movimentos.forEach(function (m) {
          if (String(m.status_movimentacao) !== 'Estornada') {
            divergir('ESTORNADO_SEM_ESTORNO_CAIXA', pagamento.pagamento_id, 'Estornada', String(m.status_movimentacao));
          }
        });
        return;
      }
      if (movimentos.length !== 1) {
        divergir('VINCULO_PAGAMENTO_CAIXA', pagamento.pagamento_id, 1, movimentos.length);
      } else if (OBRAFLOW.Util.round2(Number(movimentos[0].valor_saida) || 0) !== OBRAFLOW.Util.round2(Number(pagamento.valor_pago) || 0)) {
        divergir('VALOR_CAIXA_PAGAMENTO', pagamento.pagamento_id, Number(pagamento.valor_pago) || 0, Number(movimentos[0].valor_saida) || 0);
      }
    });
    var caixaPagamentos = caixa.filter(function (m) {
      return String(m.origem_movimentacao) === 'PAGAMENTO_FORNECEDOR' && String(m.status_movimentacao) !== 'Estornada';
    });
    var pagamentosAtivos = pagamentos.filter(function (p) { return String(p.status_pagamento) !== 'Estornado'; }).length;
    if (caixaPagamentos.length !== pagamentosAtivos) {
      divergir('CONTAGEM_CAIXA_PAGAMENTOS', 'Movimentacoes_Caixa', pagamentosAtivos, caixaPagamentos.length);
    }

    var itensPorId = {};
    itens.forEach(function (i) { itensPorId[String(i.item_compra_id)] = i; });
    var movimentosPorProduto = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var id = String(m.produto_id);
      movimentosPorProduto[id] = movimentosPorProduto[id] || [];
      movimentosPorProduto[id].push(m);
    });
    var resets = 0;
    var valorInicial = 0;
    var valorEntradas = 0;
    var valorSaidas = 0;
    var itensCmp = [];
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (produto) {
      var cmp = _cmpDoProduto(produto, movimentosPorProduto[String(produto.produto_id)] || [], itensPorId);
      resets += cmp.resets_cmp;
      valorInicial += cmp.valor_inicial;
      valorEntradas += cmp.valor_entradas;
      valorSaidas += cmp.valor_saidas;
      itensCmp.push({ produto_id: produto.produto_id, saldo: cmp.saldo_final, cmp: cmp.cmp_final_preciso });
    });
    var valorizacao = OBRAFLOW.Calculos.valorizarEstoque({ itens: itensCmp });

    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        compras: compras.length,
        itens_compra: itens.length,
        contas_a_pagar: contas.length,
        pagamentos: pagamentos.length,
        caixa_pagamentos_fornecedor: caixaPagamentos.length,
        valor_produtos: OBRAFLOW.Util.round2(totalProdutos),
        desconto: OBRAFLOW.Util.round2(totalDesconto),
        frete: OBRAFLOW.Util.round2(totalFrete),
        valor_total_compras: OBRAFLOW.Util.round2(totalCompras),
        contas_valor_original: OBRAFLOW.Util.round2(totalOriginal),
        contas_valor_atualizado_gravado: OBRAFLOW.Util.round2(totalAtualizadoGravado),
        total_pago: OBRAFLOW.Util.round2(totalPago),
        saldo_aberto_gravado: OBRAFLOW.Util.round2(saldoAbertoGravado),
        cmp_valor_inicial: OBRAFLOW.Util.round2(valorInicial),
        cmp_valor_entradas: OBRAFLOW.Util.round2(valorEntradas),
        cmp_valor_saidas: OBRAFLOW.Util.round2(valorSaidas),
        cmp_valor_final: valorizacao.valor_total,
        cmp_resets: resets,
        cmp_valor_negativos: valorizacao.valor_negativos,
        cmp_produtos_negativos: valorizacao.produtos_negativos
      }
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    MODULO_CONTAS_ID: MODULO_CONTAS_ID,
    MODULO_CONTAS: MODULO_CONTAS,
    registrarExtensaoF09: registrarExtensaoF09,
    catalogo: catalogo,
    resumo: resumo,
    listarCompras: listarCompras,
    detalheCompra: detalheCompra,
    criarCompra: criarCompra,
    editarCompra: editarCompra,
    receberCompra: receberCompra,
    cancelarCompra: cancelarCompra,
    listarContas: listarContas,
    detalheConta: detalheConta,
    registrarPagamento: registrarPagamento,
    cmpProduto: cmpProduto,
    cmpValorProduto: cmpValorProduto,
    valorizacaoEstoque: valorizacaoEstoque,
    validarCompras: validarCompras
  };
})();
