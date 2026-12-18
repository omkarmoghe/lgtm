import { BrowserView } from "electrobun/main";
import type { AppRPC } from "../shared/rpc";
import type { PullRequestService } from "./services/pull-request-service";

export function createAppRpc(service: PullRequestService) {
  return BrowserView.defineRPC<AppRPC>({
    maxRequestTime: 60_000,
    handlers: {
      requests: {
        getBootstrap: () => service.getBootstrap(),
        saveToken: (params) => service.saveToken(params.token),
        clearToken: () => service.clearToken(),
        updateSettings: (params) => service.updateSettings(params),
        upsertQuery: (params) => service.upsertQuery(params),
        removeQuery: (params) => service.removeQuery(params),
        trackPullRequest: (params) => service.trackPullRequest(params),
        untrackPullRequest: (params) => service.untrackPullRequest(params),
        refreshPullRequests: () => service.refreshPullRequests(),
        getPullRequestDetail: (params) => service.getPullRequestDetail(params),
        getPullRequestFileDiff: (params) => service.getPullRequestFileDiff(params),
        submitReview: (params) => service.submitReview(params),
      },
      messages: {
        rendererReady: ({ at }) => {
          console.log(`Renderer ready at ${at}`);
          service.start();
        },
      },
    },
  });
}
