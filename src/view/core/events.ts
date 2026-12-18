import type { AuthStatus, PullRequestSnapshot } from "../../shared/models";

export const CORE_EVENTS = {
  pullRequestsUpdated: "lgtm:pull-requests-updated",
  pullRequestUpdateFailed: "lgtm:pull-request-update-failed",
  authChanged: "lgtm:auth-changed",
} as const;

export function emitCoreEvent(type: string, detail: unknown): void {
  window.dispatchEvent(new CustomEvent(type, { detail }));
}

export function onPullRequestsUpdated(
  listener: (snapshot: PullRequestSnapshot) => void,
): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<PullRequestSnapshot>).detail);
  window.addEventListener(CORE_EVENTS.pullRequestsUpdated, handler);
  return () => window.removeEventListener(CORE_EVENTS.pullRequestsUpdated, handler);
}

export function onAuthChanged(listener: (auth: AuthStatus) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<AuthStatus>).detail);
  window.addEventListener(CORE_EVENTS.authChanged, handler);
  return () => window.removeEventListener(CORE_EVENTS.authChanged, handler);
}
