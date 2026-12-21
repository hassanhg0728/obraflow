/**
 * ObraFlow — Config.gs
 *
 * Responsabilidade: ler configurações do ambiente a partir de Script Properties,
 * expor constantes gerais e tratar propriedades ausentes com erro claro.
 *
 * Regras da ARQ-01 aplicadas:
 * - Nenhum ID de planilha, token ou credencial fica fixo no código.
 * - Ambientes dev, teste e produção usam o mesmo código; muda apenas a configuração.
 * - A planilha central ObraFlow_DB é identificada por OBRAFLOW_DB_SPREADSHEET_ID.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Config = (function () {
  var PROPRIEDADES = {
    AMBIENTE: 'OBRAFLOW_AMBIENTE',
    DB_SPREADSHEET_ID: 'OBRAFLOW_DB_SPREADSHEET_ID',
    DB_NOME: 'OBRAFLOW_DB_NOME',
    DRIVE_FOLDER_ID: 'OBRAFLOW_DRIVE_FOLDER_ID',
    LOCK_TIMEOUT_MS: 'OBRAFLOW_LOCK_TIMEOUT_MS',
    OPERACAO_LIMITE_PROCESSANDO_MS: 'OBRAFLOW_OPERACAO_LIMITE_PROCESSANDO_MS'
  };

  var AMBIENTES_VALIDOS = ['dev', 'teste', 'producao'];

  function _propriedades() {
    return PropertiesService.getScriptProperties();
  }

  function obterPropriedade(nome, obrigatoria, valorPadrao) {
    var valor = _propriedades().getProperty(nome);
    if (valor === null || valor === undefined || String(valor).trim() === '') {
      if (obrigatoria) {
        throw OBRAFLOW.Util.criarErro(
          'CONFIG_AUSENTE',
          'A Script Property obrigatória "' + nome + '" não foi definida.',
          {
            propriedade: nome,
            instrucao: 'No editor do Apps Script, abra Configurações do projeto > Propriedades do script e defina "' + nome + '". Consulte docs/CONFIGURACOES.md.'
          }
        );
      }
      return valorPadrao === undefined ? null : valorPadrao;
    }
    return String(valor).trim();
  }

  function definirPropriedade(nome, valor) {
    if (!nome || String(nome).trim() === '') {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O nome da Script Property é obrigatório.', { campo: 'nome' });
    }
    _propriedades().setProperty(String(nome), String(valor));
    return true;
  }

  function removerPropriedade(nome) {
    _propriedades().deleteProperty(String(nome));
    return true;
  }

  function ambiente() {
    var valor = obterPropriedade(PROPRIEDADES.AMBIENTE, false, 'dev');
    valor = String(valor).trim().toLowerCase();
    if (AMBIENTES_VALIDOS.indexOf(valor) === -1) {
      throw OBRAFLOW.Util.criarErro(
        'CONFIG_INVALIDA',
        'Ambiente inválido: "' + valor + '". Valores aceitos: dev, teste, producao.',
        { propriedade: PROPRIEDADES.AMBIENTE, valor: valor }
      );
    }
    return valor;
  }

  function nomeBanco() {
    return obterPropriedade(PROPRIEDADES.DB_NOME, false, 'ObraFlow_DB');
  }

  function obterIdPlanilha(obrigatorio) {
    return obterPropriedade(PROPRIEDADES.DB_SPREADSHEET_ID, !!obrigatorio, null);
  }

  function definirIdPlanilha(idPlanilha) {
    if (!idPlanilha || String(idPlanilha).trim() === '') {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O ID da planilha central é obrigatório.', { campo: 'idPlanilha' });
    }
    return definirPropriedade(PROPRIEDADES.DB_SPREADSHEET_ID, String(idPlanilha).trim());
  }

  function obterIdPastaDrive() {
    return obterPropriedade(PROPRIEDADES.DRIVE_FOLDER_ID, false, null);
  }

  function _numeroPositivoDaPropriedade(nome, padrao) {
    var bruto = obterPropriedade(nome, false, null);
    if (bruto === null) {
      return padrao;
    }
    var numero = Number(bruto);
    if (!isFinite(numero) || numero <= 0) {
      throw OBRAFLOW.Util.criarErro(
        'CONFIG_INVALIDA',
        'A Script Property "' + nome + '" deve conter um número positivo.',
        { propriedade: nome, valor: bruto }
      );
    }
    return Math.floor(numero);
  }

  function obterTimeoutLockMs() {
    return _numeroPositivoDaPropriedade(PROPRIEDADES.LOCK_TIMEOUT_MS, 10000);
  }

  function obterLimiteProcessandoMs() {
    return _numeroPositivoDaPropriedade(PROPRIEDADES.OPERACAO_LIMITE_PROCESSANDO_MS, 5 * 60 * 1000);
  }

  function validarConfiguracao(opcoes) {
    opcoes = opcoes || {};
    var erros = [];
    var avisos = [];

    try {
      ambiente();
    } catch (e) {
      erros.push({ codigo: e.codigo || 'CONFIG_INVALIDA', mensagem: e.message, detalhes: e.detalhes || {} });
    }

    var idPlanilha = null;
    try {
      idPlanilha = obterIdPlanilha(false);
    } catch (e2) {
      erros.push({ codigo: e2.codigo || 'CONFIG_INVALIDA', mensagem: e2.message, detalhes: e2.detalhes || {} });
    }

    if (!idPlanilha) {
      var item = {
        codigo: 'CONFIG_AUSENTE',
        mensagem: 'A planilha central ainda não foi criada ou a propriedade OBRAFLOW_DB_SPREADSHEET_ID não foi definida.',
        detalhes: { propriedade: PROPRIEDADES.DB_SPREADSHEET_ID, instrucao: 'Configure a propriedade OBRAFLOW_DB_SPREADSHEET_ID nas Propriedades do Script.' }
      };
      if (opcoes.exigirBanco) {
        erros.push(item);
      } else {
        avisos.push(item);
      }
    }

    try {
      obterTimeoutLockMs();
      obterLimiteProcessandoMs();
    } catch (e3) {
      erros.push({ codigo: e3.codigo || 'CONFIG_INVALIDA', mensagem: e3.message, detalhes: e3.detalhes || {} });
    }

    return {
      valido: erros.length === 0,
      ambiente: erros.length === 0 ? ambiente() : null,
      banco_configurado: !!idPlanilha,
      erros: erros,
      avisos: avisos
    };
  }

  function resumoPublico() {
    var validacao = validarConfiguracao({ exigirBanco: false });
    return {
      sistema: 'ObraFlow',
      versao: '2.7.13',
      ambiente: validacao.ambiente || 'dev',
      banco_configurado: validacao.banco_configurado,
      nome_banco: nomeBanco(),
      configuracao_valida: validacao.valido,
      avisos: validacao.avisos
    };
  }

  return {
    VERSAO: '2.7.13',
    NOME_SISTEMA: 'ObraFlow',
    EMPRESA_DEMONSTRATIVA: 'Casa Forte Materiais de Construção',
    TIMEZONE: 'America/Sao_Paulo',
    PROPRIEDADES: PROPRIEDADES,
    AMBIENTES_VALIDOS: AMBIENTES_VALIDOS.slice(),
    obterPropriedade: obterPropriedade,
    definirPropriedade: definirPropriedade,
    removerPropriedade: removerPropriedade,
    ambiente: ambiente,
    nomeBanco: nomeBanco,
    obterIdPlanilha: obterIdPlanilha,
    definirIdPlanilha: definirIdPlanilha,
    obterIdPastaDrive: obterIdPastaDrive,
    obterTimeoutLockMs: obterTimeoutLockMs,
    obterLimiteProcessandoMs: obterLimiteProcessandoMs,
    validarConfiguracao: validarConfiguracao,
    resumoPublico: resumoPublico
  };
})();
