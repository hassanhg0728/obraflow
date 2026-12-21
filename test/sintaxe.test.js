'use strict';
/**
 * Conferência estrutural do projeto:
 * - todo arquivo .gs de src/ compila (sintaxe válida);
 * - o manifesto appsscript.json é JSON válido e mantém a política de
 *   acesso do projeto (execução pelo dono, acesso somente do dono);
 * - as três peças da interface existem e não estão vazias.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { SRC } = require('./mockRuntime');

const arquivosGs = fs.readdirSync(SRC).filter((n) => n.endsWith('.gs')).sort();

test('src/ contém os arquivos do projeto', () => {
  assert.ok(arquivosGs.length >= 40, `esperava 40+ arquivos .gs, achei ${arquivosGs.length}`);
});

for (const nome of arquivosGs) {
  test(`sintaxe válida: ${nome}`, () => {
    const codigo = fs.readFileSync(path.join(SRC, nome), 'utf8');
    assert.doesNotThrow(() => new vm.Script(codigo, { filename: nome }));
  });
}

test('appsscript.json: política de acesso preservada', () => {
  const manifesto = JSON.parse(fs.readFileSync(path.join(SRC, 'appsscript.json'), 'utf8'));
  assert.equal(manifesto.webapp.executeAs, 'USER_DEPLOYING');
  assert.equal(manifesto.webapp.access, 'MYSELF');
});

for (const nome of ['Index.html', 'Scripts.html', 'Estilos.html']) {
  test(`interface presente: ${nome}`, () => {
    const conteudo = fs.readFileSync(path.join(SRC, nome), 'utf8');
    assert.ok(conteudo.length > 1000, `${nome} parece vazio`);
  });
}
