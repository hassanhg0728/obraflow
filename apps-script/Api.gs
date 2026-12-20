/**
 * ObraFlow — Api.gs
 *
 * Responsabilidade: fronteira única entre frontend e backend.
 *
 * Envelope obrigatório:
 * - sucesso: { ok: true, dados: {}, meta: {} }
 * - erro:    { ok: false, erro: { codigo, mensagem, detalhes } }
 *
 * A autenticação completa e as permissões entram na F03. Na F01, esta API expõe
 * apenas status técnico, ping e execução de testes para desenvolvimento.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Api = (function () {
  function sucesso(dados, meta) {
    var metaFinal = {
      versao: OBRAFLOW.Config.VERSAO,
      ambiente: OBRAFLOW.Config.ambiente(),
      timestamp: new Date().toISOString()
    };
    if (meta) {
      Object.keys(meta).forEach(function (chave) { metaFinal[chave] = meta[chave]; });
    }
    return {
      ok: true,
      dados: OBRAFLOW.Util.serializar(dados === undefined ? {} : dados),
      meta: OBRAFLOW.Util.serializar(metaFinal)
    };
  }

  function erro(codigo, mensagem, detalhes) {
    return {
      ok: false,
      erro: {
        codigo: codigo || 'ERRO_INTERNO',
        mensagem: mensagem || 'Ocorreu um erro ao processar a solicitação.',
        detalhes: OBRAFLOW.Util.serializar(detalhes || {})
      }
    };
  }

  function erroDeExcecao(e, contexto) {
    var codigo = e && e.codigo ? e.codigo : 'ERRO_INTERNO';
    var mensagem = e && e.codigo ? e.message : 'Ocorreu um erro interno ao processar a solicitação.';
    var detalhes = e && e.detalhes ? OBRAFLOW.Util.clonarProfundo(e.detalhes) : {};
    if (contexto) {
      Object.keys(contexto).forEach(function (chave) { detalhes[chave] = contexto[chave]; });
    }
    if (!e.codigo && OBRAFLOW.Config.ambiente() !== 'producao') {
      detalhes.mensagem_original = e && e.message ? e.message : String(e);
    }
    return erro(codigo, mensagem, detalhes);
  }

  function _validarParametros(parametros) {
    if (parametros === undefined || parametros === null) return {};
    if (!OBRAFLOW.Util.ehObjeto(parametros)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Os parâmetros da API devem ser um objeto.', { campo: 'parametros' });
    }
    return parametros;
  }

  function status() {
    var estrutura = OBRAFLOW.Schema.validarEstrutura();
    var configuracao = OBRAFLOW.Config.resumoPublico();
    return {
      sistema: configuracao.sistema,
      empresa_demonstrativa: OBRAFLOW.Config.EMPRESA_DEMONSTRATIVA,
      versao: configuracao.versao,
      ambiente: configuracao.ambiente,
      fase: 'F01',
      banco: {
        nome: configuracao.nome_banco,
        configurado: configuracao.banco_configurado,
        estrutura_valida: estrutura.valido,
        tabelas: estrutura.tabelas,
        erros: estrutura.erros
      },
      servidor: {
        timestamp: new Date().toISOString(),
        timezone: OBRAFLOW.Config.TIMEZONE
      }
    };
  }

  function ping(parametros) {
    parametros = _validarParametros(parametros);
    var validacao = OBRAFLOW.Validacao.validarParametros(parametros, {
      mensagem: { tipo: 'texto', obrigatorio: false, maxLength: 200 }
    });
    OBRAFLOW.Validacao.lancarSeInvalido(validacao, 'Parâmetros inválidos para api_ping.');
    return {
      mensagem: 'pong',
      eco: parametros.mensagem || null,
      timestamp: new Date().toISOString()
    };
  }


  var ROTAS = {
    'sistema.status': function () { return status(); },
    'sistema.ping': function (parametros) { return ping(parametros); },
  };

  function executarRota(nomeRota, parametros) {
    try {
      var params = _validarParametros(parametros);
      if (!ROTAS[nomeRota]) {
        throw OBRAFLOW.Util.criarErro('ROTA_NAO_ENCONTRADA', 'Rota da API não encontrada: ' + nomeRota, { rota: nomeRota });
      }
      return sucesso(ROTAS[nomeRota](params), { operacao: nomeRota });
    } catch (e) {
      return erroDeExcecao(e, { operacao: nomeRota });
    }
  }

  function listarRotas() {
    return Object.keys(ROTAS).sort();
  }

  return {
    sucesso: sucesso,
    erro: erro,
    erroDeExcecao: erroDeExcecao,
    status: status,
    ping: ping,
    executarRota: executarRota,
    listarRotas: listarRotas
  };
})();

function api_status() {
  return OBRAFLOW.Api.executarRota('sistema.status', {});
}

function api_ping(parametros) {
  return OBRAFLOW.Api.executarRota('sistema.ping', parametros || {});
}

