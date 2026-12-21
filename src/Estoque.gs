/**
 * ObraFlow — Estoque.gs (F08)
 *
 * Responsabilidade: estoque em quantidades (ARQ-01 F08 — Estoque;
 * critério: Kardex 3.491/3.491 e 79 saldos negativos com alerta).
 * Saldos, Kardex, alertas de mínimo/negativo, movimentação de abertura,
 * ajuste por inventário físico e os serviços de entrada por
 * recebimento e saída por expedição/retirada que a F09/F10/F11 usam.
 *
 * Regras:
 * - O saldo é calculado só das movimentações (CB-07): Σ entradas −
 *   Σ saídas na unidade de estoque. Nenhum campo de cadastro
 *   (estoque_inicial_simulado) nem status financeiro move estoque.
 * - Movimentações são append-only: nunca editadas nem apagadas.
 *   Correção de saldo é uma movimentação nova (ajuste de inventário),
 *   com motivo e alçada do Proprietário (CB-24) — nunca um ajuste
 *   artificial para esconder negativo. Os 79 negativos históricos da
 *   TAR-02 permanecem visíveis com alerta.
 * - Cadeia do Kardex: cada movimento novo grava saldo_anterior (saldo
 *   recalculado antes) e saldo_resultante = anterior + entrada −
 *   saída; validarKardex() confere movimento a movimento (equação e
 *   continuidade), na mesma ordem da reconciliação T-06.
 * - Saída que deixaria o saldo negativo: bloqueada sem alçada do
 *   Proprietário (CB-08 + decisão de Hassán de 2026-12-17); com
 *   alçada, o movimento é registrado, o negativo fica visível e a
 *   auditoria registra quem autorizou e o déficit.
 * - Entrada por compra só do recebido (quantidade_estoque do item,
 *   CB-01/CB-03) e saída por venda só do expedido/retirado, com teto
 *   cumulativo por item de origem: registrar de novo o mesmo
 *   recebimento/expedição é bloqueado (sem duplicar movimento).
 * - Quantidades de movimentação são inteiras na unidade de estoque
 *   (TAR-02); a conversão da unidade original usa o CB-03 com o fator
 *   da operação (compra/venda independentes) e conversão fracionária
 *   na unidade de estoque é rejeitada, nunca arredondada em silêncio.
 * - Quantidades apenas: CMP, valorização e margem aguardam o gate
 *   TAR-04B (CB-10/11/12) — nenhum valor monetário é calculado aqui.
 * - Escritas passam por Transacao (lock + idempotência + Operacoes),
 *   com auditoria detalhada e invalidação do cache do dashboard (F05).
 *   Movimentos novos nascem com status REGISTRADO (domínio estendido
 *   na F08); os históricos RECONSTRUIDO_TAR02/VALIDADO são imutáveis.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Estoque = (function () {
  var MODULO_ID = 'MOD-05';
  var MODULO = 'Estoque';
  var STATUS_NOVO = 'REGISTRADO';
  var STATUS_HISTORICOS = ['RECONSTRUIDO_TAR02', 'VALIDADO'];
  var SITUACOES = ['OK', 'ABAIXO_DO_MINIMO', 'SEM_ESTOQUE', 'NEGATIVO', 'ACIMA_DO_MAXIMO'];
  var UNIDADES_ORIGEM = ['estoque', 'compra', 'venda'];

  // ---------- extensão de domínios (padrão F03/F06) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F08: tipo AJUSTE_INVENTARIO,
   * origem INVENTARIO_FISICO e status REGISTRADO para movimentos
   * novos, mais as unidades já usadas pelos produtos (dinâmicas).
   * Idempotente e somente aditivo.
   */
  function registrarExtensaoF08() {
    OBRAFLOW.Clientes.registrarExtensaoF07();
    _estender('Movimentacoes_Estoque', 'tipo_movimentacao', ['AJUSTE_INVENTARIO']);
    _estender('Movimentacoes_Estoque', 'origem_movimentacao', ['INVENTARIO_FISICO']);
    // F11 (extensão aditiva registrada): retorno físico comprovado de
    // entrega (CB-09) — movimento compensatório de entrada que nunca
    // apaga a saída original.
    _estender('Movimentacoes_Estoque', 'tipo_movimentacao', ['RETORNO_VENDA']);
    _estender('Movimentacoes_Estoque', 'origem_movimentacao', ['RETORNO_ENTREGA']);
    _estender('Movimentacoes_Estoque', 'status_movimentacao', [STATUS_NOVO]);
    try {
      var produtos = OBRAFLOW.Db.lerTabela('Produtos');
      _estender('Movimentacoes_Estoque', 'unidade_original', produtos.map(function (p) { return p.unidade_compra; })
        .concat(produtos.map(function (p) { return p.unidade_venda; })));
      _estender('Movimentacoes_Estoque', 'unidade_estoque', produtos.map(function (p) { return p.unidade_estoque; }));
    } catch (e) {
      if (e.codigo !== 'TABELA_AUSENTE' && e.codigo !== 'CONFIG_AUSENTE' && e.codigo !== 'CONFIG_INVALIDA') throw e;
    }
    return { extensao: 'F08', registrada: true };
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

  function _auditarSeguro(evento) {
    try {
      OBRAFLOW.Auditoria.registrarSucesso(evento);
      return true;
    } catch (e) {
      // A auditoria nunca mascara o resultado da operação auditada.
      return false;
    }
  }

  function _invalidarDashboard() {
    try { OBRAFLOW.Dashboard.invalidarCache(); } catch (e) { /* cache é otimização */ }
  }

  function _chave(dados) {
    var chave = dados && dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    if (!chave) {
      throw _erroValidacao('A movimentação exige chave_idempotencia para proteger contra reenvio duplicado.', { campo: 'chave_idempotencia' });
    }
    return chave;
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

  function _numeroMovimentacao(movimentacaoId) {
    var m = /^MOV-(\d+)$/.exec(String(movimentacaoId || ''));
    return m ? parseInt(m[1], 10) : 0;
  }

  function _proximaMovimentacaoId() {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      maximo = Math.max(maximo, _numeroMovimentacao(m.movimentacao_id));
    });
    OBRAFLOW.Db.sincronizarContador('Movimentacoes_Estoque', maximo, 'MOV');
    return OBRAFLOW.Db.gerarProximoId('Movimentacoes_Estoque', 'MOV', 7);
  }

  /** Ordem do Kardex: data, hora e número da movimentação (T-06). */
  function _ordenarKardex(movimentos) {
    return movimentos.slice().sort(function (a, b) {
      var da = a.data_movimentacao instanceof Date ? a.data_movimentacao.getTime() : 0;
      var db = b.data_movimentacao instanceof Date ? b.data_movimentacao.getTime() : 0;
      if (da !== db) return da - db;
      var ha = String(a.hora_movimentacao || ''), hb = String(b.hora_movimentacao || '');
      if (ha !== hb) return ha < hb ? -1 : 1;
      return _numeroMovimentacao(a.movimentacao_id) - _numeroMovimentacao(b.movimentacao_id);
    });
  }

  function _movimentosDoProduto(produtoId) {
    return _ordenarKardex(OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').filter(function (m) {
      return String(m.produto_id) === String(produtoId);
    }));
  }

  // Otimizacao (2.7.1): o mapa de saldos varre as 3.496 movimentacoes;
  // ele fica em cache compartilhado e so e recalculado quando uma
  // movimentacao nova entra (a versao sobe no registro do movimento).
  var CHAVE_SALDOS_VERSAO = 'obraflow_saldos_versao';
  var CHAVE_SALDOS_ESTOQUE = 'obraflow_saldos_estoque_v';

  function _versaoSaldos() {
    try {
      return CacheService.getScriptCache().get(CHAVE_SALDOS_VERSAO) || '1';
    } catch (e) {
      return '1';
    }
  }

  function _invalidarSaldosCache() {
    try {
      CacheService.getScriptCache().put(CHAVE_SALDOS_VERSAO, String(Date.now()), 21600);
    } catch (e) { /* sem cache, os saldos sao recalculados a cada chamada */ }
  }

  function _saldosPorProduto() {
    var chaveCache = CHAVE_SALDOS_ESTOQUE + _versaoSaldos();
    try {
      var emCache = CacheService.getScriptCache().get(chaveCache);
      if (emCache) return JSON.parse(emCache);
    } catch (e) { /* segue com o calculo */ }
    var calculado = _calcularSaldosPorProduto();
    try {
      CacheService.getScriptCache().put(chaveCache, JSON.stringify(calculado), 21600);
    } catch (e) { /* resultado segue valido sem cache */ }
    return calculado;
  }

  function _calcularSaldosPorProduto() {
    var porProduto = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var id = String(m.produto_id);
      porProduto[id] = porProduto[id] || [];
      porProduto[id].push(m);
    });
    var saldos = {};
    Object.keys(porProduto).forEach(function (id) {
      saldos[id] = OBRAFLOW.Calculos.calcularSaldoEstoque({ movimentos: porProduto[id] });
    });
    return saldos;
  }

  function _saldoProduto(produtoId) {
    return OBRAFLOW.Calculos.calcularSaldoEstoque({ movimentos: _movimentosDoProduto(produtoId) });
  }

  function _situacao(produto, saldo) {
    var minimo = Number(produto.estoque_minimo_simulado) || 0;
    var maximo = Number(produto.estoque_maximo_simulado) || 0;
    if (saldo < 0) return 'NEGATIVO';
    if (saldo === 0) return 'SEM_ESTOQUE';
    if (saldo < minimo) return 'ABAIXO_DO_MINIMO';
    if (maximo > 0 && saldo > maximo) return 'ACIMA_DO_MAXIMO';
    return 'OK';
  }

  function _produto(produtoId) {
    var id = _texto({ produto_id: produtoId }, 'produto_id', true, 30);
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { campo: 'produto_id', valor: id });
    }
    return produto;
  }

  /**
   * Converte uma quantidade informada na unidade indicada ('estoque',
   * 'compra' ou 'venda') para a unidade de estoque via CB-03, com o
   * fator da operação. A quantidade de estoque deve ser inteira
   * (TAR-02): conversão fracionária é rejeitada com a explicação.
   */
  function _converterParaEstoque(produto, quantidade, unidade) {
    var origem = String(unidade || 'estoque').toLowerCase();
    if (UNIDADES_ORIGEM.indexOf(origem) === -1) {
      throw _erroValidacao('Unidade da quantidade inválida: ' + unidade, { campo: 'unidade', dominio: UNIDADES_ORIGEM.slice() });
    }
    var qtd = OBRAFLOW.Util.numeroObrigatorio(quantidade, 'quantidade');
    if (!(qtd > 0)) {
      throw _erroValidacao('A quantidade deve ser maior que zero.', { campo: 'quantidade', valor: quantidade });
    }
    if (origem === 'estoque') {
      if (Math.floor(qtd) !== qtd) {
        throw _erroValidacao('A quantidade na unidade de estoque deve ser inteira.', { campo: 'quantidade', valor: quantidade });
      }
      return {
        quantidade_original: qtd,
        unidade_original: produto.unidade_estoque,
        fator_conversao: 1,
        quantidade_estoque: qtd
      };
    }
    var conversao = OBRAFLOW.Calculos.converterQuantidade({
      quantidade: qtd,
      fator_conversao_compra_estoque: produto.fator_conversao_compra_estoque,
      fator_conversao_venda_estoque: produto.fator_conversao_venda_estoque,
      direcao: origem === 'compra' ? 'COMPRA_PARA_ESTOQUE' : 'VENDA_PARA_ESTOQUE'
    });
    if (Math.floor(conversao.quantidade_convertida) !== conversao.quantidade_convertida) {
      throw _erroValidacao('A conversão resulta em quantidade fracionária na unidade de estoque (' +
        conversao.quantidade_convertida + ' ' + produto.unidade_estoque + '); o estoque é controlado em unidades inteiras. Informe uma quantidade que converta para inteiro.',
        { campo: 'quantidade', quantidade_estoque: conversao.quantidade_convertida, fator_conversao: conversao.fator_conversao });
    }
    return {
      quantidade_original: qtd,
      unidade_original: origem === 'compra' ? produto.unidade_compra : produto.unidade_venda,
      fator_conversao: conversao.fator_conversao,
      quantidade_estoque: conversao.quantidade_convertida
    };
  }

  function _horaAtual(data) {
    function dois(n) { return (n < 10 ? '0' : '') + n; }
    return dois(data.getHours()) + ':' + dois(data.getMinutes()) + ':' + dois(data.getSeconds());
  }

  /**
   * Insere a movimentação com a cadeia do Kardex recalculada dentro da
   * transação (saldo_anterior = saldo atual do produto). Deve ser
   * chamada dentro de Transacao.executar (lock ativo).
   */
  function _inserirMovimento(sessao, operacaoId, dadosMovimento) {
    var produto = dadosMovimento.produto;
    var saldoAntes = _saldoProduto(produto.produto_id).saldo;
    var entrada = dadosMovimento.natureza === 'ENTRADA' ? dadosMovimento.quantidade_estoque : 0;
    var saida = dadosMovimento.natureza === 'SAIDA' ? dadosMovimento.quantidade_estoque : 0;
    var agora = new Date();
    var registro = {
      movimentacao_id: _proximaMovimentacaoId(),
      data_movimentacao: agora,
      hora_movimentacao: _horaAtual(agora),
      produto_id: produto.produto_id,
      sku: produto.sku,
      produto: produto.produto,
      tipo_movimentacao: dadosMovimento.tipo,
      natureza_movimentacao: dadosMovimento.natureza,
      origem_movimentacao: dadosMovimento.origem,
      documento_origem: dadosMovimento.documento_origem,
      item_origem_id: dadosMovimento.item_origem_id || '',
      compra_id: dadosMovimento.compra_id || '',
      venda_id: dadosMovimento.venda_id || '',
      pedido_id: dadosMovimento.pedido_id || '',
      entrega_id: dadosMovimento.entrega_id || '',
      fornecedor_id: dadosMovimento.fornecedor_id || '',
      cliente_id: dadosMovimento.cliente_id || '',
      quantidade_original: dadosMovimento.quantidade_original,
      unidade_original: dadosMovimento.unidade_original,
      fator_conversao: dadosMovimento.fator_conversao,
      quantidade_estoque: dadosMovimento.quantidade_estoque,
      unidade_estoque: produto.unidade_estoque,
      quantidade_entrada: entrada,
      quantidade_saida: saida,
      saldo_anterior: saldoAntes,
      saldo_resultante: OBRAFLOW.Util.roundQuantidade(saldoAntes + entrada - saida),
      status_movimentacao: STATUS_NOVO,
      observacoes: dadosMovimento.observacoes,
      criado_em: agora,
      criado_por: sessao.usuario_id,
      atualizado_em: agora,
      atualizado_por: sessao.usuario_id
    };
    var inserido = OBRAFLOW.Db.inserir('Movimentacoes_Estoque', registro);
    _invalidarSaldosCache();
    var auditoriaOk = _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: dadosMovimento.operacao_auditoria,
      entidade: 'Movimentacoes_Estoque', registro_id: inserido.movimentacao_id,
      valor_antes: { produto_id: produto.produto_id, saldo: saldoAntes },
      valor_depois: {
        produto_id: produto.produto_id, tipo: inserido.tipo_movimentacao, origem: inserido.origem_movimentacao,
        documento_origem: inserido.documento_origem, quantidade_entrada: entrada, quantidade_saida: saida,
        saldo_resultante: inserido.saldo_resultante,
        alcada_proprietario: dadosMovimento.alcada || null
      },
      motivo: dadosMovimento.motivo_auditoria,
      operacao_id: operacaoId || ''
    });
    return { movimento: inserido, auditoria_registrada: auditoriaOk };
  }

  function _resumoMovimento(m) {
    return {
      movimentacao_id: m.movimentacao_id,
      data_movimentacao: m.data_movimentacao instanceof Date ? OBRAFLOW.Util.formatarDataIso(m.data_movimentacao) : String(m.data_movimentacao || ''),
      hora_movimentacao: m.hora_movimentacao,
      produto_id: m.produto_id,
      sku: m.sku,
      produto: m.produto,
      tipo_movimentacao: m.tipo_movimentacao,
      natureza_movimentacao: m.natureza_movimentacao,
      origem_movimentacao: m.origem_movimentacao,
      documento_origem: m.documento_origem,
      item_origem_id: m.item_origem_id || '',
      compra_id: m.compra_id || '',
      venda_id: m.venda_id || '',
      quantidade_original: Number(m.quantidade_original) || 0,
      unidade_original: m.unidade_original,
      fator_conversao: Number(m.fator_conversao) || 0,
      quantidade_estoque: Number(m.quantidade_estoque) || 0,
      unidade_estoque: m.unidade_estoque,
      quantidade_entrada: Number(m.quantidade_entrada) || 0,
      quantidade_saida: Number(m.quantidade_saida) || 0,
      saldo_anterior: Number(m.saldo_anterior) || 0,
      saldo_resultante: Number(m.saldo_resultante) || 0,
      status_movimentacao: m.status_movimentacao,
      observacoes: m.observacoes
    };
  }

  // ---------- consultas ----------

  function catalogo(sessao) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    var produtos = OBRAFLOW.Db.lerTabela('Produtos');
    var categorias = OBRAFLOW.Db.lerTabela('Categorias').map(function (c) {
      return { categoria_id: c.categoria_id, categoria: c.categoria };
    });
    categorias.sort(function (a, b) { return String(a.categoria_id) < String(b.categoria_id) ? -1 : 1; });
    var tipos = {};
    var origens = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      tipos[m.tipo_movimentacao] = true;
      origens[m.origem_movimentacao] = true;
    });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar'),
        aprovar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar'),
        ajuste_inventario: sessao.perfil_acesso === 'Proprietário'
      },
      categorias: categorias,
      produtos: produtos.map(function (p) {
        return {
          produto_id: p.produto_id, sku: p.sku, produto: p.produto, status: p.status,
          unidade_estoque: p.unidade_estoque, unidade_compra: p.unidade_compra, unidade_venda: p.unidade_venda
        };
      }).sort(function (a, b) { return String(a.produto_id) < String(b.produto_id) ? -1 : 1; }),
      tipos_movimentacao: Object.keys(tipos).sort(),
      origens_movimentacao: Object.keys(origens).sort(),
      situacoes: SITUACOES.slice(),
      aviso: 'Quantidades apenas. Custo médio, valorização e margem aparecem nos relatórios do Proprietário.'
    };
  }

  function resumo(sessao) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    var saldos = _saldosPorProduto();
    var produtos = OBRAFLOW.Db.lerTabela('Produtos');
    var saldoTotal = 0;
    var porSituacao = {};
    var negativos = [];
    var abaixoMinimo = [];
    produtos.forEach(function (p) {
      var saldo = saldos[String(p.produto_id)] ? saldos[String(p.produto_id)].saldo : 0;
      saldoTotal += saldo;
      var situacao = _situacao(p, saldo);
      porSituacao[situacao] = (porSituacao[situacao] || 0) + 1;
      if (situacao === 'NEGATIVO') negativos.push({ produto_id: p.produto_id, sku: p.sku, produto: p.produto, saldo: saldo, unidade_estoque: p.unidade_estoque });
      if (situacao === 'ABAIXO_DO_MINIMO') abaixoMinimo.push({ produto_id: p.produto_id, sku: p.sku, produto: p.produto, saldo: saldo, estoque_minimo: Number(p.estoque_minimo_simulado) || 0, unidade_estoque: p.unidade_estoque });
    });
    negativos.sort(function (a, b) { return a.saldo - b.saldo; });
    abaixoMinimo.sort(function (a, b) { return a.saldo - b.saldo; });
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque');
    var porTipo = {};
    movimentos.forEach(function (m) { porTipo[m.tipo_movimentacao] = (porTipo[m.tipo_movimentacao] || 0) + 1; });
    return {
      produtos_total: produtos.length,
      movimentos_total: movimentos.length,
      saldo_total_unidades: OBRAFLOW.Util.roundQuantidade(saldoTotal),
      por_situacao: porSituacao,
      por_tipo_movimentacao: porTipo,
      alerta_negativos: { quantidade: negativos.length, lista: negativos },
      alerta_abaixo_minimo: { quantidade: abaixoMinimo.length, lista: abaixoMinimo },
      aviso: 'Saldos recalculados das movimentações. Estoques negativos antigos permanecem visíveis; nenhum ajuste artificial foi feito. Custo médio e valorização nos relatórios do Proprietário.'
    };
  }

  function _resumoSaldo(sessao, produto, saldos) {
    var calculo = saldos[String(produto.produto_id)] || { movimentos: 0, quantidade_entradas: 0, quantidade_saidas: 0, saldo: 0 };
    var saldo = calculo.saldo;
    return {
      produto_id: produto.produto_id,
      sku: produto.sku,
      produto: produto.produto,
      categoria_id: produto.categoria_id,
      categoria: produto.categoria,
      status: produto.status,
      unidade_estoque: produto.unidade_estoque,
      saldo: saldo,
      situacao_estoque: _situacao(produto, saldo),
      estoque_minimo: Number(produto.estoque_minimo_simulado) || 0,
      estoque_maximo: Number(produto.estoque_maximo_simulado) || 0,
      localizacao_estoque: produto.localizacao_estoque,
      movimentos: calculo.movimentos,
      quantidade_entradas: calculo.quantidade_entradas,
      quantidade_saidas: calculo.quantidade_saidas
    };
  }

  /**
   * Listagem de saldos por produto (paginada no backend). opcoes:
   * { pagina, tamanho, busca, categoria_id, situacao_estoque, status,
   *   ordenar_por (produto|sku|saldo|produto_id), ordem }.
   */
  function listarSaldos(sessao, opcoes) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var ordenarPor = String(opcoes.ordenar_por || 'produto_id');
    if (['produto_id', 'produto', 'sku', 'saldo'].indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor });
    }
    var ordem = String(opcoes.ordem || 'asc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('A ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: opcoes.ordem });
    }
    var situacao = opcoes.situacao_estoque ? String(opcoes.situacao_estoque) : '';
    if (situacao && SITUACOES.indexOf(situacao) === -1) {
      throw _erroValidacao('Situação de estoque inválida: ' + situacao, { campo: 'situacao_estoque', dominio: SITUACOES.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var saldos = _saldosPorProduto();
    var filtrados = OBRAFLOW.Db.lerTabela('Produtos').filter(function (p) {
      if (opcoes.categoria_id && String(p.categoria_id) !== String(opcoes.categoria_id)) return false;
      if (opcoes.status && String(p.status) !== String(opcoes.status)) return false;
      if (situacao) {
        var saldo = saldos[String(p.produto_id)] ? saldos[String(p.produto_id)].saldo : 0;
        if (_situacao(p, saldo) !== situacao) return false;
      }
      if (busca) {
        var texto = _normalizar([p.produto_id, p.sku, p.produto, p.categoria, p.localizacao_estoque].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    var resumos = filtrados.map(function (p) { return _resumoSaldo(sessao, p, saldos); });
    resumos.sort(function (a, b) {
      var comparacao;
      if (ordenarPor === 'saldo') comparacao = a.saldo - b.saldo;
      else {
        var va = _normalizar(a[ordenarPor]);
        var vb = _normalizar(b[ordenarPor]);
        comparacao = va < vb ? -1 : (va > vb ? 1 : 0);
      }
      if (comparacao === 0) comparacao = String(a.produto_id) < String(b.produto_id) ? -1 : 1;
      return ordem === 'desc' ? -comparacao : comparacao;
    });
    var total = resumos.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    return {
      total: total,
      pagina: pagina,
      tamanho: tamanho,
      paginas: paginas,
      pagina_ajustada: paginaAjustada,
      ordenar_por: ordenarPor,
      ordem: ordem,
      busca: opcoes.busca || '',
      itens: resumos.slice(inicio, inicio + tamanho)
    };
  }

  /** Kardex do produto: movimentos em ordem com a cadeia conferida. */
  function kardex(sessao, produtoId, opcoes) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    var produto = _produto(produtoId);
    opcoes = opcoes || {};
    var limite = Math.floor(Number(opcoes.limite) || 200);
    if (limite < 1 || limite > 1000) {
      throw _erroValidacao('O limite do Kardex deve estar entre 1 e 1000.', { campo: 'limite', valor: opcoes.limite });
    }
    var movimentos = _movimentosDoProduto(produto.produto_id);
    var calculo = OBRAFLOW.Calculos.calcularSaldoEstoque({ movimentos: movimentos });
    var divergencias = _divergenciasDoProduto(movimentos);
    var recentes = movimentos.slice(-limite).reverse();
    return {
      produto: _resumoSaldo(sessao, produto, _saldosPorProduto()),
      saldo: calculo.saldo,
      quantidade_entradas: calculo.quantidade_entradas,
      quantidade_saidas: calculo.quantidade_saidas,
      movimentos_total: movimentos.length,
      movimentos_exibidos: recentes.length,
      cadeia_valida: divergencias.length === 0,
      divergencias: divergencias.slice(0, 20),
      movimentos: recentes.map(_resumoMovimento)
    };
  }

  function _divergenciasDoProduto(movimentosOrdenados) {
    var divergencias = [];
    var anterior = null;
    movimentosOrdenados.forEach(function (m) {
      var esperado = OBRAFLOW.Util.roundQuantidade((Number(m.saldo_anterior) || 0) + (Number(m.quantidade_entrada) || 0) - (Number(m.quantidade_saida) || 0));
      if (Math.abs(esperado - (Number(m.saldo_resultante) || 0)) > 1e-9) {
        divergencias.push({ movimentacao_id: m.movimentacao_id, tipo: 'EQUACAO', esperado: esperado, obtido: Number(m.saldo_resultante) || 0 });
      }
      if (anterior !== null && Math.abs((Number(m.saldo_anterior) || 0) - anterior) > 1e-9) {
        divergencias.push({ movimentacao_id: m.movimentacao_id, tipo: 'CONTINUIDADE', esperado: anterior, obtido: Number(m.saldo_anterior) || 0 });
      }
      if ((Number(m.quantidade_entrada) || 0) > 0 && (Number(m.quantidade_saida) || 0) > 0) {
        divergencias.push({ movimentacao_id: m.movimentacao_id, tipo: 'NATUREZA_XOR', esperado: 'entrada XOR saída', obtido: 'entrada e saída' });
      }
      anterior = Number(m.saldo_resultante) || 0;
    });
    return divergencias;
  }

  /** Listagem paginada de movimentações (mais recentes primeiro). */
  function listarMovimentos(sessao, opcoes) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var busca = _normalizar(opcoes.busca || '');
    var filtrados = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').filter(function (m) {
      if (opcoes.produto_id && String(m.produto_id) !== String(opcoes.produto_id)) return false;
      if (opcoes.tipo_movimentacao && String(m.tipo_movimentacao) !== String(opcoes.tipo_movimentacao)) return false;
      if (opcoes.origem_movimentacao && String(m.origem_movimentacao) !== String(opcoes.origem_movimentacao)) return false;
      if (opcoes.natureza_movimentacao && String(m.natureza_movimentacao) !== String(opcoes.natureza_movimentacao)) return false;
      if (busca) {
        var texto = _normalizar([m.movimentacao_id, m.produto_id, m.sku, m.produto, m.documento_origem, m.item_origem_id].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    filtrados = _ordenarKardex(filtrados).reverse();
    var total = filtrados.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    return {
      total: total,
      pagina: pagina,
      tamanho: tamanho,
      paginas: paginas,
      pagina_ajustada: paginaAjustada,
      itens: filtrados.slice(inicio, inicio + tamanho).map(_resumoMovimento)
    };
  }

  /**
   * Validação do Kardex completo (critério F08): cadeia movimento a
   * movimento de todos os produtos, saldos recalculados (CB-07) e
   * contagens históricas da TAR-02 separadas dos movimentos novos.
   * Sem escrita: divergências são relatadas, nunca corrigidas.
   */
  function validarKardex() {
    registrarExtensaoF08();
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque');
    var porProduto = {};
    movimentos.forEach(function (m) {
      var id = String(m.produto_id);
      porProduto[id] = porProduto[id] || [];
      porProduto[id].push(m);
    });
    var divergencias = [];
    var saldoTotal = 0;
    var negativos = [];
    var produtos = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtos[String(p.produto_id)] = p; });
    Object.keys(porProduto).forEach(function (produtoId) {
      var ordenados = _ordenarKardex(porProduto[produtoId]);
      _divergenciasDoProduto(ordenados).forEach(function (d) {
        divergencias.push({ produto_id: produtoId, movimentacao_id: d.movimentacao_id, tipo: d.tipo, esperado: d.esperado, obtido: d.obtido });
      });
      var saldo = OBRAFLOW.Calculos.calcularSaldoEstoque({ movimentos: ordenados }).saldo;
      saldoTotal += saldo;
      if (saldo < 0) negativos.push({ produto_id: produtoId, saldo: saldo });
      var ultimo = ordenados[ordenados.length - 1];
      if (ultimo && Math.abs((Number(ultimo.saldo_resultante) || 0) - saldo) > 1e-9) {
        divergencias.push({ produto_id: produtoId, movimentacao_id: ultimo.movimentacao_id, tipo: 'SALDO_FINAL', esperado: saldo, obtido: Number(ultimo.saldo_resultante) || 0 });
      }
      if (!produtos[produtoId]) {
        divergencias.push({ produto_id: produtoId, movimentacao_id: '', tipo: 'PRODUTO_INEXISTENTE', esperado: 'produto cadastrado', obtido: 'sem cadastro' });
      }
    });
    negativos.sort(function (a, b) { return a.saldo - b.saldo; });
    var historicos = movimentos.filter(function (m) { return STATUS_HISTORICOS.indexOf(String(m.status_movimentacao)) !== -1; });
    var saldoHistorico = 0;
    var negativosHistoricos = 0;
    var historicoPorProduto = {};
    historicos.forEach(function (m) {
      var id = String(m.produto_id);
      historicoPorProduto[id] = historicoPorProduto[id] || [];
      historicoPorProduto[id].push(m);
    });
    Object.keys(historicoPorProduto).forEach(function (id) {
      var saldoH = OBRAFLOW.Calculos.calcularSaldoEstoque({ movimentos: historicoPorProduto[id] }).saldo;
      saldoHistorico += saldoH;
      if (saldoH < 0) negativosHistoricos++;
    });
    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.produto_id + '/' + d.movimentacao_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        movimentos_total: movimentos.length,
        movimentos_historicos: historicos.length,
        movimentos_novos: movimentos.length - historicos.length,
        produtos_com_movimento: Object.keys(porProduto).length,
        saldo_total_unidades: OBRAFLOW.Util.roundQuantidade(saldoTotal),
        saldo_historico_unidades: OBRAFLOW.Util.roundQuantidade(saldoHistorico),
        produtos_negativos: negativos.length,
        produtos_negativos_historicos: negativosHistoricos
      },
      negativos: negativos
    };
  }

  // ---------- escritas ----------

  /**
   * Movimentação de abertura (estoque inicial) de produto sem nenhum
   * movimento: o saldo inicial entra por movimentação, não pelo
   * cadastro (F06). Exige "criar" em Estoque.
   * dados: { produto_id, quantidade, unidade (estoque|compra|venda),
   *          documento_origem?, observacoes?, chave_idempotencia }
   */
  function registrarAbertura(sessao, dados) {
    registrarExtensaoF08();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var produto = _produto(dados.produto_id);
    if (produto.status !== 'Ativo') {
      throw _erroValidacao('Produto inativo não recebe movimentação de abertura.', { campo: 'produto_id', valor: produto.produto_id, status: produto.status });
    }
    var conversao = _converterParaEstoque(produto, dados.quantidade, dados.unidade);
    var documento = _texto(dados, 'documento_origem', false, 60) || ('ABERTURA-' + produto.produto_id);
    var observacoes = _texto(dados, 'observacoes', false, 500) || 'Estoque inicial registrado na abertura do produto (F08).';
    var transacao = OBRAFLOW.Transacao.executar('ESTOQUE_ABERTURA', chave, function (ctx) {
      var existentes = _movimentosDoProduto(produto.produto_id);
      if (existentes.length > 0) {
        throw _erroValidacao('O produto já possui movimentações: a abertura só é permitida como primeiro movimento. Correções usam ajuste de inventário.',
          { campo: 'produto_id', valor: produto.produto_id, movimentos: existentes.length });
      }
      var resultado = _inserirMovimento(sessao, ctx.operacao_id, {
        produto: produto, tipo: 'ESTOQUE_INICIAL', natureza: 'ENTRADA', origem: 'INVENTARIO_INICIAL',
        documento_origem: documento,
        quantidade_original: conversao.quantidade_original, unidade_original: conversao.unidade_original,
        fator_conversao: conversao.fator_conversao, quantidade_estoque: conversao.quantidade_estoque,
        observacoes: observacoes,
        operacao_auditoria: 'ESTOQUE_ABERTURA_REGISTRADA',
        motivo_auditoria: 'Movimentação de abertura registrada na F08.'
      });
      return {
        movimento: _resumoMovimento(resultado.movimento),
        saldo: resultado.movimento.saldo_resultante,
        auditoria_registrada: resultado.auditoria_registrada
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Movimentacoes_Estoque', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Ajuste por inventário físico: a contagem física vira movimentação
   * de ajuste pela diferença (entrada ou saída). Exige "editar" em
   * Estoque e alçada do Proprietário (CB-24, ajuste de estoque), com
   * motivo obrigatório. Contagem igual ao saldo não gera movimento.
   * dados: { produto_id, quantidade_contada, motivo, documento_origem?,
   *          observacoes?, chave_idempotencia }
   */
  function ajustarInventario(sessao, dados) {
    registrarExtensaoF08();
    _exigir(sessao, 'editar');
    var alcada = OBRAFLOW.Permissoes.verificarAlcada(sessao, 'ajuste_estoque', { modulo: MODULO });
    if (!alcada.aprovado) {
      throw OBRAFLOW.Util.criarErro('PERMISSAO_NEGADA', 'Ajuste de inventário exige o perfil Proprietário (CB-24).',
        { perfil: sessao.perfil_acesso, modulo: MODULO, acao: 'ajuste_estoque' });
    }
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var produto = _produto(dados.produto_id);
    var contada = _inteiro(dados, 'quantidade_contada', true);
    if (contada < 0) {
      throw _erroValidacao('A quantidade contada não pode ser negativa.', { campo: 'quantidade_contada', valor: contada });
    }
    var motivo = _texto(dados, 'motivo', true, 500);
    var documento = _texto(dados, 'documento_origem', false, 60) || ('INV-' + OBRAFLOW.Util.formatarDataIso(new Date()).replace(/-/g, '') + '-' + produto.produto_id);
    var transacao = OBRAFLOW.Transacao.executar('ESTOQUE_AJUSTE_INVENTARIO', chave, function (ctx) {
      var saldoAntes = _saldoProduto(produto.produto_id).saldo;
      var diferenca = OBRAFLOW.Util.roundQuantidade(contada - saldoAntes);
      if (diferenca === 0) {
        return {
          sem_alteracoes: true, movimento: null,
          saldo_antes: saldoAntes, quantidade_contada: contada, saldo: saldoAntes,
          auditoria_registrada: false
        };
      }
      var resultado = _inserirMovimento(sessao, ctx.operacao_id, {
        produto: produto, tipo: 'AJUSTE_INVENTARIO', natureza: diferenca > 0 ? 'ENTRADA' : 'SAIDA', origem: 'INVENTARIO_FISICO',
        documento_origem: documento,
        quantidade_original: Math.abs(diferenca), unidade_original: produto.unidade_estoque,
        fator_conversao: 1, quantidade_estoque: Math.abs(diferenca),
        observacoes: 'Ajuste de inventário físico: saldo ' + saldoAntes + ' → contagem ' + contada + ' ' + produto.unidade_estoque + '. Motivo: ' + motivo,
        operacao_auditoria: 'ESTOQUE_AJUSTE_INVENTARIO',
        motivo_auditoria: 'Ajuste de inventário com alçada do Proprietário. Motivo: ' + motivo,
        alcada: { aprovador_id: sessao.usuario_id, tipo: 'ajuste_estoque' }
      });
      return {
        sem_alteracoes: false,
        movimento: _resumoMovimento(resultado.movimento),
        saldo_antes: saldoAntes, quantidade_contada: contada,
        diferenca: diferenca, saldo: resultado.movimento.saldo_resultante,
        auditoria_registrada: resultado.auditoria_registrada
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Movimentacoes_Estoque', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Avaliação de saída para a F10/F11 (CB-08): converte a quantidade
   * para a unidade de estoque e devolve a decisão (saldo resultante,
   * déficit, exigência de alçada) sem registrar movimento.
   */
  function avaliarSaida(sessao, produtoId, quantidade, unidade) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    var produto = _produto(produtoId);
    var conversao = _converterParaEstoque(produto, quantidade, unidade || 'venda');
    var saldo = _saldoProduto(produto.produto_id).saldo;
    var avaliacao = OBRAFLOW.Calculos.avaliarSaidaEstoque({ saldo_atual: saldo, quantidade_saida: conversao.quantidade_estoque });
    return {
      produto_id: produto.produto_id,
      sku: produto.sku,
      produto_ativo: produto.status === 'Ativo',
      quantidade_original: conversao.quantidade_original,
      unidade_original: conversao.unidade_original,
      fator_conversao: conversao.fator_conversao,
      quantidade_estoque: conversao.quantidade_estoque,
      unidade_estoque: produto.unidade_estoque,
      saldo_atual: avaliacao.saldo_atual,
      saldo_resultante: avaliacao.saldo_resultante,
      fica_negativo: avaliacao.fica_negativo,
      deficit: avaliacao.deficit,
      exige_alcada_proprietario: avaliacao.exige_alcada_proprietario
    };
  }

  function _validarAlcadaNegativo(sessao, dados, avaliacao) {
    if (!avaliacao.fica_negativo) return null;
    var aprovadorId = dados && dados.alcada_aprovador_id ? String(dados.alcada_aprovador_id).trim() : '';
    if (!aprovadorId && sessao.perfil_acesso === 'Proprietário') aprovadorId = sessao.usuario_id;
    if (!aprovadorId) {
      throw OBRAFLOW.Util.criarErro('ESTOQUE_NEGATIVO_SEM_ALCADA',
        'A saída deixaria o saldo negativo (resultante ' + avaliacao.saldo_resultante + '): exige alçada do Proprietário (CB-08/CB-24).',
        { saldo_atual: avaliacao.saldo_atual, quantidade_saida: avaliacao.quantidade_saida, saldo_resultante: avaliacao.saldo_resultante, deficit: avaliacao.deficit });
    }
    var aprovador = OBRAFLOW.Db.obterPorId('Usuarios', aprovadorId);
    if (!aprovador || aprovador.status_usuario !== 'Ativo' || aprovador.perfil_acesso !== 'Proprietário') {
      throw OBRAFLOW.Util.criarErro('ESTOQUE_NEGATIVO_SEM_ALCADA',
        'A alçada deve ser de um Proprietário ativo: ' + aprovadorId,
        { alcada_aprovador_id: aprovadorId, deficit: avaliacao.deficit });
    }
    return { aprovador_id: aprovadorId, deficit: avaliacao.deficit, saldo_resultante: avaliacao.saldo_resultante };
  }

  function _somaMovimentosDoItem(itemOrigemId, natureza) {
    var total = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      if (String(m.item_origem_id || '') === String(itemOrigemId) && String(m.natureza_movimentacao) === natureza) {
        total += natureza === 'ENTRADA' ? (Number(m.quantidade_entrada) || 0) : (Number(m.quantidade_saida) || 0);
      }
    });
    return OBRAFLOW.Util.roundQuantidade(total);
  }

  /**
   * F11: resumo de expedição de um item de venda a partir das
   * movimentações — saídas, retornos físicos comprovados (CB-09,
   * origem RETORNO_ENTREGA) e o expedido líquido. O teto de novas
   * saídas e a situação de expedição da venda usam o líquido: o que
   * retornou comprovadamente pode ser expedido de novo; o que não
   * retornou, não. Entradas de compra têm item_origem_id de item de
   * compra (outro espaço de IDs) e nunca entram aqui.
   */
  function _resumoExpedicaoItem(itemVendaId, entregaId) {
    var saidas = 0;
    var retornos = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      if (String(m.item_origem_id || '') !== String(itemVendaId)) return;
      if (entregaId !== undefined && entregaId !== null && String(m.entrega_id || '') !== String(entregaId)) return;
      if (String(m.natureza_movimentacao) === 'SAIDA') {
        saidas += Number(m.quantidade_saida) || 0;
      } else if (String(m.natureza_movimentacao) === 'ENTRADA' && String(m.origem_movimentacao) === 'RETORNO_ENTREGA') {
        retornos += Number(m.quantidade_entrada) || 0;
      }
    });
    saidas = OBRAFLOW.Util.roundQuantidade(saidas);
    retornos = OBRAFLOW.Util.roundQuantidade(retornos);
    return {
      item_venda_id: String(itemVendaId),
      entrega_id: entregaId ? String(entregaId) : null,
      quantidade_saida: saidas,
      quantidade_retornada: retornos,
      quantidade_expedida_liquida: OBRAFLOW.Util.roundQuantidade(saidas - retornos)
    };
  }

  /** Resumo público de expedição do item (F11): exige visualizar. */
  function resumoItemVenda(sessao, itemVendaId, entregaId) {
    registrarExtensaoF08();
    _exigir(sessao, 'visualizar');
    return _resumoExpedicaoItem(itemVendaId, entregaId || null);
  }

  /**
   * Entrada por recebimento de compra (serviço da F09): registra a
   * entrada da quantidade recebida ainda sem movimento do item de
   * compra. Teto cumulativo: Σ entradas do item ≤ quantidade_estoque
   * do item (recebido convertido, CB-01). Exige "criar" em Estoque.
   * dados: { item_compra_id, quantidade_estoque, documento_origem?,
   *          observacoes?, chave_idempotencia }
   */
  function registrarEntradaCompra(sessao, dados) {
    registrarExtensaoF08();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var itemId = _texto(dados, 'item_compra_id', true, 30);
    var item = OBRAFLOW.Db.obterPorId('Itens_Compra', itemId);
    if (!item) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Item de compra não encontrado: ' + itemId, { campo: 'item_compra_id', valor: itemId });
    }
    var compra = OBRAFLOW.Db.obterPorId('Compras', item.compra_id);
    if (!compra) {
      throw _erroValidacao('A compra do item não foi encontrada: ' + item.compra_id, { campo: 'compra_id', valor: item.compra_id });
    }
    if (String(compra.status_compra) === 'Cancelada') {
      throw _erroValidacao('Compra cancelada não gera entrada de estoque.', { campo: 'compra_id', valor: item.compra_id, status_compra: compra.status_compra });
    }
    var produto = _produto(item.produto_id);
    var quantidade = _inteiro(dados, 'quantidade_estoque', true);
    if (!(quantidade > 0)) {
      throw _erroValidacao('A quantidade de entrada deve ser maior que zero.', { campo: 'quantidade_estoque', valor: quantidade });
    }
    var documento = _texto(dados, 'documento_origem', false, 60) || String(compra.numero_compra || item.compra_id);
    var observacoes = _texto(dados, 'observacoes', false, 500) || 'Entrada por recebimento de compra (F08/F09).';
    var transacao = OBRAFLOW.Transacao.executar('ESTOQUE_ENTRADA_COMPRA', chave, function (ctx) {
      // quantidade_estoque do item é derivado (fórmula na origem):
      // recalcula recebido × fator (CB-01), nunca lê o derivado gravado.
      var recebidoEstoque = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade_recebida) || 0) * (Number(item.fator_conversao) || 0));
      var jaRegistrado = _somaMovimentosDoItem(itemId, 'ENTRADA');
      var pendente = OBRAFLOW.Util.roundQuantidade(recebidoEstoque - jaRegistrado);
      if (quantidade > pendente) {
        throw _erroValidacao('A entrada excede o recebido ainda sem movimento do item (pendente ' + pendente + ' ' + produto.unidade_estoque + '). Recebimento não registrado não entra no estoque.',
          { campo: 'quantidade_estoque', valor: quantidade, pendente: pendente, item_compra_id: itemId });
      }
      var fatorItem = Number(item.fator_conversao) || 1;
      if (quantidade % fatorItem !== 0) {
        throw _erroValidacao('A quantidade de entrada deve corresponder a unidades inteiras de compra do item (fator ' + fatorItem + ').',
          { campo: 'quantidade_estoque', valor: quantidade, fator_conversao: fatorItem });
      }
      var resultado = _inserirMovimento(sessao, ctx.operacao_id, {
        produto: produto, tipo: 'ENTRADA_COMPRA', natureza: 'ENTRADA', origem: 'COMPRA_RECEBIDA',
        documento_origem: documento, item_origem_id: itemId,
        compra_id: item.compra_id, fornecedor_id: compra.fornecedor_id || '',
        quantidade_original: quantidade / fatorItem, unidade_original: item.unidade_compra || produto.unidade_compra,
        fator_conversao: fatorItem, quantidade_estoque: quantidade,
        observacoes: observacoes,
        operacao_auditoria: 'ESTOQUE_ENTRADA_COMPRA',
        motivo_auditoria: 'Entrada por recebimento de compra registrada na F08.'
      });
      return {
        movimento: _resumoMovimento(resultado.movimento),
        saldo: resultado.movimento.saldo_resultante,
        pendente_apos: OBRAFLOW.Util.roundQuantidade(pendente - quantidade),
        auditoria_registrada: resultado.auditoria_registrada
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Movimentacoes_Estoque', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Saída por expedição/retirada de venda (serviço da F10/F11):
   * registra a saída do item de venda expedido/retirado, com teto
   * cumulativo por item e a regra do negativo (CB-08): sem alçada do
   * Proprietário, saída que negativaria é bloqueada. Venda cancelada
   * não gera saída. Exige "criar" em Estoque.
   * dados: { item_venda_id, quantidade_estoque, origem (VENDA_BALCAO|
   *          ENTREGA_VENDA), entrega_id?, alcada_aprovador_id?,
   *          documento_origem?, observacoes?, chave_idempotencia }
   */
  function registrarSaidaVenda(sessao, dados) {
    registrarExtensaoF08();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var itemId = _texto(dados, 'item_venda_id', true, 30);
    var item = OBRAFLOW.Db.obterPorId('Itens_Venda', itemId);
    if (!item) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Item de venda não encontrado: ' + itemId, { campo: 'item_venda_id', valor: itemId });
    }
    var venda = OBRAFLOW.Db.obterPorId('Vendas', item.venda_id);
    if (!venda) {
      throw _erroValidacao('A venda do item não foi encontrada: ' + item.venda_id, { campo: 'venda_id', valor: item.venda_id });
    }
    if (String(venda.status_venda) === 'Cancelada') {
      throw _erroValidacao('Venda cancelada não gera saída de estoque.', { campo: 'venda_id', valor: item.venda_id, status_venda: venda.status_venda });
    }
    var origem = String(dados.origem || 'VENDA_BALCAO').toUpperCase();
    if (['VENDA_BALCAO', 'ENTREGA_VENDA'].indexOf(origem) === -1) {
      throw _erroValidacao('Origem da saída inválida: ' + origem, { campo: 'origem', dominio: ['VENDA_BALCAO', 'ENTREGA_VENDA'] });
    }
    var entregaId = _texto(dados, 'entrega_id', false, 30);
    if (origem === 'ENTREGA_VENDA') {
      if (!entregaId) {
        throw _erroValidacao('Saída por entrega exige entrega_id.', { campo: 'entrega_id' });
      }
      var entrega = OBRAFLOW.Db.obterPorId('Entregas', entregaId);
      if (!entrega) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Entrega não encontrada: ' + entregaId, { campo: 'entrega_id', valor: entregaId });
      }
      if (entrega.venda_id && String(entrega.venda_id) !== String(item.venda_id)) {
        throw _erroValidacao('A entrega pertence a outra venda (' + entrega.venda_id + ').', { campo: 'entrega_id', valor: entregaId, venda_id: item.venda_id });
      }
    }
    var produto = _produto(item.produto_id);
    var quantidade = _inteiro(dados, 'quantidade_estoque', true);
    if (!(quantidade > 0)) {
      throw _erroValidacao('A quantidade de saída deve ser maior que zero.', { campo: 'quantidade_estoque', valor: quantidade });
    }
    var documento = _texto(dados, 'documento_origem', false, 60) || String(venda.numero_venda || item.venda_id);
    var observacoes = _texto(dados, 'observacoes', false, 500) || 'Saída por expedição/retirada de venda (F08/F10/F11).';
    var transacao = OBRAFLOW.Transacao.executar('ESTOQUE_SAIDA_VENDA', chave, function (ctx) {
      // quantidade_estoque do item é derivado (fórmula na origem):
      // recalcula quantidade × fator de venda (CB-03).
      var totalItem = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade) || 0) * (Number(item.fator_conversao) || 0));
      // F11: o teto é sobre o expedido líquido — retorno físico
      // comprovado (CB-09) libera nova expedição da mesma quantidade;
      // sem retorno documentado, nada é liberado.
      var jaExpedido = _resumoExpedicaoItem(itemId, null).quantidade_expedida_liquida;
      var pendente = OBRAFLOW.Util.roundQuantidade(totalItem - jaExpedido);
      if (quantidade > pendente) {
        throw _erroValidacao('A saída excede a quantidade ainda não expedida do item (pendente ' + pendente + ' ' + produto.unidade_estoque + '). Expedição duplicada não gera movimento.',
          { campo: 'quantidade_estoque', valor: quantidade, pendente: pendente, item_venda_id: itemId });
      }
      var saldo = _saldoProduto(produto.produto_id).saldo;
      var avaliacao = OBRAFLOW.Calculos.avaliarSaidaEstoque({ saldo_atual: saldo, quantidade_saida: quantidade });
      var alcada = _validarAlcadaNegativo(sessao, dados, avaliacao);
      var fatorItem = Number(item.fator_conversao) || 1;
      if (quantidade % fatorItem !== 0) {
        throw _erroValidacao('A quantidade de saída deve corresponder a unidades inteiras de venda do item (fator ' + fatorItem + ').',
          { campo: 'quantidade_estoque', valor: quantidade, fator_conversao: fatorItem });
      }
      var resultado = _inserirMovimento(sessao, ctx.operacao_id, {
        produto: produto, tipo: 'SAIDA_VENDA', natureza: 'SAIDA', origem: origem,
        documento_origem: documento, item_origem_id: itemId,
        venda_id: item.venda_id, entrega_id: entregaId, cliente_id: venda.cliente_id || '',
        quantidade_original: quantidade / fatorItem, unidade_original: item.unidade_venda || produto.unidade_venda,
        fator_conversao: fatorItem, quantidade_estoque: quantidade,
        observacoes: observacoes + (alcada ? ' Saída com saldo negativo autorizada pelo Proprietário ' + alcada.aprovador_id + ' (déficit ' + alcada.deficit + ').' : ''),
        operacao_auditoria: 'ESTOQUE_SAIDA_VENDA',
        motivo_auditoria: 'Saída por expedição/retirada registrada na F08.' + (alcada ? ' Alçada do Proprietário ' + alcada.aprovador_id + ' para saldo negativo.' : ''),
        alcada: alcada
      });
      return {
        movimento: _resumoMovimento(resultado.movimento),
        saldo: resultado.movimento.saldo_resultante,
        fica_negativo: avaliacao.fica_negativo,
        alcada: alcada,
        pendente_apos: OBRAFLOW.Util.roundQuantidade(pendente - quantidade),
        auditoria_registrada: resultado.auditoria_registrada
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Movimentacoes_Estoque', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Retorno físico comprovado de entrega (serviço da F11, CB-09):
   * registra a ENTRADA compensatória da quantidade que voltou
   * fisicamente ao estoque, vinculada à entrega e ao item de venda.
   * A saída original nunca é apagada nem editada. Exige evento
   * documentado: entrega existente da mesma venda, com saída
   * registrada para o item, e motivo obrigatório — sem saída não há
   * retorno (nada é inventado). Teto CB-09: retorno ≤ expedido
   * líquido da entrega no item. Exige "criar" em Estoque; a F11
   * exige também "aprovar" em Entregas.
   * dados: { item_venda_id, entrega_id, quantidade_estoque, motivo,
   *          comprovante?, documento_origem?, chave_idempotencia }
   */
  function registrarRetornoVenda(sessao, dados) {
    registrarExtensaoF08();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var itemId = _texto(dados, 'item_venda_id', true, 30);
    var item = OBRAFLOW.Db.obterPorId('Itens_Venda', itemId);
    if (!item) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Item de venda não encontrado: ' + itemId, { campo: 'item_venda_id', valor: itemId });
    }
    var venda = OBRAFLOW.Db.obterPorId('Vendas', item.venda_id);
    if (!venda) {
      throw _erroValidacao('A venda do item não foi encontrada: ' + item.venda_id, { campo: 'venda_id', valor: item.venda_id });
    }
    var entregaId = _texto(dados, 'entrega_id', true, 30);
    var entrega = OBRAFLOW.Db.obterPorId('Entregas', entregaId);
    if (!entrega) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Entrega não encontrada: ' + entregaId, { campo: 'entrega_id', valor: entregaId });
    }
    if (String(entrega.venda_id) !== String(item.venda_id)) {
      throw _erroValidacao('A entrega pertence a outra venda (' + entrega.venda_id + ').', { campo: 'entrega_id', valor: entregaId, venda_id: item.venda_id });
    }
    var motivo = _texto(dados, 'motivo', true, 500);
    var comprovante = _texto(dados, 'comprovante', false, 60);
    var produto = _produto(item.produto_id);
    var quantidade = _inteiro(dados, 'quantidade_estoque', true);
    if (!(quantidade > 0)) {
      throw _erroValidacao('A quantidade de retorno deve ser maior que zero.', { campo: 'quantidade_estoque', valor: quantidade });
    }
    var documento = _texto(dados, 'documento_origem', false, 60) || String(venda.numero_venda || item.venda_id);
    var transacao = OBRAFLOW.Transacao.executar('ESTOQUE_RETORNO_VENDA', chave, function (ctx) {
      var resumoEntrega = _resumoExpedicaoItem(itemId, entregaId);
      var saldo = _saldoProduto(produto.produto_id).saldo;
      var avaliacao = OBRAFLOW.Calculos.calcularRetornoEntrega({
        quantidade_saida_entrega: resumoEntrega.quantidade_saida,
        quantidade_retornada_entrega: resumoEntrega.quantidade_retornada,
        quantidade_retorno: quantidade,
        saldo_atual: saldo
      });
      if (avaliacao.excede_retornavel) {
        throw _erroValidacao('O retorno excede o expedido ainda não retornado da entrega ' + entregaId +
          ' no item (retornável ' + avaliacao.quantidade_retornavel + ' ' + produto.unidade_estoque +
          '). Sem saída registrada e retorno físico comprovado, nenhum movimento é gerado (CB-09).',
          { campo: 'quantidade_estoque', valor: quantidade, quantidade_retornavel: avaliacao.quantidade_retornavel, item_venda_id: itemId, entrega_id: entregaId });
      }
      var fatorItem = Number(item.fator_conversao) || 1;
      if (quantidade % fatorItem !== 0) {
        throw _erroValidacao('A quantidade de retorno deve corresponder a unidades inteiras de venda do item (fator ' + fatorItem + ').',
          { campo: 'quantidade_estoque', valor: quantidade, fator_conversao: fatorItem });
      }
      var resultado = _inserirMovimento(sessao, ctx.operacao_id, {
        produto: produto, tipo: 'RETORNO_VENDA', natureza: 'ENTRADA', origem: 'RETORNO_ENTREGA',
        documento_origem: documento, item_origem_id: itemId,
        venda_id: item.venda_id, entrega_id: entregaId, pedido_id: entrega.pedido_id || '', cliente_id: venda.cliente_id || '',
        quantidade_original: quantidade / fatorItem, unidade_original: item.unidade_venda || produto.unidade_venda,
        fator_conversao: fatorItem, quantidade_estoque: quantidade,
        observacoes: 'Retorno físico comprovado da entrega ' + entregaId + ' (CB-09): ' + motivo +
          (comprovante ? ' Comprovante: ' + comprovante + '.' : '') +
          ' A saída original permanece registrada.',
        operacao_auditoria: 'ESTOQUE_RETORNO_VENDA',
        motivo_auditoria: 'Retorno de entrega registrado na F11 (CB-09): ' + motivo
      });
      return {
        movimento: _resumoMovimento(resultado.movimento),
        saldo: resultado.movimento.saldo_resultante,
        retornavel_apos: avaliacao.retornavel_apos,
        retorno_total_entrega: avaliacao.retorno_total,
        auditoria_registrada: resultado.auditoria_registrada
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Movimentacoes_Estoque', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    SITUACOES: SITUACOES.slice(),
    registrarExtensaoF08: registrarExtensaoF08,
    catalogo: catalogo,
    resumo: resumo,
    listarSaldos: listarSaldos,
    kardex: kardex,
    listarMovimentos: listarMovimentos,
    validarKardex: validarKardex,
    avaliarSaida: avaliarSaida,
    registrarAbertura: registrarAbertura,
    ajustarInventario: ajustarInventario,
    registrarEntradaCompra: registrarEntradaCompra,
    registrarSaidaVenda: registrarSaidaVenda,
    registrarRetornoVenda: registrarRetornoVenda,
    resumoItemVenda: resumoItemVenda
  };
})();
