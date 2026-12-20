/**
 * ObraFlow — ApiF21.gs (Fase 8 v2.1)
 *
 * Fronteira da API do Dashboard por período: api_dashboardPeriodo
 * devolve os mesmos blocos do api_dashboard, com os blocos de fluxo
 * (vendas, compras, caixa, despesas, pedidos, entregas) recortados
 * pela faixa de datas e os blocos de estado (estoque, contas em
 * aberto, cadastros) como foto de hoje. Sessão obrigatória; os blocos
 * são filtrados pela matriz dentro de Dashboard.periodo.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF21 = (function () {
  var META = { fase: 'FASE8_V21', modulo: 'Dashboard' };

  function _executar(operacao, acao) {
    try {
      OBRAFLOW.Permissoes.registrarExtensaoF03();
      return OBRAFLOW.Api.sucesso(acao(), { operacao: operacao, fase: META.fase });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: operacao, fase: META.fase });
    }
  }

  function dashboardPeriodo(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.validarSessao(parametros.token);
    return OBRAFLOW.Dashboard.periodo(sessao, {
      data_inicio: parametros.data_inicio,
      data_fim: parametros.data_fim,
      sem_cache: parametros.sem_cache === true
    });
  }

  return { executar: _executar, dashboardPeriodo: dashboardPeriodo };
})();

function api_dashboardPeriodo(parametros) {
  return OBRAFLOW.ApiF21.executar('dashboard.periodo', function () {
    return OBRAFLOW.ApiF21.dashboardPeriodo(parametros || {});
  });
}
