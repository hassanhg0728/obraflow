'use strict';
/**
 * Ambiente simulado do Apps Script para os testes.
 *
 * Carrega arquivos .gs do ObraFlow num contexto isolado (node:vm), com
 * dublês mínimos dos serviços do Google que os módulos puros NÃO usam em
 * tempo de carga. Assim os testes exercem o código real de produção —
 * o mesmo que roda no Apps Script — sem precisar de uma conta Google.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');

function criarContexto() {
  const contexto = {
    console,
    Logger: { log() {}, getLog() { return ''; } },
    Utilities: {
      getUuid() { return '00000000-0000-4000-8000-000000000000'; },
      formatDate() { return ''; },
      base64Encode(s) { return Buffer.from(String(s)).toString('base64'); },
      base64Decode(s) { return Buffer.from(String(s), 'base64').toString('utf8'); },
    },
    Session: {
      getActiveUser() { return { getEmail() { return 'teste@exemplo.com'; } }; },
      getEffectiveUser() { return { getEmail() { return 'teste@exemplo.com'; } }; },
    },
    PropertiesService: {
      getScriptProperties() {
        return { getProperty() { return null; }, getProperties() { return {}; } };
      },
    },
    CacheService: {
      getScriptCache() {
        return { get() { return null; }, put() {}, remove() {}, removeAll() {} };
      },
    },
    LockService: {
      getScriptLock() {
        return { waitLock() {}, tryLock() { return true; }, releaseLock() {}, hasLock() { return false; } };
      },
    },
    SpreadsheetApp: {},
    DriveApp: {},
    DocumentApp: {},
    HtmlService: {},
  };
  contexto.globalThis = contexto;
  return vm.createContext(contexto);
}

/** Carrega os arquivos .gs indicados (nomes dentro de src/) e devolve o OBRAFLOW. */
function carregar(arquivos) {
  const contexto = criarContexto();
  for (const nome of arquivos) {
    const codigo = fs.readFileSync(path.join(SRC, nome), 'utf8');
    vm.runInContext(codigo, contexto, { filename: nome });
  }
  return contexto.OBRAFLOW;
}

module.exports = { carregar, SRC };
