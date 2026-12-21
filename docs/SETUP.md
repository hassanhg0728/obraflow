# Instalação e implantação — ObraFlow

Este guia explica como instalar e implantar o ObraFlow, o sistema de gestão comercial para lojas de materiais de construção, construído com Google Apps Script e Google Sheets.

## Pré-requisitos

- Uma conta Google com acesso ao Google Drive, ao Google Sheets e ao Google Apps Script.
- Node.js 20 ou superior, instalado localmente, para rodar os testes (`npm test`).
- Acesso ao repositório do ObraFlow (este repositório) e, opcionalmente, ao `clasp` para sincronizar o código com o projeto Apps Script.
- Permissão para criar planilhas, pastas e projetos no Google Drive da conta que vai operar a loja.

## 1. A planilha mestra (ObraFlow_DB)

O ObraFlow roda sobre uma única planilha do Google Sheets, a planilha mestra, chamada **ObraFlow_DB**, com **48 tabelas** relacionadas (produtos, clientes, vendas, compras, estoque, contas, entregas, auditoria, entre outras).

1. Crie uma cópia da planilha mestra no Google Drive, ou crie uma planilha nova com esse nome e as 48 tabelas do modelo.
2. Anote o ID da planilha: ele aparece na URL da planilha, entre `/d/` e `/edit`.
3. O ID da planilha é lido da propriedade de script `OBRAFLOW_DB_SPREADSHEET_ID` (veja a seção 3). O código nunca deve fixar o ID da planilha dentro do código-fonte: troque apenas a propriedade do script para apontar para outra base.
4. Compartilhe a planilha somente com quem vai operar o sistema, e mantenha o acesso de edição restrito ao proprietário e aos usuários autorizados.

## 2. O projeto Apps Script

1. Em [script.google.com](https://script.google.com), crie um projeto Apps Script novo (ou abra o projeto existente da loja).
2. Crie os **51 arquivos de `src/`** no projeto: copie cada arquivo `.gs`, `.html` e o manifesto `appsscript.json` deste repositório para o projeto, mantendo os mesmos nomes.
3. Confira o manifesto (`appsscript.json`): a implantação do aplicativo web deve usar `executeAs` com o valor `USER_DEPLOYING` e `access` com o valor `MYSELF`, ou seja, o aplicativo é executado como o usuário que o implantou e o acesso é somente para ele.
4. Salve o projeto e confira se não há erros de sintaxe no editor do Apps Script.
5. Se usar o `clasp`, copie `.clasp.json.example` para `.clasp.json`, preencha o `scriptId` com o ID do projeto Apps Script e use `rootDir` igual a `src` para enviar o código local ao projeto.

## 3. Propriedades do script

No editor do Apps Script, abra **Configurações do projeto → Propriedades do script** e configure as seguintes propriedades:

| Propriedade | Valor | Observação |
| --- | --- | --- |
| `OBRAFLOW_AMBIENTE` | `dev` | Ambiente de execução. Use `dev` para desenvolvimento/testes e `prod` para a loja em operação. |
| `OBRAFLOW_DB_SPREADSHEET_ID` | _(ID da planilha mestra)_ | ID da planilha ObraFlow_DB, retirado da URL da planilha. |
| `OBRAFLOW_MIGRACAO_PASTA_ID` | _(ID da pasta no Drive)_ | Pasta usada na migração de fotos e documentos. |
| `OBRAFLOW_PERMITIR_DEMO` | `SIM` ou `NAO` | `SIM` permite carregar os dados de demonstração; `NAO` bloqueia a demonstração em produção. |

> Nunca versione valores reais dessas propriedades: elas ficam apenas nas propriedades do script, e não no repositório.

## 4. Pastas do Drive

O ObraFlow usa pastas no Google Drive para guardar arquivos enviados e anexados:

- **Fotos de produtos**: pasta onde ficam as fotos dos produtos cadastrados. O ID dessa pasta (ou da pasta de migração) é informado em `OBRAFLOW_MIGRACAO_PASTA_ID` quando aplicável.
- **Documentos**: pasta onde ficam os documentos anexados às operações (por exemplo, documentos de compras, vendas e entregas).

Crie essas pastas no Drive da conta da loja, organize-as com os nomes acima e confira se o projeto Apps Script tem permissão para acessá-las. Sem essas pastas, o envio de fotos e documentos falha.

## 5. Implantação

Para publicar o aplicativo web:

1. No editor do Apps Script, clique em **Implantar → Nova implantação**.
2. Escolha o tipo **App da Web**.
3. Em **Executar como**, escolha **eu** (o usuário que implanta o projeto).
4. Em **Quem tem acesso**, escolha **somente eu**.
5. Clique em **Implantar** e copie a URL do aplicativo web gerada.
6. Abra a URL em uma aba anônima para confirmar que o acesso está restrito como esperado.
7. A cada mudança relevante no código, crie uma **nova implantação** (Implantar → Gerenciar implantações → Nova versão) e atualize a URL usada pela loja, se ela mudar.

## 6. Testes

Os testes automatizados ficam em `test/` e usam o ambiente simulado de `test/mockRuntime.js`. Para rodá-los:

```bash
npm test
```

O comando executa `node --test test/*.test.js`, conforme o script `test` do `package.json`. Rode os testes antes de cada implantação e não implante com testes falhando.

## 7. Cópias de segurança

Antes de mudanças grandes, faça cópias de segurança:

1. No Google Drive, faça uma cópia da planilha mestra (ObraFlow_DB) e renomeie a cópia com a data, por exemplo, `ObraFlow_DB — cópia 2026-12-20`.
2. Faça também uma cópia do projeto Apps Script no Drive (ou exporte o código deste repositório) antes de alterar arquivos em `src/`.
3. Guarde as cópias em uma pasta de backup no Drive e anote a data e o motivo da cópia.
4. Só depois das cópias prontas, aplique a mudança, rode `npm test` e faça a nova implantação.

Com a planilha e o projeto copiados, qualquer mudança grande pode ser desfeita voltando à cópia de segurança.
