/**
 * ObraFlow — Schema.gs
 *
 * Responsabilidade: manter os metadados estruturais do banco ObraFlow_DB e criar a
 * estrutura inicial vazia da F01.
 *
 * Escopo F01: apenas tabelas técnicas necessárias à fundação. As tabelas de domínio
 * definitivas serão expandidas na F02 a partir da Matriz Estrutural TAR-08.
 * Nenhuma estrutura comercial é inventada nesta fase.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Schema = (function () {
  var TIPOS_PERMITIDOS = ['texto', 'inteiro', 'decimal', 'data', 'data_hora', 'booleano', 'json'];

  var TABELAS = [
    {
      nome: 'Operacoes',
      descricao: 'Controle de operações, idempotência e recuperação de transações lógicas.',
      pk: 'operacao_id',
      campos: [
        { nome: 'operacao_id', tipo: 'texto', obrigatorio: true, pk: true },
        { nome: 'chave_idempotencia', tipo: 'texto', obrigatorio: true },
        { nome: 'tipo', tipo: 'texto', obrigatorio: true },
        { nome: 'status', tipo: 'texto', obrigatorio: true, dominio: ['PROCESSANDO', 'CONCLUIDA', 'FALHA'] },
        { nome: 'data_inicio', tipo: 'data_hora', obrigatorio: true },
        { nome: 'data_fim', tipo: 'data_hora', obrigatorio: false },
        { nome: 'resultado_json', tipo: 'json', obrigatorio: false },
        { nome: 'erro_codigo', tipo: 'texto', obrigatorio: false },
        { nome: 'erro_mensagem', tipo: 'texto', obrigatorio: false },
        { nome: 'usuario_id', tipo: 'texto', obrigatorio: false, fk: { tabela: 'Usuarios', campo: 'usuario_id', futura: true } },
        { nome: 'tentativas', tipo: 'inteiro', obrigatorio: true },
        { nome: 'atualizado_em', tipo: 'data_hora', obrigatorio: true }
      ]
    },
    {
      nome: 'Auditoria',
      descricao: 'Trilha de auditoria append-only de operações concluídas, negadas e com falha.',
      pk: 'auditoria_id',
      campos: [
        { nome: 'auditoria_id', tipo: 'texto', obrigatorio: true, pk: true },
        { nome: 'data_hora', tipo: 'data_hora', obrigatorio: true },
        { nome: 'usuario_id', tipo: 'texto', obrigatorio: false, fk: { tabela: 'Usuarios', campo: 'usuario_id', futura: true } },
        { nome: 'modulo', tipo: 'texto', obrigatorio: true },
        { nome: 'operacao', tipo: 'texto', obrigatorio: true },
        { nome: 'entidade', tipo: 'texto', obrigatorio: true },
        { nome: 'registro_id', tipo: 'texto', obrigatorio: false },
        { nome: 'campo', tipo: 'texto', obrigatorio: false },
        { nome: 'valor_antes', tipo: 'texto', obrigatorio: false },
        { nome: 'valor_depois', tipo: 'texto', obrigatorio: false },
        { nome: 'resultado', tipo: 'texto', obrigatorio: true, dominio: ['SUCESSO', 'NEGADA', 'FALHA', 'INFO'] },
        { nome: 'motivo', tipo: 'texto', obrigatorio: false },
        { nome: 'operacao_id', tipo: 'texto', obrigatorio: false, fk: { tabela: 'Operacoes', campo: 'operacao_id', futura: false } }
      ]
    },
    {
      nome: 'Contadores_ID',
      descricao: 'Sequências persistentes de IDs por entidade, sempre avançadas sob lock.',
      pk: 'entidade',
      campos: [
        { nome: 'entidade', tipo: 'texto', obrigatorio: true, pk: true },
        { nome: 'prefixo', tipo: 'texto', obrigatorio: true },
        { nome: 'ultimo_numero', tipo: 'inteiro', obrigatorio: true },
        { nome: 'atualizado_em', tipo: 'data_hora', obrigatorio: true }
      ]
    },
    {
      nome: 'Configuracoes_Sistema',
      descricao: 'Parâmetros mínimos do sistema. Os parâmetros de negócio completos entram nas fases seguintes.',
      pk: 'chave',
      campos: [
        { nome: 'chave', tipo: 'texto', obrigatorio: true, pk: true },
        { nome: 'valor', tipo: 'texto', obrigatorio: false },
        { nome: 'tipo', tipo: 'texto', obrigatorio: true, dominio: ['texto', 'numero', 'booleano', 'json'] },
        { nome: 'descricao', tipo: 'texto', obrigatorio: false },
        { nome: 'atualizado_em', tipo: 'data_hora', obrigatorio: false },
        { nome: 'atualizado_por', tipo: 'texto', obrigatorio: false }
      ]
    },
    {
      nome: 'Testes_Execucao',
      descricao: 'Resumo das execuções da suíte de testes do Apps Script.',
      pk: 'execucao_id',
      campos: [
        { nome: 'execucao_id', tipo: 'texto', obrigatorio: true, pk: true },
        { nome: 'data_hora', tipo: 'data_hora', obrigatorio: true },
        { nome: 'ambiente', tipo: 'texto', obrigatorio: true, dominio: ['dev', 'teste', 'producao'] },
        { nome: 'total', tipo: 'inteiro', obrigatorio: true },
        { nome: 'aprovados', tipo: 'inteiro', obrigatorio: true },
        { nome: 'reprovados', tipo: 'inteiro', obrigatorio: true },
        { nome: 'aguardando', tipo: 'inteiro', obrigatorio: true },
        { nome: 'detalhes_json', tipo: 'json', obrigatorio: false },
        { nome: 'usuario_id', tipo: 'texto', obrigatorio: false, fk: { tabela: 'Usuarios', campo: 'usuario_id', futura: true } }
      ]
    }
  ];

  function listarTabelas() {
    return OBRAFLOW.Util.clonarProfundo(TABELAS);
  }

  function existeDefinicao(nomeTabela) {
    for (var i = 0; i < TABELAS.length; i++) {
      if (TABELAS[i].nome === nomeTabela) return true;
    }
    return false;
  }

  function obterTabela(nomeTabela) {
    for (var i = 0; i < TABELAS.length; i++) {
      if (TABELAS[i].nome === nomeTabela) {
        return OBRAFLOW.Util.clonarProfundo(TABELAS[i]);
      }
    }
    throw OBRAFLOW.Util.criarErro(
      'TABELA_AUSENTE',
      'A tabela "' + nomeTabela + '" não está definida no schema da F01.',
      { tabela: nomeTabela, tabelas_definidas: TABELAS.map(function (t) { return t.nome; }) }
    );
  }

  function cabecalhos(nomeTabela) {
    var tabela = obterTabela(nomeTabela);
    return tabela.campos.map(function (campo) { return campo.nome; });
  }

  function obterCampo(nomeTabela, nomeCampo) {
    var tabela = obterTabela(nomeTabela);
    for (var i = 0; i < tabela.campos.length; i++) {
      if (tabela.campos[i].nome === nomeCampo) return OBRAFLOW.Util.clonarProfundo(tabela.campos[i]);
    }
    return null;
  }

  function validarDefinicao() {
    var erros = [];
    var nomesTabelas = {};

    TABELAS.forEach(function (tabela) {
      if (nomesTabelas[tabela.nome]) {
        erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'Tabela duplicada no schema: ' + tabela.nome });
      }
      nomesTabelas[tabela.nome] = true;

      var nomesCampos = {};
      var pkEncontrada = false;
      tabela.campos.forEach(function (campo) {
        if (nomesCampos[campo.nome]) {
          erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'Campo duplicado em ' + tabela.nome + ': ' + campo.nome });
        }
        nomesCampos[campo.nome] = true;
        if (TIPOS_PERMITIDOS.indexOf(campo.tipo) === -1) {
          erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'Tipo inválido em ' + tabela.nome + '.' + campo.nome + ': ' + campo.tipo });
        }
        if (campo.pk) {
          pkEncontrada = true;
          if (campo.nome !== tabela.pk) {
            erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'PK divergente em ' + tabela.nome + ': ' + campo.nome + ' x ' + tabela.pk });
          }
          if (!campo.obrigatorio) {
            erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'PK deve ser obrigatória em ' + tabela.nome + '.' + campo.nome });
          }
        }
        if (campo.fk && !campo.fk.futura && !existeDefinicao(campo.fk.tabela)) {
          erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'FK aponta para tabela não definida: ' + tabela.nome + '.' + campo.nome + ' -> ' + campo.fk.tabela });
        }
      });
      if (!pkEncontrada) {
        erros.push({ codigo: 'SCHEMA_INVALIDO', mensagem: 'Tabela sem PK marcada: ' + tabela.nome });
      }
    });

    return { valido: erros.length === 0, erros: erros, total_tabelas: TABELAS.length };
  }

  function criarEstruturaInicial(opcoes) {
    opcoes = opcoes || {};
    var definicao = validarDefinicao();
    if (!definicao.valido) {
      throw OBRAFLOW.Util.criarErro('SCHEMA_INVALIDO', 'A definição de schema da F01 é inválida.', { erros: definicao.erros });
    }

    var banco = OBRAFLOW.Db.criarPlanilhaBancoSeAusente({
      nome: opcoes.nomeBanco || OBRAFLOW.Config.nomeBanco(),
      idPastaDrive: opcoes.idPastaDrive || OBRAFLOW.Config.obterIdPastaDrive()
    });

    var criadas = [];
    var existentes = [];
    TABELAS.forEach(function (tabela) {
      var resultado = OBRAFLOW.Db.criarTabelaSeAusente(tabela.nome);
      if (resultado.criada) {
        criadas.push(tabela.nome);
      } else {
        existentes.push(tabela.nome);
      }
    });

    var validacao = validarEstrutura();
    if (!validacao.valido) {
      throw OBRAFLOW.Util.criarErro('CABECALHO_INVALIDO', 'A estrutura inicial foi criada, mas a validação de cabeçalhos falhou.', { validacao: validacao });
    }

    return {
      nome_banco: banco.nome,
      planilha_criada: banco.criada,
      tabelas_criadas: criadas,
      tabelas_existentes: existentes,
      estrutura_valida: true,
      total_tabelas: TABELAS.length
    };
  }

  function validarEstrutura() {
    var resultado = {
      valido: true,
      banco_configurado: !!OBRAFLOW.Config.obterIdPlanilha(false),
      tabelas: [],
      erros: []
    };

    if (!resultado.banco_configurado) {
      resultado.valido = false;
      resultado.erros.push({
        codigo: 'CONFIG_AUSENTE',
        mensagem: 'A planilha central ObraFlow_DB ainda não foi criada/configurada.',
        detalhes: { instrucao: 'Configure a propriedade OBRAFLOW_DB_SPREADSHEET_ID nas Propriedades do Script.' }
      });
      TABELAS.forEach(function (tabela) {
        resultado.tabelas.push({ nome: tabela.nome, existe: false, cabecalhos_validos: false });
      });
      return resultado;
    }

    TABELAS.forEach(function (tabela) {
      var item = { nome: tabela.nome, existe: false, cabecalhos_validos: false };
      try {
        item.existe = OBRAFLOW.Db.existeTabela(tabela.nome);
        if (!item.existe) {
          resultado.valido = false;
          resultado.erros.push({ codigo: 'TABELA_AUSENTE', mensagem: 'Tabela ausente: ' + tabela.nome, detalhes: { tabela: tabela.nome } });
        } else {
          OBRAFLOW.Db.validarCabecalhos(tabela.nome);
          item.cabecalhos_validos = true;
        }
      } catch (e) {
        resultado.valido = false;
        item.erro = { codigo: e.codigo || 'ERRO_INTERNO', mensagem: e.message, detalhes: e.detalhes || {} };
        resultado.erros.push(item.erro);
      }
      resultado.tabelas.push(item);
    });

    return resultado;
  }

  function obterResumoEstrutura() {
    return {
      total_tabelas: TABELAS.length,
      tabelas: TABELAS.map(function (tabela) {
        return {
          nome: tabela.nome,
          descricao: tabela.descricao,
          pk: tabela.pk,
          total_campos: tabela.campos.length,
          campos: tabela.campos.map(function (campo) { return campo.nome; })
        };
      })
    };
  }

  /**
   * F02 — alteração mínima e registrada: permite registrar tabelas de domínio
   * (SchemaDominio.gs) sem duplicar a lógica de schema. Necessidade técnica:
   * Db.gs resolve toda tabela via OBRAFLOW.Schema.obterTabela(); sem registro,
   * as tabelas da F02 não poderiam usar a camada Db aprovada na F01.
   * O registro é atômico: valida duplicidades e a definição completa; em caso
   * de erro, nenhuma tabela é adicionada.
   */
  function registrarTabelas(novasTabelas) {
    if (!Array.isArray(novasTabelas) || novasTabelas.length === 0) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'registrarTabelas exige uma lista não vazia de tabelas.', { campo: 'novasTabelas' });
    }
    var nomes = {};
    TABELAS.forEach(function (tabela) { nomes[tabela.nome] = true; });
    novasTabelas.forEach(function (tabela) {
      if (!tabela || !tabela.nome) {
        throw OBRAFLOW.Util.criarErro('SCHEMA_INVALIDO', 'Tabela sem nome no registro F02.', {});
      }
      if (nomes[tabela.nome]) {
        throw OBRAFLOW.Util.criarErro('SCHEMA_INVALIDO', 'Tabela já registrada: ' + tabela.nome, { tabela: tabela.nome });
      }
      nomes[tabela.nome] = true;
    });
    var copia = OBRAFLOW.Util.clonarProfundo(novasTabelas);
    copia.forEach(function (tabela) { TABELAS.push(tabela); });
    var definicao = validarDefinicao();
    if (!definicao.valido) {
      TABELAS.length = TABELAS.length - copia.length;
      throw OBRAFLOW.Util.criarErro('SCHEMA_INVALIDO', 'O registro de tabelas F02 produziu um schema inválido; nada foi registrado.', { erros: definicao.erros });
    }
    return { registradas: copia.map(function (tabela) { return tabela.nome; }), total_tabelas: TABELAS.length };
  }

  /**
   * F03 — alteração mínima e registrada: estende o domínio (lista de valores
   * permitidos) de um campo já registrado, apenas ADICIONANDO valores.
   * Necessidade técnica: a F03 completa a matriz de permissões (TAR-05
   * PEN-02) com os módulos Configurações, Documentos, Relatórios e
   * Auditoria, que não constam do domínio original de Permissoes.modulo
   * derivado das fontes TAR-08. Remover ou substituir valores é proibido:
   * registros migrados jamais podem ficar fora do domínio.
   */
  function estenderDominio(nomeTabela, nomeCampo, valoresNovos) {
    if (!Array.isArray(valoresNovos) || valoresNovos.length === 0) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'estenderDominio exige uma lista não vazia de valores.', { campo: 'valoresNovos' });
    }
    for (var i = 0; i < TABELAS.length; i++) {
      if (TABELAS[i].nome !== nomeTabela) continue;
      for (var j = 0; j < TABELAS[i].campos.length; j++) {
        var campo = TABELAS[i].campos[j];
        if (campo.nome !== nomeCampo) continue;
        if (!Array.isArray(campo.dominio)) {
          throw OBRAFLOW.Util.criarErro('SCHEMA_INVALIDO', 'O campo "' + nomeCampo + '" não possui domínio para estender.', { tabela: nomeTabela, campo: nomeCampo });
        }
        var adicionados = [];
        valoresNovos.forEach(function (valor) {
          var texto = String(valor);
          if (campo.dominio.indexOf(texto) === -1) {
            campo.dominio.push(texto);
            adicionados.push(texto);
          }
        });
        return { tabela: nomeTabela, campo: nomeCampo, adicionados: adicionados, dominio_total: campo.dominio.length };
      }
      throw OBRAFLOW.Util.criarErro('SCHEMA_INVALIDO', 'Campo não encontrado: ' + nomeCampo, { tabela: nomeTabela, campo: nomeCampo });
    }
    throw OBRAFLOW.Util.criarErro('TABELA_AUSENTE', 'Tabela não registrada: ' + nomeTabela, { tabela: nomeTabela });
  }

  return {
    TIPOS_PERMITIDOS: TIPOS_PERMITIDOS.slice(),
    registrarTabelas: registrarTabelas,
    estenderDominio: estenderDominio,
    listarTabelas: listarTabelas,
    existeDefinicao: existeDefinicao,
    obterTabela: obterTabela,
    cabecalhos: cabecalhos,
    obterCampo: obterCampo,
    validarDefinicao: validarDefinicao,
    criarEstruturaInicial: criarEstruturaInicial,
    validarEstrutura: validarEstrutura,
    obterResumoEstrutura: obterResumoEstrutura
  };
})();
