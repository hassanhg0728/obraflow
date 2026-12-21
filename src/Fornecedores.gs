/**
 * ObraFlow — Fornecedores.gs (F07)
 *
 * Responsabilidade: cadastro de fornecedores (ARQ-01 F07 — Fornecedores
 * e clientes; critério: 15 fornecedores migrados conferem, com as
 * categorias atendidas normalizadas na junção Fornecedor_Categorias —
 * PEN-T08-12).
 *
 * Regras:
 * - Backend autoritativo: `categorias_atendidas` (texto) é derivado da
 *   junção Fornecedor_Categorias; nenhum texto enviado pelo cliente é
 *   aceito como verdade. A instalação semeia a junção a partir do texto
 *   migrado (somente fornecedores sem linhas na junção) e, daí em
 *   diante, a junção é a fonte e o texto é regenerado a cada escrita.
 * - Produto_Fornecedor: cada produto tem no máximo uma relação; o
 *   fornecedor principal (e o alternativo, se houver) precisa atender
 *   à categoria do produto e estar ativo. A unidade de compra da
 *   relação é a do produto (integridade das conversões CB-03 na F09).
 *   O custo da relação é restrito ao Proprietário (PEN-01, via
 *   Permissoes.filtrarCampos).
 * - Nenhum cadastro é apagado: inativar (status Inativo) preserva
 *   compras, contas e relações. Remover uma categoria da junção é
 *   bloqueado quando há relação Produto_Fornecedor do fornecedor
 *   nessa categoria (a história da junção fica na Auditoria).
 * - Blocos financeiros do detalhe respeitam os módulos donos:
 *   valores de compras seguem PEN-03 (Operacional sem valores) e o
 *   saldo de contas a pagar só aparece para quem pode ver Contas a
 *   Pagar e Pagamentos. Saldo de conta = valor atualizado recalculado
 *   (original − desconto + juros + multa) − pagamentos, a mesma
 *   definição do Dashboard (F05); encargos dinâmicos são da F12
 *   (TAR04-P02).
 * - Escritas passam por Transacao (lock + idempotência + Operacoes),
 *   com auditoria antes/depois e invalidação do cache do dashboard.
 * - Status migrado "Ativo na simulação" é reconhecido como ativo e
 *   nunca reescrito silenciosamente; fornecedores novos nascem "Ativo".
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Fornecedores = (function () {
  var MODULO_ID = 'MOD-02';
  var MODULO = 'Fornecedores';
  var MODULO_COMPRAS = 'Compras';
  var MODULO_CONTAS_PAGAR = 'Contas a Pagar e Pagamentos';
  var STATUS_ATIVOS = ['Ativo', 'Ativo na simulação'];
  var STATUS_EDITAVEIS = ['Ativo', 'Inativo'];
  var ORIGEM_MANUAL = 'Cadastro manual';
  var OBSERVACAO_PADRAO = 'Fornecedor cadastrado manualmente no ObraFlow.';
  var CAMPOS_EDITAVEIS = [
    'razao_social_ficticia', 'nome_fantasia_ficticio', 'especialidade',
    'condicao_pagamento_simulada', 'prazo_entrega_dias_simulado',
    'cidade_referencia_ficticia', 'cnpj', 'telefone', 'email', 'endereco',
    'observacoes'
  ];

  // ---------- extensão de domínios (padrão F03/F06) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  function registrarExtensaoF07() {
    OBRAFLOW.Produtos.registrarExtensaoF06();
    _estender('Fornecedores', 'status', STATUS_EDITAVEIS.concat(STATUS_ATIVOS));
    _estender('Fornecedores', 'origem_dados', [ORIGEM_MANUAL]);
    _estender('Fornecedores', 'observacoes', [OBSERVACAO_PADRAO]);
    try {
      var fornecedores = OBRAFLOW.Db.lerTabela('Fornecedores');
      ['razao_social_ficticia', 'nome_fantasia_ficticio', 'especialidade',
        'condicao_pagamento_simulada', 'cidade_referencia_ficticia',
        'categorias_atendidas', 'observacoes', 'origem_dados', 'status'
      ].forEach(function (campo) {
        _estender('Fornecedores', campo, fornecedores.map(function (f) { return f[campo]; }));
      });
    } catch (e) {
      if (e.codigo !== 'TABELA_AUSENTE' && e.codigo !== 'CONFIG_AUSENTE' && e.codigo !== 'CONFIG_INVALIDA') throw e;
    }
    return { extensao: 'F07-fornecedores', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _normalizar(texto) {
    return OBRAFLOW.Util.normalizarTextoBusca(texto === null || texto === undefined ? '' : String(texto));
  }

  function _texto(dados, campo, obrigatorio, maximo) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return '';
    }
    var texto = String(valor).trim();
    if (maximo && texto.length > maximo) {
      throw _erroValidacao('O campo "' + campo + '" deve ter no máximo ' + maximo + ' caracteres.', { campo: campo, tamanho: texto.length });
    }
    return texto;
  }

  function _inteiro(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    var numero = OBRAFLOW.Util.numeroObrigatorio(valor, campo);
    if (Math.floor(numero) !== numero) {
      throw _erroValidacao('O campo "' + campo + '" deve ser um número inteiro.', { campo: campo, valor: valor });
    }
    return numero;
  }

  function _decimal(dados, campo, obrigatorio) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return null;
    }
    return OBRAFLOW.Util.round2(OBRAFLOW.Util.numeroObrigatorio(valor, campo));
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

  function _chave(dados, prefixo) {
    var chave = dados && dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    return chave || OBRAFLOW.Util.gerarIdTecnico(prefixo);
  }

  function _repetidaSeConcluida(chave) {
    var existente = OBRAFLOW.Transacao.obterOperacaoPorChave(chave);
    if (existente && existente.status === 'CONCLUIDA') {
      var resultado = OBRAFLOW.Util.clonarProfundo(existente.resultado_json || {});
      resultado.repetida = true;
      resultado.operacao_id = existente.operacao_id;
      return resultado;
    }
    return null;
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _filtrar(sessao, registro) {
    return OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, MODULO, registro);
  }

  function _estaAtivo(fornecedor) {
    return STATUS_ATIVOS.indexOf(String(fornecedor.status)) !== -1;
  }

  function _proximoIdNumerico(tabela, campoPk, padrao, prefixo, largura) {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
      var m = padrao.exec(String(r[campoPk] || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador(tabela, maximo, prefixo);
    return OBRAFLOW.Db.gerarProximoId(tabela, prefixo, largura);
  }

  // ---------- categorias atendidas (junção) ----------

  function _ordenarCategorias(ids) {
    return ids.slice().sort(function (a, b) {
      var ma = /^CAT(\d+)$/.exec(String(a));
      var mb = /^CAT(\d+)$/.exec(String(b));
      var na = ma ? parseInt(ma[1], 10) : 9999;
      var nb = mb ? parseInt(mb[1], 10) : 9999;
      if (na !== nb) return na - nb;
      return String(a) < String(b) ? -1 : 1;
    });
  }

  function _textoCategorias(ids) {
    return _ordenarCategorias(ids).join(', ');
  }

  function _parseCategoriasTexto(texto) {
    return String(texto || '').split(',').map(function (parte) { return parte.trim(); })
      .filter(function (parte) { return parte !== ''; });
  }

  function _categoriasDoFornecedor(fornecedorId) {
    var ids = OBRAFLOW.Db.lerTabela('Fornecedor_Categorias')
      .filter(function (r) { return String(r.fornecedor_id) === String(fornecedorId); })
      .map(function (r) { return String(r.categoria_id); });
    return _ordenarCategorias(ids);
  }

  function _validarCategoriasIds(ids, campo) {
    if (!Array.isArray(ids) || !ids.length) {
      throw _erroValidacao('Informe ao menos uma categoria atendida.', { campo: campo || 'categorias_ids' });
    }
    var vistos = {};
    var limpos = [];
    ids.forEach(function (id) {
      var texto = String(id || '').trim();
      if (!texto) throw _erroValidacao('Categoria atendida vazia na lista.', { campo: campo || 'categorias_ids' });
      if (vistos[texto]) throw _erroValidacao('Categoria repetida na lista: ' + texto, { campo: campo || 'categorias_ids', valor: texto });
      vistos[texto] = true;
      if (!OBRAFLOW.Db.obterPorId('Categorias', texto)) {
        throw _erroValidacao('Categoria não encontrada: ' + texto, { campo: campo || 'categorias_ids', valor: texto });
      }
      limpos.push(texto);
    });
    return _ordenarCategorias(limpos);
  }

  function _categoriasSolicitadas(dados) {
    if (dados && dados.categorias_ids !== undefined) {
      return _validarCategoriasIds(dados.categorias_ids, 'categorias_ids');
    }
    if (dados && dados.categorias_atendidas !== undefined) {
      return _validarCategoriasIds(_parseCategoriasTexto(dados.categorias_atendidas), 'categorias_atendidas');
    }
    return null;
  }

  function _inserirJuncao(fornecedorId, categoriaId, sessao, operacaoId) {
    var inserida = OBRAFLOW.Db.inserir('Fornecedor_Categorias', {
      relacao_id: _proximoIdNumerico('Fornecedor_Categorias', 'relacao_id', /^FCAT-(\d+)$/, 'FCAT', 4),
      fornecedor_id: fornecedorId,
      categoria_id: categoriaId,
      observacoes: 'Relação mantida pela F07.'
    });
    _auditarSeguro({
      usuario_id: sessao ? sessao.usuario_id : '', modulo: MODULO, operacao: 'FORNECEDOR_CATEGORIA_VINCULADA',
      entidade: 'Fornecedor_Categorias', registro_id: inserida.relacao_id,
      valor_depois: { fornecedor_id: fornecedorId, categoria_id: categoriaId },
      motivo: 'Categoria vinculada ao fornecedor na F07.', operacao_id: operacaoId || ''
    });
    return inserida;
  }

  /**
   * Semeia a junção Fornecedor_Categorias a partir do texto migrado,
   * somente para fornecedores ainda sem linhas na junção (estado da
   * migração F02). Idempotente: fornecedores já semeados não são
   * tocados, para nunca desfazer edições da F07. Categorias do texto
   * inexistentes em Categorias são relatadas, nunca inventadas.
   */
  function semearCategoriasFornecedores(sessao, operacaoId) {
    registrarExtensaoF07();
    var semeados = [];
    var problemas = [];
    OBRAFLOW.Db.lerTabela('Fornecedores').forEach(function (fornecedor) {
      if (_categoriasDoFornecedor(fornecedor.fornecedor_id).length) return;
      var ids = _parseCategoriasTexto(fornecedor.categorias_atendidas);
      if (!ids.length) {
        problemas.push(fornecedor.fornecedor_id + ': texto de categorias vazio; junção não semeada.');
        return;
      }
      var validos = [];
      ids.forEach(function (id) {
        if (OBRAFLOW.Db.obterPorId('Categorias', id)) validos.push(id);
        else problemas.push(fornecedor.fornecedor_id + ': categoria do texto inexistente: ' + id);
      });
      _ordenarCategorias(validos).forEach(function (id) {
        _inserirJuncao(fornecedor.fornecedor_id, id, sessao, operacaoId);
      });
      if (validos.length) semeados.push(fornecedor.fornecedor_id);
    });
    return { fornecedores_semeados: semeados, problemas: problemas };
  }

  function _aplicarCategorias(fornecedorId, idsNovos, sessao, operacaoId) {
    var atuais = _categoriasDoFornecedor(fornecedorId);
    var removidas = atuais.filter(function (id) { return idsNovos.indexOf(id) === -1; });
    if (removidas.length) {
      var produtos = {};
      OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtos[String(p.produto_id)] = p; });
      var bloqueios = [];
      OBRAFLOW.Db.lerTabela('Produto_Fornecedor').forEach(function (relacao) {
        var produto = produtos[String(relacao.produto_id)];
        if (!produto) return;
        var papel = String(relacao.fornecedor_principal_id) === String(fornecedorId) ? 'principal'
          : (String(relacao.fornecedor_alternativo_id || '') === String(fornecedorId) ? 'alternativo' : null);
        if (papel && removidas.indexOf(String(produto.categoria_id)) !== -1) {
          bloqueios.push(relacao.produto_id + ' (' + papel + ', ' + produto.categoria_id + ')');
        }
      });
      if (bloqueios.length) {
        throw _erroValidacao(
          'Não é possível remover categoria(s) com relação Produto_Fornecedor ativa: ' + bloqueios.join(', ') + '. Redefina o fornecedor dos produtos antes.',
          { campo: 'categorias_ids', produtos: bloqueios });
      }
    }
    var linhas = OBRAFLOW.Db.lerTabela('Fornecedor_Categorias')
      .filter(function (r) { return String(r.fornecedor_id) === String(fornecedorId); });
    removidas.forEach(function (id) {
      var linha = linhas.filter(function (r) { return String(r.categoria_id) === id; })[0];
      if (linha) {
        OBRAFLOW.Db.removerRegistro('Fornecedor_Categorias', linha.relacao_id);
        _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'FORNECEDOR_CATEGORIA_DESVINCULADA',
          entidade: 'Fornecedor_Categorias', registro_id: linha.relacao_id,
          valor_antes: { fornecedor_id: fornecedorId, categoria_id: id },
          motivo: 'Categoria desvinculada do fornecedor na F07 (história preservada nesta auditoria).',
          operacao_id: operacaoId || ''
        });
      }
    });
    idsNovos.filter(function (id) { return atuais.indexOf(id) === -1; }).forEach(function (id) {
      _inserirJuncao(fornecedorId, id, sessao, operacaoId);
    });
    return { antes: atuais, depois: _categoriasDoFornecedor(fornecedorId) };
  }

  // ---------- validações de cadastro ----------

  function _validarRazaoUnica(razao, ignorarId) {
    var conflito = OBRAFLOW.Db.lerTabela('Fornecedores').filter(function (f) {
      return _normalizar(f.razao_social_ficticia) === _normalizar(razao) &&
        String(f.fornecedor_id) !== String(ignorarId || '');
    })[0];
    if (conflito) {
      throw _erroValidacao('Já existe um fornecedor com a razão social "' + razao + '": ' + conflito.fornecedor_id + '.', { campo: 'razao_social_ficticia', valor: razao, fornecedor_id: conflito.fornecedor_id });
    }
  }

  function _validarCnpj(cnpj, ignorarId) {
    if (!cnpj) return '';
    var digitos = cnpj.replace(/\D/g, '');
    if (digitos.length !== 14) {
      throw _erroValidacao('O CNPJ deve ter 14 dígitos (com ou sem pontuação).', { campo: 'cnpj', valor: cnpj });
    }
    var conflito = OBRAFLOW.Db.lerTabela('Fornecedores').filter(function (f) {
      return String(f.cnpj || '').replace(/\D/g, '') === digitos &&
        String(f.fornecedor_id) !== String(ignorarId || '');
    })[0];
    if (conflito) {
      throw _erroValidacao('Já existe um fornecedor com o CNPJ informado: ' + conflito.fornecedor_id + '.', { campo: 'cnpj', fornecedor_id: conflito.fornecedor_id });
    }
    return cnpj;
  }

  function _validarEmail(email, campo) {
    if (!email) return '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw _erroValidacao('E-mail inválido: "' + email + '".', { campo: campo || 'email', valor: email });
    }
    return email;
  }

  function _validarDadosFornecedor(dados, atual) {
    var prazo = _inteiro(dados, 'prazo_entrega_dias_simulado', true);
    if (prazo < 0) {
      throw _erroValidacao('O prazo de entrega não pode ser negativo.', { campo: 'prazo_entrega_dias_simulado', valor: prazo });
    }
    var razao = _texto(dados, 'razao_social_ficticia', true, 200);
    _validarRazaoUnica(razao, atual ? atual.fornecedor_id : null);
    return {
      razao_social_ficticia: razao,
      nome_fantasia_ficticio: _texto(dados, 'nome_fantasia_ficticio', true, 200),
      especialidade: _texto(dados, 'especialidade', true, 300),
      condicao_pagamento_simulada: _texto(dados, 'condicao_pagamento_simulada', true, 60),
      prazo_entrega_dias_simulado: prazo,
      cidade_referencia_ficticia: _texto(dados, 'cidade_referencia_ficticia', true, 120),
      cnpj: _validarCnpj(_texto(dados, 'cnpj', false, 20), atual ? atual.fornecedor_id : null),
      telefone: _texto(dados, 'telefone', false, 30),
      email: _validarEmail(_texto(dados, 'email', false, 120), 'email'),
      endereco: _texto(dados, 'endereco', false, 300),
      observacoes: _texto(dados, 'observacoes', false, 500) || OBSERVACAO_PADRAO
    };
  }

  function _prepararDominios(valores) {
    ['razao_social_ficticia', 'nome_fantasia_ficticio', 'especialidade',
      'condicao_pagamento_simulada', 'cidade_referencia_ficticia', 'observacoes'
    ].forEach(function (campo) { _estender('Fornecedores', campo, [valores[campo]]); });
  }

  // ---------- consultas de apoio ----------

  function _relacoesDoFornecedor(fornecedorId) {
    return OBRAFLOW.Db.lerTabela('Produto_Fornecedor').filter(function (r) {
      return String(r.fornecedor_principal_id) === String(fornecedorId) ||
        String(r.fornecedor_alternativo_id || '') === String(fornecedorId);
    });
  }

  function _valorAtualizadoConta(conta) {
    return OBRAFLOW.Util.round2(
      (Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) +
      (Number(conta.juros) || 0) + (Number(conta.multa) || 0));
  }

  function _saldoContasPagar(fornecedorId) {
    var pagamentosPorConta = {};
    OBRAFLOW.Db.lerTabela('Pagamentos').forEach(function (p) {
      var id = String(p.conta_pagar_id);
      pagamentosPorConta[id] = OBRAFLOW.Util.round2((pagamentosPorConta[id] || 0) + (Number(p.valor_pago) || 0));
    });
    var aberto = 0;
    var vencido = 0;
    var contasAbertas = 0;
    var contasVencidas = 0;
    OBRAFLOW.Db.lerTabela('Contas_a_Pagar').filter(function (c) {
      return String(c.fornecedor_id) === String(fornecedorId);
    }).forEach(function (c) {
      var saldo = OBRAFLOW.Util.round2(_valorAtualizadoConta(c) - (pagamentosPorConta[String(c.conta_pagar_id)] || 0));
      if (saldo > 0) {
        aberto = OBRAFLOW.Util.round2(aberto + saldo);
        contasAbertas++;
        if (c.status_conta === 'Vencida') {
          vencido = OBRAFLOW.Util.round2(vencido + saldo);
          contasVencidas++;
        }
      }
    });
    return {
      saldo_aberto: aberto,
      saldo_vencido: vencido,
      contas_abertas: contasAbertas,
      contas_vencidas: contasVencidas,
      fonte: 'Contas a pagar e pagamentos (saldo recalculado menos os pagamentos, com os encargos até a data de referência).'
    };
  }

  function _resumoFornecedor(sessao, fornecedor, categoriasPorId) {
    var saida = _filtrar(sessao, fornecedor);
    var ids = _categoriasDoFornecedor(fornecedor.fornecedor_id);
    saida.categorias = ids.map(function (id) {
      var categoria = categoriasPorId ? categoriasPorId[id] : OBRAFLOW.Db.obterPorId('Categorias', id);
      return { categoria_id: id, categoria: categoria ? categoria.categoria : id };
    });
    var relacoes = _relacoesDoFornecedor(fornecedor.fornecedor_id);
    saida.produtos_principal = relacoes.filter(function (r) {
      return String(r.fornecedor_principal_id) === String(fornecedor.fornecedor_id);
    }).length;
    saida.produtos_alternativo = relacoes.length - saida.produtos_principal;
    saida.ativo = _estaAtivo(fornecedor);
    return saida;
  }

  function _mapaCategorias() {
    var mapa = {};
    OBRAFLOW.Db.lerTabela('Categorias').forEach(function (c) { mapa[String(c.categoria_id)] = c; });
    return mapa;
  }

  // ---------- leitura ----------

  function catalogo(sessao) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    var fornecedores = OBRAFLOW.Db.lerTabela('Fornecedores');
    var categorias = OBRAFLOW.Db.lerTabela('Categorias').map(function (c) {
      var daCategoria = fornecedores.filter(function (f) {
        return _categoriasDoFornecedor(f.fornecedor_id).indexOf(String(c.categoria_id)) !== -1;
      });
      return {
        categoria_id: c.categoria_id,
        categoria: c.categoria,
        total_fornecedores: daCategoria.length,
        fornecedores_ativos: daCategoria.filter(_estaAtivo).length
      };
    });
    categorias.sort(function (a, b) { return String(a.categoria_id) < String(b.categoria_id) ? -1 : 1; });
    var condicoes = {};
    fornecedores.forEach(function (f) { if (f.condicao_pagamento_simulada) condicoes[f.condicao_pagamento_simulada] = true; });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar')
      },
      categorias: categorias,
      condicoes_pagamento: Object.keys(condicoes).sort(),
      status_fornecedor: STATUS_EDITAVEIS.slice()
    };
  }

  function resumo(sessao) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    var fornecedores = OBRAFLOW.Db.lerTabela('Fornecedores');
    var produtos = OBRAFLOW.Db.lerTabela('Produtos');
    var relacoes = OBRAFLOW.Db.lerTabela('Produto_Fornecedor');
    var comRelacao = {};
    relacoes.forEach(function (r) { comRelacao[String(r.produto_id)] = true; });
    var porCategoria = {};
    fornecedores.forEach(function (f) {
      _categoriasDoFornecedor(f.fornecedor_id).forEach(function (id) {
        porCategoria[id] = porCategoria[id] || { categoria_id: id, total: 0, ativos: 0 };
        porCategoria[id].total++;
        if (_estaAtivo(f)) porCategoria[id].ativos++;
      });
    });
    return {
      total_fornecedores: fornecedores.length,
      fornecedores_ativos: fornecedores.filter(_estaAtivo).length,
      fornecedores_inativos: fornecedores.filter(function (f) { return !_estaAtivo(f); }).length,
      relacoes_categoria: OBRAFLOW.Db.contar('Fornecedor_Categorias'),
      relacoes_produto_fornecedor: relacoes.length,
      produtos_sem_fornecedor: produtos.filter(function (p) { return !comRelacao[String(p.produto_id)]; }).length,
      por_categoria: Object.keys(porCategoria).sort().map(function (k) { return porCategoria[k]; })
    };
  }

  function listarFornecedores(sessao, opcoes) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = opcoes.pagina === undefined ? 1 : Number(opcoes.pagina);
    if (!isFinite(pagina) || Math.floor(pagina) !== pagina || pagina < 1) {
      throw _erroValidacao('Página deve ser um inteiro a partir de 1.', { campo: 'pagina', valor: opcoes.pagina });
    }
    var tamanho = opcoes.tamanho === undefined ? 20 : Number(opcoes.tamanho);
    if (!isFinite(tamanho) || Math.floor(tamanho) !== tamanho || tamanho < 1) {
      throw _erroValidacao('Tamanho da página deve ser um inteiro positivo.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    tamanho = Math.max(5, Math.min(100, tamanho));
    var ordenarPor = opcoes.ordenar_por ? String(opcoes.ordenar_por) : 'fornecedor_id';
    var ordenaveis = ['fornecedor_id', 'razao_social_ficticia', 'nome_fantasia_ficticio', 'prazo_entrega_dias_simulado', 'status'];
    if (ordenaveis.indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor, dominio: ordenaveis });
    }
    var ordem = String(opcoes.ordem || 'asc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('Ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: ordem });
    }
    var status = opcoes.status ? String(opcoes.status) : '';
    if (status && STATUS_EDITAVEIS.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_EDITAVEIS.slice() });
    }
    if (opcoes.categoria_id && !OBRAFLOW.Db.obterPorId('Categorias', String(opcoes.categoria_id))) {
      throw _erroValidacao('Categoria não encontrada: ' + opcoes.categoria_id, { campo: 'categoria_id', valor: opcoes.categoria_id });
    }
    var busca = _normalizar(opcoes.busca || '');
    var filtrados = OBRAFLOW.Db.lerTabela('Fornecedores').filter(function (f) {
      if (status === 'Ativo' && !_estaAtivo(f)) return false;
      if (status === 'Inativo' && _estaAtivo(f)) return false;
      if (opcoes.categoria_id && _categoriasDoFornecedor(f.fornecedor_id).indexOf(String(opcoes.categoria_id)) === -1) return false;
      if (opcoes.condicao_pagamento && String(f.condicao_pagamento_simulada) !== String(opcoes.condicao_pagamento)) return false;
      if (busca) {
        var texto = _normalizar([f.fornecedor_id, f.razao_social_ficticia, f.nome_fantasia_ficticio,
          f.especialidade, f.cidade_referencia_ficticia, f.cnpj, f.email].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    var fator = ordem === 'desc' ? -1 : 1;
    filtrados.sort(function (a, b) {
      var va = a[ordenarPor];
      var vb = b[ordenarPor];
      var comparacao;
      if (typeof va === 'number' && typeof vb === 'number') comparacao = va - vb;
      else {
        var sa = _normalizar(va); var sb = _normalizar(vb);
        comparacao = sa < sb ? -1 : (sa > sb ? 1 : 0);
      }
      if (comparacao !== 0) return comparacao * fator;
      return String(a.fornecedor_id) < String(b.fornecedor_id) ? -1 : 1;
    });
    var total = filtrados.length;
    var paginas = total === 0 ? 0 : Math.ceil(total / tamanho);
    var paginaAjustada = false;
    if (paginas > 0 && pagina > paginas) { pagina = paginas; paginaAjustada = true; }
    var inicio = (pagina - 1) * tamanho;
    var mapa = _mapaCategorias();
    return {
      modulo_id: MODULO_ID,
      itens: filtrados.slice(inicio, inicio + tamanho).map(function (f) { return _resumoFornecedor(sessao, f, mapa); }),
      total: total,
      pagina: pagina,
      paginas: paginas,
      tamanho: tamanho,
      pagina_ajustada: paginaAjustada,
      ordenar_por: ordenarPor,
      ordem: ordem
    };
  }

  function detalheFornecedor(sessao, fornecedorId) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    var id = OBRAFLOW.Util.textoObrigatorio(fornecedorId, 'fornecedor_id');
    var fornecedor = OBRAFLOW.Db.obterPorId('Fornecedores', id);
    if (!fornecedor) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Fornecedor não encontrado: ' + id, { fornecedor_id: id });
    }
    var detalhe = _resumoFornecedor(sessao, fornecedor, _mapaCategorias());
    var produtos = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtos[String(p.produto_id)] = p; });
    detalhe.produtos = _relacoesDoFornecedor(id).map(function (r) {
      var produto = produtos[String(r.produto_id)];
      var linha = {
        relacao_id: r.relacao_id,
        produto_id: r.produto_id,
        sku: r.sku,
        produto: produto ? produto.produto : null,
        categoria_id: produto ? produto.categoria_id : null,
        papel: String(r.fornecedor_principal_id) === id ? 'PRINCIPAL' : 'ALTERNATIVO',
        fornecedor_principal_id: r.fornecedor_principal_id,
        fornecedor_alternativo_id: r.fornecedor_alternativo_id || '',
        'custo_compra_simulado_R$': r['custo_compra_simulado_R$'],
        unidade_compra: r.unidade_compra,
        prazo_entrega_dias_simulado: r.prazo_entrega_dias_simulado
      };
      return _filtrar(sessao, linha);
    });
    detalhe.produtos.sort(function (a, b) { return String(a.produto_id) < String(b.produto_id) ? -1 : 1; });
    var compras = OBRAFLOW.Db.lerTabela('Compras').filter(function (c) { return String(c.fornecedor_id) === id; });
    var porStatus = {};
    var valorCompras = 0;
    compras.forEach(function (c) {
      porStatus[c.status_compra] = (porStatus[c.status_compra] || 0) + 1;
      if (c.status_compra !== 'Cancelada') {
        valorCompras = OBRAFLOW.Util.round2(valorCompras +
          (Number(c.valor_produtos) || 0) - (Number(c.desconto) || 0) + (Number(c.frete) || 0));
      }
    });
    detalhe.compras = OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, MODULO_COMPRAS, {
      quantidade_total: compras.length,
      por_status: porStatus,
      valor_total_compras: valorCompras,
      fonte: 'Compras (valor recalculado produtos − desconto + frete, sem canceladas)'
    });
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS_PAGAR, 'visualizar')) {
      detalhe.financeiro = _saldoContasPagar(id);
    }
    return detalhe;
  }

  // ---------- escrita ----------

  function criarFornecedor(sessao, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'criar');
    dados = dados || {};
    if (!OBRAFLOW.Util.ehVazio(dados.fornecedor_id)) {
      throw _erroValidacao('O fornecedor_id é gerado pelo sistema e não pode ser informado na criação.', { campo: 'fornecedor_id' });
    }
    var chave = dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    if (!chave) {
      throw _erroValidacao('A criação de fornecedor exige chave_idempotencia para proteger contra reenvio duplicado.', { campo: 'chave_idempotencia' });
    }
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var categoriasIds = _categoriasSolicitadas(dados);
    if (!categoriasIds) {
      throw _erroValidacao('Informe as categorias atendidas (categorias_ids).', { campo: 'categorias_ids' });
    }
    var valores = _validarDadosFornecedor(dados, null);
    var status = dados.status ? String(dados.status).trim() : 'Ativo';
    if (STATUS_EDITAVEIS.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_EDITAVEIS.slice() });
    }
    var transacao = OBRAFLOW.Transacao.executar('FORNECEDORES_CRIAR', chave, function (ctx) {
      _validarRazaoUnica(valores.razao_social_ficticia, null);
      _prepararDominios(valores);
      _estender('Fornecedores', 'categorias_atendidas', [_textoCategorias(categoriasIds)]);
      var agora = new Date();
      var registro = OBRAFLOW.Util.clonarProfundo(valores);
      registro.fornecedor_id = _proximoIdNumerico('Fornecedores', 'fornecedor_id', /^FORN-(\d+)$/, 'FORN', 4);
      // O domínio de fornecedor_id foi gerado dos 15 IDs migrados;
      // estende (só adiciona) com o novo ID, como a F06 fez com
      // Categorias.categoria_id.
      _estender('Fornecedores', 'fornecedor_id', [registro.fornecedor_id]);
      registro.categorias_atendidas = _textoCategorias(categoriasIds);
      registro.status = status;
      registro.origem_dados = ORIGEM_MANUAL;
      registro.criado_em = agora;
      registro.criado_por = sessao.usuario_id;
      registro.atualizado_em = agora;
      registro.atualizado_por = sessao.usuario_id;
      var inserido = OBRAFLOW.Db.inserir('Fornecedores', registro);
      categoriasIds.forEach(function (categoriaId) {
        _inserirJuncao(inserido.fornecedor_id, categoriaId, sessao, ctx.operacao_id);
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'FORNECEDOR_CRIADO',
        entidade: 'Fornecedores', registro_id: inserido.fornecedor_id,
        valor_depois: {
          razao_social_ficticia: inserido.razao_social_ficticia,
          categorias: categoriasIds, status: inserido.status
        },
        motivo: 'Fornecedor criado na F07.', operacao_id: ctx.operacao_id
      });
      return { fornecedor: _resumoFornecedor(sessao, inserido, _mapaCategorias()), auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Fornecedores', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function editarFornecedor(sessao, fornecedorId, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(fornecedorId, 'fornecedor_id');
    var atual = OBRAFLOW.Db.obterPorId('Fornecedores', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Fornecedor não encontrado: ' + id, { fornecedor_id: id });
    }
    if (dados.fornecedor_id !== undefined && String(dados.fornecedor_id) !== id) {
      throw _erroValidacao('O fornecedor_id não pode ser alterado.', { campo: 'fornecedor_id' });
    }
    if (dados.origem_dados !== undefined && String(dados.origem_dados) !== String(atual.origem_dados)) {
      throw _erroValidacao('A origem dos dados é imutável.', { campo: 'origem_dados' });
    }
    var permitidos = CAMPOS_EDITAVEIS.concat(['categorias_ids', 'categorias_atendidas', 'fornecedor_id', 'origem_dados', 'chave_idempotencia']);
    var desconhecidos = Object.keys(dados).filter(function (campo) { return permitidos.indexOf(campo) === -1; });
    if (desconhecidos.length) {
      throw _erroValidacao('Campos não editáveis ou desconhecidos: ' + desconhecidos.join(', ') + '. O status é alterado pela operação de status.', { campo: desconhecidos[0] });
    }
    var tocados = CAMPOS_EDITAVEIS.filter(function (campo) { return dados[campo] !== undefined; });
    var categoriasIds = _categoriasSolicitadas(dados);
    if (!tocados.length && !categoriasIds) {
      throw _erroValidacao('Nenhuma alteração informada para o fornecedor.', { campo: 'alteracoes' });
    }
    var resultante = OBRAFLOW.Util.clonarProfundo(atual);
    tocados.forEach(function (campo) { resultante[campo] = dados[campo]; });
    var valores = _validarDadosFornecedor(resultante, atual);
    var chave = _chave(dados, 'F07-FORN-ED');
    var transacao = OBRAFLOW.Transacao.executar('FORNECEDORES_EDITAR', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Fornecedores', id);
      var categoriasResultado = null;
      if (categoriasIds) {
        categoriasResultado = _aplicarCategorias(id, categoriasIds, sessao, ctx.operacao_id);
      }
      var efetivas = {};
      Object.keys(valores).forEach(function (campo) {
        if (String(antes[campo] === undefined ? '' : antes[campo]) !== String(valores[campo] === undefined ? '' : valores[campo])) {
          efetivas[campo] = valores[campo];
        }
      });
      var categoriasMudaram = categoriasResultado &&
        _textoCategorias(categoriasResultado.antes) !== _textoCategorias(categoriasResultado.depois);
      if (categoriasMudaram) {
        efetivas.categorias_atendidas = _textoCategorias(categoriasResultado.depois);
        _estender('Fornecedores', 'categorias_atendidas', [efetivas.categorias_atendidas]);
      }
      if (!Object.keys(efetivas).length) {
        return { fornecedor: _resumoFornecedor(sessao, antes, _mapaCategorias()), sem_alteracoes: true, auditoria_registrada: false };
      }
      _prepararDominios(valores);
      efetivas.atualizado_em = new Date();
      efetivas.atualizado_por = sessao.usuario_id;
      var atualizado = OBRAFLOW.Db.atualizar('Fornecedores', id, efetivas);
      var antesResumo = {};
      Object.keys(efetivas).forEach(function (campo) {
        if (campo !== 'atualizado_em' && campo !== 'atualizado_por') antesResumo[campo] = antes[campo];
      });
      if (categoriasResultado) antesResumo.categorias = categoriasResultado.antes;
      var depoisResumo = OBRAFLOW.Util.clonarProfundo(efetivas);
      if (categoriasResultado) depoisResumo.categorias = categoriasResultado.depois;
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'FORNECEDOR_EDITADO',
        entidade: 'Fornecedores', registro_id: id,
        valor_antes: antesResumo, valor_depois: depoisResumo,
        motivo: 'Fornecedor editado na F07.', operacao_id: ctx.operacao_id
      });
      return { fornecedor: _resumoFornecedor(sessao, atualizado, _mapaCategorias()), sem_alteracoes: false, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Fornecedores', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function alterarStatusFornecedor(sessao, fornecedorId, novoStatus, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(fornecedorId, 'fornecedor_id');
    var status = String(novoStatus || '').trim();
    if (STATUS_EDITAVEIS.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_EDITAVEIS.slice() });
    }
    var atual = OBRAFLOW.Db.obterPorId('Fornecedores', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Fornecedor não encontrado: ' + id, { fornecedor_id: id });
    }
    var chave = _chave(dados, 'F07-FORN-ST');
    var transacao = OBRAFLOW.Transacao.executar('FORNECEDORES_STATUS', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Fornecedores', id);
      var avisos = [];
      if (status === 'Inativo') {
        var comprasAbertas = OBRAFLOW.Db.lerTabela('Compras').filter(function (c) {
          return String(c.fornecedor_id) === id &&
            (c.status_compra === 'Pendente' || c.status_compra === 'Parcialmente recebida');
        }).length;
        if (comprasAbertas) {
          avisos.push('INATIVADO_COM_COMPRAS_ABERTAS: ' + comprasAbertas + ' compra(s) pendente(s)/parcial(is) preservadas; novas compras devem usar fornecedor ativo (F09).');
        }
        var saldo = _saldoContasPagar(id);
        if (saldo.saldo_aberto > 0) {
          avisos.push('INATIVADO_COM_SALDO_A_PAGAR: saldo aberto de R$ ' + saldo.saldo_aberto + ' preservado.');
        }
      }
      if (antes.status === status) {
        return { fornecedor: _resumoFornecedor(sessao, antes, _mapaCategorias()), sem_alteracoes: true, avisos: avisos, auditoria_registrada: false };
      }
      var atualizado = OBRAFLOW.Db.atualizar('Fornecedores', id, {
        status: status, atualizado_em: new Date(), atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO,
        operacao: status === 'Inativo' ? 'FORNECEDOR_INATIVADO' : 'FORNECEDOR_REATIVADO',
        entidade: 'Fornecedores', registro_id: id,
        valor_antes: antes.status, valor_depois: status,
        motivo: 'Status do fornecedor alterado na F07.' + (avisos.length ? ' ' + avisos.join(' ') : ''),
        operacao_id: ctx.operacao_id
      });
      return { fornecedor: _resumoFornecedor(sessao, atualizado, _mapaCategorias()), sem_alteracoes: false, avisos: avisos, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Fornecedores', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function _validarFornecedorParaProduto(fornecedorId, produto, papel) {
    var fornecedor = OBRAFLOW.Db.obterPorId('Fornecedores', fornecedorId);
    if (!fornecedor) {
      throw _erroValidacao('Fornecedor ' + papel + ' não encontrado: ' + fornecedorId, { campo: 'fornecedor_' + papel + '_id', valor: fornecedorId });
    }
    if (!_estaAtivo(fornecedor)) {
      throw _erroValidacao('O fornecedor ' + papel + ' "' + fornecedor.nome_fantasia_ficticio + '" está inativo e não pode ser vinculado a produtos.', { campo: 'fornecedor_' + papel + '_id', valor: fornecedorId });
    }
    if (_categoriasDoFornecedor(fornecedorId).indexOf(String(produto.categoria_id)) === -1) {
      throw _erroValidacao(
        'O fornecedor ' + papel + ' "' + fornecedor.nome_fantasia_ficticio + '" não atende à categoria ' + produto.categoria_id + ' do produto ' + produto.produto_id + '.',
        { campo: 'fornecedor_' + papel + '_id', valor: fornecedorId, categoria_id: produto.categoria_id });
    }
    return fornecedor;
  }

  /**
   * Define (cria ou atualiza) a relação Produto_Fornecedor de um
   * produto: fornecedor principal, alternativo opcional, custo de
   * compra de referência e prazo. A unidade de compra é a do produto.
   */
  function definirRelacaoProdutoFornecedor(sessao, produtoId, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(produtoId, 'produto_id');
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { produto_id: id });
    }
    var principalId = _texto(dados, 'fornecedor_principal_id', true, 20);
    var alternativoId = _texto(dados, 'fornecedor_alternativo_id', false, 20);
    if (alternativoId && alternativoId === principalId) {
      throw _erroValidacao('O fornecedor alternativo deve ser diferente do principal.', { campo: 'fornecedor_alternativo_id', valor: alternativoId });
    }
    var principal = _validarFornecedorParaProduto(principalId, produto, 'principal');
    if (alternativoId) _validarFornecedorParaProduto(alternativoId, produto, 'alternativo');
    var custo = _decimal(dados, 'custo_compra_simulado_R$', true);
    if (!(custo > 0)) {
      throw _erroValidacao('O custo de compra da relação deve ser maior que zero.', { campo: 'custo_compra_simulado_R$', valor: custo });
    }
    var unidadeCompra = _texto(dados, 'unidade_compra', false, 20) || produto.unidade_compra;
    if (unidadeCompra !== produto.unidade_compra) {
      throw _erroValidacao(
        'A unidade de compra da relação deve ser a unidade de compra do produto ("' + produto.unidade_compra + '"), para preservar as conversões CB-03.',
        { campo: 'unidade_compra', valor: unidadeCompra, unidade_produto: produto.unidade_compra });
    }
    var prazo = _inteiro(dados, 'prazo_entrega_dias_simulado', false, principal.prazo_entrega_dias_simulado);
    if (prazo < 0) {
      throw _erroValidacao('O prazo de entrega não pode ser negativo.', { campo: 'prazo_entrega_dias_simulado', valor: prazo });
    }
    var chave = _chave(dados, 'F07-PF');
    var transacao = OBRAFLOW.Transacao.executar('FORNECEDORES_RELACAO_PRODUTO', chave, function (ctx) {
      var existente = OBRAFLOW.Db.lerTabela('Produto_Fornecedor').filter(function (r) {
        return String(r.produto_id) === id;
      })[0];
      var valores = {
        produto_id: id,
        sku: produto.sku,
        fornecedor_principal_id: principalId,
        fornecedor_alternativo_id: alternativoId,
        'custo_compra_simulado_R$': custo,
        unidade_compra: unidadeCompra,
        prazo_entrega_dias_simulado: prazo,
        origem_dados: existente ? existente.origem_dados : ORIGEM_MANUAL
      };
      _estender('Produto_Fornecedor', 'origem_dados', [ORIGEM_MANUAL]);
      var relacao;
      var criada = false;
      if (existente) {
        relacao = OBRAFLOW.Db.atualizar('Produto_Fornecedor', existente.relacao_id, valores);
      } else {
        valores.relacao_id = _proximoIdNumerico('Produto_Fornecedor', 'relacao_id', /^PF-(\d+)$/, 'PF', 6);
        relacao = OBRAFLOW.Db.inserir('Produto_Fornecedor', valores);
        criada = true;
      }
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'RELACAO_PRODUTO_FORNECEDOR_DEFINIDA',
        entidade: 'Produto_Fornecedor', registro_id: relacao.relacao_id,
        valor_antes: existente ? {
          fornecedor_principal_id: existente.fornecedor_principal_id,
          fornecedor_alternativo_id: existente.fornecedor_alternativo_id || '',
          'custo_compra_simulado_R$': existente['custo_compra_simulado_R$']
        } : null,
        valor_depois: {
          produto_id: id, fornecedor_principal_id: principalId,
          fornecedor_alternativo_id: alternativoId, 'custo_compra_simulado_R$': custo
        },
        motivo: (criada ? 'Relação produto×fornecedor criada' : 'Relação produto×fornecedor atualizada') + ' na F07.',
        operacao_id: ctx.operacao_id
      });
      return { relacao: _filtrar(sessao, relacao), criada: criada, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Produto_Fornecedor', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- validação estrutural (instalação) ----------

  function validarCadastros() {
    registrarExtensaoF07();
    var problemas = [];
    var avisos = [];
    var modulo = OBRAFLOW.Db.obterPorId('Modulos', MODULO_ID);
    if (!modulo) problemas.push('Módulo não encontrado: ' + MODULO_ID);
    else if (modulo.nome_modulo !== MODULO) problemas.push('Módulo ' + MODULO_ID + ' com nome divergente: ' + modulo.nome_modulo);
    ['Fornecedores', 'Fornecedor_Categorias', 'Produto_Fornecedor', 'Categorias', 'Produtos'].forEach(function (tabela) {
      if (!OBRAFLOW.Schema.existeDefinicao(tabela)) problemas.push('Tabela não definida no esquema: ' + tabela);
    });
    var categorias = _mapaCategorias();
    var fornecedores = OBRAFLOW.Db.lerTabela('Fornecedores');
    var fornecedorPorId = {};
    fornecedores.forEach(function (f) { fornecedorPorId[String(f.fornecedor_id)] = f; });
    var razoes = {};
    var cnpjs = {};
    fornecedores.forEach(function (f) {
      var razao = _normalizar(f.razao_social_ficticia);
      if (razoes[razao]) problemas.push('Razão social duplicada: ' + f.razao_social_ficticia + ' (' + razoes[razao] + ' e ' + f.fornecedor_id + ')');
      razoes[razao] = f.fornecedor_id;
      var cnpj = String(f.cnpj || '').replace(/\D/g, '');
      if (cnpj) {
        if (cnpjs[cnpj]) problemas.push('CNPJ duplicado: ' + f.cnpj);
        cnpjs[cnpj] = f.fornecedor_id;
      }
      var juncao = _categoriasDoFornecedor(f.fornecedor_id);
      var texto = _ordenarCategorias(_parseCategoriasTexto(f.categorias_atendidas));
      if (!juncao.length) {
        avisos.push(f.fornecedor_id + ': junção Fornecedor_Categorias vazia (execute a instalação F07 para semear a partir do texto).');
      } else if (_textoCategorias(juncao) !== _textoCategorias(texto)) {
        problemas.push(f.fornecedor_id + ': texto de categorias ("' + f.categorias_atendidas + '") diverge da junção ("' + _textoCategorias(juncao) + '").');
      }
    });
    var pares = {};
    OBRAFLOW.Db.lerTabela('Fornecedor_Categorias').forEach(function (r) {
      var par = r.fornecedor_id + '|' + r.categoria_id;
      if (pares[par]) problemas.push('Junção duplicada: ' + par);
      pares[par] = r.relacao_id;
      if (!fornecedorPorId[String(r.fornecedor_id)]) problemas.push(r.relacao_id + ': fornecedor inexistente ' + r.fornecedor_id);
      if (!categorias[String(r.categoria_id)]) problemas.push(r.relacao_id + ': categoria inexistente ' + r.categoria_id);
    });
    var produtos = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtos[String(p.produto_id)] = p; });
    var produtosComRelacao = {};
    OBRAFLOW.Db.lerTabela('Produto_Fornecedor').forEach(function (r) {
      if (produtosComRelacao[String(r.produto_id)]) {
        problemas.push('Produto com mais de uma relação Produto_Fornecedor: ' + r.produto_id);
      }
      produtosComRelacao[String(r.produto_id)] = r.relacao_id;
      var produto = produtos[String(r.produto_id)];
      if (!produto) {
        problemas.push(r.relacao_id + ': produto inexistente ' + r.produto_id);
        return;
      }
      if (String(r.sku) !== String(produto.sku)) problemas.push(r.relacao_id + ': SKU divergente do produto ' + r.produto_id);
      ['fornecedor_principal_id', 'fornecedor_alternativo_id'].forEach(function (campo) {
        var fornecedorId = String(r[campo] || '');
        if (!fornecedorId) return;
        if (!fornecedorPorId[fornecedorId]) {
          problemas.push(r.relacao_id + ': ' + campo + ' inexistente ' + fornecedorId);
        } else if (_categoriasDoFornecedor(fornecedorId).length &&
          _categoriasDoFornecedor(fornecedorId).indexOf(String(produto.categoria_id)) === -1) {
          problemas.push(r.relacao_id + ': ' + campo + ' ' + fornecedorId + ' não atende à categoria ' + produto.categoria_id + ' do produto.');
        }
      });
      if (String(r.fornecedor_principal_id) === String(r.fornecedor_alternativo_id || '')) {
        problemas.push(r.relacao_id + ': fornecedor alternativo igual ao principal.');
      }
    });
    var semFornecedor = Object.keys(produtos).filter(function (id) { return !produtosComRelacao[id]; });
    if (semFornecedor.length) {
      avisos.push(semFornecedor.length + ' produto(s) sem relação Produto_Fornecedor: ' + semFornecedor.slice(0, 10).join(', ') + (semFornecedor.length > 10 ? '…' : ''));
    }
    return {
      modulo_id: MODULO_ID,
      contagens: {
        fornecedores: fornecedores.length,
        relacoes_categoria: OBRAFLOW.Db.contar('Fornecedor_Categorias'),
        relacoes_produto_fornecedor: OBRAFLOW.Db.contar('Produto_Fornecedor'),
        produtos_sem_fornecedor: semFornecedor.length
      },
      problemas: problemas,
      avisos: avisos,
      valido: problemas.length === 0
    };
  }

  // ---------- helpers públicos para a F09 (Compras) ----------

  /** Relação Produto_Fornecedor do produto (ou null). Leitura pura. */
  function relacaoProdutoFornecedor(produtoId) {
    var relacoes = OBRAFLOW.Db.lerTabela('Produto_Fornecedor').filter(function (r) {
      return String(r.produto_id) === String(produtoId);
    });
    return relacoes.length ? relacoes[0] : null;
  }

  /**
   * Valida se o fornecedor pode fornecer o produto numa compra nova
   * (F09): fornecedor ativo, categoria do produto atendida e relação
   * Produto_Fornecedor com o fornecedor como principal ou
   * alternativo. Devolve { fornecedor, relacao, papel } ou lança
   * VALIDACAO com a causa — a F09 não duplica esta lógica.
   */
  function validarFornecedorParaCompra(fornecedorId, produtoId) {
    var produto = OBRAFLOW.Db.obterPorId('Produtos', produtoId);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + produtoId, { campo: 'produto_id', valor: produtoId });
    }
    var fornecedor = _validarFornecedorParaProduto(fornecedorId, produto, 'da compra');
    var relacao = relacaoProdutoFornecedor(produtoId);
    if (!relacao) {
      throw _erroValidacao('O produto ' + produtoId + ' não tem relação Produto_Fornecedor: defina o fornecedor na F07 antes de comprar.',
        { campo: 'produto_id', valor: produtoId });
    }
    var papel = String(relacao.fornecedor_principal_id) === String(fornecedorId) ? 'principal'
      : (String(relacao.fornecedor_alternativo_id || '') === String(fornecedorId) ? 'alternativo' : null);
    if (!papel) {
      throw _erroValidacao('O fornecedor ' + fornecedorId + ' não é o principal nem o alternativo do produto ' + produtoId +
        ' (principal: ' + relacao.fornecedor_principal_id + '). Ajuste a relação na F07 ou compre do fornecedor da relação.',
        { campo: 'fornecedor_id', valor: fornecedorId, produto_id: produtoId, fornecedor_principal_id: relacao.fornecedor_principal_id });
    }
    return { fornecedor: fornecedor, relacao: relacao, papel: papel, produto: produto };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    STATUS_EDITAVEIS: STATUS_EDITAVEIS.slice(),
    CAMPOS_EDITAVEIS: CAMPOS_EDITAVEIS.slice(),
    registrarExtensaoF07: registrarExtensaoF07,
    semearCategoriasFornecedores: semearCategoriasFornecedores,
    catalogo: catalogo,
    resumo: resumo,
    listarFornecedores: listarFornecedores,
    detalheFornecedor: detalheFornecedor,
    criarFornecedor: criarFornecedor,
    editarFornecedor: editarFornecedor,
    alterarStatusFornecedor: alterarStatusFornecedor,
    definirRelacaoProdutoFornecedor: definirRelacaoProdutoFornecedor,
    validarCadastros: validarCadastros,
    relacaoProdutoFornecedor: relacaoProdutoFornecedor,
    validarFornecedorParaCompra: validarFornecedorParaCompra
  };
})();
