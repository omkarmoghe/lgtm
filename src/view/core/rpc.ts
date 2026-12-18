import { Electroview } from "electrobun/view";
import type { AppRPC } from "../../shared/rpc";
import { CORE_EVENTS, emitCoreEvent } from "./events";

export const rpc = Electroview.defineRPC<AppRPC>({
  maxRequestTime: 60_000,
  handlers: {
    requests: {},
    messages: {
      pullRequestsUpdated: (snapshot) => {
        emitCoreEvent(CORE_EVENTS.pullRequestsUpdated, snapshot);
      },
      pullRequestUpdateFailed: ({ message }) => {
        emitCoreEvent(CORE_EVENTS.pullRequestUpdateFailed, { message });
      },
      authChanged: ({ auth }) => {
        emitCoreEvent(CORE_EVENTS.authChanged, auth);
      },
    },
  },
});

export const electroview = new Electroview({ rpc });

rpc.send.rendererReady({ at: new Date().toISOString() });
