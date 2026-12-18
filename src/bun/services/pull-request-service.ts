import type {
  AuthStatus,
  Bootstrap,
  PublicSettings,
  PullRequestDetail,
  PullRequestQuery,
  PullRequestRef,
  PullRequestSnapshot,
  PullRequestSummary,
  ReviewCommentInput,
  ReviewEvent,
  SubmittedReview,
} from "../../shared/models";
import { canCommentOnLine, parseUnifiedDiff, type DiffFile } from "../../shared/diff";
import {
  parsePullRequestReference,
  parseRepository,
  pullRequestKey,
} from "../../shared/pr-reference";
import type { CredentialStore } from "../credential-store";
import { GitHubClient } from "../github/client";
import { GitHubPullsApi } from "../github/pulls";
import type { SettingsStore, StoredSettings } from "../settings-store";

type UpdateListener = (snapshot: PullRequestSnapshot) => void;
type FailureListener = (message: string) => void;
type AuthListener = (auth: AuthStatus) => void;

const REVIEW_EVENTS = new Set<ReviewEvent>(["COMMENT", "APPROVE", "REQUEST_CHANGES"]);

function publicSettings(settings: StoredSettings): PublicSettings {
  return {
    defaultRepository: settings.defaultRepository,
    pollIntervalSeconds: settings.pollIntervalSeconds,
    queries: settings.queries.map((query) => ({ ...query })),
    manualPullRequests: settings.manualPullRequests.map((ref) => ({ ...ref })),
  };
}

function ensurePullRequestQuery(query: string): string {
  return /\b(?:type|is):pr\b/.test(query) ? query : `${query} type:pr`;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await mapper(items[index]);
      }
    }),
  );
  return results;
}

export class PullRequestService {
  private readonly settingsStore: SettingsStore;
  private readonly credentialStore: CredentialStore;
  private readonly pulls: GitHubPullsApi;
  private cachedPullRequests: PullRequestSummary[] = [];
  private readonly diffCache = new Map<string, { headSha: string; diff: string }>();
  private readonly updateListeners = new Set<UpdateListener>();
  private readonly failureListeners = new Set<FailureListener>();
  private readonly authListeners = new Set<AuthListener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private refreshInFlight: Promise<PullRequestSnapshot> | null = null;
  private lastRefreshAt = 0;

  constructor(settingsStore: SettingsStore, credentialStore: CredentialStore) {
    this.settingsStore = settingsStore;
    this.credentialStore = credentialStore;
    this.pulls = new GitHubPullsApi(new GitHubClient(() => credentialStore.get()));
  }

  onPullRequestsUpdated(listener: UpdateListener): void {
    this.updateListeners.add(listener);
  }

  onPullRequestUpdateFailed(listener: FailureListener): void {
    this.failureListeners.add(listener);
  }

  onAuthChanged(listener: AuthListener): void {
    this.authListeners.add(listener);
  }

  start(): void {
    if (this.timer) return;
    void this.refreshSilently();
    this.timer = setInterval(() => {
      void this.refreshWhenDue();
    }, 30_000);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  async getBootstrap(): Promise<Bootstrap> {
    const settings = await this.settingsStore.read();
    return {
      auth: await this.getAuthStatus(),
      settings: publicSettings(settings),
      pullRequests: structuredClone(this.cachedPullRequests),
    };
  }

  async getAuthStatus(): Promise<AuthStatus> {
    const settings = await this.settingsStore.read();
    let configured = false;
    try {
      configured = Boolean(await this.credentialStore.get());
    } catch {
      configured = false;
    }
    return {
      configured,
      login: configured ? settings.accountLogin : null,
      backend: this.credentialStore.backend,
    };
  }

  async saveToken(token: string): Promise<{ auth: AuthStatus; settings: PublicSettings }> {
    const trimmed = token.trim();
    if (!trimmed) throw new Error("Enter a GitHub personal access token");
    const user = await this.pulls.getAuthenticatedUser(trimmed);
    await this.credentialStore.set(trimmed);
    const settings = await this.settingsStore.update((settings) => {
      settings.accountLogin = user.login;
      return publicSettings(settings);
    });
    const auth = await this.getAuthStatus();
    this.emitAuth(auth);
    void this.refreshSilently();
    return { auth, settings };
  }

  async clearToken(): Promise<{ auth: AuthStatus; settings: PublicSettings }> {
    await this.credentialStore.clear();
    const settings = await this.settingsStore.update((settings) => {
      settings.accountLogin = null;
      return publicSettings(settings);
    });
    const auth = await this.getAuthStatus();
    this.emitAuth(auth);
    return { auth, settings };
  }

  async updateSettings(input: {
    defaultRepository?: string | null;
    pollIntervalSeconds?: number;
  }): Promise<PublicSettings> {
    if (input.defaultRepository !== undefined && input.defaultRepository !== null) {
      const repository = parseRepository(input.defaultRepository);
      if (!repository) throw new Error("Default repository must use owner/repo format");
      input.defaultRepository = `${repository.owner}/${repository.repo}`;
    }
    if (
      input.pollIntervalSeconds !== undefined &&
      (!Number.isInteger(input.pollIntervalSeconds) ||
        input.pollIntervalSeconds < 30 ||
        input.pollIntervalSeconds > 3600)
    ) {
      throw new Error("Poll interval must be an integer from 30 to 3600 seconds");
    }
    return this.settingsStore.update((settings) => {
      if (input.defaultRepository !== undefined) settings.defaultRepository = input.defaultRepository;
      if (input.pollIntervalSeconds !== undefined) {
        settings.pollIntervalSeconds = input.pollIntervalSeconds;
      }
      return publicSettings(settings);
    });
  }

  async upsertQuery(input: {
    id?: string;
    name: string;
    query: string;
    enabled: boolean;
  }): Promise<PublicSettings> {
    const name = input.name.trim();
    const query = input.query.trim();
    if (!name) throw new Error("Query name is required");
    if (!query) throw new Error("GitHub search query is required");
    return this.settingsStore.update((settings) => {
      const now = new Date().toISOString();
      const existing = input.id
        ? settings.queries.find((queryConfig) => queryConfig.id === input.id)
        : undefined;
      if (existing) {
        existing.name = name;
        existing.query = query;
        existing.enabled = input.enabled;
        existing.updatedAt = now;
      } else {
        const nextQuery: PullRequestQuery = {
          id: input.id ?? crypto.randomUUID(),
          name,
          query,
          enabled: input.enabled,
          createdAt: now,
          updatedAt: now,
        };
        settings.queries.push(nextQuery);
      }
      return publicSettings(settings);
    });
  }

  async removeQuery(input: { id: string }): Promise<PublicSettings> {
    return this.settingsStore.update((settings) => {
      settings.queries = settings.queries.filter((query) => query.id !== input.id);
      return publicSettings(settings);
    });
  }

  async trackPullRequest(input: {
    input: string;
  }): Promise<{ settings: PublicSettings; ref: PullRequestRef }> {
    const currentSettings = await this.settingsStore.read();
    const ref = parsePullRequestReference(input.input, currentSettings.defaultRepository);
    if (!ref) {
      throw new Error(
        "Use a PR number with a default repository, owner/repo#123, owner/repo/pull/123, or a github.com PR URL",
      );
    }
    const settings = await this.settingsStore.update((settings) => {
      const key = pullRequestKey(ref);
      const exists = settings.manualPullRequests.some(
        (existing) => pullRequestKey(existing) === key,
      );
      if (!exists) settings.manualPullRequests.push(ref);
      return publicSettings(settings);
    });
    return { settings, ref };
  }

  async untrackPullRequest(input: { ref: PullRequestRef }): Promise<PublicSettings> {
    const key = pullRequestKey(input.ref);
    return this.settingsStore.update((settings) => {
      settings.manualPullRequests = settings.manualPullRequests.filter(
        (ref) => pullRequestKey(ref) !== key,
      );
      return publicSettings(settings);
    });
  }

  async refreshPullRequests(): Promise<PullRequestSnapshot> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const refresh = this.performRefresh();
    this.refreshInFlight = refresh;
    try {
      return await refresh;
    } finally {
      if (this.refreshInFlight === refresh) this.refreshInFlight = null;
    }
  }

  private async performRefresh(): Promise<PullRequestSnapshot> {
    const settings = await this.settingsStore.read();
    const merged = new Map<string, PullRequestSummary>();
    const add = (
      summary: PullRequestSummary,
      source: { manual?: boolean; queryId?: string },
    ) => {
      const existing = merged.get(summary.key);
      if (existing) {
        existing.isManual ||= source.manual === true;
        if (source.queryId && !existing.sourceQueryIds.includes(source.queryId)) {
          existing.sourceQueryIds.push(source.queryId);
        }
        return;
      }
      merged.set(summary.key, {
        ...summary,
        isManual: source.manual === true,
        sourceQueryIds: source.queryId ? [source.queryId] : [],
      });
    };

    await mapLimit(settings.manualPullRequests, 4, async (ref) => {
      add(await this.pulls.getPullRequest(ref), { manual: true });
    });

    await mapLimit(
      settings.queries.filter((query) => query.enabled),
      2,
      async (queryConfig) => {
        const results = await this.pulls.searchPullRequests(
          ensurePullRequestQuery(queryConfig.query),
        );
        for (const summary of results) add(summary, { queryId: queryConfig.id });
      },
    );

    const pullRequests = [...merged.values()].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    this.cachedPullRequests = pullRequests;
    this.lastRefreshAt = Date.now();
    const snapshot = {
      pullRequests: structuredClone(pullRequests),
      refreshedAt: new Date().toISOString(),
    };
    this.emitUpdate(snapshot);
    return snapshot;
  }

  async getPullRequestDetail(input: { ref: PullRequestRef }): Promise<PullRequestDetail> {
    const [pullRequest, files] = await Promise.all([
      this.pulls.getPullRequest(input.ref),
      this.pulls.listPullRequestFiles(input.ref),
    ]);
    const cached = this.cachedPullRequests.find(
      (summary) => summary.key === pullRequestKey(input.ref),
    );
    return {
      ...pullRequest,
      isManual: cached?.isManual ?? false,
      sourceQueryIds: cached?.sourceQueryIds ?? [],
      files,
    };
  }

  async getPullRequestFileDiff(input: {
    ref: PullRequestRef;
    path: string;
  }): Promise<DiffFile> {
    const files = await this.getParsedDiff(input.ref);
    const file = files.find(
      (candidate) => candidate.path === input.path || candidate.oldPath === input.path,
    );
    if (!file) throw new Error(`No diff found for ${input.path}`);
    return file;
  }

  async submitReview(input: {
    ref: PullRequestRef;
    event: ReviewEvent;
    body: string;
    comments: ReviewCommentInput[];
  }): Promise<{ review: SubmittedReview }> {
    if (!REVIEW_EVENTS.has(input.event)) throw new Error("Unsupported review event");
    for (const comment of input.comments) {
      if (!comment.body.trim()) throw new Error("Review comments cannot be empty");
      if (!Number.isInteger(comment.line) || comment.line < 1) {
        throw new Error(`Invalid comment line for ${comment.path}`);
      }
    }

    const pullRequest = await this.pulls.getPullRequest(input.ref);
    if (!pullRequest.headSha) throw new Error("GitHub did not return the PR head commit");
    const files = await this.getParsedDiff(input.ref);
    for (const comment of input.comments) {
      const file = files.find(
        (candidate) => candidate.path === comment.path || candidate.oldPath === comment.path,
      );
      if (!file) throw new Error(`${comment.path} is not in this PR diff`);
      if (!canCommentOnLine(file, comment.line, comment.side)) {
        throw new Error(`${comment.path}:${comment.line} is not a commentable ${comment.side} diff line`);
      }
    }

    const review = await this.pulls.submitReview({
      ref: input.ref,
      commitId: pullRequest.headSha,
      event: input.event,
      body: input.body,
      comments: input.comments,
    });
    return { review };
  }

  private async getParsedDiff(ref: PullRequestRef): Promise<DiffFile[]> {
    const pullRequest = await this.pulls.getPullRequest(ref);
    const key = pullRequestKey(ref);
    let cached = this.diffCache.get(key);
    if (!cached || cached.headSha !== pullRequest.headSha) {
      const diff = await this.pulls.getPullRequestDiff(ref);
      cached = { headSha: pullRequest.headSha, diff };
      this.diffCache.set(key, cached);
      if (this.diffCache.size > 10) {
        const oldestKey = this.diffCache.keys().next().value;
        if (oldestKey) this.diffCache.delete(oldestKey);
      }
    }
    return parseUnifiedDiff(cached.diff);
  }

  private async refreshWhenDue(): Promise<void> {
    const settings = await this.settingsStore.read();
    if (Date.now() - this.lastRefreshAt < settings.pollIntervalSeconds * 1000) return;
    await this.refreshSilently();
  }

  private async refreshSilently(): Promise<void> {
    if (this.refreshInFlight) return;
    let token: string | null = null;
    try {
      token = await this.credentialStore.get();
    } catch {
      return;
    }
    if (!token) return;
    try {
      await this.refreshPullRequests();
    } catch (error) {
      this.emitFailure(error instanceof Error ? error.message : String(error));
    }
  }

  private emitUpdate(snapshot: PullRequestSnapshot): void {
    for (const listener of this.updateListeners) listener(structuredClone(snapshot));
  }

  private emitFailure(message: string): void {
    for (const listener of this.failureListeners) listener(message);
  }

  private emitAuth(auth: AuthStatus): void {
    for (const listener of this.authListeners) listener(auth);
  }
}
