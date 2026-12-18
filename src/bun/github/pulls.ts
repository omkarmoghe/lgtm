import type {
  PullRequestDetail,
  PullRequestFile,
  PullRequestFileStatus,
  PullRequestRef,
  PullRequestState,
  PullRequestSummary,
  ReviewCommentInput,
  ReviewEvent,
  SubmittedReview,
} from "../../shared/models";
import { pullRequestKey } from "../../shared/pr-reference";
import type { GitHubClient } from "./client";

type SearchResponse = {
  items?: Array<{
    number?: number;
    title?: string;
    html_url?: string;
    state?: string;
    user?: { login?: string } | null;
    labels?: Array<string | { name?: string }>;
    created_at?: string;
    updated_at?: string;
    repository_url?: string;
    draft?: boolean;
  }>;
};

type PullRequestResponse = {
  number?: number;
  title?: string;
  html_url?: string;
  state?: string;
  draft?: boolean;
  user?: { login?: string } | null;
  labels?: Array<string | { name?: string }>;
  body?: string | null;
  created_at?: string;
  updated_at?: string;
  merged?: boolean;
  merged_at?: string | null;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  mergeable_state?: string | null;
  head?: { sha?: string; ref?: string };
  base?: { ref?: string };
};

type PullRequestFileResponse = {
  filename?: string;
  previous_filename?: string;
  status?: string;
  additions?: number;
  deletions?: number;
  changes?: number;
};

const FILE_STATUSES = new Set([
  "added",
  "removed",
  "modified",
  "renamed",
  "copied",
  "changed",
  "unchanged",
]);

function labels(value: Array<string | { name?: string }> | undefined): string[] {
  return (value ?? [])
    .map((label) => (typeof label === "string" ? label : label.name))
    .filter((label): label is string => typeof label === "string");
}

function state(value: string | undefined): PullRequestState {
  return value === "closed" ? "closed" : "open";
}

function repositoryFromApiUrl(url: string | undefined): { owner: string; repo: string } | null {
  const match = url?.match(/\/repos\/([^/]+)\/([^/]+)$/);
  return match ? { owner: match[1], repo: match[2] } : null;
}

function fileStatus(value: string | undefined): PullRequestFileStatus {
  return FILE_STATUSES.has(value ?? "") ? (value as PullRequestFileStatus) : "changed";
}

function mapPullRequest(
  raw: PullRequestResponse,
  ref: PullRequestRef,
): Omit<PullRequestDetail, "files"> {
  return {
    key: pullRequestKey(ref),
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    title: raw.title ?? "Untitled pull request",
    url: raw.html_url ?? `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`,
    state: state(raw.state),
    isDraft: raw.draft === true,
    authorLogin: raw.user?.login ?? "unknown",
    labels: labels(raw.labels),
    createdAt: raw.created_at ?? "",
    updatedAt: raw.updated_at ?? "",
    isManual: false,
    sourceQueryIds: [],
    additions: raw.additions,
    deletions: raw.deletions,
    changedFiles: raw.changed_files,
    body: raw.body ?? "",
    merged: raw.merged === true || typeof raw.merged_at === "string",
    mergedAt: raw.merged_at ?? null,
    headSha: raw.head?.sha ?? "",
    headRef: raw.head?.ref ?? "",
    baseRef: raw.base?.ref ?? "",
    mergeableState: raw.mergeable_state ?? null,
  };
}

function mapFile(raw: PullRequestFileResponse): PullRequestFile | null {
  if (!raw.filename) return null;
  return {
    filename: raw.filename,
    previousFilename: raw.previous_filename ?? null,
    status: fileStatus(raw.status),
    additions: raw.additions ?? 0,
    deletions: raw.deletions ?? 0,
    changes: raw.changes ?? 0,
  };
}

export class GitHubPullsApi {
  private readonly client: GitHubClient;

  constructor(client: GitHubClient) {
    this.client = client;
  }

  async getAuthenticatedUser(token: string): Promise<{ login: string }> {
    const user = await this.client.request<{ login?: string }>("/user", { token });
    if (!user.login) throw new Error("GitHub did not return an authenticated user");
    return { login: user.login };
  }

  async searchPullRequests(query: string): Promise<PullRequestSummary[]> {
    const response = await this.client.request<SearchResponse>("/search/issues", {
      query: { q: query, per_page: 50 },
    });
    return (response.items ?? []).flatMap((item) => {
      const repository = repositoryFromApiUrl(item.repository_url);
      if (!repository || typeof item.number !== "number") return [];
      const ref = { ...repository, number: item.number };
      return [
        {
          key: pullRequestKey(ref),
          ...ref,
          title: item.title ?? "Untitled pull request",
          url:
            item.html_url ??
            `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`,
          state: state(item.state),
          isDraft: item.draft === true,
          authorLogin: item.user?.login ?? "unknown",
          labels: labels(item.labels),
          createdAt: item.created_at ?? "",
          updatedAt: item.updated_at ?? "",
          isManual: false,
          sourceQueryIds: [],
        } satisfies PullRequestSummary,
      ];
    });
  }

  async getPullRequest(ref: PullRequestRef): Promise<Omit<PullRequestDetail, "files">> {
    const raw = await this.client.request<PullRequestResponse>(
      `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`,
    );
    return mapPullRequest(raw, ref);
  }

  async listPullRequestFiles(ref: PullRequestRef): Promise<PullRequestFile[]> {
    const files: PullRequestFile[] = [];
    for (let page = 1; ; page += 1) {
      const rawFiles = await this.client.request<PullRequestFileResponse[]>(
        `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/files`,
        { query: { per_page: 100, page } },
      );
      files.push(...rawFiles.flatMap((raw) => {
        const file = mapFile(raw);
        return file ? [file] : [];
      }));
      if (rawFiles.length < 100) break;
    }
    return files;
  }

  async getPullRequestDiff(ref: PullRequestRef): Promise<string> {
    return this.client.requestText(`/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`, {
      accept: "application/vnd.github.v3.diff",
    });
  }

  async submitReview(input: {
    ref: PullRequestRef;
    commitId: string;
    event: ReviewEvent;
    body: string;
    comments: ReviewCommentInput[];
  }): Promise<SubmittedReview> {
    const response = await this.client.request<{
      id?: number;
      state?: string;
      html_url?: string;
      submitted_at?: string;
    }>(`/repos/${input.ref.owner}/${input.ref.repo}/pulls/${input.ref.number}/reviews`, {
      method: "POST",
      body: {
        commit_id: input.commitId,
        event: input.event,
        body: input.body,
        comments: input.comments,
      },
    });
    if (typeof response.id !== "number") throw new Error("GitHub did not return a review id");
    return {
      id: response.id,
      state: response.state ?? "UNKNOWN",
      url:
        response.html_url ??
        `https://github.com/${input.ref.owner}/${input.ref.repo}/pull/${input.ref.number}#pullrequestreview-${response.id}`,
      submittedAt: response.submitted_at ?? null,
    };
  }
}
