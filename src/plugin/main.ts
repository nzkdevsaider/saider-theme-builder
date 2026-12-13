import { toAppError } from "../core/errors";
import { isLocale, type Locale } from "../i18n/locale";
import { buildPluginState, dispatchCommand } from "./dispatch";
import type { Envelope, ToUi } from "./messages";
import { Repository } from "./repository";

const LOCALE_KEY = "locale";
const repo = new Repository(figma);
let locale: Locale | null = null;

figma.showUI(__html__, { width: 420, height: 680, themeColors: true, title: "Saider Theme Builder" });

const post = (msg: ToUi) => figma.ui.postMessage(msg);

async function pushState() {
  post({ type: "state", state: await buildPluginState(repo, locale) });
}

const host = {
  repo,
  async setLocale(next: Locale) {
    locale = next;
    await figma.clientStorage.setAsync(LOCALE_KEY, next);
  },
  notify(message: string, error?: boolean) {
    figma.notify(message, { error: !!error });
  },
};

figma.ui.onmessage = async (env: Envelope) => {
  try {
    const data = await dispatchCommand(host, env.command);
    await pushState();
    post({ type: "result", requestId: env.requestId, ok: true, data });
  } catch (e) {
    await pushState().catch(() => undefined);
    post({ type: "result", requestId: env.requestId, ok: false, error: toAppError(e) });
  }
};

async function start() {
  const stored = await figma.clientStorage.getAsync(LOCALE_KEY).catch(() => null);
  locale = isLocale(stored) ? stored : null;
  await pushState();
}

start().catch((e) => post({ type: "fatal", error: toAppError(e) }));
