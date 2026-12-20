# ObraFlow — Resumen completo del proyecto para rediseño de la interfaz

**Propósito de este documento.** Eres ChatGPT y estás recibiendo el código
completo y la descripción integral del sistema **ObraFlow v1.1.0**, un ERP web
funcionando en producción (ambiente de demostración). El dueño del proyecto,
José Hassán Herrera García, considera que la interfaz actual es **pobre, poco
visual y poco intuitiva para una persona que no sabe nada de tecnología**, y el
objetivo del sistema es exactamente el contrario. Tu tarea, al final de este
proceso, es devolver un **prompt definitivo, paso a paso y sin ambigüedades**,
que el agente Muse (que opera el proyecto) usará para reimplementar el
frontend completo. Este documento te da todo lo que necesitas para que ese
prompt sea implementable sin romper nada: arquitectura, backend, contratos,
cada pantalla, cada identificador y cada restricción real de la plataforma.

**Regla de oro del rediseño:** el backend NO se toca. Toda la lógica de
negocio, los datos y la API están terminados, auditados y reconciliados al
centavo. El rediseño es **exclusivamente visual y de experiencia de uso** sobre
tres archivos: `Index.html`, `Estilos.html` y `Scripts.html`.

---

## 1. Qué es ObraFlow

- ERP de gestión comercial e inteligencia empresarial para **pequeñas tiendas
  de materiales de construcción** (una loja de materiais de construção
  brasileña): catálogo, proveedores, clientes, compras, stock (Kardex),
  ventas, pedidos/presupuestos, entregas, cuentas a pagar y a recibir, caja,
  despesas, documentos, auditoría y reportes gerenciales.
- Empresa de demostración ficticia precargada: **Casa Forte Materiais de
  Construção**, con datos sintéticos completos y coherentes (200 productos,
  1.200 ventas, 3.491 movimientos de stock, 6.831 eventos de auditoría…).
- Usuarios objetivo: dueño y empleados de una tienda pequeña, **sin
  conocimientos técnicos**. La interfaz está en **portugués brasileño (PT-BR)**
  y debe seguir estándolo.
- Estado: v1.1.0, funcional, validado (validación integrada 14/14 módulos,
  0 problemas), con backup verificado. No es un prototipo: es el producto.

## 2. Plataforma y restricciones técnicas (crítico)

El sistema corre en **Google Apps Script + Google Sheets + Google Drive**:

- **Backend:** archivos `.gs` (JavaScript del servidor, runtime V8) en un
  proyecto de Apps Script. `Code.gs` expone `doGet()`, que sirve la web app.
- **Base de datos:** una única planilla de Google Sheets, `ObraFlow_DB`, con
  48 tablas (una pestaña por tabla). El backend es la única vía de acceso:
  el frontend jamás lee la planilla directamente.
- **Frontend:** exactamente **3 archivos** servidos por HtmlService:
  - `Index.html` — la página (estructura HTML de TODAS las pantallas).
  - `Estilos.html` — una única hoja `<style>` con todo el CSS.
  - `Scripts.html` — un único `<script>` con todo el JavaScript del cliente.
  - `Code.gs` los compone con plantillas: `<?!= include('Estilos') ?>` dentro
    de `<head>` y `<?!= include('Scripts') ?>` antes de `</body>`, e inyecta
    dos valores del servidor: `<?= nomeSistema ?>` ("ObraFlow") y
    `<?= versao ?>` (versión desde Config.gs).
- **Sin build, sin npm, sin frameworks instalados.** Todo es HTML/CSS/JS
  vanilla escrito a mano, en un estilo ES5 conservador (var, function,
  addEventListener). El navegador del usuario ejecuta el JS, así que sintaxis
  moderna funcionaría, pero el código existente es ES5 y la consistencia
  importa para el mantenimiento.
- **Instalación:** los archivos se instalan pegando su contenido en el editor
  web de Apps Script. Por tanto, el resultado del rediseño debe poder
  entregarse como **contenido completo de los 3 archivos** (o instrucciones
  de reemplazo exactas y verificables). Nada de "crea un componente en
  src/components/…": no hay sistema de archivos del lado del cliente.
- **Comunicación cliente→servidor:** exclusivamente
  `google.script.run` llamando a funciones globales `api_*` (ver §5). Cada
  llamada es asíncrona con `.withSuccessHandler/.withFailureHandler`. No hay
  fetch a APIs propias ni WebSockets.
- **Sobre (envelope) de respuesta, siempre:**
  éxito → `{ ok: true, dados: <payload>, meta: { operacao, fase } }`;
  error → `{ ok: false, erro: { codigo, mensagem, detalhes } }`.
  El frontend debe desenvolver `resposta.dados` y mostrar `erro.mensagem`.
- **Sesión:** login devuelve un `token` opaco; el cliente lo guarda en memoria
  (variable de estado, no localStorage) y lo envía como `parametros.token` en
  las llamadas autenticadas. Sin token válido el servidor responde error.
- **Despliegue actual:** web app con acceso MYSELF (solo el dueño) en URL
  `/dev` de Apps Script; dentro de un iframe de Google (HtmlService en modo
  IFRAME). La página muestra el aviso estándar de Google "Un usuario de
  Google Apps Script creó esta aplicación" — eso es de Google, no del diseño.
- **Fuentes/recursos externos:** hoy no se carga NADA externo (ni Google
  Fonts): la fuente es Arial/Helvetica del sistema. Si el rediseño propone
  recursos externos (fuentes, iconos SVG inline, etc.), deben ser **inline o
  SVG embebido** para no depender de red en la tienda; nada de librerías JS
  de terceros pesadas — el prompt debe justificar cualquier excepción.

## 3. Arquitectura de un extremo a otro

```
[Navegador del usuario]
  Index.html + Estilos.html + Scripts.html   (SPA de una sola página)
        │  google.script.run → api_*({..., token})
        ▼
[Apps Script — frontera API]  Api.gs + ApiF03.gs..ApiF16.gs (137 funciones api_*)
        │  validan sesión (Auth) y permisos (Permissoes) en CADA llamada
        ▼
[Servicios de dominio]  Produtos, Fornecedores, Clientes, Compras, Estoque,
  Vendas, Pedidos, Entregas, Contas, Caixa, Despesas, Documentos,
  ConsultaAuditoria, Relatorios, Dashboard, Navegacao
        │  reglas puras de cálculo en Calculos.gs (CB-01..CB-26)
        ▼
[Persistencia]  Db.gs (ÚNICO componente que escribe en Sheets) →
  ObraFlow_DB (48 tablas) + auditoría append-only + LockService en
  transacciones (Transacao.gs: validar → registrar operación → escribir
  en lote → auditar)
```

Principios que el rediseño debe respetar porque el backend los garantiza:
- **Venta ≠ recibo ≠ salida de stock**: son tres eventos separados; la UI de
  Ventas muestra los tres estados sin mezclarlos.
- **Nada se borra**: estornos compensan, la auditoría es append-only.
- **Los números sensibles dependen del perfil**: costo/CMP/margen solo los ve
  el Proprietário; el servidor ya filtra (la UI no debe "pedir y esconder",
  recibe directamente menos datos según el perfil).
- **Encargos dinámicos**: cuentas vencidas se recalculan a la fecha actual
  (multa 2% + 0,033%/día). Por eso Relatórios es la referencia consolidada.

## 4. Perfiles, usuarios y menú

Perfiles (matriz de 51 permisos, módulo × acción: visualizar/criar/editar/
excluir/aprobar…):
- **Proprietário** — todo, incluida Auditoria (solo lectura) y estornos.
- **Vendedor** — ventas, clientes, pedidos; sin costos ni margen ni auditoría.
- **Operacional** — stock, compras, entregas; sin finanzas sensibles.

Usuarios demo (el modo demo está ACTIVO; login sin contraseña eligiendo
usuario): USR-0001 Carlos Eduardo Andrade (Proprietário), USR-0002 Mariana
Siqueira Nunes (Proprietário), USR-0003 Rafael Teixeira Rocha (Vendedor),
USR-0004 Juliana Almeida Costa (Vendedor), USR-0006 Tiago Barbosa Lima
(Operacional), USR-0007 Lucas Vieira Monteiro (Operacional). También existe
login por identidad Google (`api_authEntrar`), sin usuario vinculado hoy.

**El menú lateral es dinámico**: al entrar, el cliente pide el bootstrap
(`api_status`/`api_menuDoUsuario`) y construye los botones de módulo SOLO con
los módulos que el perfil puede ver. Los 17 módulos (orden del menú):

| # | Módulo (nombre en pantalla) | ruta | tabla principal |
|---|---|---|---|
| MOD-01 | Produtos e Catálogo | produtos | Produtos |
| MOD-02 | Fornecedores | fornecedores | Fornecedores |
| MOD-03 | Clientes | clientes | Clientes |
| MOD-04 | Compras | compras | Compras |
| MOD-05 | Estoque | estoque | Movimentacoes_Estoque |
| MOD-06 | Vendas | vendas | Vendas |
| MOD-07 | Pedidos | pedidos | Pedidos |
| MOD-08 | Entregas | entregas | Entregas |
| MOD-09 | Contas a Pagar e Pagamentos | contas-pagar | Contas_a_Pagar |
| MOD-10 | Contas a Receber e Recebimentos | contas-receber | Contas_a_Receber |
| MOD-11 | Despesas Operacionais | despesas | Despesas |
| MOD-12 | Movimentações de Caixa | caixa | Movimentacoes_Caixa |
| MOD-13 | Usuários e Permissões | usuarios | Usuarios |
| MOD-14 | Configurações | configuracoes | Configuracoes_Gerais |
| MOD-15 | Documentos | documentos | Documentos |
| MOD-16 | Relatórios | relatorios | (pantalla propia, sin tabla) |
| MOD-17 | Auditoria | auditoria | Auditoria |

Además hay vistas fijas (no salen de la tabla de módulos): **Início**,
**Dashboard** (añadida en v1.0.1, ver §7). (La antigua vista "Técnico" de instalación/pruebas fue eliminada en la limpieza v1.1.0.)

Datos reales que la UI muestra (para diseñar con contenido realista):
productos 200 · categorías 8 · subcategorías 47 · proveedores 15 ·
clientes 180 (44 sobre el límite de crédito) · compras 150 (R$ 2.316.337,61)
· ventas 1.200 (activas R$ 1.184.933,02; recibido R$ 1.067.917,48; saldo
R$ 117.015,54) · ítems de venta 2.826 · pedidos 180 (55 convertidos) ·
entregas 515 (389 entregadas) · cuentas a pagar 162 · cuentas a recibir
1.101 · recibos 1.067 · despesas 195 (R$ 140.913,40 pagadas) · movimientos
de caja 1.934 (entradas R$ 913.150,40 / salidas R$ 1.717.265,78) · stock
3.491 movimientos, saldo 63.448 unidades, 79 productos con saldo negativo
histórico (se muestran, no se ocultan) · documentos 32 · auditoría 6.831
eventos · margen bruta 13,35% · stock valorizado R$ 2.273.169,55.

## 5. Catálogo completo de la API (frontera `api_*`)

137 funciones globales (tras la limpieza v1.1.0 no queda ningún endpoint de pruebas, migración ni instalación: la API es solo del producto). Patrón de nombres: `api_<dominio><Acción>`. Las de listado siguen el patrón `api_<dominio>Catalogo` (metadatos: columnas,
filtros, ordenaciones permitidas), `api_<dominio>Resumo` (totales de la
cabecera) y `api_<dominio>Listar` (paginado por el servidor: página, tamaño,
busca, orden). Las de detalle: `api_<dominio>Detalhe`. Escrituras:
`Criar/Editar/Status/Cancelar/...` — todas exigen token y permiso, y el
servidor revalida todo (el cliente nunca es autoridad). Lista completa por archivo:

### Api.gs
- api_status
- api_ping
### ApiF03.gs
- api_authEntrar
- api_authEntrarDemo
- api_authUsuariosDemo
- api_authSessaoAtual
- api_authSair
- api_permissoesMatriz
- api_permissoesAtualizar
- api_usuariosListar
- api_usuariosAlterarStatus
- api_alcadaConsultar
- api_alcadaDefinirDesconto
- api_menuDoUsuario
### ApiF04.gs
- api_layoutBootstrap
- api_navegacaoMenu
- api_listagem
- api_registroDetalhe
### ApiF05.gs
- api_dashboard
### ApiF06.gs
- api_produtosCatalogo
- api_produtosResumo
- api_produtosListar
- api_produtoDetalhe
- api_produtoConverter
- api_categoriaCriar
- api_categoriaEditar
- api_subcategoriaCriar
- api_unidadeCriar
- api_produtoCriar
- api_produtoEditar
- api_produtoStatus
### ApiF07.gs
- api_fornecedoresCatalogo
- api_fornecedoresResumo
- api_fornecedoresListar
- api_fornecedorDetalhe
- api_fornecedorCriar
- api_fornecedorEditar
- api_fornecedorStatus
- api_relacaoProdutoFornecedorDefinir
- api_clientesCatalogo
- api_clientesResumo
- api_clientesListar
- api_clienteDetalhe
- api_clienteAvaliarCredito
- api_clienteCriar
- api_clienteEditar
- api_clienteStatus
- api_clienteLimiteCredito
### ApiF08.gs
- api_estoqueCatalogo
- api_estoqueResumo
- api_estoqueSaldos
- api_estoqueKardex
- api_estoqueMovimentos
- api_estoqueAvaliarSaida
- api_estoqueAbertura
- api_estoqueAjusteInventario
- api_estoqueEntradaCompra
- api_estoqueSaidaVenda
### ApiF09.gs
- api_comprasCatalogo
- api_comprasResumo
- api_comprasListar
- api_compraDetalhe
- api_compraCriar
- api_compraEditar
- api_compraReceber
- api_compraCancelar
- api_contaPagarPagar
- api_comprasCmp
- api_comprasValorizacao
### ApiF10.gs
- api_vendasCatalogo
- api_vendasResumo
- api_vendasListar
- api_vendaDetalhe
- api_vendaCriar
- api_vendaExpedir
- api_vendaCancelar
- api_vendaAvaliarCredito
- api_contaReceberReceber
### ApiF11.gs
- api_pedidosCatalogo
- api_pedidosResumo
- api_pedidosListar
- api_pedidoDetalhe
- api_pedidoCriar
- api_pedidoEditar
- api_pedidoTransicionar
- api_pedidoConverter
- api_entregasCatalogo
- api_entregasResumo
- api_entregasListar
- api_entregaDetalhe
- api_entregaCriar
- api_entregaAgendar
- api_entregaSeparar
- api_entregaSair
- api_entregaConfirmar
- api_entregaNaoEntregue
- api_entregaCancelar
- api_entregaRetornar
### ApiF12.gs
- api_contasCatalogo
- api_contasResumo
- api_contasPagarListar
- api_contaPagarDetalhe
- api_contasReceberListar
- api_contaReceberDetalhe
- api_creditosListar
- api_baixasEstornadasListar
- api_pagamentoEstornar
- api_recebimentoEstornar
- api_formasGarantir
### ApiF13.gs
- api_caixaCatalogo
- api_caixaResumo
- api_caixaFluxo
- api_caixaListar
- api_caixaDetalhe
- api_despesasListar
- api_despesaDetalhe
- api_despesaCriar
- api_despesaEditar
- api_despesaCancelar
- api_despesaPagar
- api_despesaEstornarPagamento
### ApiF14.gs
- api_documentosCatalogo
- api_documentosResumo
- api_documentosListar
- api_documentoDetalhe
- api_documentoCriar
- api_documentoEditar
- api_documentoInativar
- api_documentoLiberarQuarentena
### ApiF15.gs
- api_auditoriaCatalogo
- api_auditoriaResumo
- api_auditoriaListar
- api_auditoriaDetalhe
### ApiF16.gs
- api_relatoriosCatalogo
- api_relatoriosResumo
- api_relatoriosVendasPeriodo
- api_relatoriosMargem
### Code.gs

## 6. El frontend actual, archivo por archivo

### 6.1 `Index.html` (1.207 líneas) — estructura DOM completa

Esqueleto (los `id` son contrato: Scripts.html los referencia todos):

```
<body>
  <div id="barra-carregamento">            ← barra de carga 0–100% (ver §6.3)
  <header class="topo">
    #botao-menu-mobile (☰) · título (nomeSistema + "Casa Forte…")
    #badge-conexao · #chip-usuario (oculto hasta login)
  <div class="layout">
    <aside id="menu-lateral">
      botón Início (data-vista="inicio")
      botón Dashboard (data-vista="dashboard")
      <p>Módulos</p> <div id="menu-modulos">  ← botones generados por JS
      pie: "Versão X · Ambiente dev — Desenvolvido por José Hassán Herrera García"
    <main class="conteudo">
      <section id="vista-inicio">     — estado + acceso + atalhos
      <section id="vista-dashboard">  — 10 bloques de indicadores (v1.0.1)
      <section id="vista-modulo">     — LA pantalla de módulo (compartida)
```

**vista-inicio**: `#titulo-inicio`; rejilla `.grade-status` con 4 tarjetas
(`#estado-backend`, `#estado-banco`, `#estado-sessao`, `#estado-perfil`);
tarjeta **Acesso** (`#select-demo`, `#botao-entrar-demo`, `#botao-entrar`
Google, `#botao-sair`, `#botao-matriz`, `#botao-usuarios` y dos paneles de
salida `#painel-matriz`, `#painel-usuarios` con sus `<dl>`); tarjeta
**Atalhos** (`#botao-status`, `#botao-ping`).

**vista-dashboard**: `#resumo-dashboard`, `#botao-atualizar-dashboard`,
`#dashboard-blocos` (JS crea un `<h3>` + `<dl class="detalhe-campos">` por
bloque). Nota fija que avisa que los valores consolidados están en
Relatórios.

**vista-modulo** (la pantalla que comparten los 17 módulos):
`#titulo-modulo`, `#resumo-listagem`; barra de listado compartida (busca,
filtros genéricos, ordenación, botón nuevo) y **la tabla compartida**
`#tabela-listagem` con `#tabela-cabecalho`/`#tabela-corpo`, paginación
`#botao-pagina-anterior`, `#indicador-pagina`, `#botao-pagina-proxima`;
**un panel específico por módulo** (todos en el HTML, ocultos salvo el
activo): `#painel-produtos` (catálogo + formularios de producto/categoría/
subcategoría/unidad), `#painel-cadastros` (fornecedores/clientes/usuarios),
`#painel-estoque` (saldos, kardex, ajustes), `#painel-compras`,
`#painel-vendas`, `#painel-pedidos`, `#painel-entregas`,
`#painel-contas-pagar` y `#painel-contas-receber` (consolidación F12:
listados de bajas, estornos, créditos), `#painel-despesas`, `#painel-caixa`,
`#painel-documentos`, `#painel-auditoria` (solo lectura),
`#painel-relatorios` (bloques F16 + tabla de margen por producto),
y `#painel-detalhe` — la ficha del registro
seleccionado con sus relaciones. Cada panel tiene sus propios formularios
con decenas de `id` (patrón: `campo-*`, `filtro-*`, `botao-*`, `form-*`,
`resumo-*`, `lista-*`). **El inventario exacto de ids está en el propio
Index.html adjunto: es la fuente de verdad.**

### 6.2 `Scripts.html` (4.474 líneas) — arquitectura del JS

Un único IIFE. Piezas que el rediseño debe preservar o reescribir con
equivalencia total:

- `el` — caché de elementos por id al cargar.
- `estado` — estado global: `token`, `sessao`, `menu`, `moduloAtual`,
  `listagem` (página/filtros/orden), datos de catálogos y de relatórios.
- `chamarApi(metodo, parametros, aoConcluir)` — ÚNICA vía de llamada:
  envuelve `google.script.run`, activa la barra de carga y, si otra llamada está
  en curso, **reintenta en 300 ms en vez de descartar** (las pantallas
  encadenan cargas como callbacks; descartar rompía la navegación).
- Barra de carga: `_iniciarCarregamento()` / `_concluirCarregamento()` —
  progreso simulado que avanza hasta ~90% mientras espera y salta a 100%
  con la respuesta (así fue pedido y declarado; mantener el comportamiento).
- `mostrarVista(nome)` — muestra una de `inicio|dashboard|modulo`,
  marca el ítem activo del menú y dispara `carregarDashboard()` si aplica.
- `montarMenu()` — construye los botones de `#menu-modulos` desde
  `estado.menu` (lo que el perfil puede ver); módulos sin listado propio
  (solo Relatórios, ruta `relatorios`) se habilitan por su pantalla dedicada.
- Flujo de módulo: `abrirModulo(modulo)` limpia la tabla compartida y pone
  "Carregando…" → `carregarCatalogo*` (metadatos del módulo) →
  `carregarListagem()` (página de datos) → `renderizarListagem()` pinta la
  tabla; cada módulo tiene además su cargador de panel (`carregarProdutos`,
  `carregarCadastros`, `carregarEstoque`, `carregarCompras`,
  `carregarVendas`, `carregarPedidos`, `carregarEntregas`,
  `carregarContasPagar/Receber`, `carregarDespesas`, `carregarCaixa`,
  `carregarDocumentos`, `carregarAuditoria`, `carregarRelatorios`)
  con sus renderizadores y formularios CRUD completos
  (crear/editar/inactivar, con confirmaciones y mensajes del servidor).
- Formato: `formatarValor(campo, valor)` (fechas ISO → PT-BR; campos con
  valor/preco/custo/saldo → moneda BRL; resto, texto), `dinheiro(v)`,
  `linhaBloco(rotulo, valor)` → par `<dt>/<dd>`, `rotuloCampo(chave)`.
- Login: `aposEntrar` guarda token/sesión, remonta el menú y actualiza las
  tarjetas de estado; `Sair` llama `api_authSair` y resetea la vista.
- Dashboard (v1.0.1): `carregarDashboard()` llama `api_dashboard` y pinta
  los 10 bloques genéricamente desde el payload (`linhasDoBloco` aplana
  escalares, objetos anidados y arrays; `valorCampoDashboard` evita formato
  moneda en cantidades/unidades).

### 6.3 `Estilos.html` (320 líneas) — el visual actual (línea de base)

CSS propio, sin framework. Variables `:root`: fondo `#f3f5f7`, tarjeta
`#ffffff`, texto `#1f2933`, texto suave `#5b6b7a`, borde `#d8e0e7`, primaria
verde oscuro `#14532d` (hover `#0f4023`, suave `#e7f2ea`), éxito
`#dcfce7/#166534`, error `#fee2e2/#991b1b`, neutro `#e5e7eb/#374151`, código
`#111827/#e5e7eb`. Fuente: **Arial/Helvetica**. Layout: header fijo superior,
sidebar a la izquierda (con modo móvil colapsable), contenido con tarjetas
blancas (`.cartao`), tablas `.tabela` con filas sobrias, botones primarios
verdes y secundarios grises, badges de estado, formularios en rejilla
(`.grade-formulario`), paginación simple. **No hay iconos, no hay gráficos,
no hay jerarquía visual fuerte ni colores por módulo**: todo se ve como un
panel administrativo clásico. Es exactamente lo que el dueño quiere
superar: correcto y funcional, pero pobre, plano y poco intuitivo para un
usuario no técnico.

## 7. Historial mínimo que afecta al diseño

- F01–F04 construyeron la cáscara (layout, menú, listado compartido) con
  criterio de herramienta interna de instalación; las fases F05–F17 fueron
  añadiendo paneles funcionales sin un rediseño visual global. La F18 añadió
  la barra de carga y el crédito del desarrollador. La v1.0.1 añadió la
  pantalla Dashboard (el motor F05 existía sin pantalla) y ocultó el panel
  de la API. **Nunca hubo una pasada de diseño**: el rediseño es la primera.
- La **v1.1.0 (limpieza, 2026-12-19)** eliminó del proyecto real todo lo que
  no es producto: las baterías de pruebas (`Testes*.gs`), el motor de
  migración y reconciliación de la instalación, los endpoints
  `api_executarTestes*`/`api_migracao*`/`api_integracao*`, la vista Técnico,
  el panel Integração y el panel "Resposta da API". El código que recibes
  es exactamente el que corre en producción: 46 archivos, 137 endpoints,
  sin duplicados ni residuos. Único detalle cosmético conocido, ajeno a la
  limpieza: en la lista de Auditoria el rótulo de ordenación puede mostrar
  "ordenado por Undefined" (el payload de esa lista no trae el campo de
  ordenación); es un buen candidato a corrección dentro del rediseño.
- El crédito "Desenvolvido por José Hassán Herrera García" y la versión en
  el pie del menú son requisitos del dueño: deben mantenerse visibles.

## 8. Lo que el prompt definitivo debe contener (tu entrega, ChatGPT)

1. **Dirección visual completa**: paleta (con códigos), tipografía y escala,
   iconografía (SVG inline), espaciados, radios, sombras, estilo de tablas,
   tarjetas, botones, formularios, estados vacíos/cargando/error, y cómo se
   ve cada perfil (Proprietário/Vendedor/Operacional) y el responsive móvil.
2. **Estructura pantalla por pantalla**: Início (acceso), Dashboard, la
   pantalla de módulo compartida, cada panel específico, el detalle de
   registro — indicando qué se mantiene, qué se mueve y qué se
   fusiona, sin perder ninguna función existente (cada botón y formulario
   actuales deben seguir existiendo y funcionando).
3. **Contratos intocables**: los 3 archivos y su composición por includes;
   los `id` del DOM que Scripts.html referencia (o la reescritura completa
   y coherente de Scripts.html si cambias ids); los nombres `api_*` y el
   sobre `{ok, dados, erro}`; el token de sesión; el menú dinámico por
   perfil; la barra de carga con su comportamiento; textos en PT-BR;
   crédito y versión en el pie.
4. **Formato de entrega implementable**: el contenido completo y final de
   `Estilos.html` y de las partes nuevas/modificadas de `Index.html` y
   `Scripts.html` (o los archivos completos), en bloques claramente
   delimitados, en orden de aplicación, con una lista de verificación final
   (qué debe verse al entrar como Proprietário, como Vendedor, en el móvil).
5. **Nada de backend**: si una idea visual exige un dato nuevo, debe
   obtenerse de las `api_*` existentes (§5); si no existe, márcala como
   "requiere backend nuevo — fuera de alcance" en vez de inventarla.

## 9. Inventario de archivos del ZIP adjunto

- `src/` — los 46 archivos del proyecto real v1.1.0, ya limpio (backend
  `.gs`, `Index.html`, `Estilos.html`, `Scripts.html`, `appsscript.json`
  con acceso MYSELF / ejecución USER_DEPLOYING). Las baterías de pruebas
  y la maquinaria de migración/instalación existieron durante el
  desarrollo y viven solo en el archivo de desarrollo del autor; NO
  forman parte del producto ni de este paquete.
- Este resumen (`RESUMEN_COMPLETO_PARA_CHATGPT.md`).

Fin del resumen. Con esto y el código adjunto tienes la visión global, de
punta a punta, del ObraFlow: qué es, cómo está construido, qué no puede
romperse y qué debe mejorar. Esperamos tu prompt definitivo de rediseño.
