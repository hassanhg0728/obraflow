/**
 * ObraFlow — Validacao.gs
 *
 * Responsabilidade: validações definitivas e genéricas do backend.
 * As validações específicas de cada módulo serão ampliadas nas fases correspondentes.
 *
 * Convenção: funções de validação retornam { valido, erros } e não escrevem no banco.
 * lancarSeInvalido converte um resultado inválido em erro estruturado VALIDACAO.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Validacao = (function () {
  function _resultado() {
    return { valido: true, erros: [] };
  }

  function _adicionarErro(resultado, campo, codigo, mensagem, detalhes) {
    resultado.valido = false;
    var erro = { campo: campo || null, codigo: codigo || 'VALIDACAO', mensagem: mensagem };
    if (detalhes) erro.detalhes = detalhes;
    resultado.erros.push(erro);
    return resultado;
  }

  function validarObjeto(valor, campo) {
    var resultado = _resultado();
    if (!OBRAFLOW.Util.ehObjeto(valor)) {
      _adicionarErro(resultado, campo || 'objeto', 'TIPO_INVALIDO', 'O campo "' + (campo || 'objeto') + '" deve ser um objeto.');
    }
    return resultado;
  }

  function validarCamposObrigatorios(objeto, campos) {
    var resultado = validarObjeto(objeto, 'objeto');
    if (!resultado.valido) return resultado;
    (campos || []).forEach(function (campo) {
      if (OBRAFLOW.Util.ehVazio(objeto[campo])) {
        _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      }
    });
    return resultado;
  }

  function validarNumero(valor, campo, regras) {
    regras = regras || {};
    var resultado = _resultado();
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (regras.obrigatorio) _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      return resultado;
    }
    var numero = OBRAFLOW.Util.converterNumero(valor);
    if (!isFinite(numero)) {
      _adicionarErro(resultado, campo, 'TIPO_INVALIDO', 'O campo "' + campo + '" deve conter um número válido.', { valor: valor });
      return resultado;
    }
    if (regras.inteiro && Math.floor(numero) !== numero) {
      _adicionarErro(resultado, campo, 'TIPO_INVALIDO', 'O campo "' + campo + '" deve ser um número inteiro.', { valor: valor });
    }
    if (regras.min !== undefined && numero < regras.min) {
      _adicionarErro(resultado, campo, 'FORA_DA_FAIXA', 'O campo "' + campo + '" deve ser maior ou igual a ' + regras.min + '.', { valor: numero, min: regras.min });
    }
    if (regras.minExclusivo !== undefined && numero <= regras.minExclusivo) {
      _adicionarErro(resultado, campo, 'FORA_DA_FAIXA', 'O campo "' + campo + '" deve ser maior que ' + regras.minExclusivo + '.', { valor: numero, min_exclusivo: regras.minExclusivo });
    }
    if (regras.max !== undefined && numero > regras.max) {
      _adicionarErro(resultado, campo, 'FORA_DA_FAIXA', 'O campo "' + campo + '" deve ser menor ou igual a ' + regras.max + '.', { valor: numero, max: regras.max });
    }
    return resultado;
  }

  function validarTexto(valor, campo, regras) {
    regras = regras || {};
    var resultado = _resultado();
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (regras.obrigatorio) _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      return resultado;
    }
    if (typeof valor !== 'string') {
      _adicionarErro(resultado, campo, 'TIPO_INVALIDO', 'O campo "' + campo + '" deve ser texto.', { valor: valor });
      return resultado;
    }
    var texto = valor.trim();
    if (regras.minLength !== undefined && texto.length < regras.minLength) {
      _adicionarErro(resultado, campo, 'TAMANHO_INVALIDO', 'O campo "' + campo + '" deve ter ao menos ' + regras.minLength + ' caracteres.', { tamanho: texto.length });
    }
    if (regras.maxLength !== undefined && texto.length > regras.maxLength) {
      _adicionarErro(resultado, campo, 'TAMANHO_INVALIDO', 'O campo "' + campo + '" deve ter no máximo ' + regras.maxLength + ' caracteres.', { tamanho: texto.length });
    }
    if (regras.padrao && !regras.padrao.test(texto)) {
      _adicionarErro(resultado, campo, 'FORMATO_INVALIDO', 'O campo "' + campo + '" está em formato inválido.', { valor: texto });
    }
    if (regras.dominio && regras.dominio.indexOf(texto) === -1) {
      _adicionarErro(resultado, campo, 'FORA_DO_DOMINIO', 'O campo "' + campo + '" possui valor fora do domínio permitido.', { valor: texto, dominio: regras.dominio.slice() });
    }
    return resultado;
  }

  function validarData(valor, campo, regras) {
    regras = regras || {};
    var resultado = _resultado();
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (regras.obrigatorio) _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      return resultado;
    }
    try {
      var data = regras.dataHora ? OBRAFLOW.Util.dataHora(valor, campo) : OBRAFLOW.Util.normalizarData(valor, campo);
      if (regras.min && data.getTime() < OBRAFLOW.Util.normalizarData(regras.min, campo).getTime()) {
        _adicionarErro(resultado, campo, 'FORA_DA_FAIXA', 'O campo "' + campo + '" está antes da data mínima permitida.');
      }
      if (regras.max && data.getTime() > OBRAFLOW.Util.normalizarData(regras.max, campo).getTime()) {
        _adicionarErro(resultado, campo, 'FORA_DA_FAIXA', 'O campo "' + campo + '" está depois da data máxima permitida.');
      }
    } catch (e) {
      _adicionarErro(resultado, campo, 'TIPO_INVALIDO', e.message, e.detalhes || {});
    }
    return resultado;
  }

  function validarIdDominio(valor, campo, regras) {
    regras = regras || {};
    var resultado = _resultado();
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (regras.obrigatorio) _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      return resultado;
    }
    var texto = String(valor).trim();
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(texto)) {
      _adicionarErro(resultado, campo, 'FORMATO_INVALIDO', 'O identificador "' + campo + '" deve seguir o padrão PREFIXO-NÚMERO.', { valor: texto });
    }
    if (regras.prefixo && texto.indexOf(String(regras.prefixo).toUpperCase() + '-') !== 0) {
      _adicionarErro(resultado, campo, 'FORMATO_INVALIDO', 'O identificador "' + campo + '" deve iniciar com "' + regras.prefixo + '-".', { valor: texto });
    }
    return resultado;
  }

  function validarIdTecnico(valor, campo, regras) {
    regras = regras || {};
    var resultado = _resultado();
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (regras.obrigatorio) _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      return resultado;
    }
    var texto = String(valor).trim();
    if (!/^[A-Z][A-Z0-9]*-[A-Z0-9]+-[A-Z0-9]+$/.test(texto)) {
      _adicionarErro(resultado, campo, 'FORMATO_INVALIDO', 'O identificador técnico "' + campo + '" está em formato inválido.', { valor: texto });
    }
    return resultado;
  }

  function validarTipos(objeto, especificacoes) {
    var resultado = validarObjeto(objeto, 'objeto');
    if (!resultado.valido) return resultado;
    especificacoes = especificacoes || {};

    Object.keys(especificacoes).forEach(function (campo) {
      var spec = especificacoes[campo] || {};
      var valor = objeto[campo];
      var parcial = null;
      if (spec.tipo === 'numero' || spec.tipo === 'decimal') {
        parcial = validarNumero(valor, campo, spec);
      } else if (spec.tipo === 'inteiro') {
        var copia = {};
        Object.keys(spec).forEach(function (k) { copia[k] = spec[k]; });
        copia.inteiro = true;
        parcial = validarNumero(valor, campo, copia);
      } else if (spec.tipo === 'data') {
        parcial = validarData(valor, campo, spec);
      } else if (spec.tipo === 'data_hora') {
        var copiaData = {};
        Object.keys(spec).forEach(function (k) { copiaData[k] = spec[k]; });
        copiaData.dataHora = true;
        parcial = validarData(valor, campo, copiaData);
      } else if (spec.tipo === 'id') {
        parcial = validarIdDominio(valor, campo, spec);
      } else if (spec.tipo === 'id_tecnico') {
        parcial = validarIdTecnico(valor, campo, spec);
      } else if (spec.tipo === 'booleano') {
        parcial = _resultado();
        if (OBRAFLOW.Util.ehVazio(valor)) {
          if (spec.obrigatorio) _adicionarErro(parcial, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
        } else if (typeof valor !== 'boolean') {
          _adicionarErro(parcial, campo, 'TIPO_INVALIDO', 'O campo "' + campo + '" deve ser booleano.', { valor: valor });
        }
      } else {
        parcial = validarTexto(valor, campo, spec);
      }
      parcial.erros.forEach(function (erro) { resultado.erros.push(erro); });
      if (!parcial.valido) resultado.valido = false;
    });

    return resultado;
  }

  function validarParametros(parametros, especificacoes) {
    parametros = parametros || {};
    return validarTipos(parametros, especificacoes || {});
  }

  function validarChaveEstrangeira(tabelaDestino, id, campo, obrigatorio) {
    var resultado = _resultado();
    if (OBRAFLOW.Util.ehVazio(id)) {
      if (obrigatorio) _adicionarErro(resultado, campo, 'OBRIGATORIO', 'O campo "' + campo + '" é obrigatório.');
      return resultado;
    }
    if (!OBRAFLOW.Schema.existeDefinicao(tabelaDestino)) {
      _adicionarErro(resultado, campo, 'FK_INVALIDA', 'A tabela de destino "' + tabelaDestino + '" não está definida no schema atual.', { tabela_destino: tabelaDestino, valor: id });
      return resultado;
    }
    if (!OBRAFLOW.Db.existeId(tabelaDestino, id)) {
      _adicionarErro(resultado, campo, 'FK_INVALIDA', 'O registro referenciado em "' + campo + '" não existe em ' + tabelaDestino + '.', { tabela_destino: tabelaDestino, valor: id });
    }
    return resultado;
  }

  function validarRegistro(nomeTabela, registro, opcoes) {
    opcoes = opcoes || {};
    var resultado = validarObjeto(registro, 'registro');
    if (!resultado.valido) return resultado;

    var definicao;
    try {
      definicao = OBRAFLOW.Schema.obterTabela(nomeTabela);
    } catch (e) {
      _adicionarErro(resultado, null, e.codigo || 'TABELA_AUSENTE', e.message, e.detalhes || {});
      return resultado;
    }

    var camposValidos = {};
    definicao.campos.forEach(function (campo) { camposValidos[campo.nome] = true; });
    Object.keys(registro).forEach(function (chave) {
      if (!camposValidos[chave]) {
        _adicionarErro(resultado, chave, 'CAMPO_DESCONHECIDO', 'O campo "' + chave + '" não existe no schema da tabela "' + nomeTabela + '".');
      }
    });

    definicao.campos.forEach(function (campo) {
      var valor = registro[campo.nome];
      if (valor === undefined && opcoes.parcial) return;

      var parcial;
      if (campo.tipo === 'inteiro') {
        parcial = validarNumero(valor, campo.nome, { obrigatorio: campo.obrigatorio, inteiro: true });
      } else if (campo.tipo === 'decimal') {
        parcial = validarNumero(valor, campo.nome, { obrigatorio: campo.obrigatorio });
      } else if (campo.tipo === 'data') {
        parcial = validarData(valor, campo.nome, { obrigatorio: campo.obrigatorio });
      } else if (campo.tipo === 'data_hora') {
        parcial = validarData(valor, campo.nome, { obrigatorio: campo.obrigatorio, dataHora: true });
      } else if (campo.tipo === 'booleano') {
        parcial = validarTipos(registro, {});
        parcial = _resultado();
        if (OBRAFLOW.Util.ehVazio(valor)) {
          if (campo.obrigatorio) _adicionarErro(parcial, campo.nome, 'OBRIGATORIO', 'O campo "' + campo.nome + '" é obrigatório.');
        } else if (typeof valor !== 'boolean') {
          _adicionarErro(parcial, campo.nome, 'TIPO_INVALIDO', 'O campo "' + campo.nome + '" deve ser booleano.', { valor: valor });
        }
      } else if (campo.tipo === 'json') {
        parcial = _resultado();
        if (OBRAFLOW.Util.ehVazio(valor)) {
          if (campo.obrigatorio) _adicionarErro(parcial, campo.nome, 'OBRIGATORIO', 'O campo "' + campo.nome + '" é obrigatório.');
        } else if (typeof valor === 'string') {
          try { JSON.parse(valor); } catch (e) {
            _adicionarErro(parcial, campo.nome, 'TIPO_INVALIDO', 'O campo "' + campo.nome + '" contém JSON inválido.');
          }
        } else if (!OBRAFLOW.Util.ehObjeto(valor) && !Array.isArray(valor)) {
          _adicionarErro(parcial, campo.nome, 'TIPO_INVALIDO', 'O campo "' + campo.nome + '" deve conter JSON válido.');
        }
      } else {
        parcial = validarTexto(valor, campo.nome, { obrigatorio: campo.obrigatorio, dominio: campo.dominio });
      }

      parcial.erros.forEach(function (erro) { resultado.erros.push(erro); });
      if (!parcial.valido) resultado.valido = false;

      if (campo.fk && !campo.fk.futura && opcoes.validarFk !== false && !OBRAFLOW.Util.ehVazio(valor)) {
        var fk = validarChaveEstrangeira(campo.fk.tabela, valor, campo.nome, campo.obrigatorio);
        fk.erros.forEach(function (erro) { resultado.erros.push(erro); });
        if (!fk.valido) resultado.valido = false;
      }
    });

    return resultado;
  }

  function lancarSeInvalido(resultado, mensagem) {
    if (resultado && resultado.valido) return true;
    throw OBRAFLOW.Util.criarErro(
      'VALIDACAO',
      mensagem || 'Foram encontrados erros de validação.',
      { erros: resultado ? resultado.erros : [] }
    );
  }

  return {
    validarObjeto: validarObjeto,
    validarCamposObrigatorios: validarCamposObrigatorios,
    validarNumero: validarNumero,
    validarTexto: validarTexto,
    validarData: validarData,
    validarIdDominio: validarIdDominio,
    validarIdTecnico: validarIdTecnico,
    validarTipos: validarTipos,
    validarParametros: validarParametros,
    validarChaveEstrangeira: validarChaveEstrangeira,
    validarRegistro: validarRegistro,
    lancarSeInvalido: lancarSeInvalido
  };
})();
