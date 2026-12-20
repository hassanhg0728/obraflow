/**
 * ObraFlow — ApiF12.gs (F12)
 *
 * Fronteira API da consolidação de contas, no envelope da F01. Todas
 * as rotas exigem token válido; as permissões seguem os módulos donos
 * (Contas a Pagar MOD-09, Contas a Receber MOD-10) e os serviços
 * reconferem as regras compostas (estorno exige a ação derivada
 * "estornar" = aprovar). Auth.exigirPermissao audita negações. O
 * frontend apenas apresenta saldos, status e aging recalculados pelo
 * backend (CB-15/16/17/22).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF12 = (function () {
  var _MODULO_PAGAR = null;
  function _moduloPagar() { if (_MODULO_PAGAR === null) { _MODULO_PAGAR = OBRAFLOW.Contas.MODULO_PAGAR; } return _MODULO_PAGAR; }
  var _MODULO_RECEBER = null;
  function _moduloReceber() { if (_MODULO_RECEBER === null) { _MODULO_RECEBER = OBRAFLOW.Contas.MODULO_RECEBER; } return _MODULO_RECEBER; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F12' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F12' });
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

  function _sessaoAlgumaConta(token) {
    // Catálogo/resumo/estornos aceitam quem visualiza qualquer um dos
    // dois módulos; o serviço filtra os blocos por módulo.
    try {
      return OBRAFLOW.Auth.exigirPermissao(token, _moduloPagar(), 'visualizar');
    } catch (e) {
      return OBRAFLOW.Auth.exigirPermissao(token, _moduloReceber(), 'visualizar');
    }
  }

  // ---------- consultas ----------

  function contasCatalogo(parametros) {
    var sessao = _sessaoAlgumaConta(_token(parametros));
    return OBRAFLOW.Contas.catalogo(sessao);
  }

  function contasResumo(parametros) {
    parametros = parametros || {};
    var sessao = _sessaoAlgumaConta(_token(parametros));
    return OBRAFLOW.Contas.resumoConsolidado(sessao, { data_referencia: parametros.data_referencia });
  }

  function contasPagarListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPagar(), 'visualizar');
    return OBRAFLOW.Contas.listarContasPagar(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho, busca: parametros.busca,
      status_conta: parametros.status_conta, fornecedor_id: parametros.fornecedor_id,
      compra_id: parametros.compra_id, somente_abertas: parametros.somente_abertas,
      somente_vencidas: parametros.somente_vencidas, faixa_aging: parametros.faixa_aging,
      vencimento_de: parametros.vencimento_de, vencimento_ate: parametros.vencimento_ate,
      data_referencia: parametros.data_referencia
    });
  }

  function contaPagarDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPagar(), 'visualizar');
    return OBRAFLOW.Contas.detalheContaPagar(sessao, parametros.conta_pagar_id, { data_referencia: parametros.data_referencia });
  }

  function contasReceberListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloReceber(), 'visualizar');
    return OBRAFLOW.Contas.listarContasReceber(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho, busca: parametros.busca,
      status_conta: parametros.status_conta, cliente_id: parametros.cliente_id,
      venda_id: parametros.venda_id, somente_abertas: parametros.somente_abertas,
      somente_vencidas: parametros.somente_vencidas, faixa_aging: parametros.faixa_aging,
      vencimento_de: parametros.vencimento_de, vencimento_ate: parametros.vencimento_ate,
      data_referencia: parametros.data_referencia
    });
  }

  function contaReceberDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloReceber(), 'visualizar');
    return OBRAFLOW.Contas.detalheContaReceber(sessao, parametros.conta_receber_id, { data_referencia: parametros.data_referencia });
  }

  function creditosListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloReceber(), 'visualizar');
    return OBRAFLOW.Contas.listarCreditos(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho,
      cliente_id: parametros.cliente_id, status_credito: parametros.status_credito
    });
  }

  function baixasEstornadasListar(parametros) {
    var sessao = _sessaoAlgumaConta(_token(parametros));
    return OBRAFLOW.Contas.listarBaixasEstornadas(sessao, {});
  }

  // ---------- escritas ----------

  function pagamentoEstornar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPagar(), 'estornar');
    return OBRAFLOW.Contas.estornarPagamento(sessao, parametros.pagamento_id, _dados(parametros));
  }

  function recebimentoEstornar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloReceber(), 'estornar');
    return OBRAFLOW.Contas.estornarRecebimento(sessao, parametros.recebimento_id, _dados(parametros));
  }

  function formasGarantir(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPagar(), 'aprovar');
    return OBRAFLOW.Contas.garantirFormasCanonicas(sessao);
  }

  return {
    executar: _executar,
    contasCatalogo: contasCatalogo,
    contasResumo: contasResumo,
    contasPagarListar: contasPagarListar,
    contaPagarDetalhe: contaPagarDetalhe,
    contasReceberListar: contasReceberListar,
    contaReceberDetalhe: contaReceberDetalhe,
    creditosListar: creditosListar,
    baixasEstornadasListar: baixasEstornadasListar,
    pagamentoEstornar: pagamentoEstornar,
    recebimentoEstornar: recebimentoEstornar,
    formasGarantir: formasGarantir
  };
})();

function api_contasCatalogo(parametros) {
  return OBRAFLOW.ApiF12.executar('contas.catalogo', function () { return OBRAFLOW.ApiF12.contasCatalogo(parametros || {}); });
}

function api_contasResumo(parametros) {
  return OBRAFLOW.ApiF12.executar('contas.resumo', function () { return OBRAFLOW.ApiF12.contasResumo(parametros || {}); });
}

function api_contasPagarListar(parametros) {
  return OBRAFLOW.ApiF12.executar('contasPagar.listar', function () { return OBRAFLOW.ApiF12.contasPagarListar(parametros || {}); });
}

function api_contaPagarDetalhe(parametros) {
  return OBRAFLOW.ApiF12.executar('contasPagar.detalhe', function () { return OBRAFLOW.ApiF12.contaPagarDetalhe(parametros || {}); });
}

function api_contasReceberListar(parametros) {
  return OBRAFLOW.ApiF12.executar('contasReceber.listar', function () { return OBRAFLOW.ApiF12.contasReceberListar(parametros || {}); });
}

function api_contaReceberDetalhe(parametros) {
  return OBRAFLOW.ApiF12.executar('contasReceber.detalhe', function () { return OBRAFLOW.ApiF12.contaReceberDetalhe(parametros || {}); });
}

function api_creditosListar(parametros) {
  return OBRAFLOW.ApiF12.executar('creditos.listar', function () { return OBRAFLOW.ApiF12.creditosListar(parametros || {}); });
}

function api_baixasEstornadasListar(parametros) {
  return OBRAFLOW.ApiF12.executar('baixasEstornadas.listar', function () { return OBRAFLOW.ApiF12.baixasEstornadasListar(parametros || {}); });
}

function api_pagamentoEstornar(parametros) {
  return OBRAFLOW.ApiF12.executar('pagamentos.estornar', function () { return OBRAFLOW.ApiF12.pagamentoEstornar(parametros || {}); });
}

function api_recebimentoEstornar(parametros) {
  return OBRAFLOW.ApiF12.executar('recebimentos.estornar', function () { return OBRAFLOW.ApiF12.recebimentoEstornar(parametros || {}); });
}

function api_formasGarantir(parametros) {
  return OBRAFLOW.ApiF12.executar('formas.garantir', function () { return OBRAFLOW.ApiF12.formasGarantir(parametros || {}); });
}

