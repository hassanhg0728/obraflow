/**
 * ObraFlow — Db.gs
 *
 * Responsabilidade: camada única de acesso ao Google Sheets.
 *
 * Regra obrigatória da ARQ-01: nenhum outro módulo usa SpreadsheetApp para dados.
 * Toda leitura/escrita passa por este arquivo, sempre em lote (getValues/setValues).
 *
 * Limitações reais: o Google Sheets não oferece transações ACID nem impõe chaves
 * estrangeiras. A integridade é garantida pela validação prévia, pelo lock de
 * Transacao.gs, pela tabela Operacoes e pela auditoria.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Db = (function () {
  var _planilhaCache = null;
  var _cacheTabelas = {};

  function limparCache() {
    _planilhaCache = null;
    _cacheTabelas = {};
  }

  function _invalidarTabela(nomeTabela) {
    delete _cacheTabelas[nomeTabela];
  }

  function obterPlanilhaBanco() {
    if (_planilhaCache) return _planilhaCache;
    var id = OBRAFLOW.Config.obterIdPlanilha(true);
    try {
      _planilhaCache = SpreadsheetApp.openById(id);
    } catch (e) {
      throw OBRAFLOW.Util.criarErro(
        'CONFIG_INVALIDA',
        'Não foi possível abrir a planilha central configurada em OBRAFLOW_DB_SPREADSHEET_ID.',
        { propriedade: OBRAFLOW.Config.PROPRIEDADES.DB_SPREADSHEET_ID, causa: e.message }
      );
    }
    return _planilhaCache;
  }

  function criarPlanilhaBancoSeAusente(opcoes) {
    opcoes = opcoes || {};
    var idExistente = OBRAFLOW.Config.obterIdPlanilha(false);
    if (idExistente) {
      var existente = obterPlanilhaBanco();
      return { planilha: existente, id: existente.getId(), nome: existente.getName(), criada: false };
    }

    var nome = opcoes.nome || OBRAFLOW.Config.nomeBanco();
    var planilha = SpreadsheetApp.create(nome);
    var id = planilha.getId();
    OBRAFLOW.Config.definirIdPlanilha(id);
    _planilhaCache = planilha;

    var idPasta = opcoes.idPastaDrive || OBRAFLOW.Config.obterIdPastaDrive();
    if (idPasta) {
      try {
        var pasta = DriveApp.getFolderById(idPasta);
        DriveApp.getFileById(id).moveTo(pasta);
      } catch (e) {
        throw OBRAFLOW.Util.criarErro(
          'CONFIG_INVALIDA',
          'A planilha central foi criada, mas não foi possível movê-la para a pasta configurada em OBRAFLOW_DRIVE_FOLDER_ID. Verifique o ID da pasta e o escopo OAuth drive.file.',
          { propriedade: OBRAFLOW.Config.PROPRIEDADES.DRIVE_FOLDER_ID, causa: e.message }
        );
      }
    }

    return { planilha: planilha, id: id, nome: planilha.getName(), criada: true };
  }

  function _obterAba(nomeTabela, criar) {
    var planilha = obterPlanilhaBanco();
    var aba = planilha.getSheetByName(nomeTabela);
    if (!aba && criar) {
      aba = planilha.insertSheet(nomeTabela);
    }
    return aba;
  }

  function existeTabela(nomeTabela) {
    OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (!OBRAFLOW.Config.obterIdPlanilha(false)) return false;
    return !!_obterAba(nomeTabela, false);
  }

  function _definirCabecalhos(aba, cabecalhos) {
    aba.getRange(1, 1, 1, cabecalhos.length).setValues([cabecalhos]);
    if (typeof aba.setFrozenRows === 'function') aba.setFrozenRows(1);
    if (typeof aba.setColumnWidth === 'function') {
      for (var i = 0; i < cabecalhos.length; i++) {
        aba.setColumnWidth(i + 1, Math.max(120, Math.min(260, cabecalhos[i].length * 10)));
      }
    }
  }

  function criarTabelaSeAusente(nomeTabela) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    var cabecalhos = OBRAFLOW.Schema.cabecalhos(nomeTabela);
    var aba = _obterAba(nomeTabela, false);
    var criada = false;

    if (!aba) {
      aba = _obterAba(nomeTabela, true);
      _definirCabecalhos(aba, cabecalhos);
      criada = true;
    } else if (aba.getLastRow() === 0) {
      _definirCabecalhos(aba, cabecalhos);
    } else {
      validarCabecalhos(nomeTabela);
    }

    _invalidarTabela(nomeTabela);
    return { nome: definicao.nome, criada: criada, cabecalhos: cabecalhos.slice() };
  }

  function validarCabecalhos(nomeTabela) {
    var esperado = OBRAFLOW.Schema.cabecalhos(nomeTabela);
    var aba = _obterAba(nomeTabela, false);
    if (!aba) {
      throw OBRAFLOW.Util.criarErro('TABELA_AUSENTE', 'A tabela "' + nomeTabela + '" não existe na planilha central.', { tabela: nomeTabela });
    }
    var ultimaColuna = Math.max(aba.getLastColumn(), esperado.length);
    var encontradoBruto = aba.getRange(1, 1, 1, ultimaColuna).getValues()[0] || [];
    var encontrado = [];
    for (var i = 0; i < esperado.length; i++) {
      encontrado.push(encontradoBruto[i] === null || encontradoBruto[i] === undefined ? '' : String(encontradoBruto[i]).trim());
    }
    var extras = [];
    for (var j = esperado.length; j < encontradoBruto.length; j++) {
      var extra = encontradoBruto[j] === null || encontradoBruto[j] === undefined ? '' : String(encontradoBruto[j]).trim();
      if (extra !== '') extras.push(extra);
    }
    if (!OBRAFLOW.Util.igualProfundo(encontrado, esperado) || extras.length > 0) {
      throw OBRAFLOW.Util.criarErro(
        'CABECALHO_INVALIDO',
        'Os cabeçalhos da tabela "' + nomeTabela + '" divergem do schema.',
        { tabela: nomeTabela, esperado: esperado, encontrado: encontrado, colunas_extras: extras }
      );
    }
    return true;
  }

  function _converterDaCelula(campo, valor) {
    if (valor === '' || valor === null || valor === undefined) {
      return campo.tipo === 'texto' ? '' : null;
    }
    if (campo.tipo === 'data') {
      return OBRAFLOW.Util.normalizarData(valor, campo.nome);
    }
    if (campo.tipo === 'data_hora') {
      return OBRAFLOW.Util.dataHora(valor, campo.nome);
    }
    if (campo.tipo === 'inteiro' || campo.tipo === 'decimal') {
      var numero = OBRAFLOW.Util.converterNumero(valor);
      return isFinite(numero) ? numero : null;
    }
    if (campo.tipo === 'booleano') {
      if (typeof valor === 'boolean') return valor;
      var textoBool = String(valor).trim().toLowerCase();
      if (textoBool === 'true' || textoBool === 'sim' || textoBool === '1') return true;
      if (textoBool === 'false' || textoBool === 'nao' || textoBool === 'não' || textoBool === '0') return false;
      return null;
    }
    if (campo.tipo === 'json') {
      if (typeof valor === 'string') {
        try { return JSON.parse(valor); } catch (e) { return valor; }
      }
      return valor;
    }
    return String(valor);
  }

  // Limite do Google Sheets: 50.000 caracteres por célula. A guarda abaixo
  // falha ANTES da escrita, com erro codificado e identificável, em vez de
  // deixar o serviço lançar uma exceção opaca que pode aflorar numa leitura
  // posterior (flush de escrita pendente) e mascarar o erro original.
  var LIMITE_CARACTERES_CELULA = 49900;

  function _converterParaCelula(campo, valor, nomeTabela) {
    if (valor === null || valor === undefined) return '';
    var convertido;
    if (campo.tipo === 'json') {
      convertido = typeof valor === 'string' ? valor : JSON.stringify(OBRAFLOW.Util.serializar(valor));
    } else if (campo.tipo === 'data' || campo.tipo === 'data_hora') {
      return valor instanceof Date ? valor : OBRAFLOW.Util.dataHora(valor, campo.nome);
    } else if (campo.tipo === 'inteiro' || campo.tipo === 'decimal') {
      return OBRAFLOW.Util.numeroObrigatorio(valor, campo.nome);
    } else if (campo.tipo === 'booleano') {
      return !!valor;
    } else {
      convertido = String(valor);
    }
    if (convertido.length > LIMITE_CARACTERES_CELULA) {
      throw OBRAFLOW.Util.criarErro(
        'VALOR_EXCEDE_LIMITE_CELULA',
        'O valor do campo "' + campo.nome + '" da tabela "' + (nomeTabela || '?') + '" possui ' + convertido.length + ' caracteres e excede o limite de 50.000 por célula do Google Sheets. Persista o conteúdo íntegro em arquivo (Db.salvarArquivoTexto) e grave apenas a referência.',
        { tabela: nomeTabela || null, campo: campo.nome, comprimento: convertido.length, limite: LIMITE_CARACTERES_CELULA }
      );
    }
    return convertido;
  }

  function _linhaVazia(linha) {
    for (var i = 0; i < linha.length; i++) {
      if (linha[i] !== '' && linha[i] !== null && linha[i] !== undefined) return false;
    }
    return true;
  }

  function _lerRegistros(nomeTabela) {
    if (_cacheTabelas[nomeTabela]) return _cacheTabelas[nomeTabela];

    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    validarCabecalhos(nomeTabela);
    var aba = _obterAba(nomeTabela, false);
    var valores = aba.getDataRange().getValues();
    var registros = [];
    var indicePorId = {};

    for (var r = 1; r < valores.length; r++) {
      var linha = valores[r];
      if (_linhaVazia(linha)) continue;
      var registro = {};
      for (var c = 0; c < definicao.campos.length; c++) {
        var campo = definicao.campos[c];
        registro[campo.nome] = _converterDaCelula(campo, linha[c]);
      }
      registros.push(registro);
      var pk = registro[definicao.pk];
      if (pk !== null && pk !== undefined && String(pk) !== '') {
        indicePorId[String(pk)] = registro;
      }
    }

    var pacote = { registros: registros, indicePorId: indicePorId };
    _cacheTabelas[nomeTabela] = pacote;
    return pacote;
  }

  function lerTabela(nomeTabela) {
    var pacote = _lerRegistros(nomeTabela);
    return OBRAFLOW.Util.clonarProfundo(pacote.registros);
  }

  function contar(nomeTabela) {
    return _lerRegistros(nomeTabela).registros.length;
  }

  function obterPorId(nomeTabela, id) {
    if (OBRAFLOW.Util.ehVazio(id)) return null;
    var pacote = _lerRegistros(nomeTabela);
    var registro = pacote.indicePorId[String(id)];
    return registro ? OBRAFLOW.Util.clonarProfundo(registro) : null;
  }

  function existeId(nomeTabela, id) {
    return obterPorId(nomeTabela, id) !== null;
  }

  function _validarValorCampo(campo, valor) {
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (campo.obrigatorio) {
        throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O campo obrigatório "' + campo.nome + '" não foi informado.', { campo: campo.nome });
      }
      return campo.tipo === 'texto' ? '' : null;
    }

    if (campo.tipo === 'texto') {
      if (typeof valor === 'object') {
        throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O campo "' + campo.nome + '" deve ser texto.', { campo: campo.nome });
      }
      valor = String(valor);
    } else if (campo.tipo === 'inteiro') {
      var inteiro = OBRAFLOW.Util.numeroObrigatorio(valor, campo.nome);
      if (Math.floor(inteiro) !== inteiro) {
        throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O campo "' + campo.nome + '" deve ser um número inteiro.', { campo: campo.nome, valor: valor });
      }
      valor = inteiro;
    } else if (campo.tipo === 'decimal') {
      valor = OBRAFLOW.Util.numeroObrigatorio(valor, campo.nome);
    } else if (campo.tipo === 'data') {
      valor = OBRAFLOW.Util.normalizarData(valor, campo.nome);
    } else if (campo.tipo === 'data_hora') {
      valor = OBRAFLOW.Util.dataHora(valor, campo.nome);
    } else if (campo.tipo === 'booleano') {
      if (typeof valor !== 'boolean') {
        var convertido = _converterDaCelula(campo, valor);
        if (convertido === null) {
          throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O campo "' + campo.nome + '" deve ser booleano.', { campo: campo.nome, valor: valor });
        }
        valor = convertido;
      }
    } else if (campo.tipo === 'json') {
      if (typeof valor === 'string') {
        try { valor = JSON.parse(valor); } catch (e) {
          throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O campo "' + campo.nome + '" contém JSON inválido.', { campo: campo.nome });
        }
      }
    }

    if (campo.dominio && campo.dominio.indexOf(valor) === -1) {
      throw OBRAFLOW.Util.criarErro(
        'VALIDACAO',
        'O campo "' + campo.nome + '" possui valor fora do domínio permitido.',
        { campo: campo.nome, valor: valor, dominio: campo.dominio.slice() }
      );
    }
    return valor;
  }

  function _prepararRegistro(nomeTabela, registro, registroAtual) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (!OBRAFLOW.Util.ehObjeto(registro)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O registro da tabela "' + nomeTabela + '" deve ser um objeto.', { tabela: nomeTabela });
    }

    var camposValidos = {};
    definicao.campos.forEach(function (campo) { camposValidos[campo.nome] = true; });
    Object.keys(registro).forEach(function (chave) {
      if (!camposValidos[chave]) {
        throw OBRAFLOW.Util.criarErro(
          'VALIDACAO',
          'O campo "' + chave + '" não existe no schema da tabela "' + nomeTabela + '".',
          { tabela: nomeTabela, campo: chave }
        );
      }
    });

    var preparado = {};
    definicao.campos.forEach(function (campo) {
      var valor = registro[campo.nome];
      if (valor === undefined && registroAtual) valor = registroAtual[campo.nome];
      preparado[campo.nome] = _validarValorCampo(campo, valor);
    });
    return preparado;
  }

  function _registroParaLinha(nomeTabela, registro) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    return definicao.campos.map(function (campo) {
      return _converterParaCelula(campo, registro[campo.nome], nomeTabela);
    });
  }

  function inserir(nomeTabela, registro) {
    var resultado = inserirLote(nomeTabela, [registro]);
    return resultado[0];
  }

  function atualizarLote(nomeTabela, atualizacoes) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (!Array.isArray(atualizacoes)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A atualização em lote exige uma lista.', { tabela: nomeTabela });
    }
    if (atualizacoes.length === 0) return [];
    validarCabecalhos(nomeTabela);
    var aba = _obterAba(nomeTabela, false);
    var valores = aba.getDataRange().getValues();
    var indicePk = -1;
    definicao.campos.forEach(function (campo, i) { if (campo.nome === definicao.pk) indicePk = i; });
    var linhaPorId = {};
    for (var r = 1; r < valores.length; r++) {
      var pkValor = valores[r][indicePk];
      if (pkValor !== null && pkValor !== undefined && String(pkValor) !== '') linhaPorId[String(pkValor)] = r + 1;
    }
    var preparados = atualizacoes.map(function (item) {
      var numeroLinha = linhaPorId[String(item.id)];
      if (!numeroLinha) {
        throw OBRAFLOW.Util.criarErro('NAO_ENCONTRADO', 'Registro não encontrado em ' + nomeTabela + ': ' + item.id, { tabela: nomeTabela, id: item.id });
      }
      if (item.alteracoes[definicao.pk] !== undefined && String(item.alteracoes[definicao.pk]) !== String(item.id)) {
        throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A chave primária não pode ser alterada.', { tabela: nomeTabela, campo: definicao.pk });
      }
      var atual = {};
      definicao.campos.forEach(function (campo, c) { atual[campo.nome] = _converterDaCelula(campo, valores[numeroLinha - 1][c]); });
      return { numeroLinha: numeroLinha, registro: _prepararRegistro(nomeTabela, item.alteracoes, atual) };
    });
    preparados.sort(function (a, b) { return a.numeroLinha - b.numeroLinha; });
    var i = 0;
    while (i < preparados.length) {
      var j = i;
      while (j + 1 < preparados.length && preparados[j + 1].numeroLinha === preparados[j].numeroLinha + 1) j++;
      var bloco = preparados.slice(i, j + 1).map(function (p) { return _registroParaLinha(nomeTabela, p.registro); });
      aba.getRange(preparados[i].numeroLinha, 1, bloco.length, definicao.campos.length).setValues(bloco);
      i = j + 1;
    }
    _invalidarTabela(nomeTabela);
    return preparados.map(function (p) { return OBRAFLOW.Util.clonarProfundo(p.registro); });
  }

  function inserirLote(nomeTabela, registros) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (!Array.isArray(registros)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A inserção em lote exige uma lista de registros.', { tabela: nomeTabela });
    }
    if (registros.length === 0) return [];

    validarCabecalhos(nomeTabela);
    var preparados = registros.map(function (registro) { return _prepararRegistro(nomeTabela, registro, null); });

    var idsNoLote = {};
    var pacote = _lerRegistros(nomeTabela);
    preparados.forEach(function (registro) {
      var id = String(registro[definicao.pk]);
      if (idsNoLote[id]) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_DUPLICADO', 'ID duplicado dentro do lote: ' + id, { tabela: nomeTabela, id: id });
      }
      idsNoLote[id] = true;
      if (pacote.indicePorId[id]) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_DUPLICADO', 'Já existe registro com o ID ' + id + ' em ' + nomeTabela + '.', { tabela: nomeTabela, id: id });
      }
    });

    var aba = _obterAba(nomeTabela, false);
    var primeiraLinha = aba.getLastRow() + 1;
    var linhas = preparados.map(function (registro) { return _registroParaLinha(nomeTabela, registro); });
    aba.getRange(primeiraLinha, 1, linhas.length, definicao.campos.length).setValues(linhas);
    _invalidarTabela(nomeTabela);
    return OBRAFLOW.Util.clonarProfundo(preparados);
  }

  function _localizarLinhaPorId(nomeTabela, id) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    validarCabecalhos(nomeTabela);
    var aba = _obterAba(nomeTabela, false);
    var valores = aba.getDataRange().getValues();
    var indicePk = -1;
    definicao.campos.forEach(function (campo, i) { if (campo.nome === definicao.pk) indicePk = i; });

    for (var r = 1; r < valores.length; r++) {
      if (String(valores[r][indicePk]) === String(id)) {
        var registro = {};
        for (var c = 0; c < definicao.campos.length; c++) {
          registro[definicao.campos[c].nome] = _converterDaCelula(definicao.campos[c], valores[r][c]);
        }
        return { numeroLinha: r + 1, registro: registro };
      }
    }
    return null;
  }

  function atualizar(nomeTabela, id, alteracoes) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (!OBRAFLOW.Util.ehObjeto(alteracoes)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'As alterações devem ser informadas em um objeto.', { tabela: nomeTabela });
    }
    if (alteracoes[definicao.pk] !== undefined && String(alteracoes[definicao.pk]) !== String(id)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A chave primária não pode ser alterada.', { tabela: nomeTabela, campo: definicao.pk });
    }

    var localizado = _localizarLinhaPorId(nomeTabela, id);
    if (!localizado) {
      throw OBRAFLOW.Util.criarErro('NAO_ENCONTRADO', 'Registro não encontrado em ' + nomeTabela + ': ' + id, { tabela: nomeTabela, id: id });
    }

    var preparado = _prepararRegistro(nomeTabela, alteracoes, localizado.registro);
    var aba = _obterAba(nomeTabela, false);
    aba.getRange(localizado.numeroLinha, 1, 1, definicao.campos.length).setValues([_registroParaLinha(nomeTabela, preparado)]);
    _invalidarTabela(nomeTabela);
    return OBRAFLOW.Util.clonarProfundo(preparado);
  }

  /**
   * F02 (revisão) — renomeia a PK de um registro preservando todos os demais
   * campos. Uso excepcional e controlado: reclassificação dos eventos
   * técnicos de auditoria gerados na instalação (AUD- -> AUDS-), que
   * colidiam com os IDs originais importados do arquivo 20. Não é uma
   * operação de negócio; exige confirmação explícita do chamador e o ID de
   * destino livre. A PK continua imutável nas operações normais (atualizar).
   */
  function renomearId(nomeTabela, idAtual, idNovo) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (String(idAtual) === String(idNovo)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O novo ID é igual ao atual.', { tabela: nomeTabela, id: idAtual });
    }
    if (existeId(nomeTabela, idNovo)) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_DUPLICADO', 'O ID de destino já existe em ' + nomeTabela + ': ' + idNovo, { tabela: nomeTabela, id: idNovo });
    }
    var localizado = _localizarLinhaPorId(nomeTabela, idAtual);
    if (!localizado) {
      throw OBRAFLOW.Util.criarErro('NAO_ENCONTRADO', 'Registro não encontrado em ' + nomeTabela + ': ' + idAtual, { tabela: nomeTabela, id: idAtual });
    }
    var registro = OBRAFLOW.Util.clonarProfundo(localizado.registro);
    registro[definicao.pk] = idNovo;
    var preparado = _prepararRegistro(nomeTabela, registro, null);
    var aba = _obterAba(nomeTabela, false);
    aba.getRange(localizado.numeroLinha, 1, 1, definicao.campos.length).setValues([_registroParaLinha(nomeTabela, preparado)]);
    _invalidarTabela(nomeTabela);
    return OBRAFLOW.Util.clonarProfundo(preparado);
  }

  /**
   * F07 — remove fisicamente a linha de um registro. Uso restrito a
   * tabelas de relação de estado atual (Fornecedor_Categorias), cuja
   * história vive na Auditoria (conjuntos antes/depois) — cadastros e
   * fatos de negócio nunca são apagados (inativar preserva o histórico).
   * A remoção reescreve a região de dados sem a linha e limpa a cauda,
   * sem depender de deleteRow. Exige registro existente.
   */
  function removerRegistro(nomeTabela, id) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    var localizado = _localizarLinhaPorId(nomeTabela, id);
    if (!localizado) {
      throw OBRAFLOW.Util.criarErro('NAO_ENCONTRADO', 'Registro não encontrado em ' + nomeTabela + ': ' + id, { tabela: nomeTabela, id: id });
    }
    var aba = _obterAba(nomeTabela, false);
    var totalLinhas = Math.max(aba.getLastRow(), localizado.numeroLinha);
    var restantes = [];
    var valores = aba.getRange(1, 1, totalLinhas, definicao.campos.length).getValues();
    for (var r = 1; r < valores.length; r++) {
      if (r + 1 === localizado.numeroLinha) continue;
      var registro = {};
      var vazia = true;
      for (var c = 0; c < definicao.campos.length; c++) {
        registro[definicao.campos[c].nome] = _converterDaCelula(definicao.campos[c], valores[r][c]);
        if (valores[r][c] !== '' && valores[r][c] !== null && valores[r][c] !== undefined) vazia = false;
      }
      if (!vazia) restantes.push(_registroParaLinha(nomeTabela, _prepararRegistro(nomeTabela, registro, registro)));
    }
    var cabecalho = definicao.campos.map(function (campo) { return campo.nome; });
    var linhas = [cabecalho].concat(restantes);
    aba.getRange(1, 1, linhas.length, definicao.campos.length).setValues(linhas);
    if (totalLinhas > linhas.length) {
      var limpeza = [];
      for (var l = linhas.length; l < totalLinhas; l++) {
        var linhaVazia = [];
        for (var k = 0; k < definicao.campos.length; k++) linhaVazia.push('');
        limpeza.push(linhaVazia);
      }
      aba.getRange(linhas.length + 1, 1, limpeza.length, definicao.campos.length).setValues(limpeza);
    }
    _invalidarTabela(nomeTabela);
    return OBRAFLOW.Util.clonarProfundo(localizado.registro);
  }

  function upsert(nomeTabela, registro) {
    var definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    if (!OBRAFLOW.Util.ehObjeto(registro) || OBRAFLOW.Util.ehVazio(registro[definicao.pk])) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O upsert exige a chave primária "' + definicao.pk + '".', { tabela: nomeTabela, campo: definicao.pk });
    }
    var id = registro[definicao.pk];
    if (existeId(nomeTabela, id)) {
      return { acao: 'ATUALIZADO', registro: atualizar(nomeTabela, id, registro) };
    }
    return { acao: 'INSERIDO', registro: inserir(nomeTabela, registro) };
  }

  function upsertLote(nomeTabela, registros) {
    if (!Array.isArray(registros)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O upsert em lote exige uma lista de registros.', { tabela: nomeTabela });
    }
    var inseridos = 0;
    var atualizados = 0;
    var resultados = [];
    registros.forEach(function (registro) {
      var r = upsert(nomeTabela, registro);
      if (r.acao === 'INSERIDO') inseridos++; else atualizados++;
      resultados.push(r.registro);
    });
    return { inseridos: inseridos, atualizados: atualizados, registros: resultados };
  }

  function _gerarProximoIdSemLock(entidade, prefixo, largura) {
    var agora = new Date();
    var atual = obterPorId('Contadores_ID', entidade);
    var numero;
    if (!atual) {
      numero = 1;
      inserir('Contadores_ID', {
        entidade: entidade,
        prefixo: prefixo,
        ultimo_numero: numero,
        atualizado_em: agora
      });
    } else {
      numero = Number(atual.ultimo_numero || 0) + 1;
      atualizar('Contadores_ID', entidade, {
        prefixo: prefixo,
        ultimo_numero: numero,
        atualizado_em: agora
      });
    }
    return prefixo + '-' + OBRAFLOW.Util.preencherZeros(numero, largura || 6);
  }

  function gerarProximoId(entidade, prefixo, largura) {
    entidade = OBRAFLOW.Util.textoObrigatorio(entidade, 'entidade');
    prefixo = OBRAFLOW.Util.textoObrigatorio(prefixo, 'prefixo').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (prefixo === '') {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O prefixo do ID deve conter letras ou números.', { campo: 'prefixo' });
    }
    largura = largura || 6;

    if (OBRAFLOW.Transacao && typeof OBRAFLOW.Transacao.estaComLock === 'function' && OBRAFLOW.Transacao.estaComLock()) {
      return _gerarProximoIdSemLock(entidade, prefixo, largura);
    }

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(OBRAFLOW.Config.obterTimeoutLockMs())) {
      throw OBRAFLOW.Util.criarErro('OPERACAO_EM_ANDAMENTO', 'Não foi possível obter o lock para gerar o próximo ID.', { entidade: entidade });
    }
    try {
      return _gerarProximoIdSemLock(entidade, prefixo, largura);
    } finally {
      lock.releaseLock();
    }
  }

  /**
   * F02 — adições mínimas e registradas à camada Db (necessidade técnica:
   * a migração precisa ler planilhas de staging e copiar a planilha central
   * para backup sem que outro módulo use SpreadsheetApp diretamente).
   */
  function lerAbaExterna(idPlanilha, nomeAba) {
    var planilha = SpreadsheetApp.openById(idPlanilha);
    var aba = planilha.getSheetByName(nomeAba);
    if (!aba) {
      throw OBRAFLOW.Util.criarErro('FONTE_INVALIDA', 'Aba não encontrada na planilha externa: ' + nomeAba, { planilha_id: idPlanilha, aba: nomeAba });
    }
    return aba.getDataRange().getValues();
  }

  function copiarPlanilhaBanco(nomeCopia) {
    var planilha = obterPlanilhaBanco();
    var copia = DriveApp.getFileById(planilha.getId()).makeCopy(nomeCopia);
    return { id: copia.getId(), nome: nomeCopia };
  }

  /**
   * Persiste um conteúdo textual íntegro em arquivo no Drive (mecanismo
   * adequado para relatórios extensos que não cabem numa célula) e devolve
   * a referência {id, nome}. O arquivo é criado na mesma pasta da
   * planilha central, quando identificável; caso contrário, na raiz.
   */
  function salvarArquivoTexto(nome, conteudo) {
    var texto = String(conteudo === null || conteudo === undefined ? '' : conteudo);
    var arquivo = null;
    try {
      var planilha = obterPlanilhaBanco();
      var pais = DriveApp.getFileById(planilha.getId()).getParents();
      if (pais && pais.hasNext()) {
        arquivo = pais.next().createFile(nome, texto, 'application/json');
      }
    } catch (e) { arquivo = null; }
    if (!arquivo) {
      arquivo = DriveApp.createFile(nome, texto, 'application/json');
    }
    return { id: arquivo.getId(), nome: nome, bytes: texto.length };
  }

  function lerArquivoTexto(idArquivo) {
    return DriveApp.getFileById(idArquivo).getBlob().getDataAsString();
  }

  /**
   * Lista (somente leitura) os arquivos da pasta de migração configurada
   * em OBRAFLOW_MIGRACAO_PASTA_ID: nome, id e MIME type. Usado pelo
   * diagnóstico de bloqueios para identificar arquivos estranhos/futuros
   * sem reexecutar a pré-validação.
   */
  /**
   * Calcula o SHA-256 (hex) dos bytes originais de um arquivo do Drive,
   * sem converter nem modificar o arquivo. Usado para verificar hashes e
   * misturas de versões sem reexecutar a pré-validação.
   */
  function calcularSha256Arquivo(idArquivo) {
    var bytes = DriveApp.getFileById(idArquivo).getBlob().getBytes();
    var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
    var hex = '';
    for (var i = 0; i < digest.length; i++) {
      var b = digest[i] < 0 ? digest[i] + 256 : digest[i];
      hex += (b < 16 ? '0' : '') + b.toString(16);
    }
    return hex;
  }

  /**
   * Garante que o contador persistente de uma entidade seja pelo menos
   * `minimo` (nunca retrocede). Evita colisão futura quando IDs são
   * alocados por caminho controlado fora de gerarProximoId (ex.:
   * reclassificação AUD- -> AUDS- com sufixo preferido).
   */
  function sincronizarContador(entidade, minimo, prefixo) {
    var alvo = Math.floor(Number(minimo || 0));
    if (!isFinite(alvo) || alvo <= 0) return null;
    var atual = obterPorId('Contadores_ID', entidade);
    if (!atual) {
      inserir('Contadores_ID', { entidade: entidade, prefixo: prefixo || entidade, ultimo_numero: alvo, atualizado_em: new Date() });
      return alvo;
    }
    if (Number(atual.ultimo_numero || 0) < alvo) {
      atualizar('Contadores_ID', entidade, { ultimo_numero: alvo, atualizado_em: new Date() });
      return alvo;
    }
    return Number(atual.ultimo_numero || 0);
  }

  /** Obtém ou cria uma subpasta dentro da pasta de migração. */
  function obterOuCriarSubpastaMigracao(nome) {
    var pastaId = OBRAFLOW.Config.obterPropriedade('OBRAFLOW_MIGRACAO_PASTA_ID', true);
    var pasta = DriveApp.getFolderById(pastaId);
    var existentes = pasta.getFoldersByName(nome);
    if (existentes.hasNext()) {
      var existente = existentes.next();
      return { id: existente.getId(), nome: nome };
    }
    var criada = pasta.createFolder(nome);
    return { id: criada.getId(), nome: nome };
  }

  /** Move um arquivo para outra pasta (conteúdo intacto; reversível). */
  function moverArquivoParaPasta(idArquivo, idPastaDestino) {
    var arquivo = DriveApp.getFileById(idArquivo);
    arquivo.moveTo(DriveApp.getFolderById(idPastaDestino));
    return { arquivo_id: idArquivo, pasta_destino_id: idPastaDestino };
  }

  function listarArquivosPastaMigracao() {
    var pastaId = OBRAFLOW.Config.obterPropriedade('OBRAFLOW_MIGRACAO_PASTA_ID', true);
    var pasta = DriveApp.getFolderById(pastaId);
    var iterador = pasta.getFiles();
    var arquivos = [];
    while (iterador.hasNext()) {
      var arquivo = iterador.next();
      arquivos.push({ arquivo: arquivo.getName(), arquivo_id: arquivo.getId(), mime_type: arquivo.getMimeType() });
    }
    return arquivos;
  }

  return {
    limparCache: limparCache,
    lerAbaExterna: lerAbaExterna,
    copiarPlanilhaBanco: copiarPlanilhaBanco,
    salvarArquivoTexto: salvarArquivoTexto,
    lerArquivoTexto: lerArquivoTexto,
    listarArquivosPastaMigracao: listarArquivosPastaMigracao,
    calcularSha256Arquivo: calcularSha256Arquivo,
    sincronizarContador: sincronizarContador,
    obterOuCriarSubpastaMigracao: obterOuCriarSubpastaMigracao,
    moverArquivoParaPasta: moverArquivoParaPasta,
    obterPlanilhaBanco: obterPlanilhaBanco,
    criarPlanilhaBancoSeAusente: criarPlanilhaBancoSeAusente,
    existeTabela: existeTabela,
    criarTabelaSeAusente: criarTabelaSeAusente,
    validarCabecalhos: validarCabecalhos,
    lerTabela: lerTabela,
    contar: contar,
    obterPorId: obterPorId,
    existeId: existeId,
    inserir: inserir,
    inserirLote: inserirLote,
    atualizar: atualizar,
    atualizarLote: atualizarLote,
    removerRegistro: removerRegistro,
    renomearId: renomearId,
    upsert: upsert,
    upsertLote: upsertLote,
    gerarProximoId: gerarProximoId
  };
})();
