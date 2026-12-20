/**
 * ObraFlow — ApiF09.gs (F09)
 *
 * Fronteira API de compras e contas a pagar, no envelope da F01.
 * Todas as rotas exigem token válido; leitura de compras exige
 * "visualizar" em Compras, criar/editar exigem "criar"/"editar",
 * cancelar exige "aprovar" (ação derivada, CB-24) e o recebimento
 * passa por "visualizar" em Compras com a regra física conferida no
 * serviço (editar em Compras ou criar em Estoque). Contas e
 * pagamentos exigem os permissões do módulo dono (Contas a Pagar e
 * Pagamentos). Auth.exigirPermissao audita negações; o serviço
 * reconfere. O frontend apenas apresenta totais, saldos e status
 * recalculados pelo backend (CB-01/02/13/15/16/17/20); CMP e
 * valorização (CB-10/11) só para o Proprietário.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF09 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Compras.MODULO; } return _MODULO; }
  var _MODULO_CONTAS = null;
  function _moduloContas() { if (_MODULO_CONTAS === null) { _MODULO_CONTAS = OBRAFLOW.Compras.MODULO_CONTAS; } return _MODULO_CONTAS; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F09' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F09' });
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

  function comprasCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.catalogo(sessao);
  }

  function comprasResumo(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.resumo(sessao, { data_referencia: parametros.data_referencia });
  }

  function comprasListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.listarCompras(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      status_compra: parametros.status_compra,
      fornecedor_id: parametros.fornecedor_id,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem,
      data_referencia: parametros.data_referencia
    });
  }

  function compraDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.detalheCompra(sessao, parametros.compra_id, { data_referencia: parametros.data_referencia });
  }

  function compraCriar(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Compras.criarCompra(sessao, _dados(parametros));
  }

  function compraEditar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Compras.editarCompra(sessao, parametros.compra_id, _dados(parametros));
  }

  function compraReceber(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.receberCompra(sessao, parametros.compra_id, _dados(parametros));
  }

  function compraCancelar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'aprovar');
    return OBRAFLOW.Compras.cancelarCompra(sessao, parametros.compra_id, _dados(parametros));
  }



  function contaPagar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloContas(), 'criar');
    return OBRAFLOW.Compras.registrarPagamento(sessao, parametros.conta_pagar_id, _dados(parametros));
  }

  function comprasCmp(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.cmpProduto(sessao, parametros.produto_id);
  }

  function comprasValorizacao(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Compras.valorizacaoEstoque(sessao);
  }

  return {
    executar: _executar,
    comprasCatalogo: comprasCatalogo,
    comprasResumo: comprasResumo,
    comprasListar: comprasListar,
    compraDetalhe: compraDetalhe,
    compraCriar: compraCriar,
    compraEditar: compraEditar,
    compraReceber: compraReceber,
    compraCancelar: compraCancelar,
    contaPagar: contaPagar,
    comprasCmp: comprasCmp,
    comprasValorizacao: comprasValorizacao
  };
})();

function api_comprasCatalogo(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.catalogo', function () { return OBRAFLOW.ApiF09.comprasCatalogo(parametros || {}); });
}

function api_comprasResumo(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.resumo', function () { return OBRAFLOW.ApiF09.comprasResumo(parametros || {}); });
}

function api_comprasListar(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.listar', function () { return OBRAFLOW.ApiF09.comprasListar(parametros || {}); });
}

function api_compraDetalhe(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.detalhe', function () { return OBRAFLOW.ApiF09.compraDetalhe(parametros || {}); });
}

function api_compraCriar(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.criar', function () { return OBRAFLOW.ApiF09.compraCriar(parametros || {}); });
}

function api_compraEditar(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.editar', function () { return OBRAFLOW.ApiF09.compraEditar(parametros || {}); });
}

function api_compraReceber(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.receber', function () { return OBRAFLOW.ApiF09.compraReceber(parametros || {}); });
}

function api_compraCancelar(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.cancelar', function () { return OBRAFLOW.ApiF09.compraCancelar(parametros || {}); });
}



function api_contaPagarPagar(parametros) {
  return OBRAFLOW.ApiF09.executar('contasPagar.pagar', function () { return OBRAFLOW.ApiF09.contaPagar(parametros || {}); });
}

function api_comprasCmp(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.cmp', function () { return OBRAFLOW.ApiF09.comprasCmp(parametros || {}); });
}

function api_comprasValorizacao(parametros) {
  return OBRAFLOW.ApiF09.executar('compras.valorizacao', function () { return OBRAFLOW.ApiF09.comprasValorizacao(parametros || {}); });
}

