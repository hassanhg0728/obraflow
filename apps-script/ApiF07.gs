/**
 * ObraFlow — ApiF07.gs (F07)
 *
 * Fronteira API de fornecedores e clientes, no envelope da F01. Todas
 * as rotas exigem token válido; leitura exige "visualizar", criação
 * exige "criar" e edição/status/relação/limite exigem "editar" (a
 * restrição de crédito e o limite exigem ainda "aprovar"/Proprietário
 * no serviço). Auth.exigirPermissao audita negações; os serviços
 * reconferem a permissão. O frontend apenas apresenta o que o
 * backend devolve — limite de crédito só chega ao Proprietário
 * (PEN-01) e custo de relação só ao Proprietário.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF07 = (function () {
  var _MODULO_FORNECEDORES = null;
  function _moduloFornecedores() { if (_MODULO_FORNECEDORES === null) { _MODULO_FORNECEDORES = OBRAFLOW.Fornecedores.MODULO; } return _MODULO_FORNECEDORES; }
  var _MODULO_CLIENTES = null;
  function _moduloClientes() { if (_MODULO_CLIENTES === null) { _MODULO_CLIENTES = OBRAFLOW.Clientes.MODULO; } return _MODULO_CLIENTES; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F07' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F07' });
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

  // ---------- fornecedores ----------

  function fornecedoresCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'visualizar');
    return OBRAFLOW.Fornecedores.catalogo(sessao);
  }

  function fornecedoresResumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'visualizar');
    return OBRAFLOW.Fornecedores.resumo(sessao);
  }

  function fornecedoresListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'visualizar');
    return OBRAFLOW.Fornecedores.listarFornecedores(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      categoria_id: parametros.categoria_id,
      status: parametros.status,
      condicao_pagamento: parametros.condicao_pagamento,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function fornecedorDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'visualizar');
    return OBRAFLOW.Fornecedores.detalheFornecedor(sessao, parametros.fornecedor_id);
  }

  function fornecedorCriar(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'criar');
    return OBRAFLOW.Fornecedores.criarFornecedor(sessao, _dados(parametros));
  }

  function fornecedorEditar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'editar');
    return OBRAFLOW.Fornecedores.editarFornecedor(sessao, parametros.fornecedor_id, _dados(parametros));
  }

  function fornecedorStatus(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'editar');
    return OBRAFLOW.Fornecedores.alterarStatusFornecedor(sessao, parametros.fornecedor_id, parametros.status, _dados(parametros));
  }

  function relacaoProdutoFornecedorDefinir(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloFornecedores(), 'editar');
    return OBRAFLOW.Fornecedores.definirRelacaoProdutoFornecedor(sessao, parametros.produto_id, _dados(parametros));
  }

  // ---------- clientes ----------

  function clientesCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'visualizar');
    return OBRAFLOW.Clientes.catalogo(sessao);
  }

  function clientesResumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'visualizar');
    return OBRAFLOW.Clientes.resumo(sessao);
  }

  function clientesListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'visualizar');
    return OBRAFLOW.Clientes.listarClientes(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      tipo_cliente: parametros.tipo_cliente,
      status: parametros.status,
      uf: parametros.uf,
      cidade: parametros.cidade,
      situacao_credito: parametros.situacao_credito,
      inadimplente: parametros.inadimplente,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function clienteDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'visualizar');
    return OBRAFLOW.Clientes.detalheCliente(sessao, parametros.cliente_id);
  }

  function clienteAvaliarCredito(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'visualizar');
    return OBRAFLOW.Clientes.avaliarCredito(sessao, parametros.cliente_id, parametros.valor_venda_credito);
  }

  function clienteCriar(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'criar');
    return OBRAFLOW.Clientes.criarCliente(sessao, _dados(parametros));
  }

  function clienteEditar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'editar');
    return OBRAFLOW.Clientes.editarCliente(sessao, parametros.cliente_id, _dados(parametros));
  }

  function clienteStatus(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'editar');
    return OBRAFLOW.Clientes.alterarStatusCliente(sessao, parametros.cliente_id, parametros.status, _dados(parametros));
  }

  function clienteLimiteCredito(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloClientes(), 'aprovar');
    var dados = _dados(parametros);
    var limite = dados.limite_credito_simulado !== undefined ? dados.limite_credito_simulado : parametros.limite_credito_simulado;
    return OBRAFLOW.Clientes.definirLimiteCredito(sessao, parametros.cliente_id, limite, dados);
  }

  return {
    executar: _executar,
    fornecedoresCatalogo: fornecedoresCatalogo,
    fornecedoresResumo: fornecedoresResumo,
    fornecedoresListar: fornecedoresListar,
    fornecedorDetalhe: fornecedorDetalhe,
    fornecedorCriar: fornecedorCriar,
    fornecedorEditar: fornecedorEditar,
    fornecedorStatus: fornecedorStatus,
    relacaoProdutoFornecedorDefinir: relacaoProdutoFornecedorDefinir,
    clientesCatalogo: clientesCatalogo,
    clientesResumo: clientesResumo,
    clientesListar: clientesListar,
    clienteDetalhe: clienteDetalhe,
    clienteAvaliarCredito: clienteAvaliarCredito,
    clienteCriar: clienteCriar,
    clienteEditar: clienteEditar,
    clienteStatus: clienteStatus,
    clienteLimiteCredito: clienteLimiteCredito
  };
})();

function api_fornecedoresCatalogo(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.catalogo', function () { return OBRAFLOW.ApiF07.fornecedoresCatalogo(parametros || {}); });
}

function api_fornecedoresResumo(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.resumo', function () { return OBRAFLOW.ApiF07.fornecedoresResumo(parametros || {}); });
}

function api_fornecedoresListar(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.listar', function () { return OBRAFLOW.ApiF07.fornecedoresListar(parametros || {}); });
}

function api_fornecedorDetalhe(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.detalhe', function () { return OBRAFLOW.ApiF07.fornecedorDetalhe(parametros || {}); });
}

function api_fornecedorCriar(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.criar', function () { return OBRAFLOW.ApiF07.fornecedorCriar(parametros || {}); });
}

function api_fornecedorEditar(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.editar', function () { return OBRAFLOW.ApiF07.fornecedorEditar(parametros || {}); });
}

function api_fornecedorStatus(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.status', function () { return OBRAFLOW.ApiF07.fornecedorStatus(parametros || {}); });
}

function api_relacaoProdutoFornecedorDefinir(parametros) {
  return OBRAFLOW.ApiF07.executar('fornecedores.relacaoProduto', function () { return OBRAFLOW.ApiF07.relacaoProdutoFornecedorDefinir(parametros || {}); });
}

function api_clientesCatalogo(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.catalogo', function () { return OBRAFLOW.ApiF07.clientesCatalogo(parametros || {}); });
}

function api_clientesResumo(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.resumo', function () { return OBRAFLOW.ApiF07.clientesResumo(parametros || {}); });
}

function api_clientesListar(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.listar', function () { return OBRAFLOW.ApiF07.clientesListar(parametros || {}); });
}

function api_clienteDetalhe(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.detalhe', function () { return OBRAFLOW.ApiF07.clienteDetalhe(parametros || {}); });
}

function api_clienteAvaliarCredito(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.avaliarCredito', function () { return OBRAFLOW.ApiF07.clienteAvaliarCredito(parametros || {}); });
}

function api_clienteCriar(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.criar', function () { return OBRAFLOW.ApiF07.clienteCriar(parametros || {}); });
}

function api_clienteEditar(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.editar', function () { return OBRAFLOW.ApiF07.clienteEditar(parametros || {}); });
}

function api_clienteStatus(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.status', function () { return OBRAFLOW.ApiF07.clienteStatus(parametros || {}); });
}

function api_clienteLimiteCredito(parametros) {
  return OBRAFLOW.ApiF07.executar('clientes.limiteCredito', function () { return OBRAFLOW.ApiF07.clienteLimiteCredito(parametros || {}); });
}

