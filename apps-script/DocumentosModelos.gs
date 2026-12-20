/**
 * ObraFlow — DocumentosModelos.gs (Fase 7 v2.1)
 *
 * Biblioteca de Modelos administrativos não-fiscais: os 6 modelos da
 * tela (cotação, ordem de compra, reposição, recibo, comprovante e
 * administrativo) deixam de ser só um texto na tela — o que a pessoa
 * preenche pode ser SALVO como rascunho na aba
 * Documentos_Modelos_Rascunhos e virar um PDF de verdade na pasta
 * "ObraFlow — Documentos" do Drive.
 *
 * - Salvar rascunho exige "criar" em Documentos (os dois perfis).
 * - O PDF é gerado de um Google Doc temporário (convertido e
 *   apagado em seguida); a linha guarda só o drive_pdf_id.
 * - Nenhum documento de modelo substitui documento fiscal oficial.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.DocumentosModelos = (function () {
  var TABELA = 'Documentos_Modelos_Rascunhos';
  var MODULO = 'Documentos';
  var MODULO_ID = 'MOD-15';
  var PASTA_DOCUMENTOS = 'ObraFlow — Documentos';
  var CONTEUDO_MAX = 30000;

  var TITULOS = {
    cotacao: 'Solicitação de Cotação',
    ordem_compra: 'Ordem de Compra Interna',
    reposicao: 'Solicitação de Reposição',
    recibo: 'Recibo Administrativo',
    comprovante: 'Comprovante Interno',
    administrativo: 'Documento Administrativo'
  };

  function registrar() {
    OBRAFLOW.Documentos.registrarExtensaoF14();
    OBRAFLOW.Db.criarTabelaSeAusente(TABELA);
    return { registrado: true };
  }

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _auditarSeguro(evento) {
    try {
      OBRAFLOW.Auditoria.registrarSucesso(evento);
      return true;
    } catch (e) {
      return false;
    }
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _pastaDocumentos() {
    var pastas = DriveApp.getFoldersByName(PASTA_DOCUMENTOS);
    if (pastas.hasNext()) return pastas.next();
    return DriveApp.createFolder(PASTA_DOCUMENTOS);
  }

  function _resumo(r) {
    return {
      rascunho_id: String(r.rascunho_id),
      tipo_modelo: String(r.tipo_modelo),
      titulo: String(r.titulo),
      entidade_tipo: String(r.entidade_tipo || ''),
      entidade_id: String(r.entidade_id || ''),
      drive_pdf_id: String(r.drive_pdf_id || ''),
      pdf_url: r.drive_pdf_id ? 'https://drive.google.com/file/d/' + r.drive_pdf_id + '/view' : '',
      criado_por: String(r.criado_por),
      criado_em: r.criado_em,
      status: String(r.status)
    };
  }

  /**
   * Salva o rascunho de um modelo preenchido.
   * dados: { tipo_modelo, titulo?, conteudo, entidade_tipo?, entidade_id? }
   */
  function salvar(sessao, dados) {
    registrar();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var tipo = String(dados.tipo_modelo || '');
    if (!TITULOS[tipo]) {
      throw _erroValidacao('Modelo desconhecido: ' + tipo, { campo: 'tipo_modelo', valor: tipo });
    }
    var conteudo = String(dados.conteudo || '');
    if (!conteudo.trim()) throw _erroValidacao('O texto do modelo está vazio.', { campo: 'conteudo' });
    if (conteudo.length > CONTEUDO_MAX) {
      throw _erroValidacao('O texto é longo demais (máximo de ' + CONTEUDO_MAX + ' caracteres).', { campo: 'conteudo' });
    }
    var titulo = String(dados.titulo || TITULOS[tipo]).slice(0, 200);
    var id = OBRAFLOW.Db.gerarProximoId(TABELA, 'RASC', 6);
    var registro = {
      rascunho_id: id,
      tipo_modelo: tipo,
      titulo: titulo,
      campos_json: JSON.stringify({ conteudo: conteudo }),
      entidade_tipo: String(dados.entidade_tipo || ''),
      entidade_id: String(dados.entidade_id || ''),
      drive_pdf_id: '',
      criado_por: sessao.usuario_id,
      criado_em: new Date(),
      status: 'Rascunho'
    };
    OBRAFLOW.Db.inserir(TABELA, registro);
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'DOCUMENTO_MODELO_SALVO',
      entidade: TABELA, registro_id: id,
      valor_depois: { tipo_modelo: tipo, titulo: titulo },
      motivo: 'Rascunho de modelo salvo pela Biblioteca de Modelos (Fase 7 v2.1).'
    });
    return _resumo(registro);
  }

  /** Lista os rascunhos mais recentes (até 50). */
  function listar(sessao) {
    registrar();
    _exigir(sessao, 'visualizar');
    var linhas = OBRAFLOW.Db.lerTabela(TABELA);
    linhas.sort(function (a, b) {
      return String(b.rascunho_id).localeCompare(String(a.rascunho_id));
    });
    return { itens: linhas.slice(0, 50).map(_resumo), total: linhas.length };
  }

  /**
   * Gera o PDF de um rascunho: monta um Google Doc temporário com o
   * título e o texto, converte para PDF na pasta de documentos,
   * apaga o temporário e anota o drive_pdf_id na linha.
   */
  function gerarPdf(sessao, rascunhoId) {
    registrar();
    _exigir(sessao, 'criar');
    var id = OBRAFLOW.Util.textoObrigatorio(rascunhoId, 'rascunho_id');
    var r = OBRAFLOW.Db.obterPorId(TABELA, id);
    if (!r) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Rascunho não encontrado: ' + id, { rascunho_id: id });
    }
    var conteudo = '';
    var campos = r.campos_json;
    if (typeof campos === 'string') {
      try { campos = JSON.parse(campos); } catch (e) { campos = null; }
    }
    if (campos && typeof campos === 'object') conteudo = String(campos.conteudo || '');
    if (!conteudo) throw _erroValidacao('O rascunho não tem texto para gerar o PDF.', { rascunho_id: id });

    var pasta = _pastaDocumentos();
    var docTemp = DocumentApp.create('ObraFlow — ' + String(r.titulo));
    try {
      var corpo = docTemp.getBody();
      corpo.setText(String(r.titulo) + '\n\n' + conteudo);
      docTemp.saveAndClose();
      var blobPdf = DriveApp.getFileById(docTemp.getId()).getAs('application/pdf');
      blobPdf.setName(String(r.titulo) + ' — ' + id + '.pdf');
      var arquivoPdf = pasta.createFile(blobPdf);
      arquivoPdf.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      OBRAFLOW.Db.atualizar(TABELA, id, { drive_pdf_id: arquivoPdf.getId(), status: 'PDF gerado' });
      _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'DOCUMENTO_MODELO_PDF',
        entidade: TABELA, registro_id: id,
        valor_depois: { drive_pdf_id: arquivoPdf.getId() },
        motivo: 'PDF gerado a partir do rascunho (Fase 7 v2.1).'
      });
      var saida = _resumo(OBRAFLOW.Db.obterPorId(TABELA, id));
      return saida;
    } finally {
      try { DriveApp.getFileById(docTemp.getId()).setTrashed(true); } catch (e2) { /* temporário some */ }
    }
  }

  return {
    TABELA: TABELA,
    registrar: registrar,
    salvar: salvar,
    listar: listar,
    gerarPdf: gerarPdf
  };
})();
