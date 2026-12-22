# OCS Registry Login

Runs `docker login` on Optidata Cloud registries using the GitHub Actions OIDC token. No secret is stored in the repository: the action exchanges the job token for short-lived credentials, according to a **workload identity rule** created in the portal or through the API.

## Prerequisites

1. A workload identity rule in the project, pointing to this repository, with the condition (branch or environment) and the access (`pull` or `push`) to each registry. A rule holds at most one registry per location.
2. `permissions: id-token: write` on the job (or the workflow). Without it GitHub does not issue the OIDC token. Pull requests from forks do not receive the token.

## Example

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

      - name: Build and push
        run: |
          image="${{ steps.ocs.outputs.registry }}/app:${{ github.sha }}"
          docker build -t "$image" .
          docker push "$image"
```

## Inputs

| Name | Required | Default | Description |
|---|---|---|---|
| `rule` | yes | | Rule id or name. |
| `project` | when `rule` is a name | | Id of the rule's project. |
| `registry` | no | all | Filter the rule registries by id, address (`host/namespace`) or host. |
| `api-url` | no | `https://cloud.optidata.com` | API URL. |
| `audience` | no | `https://cloud.optidata.com` | OIDC token audience. The API only accepts the default. |

## Outputs

| Name | Description |
|---|---|
| `registry` | Address (`host/namespace`) of the first registry logged in to. |
| `registries` | JSON with the registries logged in to: `registry_id`, `registry`, `host`, `username`, `access`, `expires_at`. No passwords. |
| `expires-at` | Credential expiration (ISO 8601). Longer jobs must run the action again. |

The OIDC token and the passwords are masked in the log; the password reaches `docker login` only through stdin.

## Errors

| Code | Common cause |
|---|---|
| no OIDC token | `permissions: id-token: write` is missing, or the event is a pull request from a fork. |
| `WI_INVALID_REQUEST` | `rule` is a name and `project` is missing, or the input is malformed. |
| `WI_INVALID_TOKEN` | Audience other than `https://cloud.optidata.com`, expired token or wrong runner clock. |
| `WI_TOKEN_REPLAYED` | The same OIDC token was used twice. |
| `WI_RULE_MISMATCH` | Repository, owner, branch/environment or `pull_request_target` event outside the rule condition. |
| `WI_RULE_NOT_FOUND` | The rule does not exist in the project. |
| `WI_REGISTRY_UNAVAILABLE` | Registry removed or suspended. |
| HTTP 429 | Exchange rate limit reached for the rule. |
| more than one registry on a host | Server inconsistency: docker keeps one credential per host. Contact support. |

## Version

Use `@v1`: the tag points to the latest stable 1.x release.
