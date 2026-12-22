# OCS Registry Login

Faz `docker login` nos registries da Optidata Cloud usando o token OIDC do GitHub Actions. Nenhum segredo fica guardado no repositório: a action troca o token do job por credenciais de curta duração, conforme uma **regra de identidade de workload** criada no portal ou pela API.

## Pré-requisitos

1. Uma regra de identidade de workload no projeto, apontando para este repositório, com a condição (branch ou ambiente) e o acesso (`pull` ou `push`) a cada registry.
2. `permissions: id-token: write` no job (ou no workflow). Sem isso o GitHub não emite o token OIDC. Pull requests de forks não recebem o token.

## Exemplo

```yaml
name: Build

on:
  push:
    branches: [main]

permissions:
  contents: read
  id-token: write

jobs:
  image:
    runs-on: ocs-2vcpu
    steps:
      - uses: actions/checkout@v4

      - id: ocs
        uses: optidatacloud/ocs-cli/actions/login@v1
        with:
          rule: deploy-main
          project: 0193f6a0-0000-7000-8000-000000000001

      - name: Build e push
        run: |
          image="${{ steps.ocs.outputs.registry }}/app:${{ github.sha }}"
          docker build -t "$image" .
          docker push "$image"
```

## Entradas

| Nome | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `rule` | sim | | Id ou nome da regra. |
| `project` | quando `rule` é nome | | Id do projeto da regra. |
| `registry` | não | todos | Filtra os registries da regra por id, endereço (`host/namespace`) ou host. |
| `api-url` | não | `https://cloud.optidata.com` | URL da API. |
| `audience` | não | `https://cloud.optidata.com` | Audience do token OIDC. A API só aceita a padrão. |

## Saídas

| Nome | Descrição |
|---|---|
| `registry` | Endereço (`host/namespace`) do primeiro registry com login feito. |
| `registries` | JSON com os registries com login feito: `registry_id`, `registry`, `host`, `username`, `access`, `expires_at`. Sem senhas. |
| `expires-at` | Validade das credenciais (ISO 8601). Jobs mais longos precisam rodar a action de novo. |

O token OIDC e as senhas são mascarados no log; a senha chega ao `docker login` só pelo stdin. O Docker guarda uma credencial por host: se a regra tiver dois registries no mesmo host, use `registry` para escolher.

## Erros

| Código | Causa comum |
|---|---|
| sem token OIDC | Falta `permissions: id-token: write`, ou o evento é um pull request de fork. |
| `WI_INVALID_REQUEST` | `rule` é nome e faltou `project`, ou entrada malformada. |
| `WI_INVALID_TOKEN` | Audience diferente de `https://cloud.optidata.com`, token expirado ou relógio do runner errado. |
| `WI_TOKEN_REPLAYED` | O mesmo token OIDC foi usado duas vezes. |
| `WI_RULE_MISMATCH` | Repositório, owner, branch/ambiente ou evento `pull_request_target` fora da condição da regra. |
| `WI_RULE_NOT_FOUND` | Regra inexistente no projeto. |
| `WI_REGISTRY_UNAVAILABLE` | Registry removido ou suspenso. |
| HTTP 429 | Limite de trocas da regra atingido. |

## Versão

Use `@v1`: a tag aponta para a última versão estável da linha 1.x.
