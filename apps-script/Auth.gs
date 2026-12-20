/**
 * ObraFlow — Auth.gs (F03)
 *
 * Responsabilidade: identidade, sessões e ciclo de vida do acesso.
 *
 * Decisão ARQ-01 §8.2 (adotada): execução como proprietário + identidade
 * Google. A identidade vem de Session.getActiveUser() e é conferida contra
 * a tabela Usuarios (email_login + status Ativo). NENHUMA senha é
 * armazenada pelo ObraFlow (Apps Script não oferece KDF forte; SHA-256
 * simples foi rejeitado na ARQ-01).
 *
 * Limitação explícita (ARQ-01): fora de um Google Workspace, a
 * identificação do usuário em web apps não é confiável. Por isso existe o
 * modo demonstrativo: seleção de usuário SEM valor de segurança, apenas
 * para demonstrar permissões, habilitado somente fora de produção e com a
 * Script Property OBRAFLOW_PERMITIR_DEMO=SIM. Sessões demo são marcadas
 * com demo=true em todas as respostas e na auditoria.
 *
 * Sessões: token opaco em CacheService com TTL deslizante de 30 min.
 * Bloquear/inativar um usuário invalida suas sessões imediatamente
 * (índice de tokens por usuário + reconferência do status a cada
 * validação). Negações são auditadas (TAR-05 PEN-04/05). O último acesso
 * real é derivado dos eventos LOGIN da auditoria; o campo migrado
 * ultimo_acesso_simulado é histórico da base sintética e não é alterado.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Auth = (function () {
  var TTL_SESSAO_SEGUNDOS = 30 * 60;
  var PREFIXO_SESSAO = 'obraflow_sessao_';
  var PREFIXO_INDICE = 'obraflow_sessoes_usuario_';
  var PROPRIEDADE_DEMO = 'OBRAFLOW_PERMITIR_DEMO';
  var STATUS_VALIDOS = ['Ativo', 'Bloqueado', 'Inativo'];

  function _cache() {
    return CacheService.getScriptCache();
  }

  function _auditarSeguro(evento) {
    try {
      OBRAFLOW.Auditoria.registrar(evento);
      return true;
    } catch (e) {
      // A auditoria nunca mascara o resultado da operação auditada.
      return false;
    }
  }

  function _emailGoogle() {
    try {
      var email = Session.getActiveUser().getEmail();
      return email ? String(email).trim().toLowerCase() : '';
    } catch (e) {
      return '';
    }
  }

  function _buscarPorEmail(email) {
    var alvo = String(email || '').trim().toLowerCase();
    if (!alvo) return null;
    var usuarios = OBRAFLOW.Db.lerTabela('Usuarios');
    for (var i = 0; i < usuarios.length; i++) {
      if (String(usuarios[i].email_login || '').trim().toLowerCase() === alvo) return usuarios[i];
    }
    return null;
  }

  function _indiceTokens(usuarioId) {
    var bruto = _cache().get(PREFIXO_INDICE + usuarioId);
    if (!bruto) return [];
    try {
      var lista = JSON.parse(bruto);
      return Array.isArray(lista) ? lista : [];
    } catch (e) {
      return [];
    }
  }

  function _gravarIndice(usuarioId, tokens) {
    if (!tokens.length) {
      _cache().remove(PREFIXO_INDICE + usuarioId);
      return;
    }
    _cache().put(PREFIXO_INDICE + usuarioId, JSON.stringify(tokens), TTL_SESSAO_SEGUNDOS);
  }

  function _criarSessao(usuario, demo) {
    var token = Utilities.getUuid() + Utilities.getUuid();
    var sessao = {
      token: token,
      usuario_id: usuario.usuario_id,
      perfil_acesso: usuario.perfil_acesso,
      email_login: usuario.email_login,
      nome_exibicao: usuario.nome_exibicao,
      demo: demo === true,
      criado_em: new Date().toISOString(),
      ultimo_uso: new Date().toISOString()
    };
    _cache().put(PREFIXO_SESSAO + token, JSON.stringify(sessao), TTL_SESSAO_SEGUNDOS);
    var tokens = _indiceTokens(usuario.usuario_id);
    tokens.push(token);
    _gravarIndice(usuario.usuario_id, tokens);
    return sessao;
  }

  function _sessaoPublica(sessao) {
    return {
      usuario_id: sessao.usuario_id,
      perfil_acesso: sessao.perfil_acesso,
      email_login: sessao.email_login,
      nome_exibicao: sessao.nome_exibicao,
      demo: sessao.demo === true,
      criado_em: sessao.criado_em,
      ultimo_uso: sessao.ultimo_uso
    };
  }

  function _exigirUsuarioAtivo(usuario, emailTentativa) {
    if (!usuario) {
      _auditarSeguro({
        usuario_id: '', modulo: OBRAFLOW.Permissoes.MODULO_USUARIOS, operacao: 'LOGIN',
        entidade: 'Usuarios', registro_id: '', resultado: 'NEGADA',
        motivo: 'Identidade Google sem usuário correspondente: ' + (emailTentativa || '(sem e-mail)')
      });
      throw OBRAFLOW.Util.criarErro('NAO_AUTENTICADO', 'Usuário não autorizado a acessar o ObraFlow.', {});
    }
    if (usuario.status_usuario !== 'Ativo') {
      _auditarSeguro({
        usuario_id: usuario.usuario_id, modulo: OBRAFLOW.Permissoes.MODULO_USUARIOS, operacao: 'LOGIN',
        entidade: 'Usuarios', registro_id: usuario.usuario_id, resultado: 'NEGADA',
        motivo: 'Login negado: status do usuário é "' + usuario.status_usuario + '".'
      });
      throw OBRAFLOW.Util.criarErro('USUARIO_INATIVO', 'O acesso deste usuário está ' + String(usuario.status_usuario).toLowerCase() + '. Procure o proprietário do sistema.', { status_usuario: usuario.status_usuario });
    }
    return usuario;
  }

  /**
   * Entrada com identidade Google (caminho de produção). Retorna
   * { token, sessao }. O token deve acompanhar as chamadas seguintes.
   */
  function entrar() {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var email = _emailGoogle();
    var usuario = _exigirUsuarioAtivo(_buscarPorEmail(email), email);
    var sessao = _criarSessao(usuario, false);
    _auditarSeguro({
      usuario_id: usuario.usuario_id, modulo: OBRAFLOW.Permissoes.MODULO_USUARIOS, operacao: 'LOGIN',
      entidade: 'Usuarios', registro_id: usuario.usuario_id, resultado: 'SUCESSO',
      motivo: 'Login com identidade Google.'
    });
    return { token: sessao.token, sessao: _sessaoPublica(sessao) };
  }

  function demoPermitido() {
    if (OBRAFLOW.Config.ambiente() === 'producao') return false;
    return OBRAFLOW.Config.obterPropriedade(PROPRIEDADE_DEMO, false, '') === 'SIM';
  }

  /**
   * Entrada demonstrativa (sem valor de segurança): apenas fora de
   * produção e com OBRAFLOW_PERMITIR_DEMO=SIM. Serve para demonstrar
   * permissões com os usuários fictícios da base Casa Forte.
   */
  function entrarDemo(usuarioId) {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    if (!demoPermitido()) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O modo demonstrativo está desabilitado neste ambiente.', { ambiente: OBRAFLOW.Config.ambiente() });
    }
    var usuario = OBRAFLOW.Db.obterPorId('Usuarios', OBRAFLOW.Util.textoObrigatorio(usuarioId, 'usuario_id'));
    _exigirUsuarioAtivo(usuario, usuario ? usuario.email_login : '');
    var sessao = _criarSessao(usuario, true);
    _auditarSeguro({
      usuario_id: usuario.usuario_id, modulo: OBRAFLOW.Permissoes.MODULO_USUARIOS, operacao: 'LOGIN_DEMO',
      entidade: 'Usuarios', registro_id: usuario.usuario_id, resultado: 'SUCESSO',
      motivo: 'Login demonstrativo (sem valor de segurança; ambiente ' + OBRAFLOW.Config.ambiente() + ').'
    });
    return { token: sessao.token, sessao: _sessaoPublica(sessao) };
  }

  function usuariosParaDemo() {
    if (!demoPermitido()) return [];
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    return OBRAFLOW.Db.lerTabela('Usuarios')
      .filter(function (u) { return u.status_usuario === 'Ativo'; })
      .map(function (u) {
        return { usuario_id: u.usuario_id, nome_exibicao: u.nome_exibicao, perfil_acesso: u.perfil_acesso };
      });
  }

  /**
   * Valida o token, reconfere o usuário ativo no banco e renova o TTL
   * (deslizante). Qualquer falha lança erro codificado; negações de
   * permissão são auditadas pela camada de API.
   */
  function validarSessao(token) {
    var texto = String(token || '').trim();
    if (!texto) {
      throw OBRAFLOW.Util.criarErro('SESSAO_EXPIRADA', 'Sessão ausente. Entre novamente.', {});
    }
    var bruto = _cache().get(PREFIXO_SESSAO + texto);
    if (!bruto) {
      throw OBRAFLOW.Util.criarErro('SESSAO_EXPIRADA', 'Sessão expirada ou inválida. Entre novamente.', {});
    }
    var sessao = JSON.parse(bruto);
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var usuario = OBRAFLOW.Db.obterPorId('Usuarios', sessao.usuario_id);
    if (!usuario || usuario.status_usuario !== 'Ativo') {
      invalidarSessoesDoUsuario(sessao.usuario_id);
      throw OBRAFLOW.Util.criarErro('USUARIO_INATIVO', 'O acesso deste usuário não está ativo.', { status_usuario: usuario ? usuario.status_usuario : 'inexistente' });
    }
    sessao.perfil_acesso = usuario.perfil_acesso;
    sessao.ultimo_uso = new Date().toISOString();
    _cache().put(PREFIXO_SESSAO + texto, JSON.stringify(sessao), TTL_SESSAO_SEGUNDOS);
    return sessao;
  }

  function sessaoAtual(token) {
    return _sessaoPublica(validarSessao(token));
  }

  function sair(token) {
    var texto = String(token || '').trim();
    if (!texto) return { encerrada: false };
    var bruto = _cache().get(PREFIXO_SESSAO + texto);
    _cache().remove(PREFIXO_SESSAO + texto);
    if (bruto) {
      var sessao = JSON.parse(bruto);
      var tokens = _indiceTokens(sessao.usuario_id).filter(function (t) { return t !== texto; });
      _gravarIndice(sessao.usuario_id, tokens);
      _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: OBRAFLOW.Permissoes.MODULO_USUARIOS, operacao: 'LOGOUT',
        entidade: 'Usuarios', registro_id: sessao.usuario_id, resultado: 'SUCESSO', motivo: 'Sessão encerrada pelo usuário.'
      });
    }
    return { encerrada: true };
  }

  function invalidarSessoesDoUsuario(usuarioId) {
    var tokens = _indiceTokens(usuarioId);
    tokens.forEach(function (t) { _cache().remove(PREFIXO_SESSAO + t); });
    _cache().remove(PREFIXO_INDICE + usuarioId);
    return { usuario_id: usuarioId, sessoes_invalidadas: tokens.length };
  }

  /**
   * Valida sessão + permissão em uma chamada (ponto único para as APIs de
   * domínio F04+). Negações são auditadas com o usuário e o módulo.
   */
  function exigirPermissao(token, modulo, acao) {
    var sessao = validarSessao(token);
    try {
      OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, modulo, acao, { usuario_id: sessao.usuario_id });
    } catch (e) {
      _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: modulo, operacao: 'PERMISSAO_NEGADA',
        entidade: 'Permissoes', registro_id: '', resultado: 'NEGADA',
        motivo: 'Ação "' + acao + '" negada ao perfil "' + sessao.perfil_acesso + '" no módulo "' + modulo + '".'
      });
      throw e;
    }
    return sessao;
  }

  function ultimoAcesso(usuarioId) {
    var eventos = OBRAFLOW.Auditoria.consultar(
      { usuario_id: usuarioId, resultado: 'SUCESSO' }, { pagina: 1, tamanho: 200 }).itens;
    for (var i = 0; i < eventos.length; i++) {
      if (eventos[i].operacao === 'LOGIN' || eventos[i].operacao === 'LOGIN_DEMO') {
        return eventos[i].data_hora instanceof Date ? eventos[i].data_hora.toISOString() : String(eventos[i].data_hora);
      }
    }
    return null;
  }

  function listarUsuarios(token) {
    exigirPermissao(token, OBRAFLOW.Permissoes.MODULO_USUARIOS, 'visualizar');
    return OBRAFLOW.Db.lerTabela('Usuarios').map(function (u) {
      return {
        usuario_id: u.usuario_id,
        nome_usuario: u.nome_usuario,
        nome_exibicao: u.nome_exibicao,
        email_login: u.email_login,
        perfil_acesso: u.perfil_acesso,
        status_usuario: u.status_usuario,
        ultimo_acesso: ultimoAcesso(u.usuario_id)
      };
    });
  }

  function alterarStatusUsuario(token, usuarioId, novoStatus) {
    var sessao = exigirPermissao(token, OBRAFLOW.Permissoes.MODULO_USUARIOS, 'editar');
    var status = OBRAFLOW.Util.textoObrigatorio(novoStatus, 'status_usuario');
    if (STATUS_VALIDOS.indexOf(status) === -1) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Status de usuário inválido: ' + status, { campo: 'status_usuario', dominio: STATUS_VALIDOS.slice() });
    }
    var alvo = OBRAFLOW.Db.obterPorId('Usuarios', OBRAFLOW.Util.textoObrigatorio(usuarioId, 'usuario_id'));
    if (!alvo) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Usuário não encontrado: ' + usuarioId, { usuario_id: usuarioId });
    }
    if (alvo.usuario_id === sessao.usuario_id && status !== 'Ativo') {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'Você não pode bloquear ou inativar o próprio acesso.', { usuario_id: usuarioId });
    }
    var atualizado = OBRAFLOW.Db.atualizar('Usuarios', alvo.usuario_id, { status_usuario: status });
    var invalidacao = status !== 'Ativo' ? invalidarSessoesDoUsuario(alvo.usuario_id) : { sessoes_invalidadas: 0 };
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: OBRAFLOW.Permissoes.MODULO_USUARIOS, operacao: 'USUARIO_STATUS_ALTERADO',
      entidade: 'Usuarios', registro_id: alvo.usuario_id, resultado: 'SUCESSO',
      valor_antes: alvo.status_usuario, valor_depois: status,
      motivo: 'Status alterado pela API F03; sessões invalidadas: ' + invalidacao.sessoes_invalidadas + '.'
    });
    return {
      usuario_id: atualizado.usuario_id,
      status_usuario: atualizado.status_usuario,
      sessoes_invalidadas: invalidacao.sessoes_invalidadas
    };
  }

  return {
    TTL_SESSAO_SEGUNDOS: TTL_SESSAO_SEGUNDOS,
    STATUS_VALIDOS: STATUS_VALIDOS.slice(),
    entrar: entrar,
    entrarDemo: entrarDemo,
    demoPermitido: demoPermitido,
    usuariosParaDemo: usuariosParaDemo,
    validarSessao: validarSessao,
    sessaoAtual: sessaoAtual,
    sair: sair,
    invalidarSessoesDoUsuario: invalidarSessoesDoUsuario,
    exigirPermissao: exigirPermissao,
    ultimoAcesso: ultimoAcesso,
    listarUsuarios: listarUsuarios,
    alterarStatusUsuario: alterarStatusUsuario
  };
})();
