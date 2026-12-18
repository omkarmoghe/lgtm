export type PullRequestRef = {
  owner: string;
  repo: string;
  number: number;
};

export type PullRequestQuery = {
  id: string;
  name: string;
  query: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PublicSettings = {
  defaultRepository: string | null;
  pollIntervalSeconds: number;
  queries: PullRequestQuery[];
  manualPullRequests: PullRequestRef[];
};

export type CredentialBackend =
  | "macos-keychain"
  | "linux-secret-service"
  | "windows-dpapi"
  | "unsupported";

export type AuthStatus = {
  configured: boolean;
  login: string | null;
  backend: CredentialBackend;
};

export type PullRequestState = "open" | "closed";

export type PullRequestSummary = {
  key: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  state: PullRequestState;
  isDraft: boolean;
  authorLogin: string;
  labels: string[];
  createdAt: string;
  updatedAt: string;
  isManual: boolean;
  sourceQueryIds: string[];
  additions?: number;
  deletions?: number;
  changedFiles?: number;
};

export type PullRequestFileStatus =
  | "added"
  | "removed"
  | "modified"
  | "renamed"
  | "copied"
  | "changed"
  | "unchanged";

export type PullRequestFile = {
  filename: string;
  previousFilename: string | null;
  status: PullRequestFileStatus;
  additions: number;
  deletions: number;
  changes: number;
};

export type PullRequestDetail = PullRequestSummary & {
  body: string;
  merged: boolean;
  mergedAt: string | null;
  headSha: string;
  headRef: string;
  baseRef: string;
  mergeableState: string | null;
  files: PullRequestFile[];
};

export type ReviewEvent = "COMMENT" | "APPROVE" | "REQUEST_CHANGES";
export type ReviewSide = "LEFT" | "RIGHT";

export type ReviewCommentInput = {
  path: string;
  line: number;
  side: ReviewSide;
  body: string;
};

export type SubmittedReview = {
  id: number;
  state: string;
  url: string;
  submittedAt: string | null;
};

export type PullRequestSnapshot = {
  pullRequests: PullRequestSummary[];
  refreshedAt: string;
};

export type Bootstrap = {
  auth: AuthStatus;
  settings: PublicSettings;
  pullRequests: PullRequestSummary[];
};
