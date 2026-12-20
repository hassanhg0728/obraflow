/**
 * ObraFlow — ApiF15.gs (F15)
 *
 * Fronteira API da Auditoria — consulta (MOD-17), no envelope da
 * F01. Todas as rotas são de LEITURA e exigem token válido com
 * "visualizar" no módulo Auditoria (matriz TAR-05/PEN-02: só o
 * Proprietário; Vendedor/Operacional são negados). Não existe rota
 * de escrita: a auditoria é append-only e a F15 não cria, edita
 * nem apaga eventos.
 *
 * Acessores preguiçosos de MODULO: NUNCA ler
 * OBRAFLOW.ConsultaAuditoria.* em tempo de carga (lição da ordem
 * alfabética de carga do editor).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF15 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.ConsultaAuditoria.MODULO; } return _MODULO; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F15' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F15' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  // ---------- consultas (somente leitura) ----------

  function auditoriaCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.ConsultaAuditoria.catalogo(sessao);
  }

  function auditoriaResumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.ConsultaAuditoria.resumoAuditoria(sessao);
  }

  function auditoriaListar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.ConsultaAuditoria.listarEventos(sessao, {
      pagina: parametros.pagina, tamanho: parametros.tamanho, busca: parametros.busca,
      data_de: parametros.data_de, data_ate: parametros.data_ate,
      modulo: parametros.modulo, entidade: parametros.entidade,
      registro_id: parametros.registro_id, usuario_id: parametros.usuario_id,
      operacao: parametros.operacao, resultado: parametros.resultado,
      origem: parametros.origem
    });
  }

  function auditoriaDetalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.ConsultaAuditoria.detalheEvento(sessao, parametros.auditoria_id);
  }

  return {
    executar: _executar,
    auditoriaCatalogo: auditoriaCatalogo,
    auditoriaResumo: auditoriaResumo,
    auditoriaListar: auditoriaListar,
    auditoriaDetalhe: auditoriaDetalhe
  };
})();

function api_auditoriaCatalogo(parametros) {
  return OBRAFLOW.ApiF15.executar('auditoria.catalogo', function () { return OBRAFLOW.ApiF15.auditoriaCatalogo(parametros || {}); });
}

function api_auditoriaResumo(parametros) {
  return OBRAFLOW.ApiF15.executar('auditoria.resumo', function () { return OBRAFLOW.ApiF15.auditoriaResumo(parametros || {}); });
}

function api_auditoriaListar(parametros) {
  return OBRAFLOW.ApiF15.executar('auditoria.listar', function () { return OBRAFLOW.ApiF15.auditoriaListar(parametros || {}); });
}

function api_auditoriaDetalhe(parametros) {
  return OBRAFLOW.ApiF15.executar('auditoria.detalhe', function () { return OBRAFLOW.ApiF15.auditoriaDetalhe(parametros || {}); });
}


