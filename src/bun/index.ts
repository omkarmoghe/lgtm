import Electrobun, { BrowserWindow, Updater, Utils } from "electrobun/main";
import { createCredentialStore } from "./credential-store";
import { openAppDatabase } from "./db";
import { createAppRpc } from "./rpc";
import { PullRequestService } from "./services/pull-request-service";
import { SettingsStore } from "./settings-store";

const DEV_SERVER_PORT = 5173;
const DEV_SERVER_URL = `http://localhost:${DEV_SERVER_PORT}`;

async function getMainViewUrl(): Promise<string> {
  const channel = await Updater.localInfo.channel();
  if (channel === "dev") {
    try {
      await fetch(DEV_SERVER_URL, { method: "HEAD" });
      console.log(`HMR enabled: using Vite dev server at ${DEV_SERVER_URL}`);
      return DEV_SERVER_URL;
    } catch {
      console.log("Vite dev server not running; using bundled assets.");
    }
  }
  return "views://mainview/index.html";
}

const database = openAppDatabase(Utils.paths.userData);
const settingsStore = new SettingsStore(Utils.paths.userData);
const credentialStore = createCredentialStore(Utils.paths.userData);
const pullRequestService = new PullRequestService(settingsStore, credentialStore);
const rpc = createAppRpc(pullRequestService);

pullRequestService.onPullRequestsUpdated((snapshot) => {
  rpc.send.pullRequestsUpdated(snapshot);
});
pullRequestService.onPullRequestUpdateFailed((message) => {
  rpc.send.pullRequestUpdateFailed({ message });
});
pullRequestService.onAuthChanged((auth) => {
  rpc.send.authChanged({ auth });
});

Electrobun.events.on("before-quit", () => {
  database.close();
});

const url = await getMainViewUrl();

new BrowserWindow({
  title: "PR Dashboard",
  url,
  rpc,
  frame: {
    width: 1100,
    height: 760,
    x: 200,
    y: 120,
  },
});
