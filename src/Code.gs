/**
 * ObraFlow — Code.gs
 *
 * Entrada principal da aplicação web. Este arquivo não contém regra de negócio:
 * apenas serve o Index.html e inclui os arquivos HTML permitidos (Estilos e Scripts).
 */
var OBRAFLOW = OBRAFLOW || {};

function doGet() {
  var template = HtmlService.createTemplateFromFile('Index');
  template.versao = OBRAFLOW.Config.VERSAO;
  template.ambiente = OBRAFLOW.Config.ambiente();
  template.nomeSistema = OBRAFLOW.Config.NOME_SISTEMA;
  return template.evaluate()
    .setTitle('ObraFlow')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(nomeArquivo) {
  var permitidos = ['Estilos', 'Scripts'];
  if (permitidos.indexOf(nomeArquivo) === -1) {
    throw new Error('Arquivo HTML não permitido para inclusão: ' + nomeArquivo);
  }
  return HtmlService.createHtmlOutputFromFile(nomeArquivo).getContent();
}

