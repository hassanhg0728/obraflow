/**
 * ObraFlow — ApiF20.gs (Fase 7 v2.1)
 *
 * Fronteira da API do Centro Documental e da Biblioteca de Modelos:
 * - api_documentoUploadArquivo: envia o arquivo real de um documento
 *   para o Drive (exige "editar" em Documentos, no serviço);
 * - api_documentoModeloSalvar: salva o rascunho de um modelo
 *   preenchido (exige "criar");
 * - api_documentoModelosListar: lista os rascunhos salvos;
 * - api_documentoModeloPdf: gera o PDF de um rascunho no Drive.
 * Sessão obrigatória; as permissões vivem nos serviços.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.ApiF20 = (function () {
  var META = { fase: 'FASE7_V21', modulo: 'Documentos' };

  function _executar(operacao, acao) {
    try {
      OBRAFLOW.SchemaDominio.registrar();
      OBRAFLOW.Permissoes.registrarExtensaoF03();
      OBRAFLOW.Documentos.registrarExtensaoF14();
      // Envelope canônico da F01 (Api.sucesso serializa os dados —
      // datas viram texto; devolver o objeto cru quebra o retorno
      // da chamada e a tela lê como erro, mesmo com o trabalho feito).
      return OBRAFLOW.Api.sucesso(acao(), { operacao: operacao, fase: META.fase });
    } catch (e) {
      return OBRAFLOW.Api.erroDeExcecao(e, { operacao: operacao, fase: META.fase });
    }
  }

  function _sessao(parametros) {
    return OBRAFLOW.Auth.validarSessao(parametros.token);
  }

  function uploadArquivo(parametros) {
    var sessao = _sessao(parametros);
    return OBRAFLOW.Documentos.salvarArquivoDocumento(sessao, {
      documento_id: parametros.documento_id,
      nome_arquivo: parametros.nome_arquivo,
      mime_type: parametros.mime_type,
      base64: parametros.base64 || parametros.conteudo_base64
    });
  }

  function modeloSalvar(parametros) {
    var sessao = _sessao(parametros);
    return OBRAFLOW.DocumentosModelos.salvar(sessao, {
      tipo_modelo: parametros.tipo_modelo,
      titulo: parametros.titulo,
      conteudo: parametros.conteudo || parametros.conteudo_campos,
      entidade_tipo: parametros.entidade_tipo,
      entidade_id: parametros.entidade_id
    });
  }

  function modelosListar(parametros) {
    var sessao = _sessao(parametros);
    return OBRAFLOW.DocumentosModelos.listar(sessao);
  }

  function modeloPdf(parametros) {
    var sessao = _sessao(parametros);
    return OBRAFLOW.DocumentosModelos.gerarPdf(sessao, parametros.rascunho_id);
  }

  return {
    META: META,
    executar: _executar,
    uploadArquivo: uploadArquivo,
    modeloSalvar: modeloSalvar,
    modelosListar: modelosListar,
    modeloPdf: modeloPdf
  };
})();

function api_documentoUploadArquivo(parametros) {
  return OBRAFLOW.ApiF20.executar('documentos.uploadArquivo', function () { return OBRAFLOW.ApiF20.uploadArquivo(parametros || {}); });
}

function api_documentoModeloSalvar(parametros) {
  return OBRAFLOW.ApiF20.executar('documentos.modeloSalvar', function () { return OBRAFLOW.ApiF20.modeloSalvar(parametros || {}); });
}

function api_documentoModelosListar(parametros) {
  return OBRAFLOW.ApiF20.executar('documentos.modelosListar', function () { return OBRAFLOW.ApiF20.modelosListar(parametros || {}); });
}

function api_documentoModeloPdf(parametros) {
  return OBRAFLOW.ApiF20.executar('documentos.modeloPdf', function () { return OBRAFLOW.ApiF20.modeloPdf(parametros || {}); });
}
