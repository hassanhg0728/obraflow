/**
 * ObraFlow — ConsultaAuditoria.gs (F15)
 *
 * Auditoria — consulta (MOD-17, rota 'auditoria'): a camada de
 * consulta do usuário sobre a trilha de auditoria append-only.
 *
 * Decisão delegada F15 (regra de 2026-12-17, com razão registrada
 * no RELATORIO_F15): a infraestrutura transversal continua em
 * Auditoria.gs (registrar/registrarSucesso/Negada/Falha, consultar,
 * listarUltimos) e NÃO é reescrita; a F15 é um módulo de consulta
 * separado (ConsultaAuditoria) que só LÊ essa infraestrutura/tabela.
 * Razão: a infraestrutura é transversal e congelada pelo uso de
 * todas as fases F01–F14 — estendê-la com regras de tela misturaria
 * responsabilidades e arriscaria regressão; um serviço de consulta
 * ao lado preserva a separação e o padrão das fases (um serviço por
 * módulo).
 *
 * Regras da fase:
 * - SOMENTE LEITURA: nenhuma função cria, edita ou apaga eventos;
 *   não há rota de escrita na API F15. A consulta é pura: consultar
 *   NÃO registra evento de auditoria (nem de acesso), para não
 *   contaminar as contagens históricas nem a reconciliação R-AUD.
 *   (As negações de permissão vindas pela camada de API continuam
 *   auditadas por Auth.exigirPermissao, comportamento transversal
 *   pré-existente — não é escrita desta fase.)
 * - Permissões (matriz TAR-05/PEN-02, semeada na F03): Auditoria é
 *   exclusiva do Proprietário — visualizar Sim só para ele;
 *   Vendedor e Operacional têm Não em todas as ações. A consulta
 *   exige "visualizar" no módulo Auditoria.
 * - Origens de ID (mesma classificação da reconciliação R-AUD):
 *   AUD-000001..AUD-000012 sem operacao_id = originais do arquivo
 *   20; HIST-* = históricos importados das TAR (incl. HIST-16 e os
 *   HIST-TAR04B da geração TAR-04B); AUDS-* = eventos de sistema
 *   gerados pelo backend; demais AUD-\d{6} = sistema legado
 *   (pré-reclassificação F02). Eventos_Modelo NÃO são eventos de
 *   auditoria e nunca entram nas contagens.
 * - Detalhe íntegro: valor_antes/valor_depois/motivo são devolvidos
 *   exatamente como gravados — inclusive o marcador de truncamento
 *   aplicado no registro pela infraestrutura (limites de célula);
 *   nada é reconstruído nem inventado.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ConsultaAuditoria = (function () {
  var MODULO_ID = 'MOD-17';
  var MODULO = 'Auditoria';
  var RESULTADOS = OBRAFLOW.Auditoria.RESULTADOS.slice();

  // ---------- extensão de domínios ----------

  /**
   * A F15 não estende nenhum domínio (a consulta não cria valores
   * novos). Mantém o ponto de entrada do padrão das fases apenas
   * encadeando a F14, para que uma entrada pela F15 registre as
   * extensões aditivas anteriores na sessão. Sem escrita de dados.
   */
  function registrarExtensaoF15() {
    OBRAFLOW.Documentos.registrarExtensaoF14();
    return { extensao: 'F15', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _normalizar(texto) {
    return OBRAFLOW.Util.normalizarTextoBusca(texto === null || texto === undefined ? '' : String(texto));
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _tempo(valor) {
    if (valor instanceof Date) return valor.getTime();
    if (valor === null || valor === undefined || valor === '') return NaN;
    var t = new Date(valor).getTime();
    return isFinite(t) ? t : NaN;
  }

  function _dataHoraIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    if (valor instanceof Date) return valor.toISOString();
    try {
      return OBRAFLOW.Util.dataHora(valor, 'data_hora').toISOString();
    } catch (e) {
      return String(valor);
    }
  }

  function _origemPrefixo(id) {
    var texto = String(id || '');
    if (texto.indexOf('AUDS-') === 0) return 'AUDS';
    if (texto.indexOf('HIST-') === 0) return 'HIST';
    if (texto.indexOf('AUD-') === 0) return 'AUD';
    return 'OUTROS';
  }

  function _origemHistorico(id) {
    var partes = String(id || '').split('-');
    return partes.length >= 2 ? partes[0] + '-' + partes[1] : String(id || '');
  }

  // Classificação idêntica à da reconciliação R-AUD (Reconciliacao.gs).
  function _classificar(eventos) {
    var comp = { originais: 0, historicos: 0, sistema: 0, sistema_legado: 0, outros: 0 };
    var historicosPorOrigem = {};
    eventos.forEach(function (r) {
      var id = String(r.auditoria_id || '');
      if (/^AUD-0000(0[1-9]|1[0-2])$/.test(id) && !r.operacao_id) comp.originais++;
      else if (id.indexOf('HIST-') === 0) {
        comp.historicos++;
        var origem = _origemHistorico(id);
        historicosPorOrigem[origem] = (historicosPorOrigem[origem] || 0) + 1;
      } else if (id.indexOf('AUDS-') === 0) comp.sistema++;
      else if (/^AUD-\d{6}$/.test(id)) comp.sistema_legado++;
      else comp.outros++;
    });
    return { composicao: comp, historicos_por_origem: historicosPorOrigem };
  }

  function _resumoEvento(e, completo) {
    var saida = {
      auditoria_id: e.auditoria_id,
      data_hora: _dataHoraIso(e.data_hora),
      usuario_id: e.usuario_id || '',
      modulo: e.modulo,
      operacao: e.operacao,
      entidade: e.entidade,
      registro_id: e.registro_id || '',
      resultado: e.resultado,
      motivo: e.motivo || '',
      operacao_id: e.operacao_id || '',
      origem: _origemPrefixo(e.auditoria_id)
    };
    if (completo) {
      saida.campo = e.campo || '';
      saida.valor_antes = e.valor_antes === null || e.valor_antes === undefined ? '' : String(e.valor_antes);
      saida.valor_depois = e.valor_depois === null || e.valor_depois === undefined ? '' : String(e.valor_depois);
      // O truncamento é o aplicado no registro pela infraestrutura
      // (marcador explícito no próprio texto); a F15 só o sinaliza.
      saida.valor_antes_truncado = saida.valor_antes.indexOf('[TRUNCADO:') !== -1;
      saida.valor_depois_truncado = saida.valor_depois.indexOf('[TRUNCADO:') !== -1;
      saida.motivo_truncado = saida.motivo.indexOf('[TRUNCADO:') !== -1;
    }
    return saida;
  }

  function _paginar(resumos, opcoes) {
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var total = resumos.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    return {
      total: total, pagina: pagina, tamanho: tamanho, paginas: paginas,
      pagina_ajustada: paginaAjustada, itens: resumos.slice(inicio, inicio + tamanho)
    };
  }

  function _distintos(eventos, campo) {
    var vistos = {};
    eventos.forEach(function (e) {
      var v = String(e[campo] === null || e[campo] === undefined ? '' : e[campo]);
      if (v) vistos[v] = true;
    });
    return Object.keys(vistos).sort();
  }

  // ---------- catálogo / resumo ----------

  function catalogo(sessao) {
    registrarExtensaoF15();
    _exigir(sessao, 'visualizar');
    var eventos = OBRAFLOW.Db.lerTabela('Auditoria');
    var resumo = _resumo(eventos);
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      visualizar: true,
      resultados: RESULTADOS.slice(),
      modulos: _distintos(eventos, 'modulo'),
      entidades: _distintos(eventos, 'entidade'),
      origens: ['AUD', 'AUDS', 'HIST', 'OUTROS'],
      usuarios: _distintos(eventos, 'usuario_id').map(function (id) {
        var usuario = null;
        try { usuario = OBRAFLOW.Db.obterPorId('Usuarios', id); } catch (e) { usuario = null; }
        return {
          usuario_id: id,
          nome_exibicao: usuario ? usuario.nome_exibicao : '',
          perfil_acesso: usuario ? usuario.perfil_acesso : ''
        };
      }),
      faixa_datas: resumo.faixa_datas,
      aviso: 'Auditoria é append-only e somente leitura nesta tela: nenhum evento é criado, editado ou apagado pela consulta, e consultar não gera novos eventos. Só o Proprietário visualiza (matriz TAR-05). Valores antes/depois são exibidos exatamente como gravados, inclusive o marcador de truncamento aplicado no registro.'
    };
  }

  function _resumo(eventos) {
    var porResultado = {};
    RESULTADOS.forEach(function (r) { porResultado[r] = 0; });
    var porModulo = {};
    var porEntidade = {};
    var porOrigem = { AUD: 0, AUDS: 0, HIST: 0, OUTROS: 0 };
    var min = null;
    var max = null;
    eventos.forEach(function (e) {
      var resultado = String(e.resultado || '');
      porResultado[resultado] = (porResultado[resultado] || 0) + 1;
      porModulo[String(e.modulo || '')] = (porModulo[String(e.modulo || '')] || 0) + 1;
      porEntidade[String(e.entidade || '')] = (porEntidade[String(e.entidade || '')] || 0) + 1;
      porOrigem[_origemPrefixo(e.auditoria_id)]++;
      var t = _tempo(e.data_hora);
      if (isFinite(t)) {
        if (min === null || t < min) min = t;
        if (max === null || t > max) max = t;
      }
    });
    var classif = _classificar(eventos);
    return {
      total: eventos.length,
      por_resultado: porResultado,
      por_modulo: porModulo,
      por_entidade: porEntidade,
      por_origem: porOrigem,
      composicao: classif.composicao,
      historicos_por_origem: classif.historicos_por_origem,
      total_importado: classif.composicao.originais + classif.composicao.historicos,
      total_sistema: classif.composicao.sistema + classif.composicao.sistema_legado,
      faixa_datas: {
        de: min === null ? '' : new Date(min).toISOString(),
        ate: max === null ? '' : new Date(max).toISOString()
      }
    };
  }

  function resumoAuditoria(sessao) {
    registrarExtensaoF15();
    _exigir(sessao, 'visualizar');
    return _resumo(OBRAFLOW.Db.lerTabela('Auditoria'));
  }

  // ---------- consultas ----------

  /**
   * Listagem paginada da trilha, ordenada por data/hora descendente
   * (desempate por auditoria_id descendente — mesma ordem da
   * infraestrutura Auditoria.consultar). Filtros: data_de/data_ate
   * (dia inteiro), modulo, entidade, registro_id, usuario_id,
   * operacao, resultado, origem (prefixo do ID) e busca textual
   * normalizada sobre motivo/operação/entidade/registro/ID/usuário.
   * Somente leitura: não registra evento algum.
   */
  function listarEventos(sessao, opcoes) {
    registrarExtensaoF15();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    if (opcoes.resultado && RESULTADOS.indexOf(String(opcoes.resultado)) === -1) {
      throw _erroValidacao('Resultado de auditoria inválido: ' + opcoes.resultado, { campo: 'resultado', dominio: RESULTADOS.slice() });
    }
    if (opcoes.origem && ['AUD', 'AUDS', 'HIST', 'OUTROS'].indexOf(String(opcoes.origem)) === -1) {
      throw _erroValidacao('Origem de auditoria inválida: ' + opcoes.origem, { campo: 'origem', dominio: ['AUD', 'AUDS', 'HIST', 'OUTROS'] });
    }
    var de = opcoes.data_de ? OBRAFLOW.Util.normalizarData(opcoes.data_de, 'data_de').getTime() : null;
    var ate = null;
    if (opcoes.data_ate) {
      var fim = OBRAFLOW.Util.normalizarData(opcoes.data_ate, 'data_ate');
      fim.setHours(23, 59, 59, 999);
      ate = fim.getTime();
    }
    var busca = _normalizar(opcoes.busca || '');
    var filtrados = OBRAFLOW.Db.lerTabela('Auditoria').filter(function (e) {
      if (opcoes.modulo && String(e.modulo) !== String(opcoes.modulo)) return false;
      if (opcoes.entidade && String(e.entidade) !== String(opcoes.entidade)) return false;
      if (opcoes.registro_id && String(e.registro_id || '') !== String(opcoes.registro_id)) return false;
      if (opcoes.usuario_id && String(e.usuario_id || '') !== String(opcoes.usuario_id)) return false;
      if (opcoes.operacao && String(e.operacao) !== String(opcoes.operacao)) return false;
      if (opcoes.resultado && String(e.resultado) !== String(opcoes.resultado)) return false;
      if (opcoes.origem && _origemPrefixo(e.auditoria_id) !== String(opcoes.origem)) return false;
      if (de !== null || ate !== null) {
        var t = _tempo(e.data_hora);
        if (!isFinite(t)) return false;
        if (de !== null && t < de) return false;
        if (ate !== null && t > ate) return false;
      }
      if (busca) {
        var texto = _normalizar([e.auditoria_id, e.operacao, e.motivo, e.entidade, e.registro_id, e.usuario_id, e.campo].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    filtrados.sort(function (a, b) {
      var ta = _tempo(a.data_hora);
      var tb = _tempo(b.data_hora);
      var va = isFinite(ta) ? ta : 0;
      var vb = isFinite(tb) ? tb : 0;
      if (vb !== va) return vb - va;
      return String(b.auditoria_id).localeCompare(String(a.auditoria_id));
    });
    var resumos = filtrados.map(function (e) { return _resumoEvento(e, false); });
    return _paginar(resumos, opcoes);
  }

  /**
   * Detalhe íntegro de um evento: todos os campos como gravados
   * (antes/depois/motivo/operacao_id), com o truncamento do registro
   * apenas sinalizado — nunca reconstruído. Somente leitura.
   */
  function detalheEvento(sessao, auditoriaId) {
    registrarExtensaoF15();
    _exigir(sessao, 'visualizar');
    var id = OBRAFLOW.Util.textoObrigatorio(auditoriaId, 'auditoria_id');
    var evento = OBRAFLOW.Db.obterPorId('Auditoria', id);
    if (!evento) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Evento de auditoria não encontrado: ' + id, { campo: 'auditoria_id', valor: id });
    }
    var usuario = null;
    if (evento.usuario_id) {
      try { usuario = OBRAFLOW.Db.obterPorId('Usuarios', String(evento.usuario_id)); } catch (e) { usuario = null; }
    }
    return {
      evento: _resumoEvento(evento, true),
      usuario: usuario ? {
        usuario_id: usuario.usuario_id,
        nome_exibicao: usuario.nome_exibicao,
        perfil_acesso: usuario.perfil_acesso,
        status_usuario: usuario.status_usuario
      } : null
    };
  }

  // ---------- validação histórica / integridade ----------

  /**
   * Validação de integridade da consulta (somente leitura):
   * - IDs únicos em toda a tabela;
   * - resultado sempre dentro do domínio SUCESSO/NEGADA/FALHA/INFO;
   * - campos obrigatórios do esquema presentes (auditoria_id,
   *   data_hora, modulo, operacao, entidade, resultado);
   * - cadeia de contagens consistente: total = soma por resultado
   *   = soma por origem = soma por módulo;
   * - composição por origem confere com a linha de base da
   *   reconciliação R-AUD da geração vigente (SchemaDominio.
   *   esperadoReconciliacao): originais do arquivo 20, históricos
   *   TAR/TAR-04B por origem e total_importado. Eventos de sistema
   *   (AUDS-/legado) e outros NÃO são divergência: crescem com o uso
   *   e são relatados à parte, como na R-AUD.
   */
  function validarAuditoriaConsulta() {
    registrarExtensaoF15();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var eventos = OBRAFLOW.Db.lerTabela('Auditoria');
    var resumo = _resumo(eventos);

    var vistos = {};
    var duplicados = 0;
    var resultadosInvalidos = 0;
    var semObrigatorios = 0;
    eventos.forEach(function (e) {
      var id = String(e.auditoria_id || '');
      if (!id || vistos[id]) duplicados++;
      vistos[id] = true;
      if (RESULTADOS.indexOf(String(e.resultado || '')) === -1) resultadosInvalidos++;
      if (!id || !e.data_hora || !String(e.modulo || '') || !String(e.operacao || '') ||
          !String(e.entidade || '') || !String(e.resultado || '')) semObrigatorios++;
    });
    if (duplicados > 0) divergir('IDS_DUPLICADOS', 'Auditoria', 0, duplicados);
    if (resultadosInvalidos > 0) divergir('RESULTADOS_FORA_DO_DOMINIO', 'Auditoria', 0, resultadosInvalidos);
    if (semObrigatorios > 0) divergir('CAMPOS_OBRIGATORIOS_AUSENTES', 'Auditoria', 0, semObrigatorios);

    function _soma(obj) {
      return Object.keys(obj).reduce(function (s, k) { return s + obj[k]; }, 0);
    }
    if (_soma(resumo.por_resultado) !== resumo.total) {
      divergir('SOMA_POR_RESULTADO', 'Auditoria', resumo.total, _soma(resumo.por_resultado));
    }
    if (_soma(resumo.por_origem) !== resumo.total) {
      divergir('SOMA_POR_ORIGEM', 'Auditoria', resumo.total, _soma(resumo.por_origem));
    }
    if (_soma(resumo.por_modulo) !== resumo.total) {
      divergir('SOMA_POR_MODULO', 'Auditoria', resumo.total, _soma(resumo.por_modulo));
    }
    var somaComposicao = resumo.composicao.originais + resumo.composicao.historicos +
      resumo.composicao.sistema + resumo.composicao.sistema_legado + resumo.composicao.outros;
    if (somaComposicao !== resumo.total) {
      divergir('SOMA_COMPOSICAO_R_AUD', 'Auditoria', resumo.total, somaComposicao);
    }

    var esperado = null;
    try { esperado = OBRAFLOW.SchemaDominio.esperadoReconciliacao().auditoria_composicao; } catch (e) { esperado = null; }
    if (esperado) {
      if (resumo.composicao.originais !== esperado.originais) {
        divergir('ORIGINAIS_ARQUIVO20', 'Auditoria', esperado.originais, resumo.composicao.originais);
      }
      if (resumo.composicao.historicos !== esperado.historicos) {
        divergir('HISTORICOS_TAR', 'Auditoria', esperado.historicos, resumo.composicao.historicos);
      }
      if (resumo.total_importado !== esperado.total_importado) {
        divergir('TOTAL_IMPORTADO', 'Auditoria', esperado.total_importado, resumo.total_importado);
      }
      Object.keys(esperado.historicos_por_origem || {}).forEach(function (origem) {
        if ((resumo.historicos_por_origem[origem] || 0) !== esperado.historicos_por_origem[origem]) {
          divergir('HISTORICOS_' + origem, 'Auditoria', esperado.historicos_por_origem[origem], resumo.historicos_por_origem[origem] || 0);
        }
      });
    }

    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        total: resumo.total,
        por_resultado: resumo.por_resultado,
        por_modulo: resumo.por_modulo,
        por_entidade: resumo.por_entidade,
        por_origem: resumo.por_origem,
        composicao: resumo.composicao,
        historicos_por_origem: resumo.historicos_por_origem,
        total_importado: resumo.total_importado,
        total_sistema: resumo.total_sistema,
        ids_duplicados: duplicados,
        resultados_invalidos: resultadosInvalidos,
        sem_campos_obrigatorios: semObrigatorios,
        faixa_datas: resumo.faixa_datas,
        esperado_reconciliacao: esperado ? JSON.parse(JSON.stringify(esperado)) : null
      }
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    RESULTADOS: RESULTADOS.slice(),
    registrarExtensaoF15: registrarExtensaoF15,
    catalogo: catalogo,
    resumoAuditoria: resumoAuditoria,
    listarEventos: listarEventos,
    detalheEvento: detalheEvento,
    validarAuditoriaConsulta: validarAuditoriaConsulta
  };
})();

