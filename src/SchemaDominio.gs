/**
 * ObraFlow — SchemaDominio.gs (F02)
 *
 * Responsabilidade: schema completo de domínio gerado da Matriz Estrutural TAR-08
 * (abas "Dados principais": 349 campos oficiais) + tabelas propostas da ARQ-01 e
 * tabelas técnicas da F02. Nomes de entidades/abas/campos preservados exatamente.
 *
 * ARQUIVO GERADO por gerar_gs.py a partir de schema.json (Matriz TAR-08).
 * Não editar manualmente as definições geradas; regenere a partir da Matriz.
 *
 * Decisões registradas:
 * - A aba Auditoria do arquivo 20 é importada para a tabela técnica Auditoria (F01)
 *   com mapeamento de campos (ARQ-01: históricos viram a tabela Auditoria).
 * - Colunas técnicas criado_em/criado_por/atualizado_em/atualizado_por nas tabelas
 *   de negócio (ARQ-01, PEN-T08-08); forma_pagamento_id/condicao_pagamento_id/
 *   subcategoria_id como FKs técnicas (ARQ-01), preservando os textos originais.
 * - Domínios de texto gerados dos valores observados na base oficial (TAR-08);
 *   ampliação de domínios é decisão de fase posterior via Status_Sistema.
 */
var OBRAFLOW = OBRAFLOW || {};

OBRAFLOW.SchemaDominio = (function () {
  var TABELAS_DOMINIO = [
 {
  "nome": "Categorias",
  "arquivo_origem": "01_Catalogo_Produtos_TAR01_FINAL.xlsx",
  "aba_origem": "Categorias",
  "pk": "categoria_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "categoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "CAT01",
     "CAT02",
     "CAT03",
     "CAT04",
     "CAT05",
     "CAT06",
     "CAT07",
     "CAT08"
    ]
   },
   {
    "nome": "categoria",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acabamentos",
     "Acessórios e instalação",
     "Ferragens e fixadores",
     "Ferramentas",
     "Hidráulica e sanitários",
     "Materiais básicos",
     "Materiais elétricos",
     "Tintas e pintura"
    ]
   },
   {
    "nome": "quantidade_planejada",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Categoria do catálogo sintético ObraFlow Demo."
    ]
   }
  ]
 },
 {
  "nome": "Produtos",
  "arquivo_origem": "01_Catalogo_Produtos_TAR01_FINAL.xlsx",
  "aba_origem": "Produtos",
  "pk": "produto_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "sku",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "codigo_barras",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "produto",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "categoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Categorias",
     "campo": "categoria_id"
    }
   },
   {
    "nome": "categoria",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acabamentos",
     "Acessórios e instalação",
     "Ferragens e fixadores",
     "Ferramentas",
     "Hidráulica e sanitários",
     "Materiais básicos",
     "Materiais elétricos",
     "Tintas e pintura"
    ]
   },
   {
    "nome": "subcategoria",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "marca_referencia",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "apresentacao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "unidade_compra",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "milheiro",
     "m²",
     "m³",
     "par",
     "pct",
     "saco",
     "un"
    ]
   },
   {
    "nome": "unidade_estoque",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "m²",
     "m³",
     "par",
     "saco",
     "un"
    ]
   },
   {
    "nome": "unidade_venda",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "m²",
     "m³",
     "par",
     "saco",
     "un"
    ]
   },
   {
    "nome": "fator_conversao_compra_estoque",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "fator_conversao_venda_estoque",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "custo_compra_simulado_R$",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "preco_venda_simulado_R$",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "margem_bruta_simulada_%",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "estoque_inicial_simulado",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "estoque_minimo_simulado",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "estoque_maximo_simulado",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "localizacao_estoque",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Balcão",
     "Depósito",
     "Prateleira A",
     "Prateleira B"
    ]
   },
   {
    "nome": "status",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ativo"
    ]
   },
   {
    "nome": "origem_dados",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Sintético"
    ]
   },
   {
    "nome": "status_validacao_marca",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Marca de referência; validar SKU e linha no catálogo oficial"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Preço e estoque fictícios para demonstração; não usar como cotação comercial."
    ]
   },
   {
    "nome": "subcategoria_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Subcategorias",
     "campo": "subcategoria_id"
    },
    "tecnico": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "imagem_drive_id",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Fornecedores",
  "arquivo_origem": "02_Fornecedores_ObraFlow.xlsx",
  "aba_origem": "Fornecedores",
  "pk": "fornecedor_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "FORN-0001",
     "FORN-0002",
     "FORN-0003",
     "FORN-0004",
     "FORN-0005",
     "FORN-0006",
     "FORN-0007",
     "FORN-0008",
     "FORN-0009",
     "FORN-0010",
     "FORN-0011",
     "FORN-0012",
     "FORN-0013",
     "FORN-0014",
     "FORN-0015"
    ]
   },
   {
    "nome": "razao_social_ficticia",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acabamento & Lar Atacado (FICTÍCIA)",
     "Aço & Arame Comercial (FICTÍCIA)",
     "Banho & Cozinha Atacado (FICTÍCIA)",
     "Base Forte Materiais (FICTÍCIA)",
     "Conexão Elétrica Atacadista (FICTÍCIA)",
     "ConstruNordeste Distribuidora (FICTÍCIA)",
     "Cores & Paredes Atacado (FICTÍCIA)",
     "Distribuidora Potiguar de Tintas (FICTÍCIA)",
     "Elétrica Potiguar Distribuição (FICTÍCIA)",
     "Ferramentas do Nordeste (FICTÍCIA)",
     "FixMais Atacado (FICTÍCIA)",
     "HidroCasa Distribuidora (FICTÍCIA)",
     "MaqFerr Comercial (FICTÍCIA)",
     "Pintura Norte Comercial (FICTÍCIA)",
     "Utilidades para Instalação (FICTÍCIA)"
    ]
   },
   {
    "nome": "nome_fantasia_ficticio",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acabamento & Lar Atacado",
     "Aço & Arame Comercial",
     "Banho & Cozinha Atacado",
     "Base Forte Materiais",
     "Conexão Elétrica Atacadista",
     "ConstruNordeste Distribuidora",
     "Cores & Paredes Atacado",
     "Distribuidora Potiguar de Tintas",
     "Elétrica Potiguar Distribuição",
     "Ferramentas do Nordeste",
     "FixMais Atacado",
     "HidroCasa Distribuidora",
     "MaqFerr Comercial",
     "Pintura Norte Comercial",
     "Utilidades para Instalação"
    ]
   },
   {
    "nome": "especialidade",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acessórios de pintura, lixas e fitas",
     "Arames, ferragens e itens metálicos",
     "Cabos, fios e materiais elétricos",
     "Chuveiros, resistências, torneiras e louças",
     "Cimento, argamassa, areia, brita e cerâmicos",
     "Ferramentas manuais e elétricas",
     "Furadeiras, parafusadeiras, brocas e acessórios",
     "Interruptores, tomadas, disjuntores e iluminação",
     "Materiais básicos, aço e cobertura",
     "Pisos, louças, metais e acessórios de acabamento",
     "Pregos, parafusos, buchas e fixadores",
     "Silicones, adesivos, fitas e acessórios",
     "Tintas e acessórios de pintura",
     "Tintas, massas, seladores e solventes",
     "Tubos, conexões, registros e acessórios hidráulicos"
    ]
   },
   {
    "nome": "categorias_atendidas",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "CAT01",
     "CAT01, CAT06",
     "CAT02",
     "CAT03, CAT06",
     "CAT03, CAT08",
     "CAT04",
     "CAT05",
     "CAT05, CAT07",
     "CAT06",
     "CAT07",
     "CAT08, CAT03"
    ]
   },
   {
    "nome": "condicao_pagamento_simulada",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "14 dias",
     "21 dias",
     "28 dias",
     "30 dias"
    ]
   },
   {
    "nome": "prazo_entrega_dias_simulado",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "cidade_referencia_ficticia",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Campina Grande/PB — localização fictícia",
     "João Pessoa/PB — localização fictícia",
     "Mossoró/RN — localização fictícia",
     "Natal/RN — localização fictícia",
     "Recife/PE — localização fictícia",
     "São Miguel/RN — localização fictícia"
    ]
   },
   {
    "nome": "cnpj",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "telefone",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "email",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "endereco",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "status",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ativo na simulação"
    ]
   },
   {
    "nome": "origem_dados",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Sintético"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Empresa e dados cadastrais fictícios; não representam fornecedor real."
    ]
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Produto_Fornecedor",
  "arquivo_origem": "02_Fornecedores_ObraFlow.xlsx",
  "aba_origem": "Produto_Fornecedor",
  "pk": "relacao_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "relacao_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Produtos",
     "campo": "produto_id"
    }
   },
   {
    "nome": "sku",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "fornecedor_principal_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "fornecedor_alternativo_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "custo_compra_simulado_R$",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "unidade_compra",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "milheiro",
     "m²",
     "m³",
     "par",
     "pct",
     "saco",
     "un"
    ]
   },
   {
    "nome": "prazo_entrega_dias_simulado",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "origem_dados",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Sintético"
    ]
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Clientes",
  "arquivo_origem": "03_Clientes_ObraFlow.xlsx",
  "aba_origem": "Clientes",
  "pk": "cliente_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "tipo_cliente",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Consumidor final",
     "Empresa/construtora",
     "Pedreiro/profissional",
     "Pequeno empreiteiro"
    ]
   },
   {
    "nome": "nome_ficticio",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "nome_fantasia_ficticio",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "documento_ficticio",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "telefone_ficticio",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "email_ficticio",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "cidade",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Coronel João Pessoa",
     "Doutor Severiano",
     "Encanto",
     "Iracema",
     "Pau dos Ferros",
     "Pereiro",
     "Sousa",
     "São Miguel",
     "Uiraúna",
     "Venha-Ver"
    ]
   },
   {
    "nome": "uf",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "CE",
     "PB",
     "RN"
    ]
   },
   {
    "nome": "data_cadastro",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "limite_credito_simulado",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "condicao_pagamento_preferencial",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto 21/42 dias",
     "Boleto 28 dias",
     "Boleto 28/56 dias",
     "Boleto 30 dias",
     "Boleto 30/60 dias",
     "Boleto/Crediário 30 dias",
     "Cartão 3x",
     "Faturado 15/30 dias",
     "PIX / 28 dias",
     "À vista (Cartão/PIX)",
     "À vista (PIX/Cartão)",
     "À vista (PIX/Dinheiro)"
    ]
   },
   {
    "nome": "status",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ativo",
     "Inativo",
     "Restrição de crédito"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Perfil comercial simulado: Cliente com histórico de atraso. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Compra frequente à vista. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Compra ocasional parcelada. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Compra ocasional à vista. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Construtora com atraso pontual. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Construtora regional — pedidos programados. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Empreiteiro com histórico de atraso. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Empreiteiro com histórico de atraso. Cenário de inadimplência relevante (>90 dias).",
     "Perfil comercial simulado: Empreiteiro por obra — compra em lote. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Empresa/construtora conta-chave — alto giro. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Empresa/construtora conta-chave — alto giro. Cliente recorrente para demonstração.",
     "Perfil comercial simulado: Pequeno empreiteiro recorrente. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Profissional ativo — pagamento misto. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Profissional com histórico de atraso. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Profissional ocasional. Cadastro fictício para demonstração ObraFlow.",
     "Perfil comercial simulado: Profissional recorrente — compra semanal. Alta frequência de compras no balcão.",
     "Perfil comercial simulado: Profissional recorrente — compra semanal. Cadastro fictício para demonstração ObraFlow."
    ]
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Compras",
  "arquivo_origem": "04_Compras_ObraFlow.xlsx",
  "aba_origem": "Compras",
  "pk": "compra_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "compra_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "numero_compra",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "data_pedido",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_prevista_entrega",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_recebimento",
    "tipo": "data",
    "obrigatorio": false
   },
   {
    "nome": "status_compra",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Cancelada",
     "Parcialmente recebida",
     "Pendente",
     "Recebida"
    ]
   },
   {
    "nome": "condicao_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "14 dias",
     "21 dias",
     "28 dias",
     "7 dias",
     "Parcelado 2x (14/28 dias)",
     "Parcelado 3x (30/60/90 dias)",
     "À vista"
    ]
   },
   {
    "nome": "forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto bancário",
     "Cartão de crédito empresarial",
     "Dinheiro",
     "Débito em conta",
     "PIX",
     "Transferência TED/DOC"
    ]
   },
   {
    "nome": "valor_produtos",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "frete",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "valor_total",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Formas_Pagamento",
     "campo": "forma_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "condicao_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Condicoes_Pagamento",
     "campo": "condicao_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Itens_Compra",
  "arquivo_origem": "05_Itens_Compra_ObraFlow.xlsx",
  "aba_origem": "Itens_Compra",
  "pk": "item_compra_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "item_compra_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "compra_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Compras",
     "campo": "compra_id"
    }
   },
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Produtos",
     "campo": "produto_id"
    }
   },
   {
    "nome": "sku",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "quantidade_pedida",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "quantidade_recebida",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "unidade_compra",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "milheiro",
     "m²",
     "m³",
     "par",
     "pct",
     "saco",
     "un"
    ]
   },
   {
    "nome": "fator_conversao",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "quantidade_estoque",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "custo_unitario",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto_item",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_total_item",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "status_item",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Aguardando recebimento",
     "Cancelado",
     "Pendente",
     "Recebido",
     "Recebido parcialmente"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Contas_a_Pagar",
  "arquivo_origem": "06_Contas_a_Pagar_ObraFlow_TAR04_FINAL.xlsx",
  "aba_origem": "Contas_a_Pagar",
  "pk": "conta_pagar_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "conta_pagar_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "compra_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Compras",
     "campo": "compra_id"
    }
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "numero_documento",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "data_emissao",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_vencimento",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "valor_original",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "juros",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "multa",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_atualizado",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "status_conta",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Paga",
     "Parcialmente paga",
     "Pendente",
     "Vencida"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Pagamentos",
  "arquivo_origem": "07_Pagamentos_ObraFlow.xlsx",
  "aba_origem": "Pagamentos",
  "pk": "pagamento_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "pagamento_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "conta_pagar_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Contas_a_Pagar",
     "campo": "conta_pagar_id"
    }
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "data_pagamento",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "valor_pago",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto",
     "Dinheiro",
     "PIX",
     "Transferência"
    ]
   },
   {
    "nome": "conta_origem",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "CTA-01 Banco do Brasil (Operacional)",
     "CTA-02 Itaú Empresas (Movimento)",
     "CTA-03 Caixa Econômica (Reserva)",
     "CX-01 Caixa Físico Loja"
    ]
   },
   {
    "nome": "comprovante_referencia",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "status_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Pagamento parcial",
     "Pago",
     "Pago com atraso"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Formas_Pagamento",
     "campo": "forma_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Movimentacoes_Estoque",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "pk": "movimentacao_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "movimentacao_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "data_movimentacao",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "hora_movimentacao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Produtos",
     "campo": "produto_id"
    }
   },
   {
    "nome": "sku",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "produto",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "tipo_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "ENTRADA_COMPRA",
     "ESTOQUE_INICIAL",
     "SAIDA_VENDA"
    ]
   },
   {
    "nome": "natureza_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "ENTRADA",
     "SAIDA"
    ]
   },
   {
    "nome": "origem_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "COMPRA_RECEBIDA",
     "ENTREGA_VENDA",
     "INVENTARIO_INICIAL",
     "VENDA_BALCAO"
    ]
   },
   {
    "nome": "documento_origem",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "item_origem_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "compra_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Compras",
     "campo": "compra_id"
    }
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "pedido_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Pedidos",
     "campo": "pedido_id"
    }
   },
   {
    "nome": "entrega_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Entregas",
     "campo": "entrega_id"
    }
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "quantidade_original",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "unidade_original",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "milheiro",
     "m²",
     "m³",
     "par",
     "pct",
     "saco",
     "un"
    ]
   },
   {
    "nome": "fator_conversao",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "quantidade_estoque",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "unidade_estoque",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "m²",
     "m³",
     "par",
     "saco",
     "un"
    ]
   },
   {
    "nome": "quantidade_entrada",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "quantidade_saida",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "saldo_anterior",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "saldo_resultante",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "status_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "RECONSTRUIDO_TAR02",
     "VALIDADO"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Vendas",
  "arquivo_origem": "09_Vendas_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Vendas",
  "pk": "venda_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "numero_venda",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "usuario_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Usuarios",
     "campo": "usuario_id"
    }
   },
   {
    "nome": "data_venda",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "hora_venda",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "canal_venda",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Balcão Loja",
     "Corporativo / Obra",
     "WhatsApp / Televendas"
    ]
   },
   {
    "nome": "tipo_venda",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Venda balcão",
     "Venda corporativa",
     "Venda entrega",
     "Venda faturada"
    ]
   },
   {
    "nome": "status_venda",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Cancelada",
     "Paga",
     "Parcialmente paga",
     "Pendente"
    ]
   },
   {
    "nome": "forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto / Faturado",
     "Cartão",
     "Dinheiro",
     "PIX",
     "Transferência / Prazo",
     "À vista"
    ]
   },
   {
    "nome": "condicao_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "14 dias",
     "21 dias",
     "28 dias",
     "30/60 dias",
     "30/60/90 dias",
     "Cartão 2x",
     "Cartão 3x",
     "Cartão 6x",
     "PIX à vista",
     "À vista"
    ]
   },
   {
    "nome": "valor_produtos",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "frete",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "valor_total",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "valor_recebido",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "saldo_a_receber",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Formas_Pagamento",
     "campo": "forma_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "condicao_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Condicoes_Pagamento",
     "campo": "condicao_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Itens_Venda",
  "arquivo_origem": "10_Itens_Venda_ObraFlow_TAR01_FINAL.xlsx",
  "aba_origem": "Itens_Venda",
  "pk": "item_venda_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "item_venda_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Produtos",
     "campo": "produto_id"
    }
   },
   {
    "nome": "sku",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "quantidade",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "unidade_venda",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "barra",
     "cj",
     "kg",
     "kit",
     "m",
     "m²",
     "m³",
     "par",
     "saco",
     "un"
    ]
   },
   {
    "nome": "fator_conversao",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "quantidade_estoque",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "preco_unitario",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto_item",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "custo_unitario_referencia",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_total_item",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Contas_a_Receber",
  "arquivo_origem": "11_Contas_a_Receber_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Contas_a_Receber",
  "pk": "conta_receber_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "conta_receber_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "numero_documento",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "data_emissao",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_vencimento",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "valor_original",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "juros",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "multa",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_atualizado",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "status_conta",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Paga",
     "Parcialmente paga",
     "Pendente",
     "Vencida"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Recebimentos",
  "arquivo_origem": "12_Recebimentos_ObraFlow.xlsx",
  "aba_origem": "Recebimentos",
  "pk": "recebimento_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "recebimento_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "conta_receber_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Contas_a_Receber",
     "campo": "conta_receber_id"
    }
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "data_recebimento",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "valor_recebido",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "forma_recebimento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto",
     "Cartão",
     "Dinheiro",
     "PIX",
     "Transferência"
    ]
   },
   {
    "nome": "conta_destino",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Caixa Loja — Casa Forte",
     "Carteira Cobrança Bancária — Banco do Brasil",
     "Conta Adquirente / Cartões — Itaú",
     "Conta Corrente Principal — Banco do Brasil"
    ]
   },
   {
    "nome": "comprovante_referencia",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "status_recebimento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Confirmado",
     "Estornado"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Pedidos",
  "arquivo_origem": "13_Pedidos_ObraFlow.xlsx",
  "aba_origem": "Pedidos",
  "pk": "pedido_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "pedido_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "numero_pedido",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "usuario_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Usuarios",
     "campo": "usuario_id"
    }
   },
   {
    "nome": "data_pedido",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_prevista",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "status_pedido",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Aguardando confirmação",
     "Cancelado",
     "Confirmado",
     "Convertido em venda",
     "Em aberto",
     "Em negociação",
     "Recusado"
    ]
   },
   {
    "nome": "canal_origem",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Balcão",
     "Obra / Campo",
     "Telefone",
     "WhatsApp"
    ]
   },
   {
    "nome": "valor_estimado",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_final",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Entregas",
  "arquivo_origem": "14_Entregas_ObraFlow.xlsx",
  "aba_origem": "Entregas",
  "pk": "entrega_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "entrega_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "pedido_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Pedidos",
     "campo": "pedido_id"
    }
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "data_agendamento",
    "tipo": "data",
    "obrigatorio": false
   },
   {
    "nome": "data_saida",
    "tipo": "data",
    "obrigatorio": false
   },
   {
    "nome": "data_entrega",
    "tipo": "data",
    "obrigatorio": false
   },
   {
    "nome": "endereco_entrega",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "responsavel_entrega",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Equipe Logística Interna — Van/Caminhão Leve (FICTÍCIO)",
     "Motorista Entregador — Rota Local (FICTÍCIO)",
     "Transportadora Parceira Regional (FICTÍCIA)"
    ]
   },
   {
    "nome": "tipo_entrega",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Entrega agendada",
     "Entrega em obra",
     "Entrega residencial"
    ]
   },
   {
    "nome": "status_entrega",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Agendada",
     "Aguardando agendamento",
     "Cancelada",
     "Em separação",
     "Entregue",
     "Não entregue",
     "Saiu para entrega"
    ]
   },
   {
    "nome": "custo_entrega",
    "tipo": "inteiro",
    "obrigatorio": true
   },
   {
    "nome": "comprovante_entrega",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Despesas",
  "arquivo_origem": "15_Despesas_ObraFlow.xlsx",
  "aba_origem": "Despesas",
  "pk": "despesa_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "despesa_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "categoria_despesa",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Aluguel",
     "Combustível",
     "Energia elétrica",
     "Impostos simulados",
     "Internet",
     "Manutenção",
     "Marketing",
     "Material de escritório",
     "Outras despesas",
     "Salários",
     "Serviços terceirizados",
     "Telefone",
     "Transporte",
     "Água"
    ]
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "data_emissao",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_vencimento",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "data_pagamento",
    "tipo": "data",
    "obrigatorio": false
   },
   {
    "nome": "valor_original",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "desconto",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "juros",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "multa",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_total",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "status_despesa",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Paga",
     "Pendente",
     "Vencida"
    ]
   },
   {
    "nome": "forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto",
     "Cartão",
     "Dinheiro",
     "PIX",
     "Transferência"
    ]
   },
   {
    "nome": "recorrencia",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Eventual",
     "Mensal"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "[DADO SINTÉTICO] Despesa operacional eventual (Combustível); sem vínculo de compra de mercadoria; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0001; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0005; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0006; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0007; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0012; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0013; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); ref. FORN-0014; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Manutenção); sem vínculo de compra de mercadoria; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Marketing); sem vínculo de compra de mercadoria; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Material de escritório); sem vínculo de compra de mercadoria; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Outras despesas); sem vínculo de compra de mercadoria; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Transporte); ref. FORN-0001; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Transporte); ref. FORN-0005; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Transporte); ref. FORN-0009; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Transporte); ref. FORN-0013; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional eventual (Transporte); sem vínculo de compra de mercadoria; lançamento eventual não vinculado a compra de estoque.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Aluguel); sem vínculo de compra de mercadoria; locação de ponto comercial (não é compra de mercadoria).",
     "[DADO SINTÉTICO] Despesa operacional mensal (Energia elétrica); sem vínculo de compra de mercadoria; consumo elétrico operacional.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Impostos simulados); sem vínculo de compra de mercadoria; alíquota/valor tributário fictício para simulação.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Internet); sem vínculo de compra de mercadoria; conectividade PDV e gestão.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Salários); sem vínculo de compra de mercadoria; remuneração de equipe operacional da loja.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Serviços terceirizados); sem vínculo de compra de mercadoria; serviço contábil externo.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Telefone); sem vínculo de compra de mercadoria; atendimento a clientes e fornecedores.",
     "[DADO SINTÉTICO] Despesa operacional mensal (Água); sem vínculo de compra de mercadoria; abastecimento de água operacional."
    ]
   },
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Formas_Pagamento",
     "campo": "forma_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Movimentacoes_Caixa",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "pk": "movimentacao_caixa_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "movimentacao_caixa_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "data_movimentacao",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "tipo_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Entrada",
     "Saída"
    ]
   },
   {
    "nome": "natureza_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "ENTRADA_FINANCEIRA",
     "SAIDA_FINANCEIRA"
    ]
   },
   {
    "nome": "origem_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "DESPESA_PAGA",
     "PAGAMENTO_FORNECEDOR",
     "RECEBIMENTO_CLIENTE",
     "RECEBIMENTO_VENDA_A_VISTA"
    ]
   },
   {
    "nome": "documento_origem",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Pagamentos",
     "campo": "pagamento_id"
    }
   },
   {
    "nome": "recebimento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Recebimentos",
     "campo": "recebimento_id"
    }
   },
   {
    "nome": "conta_pagar_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Contas_a_Pagar",
     "campo": "conta_pagar_id"
    }
   },
   {
    "nome": "conta_receber_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Contas_a_Receber",
     "campo": "conta_receber_id"
    }
   },
   {
    "nome": "compra_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Compras",
     "campo": "compra_id"
    }
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "despesa_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Despesas",
     "campo": "despesa_id"
    }
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto",
     "Cartão",
     "Dinheiro",
     "PIX",
     "Transferência",
     "À vista"
    ]
   },
   {
    "nome": "conta_financeira",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "CTA-01 Banco do Brasil (Operacional)",
     "CTA-02 Itaú Empresas (Movimento)",
     "CTA-03 Caixa Econômica (Reserva)",
     "CX-01 Caixa Físico Loja",
     "Caixa Loja — Casa Forte",
     "Carteira Cobrança Bancária — Banco do Brasil",
     "Conta Adquirente / Cartões — Itaú",
     "Conta Corrente Principal — Banco do Brasil"
    ]
   },
   {
    "nome": "valor_entrada",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "valor_saida",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "saldo_anterior",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "saldo_resultante",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "status_movimentacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Confirmada"
    ]
   },
   {
    "nome": "diagnostico_conciliacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "CONCILIADO_E_PRESERVADO_V2",
     "ENTRADA_DIRETA_VENDA_A_VISTA_CRIADA_V2"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Formas_Pagamento",
     "campo": "forma_pagamento_id"
    },
    "tecnico": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Permissoes",
  "arquivo_origem": "17_Usuarios_ObraFlow.xlsx",
  "aba_origem": "Permissoes",
  "pk": "permissao_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "permissao_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "perfil_acesso",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Proprietário",
     "Vendedor"
    ]
   },
   {
    "nome": "modulo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Clientes",
     "Compras",
     "Contas a Pagar e Pagamentos",
     "Contas a Receber e Recebimentos",
     "Despesas Operacionais",
     "Entregas",
     "Estoque",
     "Fornecedores",
     "Movimentações de Caixa",
     "Pedidos",
     "Produtos e Catálogo",
     "Usuários e Permissões",
     "Vendas"
    ]
   },
   {
    "nome": "visualizar",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "criar",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "editar",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "excluir",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "aprovar",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Usuarios",
  "arquivo_origem": "17_Usuarios_ObraFlow.xlsx",
  "aba_origem": "Usuarios",
  "pk": "usuario_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "usuario_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "USR-0001",
     "USR-0002",
     "USR-0003",
     "USR-0004",
     "USR-0005",
     "USR-0006",
     "USR-0007",
     "USR-0008"
    ]
   },
   {
    "nome": "nome_usuario",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "bruno.vendedor",
     "carlos.proprietario",
     "fernanda.operacional",
     "juliana.vendedora",
     "lucas.operacional",
     "mariana.proprietaria",
     "rafael.vendedor",
     "tiago.operacional"
    ]
   },
   {
    "nome": "nome_exibicao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Bruno Henrique Farias (FICTÍCIO)",
     "Carlos Eduardo Andrade (FICTÍCIO)",
     "Fernanda Gomes Dantas (FICTÍCIA)",
     "Juliana Almeida Costa (FICTÍCIA)",
     "Lucas Vieira Monteiro (FICTÍCIO)",
     "Mariana Siqueira Nunes (FICTÍCIA)",
     "Rafael Teixeira Rocha (FICTÍCIO)",
     "Tiago Barbosa Lima (FICTÍCIO)"
    ]
   },
   {
    "nome": "email_login",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "bruno.farias@casaforte-obraflow.example",
     "carlos.andrade@casaforte-obraflow.example",
     "fernanda.dantas@casaforte-obraflow.example",
     "juliana.costa@casaforte-obraflow.example",
     "lucas.monteiro@casaforte-obraflow.example",
     "mariana.nunes@casaforte-obraflow.example",
     "rafael.rocha@casaforte-obraflow.example",
     "tiago.lima@casaforte-obraflow.example"
    ]
   },
   {
    "nome": "perfil_acesso",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Proprietário",
     "Vendedor"
    ]
   },
   {
    "nome": "status_usuario",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ativo",
     "Bloqueado",
     "Inativo"
    ]
   },
   {
    "nome": "data_cadastro",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "ultimo_acesso_simulado",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "[DADO FICTÍCIO] Auxiliar de logística e conferência de entregas simulado; sem senha armazenada.",
     "[DADO FICTÍCIO] Co-proprietária e gestora financeira simulada; sem armazenamento de credenciais em texto aberto.",
     "[DADO FICTÍCIO] Consultor comercial sênior simulado (balcão e obras); sem senha armazenada.",
     "[DADO FICTÍCIO] Encarregado de depósito, estoque e expedição simulado; sem senha armazenada.",
     "[DADO FICTÍCIO] Ex-vendedor simulado com acesso desativado para testes de auditoria; sem senha armazenada.",
     "[DADO FICTÍCIO] Sócio-proprietário simulado; autenticação simulada por token/hash externo (nenhuma senha armazenada).",
     "[DADO FICTÍCIO] Usuária operacional simulada em status bloqueado preventivo; sem senha armazenada.",
     "[DADO FICTÍCIO] Vendedora interna simulada (orçamentos, pedidos e atendimento); sem senha armazenada."
    ]
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Documentos",
  "arquivo_origem": "18_Documentos_ObraFlow.xlsx",
  "aba_origem": "Documentos",
  "pk": "documento_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "documento_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "titulo_documento",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "categoria_documento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Administrativo",
     "Clientes",
     "Compras",
     "Entregas",
     "Estoque",
     "Financeiro",
     "Fornecedores",
     "Outros",
     "Vendas"
    ]
   },
   {
    "nome": "tipo_arquivo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "PDF",
     "PNG",
     "XLSX",
     "XML"
    ]
   },
   {
    "nome": "modulo_relacionado",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Administrativo",
     "Clientes",
     "Compras",
     "Contas a Receber",
     "Despesas",
     "Entregas",
     "Estoque",
     "Fornecedores",
     "Movimentações de Caixa",
     "Pagamentos",
     "Pedidos",
     "Recebimentos",
     "Usuários",
     "Vendas"
    ]
   },
   {
    "nome": "registro_relacionado_id",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "data_documento",
    "tipo": "data",
    "obrigatorio": true
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "nome_arquivo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "caminho_drive",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "status_documento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Aprovado",
     "Arquivado",
     "Ativo",
     "Conciliado",
     "Conferido",
     "Entregue / Arquivado",
     "Pendente Reagendamento",
     "Validado (Simulação)",
     "Vigente"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false,
    "tecnico": true
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false,
    "tecnico": true
   }
  ]
 },
 {
  "nome": "Categorias_Produtos",
  "arquivo_origem": "19_Configuracoes_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Categorias_Produtos",
  "pk": "subcategoria_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "categoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "CAT-01",
     "CAT-02",
     "CAT-03",
     "CAT-04",
     "CAT-05",
     "CAT-06",
     "CAT-07",
     "CAT-08"
    ]
   },
   {
    "nome": "categoria_produto",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acabamentos",
     "Acessórios e instalação",
     "Ferragens e fixadores",
     "Ferramentas",
     "Hidráulica e sanitários",
     "Materiais básicos",
     "Materiais elétricos",
     "Tintas e pintura"
    ]
   },
   {
    "nome": "subcategoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "SUB-0101",
     "SUB-0102",
     "SUB-0103",
     "SUB-0201",
     "SUB-0202",
     "SUB-0203",
     "SUB-0301",
     "SUB-0302",
     "SUB-0303",
     "SUB-0401",
     "SUB-0402",
     "SUB-0403",
     "SUB-0501",
     "SUB-0502",
     "SUB-0503",
     "SUB-0601",
     "SUB-0602",
     "SUB-0603",
     "SUB-0701",
     "SUB-0702",
     "SUB-0703",
     "SUB-0801",
     "SUB-0802",
     "SUB-0803"
    ]
   },
   {
    "nome": "subcategoria_produto",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Adesivos, selantes e fitas",
     "Agregados (areia, brita e pó de pedra)",
     "Blocos, tijolos e telhas",
     "Cimentos, argamassas e rejuntes",
     "Disjuntores, quadros e proteção",
     "Equipamentos de proteção individual (EPI)",
     "Esmaltes, vernizes e seladores",
     "Fechaduras, dobradiças e cadeados",
     "Ferramentas elétricas e acessórios",
     "Ferramentas manuais de obra",
     "Fios e cabos flexíveis",
     "Louças, metais e caixas d'água",
     "Massa corrida, solventes e complementos",
     "Parafusos, buchas, pregos e rebites",
     "Pincéis, rolos de pintura e lixas",
     "Pisos cerâmicos e porcelanatos",
     "Registros, válvulas e sifões",
     "Revestimentos de parede e pastilhas",
     "Rodapés, soleiras e perfis",
     "Suportes, espaçadores e niveladores",
     "Tintas acrílicas e látex",
     "Tomadas, interruptores e eletrodutos",
     "Tubos e conexões PVC / PPR",
     "Vergalhões, arames e telas soldadas"
    ]
   },
   {
    "nome": "unidade_referencia",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Barra / Rolo / Kg",
     "Barra / Unidade",
     "Cento / Caixa / Kg",
     "Galão / Quarto",
     "Lata / Galão",
     "Lata / Litro",
     "Pacote / Unidade",
     "Rolo / Metro",
     "Saco / Kg",
     "Unidade",
     "Unidade / Barra",
     "Unidade / Conjunto",
     "Unidade / Folha",
     "Unidade / Milheiro",
     "Unidade / Par",
     "Unidade / Rolo",
     "m² / Caixa",
     "m³ / Saco"
    ]
   },
   {
    "nome": "status_categoria",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ativa"
    ]
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Acessórios de aplicação de pintura, bandejas, extensores e abrasivos.",
     "Alvenaria estrutural, vedação cerâmica, blocos de concreto e cobertura.",
     "Azulejos, revestimentos decorativos e peças de acabamento.",
     "Aço para construção civil, arame recozido e malhas estruturais.",
     "Colheres de pedreiro, desempenadeiras, martelos, trenas, níveis e chaves.",
     "Componentes de controle de vazão, vedação e escoamento hidráulico.",
     "Condutores elétricos de diversas bitolas comercializados em rolos fechados ou fracionados por metro.",
     "Conjuntos modulares, caixas de passagem, conduítes corrugados e iluminação LED.",
     "Dispositivos de seccionamento, proteção termomagnética e distribuição elétrica.",
     "Elementos de arremate e transição entre ambientes.",
     "Elementos de fixação mecânica vendidos em embalagens fechadas ou fracionados.",
     "Espaçadores plásticos para piso, cunhas niveladoras e suportes metálicos.",
     "Ferragens para portas, janelas, portões e segurança patrimonial.",
     "Furadeiras, esmerilhadeiras, serras mármore, discos de corte e brocas.",
     "Insumos estruturais e de assentamento de alta rotatividade (cimento CP-II, argamassa AC-I/II/III, rejuntes).",
     "Luvas, óculos de proteção, capacetes, máscaras e botas de segurança.",
     "Materiais granulados vendidos a granel (m³) ou fracionados em sacos.",
     "Nivelamento de superfícies, aguarrás, thinner e fundos preparadores.",
     "Produtos para proteção e acabamento de madeiras, metais e preparação de paredes.",
     "Revestimentos de piso interno, externo e áreas molhadas com conversão caixa -> m².",
     "Silicone, espuma expansiva, fita veda-rosca, fita isolante e adesivos plásticos.",
     "Tintas imobiliárias para interiores e fachadas em embalagens de 3,6L e 18L.",
     "Torneiras, misturadores, vasos sanitários, cubas e reservatórios.",
     "Tubulações de água fria, água quente e esgoto com conexões soldáveis e roscáveis."
    ]
   }
  ]
 },
 {
  "nome": "Configuracoes_Gerais",
  "arquivo_origem": "19_Configuracoes_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Configuracoes_Gerais",
  "pk": "configuracao_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "configuracao_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "CFG-0001",
     "CFG-0002",
     "CFG-0003",
     "CFG-0004",
     "CFG-0005",
     "CFG-0006",
     "CFG-0007",
     "CFG-0008",
     "CFG-0009",
     "CFG-0010",
     "CFG-0011",
     "CFG-0012",
     "CFG-0013",
     "CFG-0014",
     "CFG-0015",
     "CFG-0016",
     "CFG-0017",
     "CFG-0018",
     "CFG-0019"
    ]
   },
   {
    "nome": "categoria",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Comercial e Precificação",
     "Estoque e Catálogo",
     "Financeiro e Caixa",
     "Governança e Documentos",
     "Identidade Institucional",
     "Logística e Entregas",
     "Regionalização e Padrões"
    ]
   },
   {
    "nome": "parametro",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Alerta de estoque baixo",
     "Canais de origem de pedidos",
     "Conciliação estrita de caixa",
     "Configurações de entregas",
     "Configurações de vendas",
     "Controle de conversão de unidades",
     "Desconto máximo permitido sem aprovação",
     "Estoque mínimo padrão",
     "Formato de data",
     "Fuso horário",
     "Idioma",
     "Margem de lucro de referência",
     "Moeda",
     "Nome da empresa",
     "Nome do sistema",
     "Política de documentos simulados",
     "Prazo padrão de agendamento de entrega",
     "Prazo padrão de pagamento",
     "Prazo padrão de recebimento"
    ]
   },
   {
    "nome": "valor",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "10,0%",
     "2 dias úteis",
     "20",
     "28 dias",
     "30 dias",
     "32,0%",
     "America/Recife (UTC-03:00)",
     "Ativo (<= 100% do estoque mínimo)",
     "Ativo (fator_conversao obrigatório)",
     "BRL (R$)",
     "Balcão; WhatsApp; Obra / Campo; Telefone",
     "Casa Forte Materiais de Construção",
     "ObraFlow",
     "Permitir venda direta e conversão de pedido; baixa de estoque apenas em vendas concluídas",
     "Sem links externos; caminho_drive vazio sem arquivo real; notas fiscais rotuladas como Exemplo Simulado",
     "Somente movimentações efetivadas (Arq. 07, 12 e 15)",
     "Tipos: Entrega em obra, Entrega residencial, Entrega agendada; exigir comprovante na conclusão",
     "pt-BR",
     "yyyy-mm-dd"
    ]
   },
   {
    "nome": "tipo_dado",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Booleano / Regra",
     "Inteiro (Dias)",
     "Lista Padronizada",
     "Número Inteiro",
     "Percentual",
     "Regra Operacional",
     "Texto"
    ]
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Canais oficiais aceitos no registro de orçamentos e pedidos comerciais (Arq. 13).",
     "Define o fluxo padrão do módulo de vendas (Arq. 09 e 10): vendas canceladas não baixam estoque nem geram recebíveis.",
     "Dispara sinalização preventiva de reposição sempre que o saldo físico atingir ou ficar abaixo do estoque mínimo.",
     "Exige fator de conversão explícito entre unidade de venda/compra e unidade base de movimentação de estoque.",
     "Formato ISO padronizado para registros tabulares e exportação entre módulos (exibição local dd/mm/aaaa).",
     "Fuso horário de referência utilizado nos registros de data/hora, agendamentos e auditoria.",
     "Garante conformidade documental e rastreabilidade entre módulos no catálogo central (Arq. 18).",
     "Idioma padrão da interface, relatórios, documentos e tabelas operacionais.",
     "Impede lançamento direto de vendas brutas, compras brutas ou títulos em aberto no livro caixa (Arq. 16).",
     "Janela padrão sugerida entre a confirmação da venda/pedido e a data prevista de entrega.",
     "Margem bruta alvo de referência para formação de preço de venda sobre o custo unitário de reposição.",
     "Moeda padrão utilizada em preços, custos, títulos financeiros, despesas e movimentações de caixa.",
     "Nome oficial da plataforma integrada de gestão comercial, estoque, financeiro e logística.",
     "Padroniza o agendamento, expedição, rastreamento e comprovação de entregas (Arq. 14).",
     "Percentual máximo de desconto por item/venda aplicável diretamente por operadores de balcão.",
     "Prazo médio padrão de vencimento aplicado às vendas faturadas e títulos de contas a receber (Arq. 11).",
     "Prazo padrão de vencimento aplicado às compras a prazo e contas a pagar com fornecedores (Arq. 06).",
     "Quantidade mínima de segurança na unidade base de estoque quando não houver parâmetro específico no item.",
     "Razão/nome comercial fictício da empresa demonstrativa operada no sistema."
    ]
   },
   {
    "nome": "editavel",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "data_atualizacao",
    "tipo": "data",
    "obrigatorio": true
   }
  ]
 },
 {
  "nome": "Formas_Pagamento",
  "arquivo_origem": "19_Configuracoes_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Formas_Pagamento",
  "pk": "forma_pagamento_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "FPAG-01",
     "FPAG-02",
     "FPAG-03",
     "FPAG-04",
     "FPAG-05"
    ]
   },
   {
    "nome": "forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Boleto",
     "Cartão",
     "Dinheiro",
     "PIX",
     "Transferência"
    ]
   },
   {
    "nome": "modalidade",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Cartão de Crédito / Débito",
     "Cobrança / Título Bancário",
     "Espécie / Caixa Físico",
     "TED / DOC / Transferência Bancária",
     "Transferência Instantânea"
    ]
   },
   {
    "nome": "aceita_vendas_recebimentos",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Sim"
    ]
   },
   {
    "nome": "aceita_pagamentos_fornecedores",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Sim"
    ]
   },
   {
    "nome": "aceita_despesas",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Sim"
    ]
   },
   {
    "nome": "prazo_compensacao_padrao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "0 a 1 dia útil",
     "0 dias (Imediato)",
     "1 a 30 dias (Adquirente)",
     "15 a 45 dias"
    ]
   },
   {
    "nome": "conta_financeira_padrao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Caixa Loja — Casa Forte / CX-01 Caixa Físico Loja",
     "Carteira Cobrança Bancária — Banco do Brasil",
     "Conta Adquirente / Cartões — Itaú",
     "Conta Corrente Principal — Banco do Brasil"
    ]
   },
   {
    "nome": "status_forma_pagamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ativa"
    ]
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Faturamento a prazo para clientes cadastrados e liquidação de títulos de fornecedores/concessionárias.",
     "Liquidação instantânea 24/7 utilizada em vendas de balcão, recebimentos, pagamentos e despesas.",
     "Movimentações bancárias entre contas, pagamentos a fornecedores, salários e aluguel.",
     "Recebimentos presenciais no balcão e pequenos desembolsos operacionais em espécie.",
     "Transações via terminal POS/adquirente em vendas a clientes e compras operacionais no cartão corporativo."
    ]
   }
  ]
 },
 {
  "nome": "Status_Sistema",
  "arquivo_origem": "19_Configuracoes_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Status_Sistema",
  "pk": "status_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "status_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "modulo_aplicacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Cadastros Gerais (Clientes / Fornecedores / Produtos)",
     "Compras (Arq. 04)",
     "Contas a Receber / Pagar (Arq. 06 e 11)",
     "Despesas (Arq. 15)",
     "Documentos (Arq. 18)",
     "Entregas (Arq. 14)",
     "Itens de Compra (Arq. 05)",
     "Movimentações de Caixa (Arq. 16)",
     "Pagamentos (Arq. 07)",
     "Pedidos (Arq. 13)",
     "Recebimentos (Arq. 12)",
     "Usuários (Arq. 17)",
     "Vendas (Arq. 09 e 10)"
    ]
   },
   {
    "nome": "nome_status",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "classificacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Crítico / Atenção",
     "Crítico / Restrito",
     "Em Andamento",
     "Finalizado Negativo",
     "Finalizado Positivo",
     "Neutro / Suspenso",
     "Positivo / Operacional"
    ]
   },
   {
    "nome": "encerra_fluxo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Não",
     "Sim"
    ]
   },
   {
    "nome": "descricao_regra",
    "tipo": "texto",
    "obrigatorio": true
   }
  ]
 },
 {
  "nome": "Eventos_Modelo",
  "arquivo_origem": "20_Auditoria_ObraFlow.xlsx",
  "aba_origem": "Eventos_Modelo",
  "pk": "evento_modelo_id",
  "origem": "Matriz TAR-08 (Dados principais)",
  "campos": [
   {
    "nome": "evento_modelo_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true,
    "dominio": [
     "EVT-MOD-01",
     "EVT-MOD-02",
     "EVT-MOD-03",
     "EVT-MOD-04",
     "EVT-MOD-05",
     "EVT-MOD-06",
     "EVT-MOD-07",
     "EVT-MOD-08",
     "EVT-MOD-09",
     "EVT-MOD-10"
    ]
   },
   {
    "nome": "tipo_operacao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Ajuste",
     "Alteração",
     "Aprovação",
     "Cancelamento",
     "Criação",
     "Estorno",
     "Exclusão lógica"
    ]
   },
   {
    "nome": "modulo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Clientes",
     "Configurações",
     "Entregas",
     "Estoque",
     "Pedidos",
     "Recebimentos",
     "Usuários",
     "Vendas"
    ]
   },
   {
    "nome": "chave_registro_esperada",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "cliente_id",
     "configuracao_id",
     "entrega_id",
     "movimentacao_id",
     "pedido_id",
     "recebimento_id",
     "usuario_id",
     "venda_id"
    ]
   },
   {
    "nome": "campo_alvo_padrao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "perfil_acesso",
     "quantidade_estoque",
     "status_cliente",
     "status_entrega",
     "status_pedido",
     "status_recebimento",
     "status_venda",
     "valor"
    ]
   },
   {
    "nome": "exemplo_valor_anterior",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "(nulo)",
     "Aguardando confirmação",
     "Ativo",
     "Concluída",
     "Confirmado",
     "Saiu para entrega",
     "Vendedor",
     "saldo_anterior",
     "valor_antigo"
    ]
   },
   {
    "nome": "exemplo_valor_novo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Cancelada",
     "Concluída",
     "Confirmado",
     "Em aberto",
     "Entregue",
     "Estornado",
     "Inativo",
     "Operacional",
     "saldo_ajustado",
     "valor_novo"
    ]
   },
   {
    "nome": "origem_esperada",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Aplicação / API Pedidos",
     "Aplicação / Workflow Aprovação",
     "Cadastro de Clientes",
     "Configurações do Sistema",
     "Gestão de Usuários",
     "Módulo Financeiro",
     "Módulo de Entregas",
     "Módulo de Estoque",
     "Módulo de Vendas",
     "PDV / Módulo de Vendas"
    ]
   },
   {
    "nome": "regra_implementacao_futura",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Auditar mudanças de perfil ou status de usuário sem jamais registrar credenciais ou segredos.",
     "Exigir motivo formal em observacoes, preservar histórico da venda e acionar estorno/reversão correspondente.",
     "Exigir usuario_id com permissão de aprovação e gravar transição de status com carimbo de data/hora.",
     "Marcar registro como inativo sem apagar linha ou histórico financeiro/comercial vinculado.",
     "Registrar ajustes de inventário, avaria ou conversão de unidade com valor_anterior e valor_novo explícitos.",
     "Registrar alteração de parâmetros gerais (margem de referência, estoque mínimo, prazos) e data_atualizacao.",
     "Registrar alteração de status de entrega, data de conclusão e conferência de comprovante.",
     "Registrar automaticamente data_hora, usuario_id e canal_origem ao criar novo pedido ou orçamento.",
     "Registrar efetivação da venda e correlacionar com itens vendidos, estoque e títulos a receber.",
     "Vincular recebimento_id estornado, conta_receber_id e usuário responsável para rastreabilidade completa do estorno."
    ]
   }
  ]
 },
 {
  "nome": "Perfis",
  "pk": "perfil_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-10)",
  "campos": [
   {
    "nome": "perfil_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "nome_perfil",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "status_perfil",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "Ativo",
     "Inativo"
    ]
   }
  ]
 },
 {
  "nome": "Modulos",
  "pk": "modulo_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-10)",
  "campos": [
   {
    "nome": "modulo_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "nome_modulo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "ordem_menu",
    "tipo": "inteiro",
    "obrigatorio": false
   },
   {
    "nome": "status_modulo",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "Ativo",
     "Inativo"
    ]
   }
  ]
 },
 {
  "nome": "Subcategorias",
  "pk": "subcategoria_id",
  "origem": "PROPOSTA TAR-08/ARQ-01 (47 pares)",
  "campos": [
   {
    "nome": "subcategoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "categoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Categorias",
     "campo": "categoria_id"
    }
   },
   {
    "nome": "nome_subcategoria",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "origem",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "PRODUTOS",
     "CONFIGURACOES"
    ]
   }
  ]
 },
 {
  "nome": "Correspondencia_Categorias",
  "pk": "correspondencia_id",
  "origem": "PROPOSTA TAR-08 (reconciliação)",
  "campos": [
   {
    "nome": "correspondencia_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "categoria_config_id",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "categoria_config_nome",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "categoria_canonica_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Categorias",
     "campo": "categoria_id"
    }
   },
   {
    "nome": "categoria_canonica_nome",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "regra",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Formas_Pagamento_Sinonimos",
  "pk": "sinonimo_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-04)",
  "campos": [
   {
    "nome": "sinonimo_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "texto_original",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "forma_pagamento_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Formas_Pagamento",
     "campo": "forma_pagamento_id"
    }
   },
   {
    "nome": "regra",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "status_mapeamento",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "MAPEADO",
     "NAO_MAPEADO"
    ]
   }
  ]
 },
 {
  "nome": "Condicoes_Pagamento",
  "pk": "condicao_pagamento_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-04)",
  "campos": [
   {
    "nome": "condicao_pagamento_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "texto_original",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "status_condicao",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "Ativa",
     "Inativa"
    ]
   }
  ]
 },
 {
  "nome": "Unidades",
  "pk": "unidade_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-12)",
  "campos": [
   {
    "nome": "unidade_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "codigo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "nome",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "tipo_unidade",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "status_unidade",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "Ativa",
     "Inativa"
    ]
   }
  ]
 },
 {
  "nome": "Fornecedor_Categorias",
  "pk": "relacao_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-12)",
  "campos": [
   {
    "nome": "relacao_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "categoria_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Categorias",
     "campo": "categoria_id"
    }
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Pedido_Itens",
  "pk": "pedido_item_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-07)",
  "campos": [
   {
    "nome": "pedido_item_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "pedido_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Pedidos",
     "campo": "pedido_id"
    }
   },
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Produtos",
     "campo": "produto_id"
    }
   },
   {
    "nome": "quantidade",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "unidade_venda",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "preco_unitario",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "desconto_item",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "valor_total_item",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Entrega_Itens",
  "pk": "entrega_item_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-07)",
  "campos": [
   {
    "nome": "entrega_item_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "entrega_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Entregas",
     "campo": "entrega_id"
    }
   },
   {
    "nome": "item_venda_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Itens_Venda",
     "campo": "item_venda_id"
    }
   },
   {
    "nome": "produto_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Produtos",
     "campo": "produto_id"
    }
   },
   {
    "nome": "quantidade_entregue",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "observacoes",
    "tipo": "texto",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Creditos_Cliente",
  "pk": "credito_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-09)",
  "campos": [
   {
    "nome": "credito_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "cliente_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Clientes",
     "campo": "cliente_id"
    }
   },
   {
    "nome": "venda_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Vendas",
     "campo": "venda_id"
    }
   },
   {
    "nome": "valor",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "saldo",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "status_credito",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "ABERTO",
     "UTILIZADO",
     "ENCERRADO"
    ]
   },
   {
    "nome": "motivo",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "data_credito",
    "tipo": "data",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Creditos_Fornecedor",
  "pk": "credito_id",
  "origem": "PROPOSTA ARQ-01 (PEN-T08-09)",
  "campos": [
   {
    "nome": "credito_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "fornecedor_id",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Fornecedores",
     "campo": "fornecedor_id"
    }
   },
   {
    "nome": "compra_id",
    "tipo": "texto",
    "obrigatorio": false,
    "fk": {
     "tabela": "Compras",
     "campo": "compra_id"
    }
   },
   {
    "nome": "valor",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "saldo",
    "tipo": "decimal",
    "obrigatorio": false
   },
   {
    "nome": "status_credito",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "ABERTO",
     "UTILIZADO",
     "ENCERRADO"
    ]
   },
   {
    "nome": "motivo",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "data_credito",
    "tipo": "data",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Aliases_Migracao",
  "pk": "alias_id",
  "origem": "F02 (PEN-T08-01)",
  "campos": [
   {
    "nome": "alias_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "entidade_destino",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "campo_destino",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "valor_original",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "valor_canonico",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "regra",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "ocorrencias",
    "tipo": "inteiro",
    "obrigatorio": false
   },
   {
    "nome": "execucao_id",
    "tipo": "texto",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Manifesto_Migracao",
  "pk": "entrada_id",
  "origem": "F02",
  "campos": [
   {
    "nome": "entrada_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "arquivo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "versao_oficial",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "sha256_esperado",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "sha256_observado",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "aba_origem",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "tabela_destino",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "contagem_esperada",
    "tipo": "inteiro",
    "obrigatorio": false
   },
   {
    "nome": "contagem_importada",
    "tipo": "inteiro",
    "obrigatorio": false
   },
   {
    "nome": "tar04b",
    "tipo": "booleano",
    "obrigatorio": false
   },
   {
    "nome": "status_entrada",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "VIGENTE",
     "SUBSTITUIDA",
     "AGUARDANDO_TAR04B",
     "BLOQUEADA_CHECKSUM"
    ]
   },
   {
    "nome": "historico_json",
    "tipo": "json",
    "obrigatorio": false
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Execucoes_Migracao",
  "pk": "execucao_id",
  "origem": "F02",
  "campos": [
   {
    "nome": "execucao_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "tipo_execucao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "PRE_VALIDACAO",
     "MIGRACAO",
     "RECONCILIACAO",
     "RETOMADA"
    ]
   },
   {
    "nome": "status_execucao",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "EM_ANDAMENTO",
     "CONCLUIDA",
     "FALHA",
     "INTERROMPIDA"
    ]
   },
   {
    "nome": "data_inicio",
    "tipo": "data_hora",
    "obrigatorio": true
   },
   {
    "nome": "data_fim",
    "tipo": "data_hora",
    "obrigatorio": false
   },
   {
    "nome": "backup_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "backup_nome",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "progresso_json",
    "tipo": "json",
    "obrigatorio": false
   },
   {
    "nome": "resultado_json",
    "tipo": "json",
    "obrigatorio": false
   },
   {
    "nome": "erro_codigo",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "erro_mensagem",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "operacao_id",
    "tipo": "texto",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Quarentena_Migracao",
  "pk": "quarentena_id",
  "origem": "F02",
  "campos": [
   {
    "nome": "quarentena_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "execucao_id",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "arquivo_origem",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "aba_origem",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "tabela_destino",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "registro_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "motivo_codigo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "motivo_detalhe",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "registro_json",
    "tipo": "json",
    "obrigatorio": false
   },
   {
    "nome": "data_registro",
    "tipo": "data_hora",
    "obrigatorio": false
   },
   {
    "nome": "status_quarentena",
    "tipo": "texto",
    "obrigatorio": false,
    "dominio": [
     "PENDENTE",
     "RESOLVIDA",
     "ACEITA"
    ]
   }
  ]
 },
 {
  "nome": "Rastreio_Migracao",
  "pk": "rastreio_id",
  "origem": "F02",
  "campos": [
   {
    "nome": "rastreio_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "tabela_destino",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "registro_id",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "arquivo_origem",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "aba_origem",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "id_original",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "alias_aplicado",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "execucao_id",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "data_importacao",
    "tipo": "data_hora",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Alertas_Internos",
  "arquivo_origem": "ObraFlow v2.1 — Fase 6 (documento técnico §H)",
  "aba_origem": "Alertas_Internos",
  "pk": "alerta_id",
  "origem": "Centro de Alertas Inteligentes (Fase 6 v2.1)",
  "campos": [
   {
    "nome": "alerta_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "chave_deduplicacao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "categoria",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Estoque",
     "Financeiro",
     "Clientes",
     "Comercial"
    ]
   },
   {
    "nome": "prioridade",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Crítica",
     "Alta",
     "Atenção",
     "Informativa"
    ]
   },
   {
    "nome": "titulo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "descricao",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "modulo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "registro_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "estado",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Nova",
     "Visualizada",
     "Resolvida"
    ]
   },
   {
    "nome": "primeira_ocorrencia",
    "tipo": "data_hora",
    "obrigatorio": true
   },
   {
    "nome": "ultima_atualizacao",
    "tipo": "data_hora",
    "obrigatorio": true
   },
   {
    "nome": "resolvido_por",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "resolvido_em",
    "tipo": "data_hora",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Alertas_Configuracoes",
  "arquivo_origem": "ObraFlow v2.1 — Fase 6 (documento técnico §H)",
  "aba_origem": "Alertas_Configuracoes",
  "pk": "parametro_chave",
  "origem": "Centro de Alertas Inteligentes (Fase 6 v2.1)",
  "campos": [
   {
    "nome": "parametro_chave",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "valor_numerico",
    "tipo": "decimal",
    "obrigatorio": true
   },
   {
    "nome": "escopo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "global",
     "categoria",
     "produto"
    ]
   },
   {
    "nome": "escopo_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "atualizado_por",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "atualizado_em",
    "tipo": "data_hora",
    "obrigatorio": false
   }
  ]
 },
 {
  "nome": "Documentos_Modelos_Rascunhos",
  "arquivo_origem": "ObraFlow v2.1 \u2014 Fase 7 (documento t\u00e9cnico \u00a7H)",
  "aba_origem": "Documentos_Modelos_Rascunhos",
  "pk": "rascunho_id",
  "origem": "Biblioteca de Modelos (Fase 7 v2.1)",
  "campos": [
   {
    "nome": "rascunho_id",
    "tipo": "texto",
    "obrigatorio": true,
    "pk": true
   },
   {
    "nome": "tipo_modelo",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "cotacao",
     "ordem_compra",
     "reposicao",
     "recibo",
     "comprovante",
     "administrativo"
    ]
   },
   {
    "nome": "titulo",
    "tipo": "texto",
    "obrigatorio": true
   },
   {
    "nome": "campos_json",
    "tipo": "json",
    "obrigatorio": true
   },
   {
    "nome": "entidade_tipo",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "entidade_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "drive_pdf_id",
    "tipo": "texto",
    "obrigatorio": false
   },
   {
    "nome": "criado_por",
    "tipo": "texto",
    "obrigatorio": true,
    "fk": {
     "tabela": "Usuarios",
     "campo": "usuario_id"
    }
   },
   {
    "nome": "criado_em",
    "tipo": "data_hora",
    "obrigatorio": true
   },
   {
    "nome": "status",
    "tipo": "texto",
    "obrigatorio": true,
    "dominio": [
     "Rascunho",
     "PDF gerado"
    ]
   }
  ]
 }

];

  var ORDEM_IMPORTACAO = [
 "Status_Sistema",
 "Formas_Pagamento",
 "Categorias",
 "Categorias_Produtos",
 "Configuracoes_Gerais",
 "Eventos_Modelo",
 "Perfis",
 "Modulos",
 "Subcategorias",
 "Correspondencia_Categorias",
 "Formas_Pagamento_Sinonimos",
 "Condicoes_Pagamento",
 "Unidades",
 "Fornecedores",
 "Fornecedor_Categorias",
 "Clientes",
 "Produtos",
 "Produto_Fornecedor",
 "Usuarios",
 "Permissoes",
 "Compras",
 "Itens_Compra",
 "Contas_a_Pagar",
 "Pagamentos",
 "Vendas",
 "Itens_Venda",
 "Contas_a_Receber",
 "Recebimentos",
 "Pedidos",
 "Entregas",
 "Movimentacoes_Estoque",
 "Despesas",
 "Movimentacoes_Caixa",
 "Documentos",
 "Auditoria",
 "Pedido_Itens",
 "Entrega_Itens",
 "Creditos_Cliente",
 "Creditos_Fornecedor",
 "Alertas_Configuracoes",
 "Alertas_Internos",
 "Documentos_Modelos_Rascunhos"
];

  var RELACOES_FK = [
 {
  "id": "R001",
  "arquivo_origem": "01_Catalogo_Produtos_TAR01_FINAL.xlsx",
  "aba_origem": "Produtos",
  "campo_origem": "categoria_id",
  "aba_destino": "Categorias",
  "campo_destino": "categoria_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R002",
  "arquivo_origem": "02_Fornecedores_ObraFlow.xlsx",
  "aba_origem": "Produto_Fornecedor",
  "campo_origem": "produto_id",
  "aba_destino": "Produtos",
  "campo_destino": "produto_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R003",
  "arquivo_origem": "02_Fornecedores_ObraFlow.xlsx",
  "aba_origem": "Produto_Fornecedor",
  "campo_origem": "fornecedor_principal_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R004",
  "arquivo_origem": "02_Fornecedores_ObraFlow.xlsx",
  "aba_origem": "Produto_Fornecedor",
  "campo_origem": "fornecedor_alternativo_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R005",
  "arquivo_origem": "04_Compras_ObraFlow.xlsx",
  "aba_origem": "Compras",
  "campo_origem": "fornecedor_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R006",
  "arquivo_origem": "05_Itens_Compra_ObraFlow.xlsx",
  "aba_origem": "Itens_Compra",
  "campo_origem": "compra_id",
  "aba_destino": "Compras",
  "campo_destino": "compra_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R007",
  "arquivo_origem": "05_Itens_Compra_ObraFlow.xlsx",
  "aba_origem": "Itens_Compra",
  "campo_origem": "produto_id",
  "aba_destino": "Produtos",
  "campo_destino": "produto_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R008",
  "arquivo_origem": "06_Contas_a_Pagar_ObraFlow_TAR04_FINAL.xlsx",
  "aba_origem": "Contas_a_Pagar",
  "campo_origem": "compra_id",
  "aba_destino": "Compras",
  "campo_destino": "compra_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R009",
  "arquivo_origem": "06_Contas_a_Pagar_ObraFlow_TAR04_FINAL.xlsx",
  "aba_origem": "Contas_a_Pagar",
  "campo_origem": "fornecedor_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R010",
  "arquivo_origem": "07_Pagamentos_ObraFlow.xlsx",
  "aba_origem": "Pagamentos",
  "campo_origem": "conta_pagar_id",
  "aba_destino": "Contas_a_Pagar",
  "campo_destino": "conta_pagar_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R011",
  "arquivo_origem": "07_Pagamentos_ObraFlow.xlsx",
  "aba_origem": "Pagamentos",
  "campo_origem": "fornecedor_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R012",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "produto_id",
  "aba_destino": "Produtos",
  "campo_destino": "produto_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R013",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "compra_id",
  "aba_destino": "Compras",
  "campo_destino": "compra_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R014",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "venda_id",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R015",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "pedido_id",
  "aba_destino": "Pedidos",
  "campo_destino": "pedido_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R016",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "entrega_id",
  "aba_destino": "Entregas",
  "campo_destino": "entrega_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R017",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "fornecedor_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R018",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R019",
  "arquivo_origem": "09_Vendas_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Vendas",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R020",
  "arquivo_origem": "09_Vendas_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Vendas",
  "campo_origem": "usuario_id",
  "aba_destino": "Usuarios",
  "campo_destino": "usuario_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R021",
  "arquivo_origem": "10_Itens_Venda_ObraFlow_TAR01_FINAL.xlsx",
  "aba_origem": "Itens_Venda",
  "campo_origem": "venda_id",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R022",
  "arquivo_origem": "10_Itens_Venda_ObraFlow_TAR01_FINAL.xlsx",
  "aba_origem": "Itens_Venda",
  "campo_origem": "produto_id",
  "aba_destino": "Produtos",
  "campo_destino": "produto_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R023",
  "arquivo_origem": "11_Contas_a_Receber_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Contas_a_Receber",
  "campo_origem": "venda_id",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R024",
  "arquivo_origem": "11_Contas_a_Receber_ObraFlow_TAR06_FINAL.xlsx",
  "aba_origem": "Contas_a_Receber",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R025",
  "arquivo_origem": "12_Recebimentos_ObraFlow.xlsx",
  "aba_origem": "Recebimentos",
  "campo_origem": "conta_receber_id",
  "aba_destino": "Contas_a_Receber",
  "campo_destino": "conta_receber_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R026",
  "arquivo_origem": "12_Recebimentos_ObraFlow.xlsx",
  "aba_origem": "Recebimentos",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R027",
  "arquivo_origem": "13_Pedidos_ObraFlow.xlsx",
  "aba_origem": "Pedidos",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R028",
  "arquivo_origem": "13_Pedidos_ObraFlow.xlsx",
  "aba_origem": "Pedidos",
  "campo_origem": "usuario_id",
  "aba_destino": "Usuarios",
  "campo_destino": "usuario_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Inconsistente"
 },
 {
  "id": "R029",
  "arquivo_origem": "13_Pedidos_ObraFlow.xlsx",
  "aba_origem": "Pedidos",
  "campo_origem": "venda_id",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R030",
  "arquivo_origem": "14_Entregas_ObraFlow.xlsx",
  "aba_origem": "Entregas",
  "campo_origem": "venda_id",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R031",
  "arquivo_origem": "14_Entregas_ObraFlow.xlsx",
  "aba_origem": "Entregas",
  "campo_origem": "pedido_id",
  "aba_destino": "Pedidos",
  "campo_destino": "pedido_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R032",
  "arquivo_origem": "14_Entregas_ObraFlow.xlsx",
  "aba_origem": "Entregas",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R033",
  "arquivo_origem": "15_Despesas_ObraFlow.xlsx",
  "aba_origem": "Despesas",
  "campo_origem": "fornecedor_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R034",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "pagamento_id",
  "aba_destino": "Pagamentos",
  "campo_destino": "pagamento_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R035",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "recebimento_id",
  "aba_destino": "Recebimentos",
  "campo_destino": "recebimento_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R036",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "conta_pagar_id",
  "aba_destino": "Contas_a_Pagar",
  "campo_destino": "conta_pagar_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R037",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "conta_receber_id",
  "aba_destino": "Contas_a_Receber",
  "campo_destino": "conta_receber_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R038",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "compra_id",
  "aba_destino": "Compras",
  "campo_destino": "compra_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R039",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "venda_id",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R040",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "despesa_id",
  "aba_destino": "Despesas",
  "campo_destino": "despesa_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Condicional (obrigatório quando aplicável)",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R041",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "fornecedor_id",
  "aba_destino": "Fornecedores",
  "campo_destino": "fornecedor_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R042",
  "arquivo_origem": "16_Movimentacoes_Caixa_ObraFlow_TAR03_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Caixa",
  "campo_origem": "cliente_id",
  "aba_destino": "Clientes",
  "campo_destino": "cliente_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Correto, mas opcional"
 },
 {
  "id": "R043",
  "arquivo_origem": "20_Auditoria_ObraFlow.xlsx",
  "aba_origem": "Auditoria",
  "campo_origem": "usuario_id",
  "aba_destino": "Usuarios",
  "campo_destino": "usuario_id",
  "tipo": "FK direta",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R056",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "item_origem_id",
  "aba_destino": "Itens_Compra",
  "campo_destino": "item_compra_id",
  "tipo": "FK polimórfica (origem COMPRA_RECEBIDA)",
  "obrigatoriedade": "Condicional",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R057",
  "arquivo_origem": "08_Movimentacoes_Estoque_ObraFlow_TAR02_FINAL_v2.xlsx",
  "aba_origem": "Movimentacoes_Estoque",
  "campo_origem": "item_origem_id",
  "aba_destino": "Itens_Venda",
  "campo_destino": "item_venda_id",
  "tipo": "FK polimórfica (origem VENDA_EXPEDIDA)",
  "obrigatoriedade": "Condicional",
  "situacao_tar08": "Correto"
 },
 {
  "id": "R060",
  "arquivo_origem": "18_Documentos_ObraFlow.xlsx",
  "aba_origem": "Documentos",
  "campo_origem": "registro_relacionado_id",
  "aba_destino": "Documentos",
  "campo_destino": "modulo_relacionado",
  "tipo": "FK polimórfica (modulo_relacionado + ID)",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Inconsistente"
 },
 {
  "id": "R062",
  "arquivo_origem": "20_Auditoria_ObraFlow.xlsx",
  "aba_origem": "Auditoria",
  "campo_origem": "registro_id",
  "aba_destino": "Auditoria",
  "campo_destino": "modulo",
  "tipo": "FK polimórfica (modulo + ID)",
  "obrigatoriedade": "Obrigatório",
  "situacao_tar08": "Inconsistente"
 },
 {
  "id": "R101",
  "arquivo_origem": "12_Recebimentos_ObraFlow.xlsx",
  "aba_origem": "Recebimentos",
  "campo_origem": "(ausente)",
  "aba_destino": "Vendas",
  "campo_destino": "venda_id",
  "tipo": "FK direta ausente",
  "obrigatoriedade": "Opcional",
  "situacao_tar08": "Incompleto"
 }
];

  var MAPA_MODULO_DOCUMENTO = {
 "Compras": "Compras",
 "Vendas": "Vendas",
 "Produtos": "Produtos",
 "Clientes": "Clientes",
 "Fornecedores": "Fornecedores",
 "Pedidos": "Pedidos",
 "Entregas": "Entregas",
 "Estoque": "Movimentacoes_Estoque",
 "Caixa": "Movimentacoes_Caixa",
 "Movimentações de Caixa": "Movimentacoes_Caixa",
 "Despesas": "Despesas",
 "Documentos": "Documentos",
 "Usuários": "Usuarios",
 "Configurações": "Configuracoes_Gerais",
 "Contas a Pagar": "Contas_a_Pagar",
 "Contas a Receber": "Contas_a_Receber",
 "Pagamentos": "Pagamentos",
 "Recebimentos": "Recebimentos",
 "Contas_a_Receber": "Contas_a_Receber",
 "Contas_a_Pagar": "Contas_a_Pagar",
 "Movimentacoes_Caixa": "Movimentacoes_Caixa",
 "Movimentacoes_Estoque": "Movimentacoes_Estoque",
 "Status_Sistema": "Status_Sistema",
 "Configuracoes_Gerais": "Configuracoes_Gerais",
 "Usuarios": "Usuarios"
};

  var REFERENCIAS = {
 "Perfis": [
  {
   "perfil_id": "PERF-01",
   "nome_perfil": "Operacional",
   "descricao": "Perfil derivado da matriz TAR-05 (Permissoes). Extinto na consolidação de 2 perfis da v2.1 (Fase 3).",
   "status_perfil": "Inativo"
  },
  {
   "perfil_id": "PERF-02",
   "nome_perfil": "Proprietário",
   "descricao": "Perfil derivado da matriz TAR-05 (Permissoes).",
   "status_perfil": "Ativo"
  },
  {
   "perfil_id": "PERF-03",
   "nome_perfil": "Vendedor",
   "descricao": "Perfil derivado da matriz TAR-05 (Permissoes).",
   "status_perfil": "Ativo"
  }
 ],
 "Modulos": [
  {
   "modulo_id": "MOD-01",
   "nome_modulo": "Produtos e Catálogo",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 1,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-02",
   "nome_modulo": "Fornecedores",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 2,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-03",
   "nome_modulo": "Clientes",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 3,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-04",
   "nome_modulo": "Compras",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 4,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-05",
   "nome_modulo": "Estoque",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 5,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-06",
   "nome_modulo": "Vendas",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 6,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-07",
   "nome_modulo": "Pedidos",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 7,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-08",
   "nome_modulo": "Entregas",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 8,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-09",
   "nome_modulo": "Contas a Pagar e Pagamentos",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 9,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-10",
   "nome_modulo": "Contas a Receber e Recebimentos",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 10,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-11",
   "nome_modulo": "Despesas Operacionais",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 11,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-12",
   "nome_modulo": "Movimentações de Caixa",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 12,
   "status_modulo": "Ativo"
  },
  {
   "modulo_id": "MOD-13",
   "nome_modulo": "Usuários e Permissões",
   "descricao": "Módulo derivado da matriz TAR-05 (Permissoes).",
   "ordem_menu": 13,
   "status_modulo": "Ativo"
  }
 ],
 "Subcategorias": [
  {
   "subcategoria_id": "SUBCAT-001",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Acessórios de pintura",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-002",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Corantes",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-003",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Esmaltes",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-004",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Massas e texturas",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-005",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Preparação de superfície",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-006",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Solventes",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-007",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Tintas acrílicas",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-008",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Tintas em spray",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-009",
   "categoria_id": "CAT01",
   "nome_subcategoria": "Tintas especiais",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-010",
   "categoria_id": "CAT02",
   "nome_subcategoria": "Cabos e fios",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-011",
   "categoria_id": "CAT02",
   "nome_subcategoria": "Iluminação",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-012",
   "categoria_id": "CAT02",
   "nome_subcategoria": "Instalação elétrica",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-013",
   "categoria_id": "CAT02",
   "nome_subcategoria": "Interruptores",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-014",
   "categoria_id": "CAT02",
   "nome_subcategoria": "Proteção elétrica",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-015",
   "categoria_id": "CAT02",
   "nome_subcategoria": "Tomadas e plugues",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-016",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Acessórios hidráulicos",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-017",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Caixas e reservatórios",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-018",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Chuveiros e acessórios",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-019",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Louças sanitárias",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-020",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Registros",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-021",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Torneiras",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-022",
   "categoria_id": "CAT03",
   "nome_subcategoria": "Tubos e conexões",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-023",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Alicates",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-024",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Brocas e acessórios",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-025",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Chaves",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-026",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Corte e acabamento",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-027",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Ferramentas de impacto",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-028",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Ferramentas de obra",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-029",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Furadeiras e parafusadeiras",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-030",
   "categoria_id": "CAT04",
   "nome_subcategoria": "Medição",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-031",
   "categoria_id": "CAT05",
   "nome_subcategoria": "Arames e telas",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-032",
   "categoria_id": "CAT05",
   "nome_subcategoria": "Buchas e fixação",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-033",
   "categoria_id": "CAT05",
   "nome_subcategoria": "Ferragens diversas",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-034",
   "categoria_id": "CAT05",
   "nome_subcategoria": "Parafusos",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-035",
   "categoria_id": "CAT05",
   "nome_subcategoria": "Porcas e arruelas",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-036",
   "categoria_id": "CAT05",
   "nome_subcategoria": "Pregos",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-037",
   "categoria_id": "CAT06",
   "nome_subcategoria": "Organização e instalação",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-038",
   "categoria_id": "CAT06",
   "nome_subcategoria": "Vedação e adesivos",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-039",
   "categoria_id": "CAT07",
   "nome_subcategoria": "Agregados",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-040",
   "categoria_id": "CAT07",
   "nome_subcategoria": "Aço",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-041",
   "categoria_id": "CAT07",
   "nome_subcategoria": "Cerâmicos",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-042",
   "categoria_id": "CAT07",
   "nome_subcategoria": "Cimento e argamassa",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-043",
   "categoria_id": "CAT07",
   "nome_subcategoria": "Cobertura",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-044",
   "categoria_id": "CAT08",
   "nome_subcategoria": "Acessórios de acabamento",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-045",
   "categoria_id": "CAT08",
   "nome_subcategoria": "Louças sanitárias",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-046",
   "categoria_id": "CAT08",
   "nome_subcategoria": "Metais sanitários",
   "origem": "PRODUTOS"
  },
  {
   "subcategoria_id": "SUBCAT-047",
   "categoria_id": "CAT08",
   "nome_subcategoria": "Pisos e revestimentos",
   "origem": "PRODUTOS"
  }
 ],
 "Correspondencia_Categorias": [
  {
   "correspondencia_id": "CORR-001",
   "categoria_config_id": "CAT-01",
   "categoria_config_nome": "Materiais básicos",
   "categoria_canonica_id": "CAT07",
   "categoria_canonica_nome": "Materiais básicos",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-002",
   "categoria_config_id": "CAT-02",
   "categoria_config_nome": "Acabamentos",
   "categoria_canonica_id": "CAT08",
   "categoria_canonica_nome": "Acabamentos",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-003",
   "categoria_config_id": "CAT-03",
   "categoria_config_nome": "Tintas e pintura",
   "categoria_canonica_id": "CAT01",
   "categoria_canonica_nome": "Tintas e pintura",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-004",
   "categoria_config_id": "CAT-04",
   "categoria_config_nome": "Hidráulica e sanitários",
   "categoria_canonica_id": "CAT03",
   "categoria_canonica_nome": "Hidráulica e sanitários",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-005",
   "categoria_config_id": "CAT-05",
   "categoria_config_nome": "Materiais elétricos",
   "categoria_canonica_id": "CAT02",
   "categoria_canonica_nome": "Materiais elétricos",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-006",
   "categoria_config_id": "CAT-06",
   "categoria_config_nome": "Ferragens e fixadores",
   "categoria_canonica_id": "CAT05",
   "categoria_canonica_nome": "Ferragens e fixadores",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-007",
   "categoria_config_id": "CAT-07",
   "categoria_config_nome": "Ferramentas",
   "categoria_canonica_id": "CAT04",
   "categoria_canonica_nome": "Ferramentas",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  },
  {
   "correspondencia_id": "CORR-008",
   "categoria_config_id": "CAT-08",
   "categoria_config_nome": "Acessórios e instalação",
   "categoria_canonica_id": "CAT06",
   "categoria_canonica_nome": "Acessórios e instalação",
   "regra": "Correspondência por nome exato (TAR-08); IDs do catálogo CAT01..CAT08 são canônicos.",
   "observacoes": null
  }
 ],
 "Formas_Pagamento_Sinonimos": [
  {
   "sinonimo_id": "SIN-001",
   "texto_original": "Boleto",
   "forma_pagamento_id": "FPAG-04",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-002",
   "texto_original": "Boleto / Faturado",
   "forma_pagamento_id": "FPAG-04",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-003",
   "texto_original": "Boleto bancário",
   "forma_pagamento_id": "FPAG-04",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-004",
   "texto_original": "Cartão",
   "forma_pagamento_id": "FPAG-03",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-005",
   "texto_original": "Cartão de crédito empresarial",
   "forma_pagamento_id": "FPAG-03",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-006",
   "texto_original": "Dinheiro",
   "forma_pagamento_id": "FPAG-02",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-007",
   "texto_original": "Débito em conta",
   "forma_pagamento_id": null,
   "regra": "Sem correspondência determinística; requer decisão (pendência).",
   "status_mapeamento": "NAO_MAPEADO"
  },
  {
   "sinonimo_id": "SIN-008",
   "texto_original": "PIX",
   "forma_pagamento_id": "FPAG-01",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-009",
   "texto_original": "Transferência",
   "forma_pagamento_id": "FPAG-05",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-010",
   "texto_original": "Transferência / Prazo",
   "forma_pagamento_id": "FPAG-05",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-011",
   "texto_original": "Transferência TED/DOC",
   "forma_pagamento_id": "FPAG-05",
   "regra": "Normalização de texto (caixa/acentos) + mapa de sinônimos F02",
   "status_mapeamento": "MAPEADO"
  },
  {
   "sinonimo_id": "SIN-012",
   "texto_original": "À vista",
   "forma_pagamento_id": null,
   "regra": "Sem correspondência determinística; requer decisão (pendência).",
   "status_mapeamento": "NAO_MAPEADO"
  }
 ],
 "Condicoes_Pagamento": [
  {
   "condicao_pagamento_id": "COND-001",
   "descricao": "14 dias",
   "texto_original": "14 dias",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-002",
   "descricao": "21 dias",
   "texto_original": "21 dias",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-003",
   "descricao": "28 dias",
   "texto_original": "28 dias",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-004",
   "descricao": "30/60 dias",
   "texto_original": "30/60 dias",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-005",
   "descricao": "30/60/90 dias",
   "texto_original": "30/60/90 dias",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-006",
   "descricao": "7 dias",
   "texto_original": "7 dias",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-007",
   "descricao": "Cartão 2x",
   "texto_original": "Cartão 2x",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-008",
   "descricao": "Cartão 3x",
   "texto_original": "Cartão 3x",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-009",
   "descricao": "Cartão 6x",
   "texto_original": "Cartão 6x",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-010",
   "descricao": "PIX à vista",
   "texto_original": "PIX à vista",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-011",
   "descricao": "Parcelado 2x (14/28 dias)",
   "texto_original": "Parcelado 2x (14/28 dias)",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-012",
   "descricao": "Parcelado 3x (30/60/90 dias)",
   "texto_original": "Parcelado 3x (30/60/90 dias)",
   "status_condicao": "Ativa"
  },
  {
   "condicao_pagamento_id": "COND-013",
   "descricao": "À vista",
   "texto_original": "À vista",
   "status_condicao": "Ativa"
  }
 ],
 "Unidades": [
  {
   "unidade_id": "UN-01",
   "codigo": "barra",
   "nome": "barra",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-02",
   "codigo": "cj",
   "nome": "cj",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-03",
   "codigo": "kg",
   "nome": "kg",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-04",
   "codigo": "kit",
   "nome": "kit",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-05",
   "codigo": "m",
   "nome": "m",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-06",
   "codigo": "milheiro",
   "nome": "milheiro",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-07",
   "codigo": "m²",
   "nome": "m²",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-08",
   "codigo": "m³",
   "nome": "m³",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-09",
   "codigo": "par",
   "nome": "par",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-10",
   "codigo": "pct",
   "nome": "pct",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-11",
   "codigo": "saco",
   "nome": "saco",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  },
  {
   "unidade_id": "UN-12",
   "codigo": "un",
   "nome": "un",
   "tipo_unidade": "unidade de medida (catálogo TAR-01)",
   "status_unidade": "Ativa"
  }
 ]
};

  var MAPA_SUBCATEGORIA = {
 "CAT01|Acessórios de pintura": "SUBCAT-001",
 "CAT01|Corantes": "SUBCAT-002",
 "CAT01|Esmaltes": "SUBCAT-003",
 "CAT01|Massas e texturas": "SUBCAT-004",
 "CAT01|Preparação de superfície": "SUBCAT-005",
 "CAT01|Solventes": "SUBCAT-006",
 "CAT01|Tintas acrílicas": "SUBCAT-007",
 "CAT01|Tintas em spray": "SUBCAT-008",
 "CAT01|Tintas especiais": "SUBCAT-009",
 "CAT02|Cabos e fios": "SUBCAT-010",
 "CAT02|Iluminação": "SUBCAT-011",
 "CAT02|Instalação elétrica": "SUBCAT-012",
 "CAT02|Interruptores": "SUBCAT-013",
 "CAT02|Proteção elétrica": "SUBCAT-014",
 "CAT02|Tomadas e plugues": "SUBCAT-015",
 "CAT03|Acessórios hidráulicos": "SUBCAT-016",
 "CAT03|Caixas e reservatórios": "SUBCAT-017",
 "CAT03|Chuveiros e acessórios": "SUBCAT-018",
 "CAT03|Louças sanitárias": "SUBCAT-019",
 "CAT03|Registros": "SUBCAT-020",
 "CAT03|Torneiras": "SUBCAT-021",
 "CAT03|Tubos e conexões": "SUBCAT-022",
 "CAT04|Alicates": "SUBCAT-023",
 "CAT04|Brocas e acessórios": "SUBCAT-024",
 "CAT04|Chaves": "SUBCAT-025",
 "CAT04|Corte e acabamento": "SUBCAT-026",
 "CAT04|Ferramentas de impacto": "SUBCAT-027",
 "CAT04|Ferramentas de obra": "SUBCAT-028",
 "CAT04|Furadeiras e parafusadeiras": "SUBCAT-029",
 "CAT04|Medição": "SUBCAT-030",
 "CAT05|Arames e telas": "SUBCAT-031",
 "CAT05|Buchas e fixação": "SUBCAT-032",
 "CAT05|Ferragens diversas": "SUBCAT-033",
 "CAT05|Parafusos": "SUBCAT-034",
 "CAT05|Porcas e arruelas": "SUBCAT-035",
 "CAT05|Pregos": "SUBCAT-036",
 "CAT06|Organização e instalação": "SUBCAT-037",
 "CAT06|Vedação e adesivos": "SUBCAT-038",
 "CAT07|Agregados": "SUBCAT-039",
 "CAT07|Aço": "SUBCAT-040",
 "CAT07|Cerâmicos": "SUBCAT-041",
 "CAT07|Cimento e argamassa": "SUBCAT-042",
 "CAT07|Cobertura": "SUBCAT-043",
 "CAT08|Acessórios de acabamento": "SUBCAT-044",
 "CAT08|Louças sanitárias": "SUBCAT-045",
 "CAT08|Metais sanitários": "SUBCAT-046",
 "CAT08|Pisos e revestimentos": "SUBCAT-047"
};

  var MAPA_FORMA_PAGAMENTO = {
 "Boleto": "FPAG-04",
 "Boleto / Faturado": "FPAG-04",
 "Boleto bancário": "FPAG-04",
 "Cartão": "FPAG-03",
 "Cartão de crédito empresarial": "FPAG-03",
 "Dinheiro": "FPAG-02",
 "PIX": "FPAG-01",
 "Transferência": "FPAG-05",
 "Transferência / Prazo": "FPAG-05",
 "Transferência TED/DOC": "FPAG-05"
};

  var MAPA_CONDICAO_PAGAMENTO = {
 "14 dias": "COND-001",
 "21 dias": "COND-002",
 "28 dias": "COND-003",
 "30/60 dias": "COND-004",
 "30/60/90 dias": "COND-005",
 "7 dias": "COND-006",
 "Cartão 2x": "COND-007",
 "Cartão 3x": "COND-008",
 "Cartão 6x": "COND-009",
 "PIX à vista": "COND-010",
 "Parcelado 2x (14/28 dias)": "COND-011",
 "Parcelado 3x (30/60/90 dias)": "COND-012",
 "À vista": "COND-013"
};

  var ESPERADO_RECONCILIACAO = {
 "contagens": {
  "Categorias": 8,
  "Produtos": 200,
  "Fornecedores": 15,
  "Produto_Fornecedor": 200,
  "Clientes": 180,
  "Compras": 150,
  "Itens_Compra": 625,
  "Contas_a_Pagar": 162,
  "Pagamentos": 162,
  "Movimentacoes_Estoque": 3491,
  "Vendas": 1200,
  "Itens_Venda": 2826,
  "Contas_a_Receber": 1101,
  "Recebimentos": 1067,
  "Pedidos": 180,
  "Entregas": 515,
  "Despesas": 195,
  "Movimentacoes_Caixa": 1934,
  "Permissoes": 39,
  "Usuarios": 8,
  "Documentos": 31,
  "Categorias_Produtos": 24,
  "Configuracoes_Gerais": 19,
  "Formas_Pagamento": 5,
  "Status_Sistema": 51,
  "Eventos_Modelo": 10,
  "Perfis": 3,
  "Modulos": 13,
  "Subcategorias": 47,
  "Correspondencia_Categorias": 8,
  "Formas_Pagamento_Sinonimos": 12,
  "Condicoes_Pagamento": 13,
  "Unidades": 12,
  "Fornecedor_Categorias": 0,
  "Pedido_Itens": 0,
  "Entrega_Itens": 0,
  "Creditos_Cliente": 0,
  "Creditos_Fornecedor": 0
 },
 "documentos_fisicos": 32,
 "auditoria_composicao": {
  "originais": 12,
  "historicos": 1799,
  "historicos_por_origem": {
   "HIST-06": 5,
   "HIST-09": 1563,
   "HIST-11": 228,
   "HIST-19": 3
  },
  "eventos_modelo": 10,
  "total_importado": 1811
 },
 "vendas_ativas_total": 1184933.02,
 "vendas_ativas_recebido": 1067917.48,
 "vendas_ativas_saldo": 117015.54,
 "contas_receber_original": 462819.03,
 "recebimentos_confirmados": 345803.49,
 "contas_pagar_original": 2644653.85,
 "pagamentos_total": 2197194.83,
 "caixa_entradas": 913150.4,
 "caixa_saidas": 2338108.23,
 "estoque_movimentos": 3491,
 "estoque_saldo_final_total": 63448.0,
 "produtos_saldo_negativo": 79,
 "pedidos_convertidos": {
  "ok": 55,
  "total": 55
 },
 "saidas_x_itens": {
  "vendas_iguais": 1136,
  "vendas_ativas": 1136
 },
 "quarentena_esperada": [
  {
   "tabela_destino": "Documentos",
   "registro_id": "DOC-000029",
   "relacao": "R060",
   "campo": "registro_relacionado_id",
   "valor": "USR-0002",
   "motivo_codigo": "FK_OBRIGATORIA_NAO_RESOLVIDA",
   "motivo_detalhe": "Referência obrigatória sem destino e sem alias determinístico (R060)."
  }
 ],
 "aliases_esperados": [
  {
   "alias_id": "ALIAS-001",
   "entidade_destino": "Auditoria",
   "campo_destino": "registro_id",
   "valor_original": "CLI-0001",
   "valor_canonico": "CLI-000001",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-002",
   "entidade_destino": "Auditoria",
   "campo_destino": "registro_id",
   "valor_original": "MOV-000048",
   "valor_canonico": "MOV-0000048",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-003",
   "entidade_destino": "Documentos",
   "campo_destino": "registro_relacionado_id",
   "valor_original": "CLI-0001",
   "valor_canonico": "CLI-000001",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-004",
   "entidade_destino": "Documentos",
   "campo_destino": "registro_relacionado_id",
   "valor_original": "CLI-0012",
   "valor_canonico": "CLI-000012",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-005",
   "entidade_destino": "Documentos",
   "campo_destino": "registro_relacionado_id",
   "valor_original": "CLI-0045",
   "valor_canonico": "CLI-000045",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-006",
   "entidade_destino": "Documentos",
   "campo_destino": "registro_relacionado_id",
   "valor_original": "MOV-000001",
   "valor_canonico": "MOV-0000001",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-007",
   "entidade_destino": "Documentos",
   "campo_destino": "registro_relacionado_id",
   "valor_original": "MOV-000010",
   "valor_canonico": "MOV-0000010",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-008",
   "entidade_destino": "Documentos",
   "campo_destino": "registro_relacionado_id",
   "valor_original": "MOV-000048",
   "valor_canonico": "MOV-0000048",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 1
  },
  {
   "alias_id": "ALIAS-009",
   "entidade_destino": "Usuarios",
   "campo_destino": "usuario_id",
   "valor_original": "USR-000001",
   "valor_canonico": "USR-0001",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 47
  },
  {
   "alias_id": "ALIAS-010",
   "entidade_destino": "Usuarios",
   "campo_destino": "usuario_id",
   "valor_original": "USR-000002",
   "valor_canonico": "USR-0002",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 45
  },
  {
   "alias_id": "ALIAS-011",
   "entidade_destino": "Usuarios",
   "campo_destino": "usuario_id",
   "valor_original": "USR-000003",
   "valor_canonico": "USR-0003",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 50
  },
  {
   "alias_id": "ALIAS-012",
   "entidade_destino": "Usuarios",
   "campo_destino": "usuario_id",
   "valor_original": "USR-000004",
   "valor_canonico": "USR-0004",
   "regra": "R-ALIAS-01 largura numérica",
   "ocorrencias": 38
  }
 ]
};

  var _registrado = false;

  function registrar() {
    if (_registrado) return { registradas: [], total_tabelas: OBRAFLOW.Schema.listarTabelas().length, ja_registrado: true };
    var resultado = OBRAFLOW.Schema.registrarTabelas(TABELAS_DOMINIO);
    _registrado = true;
    return resultado;
  }

  function tabelasDominio() {
    return OBRAFLOW.Util.clonarProfundo(TABELAS_DOMINIO);
  }

  function ordemImportacao() {
    return ORDEM_IMPORTACAO.slice();
  }

  function relacoesFk() {
    return OBRAFLOW.Util.clonarProfundo(RELACOES_FK);
  }

  function mapaModuloDocumento() {
    return OBRAFLOW.Util.clonarProfundo(MAPA_MODULO_DOCUMENTO);
  }

  function referencias() {
    return OBRAFLOW.Util.clonarProfundo(REFERENCIAS);
  }

  function mapaSubcategoria() {
    return OBRAFLOW.Util.clonarProfundo(MAPA_SUBCATEGORIA);
  }

  function mapaFormaPagamento() {
    return OBRAFLOW.Util.clonarProfundo(MAPA_FORMA_PAGAMENTO);
  }

  function mapaCondicaoPagamento() {
    return OBRAFLOW.Util.clonarProfundo(MAPA_CONDICAO_PAGAMENTO);
  }

  function esperadoReconciliacao() {
    var esperado = OBRAFLOW.Util.clonarProfundo(ESPERADO_RECONCILIACAO);
    // Linha de base vigente: geracao TAR-04B (Modelo A), aplicada e
    // reconciliada ao centavo; os valores abaixo sao os definitivos.
    esperado.contas_pagar_original = 1934734.25;
    esperado.pagamentos_total = 1576352.38;
    esperado.caixa_saidas = 1717265.78;
    esperado.auditoria_composicao.historicos = 6506;
    esperado.auditoria_composicao.historicos_por_origem = {
      'HIST-04': 195, 'HIST-05': 198, 'HIST-06': 194, 'HIST-07': 141,
      'HIST-09': 1563, 'HIST-11': 228, 'HIST-16': 3984, 'HIST-19': 3
    };
    esperado.auditoria_composicao.total_importado = 6518;
    esperado.geracao = 'TAR04B';
    // Linha de base por fases instaladas: F03 expande Permissoes (39→51)
    // e Modulos (13→17); F07 semeia Fornecedor_Categorias (0→pares
    // derivados de Produto_Fornecedor×Produtos). Sem a fase instalada,
    // vale a linha de base F02 — a reconciliação compara a carga com a
    // geração vigente, não com uma foto antiga.
    try {
      if (OBRAFLOW.Db && OBRAFLOW.Db.existeTabela && OBRAFLOW.Db.existeTabela('Modulos')) {
        if (OBRAFLOW.Db.contar('Modulos') > 13) {
          esperado.contagens.Modulos = 17;
          esperado.contagens.Permissoes = 51;
        }
        if (OBRAFLOW.Db.existeTabela('Fornecedor_Categorias') && OBRAFLOW.Db.contar('Fornecedor_Categorias') > 0) {
          // Junção semeada na F07 a partir do texto categorias_atendidas
          // dos fornecedores (ids CAT válidos, sem duplicar por fornecedor).
          var categoriasValidas = {};
          OBRAFLOW.Db.lerTabela('Categorias').forEach(function (c) { categoriasValidas[String(c.categoria_id)] = true; });
          var pares = {};
          OBRAFLOW.Db.lerTabela('Fornecedores').forEach(function (f) {
            String(f.categorias_atendidas || '').split(',').forEach(function (parte) {
              var id = parte.trim();
              if (id && categoriasValidas[id]) pares[String(f.fornecedor_id) + '|' + id] = true;
            });
          });
          esperado.contagens.Fornecedor_Categorias = Object.keys(pares).length;
        }
      }
    } catch (eFases) { /* ambiente parcial: mantém linha de base F02 */ }
    return esperado;
  }

  /**
   * Cria o esquema completo de forma idempotente: cria as abas que faltam,
   * valida os cabeçalhos das existentes e nunca apaga dados.
   */
  function criarEsquemaCompleto() {
    registrar();
    OBRAFLOW.Schema.criarEstruturaInicial({});
    var criadas = [];
    var existentes = [];
    TABELAS_DOMINIO.forEach(function (tabela) {
      var resultado = OBRAFLOW.Db.criarTabelaSeAusente(tabela.nome);
      if (resultado.criada) criadas.push(tabela.nome); else existentes.push(tabela.nome);
    });
    var validacao = validarEsquema();
    if (!validacao.valido) {
      throw OBRAFLOW.Util.criarErro('CABECALHO_INVALIDO', 'O esquema completo foi criado, mas a validação de cabeçalhos falhou.', { validacao: validacao });
    }
    return {
      tabelas_criadas: criadas,
      tabelas_existentes: existentes,
      total_tabelas_dominio: TABELAS_DOMINIO.length,
      total_campos_dominio: TABELAS_DOMINIO.reduce(function (soma, t) { return soma + t.campos.length; }, 0),
      estrutura_valida: true
    };
  }

  function validarEsquema() {
    registrar();
    var resultado = { valido: true, tabelas: [], erros: [] };
    var todas = OBRAFLOW.Schema.listarTabelas().map(function (t) { return t.nome; });
    todas.forEach(function (nome) {
      var item = { nome: nome, existe: false, cabecalhos_validos: false };
      try {
        item.existe = OBRAFLOW.Db.existeTabela(nome);
        if (!item.existe) {
          resultado.valido = false;
          resultado.erros.push({ codigo: 'TABELA_AUSENTE', mensagem: 'Tabela ausente: ' + nome, detalhes: { tabela: nome } });
        } else {
          OBRAFLOW.Db.validarCabecalhos(nome);
          item.cabecalhos_validos = true;
        }
      } catch (e) {
        resultado.valido = false;
        item.erro = { codigo: e.codigo || 'ERRO_INTERNO', mensagem: e.message, detalhes: e.detalhes || {} };
        resultado.erros.push(item.erro);
      }
      resultado.tabelas.push(item);
    });
    return resultado;
  }

  /**
   * Semeia as tabelas de referência derivadas deterministicamente das fontes
   * (Perfis, Modulos, Subcategorias, Correspondencia_Categorias,
   * Formas_Pagamento_Sinonimos, Condicoes_Pagamento, Unidades).
   * Idempotente: upsert por PK, sem duplicar.
   */
  function semearReferencias() {
    registrar();
    var resumo = {};
    Object.keys(REFERENCIAS).forEach(function (tabela) {
      var registros = REFERENCIAS[tabela];
      if (!registros.length) { resumo[tabela] = { inseridos: 0, atualizados: 0 }; return; }
      var existentes = {};
      OBRAFLOW.Db.lerTabela(tabela).forEach(function (r) {
        existentes[String(r[OBRAFLOW.Schema.obterTabela(tabela).pk])] = r;
      });
      var pk = OBRAFLOW.Schema.obterTabela(tabela).pk;
      var novos = [];
      var alterados = 0;
      registros.forEach(function (registro) {
        var atual = existentes[String(registro[pk])];
        if (!atual) { novos.push(registro); return; }
        if (!OBRAFLOW.Util.igualProfundo(atual, registro)) {
          OBRAFLOW.Db.atualizar(tabela, registro[pk], registro);
          alterados++;
        }
      });
      if (novos.length) OBRAFLOW.Db.inserirLote(tabela, novos);
      resumo[tabela] = { inseridos: novos.length, atualizados: alterados };
    });
    return resumo;
  }

  return {
    registrar: registrar,
    tabelasDominio: tabelasDominio,
    ordemImportacao: ordemImportacao,
    relacoesFk: relacoesFk,
    mapaModuloDocumento: mapaModuloDocumento,
    referencias: referencias,
    mapaSubcategoria: mapaSubcategoria,
    mapaFormaPagamento: mapaFormaPagamento,
    mapaCondicaoPagamento: mapaCondicaoPagamento,
    esperadoReconciliacao: esperadoReconciliacao,
    criarEsquemaCompleto: criarEsquemaCompleto,
    validarEsquema: validarEsquema,
    semearReferencias: semearReferencias
  };
})();
