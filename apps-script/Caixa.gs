/**
 * ObraFlow — Caixa.gs (F13)
 *
 * Caixa e despesas: fecha a cadeia financeira (ARQ-01: "cadeia fecha;
 * tudo rastreável à origem"). Depende das F09 (pagamentos), F10
 * (recebimentos/vendas à vista) e F12 (contas/estornos).
 *
 * - Movimentacoes_Caixa (MOD-12, rota 'caixa'): SOMENTE LEITURA nesta
 *   camada. Todo movimento tem origem sistêmica (pagamento a
 *   fornecedor, recebimento de cliente, venda à vista, despesa paga e
 *   os compensatórios de estorno das F12/F13) — nenhum movimento é
 *   criado, editado ou excluído diretamente aqui; cada detalhe expõe
 *   a rastreabilidade à origem (documento e IDs vinculados).
 *   Lançamento manual/avulso de caixa NÃO foi criado: nenhuma origem
 *   avulsa está no modelo aprovado (decisão delegada F13).
 * - Despesas (MOD-11, rota 'despesas'): criar/editar/cancelar com
 *   registro e motivo (cancelamento nunca apaga: vira Cancelada).
 *   DESPESA ≠ SAÍDA DE CAIXA: criar uma despesa não movimenta o
 *   caixa; só pagarDespesa() gera o movimento SAIDA (DESPESA_PAGA)
 *   vinculado, na mesma operação lógica (transação idempotente).
 * - Estorno do pagamento de despesa: o movimento original é marcado
 *   Estornada e nasce o compensatório ESTORNO_DESPESA (Entrada);
 *   nada é apagado e a despesa volta a Pendente/Vencida.
 * - CB-21 (fluxo de caixa) é função pura em Calculos.gs: entradas/
 *   saídas do período, líquido e acumulado DO PERÍODO (parte de
 *   zero). Fluxo nunca é apresentado como saldo de conta e nenhum
 *   saldo inicial é inventado.
 * - Custo de entrega da F11 (custo_entrega): NÃO consolidado como
 *   despesa nesta fase — não há base modelada ligando Entregas a
 *   Despesas e lançar retroativos inventaria vínculo; decisão
 *   delegada adiada registrada no RELATORIO_F13.
 *
 * Permissões (matriz TAR-05): Despesas Operacionais e Movimentações
 * de Caixa só existem para o Proprietário (Vendedor/Operacional:
 * Não em todas as ações). Pagar despesa exige "criar" em Despesas
 * (mesma ação das baixas das F09/F10); cancelar exige a derivada
 * "cancelar" (= aprovar) e estornar a derivada "estornar"
 * (= aprovar) — coerente com as alçadas financeiras aprovadas.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Caixa = (function () {
  var MODULO_DESPESAS_ID = 'MOD-11';
  var MODULO_DESPESAS = 'Despesas Operacionais';
  var MODULO_CAIXA_ID = 'MOD-12';
  var MODULO_CAIXA = 'Movimentações de Caixa';
  var DIAGNOSTICO_ERP = 'REGISTRADO_ERP';

  var CATEGORIAS_DESPESA = [
    'Aluguel', 'Combustível', 'Energia elétrica', 'Impostos simulados',
    'Internet', 'Manutenção', 'Marketing', 'Material de escritório',
    'Outras despesas', 'Salários', 'Serviços terceirizados', 'Telefone',
    'Transporte', 'Água'
  ];
  var FORMAS_DESPESA = ['Boleto', 'Cartão', 'Dinheiro', 'PIX', 'Transferência'];
  var RECORRENCIAS = ['Eventual', 'Mensal'];
  var STATUS_DESPESA = ['Pendente', 'Vencida', 'Paga', 'Cancelada'];
  var ORIGENS_SISTEMICAS = [
    'PAGAMENTO_FORNECEDOR', 'RECEBIMENTO_CLIENTE',
    'RECEBIMENTO_VENDA_A_VISTA', 'DESPESA_PAGA',
    'ESTORNO_PAGAMENTO', 'ESTORNO_RECEBIMENTO', 'ESTORNO_DESPESA'
  ];

  // ---------- extensão de domínios (padrão F03–F12) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F13 (somente aditivas): o
   * status Cancelada de Despesas e a origem compensatória
   * ESTORNO_DESPESA do caixa. Encadeia a F12.
   */
  function registrarExtensaoF13() {
    OBRAFLOW.Contas.registrarExtensaoF12();
    _estender('Despesas', 'status_despesa', ['Cancelada']);
    _estender('Movimentacoes_Caixa', 'origem_movimentacao', ['ESTORNO_DESPESA']);
    _estender('Movimentacoes_Caixa', 'status_movimentacao', ['Estornada']);
    _estender('Movimentacoes_Caixa', 'diagnostico_conciliacao', [DIAGNOSTICO_ERP]);
    return { extensao: 'F13', registrada: true };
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

  function _numero(dados, campo, obrigatorio, padrao) {
    var bruto = dados ? dados[campo] : undefined;
    if (bruto === null || bruto === undefined || bruto === '') {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.numeroObrigatorio(bruto, campo);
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

  function _exigirDespesas(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_DESPESAS, acao, { modulo_id: MODULO_DESPESAS_ID, usuario_id: sessao.usuario_id });
  }

  function _exigirCaixa(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_CAIXA, acao, { modulo_id: MODULO_CAIXA_ID, usuario_id: sessao.usuario_id });
  }

  function _dataIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    try {
      return OBRAFLOW.Util.formatarDataIso(OBRAFLOW.Util.normalizarData(valor, 'data'));
    } catch (e) {
      return String(valor);
    }
  }

  function _proximoId(tabela, prefixo, campoId) {
    var maximo = 0;
    var padrao = new RegExp('^' + prefixo + '-(\\d+)$');
    OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
      var m = padrao.exec(String(r[campoId] || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador(tabela, maximo, prefixo);
    return OBRAFLOW.Db.gerarProximoId(tabela, prefixo, 6);
  }

  function _ultimoSaldoCaixa() {
    var ultimo = null;
    var maiorNumero = -1;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').forEach(function (m) {
      var match = /^CXM-(\d+)$/.exec(String(m.movimentacao_caixa_id || ''));
      var numero = match ? parseInt(match[1], 10) : 0;
      if (numero >= maiorNumero) {
        maiorNumero = numero;
        ultimo = m;
      }
    });
    return ultimo ? (Number(ultimo.saldo_resultante) || 0) : 0;
  }

  function _valorTotalDespesa(despesa) {
    return OBRAFLOW.Util.round2(
      (Number(despesa.valor_original) || 0) - (Number(despesa.desconto) || 0) +
      (Number(despesa.juros) || 0) + (Number(despesa.multa) || 0));
  }

  function _statusAberta(despesa, referencia) {
    var vencimento = OBRAFLOW.Util.normalizarData(despesa.data_vencimento, 'data_vencimento');
    return vencimento.getTime() < referencia.getTime() ? 'Vencida' : 'Pendente';
  }

  function _formaIdPorTexto(texto) {
    var alvo = null;
    OBRAFLOW.Db.lerTabela('Formas_Pagamento_Sinonimos').forEach(function (s) {
      if (String(s.texto_original) === String(texto) && String(s.status_mapeamento) === 'MAPEADO') {
        alvo = s.forma_pagamento_id;
      }
    });
    if (alvo) return alvo;
    OBRAFLOW.Db.lerTabela('Formas_Pagamento').forEach(function (f) {
      if (String(f.forma_pagamento) === String(texto)) alvo = f.forma_pagamento_id;
    });
    return alvo || null;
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

  // ---------- resumos ----------

  function _resumoDespesa(despesa) {
    return {
      despesa_id: despesa.despesa_id,
      categoria_despesa: despesa.categoria_despesa,
      descricao: despesa.descricao,
      fornecedor_id: despesa.fornecedor_id || '',
      data_emissao: _dataIso(despesa.data_emissao),
      data_vencimento: _dataIso(despesa.data_vencimento),
      data_pagamento: _dataIso(despesa.data_pagamento),
      valor_original: OBRAFLOW.Util.round2(Number(despesa.valor_original) || 0),
      desconto: OBRAFLOW.Util.round2(Number(despesa.desconto) || 0),
      juros: OBRAFLOW.Util.round2(Number(despesa.juros) || 0),
      multa: OBRAFLOW.Util.round2(Number(despesa.multa) || 0),
      valor_total: _valorTotalDespesa(despesa),
      valor_total_gravado: despesa.valor_total === null || despesa.valor_total === undefined || despesa.valor_total === ''
        ? null : OBRAFLOW.Util.round2(Number(despesa.valor_total) || 0),
      status_despesa: despesa.status_despesa,
      forma_pagamento: despesa.forma_pagamento,
      forma_pagamento_id: despesa.forma_pagamento_id || null,
      recorrencia: despesa.recorrencia,
      observacoes: despesa.observacoes
    };
  }

  function _resumoMovimento(m) {
    return {
      movimentacao_caixa_id: m.movimentacao_caixa_id,
      data_movimentacao: _dataIso(m.data_movimentacao),
      tipo_movimentacao: m.tipo_movimentacao,
      natureza_movimentacao: m.natureza_movimentacao,
      origem_movimentacao: m.origem_movimentacao,
      documento_origem: m.documento_origem,
      pagamento_id: m.pagamento_id || '',
      recebimento_id: m.recebimento_id || '',
      conta_pagar_id: m.conta_pagar_id || '',
      conta_receber_id: m.conta_receber_id || '',
      compra_id: m.compra_id || '',
      venda_id: m.venda_id || '',
      despesa_id: m.despesa_id || '',
      fornecedor_id: m.fornecedor_id || '',
      cliente_id: m.cliente_id || '',
      descricao: m.descricao,
      forma_pagamento: m.forma_pagamento,
      forma_pagamento_id: m.forma_pagamento_id || null,
      conta_financeira: m.conta_financeira,
      valor_entrada: OBRAFLOW.Util.round2(Number(m.valor_entrada) || 0),
      valor_saida: OBRAFLOW.Util.round2(Number(m.valor_saida) || 0),
      saldo_anterior: OBRAFLOW.Util.round2(Number(m.saldo_anterior) || 0),
      saldo_resultante: OBRAFLOW.Util.round2(Number(m.saldo_resultante) || 0),
      status_movimentacao: m.status_movimentacao,
      diagnostico_conciliacao: m.diagnostico_conciliacao,
      observacoes: m.observacoes,
      origem_sistemica: ORIGENS_SISTEMICAS.indexOf(String(m.origem_movimentacao)) !== -1,
      editavel_nesta_tela: false
    };
  }

  function _movimentosDaDespesa(despesaId) {
    return OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').filter(function (m) {
      return String(m.despesa_id || '') === String(despesaId);
    }).sort(function (a, b) {
      return String(a.movimentacao_caixa_id) < String(b.movimentacao_caixa_id) ? -1 : 1;
    });
  }

  function _movimentoPagamentoDespesa(despesaId) {
    var encontrados = _movimentosDaDespesa(despesaId).filter(function (m) {
      return String(m.origem_movimentacao) === 'DESPESA_PAGA';
    });
    return encontrados.length ? encontrados[0] : null;
  }

  // ---------- catálogo / resumo ----------

  function catalogo(sessao) {
    registrarExtensaoF13();
    var podeDespesas = OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'visualizar');
    var podeCaixa = OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CAIXA, 'visualizar');
    if (!podeDespesas && !podeCaixa) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O perfil não visualiza Despesas nem Movimentações de Caixa.', { perfil: sessao.perfil_acesso });
    }
    var contasFinanceiras = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').forEach(function (m) {
      if (m.conta_financeira) contasFinanceiras[String(m.conta_financeira)] = true;
    });
    return {
      modulos: {
        despesas: {
          modulo_id: MODULO_DESPESAS_ID, modulo: MODULO_DESPESAS, visualizar: podeDespesas,
          criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'criar'),
          editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'editar'),
          cancelar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'cancelar'),
          pagar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'criar'),
          estornar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'estornar')
        },
        caixa: {
          modulo_id: MODULO_CAIXA_ID, modulo: MODULO_CAIXA, visualizar: podeCaixa,
          somente_leitura: true
        }
      },
      categorias_despesa: CATEGORIAS_DESPESA.slice(),
      formas_pagamento_despesa: FORMAS_DESPESA.slice(),
      recorrencias: RECORRENCIAS.slice(),
      status_despesa: STATUS_DESPESA.slice(),
      origens_movimentacao: ORIGENS_SISTEMICAS.slice(),
      contas_financeiras: Object.keys(contasFinanceiras).sort(),
      fornecedores: podeDespesas ? OBRAFLOW.Db.lerTabela('Fornecedores').map(function (f) {
        return { fornecedor_id: f.fornecedor_id, nome: f.nome_fantasia_ficticio };
      }) : [],
      formas_pagamento: OBRAFLOW.Db.lerTabela('Formas_Pagamento').map(function (f) {
        return { forma_pagamento_id: f.forma_pagamento_id, forma_pagamento: f.forma_pagamento, status_forma_pagamento: f.status_forma_pagamento };
      }),
      aviso: 'Despesa não é saída de caixa: só o pagamento gera o movimento (DESPESA_PAGA). Movimentos de caixa são somente leitura nesta tela — nascem nas operações de origem (F09/F10/F12/F13) e o estorno é compensatório, sem apagar histórico. Fluxo (CB-21) não é saldo de conta.'
    };
  }

  function _periodo(opcoes) {
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
    var inicio = opcoes.data_inicio ? OBRAFLOW.Util.normalizarData(opcoes.data_inicio, 'data_inicio') : null;
    var fim = opcoes.data_fim ? OBRAFLOW.Util.normalizarData(opcoes.data_fim, 'data_fim') : null;
    if (!inicio || !fim) {
      var menor = null;
      var maior = null;
      movimentos.forEach(function (m) {
        var d = OBRAFLOW.Util.normalizarData(m.data_movimentacao, 'data_movimentacao');
        if (!menor || d.getTime() < menor.getTime()) menor = d;
        if (!maior || d.getTime() > maior.getTime()) maior = d;
      });
      if (!inicio) inicio = menor || new Date();
      if (!fim) fim = maior || new Date();
    }
    return { inicio: inicio, fim: fim, movimentos: movimentos };
  }

  function fluxoCaixa(sessao, opcoes) {
    registrarExtensaoF13();
    _exigirCaixa(sessao, 'visualizar');
    opcoes = opcoes || {};
    var periodo = _periodo(opcoes);
    return OBRAFLOW.Calculos.calcularFluxoCaixa({
      movimentos: periodo.movimentos,
      data_inicio: periodo.inicio,
      data_fim: periodo.fim
    });
  }

  function resumoCaixa(sessao, opcoes) {
    registrarExtensaoF13();
    opcoes = opcoes || {};
    var podeCaixa = OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CAIXA, 'visualizar');
    var podeDespesas = OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_DESPESAS, 'visualizar');
    if (!podeCaixa && !podeDespesas) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O perfil não visualiza Despesas nem Movimentações de Caixa.', { perfil: sessao.perfil_acesso });
    }
    var saida = {};
    if (podeCaixa) {
      var fluxo = fluxoCaixa(sessao, opcoes);
      var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
      var porStatus = {};
      movimentos.forEach(function (m) {
        var chave = String(m.status_movimentacao);
        porStatus[chave] = porStatus[chave] || { quantidade: 0, entradas: 0, saidas: 0 };
        porStatus[chave].quantidade++;
        porStatus[chave].entradas = OBRAFLOW.Util.round2(porStatus[chave].entradas + (Number(m.valor_entrada) || 0));
        porStatus[chave].saidas = OBRAFLOW.Util.round2(porStatus[chave].saidas + (Number(m.valor_saida) || 0));
      });
      saida.caixa = {
        movimentos_total: movimentos.length,
        por_status: porStatus,
        fluxo_periodo: fluxo
      };
    }
    if (podeDespesas) {
      var despesas = OBRAFLOW.Db.lerTabela('Despesas');
      var porStatusDespesa = {};
      var porCategoria = {};
      despesas.forEach(function (d) {
        var total = _valorTotalDespesa(d);
        var st = String(d.status_despesa);
        porStatusDespesa[st] = porStatusDespesa[st] || { quantidade: 0, valor_total: 0 };
        porStatusDespesa[st].quantidade++;
        porStatusDespesa[st].valor_total = OBRAFLOW.Util.round2(porStatusDespesa[st].valor_total + total);
        var cat = String(d.categoria_despesa);
        porCategoria[cat] = porCategoria[cat] || { quantidade: 0, valor_total: 0 };
        porCategoria[cat].quantidade++;
        porCategoria[cat].valor_total = OBRAFLOW.Util.round2(porCategoria[cat].valor_total + total);
      });
      saida.despesas = {
        total: despesas.length,
        valor_total: OBRAFLOW.Util.round2(despesas.reduce(function (acc, d) { return acc + _valorTotalDespesa(d); }, 0)),
        por_status: porStatusDespesa,
        por_categoria: porCategoria
      };
    }
    saida.aviso = 'O fluxo do período (CB-21) soma entradas/saídas confirmadas e NÃO é saldo de nenhuma conta.';
    return saida;
  }

  // ---------- caixa: consultas (somente leitura) ----------

  function listarCaixa(sessao, opcoes) {
    registrarExtensaoF13();
    _exigirCaixa(sessao, 'visualizar');
    opcoes = opcoes || {};
    var busca = _normalizar(opcoes.busca || '');
    var de = opcoes.data_de ? OBRAFLOW.Util.normalizarData(opcoes.data_de, 'data_de') : null;
    var ate = opcoes.data_ate ? OBRAFLOW.Util.normalizarData(opcoes.data_ate, 'data_ate') : null;
    var filtrados = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').filter(function (m) {
      if (opcoes.tipo_movimentacao && String(m.tipo_movimentacao) !== String(opcoes.tipo_movimentacao)) return false;
      if (opcoes.origem_movimentacao && String(m.origem_movimentacao) !== String(opcoes.origem_movimentacao)) return false;
      if (opcoes.status_movimentacao && String(m.status_movimentacao) !== String(opcoes.status_movimentacao)) return false;
      if (opcoes.conta_financeira && String(m.conta_financeira) !== String(opcoes.conta_financeira)) return false;
      if (opcoes.forma_pagamento && String(m.forma_pagamento) !== String(opcoes.forma_pagamento)) return false;
      if (opcoes.despesa_id && String(m.despesa_id || '') !== String(opcoes.despesa_id)) return false;
      if (de || ate) {
        var d = OBRAFLOW.Util.normalizarData(m.data_movimentacao, 'data_movimentacao');
        if (de && d.getTime() < de.getTime()) return false;
        if (ate && d.getTime() > ate.getTime()) return false;
      }
      if (busca) {
        var texto = _normalizar([m.movimentacao_caixa_id, m.documento_origem, m.descricao, m.origem_movimentacao, m.conta_financeira].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    filtrados.sort(function (a, b) {
      return String(a.movimentacao_caixa_id) < String(b.movimentacao_caixa_id) ? -1 : 1;
    });
    var pagina = _paginar(filtrados.map(_resumoMovimento), opcoes);
    // Fluxo do conjunto filtrado no seu próprio período (CB-21).
    if (filtrados.length) {
      var datas = filtrados.map(function (m) { return OBRAFLOW.Util.normalizarData(m.data_movimentacao, 'data_movimentacao'); });
      var menor = new Date(Math.min.apply(null, datas.map(function (d) { return d.getTime(); })));
      var maior = new Date(Math.max.apply(null, datas.map(function (d) { return d.getTime(); })));
      pagina.fluxo = OBRAFLOW.Calculos.calcularFluxoCaixa({
        movimentos: filtrados, data_inicio: de || menor, data_fim: ate || maior
      });
    } else {
      pagina.fluxo = null;
    }
    return pagina;
  }

  function detalheCaixa(sessao, movimentoId) {
    registrarExtensaoF13();
    _exigirCaixa(sessao, 'visualizar');
    var id = _texto({ movimentacao_caixa_id: movimentoId }, 'movimentacao_caixa_id', true, 30);
    var movimento = OBRAFLOW.Db.obterPorId('Movimentacoes_Caixa', id);
    if (!movimento) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Movimento de caixa não encontrado: ' + id, { campo: 'movimentacao_caixa_id', valor: id });
    }
    var origem = { tipo: String(movimento.origem_movimentacao), documento_origem: movimento.documento_origem, vinculos: {} };
    function vinculo(campo, tabela) {
      var valor = movimento[campo];
      if (valor === null || valor === undefined || String(valor) === '') return;
      origem.vinculos[campo] = { id: String(valor), existe: !!OBRAFLOW.Db.obterPorId(tabela, String(valor)) };
    }
    vinculo('pagamento_id', 'Pagamentos');
    vinculo('recebimento_id', 'Recebimentos');
    vinculo('conta_pagar_id', 'Contas_a_Pagar');
    vinculo('conta_receber_id', 'Contas_a_Receber');
    vinculo('compra_id', 'Compras');
    vinculo('venda_id', 'Vendas');
    vinculo('despesa_id', 'Despesas');
    vinculo('fornecedor_id', 'Fornecedores');
    vinculo('cliente_id', 'Clientes');
    return {
      movimento: _resumoMovimento(movimento),
      rastreabilidade: origem,
      aviso: 'Movimento de origem sistêmica: somente leitura. Correções acontecem na operação de origem ou por estorno compensatório — nunca por edição/exclusão aqui.'
    };
  }

  // ---------- despesas: consultas ----------

  function listarDespesas(sessao, opcoes) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'visualizar');
    opcoes = opcoes || {};
    if (opcoes.status_despesa && STATUS_DESPESA.indexOf(String(opcoes.status_despesa)) === -1) {
      throw _erroValidacao('Status de despesa inválido: ' + opcoes.status_despesa, { campo: 'status_despesa', dominio: STATUS_DESPESA.slice() });
    }
    if (opcoes.categoria_despesa && CATEGORIAS_DESPESA.indexOf(String(opcoes.categoria_despesa)) === -1) {
      throw _erroValidacao('Categoria de despesa inválida: ' + opcoes.categoria_despesa, { campo: 'categoria_despesa', dominio: CATEGORIAS_DESPESA.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var de = opcoes.vencimento_de ? OBRAFLOW.Util.normalizarData(opcoes.vencimento_de, 'vencimento_de') : null;
    var ate = opcoes.vencimento_ate ? OBRAFLOW.Util.normalizarData(opcoes.vencimento_ate, 'vencimento_ate') : null;
    var resumos = OBRAFLOW.Db.lerTabela('Despesas').map(_resumoDespesa).filter(function (r) {
      if (opcoes.status_despesa && r.status_despesa !== String(opcoes.status_despesa)) return false;
      if (opcoes.categoria_despesa && r.categoria_despesa !== String(opcoes.categoria_despesa)) return false;
      if (opcoes.fornecedor_id && String(r.fornecedor_id) !== String(opcoes.fornecedor_id)) return false;
      if (opcoes.recorrencia && r.recorrencia !== String(opcoes.recorrencia)) return false;
      if (opcoes.somente_abertas && !(r.status_despesa === 'Pendente' || r.status_despesa === 'Vencida')) return false;
      if (de || ate) {
        var v = OBRAFLOW.Util.normalizarData(r.data_vencimento, 'data_vencimento');
        if (de && v.getTime() < de.getTime()) return false;
        if (ate && v.getTime() > ate.getTime()) return false;
      }
      if (busca) {
        var texto = _normalizar([r.despesa_id, r.descricao, r.categoria_despesa, r.fornecedor_id].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      if (a.data_vencimento !== b.data_vencimento) return a.data_vencimento < b.data_vencimento ? -1 : 1;
      return String(a.despesa_id) < String(b.despesa_id) ? -1 : 1;
    });
    var pagina = _paginar(resumos, opcoes);
    pagina.valor_total_filtrado = OBRAFLOW.Util.round2(resumos.reduce(function (acc, r) { return acc + r.valor_total; }, 0));
    return pagina;
  }

  function detalheDespesa(sessao, despesaId) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'visualizar');
    var id = _texto({ despesa_id: despesaId }, 'despesa_id', true, 30);
    var despesa = OBRAFLOW.Db.obterPorId('Despesas', id);
    if (!despesa) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Despesa não encontrada: ' + id, { campo: 'despesa_id', valor: id });
    }
    var fornecedor = despesa.fornecedor_id ? OBRAFLOW.Db.obterPorId('Fornecedores', String(despesa.fornecedor_id)) : null;
    return {
      despesa: _resumoDespesa(despesa),
      fornecedor: fornecedor ? { fornecedor_id: fornecedor.fornecedor_id, nome: fornecedor.nome_fantasia_ficticio } : null,
      movimentos_caixa: _movimentosDaDespesa(id).map(_resumoMovimento)
    };
  }

  // ---------- despesas: escritas ----------

  function _validarDadosDespesa(dados, parcial, atual) {
    var saida = {};
    function campo(nome) {
      return parcial ? (dados[nome] !== undefined ? dados[nome] : (atual ? atual[nome] : undefined)) : dados[nome];
    }
    var categoria = String(campo('categoria_despesa') || '').trim();
    if (CATEGORIAS_DESPESA.indexOf(categoria) === -1) {
      throw _erroValidacao('Categoria de despesa inválida: ' + categoria, { campo: 'categoria_despesa', dominio: CATEGORIAS_DESPESA.slice() });
    }
    saida.categoria_despesa = categoria;
    saida.descricao = _texto({ descricao: campo('descricao') }, 'descricao', true, 500);
    var fornecedorId = campo('fornecedor_id');
    fornecedorId = fornecedorId === null || fornecedorId === undefined ? '' : String(fornecedorId).trim();
    if (fornecedorId && !OBRAFLOW.Db.obterPorId('Fornecedores', fornecedorId)) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Fornecedor não encontrado: ' + fornecedorId, { campo: 'fornecedor_id', valor: fornecedorId });
    }
    saida.fornecedor_id = fornecedorId || null;
    var emissao = _data({ data_emissao: campo('data_emissao') }, 'data_emissao', true);
    var vencimento = _data({ data_vencimento: campo('data_vencimento') }, 'data_vencimento', true);
    if (vencimento.getTime() < emissao.getTime()) {
      throw _erroValidacao('O vencimento não pode ser anterior à emissão.', { campo: 'data_vencimento' });
    }
    saida.data_emissao = emissao;
    saida.data_vencimento = vencimento;
    var original = OBRAFLOW.Util.round2(_numero({ valor_original: campo('valor_original') }, 'valor_original', true));
    if (original <= 0) throw _erroValidacao('O valor original da despesa deve ser maior que zero.', { campo: 'valor_original', valor: original });
    var desconto = OBRAFLOW.Util.round2(_numero({ desconto: campo('desconto') }, 'desconto', false, 0));
    var juros = OBRAFLOW.Util.round2(_numero({ juros: campo('juros') }, 'juros', false, 0));
    var multa = OBRAFLOW.Util.round2(_numero({ multa: campo('multa') }, 'multa', false, 0));
    if (desconto < 0 || juros < 0 || multa < 0) {
      throw _erroValidacao('Desconto, juros e multa não podem ser negativos.', { campo: 'desconto' });
    }
    if (desconto > original) {
      throw _erroValidacao('O desconto não pode ser maior que o valor original.', { campo: 'desconto', valor: desconto });
    }
    saida.valor_original = original;
    saida.desconto = desconto;
    saida.juros = juros;
    saida.multa = multa;
    var forma = String(campo('forma_pagamento') || '').trim();
    if (FORMAS_DESPESA.indexOf(forma) === -1) {
      throw _erroValidacao('Forma de pagamento inválida para despesa: ' + forma, { campo: 'forma_pagamento', dominio: FORMAS_DESPESA.slice() });
    }
    saida.forma_pagamento = forma;
    var recorrencia = String(campo('recorrencia') || '').trim();
    if (RECORRENCIAS.indexOf(recorrencia) === -1) {
      throw _erroValidacao('Recorrência inválida: ' + recorrencia, { campo: 'recorrencia', dominio: RECORRENCIAS.slice() });
    }
    saida.recorrencia = recorrencia;
    saida.observacoes = _texto({ observacoes: campo('observacoes') }, 'observacoes', false, 1000);
    // Despesas.observacoes tem domínio fechado no esquema (textos
    // sintéticos da TAR-08): texto livre do ERP entra por extensão
    // dinâmica do domínio, mesmo padrão das F06/F07.
    if (saida.observacoes) _estender('Despesas', 'observacoes', [saida.observacoes]);
    return saida;
  }

  /**
   * Cria uma despesa (Pendente/Vencida pelo vencimento). NÃO gera
   * movimento de caixa: despesa ≠ saída — só o pagamento movimenta.
   * Criar já como Paga é rejeitado (o pagamento é operação própria).
   * dados: { categoria_despesa, descricao, fornecedor_id?,
   * data_emissao, data_vencimento, valor_original, desconto?, juros?,
   * multa?, forma_pagamento, recorrencia, observacoes?,
   * chave_idempotencia }.
   */
  function criarDespesa(sessao, dados) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'criar');
    dados = dados || {};
    if (dados.status_despesa && String(dados.status_despesa) === 'Paga') {
      throw _erroValidacao('Despesa não nasce Paga: crie a despesa e registre o pagamento (o pagamento é que gera a saída de caixa).', { campo: 'status_despesa' });
    }
    if (dados.data_pagamento) {
      throw _erroValidacao('Despesa não nasce com data de pagamento: o pagamento é operação própria (pagarDespesa).', { campo: 'data_pagamento' });
    }
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var validados = _validarDadosDespesa(dados, false, null);

    var transacao = OBRAFLOW.Transacao.executar('CRIAR_DESPESA', chave, function (ctx) {
      var agora = new Date();
      var referencia = _data(dados, 'data_referencia', false, agora);
      var registro = {
        despesa_id: _proximoId('Despesas', 'DESP', 'despesa_id'),
        categoria_despesa: validados.categoria_despesa,
        descricao: validados.descricao,
        fornecedor_id: validados.fornecedor_id,
        data_emissao: validados.data_emissao,
        data_vencimento: validados.data_vencimento,
        data_pagamento: null,
        valor_original: validados.valor_original,
        desconto: validados.desconto,
        juros: validados.juros,
        multa: validados.multa,
        valor_total: _valorTotalDespesa(validados),
        status_despesa: _statusAberta(validados, referencia),
        forma_pagamento: validados.forma_pagamento,
        recorrencia: validados.recorrencia,
        observacoes: validados.observacoes,
        forma_pagamento_id: _formaIdPorTexto(validados.forma_pagamento),
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      };
      var inserida = OBRAFLOW.Db.inserir('Despesas', registro);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, operacao: 'DESPESA_CRIADA',
        entidade: 'Despesas', registro_id: inserida.despesa_id,
        valor_antes: null,
        valor_depois: { despesa_id: inserida.despesa_id, categoria_despesa: inserida.categoria_despesa, valor_total: inserida.valor_total, status_despesa: inserida.status_despesa },
        motivo: 'Despesa criada na F13 (sem movimento de caixa — o caixa só anda no pagamento).',
        operacao_id: ctx.operacao_id
      });
      return { despesa: _resumoDespesa(inserida), auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, entidade: 'Despesas', registro_id: '', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Edita uma despesa aberta (Pendente/Vencida). Despesa Paga não é
   * editável (correção é estorno do pagamento) e Cancelada é final.
   */
  function editarDespesa(sessao, despesaId, dados) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'editar');
    dados = dados || {};
    var id = _texto({ despesa_id: despesaId }, 'despesa_id', true, 30);
    var atual = OBRAFLOW.Db.obterPorId('Despesas', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Despesa não encontrada: ' + id, { campo: 'despesa_id', valor: id });
    }
    if (String(atual.status_despesa) === 'Paga') {
      throw _erroValidacao('Despesa Paga não é editável: estorne o pagamento para reabri-la.', { campo: 'despesa_id', valor: id });
    }
    if (String(atual.status_despesa) === 'Cancelada') {
      throw _erroValidacao('Despesa Cancelada é final e não é editável.', { campo: 'despesa_id', valor: id });
    }
    var validados = _validarDadosDespesa(dados, true, atual);
    var agora = new Date();
    var referencia = _data(dados, 'data_referencia', false, agora);
    var atualizada = OBRAFLOW.Db.atualizar('Despesas', id, {
      categoria_despesa: validados.categoria_despesa,
      descricao: validados.descricao,
      fornecedor_id: validados.fornecedor_id,
      data_emissao: validados.data_emissao,
      data_vencimento: validados.data_vencimento,
      valor_original: validados.valor_original,
      desconto: validados.desconto,
      juros: validados.juros,
      multa: validados.multa,
      valor_total: _valorTotalDespesa(validados),
      status_despesa: _statusAberta(validados, referencia),
      forma_pagamento: validados.forma_pagamento,
      recorrencia: validados.recorrencia,
      observacoes: validados.observacoes,
      forma_pagamento_id: _formaIdPorTexto(validados.forma_pagamento),
      atualizado_em: agora, atualizado_por: sessao.usuario_id
    });
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, operacao: 'DESPESA_EDITADA',
      entidade: 'Despesas', registro_id: id,
      valor_antes: { valor_total: _valorTotalDespesa(atual), status_despesa: atual.status_despesa },
      valor_depois: { valor_total: _valorTotalDespesa(atualizada), status_despesa: atualizada.status_despesa },
      motivo: 'Edição de despesa aberta na F13.',
      operacao_id: ''
    });
    _invalidarDashboard();
    return { despesa: _resumoDespesa(atualizada) };
  }

  /**
   * Cancela uma despesa aberta com motivo (ação derivada "cancelar"
   * = aprovar). Nunca apaga: vira Cancelada com o motivo registrado
   * nas observações e na auditoria. Despesa Paga não cancela —
   * estorna-se o pagamento antes.
   * dados: { motivo, chave_idempotencia }.
   */
  function cancelarDespesa(sessao, despesaId, dados) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'cancelar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ despesa_id: despesaId }, 'despesa_id', true, 30);
    var despesa = OBRAFLOW.Db.obterPorId('Despesas', id);
    if (!despesa) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Despesa não encontrada: ' + id, { campo: 'despesa_id', valor: id });
    }
    if (String(despesa.status_despesa) === 'Paga') {
      throw _erroValidacao('Despesa Paga não pode ser cancelada: estorne o pagamento antes.', { campo: 'despesa_id', valor: id });
    }
    if (String(despesa.status_despesa) === 'Cancelada') {
      throw _erroValidacao('A despesa já está Cancelada: ' + id, { campo: 'despesa_id', valor: id });
    }
    var motivo = _texto(dados, 'motivo', true, 500);

    var transacao = OBRAFLOW.Transacao.executar('CANCELAR_DESPESA', chave, function (ctx) {
      var agora = new Date();
      var novasObservacoes = String(despesa.observacoes || '') + ' [F13: cancelada em ' +
        OBRAFLOW.Util.formatarDataIso(agora) + ' por ' + sessao.usuario_id + ': ' + motivo + ']';
      _estender('Despesas', 'observacoes', [novasObservacoes]);
      var atualizada = OBRAFLOW.Db.atualizar('Despesas', id, {
        status_despesa: 'Cancelada',
        observacoes: novasObservacoes,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, operacao: 'DESPESA_CANCELADA',
        entidade: 'Despesas', registro_id: id,
        valor_antes: { despesa_id: id, status_despesa: despesa.status_despesa },
        valor_depois: { despesa_id: id, status_despesa: 'Cancelada' },
        motivo: motivo,
        operacao_id: ctx.operacao_id
      });
      return { despesa: _resumoDespesa(atualizada), auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, entidade: 'Despesas', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Paga uma despesa aberta: na MESMA operação lógica, a despesa
   * vira Paga (data_pagamento) e nasce o movimento de caixa SAIDA
   * (DESPESA_PAGA) vinculado pelo valor_total. É o único momento em
   * que a despesa toca o caixa.
   * dados: { data_pagamento?, forma_pagamento?, conta_financeira,
   * chave_idempotencia }.
   */
  function pagarDespesa(sessao, despesaId, dados) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ despesa_id: despesaId }, 'despesa_id', true, 30);
    var despesa = OBRAFLOW.Db.obterPorId('Despesas', id);
    if (!despesa) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Despesa não encontrada: ' + id, { campo: 'despesa_id', valor: id });
    }
    if (String(despesa.status_despesa) === 'Paga') {
      throw _erroValidacao('A despesa já está Paga: ' + id, { campo: 'despesa_id', valor: id });
    }
    if (String(despesa.status_despesa) === 'Cancelada') {
      throw _erroValidacao('Despesa Cancelada não pode ser paga: ' + id, { campo: 'despesa_id', valor: id });
    }
    var dataPagamento = _data(dados, 'data_pagamento', false, new Date());
    if (dataPagamento.getTime() < OBRAFLOW.Util.normalizarData(despesa.data_emissao, 'data_emissao').getTime()) {
      throw _erroValidacao('A data de pagamento não pode ser anterior à emissão da despesa.', { campo: 'data_pagamento' });
    }
    var forma = dados.forma_pagamento ? String(dados.forma_pagamento).trim() : String(despesa.forma_pagamento);
    if (FORMAS_DESPESA.indexOf(forma) === -1) {
      throw _erroValidacao('Forma de pagamento inválida para despesa: ' + forma, { campo: 'forma_pagamento', dominio: FORMAS_DESPESA.slice() });
    }
    var contaFinanceira = _texto(dados, 'conta_financeira', true, 120);
    // conta_financeira tem domínio fechado no esquema: conta nova do
    // ERP entra por extensão dinâmica do domínio (padrão F06/F07).
    _estender('Movimentacoes_Caixa', 'conta_financeira', [contaFinanceira]);

    var transacao = OBRAFLOW.Transacao.executar('PAGAR_DESPESA', chave, function (ctx) {
      var despesaAgora = OBRAFLOW.Db.obterPorId('Despesas', id);
      if (String(despesaAgora.status_despesa) === 'Paga' || String(despesaAgora.status_despesa) === 'Cancelada') {
        throw _erroValidacao('A despesa não está aberta para pagamento: ' + id, { campo: 'despesa_id', valor: id });
      }
      var agora = new Date();
      var valor = _valorTotalDespesa(despesaAgora);
      var saldoAnterior = _ultimoSaldoCaixa();
      var movimento = OBRAFLOW.Db.inserir('Movimentacoes_Caixa', {
        movimentacao_caixa_id: _proximoId('Movimentacoes_Caixa', 'CXM', 'movimentacao_caixa_id'),
        data_movimentacao: dataPagamento,
        tipo_movimentacao: 'Saída',
        natureza_movimentacao: 'SAIDA_FINANCEIRA',
        origem_movimentacao: 'DESPESA_PAGA',
        documento_origem: String(despesaAgora.despesa_id),
        pagamento_id: '',
        recebimento_id: '',
        conta_pagar_id: '',
        conta_receber_id: '',
        compra_id: '',
        venda_id: '',
        despesa_id: id,
        fornecedor_id: despesaAgora.fornecedor_id || '',
        cliente_id: '',
        descricao: 'Pagamento da despesa ' + id + ' (' + despesaAgora.categoria_despesa + ') — ' + despesaAgora.descricao,
        forma_pagamento: forma,
        conta_financeira: contaFinanceira,
        valor_entrada: 0,
        valor_saida: valor,
        saldo_anterior: saldoAnterior,
        saldo_resultante: OBRAFLOW.Util.round2(saldoAnterior - valor),
        status_movimentacao: 'Confirmada',
        diagnostico_conciliacao: DIAGNOSTICO_ERP,
        observacoes: 'Pagamento de despesa registrado na F13; despesa e movimento nascem na mesma operação.',
        forma_pagamento_id: _formaIdPorTexto(forma),
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var paga = OBRAFLOW.Db.atualizar('Despesas', id, {
        status_despesa: 'Paga',
        data_pagamento: dataPagamento,
        forma_pagamento: forma,
        forma_pagamento_id: _formaIdPorTexto(forma),
        valor_total: valor,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, operacao: 'DESPESA_PAGA',
        entidade: 'Despesas', registro_id: id,
        valor_antes: { despesa_id: id, status_despesa: despesaAgora.status_despesa },
        valor_depois: {
          despesa_id: id, status_despesa: 'Paga', valor_total: valor,
          movimentacao_caixa_id: movimento.movimentacao_caixa_id
        },
        motivo: 'Pagamento de despesa com saída de caixa vinculada (F13).',
        operacao_id: ctx.operacao_id
      });
      return {
        despesa: _resumoDespesa(paga),
        movimentacao_caixa: _resumoMovimento(movimento),
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, entidade: 'Despesas', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Estorna o pagamento de uma despesa (ação derivada "estornar" =
   * aprovar, com motivo): o movimento DESPESA_PAGA original é
   * marcado Estornada, nasce o compensatório ESTORNO_DESPESA
   * (Entrada) e a despesa volta a Pendente/Vencida sem data de
   * pagamento. Nada é apagado.
   * dados: { motivo, data_estorno?, chave_idempotencia }.
   */
  function estornarPagamentoDespesa(sessao, despesaId, dados) {
    registrarExtensaoF13();
    _exigirDespesas(sessao, 'estornar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ despesa_id: despesaId }, 'despesa_id', true, 30);
    var despesa = OBRAFLOW.Db.obterPorId('Despesas', id);
    if (!despesa) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Despesa não encontrada: ' + id, { campo: 'despesa_id', valor: id });
    }
    if (String(despesa.status_despesa) !== 'Paga') {
      throw _erroValidacao('Só despesa Paga pode ter o pagamento estornado (status atual: ' + despesa.status_despesa + '): ' + id, { campo: 'despesa_id', valor: id });
    }
    var original = _movimentoPagamentoDespesa(id);
    if (!original || String(original.status_movimentacao) !== 'Confirmada') {
      throw _erroValidacao('Movimento de caixa do pagamento não encontrado ou já estornado para a despesa: ' + id, { campo: 'despesa_id', valor: id });
    }
    var motivo = _texto(dados, 'motivo', true, 500);
    var dataEstorno = _data(dados, 'data_estorno', false, new Date());
    if (despesa.data_pagamento && dataEstorno.getTime() < OBRAFLOW.Util.normalizarData(despesa.data_pagamento, 'data_pagamento').getTime()) {
      throw _erroValidacao('A data do estorno não pode ser anterior à data do pagamento.', { campo: 'data_estorno' });
    }

    var transacao = OBRAFLOW.Transacao.executar('ESTORNO_PAGAMENTO_DESPESA', chave, function (ctx) {
      var despesaAgora = OBRAFLOW.Db.obterPorId('Despesas', id);
      var originalAgora = OBRAFLOW.Db.obterPorId('Movimentacoes_Caixa', original.movimentacao_caixa_id);
      if (String(despesaAgora.status_despesa) !== 'Paga' || String(originalAgora.status_movimentacao) !== 'Confirmada') {
        throw _erroValidacao('O pagamento da despesa já foi estornado: ' + id, { campo: 'despesa_id', valor: id });
      }
      var agora = new Date();
      var valor = OBRAFLOW.Util.round2(Number(originalAgora.valor_saida) || 0);
      var saldoAnterior = _ultimoSaldoCaixa();
      var reverso = OBRAFLOW.Db.inserir('Movimentacoes_Caixa', {
        movimentacao_caixa_id: _proximoId('Movimentacoes_Caixa', 'CXM', 'movimentacao_caixa_id'),
        data_movimentacao: dataEstorno,
        tipo_movimentacao: 'Entrada',
        natureza_movimentacao: 'ENTRADA_FINANCEIRA',
        origem_movimentacao: 'ESTORNO_DESPESA',
        documento_origem: String(id),
        pagamento_id: '',
        recebimento_id: '',
        conta_pagar_id: '',
        conta_receber_id: '',
        compra_id: '',
        venda_id: '',
        despesa_id: id,
        fornecedor_id: despesaAgora.fornecedor_id || '',
        cliente_id: '',
        descricao: 'Estorno do pagamento da despesa ' + id + ' (' + despesaAgora.categoria_despesa + ')',
        forma_pagamento: originalAgora.forma_pagamento,
        conta_financeira: originalAgora.conta_financeira,
        valor_entrada: valor,
        valor_saida: 0,
        saldo_anterior: saldoAnterior,
        saldo_resultante: OBRAFLOW.Util.round2(saldoAnterior + valor),
        status_movimentacao: 'Confirmada',
        diagnostico_conciliacao: DIAGNOSTICO_ERP,
        observacoes: 'Estorno registrado na F13; movimento compensatório do pagamento da despesa ' + id + '. Motivo: ' + motivo,
        forma_pagamento_id: originalAgora.forma_pagamento_id || null,
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      OBRAFLOW.Db.atualizar('Movimentacoes_Caixa', originalAgora.movimentacao_caixa_id, {
        status_movimentacao: 'Estornada',
        observacoes: String(originalAgora.observacoes || '') + ' [F13: movimento estornado pelo estorno do pagamento da despesa ' + id + '.]',
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var statusReaberta = _statusAberta(despesaAgora, dataEstorno);
      var novasObservacoes = String(despesaAgora.observacoes || '') + ' [F13: pagamento estornado em ' +
        OBRAFLOW.Util.formatarDataIso(dataEstorno) + ' por ' + sessao.usuario_id + ': ' + motivo + ']';
      _estender('Despesas', 'observacoes', [novasObservacoes]);
      var reaberta = OBRAFLOW.Db.atualizar('Despesas', id, {
        status_despesa: statusReaberta,
        data_pagamento: null,
        observacoes: novasObservacoes,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, operacao: 'DESPESA_PAGAMENTO_ESTORNADO',
        entidade: 'Despesas', registro_id: id,
        valor_antes: { despesa_id: id, status_despesa: 'Paga', valor: valor },
        valor_depois: {
          despesa_id: id, status_despesa: statusReaberta,
          movimentacao_caixa_id: reverso.movimentacao_caixa_id,
          caixa_original_id: originalAgora.movimentacao_caixa_id
        },
        motivo: motivo,
        operacao_id: ctx.operacao_id
      });
      return {
        despesa: _resumoDespesa(reaberta),
        movimentacao_caixa: _resumoMovimento(reverso),
        caixa_original_id: originalAgora.movimentacao_caixa_id,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO_DESPESAS, entidade: 'Despesas', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- validação histórica ----------

  function _ehHistorico(id, prefixo, limite) {
    var m = new RegExp('^' + prefixo + '-(\\d+)$').exec(String(id || ''));
    return !!m && parseInt(m[1], 10) >= 1 && parseInt(m[1], 10) <= limite;
  }

  /**
   * Valida caixa e despesas sobre a base migrada sem alterar dados:
   * - Despesas históricas (DESP-000001..000195): 195 registros —
   *   Paga 166, Pendente 8, Vencida 21; valor_original R$ 161.825,63;
   *   valor_total gravado = original − desconto + juros + multa em
   *   cada registro; pagas com data de pagamento, abertas sem.
   * - Caixa histórico (CXM-000001..001934, TAR-03): 1.934 movimentos,
   *   entradas R$ 913.150,40; saídas por origem — DESPESA_PAGA 166 =
   *   R$ 140.913,40 (= total das despesas pagas, ao centavo) e
   *   PAGAMENTO_FORNECEDOR 162 = R$ 1.576.352,38 na geração TAR-04B
   *   (total de saídas R$ 1.717.265,78) ou R$ 2.197.194,83 na TAR-03
   *   (total R$ 2.338.108,23); a geração é detectada pela soma dos
   *   pagamentos, nunca presumida.
   * - Cadeia gravada dos saldos históricos íntegra (anterior =
   *   resultante do movimento anterior; resultante = anterior +
   *   entrada − saída) — conferência do registro histórico, sem
   *   transformar fluxo em saldo (CB-21 segue puro e sem saldo
   *   inicial).
   * - Toda despesa Paga tem exatamente um movimento DESPESA_PAGA e
   *   todo vínculo (FK) de movimento aponta para registro existente.
   */
  function validarCaixa() {
    registrarExtensaoF13();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    function perto(a, b) { return Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.005; }

    var despesas = OBRAFLOW.Db.lerTabela('Despesas');
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa');
    var despesasHist = despesas.filter(function (d) { return _ehHistorico(d.despesa_id, 'DESP', 195); });
    var movimentosHist = movimentos.filter(function (m) { return _ehHistorico(m.movimentacao_caixa_id, 'CXM', 1934); });

    var porStatus = {};
    var originalHist = 0;
    var totalHist = 0;
    var totalPagas = 0;
    despesasHist.forEach(function (d) {
      var st = String(d.status_despesa);
      porStatus[st] = (porStatus[st] || 0) + 1;
      originalHist += Number(d.valor_original) || 0;
      var total = _valorTotalDespesa(d);
      totalHist += total;
      if (st === 'Paga') totalPagas += total;
      if (d.valor_total !== null && d.valor_total !== undefined && String(d.valor_total) !== '' && !perto(d.valor_total, total)) {
        divergir('DESPESA_VALOR_TOTAL', d.despesa_id, total, Number(d.valor_total));
      }
      if (st === 'Paga' && !d.data_pagamento) divergir('DESPESA_PAGA_SEM_DATA', d.despesa_id, 'data_pagamento', '');
      if (st !== 'Paga' && d.data_pagamento) divergir('DESPESA_ABERTA_COM_DATA_PAGAMENTO', d.despesa_id, '', _dataIso(d.data_pagamento));
    });
    if (despesasHist.length !== 195) divergir('DESPESAS_HISTORICAS', 'Despesas', 195, despesasHist.length);
    if ((porStatus.Paga || 0) !== 166) divergir('DESPESAS_PAGAS', 'Despesas', 166, porStatus.Paga || 0);
    if ((porStatus.Pendente || 0) !== 8) divergir('DESPESAS_PENDENTES', 'Despesas', 8, porStatus.Pendente || 0);
    if ((porStatus.Vencida || 0) !== 21) divergir('DESPESAS_VENCIDAS', 'Despesas', 21, porStatus.Vencida || 0);
    if (!perto(originalHist, 161825.63)) divergir('DESPESAS_VALOR_ORIGINAL', 'Despesas', 161825.63, OBRAFLOW.Util.round2(originalHist));
    if (!perto(totalPagas, 140913.40)) divergir('DESPESAS_PAGAS_TOTAL', 'Despesas', 140913.40, OBRAFLOW.Util.round2(totalPagas));

    var entradasHist = 0;
    var saidasHist = 0;
    var porOrigem = {};
    movimentosHist.forEach(function (m) {
      entradasHist += Number(m.valor_entrada) || 0;
      saidasHist += Number(m.valor_saida) || 0;
      var origem = String(m.origem_movimentacao);
      porOrigem[origem] = porOrigem[origem] || { quantidade: 0, entradas: 0, saidas: 0 };
      porOrigem[origem].quantidade++;
      porOrigem[origem].entradas += Number(m.valor_entrada) || 0;
      porOrigem[origem].saidas += Number(m.valor_saida) || 0;
    });
    if (movimentosHist.length !== 1934) divergir('CAIXA_HISTORICO', 'Movimentacoes_Caixa', 1934, movimentosHist.length);
    if (!perto(entradasHist, 913150.40)) divergir('CAIXA_ENTRADAS', 'Movimentacoes_Caixa', 913150.40, OBRAFLOW.Util.round2(entradasHist));
    var esperadoOrigens = {
      RECEBIMENTO_CLIENTE: { quantidade: 1062, entradas: 345803.49, saidas: 0 },
      RECEBIMENTO_VENDA_A_VISTA: { quantidade: 544, entradas: 567346.91, saidas: 0 },
      DESPESA_PAGA: { quantidade: 166, entradas: 0, saidas: 140913.40 }
    };
    Object.keys(esperadoOrigens).forEach(function (origem) {
      var obtido = porOrigem[origem] || { quantidade: 0, entradas: 0, saidas: 0 };
      var esperado = esperadoOrigens[origem];
      if (obtido.quantidade !== esperado.quantidade || !perto(obtido.entradas, esperado.entradas) || !perto(obtido.saidas, esperado.saidas)) {
        divergir('CAIXA_ORIGEM_' + origem, 'Movimentacoes_Caixa',
          esperado.quantidade + '/' + esperado.entradas + '/' + esperado.saidas,
          obtido.quantidade + '/' + OBRAFLOW.Util.round2(obtido.entradas) + '/' + OBRAFLOW.Util.round2(obtido.saidas));
      }
    });
    var pagamentosFornecedor = porOrigem.PAGAMENTO_FORNECEDOR || { quantidade: 0, saidas: 0 };
    var geracao = perto(pagamentosFornecedor.saidas, 1576352.38) ? 'TAR04B'
      : (perto(pagamentosFornecedor.saidas, 2197194.83) ? 'TAR03' : 'DESCONHECIDA');
    var saidasEsperadas = geracao === 'TAR04B' ? 1717265.78 : (geracao === 'TAR03' ? 2338108.23 : null);
    if (pagamentosFornecedor.quantidade !== 162) {
      divergir('CAIXA_ORIGEM_PAGAMENTO_FORNECEDOR', 'Movimentacoes_Caixa', 162, pagamentosFornecedor.quantidade);
    }
    if (saidasEsperadas === null || !perto(saidasHist, saidasEsperadas)) {
      divergir('CAIXA_SAIDAS', 'Movimentacoes_Caixa', saidasEsperadas, OBRAFLOW.Util.round2(saidasHist));
    }
    if (!perto((porOrigem.DESPESA_PAGA || { saidas: 0 }).saidas, totalPagas)) {
      divergir('DESPESA_PAGA_X_DESPESAS_PAGAS', 'Movimentacoes_Caixa', OBRAFLOW.Util.round2(totalPagas),
        OBRAFLOW.Util.round2((porOrigem.DESPESA_PAGA || { saidas: 0 }).saidas));
    }

    var ordenados = movimentosHist.slice().sort(function (a, b) {
      return String(a.movimentacao_caixa_id) < String(b.movimentacao_caixa_id) ? -1 : 1;
    });
    var anterior = 0;
    ordenados.forEach(function (m, indice) {
      if (!perto(m.saldo_anterior, anterior)) {
        divergir('CAIXA_CADEIA_SALDO_ANTERIOR', m.movimentacao_caixa_id, OBRAFLOW.Util.round2(anterior), Number(m.saldo_anterior));
      }
      var resultante = OBRAFLOW.Util.round2((Number(m.saldo_anterior) || 0) + (Number(m.valor_entrada) || 0) - (Number(m.valor_saida) || 0));
      if (!perto(m.saldo_resultante, resultante)) {
        divergir('CAIXA_CADEIA_SALDO_RESULTANTE', m.movimentacao_caixa_id, resultante, Number(m.saldo_resultante));
      }
      anterior = Number(m.saldo_resultante) || 0;
      return indice;
    });

    var despesasIds = {};
    despesas.forEach(function (d) { despesasIds[String(d.despesa_id)] = true; });
    var vinculos = [
      ['pagamento_id', 'Pagamentos'], ['recebimento_id', 'Recebimentos'],
      ['conta_pagar_id', 'Contas_a_Pagar'], ['conta_receber_id', 'Contas_a_Receber'],
      ['compra_id', 'Compras'], ['venda_id', 'Vendas'],
      ['fornecedor_id', 'Fornecedores'], ['cliente_id', 'Clientes']
    ];
    var indices = {};
    vinculos.forEach(function (par) {
      indices[par[1]] = {};
      OBRAFLOW.Db.lerTabela(par[1]).forEach(function (r) {
        var pk = OBRAFLOW.Schema.obterTabela(par[1]).pk;
        indices[par[1]][String(r[pk])] = true;
      });
    });
    movimentos.forEach(function (m) {
      if (m.despesa_id && !despesasIds[String(m.despesa_id)]) {
        divergir('CAIXA_SEM_DESPESA', m.movimentacao_caixa_id, 'despesa existente', String(m.despesa_id));
      }
      vinculos.forEach(function (par) {
        var valor = m[par[0]];
        if (valor !== null && valor !== undefined && String(valor) !== '' && !indices[par[1]][String(valor)]) {
          divergir('CAIXA_VINCULO_' + par[0].toUpperCase(), m.movimentacao_caixa_id, par[1] + ' existente', String(valor));
        }
      });
    });
    despesas.forEach(function (d) {
      if (String(d.status_despesa) !== 'Paga') return;
      var vinculados = _movimentosDaDespesa(d.despesa_id).filter(function (m) {
        return String(m.origem_movimentacao) === 'DESPESA_PAGA';
      });
      if (vinculados.length !== 1) {
        divergir('DESPESA_PAGA_SEM_MOVIMENTO_UNICO', d.despesa_id, 1, vinculados.length);
      } else if (String(vinculados[0].status_movimentacao) === 'Confirmada' && !perto(vinculados[0].valor_saida, _valorTotalDespesa(d))) {
        divergir('DESPESA_PAGA_VALOR_MOVIMENTO', d.despesa_id, _valorTotalDespesa(d), Number(vinculados[0].valor_saida));
      }
    });

    var porCategoria = {};
    despesasHist.forEach(function (d) {
      var cat = String(d.categoria_despesa);
      porCategoria[cat] = porCategoria[cat] || { quantidade: 0, valor_total: 0 };
      porCategoria[cat].quantidade++;
      porCategoria[cat].valor_total = OBRAFLOW.Util.round2(porCategoria[cat].valor_total + _valorTotalDespesa(d));
    });

    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        despesas_historicas: despesasHist.length,
        despesas_total: despesas.length,
        despesas_por_status_historico: porStatus,
        despesas_valor_original_historico: OBRAFLOW.Util.round2(originalHist),
        despesas_valor_total_historico: OBRAFLOW.Util.round2(totalHist),
        despesas_pagas_total: OBRAFLOW.Util.round2(totalPagas),
        despesas_por_categoria_historico: porCategoria,
        caixa_historico: movimentosHist.length,
        caixa_total: movimentos.length,
        caixa_entradas_historico: OBRAFLOW.Util.round2(entradasHist),
        caixa_saidas_historico: OBRAFLOW.Util.round2(saidasHist),
        caixa_por_origem_historico: porOrigem,
        caixa_geracao_detectada: geracao,
        caixa_ultimo_saldo_gravado_historico: ordenados.length ? OBRAFLOW.Util.round2(Number(ordenados[ordenados.length - 1].saldo_resultante) || 0) : 0
      }
    };
  }

  return {
    MODULO_DESPESAS_ID: MODULO_DESPESAS_ID,
    MODULO_DESPESAS: MODULO_DESPESAS,
    MODULO_CAIXA_ID: MODULO_CAIXA_ID,
    MODULO_CAIXA: MODULO_CAIXA,
    registrarExtensaoF13: registrarExtensaoF13,
    catalogo: catalogo,
    resumoCaixa: resumoCaixa,
    fluxoCaixa: fluxoCaixa,
    listarCaixa: listarCaixa,
    detalheCaixa: detalheCaixa,
    listarDespesas: listarDespesas,
    detalheDespesa: detalheDespesa,
    criarDespesa: criarDespesa,
    editarDespesa: editarDespesa,
    cancelarDespesa: cancelarDespesa,
    pagarDespesa: pagarDespesa,
    estornarPagamentoDespesa: estornarPagamentoDespesa,
    validarCaixa: validarCaixa
  };
})();
