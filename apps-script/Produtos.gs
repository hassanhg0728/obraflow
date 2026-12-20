/**
 * ObraFlow — Produtos.gs (F06)
 *
 * Responsabilidade: catálogo de produtos e categorias (ARQ-01 F06 —
 * Produtos e categorias; critério: 200 produtos migrados conferem e as
 * conversões independentes compra/venda ↔ estoque estão corretas,
 * ex. PROD-000182 milheiro→unidade fc=1000).
 *
 * Regras:
 * - Backend autoritativo: categoria (texto) é derivada de Categorias,
 *   margem_bruta_simulada_% é recalculada (preço−custo)/preço×100 e o
 *   saldo de estoque vem só das movimentações (Σ entradas − Σ saídas).
 *   Nenhum valor derivado enviado pelo cliente é aceito como verdade.
 * - Fatores de conversão independentes (TAR-01): fc e fv nunca são
 *   presumidos iguais. Unidades iguais exigem fator 1; unidades
 *   diferentes exigem fator > 1 (CB-26). Conversões usam o CB-03.
 * - Estoque inicial de produto novo é zero: saldo só nasce de
 *   movimentação (F08). estoque_inicial_simulado é parâmetro histórico
 *   do catálogo migrado e é imutável; produto novo nasce com 0.
 * - SKU e produto_id são imutáveis (itens e movimentações guardam o
 *   SKU como referência histórica). Cadastros nunca são apagados:
 *   inativar (status Inativo) preserva o histórico.
 * - Custo e margem são restritos ao Proprietário (PEN-01, via
 *   Permissoes.filtrarCampos). A margem aqui é a simulada do catálogo
 *   TAR-01; margem definitiva via CMP aguarda o gate TAR-04B (F16) —
 *   nenhum valor de valorização/CMP é calculado nesta fase.
 * - Escritas passam por Transacao (lock + idempotência + Operacoes),
 *   com auditoria detalhada antes/depois e invalidação do cache do
 *   dashboard (F05). Validações acontecem antes de qualquer escrita.
 * - Domínios do esquema gerados dos valores observados na base TAR-08
 *   são estendidos (nunca reduzidos) com os valores do catálogo e os
 *   valores F06 (status Inativo, origem Cadastro manual etc.), no
 *   mesmo padrão da extensão F03 (Schema.estenderDominio).
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.Produtos = (function () {
  var MODULO_ID = 'MOD-01';
  var MODULO = 'Produtos e Catálogo';
  var STATUS_PRODUTO = ['Ativo', 'Inativo'];
  var ORIGEM_MANUAL = 'Cadastro manual';
  var ORIGEM_SUBCAT_MANUAL = 'CADASTRO_MANUAL';
  var STATUS_MARCA_PADRAO = 'Não validado';
  var OBSERVACAO_PADRAO = 'Produto cadastrado manualmente no ObraFlow.';
  var CAMPOS_EDITAVEIS_PRODUTO = [
    'produto', 'apresentacao', 'marca_referencia', 'codigo_barras',
    'categoria_id', 'subcategoria_id', 'subcategoria',
    'unidade_compra', 'unidade_estoque', 'unidade_venda',
    'fator_conversao_compra_estoque', 'fator_conversao_venda_estoque',
    'custo_compra_simulado_R$', 'preco_venda_simulado_R$',
    'estoque_minimo_simulado', 'estoque_maximo_simulado',
    'localizacao_estoque', 'status_validacao_marca', 'observacoes'
  ];

  // ---------- extensão de domínios (padrão F03) ----------

  function _estender(tabela, campo, valores) {
    var limpos = (valores || []).filter(function (v) { return v !== null && v !== undefined && String(v) !== ''; })
      .map(function (v) { return String(v); });
    if (!limpos.length) return;
    OBRAFLOW.Schema.estenderDominio(tabela, campo, limpos);
  }

  /**
   * Registra as extensões de domínio da F06: valores fixos novos +
   * valores já presentes no catálogo (categorias/unidades criadas em
   * execuções anteriores). Idempotente e somente aditivo.
   */
  function registrarExtensaoF06() {
    OBRAFLOW.Permissoes.registrarExtensaoF03();
    _estender('Produtos', 'status', STATUS_PRODUTO);
    _estender('Produtos', 'origem_dados', [ORIGEM_MANUAL]);
    _estender('Produtos', 'status_validacao_marca', [STATUS_MARCA_PADRAO]);
    _estender('Produtos', 'observacoes', [OBSERVACAO_PADRAO]);
    _estender('Subcategorias', 'origem', [ORIGEM_SUBCAT_MANUAL]);
    try {
      var categorias = OBRAFLOW.Db.lerTabela('Categorias');
      _estender('Categorias', 'categoria_id', categorias.map(function (c) { return c.categoria_id; }));
      _estender('Categorias', 'categoria', categorias.map(function (c) { return c.categoria; }));
      _estender('Categorias', 'descricao', categorias.map(function (c) { return c.descricao; }));
      // Produtos.categoria_id não possui domínio (é FK para Categorias);
      // a integridade é garantida pela validação do serviço.
      _estender('Produtos', 'categoria', categorias.map(function (c) { return c.categoria; }));
      var unidades = OBRAFLOW.Db.lerTabela('Unidades').map(function (u) { return u.codigo; });
      _estender('Produtos', 'unidade_compra', unidades);
      _estender('Produtos', 'unidade_estoque', unidades);
      _estender('Produtos', 'unidade_venda', unidades);
      var produtos = OBRAFLOW.Db.lerTabela('Produtos');
      _estender('Produtos', 'localizacao_estoque', produtos.map(function (p) { return p.localizacao_estoque; }));
      _estender('Produtos', 'observacoes', produtos.map(function (p) { return p.observacoes; }));
      _estender('Produtos', 'status_validacao_marca', produtos.map(function (p) { return p.status_validacao_marca; }));
      _estender('Produtos', 'origem_dados', produtos.map(function (p) { return p.origem_dados; }));
    } catch (e) {
      // Sem banco instalado ainda (ex.: validação de esquema): as
      // extensões fixas acima bastam; as dinâmicas rodam na próxima
      // chamada com o banco disponível.
      if (e.codigo !== 'TABELA_AUSENTE' && e.codigo !== 'CONFIG_AUSENTE' && e.codigo !== 'CONFIG_INVALIDA') throw e;
    }
    return { extensao: 'F06', registrada: true };
  }

  // ---------- utilidades internas ----------

  function _erroValidacao(mensagem, detalhes) {
    return OBRAFLOW.Util.criarErro('VALIDACAO', mensagem, detalhes || {});
  }

  function _normalizar(texto) {
    return OBRAFLOW.Util.normalizarTextoBusca(texto === null || texto === undefined ? '' : String(texto));
  }

  function _texto(dados, campo, obrigatorio, maximo) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return '';
    }
    var texto = String(valor).trim();
    if (maximo && texto.length > maximo) {
      throw _erroValidacao('O campo "' + campo + '" deve ter no máximo ' + maximo + ' caracteres.', { campo: campo, tamanho: texto.length });
    }
    return texto;
  }

  function _inteiro(dados, campo, obrigatorio, padrao) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return padrao;
    }
    var numero = OBRAFLOW.Util.numeroObrigatorio(valor, campo);
    if (Math.floor(numero) !== numero) {
      throw _erroValidacao('O campo "' + campo + '" deve ser um número inteiro.', { campo: campo, valor: valor });
    }
    return numero;
  }

  function _decimal(dados, campo, obrigatorio) {
    var valor = dados ? dados[campo] : undefined;
    if (OBRAFLOW.Util.ehVazio(valor)) {
      if (obrigatorio) throw _erroValidacao('O campo "' + campo + '" é obrigatório.', { campo: campo });
      return null;
    }
    return OBRAFLOW.Util.round2(OBRAFLOW.Util.numeroObrigatorio(valor, campo));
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

  function _invalidarDashboard() {
    try { OBRAFLOW.Dashboard.invalidarCache(); } catch (e) { /* cache é otimização */ }
  }

  function _chave(dados, prefixo) {
    var chave = dados && dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    return chave || OBRAFLOW.Util.gerarIdTecnico(prefixo);
  }

  /**
   * Idempotência nas criações: se a chave já concluiu uma operação,
   * devolve o resultado original (repetida=true) ANTES das validações
   * de unicidade — um reenvio legítimo encontraria o próprio registro
   * criado e seria rejeitado como duplicado. Mesma semântica de
   * Transacao.executar para operações concluídas.
   */
  function _repetidaSeConcluida(chave) {
    var existente = OBRAFLOW.Transacao.obterOperacaoPorChave(chave);
    if (existente && existente.status === 'CONCLUIDA') {
      var resultado = OBRAFLOW.Util.clonarProfundo(existente.resultado_json || {});
      resultado.repetida = true;
      resultado.operacao_id = existente.operacao_id;
      return resultado;
    }
    return null;
  }

  function _exigir(sessao, acao) {
    return OBRAFLOW.Permissoes.exigir(sessao.perfil_acesso, MODULO, acao, { modulo_id: MODULO_ID, usuario_id: sessao.usuario_id });
  }

  function _filtrar(sessao, registro) {
    return OBRAFLOW.Permissoes.filtrarCampos(sessao.perfil_acesso, MODULO, registro);
  }

  // ---------- consultas de apoio ----------

  function _categoriaPorId(categoriaId) {
    return OBRAFLOW.Db.obterPorId('Categorias', categoriaId);
  }

  function _subcategoriasDaCategoria(categoriaId) {
    return OBRAFLOW.Db.lerTabela('Subcategorias').filter(function (s) {
      return String(s.categoria_id) === String(categoriaId);
    });
  }

  function _subcategoriaPorNome(categoriaId, nome) {
    var alvo = _normalizar(nome);
    var lista = _subcategoriasDaCategoria(categoriaId);
    for (var i = 0; i < lista.length; i++) {
      if (_normalizar(lista[i].nome_subcategoria) === alvo) return lista[i];
    }
    return null;
  }

  function _unidadeAtiva(codigo, campo) {
    var alvo = String(codigo || '').trim();
    var unidades = OBRAFLOW.Db.lerTabela('Unidades');
    for (var i = 0; i < unidades.length; i++) {
      if (String(unidades[i].codigo) === alvo) {
        if (unidades[i].status_unidade !== 'Ativa') {
          throw _erroValidacao('A unidade "' + alvo + '" está inativa e não pode ser usada em novos cadastros.', { campo: campo, valor: alvo });
        }
        return unidades[i];
      }
    }
    throw _erroValidacao('Unidade não cadastrada: "' + alvo + '". Cadastre a unidade antes de usá-la.', { campo: campo, valor: alvo });
  }

  // Otimizacao (2.7.1): mesmo cache de saldos do Estoque (mapa
  // numerico), invalidado pela mesma versao compartilhada.
  function _saldosPorProduto() {
    var versao = '1';
    try {
      versao = CacheService.getScriptCache().get('obraflow_saldos_versao') || '1';
      var emCache = CacheService.getScriptCache().get('obraflow_saldos_produtos_v' + versao);
      if (emCache) return JSON.parse(emCache);
    } catch (e) { /* segue com o calculo */ }
    var calculado = _calcularSaldosPorProduto();
    try {
      CacheService.getScriptCache().put('obraflow_saldos_produtos_v' + versao, JSON.stringify(calculado), 21600);
    } catch (e) { /* resultado segue valido sem cache */ }
    return calculado;
  }

  function _calcularSaldosPorProduto() {
    var saldos = {};
    OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').forEach(function (m) {
      var id = String(m.produto_id);
      saldos[id] = (saldos[id] || 0) + (Number(m.quantidade_entrada) || 0) - (Number(m.quantidade_saida) || 0);
    });
    Object.keys(saldos).forEach(function (id) { saldos[id] = OBRAFLOW.Util.roundQuantidade(saldos[id]); });
    return saldos;
  }

  function _situacaoEstoque(produto, saldo) {
    var minimo = Number(produto.estoque_minimo_simulado) || 0;
    var maximo = Number(produto.estoque_maximo_simulado) || 0;
    if (saldo < 0) return 'NEGATIVO';
    if (saldo < minimo) return 'ABAIXO_DO_MINIMO';
    if (saldo === 0) return 'SEM_ESTOQUE';
    if (maximo > 0 && saldo > maximo) return 'ACIMA_DO_MAXIMO';
    return 'OK';
  }

  function _margemSimulada(custo, preco) {
    if (!(preco > 0)) return 0;
    return OBRAFLOW.Util.round2((preco - custo) / preco * 100);
  }

  function _proximoIdNumerico(tabela, campoPk, padrao, prefixo, largura) {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
      var m = padrao.exec(String(r[campoPk] || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    OBRAFLOW.Db.sincronizarContador(tabela, maximo, prefixo);
    return OBRAFLOW.Db.gerarProximoId(tabela, prefixo, largura);
  }

  function _proximaCategoriaId() {
    var maximo = 0;
    OBRAFLOW.Db.lerTabela('Categorias').forEach(function (c) {
      var m = /^CAT(\d+)$/.exec(String(c.categoria_id || ''));
      if (m) maximo = Math.max(maximo, parseInt(m[1], 10));
    });
    var numero = maximo + 1;
    return 'CAT' + (numero < 10 ? '0' + numero : String(numero));
  }

  function _gerarSku(categoriaId) {
    var m = /^CAT(\d+)$/.exec(String(categoriaId || ''));
    var prefixo = m ? OBRAFLOW.Util.preencherZeros(parseInt(m[1], 10), 2) : '00';
    var maximo = 0;
    var padrao = new RegExp('^' + prefixo + '-(\\d+)$');
    OBRAFLOW.Db.lerTabela('Produtos').forEach(function (p) {
      var achado = padrao.exec(String(p.sku || ''));
      if (achado) maximo = Math.max(maximo, parseInt(achado[1], 10));
    });
    return prefixo + '-' + OBRAFLOW.Util.preencherZeros(maximo + 1, 4);
  }

  function _validarSkuUnico(sku, ignorarProdutoId) {
    var alvo = _normalizar(sku);
    var conflito = OBRAFLOW.Db.lerTabela('Produtos').filter(function (p) {
      return _normalizar(p.sku) === alvo && String(p.produto_id) !== String(ignorarProdutoId || '');
    })[0];
    if (conflito) {
      throw _erroValidacao('Já existe um produto com o SKU "' + sku + '": ' + conflito.produto_id + '.', { campo: 'sku', valor: sku, produto_id: conflito.produto_id });
    }
  }

  function _validarCodigoBarrasUnico(codigoBarras, ignorarProdutoId) {
    if (!codigoBarras) return;
    var conflito = OBRAFLOW.Db.lerTabela('Produtos').filter(function (p) {
      return String(p.codigo_barras || '') === String(codigoBarras) && String(p.produto_id) !== String(ignorarProdutoId || '');
    })[0];
    if (conflito) {
      throw _erroValidacao('Já existe um produto com o código de barras "' + codigoBarras + '": ' + conflito.produto_id + '.', { campo: 'codigo_barras', valor: codigoBarras, produto_id: conflito.produto_id });
    }
  }

  function _validarConversao(unidadeOrigem, unidadeEstoque, fator, campoFator, rotulo) {
    if (unidadeOrigem === unidadeEstoque && fator !== 1) {
      throw _erroValidacao('Com unidade de ' + rotulo + ' igual à de estoque ("' + unidadeEstoque + '"), o fator de conversão deve ser 1.', { campo: campoFator, valor: fator });
    }
    if (unidadeOrigem !== unidadeEstoque && !(fator > 1)) {
      throw _erroValidacao('Com unidade de ' + rotulo + ' ("' + unidadeOrigem + '") diferente da de estoque ("' + unidadeEstoque + '"), o fator de conversão deve ser maior que 1.', { campo: campoFator, valor: fator });
    }
  }

  /**
   * Resolve a subcategoria de um produto: por ID (validando a
   * categoria), por nome existente ou criando uma nova quando o nome
   * é novo (sinalizado em `criada`). Retorna { registro, criada }.
   */
  function _resolverSubcategoria(categoriaId, dados, sessao, operacaoId) {
    var subcategoriaId = dados && dados.subcategoria_id ? String(dados.subcategoria_id).trim() : '';
    if (subcategoriaId) {
      var porId = OBRAFLOW.Db.obterPorId('Subcategorias', subcategoriaId);
      if (!porId) {
        throw _erroValidacao('Subcategoria não encontrada: ' + subcategoriaId, { campo: 'subcategoria_id', valor: subcategoriaId });
      }
      if (String(porId.categoria_id) !== String(categoriaId)) {
        throw _erroValidacao('A subcategoria "' + porId.nome_subcategoria + '" pertence à categoria ' + porId.categoria_id + ', não a ' + categoriaId + '.', { campo: 'subcategoria_id', valor: subcategoriaId });
      }
      return { registro: porId, criada: false };
    }
    var nome = _texto(dados, 'subcategoria', true, 120);
    var existente = _subcategoriaPorNome(categoriaId, nome);
    if (existente) return { registro: existente, criada: false };
    var criada = _inserirSubcategoria(categoriaId, nome, sessao, operacaoId);
    return { registro: criada, criada: true };
  }

  function _inserirSubcategoria(categoriaId, nome, sessao, operacaoId) {
    var registro = {
      subcategoria_id: _proximoIdNumerico('Subcategorias', 'subcategoria_id', /^SUBCAT-(\d+)$/, 'SUBCAT', 3),
      categoria_id: categoriaId,
      nome_subcategoria: nome,
      origem: ORIGEM_SUBCAT_MANUAL
    };
    var inserida = OBRAFLOW.Db.inserir('Subcategorias', registro);
    _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'SUBCATEGORIA_CRIADA',
      entidade: 'Subcategorias', registro_id: inserida.subcategoria_id,
      valor_depois: { categoria_id: categoriaId, nome_subcategoria: nome },
      motivo: 'Subcategoria criada na F06.', operacao_id: operacaoId || ''
    });
    return inserida;
  }

  function _validarDadosProduto(dados, produtoAtual) {
    var avisos = [];
    var categoriaId = _texto(dados, 'categoria_id', true, 20);
    var categoria = _categoriaPorId(categoriaId);
    if (!categoria) {
      throw _erroValidacao('Categoria não encontrada: ' + categoriaId, { campo: 'categoria_id', valor: categoriaId });
    }
    var unidadeCompra = _texto(dados, 'unidade_compra', true, 20);
    var unidadeEstoque = _texto(dados, 'unidade_estoque', true, 20);
    var unidadeVenda = _texto(dados, 'unidade_venda', true, 20);
    _unidadeAtiva(unidadeCompra, 'unidade_compra');
    _unidadeAtiva(unidadeEstoque, 'unidade_estoque');
    _unidadeAtiva(unidadeVenda, 'unidade_venda');
    var fc = _inteiro(dados, 'fator_conversao_compra_estoque', true);
    var fv = _inteiro(dados, 'fator_conversao_venda_estoque', true);
    if (!(fc > 0)) throw _erroValidacao('O fator de conversão compra→estoque deve ser maior que zero.', { campo: 'fator_conversao_compra_estoque', valor: fc });
    if (!(fv > 0)) throw _erroValidacao('O fator de conversão venda→estoque deve ser maior que zero.', { campo: 'fator_conversao_venda_estoque', valor: fv });
    _validarConversao(unidadeCompra, unidadeEstoque, fc, 'fator_conversao_compra_estoque', 'compra');
    _validarConversao(unidadeVenda, unidadeEstoque, fv, 'fator_conversao_venda_estoque', 'venda');

    var custo = _decimal(dados, 'custo_compra_simulado_R$', true);
    var preco = _decimal(dados, 'preco_venda_simulado_R$', true);
    if (!(custo > 0)) throw _erroValidacao('O custo de compra deve ser maior que zero.', { campo: 'custo_compra_simulado_R$', valor: custo });
    if (!(preco > 0)) throw _erroValidacao('O preço de venda deve ser maior que zero.', { campo: 'preco_venda_simulado_R$', valor: preco });
    if (preco < custo) avisos.push('PRECO_ABAIXO_DO_CUSTO: preço de venda menor que o custo de referência do catálogo.');
    if (fc !== 1) avisos.push('MARGEM_SIMULADA_COM_CONVERSAO: a margem simulada compara custo (unidade de compra) e preço (unidade de venda); a margem definitiva via CMP aguarda o gate TAR-04B.');

    var minimo = _inteiro(dados, 'estoque_minimo_simulado', false, 0);
    var maximo = _inteiro(dados, 'estoque_maximo_simulado', false, 0);
    if (minimo < 0) throw _erroValidacao('O estoque mínimo não pode ser negativo.', { campo: 'estoque_minimo_simulado', valor: minimo });
    if (maximo < 0) throw _erroValidacao('O estoque máximo não pode ser negativo.', { campo: 'estoque_maximo_simulado', valor: maximo });
    if (maximo > 0 && maximo < minimo) {
      throw _erroValidacao('O estoque máximo deve ser maior ou igual ao mínimo (ou 0 para sem teto).', { campo: 'estoque_maximo_simulado', valor: maximo, estoque_minimo_simulado: minimo });
    }

    var codigoBarras = _texto(dados, 'codigo_barras', false, 20);
    if (codigoBarras && !/^[0-9A-Za-z-]+$/.test(codigoBarras)) {
      throw _erroValidacao('O código de barras deve conter apenas letras, números e hífens.', { campo: 'codigo_barras', valor: codigoBarras });
    }
    _validarCodigoBarrasUnico(codigoBarras, produtoAtual ? produtoAtual.produto_id : null);

    return {
      categoria: categoria,
      valores: {
        produto: _texto(dados, 'produto', true, 200),
        apresentacao: _texto(dados, 'apresentacao', true, 120),
        marca_referencia: _texto(dados, 'marca_referencia', true, 120),
        codigo_barras: codigoBarras,
        categoria_id: categoriaId,
        categoria: categoria.categoria,
        unidade_compra: unidadeCompra,
        unidade_estoque: unidadeEstoque,
        unidade_venda: unidadeVenda,
        fator_conversao_compra_estoque: fc,
        fator_conversao_venda_estoque: fv,
        'custo_compra_simulado_R$': custo,
        'preco_venda_simulado_R$': preco,
        'margem_bruta_simulada_%': _margemSimulada(custo, preco),
        estoque_minimo_simulado: minimo,
        estoque_maximo_simulado: maximo,
        localizacao_estoque: _texto(dados, 'localizacao_estoque', true, 60),
        status_validacao_marca: _texto(dados, 'status_validacao_marca', false, 200) || STATUS_MARCA_PADRAO,
        observacoes: _texto(dados, 'observacoes', false, 500) || OBSERVACAO_PADRAO
      },
      avisos: avisos
    };
  }

  function _prepararDominiosDoProduto(valores) {
    _estender('Produtos', 'localizacao_estoque', [valores.localizacao_estoque]);
    _estender('Produtos', 'observacoes', [valores.observacoes]);
    _estender('Produtos', 'status_validacao_marca', [valores.status_validacao_marca]);
    _estender('Produtos', 'categoria', [valores.categoria]);
  }

  function _resumoProduto(sessao, produto, saldos) {
    var saldo = saldos && saldos[String(produto.produto_id)] !== undefined ? saldos[String(produto.produto_id)] : 0;
    var saida = _filtrar(sessao, produto);
    saida.saldo_estoque = saldo;
    saida.situacao_estoque = _situacaoEstoque(produto, saldo);
    return saida;
  }

  // ---------- leitura ----------

  function catalogo(sessao) {
    registrarExtensaoF06();
    _exigir(sessao, 'visualizar');
    var produtos = OBRAFLOW.Db.lerTabela('Produtos');
    var categorias = OBRAFLOW.Db.lerTabela('Categorias').map(function (c) {
      var daCategoria = produtos.filter(function (p) { return String(p.categoria_id) === String(c.categoria_id); });
      return {
        categoria_id: c.categoria_id,
        categoria: c.categoria,
        descricao: c.descricao,
        quantidade_planejada: c.quantidade_planejada,
        total_produtos: daCategoria.length,
        produtos_ativos: daCategoria.filter(function (p) { return p.status === 'Ativo'; }).length
      };
    });
    categorias.sort(function (a, b) { return String(a.categoria_id) < String(b.categoria_id) ? -1 : 1; });
    var subcategorias = OBRAFLOW.Db.lerTabela('Subcategorias').map(function (s) {
      return { subcategoria_id: s.subcategoria_id, categoria_id: s.categoria_id, nome_subcategoria: s.nome_subcategoria, origem: s.origem };
    });
    subcategorias.sort(function (a, b) { return String(a.subcategoria_id) < String(b.subcategoria_id) ? -1 : 1; });
    var unidades = OBRAFLOW.Db.lerTabela('Unidades').map(function (u) {
      return { unidade_id: u.unidade_id, codigo: u.codigo, nome: u.nome, status_unidade: u.status_unidade };
    });
    unidades.sort(function (a, b) { return String(a.unidade_id) < String(b.unidade_id) ? -1 : 1; });
    var localizacoes = {};
    produtos.forEach(function (p) { if (p.localizacao_estoque) localizacoes[p.localizacao_estoque] = true; });
    return {
      modulo_id: MODULO_ID,
      modulo: MODULO,
      permissoes: {
        visualizar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'visualizar'),
        criar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'criar'),
        editar: OBRAFLOW.Permissoes.pode(sessao.perfil_acesso, MODULO, 'editar')
      },
      categorias: categorias,
      subcategorias: subcategorias,
      unidades: unidades,
      localizacoes: Object.keys(localizacoes).sort(),
      status_produto: STATUS_PRODUTO.slice()
    };
  }

  function resumoCatalogo(sessao) {
    registrarExtensaoF06();
    _exigir(sessao, 'visualizar');
    var produtos = OBRAFLOW.Db.lerTabela('Produtos');
    var saldos = _saldosPorProduto();
    var porCategoria = {};
    var porSituacao = {};
    var saldoTotal = 0;
    produtos.forEach(function (p) {
      var saldo = saldos[String(p.produto_id)] || 0;
      saldoTotal += saldo;
      var situacao = _situacaoEstoque(p, saldo);
      porSituacao[situacao] = (porSituacao[situacao] || 0) + 1;
      porCategoria[p.categoria_id] = porCategoria[p.categoria_id] || { categoria_id: p.categoria_id, categoria: p.categoria, total: 0, ativos: 0 };
      porCategoria[p.categoria_id].total++;
      if (p.status === 'Ativo') porCategoria[p.categoria_id].ativos++;
    });
    return {
      total_produtos: produtos.length,
      produtos_ativos: produtos.filter(function (p) { return p.status === 'Ativo'; }).length,
      produtos_inativos: produtos.filter(function (p) { return p.status === 'Inativo'; }).length,
      total_categorias: OBRAFLOW.Db.contar('Categorias'),
      total_subcategorias: OBRAFLOW.Db.contar('Subcategorias'),
      total_unidades: OBRAFLOW.Db.contar('Unidades'),
      saldo_total_unidades: OBRAFLOW.Util.roundQuantidade(saldoTotal),
      por_categoria: Object.keys(porCategoria).sort().map(function (k) { return porCategoria[k]; }),
      por_situacao_estoque: porSituacao,
      aviso: 'Quantidades apenas. Valorização/CMP/margem definitiva aguardam o gate TAR-04B.'
    };
  }

  function listarProdutos(sessao, opcoes) {
    registrarExtensaoF06();
    _exigir(sessao, 'visualizar');
    opcoes = opcoes || {};
    var pagina = opcoes.pagina === undefined ? 1 : Number(opcoes.pagina);
    if (!isFinite(pagina) || Math.floor(pagina) !== pagina || pagina < 1) {
      throw _erroValidacao('Página deve ser um inteiro a partir de 1.', { campo: 'pagina', valor: opcoes.pagina });
    }
    var tamanho = opcoes.tamanho === undefined ? 20 : Number(opcoes.tamanho);
    if (!isFinite(tamanho) || Math.floor(tamanho) !== tamanho || tamanho < 1) {
      throw _erroValidacao('Tamanho da página deve ser um inteiro positivo.', { campo: 'tamanho', valor: opcoes.tamanho });
    }
    tamanho = Math.max(5, Math.min(100, tamanho));
    var ordenarPor = opcoes.ordenar_por ? String(opcoes.ordenar_por) : 'produto_id';
    var ordenaveis = ['produto_id', 'sku', 'produto', 'categoria', 'subcategoria', 'preco_venda_simulado_R$', 'status', 'saldo_estoque'];
    if (ordenaveis.indexOf(ordenarPor) === -1) {
      throw _erroValidacao('Campo de ordenação inválido: ' + ordenarPor, { campo: 'ordenar_por', valor: ordenarPor, dominio: ordenaveis });
    }
    var ordem = String(opcoes.ordem || 'asc').toLowerCase();
    if (ordem !== 'asc' && ordem !== 'desc') {
      throw _erroValidacao('Ordem deve ser "asc" ou "desc".', { campo: 'ordem', valor: ordem });
    }
    var status = opcoes.status ? String(opcoes.status) : '';
    if (status && STATUS_PRODUTO.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_PRODUTO.slice() });
    }
    var busca = _normalizar(opcoes.busca || '');
    var saldos = _saldosPorProduto();
    var filtrados = OBRAFLOW.Db.lerTabela('Produtos').filter(function (p) {
      if (opcoes.categoria_id && String(p.categoria_id) !== String(opcoes.categoria_id)) return false;
      if (opcoes.subcategoria_id && String(p.subcategoria_id || '') !== String(opcoes.subcategoria_id)) return false;
      if (status && p.status !== status) return false;
      if (opcoes.situacao_estoque && _situacaoEstoque(p, saldos[String(p.produto_id)] || 0) !== String(opcoes.situacao_estoque)) return false;
      if (busca) {
        var texto = _normalizar([p.produto_id, p.sku, p.codigo_barras, p.produto, p.categoria, p.subcategoria, p.marca_referencia, p.apresentacao].join(' '));
        if (texto.indexOf(busca) === -1) return false;
      }
      return true;
    });
    var fator = ordem === 'desc' ? -1 : 1;
    filtrados.sort(function (a, b) {
      var va = ordenarPor === 'saldo_estoque' ? (saldos[String(a.produto_id)] || 0) : a[ordenarPor];
      var vb = ordenarPor === 'saldo_estoque' ? (saldos[String(b.produto_id)] || 0) : b[ordenarPor];
      var comparacao;
      if (typeof va === 'number' && typeof vb === 'number') comparacao = va - vb;
      else {
        var sa = _normalizar(va); var sb = _normalizar(vb);
        comparacao = sa < sb ? -1 : (sa > sb ? 1 : 0);
      }
      if (comparacao !== 0) return comparacao * fator;
      return String(a.produto_id) < String(b.produto_id) ? -1 : 1;
    });
    var total = filtrados.length;
    var paginas = total === 0 ? 0 : Math.ceil(total / tamanho);
    var paginaAjustada = false;
    if (paginas > 0 && pagina > paginas) { pagina = paginas; paginaAjustada = true; }
    var inicio = (pagina - 1) * tamanho;
    return {
      modulo_id: MODULO_ID,
      itens: filtrados.slice(inicio, inicio + tamanho).map(function (p) { return _resumoProduto(sessao, p, saldos); }),
      total: total,
      pagina: pagina,
      paginas: paginas,
      tamanho: tamanho,
      pagina_ajustada: paginaAjustada,
      ordenar_por: ordenarPor,
      ordem: ordem
    };
  }

  function detalheProduto(sessao, produtoId) {
    registrarExtensaoF06();
    _exigir(sessao, 'visualizar');
    var id = OBRAFLOW.Util.textoObrigatorio(produtoId, 'produto_id');
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { produto_id: id });
    }
    var saldos = _saldosPorProduto();
    var saldo = saldos[id] || 0;
    var movimentos = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').filter(function (m) { return String(m.produto_id) === id; });
    var entradas = 0, saidas = 0;
    movimentos.forEach(function (m) {
      entradas += Number(m.quantidade_entrada) || 0;
      saidas += Number(m.quantidade_saida) || 0;
    });
    var subcategoria = produto.subcategoria_id ? OBRAFLOW.Db.obterPorId('Subcategorias', produto.subcategoria_id) : null;
    var detalhe = _resumoProduto(sessao, produto, saldos);
    detalhe.categoria_registro = _categoriaPorId(produto.categoria_id);
    detalhe.subcategoria_registro = subcategoria;
    detalhe.estoque = {
      saldo: saldo,
      situacao: _situacaoEstoque(produto, saldo),
      movimentacoes: movimentos.length,
      quantidade_entradas: OBRAFLOW.Util.roundQuantidade(entradas),
      quantidade_saidas: OBRAFLOW.Util.roundQuantidade(saidas),
      aviso: 'Saldo calculado só das movimentações. Valorização aguarda o gate TAR-04B.'
    };
    detalhe.conversoes = {
      compra_para_estoque: '1 ' + produto.unidade_compra + ' = ' + produto.fator_conversao_compra_estoque + ' ' + produto.unidade_estoque,
      venda_para_estoque: '1 ' + produto.unidade_venda + ' = ' + produto.fator_conversao_venda_estoque + ' ' + produto.unidade_estoque,
      // Correcao 2.7.3: produto com saldo NEGATIVO estourava o detalhe,
      // porque a conversao pura recusa quantidade negativa (regra certa
      // para compras/vendas). Na exibicao, converte o valor absoluto e
      // reaplica o sinal, so para mostrar o saldo nas outras unidades.
      saldo_em_unidade_compra: saldo < 0
        ? -OBRAFLOW.Calculos.converterEstoqueParaCompra(-saldo, produto.fator_conversao_compra_estoque)
        : OBRAFLOW.Calculos.converterEstoqueParaCompra(saldo, produto.fator_conversao_compra_estoque),
      saldo_em_unidade_venda: saldo < 0
        ? -OBRAFLOW.Calculos.converterEstoqueParaVenda(-saldo, produto.fator_conversao_venda_estoque)
        : OBRAFLOW.Calculos.converterEstoqueParaVenda(saldo, produto.fator_conversao_venda_estoque)
    };
    detalhe.uso = {
      itens_compra: OBRAFLOW.Db.lerTabela('Itens_Compra').filter(function (i) { return String(i.produto_id) === id; }).length,
      itens_venda: OBRAFLOW.Db.lerTabela('Itens_Venda').filter(function (i) { return String(i.produto_id) === id; }).length,
      movimentacoes_estoque: movimentos.length
    };
    if (detalhe['custo_compra_simulado_R$'] !== undefined) {
      detalhe.margem_recalculada = _margemSimulada(Number(produto['custo_compra_simulado_R$']) || 0, Number(produto['preco_venda_simulado_R$']) || 0);
      detalhe.margem_confere = detalhe.margem_recalculada === Number(produto['margem_bruta_simulada_%']);
    }
    return detalhe;
  }

  function converter(sessao, produtoId, quantidade, direcao) {
    registrarExtensaoF06();
    _exigir(sessao, 'visualizar');
    var id = OBRAFLOW.Util.textoObrigatorio(produtoId, 'produto_id');
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { produto_id: id });
    }
    var dir = String(direcao || 'COMPRA_PARA_ESTOQUE').toUpperCase();
    var resultado = OBRAFLOW.Calculos.converterQuantidade({
      quantidade: quantidade,
      fator_conversao_compra_estoque: produto.fator_conversao_compra_estoque,
      fator_conversao_venda_estoque: produto.fator_conversao_venda_estoque,
      direcao: dir
    });
    var unidades = {
      COMPRA_PARA_ESTOQUE: [produto.unidade_compra, produto.unidade_estoque],
      ESTOQUE_PARA_COMPRA: [produto.unidade_estoque, produto.unidade_compra],
      VENDA_PARA_ESTOQUE: [produto.unidade_venda, produto.unidade_estoque],
      ESTOQUE_PARA_VENDA: [produto.unidade_estoque, produto.unidade_venda]
    }[dir];
    return {
      produto_id: id,
      quantidade: resultado.quantidade,
      unidade_origem: unidades[0],
      quantidade_convertida: resultado.quantidade_convertida,
      unidade_destino: unidades[1],
      fator_conversao: resultado.fator_conversao,
      direcao: dir
    };
  }

  // ---------- escrita: categorias e subcategorias ----------

  function criarCategoria(sessao, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var nome = _texto(dados, 'categoria', true, 120);
    var descricao = _texto(dados, 'descricao', true, 300);
    var planejada = _inteiro(dados, 'quantidade_planejada', false, 0);
    if (planejada < 0) throw _erroValidacao('A quantidade planejada não pode ser negativa.', { campo: 'quantidade_planejada', valor: planejada });
    var chave = _chave(dados, 'F06-CAT');
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var duplicada = OBRAFLOW.Db.lerTabela('Categorias').filter(function (c) { return _normalizar(c.categoria) === _normalizar(nome); })[0];
    if (duplicada) {
      throw _erroValidacao('Já existe uma categoria com o nome "' + nome + '": ' + duplicada.categoria_id + '.', { campo: 'categoria', valor: nome, categoria_id: duplicada.categoria_id });
    }
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_CATEGORIA_CRIAR', chave, function (ctx) {
      var categoriaId = _proximaCategoriaId();
      _estender('Categorias', 'categoria_id', [categoriaId]);
      _estender('Categorias', 'categoria', [nome]);
      _estender('Categorias', 'descricao', [descricao]);
      _estender('Produtos', 'categoria', [nome]);
      var inserida = OBRAFLOW.Db.inserir('Categorias', {
        categoria_id: categoriaId, categoria: nome,
        quantidade_planejada: planejada, descricao: descricao
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'CATEGORIA_CRIADA',
        entidade: 'Categorias', registro_id: categoriaId,
        valor_depois: { categoria: nome, descricao: descricao, quantidade_planejada: planejada },
        motivo: 'Categoria criada na F06.', operacao_id: ctx.operacao_id
      });
      return { categoria: inserida, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Categorias', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function editarCategoria(sessao, categoriaId, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(categoriaId, 'categoria_id');
    var atual = _categoriaPorId(id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Categoria não encontrada: ' + id, { categoria_id: id });
    }
    var alteracoes = {};
    if (dados.categoria !== undefined) alteracoes.categoria = _texto(dados, 'categoria', true, 120);
    if (dados.descricao !== undefined) alteracoes.descricao = _texto(dados, 'descricao', true, 300);
    if (dados.quantidade_planejada !== undefined) {
      alteracoes.quantidade_planejada = _inteiro(dados, 'quantidade_planejada', true);
      if (alteracoes.quantidade_planejada < 0) throw _erroValidacao('A quantidade planejada não pode ser negativa.', { campo: 'quantidade_planejada', valor: alteracoes.quantidade_planejada });
    }
    if (!Object.keys(alteracoes).length) {
      throw _erroValidacao('Nenhuma alteração informada para a categoria.', { campo: 'alteracoes' });
    }
    if (alteracoes.categoria && _normalizar(alteracoes.categoria) !== _normalizar(atual.categoria)) {
      var duplicada = OBRAFLOW.Db.lerTabela('Categorias').filter(function (c) {
        return String(c.categoria_id) !== id && _normalizar(c.categoria) === _normalizar(alteracoes.categoria);
      })[0];
      if (duplicada) {
        throw _erroValidacao('Já existe uma categoria com o nome "' + alteracoes.categoria + '": ' + duplicada.categoria_id + '.', { campo: 'categoria', valor: alteracoes.categoria });
      }
    }
    var chave = _chave(dados, 'F06-CAT-ED');
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_CATEGORIA_EDITAR', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Categorias', id);
      var efetivas = {};
      Object.keys(alteracoes).forEach(function (campo) {
        if (String(antes[campo]) !== String(alteracoes[campo])) efetivas[campo] = alteracoes[campo];
      });
      if (!Object.keys(efetivas).length) {
        return { categoria: antes, sem_alteracoes: true, produtos_atualizados: 0, auditoria_registrada: false };
      }
      if (efetivas.categoria) {
        _estender('Categorias', 'categoria', [efetivas.categoria]);
        _estender('Produtos', 'categoria', [efetivas.categoria]);
      }
      if (efetivas.descricao) _estender('Categorias', 'descricao', [efetivas.descricao]);
      var atualizada = OBRAFLOW.Db.atualizar('Categorias', id, efetivas);
      var produtosAtualizados = 0;
      if (efetivas.categoria) {
        OBRAFLOW.Db.lerTabela('Produtos').filter(function (p) { return String(p.categoria_id) === id; })
          .forEach(function (p) {
            OBRAFLOW.Db.atualizar('Produtos', p.produto_id, {
              categoria: efetivas.categoria, atualizado_em: new Date(), atualizado_por: sessao.usuario_id
            });
            produtosAtualizados++;
          });
      }
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'CATEGORIA_EDITADA',
        entidade: 'Categorias', registro_id: id,
        valor_antes: { categoria: antes.categoria, descricao: antes.descricao, quantidade_planejada: antes.quantidade_planejada },
        valor_depois: efetivas,
        motivo: 'Categoria editada na F06; produtos com o nome propagado: ' + produtosAtualizados + '.',
        operacao_id: ctx.operacao_id
      });
      return { categoria: atualizada, sem_alteracoes: false, produtos_atualizados: produtosAtualizados, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Categorias', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function criarSubcategoria(sessao, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var categoriaId = _texto(dados, 'categoria_id', true, 20);
    if (!_categoriaPorId(categoriaId)) {
      throw _erroValidacao('Categoria não encontrada: ' + categoriaId, { campo: 'categoria_id', valor: categoriaId });
    }
    var nome = _texto(dados, 'nome_subcategoria', true, 120);
    var chave = _chave(dados, 'F06-SUB');
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    if (_subcategoriaPorNome(categoriaId, nome)) {
      throw _erroValidacao('A categoria ' + categoriaId + ' já possui a subcategoria "' + nome + '".', { campo: 'nome_subcategoria', valor: nome });
    }
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_SUBCATEGORIA_CRIAR', chave, function (ctx) {
      if (_subcategoriaPorNome(categoriaId, nome)) {
        throw _erroValidacao('A categoria ' + categoriaId + ' já possui a subcategoria "' + nome + '".', { campo: 'nome_subcategoria', valor: nome });
      }
      return { subcategoria: _inserirSubcategoria(categoriaId, nome, sessao, ctx.operacao_id) };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Subcategorias', auditar: false });
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function criarUnidade(sessao, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'criar');
    dados = dados || {};
    var codigo = _texto(dados, 'codigo', true, 20);
    var nome = _texto(dados, 'nome', false, 60) || codigo;
    var chave = _chave(dados, 'F06-UN');
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var duplicada = OBRAFLOW.Db.lerTabela('Unidades').filter(function (u) { return _normalizar(u.codigo) === _normalizar(codigo); })[0];
    if (duplicada) {
      throw _erroValidacao('Já existe uma unidade com o código "' + codigo + '": ' + duplicada.unidade_id + '.', { campo: 'codigo', valor: codigo });
    }
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_UNIDADE_CRIAR', chave, function (ctx) {
      var inserida = OBRAFLOW.Db.inserir('Unidades', {
        unidade_id: _proximoIdNumerico('Unidades', 'unidade_id', /^UN-(\d+)$/, 'UN', 2),
        codigo: codigo, nome: nome,
        tipo_unidade: 'unidade de medida (cadastro F06)',
        status_unidade: 'Ativa'
      });
      _estender('Produtos', 'unidade_compra', [codigo]);
      _estender('Produtos', 'unidade_estoque', [codigo]);
      _estender('Produtos', 'unidade_venda', [codigo]);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'UNIDADE_CRIADA',
        entidade: 'Unidades', registro_id: inserida.unidade_id,
        valor_depois: { codigo: codigo, nome: nome },
        motivo: 'Unidade criada na F06.', operacao_id: ctx.operacao_id
      });
      return { unidade: inserida, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Unidades', auditar: false });
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- escrita: produtos ----------

  function criarProduto(sessao, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'criar');
    dados = dados || {};
    if (!OBRAFLOW.Util.ehVazio(dados.estoque_inicial_simulado) && Number(dados.estoque_inicial_simulado) !== 0) {
      throw _erroValidacao('Produto novo nasce com saldo zero: o estoque inicial entra por movimentação de abertura (F08), não pelo cadastro.', { campo: 'estoque_inicial_simulado', valor: dados.estoque_inicial_simulado });
    }
    if (!OBRAFLOW.Util.ehVazio(dados.produto_id)) {
      throw _erroValidacao('O produto_id é gerado pelo sistema e não pode ser informado na criação.', { campo: 'produto_id' });
    }
    var chave = dados.chave_idempotencia ? String(dados.chave_idempotencia).trim() : '';
    if (!chave) {
      throw _erroValidacao('A criação de produto exige chave_idempotencia para proteger contra reenvio duplicado.', { campo: 'chave_idempotencia' });
    }
    var repetida = _repetidaSeConcluida(chave);
    if (repetida) return repetida;
    var validacao = _validarDadosProduto(dados, null);
    var sku = _texto(dados, 'sku', false, 40);
    if (sku) _validarSkuUnico(sku, null);
    var status = dados.status ? String(dados.status).trim() : 'Ativo';
    if (STATUS_PRODUTO.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_PRODUTO.slice() });
    }
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_CRIAR', chave, function (ctx) {
      var sub = _resolverSubcategoria(validacao.valores.categoria_id, dados, sessao, ctx.operacao_id);
      var skuFinal = sku || _gerarSku(validacao.valores.categoria_id);
      _validarSkuUnico(skuFinal, null);
      _validarCodigoBarrasUnico(validacao.valores.codigo_barras, null);
      _prepararDominiosDoProduto(validacao.valores);
      var agora = new Date();
      var registro = OBRAFLOW.Util.clonarProfundo(validacao.valores);
      registro.produto_id = _proximoIdNumerico('Produtos', 'produto_id', /^PROD-(\d+)$/, 'PROD', 6);
      registro.sku = skuFinal;
      registro.subcategoria = sub.registro.nome_subcategoria;
      registro.subcategoria_id = sub.registro.subcategoria_id;
      registro.estoque_inicial_simulado = 0;
      registro.status = status;
      registro.origem_dados = ORIGEM_MANUAL;
      registro.criado_em = agora;
      registro.criado_por = sessao.usuario_id;
      registro.atualizado_em = agora;
      registro.atualizado_por = sessao.usuario_id;
      var inserido = OBRAFLOW.Db.inserir('Produtos', registro);
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PRODUTO_CRIADO',
        entidade: 'Produtos', registro_id: inserido.produto_id,
        valor_depois: {
          sku: inserido.sku, produto: inserido.produto, categoria_id: inserido.categoria_id,
          subcategoria_id: inserido.subcategoria_id, status: inserido.status,
          'preco_venda_simulado_R$': inserido['preco_venda_simulado_R$']
        },
        motivo: 'Produto criado na F06.' + (validacao.avisos.length ? ' Avisos: ' + validacao.avisos.join(' ') : ''),
        operacao_id: ctx.operacao_id
      });
      return {
        produto: _resumoProduto(sessao, inserido, {}),
        subcategoria_criada: sub.criada,
        avisos: validacao.avisos,
        auditoria_registrada: auditoriaOk
      };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Produtos', auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  function editarProduto(sessao, produtoId, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(produtoId, 'produto_id');
    var atual = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { produto_id: id });
    }
    if (dados.sku !== undefined && _normalizar(dados.sku) !== _normalizar(atual.sku)) {
      throw _erroValidacao('O SKU é imutável após a criação (referência histórica em itens e movimentações).', { campo: 'sku', valor: dados.sku });
    }
    if (dados.produto_id !== undefined && String(dados.produto_id) !== id) {
      throw _erroValidacao('O produto_id não pode ser alterado.', { campo: 'produto_id' });
    }
    if (dados.estoque_inicial_simulado !== undefined && Number(dados.estoque_inicial_simulado) !== Number(atual.estoque_inicial_simulado)) {
      throw _erroValidacao('O estoque inicial simulado é parâmetro histórico do catálogo e não pode ser alterado; correções de saldo são movimentações (F08).', { campo: 'estoque_inicial_simulado' });
    }
    if (dados.origem_dados !== undefined && String(dados.origem_dados) !== String(atual.origem_dados)) {
      throw _erroValidacao('A origem dos dados é imutável.', { campo: 'origem_dados' });
    }
    var desconhecidos = Object.keys(dados).filter(function (campo) {
      return CAMPOS_EDITAVEIS_PRODUTO.indexOf(campo) === -1 &&
        ['sku', 'produto_id', 'estoque_inicial_simulado', 'origem_dados', 'chave_idempotencia'].indexOf(campo) === -1;
    });
    if (desconhecidos.length) {
      throw _erroValidacao('Campos não editáveis ou desconhecidos: ' + desconhecidos.join(', ') + '.', { campo: desconhecidos[0] });
    }
    var tocados = CAMPOS_EDITAVEIS_PRODUTO.filter(function (campo) { return dados[campo] !== undefined; });
    if (!tocados.length) {
      throw _erroValidacao('Nenhuma alteração informada para o produto.', { campo: 'alteracoes' });
    }
    // Valida o estado resultante completo antes de escrever.
    var resultante = OBRAFLOW.Util.clonarProfundo(atual);
    tocados.forEach(function (campo) { resultante[campo] = dados[campo]; });
    var validacao = _validarDadosProduto(resultante, atual);
    var chave = _chave(dados, 'F06-PROD-ED');
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_EDITAR', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Produtos', id);
      var valores = OBRAFLOW.Util.clonarProfundo(validacao.valores);
      var subCriada = false;
      if (dados.subcategoria_id !== undefined || dados.subcategoria !== undefined || dados.categoria_id !== undefined) {
        var dadosSub = {
          subcategoria_id: dados.subcategoria_id,
          subcategoria: dados.subcategoria !== undefined ? dados.subcategoria : antes.subcategoria
        };
        var sub = _resolverSubcategoria(valores.categoria_id, dadosSub, sessao, ctx.operacao_id);
        valores.subcategoria = sub.registro.nome_subcategoria;
        valores.subcategoria_id = sub.registro.subcategoria_id;
        subCriada = sub.criada;
      } else {
        valores.subcategoria = antes.subcategoria;
        valores.subcategoria_id = antes.subcategoria_id;
      }
      var efetivas = {};
      Object.keys(valores).forEach(function (campo) {
        if (String(antes[campo] === undefined ? '' : antes[campo]) !== String(valores[campo] === undefined ? '' : valores[campo])) {
          efetivas[campo] = valores[campo];
        }
      });
      var avisos = validacao.avisos.slice();
      var fatorMudou = efetivas.fator_conversao_compra_estoque !== undefined || efetivas.fator_conversao_venda_estoque !== undefined ||
        efetivas.unidade_compra !== undefined || efetivas.unidade_estoque !== undefined || efetivas.unidade_venda !== undefined;
      if (fatorMudou) {
        var temHistorico = OBRAFLOW.Db.lerTabela('Movimentacoes_Estoque').some(function (m) { return String(m.produto_id) === id; }) ||
          OBRAFLOW.Db.lerTabela('Itens_Compra').some(function (i) { return String(i.produto_id) === id; }) ||
          OBRAFLOW.Db.lerTabela('Itens_Venda').some(function (i) { return String(i.produto_id) === id; });
        if (temHistorico) {
          avisos.push('FATOR_ALTERADO_COM_HISTORICO: itens e movimentações anteriores preservam o fator original gravado; a alteração vale para operações futuras.');
        }
      }
      if (!Object.keys(efetivas).length) {
        return { produto: _resumoProduto(sessao, antes, _saldosPorProduto()), sem_alteracoes: true, subcategoria_criada: subCriada, avisos: avisos, auditoria_registrada: false };
      }
      _prepararDominiosDoProduto(valores);
      efetivas.atualizado_em = new Date();
      efetivas.atualizado_por = sessao.usuario_id;
      var atualizado = OBRAFLOW.Db.atualizar('Produtos', id, efetivas);
      var antesResumo = {};
      Object.keys(efetivas).forEach(function (campo) {
        if (campo !== 'atualizado_em' && campo !== 'atualizado_por') antesResumo[campo] = antes[campo];
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PRODUTO_EDITADO',
        entidade: 'Produtos', registro_id: id,
        valor_antes: antesResumo, valor_depois: efetivas,
        motivo: 'Produto editado na F06.' + (avisos.length ? ' Avisos: ' + avisos.join(' ') : ''),
        operacao_id: ctx.operacao_id
      });
      return { produto: _resumoProduto(sessao, atualizado, _saldosPorProduto()), sem_alteracoes: false, subcategoria_criada: subCriada, avisos: avisos, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Produtos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- foto do produto (Fase 5 v2.1, 2.4.0) ----------

  var PASTA_FOTOS_PRODUTOS = 'ObraFlow \u2014 Fotos de Produtos';
  var FOTO_TIPOS_ACEITOS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  var FOTO_TAMANHO_MAX_BASE64 = 4400000; // ~3,3 MB de arquivo

  function _pastaFotosProdutos() {
    var pastas = DriveApp.getFoldersByName(PASTA_FOTOS_PRODUTOS);
    if (pastas.hasNext()) return pastas.next();
    return DriveApp.createFolder(PASTA_FOTOS_PRODUTOS);
  }

  /**
   * Salva (ou troca) a foto de um produto: o arquivo vai para a pasta de
   * fotos no Drive, liberado para visualizacao por link (e o que permite
   * mostrar a imagem dentro do sistema), e o produto guarda so o
   * identificador do arquivo. Trocar a foto apaga o arquivo antigo.
   * Exige "editar" em Produtos. dados: { produto_id, nome_arquivo,
   * tipo_mime, conteudo_base64 }.
   */
  function salvarFotoProduto(sessao, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(dados.produto_id, 'produto_id');
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto n\u00e3o encontrado: ' + id, { produto_id: id });
    }
    var tipoMime = String(dados.tipo_mime || '').toLowerCase();
    if (!FOTO_TIPOS_ACEITOS[tipoMime]) {
      throw _erroValidacao('A foto precisa ser JPG, PNG ou WebP.', { campo: 'tipo_mime', valor: tipoMime });
    }
    var base64 = String(dados.conteudo_base64 || '').replace(/\s+/g, '');
    if (!base64) {
      throw _erroValidacao('Nenhuma foto foi enviada.', { campo: 'conteudo_base64' });
    }
    if (base64.length > FOTO_TAMANHO_MAX_BASE64) {
      throw _erroValidacao('A foto \u00e9 grande demais (m\u00e1ximo de uns 3 MB). Envie uma foto menor.', { campo: 'conteudo_base64' });
    }
    var bytes;
    try {
      bytes = Utilities.base64Decode(base64);
    } catch (e) {
      throw _erroValidacao('N\u00e3o foi poss\u00edvel ler a foto enviada.', { campo: 'conteudo_base64' });
    }
    var pasta = _pastaFotosProdutos();
    var nomeArquivo = id + '_' + (produto.sku || 'produto') + '.' + FOTO_TIPOS_ACEITOS[tipoMime];
    var arquivo = pasta.createFile(Utilities.newBlob(bytes, tipoMime, nomeArquivo));
    arquivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var anterior = produto.imagem_drive_id ? String(produto.imagem_drive_id) : '';
    if (anterior && anterior !== arquivo.getId()) {
      try { DriveApp.getFileById(anterior).setTrashed(true); } catch (e2) { /* arquivo antigo some da pasta; o registro novo vale */ }
    }
    var atualizado = OBRAFLOW.Db.atualizar('Produtos', id, {
      imagem_drive_id: arquivo.getId(),
      atualizado_em: new Date(),
      atualizado_por: sessao.usuario_id
    });
    var auditoriaOk = _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PRODUTO_FOTO_ATUALIZADA',
      entidade: 'Produtos', registro_id: id,
      valor_antes: { imagem_drive_id: anterior || null },
      valor_depois: { imagem_drive_id: arquivo.getId(), nome_arquivo: nomeArquivo },
      motivo: 'Foto do produto salva no Drive (Fase 5 v2.1).'
    });
    _invalidarDashboard();
    return {
      produto: _resumoProduto(sessao, atualizado, _saldosPorProduto()),
      imagem_drive_id: arquivo.getId(),
      auditoria_registrada: auditoriaOk
    };
  }

  /** Remove a foto do produto (arquivo vai para a lixeira do Drive). */
  function removerFotoProduto(sessao, produtoId) {
    registrarExtensaoF06();
    _exigir(sessao, 'editar');
    var id = OBRAFLOW.Util.textoObrigatorio(produtoId, 'produto_id');
    var produto = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!produto) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto n\u00e3o encontrado: ' + id, { produto_id: id });
    }
    var anterior = produto.imagem_drive_id ? String(produto.imagem_drive_id) : '';
    if (!anterior) {
      return { produto: _resumoProduto(sessao, produto, _saldosPorProduto()), sem_alteracoes: true, auditoria_registrada: false };
    }
    try { DriveApp.getFileById(anterior).setTrashed(true); } catch (e) { /* segue: o campo e limpo mesmo assim */ }
    var atualizado = OBRAFLOW.Db.atualizar('Produtos', id, {
      imagem_drive_id: '',
      atualizado_em: new Date(),
      atualizado_por: sessao.usuario_id
    });
    var auditoriaOk = _auditarSeguro({
      usuario_id: sessao.usuario_id, modulo: MODULO, operacao: 'PRODUTO_FOTO_REMOVIDA',
      entidade: 'Produtos', registro_id: id,
      valor_antes: { imagem_drive_id: anterior }, valor_depois: { imagem_drive_id: null },
      motivo: 'Foto do produto removida (Fase 5 v2.1).'
    });
    _invalidarDashboard();
    return {
      produto: _resumoProduto(sessao, atualizado, _saldosPorProduto()),
      sem_alteracoes: false,
      auditoria_registrada: auditoriaOk
    };
  }

  function alterarStatusProduto(sessao, produtoId, novoStatus, dados) {
    registrarExtensaoF06();
    _exigir(sessao, 'editar');
    dados = dados || {};
    var id = OBRAFLOW.Util.textoObrigatorio(produtoId, 'produto_id');
    var status = String(novoStatus || '').trim();
    if (STATUS_PRODUTO.indexOf(status) === -1) {
      throw _erroValidacao('Status inválido: ' + status, { campo: 'status', dominio: STATUS_PRODUTO.slice() });
    }
    var atual = OBRAFLOW.Db.obterPorId('Produtos', id);
    if (!atual) {
      throw OBRAFLOW.Util.criarErro('REGISTRO_NAO_ENCONTRADO', 'Produto não encontrado: ' + id, { produto_id: id });
    }
    var chave = _chave(dados, 'F06-PROD-ST');
    var transacao = OBRAFLOW.Transacao.executar('PRODUTOS_STATUS', chave, function (ctx) {
      var antes = OBRAFLOW.Db.obterPorId('Produtos', id);
      var saldo = _saldosPorProduto()[id] || 0;
      var avisos = [];
      if (status === 'Inativo' && saldo !== 0) {
        avisos.push('INATIVADO_COM_SALDO: o produto possui saldo de ' + saldo + ' ' + antes.unidade_estoque + '; o saldo e o histórico são preservados.');
      }
      if (antes.status === status) {
        return { produto: _resumoProduto(sessao, antes, _saldosPorProduto()), sem_alteracoes: true, avisos: avisos, auditoria_registrada: false };
      }
      var atualizado = OBRAFLOW.Db.atualizar('Produtos', id, {
        status: status, atualizado_em: new Date(), atualizado_por: sessao.usuario_id
      });
      var auditoriaOk = _auditarSeguro({
        usuario_id: sessao.usuario_id, modulo: MODULO,
        operacao: status === 'Inativo' ? 'PRODUTO_INATIVADO' : 'PRODUTO_REATIVADO',
        entidade: 'Produtos', registro_id: id,
        valor_antes: antes.status, valor_depois: status,
        motivo: 'Status do produto alterado na F06.' + (avisos.length ? ' ' + avisos.join(' ') : ''),
        operacao_id: ctx.operacao_id
      });
      return { produto: _resumoProduto(sessao, atualizado, _saldosPorProduto()), sem_alteracoes: false, avisos: avisos, auditoria_registrada: auditoriaOk };
    }, { usuario_id: sessao.usuario_id, modulo: MODULO, entidade: 'Produtos', registro_id: id, auditar: false });
    _invalidarDashboard();
    var resultado = transacao.resultado;
    resultado.repetida = transacao.repetida;
    resultado.operacao_id = transacao.operacao_id;
    return resultado;
  }

  // ---------- validação estrutural (instalação) ----------

  function validarCatalogo() {
    registrarExtensaoF06();
    var problemas = [];
    var avisos = [];
    var modulo = OBRAFLOW.Db.obterPorId('Modulos', MODULO_ID);
    if (!modulo) problemas.push('Módulo não encontrado: ' + MODULO_ID);
    else if (modulo.nome_modulo !== MODULO) problemas.push('Módulo ' + MODULO_ID + ' com nome divergente: ' + modulo.nome_modulo);
    ['Categorias', 'Produtos', 'Subcategorias', 'Unidades', 'Movimentacoes_Estoque'].forEach(function (tabela) {
      if (!OBRAFLOW.Schema.existeDefinicao(tabela)) problemas.push('Tabela não definida no esquema: ' + tabela);
    });
    var categorias = {};
    OBRAFLOW.Db.lerTabela('Categorias').forEach(function (c) { categorias[String(c.categoria_id)] = c; });
    var subcategorias = {};
    OBRAFLOW.Db.lerTabela('Subcategorias').forEach(function (s) { subcategorias[String(s.subcategoria_id)] = s; });
    var unidades = {};
    OBRAFLOW.Db.lerTabela('Unidades').forEach(function (u) { unidades[String(u.codigo)] = u; });
    var produtos = OBRAFLOW.Db.lerTabela('Produtos');
    var skus = {};
    var codigos = {};
    var margensDivergentes = 0;
    produtos.forEach(function (p) {
      var categoria = categorias[String(p.categoria_id)];
      if (!categoria) problemas.push(p.produto_id + ': categoria inexistente ' + p.categoria_id);
      else if (categoria.categoria !== p.categoria) problemas.push(p.produto_id + ': texto de categoria divergente ("' + p.categoria + '" × "' + categoria.categoria + '")');
      if (p.subcategoria_id) {
        var sub = subcategorias[String(p.subcategoria_id)];
        if (!sub) problemas.push(p.produto_id + ': subcategoria inexistente ' + p.subcategoria_id);
        else {
          if (String(sub.categoria_id) !== String(p.categoria_id)) problemas.push(p.produto_id + ': subcategoria de outra categoria');
          if (sub.nome_subcategoria !== p.subcategoria) problemas.push(p.produto_id + ': texto de subcategoria divergente');
        }
      } else {
        avisos.push(p.produto_id + ': sem subcategoria_id (texto preservado: "' + p.subcategoria + '")');
      }
      ['unidade_compra', 'unidade_estoque', 'unidade_venda'].forEach(function (campo) {
        if (!unidades[String(p[campo])]) problemas.push(p.produto_id + ': ' + campo + ' não cadastrada: ' + p[campo]);
      });
      if (!(Number(p.fator_conversao_compra_estoque) > 0) || !(Number(p.fator_conversao_venda_estoque) > 0)) {
        problemas.push(p.produto_id + ': fator de conversão inválido');
      }
      var skuNorm = _normalizar(p.sku);
      if (skus[skuNorm]) problemas.push('SKU duplicado: ' + p.sku + ' (' + skus[skuNorm] + ' e ' + p.produto_id + ')');
      skus[skuNorm] = p.produto_id;
      if (p.codigo_barras) {
        if (codigos[String(p.codigo_barras)]) problemas.push('Código de barras duplicado: ' + p.codigo_barras);
        codigos[String(p.codigo_barras)] = p.produto_id;
      }
      if (_margemSimulada(Number(p['custo_compra_simulado_R$']) || 0, Number(p['preco_venda_simulado_R$']) || 0) !== Number(p['margem_bruta_simulada_%'])) {
        margensDivergentes++;
      }
    });
    if (margensDivergentes) {
      avisos.push(margensDivergentes + ' produto(s) com margem_bruta_simulada_% divergente do recálculo (preço−custo)/preço; edite o produto para recalcular — nenhuma correção silenciosa foi aplicada.');
    }
    return {
      modulo_id: MODULO_ID,
      contagens: {
        produtos: produtos.length,
        categorias: Object.keys(categorias).length,
        subcategorias: Object.keys(subcategorias).length,
        unidades: Object.keys(unidades).length
      },
      problemas: problemas,
      avisos: avisos,
      valido: problemas.length === 0
    };
  }

  return {
    MODULO_ID: MODULO_ID,
    MODULO: MODULO,
    STATUS_PRODUTO: STATUS_PRODUTO.slice(),
    CAMPOS_EDITAVEIS_PRODUTO: CAMPOS_EDITAVEIS_PRODUTO.slice(),
    registrarExtensaoF06: registrarExtensaoF06,
    catalogo: catalogo,
    resumoCatalogo: resumoCatalogo,
    listarProdutos: listarProdutos,
    detalheProduto: detalheProduto,
    converter: converter,
    criarCategoria: criarCategoria,
    editarCategoria: editarCategoria,
    criarSubcategoria: criarSubcategoria,
    criarUnidade: criarUnidade,
    criarProduto: criarProduto,
    editarProduto: editarProduto,
    salvarFotoProduto: salvarFotoProduto,
    removerFotoProduto: removerFotoProduto,
    alterarStatusProduto: alterarStatusProduto,
    validarCatalogo: validarCatalogo
  };
})();
