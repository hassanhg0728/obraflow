/**
 * ObraFlow — Permissoes.gs (F03)
 *
 * Responsabilidade: matriz de permissões TAR-05 aplicada no backend,
 * permissões em nível de campo e alçadas (CB-24).
 *
 * Regras (ARQ-01 §8.1, TAR-05 PEN-01..03):
 * - A matriz vive nas tabelas Perfis/Modulos/Permissoes (dados migrados da
 *   TAR-05). Nenhuma permissão é decidida no frontend.
 * - A F03 completa a matriz (PEN-02) com os módulos Configurações,
 *   Documentos, Relatórios e Auditoria e com as ações derivadas
 *   cancelar/estornar (exigem "aprovar"). A complementação é semeada de
 *   forma idempotente e conservadora: só Proprietário recebe acesso amplo;
 *   o Vendedor recebe apenas leitura operacional mínima. (v2.1 Fase 3:
 *   o perfil Operacional foi extinto — restam Proprietário e Vendedor.)
 * - Excluir e o módulo Usuários e Permissões são exclusivos do
 *   Proprietário (regra rígida, mesmo se a matriz for editada).
 * - Campo: limite_credito e campos de custo são restritos ao Proprietário
 *   (PEN-01). A regra PEN-03 (Compras por quantidade do antigo perfil
 *   Operacional) caiu na consolidação de 2 perfis da v2.1.
 * - Alçadas (CB-24): desconto acima do limite configurado exige aprovação
 *   de quem tem "aprovar" no módulo e criador ≠ aprovador (segregação);
 *   ajuste de estoque e exceção de limite de crédito exigem Proprietário.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Permissoes = (function () {
  var ACOES = ['visualizar', 'criar', 'editar', 'excluir', 'aprovar'];
  var ACOES_DERIVADAS = { cancelar: 'aprovar', estornar: 'aprovar' };
  var PERFIL_PROPRIETARIO = 'Proprietário';
  var MODULO_USUARIOS = 'Usuários e Permissões';
  var CHAVE_DESCONTO_ALCADA = 'alcada_desconto_pct';

  var MODULOS_F03 = [
    { modulo_id: 'MOD-14', nome_modulo: 'Configurações', descricao: 'Módulo completado na F03 (TAR-05 PEN-02).', ordem_menu: 14, status_modulo: 'Ativo' },
    { modulo_id: 'MOD-15', nome_modulo: 'Documentos', descricao: 'Módulo completado na F03 (TAR-05 PEN-02).', ordem_menu: 15, status_modulo: 'Ativo' },
    { modulo_id: 'MOD-16', nome_modulo: 'Relatórios', descricao: 'Módulo completado na F03 (TAR-05 PEN-02).', ordem_menu: 16, status_modulo: 'Ativo' },
    { modulo_id: 'MOD-17', nome_modulo: 'Auditoria', descricao: 'Módulo completado na F03 (TAR-05 PEN-02).', ordem_menu: 17, status_modulo: 'Ativo' }
  ];

  // Complementação conservadora da matriz (PEN-02). O Proprietário pode
  // ajustá-la depois pela API de permissões; a semeadura nunca sobrescreve
  // uma linha já existente.
  var MATRIZ_F03 = {
    'Proprietário': {
      'Configurações': { visualizar: 'Sim', criar: 'Sim', editar: 'Sim', excluir: 'Sim', aprovar: 'Sim' },
      'Documentos': { visualizar: 'Sim', criar: 'Sim', editar: 'Sim', excluir: 'Sim', aprovar: 'Sim' },
      'Relatórios': { visualizar: 'Sim', criar: 'Sim', editar: 'Sim', excluir: 'Sim', aprovar: 'Sim' },
      'Auditoria': { visualizar: 'Sim', criar: 'Sim', editar: 'Sim', excluir: 'Sim', aprovar: 'Sim' }
    },
    'Vendedor': {
      'Configurações': { visualizar: 'Não', criar: 'Não', editar: 'Não', excluir: 'Não', aprovar: 'Não' },
      'Documentos': { visualizar: 'Sim', criar: 'Sim', editar: 'Não', excluir: 'Não', aprovar: 'Não' },
      'Relatórios': { visualizar: 'Sim', criar: 'Não', editar: 'Não', excluir: 'Não', aprovar: 'Não' },
      'Auditoria': { visualizar: 'Não', criar: 'Não', editar: 'Não', excluir: 'Não', aprovar: 'Não' }
    }
  };

  function registrarExtensaoF03() {
    OBRAFLOW.SchemaDominio.registrar();
    return OBRAFLOW.Schema.estenderDominio('Permissoes', 'modulo',
      MODULOS_F03.map(function (m) { return m.nome_modulo; }));
  }

  function _proximoPermissaoId() {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Permissoes').forEach(function (p) {
      var m = /^PERM-(\d+)$/.exec(String(p.permissao_id || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador('Permissoes', maximo, 'PERM');
    return OBRAFLOW.Db.gerarProximoId('Permissoes', 'PERM', 4);
  }

  /**
   * Semeia os módulos e linhas da complementação F03 de forma idempotente.
   * Nunca altera linhas existentes (edições do Proprietário prevalecem).
   */
  function garantirMatrizCompleta() {
    registrarExtensaoF03();
    var modulosInseridos = [];
    MODULOS_F03.forEach(function (modulo) {
      var existente = OBRAFLOW.Db.obterPorId('Modulos', modulo.modulo_id);
      if (!existente) {
        OBRAFLOW.Db.inserir('Modulos', modulo);
        modulosInseridos.push(modulo.nome_modulo);
      } else if (existente.nome_modulo !== modulo.nome_modulo) {
        throw OBRAFLOW.Util.criarErro('CONFLITO_ID', 'O módulo ' + modulo.modulo_id + ' já existe com outro nome: ' + existente.nome_modulo, { modulo_id: modulo.modulo_id });
      }
    });

    var existentes = {};
    OBRAFLOW.Db.lerTabela('Permissoes').forEach(function (p) {
      existentes[p.perfil_acesso + '|' + p.modulo] = true;
    });
    var permissoesInseridas = [];
    Object.keys(MATRIZ_F03).forEach(function (perfil) {
      Object.keys(MATRIZ_F03[perfil]).forEach(function (modulo) {
        if (existentes[perfil + '|' + modulo]) return;
        var linha = MATRIZ_F03[perfil][modulo];
        var registro = {
          permissao_id: _proximoPermissaoId(),
          perfil_acesso: perfil,
          modulo: modulo,
          visualizar: linha.visualizar,
          criar: linha.criar,
          editar: linha.editar,
          excluir: linha.excluir,
          aprovar: linha.aprovar
        };
        OBRAFLOW.Db.inserir('Permissoes', registro);
        permissoesInseridas.push(perfil + ' × ' + modulo);
      });
    });

    return {
      modulos_inseridos: modulosInseridos,
      permissoes_inseridas: permissoesInseridas,
      total_permissoes: OBRAFLOW.Db.contar('Permissoes'),
      total_modulos: OBRAFLOW.Db.contar('Modulos')
    };
  }

  function _acaoEfetiva(acao) {
    var texto = String(acao || '').trim().toLowerCase();
    if (ACOES_DERIVADAS[texto]) return ACOES_DERIVADAS[texto];
    if (ACOES.indexOf(texto) === -1) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Ação de permissão desconhecida: ' + acao, { campo: 'acao', acoes: ACOES.concat(Object.keys(ACOES_DERIVADAS)) });
    }
    return texto;
  }

  function _linhaMatriz(perfil, modulo) {
    var linhas = OBRAFLOW.Db.lerTabela('Permissoes');
    for (var i = 0; i < linhas.length; i++) {
      if (linhas[i].perfil_acesso === perfil && linhas[i].modulo === modulo) return linhas[i];
    }
    return null;
  }

  /**
   * Decide se o perfil pode executar a ação no módulo. Regras rígidas da
   * ARQ-01 prevalecem sobre a matriz: excluir e Usuários e Permissões são
   * exclusivos do Proprietário. Módulo/perfil sem linha na matriz = negado
   * (fail-closed), nunca permitido por omissão.
   */
  function pode(perfil, modulo, acao) {
    var efetiva = _acaoEfetiva(acao);
    if (efetiva === 'excluir' && perfil !== PERFIL_PROPRIETARIO) return false;
    if (modulo === MODULO_USUARIOS && perfil !== PERFIL_PROPRIETARIO) return false;
    var linha = _linhaMatriz(perfil, modulo);
    if (!linha) return false;
    return linha[efetiva] === 'Sim';
  }

  function exigir(perfil, modulo, acao, contexto) {
    if (!pode(perfil, modulo, acao)) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
        'O perfil "' + perfil + '" não tem permissão para "' + acao + '" no módulo "' + modulo + '".',
        { perfil: perfil, modulo: modulo, acao: acao, contexto: contexto || {} });
    }
    return true;
  }

  function matriz() {
    registrarExtensaoF03();
    var perfis = OBRAFLOW.Db.lerTabela('Perfis').map(function (p) { return p.nome_perfil; });
    var modulos = OBRAFLOW.Db.lerTabela('Modulos')
      .slice()
      .sort(function (a, b) { return (a.ordem_menu || 0) - (b.ordem_menu || 0); })
      .map(function (m) { return { modulo_id: m.modulo_id, nome_modulo: m.nome_modulo, ordem_menu: m.ordem_menu, status_modulo: m.status_modulo }; });
    var permissoes = OBRAFLOW.Db.lerTabela('Permissoes').map(function (p) {
      return {
        permissao_id: p.permissao_id, perfil_acesso: p.perfil_acesso, modulo: p.modulo,
        visualizar: p.visualizar, criar: p.criar, editar: p.editar, excluir: p.excluir, aprovar: p.aprovar
      };
    });
    return { perfis: perfis, modulos: modulos, permissoes: permissoes, acoes: ACOES.slice(), acoes_derivadas: OBRAFLOW.Util.clonarProfundo(ACOES_DERIVADAS) };
  }

  function atualizarPermissao(permissaoId, alteracoes, usuarioId) {
    registrarExtensaoF03();
    var atual = OBRAFLOW.Db.obterPorId('Permissoes', permissaoId);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Permissão não encontrada: ' + permissaoId, { permissao_id: permissaoId });
    }
    var limpas = {};
    ACOES.forEach(function (acao) {
      if (alteracoes && alteracoes[acao] !== undefined) {
        var valor = String(alteracoes[acao]);
        if (valor !== 'Sim' && valor !== 'Não') {
          throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A ação "' + acao + '" deve ser "Sim" ou "Não".', { campo: acao, valor: valor });
        }
        limpas[acao] = valor;
      }
    });
    if (Object.keys(limpas).length === 0) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Nenhuma ação informada para atualizar.', { campo: 'alteracoes' });
    }
    // Regras rígidas não podem ser afrouxadas pela edição da matriz.
    if (atual.perfil_acesso !== PERFIL_PROPRIETARIO && limpas.excluir === 'Sim') {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'Excluir é exclusivo do Proprietário (ARQ-01 §8.1) e não pode ser concedido a outro perfil.', { permissao_id: permissaoId });
    }
    if (atual.modulo === MODULO_USUARIOS && atual.perfil_acesso !== PERFIL_PROPRIETARIO &&
        ACOES.some(function (a) { return limpas[a] === 'Sim'; })) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'O módulo Usuários e Permissões é exclusivo do Proprietário (ARQ-01 §8.1).', { permissao_id: permissaoId });
    }
    var atualizado = OBRAFLOW.Db.atualizar('Permissoes', permissaoId, limpas);
    OBRAFLOW.Auditoria.registrarSucesso({
      usuario_id: usuarioId || '',
      modulo: MODULO_USUARIOS,
      operacao: 'PERMISSAO_ALTERADA',
      entidade: 'Permissoes',
      registro_id: permissaoId,
      valor_antes: { visualizar: atual.visualizar, criar: atual.criar, editar: atual.editar, excluir: atual.excluir, aprovar: atual.aprovar },
      valor_depois: limpas,
      motivo: 'Matriz alterada pela API F03.'
    });
    return atualizado;
  }

  /**
   * Permissão em nível de campo (PEN-01/PEN-03). Remove do registro os
   * campos que o perfil não pode ver; nunca altera o registro original.
   */
  function filtrarCampos(perfil, modulo, registro) {
    if (!registro || typeof registro !== 'object') return registro;
    var copia = OBRAFLOW.Util.clonarProfundo(registro);
    if (perfil === PERFIL_PROPRIETARIO) return copia;
    Object.keys(copia).forEach(function (campo) {
      var nome = campo.toLowerCase();
      // F06 (correção mínima registrada): 'margem' também é restrito ao
      // Proprietário — com o preço visível, a margem revela o custo
      // (PEN-01). Aplica-se a margem_bruta_simulada_% e derivados.
      var restrito = nome.indexOf('limite_credito') === 0 || nome.indexOf('custo') !== -1 || nome.indexOf('margem') !== -1;
      // v2.1 (Fase 3): o perfil Operacional foi extinto na consolidação
      // de 2 perfis (Proprietário/Vendedor); a regra especial PEN-03 de
      // Compras por quantidade caiu com ele — o Vendedor não tem acesso
      // ao módulo Compras e o filtro genérico acima cobre o restante.
      if (restrito) delete copia[campo];
    });
    return copia;
  }

  function limiteDescontoAlcada() {
    var registro = OBRAFLOW.Db.obterPorId('Configuracoes_Sistema', CHAVE_DESCONTO_ALCADA);
    var numero = registro ? Number(registro.valor) : NaN;
    if (!isFinite(numero) || numero < 0 || numero > 100) return 10;
    return numero;
  }

  function definirLimiteDescontoAlcada(percentual, usuarioId) {
    var numero = OBRAFLOW.Util.numeroObrigatorio(percentual, 'percentual');
    if (numero < 0 || numero > 100) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O limite de desconto da alçada deve estar entre 0 e 100.', { campo: 'percentual', valor: numero });
    }
    var antes = limiteDescontoAlcada();
    OBRAFLOW.Db.upsert('Configuracoes_Sistema', {
      chave: CHAVE_DESCONTO_ALCADA,
      valor: String(numero),
      tipo: 'numero',
      descricao: 'Desconto percentual acima do qual a venda exige aprovação (CB-24).',
      atualizado_em: new Date(),
      atualizado_por: usuarioId || ''
    });
    OBRAFLOW.Auditoria.registrarSucesso({
      usuario_id: usuarioId || '',
      modulo: 'Configurações',
      operacao: 'ALCADA_DESCONTO_ALTERADA',
      entidade: 'Configuracoes_Sistema',
      registro_id: CHAVE_DESCONTO_ALCADA,
      valor_antes: antes,
      valor_depois: numero,
      motivo: 'Limite de alçada de desconto alterado pela API F03.'
    });
    return { chave: CHAVE_DESCONTO_ALCADA, valor: numero };
  }

  /**
   * Alçadas e segregação (CB-24). contexto: { desconto_pct, criador_id,
   * aprovador_id, modulo }. Retorna { exige_aprovacao, aprovado, motivo }.
   * Nunca aprova por omissão: sem aprovador válido, aprovado=false.
   */
  function verificarAlcada(sessao, tipo, contexto) {
    contexto = contexto || {};
    var modulo = contexto.modulo || 'Vendas';
    if (tipo === 'desconto') {
      var pct = Number(contexto.desconto_pct || 0);
      var limite = limiteDescontoAlcada();
      if (!(pct > limite)) {
        return { exige_aprovacao: false, aprovado: true, motivo: 'Desconto de ' + pct + '% dentro da alçada de ' + limite + '%.' };
      }
      var aprovador = contexto.aprovador_id || '';
      if (!aprovador) {
        return { exige_aprovacao: true, aprovado: false, motivo: 'Desconto de ' + pct + '% acima da alçada de ' + limite + '%: aprovação obrigatória.' };
      }
      if (contexto.criador_id && aprovador === contexto.criador_id) {
        return { exige_aprovacao: true, aprovado: false, motivo: 'Segregação de funções: o criador não pode aprovar a própria operação.' };
      }
      var usuarioAprovador = OBRAFLOW.Db.obterPorId('Usuarios', aprovador);
      if (!usuarioAprovador || usuarioAprovador.status_usuario !== 'Ativo') {
        return { exige_aprovacao: true, aprovado: false, motivo: 'Aprovador inexistente ou não ativo.' };
      }
      if (!pode(usuarioAprovador.perfil_acesso, modulo, 'aprovar')) {
        return { exige_aprovacao: true, aprovado: false, motivo: 'O aprovador não tem permissão de aprovação no módulo "' + modulo + '".' };
      }
      return { exige_aprovacao: true, aprovado: true, motivo: 'Aprovado por ' + aprovador + ' dentro das alçadas.' };
    }
    if (tipo === 'ajuste_estoque' || tipo === 'excecao_limite_credito') {
      var perfil = sessao && sessao.perfil_acesso;
      if (perfil !== PERFIL_PROPRIETARIO) {
        return { exige_aprovacao: true, aprovado: false, motivo: 'Esta operação exige o perfil Proprietário (CB-24).' };
      }
      return { exige_aprovacao: true, aprovado: true, motivo: 'Proprietário dentro da alçada.' };
    }
    throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Tipo de alçada desconhecido: ' + tipo, { campo: 'tipo' });
  }

  return {
    ACOES: ACOES.slice(),
    ACOES_DERIVADAS: JSON.parse(JSON.stringify(ACOES_DERIVADAS)),
    MODULOS_F03: JSON.parse(JSON.stringify(MODULOS_F03)),
    PERFIL_PROPRIETARIO: PERFIL_PROPRIETARIO,
    MODULO_USUARIOS: MODULO_USUARIOS,
    registrarExtensaoF03: registrarExtensaoF03,
    garantirMatrizCompleta: garantirMatrizCompleta,
    pode: pode,
    exigir: exigir,
    matriz: matriz,
    atualizarPermissao: atualizarPermissao,
    filtrarCampos: filtrarCampos,
    limiteDescontoAlcada: limiteDescontoAlcada,
    definirLimiteDescontoAlcada: definirLimiteDescontoAlcada,
    verificarAlcada: verificarAlcada
  };
})();
