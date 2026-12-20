/**
 * ObraFlow — ApiF05.gs (F05)
 *
 * Fronteira API do dashboard, no envelope da F01. Exige token válido;
 * os blocos são filtrados pela matriz F03 dentro de Dashboard.resumo.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF05 = (function () {
  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F05' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F05' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  function dashboard(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Dashboard.resumo(sessao, {
      data_referencia: parametros.data_referencia,
      sem_cache: parametros.sem_cache === true
    });
  }

  return {
    executar: _executar,
    dashboard: dashboard
  };
})();

function api_dashboard(parametros) {
  return OBRAFLOW.ApiF05.executar('dashboard.resumo', function () { return OBRAFLOW.ApiF05.dashboard(parametros || {}); });
}

