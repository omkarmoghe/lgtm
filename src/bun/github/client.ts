type QueryValue = string | number | boolean | undefined;

export type GitHubRequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Record<string, QueryValue>;
  body?: unknown;
  token?: string;
  accept?: string;
};

export class GitHubApiError extends Error {
  readonly status: number;
  readonly rateLimitRemaining: number | null;
  readonly rateLimitResetAt: string | null;

  constructor(message: string, status: number, headers: Headers) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    const remaining = headers.get("x-ratelimit-remaining");
    const reset = headers.get("x-ratelimit-reset");
    this.rateLimitRemaining = remaining === null ? null : Number(remaining);
    this.rateLimitResetAt = reset ? new Date(Number(reset) * 1000).toISOString() : null;
  }
}

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Configure a GitHub personal access token first");
    this.name = "AuthenticationRequiredError";
  }
}

export class GitHubClient {
  private readonly baseUrl: string;
  private readonly getToken: () => Promise<string | null>;

  constructor(getToken: () => Promise<string | null>, baseUrl = "https://api.github.com") {
    this.getToken = getToken;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  async request<T>(path: string, options: GitHubRequestOptions = {}): Promise<T> {
    const response = await this.fetch(path, options);
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  async requestText(path: string, options: GitHubRequestOptions = {}): Promise<string> {
    const response = await this.fetch(path, options);
    return response.text();
  }

  private async fetch(path: string, options: GitHubRequestOptions): Promise<Response> {
    const token = options.token ?? (await this.getToken());
    if (!token) throw new AuthenticationRequiredError();

    const url = new URL(path, `${this.baseUrl}/`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Accept: options.accept ?? "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "lgtm-pr-dashboard",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    if (!response.ok) {
      throw new GitHubApiError(await errorMessage(response), response.status, response.headers);
    }
    return response;
  }
}

async function errorMessage(response: Response): Promise<string> {
  const fallback = `GitHub API request failed with ${response.status}`;
  const text = await response.text();
  if (!text) return fallback;
  try {
    const parsed = JSON.parse(text) as { message?: unknown; errors?: unknown };
    if (typeof parsed.message === "string") return parsed.message;
  } catch {
    return text.slice(0, 300);
  }
  return fallback;
}
