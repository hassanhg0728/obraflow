/**
 * ObraFlow — Util.gs
 *
 * Responsabilidade: utilitários puros compartilhados (erros estruturados, arredondamento
 * monetário half-up, datas, conversões, serialização segura e IDs técnicos).
 *
 * Este módulo não acessa Sheets, Drive ou Script Properties.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Util = (function () {
  function criarErro(codigo, mensagem, detalhes) {
    var erro = new Error(mensagem);
    erro.codigo = codigo || 'ERRO_INTERNO';
    erro.detalhes = detalhes || {};
    return erro;
  }

  function ehObjeto(valor) {
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor) && !(valor instanceof Date);
  }

  function ehVazio(valor) {
    return valor === null || valor === undefined || (typeof valor === 'string' && valor.trim() === '');
  }

  function clonarProfundo(valor) {
    if (valor instanceof Date) {
      return new Date(valor.getTime());
    }
    if (Array.isArray(valor)) {
      var copiaArray = [];
      for (var i = 0; i < valor.length; i++) {
        copiaArray.push(clonarProfundo(valor[i]));
      }
      return copiaArray;
    }
    if (ehObjeto(valor)) {
      var copia = {};
      var chaves = Object.keys(valor);
      for (var j = 0; j < chaves.length; j++) {
        copia[chaves[j]] = clonarProfundo(valor[chaves[j]]);
      }
      return copia;
    }
    return valor;
  }

  function igualProfundo(a, b) {
    if (a instanceof Date && b instanceof Date) {
      return a.getTime() === b.getTime();
    }
    if (typeof a === 'number' && typeof b === 'number' && isNaN(a) && isNaN(b)) {
      return true;
    }
    if (a === b) {
      return true;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) {
        if (!igualProfundo(a[i], b[i])) return false;
      }
      return true;
    }
    if (ehObjeto(a) && ehObjeto(b)) {
      var chavesA = Object.keys(a).sort();
      var chavesB = Object.keys(b).sort();
      if (!igualProfundo(chavesA, chavesB)) return false;
      for (var j = 0; j < chavesA.length; j++) {
        if (!igualProfundo(a[chavesA[j]], b[chavesA[j]])) return false;
      }
      return true;
    }
    return false;
  }

  function converterNumero(valor) {
    if (typeof valor === 'number') {
      return valor;
    }
    if (typeof valor === 'string') {
      var texto = valor.trim();
      if (texto === '') return NaN;
      if (texto.indexOf(',') !== -1 && texto.indexOf('.') !== -1) {
        texto = texto.replace(/\./g, '').replace(',', '.');
      } else if (texto.indexOf(',') !== -1) {
        texto = texto.replace(',', '.');
      }
      return Number(texto);
    }
    return NaN;
  }

  function numeroObrigatorio(valor, campo) {
    var numero = converterNumero(valor);
    if (!isFinite(numero)) {
      throw criarErro('VALIDACAO', 'O campo "' + campo + '" deve conter um número válido.', { campo: campo, valor: valor });
    }
    return numero;
  }

  function textoObrigatorio(valor, campo) {
    if (ehVazio(valor)) {
      throw criarErro('VALIDACAO', 'O campo "' + campo + '" é obrigatório.', { campo: campo });
    }
    return String(valor).trim();
  }

  /**
   * Arredondamento half-up por representação decimal.
   * Evita o erro clássico de ponto flutuante em valores como 2.675 -> 2.68.
   */
  function roundCasas(valor, casas) {
    var numero = numeroObrigatorio(valor, 'valor');
    casas = casas === undefined ? 2 : Math.floor(casas);
    if (casas < 0) {
      throw criarErro('VALIDACAO', 'O número de casas decimais não pode ser negativo.', { campo: 'casas', valor: casas });
    }
    if (numero === 0) return 0;

    var sinal = numero < 0 ? -1 : 1;
    var absoluto = Math.abs(numero);
    var texto = absoluto.toFixed(Math.max(casas + 8, 10));
    var partes = texto.split('.');
    var inteiro = partes[0];
    var fracao = partes[1] || '';
    while (fracao.length < casas + 8) fracao += '0';

    var mantida = casas === 0 ? '' : fracao.slice(0, casas);
    var resto = fracao.slice(casas);
    var digitos = (inteiro + mantida).replace(/^0+(?=\d)/, '');
    var incremento = resto.charAt(0) >= '5' ? 1 : 0;

    if (incremento === 1) {
      var pos = digitos.length - 1;
      var vaiUm = 1;
      var chars = digitos.split('');
      while (pos >= 0 && vaiUm === 1) {
        var d = Number(chars[pos]) + vaiUm;
        if (d === 10) {
          chars[pos] = '0';
          vaiUm = 1;
        } else {
          chars[pos] = String(d);
          vaiUm = 0;
        }
        pos--;
      }
      if (vaiUm === 1) chars.unshift('1');
      digitos = chars.join('');
    }

    var resultadoTexto;
    if (casas === 0) {
      resultadoTexto = digitos;
    } else {
      while (digitos.length <= casas) digitos = '0' + digitos;
      resultadoTexto = digitos.slice(0, digitos.length - casas) + '.' + digitos.slice(digitos.length - casas);
    }
    return sinal * Number(resultadoTexto);
  }

  function round2(valor) {
    return roundCasas(valor, 2);
  }

  function roundQuantidade(valor) {
    return roundCasas(valor, 6);
  }

  function preencherZeros(numero, largura) {
    var texto = String(Math.floor(Math.abs(numero)));
    while (texto.length < largura) texto = '0' + texto;
    return texto;
  }

  function _parteData(valor, campo) {
    if (valor instanceof Date) {
      if (isNaN(valor.getTime())) {
        throw criarErro('VALIDACAO', 'O campo "' + campo + '" contém uma data inválida.', { campo: campo });
      }
      return { ano: valor.getFullYear(), mes: valor.getMonth() + 1, dia: valor.getDate() };
    }
    if (typeof valor === 'string') {
      var texto = valor.trim();
      var mIso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(texto);
      if (mIso) {
        return { ano: Number(mIso[1]), mes: Number(mIso[2]), dia: Number(mIso[3]) };
      }
      var mBr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
      if (mBr) {
        return { ano: Number(mBr[3]), mes: Number(mBr[2]), dia: Number(mBr[1]) };
      }
    }
    throw criarErro('VALIDACAO', 'O campo "' + campo + '" deve conter uma data válida (AAAA-MM-DD ou DD/MM/AAAA).', { campo: campo, valor: valor });
  }

  function normalizarData(valor, campo) {
    campo = campo || 'data';
    var p = _parteData(valor, campo);
    var data = new Date(p.ano, p.mes - 1, p.dia);
    if (data.getFullYear() !== p.ano || data.getMonth() !== p.mes - 1 || data.getDate() !== p.dia) {
      throw criarErro('VALIDACAO', 'O campo "' + campo + '" contém uma data inexistente.', { campo: campo, valor: valor });
    }
    return data;
  }

  function dataHora(valor, campo) {
    campo = campo || 'data_hora';
    if (valor instanceof Date) {
      if (isNaN(valor.getTime())) {
        throw criarErro('VALIDACAO', 'O campo "' + campo + '" contém uma data/hora inválida.', { campo: campo });
      }
      return new Date(valor.getTime());
    }
    if (typeof valor === 'string') {
      var texto = valor.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(texto) || /^\d{2}\/\d{2}\/\d{4}$/.test(texto)) {
        return normalizarData(texto, campo);
      }
      var data = new Date(texto);
      if (!isNaN(data.getTime())) return data;
    }
    throw criarErro('VALIDACAO', 'O campo "' + campo + '" deve conter uma data/hora válida.', { campo: campo, valor: valor });
  }

  function diferencaDias(inicio, fim) {
    var a = normalizarData(inicio, 'data_inicio');
    var b = normalizarData(fim, 'data_fim');
    var utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    var utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function formatarDataIso(valor) {
    var d = normalizarData(valor, 'data');
    return d.getFullYear() + '-' + preencherZeros(d.getMonth() + 1, 2) + '-' + preencherZeros(d.getDate(), 2);
  }

  function formatarDataBr(valor) {
    var d = normalizarData(valor, 'data');
    return preencherZeros(d.getDate(), 2) + '/' + preencherZeros(d.getMonth() + 1, 2) + '/' + d.getFullYear();
  }

  function formatarMoedaBrl(valor) {
    var numero = round2(numeroObrigatorio(valor, 'valor'));
    var negativo = numero < 0;
    var absoluto = Math.abs(numero).toFixed(2);
    var partes = absoluto.split('.');
    var inteiro = partes[0];
    var agrupado = '';
    while (inteiro.length > 3) {
      agrupado = '.' + inteiro.slice(inteiro.length - 3) + agrupado;
      inteiro = inteiro.slice(0, inteiro.length - 3);
    }
    agrupado = inteiro + agrupado;
    return (negativo ? '-R$ ' : 'R$ ') + agrupado + ',' + partes[1];
  }

  function gerarIdTecnico(prefixo) {
    var limpo = String(prefixo || 'ID').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (limpo === '') limpo = 'ID';
    var tempo = Date.now().toString(36).toUpperCase();
    var aleatorio;
    try {
      aleatorio = Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
    } catch (e) {
      aleatorio = Math.floor(Math.random() * 0xffffffff).toString(16).toUpperCase();
      while (aleatorio.length < 8) aleatorio = '0' + aleatorio;
    }
    return limpo + '-' + tempo + '-' + aleatorio;
  }

  function serializar(valor) {
    if (valor instanceof Date) {
      return isNaN(valor.getTime()) ? null : valor.toISOString();
    }
    if (valor instanceof Error) {
      return {
        codigo: valor.codigo || 'ERRO_INTERNO',
        mensagem: valor.message,
        detalhes: serializar(valor.detalhes || {})
      };
    }
    if (Array.isArray(valor)) {
      var lista = [];
      for (var i = 0; i < valor.length; i++) lista.push(serializar(valor[i]));
      return lista;
    }
    if (ehObjeto(valor)) {
      var saida = {};
      var chaves = Object.keys(valor);
      for (var j = 0; j < chaves.length; j++) {
        var v = valor[chaves[j]];
        saida[chaves[j]] = typeof v === 'function' ? null : serializar(v);
      }
      return saida;
    }
    if (typeof valor === 'number' && !isFinite(valor)) return null;
    if (valor === undefined) return null;
    return valor;
  }

  function normalizarTextoBusca(valor) {
    var texto = String(valor === null || valor === undefined ? '' : valor).toLowerCase();
    var mapa = {
      'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a',
      'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
      'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
      'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
      'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u',
      'ç': 'c', 'ñ': 'n'
    };
    return texto.replace(/[áàâãäéèêëíìîïóòôõöúùûüçñ]/g, function (c) { return mapa[c] || c; }).replace(/\s+/g, ' ').trim();
  }

  return {
    criarErro: criarErro,
    ehObjeto: ehObjeto,
    ehVazio: ehVazio,
    clonarProfundo: clonarProfundo,
    igualProfundo: igualProfundo,
    converterNumero: converterNumero,
    numeroObrigatorio: numeroObrigatorio,
    textoObrigatorio: textoObrigatorio,
    roundCasas: roundCasas,
    round2: round2,
    roundQuantidade: roundQuantidade,
    preencherZeros: preencherZeros,
    normalizarData: normalizarData,
    dataHora: dataHora,
    diferencaDias: diferencaDias,
    formatarDataIso: formatarDataIso,
    formatarDataBr: formatarDataBr,
    formatarMoedaBrl: formatarMoedaBrl,
    gerarIdTecnico: gerarIdTecnico,
    serializar: serializar,
    normalizarTextoBusca: normalizarTextoBusca
  };
})();
