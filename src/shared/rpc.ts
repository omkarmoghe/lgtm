import type { RPCSchema } from "electrobun/view";
import type {
  AuthStatus,
  Bootstrap,
  PublicSettings,
  PullRequestDetail,
  PullRequestRef,
  PullRequestSnapshot,
  ReviewCommentInput,
  ReviewEvent,
  SubmittedReview,
} from "./models";
import type { DiffFile } from "./diff";

export type AppRPC = {
  bun: RPCSchema<{
    requests: {
      getBootstrap: {
        params: {};
        response: Bootstrap;
      };
      saveToken: {
        params: { token: string };
        response: { auth: AuthStatus; settings: PublicSettings };
      };
      clearToken: {
        params: {};
        response: { auth: AuthStatus; settings: PublicSettings };
      };
      updateSettings: {
        params: {
          defaultRepository?: string | null;
          pollIntervalSeconds?: number;
        };
        response: PublicSettings;
      };
      upsertQuery: {
        params: {
          id?: string;
          name: string;
          query: string;
          enabled: boolean;
        };
        response: PublicSettings;
      };
      removeQuery: {
        params: { id: string };
        response: PublicSettings;
      };
      trackPullRequest: {
        params: { input: string };
        response: { settings: PublicSettings; ref: PullRequestRef };
      };
      untrackPullRequest: {
        params: { ref: PullRequestRef };
        response: PublicSettings;
      };
      refreshPullRequests: {
        params: {};
        response: PullRequestSnapshot;
      };
      getPullRequestDetail: {
        params: { ref: PullRequestRef };
        response: PullRequestDetail;
      };
      getPullRequestFileDiff: {
        params: { ref: PullRequestRef; path: string };
        response: DiffFile;
      };
      submitReview: {
        params: {
          ref: PullRequestRef;
          event: ReviewEvent;
          body: string;
          comments: ReviewCommentInput[];
        };
        response: { review: SubmittedReview };
      };
    };
    messages: {
      rendererReady: { at: string };
    };
  }>;
  webview: RPCSchema<{
    requests: {};
    messages: {
      pullRequestsUpdated: PullRequestSnapshot;
      pullRequestUpdateFailed: { message: string };
      authChanged: { auth: AuthStatus };
    };
  }>;
};
