/**
 * ObraFlow — ApiF16.gs (F16)
 *
 * Fronteira API dos Relatórios e indicadores (MOD-16), no envelope
 * da F01. Todas as rotas são de LEITURA e exigem token válido com
 * "visualizar" no módulo Relatórios (matriz TAR-05/PEN-02:
 * Proprietário tudo, Vendedor só visualizar, Operacional nada).
 * Não existe rota de escrita: relatório não cria, edita nem apaga
 * registros. O detalhe de margem exige ainda o perfil Proprietário
 * (custo, PEN-01), aplicado no serviço.
 *
 * Acessores preguiçosos de MODULO: NUNCA ler
 * OBRAFLOW.Relatorios.* em tempo de carga (lição da ordem
 * alfabética de carga do editor).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF16 = (function () {
  var _MODULO = null;
  function _modulo() { if (_MODULO === null) { _MODULO = OBRAFLOW.Relatorios.MODULO; } return _MODULO; }

  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F16' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F16' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  function _opcoes(parametros) {
    parametros = parametros || {};
    return {
      data_inicio: parametros.data_inicio,
      data_fim: parametros.data_fim,
      data_referencia: parametros.data_referencia
    };
  }

  // ---------- consultas (somente leitura) ----------

  function relatoriosCatalogo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Relatorios.catalogo(sessao);
  }

  function relatoriosResumo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Relatorios.resumoRelatorios(sessao, _opcoes(parametros));
  }

  function relatoriosVendasPeriodo(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Relatorios.vendasPorPeriodo(sessao, _opcoes(parametros));
  }

  function relatoriosMargem(parametros) {
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), _modulo(), 'visualizar');
    return OBRAFLOW.Relatorios.margemDetalhe(sessao, _opcoes(parametros));
  }

  return {
    executar: _executar,
    relatoriosCatalogo: relatoriosCatalogo,
    relatoriosResumo: relatoriosResumo,
    relatoriosVendasPeriodo: relatoriosVendasPeriodo,
    relatoriosMargem: relatoriosMargem
  };
})();

function api_relatoriosCatalogo(parametros) {
  return OBRAFLOW.ApiF16.executar('relatorios.catalogo', function () { return OBRAFLOW.ApiF16.relatoriosCatalogo(parametros || {}); });
}

function api_relatoriosResumo(parametros) {
  return OBRAFLOW.ApiF16.executar('relatorios.resumo', function () { return OBRAFLOW.ApiF16.relatoriosResumo(parametros || {}); });
}

function api_relatoriosVendasPeriodo(parametros) {
  return OBRAFLOW.ApiF16.executar('relatorios.vendasPeriodo', function () { return OBRAFLOW.ApiF16.relatoriosVendasPeriodo(parametros || {}); });
}

function api_relatoriosMargem(parametros) {
  return OBRAFLOW.ApiF16.executar('relatorios.margem', function () { return OBRAFLOW.ApiF16.relatoriosMargem(parametros || {}); });
}

