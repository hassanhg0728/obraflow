/**
 * ObraFlow — Entregas.gs (F11)
 *
 * Responsabilidade: entregas físicas de vendas (ARQ-01 F11 —
 * Pedidos e entregas, MOD-08; PEN-T08-07: itens por entrega em
 * Entrega_Itens com entrega parcial por item; PEN-T08-14: retorno
 * de entrega compensatório CB-09).
 *
 * Entrega ≠ venda ≠ saída de estoque: a entrega organiza a
 * expedição física de uma venda já confirmada (F10). O estoque só
 * se move na saída da entrega, pelo serviço da F08
 * (Estoque.registrarSaidaVenda com origem ENTREGA_VENDA, teto
 * cumulativo líquido e CB-08). Confirmar a venda não entrega nada;
 * agendar não move estoque; sair para entrega move.
 *
 * Fluxo (status do catálogo TAR-08, sem valores novos):
 *   Aguardando agendamento → Agendada → Em separação →
 *   Saiu para entrega → Entregue | Não entregue.
 * - Agendar/criar exige "criar" em Entregas (o Vendedor agenda; o
 *   Operacional executa). Separar, sair, confirmar e registrar não
 *   entrega exigem "editar"; a saída exige também "criar" em
 *   Estoque (a F08 reconfere). Cancelar e registrar retorno exigem
 *   "aprovar" (matriz TAR-05).
 * - Entrega_Itens guarda a carga planejada (quantidade_entregue em
 *   unidade de venda); na saída, a carga real pode ajustar as
 *   quantidades (entrega parcial por item: o restante fica para
 *   outra entrega ou retirada). O teto de planejamento considera o
 *   expedido líquido (balcão + entregas) e as cargas já planejadas
 *   em entregas ativas ainda não saídas — sem duplicidade.
 * - Entregue exige comprovante (o histórico tem 389/389). Não
 *   entregue exige motivo e não move estoque: a mercadoria está
 *   fora; o retorno ao estoque é o evento documentado CB-09.
 * - Retorno (CB-09): movimento compensatório de entrada pela F08,
 *   vinculado à entrega e ao item, com motivo obrigatório e teto
 *   pelo expedido líquido da entrega. A saída original nunca é
 *   apagada. Sem saída registrada não há retorno — as 21 entregas
 *   históricas Não entregue/Cancelada são sinalizadas na validação
 *   como retorno não comprovado, sem movimento inventado.
 * - Cancelar antes da saída não tem efeito de estoque. Não
 *   entregue só cancela ou reagenda após o retorno total (CB-09):
 *   com mercadoria fora, uma nova saída duplicaria o movimento.
 *   Entregue não cancela: devolução é retorno registrado e a
 *   entrega permanece Entregue com o retorno visível.
 * - custo_entrega é o custo logístico registrado na entrega; não
 *   gera despesa nem caixa automáticos na F11 (despesas consolidam
 *   na F13).
 * - Escritas passam por Transacao (lock + idempotência +
 *   Operacoes); saída e retorno rodam em etapas sequenciais
 *   idempotentes (validação → movimentos F08 com chave derivada →
 *   fechamento), como a expedição da F10.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Entregas = (function () {
  var MODULO_ID = 'MOD-08';
  var MODULO = 'Entregas';
  var MODULO_ESTOQUE = 'Estoque';
  var STATUS = ['Aguardando agendamento', 'Agendada', 'Em separação', 'Saiu para entrega', 'Entregue', 'Não entregue', 'Cancelada'];
  var STATUS_ATIVOS_PLANEJAMENTO = ['Aguardando agendamento', 'Agendada', 'Em separação'];
  var STATUS_COM_SAIDA = ['Saiu para entrega', 'Entregue', 'Não entregue'];
  var TIPOS = ['Entrega agendada', 'Entrega em obra', 'Entrega residencial'];
  var RESPONSAVEIS = [
    'Equipe Logística Interna — Van/Caminhão Leve (FICTÍCIO)',
    'Motorista Entregador — Rota Local (FICTÍCIO)',
    'Transportadora Parceira Regional (FICTÍCIA)'
  ];

  // ---------- extensão de domínios (padrão F03–F10) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F11 para entregas (somente
   * aditivas): tipos e responsáveis logísticos do catálogo.
   * Encadeia a extensão de Pedidos (F11).
   */
  function registrarExtensaoF11() {
    OBRAFLOW.Pedidos.registrarExtensaoF11();
    _estender('Entregas', 'tipo_entrega', TIPOS);
    _estender('Entregas', 'responsavel_entrega', RESPONSAVEIS);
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

  function _exigirEstoqueCriar(sessao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO_ESTOQUE, 'criar', { modulo_id: 'MOD-05', usuario_id: sessao.usuario_id });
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

  function _proximaEntregaId() {
    return _proximoIdNumerico('Entregas', 'entrega_id', /^ENT-(\d+)$/, 'ENT', 6);
  }

  function _proximoItemId() {
    return _proximoIdNumerico('Entrega_Itens', 'entrega_item_id', /^IENT-(\d+)$/, 'IENT', 6);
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

  function _entrega(entregaId) {
    var id = _texto({ entrega_id: entregaId }, 'entrega_id', true, 30);
    var entrega = OBRAFLOW.Db.obterPorId('Entregas', id);
    if (!entrega) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Entrega não encontrada: ' + id, { campo: 'entrega_id', valor: id });
    }
    return entrega;
  }

  function _itensDaEntrega(entregaId) {
    return OBRAFLOW.Db.lerTabela('Entrega_Itens').filter(function (i) {
      return String(i.entrega_id) === String(entregaId);
    }).sort(function (a, b) {
      return String(a.entrega_item_id) < String(b.entrega_item_id) ? -1 : 1;
    });
  }

  function _itensDaVenda(vendaId) {
    return OBRAFLOW.Db.lerTabela('Itens_Venda').filter(function (i) {
      return String(i.venda_id) === String(vendaId);
    }).sort(function (a, b) {
      return String(a.item_venda_id) < String(b.item_venda_id) ? -1 : 1;
    });
  }

  function _movimentosEntregaItem(entregaId, itemVendaId) {
    var saidas = 0;
    var retornos = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      if (String(m.entrega_id || '') !== String(entregaId)) return;
      if (String(m.item_origem_id || '') !== String(itemVendaId)) return;
      if (String(m.natureza_movimentacao) === 'SAIDA') saidas += Number(m.quantidade_saida) || 0;
      else if (String(m.natureza_movimentacao) === 'ENTRADA' && String(m.origem_movimentacao) === 'RETORNO_ENTREGA') retornos += Number(m.quantidade_entrada) || 0;
    });
    return {
      saidas: OBRAFLOW.Util.roundQuantidade(saidas),
      retornos: OBRAFLOW.Util.roundQuantidade(retornos),
      liquido: OBRAFLOW.Util.roundQuantidade(saidas - retornos)
    };
  }

  function _resumoItemEntrega(sessao, entrega, itemEntrega) {
    var itemVenda = itemEntrega.item_venda_id ? OBRAFLOW.Db.obterPorId('Itens_Venda', itemEntrega.item_venda_id) : null;
    var fator = itemVenda ? (Number(itemVenda.fator_conversao) || 1) : 1;
    var movimentos = itemEntrega.item_venda_id
      ? _movimentosEntregaItem(entrega.entrega_id, itemEntrega.item_venda_id)
      : { saidas: 0, retornos: 0, liquido: 0 };
    var planejadaEstoque = OBRAFLOW.Util.roundQuantidade((Number(itemEntrega.quantidade_entregue) || 0) * fator);
    return {
      entrega_item_id: itemEntrega.entrega_item_id,
      entrega_id: itemEntrega.entrega_id,
      item_venda_id: itemEntrega.item_venda_id || null,
      produto_id: itemEntrega.produto_id,
      sku: itemVenda ? itemVenda.sku : '',
      quantidade: Number(itemEntrega.quantidade_entregue) || 0,
      unidade_venda: itemVenda ? itemVenda.unidade_venda : '',
      quantidade_estoque: planejadaEstoque,
      quantidade_saida_estoque: movimentos.saidas,
      quantidade_retornada_estoque: movimentos.retornos,
      quantidade_liquida_estoque: movimentos.liquido,
      retornavel_estoque: movimentos.liquido,
      observacoes: itemEntrega.observacoes
    };
  }

  function _resumoEntrega(sessao, entrega, itensEntrega) {
    var venda = OBRAFLOW.Db.obterPorId('Vendas', entrega.venda_id);
    var cliente = OBRAFLOW.Db.obterPorId('Clientes', entrega.cliente_id);
    var resumosItens = (itensEntrega || []).map(function (item) { return _resumoItemEntrega(sessao, entrega, item); });
    var retornavelTotal = resumosItens.reduce(function (acc, i) { return acc + i.retornavel_estoque; }, 0);
    var resumo = {
      entrega_id: entrega.entrega_id,
      venda_id: entrega.venda_id,
      numero_venda: venda ? venda.numero_venda : '',
      status_venda: venda ? venda.status_venda : '',
      pedido_id: entrega.pedido_id || null,
      cliente_id: entrega.cliente_id,
      cliente_nome: cliente ? (cliente.nome_ficticio || '') : '',
      data_agendamento: _dataIso(entrega.data_agendamento),
      data_saida: _dataIso(entrega.data_saida),
      data_entrega: _dataIso(entrega.data_entrega),
      endereco_entrega: entrega.endereco_entrega,
      responsavel_entrega: entrega.responsavel_entrega,
      tipo_entrega: entrega.tipo_entrega,
      status_entrega: entrega.status_entrega,
      custo_entrega: Number(entrega.custo_entrega) || 0,
      comprovante_entrega: entrega.comprovante_entrega || '',
      itens: resumosItens.length,
      retornavel_estoque: OBRAFLOW.Util.roundQuantidade(retornavelTotal),
      historico: !_ehErp(entrega),
      observacoes: entrega.observacoes
    };
    return resumo;
  }

  // ---------- catálogo, resumo, listagem, detalhe ----------

  function catalogo(sessao) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    var vendas = OBRAFLOW.Db.lerTabela('Vendas')
      .filter(function (v) { return String(v.status_venda) !== 'Cancelada'; })
      .map(function (v) {
        return {
          venda_id: v.venda_id, numero_venda: v.numero_venda,
          cliente_id: v.cliente_id, tipo_venda: v.tipo_venda,
          status_venda: v.status_venda, data_venda: _dataIso(v.data_venda)
        };
      })
      .sort(function (a, b) { return String(a.venda_id) < String(b.venda_id) ? -1 : 1; });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar'),
        aprovar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar'),
        sair: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar') &&
          OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_ESTOQUE, 'criar'),
        retornar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'aprovar') &&
          OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO_ESTOQUE, 'criar')
      },
      vendas: vendas,
      tipos_entrega: TIPOS.slice(),
      responsaveis_entrega: RESPONSAVEIS.slice(),
      status_entrega: STATUS.slice(),
      aviso: 'Agendar não move estoque: a saída física nasce na saída da entrega pela F08 (ENTREGA_VENDA). Retorno só com evento documentado (CB-09).'
    };
  }

  function resumo(sessao, opcoes) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var referencia = opcoes.data_referencia ? OBRAFLOW.Util.normalizarData(opcoes.data_referencia, 'data_referencia') : new Date();
    var entregas = OBRAFLOW.Db.lerTabela('Entregas');
    var porStatus = {};
    var porTipo = {};
    var custoTotal = 0;
    var atrasadas = [];
    var emTransito = [];
    entregas.forEach(function (entrega) {
      var status = String(entrega.status_entrega);
      porStatus[status] = (porStatus[status] || 0) + 1;
      porTipo[String(entrega.tipo_entrega)] = (porTipo[String(entrega.tipo_entrega)] || 0) + 1;
      custoTotal += Number(entrega.custo_entrega) || 0;
      if (STATUS_ATIVOS_PLANEJAMENTO.indexOf(status) !== -1 && entrega.data_agendamento) {
        var agendamento = OBRAFLOW.Util.normalizarData(entrega.data_agendamento, 'data_agendamento');
        if (agendamento.getTime() < referencia.getTime()) {
          atrasadas.push({
            entrega_id: entrega.entrega_id, venda_id: entrega.venda_id,
            cliente_id: entrega.cliente_id, status_entrega: status,
            data_agendamento: _dataIso(entrega.data_agendamento)
          });
        }
      }
      if (status === 'Saiu para entrega') {
        emTransito.push({
          entrega_id: entrega.entrega_id, venda_id: entrega.venda_id,
          cliente_id: entrega.cliente_id, data_saida: _dataIso(entrega.data_saida)
        });
      }
    });
    atrasadas.sort(function (a, b) {
      if (a.data_agendamento !== b.data_agendamento) return a.data_agendamento < b.data_agendamento ? -1 : 1;
      return String(a.entrega_id) < String(b.entrega_id) ? -1 : 1;
    });
    return {
      total_entregas: entregas.length,
      por_status: porStatus,
      por_tipo: porTipo,
      custo_entrega_total: OBRAFLOW.Util.round2(custoTotal),
      atrasadas: atrasadas.slice(0, 10),
      atrasadas_total: atrasadas.length,
      em_transito: emTransito.slice(0, 10),
      em_transito_total: emTransito.length,
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia)
    };
  }

  function listarEntregas(sessao, opcoes) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = Math.max(1, Math.floor(Number(opcoes.pagina) || 1));
    var tamanho = Math.floor(Number(opcoes.tamanho) || 20);
    if (tamanho < 5 || tamanho > 100) {
      throw _erroValidacao('O tamanho da página deve estar entre 5 e 100.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    var ordenarPor = String(opcoes.ordenar_por || 'data_agendamento');
    if (['data_agendamento', 'data_saida', 'data_entrega', 'entrega_id', 'venda_id'].indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor });
    }
    var ordem = String(opcoes.ordem || 'desc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('A ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: opcoes.ordem });
    }
    var statusFiltro = opcoes.status_entrega ? String(opcoes.status_entrega) : '';
    if (statusFiltro && STATUS.indexOf(statusFiltro) === -1) {
      throw _erroValidacao('Status de entrega inválido: ' + statusFiltro, { campo: 'status_entrega', dominio: STATUS.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var itensPorEntrega = {};
    OBRAFLOW.Db.lerTabela('Entrega_Itens').forEach(function (i) {
      var id = String(i.entrega_id);
      itensPorEntrega[id] = itensPorEntrega[id] || [];
      itensPorEntrega[id].push(i);
    });
    var resumos = OBRAFLOW.Db.lerTabela('Entregas').map(function (entrega) {
      return _resumoEntrega(sessao, entrega, itensPorEntrega[String(entrega.entrega_id)] || []);
    }).filter(function (r) {
      if (statusFiltro && r.status_entrega !== statusFiltro) return false;
      if (opcoes.cliente_id && String(r.cliente_id) !== String(opcoes.cliente_id)) return false;
      if (opcoes.venda_id && String(r.venda_id) !== String(opcoes.venda_id)) return false;
      if (opcoes.pedido_id && String(r.pedido_id || '') !== String(opcoes.pedido_id)) return false;
      if (busca) {
        var texto = _normalizar([r.entrega_id, r.venda_id, r.numero_venda, r.cliente_id, r.cliente_nome, r.status_entrega].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    resumos.sort(function (a, b) {
      var va = _normalizar(a[ordenarPor]);
      var vb = _normalizar(b[ordenarPor]);
      var comparacao = va < vb ? -1 : (va > vb ? 1 : 0);
      if (comparacao === 0) comparacao = String(a.entrega_id) < String(b.entrega_id) ? -1 : 1;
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

  function detalheEntrega(sessao, entregaId) {
    registrarExtensaoF11();
    _exigir(sessao, 'visualizar');
    var entrega = _entrega(entregaId);
    var itensEntrega = _itensDaEntrega(entrega.entrega_id);
    var itensVenda = _itensDaVenda(entrega.venda_id);
    return {
      entrega: _resumoEntrega(sessao, entrega, itensEntrega),
      itens: itensEntrega.map(function (item) { return _resumoItemEntrega(sessao, entrega, item); }),
      itens_venda: itensVenda.map(function (item) {
        var totalEstoque = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade) || 0) * (Number(item.fator_conversao) || 0));
        var movimentos = _movimentosEntregaItem(entrega.entrega_id, item.item_venda_id);
        var resumoItem = OBRAFLOW.Estoque.resumoItemVenda(sessao, item.item_venda_id, null);
        return {
          item_venda_id: item.item_venda_id,
          produto_id: item.produto_id,
          sku: item.sku,
          quantidade: Number(item.quantidade) || 0,
          unidade_venda: item.unidade_venda,
          quantidade_estoque: totalEstoque,
          expedido_liquido_estoque: resumoItem.quantidade_expedida_liquida,
          pendente_estoque: OBRAFLOW.Util.roundQuantidade(totalEstoque - resumoItem.quantidade_expedida_liquida),
          nesta_entrega_liquido_estoque: movimentos.liquido
        };
      })
    };
  }

  // ---------- escritas: criação e planejamento ----------

  function _vendaDaEntrega(vendaId) {
    var id = _texto({ venda_id: vendaId }, 'venda_id', true, 30);
    var venda = OBRAFLOW.Db.obterPorId('Vendas', id);
    if (!venda) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Venda não encontrada: ' + id, { campo: 'venda_id', valor: id });
    }
    if (String(venda.status_venda) === 'Cancelada') {
      throw _erroValidacao('Venda cancelada não gera entrega.', { campo: 'venda_id', valor: id });
    }
    return venda;
  }

  function _pedidoDaVenda(vendaId, pedidoIdInformado) {
    if (pedidoIdInformado) {
      var pedido = OBRAFLOW.Db.obterPorId('Pedidos', pedidoIdInformado);
      if (!pedido) {
        throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Pedido não encontrado: ' + pedidoIdInformado, { campo: 'pedido_id', valor: pedidoIdInformado });
      }
      if (String(pedido.venda_id || '') !== String(vendaId)) {
        throw _erroValidacao('O pedido ' + pedidoIdInformado + ' não foi convertido nesta venda.', { campo: 'pedido_id', valor: pedidoIdInformado, venda_id: vendaId });
      }
      return pedido.pedido_id;
    }
    var pedidos = OBRAFLOW.Db.lerTabela('Pedidos').filter(function (p) {
      return String(p.venda_id || '') === String(vendaId);
    });
    return pedidos.length ? pedidos[0].pedido_id : '';
  }

  /**
   * Disponibilidade para planejar por item de venda (unidade de
   * estoque): total do item − expedido líquido (balcão + entregas)
   * − cargas planejadas em entregas ativas ainda não saídas
   * (excluindo a entrega indicada, quando houver).
   */
  function _disponibilidadeItem(sessao, itemVenda, entregaIgnoradaId) {
    var totalEstoque = OBRAFLOW.Util.roundQuantidade((Number(itemVenda.quantidade) || 0) * (Number(itemVenda.fator_conversao) || 0));
    var resumo = OBRAFLOW.Estoque.resumoItemVenda(sessao, itemVenda.item_venda_id, null);
    var planejadoAtivo = 0;
    var entregasPorId = {};
    OBRAFLOW.Db.lerTabela('Entregas').forEach(function (e) { entregasPorId[String(e.entrega_id)] = e; });
    OBRAFLOW.Db.lerTabela('Entrega_Itens').forEach(function (i) {
      if (String(i.item_venda_id || '') !== String(itemVenda.item_venda_id)) return;
      if (entregaIgnoradaId && String(i.entrega_id) === String(entregaIgnoradaId)) return;
      var entrega = entregasPorId[String(i.entrega_id)];
      if (!entrega || STATUS_ATIVOS_PLANEJAMENTO.indexOf(String(entrega.status_entrega)) === -1) return;
      planejadoAtivo += (Number(i.quantidade_entregue) || 0) * (Number(itemVenda.fator_conversao) || 1);
    });
    return {
      total_estoque: totalEstoque,
      expedido_liquido: resumo.quantidade_expedida_liquida,
      planejado_ativo: OBRAFLOW.Util.roundQuantidade(planejadoAtivo),
      disponivel: OBRAFLOW.Util.roundQuantidade(totalEstoque - resumo.quantidade_expedida_liquida - planejadoAtivo)
    };
  }

  function _validarItensEntrega(sessao, venda, itensDados, entregaIgnoradaId) {
    if (!Array.isArray(itensDados) || !itensDados.length) {
      throw _erroValidacao('A entrega deve informar ao menos um item.', { campo: 'itens' });
    }
    var itensVenda = {};
    _itensDaVenda(venda.venda_id).forEach(function (i) { itensVenda[String(i.item_venda_id)] = i; });
    var vistos = {};
    return itensDados.map(function (itemDados, indice) {
      itemDados = itemDados || {};
      var itemId = _texto(itemDados, 'item_venda_id', true, 30);
      if (vistos[itemId]) {
        throw _erroValidacao('Item repetido na entrega: ' + itemId, { campo: 'itens', indice: indice, item_venda_id: itemId });
      }
      vistos[itemId] = true;
      var item = itensVenda[itemId];
      if (!item) {
        throw _erroValidacao('Item não pertence à venda ' + venda.venda_id + ': ' + itemId, { campo: 'item_venda_id', valor: itemId });
      }
      var quantidade = _inteiro(itemDados, 'quantidade', true);
      if (!(quantidade > 0)) {
        throw _erroValidacao('A quantidade do item da entrega deve ser maior que zero.', { campo: 'quantidade', indice: indice, valor: quantidade });
      }
      var fator = Number(item.fator_conversao) || 1;
      var quantidadeEstoque = OBRAFLOW.Util.roundQuantidade(quantidade * fator);
      var disponibilidade = _disponibilidadeItem(sessao, item, entregaIgnoradaId || null);
      if (quantidadeEstoque > disponibilidade.disponivel) {
        throw _erroValidacao('A carga excede a quantidade disponível do item ' + itemId +
          ' (disponível ' + disponibilidade.disponivel + ' em unidade de estoque; expedido líquido ' +
          disponibilidade.expedido_liquido + ', planejado em outras entregas ' + disponibilidade.planejado_ativo + ').',
          { campo: 'quantidade', item_venda_id: itemId, disponivel_estoque: disponibilidade.disponivel, quantidade_estoque: quantidadeEstoque });
      }
      return {
        item_venda: item,
        quantidade: quantidade,
        quantidade_estoque: quantidadeEstoque,
        observacoes: _texto(itemDados, 'observacoes', false, 500)
      };
    });
  }

  /**
   * Cria a entrega (agendamento) com a carga planejada. Não move
   * estoque. Exige "criar" em Entregas. dados: { venda_id,
   * pedido_id?, data_agendamento?, endereco_entrega,
   * responsavel_entrega, tipo_entrega, custo_entrega?, observacoes?,
   * itens: [{ item_venda_id, quantidade }], chave_idempotencia }.
   */
  function criarEntrega(sessao, dados) {
    registrarExtensaoF11();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var venda = _vendaDaEntrega(dados.venda_id);
    var pedidoId = _pedidoDaVenda(venda.venda_id, _texto(dados, 'pedido_id', false, 30));
    var dataAgendamento = _data(dados, 'data_agendamento', false, null);
    var endereco = _texto(dados, 'endereco_entrega', true, 200);
    var responsavel = _texto(dados, 'responsavel_entrega', true, 120);
    if (RESPONSAVEIS.indexOf(responsavel) === -1) {
      throw _erroValidacao('Responsável de entrega inválido: ' + responsavel, { campo: 'responsavel_entrega', dominio: RESPONSAVEIS.slice() });
    }
    var tipo = _texto(dados, 'tipo_entrega', true, 40);
    if (TIPOS.indexOf(tipo) === -1) {
      throw _erroValidacao('Tipo de entrega inválido: ' + tipo, { campo: 'tipo_entrega', dominio: TIPOS.slice() });
    }
    var custo = _inteiro(dados, 'custo_entrega', false, 0);
    if (custo < 0) {
      throw _erroValidacao('O custo de entrega não pode ser negativo.', { campo: 'custo_entrega', valor: custo });
    }
    var itensValidados = _validarItensEntrega(sessao, venda, dados.itens, null);
    var observacoes = _texto(dados, 'observacoes', false, 500) || 'Entrega registrada no ObraFlow (F11).';
    var transacao = OBRAFLOW.Transacao.executar('ENTREGA_CRIAR', chave, function (ctx) {
      var agora = new Date();
      var vendaAgora = _vendaDaEntrega(venda.venda_id);
      var entrega = OBRAFLOW.Db.inserir('Entregas', {
        entrega_id: _proximaEntregaId(),
        venda_id: vendaAgora.venda_id,
        pedido_id: pedidoId,
        cliente_id: vendaAgora.cliente_id,
        data_agendamento: dataAgendamento,
        data_saida: null,
        data_entrega: null,
        endereco_entrega: endereco,
        responsavel_entrega: responsavel,
        tipo_entrega: tipo,
        status_entrega: dataAgendamento ? 'Agendada' : 'Aguardando agendamento',
        custo_entrega: custo,
        comprovante_entrega: '',
        observacoes: observacoes,
        criado_em: agora, criado_por: sessao.usuario_id,
        atualizado_em: agora, atualizado_por: sessao.usuario_id
      });
      var itensInseridos = itensValidados.map(function (item) {
        return OBRAFLOW.Db.inserir('Entrega_Itens', {
          entrega_item_id: _proximoItemId(),
          entrega_id: entrega.entrega_id,
          item_venda_id: item.item_venda.item_venda_id,
          produto_id: item.item_venda.produto_id,
          quantidade_entregue: item.quantidade,
          observacoes: item.observacoes || 'Carga planejada da entrega (F11).'
        });
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'ENTREGA_CRIADA',
        entidade: 'Entregas', registro_id: entrega.entrega_id,
        valor_depois: {
          venda_id: entrega.venda_id, pedido_id: pedidoId || null,
          status_entrega: entrega.status_entrega, tipo_entrega: tipo,
          itens: itensInseridos.map(function (i) {
            return { entrega_item_id: i.entrega_item_id, item_venda_id: i.item_venda_id, quantidade: Number(i.quantidade_entregue) || 0 };
          })
        },
        motivo: 'Entrega criada na F11 (planejamento; sem movimento de estoque até a saída).',
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDaEntrega(entrega.entrega_id);
      return {
        entrega: _resumoEntrega(sessao, entrega, itens),
        itens: itens.map(function (item) { return _resumoItemEntrega(sessao, entrega, item); }),
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Entregas', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function _transicionar(sessao, entregaId, dados, config) {
    registrarExtensaoF11();
    _exigir(sessao, config.permissao);
    dados = dados || {};
    var chave = _chave(dados);
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var entrega = _entrega(entregaId);
    var transacao = OBRAFLOW.Transacao.executar(config.operacao, chave, function (ctx) {
      var agora = new Date();
      var entregaAgora = _entrega(entrega.entrega_id);
      var statusAntes = String(entregaAgora.status_entrega);
      if (config.de.indexOf(statusAntes) === -1) {
        throw _erroValidacao(config.mensagemBloqueio(statusAntes),
          { campo: 'entrega_id', valor: entrega.entrega_id, status_entrega: statusAntes });
      }
      var atualizacoes = config.preparar(entregaAgora, dados, agora) || {};
      atualizacoes.status_entrega = config.para;
      atualizacoes.atualizado_em = agora;
      atualizacoes.atualizado_por = sessao.usuario_id;
      var entregaAtualizada = OBRAFLOW.Db.atualizar('Entregas', entrega.entrega_id, atualizacoes);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: config.operacaoAuditoria,
        entidade: 'Entregas', registro_id: entrega.entrega_id,
        valor_antes: { status_entrega: statusAntes },
        valor_depois: { status_entrega: config.para, detalhe: config.detalheAuditoria ? config.detalheAuditoria(entregaAtualizada, dados) : null },
        motivo: config.motivoAuditoria(dados),
        operacao_id: ctx.operacao_id
      });
      var itens = _itensDaEntrega(entrega.entrega_id);
      return {
        entrega: _resumoEntrega(sessao, entregaAtualizada, itens),
        status_antes: statusAntes,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Entregas', registro_id: entrega.entrega_id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function _retornavelTotal(entrega) {
    return _itensDaEntrega(entrega.entrega_id).reduce(function (acc, item) {
      if (!item.item_venda_id) return acc;
      return acc + _movimentosEntregaItem(entrega.entrega_id, item.item_venda_id).liquido;
    }, 0);
  }

  /** Agenda ou reagenda a entrega. Reagendar Não entregue exige retorno total (CB-09). */
  function agendarEntrega(sessao, entregaId, dados) {
    dados = dados || {};
    var dataAgendamento = _data(dados, 'data_agendamento', true);
    return _transicionar(sessao, entregaId, dados, {
      permissao: 'editar',
      operacao: 'ENTREGA_AGENDAR',
      operacaoAuditoria: 'ENTREGA_AGENDADA',
      de: ['Aguardando agendamento', 'Agendada', 'Não entregue'],
      para: 'Agendada',
      mensagemBloqueio: function (status) {
        return 'Entrega em status "' + status + '" não pode ser agendada.';
      },
      preparar: function (entregaAgora) {
        if (String(entregaAgora.status_entrega) === 'Não entregue' && _retornavelTotal(entregaAgora) > 0) {
          throw _erroValidacao('Entrega não entregue com mercadoria fora do estoque: registre o retorno físico total (CB-09) antes de reagendar, para a nova saída não duplicar o movimento.',
            { campo: 'entrega_id', valor: entregaAgora.entrega_id, retornavel_estoque: _retornavelTotal(entregaAgora) });
        }
        return { data_agendamento: dataAgendamento, data_saida: null, data_entrega: null, comprovante_entrega: '' };
      },
      detalheAuditoria: function (entregaAtualizada) { return { data_agendamento: _dataIso(entregaAtualizada.data_agendamento) }; },
      motivoAuditoria: function () { return 'Entrega agendada na F11.'; }
    });
  }

  /** Marca a entrega como Em separação (conferência física prévia). */
  function separarEntrega(sessao, entregaId, dados) {
    return _transicionar(sessao, entregaId, dados || {}, {
      permissao: 'editar',
      operacao: 'ENTREGA_SEPARAR',
      operacaoAuditoria: 'ENTREGA_EM_SEPARACAO',
      de: ['Agendada'],
      para: 'Em separação',
      mensagemBloqueio: function (status) {
        return 'Só entrega Agendada entra em separação (status atual: "' + status + '").';
      },
      preparar: function () { return {}; },
      motivoAuditoria: function () { return 'Entrega em separação na F11 (conferência da carga antes da saída).'; }
    });
  }

  /** Confirma a entrega ao cliente: exige comprovante. */
  function confirmarEntrega(sessao, entregaId, dados) {
    dados = dados || {};
    var comprovante = _texto(dados, 'comprovante_entrega', true, 60);
    var dataEntrega = _data(dados, 'data_entrega', false, new Date());
    return _transicionar(sessao, entregaId, dados, {
      permissao: 'editar',
      operacao: 'ENTREGA_CONFIRMAR',
      operacaoAuditoria: 'ENTREGA_ENTREGUE',
      de: ['Saiu para entrega'],
      para: 'Entregue',
      mensagemBloqueio: function (status) {
        return 'Só entrega que Saiu para entrega pode ser confirmada como Entregue (status atual: "' + status + '").';
      },
      preparar: function (entregaAgora) {
        var dataSaida = OBRAFLOW.Util.normalizarData(entregaAgora.data_saida, 'data_saida');
        if (dataEntrega.getTime() < dataSaida.getTime()) {
          throw _erroValidacao('A data de entrega não pode ser anterior à data de saída.', { campo: 'data_entrega' });
        }
        var observacoes = _texto(dados, 'observacoes', false, 300);
        return {
          data_entrega: dataEntrega,
          comprovante_entrega: comprovante,
          observacoes: (entregaAgora.observacoes ? entregaAgora.observacoes + ' ' : '') +
            'Entrega confirmada em ' + OBRAFLOW.Util.formatarDataBr(dataEntrega) + ' por ' + sessao.usuario_id +
            ' (comprovante ' + comprovante + ').' + (observacoes ? ' ' + observacoes : '')
        };
      },
      detalheAuditoria: function (entregaAtualizada) {
        return { data_entrega: _dataIso(entregaAtualizada.data_entrega), comprovante_entrega: comprovante };
      },
      motivoAuditoria: function () { return 'Entrega confirmada com comprovante na F11.'; }
    });
  }

  /** Registra a não entrega (motivo obrigatório; estoque não se move). */
  function registrarNaoEntrega(sessao, entregaId, dados) {
    dados = dados || {};
    var motivo = _texto(dados, 'motivo', true, 500);
    return _transicionar(sessao, entregaId, dados, {
      permissao: 'editar',
      operacao: 'ENTREGA_NAO_ENTREGUE',
      operacaoAuditoria: 'ENTREGA_NAO_ENTREGUE',
      de: ['Saiu para entrega'],
      para: 'Não entregue',
      mensagemBloqueio: function (status) {
        return 'Só entrega que Saiu para entrega pode ser marcada como Não entregue (status atual: "' + status + '").';
      },
      preparar: function (entregaAgora, dadosTransicao, agora) {
        return {
          observacoes: (entregaAgora.observacoes ? entregaAgora.observacoes + ' ' : '') +
            'Não entregue em ' + OBRAFLOW.Util.formatarDataBr(agora) + ' por ' + sessao.usuario_id + ': ' + motivo +
            ' A mercadoria permanece fora do estoque até o retorno físico documentado (CB-09).'
        };
      },
      detalheAuditoria: function () { return { motivo: motivo }; },
      motivoAuditoria: function () { return 'Não entrega registrada na F11: ' + motivo; }
    });
  }

  /** Cancela a entrega (aprovar + motivo). Pós-saída só com retorno total. */
  function cancelarEntrega(sessao, entregaId, dados) {
    dados = dados || {};
    var motivo = _texto(dados, 'motivo', true, 500);
    return _transicionar(sessao, entregaId, dados, {
      permissao: 'aprovar',
      operacao: 'ENTREGA_CANCELAR',
      operacaoAuditoria: 'ENTREGA_CANCELADA',
      de: ['Aguardando agendamento', 'Agendada', 'Em separação', 'Não entregue'],
      para: 'Cancelada',
      mensagemBloqueio: function (status) {
        if (status === 'Entregue') {
          return 'Entrega já Entregue não cancela: a devolução é o retorno físico registrado (CB-09) e a entrega permanece Entregue com o retorno visível.';
        }
        if (status === 'Saiu para entrega') {
          return 'Entrega em trânsito não cancela: confirme a entrega ou registre a não entrega antes.';
        }
        return 'Entrega em status "' + status + '" não pode ser cancelada.';
      },
      preparar: function (entregaAgora, dadosTransicao, agora) {
        if (String(entregaAgora.status_entrega) === 'Não entregue' && _retornavelTotal(entregaAgora) > 0) {
          throw _erroValidacao('Entrega não entregue com mercadoria fora do estoque: registre o retorno físico total (CB-09) antes de cancelar.',
            { campo: 'entrega_id', valor: entregaAgora.entrega_id, retornavel_estoque: _retornavelTotal(entregaAgora) });
        }
        return {
          observacoes: (entregaAgora.observacoes ? entregaAgora.observacoes + ' ' : '') +
            'Cancelamento registrado em ' + OBRAFLOW.Util.formatarDataBr(agora) + ' por ' + sessao.usuario_id + ': ' + motivo
        };
      },
      detalheAuditoria: function () { return { motivo: motivo }; },
      motivoAuditoria: function () { return 'Cancelamento de entrega com motivo registrado (PEN-T08-09): ' + motivo; }
    });
  }

  // ---------- escritas: saída e retorno (movimentos F08) ----------

  /**
   * Registra a saída física da entrega: valida a carga (real ou
   * planejada), gera as saídas pela F08 (ENTREGA_VENDA, CB-08) e
   * fecha a entrega como Saiu para entrega com Entrega_Itens na
   * carga real. Etapas sequenciais idempotentes: repetir com a
   * mesma chave não duplica movimento e conclui saída pendente.
   * dados: { itens?: [{ item_venda_id, quantidade }], data_saida?,
   * alcada_aprovador_id?, observacoes?, chave_idempotencia }.
   */
  function registrarSaidaEntrega(sessao, entregaId, dados) {
    registrarExtensaoF11();
    _exigir(sessao, 'editar');
    _exigirEstoqueCriar(sessao);
    dados = dados || {};
    var chave = _chave(dados);
    var entrega = _entrega(entregaId);
    var dataSaida = _data(dados, 'data_saida', false, new Date());
    var observacoes = _texto(dados, 'observacoes', false, 500);
    var repetida = _repetidaSeConcluida(chave);
    var resultado;
    if (repetida) {
      resultado = repetida;
    } else {
      var transacao = OBRAFLOW.Transacao.executar('ENTREGA_SAIDA', chave, function (ctx) {
        var entregaAgora = _entrega(entrega.entrega_id);
        if (String(entregaAgora.status_entrega) !== 'Em separação') {
          throw _erroValidacao('Só entrega Em separação registra saída (status atual: "' + entregaAgora.status_entrega + '"). Agende e separe a carga antes da saída.',
            { campo: 'entrega_id', valor: entrega.entrega_id, status_entrega: entregaAgora.status_entrega });
        }
        var venda = _vendaDaEntrega(entregaAgora.venda_id);
        var itensDados = dados.itens !== undefined ? dados.itens : _itensDaEntrega(entrega.entrega_id).map(function (i) {
          return { item_venda_id: i.item_venda_id, quantidade: Number(i.quantidade_entregue) || 0 };
        });
        var itensValidados = _validarItensEntrega(sessao, venda, itensDados, entrega.entrega_id);
        // Pré-checagem CB-08: sem alçada, saída que negativaria é
        // bloqueada antes de qualquer movimento (a F08 reconfere).
        itensValidados.forEach(function (item) {
          var avaliacao = OBRAFLOW.Estoque.avaliarSaida(sessao, item.item_venda.produto_id, item.quantidade, 'venda');
          var temAlcada = !!(dados.alcada_aprovador_id && String(dados.alcada_aprovador_id).trim()) ||
            sessao.perfil_acesso === 'Proprietário';
          if (avaliacao.fica_negativo && !temAlcada) {
            throw OBRAFLOW.Util.criarErro('ESTOQUE_NEGATIVO_SEM_ALCADA',
              'A saída do item ' + item.item_venda.item_venda_id + ' deixaria o saldo negativo (resultante ' +
              avaliacao.saldo_resultante + '): exige alçada do Proprietário (CB-08/CB-24).',
              { item_venda_id: item.item_venda.item_venda_id, saldo_resultante: avaliacao.saldo_resultante, deficit: avaliacao.deficit });
          }
        });
        var auditoriaOk = _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'ENTREGA_SAIDA_REGISTRADA',
          entidade: 'Entregas', registro_id: entrega.entrega_id,
          valor_depois: {
            venda_id: entregaAgora.venda_id, data_saida: _dataIso(dataSaida),
            itens: itensValidados.map(function (item) {
              return { item_venda_id: item.item_venda.item_venda_id, quantidade: item.quantidade, quantidade_estoque: item.quantidade_estoque };
            })
          },
          motivo: 'Saída de entrega registrada na F11 (movimentos pela F08, origem ENTREGA_VENDA)' + (observacoes ? ': ' + observacoes : '.'),
          operacao_id: ctx.operacao_id
        });
        return {
          entrega_id: entrega.entrega_id,
          venda_id: entregaAgora.venda_id,
          numero_venda: venda.numero_venda,
          itens_saida: itensValidados.map(function (item) {
            return {
              item_venda_id: item.item_venda.item_venda_id,
              produto_id: item.item_venda.produto_id,
              quantidade: item.quantidade,
              quantidade_estoque: item.quantidade_estoque
            };
          }),
          saidas_estoque: [],
          auditoria_registrada: auditoriaOk
        };
      }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Entregas', registro_id: entrega.entrega_id, auditar: false });
      resultado = transacao.resultado;
      resultado.repetida = transacao.repetida;
      resultado.operacao_id = transacao.operacao_id;
    }

    var saidas = [];
    (resultado.itens_saida || []).forEach(function (plano) {
      var saida = OBRAFLOW.Estoque.registrarSaidaVenda(sessao, {
        item_venda_id: plano.item_venda_id,
        quantidade_estoque: plano.quantidade_estoque,
        origem: 'ENTREGA_VENDA',
        entrega_id: entrega.entrega_id,
        alcada_aprovador_id: dados.alcada_aprovador_id ? String(dados.alcada_aprovador_id).trim() : '',
        documento_origem: resultado.numero_venda,
        observacoes: 'Saída pela entrega ' + entrega.entrega_id + ' da venda ' + resultado.numero_venda + ' (F11).' + (observacoes ? ' ' + observacoes : ''),
        chave_idempotencia: chave + ':SAIDA:' + plano.item_venda_id
      });
      saidas.push({
        item_venda_id: plano.item_venda_id,
        movimentacao_id: saida.movimento.movimentacao_id,
        saldo: saida.saldo,
        fica_negativo: !!saida.fica_negativo,
        alcada: saida.alcada || null,
        pendente_apos: saida.pendente_apos,
        repetida: !!saida.repetida
      });
    });
    resultado.saidas_estoque = saidas;

    // Fechamento: Entrega_Itens passa à carga real e a entrega sai.
    var chaveFechamento = chave + ':FECHAMENTO';
    var fechamentoRepetido = _repetidaSeConcluida(chaveFechamento);
    if (!fechamentoRepetido) {
      var transacaoFechamento = OBRAFLOW.Transacao.executar('ENTREGA_SAIDA_FECHAMENTO', chaveFechamento, function (ctx) {
        var agora = new Date();
        var entregaAgora = _entrega(entrega.entrega_id);
        var itensAgora = _itensDaEntrega(entrega.entrega_id);
        var porItemVenda = {};
        itensAgora.forEach(function (i) { porItemVenda[String(i.item_venda_id || '')] = i; });
        var mantidos = {};
        (resultado.itens_saida || []).forEach(function (plano) {
          var existente = porItemVenda[String(plano.item_venda_id)];
          if (existente) {
            OBRAFLOW.Db.atualizar('Entrega_Itens', existente.entrega_item_id, {
              quantidade_entregue: plano.quantidade,
              observacoes: 'Carga real da saída da entrega (F11).'
            });
            mantidos[String(existente.entrega_item_id)] = true;
          } else {
            var inserido = OBRAFLOW.Db.inserir('Entrega_Itens', {
              entrega_item_id: _proximoItemId(),
              entrega_id: entrega.entrega_id,
              item_venda_id: plano.item_venda_id,
              produto_id: plano.produto_id,
              quantidade_entregue: plano.quantidade,
              observacoes: 'Carga real da saída da entrega (F11).'
            });
            mantidos[String(inserido.entrega_item_id)] = true;
          }
        });
        var removidos = [];
        itensAgora.forEach(function (i) {
          if (!mantidos[String(i.entrega_item_id)]) {
            OBRAFLOW.Db.removerRegistro('Entrega_Itens', i.entrega_item_id);
            removidos.push(String(i.entrega_item_id));
          }
        });
        var entregaAtualizada = OBRAFLOW.Db.atualizar('Entregas', entrega.entrega_id, {
          status_entrega: 'Saiu para entrega',
          data_saida: dataSaida,
          atualizado_em: agora, atualizado_por: sessao.usuario_id
        });
        var auditoriaOk = _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'ENTREGA_SAIU',
          entidade: 'Entregas', registro_id: entrega.entrega_id,
          valor_antes: { status_entrega: String(entregaAgora.status_entrega) },
          valor_depois: {
            status_entrega: 'Saiu para entrega', data_saida: _dataIso(dataSaida),
            movimentos: saidas.map(function (s) { return s.movimentacao_id; }),
            itens_planejados_removidos: removidos
          },
          motivo: 'Entrega saiu com a carga real registrada (F11); movimentos de estoque pela F08.',
          operacao_id: ctx.operacao_id
        });
        return { auditoria_registrada: auditoriaOk };
      }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Entregas', registro_id: entrega.entrega_id, auditar: false });
      resultado.auditoria_fechamento_registrada = transacaoFechamento.resultado.auditoria_registrada;
    }
    var entregaApos = _entrega(entrega.entrega_id);
    var itensApos = _itensDaEntrega(entrega.entrega_id);
    resultado.entrega = _resumoEntrega(sessao, entregaApos, itensApos);
    resultado.itens = itensApos.map(function (item) { return _resumoItemEntrega(sessao, entregaApos, item); });
    _invalidarDashboard();
    return resultado;
  }

  /**
   * Registra o retorno físico comprovado (CB-09): entradas
   * compensatórias pela F08 por item, com motivo obrigatório e
   * teto pelo expedido líquido da entrega. A saída original
   * permanece. Exige "aprovar" em Entregas e "criar" em Estoque.
   * dados: { itens: [{ item_venda_id, quantidade }], motivo,
   * comprovante?, chave_idempotencia }.
   */
  function registrarRetornoEntrega(sessao, entregaId, dados) {
    registrarExtensaoF11();
    _exigir(sessao, 'aprovar');
    _exigirEstoqueCriar(sessao);
    dados = dados || {};
    var chave = _chave(dados);
    var entrega = _entrega(entregaId);
    var motivo = _texto(dados, 'motivo', true, 500);
    var comprovante = _texto(dados, 'comprovante', false, 60);
    if (!Array.isArray(dados.itens) || !dados.itens.length) {
      throw _erroValidacao('O retorno deve informar ao menos um item.', { campo: 'itens' });
    }
    var repetida = _repetidaSeConcluida(chave);
    var resultado;
    if (repetida) {
      resultado = repetida;
    } else {
      var transacao = OBRAFLOW.Transacao.executar('ENTREGA_RETORNO', chave, function (ctx) {
        var entregaAgora = _entrega(entrega.entrega_id);
        if (STATUS_COM_SAIDA.indexOf(String(entregaAgora.status_entrega)) === -1) {
          throw _erroValidacao('Retorno exige entrega com saída registrada (Saiu para entrega, Não entregue ou Entregue). Sem saída não há retorno (CB-09).',
            { campo: 'entrega_id', valor: entrega.entrega_id, status_entrega: entregaAgora.status_entrega });
        }
        var itensEntrega = {};
        _itensDaEntrega(entrega.entrega_id).forEach(function (i) { itensEntrega[String(i.item_venda_id || '')] = i; });
        var vistos = {};
        var planos = dados.itens.map(function (itemDados, indice) {
          itemDados = itemDados || {};
          var itemId = _texto(itemDados, 'item_venda_id', true, 30);
          if (vistos[itemId]) {
            throw _erroValidacao('Item repetido no retorno: ' + itemId, { campo: 'itens', indice: indice, item_venda_id: itemId });
          }
          vistos[itemId] = true;
          var itemEntrega = itensEntrega[itemId];
          if (!itemEntrega) {
            throw _erroValidacao('Item não pertence à carga da entrega ' + entrega.entrega_id + ': ' + itemId, { campo: 'item_venda_id', valor: itemId });
          }
          var itemVenda = OBRAFLOW.Db.obterPorId('Itens_Venda', itemId);
          var quantidade = _inteiro(itemDados, 'quantidade', true);
          if (!(quantidade > 0)) {
            throw _erroValidacao('A quantidade de retorno do item deve ser maior que zero.', { campo: 'quantidade', indice: indice, valor: quantidade });
          }
          var fator = Number(itemVenda.fator_conversao) || 1;
          var quantidadeEstoque = OBRAFLOW.Util.roundQuantidade(quantidade * fator);
          var movimentos = _movimentosEntregaItem(entrega.entrega_id, itemId);
          var avaliacao = OBRAFLOW.Calculos.calcularRetornoEntrega({
            quantidade_saida_entrega: movimentos.saidas,
            quantidade_retornada_entrega: movimentos.retornos,
            quantidade_retorno: quantidadeEstoque
          });
          if (avaliacao.excede_retornavel) {
            throw _erroValidacao('O retorno excede o expedido ainda não retornado da entrega no item ' + itemId +
              ' (retornável ' + avaliacao.quantidade_retornavel + ' em unidade de estoque). Sem retorno físico comprovado, nenhum movimento é gerado (CB-09).',
              { campo: 'quantidade', item_venda_id: itemId, quantidade_retornavel: avaliacao.quantidade_retornavel, quantidade_estoque: quantidadeEstoque });
          }
          return {
            item_venda_id: itemId,
            produto_id: itemVenda.produto_id,
            quantidade: quantidade,
            quantidade_estoque: quantidadeEstoque,
            retornavel_apos: avaliacao.retornavel_apos
          };
        });
        var auditoriaOk = _auditarSeguro({
          usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'ENTREGA_RETORNO_REGISTRADO',
          entidade: 'Entregas', registro_id: entrega.entrega_id,
          valor_depois: {
            status_entrega: String(entregaAgora.status_entrega), motivo: motivo, comprovante: comprovante || null,
            itens: planos.map(function (p) {
              return { item_venda_id: p.item_venda_id, quantidade: p.quantidade, quantidade_estoque: p.quantidade_estoque };
            })
          },
          motivo: 'Retorno físico comprovado registrado na F11 (CB-09): ' + motivo,
          operacao_id: ctx.operacao_id
        });
        return {
          entrega_id: entrega.entrega_id,
          venda_id: entregaAgora.venda_id,
          itens_retorno: planos,
          retornos_estoque: [],
          auditoria_registrada: auditoriaOk
        };
      }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Entregas', registro_id: entrega.entrega_id, auditar: false });
      resultado = transacao.resultado;
      resultado.repetida = transacao.repetida;
      resultado.operacao_id = transacao.operacao_id;
    }

    var retornos = [];
    (resultado.itens_retorno || []).forEach(function (plano) {
      var retorno = OBRAFLOW.Estoque.registrarRetornoVenda(sessao, {
        item_venda_id: plano.item_venda_id,
        entrega_id: entrega.entrega_id,
        quantidade_estoque: plano.quantidade_estoque,
        motivo: motivo,
        comprovante: comprovante,
        chave_idempotencia: chave + ':RETORNO:' + plano.item_venda_id
      });
      retornos.push({
        item_venda_id: plano.item_venda_id,
        movimentacao_id: retorno.movimento.movimentacao_id,
        saldo: retorno.saldo,
        retornavel_apos: retorno.retornavel_apos,
        retorno_total_entrega: retorno.retorno_total_entrega,
        repetida: !!retorno.repetida
      });
    });
    resultado.retornos_estoque = retornos;
    var entregaApos = _entrega(entrega.entrega_id);
    var itensApos = _itensDaEntrega(entrega.entrega_id);
    resultado.entrega = _resumoEntrega(sessao, entregaApos, itensApos);
    resultado.itens = itensApos.map(function (item) { return _resumoItemEntrega(sessao, entregaApos, item); });
    resultado.retorno_total = resultado.entrega.retornavel_estoque === 0;
    _invalidarDashboard();
    return resultado;
  }

  // ---------- validação histórica (critério ARQ-01 da F11) ----------

  /**
   * Valida entregas e itens sobre a base migrada + ERP: FKs,
   * coerência cliente/pedido/venda, datas por status (a semântica
   * histórica de 515 entregas), custo, e — nas entregas do ERP —
   * itens contra movimentos ENTREGA_VENDA/RETORNO_ENTREGA por item
   * (CB-09: retorno ≤ saída). As entregas históricas Não entregue
   * e Cancelada (21) são sinalizadas como retorno não comprovado:
   * nenhum movimento é inventado para elas. Divergências são
   * relatadas, nunca corrigidas silenciosamente.
   */
  function validarEntregas() {
    registrarExtensaoF11();
    var divergencias = [];
    function divergir(tipo, registroId, esperado, obtido) {
      divergencias.push({ tipo: tipo, registro_id: registroId, esperado: esperado, obtido: obtido });
    }
    var entregas = OBRAFLOW.Db.lerTabela('Entregas');
    var itensEntrega = OBRAFLOW.Db.lerTabela('Entrega_Itens');
    var vendasPorId = {};
    OBRAFLOW.Db.lerTabela('Vendas').forEach(function (v) { vendasPorId[String(v.venda_id)] = v; });
    var clientesPorId = {};
    OBRAFLOW.Db.lerTabela('Clientes').forEach(function (c) { clientesPorId[String(c.cliente_id)] = c; });
    var pedidosPorId = {};
    OBRAFLOW.Db.lerTabela('Pedidos').forEach(function (p) { pedidosPorId[String(p.pedido_id)] = p; });
    var itensVendaPorId = {};
    OBRAFLOW.Db.lerTabela('Itens_Venda').forEach(function (i) { itensVendaPorId[String(i.item_venda_id)] = i; });
    var itensPorEntrega = {};
    itensEntrega.forEach(function (i) {
      var id = String(i.entrega_id);
      itensPorEntrega[id] = itensPorEntrega[id] || [];
      itensPorEntrega[id].push(i);
    });
    var movimentosPorEntregaItem = {};
    var movimentosEntrega = 0;
    var movimentosEntregaHistoricosSemVinculo = 0;
    var movimentosRetorno = 0;
    var quantidadeRetornadaTotal = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var ehSaidaEntrega = String(m.natureza_movimentacao) === 'SAIDA' && String(m.origem_movimentacao) === 'ENTREGA_VENDA';
      var ehRetorno = String(m.natureza_movimentacao) === 'ENTRADA' && String(m.origem_movimentacao) === 'RETORNO_ENTREGA';
      if (!ehSaidaEntrega && !ehRetorno) return;
      if (ehSaidaEntrega) movimentosEntrega++;
      if (ehRetorno) {
        movimentosRetorno++;
        quantidadeRetornadaTotal += Number(m.quantidade_entrada) || 0;
      }
      if (!m.entrega_id || !m.item_origem_id) {
        // Geração histórica TAR-02: a saída ENTREGA_VENDA nasce vinculada ao
        // item da venda, sem entrega_id por movimento (a entrega histórica é
        // 1:1 com a venda, sem carga por item). Só o ERP (criado_em) é
        // obrigado a gravar o vínculo com a entrega.
        if (m.criado_em) {
          divergir('MOVIMENTO_ENTREGA_SEM_VINCULO', m.movimentacao_id, 'entrega_id + item_origem_id', 'entrega=' + (m.entrega_id || '') + ' item=' + (m.item_origem_id || ''));
        } else {
          movimentosEntregaHistoricosSemVinculo++;
        }
        return;
      }
      var chaveMov = String(m.entrega_id) + '|' + String(m.item_origem_id);
      movimentosPorEntregaItem[chaveMov] = movimentosPorEntregaItem[chaveMov] || { saidas: 0, retornos: 0 };
      if (ehSaidaEntrega) movimentosPorEntregaItem[chaveMov].saidas += Number(m.quantidade_saida) || 0;
      else movimentosPorEntregaItem[chaveMov].retornos += Number(m.quantidade_entrada) || 0;
    });

    var porStatus = {};
    var porTipo = {};
    var comPedido = 0;
    var sinalizadasRetorno = 0;
    var custoTotal = 0;
    var entregasErp = 0;
    entregas.forEach(function (entrega) {
      var status = String(entrega.status_entrega);
      porStatus[status] = (porStatus[status] || 0) + 1;
      porTipo[String(entrega.tipo_entrega)] = (porTipo[String(entrega.tipo_entrega)] || 0) + 1;
      custoTotal += Number(entrega.custo_entrega) || 0;
      if (_ehErp(entrega)) entregasErp++;
      if (entrega.pedido_id) comPedido++;
      var venda = vendasPorId[String(entrega.venda_id)];
      if (!venda) {
        divergir('VENDA_INEXISTENTE', entrega.entrega_id, 'venda cadastrada', String(entrega.venda_id));
      } else if (String(venda.cliente_id) !== String(entrega.cliente_id)) {
        divergir('CLIENTE_DIVERGE_VENDA', entrega.entrega_id, String(venda.cliente_id), String(entrega.cliente_id));
      }
      if (!clientesPorId[String(entrega.cliente_id)]) {
        divergir('CLIENTE_INEXISTENTE', entrega.entrega_id, 'cliente cadastrado', String(entrega.cliente_id));
      }
      if (entrega.pedido_id) {
        var pedido = pedidosPorId[String(entrega.pedido_id)];
        if (!pedido) {
          divergir('PEDIDO_INEXISTENTE', entrega.entrega_id, 'pedido cadastrado', String(entrega.pedido_id));
        } else {
          if (String(pedido.venda_id || '') !== String(entrega.venda_id)) {
            divergir('PEDIDO_DIVERGE_VENDA', entrega.entrega_id, String(entrega.venda_id), String(pedido.venda_id || ''));
          }
          if (String(pedido.cliente_id) !== String(entrega.cliente_id)) {
            divergir('PEDIDO_DIVERGE_CLIENTE', entrega.entrega_id, String(entrega.cliente_id), String(pedido.cliente_id));
          }
        }
      }
      if ((Number(entrega.custo_entrega) || 0) < 0 || Math.floor(Number(entrega.custo_entrega) || 0) !== (Number(entrega.custo_entrega) || 0)) {
        divergir('CUSTO_ENTREGA', entrega.entrega_id, 'inteiro >= 0', Number(entrega.custo_entrega) || 0);
      }
      var temAgendamento = !!entrega.data_agendamento;
      var temSaida = !!entrega.data_saida;
      var temEntrega = !!entrega.data_entrega;
      var temComprovante = !!(entrega.comprovante_entrega && String(entrega.comprovante_entrega).trim());
      if (temAgendamento && temSaida &&
        OBRAFLOW.Util.normalizarData(entrega.data_saida, 'data_saida').getTime() <
        OBRAFLOW.Util.normalizarData(entrega.data_agendamento, 'data_agendamento').getTime()) {
        divergir('SAIDA_ANTES_AGENDAMENTO', entrega.entrega_id, 'saída >= agendamento', _dataIso(entrega.data_saida) + ' < ' + _dataIso(entrega.data_agendamento));
      }
      if (temSaida && temEntrega &&
        OBRAFLOW.Util.normalizarData(entrega.data_entrega, 'data_entrega').getTime() <
        OBRAFLOW.Util.normalizarData(entrega.data_saida, 'data_saida').getTime()) {
        divergir('ENTREGA_ANTES_SAIDA', entrega.entrega_id, 'entrega >= saída', _dataIso(entrega.data_entrega) + ' < ' + _dataIso(entrega.data_saida));
      }
      if (status === 'Entregue') {
        if (!temAgendamento || !temSaida || !temEntrega || !temComprovante) {
          divergir('ENTREGUE_INCOMPLETA', entrega.entrega_id, 'agendamento+saída+entrega+comprovante',
            'ag=' + temAgendamento + ' sa=' + temSaida + ' en=' + temEntrega + ' comp=' + temComprovante);
        }
      } else if (status === 'Saiu para entrega' || status === 'Não entregue') {
        if (!temSaida || temEntrega) {
          divergir('SAIDA_INCOERENTE', entrega.entrega_id, 'saída presente, entrega ausente', 'sa=' + temSaida + ' en=' + temEntrega);
        }
      } else if (status === 'Agendada' || status === 'Em separação') {
        if (!temAgendamento || temSaida || temEntrega) {
          divergir('AGENDAMENTO_INCOERENTE', entrega.entrega_id, 'agendamento presente, sem saída/entrega',
            'ag=' + temAgendamento + ' sa=' + temSaida + ' en=' + temEntrega);
        }
      } else if (status === 'Aguardando agendamento') {
        if (temAgendamento || temSaida || temEntrega) {
          divergir('AGUARDANDO_COM_DATAS', entrega.entrega_id, 'sem datas', 'ag=' + temAgendamento + ' sa=' + temSaida + ' en=' + temEntrega);
        }
      } else if (status === 'Cancelada') {
        if (temEntrega) {
          divergir('CANCELADA_COM_ENTREGA', entrega.entrega_id, 'sem data de entrega', _dataIso(entrega.data_entrega));
        }
        if (temSaida && !_ehErp(entrega)) {
          divergir('CANCELADA_HISTORICA_COM_SAIDA', entrega.entrega_id, 'sem saída', _dataIso(entrega.data_saida));
        }
      }
      if (!_ehErp(entrega) && (status === 'Não entregue' || status === 'Cancelada')) {
        // PEN-T08-14: retorno não comprovado no histórico — sinaliza
        // sem inventar movimento compensatório.
        sinalizadasRetorno++;
      }
      var itens = itensPorEntrega[String(entrega.entrega_id)] || [];
      if (_ehErp(entrega)) {
        if (!itens.length) {
          divergir('ERP_SEM_ITENS', entrega.entrega_id, '>= 1 item', 0);
        }
        var itensVistos = {};
        itens.forEach(function (item) {
          var itemVenda = item.item_venda_id ? itensVendaPorId[String(item.item_venda_id)] : null;
          if (!itemVenda) {
            divergir('ITEM_VENDA_INEXISTENTE', item.entrega_item_id, 'item de venda cadastrado', String(item.item_venda_id || ''));
            return;
          }
          if (String(itemVenda.venda_id) !== String(entrega.venda_id)) {
            divergir('ITEM_OUTRA_VENDA', item.entrega_item_id, String(entrega.venda_id), String(itemVenda.venda_id));
          }
          if (String(itemVenda.produto_id) !== String(item.produto_id)) {
            divergir('PRODUTO_DIVERGE_ITEM', item.entrega_item_id, String(itemVenda.produto_id), String(item.produto_id));
          }
          if (itensVistos[String(item.item_venda_id)]) {
            divergir('ITEM_REPETIDO', item.entrega_item_id, 'item único por entrega', String(item.item_venda_id));
          }
          itensVistos[String(item.item_venda_id)] = true;
          if (!((Number(item.quantidade_entregue) || 0) > 0)) {
            divergir('QUANTIDADE_ITEM', item.entrega_item_id, '> 0', Number(item.quantidade_entregue) || 0);
          }
          var fator = Number(itemVenda.fator_conversao) || 1;
          var cargaEstoque = OBRAFLOW.Util.roundQuantidade((Number(item.quantidade_entregue) || 0) * fator);
          var movimentos = movimentosPorEntregaItem[String(entrega.entrega_id) + '|' + String(item.item_venda_id)] || { saidas: 0, retornos: 0 };
          var saidas = OBRAFLOW.Util.roundQuantidade(movimentos.saidas);
          var retornos = OBRAFLOW.Util.roundQuantidade(movimentos.retornos);
          if (retornos > saidas) {
            divergir('RETORNO_EXCEDE_SAIDA', item.entrega_item_id, saidas, retornos);
          }
          var liquido = OBRAFLOW.Util.roundQuantidade(saidas - retornos);
          if (STATUS_COM_SAIDA.indexOf(status) !== -1) {
            // Carga real da última saída: o acumulado de saídas cobre
            // a carga e o líquido (saídas − retornos CB-09) nunca a
            // excede — devolução parcial reduz o líquido, reagendamento
            // soma um novo ciclo sobre o retorno total anterior.
            if (saidas < cargaEstoque || liquido > cargaEstoque) {
              divergir('SAIDA_DIVERGE_CARGA', item.entrega_item_id, cargaEstoque, 'saidas=' + saidas + ' liquido=' + liquido);
            }
          } else if (status === 'Cancelada') {
            if (saidas > 0 && retornos !== saidas) {
              divergir('CANCELADA_SEM_RETORNO_TOTAL', item.entrega_item_id, saidas, retornos);
            }
          } else if (liquido !== 0) {
            // Planejamento com movimento só é coerente após retorno
            // total (reagendamento de Não entregue): líquido zero.
            divergir('MOVIMENTO_ANTES_SAIDA', item.entrega_item_id, 0, liquido);
          }
        });
      }
    });
    itensEntrega.forEach(function (item) {
      var entregaItem = OBRAFLOW.Db.obterPorId('Entregas', item.entrega_id);
      if (!entregaItem) {
        divergir('ITEM_ORFAO', item.entrega_item_id, 'entrega cadastrada', String(item.entrega_id));
      }
    });
    return {
      valido: divergencias.length === 0,
      problemas: divergencias.slice(0, 50).map(function (d) {
        return d.registro_id + ' ' + d.tipo + ': esperado ' + d.esperado + ', obtido ' + d.obtido;
      }),
      divergencias: divergencias,
      contagens: {
        entregas: entregas.length,
        entregas_por_status: porStatus,
        entregas_por_tipo: porTipo,
        entregas_com_pedido: comPedido,
        sinalizadas_retorno_historicas: sinalizadasRetorno,
        custo_entrega_total: OBRAFLOW.Util.round2(custoTotal),
        itens_entrega: itensEntrega.length,
        entregas_erp: entregasErp,
        movimentos_saida_entrega: movimentosEntrega,
        movimentos_entrega_historicos_sem_vinculo: movimentosEntregaHistoricosSemVinculo,
        movimentos_retorno: movimentosRetorno,
        quantidade_retornada_total: OBRAFLOW.Util.roundQuantidade(quantidadeRetornadaTotal)
      }
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    STATUS: STATUS.slice(),
    registrarExtensaoF11: registrarExtensaoF11,
    catalogo: catalogo,
    resumo: resumo,
    listarEntregas: listarEntregas,
    detalheEntrega: detalheEntrega,
    criarEntrega: criarEntrega,
    agendarEntrega: agendarEntrega,
    separarEntrega: separarEntrega,
    registrarSaidaEntrega: registrarSaidaEntrega,
    confirmarEntrega: confirmarEntrega,
    registrarNaoEntrega: registrarNaoEntrega,
    cancelarEntrega: cancelarEntrega,
    registrarRetornoEntrega: registrarRetornoEntrega,
    validarEntregas: validarEntregas
  };
})();
