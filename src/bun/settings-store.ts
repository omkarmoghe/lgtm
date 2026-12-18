import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PublicSettings, PullRequestQuery, PullRequestRef } from "../shared/models";

export type StoredSettings = PublicSettings & {
  version: 1;
  accountLogin: string | null;
};

const DEFAULT_SETTINGS: StoredSettings = {
  version: 1,
  accountLogin: null,
  defaultRepository: null,
  pollIntervalSeconds: 120,
  queries: [],
  manualPullRequests: [],
};

function validRef(value: unknown): value is PullRequestRef {
  if (typeof value !== "object" || value === null) return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.owner === "string" &&
    typeof ref.repo === "string" &&
    typeof ref.number === "number" &&
    Number.isInteger(ref.number) &&
    ref.number > 0
  );
}

function validQuery(value: unknown): value is PullRequestQuery {
  if (typeof value !== "object" || value === null) return false;
  const query = value as Record<string, unknown>;
  return (
    typeof query.id === "string" &&
    typeof query.name === "string" &&
    typeof query.query === "string" &&
    typeof query.enabled === "boolean" &&
    typeof query.createdAt === "string" &&
    typeof query.updatedAt === "string"
  );
}

function sanitize(value: unknown): StoredSettings {
  if (typeof value !== "object" || value === null) return structuredClone(DEFAULT_SETTINGS);
  const input = value as Record<string, unknown>;
  return {
    version: 1,
    accountLogin: typeof input.accountLogin === "string" ? input.accountLogin : null,
    defaultRepository:
      typeof input.defaultRepository === "string" ? input.defaultRepository : null,
    pollIntervalSeconds:
      typeof input.pollIntervalSeconds === "number" &&
      Number.isInteger(input.pollIntervalSeconds) &&
      input.pollIntervalSeconds >= 30 &&
      input.pollIntervalSeconds <= 3600
        ? input.pollIntervalSeconds
        : DEFAULT_SETTINGS.pollIntervalSeconds,
    queries: Array.isArray(input.queries) ? input.queries.filter(validQuery) : [],
    manualPullRequests: Array.isArray(input.manualPullRequests)
      ? input.manualPullRequests.filter(validRef)
      : [],
  };
}

export class SettingsStore {
  private readonly filePath: string;
  private cache: StoredSettings | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(userDataDirectory: string) {
    this.filePath = join(userDataDirectory, "settings.json");
  }

  read(): Promise<StoredSettings> {
    return this.enqueue(async () => structuredClone(await this.load()));
  }

  update<T>(mutator: (settings: StoredSettings) => T | Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const settings = await this.load();
      const result = await mutator(settings);
      await this.persist(settings);
      return result;
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async load(): Promise<StoredSettings> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.filePath, "utf8");
      this.cache = sanitize(JSON.parse(raw));
    } catch {
      this.cache = structuredClone(DEFAULT_SETTINGS);
    }
    return this.cache;
  }

  private async persist(settings: StoredSettings): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(settings, null, 2)}\n`, {
      mode: 0o600,
    });
    await rename(temporaryPath, this.filePath);
    this.cache = settings;
  }
}
