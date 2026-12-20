/**
 * ObraFlow — ApiF14.gs (F14)
 *
 * Fronteira API de Documentos, no envelope da F01. Todas as rotas
 * exigem token válido; as permissões seguem o módulo dono
 * (Documentos MOD-15 — na matriz TAR-05: Proprietário tudo;
 * Vendedor/Operacional visualizar + criar, sem editar/excluir/
 * aprovar) e o serviço reconfere cada ação. A liberação do
 * DOC-000029 da quarentena exige "aprovar" e é idempotente.
 *
 * Acessores preguiçosos de MODULO: NUNCA ler OBRAFLOW.Documentos.*
 * em tempo de carga (lição da ordem alfabética de carga do editor).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF14 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Documentos.MODULO; } return _MODULO; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F14' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F14' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  function _dados(parametros) {
    var dados = (parametros && parametros.dados) || {};
    if (parametros && parametros.chave_idempotencia && !dados.chave_idempotencia) {
      dados = JSON.parse(JSON.stringify(dados));
      dados.chave_idempotencia = parametros.chave_idempotencia;
    }
    return dados;
  }

  // ---------- consultas ----------

  function documentosCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Documentos.catalogo(sessao);
  }

  function documentosResumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Documentos.resumoDocumentos(sessao);
  }

  function documentosListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Documentos.listarDocumentos(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho, busca: parametros.busca,
      status_documento: parametros.status_documento,
      categoria_documento: parametros.categoria_documento,
      tipo_arquivo: parametros.tipo_arquivo,
      modulo_relacionado: parametros.modulo_relacionado,
      registro_relacionado_id: parametros.registro_relacionado_id,
      data_de: parametros.data_de, data_ate: parametros.data_ate
    });
  }

  function documentoDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Documentos.detalheDocumento(sessao, parametros.documento_id);
  }

  // ---------- escritas ----------

  function documentoCriar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'criar');
    return OBRAFLOW.Documentos.criarDocumento(sessao, _dados(parametros));
  }

  function documentoEditar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'editar');
    return OBRAFLOW.Documentos.editarDocumento(sessao, parametros.documento_id, _dados(parametros));
  }

  function documentoInativar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'excluir');
    return OBRAFLOW.Documentos.inativarDocumento(sessao, parametros.documento_id, _dados(parametros));
  }

  function documentoLiberarQuarentena(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'aprovar');
    return OBRAFLOW.Documentos.liberarDocumentoQuarentena(sessao);
  }

  return {
    executar: _executar,
    documentosCatalogo: documentosCatalogo,
    documentosResumo: documentosResumo,
    documentosListar: documentosListar,
    documentoDetalhe: documentoDetalhe,
    documentoCriar: documentoCriar,
    documentoEditar: documentoEditar,
    documentoInativar: documentoInativar,
    documentoLiberarQuarentena: documentoLiberarQuarentena
  };
})();

function api_documentosCatalogo(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.catalogo', function () { return OBRAFLOW.ApiF14.documentosCatalogo(parametros || {}); });
}

function api_documentosResumo(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.resumo', function () { return OBRAFLOW.ApiF14.documentosResumo(parametros || {}); });
}

function api_documentosListar(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.listar', function () { return OBRAFLOW.ApiF14.documentosListar(parametros || {}); });
}

function api_documentoDetalhe(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.detalhe', function () { return OBRAFLOW.ApiF14.documentoDetalhe(parametros || {}); });
}

function api_documentoCriar(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.criar', function () { return OBRAFLOW.ApiF14.documentoCriar(parametros || {}); });
}

function api_documentoEditar(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.editar', function () { return OBRAFLOW.ApiF14.documentoEditar(parametros || {}); });
}

function api_documentoInativar(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.inativar', function () { return OBRAFLOW.ApiF14.documentoInativar(parametros || {}); });
}

function api_documentoLiberarQuarentena(parametros) {
  return OBRAFLOW.ApiF14.executar('documentos.liberarQuarentena', function () { return OBRAFLOW.ApiF14.documentoLiberarQuarentena(parametros || {}); });
}

