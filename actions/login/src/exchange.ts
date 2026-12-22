export interface RegistryCredential {
  registry_id: string;
  registry: string;
  host: string;
  username: string;
  password: string;
  access: "pull" | "push";
  expires_at: string;
}

export interface ExchangeResult {
  expires_at: string;
  registries: RegistryCredential[];
}

export interface ExchangeRequest {
  apiUrl: string;
  token: string;
  rule: string;
  project?: string;
}

const ERROR_HINTS: Record<string, string> = {
  WI_INVALID_REQUEST:
    "Invalid request. Check `rule` and, when `rule` is the rule name, set `project`.",
  WI_INVALID_TOKEN:
    "OIDC token rejected (signature, issuer, audience or validity). The audience must be https://cloud.optidata.com and the runner clock must be correct.",
  WI_TOKEN_REPLAYED:
    "This OIDC token was already used. Each run of the action requests a new token; do not reuse tokens across steps.",
  WI_RULE_MISMATCH:
    "The rule does not authorize this workflow: the repository, owner, branch/environment or event (pull_request_target) does not match the rule condition.",
  WI_RULE_NOT_FOUND:
    "Rule not found. Check the id or name in `rule` and the `project`.",
  WI_REGISTRY_UNAVAILABLE:
    "A registry of the rule is unavailable (removed or suspended).",
};

export class ExchangeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ExchangeError";
  }
}

function extractError(body: unknown): { code?: string; message?: string } {
  if (!body || typeof body !== "object") return {};
  const record = body as Record<string, unknown>;
  const nested =
    record.error && typeof record.error === "object"
      ? (record.error as Record<string, unknown>)
      : {};
  const code = record.code ?? nested.code;
  const message = record.message ?? nested.message;
  return {
    code: typeof code === "string" ? code : undefined,
    message: typeof message === "string" ? message : undefined,
  };
}

export function describeError(
  status: number,
  code?: string,
  serverMessage?: string,
): string {
  const hint =
    (code && ERROR_HINTS[code]) ??
    (status === 429
      ? "Exchange rate limit reached for this rule. Try again shortly."
      : undefined);
  const parts = [
    `Identity exchange failed (HTTP ${status}${code ? `, ${code}` : ""}).`,
  ];
  if (hint) parts.push(hint);
  if (serverMessage) parts.push(`Server: ${serverMessage}`);
  return parts.join(" ");
}

export async function exchange(
  request: ExchangeRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<ExchangeResult> {
  const url = new URL(
    "/api/v1/workload-identity/exchange",
    request.apiUrl.endsWith("/") ? request.apiUrl : `${request.apiUrl}/`,
  );
  const payload: Record<string, string> = {
    token: request.token,
    rule: request.rule,
  };
  if (request.project) payload.project = request.project;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new ExchangeError(
      `Could not reach ${url.origin}: ${(error as Error).message}`,
      0,
    );
  }

  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }

  if (!response.ok) {
    const { code, message } = extractError(body);
    throw new ExchangeError(
      describeError(response.status, code, message),
      response.status,
      code,
    );
  }

  const data = (body as { data?: ExchangeResult } | undefined)?.data;
  if (!data || !Array.isArray(data.registries)) {
    throw new ExchangeError(
      "Unexpected identity exchange response.",
      response.status,
    );
  }
  return data;
}
