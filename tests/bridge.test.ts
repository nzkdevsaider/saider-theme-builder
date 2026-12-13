import { describe, it, expect, vi } from "vitest";
import { createBridge } from "../src/ui/bridge";
import { appError, SaiderError } from "../src/core/errors";
import type { PluginState } from "../src/plugin/messages";

const sampleState: PluginState = {
  systemId: "tailwind",
  schemaVersion: 1,
  locale: "en",
  themes: [],
  issues: [],
  foreignCollections: 0,
};

describe("ui bridge", () => {
  it("buffers state arriving before subscribe() so startup never hangs", () => {
    const bridge = createBridge(() => undefined);
    bridge.receive({ type: "state", state: sampleState });

    const onState = vi.fn();
    const onFatal = vi.fn();
    bridge.subscribe(onState, onFatal);

    expect(onState).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenCalledWith(sampleState);
    expect(onFatal).not.toHaveBeenCalled();
  });

  it("buffers fatal errors arriving before subscribe()", () => {
    const bridge = createBridge(() => undefined);
    const err = appError("unexpected", { message: "boom" });
    bridge.receive({ type: "fatal", error: err });

    const onState = vi.fn();
    const onFatal = vi.fn();
    bridge.subscribe(onState, onFatal);

    expect(onFatal).toHaveBeenCalledWith(err);
    expect(onState).not.toHaveBeenCalled();
  });

  it("correlates send() requests with ok and error results", async () => {
    const sent: unknown[] = [];
    const bridge = createBridge((msg) => sent.push(msg));

    const p1 = bridge.send({ type: "refresh" });
    const p2 = bridge.send({ type: "install-system", system: "bad" });

    expect(sent).toHaveLength(2);
    const id1 = (sent[0] as { pluginMessage: { requestId: number } }).pluginMessage.requestId;
    const id2 = (sent[1] as { pluginMessage: { requestId: number } }).pluginMessage.requestId;

    bridge.receive({ type: "result", requestId: id1, ok: true, data: "ok-data" });
    bridge.receive({ type: "result", requestId: id2, ok: false, error: appError("unknown-system", { system: "bad" }) });

    await expect(p1).resolves.toBe("ok-data");
    await expect(p2).rejects.toBeInstanceOf(SaiderError);
  });
});
