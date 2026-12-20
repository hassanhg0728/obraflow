/**
 * ObraFlow — ApiF11.gs (F11)
 *
 * Fronteira API de pedidos e entregas, no envelope da F01. Todas
 * as rotas exigem token válido; as permissões seguem os módulos
 * donos (Pedidos MOD-07, Entregas MOD-08) e os serviços reconferem
 * as regras compostas (conversão exige aprovar em Pedidos + criar
 * em Vendas; saída exige editar em Entregas + criar em Estoque;
 * retorno exige aprovar em Entregas + criar em Estoque).
 * Auth.exigirPermissao audita negações. O frontend apenas
 * apresenta totais, cargas e situações recalculados pelo backend
 * (CB-04/CB-08/CB-09).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF11 = (function () {
  var _MODULO_PEDIDOS = null;
  function _moduloPedidos() { if (_MODULO_PEDIDOS === null) { _MODULO_PEDIDOS = OBRAFLOW.Pedidos.MODULO; } return _MODULO_PEDIDOS; }
  var _MODULO_ENTREGAS = null;
  function _moduloEntregas() { if (_MODULO_ENTREGAS === null) { _MODULO_ENTREGAS = OBRAFLOW.Entregas.MODULO; } return _MODULO_ENTREGAS; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F11' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F11' });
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

  // ---------- pedidos ----------

  function pedidosCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'visualizar');
    return OBRAFLOW.Pedidos.catalogo(sessao);
  }

  function pedidosResumo(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'visualizar');
    return OBRAFLOW.Pedidos.resumo(sessao, { data_referencia: parametros.data_referencia });
  }

  function pedidosListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'visualizar');
    return OBRAFLOW.Pedidos.listarPedidos(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      status_pedido: parametros.status_pedido,
      cliente_id: parametros.cliente_id,
      canal_origem: parametros.canal_origem,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function pedidoDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'visualizar');
    return OBRAFLOW.Pedidos.detalhePedido(sessao, parametros.pedido_id);
  }

  function pedidoCriar(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'criar');
    return OBRAFLOW.Pedidos.criarPedido(sessao, _dados(parametros));
  }

  function pedidoEditar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'editar');
    return OBRAFLOW.Pedidos.editarPedido(sessao, parametros.pedido_id, _dados(parametros));
  }

  function pedidoTransicionar(parametros) {
    parametros = parametros || {};
    var dados = _dados(parametros);
    var novoStatus = String(dados.novo_status || '');
    var acao = ['Confirmado', 'Recusado', 'Cancelado'].indexOf(novoStatus) !== -1 ? 'aprovar' : 'editar';
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), acao);
    return OBRAFLOW.Pedidos.transicionarPedido(sessao, parametros.pedido_id, dados);
  }

  function pedidoConverter(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloPedidos(), 'aprovar');
    return OBRAFLOW.Pedidos.converterEmVenda(sessao, parametros.pedido_id, _dados(parametros));
  }

  // ---------- entregas ----------

  function entregasCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'visualizar');
    return OBRAFLOW.Entregas.catalogo(sessao);
  }

  function entregasResumo(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'visualizar');
    return OBRAFLOW.Entregas.resumo(sessao, { data_referencia: parametros.data_referencia });
  }

  function entregasListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'visualizar');
    return OBRAFLOW.Entregas.listarEntregas(sessao, {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      status_entrega: parametros.status_entrega,
      cliente_id: parametros.cliente_id,
      venda_id: parametros.venda_id,
      pedido_id: parametros.pedido_id,
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function entregaDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'visualizar');
    return OBRAFLOW.Entregas.detalheEntrega(sessao, parametros.entrega_id);
  }

  function entregaCriar(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'criar');
    return OBRAFLOW.Entregas.criarEntrega(sessao, _dados(parametros));
  }

  function entregaAgendar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'editar');
    return OBRAFLOW.Entregas.agendarEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  function entregaSeparar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'editar');
    return OBRAFLOW.Entregas.separarEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  function entregaSair(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'editar');
    return OBRAFLOW.Entregas.registrarSaidaEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  function entregaConfirmar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'editar');
    return OBRAFLOW.Entregas.confirmarEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  function entregaNaoEntregue(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'editar');
    return OBRAFLOW.Entregas.registrarNaoEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  function entregaCancelar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'aprovar');
    return OBRAFLOW.Entregas.cancelarEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  function entregaRetornar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _moduloEntregas(), 'aprovar');
    return OBRAFLOW.Entregas.registrarRetornoEntrega(sessao, parametros.entrega_id, _dados(parametros));
  }

  return {
    executar: _executar,
    pedidosCatalogo: pedidosCatalogo,
    pedidosResumo: pedidosResumo,
    pedidosListar: pedidosListar,
    pedidoDetalhe: pedidoDetalhe,
    pedidoCriar: pedidoCriar,
    pedidoEditar: pedidoEditar,
    pedidoTransicionar: pedidoTransicionar,
    pedidoConverter: pedidoConverter,
    entregasCatalogo: entregasCatalogo,
    entregasResumo: entregasResumo,
    entregasListar: entregasListar,
    entregaDetalhe: entregaDetalhe,
    entregaCriar: entregaCriar,
    entregaAgendar: entregaAgendar,
    entregaSeparar: entregaSeparar,
    entregaSair: entregaSair,
    entregaConfirmar: entregaConfirmar,
    entregaNaoEntregue: entregaNaoEntregue,
    entregaCancelar: entregaCancelar,
    entregaRetornar: entregaRetornar
  };
})();

function api_pedidosCatalogo(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.catalogo', function () { return OBRAFLOW.ApiF11.pedidosCatalogo(parametros || {}); });
}

function api_pedidosResumo(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.resumo', function () { return OBRAFLOW.ApiF11.pedidosResumo(parametros || {}); });
}

function api_pedidosListar(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.listar', function () { return OBRAFLOW.ApiF11.pedidosListar(parametros || {}); });
}

function api_pedidoDetalhe(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.detalhe', function () { return OBRAFLOW.ApiF11.pedidoDetalhe(parametros || {}); });
}

function api_pedidoCriar(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.criar', function () { return OBRAFLOW.ApiF11.pedidoCriar(parametros || {}); });
}

function api_pedidoEditar(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.editar', function () { return OBRAFLOW.ApiF11.pedidoEditar(parametros || {}); });
}

function api_pedidoTransicionar(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.transicionar', function () { return OBRAFLOW.ApiF11.pedidoTransicionar(parametros || {}); });
}

function api_pedidoConverter(parametros) {
  return OBRAFLOW.ApiF11.executar('pedidos.converter', function () { return OBRAFLOW.ApiF11.pedidoConverter(parametros || {}); });
}

function api_entregasCatalogo(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.catalogo', function () { return OBRAFLOW.ApiF11.entregasCatalogo(parametros || {}); });
}

function api_entregasResumo(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.resumo', function () { return OBRAFLOW.ApiF11.entregasResumo(parametros || {}); });
}

function api_entregasListar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.listar', function () { return OBRAFLOW.ApiF11.entregasListar(parametros || {}); });
}

function api_entregaDetalhe(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.detalhe', function () { return OBRAFLOW.ApiF11.entregaDetalhe(parametros || {}); });
}

function api_entregaCriar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.criar', function () { return OBRAFLOW.ApiF11.entregaCriar(parametros || {}); });
}

function api_entregaAgendar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.agendar', function () { return OBRAFLOW.ApiF11.entregaAgendar(parametros || {}); });
}

function api_entregaSeparar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.separar', function () { return OBRAFLOW.ApiF11.entregaSeparar(parametros || {}); });
}

function api_entregaSair(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.sair', function () { return OBRAFLOW.ApiF11.entregaSair(parametros || {}); });
}

function api_entregaConfirmar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.confirmar', function () { return OBRAFLOW.ApiF11.entregaConfirmar(parametros || {}); });
}

function api_entregaNaoEntregue(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.naoEntregue', function () { return OBRAFLOW.ApiF11.entregaNaoEntregue(parametros || {}); });
}

function api_entregaCancelar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.cancelar', function () { return OBRAFLOW.ApiF11.entregaCancelar(parametros || {}); });
}

function api_entregaRetornar(parametros) {
  return OBRAFLOW.ApiF11.executar('entregas.retornar', function () { return OBRAFLOW.ApiF11.entregaRetornar(parametros || {}); });
}

