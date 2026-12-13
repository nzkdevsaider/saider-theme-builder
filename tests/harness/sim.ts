import { FakeFigma } from "../fake-figma";
import { Repository } from "../../src/plugin/repository";
import { buildPluginState, dispatchCommand } from "../../src/plugin/dispatch";
import { toAppError } from "../../src/core/errors";
import type { Locale } from "../../src/i18n/locale";

const fig = new FakeFigma();
fig.maxModes = 4;
const repo = new Repository(fig.api);
let locale: Locale | null = null;
(window as any).__fig = fig;
(window as any).__repo = repo;

const post = (msg: unknown) => window.postMessage({ pluginMessage: msg }, "*");
async function pushState() {
  post({ type: "state", state: await buildPluginState(repo, locale) });
}
(window as any).__push = pushState;

const host = {
  repo,
  setLocale(next: Locale) {
    locale = next;
  },
  notify(message: string, error?: boolean) {
    (error ? console.error : console.info)("[figma.notify]", message);
  },
};

window.addEventListener("message", async (e) => {
  const env = e.data?.pluginMessage;
  if (!env || !env.command) return;
  try {
    const data = await dispatchCommand(host, env.command);
    await pushState();
    post({ type: "result", requestId: env.requestId, ok: true, data });
  } catch (err) {
    await pushState();
    post({ type: "result", requestId: env.requestId, ok: false, error: toAppError(err) });
  }
});
setTimeout(pushState, 100);
