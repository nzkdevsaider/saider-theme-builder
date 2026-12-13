import { describe, it, expect, vi } from "vitest";
import { FakeFigma } from "./fake-figma";
import { Repository } from "../src/plugin/repository";
import { buildPluginState, dispatchCommand } from "../src/plugin/dispatch";
import { planImport } from "../src/core/parser";
import type { Locale } from "../src/i18n/locale";

describe("dispatchCommand & buildPluginState", () => {
  it("routes all commands through the shared dispatcher and builds consistent state", async () => {
    const fig = new FakeFigma();
    const repo = new Repository(fig.api);
    let locale: Locale | null = null;
    const notify = vi.fn();
    const host = {
      repo,
      setLocale: (l: Locale) => { locale = l; },
      notify,
    };

    await dispatchCommand(host, { type: "install-system", system: "tailwind" });
    const id = (await dispatchCommand(host, { type: "create-theme", plan: planImport({ name: "ocean" }, "tailwind") })) as string;
    await dispatchCommand(host, { type: "set-locale", locale: "es" });
    await dispatchCommand(host, { type: "notify", message: "hello", error: true });
    await dispatchCommand(host, { type: "refresh" });

    expect(notify).toHaveBeenCalledWith("hello", true);
    const state = await buildPluginState(repo, locale);
    expect(state.systemId).toBe("tailwind");
    expect(state.locale).toBe("es");
    expect(state.themes.map((t) => t.collectionId)).toEqual([id]);
    expect(state.issues).toEqual([]);
  });
});
