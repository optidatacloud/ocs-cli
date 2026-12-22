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
    "Requisição inválida. Confira `rule` e, quando `rule` for o nome da regra, informe `project`.",
  WI_INVALID_TOKEN:
    "Token OIDC recusado (assinatura, emissor, audience ou validade). A audience deve ser https://cloud.optidata.com e o relógio do runner precisa estar correto.",
  WI_TOKEN_REPLAYED:
    "Este token OIDC já foi usado. Cada execução da action pede um token novo; não reutilize tokens entre passos.",
  WI_RULE_MISMATCH:
    "A regra não autoriza este workflow: repositório, owner, branch/ambiente ou evento (pull_request_target) não correspondem à condição da regra.",
  WI_RULE_NOT_FOUND:
    "Regra não encontrada. Confira o id ou o nome em `rule` e o `project`.",
  WI_REGISTRY_UNAVAILABLE:
    "Um registry da regra está indisponível (removido ou suspenso).",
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
      ? "Limite de trocas da regra atingido. Tente novamente em instantes."
      : undefined);
  const parts = [
    `Troca de identidade falhou (HTTP ${status}${code ? `, ${code}` : ""}).`,
  ];
  if (hint) parts.push(hint);
  if (serverMessage) parts.push(`Servidor: ${serverMessage}`);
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
      `Não foi possível contatar ${url.origin}: ${(error as Error).message}`,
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
      "Resposta inesperada da troca de identidade.",
      response.status,
    );
  }
  return data;
}
