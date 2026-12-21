# Instalação e implantação — ObraFlow

Este guia descreve como o ObraFlow é montado e publicado. O sistema tem três peças: a **planilha mestra** (os dados), o **projeto Apps Script** (as regras) e a **implantação web** (a tela que o usuário abre).

## Pré-requisitos

- Uma conta Google (a mesma é dona da planilha, do projeto e da implantação).
- Node.js 20+ apenas para rodar os testes deste repositório (opcional).

## 1. A planilha mestra (ObraFlow_DB)

- Uma única planilha com **48 tabelas** (abas), modelo relacional com chaves próprias e contadores persistentes de IDs.
- O projeto **não** guarda o ID da planilha no código: ele é lido da propriedade de script `OBRAFLOW_DB_SPREADSHEET_ID` (passo 3).
- Para uma instalação nova a partir deste repositório, parte-se de uma cópia da planilha de demonstração (estrutura + dados sintéticos da loja fictícia Casa Forte). Veja `sample-data/` para uma amostra do modelo de dados.

## 2. O projeto Apps Script

1. Crie um projeto em [script.google.com](https://script.google.com) (ou com clasp, usando o `.clasp.json.example` da raiz como modelo).
2. Crie os 51 arquivos de `src/` no projeto, com os mesmos nomes e conteúdos (47 `.gs`, `Index.html`, `Scripts.html`, `Estilos.html` e o manifesto `appsscript.json`).
3. O manifesto fixa a política do projeto: `executeAs: USER_DEPLOYING` e `access: MYSELF` — não altere para acesso público.

## 3. Propriedades do script

Em **Configurações do projeto → Propriedades do script**:

| Propriedade | Valor | Para quê |
|---|---|---|
| `OBRAFLOW_AMBIENTE` | `dev` | Identifica o ambiente nas telas e relatórios |
| `OBRAFLOW_DB_SPREADSHEET_ID` | ID da planilha mestra | Onde estão os dados |
| `OBRAFLOW_MIGRACAO_PASTA_ID` | ID de uma pasta do Drive | Relatórios completos de migração |
| `OBRAFLOW_PERMITIR_DEMO` | `SIM` ou `NAO` | Libera a entrada rápida da demonstração |

Nenhuma senha fica guardada no código ou nas propriedades.

## 4. Pastas do Drive

- **Fotos de produtos** — criada pelo próprio sistema no primeiro envio de foto; cada produto guarda só o ID do seu arquivo.
- **Documentos** — idem, para os arquivos anexados aos documentos e os PDFs gerados dos modelos.

## 5. Implantação (publicar a tela)

1. No editor: **Implantar → Nova implantação → App da Web**.
2. Executar como: **eu** (dono). Acesso: **somente eu** (`MYSELF`).
3. A primeira execução pede autorizações do Google (planilhas, Drive e documentos, para os PDFs). Conceda na conta dona do projeto.
4. O endereço gerado é a porta de entrada do sistema.

## 6. Testes

```bash
npm test
```

A suíte roda em Node, sem conta Google: confere a sintaxe de todos os arquivos de `src/`, a política do manifesto e o comportamento das funções puras de cálculo e utilidades, carregadas num ambiente simulado do Apps Script (`test/mockRuntime.js`). O GitHub Actions roda a mesma suíte a cada push e pull request (`.github/workflows/ci.yml`).

## 7. Cópias de segurança

Antes de qualquer mudança grande, copie a planilha e o projeto no Drive ("Fazer uma cópia"). As cópias são o estepe do sistema: para restaurar, devolva os arquivos ao projeto original — ele mantém o mesmo endereço e a mesma implantação.
