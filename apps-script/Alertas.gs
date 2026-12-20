/**
 * ObraFlow — Alertas.gs (Fase 6 v2.1, 2.5.0)
 *
 * Motor do Centro de Alertas Inteligentes (documento técnico v2.1
 * §H/§I): avalia os dados reais do sistema, cria e atualiza alertas
 * internos com deduplicação por chave e resolve sozinho o alerta cuja
 * condição normalizou. Sem nenhuma mensageria externa — os alertas
 * vivem só dentro do ERP (abas Alertas_Internos e
 * Alertas_Configuracoes da planilha mestra, criadas pelo Db a partir
 * do esquema na primeira avaliação).
 *
 * Decisões de modelagem (registradas no PLANO_FASE6_ALERTAS.md):
 * - vencidas agregadas por cliente/fornecedor; estoque por produto;
 * - resolução manual suprime o realerta enquanto a condição persistir
 *   sem interrupção (controle por ultima_atualizacao × última
 *   avaliação, sem campo extra);
 * - limiares sem campo no painel da tela ficam fixos aqui:
 *   perto do mínimo = mínimo × 1,2; a vencer = 7 dias; sem movimento
 *   e cliente inativo = 90 dias; vencida crítica = atraso > 90 dias;
 *   dívida global em atenção a partir de 80% do limite.
 *
 * A leitura cruzada usa OBRAFLOW.Db.lerTabela (precedente:
 * Dashboard.gs); o Db continua sendo o único escritor.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Alertas = (function () {
  'use strict';

  var MODULO = 'Alertas';
  var TABELA_ALERTAS = 'Alertas_Internos';
  var TABELA_CONFIG = 'Alertas_Configuracoes';
  var CHAVE_ULTIMA_AVALIACAO = 'ultima_avaliacao';
  var INTERVALO_AVALIACAO_MS = 60 * 60 * 1000; // 2.7.1: listar so reavalia se a ultima avaliacao tiver mais de 1 hora (o botao Reavaliar forca na hora)

  // Valores semeados na primeira avaliação: são os números que o
  // painel de parâmetros da tela já mostrava (frente v2.1).
  var CONFIG_PADRAO = [
    { parametro_chave: 'estoque_minimo_padrao', valor_numerico: 10 },
    { parametro_chave: 'limite_divida_global', valor_numerico: 150000 },
    { parametro_chave: 'limite_credito_individual', valor_numerico: 10000 },
    { parametro_chave: 'percentual_inadimplencia', valor_numerico: 8 },
    { parametro_chave: 'saldo_minimo_caixa', valor_numerico: 25000 },
    { parametro_chave: 'orcamento_despesas_mensal', valor_numerico: 35000 },
    { parametro_chave: 'queda_vendas_pct', valor_numerico: 15 }
  ];

  var FIXOS = {
    margemPertoMinimo: 1.2,
    diasAVencer: 7,
    diasSemMovimento: 90,
    diasInativo: 90,
    diasVencidaCritica: 90,
    dividaAtencaoPct: 80
  };

  var PESO_PRIORIDADE = { 'Crítica': 0, 'Alta': 1, 'Atenção': 2, 'Informativa': 3 };
  var PESO_ESTADO = { 'Nova': 0, 'Visualizada': 1, 'Resolvida': 2 };

  // ---------------- utilidades locais ----------------

  function _num(registro, campo) {
    var n = Number(registro ? registro[campo] : 0);
    return isFinite(n) ? n : 0;
  }

  function _iso(valor) {
    if (valor === null || valor === undefined || valor === '') return '';
    try { return OBRAFLOW.Util.formatarDataIso(valor); } catch (e) { return ''; }
  }

  function _ms(valor) {
    if (valor === null || valor === undefined || valor === '') return 0;
    if (Object.prototype.toString.call(valor) === '[object Date]') return valor.getTime();
    var t = Date.parse(String(valor).replace(' ', 'T'));
    return isFinite(t) ? t : 0;
  }

  function _somarDias(iso, dias) {
    var partes = String(iso).split('-');
    var d = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]) + dias);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function _diasEntre(isoDe, isoAte) {
    var a = String(isoDe).split('-'), b = String(isoAte).split('-');
    var msA = Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]));
    var msB = Date.UTC(Number(b[0]), Number(b[1]) - 1, Number(b[2]));
    return Math.round((msB - msA) / 86400000);
  }

  function _brl(valor) { return OBRAFLOW.Util.formatarMoedaBrl(valor); }

  function _erroValidacao(mensagem, dados) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, dados || {});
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

  // ---------------- preparação e configuração ----------------

  function _preparar() {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    OBRAFLOW.Db.criarTabelaSeAusente(TABELA_ALERTAS);
    OBRAFLOW.Db.criarTabelaSeAusente(TABELA_CONFIG);
    var existentes = OBRAFLOW.Db.lerTabela(TABELA_CONFIG);
    if (!existentes.length) {
      var agora = new Date();
      CONFIG_PADRAO.forEach(function (item) {
        OBRAFLOW.Db.inserir(TABELA_CONFIG, {
          parametro_chave: item.parametro_chave,
          valor_numerico: item.valor_numerico,
          escopo: 'global',
          escopo_id: '',
          atualizado_por: '',
          atualizado_em: agora
        });
      });
    }
  }

  function _config() {
    var cfg = {};
    CONFIG_PADRAO.forEach(function (item) { cfg[item.parametro_chave] = item.valor_numerico; });
    cfg[CHAVE_ULTIMA_AVALIACAO] = 0;
    OBRAFLOW.Db.lerTabela(TABELA_CONFIG).forEach(function (linha) {
      if (String(linha.escopo || 'global') !== 'global') return;
      cfg[String(linha.parametro_chave)] = _num(linha, 'valor_numerico');
    });
    return cfg;
  }

  function _gravarConfig(chave, valor, usuarioId) {
    OBRAFLOW.Db.upsert(TABELA_CONFIG, {
      parametro_chave: chave,
      valor_numerico: valor,
      escopo: 'global',
      escopo_id: '',
      atualizado_por: usuarioId || '',
      atualizado_em: new Date()
    });
  }

  // ---------------- coleta das condições ----------------

  function _saldosContas(tabelaContas, tabelaBaixas, campoConta, campoValor, campoStatusBaixa) {
    var baixas = {};
    OBRAFLOW.Db.lerTabela(tabelaBaixas).forEach(function (b) {
      if (campoStatusBaixa && String(b[campoStatusBaixa] || '') === 'Estornado') return;
      var id = String(b[campoConta]);
      baixas[id] = OBRAFLOW.Util.round2((baixas[id] || 0) + _num(b, campoValor));
    });
    var saldos = {};
    OBRAFLOW.Db.lerTabela(tabelaContas).forEach(function (c) {
      if (String(c.status_conta || '') === 'Cancelada') return;
      var pk = String(c[OBRAFLOW.Schema.obterTabela(tabelaContas).pk]);
      saldos[pk] = OBRAFLOW.Util.round2(_num(c, 'valor_atualizado') - (baixas[pk] || 0));
    });
    return saldos;
  }

  function _coletarCondicoes(cfg, hojeIso) {
    var desejados = {};
    function por(chave, categoria, prioridade, titulo, descricao, modulo, registroId) {
      desejados[chave] = {
        chave_deduplicacao: chave, categoria: categoria, prioridade: prioridade,
        titulo: titulo, descricao: descricao, modulo: modulo, registro_id: registroId || ''
      };
    }

    // ----- dados base -----
    var produtos = OBRAFLOW.Db.lerTabela('Produtos').filter(function (p) {
      return String(p.status || '') === 'Ativo';
    });
    var produtoPorId = {};
    produtos.forEach(function (p) { produtoPorId[String(p.produto_id)] = p; });

    var saldoProduto = {}, ultimoMovimento = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var id = String(m.produto_id);
      saldoProduto[id] = (saldoProduto[id] || 0) + _num(m, 'quantidade_entrada') - _num(m, 'quantidade_saida');
      var data = _iso(m.data_movimentacao);
      if (data && (!ultimoMovimento[id] || data > ultimoMovimento[id])) ultimoMovimento[id] = data;
    });

    var clientes = {};
    OBRAFLOW.Db.lerTabela('Clientes').forEach(function (c) { clientes[String(c.cliente_id)] = c; });
    var fornecedores = {};
    OBRAFLOW.Db.lerTabela('Fornecedores').forEach(function (f) { fornecedores[String(f.fornecedor_id)] = f; });
    function nomeCliente(id) {
      var c = clientes[id];
      return c ? String(c.nome_ficticio || id) : id;
    }
    function nomeFornecedor(id) {
      var f = fornecedores[id];
      return f ? String(f.razao_social_ficticia || id) : id;
    }

    // ----- ESTOQUE (por produto) -----
    produtos.forEach(function (p) {
      var id = String(p.produto_id);
      var saldo = OBRAFLOW.Util.roundQuantidade(saldoProduto[id] || 0);
      var minimoProduto = _num(p, 'estoque_minimo_simulado');
      var minimo = minimoProduto > 0 ? minimoProduto : _num(cfg, 'estoque_minimo_padrao');
      var nome = String(p.produto || id);
      if (saldo < 0) {
        por('est_negativo:' + id, 'Estoque', 'Crítica',
          'Produto com saldo negativo: ' + nome,
          'O saldo atual é ' + saldo + ' ' + String(p.unidade_estoque || '') +
          '. Um produto sem saldo não pode ser vendido (só como encomenda, com aprovação do Proprietário). Confira o estoque deste item.',
          'Estoque', id);
      } else if (saldo === 0 && minimo > 0) {
        por('est_esgotado:' + id, 'Estoque', 'Crítica',
          'Produto esgotado: ' + nome,
          'O saldo chegou a zero e o estoque mínimo é ' + minimo + ' ' + String(p.unidade_estoque || '') +
          '. Programe a reposição para não perder vendas.',
          'Estoque', id);
      } else if (minimo > 0 && saldo < minimo) {
        por('est_abaixo_minimo:' + id, 'Estoque', 'Alta',
          'Estoque abaixo do mínimo: ' + nome,
          'Saldo de ' + saldo + ' ' + String(p.unidade_estoque || '') + ', abaixo do mínimo de ' + minimo + '. Considere repor em breve.',
          'Estoque', id);
      } else if (minimo > 0 && saldo <= minimo * FIXOS.margemPertoMinimo) {
        por('est_perto_minimo:' + id, 'Estoque', 'Atenção',
          'Estoque perto do mínimo: ' + nome,
          'Saldo de ' + saldo + ' ' + String(p.unidade_estoque || '') + ', perto do mínimo de ' + minimo + '. Fique de olho.',
          'Estoque', id);
      }
      if (saldo > 0 && ultimoMovimento[id]) {
        var diasParado = _diasEntre(ultimoMovimento[id], hojeIso);
        if (diasParado > FIXOS.diasSemMovimento) {
          por('est_sem_movimento:' + id, 'Estoque', 'Informativa',
            'Produto sem movimento: ' + nome,
            'Tem ' + saldo + ' em estoque e não se move há ' + diasParado + ' dias (último movimento em ' +
            OBRAFLOW.Util.formatarDataBr(ultimoMovimento[id]) + '). Pode ser capital parado.',
            'Estoque', id);
        }
      }
    });

    // ----- FINANCEIRO: contas a receber e a pagar -----
    var saldosReceber = _saldosContas('Contas_a_Receber', 'Recebimentos', 'conta_receber_id', 'valor_recebido', 'status_recebimento');
    var saldosPagar = _saldosContas('Contas_a_Pagar', 'Pagamentos', 'conta_pagar_id', 'valor_pago', 'status_pagamento');
    var limiteAVencer = _somarDias(hojeIso, FIXOS.diasAVencer);

    var abertoReceber = 0, vencidoReceber = 0;
    var vencidasPorCliente = {}, aVencerPorCliente = {}, exposicaoPorCliente = {};
    OBRAFLOW.Db.lerTabela('Contas_a_Receber').forEach(function (c) {
      if (String(c.status_conta || '') === 'Cancelada') return;
      var saldo = saldosReceber[String(c.conta_receber_id)] || 0;
      if (saldo <= 0.005) return;
      abertoReceber += saldo;
      var clienteId = String(c.cliente_id);
      exposicaoPorCliente[clienteId] = (exposicaoPorCliente[clienteId] || 0) + saldo;
      var venc = _iso(c.data_vencimento);
      if (venc && venc < hojeIso) {
        vencidoReceber += saldo;
        var grupo = vencidasPorCliente[clienteId] || { quantidade: 0, total: 0, maiorAtraso: 0 };
        grupo.quantidade++;
        grupo.total = OBRAFLOW.Util.round2(grupo.total + saldo);
        grupo.maiorAtraso = Math.max(grupo.maiorAtraso, _diasEntre(venc, hojeIso));
        vencidasPorCliente[clienteId] = grupo;
      } else if (venc && venc <= limiteAVencer) {
        var grupoV = aVencerPorCliente[clienteId] || { quantidade: 0, total: 0 };
        grupoV.quantidade++;
        grupoV.total = OBRAFLOW.Util.round2(grupoV.total + saldo);
        aVencerPorCliente[clienteId] = grupoV;
      }
    });
    abertoReceber = OBRAFLOW.Util.round2(abertoReceber);
    vencidoReceber = OBRAFLOW.Util.round2(vencidoReceber);

    Object.keys(vencidasPorCliente).forEach(function (clienteId) {
      var g = vencidasPorCliente[clienteId];
      por('cr_vencida:' + clienteId, 'Financeiro', g.maiorAtraso > FIXOS.diasVencidaCritica ? 'Crítica' : 'Alta',
        'Contas vencidas: ' + nomeCliente(clienteId),
        g.quantidade + ' título(s) em aberto somando ' + _brl(g.total) + '; o maior atraso é de ' + g.maiorAtraso + ' dias. Veja em Contas a Receber.',
        'Contas a Receber', clienteId);
    });
    Object.keys(aVencerPorCliente).forEach(function (clienteId) {
      var g = aVencerPorCliente[clienteId];
      por('cr_a_vencer:' + clienteId, 'Financeiro', 'Informativa',
        'Contas vencendo: ' + nomeCliente(clienteId),
        g.quantidade + ' título(s) somando ' + _brl(g.total) + ' vencem nos próximos ' + FIXOS.diasAVencer + ' dias.',
        'Contas a Receber', clienteId);
    });

    var vencidasPorFornecedor = {};
    OBRAFLOW.Db.lerTabela('Contas_a_Pagar').forEach(function (c) {
      if (String(c.status_conta || '') === 'Cancelada') return;
      var saldo = saldosPagar[String(c.conta_pagar_id)] || 0;
      if (saldo <= 0.005) return;
      var venc = _iso(c.data_vencimento);
      if (venc && venc < hojeIso) {
        var fid = String(c.fornecedor_id);
        var grupo = vencidasPorFornecedor[fid] || { quantidade: 0, total: 0, maiorAtraso: 0 };
        grupo.quantidade++;
        grupo.total = OBRAFLOW.Util.round2(grupo.total + saldo);
        grupo.maiorAtraso = Math.max(grupo.maiorAtraso, _diasEntre(venc, hojeIso));
        vencidasPorFornecedor[fid] = grupo;
      }
    });
    Object.keys(vencidasPorFornecedor).forEach(function (fid) {
      var g = vencidasPorFornecedor[fid];
      por('cp_vencida:' + fid, 'Financeiro', g.maiorAtraso > FIXOS.diasVencidaCritica ? 'Crítica' : 'Alta',
        'Contas a pagar vencidas: ' + nomeFornecedor(fid),
        g.quantidade + ' título(s) em aberto somando ' + _brl(g.total) + '; o maior atraso é de ' + g.maiorAtraso + ' dias. Veja em Contas a Pagar.',
        'Contas a Pagar', fid);
    });

    // Dívida global a receber × limite
    var limiteGlobal = _num(cfg, 'limite_divida_global');
    if (limiteGlobal > 0 && abertoReceber > 0) {
      if (abertoReceber > limiteGlobal) {
        por('fin_divida_global', 'Financeiro', 'Crítica',
          'Dívida de clientes acima do limite global',
          'O total a receber em aberto é ' + _brl(abertoReceber) + ', acima do limite de ' + _brl(limiteGlobal) + ' definido nos parâmetros.',
          'Contas a Receber', '');
      } else if (abertoReceber >= limiteGlobal * FIXOS.dividaAtencaoPct / 100) {
        por('fin_divida_global', 'Financeiro', 'Atenção',
          'Dívida de clientes perto do limite global',
          'O total a receber em aberto é ' + _brl(abertoReceber) + ', perto do limite de ' + _brl(limiteGlobal) + ' definido nos parâmetros.',
          'Contas a Receber', '');
      }
    }

    // Inadimplência
    var pctInad = _num(cfg, 'percentual_inadimplencia');
    if (pctInad > 0 && abertoReceber > 0 && vencidoReceber > 0) {
      var pctReal = OBRAFLOW.Util.round2(vencidoReceber / abertoReceber * 100);
      if (pctReal > pctInad) {
        por('fin_inadimplencia', 'Financeiro', pctReal > pctInad * 2 ? 'Crítica' : 'Alta',
          'Inadimplência acima do parâmetro',
          pctReal + '% do valor a receber está vencido (' + _brl(vencidoReceber) + ' de ' + _brl(abertoReceber) +
          '); o parâmetro de alerta é ' + pctInad + '%.',
          'Contas a Receber', '');
      }
    }

    // Caixa
    var saldoCaixa = 0;
    OBRAFLOW.Db.lerTabela('Movimentacoes_Caixa').forEach(function (m) {
      saldoCaixa += _num(m, 'valor_entrada') - _num(m, 'valor_saida');
    });
    saldoCaixa = OBRAFLOW.Util.round2(saldoCaixa);
    var caixaMin = _num(cfg, 'saldo_minimo_caixa');
    if (caixaMin > 0 && saldoCaixa < caixaMin) {
      por('fin_caixa_minimo', 'Financeiro', 'Crítica',
        'Caixa abaixo do saldo mínimo',
        'O saldo de caixa pelas movimentações é ' + _brl(saldoCaixa) + ', abaixo do mínimo de ' + _brl(caixaMin) + ' definido nos parâmetros.',
        'Caixa', '');
    }

    // Orçamento de despesas do mês (pagamentos do mês corrente)
    var orcamento = _num(cfg, 'orcamento_despesas_mensal');
    if (orcamento > 0) {
      var mesAtual = hojeIso.slice(0, 7);
      var pagoMes = 0;
      OBRAFLOW.Db.lerTabela('Pagamentos').forEach(function (pg) {
        if (String(pg.status_pagamento || '') === 'Estornado') return;
        if (_iso(pg.data_pagamento).slice(0, 7) === mesAtual) pagoMes += _num(pg, 'valor_pago');
      });
      pagoMes = OBRAFLOW.Util.round2(pagoMes);
      if (pagoMes > orcamento) {
        por('fin_orcamento:' + mesAtual, 'Financeiro', 'Alta',
          'Despesas do mês acima do orçamento',
          'Já foram pagos ' + _brl(pagoMes) + ' neste mês, acima do orçamento de ' + _brl(orcamento) + ' definido nos parâmetros.',
          'Contas a Pagar', '');
      }
    }

    // ----- CLIENTES: limite de crédito -----
    Object.keys(exposicaoPorCliente).forEach(function (clienteId) {
      var cliente = clientes[clienteId];
      if (!cliente || String(cliente.status || '') !== 'Ativo') return;
      var limiteProprio = _num(cliente, 'limite_credito_simulado');
      var limite = limiteProprio > 0 ? limiteProprio : _num(cfg, 'limite_credito_individual');
      var exposicao = OBRAFLOW.Util.round2(exposicaoPorCliente[clienteId]);
      if (limite > 0 && exposicao > limite) {
        por('cli_limite:' + clienteId, 'Clientes', 'Alta',
          'Cliente acima do limite de crédito: ' + nomeCliente(clienteId),
          'O cliente tem ' + _brl(exposicao) + ' em aberto e o limite é ' + _brl(limite) + '. Novas vendas a prazo pedem cuidado (e alçada do Proprietário).',
          'Clientes', clienteId);
      }
    });

    // ----- COMERCIAL -----
    var vendas = OBRAFLOW.Db.lerTabela('Vendas').filter(function (v) {
      return String(v.status_venda || '') !== 'Cancelada';
    });
    var inicioRecente = _somarDias(hojeIso, -30);
    var inicioAnterior = _somarDias(hojeIso, -60);
    var totalRecente = 0, totalAnterior = 0;
    var ultimaCompraPorCliente = {};
    vendas.forEach(function (v) {
      var valor = OBRAFLOW.Util.round2(_num(v, 'valor_produtos') - _num(v, 'desconto') + _num(v, 'frete'));
      var data = _iso(v.data_venda);
      if (data >= inicioRecente) totalRecente += valor;
      else if (data >= inicioAnterior) totalAnterior += valor;
      var cid = String(v.cliente_id);
      if (data && (!ultimaCompraPorCliente[cid] || data > ultimaCompraPorCliente[cid])) {
        ultimaCompraPorCliente[cid] = data;
      }
    });
    totalRecente = OBRAFLOW.Util.round2(totalRecente);
    totalAnterior = OBRAFLOW.Util.round2(totalAnterior);
    var quedaPct = _num(cfg, 'queda_vendas_pct');
    if (quedaPct > 0 && totalAnterior > 0 && totalRecente < totalAnterior) {
      var queda = OBRAFLOW.Util.round2((totalAnterior - totalRecente) / totalAnterior * 100);
      if (queda > quedaPct) {
        por('com_queda_vendas', 'Comercial', 'Alta',
          'Queda nas vendas',
          'As vendas dos últimos 30 dias somam ' + _brl(totalRecente) + ', uma queda de ' + queda +
          '% em relação aos 30 dias anteriores (' + _brl(totalAnterior) + '). O parâmetro de alerta é ' + quedaPct + '%.',
          'Vendas', '');
      }
    }
    var inativos = 0;
    Object.keys(ultimaCompraPorCliente).forEach(function (cid) {
      var cliente = clientes[cid];
      if (!cliente || String(cliente.status || '') !== 'Ativo') return;
      if (_diasEntre(ultimaCompraPorCliente[cid], hojeIso) > FIXOS.diasInativo) inativos++;
    });
    if (inativos > 0) {
      por('com_clientes_inativos', 'Comercial', 'Informativa',
        'Clientes sem comprar há mais de ' + FIXOS.diasInativo + ' dias',
        inativos + ' cliente(s) que já compraram estão há mais de ' + FIXOS.diasInativo + ' dias sem comprar. Uma visita ou uma oferta podem reativá-los.',
        'Clientes', '');
    }

    return desejados;
  }

  // ---------------- o motor ----------------

  function avaliar(sessao) {
    _preparar();
    // Serializa as avaliações: duas telas avaliando ao mesmo tempo
    // disputariam os mesmos alertas e os mesmos IDs.
    var trava = LockService.getScriptLock();
    trava.waitLock(60000);
    try {
      return _avaliarComTrava(sessao);
    } finally {
      trava.releaseLock();
    }
  }

  function _avaliarComTrava(sessao) {
    var cfg = _config();
    var avaliacaoAnteriorMs = _num(cfg, CHAVE_ULTIMA_AVALIACAO);
    var agora = new Date();
    // Marca o início da avaliação ANTES do trabalho pesado: se a
    // execução for interrompida, a próxima listagem não dispara
    // outra avaliação de imediato.
    _gravarConfig(CHAVE_ULTIMA_AVALIACAO, agora.getTime(), sessao ? sessao.usuario_id : '');
    var hojeIso = _iso(agora);
    var desejados = _coletarCondicoes(cfg, hojeIso);

    var existentes = OBRAFLOW.Db.lerTabela(TABELA_ALERTAS);
    var ultimoPorChave = {};
    var maiorNumero = 0;
    var duplicadosAbertos = [];
    existentes.forEach(function (a) {
      var chave = String(a.chave_deduplicacao);
      var atual = ultimoPorChave[chave];
      if (!atual || _ms(a.ultima_atualizacao) >= _ms(atual.ultima_atualizacao)) {
        if (atual && String(atual.estado) !== 'Resolvida') duplicadosAbertos.push(atual);
        ultimoPorChave[chave] = a;
      } else if (String(a.estado) !== 'Resolvida') {
        duplicadosAbertos.push(a);
      }
      var m = /^ALRT-(\d+)$/.exec(String(a.alerta_id || ''));
      if (m) maiorNumero = Math.max(maiorNumero, parseInt(m[1], 10));
    });

    // Reconciliação em memória; as escritas acontecem em LOTE no fim
    // (uma leitura e uma escrita por lote, em vez de uma por alerta —
    // a versão anterior gravava alerta por alerta e estourava o
    // limite de execução com centenas de alertas).
    var novos = [];
    var atualizacoes = [];
    var criados = 0, atualizados = 0, resolvidos = 0;
    Object.keys(desejados).forEach(function (chave) {
      var d = desejados[chave];
      var ult = ultimoPorChave[chave];
      if (ult && String(ult.estado) !== 'Resolvida') {
        atualizacoes.push({ id: String(ult.alerta_id), alteracoes: {
          prioridade: d.prioridade, titulo: d.titulo, descricao: d.descricao,
          modulo: d.modulo, registro_id: d.registro_id, ultima_atualizacao: agora
        } });
        atualizados++;
      } else if (ult && String(ult.resolvido_por || '') !== 'Sistema' &&
                 _ms(ult.ultima_atualizacao) >= avaliacaoAnteriorMs && avaliacaoAnteriorMs > 0) {
        // Resolvido à mão e a condição nunca sumiu desde então:
        // respeita a resolução, só registra que a condição persiste.
        atualizacoes.push({ id: String(ult.alerta_id), alteracoes: { ultima_atualizacao: agora } });
        atualizados++;
      } else {
        maiorNumero++;
        var numero = String(maiorNumero);
        while (numero.length < 6) numero = '0' + numero;
        novos.push({
          alerta_id: 'ALRT-' + numero,
          chave_deduplicacao: d.chave_deduplicacao,
          categoria: d.categoria, prioridade: d.prioridade,
          titulo: d.titulo, descricao: d.descricao,
          modulo: d.modulo, registro_id: d.registro_id,
          estado: 'Nova', primeira_ocorrencia: agora, ultima_atualizacao: agora,
          resolvido_por: '', resolvido_em: null
        });
        criados++;
      }
    });

    existentes.forEach(function (a) {
      if (String(a.estado) === 'Resolvida') return;
      if (!desejados[String(a.chave_deduplicacao)]) {
        atualizacoes.push({ id: String(a.alerta_id), alteracoes: {
          estado: 'Resolvida', resolvido_por: 'Sistema', resolvido_em: agora, ultima_atualizacao: agora
        } });
        resolvidos++;
      }
    });

    // Autocura: linhas abertas duplicadas da mesma chave (criadas por
    // avaliações simultâneas da primeira versão) são resolvidas pelo
    // Sistema, mantendo só a mais recente de cada chave.
    var duplicadosResolvidos = 0;
    duplicadosAbertos.forEach(function (a) {
      atualizacoes.push({ id: String(a.alerta_id), alteracoes: {
        estado: 'Resolvida', resolvido_por: 'Sistema', resolvido_em: agora, ultima_atualizacao: agora
      } });
      duplicadosResolvidos++;
    });

    if (novos.length) OBRAFLOW.Db.inserirLote(TABELA_ALERTAS, novos);
    if (atualizacoes.length) OBRAFLOW.Db.atualizarLote(TABELA_ALERTAS, atualizacoes);
    if (criados > 0) OBRAFLOW.Db.sincronizarContador(TABELA_ALERTAS, maiorNumero, 'ALRT');

    if (criados + atualizados + resolvidos + duplicadosResolvidos > 0) {
      _auditarSeguro({
        usuario_id: sessao ? sessao.usuario_id : '', modulo: MODULO, operacao: 'ALERTAS_AVALIACAO',
        entidade: TABELA_ALERTAS, registro_id: '',
        valor_depois: { criados: criados, atualizados: atualizados, resolvidos_automaticamente: resolvidos, duplicados_resolvidos: duplicadosResolvidos },
        motivo: 'Avaliação do motor de alertas (Fase 6 v2.1).'
      });
    }
    return { criados: criados, atualizados: atualizados, resolvidos_automaticamente: resolvidos, duplicados_resolvidos: duplicadosResolvidos, avaliado_em: agora };
  }

  function _talvezAvaliar(sessao) {
    var cfg = _config();
    if (Date.now() - _num(cfg, CHAVE_ULTIMA_AVALIACAO) > INTERVALO_AVALIACAO_MS) {
      try {
        return avaliar(sessao);
      } catch (e) {
        // A listagem mostra os alertas já gravados mesmo se a
        // avaliação desta vez não completou.
        return null;
      }
    }
    return null;
  }

  function _alertasPublicos() {
    var linhas = OBRAFLOW.Db.lerTabela(TABELA_ALERTAS);
    linhas.sort(function (a, b) {
      var ea = PESO_ESTADO[String(a.estado)] || 0, eb = PESO_ESTADO[String(b.estado)] || 0;
      if (ea !== eb) return ea - eb;
      var pa = PESO_PRIORIDADE[String(a.prioridade)], pb = PESO_PRIORIDADE[String(b.prioridade)];
      pa = pa === undefined ? 9 : pa; pb = pb === undefined ? 9 : pb;
      if (pa !== pb) return pa - pb;
      return _ms(b.ultima_atualizacao) - _ms(a.ultima_atualizacao);
    });
    return linhas.map(function (a) {
      return {
        alerta_id: String(a.alerta_id),
        chave_deduplicacao: String(a.chave_deduplicacao || ''),
        categoria: String(a.categoria || ''),
        prioridade: String(a.prioridade || ''),
        titulo: String(a.titulo || ''),
        descricao: String(a.descricao || ''),
        modulo: String(a.modulo || ''),
        registro_id: String(a.registro_id || ''),
        estado: String(a.estado || ''),
        primeira_ocorrencia: _iso(a.primeira_ocorrencia),
        ultima_atualizacao: _iso(a.ultima_atualizacao)
      };
    });
  }

  function _configPublica(cfg) {
    var saida = {};
    CONFIG_PADRAO.forEach(function (item) { saida[item.parametro_chave] = _num(cfg, item.parametro_chave); });
    return saida;
  }

  // ---------------- operações públicas ----------------

  function listar(sessao) {
    _preparar();
    _talvezAvaliar(sessao);
    var cfg = _config();
    return {
      alertas: _alertasPublicos(),
      configuracoes: _configPublica(cfg),
      avaliado_em: _num(cfg, CHAVE_ULTIMA_AVALIACAO) ? new Date(_num(cfg, CHAVE_ULTIMA_AVALIACAO)) : null
    };
  }

  function avaliarAgora(sessao) {
    var resumo = avaliar(sessao);
    var cfg = _config();
    return {
      alertas: _alertasPublicos(),
      configuracoes: _configPublica(cfg),
      avaliado_em: resumo.avaliado_em,
      resumo: { criados: resumo.criados, atualizados: resumo.atualizados, resolvidos_automaticamente: resumo.resolvidos_automaticamente }
    };
  }

  function marcar(sessao, alertaId, novoEstado) {
    _preparar();
    if (['Visualizada', 'Resolvida'].indexOf(String(novoEstado)) === -1) {
      throw _erroValidacao('O estado do alerta deve ser "Visualizada" ou "Resolvida".', { campo: 'estado', valor: novoEstado });
    }
    var alerta = OBRAFLOW.Db.obterPorId(TABELA_ALERTAS, String(alertaId || ''));
    if (!alerta) throw _erroValidacao('Alerta não encontrado.', { campo: 'alerta_id', valor: alertaId });
    var agora = new Date();
    var patch = { estado: String(novoEstado), ultima_atualizacao: agora };
    if (String(novoEstado) === 'Resolvida') {
      patch.resolvido_por = sessao.usuario_id;
      patch.resolvido_em = agora;
    }
    OBRAFLOW.Db.atualizar(TABELA_ALERTAS, String(alerta.alerta_id), patch);
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'ALERTA_MARCADO',
      entidade: TABELA_ALERTAS, registro_id: String(alerta.alerta_id),
      valor_antes: { estado: String(alerta.estado || '') },
      valor_depois: { estado: String(novoEstado) },
      motivo: 'Estado do alerta alterado na Central de Alertas (Fase 6 v2.1).'
    });
    return { alerta_id: String(alerta.alerta_id), estado: String(novoEstado) };
  }

  function configurar(sessao, dados) {
    _preparar();
    if (!sessao || String(sessao.perfil_acesso || '') !== 'Proprietário') {
      throw OBRAFLOW.Util.criarErro('PERMISSAO', 'Só o Proprietário pode mudar os parâmetros de alerta.', {});
    }
    dados = dados || {};
    var alterados = {};
    CONFIG_PADRAO.forEach(function (item) {
      if (dados[item.parametro_chave] === undefined) return;
      var valor = Number(dados[item.parametro_chave]);
      if (!isFinite(valor) || valor < 0) {
        throw _erroValidacao('Parâmetro inválido: ' + item.parametro_chave + '.', { campo: item.parametro_chave, valor: dados[item.parametro_chave] });
      }
      _gravarConfig(item.parametro_chave, valor, sessao.usuario_id);
      alterados[item.parametro_chave] = valor;
    });
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'ALERTAS_CONFIGURACAO_ATUALIZADA',
      entidade: TABELA_CONFIG, registro_id: '',
      valor_depois: alterados,
      motivo: 'Parâmetros do Centro de Alertas atualizados pelo Proprietário (Fase 6 v2.1).'
    });
    var resumo = avaliar(sessao);
    var cfg = _config();
    return {
      configuracoes: _configPublica(cfg),
      alertas: _alertasPublicos(),
      avaliado_em: resumo.avaliado_em
    };
  }

  return {
    MODULO: MODULO,
    listar: listar,
    avaliarAgora: avaliarAgora,
    avaliar: avaliar,
    marcar: marcar,
    configurar: configurar
  };
})();

/**
 * Avaliação agendada (opcional): o gatilho temporal chama esta função.
 * Instalar uma única vez pelo editor com instalarGatilhoAlertas().
 */
function avaliarAlertasAgendado() {
  return OBRAFLOW.Alertas.avaliar(null);
}

function instalarGatilhoAlertas() {
  var existentes = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'avaliarAlertasAgendado';
  });
  if (existentes.length) return { ok: true, jaExistia: true };
  ScriptApp.newTrigger('avaliarAlertasAgendado').timeBased().everyHours(1).create();
  return { ok: true, jaExistia: false };
}
