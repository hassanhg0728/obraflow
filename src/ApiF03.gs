/**
 * ObraFlow — ApiF03.gs (F03)
 *
 * Fronteira API de autenticação e permissões, no envelope da F01.
 * Toda rota de domínio valida sessão + permissão no backend
 * (Auth.exigirPermissao); o frontend apenas apresenta o resultado.
 *
 * Rotas públicas (sem token): apenas a entrada (identidade Google ou
 * demo) e a lista de usuários demo quando o modo demonstrativo está
 * habilitado. Todas as demais exigem token válido.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF03 = (function () {
  function _executar(nomeOperacao, funcao) {
    try {
      return OBRAFLOW.Api.sucesso(funcao(), { operacao: nomeOperacao, fase: 'F03' });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: nomeOperacao, fase: 'F03' });
    }
  }

  function _token(parametros) {
    return parametros && parametros.token ? String(parametros.token) : '';
  }

  function entrar() {
    return OBRAFLOW.Auth.entrar();
  }

  function entrarDemo(parametros) {
    parametros = parametros || {};
    return OBRAFLOW.Auth.entrarDemo(parametros.usuario_id);
  }

  function usuariosDemo() {
    return { demo_permitido: OBRAFLOW.Auth.demoPermitido(), usuarios: OBRAFLOW.Auth.usuariosParaDemo() };
  }

  function sessaoAtual(parametros) {
    return OBRAFLOW.Auth.sessaoAtual(_token(parametros));
  }

  function sair(parametros) {
    return OBRAFLOW.Auth.sair(_token(parametros));
  }

  function permissoesMatriz(parametros) {
    OBRAFLOW.Auth.exigirPermissao(_token(parametros), OBRAFLOW.Permissoes.MODULO_USUARIOS, 'visualizar');
    return OBRAFLOW.Permissoes.matriz();
  }

  function permissoesAtualizar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), OBRAFLOW.Permissoes.MODULO_USUARIOS, 'editar');
    return OBRAFLOW.Permissoes.atualizarPermissao(
      OBRAFLOW.Util.textoObrigatorio(parametros.permissao_id, 'permissao_id'),
      parametros.alteracoes || {},
      sessao.usuario_id
    );
  }

  function usuariosListar(parametros) {
    return { usuarios: OBRAFLOW.Auth.listarUsuarios(_token(parametros)) };
  }

  function usuariosAlterarStatus(parametros) {
    parametros = parametros || {};
    return OBRAFLOW.Auth.alterarStatusUsuario(_token(parametros), parametros.usuario_id, parametros.status_usuario);
  }

  function alcadaConsultar(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    return OBRAFLOW.Permissoes.verificarAlcada(sessao, parametros.tipo, parametros.contexto || {});
  }

  function alcadaDefinirDesconto(parametros) {
    parametros = parametros || {};
    var sessao = OBRAFLOW.Auth.exigirPermissao(_token(parametros), 'Configurações', 'editar');
    return OBRAFLOW.Permissoes.definirLimiteDescontoAlcada(parametros.percentual, sessao.usuario_id);
  }

  function menuDoUsuario(parametros) {
    var sessao = OBRAFLOW.Auth.validarSessao(_token(parametros));
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var modulos = OBRAFLOW.Db.lerTabela('Modulos')
      .filter(function (m) { return m.status_modulo === 'Ativo'; })
      .sort(function (a, b) { return (a.ordem_menu || 0) - (b.ordem_menu || 0); })
      .filter(function (m) { return OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, m.nome_modulo, 'visualizar'); })
      .map(function (m) { return { modulo_id: m.modulo_id, nome_modulo: m.nome_modulo, ordem_menu: m.ordem_menu }; });
    return { sessao: OBRAFLOW.Auth.sessaoAtual(_token(parametros)), modulos: modulos };
  }

  return {
    executar: _executar,
    entrar: entrar,
    entrarDemo: entrarDemo,
    usuariosDemo: usuariosDemo,
    sessaoAtual: sessaoAtual,
    sair: sair,
    permissoesMatriz: permissoesMatriz,
    permissoesAtualizar: permissoesAtualizar,
    usuariosListar: usuariosListar,
    usuariosAlterarStatus: usuariosAlterarStatus,
    alcadaConsultar: alcadaConsultar,
    alcadaDefinirDesconto: alcadaDefinirDesconto,
    menuDoUsuario: menuDoUsuario
  };
})();

function api_authEntrar() {
  return OBRAFLOW.ApiF03.executar('auth.entrar', function () { return OBRAFLOW.ApiF03.entrar(); });
}

function api_authEntrarDemo(parametros) {
  return OBRAFLOW.ApiF03.executar('auth.entrarDemo', function () { return OBRAFLOW.ApiF03.entrarDemo(parametros || {}); });
}

function api_authUsuariosDemo() {
  return OBRAFLOW.ApiF03.executar('auth.usuariosDemo', function () { return OBRAFLOW.ApiF03.usuariosDemo(); });
}

function api_authSessaoAtual(parametros) {
  return OBRAFLOW.ApiF03.executar('auth.sessaoAtual', function () { return OBRAFLOW.ApiF03.sessaoAtual(parametros || {}); });
}

function api_authSair(parametros) {
  return OBRAFLOW.ApiF03.executar('auth.sair', function () { return OBRAFLOW.ApiF03.sair(parametros || {}); });
}

function api_permissoesMatriz(parametros) {
  return OBRAFLOW.ApiF03.executar('permissoes.matriz', function () { return OBRAFLOW.ApiF03.permissoesMatriz(parametros || {}); });
}

function api_permissoesAtualizar(parametros) {
  return OBRAFLOW.ApiF03.executar('permissoes.atualizar', function () { return OBRAFLOW.ApiF03.permissoesAtualizar(parametros || {}); });
}

function api_usuariosListar(parametros) {
  return OBRAFLOW.ApiF03.executar('usuarios.listar', function () { return OBRAFLOW.ApiF03.usuariosListar(parametros || {}); });
}

function api_usuariosAlterarStatus(parametros) {
  return OBRAFLOW.ApiF03.executar('usuarios.alterarStatus', function () { return OBRAFLOW.ApiF03.usuariosAlterarStatus(parametros || {}); });
}

function api_alcadaConsultar(parametros) {
  return OBRAFLOW.ApiF03.executar('alcada.consultar', function () { return OBRAFLOW.ApiF03.alcadaConsultar(parametros || {}); });
}

function api_alcadaDefinirDesconto(parametros) {
  return OBRAFLOW.ApiF03.executar('alcada.definirDesconto', function () { return OBRAFLOW.ApiF03.alcadaDefinirDesconto(parametros || {}); });
}

function api_menuDoUsuario(parametros) {
  return OBRAFLOW.ApiF03.executar('menu.doUsuario', function () { return OBRAFLOW.ApiF03.menuDoUsuario(parametros || {}); });
}

