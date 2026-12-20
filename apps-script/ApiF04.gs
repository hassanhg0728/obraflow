/**
 * ObraFlow — ApiF04.gs (F04)
 *
 * Fronteira API de layout e navegação, no envelope da F01. Todas as
 * rotas exigem token válido; listagem e detalhe exigem ainda
 * "visualizar" no módulo (conferido em Navegacao via Permissoes).
 * O frontend apenas apresenta o que o backend devolve.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF04 = (function () {
  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F04' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F04' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  /** Dados iniciais da SPA: sessão, menu do perfil e catálogo. */
  function bootstrap(parametros) {
    var token = _token(parametros);
    var sessao = OBRAFLOW.Auth.validarSessao(token);
    return {
      sessao: OBRAFLOW.Auth.sessaoAtual(token),
      menu: OBRAFLOW.Navegacao.menuDoPerfil(sessao.perfil_acesso),
      sistema: {
        nome: OBRAFLOW.Config.NOME_SISTEMA,
        versao: OBRAFLOW.Config.VERSAO,
        ambiente: OBRAFLOW.Config.ambiente()
      },
      paginacao: {
        tamanho_padrao: OBRAFLOW.Navegacao.TAMANHO_PADRAO,
        tamanho_min: OBRAFLOW.Navegacao.TAMANHO_MIN,
        tamanho_max: OBRAFLOW.Navegacao.TAMANHO_MAX
      }
    };
  }

  function menu(parametros) {
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return { menu: OBRAFLOW.Navegacao.menuDoPerfil(sessao.perfil_acesso) };
  }

  function listagem(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Navegacao.listar(sessao, OBRAFLOW.Util.textoObrigatorio(parametros.modulo_id, 'modulo_id'), {
      pagina: parametros.pagina,
      tamanho: parametros.tamanho,
      busca: parametros.busca,
      filtros: parametros.filtros || {},
      ordenar_por: parametros.ordenar_por,
      ordem: parametros.ordem
    });
  }

  function detalhe(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Navegacao.detalhe(
      sessao,
      OBRAFLOW.Util.textoObrigatorio(parametros.modulo_id, 'modulo_id'),
      parametros.registro_id
    );
  }

  return {
    executar: _executar,
    bootstrap: bootstrap,
    menu: menu,
    listagem: listagem,
    detalhe: detalhe
  };
})();

function api_layoutBootstrap(parametros) {
  return OBRAFLOW.ApiF04.executar('layout.bootstrap', function () { return OBRAFLOW.ApiF04.bootstrap(parametros || {}); });
}

function api_navegacaoMenu(parametros) {
  return OBRAFLOW.ApiF04.executar('navegacao.menu', function () { return OBRAFLOW.ApiF04.menu(parametros || {}); });
}

function api_listagem(parametros) {
  return OBRAFLOW.ApiF04.executar('navegacao.listagem', function () { return OBRAFLOW.ApiF04.listagem(parametros || {}); });
}

function api_registroDetalhe(parametros) {
  return OBRAFLOW.ApiF04.executar('navegacao.detalhe', function () { return OBRAFLOW.ApiF04.detalhe(parametros || {}); });
}

