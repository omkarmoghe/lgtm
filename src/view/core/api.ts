import type {
  PullRequestRef,
  ReviewCommentInput,
  ReviewEvent,
} from "../../shared/models";
import { rpc } from "./rpc";

export const api = {
  getBootstrap: () => rpc.request.getBootstrap({}),
  saveToken: (token: string) => rpc.request.saveToken({ token }),
  clearToken: () => rpc.request.clearToken({}),
  updateSettings: (settings: { defaultRepository?: string | null; pollIntervalSeconds?: number }) =>
    rpc.request.updateSettings(settings),
  upsertQuery: (query: { id?: string; name: string; query: string; enabled: boolean }) =>
    rpc.request.upsertQuery(query),
  removeQuery: (id: string) => rpc.request.removeQuery({ id }),
  trackPullRequest: (input: string) => rpc.request.trackPullRequest({ input }),
  untrackPullRequest: (ref: PullRequestRef) => rpc.request.untrackPullRequest({ ref }),
  refreshPullRequests: () => rpc.request.refreshPullRequests({}),
  getPullRequestDetail: (ref: PullRequestRef) => rpc.request.getPullRequestDetail({ ref }),
  getPullRequestFileDiff: (ref: PullRequestRef, path: string) =>
    rpc.request.getPullRequestFileDiff({ ref, path }),
  submitReview: (input: {
    ref: PullRequestRef;
    event: ReviewEvent;
    body: string;
    comments: ReviewCommentInput[];
  }) => rpc.request.submitReview(input),
};
