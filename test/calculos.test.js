'use strict';
/**
 * Testes do CB-03 (conversões de unidade) de OBRAFLOW.Calculos.
 * Os fatores de compra e de venda são independentes (TAR-01).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregar } = require('./mockRuntime');

const { Calculos } = carregar(['Util.gs', 'Calculos.gs']);

test('compra para estoque multiplica pelo fator (caso PROD-000182: 2 milheiros x 1000)', () => {
  assert.equal(Calculos.converterCompraParaEstoque(2, 1000), 2000);
});

test('estoque para compra divide pelo fator (inversa exata)', () => {
  assert.equal(Calculos.converterEstoqueParaCompra(2000, 1000), 2);
});

test('venda e estoque têm fator próprio, independente do de compra', () => {
  assert.equal(Calculos.converterVendaParaEstoque(3, 12), 36);
  assert.equal(Calculos.converterEstoqueParaVenda(36, 12), 3);
});

test('conversão direta devolve o objeto completo', () => {
  const r = Calculos.converterQuantidade({
    quantidade: 1.5,
    fator_conversao_compra_estoque: 4,
    direcao: 'COMPRA_PARA_ESTOQUE',
  });
  assert.equal(r.quantidade_convertida, 6);
  assert.equal(r.direcao, 'COMPRA_PARA_ESTOQUE');
});

test('quantidade negativa é rejeitada (contrato puro do CB-03)', () => {
  // Este é o contrato que a correção 2.7.3 respeita na camada de exibição:
  // o detalhe do produto converte o valor absoluto e reaplica o sinal.
  assert.throws(
    () => Calculos.converterQuantidade({ quantidade: -25, fator_conversao_compra_estoque: 1, direcao: 'ESTOQUE_PARA_COMPRA' }),
    /não pode ser negativa/
  );
});

test('direção inválida e fator zero são rejeitados', () => {
  assert.throws(
    () => Calculos.converterQuantidade({ quantidade: 1, fator_conversao_compra_estoque: 1, direcao: 'LADO' }),
    /Direção de conversão inválida/
  );
  assert.throws(() => Calculos.converterCompraParaEstoque(1, 0), /maior que zero/);
});
