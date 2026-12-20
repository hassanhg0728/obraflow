/**
 * ObraFlow — Pedidos.gs (F11)
 *
 * Responsabilidade: pedidos/orçamentos (ARQ-01 F11 — Pedidos e
 * entregas, MOD-07; PEN-T08-07: itens por pedido em Pedido_Itens).
 *
 * Pedido ≠ venda ≠ entrega ≠ saída de estoque: o pedido é o ato
 * comercial prévio (orçamento/negociação). Ele não gera contas, não
 * recebe pagamento e não movimenta estoque. A conversão em venda é
 * o evento que cria a venda pela F10 (contas, entrada e crédito
 * nascem lá); a entrega física é a F11/Entregas com saída pela F08.
 *
 * Ciclo (status do catálogo TAR-08, sem valores novos):
 *   Em aberto ⇄ Em negociação → Aguardando confirmação → Confirmado
 *   → Convertido em venda; Recusado e Cancelado encerram o fluxo.
 * - Confirmar exige "aprovar" em Pedidos (EVT-MOD-02: a aprovação
 *   grava a transição com usuário e data/hora) e fixa o valor_final
 *   como Σ dos itens (CB-04). Confirmado não edita itens: corrigir
 *   é cancelar (com motivo) e registrar um novo pedido.
 * - Cancelar/recusar exigem "aprovar" e motivo registrado
 *   (PEN-T08-09); nada é apagado. Pedido convertido não cancela
 *   aqui: a venda se cancela na F10 (com retorno CB-09 se houve
 *   expedição).
 * - valor_estimado nasce de Σ CB-04 dos itens e acompanha as
 *   edições enquanto o pedido é editável; valor_final é 0 até a
 *   confirmação — a mesma semântica do histórico (180 pedidos:
 *   valor_final > 0 só em Confirmado/Convertido, e nos 55
 *   convertidos valor_final = total recalculado da venda).
 * - Conversão: só de Confirmado, com "aprovar" em Pedidos e
 *   "criar" em Vendas (a F10 reconfere crédito CB-23, alçada de
 *   desconto CB-24 e gera contas CB-14). O desconto dos itens do
 *   pedido vira o desconto comercial da venda (rateio CB-05 na
 *   F10); o total convertido fecha com o valor_final quando não há
 *   desconto adicional nem frete. A conversão roda em duas etapas
 *   idempotentes (venda pela F10 com chave derivada → vínculo no
 *   pedido): repetir não duplica venda nem vínculo.
 * - Itens: produto único por pedido (como na venda), quantidade
 *   inteira em unidade de venda, preço padrão do catálogo. Edição
 *   substitui o conjunto: itens com pedido_item_id são atualizados,
 *   novos são inseridos e omitidos são removidos de Pedido_Itens
 *   (relação de estado atual, padrão F07) com os IDs removidos na
 *   auditoria antes/depois.
 * - Escritas passam por Transacao (lock + idempotência +
 *   Operacoes), com auditoria antes/depois e invalidação do cache
 *   do dashboard.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Pedidos = (function () {
  var MODULO_ID = 'MOD-07';
  var MODULO = 'Pedidos';
  var MODULO_VENDAS = 'Vendas';
  var STATUS = ['Em aberto', 'Em negociação', 'Aguardando confirmação', 'Confirmado', 'Convertido em venda', 'Recusado', 'Cancelado'];
  var STATUS_EDITAVEIS = ['Em aberto', 'Em negociação', 'Aguardando confirmação'];
  var STATUS_TERMINAIS = ['Convertido em venda', 'Recusado', 'Cancelado'];
  var TRANSICOES = {
    'Em aberto': ['Em negociação', 'Aguardando confirmação', 'Confirmado', 'Recusado', 'Cancelado'],
    'Em negociação': ['Em aberto', 'Aguardando confirmação', 'Confirmado', 'Recusado', 'Cancelado'],
    'Aguardando confirmação': ['Em negociação', 'Confirmado', 'Recusado', 'Cancelado'],
    'Confirmado': ['Cancelado'],
    'Convertido em venda': [],
    'Recusado': [],
    'Cancelado': []
  };
  var CANAIS = ['Balcão', 'WhatsApp', 'Telefone', 'Obra / Campo'];
  var CANAL_PARA_VENDA = {
    'Balcão': 'Balcão Loja',
    'WhatsApp': 'WhatsApp / Televendas',
    'Telefone': 'WhatsApp / Televendas',
    'Obra / Campo': 'Corporativo / Obra'
  };

  // ---------- extensão de domínios (padrão F03–F10) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F11 (somente aditivas) e encadeia a F10.
   * Pedido_Itens.unidade_venda é texto livre no esquema (sem domínio): a unidade
   * nasce sempre do produto, então nenhuma extensão é necessária aqui.
   */
  function registrarExtensaoF11() {
    OBRAFLOW.Vendas.registrarExtensaoF10();
    return { extensao: 'F11', registrada: true };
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

  function _decimal(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.round2(OBRAFLOW.Util.numeroObrigatorio(valor, campo));
  }

  function _data(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    return OBRAFLOW.Util.normalizarData(valor, campo);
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

  function _proximoIdNumerico(tabela, campoPk, padrao, prefixo, largura) {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
      var m = padrao.exec(String(r[campoPk] || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador(tabela, maximo, prefixo);
    return OBRAFLOW.Db.gerarProximoId(tabela, prefixo, largura);
  }

  function _proximoPedidoId() {
    return _proximoIdNumerico('Pedidos', 'pedido_id', /^PED-(\d+)$/, 'PED', 6);
  }

  function _proximoItemId() {
    return _proximoIdNumerico('Pedido_Itens', 'pedido_item_id', /^IPED-(\d+)$/, 'IPED', 6);
  }

  function _numeroPedido(dataPedido) {
    var ano = dataPedido.getFullYear();
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Pedidos').forEach(function (p) {
      var m = /^ORC-(\d{4})-(\d+)$/.exec(String(p.numero_pedido || ''));
      if (m && parseInt(m[1], 10) === ano) maximo = Math.max(maximo, parseInt(m[2], 10));
    });
    return 'ORC-' + ano + '-' + OBRAFLOW.Util.preencherZeros(maximo + 1, 4);
  }

  function _dataIso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    try {
      return OBRAFLOW.Util.formatarDataIso(valor);
    } catch (e) {
      return String(valor);
    }
  }

  function _ehErp(registro) {
    return !!(registro && registro.criado_em);
  }

  // ---------- leitura e derivações ----------

  function _pedido(pedidoId) {
    var id = _texto({ pedido_id: pedidoId }, 'pedido_id', true, 30);
    var pedido = OBRAFLOW.Db.obterPorId('Pedidos', id);
    if (!pedido) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Pedido não encontrado: ' + id, { campo: 'pedido_id', valor: id });
    }
    return pedido;
  }

  function _itensDoPedido(pedidoId) {
    return OBRAFLOW.Db.lerTabela('Pedido_Itens').filter(function (i) {
      return String(i.pedido_id) === String(pedidoId);
    }).sort(function (a, b) {
      return String(a.pedido_item_id) < String(b.pedido_item_id) ? -1 : 1;
    });
  }

  function _totaisItens(itens) {
    var porItem = {};
    var valorProdutos = 0;
    var descontoItens = 0;
    var valorTotal = 0;
    itens.forEach(function (i) {
      var calculado = OBRAFLOW.Calculos.calcularTotalItemVenda({
        quantidade: Number(i.quantidade) || 0,
        preco_unitario: Number(i.preco_unitario) || 0,
        desconto_item: Number(i.desconto_item) || 0,
        fator_conversao_venda_estoque: 1
      });
      calculado.pedido_item_id = i.pedido_item_id;
      calculado.produto_id = i.produto_id;
      porItem[String(i.pedido_item_id)] = calculado;
      valorProdutos += calculado.valor_bruto_item;
      descontoItens += calculado.desconto_item;
      valorTotal += calculado.valor_total_item;
    });
    return {
      valor_produtos: OBRAFLOW.Util.round2(valorProdutos),
      desconto_itens: OBRAFLOW.Util.round2(descontoItens),
      valor_total: OBRAFLOW.Util.round2(valorTotal),
      porItem: porItem
    };
  }

  /**
   * Total recalculado de uma venda (CB-04/CB-06) para conferir o
   * valor_final do pedido convertido — mesma semântica da F10:
   * histórico TAR-06 com valor_produtos = Σ líquidos; ERP com
   * Σ brutos − Σ desconto_item. Nunca lê o total gravado.
   */
  function _totalVenda(venda) {
    var itens = OBRAFLOW.Db.lerTabela('Itens_Venda').filter(function (i) {
      return String(i.venda_id) === String(venda.venda_id);
    });
    var valorProdutos = 0;
    var descontoItens = 0;
    itens.forEach(function (i) {
      var quantidade = Number(i.quantidade) || 0;
      var calculado = quantidade > 0 ? OBRAFLOW.Calculos.calcularTotalItemVenda({
        quantidade: quantidade,
        preco_unitario: Number(i.preco_unitario) || 0,
        desconto_item: Number(i.desconto_item) || 0,
        fator_conversao_venda_estoque: Number(i.fator_conversao) || 1
      }) : { valor_bruto_item: 0, desconto_item: 0, valor_total_item: 0 };
      valorProdutos += _ehErp(venda) ? calculado.valor_bruto_item : calculado.valor_total_item;
      descontoItens += calculado.desconto_item;
    });
    valorProdutos = OBRAFLOW.Util.round2(valorProdutos);
    var desconto = _ehErp(venda) ? OBRAFLOW.Util.round2(descontoItens) : OBRAFLOW.Util.round2(Number(venda.desconto) || 0);
    var frete = OBRAFLOW.Util.round2(Number(venda.frete) || 0);
    return OBRAFLOW.Util.round2(valorProdutos - desconto + frete);
  }

  function _resumoItem(sessao, item, porItem) {
    var calculado = porItem[String(item.pedido_item_id)] || {};
    return _filtrar(sessao, {
      pedido_item_id: item.pedido_item_id,
      pedido_id: item.pedido_id,
      produto_id: item.produto_id,
      quantidade: Number(item.quantidade) || 0,
      unidade_venda: item.unidade_venda,
      preco_unitario: Number(item.preco_unitario) || 0,
      desconto_item: Number(item.desconto_item) || 0,
      valor_bruto_item: calculado.valor_bruto_item,
      valor_total_item: calculado.valor_total_item,
      observacoes: item.observacoes
    });
  }

  function _resumoPedido(sessao, pedido, itens, totais) {
    var cliente = OBRAFLOW.Db.obterPorId('Clientes', pedido.cliente_id);
    var resumo = {
      pedido_id: pedido.pedido_id,
      numero_pedido: pedido.numero_pedido,
      cliente_id: pedido.cliente_id,
      cliente_nome: cliente ? (cliente.nome_ficticio || '') : '',
      cliente_status: cliente ? String(cliente.status || '') : '',
      usuario_id: pedido.usuario_id,
      data_pedido: _dataIso(pedido.data_pedido),
      data_prevista: _dataIso(pedido.data_prevista),
      status_pedido: pedido.status_pedido,
      canal_origem: pedido.canal_origem,
      valor_estimado: OBRAFLOW.Util.round2(Number(pedido.valor_estimado) || 0),
      valor_final: OBRAFLOW.Util.round2(Number(pedido.valor_final) || 0),
      venda_id: pedido.venda_id || null,
      itens: itens.length,
      editavel: STATUS_EDITAVEIS.indexOf(String(pedido.status_pedido)) !== -1,
      transicoes: (TRANSICOES[String(pedido.status_pedido)] || []).slice(),
      observacoes: pedido.observacoes
    };
    if (pedido.venda_id) {
      var venda = OBRAFLOW.Db.obterPorId('Vendas', pedido.venda_id);
      if (venda) {
        resumo.numero_venda = venda.numero_venda;
        resumo.status_venda = venda.status_venda;
        resumo.valor_total_venda = _totalVenda(venda);
      }
    }
    if (totais) {
      resumo.totais_itens = {
        valor_produtos: totais.valor_produtos,
        desconto_itens: totais.desconto_itens,
        valor_total: totais.valor_total
      };
    }
    return _filtrar(sessao, resumo);
  }

  // ---------- catálogo, resumo, listagem, detalhe ----------

  function catalogo(sessao) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    var clientes = OBRAFLOW.Db.lerTabela('Clientes')
      .map(function (c) {
        return {
          cliente_id: c.cliente_id,
          nome_ficticio: c.nome_ficticio,
          nome_fantasia_ficticio: c.nome_fantasia_ficticio,
          status: c.status,
          condicao_pagamento_preferencial: c.condicao_pagamento_preferencial
        };
      })
      .sort(function (a, b) { return String(a.cliente_id) < String(b.cliente_id) ? -1 : 1; });
    var produtos = OBRAFLOW.Db.lerTabela('Produtos')
      .filter(function (p) { return String(p.status) === 'Ativo'; })
      .map(function (p) {
        return _filtrar(sessao, {
          produto_id: p.produto_id,
          sku: p.sku,
          produto: p.produto,
          categoria_id: p.categoria_id,
          unidade_venda: p.unidade_venda,
          unidade_estoque: p.unidade_estoque,
          fator_conversao_venda_estoque: Number(p.fator_conversao_venda_estoque) || 0,
          preco_venda: Number(p['preco_venda_simulado_R$']) || 0
        });
      })
      .sort(function (a, b) { return String(a.produto_id) < String(b.produto_id) ? -1 : 1; });
    var condicoes = OBRAFLOW.Db.lerTabela('Condicoes_Pagamento')
      .filter(function (c) { return String(c.status_condicao || 'Ativa') === 'Ativa'; })
      .map(function (c) { return c.descricao; });
    ['À vista', 'PIX à vista', '14 dias', '21 dias', '28 dias', '30/60 dias', '30/60/90 dias', 'Cartão 2x', 'Cartão 3x', 'Cartão 6x'].forEach(function (c) {
      if (condicoes.indexOf(c) === -1) condicoes.push(c);
    });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar'),
        aprovar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar'),
        converter: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar') &&
          OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_VENDAS, 'criar'),
        valores_visiveis: sessao.perfil_acesso === 'Proprietário'
      },
      clientes: clientes,
      produtos: produtos,
      condicoes_pagamento: condicoes,
      formas_pagamento_venda: ['Boleto / Faturado', 'Cartão', 'Dinheiro', 'PIX', 'Transferência / Prazo', 'À vista'],
      canais_origem: CANAIS.slice(),
      status_pedido: STATUS.slice(),
      transicoes: OBRAFLOW.Util.clonarProfundo(TRANSICOES),
      aviso: 'Pedido é orçamento/negociação: não gera contas nem movimenta estoque. A conversão cria a venda pela F10; a entrega física é registrada em Entregas (F11) com saída pela F08.'
    };
  }

  function resumo(sessao, opcoes) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var pedidos = OBRAFLOW.Db.lerTabela('Pedidos');
    var porStatus = {};
    var porCanal = {};
    var valorEstimadoAberto = 0;
    var valorConvertido = 0;
    var vencidos = [];
    pedidos.forEach(function (pedido) {
      var status = String(pedido.status_pedido);
      porStatus[status] = (porStatus[status] || 0) + 1;
      porCanal[String(pedido.canal_origem)] = (porCanal[String(pedido.canal_origem)] || 0) + 1;
      if (STATUS_EDITAVEIS.indexOf(status) !== -1 || status === 'Confirmado') {
        valorEstimadoAberto += Number(pedido.valor_estimado) || 0;
        var prevista = OBRAFLOW.Util.normalizarData(pedido.data_prevista, 'data_prevista');
        if (prevista.getTime() < referencia.getTime()) {
          vencidos.push({
            pedido_id: pedido.pedido_id, numero_pedido: pedido.numero_pedido,
            cliente_id: pedido.cliente_id, status_pedido: status,
            data_prevista: _dataIso(pedido.data_prevista),
            valor_estimado: OBRAFLOW.Util.round2(Number(pedido.valor_estimado) || 0)
          });
        }
      }
      if (status === 'Convertido em venda') {
        valorConvertido += Number(pedido.valor_final) || 0;
      }
    });
    vencidos.sort(function (a, b) {
      if (a.data_prevista !== b.data_prevista) return a.data_prevista < b.data_prevista ? -1 : 1;
      return String(a.pedido_id) < String(b.pedido_id) ? -1 : 1;
    });
    return {
      total_pedidos: pedidos.length,
      por_status: porStatus,
      por_canal: porCanal,
      convertidos: porStatus['Convertido em venda'] || 0,
      valor_estimado_aberto: OBRAFLOW.Util.round2(valorEstimadoAberto),
      valor_convertido: OBRAFLOW.Util.round2(valorConvertido),
      vencidos: vencidos.slice(0, 10),
      vencidos_total: vencidos.length,
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
  }

  function listarPedidos(sessao, opcoes) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var ordenarPor = String(opcoes.ordenar_por || 'data_pedido');
    if (['data_pedido', 'data_prevista', 'numero_pedido', 'pedido_id', 'valor_estimado'].indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor });
    }
    var ordem = String(opcoes.ordem || 'desc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('A ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: opcoes.ordem });
    }
    var statusFiltro = opcoes.status_pedido ? String(opcoes.status_pedido) : '';
    if (statusFiltro && STATUS.indexOf(statusFiltro) === -1) {
      throw _erroValidacao('Status de pedido inválido: ' + statusFiltro, { campo: 'status_pedido', dominio: STATUS.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var itensPorPedido = {};
    OBRAFLOW.Db.lerTabela('Pedido_Itens').forEach(function (i) {
      var id = String(i.pedido_id);
      itensPorPedido[id] = itensPorPedido[id] || [];
      itensPorPedido[id].push(i);
    });
    var resumos = OBRAFLOW.Db.lerTabela('Pedidos').map(function (pedido) {
      return _resumoPedido(sessao, pedido, itensPorPedido[String(pedido.pedido_id)] || [], null);
    }).filter(function (r) {
      if (statusFiltro && r.status_pedido !== statusFiltro) return false;
      if (opcoes.cliente_id && String(r.cliente_id) !== String(opcoes.cliente_id)) return false;
      if (opcoes.canal_origem && String(r.canal_origem) !== String(opcoes.canal_origem)) return false;
      if (busca) {
        var texto = _normalizar([r.pedido_id, r.numero_pedido, r.cliente_id, r.cliente_nome, r.status_pedido, r.venda_id || ''].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      var comparacao;
      if (ordenarPor === 'valor_estimado') comparacao = a.valor_estimado - b.valor_estimado;
      else {
        var va = _normalizar(a[ordenarPor]);
        var vb = _normalizar(b[ordenarPor]);
        comparacao = va < vb ? -1 : (va > vb ? 1 : 0);
      }
      if (comparacao === 0) comparacao = String(a.pedido_id) < String(b.pedido_id) ? -1 : 1;
      return ordem === 'desc' ? -comparacao : comparacao;
    });
    var total = resumos.length;
    var paginas = Math.max(1, Math.ceil(total / tamanho));
    var paginaAjustada = pagina > paginas;
    if (paginaAjustada) pagina = paginas;
    var inicio = (pagina - 1) * tamanho;
    return {
      total: total, pagina: pagina, tamanho: tamanho, paginas: paginas,
      pagina_ajustada: paginaAjustada, ordenar_por: ordenarPor, ordem: ordem,
      busca: opcoes.busca || '', itens: resumos.slice(inicio, inicio + tamanho)
    };
  }

  function detalhePedido(sessao, pedidoId) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    var pedido = _pedido(pedidoId);
    var itens = _itensDoPedido(pedido.pedido_id);
    var totais = itens.length ? _totaisItens(itens) : { valor_produtos: 0, desconto_itens: 0, valor_total: 0, porItem: {} };
    return {
      pedido: _resumoPedido(sessao, pedido, itens, totais),
      itens: itens.map(function (item) { return _resumoItem(sessao, item, totais.porItem); }),
      historico: !_ehErp(pedido)
    };
  }

  // ---------- escritas ----------

  function _validarItensPedido(itensDados) {
    if (!Array.isArray(itensDados) || !itensDados.length) {
      throw _erroValidacao('O pedido deve possuir ao menos um item.', { campo: 'itens' });
    }
    var vistos = {};
    return itensDados.map(function (itemDados, indice) {
      itemDados = itemDados || {};
      var produtoId = _texto(itemDados, 'produto_id', true, 30);
      if (vistos[produtoId]) {
        throw _erroValidacao('Produto repetido nos itens do pedido: ' + produtoId + '. Some as quantidades em um único item.', { campo: 'itens', indice: indice, produto_id: produtoId });
      }
      vistos[produtoId] = true;
      var produto = OBRAFLOW.Db.obterPorId('Produtos', produtoId);
      if (!produto) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + produtoId, { campo: 'produto_id', valor: produtoId });
      }
      if (String(produto.status) !== 'Ativo') {
        throw _erroValidacao('Produto inativo não pode ser orçado: ' + produtoId, { campo: 'produto_id', valor: produtoId, status: produto.status });
      }
      var quantidade = _inteiro(itemDados, 'quantidade', true);
      if (!(quantidade > 0)) {
        throw _erroValidacao('A quantidade do item deve ser maior que zero.', { campo: 'quantidade', indice: indice, valor: quantidade });
      }
      var precoPadrao = Number(produto['preco_venda_simulado_R$']) || 0;
      var preco = _decimal(itemDados, 'preco_unitario', false, OBRAFLOW.Util.round2(precoPadrao));
      if (preco < 0) {
        throw _erroValidacao('O preço unitário não pode ser negativo.', { campo: 'preco_unitario', indice: indice, valor: preco });
      }
      var descontoItem = _decimal(itemDados, 'desconto_item', false, 0);
      var calculado = OBRAFLOW.Calculos.calcularTotalItemVenda({
        quantidade: quantidade,
        preco_unitario: preco,
        desconto_item: descontoItem,
        fator_conversao_venda_estoque: Number(produto.fator_conversao_venda_estoque) || 1
      });
      return {
        pedido_item_id: itemDados.pedido_item_id ? String(itemDados.pedido_item_id).trim() : '',
        produto: produto,
        quantidade: quantidade,
        preco_unitario: preco,
        desconto_item: descontoItem,
        valor_total_item: calculado.valor_total_item,
        observacoes: _texto(itemDados, 'observacoes', false, 500)
      };
    });
  }

  function _cabecalhoPedido(sessao, dados, cliente) {
    var dataPedido = _data(dados, 'data_pedido', false, new Date());
    var dataPrevista = _data(dados, 'data_prevista', false, dataPedido);
    if (dataPrevista.getTime() < dataPedido.getTime()) {
      throw _erroValidacao('A data prevista não pode ser anterior à data do pedido.', { campo: 'data_prevista' });
    }
    var canal = _texto(dados, 'canal_origem', false, 40) || 'Balcão';
    if (CANAIS.indexOf(canal) === -1) {
      throw _erroValidacao('Canal de origem inválido: ' + canal, { campo: 'canal_origem', dominio: CANAIS.slice() });
    }
    var statusInicial = _texto(dados, 'status_pedido', false, 40) || 'Em aberto';
    if (STATUS_EDITAVEIS.indexOf(statusInicial) === -1) {
      throw _erroValidacao('Status inicial de pedido inválido: ' + statusInicial + '. O pedido nasce editável; Confirmado só por transição aprovada.', { campo: 'status_pedido', dominio: STATUS_EDITAVEIS.slice() });
    }
    return {
      cliente_id: cliente.cliente_id,
      data_pedido: dataPedido,
      data_prevista: dataPrevista,
      canal_origem: canal,
      status_pedido: statusInicial,
      observacoes: _texto(dados, 'observacoes', false, 500) || 'Pedido registrado no ObraFlow (F11).'
    };
  }

  function _clienteDoPedido(clienteId) {
    var cliente = OBRAFLOW.Db.obterPorId('Clientes', clienteId);
    if (!cliente) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Cliente não encontrado: ' + clienteId, { campo: 'cliente_id', valor: clienteId });
    }
    return cliente;
  }

  /**
   * Cria o pedido (orçamento) com itens. Não gera contas nem
   * movimenta estoque. Exige "criar" em Pedidos. dados:
   * { cliente_id, data_pedido?, data_prevista?, canal_origem?,
   *   observacoes?, itens: [{ produto_id, quantidade,
   *   preco_unitario?, desconto_item?, observacoes? }],
   *   chave_idempotencia }.
   */
  function criarPedido(sessao, dados) {
    registrarExtensaoF11();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var cliente = _clienteDoPedido(_texto(dados, 'cliente_id', true, 30));
    var itensValidados = _validarItensPedido(dados.itens);
    var cabecalho = _cabecalhoPedido(sessao, dados, cliente);
    var totais = _totaisItens(itensValidados.map(function (item) {
      return {
        pedido_item_id: '', produto_id: item.produto.produto_id,
        quantidade: item.quantidade, preco_unitario: item.preco_unitario, desconto_item: item.desconto_item
      };
    }));
    var transacao = OBRAFLOW.Transacao.executar('PEDIDO_CRIAR', chave, function (ctx) {
      var agora = new Date();
      var pedido = OBRAFLOW.Db.inserir('Pedidos', {
        pedido_id: _proximoPedidoId(),
        numero_pedido: _numeroPedido(cabecalho.data_pedido),
        cliente_id: cabecalho.cliente_id,
        usuario_id: sessao.usuario_id,
        data_pedido: cabecalho.data_pedido,
        data_prevista: cabecalho.data_prevista,
        status_pedido: cabecalho.status_pedido,
        canal_origem: cabecalho.canal_origem,
        valor_estimado: totais.valor_total,
        valor_final: 0,
        venda_id: '',
        observacoes: cabecalho.observacoes,
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var itensInseridos = itensValidados.map(function (item) {
        return OBRAFLOW.Db.inserir('Pedido_Itens', {
          pedido_item_id: _proximoItemId(),
          pedido_id: pedido.pedido_id,
          produto_id: item.produto.produto_id,
          quantidade: item.quantidade,
          unidade_venda: item.produto.unidade_venda,
          preco_unitario: item.preco_unitario,
          desconto_item: item.desconto_item,
          valor_total_item: item.valor_total_item,
          observacoes: item.observacoes || 'Item de pedido registrado na F11.'
        });
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PEDIDO_CRIADO',
        entidade: 'Pedidos', registro_id: pedido.pedido_id,
        valor_depois: {
          numero_pedido: pedido.numero_pedido, cliente_id: cabecalho.cliente_id,
          canal_origem: cabecalho.canal_origem, valor_estimado: totais.valor_total,
          itens: itensInseridos.map(function (i) { return i.pedido_item_id; })
        },
        motivo: 'Pedido criado na F11 (orçamento; sem contas e sem movimento de estoque).',
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDoPedido(pedido.pedido_id);
      var totaisApos = _totaisItens(itens);
      return {
        pedido: _resumoPedido(sessao, pedido, itens, totaisApos),
        itens: itens.map(function (item) { return _resumoItem(sessao, item, totaisApos.porItem); }),
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Pedidos', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Edita o pedido editável (Em aberto/Em negociação/Aguardando
   * confirmação): cabeçalho e conjunto de itens (atualiza por
   * pedido_item_id, insere novos, remove omitidos com rastro na
   * auditoria). valor_estimado é recalculado (CB-04). Exige
   * "editar" em Pedidos.
   */
  function editarPedido(sessao, pedidoId, dados) {
    registrarExtensaoF11();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var pedido = _pedido(pedidoId);
    if (STATUS_EDITAVEIS.indexOf(String(pedido.status_pedido)) === -1) {
      throw _erroValidacao('Só pedido editável (Em aberto, Em negociação ou Aguardando confirmação) pode ser editado. Confirmado tem valor_final fixo; convertido, recusado ou cancelado não editam.',
        { campo: 'pedido_id', valor: pedido.pedido_id, status_pedido: pedido.status_pedido });
    }
    var cliente = _clienteDoPedido(dados.cliente_id !== undefined ? _texto(dados, 'cliente_id', true, 30) : String(pedido.cliente_id));
    var itensAtuais = _itensDoPedido(pedido.pedido_id);
    var itensDados = dados.itens !== undefined ? dados.itens : itensAtuais.map(function (i) {
      return {
        pedido_item_id: i.pedido_item_id, produto_id: i.produto_id,
        quantidade: Number(i.quantidade) || 0,
        preco_unitario: Number(i.preco_unitario) || 0,
        desconto_item: Number(i.desconto_item) || 0,
        observacoes: i.observacoes
      };
    });
    var itensValidados = _validarItensPedido(itensDados);
    var dadosCabecalho = {
      data_pedido: dados.data_pedido !== undefined ? dados.data_pedido : pedido.data_pedido,
      data_prevista: dados.data_prevista !== undefined ? dados.data_prevista : pedido.data_prevista,
      canal_origem: dados.canal_origem !== undefined ? dados.canal_origem : pedido.canal_origem,
      observacoes: dados.observacoes !== undefined ? dados.observacoes : pedido.observacoes
    };
    var cabecalho = _cabecalhoPedido(sessao, dadosCabecalho, cliente);
    var totais = _totaisItens(itensValidados.map(function (item) {
      return {
        pedido_item_id: item.pedido_item_id, produto_id: item.produto.produto_id,
        quantidade: item.quantidade, preco_unitario: item.preco_unitario, desconto_item: item.desconto_item
      };
    }));
    var transacao = OBRAFLOW.Transacao.executar('PEDIDO_EDITAR', chave, function (ctx) {
      var agora = new Date();
      var pedidoAgora = _pedido(pedido.pedido_id);
      if (STATUS_EDITAVEIS.indexOf(String(pedidoAgora.status_pedido)) === -1) {
        throw _erroValidacao('O pedido deixou de ser editável: edição bloqueada.', { campo: 'pedido_id', valor: pedido.pedido_id, status_pedido: pedidoAgora.status_pedido });
      }
      var itensAgora = _itensDoPedido(pedido.pedido_id);
      var porId = {};
      itensAgora.forEach(function (i) { porId[String(i.pedido_item_id)] = i; });
      var mantidos = {};
      itensValidados.forEach(function (item) {
        var valores = {
          produto_id: item.produto.produto_id,
          quantidade: item.quantidade,
          unidade_venda: item.produto.unidade_venda,
          preco_unitario: item.preco_unitario,
          desconto_item: item.desconto_item,
          valor_total_item: item.valor_total_item,
          observacoes: item.observacoes || 'Item de pedido registrado na F11.'
        };
        if (item.pedido_item_id && porId[String(item.pedido_item_id)]) {
          OBRAFLOW.Db.atualizar('Pedido_Itens', item.pedido_item_id, valores);
          mantidos[String(item.pedido_item_id)] = true;
        } else {
          valores.pedido_item_id = _proximoItemId();
          valores.pedido_id = pedido.pedido_id;
          OBRAFLOW.Db.inserir('Pedido_Itens', valores);
          mantidos[String(valores.pedido_item_id)] = true;
        }
      });
      var removidos = [];
      itensAgora.forEach(function (i) {
        if (!mantidos[String(i.pedido_item_id)]) {
          OBRAFLOW.Db.removerRegistro('Pedido_Itens', i.pedido_item_id);
          removidos.push(String(i.pedido_item_id));
        }
      });
      var pedidoEditado = OBRAFLOW.Db.atualizar('Pedidos', pedido.pedido_id, {
        cliente_id: cabecalho.cliente_id,
        data_pedido: cabecalho.data_pedido,
        data_prevista: cabecalho.data_prevista,
        canal_origem: cabecalho.canal_origem,
        valor_estimado: totais.valor_total,
        observacoes: cabecalho.observacoes,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PEDIDO_EDITADO',
        entidade: 'Pedidos', registro_id: pedido.pedido_id,
        valor_antes: {
          cliente_id: pedidoAgora.cliente_id, valor_estimado: OBRAFLOW.Util.round2(Number(pedidoAgora.valor_estimado) || 0),
          itens: itensAgora.map(function (i) { return String(i.pedido_item_id); })
        },
        valor_depois: {
          cliente_id: cabecalho.cliente_id, valor_estimado: totais.valor_total,
          itens_mantidos: Object.keys(mantidos), itens_removidos: removidos
        },
        motivo: 'Pedido editável editado na F11 (valor_estimado recalculado CB-04).',
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDoPedido(pedido.pedido_id);
      var totaisApos = _totaisItens(itens);
      return {
        pedido: _resumoPedido(sessao, pedidoEditado, itens, totaisApos),
        itens: itens.map(function (item) { return _resumoItem(sessao, item, totaisApos.porItem); }),
        itens_removidos: removidos,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Pedidos', registro_id: pedido.pedido_id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Transiciona o status do pedido conforme o fluxo. Confirmar,
   * recusar e cancelar exigem "aprovar"; cancelar/recusar exigem
   * motivo. Confirmar fixa valor_final = Σ itens (CB-04). A
   * conversão tem operação própria (converterEmVenda).
   */
  function transicionarPedido(sessao, pedidoId, dados) {
    registrarExtensaoF11();
    dados = dados || {};
    var novoStatus = _texto(dados, 'novo_status', true, 40);
    if (STATUS.indexOf(novoStatus) === -1) {
      throw _erroValidacao('Status de pedido inválido: ' + novoStatus, { campo: 'novo_status', dominio: STATUS.slice() });
    }
    if (novoStatus === 'Convertido em venda') {
      throw _erroValidacao('A conversão em venda tem operação própria (converterEmVenda): ela cria a venda pela F10 antes de vincular.', { campo: 'novo_status', valor: novoStatus });
    }
    var exigeAprovacao = ['Confirmado', 'Recusado', 'Cancelado'].indexOf(novoStatus) !== -1;
    _exigir(sessao, exigeAprovacao ? 'aprovar' : 'editar');
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var pedido = _pedido(pedidoId);
    var motivo = _texto(dados, 'motivo', false, 500);
    if (['Recusado', 'Cancelado'].indexOf(novoStatus) !== -1 && !motivo) {
      throw _erroValidacao('Recusar ou cancelar o pedido exige motivo registrado (PEN-T08-09).', { campo: 'motivo' });
    }
    var transacao = OBRAFLOW.Transacao.executar('PEDIDO_TRANSICIONAR', chave, function (ctx) {
      var agora = new Date();
      var pedidoAgora = _pedido(pedido.pedido_id);
      var statusAntes = String(pedidoAgora.status_pedido);
      var permitidas = TRANSICOES[statusAntes] || [];
      if (permitidas.indexOf(novoStatus) === -1) {
        throw _erroValidacao('Transição não permitida: ' + statusAntes + ' → ' + novoStatus + '.',
          { campo: 'novo_status', valor: novoStatus, status_pedido: statusAntes, transicoes: permitidas.slice() });
      }
      var itens = _itensDoPedido(pedido.pedido_id);
      var atualizacoes = {
        status_pedido: novoStatus,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      };
      var totais = null;
      if (novoStatus === 'Confirmado') {
        if (!itens.length) {
          throw _erroValidacao('Pedido sem itens não pode ser confirmado.', { campo: 'pedido_id', valor: pedido.pedido_id });
        }
        totais = _totaisItens(itens);
        atualizacoes.valor_final = totais.valor_total;
        atualizacoes.valor_estimado = totais.valor_total;
      }
      if (motivo) {
        atualizacoes.observacoes = (pedidoAgora.observacoes ? pedidoAgora.observacoes + ' ' : '') +
          novoStatus + ' em ' + OBRAFLOW.Util.formatarDataBr(agora) + ' por ' + sessao.usuario_id + ': ' + motivo;
      }
      var pedidoAtualizado = OBRAFLOW.Db.atualizar('Pedidos', pedido.pedido_id, atualizacoes);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO,
        operacao: novoStatus === 'Confirmado' ? 'PEDIDO_CONFIRMADO' : (novoStatus === 'Cancelado' ? 'PEDIDO_CANCELADO' : (novoStatus === 'Recusado' ? 'PEDIDO_RECUSADO' : 'PEDIDO_TRANSICIONADO')),
        entidade: 'Pedidos', registro_id: pedido.pedido_id,
        valor_antes: { status_pedido: statusAntes, valor_final: OBRAFLOW.Util.round2(Number(pedidoAgora.valor_final) || 0) },
        valor_depois: {
          status_pedido: novoStatus,
          valor_final: OBRAFLOW.Util.round2(Number(pedidoAtualizado.valor_final) || 0),
          aprovado_por: exigeAprovacao ? sessao.usuario_id : null
        },
        motivo: 'Transição de pedido na F11: ' + statusAntes + ' → ' + novoStatus + (motivo ? ': ' + motivo : '.'),
        operacao_id: ctx.operacao_id
      });
      var totaisApos = itens.length ? _totaisItens(itens) : { valor_produtos: 0, desconto_itens: 0, valor_total: 0, porItem: {} };
      return {
        pedido: _resumoPedido(sessao, pedidoAtualizado, itens, totaisApos),
        status_antes: statusAntes,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Pedidos', registro_id: pedido.pedido_id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  /**
   * Converte o pedido Confirmado em venda pela F10: cria a venda
   * (contas CB-14, crédito CB-23, alçada CB-24 — tudo da F10) e
   * vincula venda_id + status Convertido em venda com
   * valor_final = total da venda. Duas etapas idempotentes: repetir
   * com a mesma chave devolve a mesma venda sem duplicar; pedido já
   * convertido devolve o vínculo existente. Exige "aprovar" em
   * Pedidos; a F10 exige "criar" em Vendas. dados:
   * { forma_pagamento, condicao_pagamento?, entrada?, frete?,
   *   desconto_adicional?, tipo_venda?, data_venda?, aprovador_id?,
   *   alcada_credito_aprovador_id?, forma_recebimento_entrada?,
   *   conta_destino_entrada?, comprovante_entrada?, observacoes?,
   *   chave_idempotencia }.
   */
  function converterEmVenda(sessao, pedidoId, dados) {
    registrarExtensaoF11();
    _exigir(sessao, 'aprovar');
    dados = dados || {};
    var chave = _chave(dados);
    var pedido = _pedido(pedidoId);
    if (String(pedido.status_pedido) === 'Convertido em venda' && pedido.venda_id) {
      var itensExistentes = _itensDoPedido(pedido.pedido_id);
      var totaisExistentes = itensExistentes.length ? _totaisItens(itensExistentes) : { valor_produtos: 0, desconto_itens: 0, valor_total: 0, porItem: {} };
      return {
        pedido: _resumoPedido(sessao, pedido, itensExistentes, totaisExistentes),
        venda_id: pedido.venda_id,
        repetida: true,
        operacao_id: null
      };
    }
    if (String(pedido.status_pedido) !== 'Confirmado') {
      throw _erroValidacao('Só pedido Confirmado converte em venda (status atual: ' + pedido.status_pedido + '). Confirme o pedido antes de converter.',
        { campo: 'pedido_id', valor: pedido.pedido_id, status_pedido: pedido.status_pedido });
    }
    var itens = _itensDoPedido(pedido.pedido_id);
    if (!itens.length) {
      throw _erroValidacao('Pedido confirmado sem itens não converte.', { campo: 'pedido_id', valor: pedido.pedido_id });
    }
    var totais = _totaisItens(itens);
    var descontoAdicional = _decimal(dados, 'desconto_adicional', false, 0);
    if (descontoAdicional < 0) {
      throw _erroValidacao('O desconto adicional não pode ser negativo.', { campo: 'desconto_adicional', valor: descontoAdicional });
    }
    var dadosVenda = {
      cliente_id: pedido.cliente_id,
      data_venda: dados.data_venda,
      canal_venda: CANAL_PARA_VENDA[String(pedido.canal_origem)] || 'Balcão Loja',
      tipo_venda: _texto(dados, 'tipo_venda', false, 40) || (String(pedido.canal_origem) === 'Obra / Campo' ? 'Venda entrega' : 'Venda balcão'),
      condicao_pagamento: dados.condicao_pagamento,
      forma_pagamento: _texto(dados, 'forma_pagamento', true, 60),
      entrada: dados.entrada,
      forma_recebimento_entrada: dados.forma_recebimento_entrada,
      conta_destino_entrada: dados.conta_destino_entrada,
      comprovante_entrada: dados.comprovante_entrada,
      desconto_total: OBRAFLOW.Util.round2(totais.desconto_itens + descontoAdicional),
      frete: dados.frete,
      aprovador_id: dados.aprovador_id,
      alcada_credito_aprovador_id: dados.alcada_credito_aprovador_id,
      observacoes: 'Venda gerada pela conversão do pedido ' + pedido.numero_pedido + ' (' + pedido.pedido_id + ') na F11.' +
        (_texto(dados, 'observacoes', false, 300) ? ' ' + _texto(dados, 'observacoes', false, 300) : ''),
      itens: itens.map(function (item) {
        return {
          produto_id: item.produto_id,
          quantidade: Number(item.quantidade) || 0,
          preco_unitario: Number(item.preco_unitario) || 0
        };
      }),
      chave_idempotencia: chave + ':VENDA'
    };
    var vendaResultado = OBRAFLOW.Vendas.criarVenda(sessao, dadosVenda);
    var vendaId = vendaResultado.venda.venda_id;
    var valorTotalVenda = vendaResultado.venda.valor_total;
    var repetida = _repetidaSeConcluida(chave);
    var resultado;
    if (repetida) {
      resultado = repetida;
    } else {
      var transacao = OBRAFLOW.Transacao.executar('PEDIDO_CONVERTER', chave, function (ctx) {
        var agora = new Date();
        var pedidoAgora = _pedido(pedido.pedido_id);
        if (String(pedidoAgora.status_pedido) === 'Convertido em venda' && String(pedidoAgora.venda_id) === String(vendaId)) {
          var itensAgora = _itensDoPedido(pedido.pedido_id);
          return {
            pedido: _resumoPedido(sessao, pedidoAgora, itensAgora, _totaisItens(itensAgora)),
            venda_id: vendaId,
            venda: vendaResultado.venda,
            auditoria_registrada: true
          };
        }
        if (String(pedidoAgora.status_pedido) !== 'Confirmado') {
          throw _erroValidacao('O pedido deixou de estar Confirmado: conversão bloqueada. A venda ' + vendaId + ' já foi criada pela F10 e permanece registrada para conferência.',
            { campo: 'pedido_id', valor: pedido.pedido_id, status_pedido: pedidoAgora.status_pedido, venda_id: vendaId });
        }
        var pedidoConvertido = OBRAFLOW.Db.atualizar('Pedidos', pedido.pedido_id, {
          status_pedido: 'Convertido em venda',
          venda_id: vendaId,
          valor_final: valorTotalVenda,
          observacoes: (pedidoAgora.observacoes ? pedidoAgora.observacoes + ' ' : '') +
            'Convertido na venda ' + vendaResultado.venda.numero_venda + ' (' + vendaId + ') em ' +
            OBRAFLOW.Util.formatarDataBr(agora) + ' por ' + sessao.usuario_id + ' (F11).',
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        var auditoriaOk = _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PEDIDO_CONVERTIDO',
          entidade: 'Pedidos', registro_id: pedido.pedido_id,
          valor_antes: { status_pedido: 'Confirmado', valor_final: OBRAFLOW.Util.round2(Number(pedidoAgora.valor_final) || 0) },
          valor_depois: { status_pedido: 'Convertido em venda', venda_id: vendaId, valor_final: valorTotalVenda },
          motivo: 'Pedido convertido em venda pela F10 (F11); contas e crédito nascem na venda, estoque só na expedição/entrega.',
          operacao_id: ctx.operacao_id
        });
        var itensApos = _itensDoPedido(pedido.pedido_id);
        return {
          pedido: _resumoPedido(sessao, pedidoConvertido, itensApos, _totaisItens(itensApos)),
          venda_id: vendaId,
          venda: vendaResultado.venda,
          itens_venda: vendaResultado.itens,
          contas_geradas: vendaResultado.contas_geradas,
          auditoria_registrada: auditoriaOk
        };
      }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Pedidos', registro_id: pedido.pedido_id, auditar: false });
      resultado = transacao.resultado;
      resultado.repetida = transacao.repetida;
      resultado.operacao_id = transacao.operacao_id;
    }
    _invalidarDashboard();
    return resultado;
  }

  // ---------- validação histórica (critério ARQ-01 da F11) ----------

  /**
   * Valida pedidos e itens sobre a base migrada + ERP: FKs, fluxo
   * convertido⇔venda, cliente e valor_final dos convertidos contra
   * o total recalculado da venda, valor_final>0 só em
   * Confirmado/Convertido, datas coerentes e, nos pedidos do ERP,
   * itens CB-04 fechando com valor_estimado/valor_final.
   * Divergências são relatadas, nunca corrigidas silenciosamente.
   */
  function validarPedidos() {
    registrarExtensaoF11();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var pedidos = OBRAFLOW.Db.lerTabela('Pedidos');
    var itens = OBRAFLOW.Db.lerTabela('Pedido_Itens');
    var clientesPorId = {};
    OBRAFLOW.Db.lerTabela('Clientes').forEach(function (c) { clientesPorId[String(c.cliente_id)] = c; });
    var usuariosPorId = {};
    OBRAFLOW.Db.lerTabela('Usuarios').forEach(function (u) { usuariosPorId[String(u.usuario_id)] = u; });
    var vendasPorId = {};
    OBRAFLOW.Db.lerTabela('Vendas').forEach(function (v) { vendasPorId[String(v.venda_id)] = v; });
    var produtosPorId = {};
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) { produtosPorId[String(p.produto_id)] = p; });
    var itensPorPedido = {};
    itens.forEach(function (i) {
      var id = String(i.pedido_id);
      itensPorPedido[id] = itensPorPedido[id] || [];
      itensPorPedido[id].push(i);
    });
    var porStatus = {};
    var porCanal = {};
    var convertidos = 0;
    var somaEstimado = 0;
    var somaFinalConvertidos = 0;
    var pedidosErp = 0;
    var vendaVista = {};
    pedidos.forEach(function (pedido) {
      var status = String(pedido.status_pedido);
      porStatus[status] = (porStatus[status] || 0) + 1;
      porCanal[String(pedido.canal_origem)] = (porCanal[String(pedido.canal_origem)] || 0) + 1;
      somaEstimado += Number(pedido.valor_estimado) || 0;
      if (_ehErp(pedido)) pedidosErp++;
      if (!clientesPorId[String(pedido.cliente_id)]) {
        divergir('CLIENTE_INEXISTENTE', pedido.pedido_id, 'cliente cadastrado', String(pedido.cliente_id));
      }
      if (!usuariosPorId[String(pedido.usuario_id)]) {
        divergir('USUARIO_INEXISTENTE', pedido.pedido_id, 'usuário cadastrado', String(pedido.usuario_id));
      }
      var dataPedido = OBRAFLOW.Util.normalizarData(pedido.data_pedido, 'data_pedido');
      var dataPrevista = OBRAFLOW.Util.normalizarData(pedido.data_prevista, 'data_prevista');
      if (dataPrevista.getTime() < dataPedido.getTime()) {
        divergir('DATA_PREVISTA', pedido.pedido_id, '>= data_pedido', _dataIso(pedido.data_prevista));
      }
      var convertido = status === 'Convertido em venda';
      var valorFinal = OBRAFLOW.Util.round2(Number(pedido.valor_final) || 0);
      if (convertido) {
        convertidos++;
        somaFinalConvertidos += valorFinal;
        if (!pedido.venda_id) {
          divergir('CONVERTIDO_SEM_VENDA', pedido.pedido_id, 'venda_id preenchido', '');
        } else {
          var venda = vendasPorId[String(pedido.venda_id)];
          if (!venda) {
            divergir('VENDA_INEXISTENTE', pedido.pedido_id, 'venda cadastrada', String(pedido.venda_id));
          } else {
            if (String(venda.cliente_id) !== String(pedido.cliente_id)) {
              divergir('CLIENTE_DIVERGE_VENDA', pedido.pedido_id, String(pedido.cliente_id), String(venda.cliente_id));
            }
            var totalVenda = _totalVenda(venda);
            if (valorFinal !== totalVenda) {
              divergir('VALOR_FINAL_VENDA', pedido.pedido_id, totalVenda, valorFinal);
            }
          }
          if (vendaVista[String(pedido.venda_id)]) {
            divergir('VENDA_REPETIDA', pedido.pedido_id, 'uma venda por pedido', String(pedido.venda_id) + ' também em ' + vendaVista[String(pedido.venda_id)]);
          }
          vendaVista[String(pedido.venda_id)] = pedido.pedido_id;
        }
      } else if (pedido.venda_id) {
        divergir('VENDA_SEM_CONVERSAO', pedido.pedido_id, 'status Convertido em venda', status);
      }
      var comValorFinal = status === 'Confirmado' || convertido;
      if (comValorFinal && !(valorFinal > 0)) {
        divergir('VALOR_FINAL_AUSENTE', pedido.pedido_id, '> 0', valorFinal);
      }
      if (!comValorFinal && valorFinal !== 0) {
        divergir('VALOR_FINAL_PRECOCE', pedido.pedido_id, 0, valorFinal);
      }
      var itensPedido = itensPorPedido[String(pedido.pedido_id)] || [];
      if (_ehErp(pedido)) {
        if (!itensPedido.length) {
          divergir('ERP_SEM_ITENS', pedido.pedido_id, '>= 1 item', 0);
        } else {
          var produtosVistos = {};
          itensPedido.forEach(function (item) {
            if (!produtosPorId[String(item.produto_id)]) {
              divergir('PRODUTO_INEXISTENTE', item.pedido_item_id, 'produto cadastrado', String(item.produto_id));
            }
            if (produtosVistos[String(item.produto_id)]) {
              divergir('PRODUTO_REPETIDO', item.pedido_item_id, 'produto único por pedido', String(item.produto_id));
            }
            produtosVistos[String(item.produto_id)] = true;
            if (!((Number(item.quantidade) || 0) > 0)) {
              divergir('QUANTIDADE_ITEM', item.pedido_item_id, '> 0', Number(item.quantidade) || 0);
            }
          });
          var totais = _totaisItens(itensPedido);
          itensPedido.forEach(function (item) {
            var calculado = totais.porItem[String(item.pedido_item_id)];
            if (calculado && OBRAFLOW.Util.round2(Number(item.valor_total_item) || 0) !== calculado.valor_total_item) {
              divergir('VALOR_TOTAL_ITEM', item.pedido_item_id, calculado.valor_total_item, Number(item.valor_total_item) || 0);
            }
          });
          if (OBRAFLOW.Util.round2(Number(pedido.valor_estimado) || 0) !== totais.valor_total) {
            divergir('VALOR_ESTIMADO', pedido.pedido_id, totais.valor_total, Number(pedido.valor_estimado) || 0);
          }
          if (status === 'Confirmado' && valorFinal !== totais.valor_total) {
            divergir('VALOR_FINAL_ITENS', pedido.pedido_id, totais.valor_total, valorFinal);
          }
        }
      }
    });
    itens.forEach(function (item) {
      if (!OBRAFLOW.Db.obterPorId('Pedidos', item.pedido_id)) {
        divergir('ITEM_ORFAO', item.pedido_item_id, 'pedido cadastrado', String(item.pedido_id));
      }
    });
    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        pedidos: pedidos.length,
        pedidos_por_status: porStatus,
        pedidos_por_canal: porCanal,
        convertidos: convertidos,
        itens_pedido: itens.length,
        pedidos_erp: pedidosErp,
        soma_valor_estimado: OBRAFLOW.Util.round2(somaEstimado),
        soma_valor_final_convertidos: OBRAFLOW.Util.round2(somaFinalConvertidos)
      }
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    STATUS: STATUS.slice(),
    TRANSICOES: JSON.parse(JSON.stringify(TRANSICOES)),
    registrarExtensaoF11: registrarExtensaoF11,
    catalogo: catalogo,
    resumo: resumo,
    listarPedidos: listarPedidos,
    detalhePedido: detalhePedido,
    criarPedido: criarPedido,
    editarPedido: editarPedido,
    transicionarPedido: transicionarPedido,
    converterEmVenda: converterEmVenda,
    validarPedidos: validarPedidos
  };
})();
