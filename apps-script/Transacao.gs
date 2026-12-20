/**
 * ObraFlow — Transacao.gs
 *
 * Responsabilidade: coordenar operações de escrita com LockService, idempotência,
 * registro em Operacoes e estrutura de recuperação.
 *
 * Garantias reais e limitações:
 * - O Google Sheets NÃO possui transações ACID. Este módulo não declara o contrário.
 * - O lock serializa escritas do script e reduz intercalações entre execuções.
 * - A tabela Operacoes permite reconhecer reenvios, operações concluídas, falhas e
 *   operações PROCESSANDO antigas que exigem inspeção.
 * - Uma operação incompleta nunca autoriza compensações financeiras ou físicas
 *   automáticas. A recuperação identifica o que foi gravado e exige conclusão
 *   idempotente ou intervenção registrada; não inventa pagamentos, recebimentos,
 *   devoluções ou movimentações.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Transacao = (function () {
  var _lockAtivo = false;

  function estaComLock() {
    return _lockAtivo;
  }

  function comLock(funcao, opcoes) {
    opcoes = opcoes || {};
    if (typeof funcao !== 'function') {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A operação com lock exige uma função executável.', { campo: 'funcao' });
    }
    if (_lockAtivo) {
      throw OBRAFLOW.Util.criarErro('ERRO_INTERNO', 'Transações aninhadas não são permitidas. Orquestre a operação em uma única unidade de trabalho.', {});
    }

    var timeout = opcoes.timeoutMs || OBRAFLOW.Config.obterTimeoutLockMs();
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(timeout)) {
      throw OBRAFLOW.Util.criarErro(
        'OPERACAO_EM_ANDAMENTO',
        'Outra operação está em andamento. Aguarde alguns segundos e tente novamente.',
        { timeout_ms: timeout }
      );
    }

    _lockAtivo = true;
    try {
      return funcao();
    } finally {
      _lockAtivo = false;
      lock.releaseLock();
    }
  }

  function _parseResultado(operacao) {
    if (!operacao) return null;
    return operacao.resultado_json === undefined ? null : operacao.resultado_json;
  }

  function obterOperacao(operacaoId) {
    return OBRAFLOW.Db.obterPorId('Operacoes', operacaoId);
  }

  function obterOperacaoPorChave(chaveIdempotencia) {
    var operacoes = OBRAFLOW.Db.lerTabela('Operacoes').filter(function (operacao) {
      return String(operacao.chave_idempotencia) === String(chaveIdempotencia);
    });
    if (operacoes.length === 0) return null;
    operacoes.sort(function (a, b) {
      var ta = a.data_inicio instanceof Date ? a.data_inicio.getTime() : new Date(a.data_inicio).getTime();
      var tb = b.data_inicio instanceof Date ? b.data_inicio.getTime() : new Date(b.data_inicio).getTime();
      return tb - ta;
    });
    return operacoes[0];
  }

  function _idadeMs(operacao) {
    var inicio = operacao.data_inicio instanceof Date ? operacao.data_inicio.getTime() : new Date(operacao.data_inicio).getTime();
    return Math.max(0, Date.now() - inicio);
  }

  function executar(tipo, chaveIdempotencia, funcao, opcoes) {
    opcoes = opcoes || {};
    tipo = OBRAFLOW.Util.textoObrigatorio(tipo, 'tipo');
    chaveIdempotencia = OBRAFLOW.Util.textoObrigatorio(chaveIdempotencia, 'chave_idempotencia');
    if (typeof funcao !== 'function') {
      throw OBRAFLOW.Util.criarErro('VALIDACAO', 'A transação exige uma função executável.', { campo: 'funcao' });
    }

    return comLock(function () {
      OBRAFLOW.Db.validarCabecalhos('Operacoes');
      var existente = obterOperacaoPorChave(chaveIdempotencia);
      var operacaoId;
      var tentativas = 1;

      if (existente) {
        if (existente.status === 'CONCLUIDA') {
          return {
            repetida: true,
            operacao_id: existente.operacao_id,
            status: 'CONCLUIDA',
            resultado: _parseResultado(existente)
          };
        }
        if (existente.status === 'PROCESSANDO') {
          var idade = _idadeMs(existente);
          var limite = opcoes.limiteProcessandoMs || OBRAFLOW.Config.obterLimiteProcessandoMs();
          throw OBRAFLOW.Util.criarErro(
            idade <= limite ? 'OPERACAO_EM_ANDAMENTO' : 'OPERACAO_INCOMPLETA',
            idade <= limite
              ? 'Já existe uma operação em andamento com esta chave de idempotência.'
              : 'Existe uma operação incompleta com esta chave de idempotência. Inspecione o que foi gravado antes de qualquer nova tentativa.',
            {
              operacao_id: existente.operacao_id,
              chave_idempotencia: chaveIdempotencia,
              status: existente.status,
              idade_ms: idade,
              limite_ms: limite,
              instrucao: 'Use identificarOperacoesIncompletas() e, após inspeção, concluir de forma idempotente ou marcarParaIntervencao().'
            }
          );
        }
        if (existente.status === 'FALHA') {
          if (opcoes.reexecutarFalha !== true) {
            throw OBRAFLOW.Util.criarErro(
              'CONFLITO_IDEMPOTENCIA',
              'Esta chave de idempotência já foi utilizada por uma operação que falhou. Reexecute apenas após verificar a causa e autorizar reexecutarFalha.',
              { operacao_id: existente.operacao_id, chave_idempotencia: chaveIdempotencia, status: existente.status }
            );
          }
          operacaoId = existente.operacao_id;
          tentativas = Number(existente.tentativas || 1) + 1;
          OBRAFLOW.Db.atualizar('Operacoes', operacaoId, {
            status: 'PROCESSANDO',
            data_inicio: new Date(),
            data_fim: null,
            resultado_json: null,
            erro_codigo: '',
            erro_mensagem: '',
            usuario_id: opcoes.usuario_id || existente.usuario_id || '',
            tentativas: tentativas,
            atualizado_em: new Date()
          });
        }
      }

      if (!operacaoId) {
        operacaoId = OBRAFLOW.Util.gerarIdTecnico('OPR');
        OBRAFLOW.Db.inserir('Operacoes', {
          operacao_id: operacaoId,
          chave_idempotencia: chaveIdempotencia,
          tipo: tipo,
          status: 'PROCESSANDO',
          data_inicio: new Date(),
          data_fim: null,
          resultado_json: null,
          erro_codigo: '',
          erro_mensagem: '',
          usuario_id: opcoes.usuario_id || '',
          tentativas: tentativas,
          atualizado_em: new Date()
        });
      }

      try {
        var resultado = funcao({
          operacao_id: operacaoId,
          chave_idempotencia: chaveIdempotencia,
          tipo: tipo,
          usuario_id: opcoes.usuario_id || ''
        });
        var resultadoSerializavel = OBRAFLOW.Util.serializar(resultado === undefined ? {} : resultado);

        OBRAFLOW.Db.atualizar('Operacoes', operacaoId, {
          status: 'CONCLUIDA',
          data_fim: new Date(),
          resultado_json: resultadoSerializavel,
          erro_codigo: '',
          erro_mensagem: '',
          atualizado_em: new Date()
        });

        if (opcoes.auditar !== false) {
          OBRAFLOW.Auditoria.registrarSucesso({
            usuario_id: opcoes.usuario_id || '',
            modulo: opcoes.modulo || 'Transacao',
            operacao: tipo,
            entidade: opcoes.entidade || 'Operacoes',
            registro_id: opcoes.registro_id || operacaoId,
            resultado: 'SUCESSO',
            motivo: opcoes.motivo || 'Operação concluída.',
            operacao_id: operacaoId
          });
        }

        return {
          repetida: false,
          operacao_id: operacaoId,
          status: 'CONCLUIDA',
          resultado: resultadoSerializavel
        };
      } catch (e) {
        var codigo = e.codigo || 'ERRO_INTERNO';
        try {
          OBRAFLOW.Db.atualizar('Operacoes', operacaoId, {
            status: 'FALHA',
            data_fim: new Date(),
            erro_codigo: codigo,
            erro_mensagem: e.message,
            atualizado_em: new Date()
          });
        } catch (erroAtualizacao) {
          Logger.log('ObraFlow: falha ao marcar operação como FALHA: ' + erroAtualizacao.message);
        }
        try {
          if (opcoes.auditar !== false) {
            OBRAFLOW.Auditoria.registrarFalha({
              usuario_id: opcoes.usuario_id || '',
              modulo: opcoes.modulo || 'Transacao',
              operacao: tipo,
              entidade: opcoes.entidade || 'Operacoes',
              registro_id: opcoes.registro_id || operacaoId,
              resultado: 'FALHA',
              motivo: codigo + ': ' + e.message,
              operacao_id: operacaoId
            });
          }
        } catch (erroAuditoria) {
          Logger.log('ObraFlow: falha ao auditar operação com erro: ' + erroAuditoria.message);
        }
        e.detalhes = e.detalhes || {};
        e.detalhes.operacao_id = operacaoId;
        throw e;
      }
    }, opcoes);
  }

  function identificarOperacoesIncompletas(limiteMs) {
    var limite = limiteMs === undefined ? OBRAFLOW.Config.obterLimiteProcessandoMs() : Number(limiteMs);
    return OBRAFLOW.Db.lerTabela('Operacoes')
      .filter(function (operacao) { return operacao.status === 'PROCESSANDO' && _idadeMs(operacao) > limite; })
      .map(function (operacao) {
        return {
          operacao_id: operacao.operacao_id,
          chave_idempotencia: operacao.chave_idempotencia,
          tipo: operacao.tipo,
          status: operacao.status,
          data_inicio: operacao.data_inicio instanceof Date ? operacao.data_inicio.toISOString() : String(operacao.data_inicio),
          idade_ms: _idadeMs(operacao),
          usuario_id: operacao.usuario_id || '',
          tentativas: operacao.tentativas,
          instrucao: 'Inspecionar os registros gravados com este operacao_id antes de concluir ou intervir. Nenhuma compensação automática foi gerada.'
        };
      });
  }

  function marcarParaIntervencao(operacaoId, motivo, usuarioId) {
    motivo = OBRAFLOW.Util.textoObrigatorio(motivo, 'motivo');
    return comLock(function () {
      var operacao = obterOperacao(operacaoId);
      if (!operacao) {
        throw OBRAFLOW.Util.criarErro('NAO_ENCONTRADO', 'Operação não encontrada: ' + operacaoId, { operacao_id: operacaoId });
      }
      if (operacao.status !== 'PROCESSANDO') {
        throw OBRAFLOW.Util.criarErro('VALIDACAO', 'Somente operações PROCESSANDO podem ser marcadas para intervenção.', { operacao_id: operacaoId, status: operacao.status });
      }
      var atualizada = OBRAFLOW.Db.atualizar('Operacoes', operacaoId, {
        status: 'FALHA',
        data_fim: new Date(),
        erro_codigo: 'INTERVENCAO_NECESSARIA',
        erro_mensagem: motivo,
        resultado_json: { intervencao_necessaria: true, motivo: motivo },
        atualizado_em: new Date()
      });
      OBRAFLOW.Auditoria.registrarFalha({
        usuario_id: usuarioId || '',
        modulo: 'Transacao',
        operacao: 'MARCAR_INTERVENCAO',
        entidade: 'Operacoes',
        registro_id: operacaoId,
        resultado: 'FALHA',
        motivo: motivo,
        operacao_id: operacaoId
      });
      return atualizada;
    });
  }

  return {
    estaComLock: estaComLock,
    comLock: comLock,
    executar: executar,
    obterOperacao: obterOperacao,
    obterOperacaoPorChave: obterOperacaoPorChave,
    identificarOperacoesIncompletas: identificarOperacoesIncompletas,
    marcarParaIntervencao: marcarParaIntervencao
  };
})();
