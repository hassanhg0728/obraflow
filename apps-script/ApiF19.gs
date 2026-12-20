/**
 * ObraFlow — ApiF19.gs (Fase 6 v2.1)
 *
 * Fronteira API do Centro de Alertas Inteligentes, no envelope da
 * F01. Leitura e marcação de estado exigem apenas sessão válida —
 * a Central é transversal aos módulos, como o Dashboard (precedente:
 * ApiF05 usa Auth.validarSessao). Salvar os parâmetros é exclusivo
 * do Proprietário (regra aplicada no serviço Alertas.configurar).
 *
 * Acessores preguiçosos de MODULO: NUNCA ler OBRAFLOW.Alertas.* em
 * tempo de carga (lição da ordem alfabética de carga do editor).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF19 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Alertas.MODULO; } return _MODULO; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'FASE6_V21' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'FASE6_V21' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  function _dados(parametros) {
    return (parametros && parametros.dados) || {};
  }

  function alertasListar(parametros) {
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Alertas.listar(sessao);
  }

  function alertasAvaliar(parametros) {
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Alertas.avaliarAgora(sessao);
  }

  function alertasMarcar(parametros) {
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Alertas.marcar(sessao, parametros.alerta_id, parametros.estado);
  }

  function alertasConfigurar(parametros) {
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Alertas.configurar(sessao, _dados(parametros));
  }

  return {
    MODULO: _modulo,
    executar: _executar,
    alertasListar: alertasListar,
    alertasAvaliar: alertasAvaliar,
    alertasMarcar: alertasMarcar,
    alertasConfigurar: alertasConfigurar
  };
})();

// ---------- endpoints globais (api_*) ----------

function api_alertasListar(parametros) {
  return OBRAFLOW.ApiF19.executar('alertas.listar', function () {
    return OBRAFLOW.ApiF19.alertasListar(parametros || {});
  });
}

function api_alertasAvaliar(parametros) {
  return OBRAFLOW.ApiF19.executar('alertas.avaliar', function () {
    return OBRAFLOW.ApiF19.alertasAvaliar(parametros || {});
  });
}

function api_alertasMarcar(parametros) {
  return OBRAFLOW.ApiF19.executar('alertas.marcar', function () {
    return OBRAFLOW.ApiF19.alertasMarcar(parametros || {});
  });
}

function api_alertasConfigurar(parametros) {
  return OBRAFLOW.ApiF19.executar('alertas.configurar', function () {
    return OBRAFLOW.ApiF19.alertasConfigurar(parametros || {});
  });
}
