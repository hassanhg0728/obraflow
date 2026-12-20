/**
 * ObraFlow — Calculos.gs
 *
 * Responsabilidade: cálculos do backend definidos na TAR-07 como funções puras.
 * Entrada explícita, resultado determinístico, sem escrita no banco, sem depender de
 * fórmulas do Sheets nem de cache do Excel.
 *
 * F01 implementa CB-01, CB-02, CB-05 e CB-17. Os demais CBs ficam registrados com
 * fase prevista e retornam NAO_IMPLEMENTADO até a fase correspondente.
 * F06 implementa o CB-03 (conversões compra/venda ↔ estoque com fatores
 * independentes do catálogo TAR-01); o CB-03 passa a ser exercido pela
 * F09 (Compras) sobre esta implementação.
 * F07 implementa o CB-23 (limite de crédito do cliente): a avaliação pura
 * exposição × limite; a F10 (Vendas) aplica a decisão com a alçada do
 * Proprietário (CB-24) na confirmação da venda a crédito.
 * F08 implementa o CB-07 (saldo de estoque por produto, só das
 * movimentações) e o CB-08 (saída por expedição/retirada: saldo
 * resultante e exigência de alçada quando a saída deixaria o saldo
 * negativo — decisão de Hassán de 2026-12-17; a F10/F11 aplicam a
 * alçada na confirmação/expedição). CMP/valorização (CB-10/11) seguem
 * atrás do gate TAR-04B.
 * F09 implementa, com o gate TAR-04B aprovado (Modelo A, 2026-12-17):
 * CB-13 (geração de contas a pagar proporcional ao recebido líquido,
 * parcelas com resíduo na última e vencimentos pela condição), CB-15
 * (saldo de conta com encargos dinâmicos CB-17 sobre o saldo em
 * aberto), CB-16 (status derivado de conta), CB-20 (status derivado
 * da baixa de pagamento; o recebimento consolida na F12), CB-10 (CMP
 * móvel na ordem do Kardex, com reset sinalizado em saldo anterior
 * negativo e premissa do estoque inicial sinalizada) e CB-11
 * (valorização = saldo × CMP, negativos expostos sem ajuste).
 * F10 implementa CB-04 (total do item de venda), CB-06 (total da
 * venda com rateio CB-05 do desconto comercial), CB-14 (geração de
 * contas a receber: conta da entrada + parcelas do saldo), CB-18
 * (recebido consolidado uniforme nas duas gerações TAR-06/ERP),
 * CB-19 (status financeiro derivado da venda) e a parte pura do
 * CB-24 (exigência de alçada de desconto; a aprovação com segregação
 * é aplicada por Permissoes.verificarAlcada, F03). O plano de
 * parcelas passa a reconhecer "30/60 dias" e "Cartão Nx" (condições
 * reais das vendas TAR-06).
 * F11 implementa CB-09 (retorno de entrega): a avaliação pura do
 * retorno físico comprovado — teto pelo expedido líquido da entrega
 * (saídas − retornos já registrados), quantidade de entrada
 * compensatória e saldo resultante. O retorno nunca apaga a saída
 * original nem inventa movimento: sem evento documentado (entrega
 * com saída registrada), não há retorno (PEN-T08-14).
 * F12 implementa CB-22 (inadimplência e vencidos): aging puro sobre
 * os saldos derivados pelo CB-15 — faixas a vencer e vencido
 * 1–30/31–60/61–90/>90 dias e percentual de inadimplência. Os
 * encargos seguem o CB-17/CB-15 (TAR04-P02: multa 2% + juros
 * 0,033%/dia, tetos 90d a pagar e 120d a receber).
 * F13 implementa CB-21 (fluxo de caixa): função pura sobre os
 * movimentos — entradas/saídas do período, fluxo líquido e acumulado
 * do período (que parte de zero na abertura do período). Fluxo NÃO é
 * saldo: nenhum saldo inicial é inventado e o resultado nunca é
 * apresentado como saldo de conta.
 * F16 implementa CB-12 (margem bruta) e CB-25 (indicadores e
 * resumos), com o gate TAR-04B liberado e migrado: a margem é
 * receita líquida de produtos − custo ao CMP vigente (CB-10, via
 * Compras.cmpValorProduto), calculada item a item pelo serviço
 * Relatorios; o CB-25 compõe indicadores derivados (ticket médio,
 * percentual recebido, fluxo líquido, saldos líquidos de contas)
 * somente de totais já recalculados pelos CBs donos — nenhum
 * indicador lê célula derivada nem inventa base.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Calculos = (function () {
  var PARAMETROS_ENCARGOS_PADRAO = {
    percentual_multa: 0.02,
    taxa_juros_diaria: 0.00033,
    teto_dias_pagar: 90,
    teto_dias_receber: 120
  };

  var REGISTRO = [
    { id: 'CB-01', nome: 'Total do item de compra', modulo: 'Compras', fase: 'F01', status: 'IMPLEMENTADO' },
    { id: 'CB-02', nome: 'Total da compra', modulo: 'Compras', fase: 'F01', status: 'IMPLEMENTADO' },
    { id: 'CB-03', nome: 'Conversão compra→estoque', modulo: 'Estoque/Compras', fase: 'F06', status: 'IMPLEMENTADO' },
    { id: 'CB-04', nome: 'Total do item de venda', modulo: 'Vendas', fase: 'F10', status: 'IMPLEMENTADO' },
    { id: 'CB-05', nome: 'Rateio do desconto comercial', modulo: 'Vendas', fase: 'F01', status: 'IMPLEMENTADO' },
    { id: 'CB-06', nome: 'Total da venda', modulo: 'Vendas', fase: 'F10', status: 'IMPLEMENTADO' },
    { id: 'CB-07', nome: 'Saldo de estoque por produto', modulo: 'Estoque', fase: 'F08', status: 'IMPLEMENTADO' },
    { id: 'CB-08', nome: 'Saída por expedição/retirada', modulo: 'Estoque/Vendas', fase: 'F08', status: 'IMPLEMENTADO' },
    { id: 'CB-09', nome: 'Retorno de entrega cancelada', modulo: 'Estoque/Entregas', fase: 'F11', status: 'IMPLEMENTADO' },
    { id: 'CB-10', nome: 'Custo médio ponderado (CMP)', modulo: 'Estoque', fase: 'F09', status: 'IMPLEMENTADO' },
    { id: 'CB-11', nome: 'Valorização do estoque', modulo: 'Estoque', fase: 'F09', status: 'IMPLEMENTADO' },
    { id: 'CB-12', nome: 'Margem bruta', modulo: 'Vendas/Relatórios', fase: 'F16', status: 'IMPLEMENTADO' },
    { id: 'CB-13', nome: 'Geração de contas a pagar', modulo: 'Financeiro', fase: 'F09', status: 'IMPLEMENTADO' },
    { id: 'CB-14', nome: 'Geração de contas a receber', modulo: 'Financeiro', fase: 'F10/F12', status: 'IMPLEMENTADO' },
    { id: 'CB-15', nome: 'Saldo de conta (pagar/receber)', modulo: 'Financeiro', fase: 'F09/F12', status: 'IMPLEMENTADO' },
    { id: 'CB-16', nome: 'Status derivado de conta', modulo: 'Financeiro', fase: 'F09/F12', status: 'IMPLEMENTADO' },
    { id: 'CB-17', nome: 'Juros e multa dinâmicos', modulo: 'Financeiro', fase: 'F01', status: 'IMPLEMENTADO' },
    { id: 'CB-18', nome: 'Recebido consolidado da venda', modulo: 'Financeiro/Vendas', fase: 'F10/F12', status: 'IMPLEMENTADO' },
    { id: 'CB-19', nome: 'Status financeiro da venda', modulo: 'Vendas', fase: 'F10', status: 'IMPLEMENTADO' },
    { id: 'CB-20', nome: 'Baixa de pagamento/recebimento', modulo: 'Financeiro/Caixa', fase: 'F09 (pagamento); F12 (recebimento)', status: 'IMPLEMENTADO' },
    { id: 'CB-21', nome: 'Fluxo de caixa', modulo: 'Financeiro', fase: 'F13', status: 'IMPLEMENTADO' },
    { id: 'CB-22', nome: 'Inadimplência e vencidos', modulo: 'Financeiro', fase: 'F12', status: 'IMPLEMENTADO' },
    { id: 'CB-23', nome: 'Limite de crédito do cliente', modulo: 'Clientes/Vendas', fase: 'F07', status: 'IMPLEMENTADO' },
    { id: 'CB-24', nome: 'Aprovações e alçadas', modulo: 'Vendas/Estoque', fase: 'F03/F10', status: 'IMPLEMENTADO' },
    { id: 'CB-25', nome: 'Indicadores e resumos', modulo: 'Relatórios', fase: 'F16', status: 'IMPLEMENTADO' },
    { id: 'CB-26', nome: 'Validações matemáticas de entrada', modulo: 'Todos', fase: 'Fases de domínio', status: 'NAO_IMPLEMENTADO' }
  ];

  function listarCalculos() {
    return OBRAFLOW.Util.clonarProfundo(REGISTRO);
  }

  function obterCalculo(idCalculo) {
    for (var i = 0; i < REGISTRO.length; i++) {
      if (REGISTRO[i].id === idCalculo) return OBRAFLOW.Util.clonarProfundo(REGISTRO[i]);
    }
    throw OBRAFLOW.Util.criarErro('NAO_ENCONTRADO', 'Cálculo não registrado: ' + idCalculo, { calculo: idCalculo });
  }

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _numero(entrada, campo, padrao) {
    if (!OBRAFLOW.Util.ehObjeto(entrada)) {
      throw _erroValidacao('A entrada do cálculo deve ser um objeto.', { campo: campo });
    }
    var valor = entrada[campo];
    if (valor === undefined || valor === null || valor === '') {
      if (padrao !== undefined) return padrao;
      throw _erroValidacao('O campo "' + campo + '" é obrigatório para o cálculo.', { campo: campo });
    }
    return OBRAFLOW.Util.numeroObrigatorio(valor, campo);
  }

  /**
   * CB-01 — Total do item de compra.
   * valor_total_item = ROUND(quantidade_pedida × custo_unitario − desconto_item, 2)
   * quantidade_estoque = quantidade_recebida × fator_conversao_compra_estoque
   */
  function calcularTotalItemCompra(entrada) {
    var quantidadePedida = _numero(entrada, 'quantidade_pedida');
    var quantidadeRecebida = _numero(entrada, 'quantidade_recebida', 0);
    var custoUnitario = _numero(entrada, 'custo_unitario');
    var descontoItem = _numero(entrada, 'desconto_item', 0);
    var fator = _numero(entrada, 'fator_conversao_compra_estoque', quantidadeRecebida > 0 ? undefined : 1);

    if (quantidadePedida <= 0) throw _erroValidacao('A quantidade pedida deve ser maior que zero.', { campo: 'quantidade_pedida', valor: quantidadePedida });
    if (quantidadeRecebida < 0 || quantidadeRecebida > quantidadePedida) {
      throw _erroValidacao('A quantidade recebida deve estar entre zero e a quantidade pedida.', { campo: 'quantidade_recebida', valor: quantidadeRecebida, quantidade_pedida: quantidadePedida });
    }
    if (custoUnitario <= 0) throw _erroValidacao('O custo unitário deve ser maior que zero.', { campo: 'custo_unitario', valor: custoUnitario });
    if (fator <= 0) throw _erroValidacao('O fator de conversão compra→estoque deve ser maior que zero.', { campo: 'fator_conversao_compra_estoque', valor: fator });

    var valorBrutoItem = OBRAFLOW.Util.round2(quantidadePedida * custoUnitario);
    var desconto = OBRAFLOW.Util.round2(descontoItem);
    if (desconto < 0) throw _erroValidacao('O desconto do item não pode ser negativo.', { campo: 'desconto_item', valor: descontoItem });
    if (desconto > valorBrutoItem) {
      throw _erroValidacao('O desconto do item não pode ser maior que o valor bruto do item.', { campo: 'desconto_item', desconto_item: desconto, valor_bruto_item: valorBrutoItem });
    }

    return {
      quantidade_pedida: quantidadePedida,
      quantidade_recebida: quantidadeRecebida,
      quantidade_pendente: OBRAFLOW.Util.roundQuantidade(quantidadePedida - quantidadeRecebida),
      custo_unitario: custoUnitario,
      fator_conversao_compra_estoque: fator,
      valor_bruto_item: valorBrutoItem,
      desconto_item: desconto,
      valor_total_item: OBRAFLOW.Util.round2(quantidadePedida * custoUnitario - desconto),
      quantidade_estoque: OBRAFLOW.Util.roundQuantidade(quantidadeRecebida * fator)
    };
  }

  /**
   * CB-02 — Total da compra.
   * valor_produtos = Σ ROUND(pedida × custo, 2); desconto = Σ desconto_item;
   * valor_total = ROUND(valor_produtos − desconto + frete, 2).
   */
  function calcularTotalCompra(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.itens)) {
      throw _erroValidacao('O cálculo da compra exige uma lista de itens.', { campo: 'itens' });
    }
    if (entrada.itens.length === 0) {
      throw _erroValidacao('A compra deve possuir ao menos um item.', { campo: 'itens' });
    }
    var frete = _numero(entrada, 'frete', 0);
    if (frete < 0) throw _erroValidacao('O frete não pode ser negativo.', { campo: 'frete', valor: frete });

    var itensCalculados = [];
    var valorProdutos = 0;
    var descontoTotal = 0;
    entrada.itens.forEach(function (item, indice) {
      var calculado = calcularTotalItemCompra(item);
      calculado.indice = indice;
      if (item.item_compra_id) calculado.item_compra_id = item.item_compra_id;
      if (item.produto_id) calculado.produto_id = item.produto_id;
      itensCalculados.push(calculado);
      valorProdutos += calculado.valor_bruto_item;
      descontoTotal += calculado.desconto_item;
    });

    valorProdutos = OBRAFLOW.Util.round2(valorProdutos);
    descontoTotal = OBRAFLOW.Util.round2(descontoTotal);
    return {
      itens: itensCalculados,
      valor_produtos: valorProdutos,
      desconto: descontoTotal,
      frete: OBRAFLOW.Util.round2(frete),
      valor_total: OBRAFLOW.Util.round2(valorProdutos - descontoTotal + frete)
    };
  }

  /**
   * CB-04 — Total do item de venda (TAR-07; F10).
   * valor_total_item = ROUND(quantidade × preco_unitario −
   * desconto_item, 2); quantidade_estoque = quantidade ×
   * fator_conversao_venda_estoque (CB-03, fator de venda — nunca o
   * de compra). Validações TAR-07: quantidade > 0; preço ≥ 0;
   * desconto ≤ bruto.
   */
  function calcularTotalItemVenda(entrada) {
    var quantidade = _numero(entrada, 'quantidade');
    var preco = _numero(entrada, 'preco_unitario');
    var descontoItem = _numero(entrada, 'desconto_item', 0);
    var fator = _numero(entrada, 'fator_conversao_venda_estoque', 1);

    if (!(quantidade > 0)) throw _erroValidacao('A quantidade do item de venda deve ser maior que zero.', { campo: 'quantidade', valor: quantidade });
    if (preco < 0) throw _erroValidacao('O preço unitário não pode ser negativo.', { campo: 'preco_unitario', valor: preco });
    if (fator <= 0) throw _erroValidacao('O fator de conversão venda→estoque deve ser maior que zero.', { campo: 'fator_conversao_venda_estoque', valor: fator });

    var valorBrutoItem = OBRAFLOW.Util.round2(quantidade * preco);
    var desconto = OBRAFLOW.Util.round2(descontoItem);
    if (desconto < 0) throw _erroValidacao('O desconto do item não pode ser negativo.', { campo: 'desconto_item', valor: descontoItem });
    if (desconto > valorBrutoItem) {
      throw _erroValidacao('O desconto do item não pode ser maior que o valor bruto do item.', { campo: 'desconto_item', desconto_item: desconto, valor_bruto_item: valorBrutoItem });
    }

    return {
      quantidade: quantidade,
      preco_unitario: preco,
      fator_conversao_venda_estoque: fator,
      valor_bruto_item: valorBrutoItem,
      desconto_item: desconto,
      valor_total_item: OBRAFLOW.Util.round2(quantidade * preco - desconto),
      quantidade_estoque: OBRAFLOW.Util.roundQuantidade(quantidade * fator)
    };
  }

  /**
   * CB-06 — Total da venda (TAR-07; F10).
   * valor_produtos = Σ ROUND(quantidade × preço, 2) (brutos, como no
   * CB-02); o desconto comercial total é rateado aos itens pelo
   * CB-05 (desconto = Σ desconto_item = desconto_total, ao centavo);
   * valor_total = ROUND(valor_produtos − desconto + frete, 2).
   * Sem desconto_total, usa o desconto_item informado por item.
   * Σ valor_total_item + frete = valor_total (o desconto nunca é
   * subtraído duas vezes).
   * entrada: { itens: [{quantidade, preco_unitario, desconto_item?,
   *            fator_conversao_venda_estoque?, item_venda_id?,
   *            produto_id?}], desconto_total?, frete? }.
   */
  function calcularTotalVenda(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.itens)) {
      throw _erroValidacao('O cálculo da venda exige uma lista de itens.', { campo: 'itens' });
    }
    if (entrada.itens.length === 0) {
      throw _erroValidacao('A venda deve possuir ao menos um item.', { campo: 'itens' });
    }
    var frete = _numero(entrada, 'frete', 0);
    if (frete < 0) throw _erroValidacao('O frete não pode ser negativo.', { campo: 'frete', valor: frete });

    var descontosPorIndice = null;
    if (entrada.desconto_total !== undefined && entrada.desconto_total !== null && entrada.desconto_total !== '') {
      var rateio = ratearDescontoComercial({
        desconto_total: _numero(entrada, 'desconto_total'),
        itens: entrada.itens.map(function (item) {
          return {
            item_venda_id: item.item_venda_id,
            produto_id: item.produto_id,
            quantidade: item.quantidade,
            preco_unitario: item.preco_unitario
          };
        })
      });
      descontosPorIndice = {};
      rateio.itens.forEach(function (ri) { descontosPorIndice[ri.indice] = ri.desconto_item; });
    }

    var itensCalculados = [];
    var valorProdutos = 0;
    var descontoTotal = 0;
    entrada.itens.forEach(function (item, indice) {
      var calculado = calcularTotalItemVenda({
        quantidade: item.quantidade,
        preco_unitario: item.preco_unitario,
        desconto_item: descontosPorIndice ? descontosPorIndice[indice] : (item.desconto_item === undefined ? 0 : item.desconto_item),
        fator_conversao_venda_estoque: item.fator_conversao_venda_estoque
      });
      calculado.indice = indice;
      if (item.item_venda_id) calculado.item_venda_id = item.item_venda_id;
      if (item.produto_id) calculado.produto_id = item.produto_id;
      itensCalculados.push(calculado);
      valorProdutos += calculado.valor_bruto_item;
      descontoTotal += calculado.desconto_item;
    });

    valorProdutos = OBRAFLOW.Util.round2(valorProdutos);
    descontoTotal = OBRAFLOW.Util.round2(descontoTotal);
    return {
      itens: itensCalculados,
      valor_produtos: valorProdutos,
      desconto: descontoTotal,
      frete: OBRAFLOW.Util.round2(frete),
      valor_total: OBRAFLOW.Util.round2(valorProdutos - descontoTotal + frete)
    };
  }

  function _brutoDoItemRateio(item, indice) {
    if (!OBRAFLOW.Util.ehObjeto(item)) {
      throw _erroValidacao('Cada item do rateio deve ser um objeto.', { campo: 'itens', indice: indice });
    }
    var bruto;
    if (item.valor_bruto_item !== undefined) bruto = _numero(item, 'valor_bruto_item');
    else if (item.bruto_item !== undefined) bruto = _numero(item, 'bruto_item');
    else if (item.valor_bruto !== undefined) bruto = _numero(item, 'valor_bruto');
    else {
      var quantidade = _numero(item, 'quantidade');
      var preco = _numero(item, 'preco_unitario');
      bruto = quantidade * preco;
    }
    bruto = OBRAFLOW.Util.round2(bruto);
    if (bruto < 0) throw _erroValidacao('O valor bruto do item não pode ser negativo.', { campo: 'valor_bruto_item', indice: indice, valor: bruto });
    return bruto;
  }

  function _centavos(valor) {
    return Math.round(OBRAFLOW.Util.round2(valor) * 100);
  }

  /**
   * CB-05 — Rateio do desconto comercial.
   * desconto_item = ROUND(desconto_total × bruto_item ÷ bruto_total, 2);
   * o resíduo de centavos é aplicado ao item de maior bruto, com proteções para
   * nunca gerar desconto negativo nem maior que o bruto do item.
   */
  function ratearDescontoComercial(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.itens)) {
      throw _erroValidacao('O rateio exige uma lista de itens.', { campo: 'itens' });
    }
    if (entrada.itens.length === 0) {
      throw _erroValidacao('O rateio exige ao menos um item.', { campo: 'itens' });
    }

    var descontoTotal = OBRAFLOW.Util.round2(_numero(entrada, 'desconto_total'));
    if (descontoTotal < 0) throw _erroValidacao('O desconto total não pode ser negativo.', { campo: 'desconto_total', valor: descontoTotal });

    var itens = entrada.itens.map(function (item, indice) {
      return {
        indice: indice,
        item_id: item.item_venda_id || item.item_id || item.item_compra_id || null,
        produto_id: item.produto_id || null,
        valor_bruto_item: _brutoDoItemRateio(item, indice)
      };
    });

    var brutoTotalCentavos = 0;
    itens.forEach(function (item) {
      item._bruto_centavos = _centavos(item.valor_bruto_item);
      brutoTotalCentavos += item._bruto_centavos;
    });

    var descontoCentavos = _centavos(descontoTotal);
    if (descontoCentavos > brutoTotalCentavos) {
      throw _erroValidacao('O desconto total não pode ser maior que o valor bruto total.', {
        campo: 'desconto_total',
        desconto_total: descontoTotal,
        valor_bruto_total: brutoTotalCentavos / 100
      });
    }

    if (brutoTotalCentavos === 0) {
      itens.forEach(function (item) { item._rateio_centavos = 0; });
    } else {
      itens.forEach(function (item) {
        item._rateio_centavos = Math.round(descontoCentavos * item._bruto_centavos / brutoTotalCentavos);
      });

      var soma = itens.reduce(function (acc, item) { return acc + item._rateio_centavos; }, 0);
      var residuo = descontoCentavos - soma;
      var ordenados = itens.slice().sort(function (a, b) {
        if (b._bruto_centavos !== a._bruto_centavos) return b._bruto_centavos - a._bruto_centavos;
        return a.indice - b.indice;
      });

      if (residuo !== 0) {
        var alvo = ordenados[0];
        alvo._rateio_centavos += residuo;
        residuo = descontoCentavos - itens.reduce(function (acc, item) { return acc + item._rateio_centavos; }, 0);
      }

      var violacao = itens.some(function (item) {
        return item._rateio_centavos < 0 || item._rateio_centavos > item._bruto_centavos;
      });

      if (residuo !== 0 || violacao) {
        // Salvaguarda para resíduo extremo (ex.: muitos itens iguais e desconto de
        // poucos centavos): o resíduo literal ao maior item poderia gerar desconto
        // negativo. Nesse caso, usa-se o método do maior resto, que preserva
        // Σ rateio = desconto_total, a não negatividade e o teto do bruto por item.
        var baseCentavos = 0;
        itens.forEach(function (item) {
          var quota = descontoCentavos * item._bruto_centavos / brutoTotalCentavos;
          item._rateio_centavos = Math.floor(quota);
          item._resto_quota = quota - item._rateio_centavos;
          baseCentavos += item._rateio_centavos;
        });
        var restante = descontoCentavos - baseCentavos;
        var porResto = itens.slice().sort(function (a, b) {
          if (b._resto_quota !== a._resto_quota) return b._resto_quota - a._resto_quota;
          if (b._bruto_centavos !== a._bruto_centavos) return b._bruto_centavos - a._bruto_centavos;
          return a.indice - b.indice;
        });
        for (var k = 0; k < restante; k++) {
          if (k >= porResto.length) {
            throw OBRAFLOW.Util.criarErro('ERRO_INTERNO', 'Não foi possível fechar o rateio do desconto ao centavo.', { restante_centavos: restante });
          }
          porResto[k]._rateio_centavos++;
        }
        residuo = descontoCentavos - itens.reduce(function (acc, item) { return acc + item._rateio_centavos; }, 0);
        if (residuo !== 0) {
          throw OBRAFLOW.Util.criarErro('ERRO_INTERNO', 'Não foi possível fechar o rateio do desconto ao centavo.', { residuo_centavos: residuo });
        }
      }
    }

    var somaFinalCentavos = 0;
    var itensSaida = itens.map(function (item) {
      somaFinalCentavos += item._rateio_centavos;
      var descontoItem = item._rateio_centavos / 100;
      return {
        indice: item.indice,
        item_id: item.item_id,
        produto_id: item.produto_id,
        valor_bruto_item: item.valor_bruto_item,
        desconto_item: descontoItem,
        valor_liquido_item: OBRAFLOW.Util.round2(item.valor_bruto_item - descontoItem)
      };
    });

    return {
      desconto_total: descontoTotal,
      valor_bruto_total: brutoTotalCentavos / 100,
      soma_rateio: somaFinalCentavos / 100,
      itens: itensSaida
    };
  }

  /**
   * CB-17 — Juros e multa dinâmicos.
   * multa = percentual_multa × valor vencido;
   * juros = taxa_juros_diaria × dias de atraso, limitado ao teto de dias.
   * Encargos são calculados em consulta/baixa e nunca armazenados como verdade.
   */
  function calcularEncargosDinamicos(entrada) {
    var valor = _numero(entrada, entrada.valor_vencido !== undefined ? 'valor_vencido' : 'valor');
    if (valor < 0) throw _erroValidacao('O valor vencido não pode ser negativo.', { campo: 'valor_vencido', valor: valor });

    var vencimento = OBRAFLOW.Util.normalizarData(entrada.data_vencimento, 'data_vencimento');
    var referencia = OBRAFLOW.Util.normalizarData(entrada.data_referencia, 'data_referencia');

    var percentualMulta = entrada.percentual_multa === undefined ? PARAMETROS_ENCARGOS_PADRAO.percentual_multa : _numero(entrada, 'percentual_multa');
    var taxaJurosDiaria = entrada.taxa_juros_diaria === undefined ? PARAMETROS_ENCARGOS_PADRAO.taxa_juros_diaria : _numero(entrada, 'taxa_juros_diaria');
    var tetoDias;
    if (entrada.teto_dias !== undefined) {
      tetoDias = _numero(entrada, 'teto_dias');
    } else if (String(entrada.tipo_conta || '').toUpperCase() === 'RECEBER') {
      tetoDias = PARAMETROS_ENCARGOS_PADRAO.teto_dias_receber;
    } else {
      tetoDias = PARAMETROS_ENCARGOS_PADRAO.teto_dias_pagar;
    }

    if (percentualMulta < 0) throw _erroValidacao('O percentual de multa não pode ser negativo.', { campo: 'percentual_multa', valor: percentualMulta });
    if (taxaJurosDiaria < 0) throw _erroValidacao('A taxa diária de juros não pode ser negativa.', { campo: 'taxa_juros_diaria', valor: taxaJurosDiaria });
    if (tetoDias < 0 || Math.floor(tetoDias) !== tetoDias) throw _erroValidacao('O teto de dias deve ser um inteiro maior ou igual a zero.', { campo: 'teto_dias', valor: tetoDias });

    var diasAtraso = Math.max(0, OBRAFLOW.Util.diferencaDias(vencimento, referencia));
    var diasJuros = Math.min(diasAtraso, tetoDias);
    var valorVencido = OBRAFLOW.Util.round2(valor);
    var multa = diasAtraso > 0 ? OBRAFLOW.Util.round2(valorVencido * percentualMulta) : 0;
    var juros = diasAtraso > 0 ? OBRAFLOW.Util.round2(valorVencido * taxaJurosDiaria * diasJuros) : 0;

    return {
      valor_vencido: valorVencido,
      data_vencimento: OBRAFLOW.Util.formatarDataIso(vencimento),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      dias_atraso: diasAtraso,
      dias_juros: diasJuros,
      multa: multa,
      juros: juros,
      valor_atualizado: OBRAFLOW.Util.round2(valorVencido + multa + juros),
      parametros: {
        percentual_multa: percentualMulta,
        taxa_juros_diaria: taxaJurosDiaria,
        teto_dias: tetoDias
      }
    };
  }

  /**
   * CB-03 — Conversões entre unidade de compra/venda e unidade de estoque.
   * Os fatores de compra e de venda são independentes (TAR-01): nunca se
   * assume fc = fv. Conversão para estoque multiplica pelo fator da
   * operação; a conversão inversa divide. Quantidades são arredondadas a
   * 6 casas (roundQuantidade), sem perda silenciosa de precisão inteira
   * nos casos exatos (ex.: PROD-000182, 2 milheiros × 1000 = 2000 un).
   * entrada: { quantidade, fator_conversao, direcao } com direcao em
   * COMPRA_PARA_ESTOQUE | ESTOQUE_PARA_COMPRA | VENDA_PARA_ESTOQUE |
   * ESTOQUE_PARA_VENDA. O campo do fator pode vir como
   * fator_conversao_compra_estoque ou fator_conversao_venda_estoque,
   * conforme a direção.
   */
  var DIRECOES_CONVERSAO = ['COMPRA_PARA_ESTOQUE', 'ESTOQUE_PARA_COMPRA', 'VENDA_PARA_ESTOQUE', 'ESTOQUE_PARA_VENDA'];

  function converterQuantidade(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada)) {
      throw _erroValidacao('A conversão exige um objeto de entrada.', { campo: 'entrada' });
    }
    var direcao = String(entrada.direcao || 'COMPRA_PARA_ESTOQUE').toUpperCase();
    if (DIRECOES_CONVERSAO.indexOf(direcao) === -1) {
      throw _erroValidacao('Direção de conversão inválida: ' + direcao, { campo: 'direcao', dominio: DIRECOES_CONVERSAO.slice() });
    }
    var quantidade = _numero(entrada, 'quantidade');
    if (quantidade < 0) {
      throw _erroValidacao('A quantidade convertida não pode ser negativa.', { campo: 'quantidade', valor: quantidade });
    }
    var campoFator = entrada.fator_conversao !== undefined ? 'fator_conversao'
      : (direcao.indexOf('VENDA') !== -1 ? 'fator_conversao_venda_estoque' : 'fator_conversao_compra_estoque');
    var fator = _numero(entrada, campoFator);
    if (!(fator > 0)) {
      throw _erroValidacao('O fator de conversão deve ser maior que zero.', { campo: campoFator, valor: fator });
    }
    var paraEstoque = direcao === 'COMPRA_PARA_ESTOQUE' || direcao === 'VENDA_PARA_ESTOQUE';
    var convertida = paraEstoque ? quantidade * fator : quantidade / fator;
    return {
      quantidade: quantidade,
      fator_conversao: fator,
      direcao: direcao,
      quantidade_convertida: OBRAFLOW.Util.roundQuantidade(convertida)
    };
  }

  function converterCompraParaEstoque(quantidade, fatorCompraEstoque) {
    return converterQuantidade({ quantidade: quantidade, fator_conversao_compra_estoque: fatorCompraEstoque, direcao: 'COMPRA_PARA_ESTOQUE' }).quantidade_convertida;
  }

  function converterEstoqueParaCompra(quantidade, fatorCompraEstoque) {
    return converterQuantidade({ quantidade: quantidade, fator_conversao_compra_estoque: fatorCompraEstoque, direcao: 'ESTOQUE_PARA_COMPRA' }).quantidade_convertida;
  }

  function converterVendaParaEstoque(quantidade, fatorVendaEstoque) {
    return converterQuantidade({ quantidade: quantidade, fator_conversao_venda_estoque: fatorVendaEstoque, direcao: 'VENDA_PARA_ESTOQUE' }).quantidade_convertida;
  }

  function converterEstoqueParaVenda(quantidade, fatorVendaEstoque) {
    return converterQuantidade({ quantidade: quantidade, fator_conversao_venda_estoque: fatorVendaEstoque, direcao: 'ESTOQUE_PARA_VENDA' }).quantidade_convertida;
  }

  /**
   * CB-23 — Limite de crédito do cliente (TAR-07; PEN-T08-15).
   * Função pura: compara a exposição atual do cliente (saldo em aberto
   * das contas a receber, calculado pelo serviço Clientes a partir das
   * contas e baixas confirmadas) somada ao valor da nova venda a crédito
   * com o limite cadastrado. Não decide a venda: devolve a avaliação
   * para a F10 aplicar a regra de Hassán (2026-12-17): acima do limite,
   * a venda a crédito só é confirmada com alçada do Proprietário
   * registrada em auditoria (CB-24); sem alçada, o backend bloqueia.
   * entrada: { limite_credito, exposicao_atual, valor_venda_credito }.
   */
  function avaliarLimiteCredito(entrada) {
    var limite = OBRAFLOW.Util.round2(_numero(entrada, 'limite_credito'));
    var exposicao = OBRAFLOW.Util.round2(_numero(entrada, 'exposicao_atual', 0));
    var valorVenda = OBRAFLOW.Util.round2(_numero(entrada, 'valor_venda_credito', 0));
    if (limite < 0) {
      throw _erroValidacao('O limite de crédito não pode ser negativo.', { campo: 'limite_credito', valor: limite });
    }
    if (exposicao < 0) {
      throw _erroValidacao('A exposição atual não pode ser negativa (saldo credor é crédito do cliente, não exposição negativa).', { campo: 'exposicao_atual', valor: exposicao });
    }
    if (valorVenda < 0) {
      throw _erroValidacao('O valor da venda a crédito não pode ser negativo.', { campo: 'valor_venda_credito', valor: valorVenda });
    }
    var projetada = OBRAFLOW.Util.round2(exposicao + valorVenda);
    var excedente = OBRAFLOW.Util.round2(Math.max(0, projetada - limite));
    return {
      limite_credito: limite,
      exposicao_atual: exposicao,
      valor_venda_credito: valorVenda,
      exposicao_projetada: projetada,
      disponivel_antes: OBRAFLOW.Util.round2(Math.max(0, limite - exposicao)),
      excedente: excedente,
      dentro_do_limite: excedente === 0,
      exige_alcada_proprietario: excedente > 0
    };
  }

  /**
   * CB-07 — Saldo de estoque por produto (TAR-02/TAR-07).
   * Função pura: saldo = Σ quantidade_entrada − Σ quantidade_saida das
   * movimentações do produto (unidade de estoque). Nenhum outro campo
   * (estoque_inicial_simulado, status financeiro etc.) entra no saldo:
   * o saldo nasce só de movimentação. Entrada: { movimentos: [...] }
   * com quantidade_entrada/quantidade_saida por movimento; um movimento
   * com entrada e saída simultâneas, ou com quantidade negativa, é
   * inválido (a natureza é XOR — TAR-02).
   */
  function calcularSaldoEstoque(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.movimentos)) {
      throw _erroValidacao('O cálculo de saldo exige a lista de movimentações do produto.', { campo: 'movimentos' });
    }
    var entradas = 0;
    var saidas = 0;
    entrada.movimentos.forEach(function (movimento, indice) {
      if (!OBRAFLOW.Util.ehObjeto(movimento)) {
        throw _erroValidacao('Cada movimentação deve ser um objeto.', { campo: 'movimentos', indice: indice });
      }
      var qEntrada = _numero(movimento, 'quantidade_entrada', 0);
      var qSaida = _numero(movimento, 'quantidade_saida', 0);
      if (qEntrada < 0 || qSaida < 0) {
        throw _erroValidacao('Quantidades de movimentação não podem ser negativas.', { campo: 'movimentos', indice: indice, quantidade_entrada: qEntrada, quantidade_saida: qSaida });
      }
      if (qEntrada > 0 && qSaida > 0) {
        throw _erroValidacao('Movimentação com entrada e saída simultâneas é inválida (natureza XOR).', { campo: 'movimentos', indice: indice });
      }
      entradas += qEntrada;
      saidas += qSaida;
    });
    var saldo = OBRAFLOW.Util.roundQuantidade(entradas - saidas);
    return {
      movimentos: entrada.movimentos.length,
      quantidade_entradas: OBRAFLOW.Util.roundQuantidade(entradas),
      quantidade_saidas: OBRAFLOW.Util.roundQuantidade(saidas),
      saldo: saldo,
      negativo: saldo < 0
    };
  }

  /**
   * CB-08 — Saída por expedição/retirada (TAR-07; F08, aplicado na
   * F10/F11). Função pura: dada a quantidade de saída já convertida
   * para a unidade de estoque (CB-03), devolve o saldo resultante e se
   * a saída exige alçada do Proprietário. Regra de Hassán
   * (2026-12-17): saída que deixaria o saldo negativo é bloqueada sem
   * alçada; com alçada, o movimento é registrado e o negativo fica
   * visível (nunca ajustado artificialmente). A função não registra
   * nada: quem decide e audita é o serviço Estoque.
   * entrada: { saldo_atual, quantidade_saida } (unidade de estoque).
   */
  function avaliarSaidaEstoque(entrada) {
    var saldoAtual = OBRAFLOW.Util.roundQuantidade(_numero(entrada, 'saldo_atual'));
    var quantidadeSaida = OBRAFLOW.Util.roundQuantidade(_numero(entrada, 'quantidade_saida'));
    if (!(quantidadeSaida > 0)) {
      throw _erroValidacao('A quantidade de saída deve ser maior que zero.', { campo: 'quantidade_saida', valor: quantidadeSaida });
    }
    var saldoResultante = OBRAFLOW.Util.roundQuantidade(saldoAtual - quantidadeSaida);
    var deficit = OBRAFLOW.Util.roundQuantidade(Math.max(0, -saldoResultante));
    return {
      saldo_atual: saldoAtual,
      quantidade_saida: quantidadeSaida,
      saldo_resultante: saldoResultante,
      fica_negativo: saldoResultante < 0,
      deficit: deficit,
      exige_alcada_proprietario: saldoResultante < 0
    };
  }

  /**
   * CB-09 — Retorno de entrega (TAR-07; F11). Função pura: avalia o
   * retorno físico comprovado de mercadoria expedida numa entrega.
   * O retorno é um movimento compensatório de ENTRADA vinculado à
   * saída original — nunca apaga nem edita a saída, e nunca existe
   * sem evento documentado: o teto é o expedido líquido da entrega
   * (Σ saídas da entrega − Σ retornos já registrados da entrega),
   * sempre em unidade de estoque. Sem saída registrada não há o que
   * retornar (retornavel = 0). entrada: { quantidade_saida_entrega,
   * quantidade_retornada_entrega?, quantidade_retorno, saldo_atual? }.
   */
  function calcularRetornoEntrega(entrada) {
    var saidaEntrega = OBRAFLOW.Util.roundQuantidade(_numero(entrada, 'quantidade_saida_entrega'));
    var retornadaEntrega = OBRAFLOW.Util.roundQuantidade(_numero(entrada, 'quantidade_retornada_entrega', 0));
    var quantidadeRetorno = OBRAFLOW.Util.roundQuantidade(_numero(entrada, 'quantidade_retorno'));
    if (saidaEntrega < 0) {
      throw _erroValidacao('A quantidade expedida da entrega não pode ser negativa.', { campo: 'quantidade_saida_entrega', valor: saidaEntrega });
    }
    if (retornadaEntrega < 0 || retornadaEntrega > saidaEntrega) {
      throw _erroValidacao('A quantidade já retornada deve estar entre zero e a quantidade expedida da entrega.',
        { campo: 'quantidade_retornada_entrega', valor: retornadaEntrega, quantidade_saida_entrega: saidaEntrega });
    }
    if (!(quantidadeRetorno > 0)) {
      throw _erroValidacao('A quantidade de retorno deve ser maior que zero.', { campo: 'quantidade_retorno', valor: quantidadeRetorno });
    }
    var retornavel = OBRAFLOW.Util.roundQuantidade(saidaEntrega - retornadaEntrega);
    var excede = quantidadeRetorno > retornavel;
    var resultado = {
      quantidade_saida_entrega: saidaEntrega,
      quantidade_retornada_entrega: retornadaEntrega,
      quantidade_retorno: quantidadeRetorno,
      quantidade_retornavel: retornavel,
      excede_retornavel: excede,
      quantidade_entrada_estoque: excede ? 0 : quantidadeRetorno,
      retornavel_apos: excede ? retornavel : OBRAFLOW.Util.roundQuantidade(retornavel - quantidadeRetorno),
      retorno_total: !excede && OBRAFLOW.Util.roundQuantidade(retornadaEntrega + quantidadeRetorno) === saidaEntrega
    };
    if (entrada && entrada.saldo_atual !== undefined && entrada.saldo_atual !== null && entrada.saldo_atual !== '') {
      var saldoAtual = OBRAFLOW.Util.roundQuantidade(_numero(entrada, 'saldo_atual'));
      resultado.saldo_atual = saldoAtual;
      resultado.saldo_resultante = OBRAFLOW.Util.roundQuantidade(saldoAtual + resultado.quantidade_entrada_estoque);
    }
    return resultado;
  }

  /**
   * Plano de parcelas derivado da descrição da condição de pagamento
   * (Condicoes_Pagamento não tem campos estruturados de dias — F02).
   * "À vista"/"PIX à vista" → [0]; "N dias" → [N]; "Parcelado 2x
   * (14/28 dias)" → [14, 28]; qualquer condição com dias entre
   * parênteses separados por "/" usa esses dias. F10 (condições
   * reais das vendas TAR-06): "30/60 dias" → [30, 60] e "30/60/90
   * dias" → [30, 60, 90] (lista com "/" sem parênteses); "Cartão 2x"
   * → [30, 60], "Cartão 3x" → [30, 60, 90], "Cartão 6x" → [30, 60,
   * 90, 120, 150, 180] (vencimentos conferidos nos dados TAR-06).
   * Condição não reconhecida é erro de validação, nunca um plano
   * inventado.
   */
  function planoParcelasCondicao(condicaoPagamento) {
    var texto = String(condicaoPagamento || '').trim();
    if (!texto) {
      throw _erroValidacao('A condição de pagamento é obrigatória para gerar as parcelas.', { campo: 'condicao_pagamento' });
    }
    var normalizado = OBRAFLOW.Util.normalizarTextoBusca(texto);
    if (normalizado === 'a vista' || normalizado.indexOf('a vista') !== -1 && normalizado.indexOf('parcelado') === -1) {
      return [0];
    }
    var parenteses = /\(([^)]*)\)/.exec(texto);
    if (parenteses) {
      var dias = parenteses[1].split('/').map(function (parte) {
        var m = /(\d+)/.exec(parte);
        return m ? parseInt(m[1], 10) : NaN;
      });
      if (dias.length && dias.every(function (d) { return isFinite(d) && d >= 0; })) {
        return dias;
      }
    }
    var lista = /^(\d+(?:\/\d+)+)\s*(?:dias?)?$/.exec(normalizado);
    if (lista) {
      return lista[1].split('/').map(function (parte) { return parseInt(parte, 10); });
    }
    var cartao = /cartao\s*(\d+)\s*x/.exec(normalizado);
    if (cartao) {
      var parcelasCartao = parseInt(cartao[1], 10);
      if (parcelasCartao >= 1 && parcelasCartao <= 24) {
        var planoCartao = [];
        for (var i = 1; i <= parcelasCartao; i++) planoCartao.push(i * 30);
        return planoCartao;
      }
    }
    var unico = /^(\d+)\s*dias?$/.exec(normalizado);
    if (unico) return [parseInt(unico[1], 10)];
    throw _erroValidacao('Condição de pagamento sem plano de parcelas reconhecido: ' + texto, { campo: 'condicao_pagamento', valor: texto });
  }

  function _somarDias(data, dias) {
    var base = OBRAFLOW.Util.normalizarData(data, 'data_emissao');
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dias);
  }

  /**
   * CB-13 — Geração de contas a pagar (TAR-04/TAR-07; F09).
   * Função pura. O valor faturado acumulado é proporcional ao
   * recebido líquido: faturado = valor_total × (líquido recebido
   * acumulado ÷ líquido total), com o frete acompanhando a proporção
   * (modelo TAR-04 das 15 compras parciais). Recebimento completo
   * fatura exatamente o valor_total. O delta faturado (acumulado −
   * já gerado) é dividido em parcelas iguais pela condição, com o
   * resíduo de centavos na última parcela; vencimento = emissão +
   * dias da parcela ("À vista" vence na emissão/recebimento).
   * entrada: { valor_total, liquido_total, liquido_recebido_acumulado,
   *            ja_faturado, condicao_pagamento, data_emissao }.
   */
  function gerarContasPagar(entrada) {
    var valorTotal = OBRAFLOW.Util.round2(_numero(entrada, 'valor_total'));
    var liquidoTotal = OBRAFLOW.Util.round2(_numero(entrada, 'liquido_total'));
    var liquidoRecebido = OBRAFLOW.Util.round2(_numero(entrada, 'liquido_recebido_acumulado', 0));
    var jaFaturado = OBRAFLOW.Util.round2(_numero(entrada, 'ja_faturado', 0));
    if (valorTotal < 0) throw _erroValidacao('O valor total da compra não pode ser negativo.', { campo: 'valor_total', valor: valorTotal });
    if (liquidoTotal < 0) throw _erroValidacao('O líquido total da compra não pode ser negativo.', { campo: 'liquido_total', valor: liquidoTotal });
    if (liquidoRecebido < 0) throw _erroValidacao('O líquido recebido não pode ser negativo.', { campo: 'liquido_recebido_acumulado', valor: liquidoRecebido });
    if (jaFaturado < 0) throw _erroValidacao('O valor já faturado não pode ser negativo.', { campo: 'ja_faturado', valor: jaFaturado });
    if (liquidoRecebido > liquidoTotal) {
      throw _erroValidacao('O líquido recebido acumulado excede o líquido total da compra.', { campo: 'liquido_recebido_acumulado', valor: liquidoRecebido, liquido_total: liquidoTotal });
    }
    var emissao = OBRAFLOW.Util.normalizarData(entrada.data_emissao, 'data_emissao');
    var plano = planoParcelasCondicao(entrada.condicao_pagamento);

    var faturadoAcumulado;
    if (liquidoTotal === 0 || liquidoRecebido >= liquidoTotal) {
      faturadoAcumulado = liquidoRecebido > 0 || liquidoTotal === 0 ? valorTotal : 0;
      if (liquidoRecebido === 0 && liquidoTotal > 0) faturadoAcumulado = 0;
    } else {
      faturadoAcumulado = OBRAFLOW.Util.round2(valorTotal * liquidoRecebido / liquidoTotal);
    }
    var delta = OBRAFLOW.Util.round2(faturadoAcumulado - jaFaturado);
    if (delta < 0) {
      throw _erroValidacao('O valor faturado acumulado é menor que o já gerado em contas: o recebimento não pode desfaturar contas emitidas.',
        { campo: 'ja_faturado', valor_faturado_acumulado: faturadoAcumulado, ja_faturado: jaFaturado });
    }
    var percentualRecebido = liquidoTotal > 0 ? OBRAFLOW.Util.roundCasas(liquidoRecebido / liquidoTotal * 100, 1) : 100;

    var parcelas = [];
    if (delta > 0) {
      var totalCentavos = _centavos(delta);
      var baseCentavos = Math.floor(totalCentavos / plano.length);
      plano.forEach(function (dias, indice) {
        var centavos = indice === plano.length - 1 ? totalCentavos - baseCentavos * (plano.length - 1) : baseCentavos;
        parcelas.push({
          numero: indice + 1,
          total_parcelas: plano.length,
          dias: dias,
          data_vencimento: OBRAFLOW.Util.formatarDataIso(_somarDias(emissao, dias)),
          valor: centavos / 100
        });
      });
    }
    return {
      valor_total: valorTotal,
      liquido_total: liquidoTotal,
      liquido_recebido_acumulado: liquidoRecebido,
      percentual_recebido: percentualRecebido,
      valor_faturado_acumulado: faturadoAcumulado,
      ja_faturado: jaFaturado,
      valor_faturado_delta: delta,
      condicao_pagamento: String(entrada.condicao_pagamento),
      data_emissao: OBRAFLOW.Util.formatarDataIso(emissao),
      parcelas: parcelas
    };
  }

  /**
   * CB-15 — Saldo de conta (pagar/receber) com encargos dinâmicos
   * (TAR04-P02; F09/F12). Função pura, cronológica: base =
   * valor_original − desconto. Os encargos (CB-17: multa 2% sobre o
   * saldo em aberto no vencimento; juros 0,033%/dia por trechos
   * entre baixas, teto 90 dias a pagar / 120 a receber) incidem
   * sobre o saldo em aberto ao longo do tempo e congelam na
   * quitação: quando Σ baixas ≥ base + encargos acumulados até a
   * baixa, a conta está quitada com esses encargos. Quitação
   * histórica (corte TAR-04/06, TAR04-P02): se Σ baixas ≥ base +
   * juros_gravado + multa_gravado, a conta está quitada com os
   * encargos gravados — o recálculo dinâmico nunca ressuscita uma
   * conta já paga. saldo = base + multa + juros − Σ baixas;
   * valor_atualizado = base + multa + juros. Saldo negativo é
   * exposto como crédito.
   * entrada: { valor_original, desconto,
   *            pagamentos: [{valor_pago, data_pagamento?}] ou
   *            total_pago, data_vencimento, data_referencia,
   *            tipo_conta: 'PAGAR'|'RECEBER', juros_gravado?,
   *            multa_gravado? }.
   * Baixa sem data_pagamento é tratada como feita até o vencimento.
   */
  function calcularSaldoConta(entrada) {
    var original = OBRAFLOW.Util.round2(_numero(entrada, 'valor_original'));
    var desconto = OBRAFLOW.Util.round2(_numero(entrada, 'desconto', 0));
    if (original < 0) throw _erroValidacao('O valor original da conta não pode ser negativo.', { campo: 'valor_original', valor: original });
    if (desconto < 0 || desconto > original) {
      throw _erroValidacao('O desconto da conta deve estar entre zero e o valor original.', { campo: 'desconto', valor: desconto, valor_original: original });
    }
    var vencimento = OBRAFLOW.Util.normalizarData(entrada.data_vencimento, 'data_vencimento');
    var referencia = OBRAFLOW.Util.normalizarData(entrada.data_referencia, 'data_referencia');
    var tipo = String(entrada.tipo_conta || 'PAGAR').toUpperCase();
    if (tipo !== 'PAGAR' && tipo !== 'RECEBER') {
      throw _erroValidacao('O tipo de conta deve ser PAGAR ou RECEBER.', { campo: 'tipo_conta', valor: entrada.tipo_conta });
    }
    var eventos = [];
    if (Array.isArray(entrada.pagamentos)) {
      entrada.pagamentos.forEach(function (pagamento, indice) {
        var valor = _numero(pagamento, 'valor_pago');
        if (!(valor > 0)) {
          throw _erroValidacao('Cada baixa deve ter valor maior que zero.', { campo: 'pagamentos', indice: indice, valor: valor });
        }
        eventos.push({
          valor: OBRAFLOW.Util.round2(valor),
          data: pagamento.data_pagamento ? OBRAFLOW.Util.normalizarData(pagamento.data_pagamento, 'data_pagamento') : vencimento,
          ordem: indice
        });
      });
    } else {
      var totalPago = OBRAFLOW.Util.round2(_numero(entrada, 'total_pago', 0));
      if (totalPago < 0) throw _erroValidacao('O total baixado não pode ser negativo.', { campo: 'total_pago', valor: totalPago });
      if (totalPago > 0) eventos.push({ valor: totalPago, data: vencimento, ordem: 0 });
    }
    eventos.sort(function (a, b) {
      return a.data.getTime() !== b.data.getTime() ? a.data.getTime() - b.data.getTime() : a.ordem - b.ordem;
    });
    var pago = OBRAFLOW.Util.round2(eventos.reduce(function (acc, e) { return acc + e.valor; }, 0));
    var base = OBRAFLOW.Util.round2(original - desconto);
    var saldoBase = OBRAFLOW.Util.round2(base - pago);
    var jurosGravado = OBRAFLOW.Util.round2(_numero(entrada, 'juros_gravado', 0));
    var multaGravado = OBRAFLOW.Util.round2(_numero(entrada, 'multa_gravado', 0));
    if (jurosGravado < 0 || multaGravado < 0) {
      throw _erroValidacao('Encargos gravados não podem ser negativos.', { campo: 'juros_gravado', valor: jurosGravado });
    }

    var percentualMulta = PARAMETROS_ENCARGOS_PADRAO.percentual_multa;
    var taxaJurosDiaria = PARAMETROS_ENCARGOS_PADRAO.taxa_juros_diaria;
    var tetoDias = tipo === 'RECEBER' ? PARAMETROS_ENCARGOS_PADRAO.teto_dias_receber : PARAMETROS_ENCARGOS_PADRAO.teto_dias_pagar;

    // Encargos dinâmicos acumulados até uma data, por trechos entre
    // baixas (o saldo em aberto de cada trecho é base − baixas até o
    // início do trecho; encargos não capitalizam).
    function encargosAte(dataLimite) {
      var saldoAberto = base;
      var cursor = vencimento;
      var diasUsados = 0;
      var jurosAcumulado = 0;
      var saldoNoVencimento = base;
      eventos.forEach(function (e) {
        if (e.data.getTime() <= vencimento.getTime()) saldoNoVencimento = OBRAFLOW.Util.round2(saldoNoVencimento - e.valor);
      });
      eventos.forEach(function (e) {
        if (e.data.getTime() <= vencimento.getTime()) { saldoAberto = OBRAFLOW.Util.round2(saldoAberto - e.valor); return; }
        if (e.data.getTime() > dataLimite.getTime()) return;
        var dias = Math.min(Math.max(0, OBRAFLOW.Util.diferencaDias(cursor, e.data)), tetoDias - diasUsados);
        if (saldoAberto > 0 && dias > 0) jurosAcumulado += saldoAberto * taxaJurosDiaria * dias;
        diasUsados += dias;
        cursor = e.data;
        saldoAberto = OBRAFLOW.Util.round2(saldoAberto - e.valor);
      });
      var diasFinal = Math.min(Math.max(0, OBRAFLOW.Util.diferencaDias(cursor, dataLimite)), tetoDias - diasUsados);
      if (saldoAberto > 0 && diasFinal > 0) jurosAcumulado += saldoAberto * taxaJurosDiaria * diasFinal;
      var atraso = OBRAFLOW.Util.diferencaDias(vencimento, dataLimite) > 0;
      return {
        multa: atraso && saldoNoVencimento > 0 ? OBRAFLOW.Util.round2(saldoNoVencimento * percentualMulta) : 0,
        juros: atraso ? OBRAFLOW.Util.round2(jurosAcumulado) : 0
      };
    }

    var multa;
    var juros;
    var diasAtraso;
    var quitada = false;
    var dataQuitacao = null;
    var acumulado = 0;
    for (var i = 0; i < eventos.length; i++) {
      acumulado = OBRAFLOW.Util.round2(acumulado + eventos[i].valor);
      var enc = encargosAte(eventos[i].data);
      if (acumulado >= OBRAFLOW.Util.round2(base + enc.multa + enc.juros)) {
        quitada = true;
        dataQuitacao = eventos[i].data;
        multa = enc.multa;
        juros = enc.juros;
        break;
      }
    }
    if (!quitada && pago >= OBRAFLOW.Util.round2(base + jurosGravado + multaGravado)) {
      // Quitação pelo corte histórico TAR-04/06 (encargos gravados).
      quitada = true;
      dataQuitacao = eventos.length ? eventos[eventos.length - 1].data : vencimento;
      multa = multaGravado;
      juros = jurosGravado;
    }
    if (!quitada) {
      var encargosRef = encargosAte(referencia);
      multa = encargosRef.multa;
      juros = encargosRef.juros;
      diasAtraso = Math.max(0, OBRAFLOW.Util.diferencaDias(vencimento, referencia));
    } else {
      diasAtraso = Math.max(0, OBRAFLOW.Util.diferencaDias(vencimento, dataQuitacao));
    }
    var saldo = OBRAFLOW.Util.round2(base + multa + juros - pago);
    if (saldo === 0) saldo = 0; // normaliza -0
    return {
      valor_original: original,
      desconto: desconto,
      valor_base: base,
      total_pago: pago,
      saldo_base: saldoBase,
      multa: multa,
      juros: juros,
      valor_atualizado: OBRAFLOW.Util.round2(base + multa + juros),
      saldo: saldo,
      credito: saldo < 0 ? OBRAFLOW.Util.round2(-saldo) : 0,
      data_vencimento: OBRAFLOW.Util.formatarDataIso(vencimento),
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      dias_atraso: diasAtraso,
      vencida: saldo > 0 && referencia.getTime() > vencimento.getTime()
    };
  }

  /**
   * CB-16 — Status derivado de conta (TAR-06/TAR-07; F09/F12).
   * Função pura de saldo + datas (nunca digitado): saldo ≤ 0 → Paga;
   * saldo > 0 e vencimento < referência → Vencida; baixado > 0 sem
   * vencer → Parcialmente paga; caso contrário → Pendente. Aceita o
   * resultado do CB-15 ou os campos brutos (recalcula o saldo).
   */
  function derivarStatusConta(entrada) {
    var calculo = entrada && entrada.saldo !== undefined && entrada.total_pago !== undefined
      ? entrada
      : calcularSaldoConta(entrada);
    var status;
    if (calculo.saldo <= 0) status = 'Paga';
    else if (calculo.vencida) status = 'Vencida';
    else if (calculo.total_pago > 0) status = 'Parcialmente paga';
    else status = 'Pendente';
    return {
      status_conta: status,
      saldo: calculo.saldo,
      total_pago: calculo.total_pago,
      valor_atualizado: calculo.valor_atualizado,
      multa: calculo.multa,
      juros: calculo.juros,
      dias_atraso: calculo.dias_atraso,
      vencida: calculo.vencida
    };
  }

  /**
   * CB-20 (parte pura) — Status derivado da baixa de pagamento
   * (F09; o recebimento consolida na F12). Baixa que zera o saldo:
   * "Pago com atraso" se a data do pagamento é posterior ao
   * vencimento, senão "Pago"; baixa parcial: "Pagamento parcial".
   * A baixa acima do saldo é bloqueada pelo serviço (fornecedor não
   * gera crédito automático — CB-15).
   */
  function derivarStatusPagamento(entrada) {
    var saldoAntes = OBRAFLOW.Util.round2(_numero(entrada, 'saldo_antes'));
    var valorPago = OBRAFLOW.Util.round2(_numero(entrada, 'valor_pago'));
    if (!(valorPago > 0)) throw _erroValidacao('O valor da baixa deve ser maior que zero.', { campo: 'valor_pago', valor: valorPago });
    if (valorPago > saldoAntes) {
      throw _erroValidacao('A baixa excede o saldo da conta: excesso para fornecedor é bloqueado (CB-15).',
        { campo: 'valor_pago', valor: valorPago, saldo_antes: saldoAntes });
    }
    var pagamento = OBRAFLOW.Util.normalizarData(entrada.data_pagamento, 'data_pagamento');
    var vencimento = OBRAFLOW.Util.normalizarData(entrada.data_vencimento, 'data_vencimento');
    var saldoApos = OBRAFLOW.Util.round2(saldoAntes - valorPago);
    var comAtraso = pagamento.getTime() > vencimento.getTime();
    return {
      saldo_antes: saldoAntes,
      valor_pago: valorPago,
      saldo_apos: saldoApos,
      com_atraso: comAtraso,
      status_pagamento: saldoApos === 0 ? (comAtraso ? 'Pago com atraso' : 'Pago') : 'Pagamento parcial'
    };
  }

  /**
   * CB-14 — Geração de contas a receber (TAR-06/TAR-07; F10).
   * Função pura. As contas cobrem o valor_total: a entrada vira uma
   * conta própria com vencimento na emissão (quitada pelo
   * recebimento da entrada na confirmação — TAR-06 PEN-02/ARQ-01
   * §9.1; Recebimentos exige conta_receber_id) e o saldo (total −
   * entrada) é dividido em parcelas iguais pela condição, com o
   * resíduo de centavos na última (mesma regra do CB-13). Venda à
   * vista (plano [0]) exige entrada integral: saldo a prazo com
   * condição à vista é contradição, não um plano inventado.
   * entrada: { valor_total, entrada, condicao_pagamento,
   *            data_emissao }.
   */
  function gerarContasReceber(entradaCalc) {
    var valorTotal = OBRAFLOW.Util.round2(_numero(entradaCalc, 'valor_total'));
    var entrada = OBRAFLOW.Util.round2(_numero(entradaCalc, 'entrada', 0));
    if (valorTotal < 0) throw _erroValidacao('O valor total da venda não pode ser negativo.', { campo: 'valor_total', valor: valorTotal });
    if (entrada < 0) throw _erroValidacao('A entrada não pode ser negativa.', { campo: 'entrada', valor: entrada });
    if (entrada > valorTotal) {
      throw _erroValidacao('A entrada não pode ser maior que o valor total da venda.', { campo: 'entrada', valor: entrada, valor_total: valorTotal });
    }
    var emissao = OBRAFLOW.Util.normalizarData(entradaCalc.data_emissao, 'data_emissao');
    var plano = planoParcelasCondicao(entradaCalc.condicao_pagamento);
    var saldo = OBRAFLOW.Util.round2(valorTotal - entrada);
    var aVista = plano.length === 1 && plano[0] === 0;
    if (aVista && saldo > 0) {
      throw _erroValidacao('Venda à vista exige o recebimento integral na confirmação (entrada = valor total). Para vender a prazo, informe uma condição com prazo.',
        { campo: 'entrada', valor: entrada, valor_total: valorTotal, condicao_pagamento: String(entradaCalc.condicao_pagamento) });
    }
    var parcelas = [];
    if (entrada > 0) {
      parcelas.push({
        tipo: 'ENTRADA',
        numero: 0,
        total_parcelas: 0,
        dias: 0,
        data_vencimento: OBRAFLOW.Util.formatarDataIso(emissao),
        valor: entrada
      });
    }
    if (saldo > 0) {
      var totalCentavos = _centavos(saldo);
      var baseCentavos = Math.floor(totalCentavos / plano.length);
      plano.forEach(function (dias, indice) {
        var centavos = indice === plano.length - 1 ? totalCentavos - baseCentavos * (plano.length - 1) : baseCentavos;
        parcelas.push({
          tipo: 'PARCELA',
          numero: indice + 1,
          total_parcelas: plano.length,
          dias: dias,
          data_vencimento: OBRAFLOW.Util.formatarDataIso(_somarDias(emissao, dias)),
          valor: centavos / 100
        });
      });
    }
    return {
      valor_total: valorTotal,
      entrada: entrada,
      saldo: saldo,
      a_vista: aVista,
      condicao_pagamento: String(entradaCalc.condicao_pagamento),
      data_emissao: OBRAFLOW.Util.formatarDataIso(emissao),
      parcelas: parcelas
    };
  }

  /**
   * CB-18 — Recebido consolidado da venda (TAR-06; F10).
   * Função pura e uniforme nas duas gerações:
   * recebido = (valor_total − Σ contas ativas) + Σ recebimentos
   * Confirmado. Na geração histórica TAR-06, (total − Σ contas) é a
   * entrada implícita das vendas parciais/à vista (sem registro de
   * recebimento na base); nas vendas do ERP a entrada tem conta e
   * recebimento próprios, e a parcela implícita é zero. Recebimentos
   * Estornados ficam fora; contas Canceladas ficam fora; venda
   * cancelada → recebido 0. saldo exibido tem mínimo 0; o excesso
   * sobre o total é crédito do cliente (TAR-06 PEN-05).
   * entrada: { valor_total, contas: [{valor_original,
   *            status_conta?}], recebimentos: [{valor_recebido,
   *            status_recebimento}], cancelada? }.
   */
  function calcularRecebidoConsolidado(entradaCalc) {
    var valorTotal = OBRAFLOW.Util.round2(_numero(entradaCalc, 'valor_total'));
    if (valorTotal < 0) throw _erroValidacao('O valor total da venda não pode ser negativo.', { campo: 'valor_total', valor: valorTotal });
    var cancelada = entradaCalc.cancelada === true;
    var somaContas = 0;
    (entradaCalc.contas || []).forEach(function (conta) {
      if (String(conta.status_conta || '') === 'Cancelada') return;
      somaContas += OBRAFLOW.Util.round2(_numero(conta, 'valor_original'));
    });
    somaContas = OBRAFLOW.Util.round2(somaContas);
    var confirmado = 0;
    (entradaCalc.recebimentos || []).forEach(function (recebimento) {
      if (String(recebimento.status_recebimento || '').toLowerCase().indexOf('confirm') !== 0) return;
      confirmado += OBRAFLOW.Util.round2(_numero(recebimento, 'valor_recebido'));
    });
    confirmado = OBRAFLOW.Util.round2(confirmado);
    var entradaImplicita = OBRAFLOW.Util.round2(valorTotal - somaContas);
    var recebido = cancelada ? 0 : OBRAFLOW.Util.round2(entradaImplicita + confirmado);
    // Cancelada não tem saldo a receber: as contas foram canceladas
    // (ou nunca existiram, na geração histórica) e nada é devido.
    var saldo = cancelada ? 0 : OBRAFLOW.Util.round2(valorTotal - recebido);
    return {
      valor_total: valorTotal,
      soma_contas: somaContas,
      entrada_implicita: cancelada ? 0 : entradaImplicita,
      recebido_confirmado: confirmado,
      recebido_consolidado: recebido,
      saldo: saldo > 0 ? saldo : 0,
      saldo_bruto: saldo,
      excesso_credito: saldo < 0 ? OBRAFLOW.Util.round2(-saldo) : 0,
      cancelada: cancelada
    };
  }

  /**
   * CB-19 — Status financeiro da venda (TAR-06; F10). Derivado,
   * nunca digitado: Cancelada (ato registrado) prevalece; saldo ≤ 0
   * → Paga; recebido > 0 com saldo > 0 → Parcialmente paga;
   * recebido = 0 → Pendente. Aceita o resultado do CB-18 ou os
   * campos brutos (recalcula o consolidado).
   */
  function derivarStatusVenda(entradaCalc) {
    var consolidado = entradaCalc && entradaCalc.recebido_consolidado !== undefined
      ? entradaCalc
      : calcularRecebidoConsolidado(entradaCalc || {});
    var status;
    if (consolidado.cancelada) status = 'Cancelada';
    else if (consolidado.saldo_bruto <= 0) status = 'Paga';
    else if (consolidado.recebido_consolidado > 0) status = 'Parcialmente paga';
    else status = 'Pendente';
    return {
      status_venda: status,
      valor_total: consolidado.valor_total,
      recebido_consolidado: consolidado.recebido_consolidado,
      saldo: consolidado.saldo,
      excesso_credito: consolidado.excesso_credito
    };
  }

  /**
   * CB-24 (parte pura) — Exigência de alçada de desconto (TAR-05
   * CFG-0011; F03/F10): desconto percentual sobre o valor dos
   * produtos acima do limite configurado exige aprovação. A
   * aprovação em si (aprovador com "aprovar" no módulo e segregação
   * criador ≠ aprovador; alçadas de crédito/estoque só do
   * Proprietário) é aplicada por Permissoes.verificarAlcada e pelos
   * serviços de domínio — esta função só decide a exigência.
   * entrada: { desconto, valor_produtos, limite_pct? } ou
   *          { desconto_pct, limite_pct? }.
   */
  function avaliarAlcadaDesconto(entradaCalc) {
    var limite = entradaCalc && entradaCalc.limite_pct !== undefined
      ? _numero(entradaCalc, 'limite_pct')
      : 10;
    if (limite < 0) throw _erroValidacao('O limite de alçada não pode ser negativo.', { campo: 'limite_pct', valor: limite });
    var pct;
    if (entradaCalc && entradaCalc.desconto_pct !== undefined) {
      pct = _numero(entradaCalc, 'desconto_pct');
    } else {
      var desconto = OBRAFLOW.Util.round2(_numero(entradaCalc, 'desconto'));
      var produtos = OBRAFLOW.Util.round2(_numero(entradaCalc, 'valor_produtos'));
      if (desconto < 0) throw _erroValidacao('O desconto não pode ser negativo.', { campo: 'desconto', valor: desconto });
      if (produtos < 0) throw _erroValidacao('O valor dos produtos não pode ser negativo.', { campo: 'valor_produtos', valor: produtos });
      pct = produtos > 0 ? OBRAFLOW.Util.roundCasas(desconto / produtos * 100, 4) : 0;
    }
    if (pct < 0) throw _erroValidacao('O percentual de desconto não pode ser negativo.', { campo: 'desconto_pct', valor: pct });
    return {
      desconto_pct: pct,
      limite_pct: limite,
      exige_aprovacao: pct > limite
    };
  }

  /**
   * CB-10 — Custo médio ponderado (CMP) móvel (TAR-04B/08b; F09).
   * Função pura processada na ordem do Kardex recebida: entrada com
   * saldo anterior > 0 → CMP = (saldo × CMP + qtd × custo) ÷ (saldo
   * + qtd); saldo anterior < 0 → CMP = custo da entrada com reset
   * sinalizado (RESET_CMP_SALDO_NEGATIVO); saldo zero → CMP = custo
   * da entrada (degeneração da média, sem reset). Saídas não alteram
   * o CMP. Movimentos ESTOQUE_INICIAL entram ao CMP inicial (custo de
   * referência do catálogo convertido, premissa sinalizada
   * PREMISSA_REFERENCIA_CATALOGO_TAR01 — nunca custo histórico
   * comprovado). Entrada sem custo informado (ex.: ajuste de
   * inventário) entra ao CMP vigente. custo_entrada é por unidade de
   * estoque (custo_unitario ÷ fator_conversao da compra).
   * entrada: { cmp_inicial, movimentos: [{ quantidade_entrada,
   *            quantidade_saida, custo_entrada?, tipo_movimentacao? }] }.
   */
  function calcularCmp(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.movimentos)) {
      throw _erroValidacao('O cálculo do CMP exige a lista de movimentações em ordem de Kardex.', { campo: 'movimentos' });
    }
    var cmpInicial = _numero(entrada, 'cmp_inicial');
    if (!(cmpInicial > 0)) throw _erroValidacao('O CMP inicial (referência do catálogo) deve ser maior que zero.', { campo: 'cmp_inicial', valor: cmpInicial });
    var cmp = cmpInicial;
    var saldo = 0;
    var resets = 0;
    var qtdInicial = 0;
    var valorInicial = 0;
    var qtdEntradas = 0;
    var valorEntradas = 0;
    var qtdSaidas = 0;
    var valorSaidas = 0;
    var detalhes = [];
    entrada.movimentos.forEach(function (movimento, indice) {
      if (!OBRAFLOW.Util.ehObjeto(movimento)) {
        throw _erroValidacao('Cada movimentação deve ser um objeto.', { campo: 'movimentos', indice: indice });
      }
      var qEntrada = _numero(movimento, 'quantidade_entrada', 0);
      var qSaida = _numero(movimento, 'quantidade_saida', 0);
      if (qEntrada < 0 || qSaida < 0) {
        throw _erroValidacao('Quantidades de movimentação não podem ser negativas.', { campo: 'movimentos', indice: indice });
      }
      if (qEntrada > 0 && qSaida > 0) {
        throw _erroValidacao('Movimentação com entrada e saída simultâneas é inválida (natureza XOR).', { campo: 'movimentos', indice: indice });
      }
      var sinalizacao = '';
      var custoEntrada = null;
      if (qEntrada > 0) {
        if (String(movimento.tipo_movimentacao || '') === 'ESTOQUE_INICIAL') {
          custoEntrada = cmp;
          sinalizacao = 'PREMISSA_REFERENCIA_CATALOGO_TAR01';
          qtdInicial = OBRAFLOW.Util.roundQuantidade(qtdInicial + qEntrada);
          valorInicial = OBRAFLOW.Util.round2(valorInicial + qEntrada * cmp);
          saldo = OBRAFLOW.Util.roundQuantidade(saldo + qEntrada);
        } else {
          custoEntrada = movimento.custo_entrada === undefined || movimento.custo_entrada === null
            ? cmp
            : _numero(movimento, 'custo_entrada');
          if (!(custoEntrada > 0)) {
            throw _erroValidacao('O custo de entrada deve ser maior que zero.', { campo: 'custo_entrada', indice: indice, valor: custoEntrada });
          }
          if (saldo > 0) {
            cmp = (saldo * cmp + qEntrada * custoEntrada) / (saldo + qEntrada);
          } else if (saldo < 0) {
            cmp = custoEntrada;
            resets++;
            sinalizacao = 'RESET_CMP_SALDO_NEGATIVO';
          } else {
            cmp = custoEntrada;
          }
          qtdEntradas = OBRAFLOW.Util.roundQuantidade(qtdEntradas + qEntrada);
          valorEntradas = OBRAFLOW.Util.round2(valorEntradas + qEntrada * custoEntrada);
          saldo = OBRAFLOW.Util.roundQuantidade(saldo + qEntrada);
        }
      }
      if (qSaida > 0) {
        valorSaidas = OBRAFLOW.Util.round2(valorSaidas + qSaida * cmp);
        qtdSaidas = OBRAFLOW.Util.roundQuantidade(qtdSaidas + qSaida);
        saldo = OBRAFLOW.Util.roundQuantidade(saldo - qSaida);
      }
      detalhes.push({
        indice: indice,
        movimentacao_id: movimento.movimentacao_id || null,
        tipo_movimentacao: movimento.tipo_movimentacao || null,
        quantidade_entrada: qEntrada,
        custo_entrada: custoEntrada === null ? null : OBRAFLOW.Util.roundCasas(custoEntrada, 6),
        quantidade_saida: qSaida,
        cmp_apos_movimento: OBRAFLOW.Util.roundCasas(cmp, 6),
        saldo_apos: saldo,
        valor_saldo: OBRAFLOW.Util.round2(saldo * cmp),
        sinalizacao: sinalizacao
      });
    });
    return {
      cmp_inicial: OBRAFLOW.Util.roundCasas(cmpInicial, 6),
      origem_custo_inicial: 'PREMISSA_REFERENCIA_CATALOGO_TAR01',
      cmp_final: OBRAFLOW.Util.roundCasas(cmp, 6),
      // CMP sem arredondar para valorizar (o 08b TAR-04B valoriza com
      // o CMP preciso e só arredonda o valor final ao centavo;
      // multiplicar pelo CMP de 6 casas desloca centavos).
      cmp_final_preciso: cmp,
      saldo_final: saldo,
      valor_final: OBRAFLOW.Util.round2(saldo * cmp),
      resets_cmp: resets,
      quantidade_inicial: qtdInicial,
      valor_inicial: valorInicial,
      quantidade_entradas: qtdEntradas,
      valor_entradas: valorEntradas,
      quantidade_saidas: qtdSaidas,
      valor_saidas: valorSaidas,
      movimentos: detalhes
    };
  }

  /**
   * CB-11 — Valorização do estoque (TAR-04B/08b; F09, relatórios na
   * F16). Função pura: valor por produto = saldo × CMP vigente
   * (arredondado ao centavo por produto; totais são somas dos valores
   * por produto). Saldos negativos são valorizados ao CMP e
   * expostos, nunca ajustados artificialmente. A premissa do custo
   * inicial (referência do catálogo TAR-01) é declarada no resultado.
   * entrada: { itens: [{ produto_id, saldo, cmp }] }.
   */
  function valorizarEstoque(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.itens)) {
      throw _erroValidacao('A valorização exige a lista de produtos com saldo e CMP.', { campo: 'itens' });
    }
    var itens = [];
    var total = 0;
    var totalNegativos = 0;
    var negativos = [];
    entrada.itens.forEach(function (item, indice) {
      if (!OBRAFLOW.Util.ehObjeto(item)) {
        throw _erroValidacao('Cada item da valorização deve ser um objeto.', { campo: 'itens', indice: indice });
      }
      var saldo = OBRAFLOW.Util.roundQuantidade(_numero(item, 'saldo'));
      var cmp = _numero(item, 'cmp');
      if (!(cmp > 0)) throw _erroValidacao('O CMP do produto deve ser maior que zero.', { campo: 'cmp', indice: indice, valor: cmp });
      var valor = OBRAFLOW.Util.round2(saldo * cmp);
      total = OBRAFLOW.Util.round2(total + valor);
      if (saldo < 0) {
        totalNegativos = OBRAFLOW.Util.round2(totalNegativos + valor);
        negativos.push({ produto_id: item.produto_id || null, saldo: saldo, cmp: OBRAFLOW.Util.roundCasas(cmp, 6), valor: valor });
      }
      itens.push({
        produto_id: item.produto_id || null,
        saldo: saldo,
        cmp: OBRAFLOW.Util.roundCasas(cmp, 6),
        valor: valor
      });
    });
    return {
      itens: itens,
      valor_total: total,
      produtos_negativos: negativos.length,
      valor_negativos: totalNegativos,
      negativos: negativos,
      origem_custo_inicial: 'PREMISSA_REFERENCIA_CATALOGO_TAR01',
      aviso: 'Estoque inicial valorizado à referência do catálogo TAR-01 convertida (premissa de simulação sinalizada); entradas de compra ao custo regenerado TAR-04B.'
    };
  }

  /**
   * CB-22 — Inadimplência e vencidos / aging (TAR-07; F12). Função pura:
   * recebe as contas em aberto já com o saldo derivado (CB-15) e a data
   * de referência e distribui o saldo positivo pelas faixas de
   * vencimento: A_VENCER (vencimento >= referência), VENCIDO_1_30,
   * VENCIDO_31_60, VENCIDO_61_90 e VENCIDO_ACIMA_90 (dias de atraso =
   * referência − vencimento). Contas com saldo <= 0 não entram.
   * percentual_inadimplencia = vencido / aberto (0 quando não há aberto).
   * entrada: { contas: [{ saldo, data_vencimento }], data_referencia }.
   */
  function calcularInadimplencia(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.contas)) {
      throw _erroValidacao('O CB-22 exige a lista de contas em aberto.', { campo: 'contas' });
    }
    var referencia = OBRAFLOW.Util.normalizarData(entrada.data_referencia, 'data_referencia');
    var faixas = {
      A_VENCER: { quantidade: 0, valor: 0 },
      VENCIDO_1_30: { quantidade: 0, valor: 0 },
      VENCIDO_31_60: { quantidade: 0, valor: 0 },
      VENCIDO_61_90: { quantidade: 0, valor: 0 },
      VENCIDO_ACIMA_90: { quantidade: 0, valor: 0 }
    };
    var totalAberto = 0;
    var totalVencido = 0;
    var quantidadeAberta = 0;
    var quantidadeVencida = 0;
    entrada.contas.forEach(function (conta, indice) {
      var saldo = OBRAFLOW.Util.round2(_numero(conta, 'saldo', 0));
      if (saldo <= 0) return;
      var vencimento = OBRAFLOW.Util.normalizarData(conta.data_vencimento, 'data_vencimento');
      var dias = OBRAFLOW.Util.diferencaDias(vencimento, referencia);
      var faixa = dias <= 0 ? 'A_VENCER' : (dias <= 30 ? 'VENCIDO_1_30' : (dias <= 60 ? 'VENCIDO_31_60' : (dias <= 90 ? 'VENCIDO_61_90' : 'VENCIDO_ACIMA_90')));
      faixas[faixa].quantidade++;
      faixas[faixa].valor = OBRAFLOW.Util.round2(faixas[faixa].valor + saldo);
      totalAberto = OBRAFLOW.Util.round2(totalAberto + saldo);
      quantidadeAberta++;
      if (dias > 0) {
        totalVencido = OBRAFLOW.Util.round2(totalVencido + saldo);
        quantidadeVencida++;
      }
      return indice;
    });
    return {
      data_referencia: OBRAFLOW.Util.formatarDataIso(referencia),
      total_aberto: totalAberto,
      total_vencido: totalVencido,
      quantidade_abertas: quantidadeAberta,
      quantidade_vencidas: quantidadeVencida,
      percentual_inadimplencia: totalAberto > 0 ? OBRAFLOW.Util.roundCasas(totalVencido / totalAberto * 100, 2) : 0,
      faixas: faixas
    };
  }

  /**
   * CB-21 — Fluxo de caixa (TAR-07; F13). Função pura: recebe os
   * movimentos de caixa e o período [data_inicio, data_fim] (inclusivo)
   * e soma entradas/saídas SOMENTE dos movimentos Confirmada dentro do
   * período (movimentos com outro status — ex.: Estornada — são
   * contados à parte, nunca somados). Devolve os totais do período, o
   * detalhamento por origem e a série diária com o acumulado DO
   * PERÍODO, que parte de zero na abertura do período.
   *
   * Fluxo ≠ saldo: nenhum saldo inicial é inventado ou lido; o
   * acumulado é a soma corrida do fluxo do período e NUNCA deve ser
   * apresentado como saldo de conta (o saldo gravado de cada
   * movimento é conferido à parte, na validação histórica da F13).
   * entrada: { movimentos: [{ data_movimentacao, valor_entrada,
   * valor_saida, status_movimentacao, origem_movimentacao }],
   * data_inicio, data_fim }.
   */
  function calcularFluxoCaixa(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.movimentos)) {
      throw _erroValidacao('O CB-21 exige a lista de movimentos de caixa.', { campo: 'movimentos' });
    }
    var inicio = OBRAFLOW.Util.normalizarData(entrada.data_inicio, 'data_inicio');
    var fim = OBRAFLOW.Util.normalizarData(entrada.data_fim, 'data_fim');
    if (fim.getTime() < inicio.getTime()) {
      throw _erroValidacao('A data final do período não pode ser anterior à inicial.', { campo: 'data_fim' });
    }
    var entradas = 0;
    var saidas = 0;
    var quantidade = 0;
    var excluidosStatus = 0;
    var foraPeriodo = 0;
    var porOrigem = {};
    var porDia = {};
    entrada.movimentos.forEach(function (movimento) {
      if (String(movimento.status_movimentacao || '') !== 'Confirmada') { excluidosStatus++; return; }
      var data = OBRAFLOW.Util.normalizarData(movimento.data_movimentacao, 'data_movimentacao');
      if (data.getTime() < inicio.getTime() || data.getTime() > fim.getTime()) { foraPeriodo++; return; }
      var valorEntrada = OBRAFLOW.Util.round2(_numero(movimento, 'valor_entrada', 0));
      var valorSaida = OBRAFLOW.Util.round2(_numero(movimento, 'valor_saida', 0));
      if (valorEntrada < 0 || valorSaida < 0) {
        throw _erroValidacao('Valores de entrada/saída do caixa não podem ser negativos.', { campo: 'valor_entrada', valor_entrada: valorEntrada, valor_saida: valorSaida });
      }
      if (valorEntrada > 0 && valorSaida > 0) {
        throw _erroValidacao('Um movimento de caixa não pode ter entrada e saída ao mesmo tempo.', { campo: 'valor_saida' });
      }
      entradas = OBRAFLOW.Util.round2(entradas + valorEntrada);
      saidas = OBRAFLOW.Util.round2(saidas + valorSaida);
      quantidade++;
      var origem = String(movimento.origem_movimentacao || 'SEM_ORIGEM');
      porOrigem[origem] = porOrigem[origem] || { quantidade: 0, entradas: 0, saidas: 0, liquido: 0 };
      porOrigem[origem].quantidade++;
      porOrigem[origem].entradas = OBRAFLOW.Util.round2(porOrigem[origem].entradas + valorEntrada);
      porOrigem[origem].saidas = OBRAFLOW.Util.round2(porOrigem[origem].saidas + valorSaida);
      porOrigem[origem].liquido = OBRAFLOW.Util.round2(porOrigem[origem].entradas - porOrigem[origem].saidas);
      var dia = OBRAFLOW.Util.formatarDataIso(data);
      porDia[dia] = porDia[dia] || { data: dia, quantidade: 0, entradas: 0, saidas: 0, liquido: 0 };
      porDia[dia].quantidade++;
      porDia[dia].entradas = OBRAFLOW.Util.round2(porDia[dia].entradas + valorEntrada);
      porDia[dia].saidas = OBRAFLOW.Util.round2(porDia[dia].saidas + valorSaida);
      porDia[dia].liquido = OBRAFLOW.Util.round2(porDia[dia].entradas - porDia[dia].saidas);
    });
    var acumulado = 0;
    var serie = Object.keys(porDia).sort().map(function (dia) {
      var item = porDia[dia];
      acumulado = OBRAFLOW.Util.round2(acumulado + item.liquido);
      item.acumulado_periodo = acumulado;
      return item;
    });
    return {
      data_inicio: OBRAFLOW.Util.formatarDataIso(inicio),
      data_fim: OBRAFLOW.Util.formatarDataIso(fim),
      entradas: entradas,
      saidas: saidas,
      fluxo_liquido: OBRAFLOW.Util.round2(entradas - saidas),
      quantidade_movimentos: quantidade,
      movimentos_excluidos_status: excluidosStatus,
      movimentos_fora_periodo: foraPeriodo,
      por_origem: porOrigem,
      por_dia: serie,
      fluxo_acumulado_final: acumulado,
      saldo_inicial: null,
      aviso: 'Fluxo do período (CB-21): o acumulado parte de zero na abertura do período e NÃO é saldo de conta; nenhum saldo inicial foi inventado.'
    };
  }

  /**
   * CB-12 — Margem bruta (TAR-07; F16, gate TAR-04B liberado).
   * Função pura: margem = receita líquida de produtos − custo das
   * mercadorias. A receita de cada item é o valor líquido do item de
   * venda (CB-04: quantidade × preço − desconto do item; o frete da
   * venda NÃO entra — frete é receita de entrega, não de produto) e
   * o custo é quantidade em estoque × CMP vigente do produto
   * (CB-10, via Compras.cmpValorProduto na F09). Quem monta os
   * itens é o serviço Relatorios; aqui só se soma, ao centavo, e se
   * deriva o percentual (0 quando não há receita). Item com receita
   * ou custo negativo é inválido.
   * entrada: { itens: [{ receita, custo, produto_id?, venda_id?,
   *            item_venda_id? }] }.
   */
  function calcularMargemBruta(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada) || !Array.isArray(entrada.itens)) {
      throw _erroValidacao('O CB-12 exige a lista de itens com receita e custo.', { campo: 'itens' });
    }
    var receita = 0;
    var custo = 0;
    var itens = entrada.itens.map(function (item, indice) {
      if (!OBRAFLOW.Util.ehObjeto(item)) {
        throw _erroValidacao('Cada item da margem deve ser um objeto.', { campo: 'itens', indice: indice });
      }
      var r = OBRAFLOW.Util.round2(_numero(item, 'receita'));
      var c = OBRAFLOW.Util.round2(_numero(item, 'custo'));
      if (r < 0) throw _erroValidacao('A receita do item não pode ser negativa.', { campo: 'receita', indice: indice, valor: r });
      if (c < 0) throw _erroValidacao('O custo do item não pode ser negativo.', { campo: 'custo', indice: indice, valor: c });
      receita = OBRAFLOW.Util.round2(receita + r);
      custo = OBRAFLOW.Util.round2(custo + c);
      return {
        indice: indice,
        item_venda_id: item.item_venda_id || null,
        venda_id: item.venda_id || null,
        produto_id: item.produto_id || null,
        receita: r,
        custo: c,
        margem: OBRAFLOW.Util.round2(r - c),
        margem_pct: r > 0 ? OBRAFLOW.Util.roundCasas((r - c) / r * 100, 2) : 0
      };
    });
    var margem = OBRAFLOW.Util.round2(receita - custo);
    return {
      itens: itens,
      quantidade_itens: itens.length,
      receita_produtos: receita,
      custo_mercadorias: custo,
      margem_bruta: margem,
      margem_pct: receita > 0 ? OBRAFLOW.Util.roundCasas(margem / receita * 100, 2) : 0,
      base_custo: 'CMP vigente por produto (CB-10, F09; 6 casas, o CMP exibido pela F09)',
      aviso: 'Margem sobre a receita líquida de produtos (CB-04, sem o frete da venda), ao CMP vigente — não ao CMP da data de cada venda histórica, que não foi gravado item a item.'
    };
  }

  /**
   * CB-25 — Indicadores e resumos (TAR-07; F16). Função pura:
   * compõe indicadores derivados SOMENTE de totais já recalculados
   * pelos CBs donos (vendas CB-06/CB-18, margem CB-12, contas
   * CB-15, caixa CB-21, estoque CB-11), recebidos por entrada.
   * Nenhum total é lido de célula derivada e nenhuma base é
   * inventada: campo ausente vale zero e o indicador derivado é
   * zero quando o denominador é zero. O resultado operacional é
   * aproximado por definição (margem bruta − despesas do período)
   * e é rotulado como tal.
   * entrada: { quantidade_vendas?, valor_vendas?, recebido?,
   *   custo_mercadorias?, despesas?, entradas_caixa?,
   *   saidas_caixa?, saldo_receber?, saldo_pagar?,
   *   valor_estoque? }.
   */
  function calcularIndicadores(entrada) {
    if (!OBRAFLOW.Util.ehObjeto(entrada)) {
      throw _erroValidacao('O CB-25 exige um objeto com os totais dos blocos.', { campo: 'entrada' });
    }
    function total(campo) {
      var valor = OBRAFLOW.Util.round2(_numero(entrada, campo, 0));
      if (valor < 0 && campo !== 'saldo_receber' && campo !== 'saldo_pagar') {
        throw _erroValidacao('O total "' + campo + '" não pode ser negativo.', { campo: campo, valor: valor });
      }
      return valor;
    }
    var quantidadeVendas = _numero(entrada, 'quantidade_vendas', 0);
    if (quantidadeVendas < 0 || Math.floor(quantidadeVendas) !== quantidadeVendas) {
      throw _erroValidacao('A quantidade de vendas deve ser um inteiro maior ou igual a zero.', { campo: 'quantidade_vendas', valor: quantidadeVendas });
    }
    var valorVendas = total('valor_vendas');
    var recebido = total('recebido');
    var custo = total('custo_mercadorias');
    var despesas = total('despesas');
    var entradasCaixa = total('entradas_caixa');
    var saidasCaixa = total('saidas_caixa');
    var saldoReceber = OBRAFLOW.Util.round2(_numero(entrada, 'saldo_receber', 0));
    var saldoPagar = OBRAFLOW.Util.round2(_numero(entrada, 'saldo_pagar', 0));
    var valorEstoque = total('valor_estoque');
    var receitaProdutos = entrada.receita_produtos !== undefined ? total('receita_produtos') : valorVendas;
    var margem = OBRAFLOW.Util.round2(receitaProdutos - custo);
    return {
      quantidade_vendas: quantidadeVendas,
      valor_vendas: valorVendas,
      ticket_medio: quantidadeVendas > 0 ? OBRAFLOW.Util.round2(valorVendas / quantidadeVendas) : 0,
      recebido: recebido,
      percentual_recebido: valorVendas > 0 ? OBRAFLOW.Util.roundCasas(recebido / valorVendas * 100, 2) : 0,
      receita_produtos: receitaProdutos,
      custo_mercadorias: custo,
      margem_bruta: margem,
      margem_pct: receitaProdutos > 0 ? OBRAFLOW.Util.roundCasas(margem / receitaProdutos * 100, 2) : 0,
      despesas: despesas,
      despesas_pct_receita: receitaProdutos > 0 ? OBRAFLOW.Util.roundCasas(despesas / receitaProdutos * 100, 2) : 0,
      resultado_operacional_aproximado: OBRAFLOW.Util.round2(margem - despesas),
      entradas_caixa: entradasCaixa,
      saidas_caixa: saidasCaixa,
      fluxo_liquido_caixa: OBRAFLOW.Util.round2(entradasCaixa - saidasCaixa),
      saldo_receber: saldoReceber,
      saldo_pagar: saldoPagar,
      saldo_liquido_contas: OBRAFLOW.Util.round2(saldoReceber - saldoPagar),
      valor_estoque: valorEstoque,
      aviso: 'Indicadores derivados de totais recalculados pelos CBs donos (CB-25); fluxo de caixa não é saldo de conta e o resultado operacional é aproximado (margem bruta − despesas), sem depreciação nem impostos modelados.'
    };
  }

  function executarCalculo(idCalculo, entrada) {
    var calculo = obterCalculo(idCalculo);
    if (idCalculo === 'CB-01') return calcularTotalItemCompra(entrada);
    if (idCalculo === 'CB-02') return calcularTotalCompra(entrada);
    if (idCalculo === 'CB-03') return converterQuantidade(entrada);
    if (idCalculo === 'CB-05') return ratearDescontoComercial(entrada);
    if (idCalculo === 'CB-07') return calcularSaldoEstoque(entrada);
    if (idCalculo === 'CB-08') return avaliarSaidaEstoque(entrada);
    if (idCalculo === 'CB-09') return calcularRetornoEntrega(entrada);
    if (idCalculo === 'CB-17') return calcularEncargosDinamicos(entrada);
    if (idCalculo === 'CB-23') return avaliarLimiteCredito(entrada);
    if (idCalculo === 'CB-13') return gerarContasPagar(entrada);
    if (idCalculo === 'CB-15') return calcularSaldoConta(entrada);
    if (idCalculo === 'CB-16') return derivarStatusConta(entrada);
    if (idCalculo === 'CB-20') return derivarStatusPagamento(entrada);
    if (idCalculo === 'CB-10') return calcularCmp(entrada);
    if (idCalculo === 'CB-11') return valorizarEstoque(entrada);
    if (idCalculo === 'CB-04') return calcularTotalItemVenda(entrada);
    if (idCalculo === 'CB-06') return calcularTotalVenda(entrada);
    if (idCalculo === 'CB-14') return gerarContasReceber(entrada);
    if (idCalculo === 'CB-18') return calcularRecebidoConsolidado(entrada);
    if (idCalculo === 'CB-19') return derivarStatusVenda(entrada);
    if (idCalculo === 'CB-24') return avaliarAlcadaDesconto(entrada);
    if (idCalculo === 'CB-22') return calcularInadimplencia(entrada);
    if (idCalculo === 'CB-21') return calcularFluxoCaixa(entrada);
    if (idCalculo === 'CB-12') return calcularMargemBruta(entrada);
    if (idCalculo === 'CB-25') return calcularIndicadores(entrada);
    throw OBRAFLOW.Util.criarErro(
      'NAO_IMPLEMENTADO',
      'O cálculo ' + idCalculo + ' (' + calculo.nome + ') ainda não foi implementado. Fase prevista: ' + calculo.fase + '.',
      { calculo: idCalculo, nome: calculo.nome, modulo: calculo.modulo, fase_prevista: calculo.fase }
    );
  }

  return {
    // Clone via JSON (parâmetros são números planos): sem dependência
    // de OBRAFLOW.Util na carga — Calculos.gs pode carregar antes de
    // Util.gs na ordem de arquivos do Apps Script real, e um getter
    // enumerável também é invocado na carga pelo runtime.
    PARAMETROS_ENCARGOS_PADRAO: JSON.parse(JSON.stringify(PARAMETROS_ENCARGOS_PADRAO)),
    listarCalculos: listarCalculos,
    obterCalculo: obterCalculo,
    executarCalculo: executarCalculo,
    calcularTotalItemCompra: calcularTotalItemCompra,
    calcularTotalCompra: calcularTotalCompra,
    converterQuantidade: converterQuantidade,
    converterCompraParaEstoque: converterCompraParaEstoque,
    converterEstoqueParaCompra: converterEstoqueParaCompra,
    converterVendaParaEstoque: converterVendaParaEstoque,
    converterEstoqueParaVenda: converterEstoqueParaVenda,
    ratearDescontoComercial: ratearDescontoComercial,
    calcularSaldoEstoque: calcularSaldoEstoque,
    avaliarSaidaEstoque: avaliarSaidaEstoque,
    calcularRetornoEntrega: calcularRetornoEntrega,
    calcularEncargosDinamicos: calcularEncargosDinamicos,
    avaliarLimiteCredito: avaliarLimiteCredito,
    planoParcelasCondicao: planoParcelasCondicao,
    gerarContasPagar: gerarContasPagar,
    calcularSaldoConta: calcularSaldoConta,
    derivarStatusConta: derivarStatusConta,
    derivarStatusPagamento: derivarStatusPagamento,
    calcularCmp: calcularCmp,
    valorizarEstoque: valorizarEstoque,
    calcularTotalItemVenda: calcularTotalItemVenda,
    calcularTotalVenda: calcularTotalVenda,
    gerarContasReceber: gerarContasReceber,
    calcularRecebidoConsolidado: calcularRecebidoConsolidado,
    derivarStatusVenda: derivarStatusVenda,
    avaliarAlcadaDesconto: avaliarAlcadaDesconto,
    calcularInadimplencia: calcularInadimplencia,
    calcularFluxoCaixa: calcularFluxoCaixa,
    calcularMargemBruta: calcularMargemBruta,
    calcularIndicadores: calcularIndicadores
  };
})();
