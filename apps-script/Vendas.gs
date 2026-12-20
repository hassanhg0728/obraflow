/**
 * ObraFlow — Vendas.gs (F10)
 *
 * Responsabilidade: vendas e contas a receber (ARQ-01 F10 — Vendas;
 * critério: ciclo completo sem confundir venda com recebimento nem
 * com saída de estoque).
 *
 * Ciclo em três eventos separados (ARQ-01 §9.1):
 * 1. Confirmação grava Venda + Itens (CB-04/CB-06, desconto comercial
 *    rateado pelo CB-05) e gera as Contas a Receber (CB-14: conta da
 *    entrada + parcelas do saldo). A entrada é registrada na mesma
 *    operação como Recebimento próprio com movimento de caixa
 *    RECEBIMENTO_CLIENTE (TAR-06 PEN-02: a entrada das vendas
 *    parciais históricas não tinha registro — o ERP o gera; nada
 *    retroativo é inventado). A confirmação NÃO gera saída de
 *    estoque.
 * 2. Expedição/retirada registra a saída física item a item pelo
 *    serviço da F08 (Estoque.registrarSaidaVenda), com teto
 *    cumulativo e a regra do negativo (CB-08: sem alçada do
 *    Proprietário, saída que negativaria é bloqueada). Entregas
 *    (F11) usam a mesma saída com origem ENTREGA_VENDA.
 * 3. Recebimento baixa a conta (CB-15/CB-16/CB-17 com teto de 120
 *    dias) e gera o caixa RECEBIMENTO_CLIENTE na mesma operação. O
 *    excesso sobre o saldo vira Creditos_Cliente documentado
 *    (TAR-06 PEN-05), nunca é bloqueado nem apagado.
 *
 * Regras:
 * - Status financeiro da venda e saldo são derivados (CB-18/CB-19),
 *   nunca digitados: recebido = (total − Σ contas ativas) + Σ
 *   recebimentos Confirmado — fórmula uniforme na geração histórica
 *   TAR-06 (entrada implícita) e nas vendas do ERP (entrada com
 *   conta e recebimento próprios). Os campos gravados são o cache
 *   da derivação na última operação; leituras recalculam.
 * - Totais: nas vendas do ERP, valor_produtos = Σ brutos e desconto
 *   = Σ desconto_item (rateio CB-05), como no CB-02. Nas vendas
 *   históricas TAR-06, valor_produtos gravado é Σ líquidos (bruto −
 *   micro desconto_item) e o desconto de cabeçalho é o desconto
 *   comercial; a leitura distingue as gerações pelo marcador
 *   técnico criado_em e valida cada uma na sua semântica, com
 *   valor_total = valor_produtos − desconto + frete nas duas.
 * - Crédito (CB-23 + decisão de Hassán de 2026-12-17): a decisão
 *   vem de Clientes.avaliarCredito sobre o valor a crédito (total −
 *   entrada). Cliente inativo bloqueia; restrição de crédito
 *   (STS-051) ou exposição projetada acima do limite exigem alçada
 *   de um Proprietário ativo, auditada (aprovador, exposição
 *   projetada e excedente); sem alçada o backend bloqueia.
 * - Desconto comercial acima da alçada configurada (CFG-0011, 10%)
 *   exige aprovador com "aprovar" em Vendas e criador ≠ aprovador
 *   (CB-24, via Permissoes.verificarAlcada).
 * - Cancelamento é ato registrado (motivo, data, usuário em
 *   auditoria + observações; PEN-T08-09): só antes de qualquer
 *   recebimento e de qualquer expedição. As contas geradas passam a
 *   Cancelada (domínio estendido na F10) e saem da exposição de
 *   crédito e dos saldos; nada é apagado. Venda com recebimento se
 *   corrige por estorno (F12); venda expedida, por retorno físico
 *   comprovado (F11, CB-09). Não há edição de venda confirmada
 *   (as contas nascem na confirmação): corrigir é cancelar e
 *   registrar uma nova venda, enquanto o cancelamento é possível.
 * - Expedição é ato físico do Estoque (matriz TAR-05): exige
 *   "visualizar" em Vendas + "criar" em Estoque (Proprietário e
 *   Operacional). O Vendedor confirma a venda; a saída é do
 *   Operacional/Proprietário. Registrar recebimento exige "criar"
 *   em Contas a Receber e Recebimentos (matriz TAR-05); a entrada
 *   da confirmação é gerada pelo sistema sob "criar" em Vendas,
 *   como as contas do recebimento na F09.
 * - Formas de pagamento: o texto é preservado; forma_pagamento_id
 *   é resolvido só por sinônimo MAPEADO ou nome canônico. "À vista"
 *   (forma) segue sem FK até a forma canônica própria da F12
 *   (decisão delegada de 2026-12-17) — nunca mapeada para Dinheiro.
 * - custo_unitario_referencia do item nasce do CMP atual (CB-10)
 *   convertido à unidade de venda; a leitura é restrita ao
 *   Proprietário pelos campos de custo (PEN-01). A margem (CB-12)
 *   consolida na F16.
 * - Escritas passam por Transacao (lock + idempotência + Operacoes),
 *   com auditoria antes/depois e invalidação do cache do dashboard.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Vendas = (function () {
  var MODULO_ID = 'MOD-06';
  var MODULO = 'Vendas';
  // Cliente generico da venda sem identificacao (criado na 2.3.0,
  // decisao de Hassan de 2026-12-19): so vende A VISTA.
  var CLIENTE_CONSUMIDOR_FINAL_ID = 'CLI-000181';
  var MODULO_CONTAS_ID = 'MOD-10';
  var MODULO_CONTAS = 'Contas a Receber e Recebimentos';
  var MODULO_ESTOQUE = 'Estoque';
  var CANAIS = ['Balcão Loja', 'Corporativo / Obra', 'WhatsApp / Televendas'];
  var TIPOS = ['Venda balcão', 'Venda corporativa', 'Venda entrega', 'Venda faturada'];
  var FORMAS_VENDA = ['Boleto / Faturado', 'Cartão', 'Dinheiro', 'PIX', 'Transferência / Prazo', 'À vista'];
  var FORMAS_RECEBIMENTO = ['Boleto', 'Cartão', 'Dinheiro', 'PIX', 'Transferência'];
  var CONTAS_DESTINO = [
    'Caixa Loja — Casa Forte',
    'Carteira Cobrança Bancária — Banco do Brasil',
    'Conta Adquirente / Cartões — Itaú',
    'Conta Corrente Principal — Banco do Brasil'
  ];
  var STATUS_VENDA = ['Paga', 'Parcialmente paga', 'Pendente', 'Cancelada'];
  var STATUS_CONTA = ['Pendente', 'Parcialmente paga', 'Paga', 'Vencida', 'Cancelada'];
  var DIAGNOSTICO_ERP = 'REGISTRADO_ERP';

  // ---------- extensão de domínios (padrão F03–F09) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F10 (somente aditivas):
   * status Cancelada nas contas a receber (cancelamento de venda),
   * condições cadastradas nas vendas e unidades de venda dos
   * produtos nos itens. Encadeia a F09.
   */
  function registrarExtensaoF10() {
    OBRAFLOW.Compras.registrarExtensaoF09();
    _estender('Contas_a_Receber', 'status_conta', ['Cancelada']);
    try {
      var condicoes = OBRAFLOW.Db.lerTabela('Condicoes_Pagamento').map(function (c) { return c.descricao; });
      _estender('Vendas', 'condicao_pagamento', condicoes);
      var produtos = OBRAFLOW.Db.lerTabela('Produtos');
      _estender('Itens_Venda', 'unidade_venda', produtos.map(function (p) { return p.unidade_venda; }));
    } catch (e) {
      if (e.codigo !== 'TABELA_AUSENTE' && e.codigo !== 'CONFIG_AUSENTE' && e.codigo !== 'CONFIG_INVALIDA') throw e;
    }
    return { extensao: 'F10', registrada: true };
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
   * Expedição (operação física): "visualizar" em Vendas + "criar" em
   * Estoque (matriz TAR-05; o serviço da F08 reconfere "criar" em
   * Estoque). Quem vende não expede sem o Estoque.
   */
  function _exigirExpedicao(sessao) {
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

  function _proximaVendaId() {
    return _proximoIdNumerico('Vendas', 'venda_id', /^VEND-(\d+)$/, 'VEND', 6);
  }

  function _proximoItemId() {
    return _proximoIdNumerico('Itens_Venda', 'item_venda_id', /^IVEND-(\d+)$/, 'IVEND', 6);
  }

  function _proximaContaId() {
    return _proximoIdNumerico('Contas_a_Receber', 'conta_receber_id', /^CREC-(\d+)$/, 'CREC', 6);
  }

  function _proximoRecebimentoId() {
    return _proximoIdNumerico('Recebimentos', 'recebimento_id', /^REC-(\d+)$/, 'REC', 6);
  }

  function _proximoCreditoId() {
    return _proximoIdNumerico('Creditos_Cliente', 'credito_id', /^CRED-(\d+)$/, 'CRED', 6);
  }

  function _proximaMovimentacaoCaixaId() {
    return _proximoIdNumerico('Movimentacoes_Caixa', 'movimentacao_caixa_id', /^CXM-(\d+)$/, 'CXM', 6);
  }

  function _numeroVenda(dataVenda) {
    var ano = dataVenda.getFullYear();
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Vendas').forEach(function (v) {
      var m = /^PV-(\d{4})-(\d+)$/.exec(String(v.numero_venda || ''));
      if (m && parseInt(m[1], 10) === ano) maximo = Math.max(maximo, parseInt(m[2], 10));
    });
    return 'PV-' + ano + '-' + OBRAFLOW.Util.preencherZeros(maximo + 1, 4);
  }

  function _numeroDocumentoBase(dataEmissao) {
    var ano = dataEmissao.getFullYear();
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Contas_a_Receber').forEach(function (c) {
      var m = /^DUP-(\d{4})-(\d{4})/.exec(String(c.numero_documento || ''));
      if (m && parseInt(m[1], 10) === ano) maximo = Math.max(maximo, parseInt(m[2], 10));
    });
    return 'DUP-' + ano + '-' + OBRAFLOW.Util.preencherZeros(maximo + 1, 4);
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

  function _ehErp(registro) {
    return !!(registro && registro.criado_em);
  }

  // ---------- leitura e derivações ----------

  function _venda(vendaId) {
    var id = _texto({ venda_id: vendaId }, 'venda_id', true, 30);
    var venda = OBRAFLOW.Db.obterPorId('Vendas', id);
    if (!venda) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Venda não encontrada: ' + id, { campo: 'venda_id', valor: id });
    }
    return venda;
  }

  function _itensDaVenda(vendaId) {
    return OBRAFLOW.Db.lerTabela('Itens_Venda').filter(function (i) {
      return String(i.venda_id) === String(vendaId);
    }).sort(function (a, b) {
      return String(a.item_venda_id) < String(b.item_venda_id) ? -1 : 1;
    });
  }

  function _contasDaVenda(vendaId) {
    return OBRAFLOW.Db.lerTabela('Contas_a_Receber').filter(function (c) {
      return String(c.venda_id) === String(vendaId);
    }).sort(function (a, b) {
      return String(a.conta_receber_id) < String(b.conta_receber_id) ? -1 : 1;
    });
  }

  function _recebimentosPorConta() {
    var mapa = {};
    OBRAFLOW.Db.lerTabela('Recebimentos').forEach(function (r) {
      var id = String(r.conta_receber_id);
      mapa[id] = mapa[id] || [];
      mapa[id].push(r);
    });
    Object.keys(mapa).forEach(function (id) {
      mapa[id].sort(function (a, b) { return String(a.recebimento_id) < String(b.recebimento_id) ? -1 : 1; });
    });
    return mapa;
  }

  function _expedidoPorItem() {
    // F11 (correção mínima registrada): expedido líquido — retornos
    // físicos comprovados (CB-09, origem RETORNO_ENTREGA) reduzem o
    // expedido, liberando reexpedição e, sem recebimento, o
    // cancelamento da venda. A saída original permanece no Kardex.
    var mapa = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var id = String(m.item_origem_id || '');
      if (!id) return;
      if (String(m.natureza_movimentacao) === 'SAIDA') {
        mapa[id] = OBRAFLOW.Util.roundQuantidade((mapa[id] || 0) + (Number(m.quantidade_saida) || 0));
      } else if (String(m.natureza_movimentacao) === 'ENTRADA' && String(m.origem_movimentacao) === 'RETORNO_ENTREGA') {
        mapa[id] = OBRAFLOW.Util.roundQuantidade((mapa[id] || 0) - (Number(m.quantidade_entrada) || 0));
      }
    });
    return mapa;
  }

  /**
   * Totais CB-04/CB-06 recalculados dos itens (nunca do gravado).
   * Vendas do ERP (criado_em): valor_produtos = Σ brutos, desconto =
   * Σ desconto_item (rateio CB-05). Vendas históricas TAR-06:
   * valor_produtos = Σ líquidos (bruto − desconto_item micro) e o
   * desconto é o comercial de cabeçalho gravado. Nas duas,
   * valor_total = valor_produtos − desconto + frete.
   */
  function _totaisVenda(venda, itens) {
    var porItem = {};
    var valorProdutos = 0;
    var descontoItens = 0;
    itens.forEach(function (i) {
      var quantidade = Number(i.quantidade) || 0;
      var preco = Number(i.preco_unitario) || 0;
      var fator = Number(i.fator_conversao) || 1;
      // Leitura/validação não pode quebrar na representação histórica
      // TAR-06 das canceladas: 64 itens preservados têm quantidade 0 e
      // valor zerado. O CB-04 continua estrito na criação (quantidade
      // > 0); aqui, quantidade não positiva vira item zerado e a
      // validação decide se isso é a cancelada histórica ou divergência.
      var calculado = quantidade > 0 ? OBRAFLOW.Calculos.calcularTotalItemVenda({
        quantidade: quantidade,
        preco_unitario: preco,
        desconto_item: Number(i.desconto_item) || 0,
        fator_conversao_venda_estoque: fator
      }) : {
        quantidade: quantidade,
        preco_unitario: preco,
        fator_conversao_venda_estoque: fator,
        valor_bruto_item: 0,
        desconto_item: 0,
        valor_total_item: 0,
        quantidade_estoque: 0
      };
      calculado.item_venda_id = i.item_venda_id;
      calculado.produto_id = i.produto_id;
      porItem[String(i.item_venda_id)] = calculado;
      descontoItens += calculado.desconto_item;
      valorProdutos += _ehErp(venda) ? calculado.valor_bruto_item : calculado.valor_total_item;
    });
    valorProdutos = OBRAFLOW.Util.round2(valorProdutos);
    descontoItens = OBRAFLOW.Util.round2(descontoItens);
    var desconto = _ehErp(venda) ? descontoItens : OBRAFLOW.Util.round2(Number(venda.desconto) || 0);
    var frete = OBRAFLOW.Util.round2(Number(venda.frete) || 0);
    return {
      calculo: {
        valor_produtos: valorProdutos,
        desconto: desconto,
        desconto_itens: descontoItens,
        frete: frete,
        valor_total: OBRAFLOW.Util.round2(valorProdutos - desconto + frete)
      },
      porItem: porItem
    };
  }

  function _consolidadoVenda(venda, totais, contas, recebimentosPorConta) {
    var recebimentos = [];
    (contas || []).forEach(function (conta) {
      (recebimentosPorConta[String(conta.conta_receber_id)] || []).forEach(function (r) { recebimentos.push(r); });
    });
    return OBRAFLOW.Calculos.calcularRecebidoConsolidado({
      valor_total: totais.calculo.valor_total,
      contas: (contas || []).map(function (c) {
        return { valor_original: Number(c.valor_original) || 0, status_conta: c.status_conta };
      }),
      recebimentos: recebimentos.map(function (r) {
        return { valor_recebido: Number(r.valor_recebido) || 0, status_recebimento: r.status_recebimento };
      }),
      cancelada: String(venda.status_venda) === 'Cancelada'
    });
  }

  function _statusVendaDerivado(venda, consolidado) {
    return OBRAFLOW.Calculos.derivarStatusVenda(consolidado).status_venda;
  }

  function _situacaoExpedicao(venda, itens, expedidoPorItem) {
    if (String(venda.status_venda) === 'Cancelada') return 'Cancelada';
    var total = 0;
    var expedido = 0;
    itens.forEach(function (i) {
      total += OBRAFLOW.Util.roundQuantidade((Number(i.quantidade) || 0) * (Number(i.fator_conversao) || 0));
      expedido += expedidoPorItem[String(i.item_venda_id)] || 0;
    });
    total = OBRAFLOW.Util.roundQuantidade(total);
    expedido = OBRAFLOW.Util.roundQuantidade(expedido);
    if (expedido <= 0) return 'Não expedida';
    if (expedido >= total) return 'Expedida';
    return 'Parcialmente expedida';
  }

  function _saldoConta(conta, recebimentos, referencia) {
    return OBRAFLOW.Calculos.calcularSaldoConta({
      valor_original: Number(conta.valor_original) || 0,
      desconto: Number(conta.desconto) || 0,
      pagamentos: (recebimentos || []).filter(function (r) {
        return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0;
      }).map(function (r) {
        return { valor_pago: Number(r.valor_recebido) || 0, data_pagamento: r.data_recebimento };
      }),
      data_vencimento: conta.data_vencimento,
      data_referencia: referencia,
      tipo_conta: 'RECEBER',
      // Corte histórico TAR-04/06: conta paga pelo atualizado gravado
      // permanece quitada (TAR04-P02); em aberto, encargos dinâmicos
      // com teto de 120 dias.
      juros_gravado: Number(conta.juros) || 0,
      multa_gravado: Number(conta.multa) || 0
    });
  }

  function _resumoConta(conta, recebimentos, referencia) {
    var cancelada = String(conta.status_conta) === 'Cancelada';
    var saldo = _saldoConta(conta, recebimentos, referencia);
    var status = cancelada ? 'Cancelada' : OBRAFLOW.Calculos.derivarStatusConta(saldo).status_conta;
    return {
      conta_receber_id: conta.conta_receber_id,
      venda_id: conta.venda_id,
      cliente_id: conta.cliente_id,
      descricao: conta.descricao,
      numero_documento: conta.numero_documento,
      data_emissao: _dataIso(conta.data_emissao),
      data_vencimento: _dataIso(conta.data_vencimento),
      valor_original: saldo.valor_original,
      desconto: saldo.desconto,
      multa: cancelada ? 0 : saldo.multa,
      juros: cancelada ? 0 : saldo.juros,
      valor_atualizado: cancelada ? saldo.valor_original : saldo.valor_atualizado,
      total_recebido: saldo.total_pago,
      saldo: cancelada ? 0 : saldo.saldo,
      dias_atraso: cancelada ? 0 : saldo.dias_atraso,
      status_conta: status,
      status_conta_gravado: conta.status_conta,
      recebimentos: (recebimentos || []).length,
      observacoes: conta.observacoes
    };
  }

  function _resumoItem(sessao, item, porItem, expedidoPorItem) {
    var calculado = porItem[String(item.item_venda_id)] || {};
    var totalEstoque = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade) || 0) * (Number(item.fator_conversao) || 0));
    var expedido = expedidoPorItem[String(item.item_venda_id)] || 0;
    var resumo = {
      item_venda_id: item.item_venda_id,
      venda_id: item.venda_id,
      produto_id: item.produto_id,
      sku: item.sku,
      quantidade: Number(item.quantidade) || 0,
      unidade_venda: item.unidade_venda,
      fator_conversao: Number(item.fator_conversao) || 0,
      quantidade_estoque: calculado.quantidade_estoque !== undefined ? calculado.quantidade_estoque : totalEstoque,
      quantidade_expedida_estoque: expedido,
      quantidade_pendente_estoque: OBRAFLOW.Util.roundQuantidade(totalEstoque - expedido),
      preco_unitario: Number(item.preco_unitario) || 0,
      desconto_item: Number(item.desconto_item) || 0,
      valor_total_item: calculado.valor_total_item,
      custo_unitario_referencia: Number(item.custo_unitario_referencia) || 0,
      observacoes: item.observacoes
    };
    return _filtrar(sessao, resumo);
  }

  function _resumoVenda(sessao, venda, itens, totais, consolidado, expedidoPorItem, contasResumo) {
    var resumo = {
      venda_id: venda.venda_id,
      numero_venda: venda.numero_venda,
      cliente_id: venda.cliente_id,
      usuario_id: venda.usuario_id,
      data_venda: _dataIso(venda.data_venda),
      hora_venda: venda.hora_venda,
      canal_venda: venda.canal_venda,
      tipo_venda: venda.tipo_venda,
      status_venda: _statusVendaDerivado(venda, consolidado),
      status_venda_gravado: venda.status_venda,
      situacao_expedicao: _situacaoExpedicao(venda, itens, expedidoPorItem),
      forma_pagamento: venda.forma_pagamento,
      condicao_pagamento: venda.condicao_pagamento,
      valor_produtos: totais.calculo.valor_produtos,
      desconto: totais.calculo.desconto,
      frete: totais.calculo.frete,
      valor_total: totais.calculo.valor_total,
      valor_recebido: consolidado.recebido_consolidado,
      saldo_a_receber: consolidado.saldo,
      excesso_credito: consolidado.excesso_credito,
      itens: itens.length,
      observacoes: venda.observacoes
    };
    // Saldo de contas só para quem pode ver Contas a Receber
    // (MOD-10): sem esta porta, o Operacional (Vendas só de leitura)
    // veria a posição financeira detalhada na listagem.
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

  function _contaDestinoPadrao(formaRecebimento) {
    // Vocabulário de Recebimentos.conta_destino (TAR-06), não o
    // conta_financeira_padrao de Formas_Pagamento (que combina caixa
    // físico e conta, ex.: "Caixa Loja — Casa Forte / CX-01 ...").
    var mapa = {
      'Dinheiro': 'Caixa Loja — Casa Forte',
      'PIX': 'Conta Corrente Principal — Banco do Brasil',
      'Transferência': 'Conta Corrente Principal — Banco do Brasil',
      'Cartão': 'Conta Adquirente / Cartões — Itaú',
      'Boleto': 'Carteira Cobrança Bancária — Banco do Brasil'
    };
    return mapa[String(formaRecebimento)] || 'Caixa Loja — Casa Forte';
  }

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

  /** Atualiza o cache financeiro da venda (status/saldos derivados). */
  function _atualizarCacheVenda(sessao, vendaId, referencia) {
    var venda = _venda(vendaId);
    var itens = _itensDaVenda(vendaId);
    var totais = _totaisVenda(venda, itens);
    var contas = _contasDaVenda(vendaId);
    var consolidado = _consolidadoVenda(venda, totais, contas, _recebimentosPorConta());
    var agora = new Date();
    var campos = {
      valor_recebido: consolidado.recebido_consolidado,
      saldo_a_receber: consolidado.saldo,
      atualizado_em: agora, atualizado_por: sessao.usuario_id
    };
    if (String(venda.status_venda) !== 'Cancelada') {
      campos.status_venda = _statusVendaDerivado(venda, consolidado);
    }
    return OBRAFLOW.Db.atualizar('Vendas', vendaId, campos);
  }

  // ---------- consultas ----------

  function catalogo(sessao) {
    registrarExtensaoF10();
    _exigir(sessao, 'visualizar');
    var clientes = OBRAFLOW.Db.lerTabela('Clientes')
      .map(function (c) {
        return {
          cliente_id: c.cliente_id,
          nome_ficticio: c.nome_ficticio,
          nome_fantasia_ficticio: c.nome_fantasia_ficticio,
          status: c.status,
          condicao_pagamento_preferencial: c.condicao_pagamento_preferencial,
          consumidor_final: c.cliente_id === CLIENTE_CONSUMIDOR_FINAL_ID
        };
      })
      .sort(function (a, b) { return String(a.cliente_id) < String(b.cliente_id) ? -1 : 1; });
    var produtos = OBRAFLOW.Db.lerTabela('Produtos')
      .filter(function (p) { return String(p.status) === 'Ativo'; })
      .map(function (p) {
        return _filtrar(sessao, {
          produto_id: p.produto_id,
          sku: p.sku,
          produto: p.produto,
          categoria_id: p.categoria_id,
          unidade_venda: p.unidade_venda,
          unidade_estoque: p.unidade_estoque,
          fator_conversao_venda_estoque: Number(p.fator_conversao_venda_estoque) || 0,
          preco_venda: Number(p['preco_venda_simulado_R$']) || 0,
          imagem_drive_id: p.imagem_drive_id || ''
        });
      })
      .sort(function (a, b) { return String(a.produto_id) < String(b.produto_id) ? -1 : 1; });
    var condicoes = OBRAFLOW.Db.lerTabela('Condicoes_Pagamento')
      .filter(function (c) { return String(c.status_condicao || 'Ativa') === 'Ativa'; })
      .map(function (c) { return c.descricao; });
    ['À vista', 'PIX à vista', '14 dias', '21 dias', '28 dias', '30/60 dias', '30/60/90 dias', 'Cartão 2x', 'Cartão 3x', 'Cartão 6x'].forEach(function (c) {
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
        expedir: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar') &&
          OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_ESTOQUE, 'criar'),
        contas_visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar'),
        contas_criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'criar'),
        valores_visiveis: sessao.perfil_acesso === 'Proprietário'
      },
      clientes: clientes,
      produtos: produtos,
      condicoes_pagamento: condicoes,
      formas_pagamento_venda: FORMAS_VENDA.slice(),
      formas_recebimento: FORMAS_RECEBIMENTO.slice(),
      contas_destino: CONTAS_DESTINO.slice(),
      canais_venda: CANAIS.slice(),
      tipos_venda: TIPOS.slice(),
      status_venda: STATUS_VENDA.slice(),
      status_conta: STATUS_CONTA.slice(),
      limite_desconto_alcada_pct: OBRAFLOW.Permissoes.limiteDescontoAlcada(),
      aviso: 'Totais, recebido consolidado, saldos e status são recalculados pelo backend (CB-04/05/06/14/15/16/17/18/19). Venda confirmada não gera saída de estoque: a expedição é um evento separado (F08/F11).'
    };
  }

  function resumo(sessao, opcoes) {
    registrarExtensaoF10();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var vendas = OBRAFLOW.Db.lerTabela('Vendas');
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
    var recebimentos = _recebimentosPorConta();
    var expedidoPorItem = _expedidoPorItem();
    var porStatus = {};
    var valorTotal = 0;
    var recebidoTotal = 0;
    var pendentesExpedicao = [];
    vendas.forEach(function (venda) {
      var itens = itensPorVenda[String(venda.venda_id)] || [];
      var totais = _totaisVenda(venda, itens);
      var consolidado = _consolidadoVenda(venda, totais, contasPorVenda[String(venda.venda_id)] || [], recebimentos);
      var status = _statusVendaDerivado(venda, consolidado);
      porStatus[status] = (porStatus[status] || 0) + 1;
      if (status !== 'Cancelada') {
        valorTotal += totais.calculo.valor_total;
        recebidoTotal += consolidado.recebido_consolidado;
        var situacao = _situacaoExpedicao(venda, itens, expedidoPorItem);
        if (situacao !== 'Expedida') {
          pendentesExpedicao.push({
            venda_id: venda.venda_id, numero_venda: venda.numero_venda,
            cliente_id: venda.cliente_id, data_venda: _dataIso(venda.data_venda),
            situacao_expedicao: situacao, valor_total: totais.calculo.valor_total
          });
        }
      }
    });
    pendentesExpedicao.sort(function (a, b) {
      if (a.data_venda !== b.data_venda) return a.data_venda < b.data_venda ? -1 : 1;
      return String(a.venda_id) < String(b.venda_id) ? -1 : 1;
    });
    var saida = {
      total_vendas: vendas.length,
      por_status: porStatus,
      valor_total_ativas: OBRAFLOW.Util.round2(valorTotal),
      valor_recebido: OBRAFLOW.Util.round2(recebidoTotal),
      saldo_a_receber: OBRAFLOW.Util.round2(valorTotal - recebidoTotal),
      pendentes_expedicao: pendentesExpedicao.slice(0, 10),
      pendentes_expedicao_total: pendentesExpedicao.length,
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar')) {
      var vencidas = { quantidade: 0, saldo: 0 };
      var abertas = { quantidade: 0, saldo: 0 };
      OBRAFLOW.Db.lerTabela('Contas_a_Receber').forEach(function (conta) {
        if (String(conta.status_conta) === 'Cancelada') return;
        var resumoConta = _resumoConta(conta, recebimentos[String(conta.conta_receber_id)], referencia);
        if (resumoConta.saldo > 0) {
          abertas.quantidade++;
          abertas.saldo = OBRAFLOW.Util.round2(abertas.saldo + resumoConta.saldo);
          if (resumoConta.status_conta === 'Vencida') {
            vencidas.quantidade++;
            vencidas.saldo = OBRAFLOW.Util.round2(vencidas.saldo + resumoConta.saldo);
          }
        }
      });
      saida.contas_abertas = abertas;
      saida.contas_vencidas = vencidas;
      var creditos = OBRAFLOW.Db.lerTabela('Creditos_Cliente').filter(function (c) {
        return String(c.status_credito) === 'ABERTO';
      });
      saida.creditos_abertos = {
        quantidade: creditos.length,
        saldo: OBRAFLOW.Util.round2(creditos.reduce(function (acc, c) { return acc + (Number(c.saldo) || 0); }, 0))
      };
    }
    return saida;
  }

  function listarVendas(sessao, opcoes) {
    registrarExtensaoF10();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var ordenarPor = String(opcoes.ordenar_por || 'data_venda');
    if (['data_venda', 'numero_venda', 'venda_id', 'valor_total'].indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor });
    }
    var ordem = String(opcoes.ordem || 'desc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('A ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: opcoes.ordem });
    }
    var statusFiltro = opcoes.status_venda ? String(opcoes.status_venda) : '';
    if (statusFiltro && STATUS_VENDA.indexOf(statusFiltro) === -1) {
      throw _erroValidacao('Status de venda inválido: ' + statusFiltro, { campo: 'status_venda', dominio: STATUS_VENDA.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var recebimentos = _recebimentosPorConta();
    var expedidoPorItem = _expedidoPorItem();
    var resumos = OBRAFLOW.Db.lerTabela('Vendas').map(function (venda) {
      var itens = _itensDaVenda(venda.venda_id);
      var totais = _totaisVenda(venda, itens);
      var contas = _contasDaVenda(venda.venda_id);
      var consolidado = _consolidadoVenda(venda, totais, contas, recebimentos);
      var contasResumo = contas.map(function (conta) {
        return _resumoConta(conta, recebimentos[String(conta.conta_receber_id)], referencia);
      });
      var resumoVenda = _resumoVenda(sessao, venda, itens, totais, consolidado, expedidoPorItem, contasResumo);
      resumoVenda._valor_ordenacao = totais.calculo.valor_total;
      return resumoVenda;
    }).filter(function (resumoVenda) {
      if (statusFiltro && resumoVenda.status_venda !== statusFiltro) return false;
      if (opcoes.cliente_id && String(resumoVenda.cliente_id) !== String(opcoes.cliente_id)) return false;
      if (opcoes.situacao_expedicao && resumoVenda.situacao_expedicao !== String(opcoes.situacao_expedicao)) return false;
      if (busca) {
        var texto = _normalizar([resumoVenda.venda_id, resumoVenda.numero_venda, resumoVenda.cliente_id, resumoVenda.status_venda].join(' '));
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
      if (comparacao === 0) comparacao = String(a.venda_id) < String(b.venda_id) ? -1 : 1;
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

  function detalheVenda(sessao, vendaId, opcoes) {
    registrarExtensaoF10();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var venda = _venda(vendaId);
    var itens = _itensDaVenda(venda.venda_id);
    var totais = _totaisVenda(venda, itens);
    var recebimentos = _recebimentosPorConta();
    var contas = _contasDaVenda(venda.venda_id);
    var consolidado = _consolidadoVenda(venda, totais, contas, recebimentos);
    var expedidoPorItem = _expedidoPorItem();
    var contasResumo = contas.map(function (conta) {
      return _resumoConta(conta, recebimentos[String(conta.conta_receber_id)], referencia);
    });
    var detalhe = {
      venda: _resumoVenda(sessao, venda, itens, totais, consolidado, expedidoPorItem, contasResumo),
      itens: itens.map(function (item) { return _resumoItem(sessao, item, totais.porItem, expedidoPorItem); }),
      recebido: {
        entrada_implicita: consolidado.entrada_implicita,
        recebido_confirmado: consolidado.recebido_confirmado,
        recebido_consolidado: consolidado.recebido_consolidado,
        saldo: consolidado.saldo,
        excesso_credito: consolidado.excesso_credito
      },
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS, 'visualizar')) {
      detalhe.contas = contasResumo;
      detalhe.recebimentos = [];
      contas.forEach(function (conta) {
        (recebimentos[String(conta.conta_receber_id)] || []).forEach(function (r) {
          detalhe.recebimentos.push(_resumoRecebimento(r));
        });
      });
    }
    return detalhe;
  }

  function _resumoRecebimento(recebimento) {
    return {
      recebimento_id: recebimento.recebimento_id,
      conta_receber_id: recebimento.conta_receber_id,
      cliente_id: recebimento.cliente_id,
      data_recebimento: _dataIso(recebimento.data_recebimento),
      valor_recebido: Number(recebimento.valor_recebido) || 0,
      forma_recebimento: recebimento.forma_recebimento,
      conta_destino: recebimento.conta_destino,
      comprovante_referencia: recebimento.comprovante_referencia,
      status_recebimento: recebimento.status_recebimento,
      observacoes: recebimento.observacoes
    };
  }

  function listarContasReceber(sessao, opcoes) {
    registrarExtensaoF10();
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
    var recebimentos = _recebimentosPorConta();
    var resumos = OBRAFLOW.Db.lerTabela('Contas_a_Receber').map(function (conta) {
      return _resumoConta(conta, recebimentos[String(conta.conta_receber_id)], referencia);
    }).filter(function (resumoConta) {
      if (statusFiltro && resumoConta.status_conta !== statusFiltro) return false;
      if (opcoes.cliente_id && String(resumoConta.cliente_id) !== String(opcoes.cliente_id)) return false;
      if (opcoes.venda_id && String(resumoConta.venda_id) !== String(opcoes.venda_id)) return false;
      if (opcoes.somente_abertas && !(resumoConta.saldo > 0)) return false;
      if (busca) {
        var texto = _normalizar([resumoConta.conta_receber_id, resumoConta.numero_documento, resumoConta.venda_id, resumoConta.cliente_id, resumoConta.descricao].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      if (a.data_vencimento !== b.data_vencimento) return a.data_vencimento < b.data_vencimento ? -1 : 1;
      return String(a.conta_receber_id) < String(b.conta_receber_id) ? -1 : 1;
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

  function detalheContaReceber(sessao, contaId, opcoes) {
    registrarExtensaoF10();
    _exigirContas(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var id = _texto({ conta_receber_id: contaId }, 'conta_receber_id', true, 30);
    var conta = OBRAFLOW.Db.obterPorId('Contas_a_Receber', id);
    if (!conta) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Conta a receber não encontrada: ' + id, { campo: 'conta_receber_id', valor: id });
    }
    var recebimentos = _recebimentosPorConta()[String(id)] || [];
    return {
      conta: _resumoConta(conta, recebimentos, referencia),
      recebimentos: recebimentos.map(_resumoRecebimento),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
  }

  // ---------- escritas: venda ----------

  function _validarItensVenda(itensDados) {
    if (!Array.isArray(itensDados) || !itensDados.length) {
      throw _erroValidacao('A venda deve possuir ao menos um item.', { campo: 'itens' });
    }
    var vistos = {};
    return itensDados.map(function (itemDados, indice) {
      itemDados = itemDados || {};
      var produtoId = _texto(itemDados, 'produto_id', true, 30);
      if (vistos[produtoId]) {
        throw _erroValidacao('Produto repetido nos itens da venda: ' + produtoId + '. Some as quantidades em um único item.', { campo: 'itens', indice: indice, produto_id: produtoId });
      }
      vistos[produtoId] = true;
      var produto = OBRAFLOW.Db.obterPorId('Produtos', produtoId);
      if (!produto) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + produtoId, { campo: 'produto_id', valor: produtoId });
      }
      if (String(produto.status) !== 'Ativo') {
        throw _erroValidacao('Produto inativo não pode ser vendido: ' + produtoId, { campo: 'produto_id', valor: produtoId, status: produto.status });
      }
      var quantidade = _inteiro(itemDados, 'quantidade', true);
      if (!(quantidade > 0)) {
        throw _erroValidacao('A quantidade do item deve ser maior que zero.', { campo: 'quantidade', indice: indice, valor: quantidade });
      }
      var precoPadrao = Number(produto['preco_venda_simulado_R$']) || 0;
      var preco = _decimal(itemDados, 'preco_unitario', false, OBRAFLOW.Util.round2(precoPadrao));
      if (preco < 0) {
        throw _erroValidacao('O preço unitário não pode ser negativo.', { campo: 'preco_unitario', indice: indice, valor: preco });
      }
      var fatorVenda = Number(produto.fator_conversao_venda_estoque) || 0;
      if (!(fatorVenda > 0)) {
        throw _erroValidacao('Produto sem fator de conversão venda→estoque válido: ' + produtoId, { campo: 'produto_id', valor: produtoId });
      }
      return {
        produto: produto,
        quantidade: quantidade,
        preco_unitario: preco,
        fator_conversao: fatorVenda,
        observacoes: _texto(itemDados, 'observacoes', false, 500)
      };
    });
  }

  function _verificarAlcadaDesconto(sessao, dados, calculo) {
    var alcada = OBRAFLOW.Permissoes.verificarAlcada(sessao, 'desconto', {
      desconto_pct: OBRAFLOW.Calculos.avaliarAlcadaDesconto({
        desconto: calculo.desconto, valor_produtos: calculo.valor_produtos,
        limite_pct: OBRAFLOW.Permissoes.limiteDescontoAlcada()
      }).desconto_pct,
      criador_id: sessao.usuario_id,
      aprovador_id: dados.aprovador_id ? String(dados.aprovador_id).trim() : '',
      modulo: MODULO
    });
    var pct = calculo.valor_produtos > 0 ? OBRAFLOW.Util.roundCasas(calculo.desconto / calculo.valor_produtos * 100, 4) : 0;
    if (alcada.exige_aprovacao && !alcada.aprovado) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', alcada.motivo,
        { desconto_pct: pct, limite: OBRAFLOW.Permissoes.limiteDescontoAlcada(), modulo: MODULO });
    }
    return { desconto_pct: pct, alcada: alcada };
  }

  /**
   * Alçada de crédito (CB-23/CB-24, decisão de Hassán de
   * 2026-12-17): quando a decisão da F07 exige alçada, o aprovador
   * deve ser um Proprietário ativo (sessão Proprietário dispensa o
   * campo). Devolve o registro da alçada para a auditoria, com o
   * excedente calculado no backend (a exposição ao Vendedor não
   * inclui o limite — PEN-01 —, mas a auditoria registra o fato).
   */
  function _validarAlcadaCredito(sessao, dados, cliente, avaliacao) {
    if (!avaliacao.decisao.exige_alcada_proprietario) return null;
    var aprovadorId = dados.alcada_credito_aprovador_id ? String(dados.alcada_credito_aprovador_id).trim() : '';
    if (!aprovadorId && sessao.perfil_acesso === 'Proprietário') aprovadorId = sessao.usuario_id;
    if (!aprovadorId) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
        avaliacao.decisao.motivo + ' Informe alcada_credito_aprovador_id de um Proprietário ativo.',
        { exige_alcada_proprietario: true, exposicao_projetada: avaliacao.exposicao_projetada, cliente_id: cliente.cliente_id });
    }
    var aprovador = OBRAFLOW.Db.obterPorId('Usuarios', aprovadorId);
    if (!aprovador || aprovador.status_usuario !== 'Ativo' || aprovador.perfil_acesso !== 'Proprietário') {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
        'A alçada de crédito deve ser de um Proprietário ativo: ' + aprovadorId,
        { alcada_credito_aprovador_id: aprovadorId, cliente_id: cliente.cliente_id });
    }
    var limite = Number(cliente.limite_credito_simulado) || 0;
    return {
      aprovador_id: aprovadorId,
      exposicao_projetada: avaliacao.exposicao_projetada,
      excedente: OBRAFLOW.Util.round2(Math.max(0, avaliacao.exposicao_projetada - limite)),
      motivo: avaliacao.decisao.motivo
    };
  }

  /**
   * Alcada de estoque na VENDA (decisao de Hassan de 2026-12-19):
   * produto sem saldo nao se vende \u2014 \u0022nao existe\u0022. A excecao
   * e a ENCOMENDA: a venda que deixaria o saldo negativo so e gravada
   * com aprovacao de um Proprietario ativo (a sessao Proprietario
   * dispensa o campo, como nas demais alcadas). Antes desta regra a
   * venda nascia livre e o negativo so era barrado na expedicao
   * (CB-08/CB-24, que continua valendo para a saida fisica).
   * Devolve o registro da alcada para a auditoria, ou null.
   */
  function _validarAlcadaEstoque(sessao, dados, itensValidados) {
    var porProduto = {};
    itensValidados.forEach(function (item) {
      var avaliacao = OBRAFLOW.Estoque.avaliarSaida(sessao, item.produto.produto_id, item.quantidade, 'venda');
      var chaveProduto = String(item.produto.produto_id);
      if (!porProduto[chaveProduto]) {
        porProduto[chaveProduto] = {
          produto_id: item.produto.produto_id,
          sku: item.produto.sku,
          saldo_atual: avaliacao.saldo_atual,
          quantidade_saida: 0
        };
      }
      porProduto[chaveProduto].quantidade_saida = OBRAFLOW.Util.roundQuantidade(
        porProduto[chaveProduto].quantidade_saida + avaliacao.quantidade_estoque);
    });
    var negativos = Object.keys(porProduto).map(function (k) { return porProduto[k]; })
      .filter(function (p) {
        p.saldo_resultante = OBRAFLOW.Util.roundQuantidade(p.saldo_atual - p.quantidade_saida);
        return p.saldo_resultante < 0;
      });
    if (!negativos.length) return null;
    var aprovadorId = dados.alcada_estoque_aprovador_id ? String(dados.alcada_estoque_aprovador_id).trim() : '';
    if (!aprovadorId && dados.alcada_aprovador_id) aprovadorId = String(dados.alcada_aprovador_id).trim();
    if (!aprovadorId && sessao.perfil_acesso === 'Propriet\u00e1rio') aprovadorId = sessao.usuario_id;
    var descricao = negativos.map(function (p) {
      return p.produto_id + ' (saldo ' + p.saldo_atual + ', resultante ' + p.saldo_resultante + ')';
    }).join('; ');
    if (!aprovadorId) {
      throw OBRAFLOW.Util.criarErro('ESTOQUE_NEGATIVO_SEM_ALCADA',
        'Produto sem saldo n\u00e3o pode ser vendido: ' + descricao + '. Venda sem estoque \u00e9 encomenda e s\u00f3 o Propriet\u00e1rio pode aprovar.',
        { exige_alcada_proprietario: true, itens_negativos: negativos });
    }
    var aprovador = OBRAFLOW.Db.obterPorId('Usuarios', aprovadorId);
    if (!aprovador || aprovador.status_usuario !== 'Ativo' || aprovador.perfil_acesso !== 'Propriet\u00e1rio') {
      throw OBRAFLOW.Util.criarErro('ESTOQUE_NEGATIVO_SEM_ALCADA',
        'Quem aprovou a encomenda n\u00e3o \u00e9 um Propriet\u00e1rio ativo: ' + aprovadorId,
        { alcada_estoque_aprovador_id: aprovadorId, itens_negativos: negativos });
    }
    return {
      aprovador_id: aprovadorId,
      itens_negativos: negativos,
      motivo: 'Encomenda aprovada pelo Propriet\u00e1rio (venda sem saldo): ' + descricao
    };
  }

  function _custoReferenciaItem(produto) {
    var fatorVenda = Number(produto.fator_conversao_venda_estoque) || 1;
    var cmp = null;
    try { cmp = OBRAFLOW.Compras.cmpValorProduto(produto.produto_id); } catch (e) { cmp = null; }
    if (cmp && isFinite(cmp.cmp)) {
      return OBRAFLOW.Util.round2(cmp.cmp * fatorVenda);
    }
    var fatorCompra = Number(produto.fator_conversao_compra_estoque) || 1;
    return OBRAFLOW.Util.round2((Number(produto['custo_compra_simulado_R$']) || 0) / fatorCompra * fatorVenda);
  }

  function _alertasEstoque(sessao, itensValidados) {
    var alertas = [];
    itensValidados.forEach(function (item) {
      try {
        var avaliacao = OBRAFLOW.Estoque.avaliarSaida(sessao, item.produto.produto_id, item.quantidade, 'venda');
        if (avaliacao.fica_negativo) {
          alertas.push({
            produto_id: item.produto.produto_id,
            sku: item.produto.sku,
            saldo_atual: avaliacao.saldo_atual,
            quantidade_estoque: avaliacao.quantidade_estoque,
            saldo_resultante: avaliacao.saldo_resultante,
            aviso: 'Estoque insuficiente: a expedição exigirá alçada do Proprietário para saldo negativo (CB-08) ou reposição prévia.'
          });
        }
      } catch (e) {
        // Alerta é consultivo: nunca bloqueia a confirmação.
      }
    });
    return alertas;
  }

  function _inserirMovimentoCaixaRecebimento(sessao, conta, recebimento, formaRecebimento, contaDestino, descricao) {
    var saldoAnterior = _ultimoSaldoCaixa();
    var valor = Number(recebimento.valor_recebido) || 0;
    var agora = new Date();
    return OBRAFLOW.Db.inserir('Movimentacoes_Caixa', {
      movimentacao_caixa_id: _proximaMovimentacaoCaixaId(),
      data_movimentacao: recebimento.data_recebimento,
      tipo_movimentacao: 'Entrada',
      natureza_movimentacao: 'ENTRADA_FINANCEIRA',
      origem_movimentacao: 'RECEBIMENTO_CLIENTE',
      documento_origem: String(conta.numero_documento) + ' (' + conta.conta_receber_id + ')',
      pagamento_id: '',
      recebimento_id: recebimento.recebimento_id,
      conta_pagar_id: '',
      conta_receber_id: conta.conta_receber_id,
      compra_id: '',
      venda_id: conta.venda_id,
      despesa_id: '',
      fornecedor_id: '',
      cliente_id: conta.cliente_id,
      descricao: descricao,
      forma_pagamento: formaRecebimento,
      conta_financeira: contaDestino,
      valor_entrada: valor,
      valor_saida: 0,
      saldo_anterior: saldoAnterior,
      saldo_resultante: OBRAFLOW.Util.round2(saldoAnterior + valor),
      status_movimentacao: 'Confirmada',
      diagnostico_conciliacao: DIAGNOSTICO_ERP,
      observacoes: 'Recebimento registrado na F10; movimento de caixa gerado na mesma operação.',
      forma_pagamento_id: _resolverFormaId(formaRecebimento),
      criado_em: agora, criado_por: sessao.usuario_id,
      atualizado_em: agora, atualizado_por: sessao.usuario_id
    });
  }

  function _gerarContasDaVenda(sessao, venda, geracao, formaVenda, operacaoId) {
    var baseDocumento = _numeroDocumentoBase(OBRAFLOW.Util.normalizarData(venda.data_venda, 'data_venda'));
    var temSaldo = geracao.saldo > 0;
    var contas = [];
    geracao.parcelas.forEach(function (parcela) {
      var numeroDocumento;
      var descricao;
      if (parcela.tipo === 'ENTRADA') {
        numeroDocumento = temSaldo ? baseDocumento + '-E' : baseDocumento;
        descricao = 'Recebível ref. ' + venda.numero_venda + ' (' + venda.venda_id + ') — Entrada (' + formaVenda + ')';
      } else {
        numeroDocumento = parcela.total_parcelas > 1 ? baseDocumento + '-P' + parcela.numero : baseDocumento;
        descricao = 'Recebível ref. ' + venda.numero_venda + ' (' + venda.venda_id + ') — ' +
          geracao.condicao_pagamento + ' (' + formaVenda + ') — Parc. ' + parcela.numero + '/' + parcela.total_parcelas;
      }
      var agora = new Date();
      var conta = OBRAFLOW.Db.inserir('Contas_a_Receber', {
        conta_receber_id: _proximaContaId(),
        venda_id: venda.venda_id,
        cliente_id: venda.cliente_id,
        descricao: descricao,
        numero_documento: numeroDocumento,
        data_emissao: OBRAFLOW.Util.normalizarData(venda.data_venda, 'data_venda'),
        data_vencimento: OBRAFLOW.Util.normalizarData(parcela.data_vencimento, 'data_vencimento'),
        valor_original: parcela.valor,
        desconto: 0,
        juros: 0,
        multa: 0,
        valor_atualizado: parcela.valor,
        status_conta: 'Pendente',
        observacoes: parcela.tipo === 'ENTRADA'
          ? 'Conta da entrada gerada na confirmação da venda (F10, CB-14); quitada pelo recebimento da entrada.'
          : 'Conta gerada na confirmação da venda (F10, CB-14: saldo em parcelas pela condição).',
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      contas.push({ conta: conta, parcela: parcela });
      _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, operacao: 'CONTA_RECEBER_GERADA',
        entidade: 'Contas_a_Receber', registro_id: conta.conta_receber_id,
        valor_depois: {
          venda_id: venda.venda_id, numero_documento: numeroDocumento,
          valor_original: parcela.valor, data_vencimento: parcela.data_vencimento,
          tipo: parcela.tipo,
          parcela: parcela.tipo === 'PARCELA' ? parcela.numero + '/' + parcela.total_parcelas : 'ENTRADA'
        },
        motivo: 'Conta a receber gerada pela confirmação da venda (CB-14).',
        operacao_id: operacaoId || ''
      });
    });
    return contas;
  }

  /**
   * Confirma a venda (CB-04/CB-05/CB-06): grava Venda + Itens, gera
   * as contas (CB-14) e registra o recebimento da entrada com caixa
   * quando há entrada. Não gera saída de estoque. Exige "criar" em
   * Vendas. dados: { cliente_id, data_venda?, hora_venda?,
   * canal_venda?, tipo_venda?, condicao_pagamento?,
   * forma_pagamento, entrada?, forma_recebimento_entrada?,
   * conta_destino_entrada?, comprovante_entrada?, desconto_total?,
   * frete?, observacoes?, aprovador_id?,
   * alcada_credito_aprovador_id?, alcada_estoque_aprovador_id?, itens: [{ produto_id, quantidade,
   * preco_unitario? }], chave_idempotencia }.
   */
  function criarVenda(sessao, dados) {
    registrarExtensaoF10();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var clienteId = _texto(dados, 'cliente_id', true, 30);
    var cliente = OBRAFLOW.Db.obterPorId('Clientes', clienteId);
    if (!cliente) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + clienteId, { campo: 'cliente_id', valor: clienteId });
    }
    var itensValidados = _validarItensVenda(dados.itens);
    var dataVenda = _data(dados, 'data_venda', false, new Date());
    var agoraBase = new Date();
    var horaVenda = _texto(dados, 'hora_venda', false, 10) ||
      OBRAFLOW.Util.preencherZeros(agoraBase.getHours(), 2) + ':' +
      OBRAFLOW.Util.preencherZeros(agoraBase.getMinutes(), 2) + ':' +
      OBRAFLOW.Util.preencherZeros(agoraBase.getSeconds(), 2);
    var canal = _texto(dados, 'canal_venda', false, 40) || 'Balcão Loja';
    if (CANAIS.indexOf(canal) === -1) {
      throw _erroValidacao('Canal de venda inválido: ' + canal, { campo: 'canal_venda', dominio: CANAIS.slice() });
    }
    var tipo = _texto(dados, 'tipo_venda', false, 40) || 'Venda balcão';
    if (TIPOS.indexOf(tipo) === -1) {
      throw _erroValidacao('Tipo de venda inválido: ' + tipo, { campo: 'tipo_venda', dominio: TIPOS.slice() });
    }
    var condicao = _texto(dados, 'condicao_pagamento', false, 60) || String(cliente.condicao_pagamento_preferencial || '').trim();
    if (!condicao) {
      throw _erroValidacao('Informe a condição de pagamento da venda.', { campo: 'condicao_pagamento' });
    }
    var plano = OBRAFLOW.Calculos.planoParcelasCondicao(condicao);
    var forma = _texto(dados, 'forma_pagamento', true, 60);
    if (FORMAS_VENDA.indexOf(forma) === -1) {
      throw _erroValidacao('Forma de pagamento da venda inválida: ' + forma, { campo: 'forma_pagamento', dominio: FORMAS_VENDA.slice() });
    }
    if (clienteId === CLIENTE_CONSUMIDOR_FINAL_ID &&
        ['Boleto / Faturado', 'Transferência / Prazo'].indexOf(forma) !== -1) {
      throw _erroValidacao('Cliente não identificado: a venda é só à vista (dinheiro, PIX ou cartão).',
        { campo: 'forma_pagamento', valor: forma });
    }
    var frete = _inteiro(dados, 'frete', false, 0);
    if (frete < 0) {
      throw _erroValidacao('O frete não pode ser negativo.', { campo: 'frete', valor: frete });
    }
    var descontoTotal = _decimal(dados, 'desconto_total', false, 0);
    var calculo = OBRAFLOW.Calculos.calcularTotalVenda({
      frete: frete,
      desconto_total: descontoTotal,
      itens: itensValidados.map(function (item) {
        return {
          produto_id: item.produto.produto_id,
          quantidade: item.quantidade,
          preco_unitario: item.preco_unitario,
          fator_conversao_venda_estoque: item.fator_conversao
        };
      })
    });
    var alcadaDesconto = _verificarAlcadaDesconto(sessao, dados, calculo);
    var aVista = plano.length === 1 && plano[0] === 0;
    var entrada = dados.entrada === undefined || dados.entrada === null || dados.entrada === ''
      ? (aVista ? calculo.valor_total : 0)
      : _decimal(dados, 'entrada', true);
    var geracao = OBRAFLOW.Calculos.gerarContasReceber({
      valor_total: calculo.valor_total,
      entrada: entrada,
      condicao_pagamento: condicao,
      data_emissao: dataVenda
    });
    if (clienteId === CLIENTE_CONSUMIDOR_FINAL_ID && geracao.saldo > 0) {
      throw _erroValidacao('Cliente não identificado: a venda é só à vista, sem deixar valor para depois.',
        { campo: 'condicao_pagamento', valor: condicao });
    }
    var valorCredito = geracao.saldo;
    var avaliacao = OBRAFLOW.Clientes.avaliarCredito(sessao, clienteId, valorCredito);
    if (avaliacao.decisao.bloqueado) {
      throw _erroValidacao(avaliacao.decisao.motivo, { campo: 'cliente_id', valor: clienteId, situacao_credito: avaliacao.situacao_credito });
    }
    var alcadaCredito = _validarAlcadaCredito(sessao, dados, cliente, avaliacao);
    var alcadaEstoque = _validarAlcadaEstoque(sessao, dados, itensValidados);
    var formaRecebimentoEntrada = '';
    var contaDestinoEntrada = '';
    var comprovanteEntrada = _texto(dados, 'comprovante_entrada', false, 60);
    if (entrada > 0) {
      formaRecebimentoEntrada = _texto(dados, 'forma_recebimento_entrada', false, 40) ||
        ({ 'PIX': 'PIX', 'Dinheiro': 'Dinheiro', 'Cartão': 'Cartão', 'Boleto / Faturado': 'Boleto', 'Transferência / Prazo': 'Transferência', 'À vista': 'Dinheiro' })[forma] || 'Dinheiro';
      if (FORMAS_RECEBIMENTO.indexOf(formaRecebimentoEntrada) === -1) {
        throw _erroValidacao('Forma de recebimento da entrada inválida: ' + formaRecebimentoEntrada, { campo: 'forma_recebimento_entrada', dominio: FORMAS_RECEBIMENTO.slice() });
      }
      contaDestinoEntrada = _texto(dados, 'conta_destino_entrada', false, 80) || _contaDestinoPadrao(formaRecebimentoEntrada);
      if (CONTAS_DESTINO.indexOf(contaDestinoEntrada) === -1) {
        throw _erroValidacao('Conta de destino da entrada inválida: ' + contaDestinoEntrada, { campo: 'conta_destino_entrada', dominio: CONTAS_DESTINO.slice() });
      }
    }
    var alertas = _alertasEstoque(sessao, itensValidados);
    var observacoes = _texto(dados, 'observacoes', false, 500) || 'Venda registrada no ObraFlow (F10).';
    var transacao = OBRAFLOW.Transacao.executar('VENDA_CRIAR', chave, function (ctx) {
      var agora = new Date();
      var statusInicial = entrada >= calculo.valor_total && calculo.valor_total > 0 ? 'Paga' : (entrada > 0 ? 'Parcialmente paga' : 'Pendente');
      if (calculo.valor_total === 0) statusInicial = 'Paga';
      var venda = OBRAFLOW.Db.inserir('Vendas', {
        venda_id: _proximaVendaId(),
        numero_venda: _numeroVenda(dataVenda),
        cliente_id: clienteId,
        usuario_id: sessao.usuario_id,
        data_venda: dataVenda,
        hora_venda: horaVenda,
        canal_venda: canal,
        tipo_venda: tipo,
        status_venda: statusInicial,
        forma_pagamento: forma,
        condicao_pagamento: condicao,
        valor_produtos: calculo.valor_produtos,
        desconto: calculo.desconto,
        frete: calculo.frete,
        valor_total: calculo.valor_total,
        valor_recebido: entrada,
        saldo_a_receber: geracao.saldo,
        observacoes: observacoes,
        forma_pagamento_id: _resolverFormaId(forma),
        condicao_pagamento_id: _resolverCondicaoId(condicao),
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var calculoPorProduto = {};
      calculo.itens.forEach(function (ci) { calculoPorProduto[String(ci.produto_id)] = ci; });
      var itensInseridos = itensValidados.map(function (item) {
        var ci = calculoPorProduto[String(item.produto.produto_id)];
        return OBRAFLOW.Db.inserir('Itens_Venda', {
          item_venda_id: _proximoItemId(),
          venda_id: venda.venda_id,
          produto_id: item.produto.produto_id,
          sku: item.produto.sku,
          quantidade: item.quantidade,
          unidade_venda: item.produto.unidade_venda,
          fator_conversao: item.fator_conversao,
          quantidade_estoque: ci.quantidade_estoque,
          preco_unitario: item.preco_unitario,
          desconto_item: ci.desconto_item,
          custo_unitario_referencia: _custoReferenciaItem(item.produto),
          valor_total_item: ci.valor_total_item,
          observacoes: item.observacoes || 'Item de venda registrado na F10.',
          criado_em: agora, criado_por: sessao.usuario_id,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
      });
      var contasGeradas = _gerarContasDaVenda(sessao, venda, geracao, forma, ctx.operacao_id);
      var recebimentoEntrada = null;
      var movimentoCaixa = null;
      if (entrada > 0) {
        var contaEntrada = contasGeradas.filter(function (c) { return c.parcela.tipo === 'ENTRADA'; })[0].conta;
        var recebimentoId = _proximoRecebimentoId();
        var numeroRecebimento = parseInt(/^REC-(\d+)$/.exec(recebimentoId)[1], 10);
        recebimentoEntrada = OBRAFLOW.Db.inserir('Recebimentos', {
          recebimento_id: recebimentoId,
          conta_receber_id: contaEntrada.conta_receber_id,
          cliente_id: clienteId,
          data_recebimento: dataVenda,
          valor_recebido: entrada,
          forma_recebimento: formaRecebimentoEntrada,
          conta_destino: contaDestinoEntrada,
          comprovante_referencia: comprovanteEntrada || ('COMP-REC-' + OBRAFLOW.Util.preencherZeros(numeroRecebimento, 5)),
          status_recebimento: 'Confirmado',
          observacoes: 'Recebimento da entrada registrado na confirmação da venda (F10, CB-14).',
          criado_em: agora, criado_por: sessao.usuario_id,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        movimentoCaixa = _inserirMovimentoCaixaRecebimento(sessao, contaEntrada, recebimentoEntrada,
          formaRecebimentoEntrada, contaDestinoEntrada,
          'Recebimento da entrada da venda ' + venda.numero_venda + ' (' + venda.venda_id + ') do cliente ' + clienteId);
        OBRAFLOW.Db.atualizar('Contas_a_Receber', contaEntrada.conta_receber_id, {
          status_conta: 'Paga', atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, operacao: 'RECEBIMENTO_ENTRADA_REGISTRADO',
          entidade: 'Recebimentos', registro_id: recebimentoId,
          valor_depois: {
            venda_id: venda.venda_id, conta_receber_id: contaEntrada.conta_receber_id,
            valor_recebido: entrada, movimentacao_caixa_id: movimentoCaixa.movimentacao_caixa_id
          },
          motivo: 'Entrada da venda registrada como recebimento próprio com caixa (TAR-06 PEN-02).',
          operacao_id: ctx.operacao_id
        });
      }
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'VENDA_CRIADA',
        entidade: 'Vendas', registro_id: venda.venda_id,
        valor_depois: {
          numero_venda: venda.numero_venda, cliente_id: clienteId,
          valor_total: calculo.valor_total, entrada: entrada, saldo: geracao.saldo,
          itens: itensInseridos.length,
          contas_geradas: contasGeradas.map(function (c) { return c.conta.conta_receber_id; }),
          desconto_pct: alcadaDesconto.desconto_pct,
          alcada_desconto: alcadaDesconto.alcada.exige_aprovacao ? alcadaDesconto.alcada.motivo : null,
          alcada_credito: alcadaCredito,
          alcada_estoque: alcadaEstoque,
          situacao_credito: avaliacao.situacao_credito,
          exposicao_projetada: avaliacao.exposicao_projetada
        },
        motivo: 'Venda confirmada na F10 (CB-04/CB-06/CB-14); sem saída de estoque até a expedição.',
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDaVenda(venda.venda_id);
      var totais = _totaisVenda(venda, itens);
      var contas = _contasDaVenda(venda.venda_id);
      var consolidado = _consolidadoVenda(venda, totais, contas, _recebimentosPorConta());
      return {
        venda: _resumoVenda(sessao, venda, itens, totais, consolidado, _expedidoPorItem(), []),
        itens: itens.map(function (item) { return _resumoItem(sessao, item, totais.porItem, _expedidoPorItem()); }),
        contas_geradas: contasGeradas.map(function (c) {
          return _resumoConta(OBRAFLOW.Db.obterPorId('Contas_a_Receber', c.conta.conta_receber_id), _recebimentosPorConta()[String(c.conta.conta_receber_id)], dataVenda);
        }),
        recebimento_entrada: recebimentoEntrada ? _resumoRecebimento(recebimentoEntrada) : null,
        movimentacao_caixa: movimentoCaixa ? {
          movimentacao_caixa_id: movimentoCaixa.movimentacao_caixa_id,
          valor_entrada: entrada,
          saldo_anterior: movimentoCaixa.saldo_anterior,
          saldo_resultante: movimentoCaixa.saldo_resultante
        } : null,
        credito: {
          situacao_credito: avaliacao.situacao_credito,
          exposicao_projetada: avaliacao.exposicao_projetada,
          exige_alcada_proprietario: avaliacao.decisao.exige_alcada_proprietario,
          alcada_aprovador_id: alcadaCredito ? alcadaCredito.aprovador_id : null
        },
        alertas_estoque: alertas,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Vendas', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Expede itens da venda (retirada no balcão ou saída para
   * entrega): registra a saída física pela F08 item a item, em
   * transações sequenciais idempotentes (chave derivada por item).
   * Repetir com a mesma chave não duplica movimento e conclui
   * saídas pendentes. dados: { itens: [{ item_venda_id, quantidade
   * (unidades de venda) }], origem? (VENDA_BALCAO|ENTREGA_VENDA),
   * entrega_id?, alcada_aprovador_id?, observacoes?,
   * chave_idempotencia }.
   */
  function expedirVenda(sessao, vendaId, dados) {
    registrarExtensaoF10();
    _exigirExpedicao(sessao);
    dados = dados || {};
    var chave = _chave(dados);
    var venda = _venda(vendaId);
    if (!Array.isArray(dados.itens) || !dados.itens.length) {
      throw _erroValidacao('A expedição deve informar ao menos um item.', { campo: 'itens' });
    }
    var origem = String(dados.origem || 'VENDA_BALCAO').toUpperCase();
    if (['VENDA_BALCAO', 'ENTREGA_VENDA'].indexOf(origem) === -1) {
      throw _erroValidacao('Origem da expedição inválida: ' + origem, { campo: 'origem', dominio: ['VENDA_BALCAO', 'ENTREGA_VENDA'] });
    }
    var entregaId = _texto(dados, 'entrega_id', false, 30);
    var observacoes = _texto(dados, 'observacoes', false, 500);

    var repetida = _repetidaSeConcluida(chave);
    var resultado;
    if (repetida) {
      resultado = repetida;
    } else {
      var transacao = OBRAFLOW.Transacao.executar('VENDA_EXPEDIR', chave, function (ctx) {
        var vendaAgora = _venda(venda.venda_id);
        if (String(vendaAgora.status_venda) === 'Cancelada') {
          throw _erroValidacao('Venda cancelada não gera saída de estoque.', { campo: 'venda_id', valor: venda.venda_id });
        }
        var itensAgora = _itensDaVenda(venda.venda_id);
        var expedidoPorItem = _expedidoPorItem();
        var porId = {};
        itensAgora.forEach(function (i) { porId[String(i.item_venda_id)] = i; });
        var vistos = {};
        var planos = dados.itens.map(function (itemDados, indice) {
          itemDados = itemDados || {};
          var itemId = _texto(itemDados, 'item_venda_id', true, 30);
          if (vistos[itemId]) {
            throw _erroValidacao('Item repetido na expedição: ' + itemId, { campo: 'itens', indice: indice, item_venda_id: itemId });
          }
          vistos[itemId] = true;
          var item = porId[itemId];
          if (!item) {
            throw _erroValidacao('Item não pertence à venda ' + venda.venda_id + ': ' + itemId, { campo: 'item_venda_id', valor: itemId });
          }
          var quantidade = _inteiro(itemDados, 'quantidade', true);
          if (!(quantidade > 0)) {
            throw _erroValidacao('A quantidade expedida do item deve ser maior que zero.', { campo: 'quantidade', indice: indice, valor: quantidade });
          }
          var fator = Number(item.fator_conversao) || 0;
          var totalEstoque = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade) || 0) * fator);
          var jaExpedido = expedidoPorItem[String(itemId)] || 0;
          var pendenteEstoque = OBRAFLOW.Util.roundQuantidade(totalEstoque - jaExpedido);
          var quantidadeEstoque = OBRAFLOW.Util.roundQuantidade(quantidade * fator);
          if (quantidadeEstoque > pendenteEstoque) {
            throw _erroValidacao('A expedição excede a quantidade ainda não expedida do item ' + itemId +
              ' (pendente ' + pendenteEstoque + ' em unidade de estoque).',
              { campo: 'quantidade', item_venda_id: itemId, pendente_estoque: pendenteEstoque, quantidade_estoque: quantidadeEstoque });
          }
          return {
            item_venda_id: itemId,
            produto_id: item.produto_id,
            quantidade: quantidade,
            quantidade_estoque: quantidadeEstoque,
            pendente_apos_estoque: OBRAFLOW.Util.roundQuantidade(pendenteEstoque - quantidadeEstoque)
          };
        });
        var auditoriaOk = _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'VENDA_EXPEDIDA',
          entidade: 'Vendas', registro_id: venda.venda_id,
          valor_depois: {
            origem: origem, entrega_id: entregaId || null,
            itens: planos.map(function (p) {
              return { item_venda_id: p.item_venda_id, quantidade: p.quantidade, quantidade_estoque: p.quantidade_estoque };
            })
          },
          motivo: 'Expedição registrada na F10 (saída física pela F08)' + (observacoes ? ': ' + observacoes : '.'),
          operacao_id: ctx.operacao_id
        });
        return {
          venda_id: venda.venda_id,
          numero_venda: venda.numero_venda,
          origem: origem,
          itens_expedidos: planos,
          saidas_estoque: [],
          auditoria_registrada: auditoriaOk
        };
      }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Vendas', registro_id: venda.venda_id, auditar: false });
      resultado = transacao.resultado;
      resultado.repetida = transacao.repetida;
      resultado.operacao_id = transacao.operacao_id;
    }

    // Saídas de estoque (F08) em transações sequenciais idempotentes:
    // a chave derivada do evento garante que repetir a expedição não
    // duplica movimento e que uma saída pendente é concluída. A
    // regra do negativo (CB-08) é aplicada pelo serviço da F08.
    var saidas = [];
    (resultado.itens_expedidos || []).forEach(function (plano) {
      var saida = OBRAFLOW.Estoque.registrarSaidaVenda(sessao, {
        item_venda_id: plano.item_venda_id,
        quantidade_estoque: plano.quantidade_estoque,
        origem: origem,
        entrega_id: entregaId,
        alcada_aprovador_id: dados.alcada_aprovador_id ? String(dados.alcada_aprovador_id).trim() : '',
        documento_origem: venda.numero_venda,
        observacoes: 'Saída por expedição da venda ' + venda.numero_venda + ' (F10).' + (observacoes ? ' ' + observacoes : ''),
        chave_idempotencia: chave + ':SAIDA:' + plano.item_venda_id
      });
      saidas.push({
        item_venda_id: plano.item_venda_id,
        movimentacao_id: saida.movimento.movimentacao_id,
        saldo: saida.saldo,
        fica_negativo: !!saida.fica_negativo,
        alcada: saida.alcada || null,
        pendente_apos: saida.pendente_apos,
        repetida: !!saida.repetida
      });
    });
    resultado.saidas_estoque = saidas;
    var vendaApos = _venda(venda.venda_id);
    var itensApos = _itensDaVenda(venda.venda_id);
    var totaisApos = _totaisVenda(vendaApos, itensApos);
    var consolidadoApos = _consolidadoVenda(vendaApos, totaisApos, _contasDaVenda(venda.venda_id), _recebimentosPorConta());
    resultado.venda = _resumoVenda(sessao, vendaApos, itensApos, totaisApos, consolidadoApos, _expedidoPorItem(), []);
    _invalidarDashboard();
    return resultado;
  }

  // ---------- escritas: recebimento (baixa) ----------

  /**
   * Registra o recebimento (baixa) de uma conta a receber: valida o
   * saldo com encargos dinâmicos na data do recebimento (CB-15/17,
   * teto 120 dias), grava o Recebimento Confirmado, o movimento de
   * caixa RECEBIMENTO_CLIENTE rastreável e o cache da conta/venda —
   * tudo na mesma operação. Excesso sobre o saldo vira
   * Creditos_Cliente ABERTO documentado (TAR-06 PEN-05). Exige
   * "criar" em Contas a Receber e Recebimentos. dados:
   * { valor_recebido, data_recebimento?, forma_recebimento,
   *   conta_destino?, comprovante_referencia?, observacoes?,
   *   chave_idempotencia }.
   */
  function registrarRecebimento(sessao, contaId, dados) {
    registrarExtensaoF10();
    _exigirContas(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ conta_receber_id: contaId }, 'conta_receber_id', true, 30);
    var conta = OBRAFLOW.Db.obterPorId('Contas_a_Receber', id);
    if (!conta) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Conta a receber não encontrada: ' + id, { campo: 'conta_receber_id', valor: id });
    }
    if (String(conta.status_conta) === 'Cancelada') {
      throw _erroValidacao('Conta cancelada (venda cancelada) não recebe baixa.', { campo: 'conta_receber_id', valor: id });
    }
    var valorRecebido = _decimal(dados, 'valor_recebido', true);
    if (!(valorRecebido > 0)) {
      throw _erroValidacao('O valor recebido deve ser maior que zero.', { campo: 'valor_recebido', valor: valorRecebido });
    }
    var dataRecebimento = _data(dados, 'data_recebimento', false, new Date());
    if (dataRecebimento.getTime() < OBRAFLOW.Util.normalizarData(conta.data_emissao, 'data_emissao').getTime()) {
      throw _erroValidacao('A data do recebimento não pode ser anterior à emissão da conta.', { campo: 'data_recebimento' });
    }
    var forma = _texto(dados, 'forma_recebimento', true, 40);
    if (FORMAS_RECEBIMENTO.indexOf(forma) === -1) {
      throw _erroValidacao('Forma de recebimento inválida: ' + forma, { campo: 'forma_recebimento', dominio: FORMAS_RECEBIMENTO.slice() });
    }
    var contaDestino = _texto(dados, 'conta_destino', false, 80) || _contaDestinoPadrao(forma);
    if (CONTAS_DESTINO.indexOf(contaDestino) === -1) {
      throw _erroValidacao('Conta de destino inválida: ' + contaDestino, { campo: 'conta_destino', dominio: CONTAS_DESTINO.slice() });
    }
    var comprovante = _texto(dados, 'comprovante_referencia', false, 60);
    var observacoes = _texto(dados, 'observacoes', false, 500);

    var transacao = OBRAFLOW.Transacao.executar('RECEBIMENTO_REGISTRAR', chave, function (ctx) {
      var contaAgora = OBRAFLOW.Db.obterPorId('Contas_a_Receber', id);
      if (String(contaAgora.status_conta) === 'Cancelada') {
        throw _erroValidacao('Conta cancelada (venda cancelada) não recebe baixa.', { campo: 'conta_receber_id', valor: id });
      }
      var recebimentos = _recebimentosPorConta()[String(id)] || [];
      var saldo = _saldoConta(contaAgora, recebimentos, dataRecebimento);
      if (saldo.saldo <= 0) {
        throw _erroValidacao('A conta já está quitada (saldo ' + saldo.saldo + '): novo recebimento geraria crédito sem baixa correspondente.',
          { campo: 'conta_receber_id', valor: id, saldo: saldo.saldo });
      }
      var excesso = OBRAFLOW.Util.round2(Math.max(0, valorRecebido - saldo.saldo));
      var comAtraso = dataRecebimento.getTime() > OBRAFLOW.Util.normalizarData(contaAgora.data_vencimento, 'data_vencimento').getTime();
      var agora = new Date();
      var recebimentoId = _proximoRecebimentoId();
      var numeroRecebimento = parseInt(/^REC-(\d+)$/.exec(recebimentoId)[1], 10);
      var recebimento = OBRAFLOW.Db.inserir('Recebimentos', {
        recebimento_id: recebimentoId,
        conta_receber_id: id,
        cliente_id: contaAgora.cliente_id,
        data_recebimento: dataRecebimento,
        valor_recebido: valorRecebido,
        forma_recebimento: forma,
        conta_destino: contaDestino,
        comprovante_referencia: comprovante || ('COMP-REC-' + OBRAFLOW.Util.preencherZeros(numeroRecebimento, 5)),
        status_recebimento: 'Confirmado',
        observacoes: observacoes || 'Recebimento registrado na F10 (CB-15/CB-16).',
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var movimentoCaixa = _inserirMovimentoCaixaRecebimento(sessao, contaAgora, recebimento, forma, contaDestino,
        'Recebimento do cliente ' + contaAgora.cliente_id + ' ref. ' + contaAgora.numero_documento + ' (' + id + ')');
      var credito = null;
      if (excesso > 0) {
        credito = OBRAFLOW.Db.inserir('Creditos_Cliente', {
          credito_id: _proximoCreditoId(),
          cliente_id: contaAgora.cliente_id,
          venda_id: contaAgora.venda_id,
          valor: excesso,
          saldo: excesso,
          status_credito: 'ABERTO',
          motivo: 'Excesso de recebimento na conta ' + id + ' (' + contaAgora.numero_documento + '), recebimento ' + recebimentoId + ' (CB-18/TAR-06 PEN-05).',
          data_credito: dataRecebimento
        });
      }
      var recebimentosApos = _recebimentosPorConta()[String(id)] || [];
      var saldoApos = _saldoConta(contaAgora, recebimentosApos, dataRecebimento);
      var statusApos = OBRAFLOW.Calculos.derivarStatusConta(saldoApos);
      var contaAtualizada = OBRAFLOW.Db.atualizar('Contas_a_Receber', id, {
        juros: saldoApos.juros,
        multa: saldoApos.multa,
        valor_atualizado: saldoApos.valor_atualizado,
        status_conta: statusApos.status_conta,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      _atualizarCacheVenda(sessao, contaAgora.venda_id, dataRecebimento);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, operacao: 'RECEBIMENTO_REGISTRADO',
        entidade: 'Recebimentos', registro_id: recebimentoId,
        valor_antes: { conta_receber_id: id, saldo: saldo.saldo },
        valor_depois: {
          conta_receber_id: id, valor_recebido: valorRecebido, com_atraso: comAtraso,
          saldo_apos: saldoApos.saldo, excesso_credito: excesso,
          credito_id: credito ? credito.credito_id : null,
          movimentacao_caixa_id: movimentoCaixa.movimentacao_caixa_id,
          multa: saldoApos.multa, juros: saldoApos.juros
        },
        motivo: 'Baixa de conta a receber com movimento de caixa (CB-15/16/18).',
        operacao_id: ctx.operacao_id
      });
      return {
        recebimento: _resumoRecebimento(recebimento),
        conta: _resumoConta(contaAtualizada, recebimentosApos, dataRecebimento),
        movimentacao_caixa: {
          movimentacao_caixa_id: movimentoCaixa.movimentacao_caixa_id,
          valor_entrada: valorRecebido,
          saldo_anterior: movimentoCaixa.saldo_anterior,
          saldo_resultante: movimentoCaixa.saldo_resultante
        },
        saldo_antes: saldo.saldo,
        saldo_apos: saldoApos.saldo,
        com_atraso: comAtraso,
        credito_gerado: credito ? {
          credito_id: credito.credito_id, cliente_id: credito.cliente_id,
          venda_id: credito.venda_id, valor: excesso, status_credito: 'ABERTO'
        } : null,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_CONTAS, entidade: 'Recebimentos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Cancela a venda (ato registrado, nunca exclusão): só antes de
   * qualquer recebimento confirmado e de qualquer expedição. As
   * contas geradas passam a Cancelada e saem da exposição/saldos.
   * Exige "aprovar" em Vendas (ação derivada cancelar, CB-24) e
   * motivo.
   */
  function cancelarVenda(sessao, vendaId, dados) {
    registrarExtensaoF10();
    _exigir(sessao, 'aprovar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var motivo = _texto(dados, 'motivo', true, 500);
    var venda = _venda(vendaId);
    var transacao = OBRAFLOW.Transacao.executar('VENDA_CANCELAR', chave, function (ctx) {
      var vendaAgora = _venda(venda.venda_id);
      if (String(vendaAgora.status_venda) === 'Cancelada') {
        throw _erroValidacao('A venda já está cancelada.', { campo: 'venda_id', valor: venda.venda_id });
      }
      var itens = _itensDaVenda(venda.venda_id);
      var expedidoPorItem = _expedidoPorItem();
      var algumExpedido = itens.some(function (i) { return (expedidoPorItem[String(i.item_venda_id)] || 0) > 0; });
      if (algumExpedido) {
        throw _erroValidacao('Venda com mercadoria expedida e ainda não retornada não pode ser cancelada: registre o retorno físico comprovado da entrega (F11, CB-09) antes do cancelamento.',
          { campo: 'venda_id', valor: venda.venda_id });
      }
      var contas = _contasDaVenda(venda.venda_id);
      var recebimentosPorConta = _recebimentosPorConta();
      var algumRecebimento = contas.some(function (conta) {
        return (recebimentosPorConta[String(conta.conta_receber_id)] || []).some(function (r) {
          return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0;
        });
      });
      if (algumRecebimento) {
        throw _erroValidacao('Venda com recebimento confirmado não pode ser cancelada: a correção é o estorno do recebimento (F12), com rastro financeiro.',
          { campo: 'venda_id', valor: venda.venda_id });
      }
      var agora = new Date();
      var registro = 'Cancelamento registrado em ' + OBRAFLOW.Util.formatarDataBr(agora) + ' por ' + sessao.usuario_id + ': ' + motivo;
      var contasCanceladas = [];
      contas.forEach(function (conta) {
        if (String(conta.status_conta) === 'Cancelada') return;
        OBRAFLOW.Db.atualizar('Contas_a_Receber', conta.conta_receber_id, {
          status_conta: 'Cancelada',
          observacoes: (conta.observacoes ? conta.observacoes + ' ' : '') + registro,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        contasCanceladas.push(conta.conta_receber_id);
      });
      var totais = _totaisVenda(vendaAgora, itens);
      var statusAntes = _statusVendaDerivado(vendaAgora, _consolidadoVenda(vendaAgora, totais, contas, recebimentosPorConta));
      var vendaAtualizada = OBRAFLOW.Db.atualizar('Vendas', venda.venda_id, {
        status_venda: 'Cancelada',
        valor_recebido: 0,
        saldo_a_receber: 0,
        observacoes: (vendaAgora.observacoes ? vendaAgora.observacoes + ' ' : '') + registro,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'VENDA_CANCELADA',
        entidade: 'Vendas', registro_id: venda.venda_id,
        valor_antes: { status_venda: statusAntes },
        valor_depois: { status_venda: 'Cancelada', contas_canceladas: contasCanceladas },
        motivo: 'Cancelamento com motivo registrado (PEN-T08-09): ' + motivo,
        operacao_id: ctx.operacao_id
      });
      var contasApos = _contasDaVenda(venda.venda_id);
      var consolidadoApos = _consolidadoVenda(vendaAtualizada, totais, contasApos, _recebimentosPorConta());
      return {
        venda: _resumoVenda(sessao, vendaAtualizada, itens, totais, consolidadoApos, expedidoPorItem, []),
        status_antes: statusAntes,
        contas_canceladas: contasCanceladas,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Vendas', registro_id: venda.venda_id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- validação histórica (critério ARQ-01 da F10) ----------

  /**
   * Valida o ciclo de vendas sobre a base migrada sem alterar dados:
   * totais CB-04/CB-06 por geração, recebido consolidado CB-18 e
   * status CB-19 contra o gravado, identidade TAR-06 (Σ contas =
   * total − entrada implícita), vencimentos pelo plano da condição,
   * contas quitadas/excessos, vínculos recebimento→caixa 1:1
   * (incl. o RECEBIMENTO_VENDA_A_VISTA histórico) e saídas de
   * estoque por item (histórico: Σ = quantidade × fator; ERP:
   * Σ ≤ quantidade × fator). Divergências são relatadas, nunca
   * corrigidas silenciosamente.
   */
  function validarVendas() {
    registrarExtensaoF10();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var vendas = OBRAFLOW.Db.lerTabela('Vendas');
    var itens = OBRAFLOW.Db.lerTabela('Itens_Venda');
    var contas = OBRAFLOW.Db.lerTabela('Contas_a_Receber');
    var recebimentos = OBRAFLOW.Db.lerTabela('Recebimentos');
    var caixa = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
    var creditos = OBRAFLOW.Db.lerTabela('Creditos_Cliente');
    var produtosPorId = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtosPorId[String(p.produto_id)] = p; });
    var itensPorVenda = {};
    itens.forEach(function (i) {
      var id = String(i.venda_id);
      itensPorVenda[id] = itensPorVenda[id] || [];
      itensPorVenda[id].push(i);
    });
    var contasPorVenda = {};
    contas.forEach(function (c) {
      var id = String(c.venda_id);
      contasPorVenda[id] = contasPorVenda[id] || [];
      contasPorVenda[id].push(c);
    });
    var recebimentosPorConta = _recebimentosPorConta();
    var expedidoPorItem = _expedidoPorItem();
    var caixaPorRecebimento = {};
    var caixaAvistaPorVenda = {};
    caixa.forEach(function (m) {
      // F12: só o movimento original (RECEBIMENTO_CLIENTE) é o vínculo
      // 1:1 da baixa; o compensatório do estorno (ESTORNO_RECEBIMENTO)
      // referencia o mesmo recebimento sem ser baixa.
      if (m.recebimento_id && String(m.origem_movimentacao) === 'RECEBIMENTO_CLIENTE') {
        var id = String(m.recebimento_id);
        caixaPorRecebimento[id] = caixaPorRecebimento[id] || [];
        caixaPorRecebimento[id].push(m);
      }
      if (String(m.origem_movimentacao) === 'RECEBIMENTO_VENDA_A_VISTA' && m.venda_id) {
        var vid = String(m.venda_id);
        caixaAvistaPorVenda[vid] = caixaAvistaPorVenda[vid] || [];
        caixaAvistaPorVenda[vid].push(m);
      }
    });

    var totalProdutos = 0;
    var totalDesconto = 0;
    var totalFrete = 0;
    var totalVendas = 0;
    var totalRecebido = 0;
    var porStatus = {};
    var vendasAvistaSemConta = 0;
    vendas.forEach(function (venda) {
      var itensVenda = itensPorVenda[String(venda.venda_id)] || [];
      var contasVenda = contasPorVenda[String(venda.venda_id)] || [];
      var totais = _totaisVenda(venda, itensVenda);
      var consolidado = _consolidadoVenda(venda, totais, contasVenda, recebimentosPorConta);
      var statusDerivado = _statusVendaDerivado(venda, consolidado);
      porStatus[statusDerivado] = (porStatus[statusDerivado] || 0) + 1;
      var cancelada = statusDerivado === 'Cancelada';
      if (!cancelada) {
        totalProdutos += totais.calculo.valor_produtos;
        totalDesconto += totais.calculo.desconto;
        totalFrete += totais.calculo.frete;
        totalVendas += totais.calculo.valor_total;
        totalRecebido += consolidado.recebido_consolidado;
      }
      if (cancelada && !_ehErp(venda)) {
        // Cancelada histórica TAR-06: cabeçalho zerado, sem contas,
        // sem recebimentos e sem saídas; itens preservados.
        if ((Number(venda.valor_produtos) || 0) !== 0 || (Number(venda.desconto) || 0) !== 0 ||
          (Number(venda.frete) || 0) !== 0 || (Number(venda.valor_recebido) || 0) !== 0) {
          divergir('CANCELADA_CABECALHO', venda.venda_id, 'cabeçalho zerado',
            'vp=' + venda.valor_produtos + ' desc=' + venda.desconto + ' frete=' + venda.frete + ' rec=' + venda.valor_recebido);
        }
        if (contasVenda.length !== 0) divergir('CANCELADA_COM_CONTAS', venda.venda_id, 0, contasVenda.length);
      } else {
        if (OBRAFLOW.Util.round2(Number(venda.valor_produtos) || 0) !== totais.calculo.valor_produtos) {
          divergir('VALOR_PRODUTOS', venda.venda_id, totais.calculo.valor_produtos, Number(venda.valor_produtos) || 0);
        }
        if (OBRAFLOW.Util.round2(Number(venda.desconto) || 0) !== totais.calculo.desconto) {
          divergir('DESCONTO_VENDA', venda.venda_id, totais.calculo.desconto, Number(venda.desconto) || 0);
        }
        if (venda.valor_total !== null && venda.valor_total !== undefined && venda.valor_total !== '' &&
          OBRAFLOW.Util.round2(Number(venda.valor_total) || 0) !== totais.calculo.valor_total) {
          divergir('VALOR_TOTAL', venda.venda_id, totais.calculo.valor_total, Number(venda.valor_total) || 0);
        }
        if (statusDerivado !== String(venda.status_venda)) {
          divergir('STATUS_VENDA', venda.venda_id, statusDerivado, String(venda.status_venda));
        }
        if (OBRAFLOW.Util.round2(Number(venda.valor_recebido) || 0) !== consolidado.recebido_consolidado) {
          divergir('VALOR_RECEBIDO', venda.venda_id, consolidado.recebido_consolidado, Number(venda.valor_recebido) || 0);
        }
        // Cache gravado: no ERP é o saldo exibido (mínimo 0, excesso à
        // parte); na geração histórica a migração grava o saldo bruto
        // (total − recebido), negativo nas vendas com excesso TAR-06.
        // Uma baixa do ERP sobre venda histórica atualiza o cache para
        // a semântica do ERP (encargos pagos não viram saldo negativo).
        var temRecebimentoErp = contasVenda.some(function (conta) {
          return (recebimentosPorConta[String(conta.conta_receber_id)] || []).some(function (r) { return _ehErp(r); });
        });
        var saldoEsperadoGravado = (_ehErp(venda) || temRecebimentoErp) ? consolidado.saldo : consolidado.saldo_bruto;
        if (venda.saldo_a_receber !== null && venda.saldo_a_receber !== undefined && venda.saldo_a_receber !== '' &&
          OBRAFLOW.Util.round2(Number(venda.saldo_a_receber) || 0) !== saldoEsperadoGravado) {
          divergir('SALDO_A_RECEBER', venda.venda_id, saldoEsperadoGravado, Number(venda.saldo_a_receber) || 0);
        }
      }
      if (cancelada && _ehErp(venda)) {
        contasVenda.forEach(function (conta) {
          if (String(conta.status_conta) !== 'Cancelada') {
            divergir('CANCELADA_CONTA_ATIVA', conta.conta_receber_id, 'Cancelada', String(conta.status_conta));
          }
        });
      }
      itensVenda.forEach(function (item) {
        var calculado = totais.porItem[String(item.item_venda_id)];
        if (!produtosPorId[String(item.produto_id)]) {
          divergir('PRODUTO_INEXISTENTE', item.item_venda_id, 'produto cadastrado', String(item.produto_id));
        }
        if ((Number(item.quantidade) || 0) <= 0 && !(cancelada && !_ehErp(venda))) {
          divergir('QUANTIDADE_ITEM', item.item_venda_id, '> 0', Number(item.quantidade) || 0);
        }
        if (calculado) {
          if (item.valor_total_item !== null && item.valor_total_item !== undefined && item.valor_total_item !== '' &&
            OBRAFLOW.Util.round2(Number(item.valor_total_item) || 0) !== calculado.valor_total_item) {
            divergir('VALOR_TOTAL_ITEM', item.item_venda_id, calculado.valor_total_item, Number(item.valor_total_item) || 0);
          }
          if (item.quantidade_estoque !== null && item.quantidade_estoque !== undefined && item.quantidade_estoque !== '' &&
            Math.abs((Number(item.quantidade_estoque) || 0) - calculado.quantidade_estoque) > 1e-9) {
            divergir('QUANTIDADE_ESTOQUE', item.item_venda_id, calculado.quantidade_estoque, Number(item.quantidade_estoque) || 0);
          }
        }
        var expedido = expedidoPorItem[String(item.item_venda_id)] || 0;
        var totalEstoque = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade) || 0) * (Number(item.fator_conversao) || 0));
        if (cancelada) {
          if (expedido !== 0) divergir('CANCELADA_COM_SAIDA', item.item_venda_id, 0, expedido);
        } else if (_ehErp(venda)) {
          // F11: expedido é líquido de retornos CB-09 — entre 0 e o
          // total do item; retorno sem saída apareceria como líquido
          // negativo e é divergência.
          if (expedido < 0) divergir('RETORNO_SEM_SAIDA', item.item_venda_id, '>= 0', expedido);
          if (expedido > totalEstoque) divergir('SAIDA_EXCEDE_ITEM', item.item_venda_id, totalEstoque, expedido);
        } else if (expedido !== totalEstoque) {
          divergir('SAIDA_ITEM', item.item_venda_id, totalEstoque, expedido);
        }
      });
      if (!cancelada) {
        // Identidade TAR-06/CB-14: Σ contas ativas = total − entrada
        // implícita (entrada implícita ≥ 0); no ERP, Σ contas = total.
        if (consolidado.entrada_implicita < 0) {
          divergir('CONTAS_EXCEDEM_TOTAL', venda.venda_id, totais.calculo.valor_total, consolidado.soma_contas);
        }
        if (_ehErp(venda) && consolidado.soma_contas !== totais.calculo.valor_total) {
          divergir('CONTAS_CB14', venda.venda_id, totais.calculo.valor_total, consolidado.soma_contas);
        }
        var plano = OBRAFLOW.Calculos.planoParcelasCondicao(venda.condicao_pagamento);
        var aVista = plano.length === 1 && plano[0] === 0;
        if (!_ehErp(venda) && aVista) {
          // TAR-06: à vista quitada na venda não gera conta (caixa
          // RECEBIMENTO_VENDA_A_VISTA pelo total); à vista não quitada
          // gera uma única conta Parc. 1/1 pelo saldo, com a entrada
          // implícita reconhecida pelo CB-18.
          var movimentosAvista = caixaAvistaPorVenda[String(venda.venda_id)] || [];
          if (contasVenda.length === 0) {
            vendasAvistaSemConta++;
            if (movimentosAvista.length !== 1) {
              divergir('CAIXA_AVISTA', venda.venda_id, 1, movimentosAvista.length);
            } else if (OBRAFLOW.Util.round2(Number(movimentosAvista[0].valor_entrada) || 0) !== totais.calculo.valor_total) {
              divergir('VALOR_CAIXA_AVISTA', venda.venda_id, totais.calculo.valor_total, Number(movimentosAvista[0].valor_entrada) || 0);
            }
          } else {
            if (contasVenda.length !== 1) {
              divergir('AVISTA_CONTAS_N', venda.venda_id, 1, contasVenda.length);
            }
            if (movimentosAvista.length !== 0) {
              divergir('AVISTA_COM_CAIXA_AVISTA', venda.venda_id, 0, movimentosAvista.length);
            }
          }
        }
        contasVenda.forEach(function (conta) {
          if (String(conta.status_conta) === 'Cancelada') return;
          var emissao = OBRAFLOW.Util.normalizarData(conta.data_emissao, 'data_emissao');
          var descricao = String(conta.descricao || '');
          var diasEsperados = null;
          if (descricao.indexOf('— Entrada') !== -1 || descricao.indexOf('- Entrada') !== -1) {
            diasEsperados = 0;
          } else {
            var m = /Parc\. (\d+)\/(\d+)/.exec(descricao);
            if (m) {
              diasEsperados = plano[parseInt(m[1], 10) - 1];
              if (diasEsperados === undefined) {
                divergir('PARCELA_FORA_DO_PLANO', conta.conta_receber_id, 'parcela dentro do plano ' + plano.join('/'), descricao);
                return;
              }
            } else if (plano.length === 1) {
              diasEsperados = plano[0];
            } else {
              divergir('PARCELA_SEM_NUMERO', conta.conta_receber_id, 'descricao com Parc. n/m', descricao);
              return;
            }
          }
          var vencimentoEsperado = OBRAFLOW.Util.formatarDataIso(_somarDias(emissao, diasEsperados));
          if (_dataIso(conta.data_vencimento) !== vencimentoEsperado) {
            divergir('VENCIMENTO_PARCELA', conta.conta_receber_id, vencimentoEsperado, _dataIso(conta.data_vencimento));
          }
        });
      }
    });

    var totalOriginal = 0;
    var totalAtualizadoGravado = 0;
    var totalConfirmado = 0;
    var saldoAbertoGravado = 0;
    var excessoTotal = 0;
    var porStatusConta = {};
    contas.forEach(function (conta) {
      var statusGravado = String(conta.status_conta || '');
      porStatusConta[statusGravado] = (porStatusConta[statusGravado] || 0) + 1;
      if (statusGravado === 'Cancelada') return;
      var atualizadoGravado = OBRAFLOW.Util.round2((Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) +
        (Number(conta.juros) || 0) + (Number(conta.multa) || 0));
      var pago = OBRAFLOW.Util.round2((recebimentosPorConta[String(conta.conta_receber_id)] || []).filter(function (r) {
        return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0;
      }).reduce(function (acc, r) { return acc + (Number(r.valor_recebido) || 0); }, 0));
      totalOriginal += Number(conta.valor_original) || 0;
      totalAtualizadoGravado += atualizadoGravado;
      totalConfirmado += pago;
      var saldoGravado = OBRAFLOW.Util.round2(atualizadoGravado - pago);
      if (saldoGravado > 0) saldoAbertoGravado += saldoGravado;
      if (saldoGravado < 0) {
        excessoTotal += -saldoGravado;
        if (_ehErp(conta)) {
          var temCredito = creditos.some(function (c) {
            return String(c.venda_id) === String(conta.venda_id) &&
              String(c.cliente_id) === String(conta.cliente_id) &&
              (Number(c.valor) || 0) >= -saldoGravado - 0.005;
          });
          if (!temCredito) {
            divergir('EXCESSO_SEM_CREDITO', conta.conta_receber_id, 'Creditos_Cliente documentando o excesso', -saldoGravado);
          }
        }
      }
      if (statusGravado === 'Paga' && saldoGravado > 0) {
        divergir('CONTA_PAGA_COM_SALDO', conta.conta_receber_id, 0, saldoGravado);
      }
      if (statusGravado !== 'Paga' && saldoGravado <= 0 && pago > 0) {
        divergir('CONTA_QUITADA_SEM_STATUS_PAGA', conta.conta_receber_id, 'Paga', statusGravado);
      }
    });
    var confirmados = 0;
    var estornados = 0;
    recebimentos.forEach(function (recebimento) {
      var confirmado = String(recebimento.status_recebimento || '').toLowerCase().indexOf('confirm') === 0;
      if (confirmado) confirmados++; else estornados++;
      var movimentos = caixaPorRecebimento[String(recebimento.recebimento_id)] || [];
      if (confirmado) {
        if (movimentos.length !== 1) {
          divergir('VINCULO_RECEBIMENTO_CAIXA', recebimento.recebimento_id, 1, movimentos.length);
        } else if (OBRAFLOW.Util.round2(Number(movimentos[0].valor_entrada) || 0) !== OBRAFLOW.Util.round2(Number(recebimento.valor_recebido) || 0)) {
          divergir('VALOR_CAIXA_RECEBIMENTO', recebimento.recebimento_id, Number(recebimento.valor_recebido) || 0, Number(movimentos[0].valor_entrada) || 0);
        }
      } else {
        // F12: recebimento estornado pelo ERP mantém o movimento
        // original marcado Estornada (os 5 históricos TAR-06 não têm
        // movimento — nada é inventado para eles).
        movimentos.forEach(function (m) {
          if (String(m.status_movimentacao) !== 'Estornada') {
            divergir('ESTORNADO_SEM_ESTORNO_CAIXA', recebimento.recebimento_id, 'Estornada', String(m.status_movimentacao));
          }
        });
      }
    });
    var caixaRecebimentos = caixa.filter(function (m) {
      return String(m.origem_movimentacao) === 'RECEBIMENTO_CLIENTE' && String(m.status_movimentacao) !== 'Estornada';
    });
    if (caixaRecebimentos.length !== confirmados) {
      divergir('CONTAGEM_CAIXA_RECEBIMENTOS', 'Movimentacoes_Caixa', confirmados, caixaRecebimentos.length);
    }
    var caixaAvista = caixa.filter(function (m) { return String(m.origem_movimentacao) === 'RECEBIMENTO_VENDA_A_VISTA'; });
    var totalCaixaAvista = OBRAFLOW.Util.round2(caixaAvista.reduce(function (acc, m) { return acc + (Number(m.valor_entrada) || 0); }, 0));
    var entradaImplicitaTotal = OBRAFLOW.Util.round2(totalRecebido - totalConfirmado);

    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        vendas: vendas.length,
        itens_venda: itens.length,
        contas_a_receber: contas.length,
        recebimentos: recebimentos.length,
        recebimentos_confirmados: confirmados,
        recebimentos_estornados: estornados,
        vendas_por_status: porStatus,
        contas_por_status: porStatusConta,
        valor_produtos: OBRAFLOW.Util.round2(totalProdutos),
        desconto: OBRAFLOW.Util.round2(totalDesconto),
        frete: OBRAFLOW.Util.round2(totalFrete),
        valor_total_vendas: OBRAFLOW.Util.round2(totalVendas),
        valor_recebido_consolidado: OBRAFLOW.Util.round2(totalRecebido),
        saldo_a_receber: OBRAFLOW.Util.round2(totalVendas - totalRecebido),
        contas_valor_original: OBRAFLOW.Util.round2(totalOriginal),
        contas_valor_atualizado_gravado: OBRAFLOW.Util.round2(totalAtualizadoGravado),
        total_recebido_confirmado: OBRAFLOW.Util.round2(totalConfirmado),
        entrada_implicita: entradaImplicitaTotal,
        saldo_aberto_gravado: OBRAFLOW.Util.round2(saldoAbertoGravado),
        excesso_recebimento: OBRAFLOW.Util.round2(excessoTotal),
        caixa_recebimentos_cliente: caixaRecebimentos.length,
        caixa_venda_a_vista: caixaAvista.length,
        caixa_venda_a_vista_total: totalCaixaAvista,
        vendas_avista_sem_conta: vendasAvistaSemConta
      }
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    MODULO_CONTAS_ID: MODULO_CONTAS_ID,
    MODULO_CONTAS: MODULO_CONTAS,
    registrarExtensaoF10: registrarExtensaoF10,
    catalogo: catalogo,
    resumo: resumo,
    listarVendas: listarVendas,
    detalheVenda: detalheVenda,
    criarVenda: criarVenda,
    expedirVenda: expedirVenda,
    cancelarVenda: cancelarVenda,
    listarContasReceber: listarContasReceber,
    detalheContaReceber: detalheContaReceber,
    registrarRecebimento: registrarRecebimento,
    // F12: a consolidação de contas (estorno de recebimento) recalcula
    // o cache da venda pela mesma rotina da F10, sem duplicar a regra.
    atualizarCacheVenda: _atualizarCacheVenda,
    validarVendas: validarVendas
  };
})();
