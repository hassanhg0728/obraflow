/**
 * ObraFlow — Navegacao.gs (F04)
 *
 * Responsabilidade: layout e navegação — catálogo de rotas por módulo,
 * menu por perfil (sobre a matriz da F03) e listagens paginadas pelo
 * backend com busca, filtros de igualdade e ordenação validados.
 *
 * Regras (ARQ-01 F04):
 * - Nenhuma decisão de permissão no frontend: listar/detalhar exige
 *   "visualizar" no módulo, conferido aqui e na API (Auth.exigirPermissao).
 * - A listagem só lê tabelas do catálogo de rotas (allowlist). Tabela,
 *   campo de ordenação e campo de filtro fora do esquema são rejeitados
 *   com erro codificado — nunca executados por omissão.
 * - Permissões de campo da F03 (PEN-01/PEN-03) são aplicadas a cada
 *   registro e às colunas devolvidas: campo restrito não aparece nem
 *   como coluna vazia.
 * - Paginação no backend: página ≥ 1; tamanho limitado a 5..100
 *   (padrão 20); página além do fim é ajustada para a última página
 *   com a marca pagina_ajustada. A ordenação é estável (desempate
 *   pela chave primária).
 * - Módulos sem tabela de listagem nesta fase (Relatórios, F16)
 *   declaram tem_listagem=false; listar neles é erro codificado,
 *   nunca uma lista vazia fingida.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Navegacao = (function () {
  var TAMANHO_PADRAO = 20;
  var TAMANHO_MIN = 5;
  var TAMANHO_MAX = 100;

  // Catálogo de rotas: um item por módulo da matriz (17). A tabela é a
  // listagem principal do módulo nas fases atuais; módulos de domínio
  // ganham telas próprias nas fases F05+.
  var ROTAS = [
    { modulo_id: 'MOD-01', rota: 'produtos', tabela: 'Produtos', fase: 'F06' },
    { modulo_id: 'MOD-02', rota: 'fornecedores', tabela: 'Fornecedores', fase: 'F07' },
    { modulo_id: 'MOD-03', rota: 'clientes', tabela: 'Clientes', fase: 'F07' },
    { modulo_id: 'MOD-04', rota: 'compras', tabela: 'Compras', fase: 'F09' },
    { modulo_id: 'MOD-05', rota: 'estoque', tabela: 'Movimentacoes_Estoque', fase: 'F08' },
    { modulo_id: 'MOD-06', rota: 'vendas', tabela: 'Vendas', fase: 'F10' },
    { modulo_id: 'MOD-07', rota: 'pedidos', tabela: 'Pedidos', fase: 'F11' },
    { modulo_id: 'MOD-08', rota: 'entregas', tabela: 'Entregas', fase: 'F11' },
    { modulo_id: 'MOD-09', rota: 'contas-pagar', tabela: 'Contas_a_Pagar', fase: 'F12' },
    { modulo_id: 'MOD-10', rota: 'contas-receber', tabela: 'Contas_a_Receber', fase: 'F12' },
    { modulo_id: 'MOD-11', rota: 'despesas', tabela: 'Despesas', fase: 'F13' },
    { modulo_id: 'MOD-12', rota: 'caixa', tabela: 'Movimentacoes_Caixa', fase: 'F13' },
    { modulo_id: 'MOD-13', rota: 'usuarios', tabela: 'Usuarios', fase: 'F03' },
    { modulo_id: 'MOD-14', rota: 'configuracoes', tabela: 'Configuracoes_Gerais', fase: 'F03' },
    { modulo_id: 'MOD-15', rota: 'documentos', tabela: 'Documentos', fase: 'F14' },
    { modulo_id: 'MOD-16', rota: 'relatorios', tabela: null, fase: 'F16' },
    { modulo_id: 'MOD-17', rota: 'auditoria', tabela: 'Auditoria', fase: 'F15' }
  ];

  function _rotaPorModulo(moduloId) {
    for (var i = 0; i < ROTAS.length; i++) {
      if (ROTAS[i].modulo_id === moduloId) return ROTAS[i];
    }
    return null;
  }

  function _modulo(moduloId) {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var modulo = OBRAFLOW.Db.obterPorId('Modulos', moduloId);
    if (!modulo) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Módulo não encontrado: ' + moduloId, { modulo_id: moduloId });
    }
    return modulo;
  }

  function _normalizar(texto) {
    return String(texto === null || texto === undefined ? '' : texto)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function _colunasVisiveis(perfil, nomeModulo, tabela) {
    var definicao = OBRAFLOW.Schema.obterTabela(tabela);
    var modelo = {};
    definicao.campos.forEach(function (campo) { modelo[campo.nome] = 1; });
    var filtrado = OBRAFLOW.Permissoes.filtrarCampos(perfil, nomeModulo, modelo);
    return definicao.campos
      .filter(function (campo) { return filtrado[campo.nome] !== undefined; })
      .map(function (campo) { return { nome: campo.nome, tipo: campo.tipo, pk: campo.nome === definicao.pk }; });
  }

  function _comparar(a, b, campo) {
    var va = a[campo];
    var vb = b[campo];
    if (va instanceof Date || vb instanceof Date) {
      var ta = va instanceof Date ? va.getTime() : 0;
      var tb = vb instanceof Date ? vb.getTime() : 0;
      return ta - tb;
    }
    var na = Number(va);
    var nb = Number(vb);
    if (va !== '' && vb !== '' && isFinite(na) && isFinite(nb) && typeof va !== 'boolean' && typeof vb !== 'boolean') {
      return na - nb;
    }
    var sa = _normalizar(va);
    var sb = _normalizar(vb);
    if (sa < sb) return -1;
    if (sa > sb) return 1;
    return 0;
  }

  /** Catálogo completo de rotas com o nome do módulo (sem dados). */
  function rotas() {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    var nomes = {};
    OBRAFLOW.Db.lerTabela('Modulos').forEach(function (m) { nomes[m.modulo_id] = m.nome_modulo; });
    return ROTAS.map(function (r) {
      return {
        modulo_id: r.modulo_id,
        nome_modulo: nomes[r.modulo_id] || r.modulo_id,
        rota: r.rota,
        tabela: r.tabela,
        tem_listagem: !!r.tabela,
        fase: r.fase
      };
    });
  }

  /** Menu do perfil: apenas módulos ativos com "visualizar". */
  function menuDoPerfil(perfil) {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    return OBRAFLOW.Db.lerTabela('Modulos')
      .filter(function (m) { return m.status_modulo === 'Ativo'; })
      .sort(function (a, b) { return (a.ordem_menu || 0) - (b.ordem_menu || 0); })
      .filter(function (m) { return OBRAFLOW.Permissoes.pode(perfil, m.nome_modulo, 'visualizar'); })
      .map(function (m) {
        var rota = _rotaPorModulo(m.modulo_id) || {};
        return {
          modulo_id: m.modulo_id,
          nome_modulo: m.nome_modulo,
          ordem_menu: m.ordem_menu,
          rota: rota.rota || '',
          tabela: rota.tabela || null,
          tem_listagem: !!rota.tabela,
          fase: rota.fase || ''
        };
      });
  }

  function _exigirListagem(sessao, moduloId) {
    var modulo = _modulo(moduloId);
    OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, modulo.nome_modulo, 'visualizar', { modulo_id: moduloId });
    var rota = _rotaPorModulo(moduloId);
    if (!rota || !rota.tabela) {
      throw OBRAFLOW.Util.criarErro('MODULO_SEM_LISTAGEM',
        'O módulo "' + modulo.nome_modulo + '" ainda não tem listagem (fase ' + (rota ? rota.fase : '?') + ').',
        { modulo_id: moduloId, fase: rota ? rota.fase : null });
    }
    return { modulo: modulo, rota: rota };
  }

  /**
   * Listagem paginada. opcoes: { pagina, tamanho, busca, filtros,
   * ordenar_por, ordem }. Filtros são igualdade exata por campo do
   * esquema; busca é textual (sem acento/caixa) sobre os campos de
   * texto visíveis ao perfil.
   */
  function listar(sessao, moduloId, opcoes) {
    opcoes = opcoes || {};
    var contexto = _exigirListagem(sessao, moduloId);
    var tabela = contexto.rota.tabela;
    var definicao = OBRAFLOW.Schema.obterTabela(tabela);
    var camposValidos = {};
    definicao.campos.forEach(function (c) { camposValidos[c.nome] = c; });
    var colunas = _colunasVisiveis(sessao.perfil_acesso, contexto.modulo.nome_modulo, tabela);
    var nomesVisiveis = {};
    colunas.forEach(function (c) { nomesVisiveis[c.nome] = true; });

    var ordenarPor = opcoes.ordenar_por ? String(opcoes.ordenar_por) : definicao.pk;
    if (!camposValidos[ordenarPor] || !nomesVisiveis[ordenarPor]) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Campo de ordenação inválido ou não visível: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor });
    }
    var ordem = String(opcoes.ordem || 'asc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: ordem });
    }

    var filtros = opcoes.filtros || {};
    Object.keys(filtros).forEach(function (campo) {
      if (!camposValidos[campo] || !nomesVisiveis[campo]) {
        throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Campo de filtro inválido ou não visível: ' + campo, { campo: 'filtros', valor: campo });
      }
    });

    var pagina = opcoes.pagina === undefined ? 1 : Number(opcoes.pagina);
    if (!isFinite(pagina) || Math.floor(pagina) !== pagina || pagina < 1) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Página deve ser um inteiro a partir de 1.', { campo: 'pagina', valor: opcoes.pagina });
    }
    var tamanho = opcoes.tamanho === undefined ? TAMANHO_PADRAO : Number(opcoes.tamanho);
    if (!isFinite(tamanho) || Math.floor(tamanho) !== tamanho || tamanho < 1) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Tamanho da página deve ser um inteiro positivo.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    tamanho = Math.max(TAMANHO_MIN, Math.min(TAMANHO_MAX, tamanho));

    var busca = _normalizar(opcoes.busca || '').trim();
    var camposBusca = colunas.filter(function (c) { return c.tipo === 'texto'; }).map(function (c) { return c.nome; });

    var registros = OBRAFLOW.Db.lerTabela(tabela).filter(function (registro) {
      var chaves = Object.keys(filtros);
      for (var i = 0; i < chaves.length; i++) {
        var campo = chaves[i];
        var esperado = filtros[campo];
        if (esperado === '' || esperado === null || esperado === undefined) continue;
        if (String(registro[campo] === undefined ? '' : registro[campo]) !== String(esperado)) return false;
      }
      if (busca) {
        var achou = false;
        for (var j = 0; j < camposBusca.length; j++) {
          if (_normalizar(registro[camposBusca[j]]).indexOf(busca) !== -1) { achou = true; break; }
        }
        if (!achou) return false;
      }
      return true;
    });

    var fator = ordem === 'desc' ? -1 : 1;
    registros.sort(function (a, b) {
      var comparacao = _comparar(a, b, ordenarPor);
      if (comparacao !== 0) return comparacao * fator;
      return _comparar(a, b, definicao.pk);
    });

    var total = registros.length;
    var paginas = total === 0 ? 0 : Math.ceil(total / tamanho);
    var paginaAjustada = false;
    if (paginas > 0 && pagina > paginas) {
      pagina = paginas;
      paginaAjustada = true;
    }
    var inicio = (pagina - 1) * tamanho;
    var itens = registros.slice(inicio, inicio + tamanho).map(function (registro) {
      return OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, contexto.modulo.nome_modulo, registro);
    });

    return {
      modulo_id: moduloId,
      nome_modulo: contexto.modulo.nome_modulo,
      tabela: tabela,
      colunas: colunas,
      itens: itens,
      total: total,
      pagina: pagina,
      paginas: paginas,
      tamanho: tamanho,
      pagina_ajustada: paginaAjustada,
      ordenar_por: ordenarPor,
      ordem: ordem,
      busca: opcoes.busca || '',
      filtros: filtros
    };
  }

  /** Detalhe de um registro da listagem, com campos filtrados. */
  function detalhe(sessao, moduloId, registroId) {
    var contexto = _exigirListagem(sessao, moduloId);
    var id = OBRAFLOW.Util.textoObrigatorio(registroId, 'registro_id');
    var registro = OBRAFLOW.Db.obterPorId(contexto.rota.tabela, id);
    if (!registro) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO',
        'Registro não encontrado em ' + contexto.rota.tabela + ': ' + id,
        { modulo_id: moduloId, registro_id: id });
    }
    return {
      modulo_id: moduloId,
      nome_modulo: contexto.modulo.nome_modulo,
      tabela: contexto.rota.tabela,
      colunas: _colunasVisiveis(sessao.perfil_acesso, contexto.modulo.nome_modulo, contexto.rota.tabela),
      registro: OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, contexto.modulo.nome_modulo, registro)
    };
  }

  /** Validação estrutural do catálogo (instalação F04, sem escrita). */
  function validarCatalogo() {
    var problemas = [];
    var rotasCatalogo = rotas();
    rotasCatalogo.forEach(function (r) {
      if (r.tabela && !OBRAFLOW.Schema.existeDefinicao(r.tabela)) {
        problemas.push(r.modulo_id + ': tabela não definida no esquema: ' + r.tabela);
      }
    });
    var totalModulos = OBRAFLOW.Db.contar('Modulos');
    if (rotasCatalogo.length !== totalModulos) {
      problemas.push('Catálogo com ' + rotasCatalogo.length + ' rotas para ' + totalModulos + ' módulos.');
    }
    return { rotas: rotasCatalogo, total_rotas: rotasCatalogo.length, total_modulos: totalModulos, problemas: problemas, valido: problemas.length === 0 };
  }

  return {
    ROTAS: JSON.parse(JSON.stringify(ROTAS)),
    TAMANHO_PADRAO: TAMANHO_PADRAO,
    TAMANHO_MIN: TAMANHO_MIN,
    TAMANHO_MAX: TAMANHO_MAX,
    rotas: rotas,
    menuDoPerfil: menuDoPerfil,
    listar: listar,
    detalhe: detalhe,
    validarCatalogo: validarCatalogo
  };
})();
