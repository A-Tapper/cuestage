export interface CueStageClientConfig {
  baseUrl: string;
  login: string;
  directorPin?: string;
}

export function loadClientConfigFromEnv(): CueStageClientConfig {
  const baseUrl = (process.env.CUESTAGE_URL || "http://localhost:3001")
    .trim()
    .replace(/\/+$/, "");
  const login = (process.env.CUESTAGE_LOGIN || "mcp-agent").trim() || "mcp-agent";
  const directorPin = (process.env.CUESTAGE_DIRECTOR_PIN || "").trim() || undefined;
  return { baseUrl, login, directorPin };
}

export class CueStageApiClient {
  constructor(private readonly cfg: CueStageClientConfig) {}

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = {
      "x-user-login": this.cfg.login,
      ...extra
    };
    if (this.cfg.directorPin) {
      h["x-director-pin"] = this.cfg.directorPin;
    }
    return h;
  }

  async request<T = unknown>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: unknown
  ): Promise<T> {
    const url = `${this.cfg.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const hasBody = body !== undefined;
    const resp = await fetch(url, {
      method,
      headers: this.buildHeaders(hasBody ? { "Content-Type": "application/json" } : undefined),
      body: hasBody ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000)
    });

    const text = await resp.text();
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }

    if (!resp.ok) {
      const msg =
        parsed && typeof parsed === "object" && "error" in parsed
          ? String((parsed as { error?: unknown }).error)
          : text || `HTTP ${resp.status}`;
      throw new Error(`CueStage API ${method} ${path} -> ${resp.status}: ${msg}`);
    }

    return parsed as T;
  }
}
