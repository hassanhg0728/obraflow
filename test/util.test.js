'use strict';
/** Testes do módulo puro OBRAFLOW.Util (datas, moeda, arredondamento, busca). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregar } = require('./mockRuntime');

const { Util } = carregar(['Util.gs']);

test('formatarMoedaBrl formata no padrão brasileiro', () => {
  assert.equal(Util.formatarMoedaBrl(1234.5), 'R$ 1.234,50');
  assert.equal(Util.formatarMoedaBrl(0), 'R$ 0,00');
  assert.equal(Util.formatarMoedaBrl(-25), '-R$ 25,00');
  assert.equal(Util.formatarMoedaBrl(1000000), 'R$ 1.000.000,00');
});

test('round2 arredonda para 2 casas (meio para cima)', () => {
  assert.equal(Util.round2(1.005), 1.01);
  assert.equal(Util.round2(2.674), 2.67);
  assert.equal(Util.round2(-1.005), -1.01);
});

test('roundQuantidade usa 6 casas', () => {
  assert.equal(Util.roundQuantidade(1.1234567), 1.123457);
  assert.equal(Util.roundQuantidade(2000), 2000);
});

test('datas: formatar, converter e diferencaDias', () => {
  assert.equal(Util.formatarDataBr('2026-12-20'), '20/12/2026');
  assert.equal(Util.formatarDataIso('20/12/2026'), '2026-12-20');
  assert.equal(Util.diferencaDias('2026-12-01', '2026-12-20'), 19);
  assert.throws(() => Util.formatarDataIso('31/02/2026'), /inexistente|inválida/);
});

test('preencherZeros completa à esquerda', () => {
  assert.equal(Util.preencherZeros(7, 3), '007');
  assert.equal(Util.preencherZeros(123, 2), '123');
});

test('normalizarTextoBusca remove acentos e normaliza espaços', () => {
  assert.equal(Util.normalizarTextoBusca('  Tinta   ACRÍLICA '), 'tinta acrilica');
  assert.equal(Util.normalizarTextoBusca('São Miguel'), 'sao miguel');
});

test('clonarProfundo não compartilha referências', () => {
  const original = { a: { b: 1 } };
  const copia = Util.clonarProfundo(original);
  copia.a.b = 2;
  assert.equal(original.a.b, 1);
});
