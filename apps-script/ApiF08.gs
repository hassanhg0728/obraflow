/**
 * ObraFlow — ApiF08.gs (F08)
 *
 * Fronteira API do estoque, no envelope da F01. Todas as rotas exigem
 * token válido; leitura exige "visualizar", abertura/entrada/saída
 * exigem "criar" e o ajuste de inventário exige "editar" (a alçada do
 * Proprietário é conferida no serviço, CB-24). Auth.exigirPermissao
 * audita negações; o serviço reconfere a permissão. O frontend apenas
 * apresenta saldos e movimentos recalculados pelo backend (CB-07/08);
 * CMP/valorização não existem nesta fase (gate TAR-04B).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF08 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Estoque.MODULO; } return _MODULO; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F08' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F08' });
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

  function estoqueCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Estoque.catalogo(sessao);
  }

  function estoqueResumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Estoque.resumo(sessao);
  }

  function estoqueSaldos(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Estoque.listarSaldos(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      categoria_id: parametros.categoria_id,
      situacao_estoque: parametros.situacao_estoque,
      status: parametros.status,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function estoqueKardex(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Estoque.kardex(sessao, parametros.produto_id, { limite: parametros.limite });
  }

  function estoqueMovimentos(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Estoque.listarMovimentos(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      produto_id: parametros.produto_id,
      tipo_movimentacao: parametros.tipo_movimentacao,
      origem_movimentacao: parametros.origem_movimentacao,
      natureza_movimentacao: parametros.natureza_movimentacao
    });
  }

  function estoqueAvaliarSaida(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Estoque.avaliarSaida(sessao, parametros.produto_id, parametros.quantidade, parametros.unidade);
  }

  function estoqueAbertura(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Estoque.registrarAbertura(sessao, _dados(parametros));
  }

  function estoqueAjusteInventario(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Estoque.ajustarInventario(sessao, _dados(parametros));
  }

  function estoqueEntradaCompra(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Estoque.registrarEntradaCompra(sessao, _dados(parametros));
  }

  function estoqueSaidaVenda(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Estoque.registrarSaidaVenda(sessao, _dados(parametros));
  }

  return {
    executar: _executar,
    estoqueCatalogo: estoqueCatalogo,
    estoqueResumo: estoqueResumo,
    estoqueSaldos: estoqueSaldos,
    estoqueKardex: estoqueKardex,
    estoqueMovimentos: estoqueMovimentos,
    estoqueAvaliarSaida: estoqueAvaliarSaida,
    estoqueAbertura: estoqueAbertura,
    estoqueAjusteInventario: estoqueAjusteInventario,
    estoqueEntradaCompra: estoqueEntradaCompra,
    estoqueSaidaVenda: estoqueSaidaVenda
  };
})();

function api_estoqueCatalogo(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.catalogo', function () { return OBRAFLOW.ApiF08.estoqueCatalogo(parametros || {}); });
}

function api_estoqueResumo(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.resumo', function () { return OBRAFLOW.ApiF08.estoqueResumo(parametros || {}); });
}

function api_estoqueSaldos(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.saldos', function () { return OBRAFLOW.ApiF08.estoqueSaldos(parametros || {}); });
}

function api_estoqueKardex(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.kardex', function () { return OBRAFLOW.ApiF08.estoqueKardex(parametros || {}); });
}

function api_estoqueMovimentos(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.movimentos', function () { return OBRAFLOW.ApiF08.estoqueMovimentos(parametros || {}); });
}

function api_estoqueAvaliarSaida(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.avaliarSaida', function () { return OBRAFLOW.ApiF08.estoqueAvaliarSaida(parametros || {}); });
}

function api_estoqueAbertura(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.abertura', function () { return OBRAFLOW.ApiF08.estoqueAbertura(parametros || {}); });
}

function api_estoqueAjusteInventario(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.ajusteInventario', function () { return OBRAFLOW.ApiF08.estoqueAjusteInventario(parametros || {}); });
}

function api_estoqueEntradaCompra(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.entradaCompra', function () { return OBRAFLOW.ApiF08.estoqueEntradaCompra(parametros || {}); });
}

function api_estoqueSaidaVenda(parametros) {
  return OBRAFLOW.ApiF08.executar('estoque.saidaVenda', function () { return OBRAFLOW.ApiF08.estoqueSaidaVenda(parametros || {}); });
}

