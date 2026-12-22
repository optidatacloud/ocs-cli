import * as core from "@actions/core";
import { type DockerLogin, dockerLogin } from "./docker.js";
import { exchange } from "./exchange.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_URL = "https://cloud.optidata.com";

export interface Dependencies {
  fetch: typeof fetch;
  dockerLogin: DockerLogin;
  getIDToken: (audience: string) => Promise<string>;
}

const defaults: Dependencies = {
  fetch: (...args) => fetch(...args),
  dockerLogin,
  getIDToken: (audience) => core.getIDToken(audience),
};

async function requestToken(
  deps: Dependencies,
  audience: string,
): Promise<string> {
  if (!process.env.ACTIONS_ID_TOKEN_REQUEST_URL) {
    throw new Error(
      "Token OIDC indisponível. Adicione `permissions: id-token: write` ao job (ou ao workflow). Em pull requests de forks o GitHub não emite o token.",
    );
  }
  try {
    return await deps.getIDToken(audience);
  } catch (error) {
    throw new Error(
      `Falha ao obter o token OIDC do GitHub: ${(error as Error).message}`,
    );
  }
}

export async function run(deps: Dependencies = defaults): Promise<void> {
  const rule = core.getInput("rule", { required: true });
  const project = core.getInput("project");
  const filter = core.getInput("registry");
  const apiUrl = core.getInput("api-url") || DEFAULT_URL;
  const audience = core.getInput("audience") || DEFAULT_URL;

  if (!UUID.test(rule) && !project) {
    throw new Error(
      "`rule` é o nome da regra: informe também `project` (id do projeto).",
    );
  }

  const token = await requestToken(deps, audience);
  core.setSecret(token);

  const result = await exchange(
    { apiUrl, token, rule, project: project || undefined },
    deps.fetch,
  );
  for (const credential of result.registries)
    core.setSecret(credential.password);

  const selected = filter
    ? result.registries.filter(
        (r) =>
          r.registry_id === filter ||
          r.registry === filter ||
          r.host === filter,
      )
    : result.registries;
  if (selected.length === 0) {
    throw new Error(
      filter
        ? `Nenhum registry da regra corresponde a \`registry: ${filter}\`. Disponíveis: ${result.registries.map((r) => r.registry).join(", ") || "nenhum"}.`
        : "A regra não concede acesso a nenhum registry.",
    );
  }

  const logged = new Set<string>();
  for (const credential of selected) {
    if (logged.has(credential.host)) {
      core.warning(
        `Mais de um registry no host ${credential.host}: o docker guarda uma credencial por host, valendo a de ${credential.registry}. Use \`registry\` para escolher.`,
      );
    }
    await deps.dockerLogin(
      credential.host,
      credential.username,
      credential.password,
    );
    logged.add(credential.host);
    core.info(
      `Login em ${credential.registry} (${credential.access}) até ${credential.expires_at}.`,
    );
  }

  const summary = selected.map(
    ({ registry_id, registry, host, username, access, expires_at }) => ({
      registry_id,
      registry,
      host,
      username,
      access,
      expires_at,
    }),
  );
  core.setOutput("registry", summary[0].registry);
  core.setOutput("registries", JSON.stringify(summary));
  core.setOutput("expires-at", result.expires_at);
}
