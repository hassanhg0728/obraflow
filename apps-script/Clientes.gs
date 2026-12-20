/**
 * ObraFlow — Clientes.gs (F07)
 *
 * Responsabilidade: cadastro de clientes e exibição do limite de
 * crédito (ARQ-01 F07 — Fornecedores e clientes; critério: 180
 * clientes migrados conferem e o limite de crédito fica sinalizado —
 * PEN-T08-15: CB-23 + STS-051 "Restrição de crédito"; os 44 clientes
 * históricos acima do limite permanecem como estão, apenas
 * sinalizados).
 *
 * Regras:
 * - Backend autoritativo: a exposição de crédito é recalculada das
 *   contas a receber (saldo = valor atualizado recalculado − baixas
 *   confirmadas, a mesma definição do Dashboard F05; exposição do
 *   cliente = Σ saldos positivos das contas). Nenhum saldo enviado
 *   pelo cliente é aceito como verdade. Encargos dinâmicos até a data
 *   atual são da F12 (decisão TAR04-P02); aqui o atualizado usa os
 *   componentes gravados da base.
 * - Limite de crédito (PEN-01 + decisão de Hassán 2026-12-17): o valor
 *   do limite só é visível ao Proprietário e só ele define/altera o
 *   limite (operação própria, auditada). Quem pode ver Contas a
 *   Receber (Proprietário e Vendedor) vê a situação de crédito e a
 *   exposição — sem limite, disponível ou excedente, que revelariam o
 *   limite. Cliente novo criado por Vendedor nasce com limite zero.
 * - CB-23 (Calculos.avaliarLimiteCredito) avalia exposição × limite;
 *   avaliarCredito traduz a avaliação para a F10: venda a crédito
 *   acima do limite ou com restrição de crédito exige alçada do
 *   Proprietário (CB-24, auditada na F10); cliente inativo não
 *   compra; venda à vista não depende do limite.
 * - Restrição de crédito (STS-051) é decisão de crédito: aplicar ou
 *   remover exige "aprovar" no módulo Clientes (só o Proprietário na
 *   matriz TAR-05). Nenhum cadastro é apagado: inativar preserva
 *   vendas, contas e histórico.
 * - data_cadastro é imutável; documento e e-mail são únicos
 *   (normalizados). Documentos são fictícios na base sintética e não
 *   são validados como CPF/CNPJ reais.
 * - Escritas passam por Transacao (lock + idempotência + Operacoes),
 *   com auditoria antes/depois e invalidação do cache do dashboard.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Clientes = (function () {
  var MODULO_ID = 'MOD-03';
  var MODULO = 'Clientes';
  var MODULO_CONTAS_RECEBER = 'Contas a Receber e Recebimentos';
  var MODULO_VENDAS = 'Vendas';
  var TIPOS_CLIENTE = ['Consumidor final', 'Empresa/construtora', 'Pedreiro/profissional', 'Pequeno empreiteiro'];
  var STATUS_CLIENTE = ['Ativo', 'Inativo', 'Restrição de crédito'];
  var UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
    'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
  var OBSERVACAO_PADRAO = 'Cliente cadastrado manualmente no ObraFlow.';
  var CAMPOS_EDITAVEIS = [
    'tipo_cliente', 'nome_ficticio', 'nome_fantasia_ficticio', 'documento_ficticio',
    'telefone_ficticio', 'email_ficticio', 'cidade', 'uf',
    'condicao_pagamento_preferencial', 'observacoes'
  ];

  // ---------- extensão de domínios (padrão F03/F06) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  function registrarExtensaoF07() {
    OBRAFLOW.Fornecedores.registrarExtensaoF07();
    _estender('Clientes', 'uf', UFS);
    _estender('Clientes', 'observacoes', [OBSERVACAO_PADRAO]);
    try {
      var clientes = OBRAFLOW.Db.lerTabela('Clientes');
      ['cidade', 'condicao_pagamento_preferencial', 'observacoes'].forEach(function (campo) {
        _estender('Clientes', campo, clientes.map(function (c) { return c[campo]; }));
      });
    } catch (e) {
      if (e.codigo !== 'TABELA_AUSENTE' && e.codigo !== 'CONFIG_AUSENTE' && e.codigo !== 'CONFIG_INVALIDA') throw e;
    }
    return { extensao: 'F07-clientes', registrada: true };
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

  function _ehProprietario(sessao) {
    return sessao.perfil_acesso === OBRAFLOW.Permissoes.PERFIL_PROPRIETARIO;
  }

  function _podeVerFinanceiro(sessao) {
    return OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_CONTAS_RECEBER, 'visualizar');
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

  // ---------- exposição de crédito (recalculada) ----------

  function _valorAtualizadoConta(conta) {
    return OBRAFLOW.Util.round2(
      (Number(conta.valor_original) || 0) - (Number(conta.desconto) || 0) +
      (Number(conta.juros) || 0) + (Number(conta.multa) || 0));
  }

  function _exposicoesPorCliente() {
    var baixasPorConta = {};
    OBRAFLOW.Db.lerTabela('Recebimentos').forEach(function (r) {
      if (String(r.status_recebimento || '').toLowerCase().indexOf('confirm') !== 0) return;
      var id = String(r.conta_receber_id);
      baixasPorConta[id] = OBRAFLOW.Util.round2((baixasPorConta[id] || 0) + (Number(r.valor_recebido) || 0));
    });
    var porCliente = {};
    OBRAFLOW.Db.lerTabela('Contas_a_Receber').forEach(function (c) {
      // F10: conta de venda cancelada não expõe crédito (a conta fica
      // registrada com status Cancelada, sem apagar o rastro).
      if (String(c.status_conta || '') === 'Cancelada') return;
      var clienteId = String(c.cliente_id);
      var saldo = OBRAFLOW.Util.round2(_valorAtualizadoConta(c) - (baixasPorConta[String(c.conta_receber_id)] || 0));
      var acumulado = porCliente[clienteId] || {
        exposicao_atual: 0, saldo_vencido: 0, contas_abertas: 0, contas_vencidas: 0,
        contas_total: 0, recebido_confirmado: 0
      };
      acumulado.contas_total++;
      acumulado.recebido_confirmado = OBRAFLOW.Util.round2(
        acumulado.recebido_confirmado + (baixasPorConta[String(c.conta_receber_id)] || 0));
      if (saldo > 0) {
        acumulado.exposicao_atual = OBRAFLOW.Util.round2(acumulado.exposicao_atual + saldo);
        acumulado.contas_abertas++;
        if (c.status_conta === 'Vencida') {
          acumulado.saldo_vencido = OBRAFLOW.Util.round2(acumulado.saldo_vencido + saldo);
          acumulado.contas_vencidas++;
        }
      }
      porCliente[clienteId] = acumulado;
    });
    return porCliente;
  }

  function _exposicaoDoCliente(exposicoes, clienteId) {
    return exposicoes[String(clienteId)] || {
      exposicao_atual: 0, saldo_vencido: 0, contas_abertas: 0, contas_vencidas: 0,
      contas_total: 0, recebido_confirmado: 0
    };
  }

  function _situacaoCredito(cliente, exposicao) {
    if (cliente.status === 'Inativo') return 'INATIVO';
    if (cliente.status === 'Restrição de crédito') return 'RESTRICAO_DE_CREDITO';
    var limite = Number(cliente.limite_credito_simulado) || 0;
    if (exposicao.exposicao_atual > limite) return 'SOBRE_O_LIMITE';
    if (limite === 0) return 'SEM_LIMITE';
    return 'DENTRO_DO_LIMITE';
  }

  function _resumoCliente(sessao, cliente, exposicoes) {
    var saida = _filtrar(sessao, cliente);
    if (_podeVerFinanceiro(sessao)) {
      var exposicao = _exposicaoDoCliente(exposicoes, cliente.cliente_id);
      saida.exposicao_atual = exposicao.exposicao_atual;
      saida.saldo_vencido = exposicao.saldo_vencido;
      saida.contas_abertas = exposicao.contas_abertas;
      saida.situacao_credito = _situacaoCredito(cliente, exposicao);
      saida.inadimplente = exposicao.saldo_vencido > 0;
      if (_ehProprietario(sessao)) {
        var avaliacao = OBRAFLOW.Calculos.avaliarLimiteCredito({
          limite_credito: Number(cliente.limite_credito_simulado) || 0,
          exposicao_atual: exposicao.exposicao_atual,
          valor_venda_credito: 0
        });
        saida.disponivel_credito = avaliacao.disponivel_antes;
        saida.excedente_credito = avaliacao.excedente;
        saida.percentual_uso_limite = avaliacao.limite_credito > 0
          ? OBRAFLOW.Util.round2(avaliacao.exposicao_atual / avaliacao.limite_credito * 100)
          : null;
      }
    }
    return saida;
  }

  // ---------- validações de cadastro ----------

  function _documentoNormalizado(documento) {
    return String(documento || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  }

  function _validarDocumentoUnico(documento, ignorarId) {
    var alvo = _documentoNormalizado(documento);
    var conflito = OBRAFLOW.Db.lerTabela('Clientes').filter(function (c) {
      return _documentoNormalizado(c.documento_ficticio) === alvo &&
        String(c.cliente_id) !== String(ignorarId || '');
    })[0];
    if (conflito) {
      throw _erroValidacao('Já existe um cliente com o documento informado: ' + conflito.cliente_id + '.', { campo: 'documento_ficticio', cliente_id: conflito.cliente_id });
    }
  }

  function _validarEmail(email, ignorarId) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw _erroValidacao('E-mail inválido: "' + email + '".', { campo: 'email_ficticio', valor: email });
    }
    var conflito = OBRAFLOW.Db.lerTabela('Clientes').filter(function (c) {
      return _normalizar(c.email_ficticio) === _normalizar(email) &&
        String(c.cliente_id) !== String(ignorarId || '');
    })[0];
    if (conflito) {
      throw _erroValidacao('Já existe um cliente com o e-mail informado: ' + conflito.cliente_id + '.', { campo: 'email_ficticio', cliente_id: conflito.cliente_id });
    }
    return email;
  }

  function _validarDadosCliente(dados, atual) {
    var tipo = _texto(dados, 'tipo_cliente', true, 60);
    if (TIPOS_CLIENTE.indexOf(tipo) === -1) {
      throw _erroValidacao('Tipo de cliente inválido: ' + tipo, { campo: 'tipo_cliente', valor: tipo, dominio: TIPOS_CLIENTE.slice() });
    }
    var uf = _texto(dados, 'uf', true, 2).toUpperCase();
    if (UFS.indexOf(uf) === -1) {
      throw _erroValidacao('UF inválida: ' + uf, { campo: 'uf', valor: uf });
    }
    var documento = _texto(dados, 'documento_ficticio', true, 30);
    if (_documentoNormalizado(documento).length < 3) {
      throw _erroValidacao('O documento deve ter ao menos 3 caracteres alfanuméricos.', { campo: 'documento_ficticio', valor: documento });
    }
    _validarDocumentoUnico(documento, atual ? atual.cliente_id : null);
    return {
      tipo_cliente: tipo,
      nome_ficticio: _texto(dados, 'nome_ficticio', true, 200),
      nome_fantasia_ficticio: _texto(dados, 'nome_fantasia_ficticio', false, 200),
      documento_ficticio: documento,
      telefone_ficticio: _texto(dados, 'telefone_ficticio', true, 30),
      email_ficticio: _validarEmail(_texto(dados, 'email_ficticio', true, 120), atual ? atual.cliente_id : null),
      cidade: _texto(dados, 'cidade', true, 80),
      uf: uf,
      condicao_pagamento_preferencial: _texto(dados, 'condicao_pagamento_preferencial', true, 60),
      observacoes: _texto(dados, 'observacoes', false, 500) || OBSERVACAO_PADRAO
    };
  }

  function _prepararDominios(valores) {
    _estender('Clientes', 'cidade', [valores.cidade]);
    _estender('Clientes', 'condicao_pagamento_preferencial', [valores.condicao_pagamento_preferencial]);
    _estender('Clientes', 'observacoes', [valores.observacoes]);
  }

  function _validarLimite(valor) {
    var numero = OBRAFLOW.Util.numeroObrigatorio(valor, 'limite_credito_simulado');
    if (Math.floor(numero) !== numero) {
      throw _erroValidacao('O limite de crédito deve ser um número inteiro de reais.', { campo: 'limite_credito_simulado', valor: valor });
    }
    if (numero < 0) {
      throw _erroValidacao('O limite de crédito não pode ser negativo.', { campo: 'limite_credito_simulado', valor: numero });
    }
    return numero;
  }

  // ---------- leitura ----------

  function catalogo(sessao) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    var clientes = OBRAFLOW.Db.lerTabela('Clientes');
    var cidades = {};
    var condicoes = {};
    clientes.forEach(function (c) {
      if (c.cidade) cidades[c.cidade] = true;
      if (c.condicao_pagamento_preferencial) condicoes[c.condicao_pagamento_preferencial] = true;
    });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar'),
        aprovar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar'),
        financeiro: _podeVerFinanceiro(sessao),
        limite_credito: _ehProprietario(sessao)
      },
      tipos_cliente: TIPOS_CLIENTE.slice(),
      status_cliente: STATUS_CLIENTE.slice(),
      ufs: UFS.slice(),
      cidades: Object.keys(cidades).sort(),
      condicoes_pagamento: Object.keys(condicoes).sort()
    };
  }

  function resumo(sessao) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    var clientes = OBRAFLOW.Db.lerTabela('Clientes');
    var porStatus = {};
    var porTipo = {};
    clientes.forEach(function (c) {
      porStatus[c.status] = (porStatus[c.status] || 0) + 1;
      porTipo[c.tipo_cliente] = (porTipo[c.tipo_cliente] || 0) + 1;
    });
    var saida = {
      total_clientes: clientes.length,
      por_status: porStatus,
      por_tipo: porTipo
    };
    if (_podeVerFinanceiro(sessao)) {
      var exposicoes = _exposicoesPorCliente();
      var exposicaoTotal = 0;
      var vencidoTotal = 0;
      var sobreLimite = 0;
      var excedenteTotal = 0;
      var inadimplentes = 0;
      clientes.forEach(function (c) {
        var exposicao = _exposicaoDoCliente(exposicoes, c.cliente_id);
        exposicaoTotal = OBRAFLOW.Util.round2(exposicaoTotal + exposicao.exposicao_atual);
        vencidoTotal = OBRAFLOW.Util.round2(vencidoTotal + exposicao.saldo_vencido);
        if (exposicao.saldo_vencido > 0) inadimplentes++;
        var avaliacao = OBRAFLOW.Calculos.avaliarLimiteCredito({
          limite_credito: Number(c.limite_credito_simulado) || 0,
          exposicao_atual: exposicao.exposicao_atual,
          valor_venda_credito: 0
        });
        if (avaliacao.excedente > 0) {
          sobreLimite++;
          excedenteTotal = OBRAFLOW.Util.round2(excedenteTotal + avaliacao.excedente);
        }
      });
      saida.financeiro = {
        exposicao_total: exposicaoTotal,
        saldo_vencido_total: vencidoTotal,
        clientes_inadimplentes: inadimplentes,
        clientes_sobre_limite: sobreLimite,
        fonte: 'Contas_a_Receber + Recebimentos confirmados (exposição = Σ saldos positivos)'
      };
      if (_ehProprietario(sessao)) saida.financeiro.excedente_total = excedenteTotal;
    }
    return saida;
  }

  function listarClientes(sessao, opcoes) {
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
    var ordenarPor = opcoes.ordenar_por ? String(opcoes.ordenar_por) : 'cliente_id';
    var ordenaveis = ['cliente_id', 'nome_ficticio', 'cidade', 'data_cadastro', 'status', 'exposicao_atual'];
    if (ordenaveis.indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor, dominio: ordenaveis });
    }
    var ordem = String(opcoes.ordem || 'asc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('Ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: ordem });
    }
    var status = opcoes.status ? String(opcoes.status) : '';
    if (status && STATUS_CLIENTE.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_CLIENTE.slice() });
    }
    var tipo = opcoes.tipo_cliente ? String(opcoes.tipo_cliente) : '';
    if (tipo && TIPOS_CLIENTE.indexOf(tipo) === -1) {
      throw _erroValidacao('Tipo de cliente inválido: ' + tipo, { campo: 'tipo_cliente', dominio: TIPOS_CLIENTE.slice() });
    }
    var situacoes = ['INATIVO', 'RESTRICAO_DE_CREDITO', 'SOBRE_O_LIMITE', 'SEM_LIMITE', 'DENTRO_DO_LIMITE'];
    var situacao = opcoes.situacao_credito ? String(opcoes.situacao_credito) : '';
    if (situacao && situacoes.indexOf(situacao) === -1) {
      throw _erroValidacao('Situação de crédito inválida: ' + situacao, { campo: 'situacao_credito', dominio: situacoes });
    }
    var financeiro = _podeVerFinanceiro(sessao);
    if ((situacao || ordenarPor === 'exposicao_atual') && !financeiro) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
        'A situação/exposição de crédito exige permissão de visualização em Contas a Receber e Recebimentos.',
        { modulo: MODULO_CONTAS_RECEBER, acao: 'visualizar' });
    }
    var exposicoes = financeiro ? _exposicoesPorCliente() : {};
    var busca = _normalizar(opcoes.busca || '');
    var filtrados = OBRAFLOW.Db.lerTabela('Clientes').filter(function (c) {
      if (status && c.status !== status) return false;
      if (tipo && c.tipo_cliente !== tipo) return false;
      if (opcoes.uf && String(c.uf) !== String(opcoes.uf).toUpperCase()) return false;
      if (opcoes.cidade && _normalizar(c.cidade) !== _normalizar(opcoes.cidade)) return false;
      if (situacao && _situacaoCredito(c, _exposicaoDoCliente(exposicoes, c.cliente_id)) !== situacao) return false;
      if (opcoes.inadimplente === true || opcoes.inadimplente === 'true') {
        if (!financeiro) return false;
        if (_exposicaoDoCliente(exposicoes, c.cliente_id).saldo_vencido <= 0) return false;
      }
      if (busca) {
        var texto = _normalizar([c.cliente_id, c.nome_ficticio, c.nome_fantasia_ficticio,
          c.documento_ficticio, c.email_ficticio, c.cidade, c.telefone_ficticio].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    var fator = ordem === 'desc' ? -1 : 1;
    filtrados.sort(function (a, b) {
      var va = ordenarPor === 'exposicao_atual' ? _exposicaoDoCliente(exposicoes, a.cliente_id).exposicao_atual : a[ordenarPor];
      var vb = ordenarPor === 'exposicao_atual' ? _exposicaoDoCliente(exposicoes, b.cliente_id).exposicao_atual : b[ordenarPor];
      var comparacao;
      if (va instanceof Date && vb instanceof Date) comparacao = va.getTime() - vb.getTime();
      else if (typeof va === 'number' && typeof vb === 'number') comparacao = va - vb;
      else {
        var sa = _normalizar(va); var sb = _normalizar(vb);
        comparacao = sa < sb ? -1 : (sa > sb ? 1 : 0);
      }
      if (comparacao !== 0) return comparacao * fator;
      return String(a.cliente_id) < String(b.cliente_id) ? -1 : 1;
    });
    var total = filtrados.length;
    var paginas = total === 0 ? 0 : Math.ceil(total / tamanho);
    var paginaAjustada = false;
    if (paginas > 0 && pagina > paginas) { pagina = paginas; paginaAjustada = true; }
    var inicio = (pagina - 1) * tamanho;
    return {
      modulo_id: MODULO_ID,
      itens: filtrados.slice(inicio, inicio + tamanho).map(function (c) { return _resumoCliente(sessao, c, exposicoes); }),
      total: total,
      pagina: pagina,
      paginas: paginas,
      tamanho: tamanho,
      pagina_ajustada: paginaAjustada,
      ordenar_por: ordenarPor,
      ordem: ordem
    };
  }

  function detalheCliente(sessao, clienteId) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    var id = OBRAFLOW.Util.textoObrigatorio(clienteId, 'cliente_id');
    var cliente = OBRAFLOW.Db.obterPorId('Clientes', id);
    if (!cliente) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + id, { cliente_id: id });
    }
    var exposicoes = _podeVerFinanceiro(sessao) ? _exposicoesPorCliente() : {};
    var detalhe = _resumoCliente(sessao, cliente, exposicoes);
    if (_podeVerFinanceiro(sessao)) {
      var exposicao = _exposicaoDoCliente(exposicoes, id);
      detalhe.credito = {
        situacao_credito: _situacaoCredito(cliente, exposicao),
        exposicao_atual: exposicao.exposicao_atual,
        saldo_vencido: exposicao.saldo_vencido,
        contas_abertas: exposicao.contas_abertas,
        contas_vencidas: exposicao.contas_vencidas,
        contas_total: exposicao.contas_total,
        recebido_confirmado: exposicao.recebido_confirmado,
        fonte: 'Contas_a_Receber + Recebimentos confirmados (saldo = atualizado recalculado − baixas)'
      };
      if (_ehProprietario(sessao)) {
        var avaliacao = OBRAFLOW.Calculos.avaliarLimiteCredito({
          limite_credito: Number(cliente.limite_credito_simulado) || 0,
          exposicao_atual: exposicao.exposicao_atual,
          valor_venda_credito: 0
        });
        detalhe.credito.limite_credito = avaliacao.limite_credito;
        detalhe.credito.disponivel_credito = avaliacao.disponivel_antes;
        detalhe.credito.excedente_credito = avaliacao.excedente;
      }
    }
    if (OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_VENDAS, 'visualizar')) {
      var vendas = OBRAFLOW.Db.lerTabela('Vendas').filter(function (v) { return String(v.cliente_id) === id; });
      var ativas = vendas.filter(function (v) { return v.status_venda !== 'Cancelada'; });
      var valorTotal = 0;
      ativas.forEach(function (v) {
        valorTotal = OBRAFLOW.Util.round2(valorTotal +
          (Number(v.valor_produtos) || 0) - (Number(v.desconto) || 0) + (Number(v.frete) || 0));
      });
      detalhe.vendas = {
        quantidade_total: vendas.length,
        quantidade_ativas: ativas.length,
        quantidade_canceladas: vendas.length - ativas.length,
        valor_total_ativas: valorTotal,
        fonte: 'Vendas (valor recalculado produtos − desconto + frete)'
      };
      detalhe.pedidos = {
        quantidade_total: OBRAFLOW.Db.lerTabela('Pedidos').filter(function (p) { return String(p.cliente_id) === id; }).length
      };
    }
    return detalhe;
  }

  /**
   * Avalia uma venda a crédito pretendida (CB-23) e devolve a decisão
   * para a F10: permitido sem alçada, exige alçada do Proprietário ou
   * bloqueado. Não grava nada — a alçada é registrada na confirmação
   * da venda (F10, CB-24).
   */
  function avaliarCredito(sessao, clienteId, valorVendaCredito) {
    registrarExtensaoF07();
    _exigir(sessao, 'visualizar');
    if (!_podeVerFinanceiro(sessao)) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
        'A avaliação de crédito exige permissão de visualização em Contas a Receber e Recebimentos.',
        { modulo: MODULO_CONTAS_RECEBER, acao: 'visualizar' });
    }
    var id = OBRAFLOW.Util.textoObrigatorio(clienteId, 'cliente_id');
    var cliente = OBRAFLOW.Db.obterPorId('Clientes', id);
    if (!cliente) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + id, { cliente_id: id });
    }
    var valor = OBRAFLOW.Util.round2(OBRAFLOW.Util.numeroObrigatorio(
      valorVendaCredito === undefined || valorVendaCredito === null ? 0 : valorVendaCredito, 'valor_venda_credito'));
    if (valor < 0) {
      throw _erroValidacao('O valor da venda a crédito não pode ser negativo.', { campo: 'valor_venda_credito', valor: valor });
    }
    var exposicao = _exposicaoDoCliente(_exposicoesPorCliente(), id);
    var avaliacao = OBRAFLOW.Calculos.avaliarLimiteCredito({
      limite_credito: Number(cliente.limite_credito_simulado) || 0,
      exposicao_atual: exposicao.exposicao_atual,
      valor_venda_credito: valor
    });
    var situacao = _situacaoCredito(cliente, exposicao);
    var decisao;
    if (cliente.status === 'Inativo') {
      decisao = {
        permitido_sem_alcada: false, exige_alcada_proprietario: false, bloqueado: true,
        motivo: 'Cliente inativo: reative o cadastro antes de vender.'
      };
    } else if (valor === 0) {
      decisao = {
        permitido_sem_alcada: true, exige_alcada_proprietario: false, bloqueado: false,
        motivo: 'Venda sem crédito: o limite não se aplica.'
      };
    } else if (cliente.status === 'Restrição de crédito') {
      decisao = {
        permitido_sem_alcada: false, exige_alcada_proprietario: true, bloqueado: false,
        motivo: 'Cliente com restrição de crédito (STS-051): venda a crédito só com alçada do Proprietário.'
      };
    } else if (avaliacao.exige_alcada_proprietario) {
      decisao = {
        permitido_sem_alcada: false, exige_alcada_proprietario: true, bloqueado: false,
        motivo: 'Exposição projetada acima do limite: venda a crédito só com alçada do Proprietário (registrada na F10).'
      };
    } else {
      decisao = {
        permitido_sem_alcada: true, exige_alcada_proprietario: false, bloqueado: false,
        motivo: 'Exposição projetada dentro do limite de crédito.'
      };
    }
    var saida = {
      cliente_id: id,
      status_cliente: cliente.status,
      situacao_credito: situacao,
      exposicao_atual: avaliacao.exposicao_atual,
      saldo_vencido: exposicao.saldo_vencido,
      valor_venda_credito: avaliacao.valor_venda_credito,
      exposicao_projetada: avaliacao.exposicao_projetada,
      decisao: decisao
    };
    if (_ehProprietario(sessao)) {
      saida.limite_credito = avaliacao.limite_credito;
      saida.disponivel_antes = avaliacao.disponivel_antes;
      saida.excedente = avaliacao.excedente;
    }
    return saida;
  }

  // ---------- escrita ----------

  function criarCliente(sessao, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'criar');
    dados = dados || {};
    if (!OBRAFLOW.Util.ehVazio(dados.cliente_id)) {
      throw _erroValidacao('O cliente_id é gerado pelo sistema e não pode ser informado na criação.', { campo: 'cliente_id' });
    }
    var chave = dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    if (!chave) {
      throw _erroValidacao('A criação de cliente exige chave_idempotencia para proteger contra reenvio duplicado.', { campo: 'chave_idempotencia' });
    }
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var valores = _validarDadosCliente(dados, null);
    var limite = 0;
    if (dados.limite_credito_simulado !== undefined && !OBRAFLOW.Util.ehVazio(dados.limite_credito_simulado)) {
      limite = _validarLimite(dados.limite_credito_simulado);
      if (limite !== 0 && !_ehProprietario(sessao)) {
        throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
          'Somente o Proprietário define limite de crédito (PEN-01). O cliente pode ser criado com limite zero e o limite definido depois.',
          { campo: 'limite_credito_simulado' });
      }
    }
    var status = dados.status ? String(dados.status).trim() : 'Ativo';
    if (STATUS_CLIENTE.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_CLIENTE.slice() });
    }
    if (status === 'Restrição de crédito') _exigir(sessao, 'aprovar');
    var dataCadastro = OBRAFLOW.Util.ehVazio(dados.data_cadastro)
      ? OBRAFLOW.Util.normalizarData(new Date(), 'data_cadastro')
      : OBRAFLOW.Util.normalizarData(dados.data_cadastro, 'data_cadastro');
    if (OBRAFLOW.Util.diferencaDias(dataCadastro, new Date()) < 0) {
      throw _erroValidacao('A data de cadastro não pode ser futura.', { campo: 'data_cadastro', valor: OBRAFLOW.Util.formatarDataIso(dataCadastro) });
    }
    var transacao = OBRAFLOW.Transacao.executar('CLIENTES_CRIAR', chave, function (ctx) {
      _validarDocumentoUnico(valores.documento_ficticio, null);
      _prepararDominios(valores);
      var agora = new Date();
      var registro = OBRAFLOW.Util.clonarProfundo(valores);
      registro.cliente_id = _proximoIdNumerico('Clientes', 'cliente_id', /^CLI-(\d+)$/, 'CLI', 6);
      registro.data_cadastro = dataCadastro;
      registro.limite_credito_simulado = limite;
      registro.status = status;
      registro.criado_em = agora;
      registro.criado_por = sessao.usuario_id;
      registro.atualizado_em = agora;
      registro.atualizado_por = sessao.usuario_id;
      var inserido = OBRAFLOW.Db.inserir('Clientes', registro);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'CLIENTE_CRIADO',
        entidade: 'Clientes', registro_id: inserido.cliente_id,
        valor_depois: {
          nome_ficticio: inserido.nome_ficticio, tipo_cliente: inserido.tipo_cliente,
          status: inserido.status, limite_credito_simulado: inserido.limite_credito_simulado
        },
        motivo: 'Cliente criado na F07.', operacao_id: ctx.operacao_id
      });
      return { cliente: _resumoCliente(sessao, inserido, _exposicoesPorCliente()), auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Clientes', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function editarCliente(sessao, clienteId, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(clienteId, 'cliente_id');
    var atual = OBRAFLOW.Db.obterPorId('Clientes', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + id, { cliente_id: id });
    }
    if (dados.cliente_id !== undefined && String(dados.cliente_id) !== id) {
      throw _erroValidacao('O cliente_id não pode ser alterado.', { campo: 'cliente_id' });
    }
    if (dados.data_cadastro !== undefined &&
      OBRAFLOW.Util.formatarDataIso(OBRAFLOW.Util.normalizarData(dados.data_cadastro, 'data_cadastro')) !==
      OBRAFLOW.Util.formatarDataIso(atual.data_cadastro)) {
      throw _erroValidacao('A data de cadastro é imutável.', { campo: 'data_cadastro' });
    }
    if (dados.limite_credito_simulado !== undefined) {
      throw _erroValidacao('O limite de crédito é alterado pela operação própria de limite (somente Proprietário).', { campo: 'limite_credito_simulado' });
    }
    var permitidos = CAMPOS_EDITAVEIS.concat(['cliente_id', 'data_cadastro', 'chave_idempotencia']);
    var desconhecidos = Object.keys(dados).filter(function (campo) { return permitidos.indexOf(campo) === -1; });
    if (desconhecidos.length) {
      throw _erroValidacao('Campos não editáveis ou desconhecidos: ' + desconhecidos.join(', ') + '. O status é alterado pela operação de status.', { campo: desconhecidos[0] });
    }
    var tocados = CAMPOS_EDITAVEIS.filter(function (campo) { return dados[campo] !== undefined; });
    if (!tocados.length) {
      throw _erroValidacao('Nenhuma alteração informada para o cliente.', { campo: 'alteracoes' });
    }
    var resultante = OBRAFLOW.Util.clonarProfundo(atual);
    tocados.forEach(function (campo) { resultante[campo] = dados[campo]; });
    var valores = _validarDadosCliente(resultante, atual);
    var chave = _chave(dados, 'F07-CLI-ED');
    var transacao = OBRAFLOW.Transacao.executar('CLIENTES_EDITAR', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Clientes', id);
      var efetivas = {};
      Object.keys(valores).forEach(function (campo) {
        if (String(antes[campo] === undefined ? '' : antes[campo]) !== String(valores[campo] === undefined ? '' : valores[campo])) {
          efetivas[campo] = valores[campo];
        }
      });
      if (!Object.keys(efetivas).length) {
        return { cliente: _resumoCliente(sessao, antes, _exposicoesPorCliente()), sem_alteracoes: true, auditoria_registrada: false };
      }
      _prepararDominios(valores);
      efetivas.atualizado_em = new Date();
      efetivas.atualizado_por = sessao.usuario_id;
      var atualizado = OBRAFLOW.Db.atualizar('Clientes', id, efetivas);
      var antesResumo = {};
      Object.keys(efetivas).forEach(function (campo) {
        if (campo !== 'atualizado_em' && campo !== 'atualizado_por') antesResumo[campo] = antes[campo];
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'CLIENTE_EDITADO',
        entidade: 'Clientes', registro_id: id,
        valor_antes: antesResumo, valor_depois: efetivas,
        motivo: 'Cliente editado na F07.', operacao_id: ctx.operacao_id
      });
      return { cliente: _resumoCliente(sessao, atualizado, _exposicoesPorCliente()), sem_alteracoes: false, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Clientes', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function alterarStatusCliente(sessao, clienteId, novoStatus, dados) {
    registrarExtensaoF07();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(clienteId, 'cliente_id');
    var status = String(novoStatus || '').trim();
    if (STATUS_CLIENTE.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_CLIENTE.slice() });
    }
    var atual = OBRAFLOW.Db.obterPorId('Clientes', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + id, { cliente_id: id });
    }
    var envolveRestricao = status === 'Restrição de crédito' || atual.status === 'Restrição de crédito';
    if (envolveRestricao && status !== atual.status) _exigir(sessao, 'aprovar');
    var motivo = dados.motivo ? String(dados.motivo).trim() : '';
    var chave = _chave(dados, 'F07-CLI-ST');
    var transacao = OBRAFLOW.Transacao.executar('CLIENTES_STATUS', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Clientes', id);
      var avisos = [];
      if (status === 'Inativo') {
        var exposicao = _exposicaoDoCliente(_exposicoesPorCliente(), id);
        if (exposicao.exposicao_atual > 0) {
          avisos.push('INATIVADO_COM_EXPOSICAO: exposição de R$ ' + exposicao.exposicao_atual + ' preservada; contas e histórico não são alterados.');
        }
      }
      if (antes.status === status) {
        return { cliente: _resumoCliente(sessao, antes, _exposicoesPorCliente()), sem_alteracoes: true, avisos: avisos, auditoria_registrada: false };
      }
      var atualizado = OBRAFLOW.Db.atualizar('Clientes', id, {
        status: status, atualizado_em: new Date(), atualizado_por: sessao.usuario_id
      });
      var operacao = status === 'Inativo' ? 'CLIENTE_INATIVADO'
        : (status === 'Restrição de crédito' ? 'CLIENTE_RESTRICAO_CREDITO_APLICADA'
          : (antes.status === 'Restrição de crédito' ? 'CLIENTE_RESTRICAO_CREDITO_REMOVIDA' : 'CLIENTE_REATIVADO'));
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: operacao,
        entidade: 'Clientes', registro_id: id,
        valor_antes: antes.status, valor_depois: status,
        motivo: (motivo || 'Status do cliente alterado na F07.') + (avisos.length ? ' ' + avisos.join(' ') : ''),
        operacao_id: ctx.operacao_id
      });
      return { cliente: _resumoCliente(sessao, atualizado, _exposicoesPorCliente()), sem_alteracoes: false, avisos: avisos, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Clientes', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function definirLimiteCredito(sessao, clienteId, novoLimite, dados) {
    registrarExtensaoF07();
    dados = dados || {};
    if (!_ehProprietario(sessao)) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA',
        'Somente o Proprietário define o limite de crédito (PEN-01).',
        { modulo: MODULO, acao: 'aprovar' });
    }
    _exigir(sessao, 'aprovar');
    var id = OBRAFLOW.Util.textoObrigatorio(clienteId, 'cliente_id');
    var atual = OBRAFLOW.Db.obterPorId('Clientes', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + id, { cliente_id: id });
    }
    var limite = _validarLimite(novoLimite);
    var motivo = dados.motivo ? String(dados.motivo).trim() : '';
    var chave = _chave(dados, 'F07-CLI-LIM');
    var transacao = OBRAFLOW.Transacao.executar('CLIENTES_LIMITE_CREDITO', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Clientes', id);
      var exposicao = _exposicaoDoCliente(_exposicoesPorCliente(), id);
      var avaliacao = OBRAFLOW.Calculos.avaliarLimiteCredito({
        limite_credito: limite, exposicao_atual: exposicao.exposicao_atual, valor_venda_credito: 0
      });
      if (Number(antes.limite_credito_simulado) === limite) {
        return { cliente: _resumoCliente(sessao, antes, _exposicoesPorCliente()), sem_alteracoes: true, avaliacao: avaliacao, auditoria_registrada: false };
      }
      var atualizado = OBRAFLOW.Db.atualizar('Clientes', id, {
        limite_credito_simulado: limite, atualizado_em: new Date(), atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'LIMITE_CREDITO_ALTERADO',
        entidade: 'Clientes', registro_id: id,
        valor_antes: Number(antes.limite_credito_simulado) || 0, valor_depois: limite,
        motivo: (motivo || 'Limite de crédito alterado na F07.') +
          ' Exposição atual R$ ' + exposicao.exposicao_atual +
          (avaliacao.excedente > 0 ? '; cliente fica sobre o limite (excedente R$ ' + avaliacao.excedente + ').' : '.'),
        operacao_id: ctx.operacao_id
      });
      return { cliente: _resumoCliente(sessao, atualizado, _exposicoesPorCliente()), sem_alteracoes: false, avaliacao: avaliacao, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Clientes', registro_id: id, auditar: false });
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
    ['Clientes', 'Contas_a_Receber', 'Recebimentos', 'Vendas', 'Pedidos'].forEach(function (tabela) {
      if (!OBRAFLOW.Schema.existeDefinicao(tabela)) problemas.push('Tabela não definida no esquema: ' + tabela);
    });
    var clientes = OBRAFLOW.Db.lerTabela('Clientes');
    var clientePorId = {};
    clientes.forEach(function (c) { clientePorId[String(c.cliente_id)] = c; });
    var documentos = {};
    var emails = {};
    clientes.forEach(function (c) {
      var documento = _documentoNormalizado(c.documento_ficticio);
      if (documentos[documento]) problemas.push('Documento duplicado: ' + c.documento_ficticio + ' (' + documentos[documento] + ' e ' + c.cliente_id + ')');
      documentos[documento] = c.cliente_id;
      var email = _normalizar(c.email_ficticio);
      if (emails[email]) problemas.push('E-mail duplicado: ' + c.email_ficticio);
      emails[email] = c.cliente_id;
      if (TIPOS_CLIENTE.indexOf(c.tipo_cliente) === -1) problemas.push(c.cliente_id + ': tipo_cliente fora do domínio: ' + c.tipo_cliente);
      if (STATUS_CLIENTE.indexOf(c.status) === -1) problemas.push(c.cliente_id + ': status fora do domínio: ' + c.status);
      if (UFS.indexOf(c.uf) === -1) problemas.push(c.cliente_id + ': UF inválida: ' + c.uf);
      if (!((Number(c.limite_credito_simulado) || 0) >= 0)) problemas.push(c.cliente_id + ': limite de crédito negativo.');
    });
    ['Contas_a_Receber', 'Recebimentos', 'Vendas', 'Pedidos'].forEach(function (tabela) {
      OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
        if (r.cliente_id && !clientePorId[String(r.cliente_id)]) {
          problemas.push(tabela + ': cliente inexistente ' + r.cliente_id);
        }
      });
    });
    var exposicoes = _exposicoesPorCliente();
    var sobreLimite = 0;
    var excedenteTotal = 0;
    clientes.forEach(function (c) {
      var avaliacao = OBRAFLOW.Calculos.avaliarLimiteCredito({
        limite_credito: Number(c.limite_credito_simulado) || 0,
        exposicao_atual: _exposicaoDoCliente(exposicoes, c.cliente_id).exposicao_atual,
        valor_venda_credito: 0
      });
      if (avaliacao.excedente > 0) {
        sobreLimite++;
        excedenteTotal = OBRAFLOW.Util.round2(excedenteTotal + avaliacao.excedente);
      }
    });
    if (sobreLimite) {
      avisos.push(sobreLimite + ' cliente(s) sobre o limite de crédito (excedente total R$ ' + excedenteTotal + '): sinalizados, sem ajuste retroativo (TAR-06).');
    }
    return {
      modulo_id: MODULO_ID,
      contagens: {
        clientes: clientes.length,
        clientes_sobre_limite: sobreLimite,
        excedente_total: excedenteTotal
      },
      problemas: problemas,
      avisos: avisos,
      valido: problemas.length === 0
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    TIPOS_CLIENTE: TIPOS_CLIENTE.slice(),
    STATUS_CLIENTE: STATUS_CLIENTE.slice(),
    CAMPOS_EDITAVEIS: CAMPOS_EDITAVEIS.slice(),
    registrarExtensaoF07: registrarExtensaoF07,
    catalogo: catalogo,
    resumo: resumo,
    listarClientes: listarClientes,
    detalheCliente: detalheCliente,
    avaliarCredito: avaliarCredito,
    criarCliente: criarCliente,
    editarCliente: editarCliente,
    alterarStatusCliente: alterarStatusCliente,
    definirLimiteCredito: definirLimiteCredito,
    validarCadastros: validarCadastros
  };
})();
