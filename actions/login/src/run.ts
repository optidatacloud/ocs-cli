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
      "OIDC token unavailable. Add `permissions: id-token: write` to the job (or the workflow). GitHub does not issue the token to pull requests from forks.",
    );
  }
  try {
    return await deps.getIDToken(audience);
  } catch (error) {
    throw new Error(
      `Failed to get the GitHub OIDC token: ${(error as Error).message}`,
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
      "`rule` is a rule name: also set `project` (the project id).",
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

  const hosts = new Set<string>();
  for (const credential of result.registries) {
    if (hosts.has(credential.host)) {
      throw new Error(
        `The exchange returned more than one registry on host ${credential.host}; docker keeps one credential per host. A rule allows at most one registry per location: report this to Optidata Cloud support.`,
      );
    }
    hosts.add(credential.host);
  }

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
        ? `No registry of the rule matches \`registry: ${filter}\`. Available: ${result.registries.map((r) => r.registry).join(", ") || "none"}.`
        : "The rule does not grant access to any registry.",
    );
  }

  for (const credential of selected) {
    await deps.dockerLogin(
      credential.host,
      credential.username,
      credential.password,
    );
    core.info(
      `Logged in to ${credential.registry} (${credential.access}) until ${credential.expires_at}.`,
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
