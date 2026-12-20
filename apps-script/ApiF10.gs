/**
 * ObraFlow — ApiF10.gs (F10)
 *
 * Fronteira API de vendas e contas a receber, no envelope da F01.
 * Todas as rotas exigem token válido; leitura de vendas exige
 * "visualizar" em Vendas, confirmar exige "criar", cancelar exige
 * "aprovar" (ação derivada, CB-24) e a expedição passa por
 * "visualizar" em Vendas com a regra física conferida no serviço
 * (visualizar em Vendas + criar em Estoque). Contas e recebimentos
 * exigem as permissões do módulo dono (Contas a Receber e
 * Recebimentos). Auth.exigirPermissao audita negações; o serviço
 * reconfere. O frontend apenas apresenta totais, recebido
 * consolidado, saldos e status recalculados pelo backend
 * (CB-04/05/06/14/15/16/17/18/19); custo é restrito ao Proprietário.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF10 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Vendas.MODULO; } return _MODULO; }
  var _MODULO_CONTAS = null;
  function _moduloContas() { if (_MODULO_CONTAS === null) { _MODULO_CONTAS = OBRAFLOW.Vendas.MODULO_CONTAS; } return _MODULO_CONTAS; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F10' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F10' });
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

  function vendasCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Vendas.catalogo(sessao);
  }

  function vendasResumo(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Vendas.resumo(sessao, { data_referencia: parametros.data_referencia });
  }

  function vendasListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Vendas.listarVendas(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      status_venda: parametros.status_venda,
      cliente_id: parametros.cliente_id,
      situacao_expedicao: parametros.situacao_expedicao,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem,
      data_referencia: parametros.data_referencia
    });
  }

  function vendaDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Vendas.detalheVenda(sessao, parametros.venda_id, { data_referencia: parametros.data_referencia });
  }

  function vendaCriar(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Vendas.criarVenda(sessao, _dados(parametros));
  }

  function vendaExpedir(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Vendas.expedirVenda(sessao, parametros.venda_id, _dados(parametros));
  }

  function vendaCancelar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'aprovar');
    return OBRAFLOW.Vendas.cancelarVenda(sessao, parametros.venda_id, _dados(parametros));
  }

  function vendaAvaliarCredito(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Clientes.avaliarCredito(sessao, parametros.cliente_id, parametros.valor_venda_credito);
  }



  function contaReceberReceber(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloContas(), 'criar');
    return OBRAFLOW.Vendas.registrarRecebimento(sessao, parametros.conta_receber_id, _dados(parametros));
  }

  return {
    executar: _executar,
    vendasCatalogo: vendasCatalogo,
    vendasResumo: vendasResumo,
    vendasListar: vendasListar,
    vendaDetalhe: vendaDetalhe,
    vendaCriar: vendaCriar,
    vendaExpedir: vendaExpedir,
    vendaCancelar: vendaCancelar,
    vendaAvaliarCredito: vendaAvaliarCredito,
    contaReceberReceber: contaReceberReceber
  };
})();

function api_vendasCatalogo(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.catalogo', function () { return OBRAFLOW.ApiF10.vendasCatalogo(parametros || {}); });
}

function api_vendasResumo(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.resumo', function () { return OBRAFLOW.ApiF10.vendasResumo(parametros || {}); });
}

function api_vendasListar(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.listar', function () { return OBRAFLOW.ApiF10.vendasListar(parametros || {}); });
}

function api_vendaDetalhe(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.detalhe', function () { return OBRAFLOW.ApiF10.vendaDetalhe(parametros || {}); });
}

function api_vendaCriar(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.criar', function () { return OBRAFLOW.ApiF10.vendaCriar(parametros || {}); });
}

function api_vendaExpedir(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.expedir', function () { return OBRAFLOW.ApiF10.vendaExpedir(parametros || {}); });
}

function api_vendaCancelar(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.cancelar', function () { return OBRAFLOW.ApiF10.vendaCancelar(parametros || {}); });
}

function api_vendaAvaliarCredito(parametros) {
  return OBRAFLOW.ApiF10.executar('vendas.avaliarCredito', function () { return OBRAFLOW.ApiF10.vendaAvaliarCredito(parametros || {}); });
}



function api_contaReceberReceber(parametros) {
  return OBRAFLOW.ApiF10.executar('contasReceber.receber', function () { return OBRAFLOW.ApiF10.contaReceberReceber(parametros || {}); });
}

