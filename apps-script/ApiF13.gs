/**
 * ObraFlow — ApiF13.gs (F13)
 *
 * Fronteira API de Caixa e Despesas, no envelope da F01. Todas as
 * rotas exigem token válido; as permissões seguem os módulos donos
 * (Despesas Operacionais MOD-11, Movimentações de Caixa MOD-12 — na
 * matriz TAR-05, só o Proprietário) e os serviços reconferem as
 * regras compostas (pagar = "criar" em Despesas; cancelar/estornar
 * são ações derivadas de "aprovar"). O caixa é somente leitura: não
 * há rota de criação/edição/exclusão de movimento. O frontend apenas
 * apresenta o fluxo (CB-21) e os registros que o backend devolve —
 * fluxo nunca é exibido como saldo.
 *
 * Acessores preguiçosos de MODULO: NUNCA ler OBRAFLOW.Caixa.* em
 * tempo de carga (lição da ordem alfabética de carga do editor).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF13 = (function () {
  var _MODULO_DESPESAS = null;
  function _moduloDespesas() { if (_MODULO_DESPESAS === null) { _MODULO_DESPESAS = OBRAFLOW.Caixa.MODULO_DESPESAS; } return _MODULO_DESPESAS; }
  var _MODULO_CAIXA = null;
  function _moduloCaixa() { if (_MODULO_CAIXA === null) { _MODULO_CAIXA = OBRAFLOW.Caixa.MODULO_CAIXA; } return _MODULO_CAIXA; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F13' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F13' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  function _dados(parametros) {
    var dados = (parametros && parametros.dados) || {};
    if (parametros && parametros.chave_idempotencia && !dados.chave_idempotencia) {
      dados = OBRAFLOW.Util.clonarProfundo(dados);
      dados.chave_idempotencia = parametros.chave_idempotencia;
    }
    return dados;
  }

  function _sessaoAlgumModulo(token) {
    try {
      return OBRAFLOW.Auth.exigirPermissao(token, _moduloDespesas(), 'visualizar');
    } catch (e) {
      return OBRAFLOW.Auth.exigirPermissao(token, _moduloCaixa(), 'visualizar');
    }
  }

  // ---------- consultas ----------

  function caixaCatalogo(parametros) {
    var sessao = _sessaoAlgumModulo(_token(parametros));
    return OBRAFLOW.Caixa.catalogo(sessao);
  }

  function caixaResumo(parametros) {
    parametros = parametros || {};
    var sessao = _sessaoAlgumModulo(_token(parametros));
    return OBRAFLOW.Caixa.resumoCaixa(sessao, {
      data_inicio: parametros.data_inicio, data_fim: parametros.data_fim
    });
  }

  function caixaFluxo(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloCaixa(), 'visualizar');
    return OBRAFLOW.Caixa.fluxoCaixa(sessao, {
      data_inicio: parametros.data_inicio, data_fim: parametros.data_fim
    });
  }

  function caixaListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloCaixa(), 'visualizar');
    return OBRAFLOW.Caixa.listarCaixa(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho, busca: parametros.busca,
      tipo_movimentacao: parametros.tipo_movimentacao,
      origem_movimentacao: parametros.origem_movimentacao,
      status_movimentacao: parametros.status_movimentacao,
      conta_financeira: parametros.conta_financeira,
      forma_pagamento: parametros.forma_pagamento,
      despesa_id: parametros.despesa_id,
      data_de: parametros.data_de, data_ate: parametros.data_ate
    });
  }

  function caixaDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloCaixa(), 'visualizar');
    return OBRAFLOW.Caixa.detalheCaixa(sessao, parametros.movimentacao_caixa_id);
  }

  function despesasListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'visualizar');
    return OBRAFLOW.Caixa.listarDespesas(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho, busca: parametros.busca,
      status_despesa: parametros.status_despesa,
      categoria_despesa: parametros.categoria_despesa,
      fornecedor_id: parametros.fornecedor_id,
      recorrencia: parametros.recorrencia,
      somente_abertas: parametros.somente_abertas,
      vencimento_de: parametros.vencimento_de, vencimento_ate: parametros.vencimento_ate
    });
  }

  function despesaDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'visualizar');
    return OBRAFLOW.Caixa.detalheDespesa(sessao, parametros.despesa_id);
  }

  // ---------- escritas (só despesas; caixa é somente leitura) ----------

  function despesaCriar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'criar');
    return OBRAFLOW.Caixa.criarDespesa(sessao, _dados(parametros));
  }

  function despesaEditar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'editar');
    return OBRAFLOW.Caixa.editarDespesa(sessao, parametros.despesa_id, _dados(parametros));
  }

  function despesaCancelar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'cancelar');
    return OBRAFLOW.Caixa.cancelarDespesa(sessao, parametros.despesa_id, _dados(parametros));
  }

  function despesaPagar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'criar');
    return OBRAFLOW.Caixa.pagarDespesa(sessao, parametros.despesa_id, _dados(parametros));
  }

  function despesaEstornarPagamento(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloDespesas(), 'estornar');
    return OBRAFLOW.Caixa.estornarPagamentoDespesa(sessao, parametros.despesa_id, _dados(parametros));
  }

  return {
    executar: _executar,
    caixaCatalogo: caixaCatalogo,
    caixaResumo: caixaResumo,
    caixaFluxo: caixaFluxo,
    caixaListar: caixaListar,
    caixaDetalhe: caixaDetalhe,
    despesasListar: despesasListar,
    despesaDetalhe: despesaDetalhe,
    despesaCriar: despesaCriar,
    despesaEditar: despesaEditar,
    despesaCancelar: despesaCancelar,
    despesaPagar: despesaPagar,
    despesaEstornarPagamento: despesaEstornarPagamento
  };
})();

function api_caixaCatalogo(parametros) {
  return OBRAFLOW.ApiF13.executar('caixa.catalogo', function () { return OBRAFLOW.ApiF13.caixaCatalogo(parametros || {}); });
}

function api_caixaResumo(parametros) {
  return OBRAFLOW.ApiF13.executar('caixa.resumo', function () { return OBRAFLOW.ApiF13.caixaResumo(parametros || {}); });
}

function api_caixaFluxo(parametros) {
  return OBRAFLOW.ApiF13.executar('caixa.fluxo', function () { return OBRAFLOW.ApiF13.caixaFluxo(parametros || {}); });
}

function api_caixaListar(parametros) {
  return OBRAFLOW.ApiF13.executar('caixa.listar', function () { return OBRAFLOW.ApiF13.caixaListar(parametros || {}); });
}

function api_caixaDetalhe(parametros) {
  return OBRAFLOW.ApiF13.executar('caixa.detalhe', function () { return OBRAFLOW.ApiF13.caixaDetalhe(parametros || {}); });
}

function api_despesasListar(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.listar', function () { return OBRAFLOW.ApiF13.despesasListar(parametros || {}); });
}

function api_despesaDetalhe(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.detalhe', function () { return OBRAFLOW.ApiF13.despesaDetalhe(parametros || {}); });
}

function api_despesaCriar(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.criar', function () { return OBRAFLOW.ApiF13.despesaCriar(parametros || {}); });
}

function api_despesaEditar(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.editar', function () { return OBRAFLOW.ApiF13.despesaEditar(parametros || {}); });
}

function api_despesaCancelar(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.cancelar', function () { return OBRAFLOW.ApiF13.despesaCancelar(parametros || {}); });
}

function api_despesaPagar(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.pagar', function () { return OBRAFLOW.ApiF13.despesaPagar(parametros || {}); });
}

function api_despesaEstornarPagamento(parametros) {
  return OBRAFLOW.ApiF13.executar('despesas.estornarPagamento', function () { return OBRAFLOW.ApiF13.despesaEstornarPagamento(parametros || {}); });
}

