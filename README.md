# ocs-cli

Ferramentas públicas da Optidata Cloud: GitHub Actions (login e cache) e, depois, a CLI `ocs`.

## Actions

| Action | Uso | Descrição |
|---|---|---|
| [`login`](actions/login) | `optidatacloud/ocs-cli/actions/login@v1` | Login nos registries da Optidata Cloud com a identidade OIDC do GitHub Actions, sem segredos guardados no repositório. |

## Versionamento

As actions seguem versionamento semântico com tags `vX.Y.Z`. A tag `v1` é móvel e aponta sempre para a última versão estável da linha 1.x; use `@v1` nos workflows. Para fixar uma versão exata, use a tag completa (`@v1.2.3`) ou o SHA do commit.

## Desenvolvimento

Node 24.

```sh
npm ci
npm run lint
npm test
npm run build
```

O `dist/` de cada action é gerado por `npm run build` e versionado, porque o GitHub executa a action direto do repositório. O CI falha se o `dist/` não corresponder ao código.
