/**
 * ObraFlow — Documentos.gs (F14)
 *
 * Documentos (MOD-15, rota 'documentos'): o dossiê documental da
 * Casa Forte sobre a tabela Documentos migrada na F02 (arquivo 18).
 *
 * - Esquema real (TAR-08): documento_id, titulo_documento,
 *   categoria_documento, tipo_arquivo, modulo_relacionado,
 *   registro_relacionado_id, data_documento, descricao,
 *   nome_arquivo, caminho_drive (opcional), status_documento e
 *   observacoes. NÃO há campo de validade/vencimento no esquema:
 *   esta fase NÃO expõe vencimentos nem alertas — só a
 *   data_documento que o dado traz (decisão delegada F14).
 * - Permissões (matriz TAR-05/PEN-02): Proprietário tudo;
 *   Vendedor/Operacional (o brief os chama de Operacional/Consulta)
 *   visualizar + criar, sem editar/excluir/aprovar. Inativar usa a
 *   ação "excluir" (só Proprietário) como exclusão lógica: nenhum
 *   documento é apagado — vira status Inativo (extensão aditiva de
 *   domínio), com motivo nas observações e na auditoria.
 * - DOC-000029 (decisão de Hassán, delegada, 2026-12-17): o Alvará
 *   Municipal fictício é documento DE EMPRESA com Mariana
 *   (USR-0002) como responsável do expediente. Na F02 ele ficou em
 *   Quarentena_Migracao (R060: modulo_relacionado "Administrativo"
 *   não tem entidade destino no mapa polimórfico, então o
 *   registro_relacionado_id USR-0002 não resolveu). A F14 o libera
 *   em liberarDocumentoQuarentena(): operação auditada e
 *   idempotente que cria o registro em Documentos a partir do
 *   payload da quarentena (registro_json preservado, sem alterar o
 *   payload original), mantém registro_relacionado_id = USR-0002
 *   (o campo real do esquema que aponta para a responsável) e marca
 *   a linha da quarentena como RESOLVIDA SEM apagá-la — o rastro
 *   (motivo, payload e histórico) fica conservado.
 * - caminho_drive: os 32 documentos físicos nasceram com
 *   caminho_drive vazio ("sem arquivo real armazenado", regra da
 *   fonte); criar/editar aceita o campo opcional, mas nenhum link é
 *   inventado.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Documentos = (function () {
  var MODULO_ID = 'MOD-15';
  var MODULO = 'Documentos';
  var DOC_QUARENTENA_ID = 'DOC-000029';
  var RESPONSAVEL_DOC_QUARENTENA = 'USR-0002';
  var STATUS_INATIVO = 'Inativo';

  var CATEGORIAS = [
    'Administrativo', 'Clientes', 'Compras', 'Entregas', 'Estoque',
    'Financeiro', 'Fornecedores', 'Outros', 'Vendas'
  ];
  var TIPOS_ARQUIVO = ['PDF', 'PNG', 'XLSX', 'XML'];
  var MODULOS_RELACIONADOS = [
    'Administrativo', 'Clientes', 'Compras', 'Contas a Receber',
    'Despesas', 'Entregas', 'Estoque', 'Fornecedores',
    'Movimentações de Caixa', 'Pagamentos', 'Pedidos',
    'Recebimentos', 'Usuários', 'Vendas'
  ];
  var STATUS_DOCUMENTO = [
    'Aprovado', 'Arquivado', 'Ativo', 'Conciliado', 'Conferido',
    'Entregue / Arquivado', 'Pendente Reagendamento',
    'Validado (Simulação)', 'Vigente'
  ];
  // Mapa módulo relacionado → tabela onde o registro_relacionado_id
  // pode ser conferido. 'Administrativo' não tem tabela própria:
  // o expediente administrativo aponta para Usuários (é o caso do
  // DOC-000029 → USR-0002) — conferência, nunca FK imposta.
  var TABELA_POR_MODULO = {
    'Administrativo': 'Usuarios',
    'Clientes': 'Clientes',
    'Compras': 'Compras',
    'Contas a Receber': 'Contas_a_Receber',
    'Despesas': 'Despesas',
    'Entregas': 'Entregas',
    'Estoque': 'Movimentacoes_Estoque',
    'Fornecedores': 'Fornecedores',
    'Movimentações de Caixa': 'Movimentacoes_Caixa',
    'Pagamentos': 'Pagamentos',
    'Pedidos': 'Pedidos',
    'Recebimentos': 'Recebimentos',
    'Usuários': 'Usuarios',
    'Vendas': 'Vendas'
  };

  // ---------- extensão de domínios (padrão F03–F13) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F14 (somente aditivas): o
   * status Inativo de Documentos (exclusão lógica). Encadeia a F13.
   * O status RESOLVIDA da quarentena já está no domínio da F02.
   */
  function registrarExtensaoF14() {
    OBRAFLOW.Caixa.registrarExtensaoF13();
    _estender('Documentos', 'status_documento', [STATUS_INATIVO]);
    // Fase 7 (v2.1): o upload real aceita também JPG e DOCX.
    _estender('Documentos', 'tipo_arquivo', ['JPG', 'DOCX']);
    return { extensao: 'F14', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _normalizar(texto) {
    return OBRAFLOW.Util.normalizarTextoBusca(texto === null || texto === undefined ? '' : String(texto));
  }

  function _texto(dados, campo, obrigatorio, maximo) {
    var valor = dados && dados[campo] !== null && dados[campo] !== undefined ? String(dados[campo]).trim() : '';
    if (obrigatorio && !valor) {
      throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
    }
    if (maximo && valor.length > maximo) {
      throw _erroValidacao('O campo "' + campo + '" excede ' + maximo + ' caracteres.', { campo: campo, valor: valor });
    }
    return valor;
  }

  function _data(dados, campo, obrigatorio, padrao) {
    var bruto = dados ? dados[campo] : undefined;
    if (bruto === null || bruto === undefined || bruto === '') {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.normalizarData(bruto, campo);
  }

  function _dataIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    try {
      return OBRAFLOW.Util.formatarDataIso(OBRAFLOW.Util.normalizarData(valor, 'data'));
    } catch (e) {
      return String(valor);
    }
  }

  function _auditarSeguro(evento) {
    try {
      OBRAFLOW.Auditoria.registrarSucesso(evento);
      return true;
    } catch (e) {
      return false;
    }
  }

  function _invalidarDashboard() {
    try { OBRAFLOW.Dashboard.invalidarCache(); } catch (e) { /* cache é otimização */ }
  }

  function _chave(dados) {
    var chave = dados && dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    if (!chave) {
      throw _erroValidacao('A operação exige chave_idempotencia para proteger contra reenvio duplicado.', { campo: 'chave_idempotencia' });
    }
    return chave;
  }

  function _repetidaSeConcluida(chave) {
    var existente = OBRAFLOW.Transacao.obterOperacaoPorChave(chave);
    if (existente && existente.status === 'CONCLUIDA') {
      var resultado = JSON.parse(JSON.stringify(existente.resultado_json || {}));
      resultado.repetida = true;
      resultado.operacao_id = existente.operacao_id;
      return resultado;
    }
    return null;
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _proximoId() {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Documentos').forEach(function (r) {
      var m = /^DOC-(\d+)$/.exec(String(r.documento_id || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador('Documentos', maximo, 'DOC');
    return OBRAFLOW.Db.gerarProximoId('Documentos', 'DOC', 6);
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

  // ---------- resumos ----------

  function _resumoDocumento(d) {
    return {
      documento_id: d.documento_id,
      titulo_documento: d.titulo_documento,
      categoria_documento: d.categoria_documento,
      tipo_arquivo: d.tipo_arquivo,
      modulo_relacionado: d.modulo_relacionado,
      registro_relacionado_id: d.registro_relacionado_id,
      data_documento: _dataIso(d.data_documento),
      descricao: d.descricao,
      nome_arquivo: d.nome_arquivo,
      caminho_drive: d.caminho_drive || '',
      status_documento: d.status_documento,
      observacoes: d.observacoes
    };
  }

  function _linhaQuarentenaDoc029() {
    var linhas = OBRAFLOW.Db.lerTabela('Quarentena_Migracao').filter(function (q) {
      return String(q.registro_id || '') === DOC_QUARENTENA_ID && String(q.tabela_destino || '') === 'Documentos';
    });
    return linhas.length ? linhas[0] : null;
  }

  function _resumoQuarentena(q) {
    if (!q) return null;
    return {
      quarentena_id: q.quarentena_id,
      registro_id: q.registro_id,
      tabela_destino: q.tabela_destino,
      motivo_codigo: q.motivo_codigo,
      motivo_detalhe: q.motivo_detalhe,
      status_quarentena: q.status_quarentena,
      arquivo_origem: q.arquivo_origem
    };
  }

  function _payloadQuarentena(q) {
    var bruto = q ? q.registro_json : null;
    if (bruto === null || bruto === undefined || bruto === '') return null;
    if (typeof bruto === 'string') {
      try { return JSON.parse(bruto); } catch (e) { return null; }
    }
    return JSON.parse(JSON.stringify(bruto));
  }

  function _vinculo(d) {
    var tabela = TABELA_POR_MODULO[String(d.modulo_relacionado)] || null;
    var id = String(d.registro_relacionado_id || '');
    var existe = false;
    if (tabela && id) {
      try { existe = !!OBRAFLOW.Db.obterPorId(tabela, id); } catch (e) { existe = false; }
    }
    var responsavel = null;
    if (tabela === 'Usuarios' && id) {
      var usuario = null;
      try { usuario = OBRAFLOW.Db.obterPorId('Usuarios', id); } catch (e) { usuario = null; }
      if (usuario) {
        responsavel = {
          usuario_id: usuario.usuario_id,
          nome_exibicao: usuario.nome_exibicao,
          perfil_acesso: usuario.perfil_acesso,
          status_usuario: usuario.status_usuario
        };
      }
    }
    return { tabela: tabela, registro_id: id, existe: existe, responsavel: responsavel };
  }

  // ---------- catálogo / resumo ----------

  function catalogo(sessao) {
    registrarExtensaoF14();
    _exigir(sessao, 'visualizar');
    var quarentena = _linhaQuarentenaDoc029();
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      visualizar: true,
      criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
      editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar'),
      inativar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'excluir'),
      aprovar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar'),
      categorias_documento: CATEGORIAS.slice(),
      tipos_arquivo: TIPOS_ARQUIVO.slice(),
      modulos_relacionados: MODULOS_RELACIONADOS.slice(),
      status_documento: STATUS_DOCUMENTO.concat([STATUS_INATIVO]),
      usuarios: OBRAFLOW.Db.lerTabela('Usuarios').map(function (u) {
        return { usuario_id: u.usuario_id, nome_exibicao: u.nome_exibicao, perfil_acesso: u.perfil_acesso, status_usuario: u.status_usuario };
      }),
      quarentena_doc000029: _resumoQuarentena(quarentena),
      aviso: 'O esquema de Documentos não tem data de validade: não há vencimentos nem alertas nesta tela — só a data do documento. caminho_drive nasce vazio nos documentos fictícios (sem arquivo real); nenhum link é inventado. Excluir é lógico: o documento vira Inativo e o histórico fica.'
    };
  }

  function resumoDocumentos(sessao) {
    registrarExtensaoF14();
    _exigir(sessao, 'visualizar');
    var documentos = OBRAFLOW.Db.lerTabela('Documentos');
    var porStatus = {};
    var porCategoria = {};
    var porTipo = {};
    documentos.forEach(function (d) {
      porStatus[String(d.status_documento)] = (porStatus[String(d.status_documento)] || 0) + 1;
      porCategoria[String(d.categoria_documento)] = (porCategoria[String(d.categoria_documento)] || 0) + 1;
      porTipo[String(d.tipo_arquivo)] = (porTipo[String(d.tipo_arquivo)] || 0) + 1;
    });
    var quarentena = _linhaQuarentenaDoc029();
    return {
      total: documentos.length,
      por_status: porStatus,
      por_categoria: porCategoria,
      por_tipo_arquivo: porTipo,
      com_caminho_drive: documentos.filter(function (d) { return !!String(d.caminho_drive || ''); }).length,
      quarentena_doc000029: _resumoQuarentena(quarentena),
      doc000029_em_documentos: !!OBRAFLOW.Db.obterPorId('Documentos', DOC_QUARENTENA_ID)
    };
  }

  // ---------- consultas ----------

  function listarDocumentos(sessao, opcoes) {
    registrarExtensaoF14();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    if (opcoes.status_documento && STATUS_DOCUMENTO.concat([STATUS_INATIVO]).indexOf(String(opcoes.status_documento)) === -1) {
      throw _erroValidacao('Status de documento inválido: ' + opcoes.status_documento, { campo: 'status_documento', dominio: STATUS_DOCUMENTO.concat([STATUS_INATIVO]) });
    }
    if (opcoes.categoria_documento && CATEGORIAS.indexOf(String(opcoes.categoria_documento)) === -1) {
      throw _erroValidacao('Categoria de documento inválida: ' + opcoes.categoria_documento, { campo: 'categoria_documento', dominio: CATEGORIAS.slice() });
    }
    if (opcoes.tipo_arquivo && TIPOS_ARQUIVO.indexOf(String(opcoes.tipo_arquivo)) === -1) {
      throw _erroValidacao('Tipo de arquivo inválido: ' + opcoes.tipo_arquivo, { campo: 'tipo_arquivo', dominio: TIPOS_ARQUIVO.slice() });
    }
    if (opcoes.modulo_relacionado && MODULOS_RELACIONADOS.indexOf(String(opcoes.modulo_relacionado)) === -1) {
      throw _erroValidacao('Módulo relacionado inválido: ' + opcoes.modulo_relacionado, { campo: 'modulo_relacionado', dominio: MODULOS_RELACIONADOS.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var de = opcoes.data_de ? OBRAFLOW.Util.normalizarData(opcoes.data_de, 'data_de') : null;
    var ate = opcoes.data_ate ? OBRAFLOW.Util.normalizarData(opcoes.data_ate, 'data_ate') : null;
    var resumos = OBRAFLOW.Db.lerTabela('Documentos').map(_resumoDocumento).filter(function (r) {
      if (opcoes.status_documento && r.status_documento !== String(opcoes.status_documento)) return false;
      if (opcoes.categoria_documento && r.categoria_documento !== String(opcoes.categoria_documento)) return false;
      if (opcoes.tipo_arquivo && r.tipo_arquivo !== String(opcoes.tipo_arquivo)) return false;
      if (opcoes.modulo_relacionado && r.modulo_relacionado !== String(opcoes.modulo_relacionado)) return false;
      if (opcoes.registro_relacionado_id && String(r.registro_relacionado_id) !== String(opcoes.registro_relacionado_id)) return false;
      if (de || ate) {
        var d = OBRAFLOW.Util.normalizarData(r.data_documento, 'data_documento');
        if (de && d.getTime() < de.getTime()) return false;
        if (ate && d.getTime() > ate.getTime()) return false;
      }
      if (busca) {
        var texto = _normalizar([r.documento_id, r.titulo_documento, r.descricao, r.nome_arquivo, r.registro_relacionado_id, r.categoria_documento].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      if (a.data_documento !== b.data_documento) return a.data_documento < b.data_documento ? -1 : 1;
      return String(a.documento_id) < String(b.documento_id) ? -1 : 1;
    });
    return _paginar(resumos, opcoes);
  }

  function detalheDocumento(sessao, documentoId) {
    registrarExtensaoF14();
    _exigir(sessao, 'visualizar');
    var id = _texto({ documento_id: documentoId }, 'documento_id', true, 30);
    var documento = OBRAFLOW.Db.obterPorId('Documentos', id);
    if (!documento) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Documento não encontrado: ' + id, { campo: 'documento_id', valor: id });
    }
    var vinculo = _vinculo(documento);
    var saida = {
      documento: _resumoDocumento(documento),
      vinculo: vinculo,
      responsavel: vinculo.responsavel
    };
    if (id === DOC_QUARENTENA_ID) {
      saida.quarentena = _resumoQuarentena(_linhaQuarentenaDoc029());
    }
    return saida;
  }

  // ---------- escritas ----------

  function _validarDadosDocumento(dados, parcial, atual) {
    var saida = {};
    function campo(nome) {
      return parcial ? (dados[nome] !== undefined ? dados[nome] : (atual ? atual[nome] : undefined)) : dados[nome];
    }
    saida.titulo_documento = _texto({ titulo_documento: campo('titulo_documento') }, 'titulo_documento', true, 300);
    var categoria = String(campo('categoria_documento') || '').trim();
    if (CATEGORIAS.indexOf(categoria) === -1) {
      throw _erroValidacao('Categoria de documento inválida: ' + categoria, { campo: 'categoria_documento', dominio: CATEGORIAS.slice() });
    }
    saida.categoria_documento = categoria;
    var tipo = String(campo('tipo_arquivo') || '').trim();
    if (TIPOS_ARQUIVO.indexOf(tipo) === -1) {
      throw _erroValidacao('Tipo de arquivo inválido: ' + tipo, { campo: 'tipo_arquivo', dominio: TIPOS_ARQUIVO.slice() });
    }
    saida.tipo_arquivo = tipo;
    var modulo = String(campo('modulo_relacionado') || '').trim();
    if (MODULOS_RELACIONADOS.indexOf(modulo) === -1) {
      throw _erroValidacao('Módulo relacionado inválido: ' + modulo, { campo: 'modulo_relacionado', dominio: MODULOS_RELACIONADOS.slice() });
    }
    saida.modulo_relacionado = modulo;
    saida.registro_relacionado_id = _texto({ registro_relacionado_id: campo('registro_relacionado_id') }, 'registro_relacionado_id', true, 60);
    saida.data_documento = _data({ data_documento: campo('data_documento') }, 'data_documento', true);
    saida.descricao = _texto({ descricao: campo('descricao') }, 'descricao', true, 1000);
    saida.nome_arquivo = _texto({ nome_arquivo: campo('nome_arquivo') }, 'nome_arquivo', true, 300);
    saida.caminho_drive = _texto({ caminho_drive: campo('caminho_drive') }, 'caminho_drive', false, 1000);
    var statusBruto = campo('status_documento');
    if (parcial && (statusBruto === undefined || statusBruto === null || statusBruto === '')) {
      saida.status_documento = String(atual.status_documento);
    } else {
      var status = String(statusBruto || 'Ativo').trim();
      if (STATUS_DOCUMENTO.indexOf(status) === -1) {
        throw _erroValidacao('Status de documento inválido: ' + status + ' (Inativo só nasce da inativação).', { campo: 'status_documento', dominio: STATUS_DOCUMENTO.slice() });
      }
      saida.status_documento = status;
    }
    saida.observacoes = _texto({ observacoes: campo('observacoes') }, 'observacoes', true, 2000);
    return saida;
  }

  /**
   * Cria um documento do dossiê (qualquer perfil com "criar":
   * Proprietário, Vendedor e Operacional). Não cria arquivo no
   * Drive: registra a referência documental que o dado traz.
   * dados: { titulo_documento, categoria_documento, tipo_arquivo,
   * modulo_relacionado, registro_relacionado_id, data_documento,
   * descricao, nome_arquivo, caminho_drive?, status_documento?,
   * observacoes, chave_idempotencia }.
   */
  function criarDocumento(sessao, dados) {
    registrarExtensaoF14();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var validados = _validarDadosDocumento(dados, false, null);

    var transacao = OBRAFLOW.Transacao.executar('CRIAR_DOCUMENTO', chave, function (ctx) {
      var agora = new Date();
      var registro = {
        documento_id: _proximoId(),
        titulo_documento: validados.titulo_documento,
        categoria_documento: validados.categoria_documento,
        tipo_arquivo: validados.tipo_arquivo,
        modulo_relacionado: validados.modulo_relacionado,
        registro_relacionado_id: validados.registro_relacionado_id,
        data_documento: validados.data_documento,
        descricao: validados.descricao,
        nome_arquivo: validados.nome_arquivo,
        caminho_drive: validados.caminho_drive || null,
        status_documento: validados.status_documento,
        observacoes: validados.observacoes,
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      };
      var inserido = OBRAFLOW.Db.inserir('Documentos', registro);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'DOCUMENTO_CRIADO',
        entidade: 'Documentos', registro_id: inserido.documento_id,
        valor_antes: null,
        valor_depois: { documento_id: inserido.documento_id, titulo_documento: inserido.titulo_documento, status_documento: inserido.status_documento },
        motivo: 'Documento criado na F14.',
        operacao_id: ctx.operacao_id
      });
      return { documento: _resumoDocumento(inserido), auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Documentos', registro_id: '', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Edita um documento (só Proprietário tem "editar" na matriz).
   * Documento Inativo é final e não é editável.
   */
  function editarDocumento(sessao, documentoId, dados) {
    registrarExtensaoF14();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = _texto({ documento_id: documentoId }, 'documento_id', true, 30);
    var atual = OBRAFLOW.Db.obterPorId('Documentos', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Documento não encontrado: ' + id, { campo: 'documento_id', valor: id });
    }
    if (String(atual.status_documento) === STATUS_INATIVO) {
      throw _erroValidacao('Documento Inativo é final e não é editável.', { campo: 'documento_id', valor: id });
    }
    var validados = _validarDadosDocumento(dados, true, atual);
    var agora = new Date();
    var atualizado = OBRAFLOW.Db.atualizar('Documentos', id, {
      titulo_documento: validados.titulo_documento,
      categoria_documento: validados.categoria_documento,
      tipo_arquivo: validados.tipo_arquivo,
      modulo_relacionado: validados.modulo_relacionado,
      registro_relacionado_id: validados.registro_relacionado_id,
      data_documento: validados.data_documento,
      descricao: validados.descricao,
      nome_arquivo: validados.nome_arquivo,
      caminho_drive: validados.caminho_drive || null,
      status_documento: validados.status_documento,
      observacoes: validados.observacoes,
      atualizado_em: agora, atualizado_por: sessao.usuario_id
    });
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'DOCUMENTO_EDITADO',
      entidade: 'Documentos', registro_id: id,
      valor_antes: { titulo_documento: atual.titulo_documento, status_documento: atual.status_documento },
      valor_depois: { titulo_documento: atualizado.titulo_documento, status_documento: atualizado.status_documento },
      motivo: 'Edição de documento na F14.',
      operacao_id: ''
    });
    _invalidarDashboard();
    return { documento: _resumoDocumento(atualizado) };
  }

  /**
   * Inativa um documento com motivo (exclusão lógica; ação
   * "excluir" da matriz — só Proprietário). Nunca apaga: vira
   * Inativo com o motivo nas observações e na auditoria.
   * dados: { motivo, chave_idempotencia }.
   */
  function inativarDocumento(sessao, documentoId, dados) {
    registrarExtensaoF14();
    _exigir(sessao, 'excluir');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var id = _texto({ documento_id: documentoId }, 'documento_id', true, 30);
    var documento = OBRAFLOW.Db.obterPorId('Documentos', id);
    if (!documento) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Documento não encontrado: ' + id, { campo: 'documento_id', valor: id });
    }
    if (String(documento.status_documento) === STATUS_INATIVO) {
      throw _erroValidacao('O documento já está Inativo: ' + id, { campo: 'documento_id', valor: id });
    }
    var motivo = _texto(dados, 'motivo', true, 500);

    var transacao = OBRAFLOW.Transacao.executar('INATIVAR_DOCUMENTO', chave, function (ctx) {
      var agora = new Date();
      var novasObservacoes = String(documento.observacoes || '') + ' [F14: inativado em ' +
        OBRAFLOW.Util.formatarDataIso(agora) + ' por ' + sessao.usuario_id + ': ' + motivo + ']';
      var atualizado = OBRAFLOW.Db.atualizar('Documentos', id, {
        status_documento: STATUS_INATIVO,
        observacoes: novasObservacoes,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'DOCUMENTO_INATIVADO',
        entidade: 'Documentos', registro_id: id,
        valor_antes: { documento_id: id, status_documento: documento.status_documento },
        valor_depois: { documento_id: id, status_documento: STATUS_INATIVO },
        motivo: motivo,
        operacao_id: ctx.operacao_id
      });
      return { documento: _resumoDocumento(atualizado), auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Documentos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Libera o DOC-000029 da quarentena (decisão de Hassán,
   * 2026-12-17): cria o documento em Documentos a partir do payload
   * de Quarentena_Migracao (registro_json intacto), com
   * registro_relacionado_id = USR-0002 (Mariana, responsável do
   * expediente — o campo real do esquema), e marca a quarentena
   * como RESOLVIDA sem apagar a linha. Auditado e idempotente:
   * repetir não duplica o documento nem reabre a quarentena.
   * Aceita sessão (exige "aprovar" — só Proprietário) ou null
   * (mesmo padrão do garantirFormasCanonicas).
   */
  function liberarDocumentoQuarentena(sessao) {
    registrarExtensaoF14();
    var usuarioId = '';
    if (sessao) {
      _exigir(sessao, 'aprovar');
      usuarioId = sessao.usuario_id;
    }
    var quarentena = _linhaQuarentenaDoc029();
    if (!quarentena) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Linha de quarentena do DOC-000029 não encontrada.', { campo: 'registro_id', valor: DOC_QUARENTENA_ID });
    }
    var existente = OBRAFLOW.Db.obterPorId('Documentos', DOC_QUARENTENA_ID);
    if (existente && String(quarentena.status_quarentena) === 'RESOLVIDA') {
      return {
        documento: _resumoDocumento(existente),
        quarentena: _resumoQuarentena(quarentena),
        responsavel: _vinculo(existente).responsavel,
        repetida: true,
        auditoria_registrada: false
      };
    }
    var payload = _payloadQuarentena(quarentena);
    if (!payload || String(payload.documento_id || '') !== DOC_QUARENTENA_ID) {
      throw _erroValidacao('O payload da quarentena não corresponde ao DOC-000029.', { campo: 'registro_json' });
    }
    var responsavel = OBRAFLOW.Db.obterPorId('Usuarios', RESPONSAVEL_DOC_QUARENTENA);
    if (!responsavel) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Responsável do expediente não encontrado: ' + RESPONSAVEL_DOC_QUARENTENA, { campo: 'registro_relacionado_id', valor: RESPONSAVEL_DOC_QUARENTENA });
    }
    if (String(payload.registro_relacionado_id || '') !== RESPONSAVEL_DOC_QUARENTENA) {
      throw _erroValidacao('O payload do DOC-000029 não aponta para o responsável USR-0002 (decisão de Hassán).', { campo: 'registro_relacionado_id', valor: String(payload.registro_relacionado_id || '') });
    }
    // Valida o payload contra os domínios reais antes de inserir.
    var validados = _validarDadosDocumento({
      titulo_documento: payload.titulo_documento,
      categoria_documento: payload.categoria_documento,
      tipo_arquivo: payload.tipo_arquivo,
      modulo_relacionado: payload.modulo_relacionado,
      registro_relacionado_id: payload.registro_relacionado_id,
      data_documento: payload.data_documento,
      descricao: payload.descricao,
      nome_arquivo: payload.nome_arquivo,
      caminho_drive: payload.caminho_drive || '',
      status_documento: payload.status_documento,
      observacoes: payload.observacoes
    }, false, null);

    var agora = new Date();
    var documento = existente;
    if (!documento) {
      var nota = ' [F14: liberado da Quarentena_Migracao (R060) por decisão de Hassán de 2026-12-17 — documento de empresa (Alvará Municipal fictício); responsável do expediente: USR-0002 (Mariana). Payload original preservado na quarentena.]';
      documento = OBRAFLOW.Db.inserir('Documentos', {
        documento_id: DOC_QUARENTENA_ID,
        titulo_documento: validados.titulo_documento,
        categoria_documento: validados.categoria_documento,
        tipo_arquivo: validados.tipo_arquivo,
        modulo_relacionado: validados.modulo_relacionado,
        registro_relacionado_id: RESPONSAVEL_DOC_QUARENTENA,
        data_documento: validados.data_documento,
        descricao: validados.descricao,
        nome_arquivo: validados.nome_arquivo,
        caminho_drive: validados.caminho_drive || null,
        status_documento: validados.status_documento,
        observacoes: String(validados.observacoes || '') + nota,
        criado_em: agora, criado_por: usuarioId || RESPONSAVEL_DOC_QUARENTENA,
        atualizado_em: agora, atualizado_por: usuarioId || RESPONSAVEL_DOC_QUARENTENA
      });
    }
    var quarentenaAtualizada = OBRAFLOW.Db.atualizar('Quarentena_Migracao', quarentena.quarentena_id, {
      status_quarentena: 'RESOLVIDA'
    });
    var auditoriaOk = _auditarSeguro({
      usuario_id: usuarioId, modulo: MODULO, operacao: 'DOCUMENTO_QUARENTENA_LIBERADO',
      entidade: 'Documentos', registro_id: DOC_QUARENTENA_ID,
      valor_antes: { quarentena_id: quarentena.quarentena_id, status_quarentena: quarentena.status_quarentena, em_documentos: !!existente },
      valor_depois: {
        documento_id: DOC_QUARENTENA_ID, status_documento: documento.status_documento,
        registro_relacionado_id: RESPONSAVEL_DOC_QUARENTENA, status_quarentena: 'RESOLVIDA'
      },
      motivo: 'Liberação do DOC-000029 na F14 (decisão de Hassán, 2026-12-17): documento de empresa com Mariana (USR-0002) responsável; payload e linha da quarentena preservados como rastro.',
      operacao_id: ''
    });
    _invalidarDashboard();
    return {
      documento: _resumoDocumento(documento),
      quarentena: _resumoQuarentena(quarentenaAtualizada),
      responsavel: _vinculo(documento).responsavel,
      repetida: false,
      auditoria_registrada: auditoriaOk
    };
  }

  // ---------- validação histórica ----------

  function _ehHistorico(id, limite) {
    var m = /^DOC-(\d+)$/.exec(String(id || ''));
    return !!m && parseInt(m[1], 10) >= 1 && parseInt(m[1], 10) <= limite;
  }

  /**
   * Valida documentos e quarentena sobre a base migrada:
   * - Antes da liberação F14: 31 documentos históricos válidos
   *   (DOC-000001..000032 exceto o 000029) + 1 linha de quarentena
   *   PENDENTE do DOC-000029 com o payload íntegro.
   * - Depois da liberação: 32 documentos (o DOC-000029 presente com
   *   o conteúdo do payload e responsável USR-0002) e a quarentena
   *   RESOLVIDA com o payload intacto (rastro conservado).
   * A função aceita os dois estados e relata em qual a base está
   * (campo liberado_f14); divergência é qualquer outro desvio.
   * Contagens históricas exatas (fonte arquivo 18, 32 físicos):
   * status — Arquivado 9, Validado (Simulação) 6, Vigente 5,
   * Conciliado 5, Aprovado 2, Ativo 2, Conferido 1,
   * Entregue / Arquivado 1, Pendente Reagendamento 1; categorias —
   * Financeiro 6, Compras/Vendas 4, demais 3; tipos — PDF 24,
   * XLSX 5, XML 2, PNG 1; caminho_drive vazio em todos.
   */
  function validarDocumentos() {
    registrarExtensaoF14();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var documentos = OBRAFLOW.Db.lerTabela('Documentos');
    var historicos = documentos.filter(function (d) { return _ehHistorico(d.documento_id, 32); });
    var doc29 = OBRAFLOW.Db.obterPorId('Documentos', DOC_QUARENTENA_ID);
    var quarentena = _linhaQuarentenaDoc029();
    var liberado = !!doc29;
    if (!quarentena) {
      divergir('QUARENTENA_AUSENTE', DOC_QUARENTENA_ID, 'linha em Quarentena_Migracao', 'ausente');
    }
    var payload = quarentena ? _payloadQuarentena(quarentena) : null;
    if (quarentena && (!payload || String(payload.documento_id || '') !== DOC_QUARENTENA_ID)) {
      divergir('QUARENTENA_PAYLOAD', DOC_QUARENTENA_ID, 'payload do DOC-000029', 'payload divergente/ilegível');
    }
    if (quarentena) {
      var statusEsperado = liberado ? 'RESOLVIDA' : 'PENDENTE';
      if (String(quarentena.status_quarentena) !== statusEsperado) {
        divergir('QUARENTENA_STATUS', DOC_QUARENTENA_ID, statusEsperado, String(quarentena.status_quarentena));
      }
      if (String(quarentena.motivo_codigo) !== 'FK_OBRIGATORIA_NAO_RESOLVIDA') {
        divergir('QUARENTENA_MOTIVO', DOC_QUARENTENA_ID, 'FK_OBRIGATORIA_NAO_RESOLVIDA', String(quarentena.motivo_codigo));
      }
    }
    var esperados = liberado ? 32 : 31;
    if (historicos.length !== esperados) {
      divergir('DOCUMENTOS_HISTORICOS', 'Documentos', esperados, historicos.length);
    }
    if (liberado && payload) {
      ['titulo_documento', 'categoria_documento', 'tipo_arquivo', 'modulo_relacionado', 'status_documento', 'nome_arquivo'].forEach(function (campo) {
        if (String(doc29[campo] || '') !== String(payload[campo] || '')) {
          divergir('DOC29_' + campo.toUpperCase(), DOC_QUARENTENA_ID, String(payload[campo] || ''), String(doc29[campo] || ''));
        }
      });
      if (String(doc29.registro_relacionado_id) !== RESPONSAVEL_DOC_QUARENTENA) {
        divergir('DOC29_RESPONSAVEL', DOC_QUARENTENA_ID, RESPONSAVEL_DOC_QUARENTENA, String(doc29.registro_relacionado_id));
      }
      if (_dataIso(doc29.data_documento) !== _dataIso(payload.data_documento)) {
        divergir('DOC29_DATA', DOC_QUARENTENA_ID, _dataIso(payload.data_documento), _dataIso(doc29.data_documento));
      }
    }
    var porStatus = {};
    var porCategoria = {};
    var porTipo = {};
    var comDrive = 0;
    historicos.forEach(function (d) {
      porStatus[String(d.status_documento)] = (porStatus[String(d.status_documento)] || 0) + 1;
      porCategoria[String(d.categoria_documento)] = (porCategoria[String(d.categoria_documento)] || 0) + 1;
      porTipo[String(d.tipo_arquivo)] = (porTipo[String(d.tipo_arquivo)] || 0) + 1;
      if (String(d.caminho_drive || '')) comDrive++;
    });
    if (liberado) {
      var esperadoStatus = { 'Arquivado': 9, 'Validado (Simulação)': 6, 'Vigente': 5, 'Conciliado': 5, 'Aprovado': 2, 'Ativo': 2, 'Conferido': 1, 'Entregue / Arquivado': 1, 'Pendente Reagendamento': 1 };
      Object.keys(esperadoStatus).forEach(function (st) {
        if ((porStatus[st] || 0) !== esperadoStatus[st]) divergir('STATUS_' + st, 'Documentos', esperadoStatus[st], porStatus[st] || 0);
      });
      if (comDrive !== 0) divergir('CAMINHO_DRIVE_HISTORICO', 'Documentos', 0, comDrive);
    }
    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        documentos_historicos: historicos.length,
        documentos_total: documentos.length,
        documentos_por_status_historico: porStatus,
        documentos_por_categoria_historico: porCategoria,
        documentos_por_tipo_historico: porTipo,
        documentos_com_caminho_drive_historico: comDrive,
        quarentena_doc000029_status: quarentena ? String(quarentena.status_quarentena) : null,
        quarentena_total: OBRAFLOW.Db.contar('Quarentena_Migracao'),
        liberado_f14: liberado
      }
    };
  }

  // ---------- upload de arquivo (Fase 7 v2.1) ----------

  var PASTA_DOCUMENTOS = 'ObraFlow — Documentos';
  var UPLOAD_TIPOS = {
    'application/pdf': 'PDF',
    'image/png': 'PNG',
    'image/jpeg': 'JPG',
    'image/jpg': 'JPG',
    'text/xml': 'XML',
    'application/xml': 'XML',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX'
  };
  var UPLOAD_MAX_BASE64 = 7000000; // ~5 MB de arquivo

  function _pastaDocumentos() {
    var pastas = DriveApp.getFoldersByName(PASTA_DOCUMENTOS);
    if (pastas.hasNext()) return pastas.next();
    return DriveApp.createFolder(PASTA_DOCUMENTOS);
  }

  function _idDriveDeCaminho(caminho) {
    var m = /\/d\/([A-Za-z0-9_-]{10,})/.exec(String(caminho || ''));
    return m ? m[1] : '';
  }

  /**
   * Recebe o arquivo de um documento (Fase 7): grava na pasta
   * "ObraFlow — Documentos" do Drive, liberado por link de
   * visualização, e atualiza o documento com o nome real e o link
   * real (nenhum link é inventado). Trocar o arquivo manda o
   * anterior para a lixeira. Exige "editar" em Documentos.
   * dados: { documento_id, nome_arquivo, mime_type, base64 }.
   */
  function salvarArquivoDocumento(sessao, dados) {
    registrarExtensaoF14();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(dados.documento_id, 'documento_id');
    var doc = OBRAFLOW.Db.obterPorId('Documentos', id);
    if (!doc) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Documento não encontrado: ' + id, { documento_id: id });
    }
    var tipoMime = String(dados.mime_type || '').toLowerCase();
    var tipoArquivo = UPLOAD_TIPOS[tipoMime];
    if (!tipoArquivo) {
      throw _erroValidacao('Tipo de arquivo não aceito. Envie PDF, PNG, JPG, XML, XLSX ou DOCX.', { campo: 'mime_type', valor: tipoMime });
    }
    var nomeOriginal = String(dados.nome_arquivo || 'arquivo').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'arquivo';
    var base64 = String(dados.base64 || '').replace(/\s+/g, '');
    if (!base64) throw _erroValidacao('Nenhum arquivo foi enviado.', { campo: 'base64' });
    if (base64.length > UPLOAD_MAX_BASE64) {
      throw _erroValidacao('O arquivo é grande demais (máximo de uns 5 MB).', { campo: 'base64' });
    }
    var bytes;
    try {
      bytes = Utilities.base64Decode(base64);
    } catch (e) {
      throw _erroValidacao('Não foi possível ler o arquivo enviado.', { campo: 'base64' });
    }
    var pasta = _pastaDocumentos();
    var arquivo = pasta.createFile(Utilities.newBlob(bytes, tipoMime, id + '_' + nomeOriginal));
    arquivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var link = 'https://drive.google.com/file/d/' + arquivo.getId() + '/view';
    var anteriorId = _idDriveDeCaminho(doc.caminho_drive);
    if (anteriorId && anteriorId !== arquivo.getId()) {
      try { DriveApp.getFileById(anteriorId).setTrashed(true); } catch (e2) { /* o registro novo vale */ }
    }
    OBRAFLOW.Db.atualizar('Documentos', id, {
      nome_arquivo: nomeOriginal,
      caminho_drive: link,
      tipo_arquivo: tipoArquivo,
      atualizado_em: new Date(),
      atualizado_por: sessao.usuario_id
    });
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'DOCUMENTO_ARQUIVO_ENVIADO',
      entidade: 'Documentos', registro_id: id,
      valor_depois: { nome_arquivo: nomeOriginal, tipo_arquivo: tipoArquivo, drive_id: arquivo.getId() },
      motivo: 'Arquivo enviado pelo Centro Documental (Fase 7 v2.1).'
    });
    _invalidarDashboard();
    return { documento_id: id, nome_arquivo: nomeOriginal, tipo_arquivo: tipoArquivo, caminho_drive: link, drive_id: arquivo.getId() };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    DOC_QUARENTENA_ID: DOC_QUARENTENA_ID,
    RESPONSAVEL_DOC_QUARENTENA: RESPONSAVEL_DOC_QUARENTENA,
    registrarExtensaoF14: registrarExtensaoF14,
    catalogo: catalogo,
    resumoDocumentos: resumoDocumentos,
    listarDocumentos: listarDocumentos,
    detalheDocumento: detalheDocumento,
    criarDocumento: criarDocumento,
    editarDocumento: editarDocumento,
    inativarDocumento: inativarDocumento,
    liberarDocumentoQuarentena: liberarDocumentoQuarentena,
    salvarArquivoDocumento: salvarArquivoDocumento,
    validarDocumentos: validarDocumentos
  };
})();
