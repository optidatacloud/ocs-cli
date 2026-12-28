import * as core from "@actions/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Dependencies, run } from "../src/run.js";

vi.mock("@actions/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@actions/core")>();
  return {
    ...actual,
    setSecret: vi.fn(),
    setOutput: vi.fn(),
    info: vi.fn(),
  };
});

const RULE_ID = "0193f6a0-0000-7000-8000-000000000001";

const credential = (overrides: Record<string, string> = {}) => ({
  registry_id: "0193f6a0-0000-7000-8000-0000000000aa",
  registry: "registry-us-mia-1.opd.run/acme-prod",
  host: "registry-us-mia-1.opd.run",
  username: "robot$acme-prod+ocs.w.deploy.a",
  password: "s3cr3t",
  access: "push",
  expires_at: "2026-12-22T22:00:00.000Z",
  ...overrides,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function setInputs(inputs: Record<string, string>) {
  for (const [name, value] of Object.entries(inputs)) {
    process.env[`INPUT_${name.toUpperCase()}`] = value;
  }
}

function deps(response: Response): Dependencies & {
  fetch: ReturnType<typeof vi.fn>;
  dockerLogin: ReturnType<typeof vi.fn>;
  getIDToken: ReturnType<typeof vi.fn>;
} {
  return {
    fetch: vi.fn().mockResolvedValue(response),
    dockerLogin: vi.fn().mockResolvedValue(undefined),
    getIDToken: vi.fn().mockResolvedValue("oidc-token"),
  };
}

describe("login action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ACTIONS_ID_TOKEN_REQUEST_URL = "https://token.example";
    setInputs({
      rule: RULE_ID,
      project: "",
      registry: "",
      "api-url": "",
      audience: "",
    });
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith("INPUT_")) delete process.env[key];
    }
    delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  });

  it("exchanges the token, runs docker login and sets outputs without secrets", async () => {
    const d = deps(
      json(200, {
        success: true,
        data: {
          expires_at: "2026-12-22T21:00:00.000Z",
          registries: [credential()],
        },
      }),
    );
    await run(d);

    expect(d.getIDToken).toHaveBeenCalledWith("https://cloud.optidata.com");
    const [url, init] = d.fetch.mock.calls[0];
    expect(String(url)).toBe(
      "https://cloud.optidata.com/api/v1/workload-identity/exchange",
    );
    expect(JSON.parse(init.body)).toEqual({
      token: "oidc-token",
      rule: RULE_ID,
    });
    expect(init.headers).not.toHaveProperty("authorization");
    expect(d.dockerLogin).toHaveBeenCalledWith(
      "registry-us-mia-1.opd.run",
      "robot$acme-prod+ocs.w.deploy.a",
      "s3cr3t",
    );
    expect(core.setSecret).toHaveBeenCalledWith("oidc-token");
    expect(core.setSecret).toHaveBeenCalledWith("s3cr3t");
    expect(core.setOutput).toHaveBeenCalledWith(
      "registry",
      "registry-us-mia-1.opd.run/acme-prod",
    );
    expect(core.setOutput).toHaveBeenCalledWith(
      "expires-at",
      "2026-12-22T21:00:00.000Z",
    );
    const registries = vi
      .mocked(core.setOutput)
      .mock.calls.find(([n]) => n === "registries")?.[1];
    expect(registries).not.toContain("s3cr3t");
    expect(JSON.parse(registries as string)[0].access).toBe("push");
  });

  it("sends project when rule is a name and honors api-url/audience", async () => {
    setInputs({
      rule: "deploy",
      project: "proj-1",
      "api-url": "http://localhost:3000/",
      audience: "aud",
    });
    const d = deps(
      json(200, {
        success: true,
        data: { expires_at: "x", registries: [credential()] },
      }),
    );
    await run(d);
    expect(d.getIDToken).toHaveBeenCalledWith("aud");
    const [url, init] = d.fetch.mock.calls[0];
    expect(String(url)).toBe(
      "http://localhost:3000/api/v1/workload-identity/exchange",
    );
    expect(JSON.parse(init.body)).toEqual({
      token: "oidc-token",
      rule: "deploy",
      project: "proj-1",
    });
  });

  it("requires project when rule is a name", async () => {
    setInputs({ rule: "deploy" });
    const d = deps(json(200, {}));
    await expect(run(d)).rejects.toThrow(/project/);
    expect(d.getIDToken).not.toHaveBeenCalled();
  });

  it("explains a missing id-token: write permission", async () => {
    delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
    const d = deps(json(200, {}));
    await expect(run(d)).rejects.toThrow(/id-token: write/);
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it("filters by the registry input", async () => {
    setInputs({ registry: "registry-br-se-3.opd.run/acme" });
    const other = credential({
      registry_id: "0193f6a0-0000-7000-8000-0000000000bb",
      registry: "registry-br-se-3.opd.run/acme",
      host: "registry-br-se-3.opd.run",
      password: "other",
    });
    const d = deps(
      json(200, {
        success: true,
        data: { expires_at: "x", registries: [credential(), other] },
      }),
    );
    await run(d);
    expect(d.dockerLogin).toHaveBeenCalledTimes(1);
    expect(d.dockerLogin).toHaveBeenCalledWith(
      "registry-br-se-3.opd.run",
      other.username,
      "other",
    );
    expect(core.setSecret).toHaveBeenCalledWith("s3cr3t");
  });

  it("fails when the filter matches nothing", async () => {
    setInputs({ registry: "nothing" });
    const d = deps(
      json(200, {
        success: true,
        data: { expires_at: "x", registries: [credential()] },
      }),
    );
    await expect(run(d)).rejects.toThrow(
      /Available: registry-us-mia-1.opd.run\/acme-prod/,
    );
    expect(d.dockerLogin).not.toHaveBeenCalled();
  });

  it("fails when the exchange returns two registries on the same host", async () => {
    const sameHost = credential({
      registry_id: "0193f6a0-0000-7000-8000-0000000000bb",
      registry: "registry-us-mia-1.opd.run/acme-staging",
      password: "other",
    });
    const d = deps(
      json(200, {
        success: true,
        data: { expires_at: "x", registries: [credential(), sameHost] },
      }),
    );
    await expect(run(d)).rejects.toThrow(
      /more than one registry on host registry-us-mia-1\.opd\.run/,
    );
    expect(d.dockerLogin).not.toHaveBeenCalled();
    expect(core.setSecret).toHaveBeenCalledWith("other");
  });

  it.each([
    [401, "WI_INVALID_TOKEN", /audience/],
    [401, "WI_TOKEN_REPLAYED", /already used/],
    [403, "WI_RULE_MISMATCH", /branch\/environment/],
    [404, "WI_RULE_NOT_FOUND", /not found/],
    [409, "WI_REGISTRY_UNAVAILABLE", /unavailable/],
    [400, "WI_INVALID_REQUEST", /Invalid request/],
  ])("explains HTTP %i %s", async (status, code, pattern) => {
    const d = deps(json(status, { success: false, code, message: "detail" }));
    const failure = run(d);
    await expect(failure).rejects.toThrow(pattern);
    await expect(failure).rejects.toThrow(code);
    expect(d.dockerLogin).not.toHaveBeenCalled();
  });

  it("explains 429 without code", async () => {
    await expect(run(deps(json(429, { message: "too many" })))).rejects.toThrow(
      /rate limit/,
    );
  });

  it("propagates a docker login failure", async () => {
    const d = deps(
      json(200, {
        success: true,
        data: { expires_at: "x", registries: [credential()] },
      }),
    );
    d.dockerLogin.mockRejectedValue(new Error("docker login failed"));
    await expect(run(d)).rejects.toThrow("docker login failed");
    expect(core.setSecret).toHaveBeenCalledWith("s3cr3t");
  });
});
