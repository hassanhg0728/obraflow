/**
 * ObraFlow — ApiF06.gs (F06)
 *
 * Fronteira API de produtos e categorias, no envelope da F01. Todas as
 * rotas exigem token válido; leitura exige "visualizar", criação exige
 * "criar" e edição/status exigem "editar" no módulo Produtos e
 * Catálogo (Auth.exigirPermissao audita negações; o serviço Produtos
 * reconfere a permissão). O frontend apenas apresenta o que o backend
 * devolve — custo e margem só chegam ao Proprietário (PEN-01).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF06 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Produtos.MODULO; } return _MODULO; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F06' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F06' });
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

  function catalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Produtos.catalogo(sessao);
  }

  function resumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Produtos.resumoCatalogo(sessao);
  }

  function listar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Produtos.listarProdutos(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      categoria_id: parametros.categoria_id,
      subcategoria_id: parametros.subcategoria_id,
      status: parametros.status,
      situacao_estoque: parametros.situacao_estoque,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function detalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Produtos.detalheProduto(sessao, parametros.produto_id);
  }

  function converter(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Produtos.converter(sessao, parametros.produto_id, parametros.quantidade, parametros.direcao);
  }

  function criarCategoria(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Produtos.criarCategoria(sessao, _dados(parametros));
  }

  function editarCategoria(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Produtos.editarCategoria(sessao, parametros.categoria_id, _dados(parametros));
  }

  function criarSubcategoria(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Produtos.criarSubcategoria(sessao, _dados(parametros));
  }

  function criarUnidade(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Produtos.criarUnidade(sessao, _dados(parametros));
  }

  function criarProduto(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Produtos.criarProduto(sessao, _dados(parametros));
  }

  function editarProduto(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Produtos.editarProduto(sessao, parametros.produto_id, _dados(parametros));
  }

  function fotoSalvar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Produtos.salvarFotoProduto(sessao, _dados(parametros));
  }

  function fotoRemover(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Produtos.removerFotoProduto(sessao, parametros.produto_id);
  }

  function alterarStatusProduto(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Produtos.alterarStatusProduto(sessao, parametros.produto_id, parametros.status, _dados(parametros));
  }

  return {
    executar: _executar,
    catalogo: catalogo,
    resumo: resumo,
    listar: listar,
    detalhe: detalhe,
    converter: converter,
    criarCategoria: criarCategoria,
    editarCategoria: editarCategoria,
    criarSubcategoria: criarSubcategoria,
    criarUnidade: criarUnidade,
    criarProduto: criarProduto,
    fotoSalvar: fotoSalvar,
    fotoRemover: fotoRemover,
    editarProduto: editarProduto,
    alterarStatusProduto: alterarStatusProduto
  };
})();

function api_produtosCatalogo(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.catalogo', function () { return OBRAFLOW.ApiF06.catalogo(parametros || {}); });
}

function api_produtosResumo(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.resumo', function () { return OBRAFLOW.ApiF06.resumo(parametros || {}); });
}

function api_produtosListar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.listar', function () { return OBRAFLOW.ApiF06.listar(parametros || {}); });
}

function api_produtoDetalhe(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.detalhe', function () { return OBRAFLOW.ApiF06.detalhe(parametros || {}); });
}

function api_produtoFotoSalvar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.fotoSalvar', function () { return OBRAFLOW.ApiF06.fotoSalvar(parametros || {}); });
}

function api_produtoFotoRemover(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.fotoRemover', function () { return OBRAFLOW.ApiF06.fotoRemover(parametros || {}); });
}

function api_produtoConverter(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.converter', function () { return OBRAFLOW.ApiF06.converter(parametros || {}); });
}

function api_categoriaCriar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.categoriaCriar', function () { return OBRAFLOW.ApiF06.criarCategoria(parametros || {}); });
}

function api_categoriaEditar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.categoriaEditar', function () { return OBRAFLOW.ApiF06.editarCategoria(parametros || {}); });
}

function api_subcategoriaCriar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.subcategoriaCriar', function () { return OBRAFLOW.ApiF06.criarSubcategoria(parametros || {}); });
}

function api_unidadeCriar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.unidadeCriar', function () { return OBRAFLOW.ApiF06.criarUnidade(parametros || {}); });
}

function api_produtoCriar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.criar', function () { return OBRAFLOW.ApiF06.criarProduto(parametros || {}); });
}

function api_produtoEditar(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.editar', function () { return OBRAFLOW.ApiF06.editarProduto(parametros || {}); });
}

function api_produtoStatus(parametros) {
  return OBRAFLOW.ApiF06.executar('produtos.status', function () { return OBRAFLOW.ApiF06.alterarStatusProduto(parametros || {}); });
}

