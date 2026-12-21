/**
 * ObraFlow — Contas.gs (F12)
 *
 * Consolidação de Contas a Pagar (MOD-09) e Contas a Receber (MOD-10):
 * a camada de gestão/consulta das contas que a F09 (compras) e a F10
 * (vendas) geram. NÃO duplica a lógica de baixa: registrarPagamento
 * segue na F09 e registrarRecebimento na F10; aqui vivem o que a
 * ARQ-01 reserva à F12:
 *
 * - Formas canônicas próprias "À vista" (FPAG-06) e "Débito em conta"
 *   (FPAG-07) — decisão de Hassán de 2026-12-17 07:45 (delegada):
 *   criar as formas em Formas_Pagamento, mapear os sinônimos SIN-012/
 *   SIN-007 para MAPEADO preservando o texto original e preencher a
 *   FK forma_pagamento_id dos 252 registros históricos (249 "À vista":
 *   145 Vendas + 104 Movimentacoes_Caixa; 3 "Débito em conta" em
 *   Compras). NUNCA mapear para Dinheiro nem Cartão de débito.
 *   garantirFormasCanonicas() é idempotente e auditado.
 * - Encargos dinâmicos TAR04-P02 via CB-15/CB-17 (multa 2% + juros
 *   0,033%/dia recalculados até a referência; tetos 90d a pagar /
 *   120d a receber). O corte histórico TAR-04/06 (31/12/2025) não é
 *   reescrito: validarContas() confere os saldos GRAVADOS.
 * - Aging/inadimplência CB-22 sobre os saldos derivados (CB-15/16).
 * - Estorno consolidado de baixas (operação já modelada: status
 *   Estornado de Recebimentos existe desde a migração TAR-06):
 *   estornarPagamento/estornarRecebimento exigem a ação derivada
 *   "estornar" (= aprovar, CB-24) no módulo dono, motivo obrigatório
 *   e geram o movimento de caixa compensatório na mesma operação —
 *   a baixa original nunca é apagada: vira Estornado/a, o movimento
 *   original é marcado Estornada e o saldo da conta reabre pelo
 *   CB-15 (que ignora baixas estornadas). O estorno de recebimento
 *   encerra o Creditos_Cliente ABERTO gerado pelo excesso daquela
 *   baixa (TAR-06 PEN-05) e recalcula o cache da venda pela F10.
 * - Créditos de cliente: exibição consolidada (listagem/resumo).
 *   Nenhuma operação nova de uso de crédito é inventada: aplicar
 *   crédito em conta não está no modelo aprovado (decisão delegada
 *   registrada no RELATORIO_F12).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Contas = (function () {
  var MODULO_PAGAR_ID = 'MOD-09';
  var MODULO_PAGAR = 'Contas a Pagar e Pagamentos';
  var MODULO_RECEBER_ID = 'MOD-10';
  var MODULO_RECEBER = 'Contas a Receber e Recebimentos';
  var STATUS_CONTA = ['Pendente', 'Parcialmente paga', 'Paga', 'Vencida', 'Cancelada'];
  var DIAGNOSTICO_ERP = 'REGISTRADO_ERP';

  var FORMAS_CANONICAS_F12 = [
    {
      forma_pagamento_id: 'FPAG-06', forma_pagamento: 'À vista',
      modalidade: 'Pagamento imediato',
      aceita_vendas_recebimentos: 'Sim', aceita_pagamentos_fornecedores: 'Sim', aceita_despesas: 'Sim',
      prazo_compensacao_padrao: '0 dias (Imediato)',
      conta_financeira_padrao: 'Caixa Loja — Casa Forte / CX-01 Caixa Físico Loja',
      status_forma_pagamento: 'Ativa',
      observacoes: 'Condição de pagamento imediato (decisão F12, 2026-12-17): forma canônica própria; não equivale a Dinheiro.'
    },
    {
      forma_pagamento_id: 'FPAG-07', forma_pagamento: 'Débito em conta',
      modalidade: 'Débito em conta corrente',
      aceita_vendas_recebimentos: 'Sim', aceita_pagamentos_fornecedores: 'Sim', aceita_despesas: 'Sim',
      prazo_compensacao_padrao: '0 dias (Imediato)',
      conta_financeira_padrao: 'Conta Corrente Principal — Banco do Brasil',
      status_forma_pagamento: 'Ativa',
      observacoes: 'Débito direto em conta corrente (decisão F12, 2026-12-17): forma canônica própria; não é Cartão de débito.'
    }
  ];
  var MAPA_FORMAS_F12 = { 'À vista': 'FPAG-06', 'Débito em conta': 'FPAG-07' };
  var TABELAS_MAPEAVEIS = [
    { tabela: 'Vendas', campo_texto: 'forma_pagamento' },
    { tabela: 'Compras', campo_texto: 'forma_pagamento' },
    { tabela: 'Pagamentos', campo_texto: 'forma_pagamento' },
    { tabela: 'Despesas', campo_texto: 'forma_pagamento' },
    { tabela: 'Movimentacoes_Caixa', campo_texto: 'forma_pagamento' }
  ];

  // ---------- extensão de domínios (padrão F03–F11) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F12 (somente aditivas):
   * as duas formas canônicas, o status Estornado de Pagamentos, os
   * movimentos compensatórios de estorno e o status Estornada do
   * movimento de caixa original. Encadeia a F11.
   */
  function registrarExtensaoF12() {
    OBRAFLOW.Entregas.registrarExtensaoF11();
    _estender('Formas_Pagamento', 'forma_pagamento_id', FORMAS_CANONICAS_F12.map(function (f) { return f.forma_pagamento_id; }));
    _estender('Formas_Pagamento', 'forma_pagamento', FORMAS_CANONICAS_F12.map(function (f) { return f.forma_pagamento; }));
    _estender('Formas_Pagamento', 'modalidade', FORMAS_CANONICAS_F12.map(function (f) { return f.modalidade; }));
    _estender('Formas_Pagamento', 'observacoes', FORMAS_CANONICAS_F12.map(function (f) { return f.observacoes; }));
    _estender('Pagamentos', 'status_pagamento', ['Estornado']);
    _estender('Movimentacoes_Caixa', 'origem_movimentacao', ['ESTORNO_PAGAMENTO', 'ESTORNO_RECEBIMENTO']);
    _estender('Movimentacoes_Caixa', 'status_movimentacao', ['Estornada']);
    return { extensao: 'F12', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _normalizar(texto) {
    return OBRAFLOW.Util.normalizarTextoBusca(texto === null || texto === undefined ? '' : String(texto));
  }

  function _texto(dados, campo, obrigatorio, maximo) {
    var valor = dados && dados[campo] !== null && dados[campo] !== undefined ? String(dados[campo]).trim() : '';
    if (obrigatorio && !valor) {
      throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
    }
    if (maximo && valor.length > maximo) {
      throw _erroValidacao('O campo "' + campo + '" excede ' + maximo + ' caracteres.', { campo: campo, valor: valor });
    }
    return valor;
  }

  function _data(dados, campo, obrigatorio, padrao) {
    var bruto = dados ? dados[campo] : undefined;
    if (bruto === null || bruto === undefined || bruto === '') {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.normalizarData(bruto, campo);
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

  function _exigirPagar(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_PAGAR, acao, { modulo_id: MODULO_PAGAR_ID, usuario_id: sessao.usuario_id });
  }

  function _exigirReceber(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_RECEBER, acao, { modulo_id: MODULO_RECEBER_ID, usuario_id: sessao.usuario_id });
  }

  function _dataIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    try {
      return OBRAFLOW.Util.formatarDataIso(OBRAFLOW.Util.normalizarData(valor, 'data'));
    } catch (e) {
      return String(valor);
    }
  }

  function _proximaMovimentacaoCaixaId() {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').forEach(function (r) {
      var m = /^CXM-(\d+)$/.exec(String(r.movimentacao_caixa_id || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador('Movimentacoes_Caixa', maximo, 'CXM');
    return OBRAFLOW.Db.gerarProximoId('Movimentacoes_Caixa', 'CXM', 6);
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

  // ---------- saldos derivados (CB-15/16, mesmos parâmetros da F09/F10) ----------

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

  function _saldoPagar(conta, pagamentos, referencia) {
    return OBRAFLOW.Calculos.calcularSaldoConta({
      valor_original: Number(conta.valor_original) || 0,
      desconto: Number(conta.desconto) || 0,
      pagamentos: (pagamentos || []).filter(function (p) {
        return String(p.status_pagamento) !== 'Estornado';
      }).map(function (p) {
        return { valor_pago: Number(p.valor_pago) || 0, data_pagamento: p.data_pagamento };
      }),
      data_vencimento: conta.data_vencimento,
      data_referencia: referencia,
      tipo_conta: 'PAGAR',
      juros_gravado: Number(conta.juros) || 0,
      multa_gravado: Number(conta.multa) || 0
    });
  }

  function _saldoReceber(conta, recebimentos, referencia) {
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
      juros_gravado: Number(conta.juros) || 0,
      multa_gravado: Number(conta.multa) || 0
    });
  }

  function _faixaAging(saldo) {
    if (saldo.saldo <= 0) return 'QUITADA';
    if (!saldo.vencida) return 'A_VENCER';
    if (saldo.dias_atraso <= 30) return 'VENCIDO_1_30';
    if (saldo.dias_atraso <= 60) return 'VENCIDO_31_60';
    if (saldo.dias_atraso <= 90) return 'VENCIDO_61_90';
    return 'VENCIDO_ACIMA_90';
  }

  function _resumoContaPagar(conta, pagamentos, referencia) {
    var saldo = _saldoPagar(conta, pagamentos, referencia);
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
      vencida: saldo.vencida,
      faixa_aging: _faixaAging(saldo),
      status_conta: status.status_conta,
      status_conta_gravado: conta.status_conta,
      pagamentos: (pagamentos || []).length,
      pagamentos_estornados: (pagamentos || []).filter(function (p) { return String(p.status_pagamento) === 'Estornado'; }).length,
      observacoes: conta.observacoes
    };
  }

  function _resumoContaReceber(conta, recebimentos, referencia) {
    var cancelada = String(conta.status_conta) === 'Cancelada';
    var saldo = _saldoReceber(conta, recebimentos, referencia);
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
      vencida: cancelada ? false : saldo.vencida,
      faixa_aging: cancelada ? 'CANCELADA' : _faixaAging(saldo),
      status_conta: status,
      status_conta_gravado: conta.status_conta,
      recebimentos: (recebimentos || []).length,
      recebimentos_estornados: (recebimentos || []).filter(function (r) { return String(r.status_recebimento) === 'Estornado'; }).length,
      observacoes: conta.observacoes
    };
  }

  function _resumoPagamento(pagamento) {
    return {
      pagamento_id: pagamento.pagamento_id,
      conta_pagar_id: pagamento.conta_pagar_id,
      fornecedor_id: pagamento.fornecedor_id,
      data_pagamento: _dataIso(pagamento.data_pagamento),
      valor_pago: Number(pagamento.valor_pago) || 0,
      forma_pagamento: pagamento.forma_pagamento,
      forma_pagamento_id: pagamento.forma_pagamento_id || null,
      conta_origem: pagamento.conta_origem,
      comprovante_referencia: pagamento.comprovante_referencia,
      status_pagamento: pagamento.status_pagamento,
      estornado: String(pagamento.status_pagamento) === 'Estornado',
      observacoes: pagamento.observacoes
    };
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
      estornado: String(recebimento.status_recebimento) === 'Estornado',
      observacoes: recebimento.observacoes
    };
  }

  function _resumoCredito(credito) {
    return {
      credito_id: credito.credito_id,
      cliente_id: credito.cliente_id,
      venda_id: credito.venda_id || '',
      valor: Number(credito.valor) || 0,
      saldo: Number(credito.saldo) || 0,
      status_credito: credito.status_credito,
      motivo: credito.motivo,
      data_credito: _dataIso(credito.data_credito)
    };
  }

  function _resumoMovimentoCaixa(m) {
    return {
      movimentacao_caixa_id: m.movimentacao_caixa_id,
      data_movimentacao: _dataIso(m.data_movimentacao),
      tipo_movimentacao: m.tipo_movimentacao,
      origem_movimentacao: m.origem_movimentacao,
      documento_origem: m.documento_origem,
      pagamento_id: m.pagamento_id || '',
      recebimento_id: m.recebimento_id || '',
      conta_pagar_id: m.conta_pagar_id || '',
      conta_receber_id: m.conta_receber_id || '',
      descricao: m.descricao,
      forma_pagamento: m.forma_pagamento,
      conta_financeira: m.conta_financeira,
      valor_entrada: Number(m.valor_entrada) || 0,
      valor_saida: Number(m.valor_saida) || 0,
      saldo_anterior: Number(m.saldo_anterior) || 0,
      saldo_resultante: Number(m.saldo_resultante) || 0,
      status_movimentacao: m.status_movimentacao,
      observacoes: m.observacoes
    };
  }

  // ---------- formas canônicas (instalação F12) ----------

  /**
   * Garante as formas canônicas FPAG-06/07, o mapeamento dos
   * sinônimos e o preenchimento da FK dos registros históricos.
   * Idempotente: reexecutar não duplica formas, não remapeia e não
   * toca registros já preenchidos. Auditado. Aceita sessão nula.
   */
  function garantirFormasCanonicas(sessao) {
    registrarExtensaoF12();
    var usuarioId = sessao && sessao.usuario_id ? sessao.usuario_id : '';
    var formasCriadas = [];
    FORMAS_CANONICAS_F12.forEach(function (forma) {
      var existente = OBRAFLOW.Db.obterPorId('Formas_Pagamento', forma.forma_pagamento_id);
      if (!existente) {
        OBRAFLOW.Db.inserir('Formas_Pagamento', forma);
        formasCriadas.push(forma.forma_pagamento_id);
        _auditarSeguro({
          usuario_id: usuarioId, modulo: MODULO_PAGAR, operacao: 'FORMA_CANONICA_CRIADA',
          entidade: 'Formas_Pagamento', registro_id: forma.forma_pagamento_id,
          valor_antes: null,
          valor_depois: { forma_pagamento: forma.forma_pagamento, modalidade: forma.modalidade },
          motivo: 'Forma canônica própria criada na F12 (decisão de Hassán, 2026-12-17): o texto não equivale a nenhuma forma existente.',
          operacao_id: ''
        });
      } else if (String(existente.forma_pagamento) !== forma.forma_pagamento) {
        throw OBRAFLOW.Util.criarErro('CONFLITO_ID', 'A forma ' + forma.forma_pagamento_id + ' já existe com outro nome: ' + existente.forma_pagamento, { forma_pagamento_id: forma.forma_pagamento_id });
      }
    });

    var sinonimosMapeados = [];
    var sinonimos = OBRAFLOW.Db.lerTabela('Formas_Pagamento_Sinonimos');
    Object.keys(MAPA_FORMAS_F12).forEach(function (texto) {
      var alvo = MAPA_FORMAS_F12[texto];
      var sinonimo = null;
      sinonimos.forEach(function (s) { if (String(s.texto_original) === texto) sinonimo = s; });
      if (!sinonimo) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Sinônimo não encontrado para o texto: ' + texto, { texto_original: texto });
      }
      if (String(sinonimo.status_mapeamento) !== 'MAPEADO' || String(sinonimo.forma_pagamento_id || '') !== alvo) {
        OBRAFLOW.Db.atualizar('Formas_Pagamento_Sinonimos', sinonimo.sinonimo_id, {
          forma_pagamento_id: alvo,
          status_mapeamento: 'MAPEADO',
          regra: 'Decisão de Hassán 2026-12-17 (F12): forma canônica própria ' + alvo + '; texto original preservado no registro e neste sinônimo.'
        });
        sinonimosMapeados.push(sinonimo.sinonimo_id);
        _auditarSeguro({
          usuario_id: usuarioId, modulo: MODULO_PAGAR, operacao: 'SINONIMO_MAPEADO_F12',
          entidade: 'Formas_Pagamento_Sinonimos', registro_id: sinonimo.sinonimo_id,
          valor_antes: { texto_original: texto, status_mapeamento: sinonimo.status_mapeamento, forma_pagamento_id: sinonimo.forma_pagamento_id || null },
          valor_depois: { texto_original: texto, status_mapeamento: 'MAPEADO', forma_pagamento_id: alvo },
          motivo: 'Mapeamento auditado da F12: o texto original é preservado; a FK passa a apontar para a forma canônica própria.',
          operacao_id: ''
        });
      }
    });

    var atualizados = {};
    var totalAtualizados = 0;
    TABELAS_MAPEAVEIS.forEach(function (def) {
      var contador = 0;
      OBRAFLOW.Db.lerTabela(def.tabela).forEach(function (registro) {
        var texto = String(registro[def.campo_texto] || '');
        var alvo = MAPA_FORMAS_F12[texto];
        if (!alvo) return;
        if (registro.forma_pagamento_id !== null && registro.forma_pagamento_id !== undefined && String(registro.forma_pagamento_id) !== '') return;
        var pk = OBRAFLOW.Schema.obterTabela(def.tabela).pk;
        OBRAFLOW.Db.atualizar(def.tabela, registro[pk], { forma_pagamento_id: alvo });
        contador++;
      });
      atualizados[def.tabela] = contador;
      totalAtualizados += contador;
    });
    if (totalAtualizados > 0) {
      _auditarSeguro({
        usuario_id: usuarioId, modulo: MODULO_PAGAR, operacao: 'MAPEAMENTO_FORMAS_APLICADO',
        entidade: 'Formas_Pagamento', registro_id: 'FPAG-06/FPAG-07',
        valor_antes: null,
        valor_depois: { registros_atualizados: atualizados, total: totalAtualizados },
        motivo: 'Preenchimento da FK forma_pagamento_id dos registros históricos com texto "À vista"/"Débito em conta" (texto original intacto).',
        operacao_id: ''
      });
    }
    _invalidarDashboard();
    return {
      formas_criadas: formasCriadas,
      formas_total: OBRAFLOW.Db.contar('Formas_Pagamento'),
      sinonimos_mapeados: sinonimosMapeados,
      registros_atualizados: atualizados,
      total_registros_atualizados: totalAtualizados,
      nao_mapeados_restantes: OBRAFLOW.Db.lerTabela('Formas_Pagamento_Sinonimos')
        .filter(function (s) { return String(s.status_mapeamento) !== 'MAPEADO'; })
        .map(function (s) { return s.texto_original; })
    };
  }

  function _estadoMapeamento() {
    var pendentes = 0;
    TABELAS_MAPEAVEIS.forEach(function (def) {
      OBRAFLOW.Db.lerTabela(def.tabela).forEach(function (registro) {
        if (MAPA_FORMAS_F12[String(registro[def.campo_texto] || '')] &&
          (registro.forma_pagamento_id === null || registro.forma_pagamento_id === undefined || String(registro.forma_pagamento_id) === '')) {
          pendentes++;
        }
      });
    });
    return {
      formas_total: OBRAFLOW.Db.contar('Formas_Pagamento'),
      canonicas_f12: FORMAS_CANONICAS_F12.every(function (f) { return !!OBRAFLOW.Db.obterPorId('Formas_Pagamento', f.forma_pagamento_id); }),
      sinonimos_nao_mapeados: OBRAFLOW.Db.lerTabela('Formas_Pagamento_Sinonimos')
        .filter(function (s) { return String(s.status_mapeamento) !== 'MAPEADO'; })
        .map(function (s) { return s.texto_original; }),
      registros_sem_fk_mapeaveis: pendentes
    };
  }

  // ---------- consultas consolidadas ----------

  function catalogo(sessao) {
    registrarExtensaoF12();
    var podePagar = OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_PAGAR, 'visualizar');
    var podeReceber = OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_RECEBER, 'visualizar');
    if (!podePagar && !podeReceber) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O perfil não visualiza Contas a Pagar nem Contas a Receber.', { perfil: sessao.perfil_acesso });
    }
    return {
      modulos: {
        pagar: { modulo_id: MODULO_PAGAR_ID, modulo: MODULO_PAGAR, visualizar: podePagar, estornar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_PAGAR, 'estornar') },
        receber: { modulo_id: MODULO_RECEBER_ID, modulo: MODULO_RECEBER, visualizar: podeReceber, estornar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_RECEBER, 'estornar') }
      },
      formas_pagamento: OBRAFLOW.Db.lerTabela('Formas_Pagamento').map(function (f) {
        return {
          forma_pagamento_id: f.forma_pagamento_id, forma_pagamento: f.forma_pagamento,
          modalidade: f.modalidade, status_forma_pagamento: f.status_forma_pagamento,
          canonica_f12: !!MAPA_FORMAS_F12[String(f.forma_pagamento)]
        };
      }),
      fornecedores: podePagar ? OBRAFLOW.Db.lerTabela('Fornecedores').map(function (f) {
        return { fornecedor_id: f.fornecedor_id, nome: f.nome_fantasia_ficticio };
      }) : [],
      clientes: podeReceber ? OBRAFLOW.Db.lerTabela('Clientes').map(function (c) {
        return { cliente_id: c.cliente_id, nome: c.nome_ficticio };
      }) : [],
      status_conta: STATUS_CONTA.slice(),
      faixas_aging: ['A_VENCER', 'VENCIDO_1_30', 'VENCIDO_31_60', 'VENCIDO_61_90', 'VENCIDO_ACIMA_90'],
      mapeamento: _estadoMapeamento(),
      aviso: 'Saldos e prazos são calculados na hora, com os encargos até a data de referência. As baixas são feitas em Compras e Vendas; aqui a conta é consultada, acompanhada e pode ser desfeita com aprovação.'
    };
  }

  function _blocoAging(tipo, referencia) {
    var contas = tipo === 'PAGAR' ? OBRAFLOW.Db.lerTabela('Contas_a_Pagar') : OBRAFLOW.Db.lerTabela('Contas_a_Receber');
    var porConta = tipo === 'PAGAR' ? _pagamentosPorConta() : _recebimentosPorConta();
    var abertas = [];
    var totalOriginal = 0;
    var totalBaixado = 0;
    var vencidas = 0;
    contas.forEach(function (conta) {
      if (tipo === 'RECEBER' && String(conta.status_conta) === 'Cancelada') return;
      var id = tipo === 'PAGAR' ? conta.conta_pagar_id : conta.conta_receber_id;
      var saldo = tipo === 'PAGAR' ? _saldoPagar(conta, porConta[String(id)], referencia) : _saldoReceber(conta, porConta[String(id)], referencia);
      totalOriginal += saldo.valor_original - saldo.desconto;
      totalBaixado += saldo.total_pago;
      if (saldo.saldo > 0) {
        abertas.push({ saldo: saldo.saldo, data_vencimento: conta.data_vencimento });
        if (saldo.vencida) vencidas++;
      }
    });
    var aging = OBRAFLOW.Calculos.calcularInadimplencia({ contas: abertas, data_referencia: referencia });
    return {
      contas_total: tipo === 'RECEBER'
        ? contas.filter(function (c) { return String(c.status_conta) !== 'Cancelada'; }).length
        : contas.length,
      valor_original_liquido: OBRAFLOW.Util.round2(totalOriginal),
      total_baixado: OBRAFLOW.Util.round2(totalBaixado),
      contas_vencidas: vencidas,
      aging: aging
    };
  }

  function resumoConsolidado(sessao, opcoes) {
    registrarExtensaoF12();
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var saida = { data_referencia: OBRAFLOW.Util.formatarDataIso(referencia) };
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_PAGAR, 'visualizar')) {
      saida.contas_a_pagar = _blocoAging('PAGAR', referencia);
      var pagamentosEstornados = OBRAFLOW.Db.lerTabela('Pagamentos').filter(function (p) { return String(p.status_pagamento) === 'Estornado'; });
      saida.contas_a_pagar.pagamentos_estornados = {
        quantidade: pagamentosEstornados.length,
        valor: OBRAFLOW.Util.round2(pagamentosEstornados.reduce(function (acc, p) { return acc + (Number(p.valor_pago) || 0); }, 0))
      };
    }
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_RECEBER, 'visualizar')) {
      saida.contas_a_receber = _blocoAging('RECEBER', referencia);
      var recebimentosEstornados = OBRAFLOW.Db.lerTabela('Recebimentos').filter(function (r) { return String(r.status_recebimento) === 'Estornado'; });
      saida.contas_a_receber.recebimentos_estornados = {
        quantidade: recebimentosEstornados.length,
        valor: OBRAFLOW.Util.round2(recebimentosEstornados.reduce(function (acc, r) { return acc + (Number(r.valor_recebido) || 0); }, 0))
      };
      var creditosAbertos = OBRAFLOW.Db.lerTabela('Creditos_Cliente').filter(function (c) { return String(c.status_credito) === 'ABERTO'; });
      saida.creditos_cliente = {
        abertos: creditosAbertos.length,
        saldo_aberto: OBRAFLOW.Util.round2(creditosAbertos.reduce(function (acc, c) { return acc + (Number(c.saldo) || 0); }, 0)),
        total_registros: OBRAFLOW.Db.contar('Creditos_Cliente')
      };
    }
    if (!saida.contas_a_pagar && !saida.contas_a_receber) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O perfil não visualiza Contas a Pagar nem Contas a Receber.', { perfil: sessao.perfil_acesso });
    }
    saida.mapeamento = _estadoMapeamento();
    return saida;
  }

  function _paginar(resumos, opcoes) {
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var total = resumos.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    return {
      total: total, pagina: pagina, tamanho: tamanho, paginas: paginas,
      pagina_ajustada: paginaAjustada, itens: resumos.slice(inicio, inicio + tamanho)
    };
  }

  function _filtrosComuns(opcoes) {
    var statusFiltro = opcoes.status_conta ? String(opcoes.status_conta) : '';
    if (statusFiltro && STATUS_CONTA.indexOf(statusFiltro) === -1) {
      throw _erroValidacao('Status de conta inválido: ' + statusFiltro, { campo: 'status_conta', dominio: STATUS_CONTA.slice() });
    }
    return {
      status: statusFiltro,
      busca: _normalizar(opcoes.busca || ''),
      referencia: opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date(),
      vencimentoDe: opcoes.vencimento_de ? OBRAFLOW.Util.normalizarData(opcoes.vencimento_de, 'vencimento_de') : null,
      vencimentoAte: opcoes.vencimento_ate ? OBRAFLOW.Util.normalizarData(opcoes.vencimento_ate, 'vencimento_ate') : null
    };
  }

  function _dentroVencimento(resumo, filtros) {
    if (!filtros.vencimentoDe && !filtros.vencimentoAte) return true;
    var vencimento = OBRAFLOW.Util.normalizarData(resumo.data_vencimento, 'data_vencimento').getTime();
    if (filtros.vencimentoDe && vencimento < filtros.vencimentoDe.getTime()) return false;
    if (filtros.vencimentoAte && vencimento > filtros.vencimentoAte.getTime()) return false;
    return true;
  }

  function listarContasPagar(sessao, opcoes) {
    registrarExtensaoF12();
    _exigirPagar(sessao, 'visualizar');
    opcoes = opcoes || {};
    var filtros = _filtrosComuns(opcoes);
    var pagamentos = _pagamentosPorConta();
    var resumos = OBRAFLOW.Db.lerTabela('Contas_a_Pagar').map(function (conta) {
      return _resumoContaPagar(conta, pagamentos[String(conta.conta_pagar_id)], filtros.referencia);
    }).filter(function (r) {
      if (filtros.status && r.status_conta !== filtros.status) return false;
      if (opcoes.fornecedor_id && String(r.fornecedor_id) !== String(opcoes.fornecedor_id)) return false;
      if (opcoes.compra_id && String(r.compra_id) !== String(opcoes.compra_id)) return false;
      if (opcoes.somente_abertas && !(r.saldo > 0)) return false;
      if (opcoes.somente_vencidas && !r.vencida) return false;
      if (opcoes.faixa_aging && r.faixa_aging !== String(opcoes.faixa_aging)) return false;
      if (!_dentroVencimento(r, filtros)) return false;
      if (filtros.busca) {
        var texto = _normalizar([r.conta_pagar_id, r.numero_documento, r.compra_id, r.fornecedor_id, r.descricao].join(' '));
        if (texto.indexOf(filtros.busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      if (a.data_vencimento !== b.data_vencimento) return a.data_vencimento < b.data_vencimento ? -1 : 1;
      return String(a.conta_pagar_id) < String(b.conta_pagar_id) ? -1 : 1;
    });
    var pagina = _paginar(resumos, opcoes);
    pagina.data_referencia = OBRAFLOW.Util.formatarDataIso(filtros.referencia);
    return pagina;
  }

  function listarContasReceber(sessao, opcoes) {
    registrarExtensaoF12();
    _exigirReceber(sessao, 'visualizar');
    opcoes = opcoes || {};
    var filtros = _filtrosComuns(opcoes);
    var recebimentos = _recebimentosPorConta();
    var resumos = OBRAFLOW.Db.lerTabela('Contas_a_Receber').map(function (conta) {
      return _resumoContaReceber(conta, recebimentos[String(conta.conta_receber_id)], filtros.referencia);
    }).filter(function (r) {
      if (filtros.status && r.status_conta !== filtros.status) return false;
      if (opcoes.cliente_id && String(r.cliente_id) !== String(opcoes.cliente_id)) return false;
      if (opcoes.venda_id && String(r.venda_id) !== String(opcoes.venda_id)) return false;
      if (opcoes.somente_abertas && !(r.saldo > 0)) return false;
      if (opcoes.somente_vencidas && !r.vencida) return false;
      if (opcoes.faixa_aging && r.faixa_aging !== String(opcoes.faixa_aging)) return false;
      if (!_dentroVencimento(r, filtros)) return false;
      if (filtros.busca) {
        var texto = _normalizar([r.conta_receber_id, r.numero_documento, r.venda_id, r.cliente_id, r.descricao].join(' '));
        if (texto.indexOf(filtros.busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      if (a.data_vencimento !== b.data_vencimento) return a.data_vencimento < b.data_vencimento ? -1 : 1;
      return String(a.conta_receber_id) < String(b.conta_receber_id) ? -1 : 1;
    });
    var pagina = _paginar(resumos, opcoes);
    pagina.data_referencia = OBRAFLOW.Util.formatarDataIso(filtros.referencia);
    return pagina;
  }

  function detalheContaPagar(sessao, contaId, opcoes) {
    registrarExtensaoF12();
    _exigirPagar(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var id = _texto({ conta_pagar_id: contaId }, 'conta_pagar_id', true, 30);
    var conta = OBRAFLOW.Db.obterPorId('Contas_a_Pagar', id);
    if (!conta) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Conta a pagar não encontrada: ' + id, { campo: 'conta_pagar_id', valor: id });
    }
    var pagamentos = _pagamentosPorConta()[String(id)] || [];
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').filter(function (m) {
      return String(m.conta_pagar_id || '') === String(id);
    }).sort(function (a, b) { return String(a.movimentacao_caixa_id) < String(b.movimentacao_caixa_id) ? -1 : 1; });
    return {
      conta: _resumoContaPagar(conta, pagamentos, referencia),
      pagamentos: pagamentos.map(_resumoPagamento),
      movimentos_caixa: movimentos.map(_resumoMovimentoCaixa),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
  }

  function detalheContaReceber(sessao, contaId, opcoes) {
    registrarExtensaoF12();
    _exigirReceber(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var id = _texto({ conta_receber_id: contaId }, 'conta_receber_id', true, 30);
    var conta = OBRAFLOW.Db.obterPorId('Contas_a_Receber', id);
    if (!conta) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Conta a receber não encontrada: ' + id, { campo: 'conta_receber_id', valor: id });
    }
    var recebimentos = _recebimentosPorConta()[String(id)] || [];
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').filter(function (m) {
      return String(m.conta_receber_id || '') === String(id);
    }).sort(function (a, b) { return String(a.movimentacao_caixa_id) < String(b.movimentacao_caixa_id) ? -1 : 1; });
    var creditos = OBRAFLOW.Db.lerTabela('Creditos_Cliente').filter(function (c) {
      return String(c.venda_id || '') === String(conta.venda_id);
    }).map(_resumoCredito);
    return {
      conta: _resumoContaReceber(conta, recebimentos, referencia),
      recebimentos: recebimentos.map(_resumoRecebimento),
      movimentos_caixa: movimentos.map(_resumoMovimentoCaixa),
      creditos_da_venda: creditos,
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
  }

  function listarCreditos(sessao, opcoes) {
    registrarExtensaoF12();
    _exigirReceber(sessao, 'visualizar');
    opcoes = opcoes || {};
    var creditos = OBRAFLOW.Db.lerTabela('Creditos_Cliente').filter(function (c) {
      if (opcoes.cliente_id && String(c.cliente_id) !== String(opcoes.cliente_id)) return false;
      if (opcoes.status_credito && String(c.status_credito) !== String(opcoes.status_credito)) return false;
      return true;
    }).map(_resumoCredito);
    creditos.sort(function (a, b) { return String(a.credito_id) < String(b.credito_id) ? -1 : 1; });
    var pagina = _paginar(creditos, opcoes);
    pagina.saldo_aberto_total = OBRAFLOW.Util.round2(creditos.filter(function (c) {
      return c.status_credito === 'ABERTO';
    }).reduce(function (acc, c) { return acc + c.saldo; }, 0));
    return pagina;
  }

  function listarBaixasEstornadas(sessao, opcoes) {
    registrarExtensaoF12();
    opcoes = opcoes || {};
    var saida = {};
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_PAGAR, 'visualizar')) {
      saida.pagamentos = OBRAFLOW.Db.lerTabela('Pagamentos')
        .filter(function (p) { return String(p.status_pagamento) === 'Estornado'; }).map(_resumoPagamento);
    }
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_RECEBER, 'visualizar')) {
      saida.recebimentos = OBRAFLOW.Db.lerTabela('Recebimentos')
        .filter(function (r) { return String(r.status_recebimento) === 'Estornado'; }).map(_resumoRecebimento);
    }
    if (!saida.pagamentos && !saida.recebimentos) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O perfil não visualiza contas.', { perfil: sessao.perfil_acesso });
    }
    return saida;
  }

  // ---------- estornos consolidados ----------

  function _movimentoOriginalCaixa(campoId, id, origem) {
    var encontrados = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').filter(function (m) {
      return String(m[campoId] || '') === String(id) && String(m.origem_movimentacao) === origem;
    });
    return encontrados.length ? encontrados[0] : null;
  }

  /**
   * Estorna um pagamento (F09) de forma consolidada: exige a ação
   * derivada "estornar" (= aprovar) em Contas a Pagar e motivo.
   * dados: { motivo, data_estorno?, chave_idempotencia }.
   */
  function estornarPagamento(sessao, pagamentoId, dados) {
    registrarExtensaoF12();
    _exigirPagar(sessao, 'estornar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ pagamento_id: pagamentoId }, 'pagamento_id', true, 30);
    var pagamento = OBRAFLOW.Db.obterPorId('Pagamentos', id);
    if (!pagamento) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Pagamento não encontrado: ' + id, { campo: 'pagamento_id', valor: id });
    }
    if (String(pagamento.status_pagamento) === 'Estornado') {
      throw _erroValidacao('O pagamento já está estornado: ' + id, { campo: 'pagamento_id', valor: id });
    }
    var motivo = _texto(dados, 'motivo', true, 500);
    var dataEstorno = _data(dados, 'data_estorno', false, new Date());
    if (dataEstorno.getTime() < OBRAFLOW.Util.normalizarData(pagamento.data_pagamento, 'data_pagamento').getTime()) {
      throw _erroValidacao('A data do estorno não pode ser anterior à data do pagamento.', { campo: 'data_estorno' });
    }

    var transacao = OBRAFLOW.Transacao.executar('ESTORNO_PAGAMENTO', chave, function (ctx) {
      var pagamentoAgora = OBRAFLOW.Db.obterPorId('Pagamentos', id);
      if (String(pagamentoAgora.status_pagamento) === 'Estornado') {
        throw _erroValidacao('O pagamento já está estornado: ' + id, { campo: 'pagamento_id', valor: id });
      }
      var conta = OBRAFLOW.Db.obterPorId('Contas_a_Pagar', pagamentoAgora.conta_pagar_id);
      var agora = new Date();
      var valor = OBRAFLOW.Util.round2(Number(pagamentoAgora.valor_pago) || 0);
      var original = _movimentoOriginalCaixa('pagamento_id', id, 'PAGAMENTO_FORNECEDOR');
      var saldoAnteriorCaixa = _ultimoSaldoCaixa();
      var reverso = OBRAFLOW.Db.inserir('Movimentacoes_Caixa', {
        movimentacao_caixa_id: _proximaMovimentacaoCaixaId(),
        data_movimentacao: dataEstorno,
        tipo_movimentacao: 'Entrada',
        natureza_movimentacao: 'ENTRADA_FINANCEIRA',
        origem_movimentacao: 'ESTORNO_PAGAMENTO',
        documento_origem: String(conta.numero_documento) + ' (' + conta.conta_pagar_id + ')',
        pagamento_id: id,
        recebimento_id: '',
        conta_pagar_id: conta.conta_pagar_id,
        conta_receber_id: '',
        compra_id: conta.compra_id,
        venda_id: '',
        despesa_id: '',
        fornecedor_id: conta.fornecedor_id,
        cliente_id: '',
        descricao: 'Estorno do pagamento ' + id + ' ao fornecedor ' + conta.fornecedor_id + ' ref. ' + conta.numero_documento,
        forma_pagamento: pagamentoAgora.forma_pagamento,
        conta_financeira: original ? original.conta_financeira : pagamentoAgora.conta_origem,
        valor_entrada: valor,
        valor_saida: 0,
        saldo_anterior: saldoAnteriorCaixa,
        saldo_resultante: OBRAFLOW.Util.round2(saldoAnteriorCaixa + valor),
        status_movimentacao: 'Confirmada',
        diagnostico_conciliacao: DIAGNOSTICO_ERP,
        observacoes: 'Estorno registrado na F12; movimento compensatório do pagamento ' + id + '. Motivo: ' + motivo,
        forma_pagamento_id: pagamentoAgora.forma_pagamento_id || null,
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      if (original && String(original.status_movimentacao) !== 'Estornada') {
        OBRAFLOW.Db.atualizar('Movimentacoes_Caixa', original.movimentacao_caixa_id, {
          status_movimentacao: 'Estornada',
          observacoes: String(original.observacoes || '') + ' [F12: movimento estornado pelo estorno do pagamento ' + id + '.]',
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
      }
      var pagamentoAtualizado = OBRAFLOW.Db.atualizar('Pagamentos', id, {
        status_pagamento: 'Estornado',
        observacoes: String(pagamentoAgora.observacoes || '') + ' [F12: estornado em ' + OBRAFLOW.Util.formatarDataIso(dataEstorno) + ' por ' + sessao.usuario_id + ': ' + motivo + ']',
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var pagamentosApos = _pagamentosPorConta()[String(conta.conta_pagar_id)] || [];
      var saldoApos = _saldoPagar(conta, pagamentosApos, dataEstorno);
      var statusApos = OBRAFLOW.Calculos.derivarStatusConta(saldoApos);
      var contaAtualizada = OBRAFLOW.Db.atualizar('Contas_a_Pagar', conta.conta_pagar_id, {
        juros: saldoApos.juros,
        multa: saldoApos.multa,
        valor_atualizado: saldoApos.valor_atualizado,
        status_conta: statusApos.status_conta,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_PAGAR, operacao: 'PAGAMENTO_ESTORNADO',
        entidade: 'Pagamentos', registro_id: id,
        valor_antes: { pagamento_id: id, status_pagamento: pagamentoAgora.status_pagamento, valor_pago: valor },
        valor_depois: {
          pagamento_id: id, status_pagamento: 'Estornado', conta_pagar_id: conta.conta_pagar_id,
          saldo_apos: saldoApos.saldo, status_conta: statusApos.status_conta,
          movimentacao_caixa_id: reverso.movimentacao_caixa_id,
          caixa_original_id: original ? original.movimentacao_caixa_id : null
        },
        motivo: motivo,
        operacao_id: ctx.operacao_id
      });
      return {
        pagamento: _resumoPagamento(pagamentoAtualizado),
        conta: _resumoContaPagar(contaAtualizada, pagamentosApos, dataEstorno),
        movimentacao_caixa: _resumoMovimentoCaixa(reverso),
        caixa_original_id: original ? original.movimentacao_caixa_id : null,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_PAGAR, entidade: 'Pagamentos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Estorna um recebimento (F10) de forma consolidada: exige a ação
   * derivada "estornar" (= aprovar) em Contas a Receber e motivo.
   * Encerra o crédito ABERTO gerado pelo excesso desta baixa e
   * recalcula o cache da venda pela rotina da F10.
   * dados: { motivo, data_estorno?, chave_idempotencia }.
   */
  function estornarRecebimento(sessao, recebimentoId, dados) {
    registrarExtensaoF12();
    _exigirReceber(sessao, 'estornar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ recebimento_id: recebimentoId }, 'recebimento_id', true, 30);
    var recebimento = OBRAFLOW.Db.obterPorId('Recebimentos', id);
    if (!recebimento) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Recebimento não encontrado: ' + id, { campo: 'recebimento_id', valor: id });
    }
    if (String(recebimento.status_recebimento) !== 'Confirmado') {
      throw _erroValidacao('Só recebimento Confirmado pode ser estornado (status atual: ' + recebimento.status_recebimento + '): ' + id, { campo: 'recebimento_id', valor: id });
    }
    var motivo = _texto(dados, 'motivo', true, 500);
    var dataEstorno = _data(dados, 'data_estorno', false, new Date());
    if (dataEstorno.getTime() < OBRAFLOW.Util.normalizarData(recebimento.data_recebimento, 'data_recebimento').getTime()) {
      throw _erroValidacao('A data do estorno não pode ser anterior à data do recebimento.', { campo: 'data_estorno' });
    }

    var transacao = OBRAFLOW.Transacao.executar('ESTORNO_RECEBIMENTO', chave, function (ctx) {
      var recebimentoAgora = OBRAFLOW.Db.obterPorId('Recebimentos', id);
      if (String(recebimentoAgora.status_recebimento) !== 'Confirmado') {
        throw _erroValidacao('Só recebimento Confirmado pode ser estornado: ' + id, { campo: 'recebimento_id', valor: id });
      }
      var conta = OBRAFLOW.Db.obterPorId('Contas_a_Receber', recebimentoAgora.conta_receber_id);
      var agora = new Date();
      var valor = OBRAFLOW.Util.round2(Number(recebimentoAgora.valor_recebido) || 0);
      var original = _movimentoOriginalCaixa('recebimento_id', id, 'RECEBIMENTO_CLIENTE');
      var saldoAnteriorCaixa = _ultimoSaldoCaixa();
      var reverso = OBRAFLOW.Db.inserir('Movimentacoes_Caixa', {
        movimentacao_caixa_id: _proximaMovimentacaoCaixaId(),
        data_movimentacao: dataEstorno,
        tipo_movimentacao: 'Saída',
        natureza_movimentacao: 'SAIDA_FINANCEIRA',
        origem_movimentacao: 'ESTORNO_RECEBIMENTO',
        documento_origem: String(conta.numero_documento) + ' (' + conta.conta_receber_id + ')',
        pagamento_id: '',
        recebimento_id: id,
        conta_pagar_id: '',
        conta_receber_id: conta.conta_receber_id,
        compra_id: '',
        venda_id: conta.venda_id,
        despesa_id: '',
        fornecedor_id: '',
        cliente_id: conta.cliente_id,
        descricao: 'Estorno do recebimento ' + id + ' do cliente ' + conta.cliente_id + ' ref. ' + conta.numero_documento,
        forma_pagamento: recebimentoAgora.forma_recebimento,
        conta_financeira: original ? original.conta_financeira : recebimentoAgora.conta_destino,
        valor_entrada: 0,
        valor_saida: valor,
        saldo_anterior: saldoAnteriorCaixa,
        saldo_resultante: OBRAFLOW.Util.round2(saldoAnteriorCaixa - valor),
        status_movimentacao: 'Confirmada',
        diagnostico_conciliacao: DIAGNOSTICO_ERP,
        observacoes: 'Estorno registrado na F12; movimento compensatório do recebimento ' + id + '. Motivo: ' + motivo,
        forma_pagamento_id: null,
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      if (original && String(original.status_movimentacao) !== 'Estornada') {
        OBRAFLOW.Db.atualizar('Movimentacoes_Caixa', original.movimentacao_caixa_id, {
          status_movimentacao: 'Estornada',
          observacoes: String(original.observacoes || '') + ' [F12: movimento estornado pelo estorno do recebimento ' + id + '.]',
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
      }
      var recebimentoAtualizado = OBRAFLOW.Db.atualizar('Recebimentos', id, {
        status_recebimento: 'Estornado',
        observacoes: String(recebimentoAgora.observacoes || '') + ' [F12: estornado em ' + OBRAFLOW.Util.formatarDataIso(dataEstorno) + ' por ' + sessao.usuario_id + ': ' + motivo + ']',
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var creditoEncerrado = null;
      OBRAFLOW.Db.lerTabela('Creditos_Cliente').forEach(function (credito) {
        if (creditoEncerrado) return;
        if (String(credito.status_credito) === 'ABERTO' &&
          String(credito.venda_id || '') === String(conta.venda_id) &&
          String(credito.cliente_id) === String(conta.cliente_id) &&
          String(credito.motivo || '').indexOf(id) !== -1) {
          var atualizado = OBRAFLOW.Db.atualizar('Creditos_Cliente', credito.credito_id, {
            saldo: 0,
            status_credito: 'ENCERRADO',
            motivo: String(credito.motivo || '') + ' [F12: encerrado pelo estorno do recebimento ' + id + '.]'
          });
          creditoEncerrado = _resumoCredito(atualizado);
        }
      });
      var recebimentosApos = _recebimentosPorConta()[String(conta.conta_receber_id)] || [];
      var saldoApos = _saldoReceber(conta, recebimentosApos, dataEstorno);
      var statusApos = OBRAFLOW.Calculos.derivarStatusConta(saldoApos);
      var contaAtualizada = OBRAFLOW.Db.atualizar('Contas_a_Receber', conta.conta_receber_id, {
        juros: saldoApos.juros,
        multa: saldoApos.multa,
        valor_atualizado: saldoApos.valor_atualizado,
        status_conta: statusApos.status_conta,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      OBRAFLOW.Vendas.atualizarCacheVenda(sessao, conta.venda_id, dataEstorno);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_RECEBER, operacao: 'RECEBIMENTO_ESTORNADO',
        entidade: 'Recebimentos', registro_id: id,
        valor_antes: { recebimento_id: id, status_recebimento: 'Confirmado', valor_recebido: valor },
        valor_depois: {
          recebimento_id: id, status_recebimento: 'Estornado', conta_receber_id: conta.conta_receber_id,
          saldo_apos: saldoApos.saldo, status_conta: statusApos.status_conta,
          movimentacao_caixa_id: reverso.movimentacao_caixa_id,
          caixa_original_id: original ? original.movimentacao_caixa_id : null,
          credito_encerrado_id: creditoEncerrado ? creditoEncerrado.credito_id : null
        },
        motivo: motivo,
        operacao_id: ctx.operacao_id
      });
      return {
        recebimento: _resumoRecebimento(recebimentoAtualizado),
        conta: _resumoContaReceber(contaAtualizada, recebimentosApos, dataEstorno),
        movimentacao_caixa: _resumoMovimentoCaixa(reverso),
        caixa_original_id: original ? original.movimentacao_caixa_id : null,
        credito_encerrado: creditoEncerrado,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_RECEBER, entidade: 'Recebimentos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- validação histórica consolidada ----------

  /**
   * Valida as contas sobre a base migrada (TAR-04B/TAR-06) sem alterar
   * dados: contagens e totais gravados ao centavo, FKs das baixas,
   * estado do mapeamento de formas e coerência do aging (CB-22) com
   * os saldos CB-15 no corte histórico de 31/12/2025 (TAR04-P02).
   */
  function validarContas() {
    registrarExtensaoF12();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var referenciaCorte = OBRAFLOW.Util.normalizarData('2025-12-31', 'data_referencia');

    var contasPagar = OBRAFLOW.Db.lerTabela('Contas_a_Pagar');
    var pagamentos = OBRAFLOW.Db.lerTabela('Pagamentos');
    var pagamentosPorConta = _pagamentosPorConta();
    var comprasIds = {};
    OBRAFLOW.Db.lerTabela('Compras').forEach(function (c) { comprasIds[String(c.compra_id)] = true; });
    var fornecedoresIds = {};
    OBRAFLOW.Db.lerTabela('Fornecedores').forEach(function (f) { fornecedoresIds[String(f.fornecedor_id)] = true; });
    var pagarOriginal = 0;
    var pagarAtualizadoGravado = 0;
    var pagarPago = 0;
    contasPagar.forEach(function (conta) {
      if (!comprasIds[String(conta.compra_id)]) divergir('CONTA_PAGAR_SEM_COMPRA', conta.conta_pagar_id, 'compra existente', String(conta.compra_id));
      if (!fornecedoresIds[String(conta.fornecedor_id)]) divergir('CONTA_PAGAR_SEM_FORNECEDOR', conta.conta_pagar_id, 'fornecedor existente', String(conta.fornecedor_id));
      var atualizado = OBRAFLOW.Util.round2((Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) + (Number(conta.juros) || 0) + (Number(conta.multa) || 0));
      var pago = OBRAFLOW.Util.round2((pagamentosPorConta[String(conta.conta_pagar_id)] || []).filter(function (p) {
        return String(p.status_pagamento) !== 'Estornado';
      }).reduce(function (acc, p) { return acc + (Number(p.valor_pago) || 0); }, 0));
      pagarOriginal += Number(conta.valor_original) || 0;
      pagarAtualizadoGravado += atualizado;
      pagarPago += pago;
    });
    var contasPagarIds = {};
    contasPagar.forEach(function (c) { contasPagarIds[String(c.conta_pagar_id)] = true; });
    pagamentos.forEach(function (p) {
      if (!contasPagarIds[String(p.conta_pagar_id)]) divergir('PAGAMENTO_SEM_CONTA', p.pagamento_id, 'conta existente', String(p.conta_pagar_id));
    });
    var pagarSaldoAbertoGravado = OBRAFLOW.Util.round2(pagarAtualizadoGravado - pagarPago);

    var contasReceber = OBRAFLOW.Db.lerTabela('Contas_a_Receber');
    var recebimentos = OBRAFLOW.Db.lerTabela('Recebimentos');
    var recebimentosPorConta = _recebimentosPorConta();
    var vendasIds = {};
    OBRAFLOW.Db.lerTabela('Vendas').forEach(function (v) { vendasIds[String(v.venda_id)] = true; });
    var clientesIds = {};
    OBRAFLOW.Db.lerTabela('Clientes').forEach(function (c) { clientesIds[String(c.cliente_id)] = true; });
    var receberOriginal = 0;
    var receberAtualizadoGravado = 0;
    var receberConfirmado = 0;
    var receberCanceladas = 0;
    contasReceber.forEach(function (conta) {
      if (String(conta.status_conta) === 'Cancelada') { receberCanceladas++; return; }
      if (!vendasIds[String(conta.venda_id)]) divergir('CONTA_RECEBER_SEM_VENDA', conta.conta_receber_id, 'venda existente', String(conta.venda_id));
      if (!clientesIds[String(conta.cliente_id)]) divergir('CONTA_RECEBER_SEM_CLIENTE', conta.conta_receber_id, 'cliente existente', String(conta.cliente_id));
      var atualizado = OBRAFLOW.Util.round2((Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) + (Number(conta.juros) || 0) + (Number(conta.multa) || 0));
      var confirmado = OBRAFLOW.Util.round2((recebimentosPorConta[String(conta.conta_receber_id)] || []).filter(function (r) {
        return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0;
      }).reduce(function (acc, r) { return acc + (Number(r.valor_recebido) || 0); }, 0));
      receberOriginal += Number(conta.valor_original) || 0;
      receberAtualizadoGravado += atualizado;
      receberConfirmado += confirmado;
    });
    // Saldo aberto GRAVADO da TAR-06: o cache histórico das vendas é a
    // base (valor_original − desconto − confirmado = R$ 117.015,54);
    // os encargos gravados (R$ 6.086,09) vivem no valor_atualizado
    // gravado (R$ 468.905,12) e não no saldo — composição conferida
    // contra a fonte. Difere do pagar TAR-04B, cujo saldo gravado
    // (R$ 368.582,54) é o atualizado − pago. Nada é forçado: os dois
    // totais são expostos nas contagens.
    var receberSaldoAbertoGravado = OBRAFLOW.Util.round2(
      contasReceber.filter(function (conta) { return String(conta.status_conta) !== 'Cancelada'; })
        .reduce(function (acc, conta) {
          var confirmado = (recebimentosPorConta[String(conta.conta_receber_id)] || []).filter(function (r) {
            return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0;
          }).reduce(function (soma, r) { return soma + (Number(r.valor_recebido) || 0); }, 0);
          return acc + (Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) - confirmado;
        }, 0));

    var mapeamento = _estadoMapeamento();
    if (!mapeamento.canonicas_f12) {
      divergir('FORMAS_CANONICAS_F12_AUSENTES', 'Formas_Pagamento', 'FPAG-06 e FPAG-07 presentes', 'ausentes');
    }
    if (mapeamento.registros_sem_fk_mapeaveis !== 0) {
      divergir('REGISTROS_SEM_FK_MAPEAVEIS', 'Formas_Pagamento', 0, mapeamento.registros_sem_fk_mapeaveis);
    }
    ['À vista', 'Débito em conta'].forEach(function (texto) {
      if (mapeamento.sinonimos_nao_mapeados.indexOf(texto) !== -1) {
        divergir('SINONIMO_SEM_MAPEAMENTO_F12', 'Formas_Pagamento_Sinonimos', 'MAPEADO', texto);
      }
    });

    var blocoPagar = _blocoAging('PAGAR', referenciaCorte);
    var blocoReceber = _blocoAging('RECEBER', referenciaCorte);
    var creditos = OBRAFLOW.Db.lerTabela('Creditos_Cliente');

    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        contas_a_pagar: contasPagar.length,
        pagamentos: pagamentos.length,
        pagamentos_estornados: pagamentos.filter(function (p) { return String(p.status_pagamento) === 'Estornado'; }).length,
        pagar_valor_original: OBRAFLOW.Util.round2(pagarOriginal),
        pagar_valor_atualizado_gravado: OBRAFLOW.Util.round2(pagarAtualizadoGravado),
        pagar_total_pago: OBRAFLOW.Util.round2(pagarPago),
        pagar_saldo_aberto_gravado: pagarSaldoAbertoGravado,
        contas_a_receber: contasReceber.length,
        contas_a_receber_canceladas: receberCanceladas,
        recebimentos: recebimentos.length,
        recebimentos_confirmados: recebimentos.filter(function (r) { return String(r.status_recebimento || '').toLowerCase().indexOf('confirm') === 0; }).length,
        recebimentos_estornados: recebimentos.filter(function (r) { return String(r.status_recebimento) === 'Estornado'; }).length,
        receber_valor_original: OBRAFLOW.Util.round2(receberOriginal),
        receber_valor_atualizado_gravado: OBRAFLOW.Util.round2(receberAtualizadoGravado),
        receber_total_confirmado: OBRAFLOW.Util.round2(receberConfirmado),
        receber_saldo_aberto_gravado: receberSaldoAbertoGravado,
        creditos_cliente: creditos.length,
        creditos_abertos: creditos.filter(function (c) { return String(c.status_credito) === 'ABERTO'; }).length,
        aging_pagar_corte_2025_12_31: blocoPagar.aging,
        aging_receber_corte_2025_12_31: blocoReceber.aging,
        mapeamento: mapeamento
      }
    };
  }

  return {
    MODULO_PAGAR_ID: MODULO_PAGAR_ID,
    MODULO_PAGAR: MODULO_PAGAR,
    MODULO_RECEBER_ID: MODULO_RECEBER_ID,
    MODULO_RECEBER: MODULO_RECEBER,
    registrarExtensaoF12: registrarExtensaoF12,
    garantirFormasCanonicas: garantirFormasCanonicas,
    catalogo: catalogo,
    resumoConsolidado: resumoConsolidado,
    listarContasPagar: listarContasPagar,
    detalheContaPagar: detalheContaPagar,
    listarContasReceber: listarContasReceber,
    detalheContaReceber: detalheContaReceber,
    listarCreditos: listarCreditos,
    listarBaixasEstornadas: listarBaixasEstornadas,
    estornarPagamento: estornarPagamento,
    estornarRecebimento: estornarRecebimento,
    validarContas: validarContas
  };
})();
