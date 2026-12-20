/**
 * ObraFlow — Auditoria.gs
 *
 * Responsabilidade: infraestrutura de auditoria transversal append-only.
 *
 * Garantias desta camada:
 * - eventos são apenas inseridos e consultados;
 * - nenhuma função pública atualiza ou apaga eventos históricos;
 * - operações concluídas, negadas e com falha podem ser registradas;
 * - valores antes/depois são serializados como texto para preservar evidência.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Auditoria = (function () {
  var RESULTADOS = ['SUCESSO', 'NEGADA', 'FALHA', 'INFO'];

  // A auditoria nunca pode quebrar a operação auditada nem exceder o
  // limite de 50.000 caracteres por célula: valores serializados são
  // limitados com marcador explícito de truncamento (comprimento
  // original preservado no texto), sem perda silenciosa.
  var LIMITE_VALOR_AUDITORIA = 4000;
  var LIMITE_MOTIVO_AUDITORIA = 1000;

  function _limitarTexto(texto, limite) {
    var s = String(texto === null || texto === undefined ? '' : texto);
    if (s.length <= limite) return s;
    return s.substring(0, limite) + '…[TRUNCADO: ' + s.length + ' caracteres no total]';
  }

  function _serializarValor(valor) {
    if (valor === null || valor === undefined) return '';
    if (valor instanceof Date) return valor.toISOString();
    if (typeof valor === 'object') return _limitarTexto(JSON.stringify(OBRAFLOW.Util.serializar(valor)), LIMITE_VALOR_AUDITORIA);
    return _limitarTexto(String(valor), LIMITE_VALOR_AUDITORIA);
  }

  function registrar(evento) {
    if (!OBRAFLOW.Util.ehObjeto(evento)) {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'O evento de auditoria deve ser um objeto.', { campo: 'evento' });
    }

    var registro = {
      // Revisão F02: eventos gerados pelo sistema usam o namespace AUDS-,
      // separado dos IDs importados (AUD-000001..AUD-000012 do arquivo 20 e
      // HIST-* dos históricos TAR). Sem essa separação, o contador do sistema
      // colidia com os IDs originais importados (risco de sobrescrita/omissão
      // silenciosa na migração). Eventos legados AUD- gerados na instalação
      // são tratados por Migracao.reclassificarAuditoriaSistema().
      auditoria_id: evento.auditoria_id || OBRAFLOW.Db.gerarProximoId('Auditoria', 'AUDS', 6),
      data_hora: evento.data_hora ? OBRAFLOW.Util.dataHora(evento.data_hora, 'data_hora') : new Date(),
      usuario_id: evento.usuario_id || '',
      modulo: OBRAFLOW.Util.textoObrigatorio(evento.modulo, 'modulo'),
      operacao: OBRAFLOW.Util.textoObrigatorio(evento.operacao, 'operacao'),
      entidade: OBRAFLOW.Util.textoObrigatorio(evento.entidade, 'entidade'),
      registro_id: evento.registro_id === null || evento.registro_id === undefined ? '' : _limitarTexto(String(evento.registro_id), 500),
      campo: _limitarTexto(evento.campo || '', 200),
      valor_antes: _serializarValor(evento.valor_antes),
      valor_depois: _serializarValor(evento.valor_depois),
      resultado: evento.resultado || 'INFO',
      motivo: _limitarTexto(evento.motivo || '', LIMITE_MOTIVO_AUDITORIA),
      operacao_id: _limitarTexto(evento.operacao_id || '', 500)
    };

    if (RESULTADOS.indexOf(registro.resultado) === -1) {
      throw OBRAFLOW.Util.criarErro(
        'VALIDACAO',
        'Resultado de auditoria inválido: ' + registro.resultado,
        { campo: 'resultado', dominio: RESULTADOS.slice() }
      );
    }

    var validacao = OBRAFLOW.Validacao.validarRegistro('Auditoria', registro, { validarFk: true });
    OBRAFLOW.Validacao.lancarSeInvalido(validacao, 'O evento de auditoria é inválido.');

    return OBRAFLOW.Db.inserir('Auditoria', registro);
  }

  function registrarSucesso(evento) {
    var copia = OBRAFLOW.Util.clonarProfundo(evento || {});
    copia.resultado = 'SUCESSO';
    return registrar(copia);
  }

  function registrarNegada(evento) {
    var copia = OBRAFLOW.Util.clonarProfundo(evento || {});
    copia.resultado = 'NEGADA';
    return registrar(copia);
  }

  function registrarFalha(evento) {
    var copia = OBRAFLOW.Util.clonarProfundo(evento || {});
    copia.resultado = 'FALHA';
    return registrar(copia);
  }

  function consultar(filtros, paginacao) {
    filtros = filtros || {};
    paginacao = paginacao || {};
    var pagina = Math.max(1, Math.floor(Number(paginacao.pagina || 1)));
    var tamanho = Math.min(200, Math.max(1, Math.floor(Number(paginacao.tamanho || 50))));

    var dataInicio = filtros.data_inicio ? OBRAFLOW.Util.dataHora(filtros.data_inicio, 'data_inicio').getTime() : null;
    var dataFim = filtros.data_fim ? OBRAFLOW.Util.dataHora(filtros.data_fim, 'data_fim').getTime() : null;

    var filtrados = OBRAFLOW.Db.lerTabela('Auditoria').filter(function (evento) {
      if (filtros.modulo && evento.modulo !== filtros.modulo) return false;
      if (filtros.entidade && evento.entidade !== filtros.entidade) return false;
      if (filtros.registro_id && String(evento.registro_id) !== String(filtros.registro_id)) return false;
      if (filtros.usuario_id && String(evento.usuario_id) !== String(filtros.usuario_id)) return false;
      if (filtros.operacao_id && String(evento.operacao_id) !== String(filtros.operacao_id)) return false;
      if (filtros.resultado && evento.resultado !== filtros.resultado) return false;
      var tempo = evento.data_hora instanceof Date ? evento.data_hora.getTime() : new Date(evento.data_hora).getTime();
      if (dataInicio !== null && tempo < dataInicio) return false;
      if (dataFim !== null && tempo > dataFim) return false;
      return true;
    });

    filtrados.sort(function (a, b) {
      var ta = a.data_hora instanceof Date ? a.data_hora.getTime() : new Date(a.data_hora).getTime();
      var tb = b.data_hora instanceof Date ? b.data_hora.getTime() : new Date(b.data_hora).getTime();
      if (tb !== ta) return tb - ta;
      return String(b.auditoria_id).localeCompare(String(a.auditoria_id));
    });

    var total = filtrados.length;
    var inicio = (pagina - 1) * tamanho;
    return {
      itens: filtrados.slice(inicio, inicio + tamanho),
      total: total,
      pagina: pagina,
      tamanho: tamanho,
      total_paginas: total === 0 ? 0 : Math.ceil(total / tamanho)
    };
  }

  function listarUltimos(limite) {
    return consultar({}, { pagina: 1, tamanho: limite || 50 }).itens;
  }

  return {
    RESULTADOS: RESULTADOS.slice(),
    registrar: registrar,
    registrarSucesso: registrarSucesso,
    registrarNegada: registrarNegada,
    registrarFalha: registrarFalha,
    consultar: consultar,
    listarUltimos: listarUltimos
  };
})();
