import { describe, it, expect, beforeEach } from "vitest";
import { FakeFigma } from "./fake-figma";
import { Repository } from "../src/plugin/repository";
import { diagnose, type Issue } from "../src/core/doctor";
import { toCss, toSaiderJson } from "../src/core/exporter";
import { readThemes } from "../src/core/themes";
import { planImport } from "../src/core/parser";

let fig: FakeFigma;
let repo: Repository;
beforeEach(() => { fig = new FakeFigma(); repo = new Repository(fig.api); });

const plan = (json: Record<string, unknown>) => planImport(json, "tailwind");
async function healAll() {
  for (let round = 0; round < 5; round++) {
    const issues = diagnose(await repo.snapshot()).filter((i) => i.fix);
    if (!issues.length) return;
    for (const i of issues) await repo.applyFix(i.fix!);
  }
}

describe("system", () => {
  it("installs tailwind as a single collection with every primitive hidden", async () => {
    await repo.installSystem("tailwind");
    const s = await repo.snapshot();
    expect(s.rootSystem).toBe("tailwind");
    const sys = s.collections.filter((c) => c.meta.kind === "system");
    expect(sys).toHaveLength(1);
    expect(sys[0].name).toBe("Saider / Tailwind");
    expect(sys[0].variableIds.length).toBe(244 + 9 + 35);
    expect(s.variables[sys[0].variableIds[0]].scopes).toEqual([]);
    expect(diagnose(s)).toEqual([]);
  });
  it("does not allow installing a second system", async () => {
    await repo.installSystem("tailwind");
    await expect(repo.installSystem("tailwind")).rejects.toMatchObject({ detail: { code: "system-exists" } });
  });
});

describe("themes", () => {
  beforeEach(async () => { await repo.installSystem("tailwind"); });

  it("creates a theme from a plan: aliases to primitives, first theme as default, healthy file", async () => {
    const id = await repo.createTheme(plan({ name: "ocean", primary: "sky-700", "radius-field": "lg" }));
    const s = await repo.snapshot();
    const [t] = readThemes(s);
    expect(t).toMatchObject({ collectionId: id, name: "ocean", isDefault: true });
    expect(t.values.primary).toEqual({ ref: "sky-700", value: "#0369a1" });
    expect(t.values["radius-field"]).toEqual({ ref: "lg", value: 8 });
    expect(Object.keys(t.values)).toHaveLength(26);
    expect(diagnose(s)).toEqual([]);
    expect(fig.undoCommits).toBeGreaterThan(0);
  });
  it("rejects plans with unresolved rows and repeated names", async () => {
    await expect(repo.createTheme(plan({ name: "x", primary: "nope-1" }))).rejects.toMatchObject({ detail: { code: "plan-invalid" } });
    await repo.createTheme(plan({ name: "ocean" }));
    await expect(repo.createTheme(plan({ name: "ocean" }))).rejects.toMatchObject({ detail: { code: "theme-exists", params: { name: "ocean" } } });
  });
  it("updates, renames, changes the default and deletes (promoting another default)", async () => {
    const a = await repo.createTheme(plan({ name: "ocean" }));
    const b = await repo.createTheme(plan({ name: "sunset" }));
    await repo.updateTheme(b, { primary: "orange-700" });
    await repo.renameTheme(b, "dusk");
    await repo.setDefault(b);
    let themes = readThemes(await repo.snapshot());
    expect(themes[0]).toMatchObject({ name: "dusk", isDefault: true });
    expect(themes[0].values.primary.ref).toBe("orange-700");
    expect(diagnose(await repo.snapshot())).toEqual([]);
    await repo.deleteTheme(b);
    themes = readThemes(await repo.snapshot());
    expect(themes.map((t) => t.name)).toEqual(["ocean"]);
    expect(themes[0]).toMatchObject({ collectionId: a, isDefault: true });
    expect(diagnose(await repo.snapshot())).toEqual([]);
  });

  it("validates all tokens before mutating in createTheme and updateTheme (no partial state)", async () => {
    const id = await repo.createTheme(plan({ name: "ocean", primary: "sky-600" }));
    await expect(repo.updateTheme(id, { primary: "emerald-600", secondary: "not-a-ref" })).rejects.toMatchObject({
      detail: { code: "unknown-ref" },
    });
    expect(readThemes(await repo.snapshot())[0].values.primary.ref).toBe("sky-600");

    const badPlan = plan({ name: "broken", primary: "sky-600" });
    badPlan.rows[10] = { ...badPlan.rows[10], ref: "not-a-ref" };
    await expect(repo.createTheme(badPlan)).rejects.toMatchObject({ detail: { code: "unknown-ref" } });
    expect(readThemes(await repo.snapshot()).map((t) => t.name)).toEqual(["ocean"]);
  });

  it("enforces editableTheme guards on renameTheme, deleteTheme, and setDefault", async () => {
    const foreign = fig.variablesApi.createVariableCollection("Foreign");
    await expect(repo.renameTheme(foreign.id, "renamed")).rejects.toMatchObject({ detail: { code: "not-managed" } });
    await expect(repo.deleteTheme(foreign.id)).rejects.toMatchObject({ detail: { code: "not-managed" } });
    await expect(repo.setDefault(foreign.id)).rejects.toMatchObject({ detail: { code: "not-managed" } });

    const id = await repo.createTheme(plan({ name: "ocean" }));
    await expect(repo.setDefault("c:does-not-exist")).rejects.toMatchObject({ detail: { code: "collection-gone" } });
    expect(readThemes(await repo.snapshot())[0].isDefault).toBe(true);

    const col = fig.collections.get(id)!;
    col.setPluginData("saider", JSON.stringify({ kind: "theme", theme: "ocean", system: "tailwind", schemaVersion: 99, isDefault: true }));
    await expect(repo.renameTheme(id, "ocean-2")).rejects.toMatchObject({ detail: { code: "theme-newer" } });
    await expect(repo.deleteTheme(id)).rejects.toMatchObject({ detail: { code: "theme-newer" } });
  });

  it("batches applyFixes into a single undo commit without double-committing", async () => {
    const id = await repo.createTheme(plan({ name: "ocean" }));
    const col = fig.collections.get(id)!;
    col.renameMode(col.modes[0].modeId, "Mode 1");
    col.name = "Wrong Name";
    const issues = diagnose(await repo.snapshot()).filter((i) => i.fix);
    expect(issues.length).toBeGreaterThanOrEqual(2);

    const before = fig.undoCommits;
    const report = await repo.applyFixes(issues.map((i) => i.fix!));
    expect(report).toEqual({ done: issues.length, failed: [] });
    expect(fig.undoCommits - before).toBe(1);
  });

  it("caches primitive lookups during createTheme instead of fetching per token", async () => {
    let fetches = 0;
    const orig = fig.api.variables.getLocalVariablesAsync;
    fig.api.variables.getLocalVariablesAsync = async () => { fetches++; return orig(); };
    await repo.createTheme(plan({ name: "ocean" }));
    expect(fetches).toBeLessThanOrEqual(2);
  });

  it("supports dual-mode createTheme, per-mode updateTheme, addThemeMode, removeThemeMode, and setThemeScheme", async () => {
    fig.maxModes = 4;
    const dualPlan = plan({
      name: "ocean",
      modes: {
        light: { "base-100": "white", primary: "sky-700" },
        dark: { "base-100": "slate-950", "base-200": "slate-900", "base-content": "slate-100", primary: "sky-400", "primary-content": "sky-950" },
      },
    });
    const id = await repo.createTheme(dualPlan);
    let [t] = readThemes(await repo.snapshot());
    expect(t.schemes).toEqual(["light", "dark"]);
    expect(t.modes.light?.primary.ref).toBe("sky-700");
    expect(t.modes.dark?.primary.ref).toBe("sky-400");
    expect(diagnose(await repo.snapshot())).toEqual([]);

    await repo.updateTheme(id, { primary: "indigo-400" }, "dark");
    [t] = readThemes(await repo.snapshot());
    expect(t.modes.light?.primary.ref).toBe("sky-700");
    expect(t.modes.dark?.primary.ref).toBe("indigo-400");

    await repo.removeThemeMode(id, "dark");
    [t] = readThemes(await repo.snapshot());
    expect(t.schemes).toEqual(["light"]);
    await expect(repo.removeThemeMode(id, "light")).rejects.toMatchObject({ detail: { code: "last-mode" } });

    await repo.setThemeScheme(id, "dark");
    [t] = readThemes(await repo.snapshot());
    expect(t.schemes).toEqual(["dark"]);
    expect(fig.collections.get(id)!.modes[0].name).toBe("Dark");

    await repo.addThemeMode(id, "light", { "base-100": "white", primary: "blue-600", secondary: "" });
    [t] = readThemes(await repo.snapshot());
    expect(t.schemes).toEqual(["light", "dark"]);
    expect(t.modes.light?.primary.ref).toBe("blue-600");
    expect(t.modes.light?.secondary.ref).toBe("violet-600");
  });

  it("rolls back dual-mode createTheme and rejects addThemeMode with mode-limit on Starter plan (maxModes = 1)", async () => {
    fig.maxModes = 1;
    const dualPlan = plan({
      name: "ocean",
      modes: {
        light: { "base-100": "white", primary: "sky-600" },
        dark: { "base-100": "slate-950", primary: "sky-400" },
      },
    });
    await expect(repo.createTheme(dualPlan)).rejects.toMatchObject({ detail: { code: "mode-limit" } });
    expect(readThemes(await repo.snapshot())).toEqual([]);

    const singleId = await repo.createTheme(plan({ name: "solo" }));
    await expect(repo.addThemeMode(singleId, "dark", { "base-100": "slate-950" })).rejects.toMatchObject({
      detail: { code: "mode-limit" },
    });
    expect(readThemes(await repo.snapshot())[0].schemes).toEqual(["light"]);
  });

  it("persists hybrid custom tokens, fonts, and DaisyUI v5 metadata losslessly and updates them via updateThemeMeta", async () => {
    const id = await repo.createTheme(plan({
      name: "ukiyo",
      "color-scheme": "light",
      "prefers-dark": true,
      depth: 1,
      noise: 1,
      "font-display": "Plus Jakarta Sans",
      "font-sans": "Inter",
      "base-100": "stone-100",
      primary: "oklch(0.45 0.18 260)",
      "radius-box": "0.6rem",
      accent: "var(--brand-accent)",
    }));

    let snap = await repo.snapshot();
    expect(diagnose(snap)).toEqual([]);
    let [t] = readThemes(snap);
    expect(t).toMatchObject({
      name: "ukiyo",
      prefersDark: true,
      depth: 1,
      noise: 1,
      fonts: { "font-display": "Plus Jakarta Sans", "font-sans": "Inter" },
    });
    expect(t.values["base-100"].ref).toBe("stone-100");
    expect(t.values.primary.raw).toBe("oklch(0.45 0.18 260)");
    expect(t.values["radius-box"].raw).toBe("0.6rem");
    expect(t.values.accent.raw).toBe("var(--brand-accent)");

    const exportedJson = JSON.parse(toSaiderJson(t, "tailwind"));
    expect(exportedJson.primary).toBe("oklch(0.45 0.18 260)");
    expect(exportedJson["radius-box"]).toBe("0.6rem");
    expect(exportedJson.accent).toBe("var(--brand-accent)");
    expect(exportedJson["font-display"]).toBe("Plus Jakarta Sans");

    const css = toCss([t]);
    expect(css).toContain("--color-primary: oklch(0.45 0.18 260);");
    expect(css).toContain("--font-display: Plus Jakarta Sans;");
    expect(css).toContain("--depth: 1;");
    expect(css).toContain("--noise: 1;");

    await repo.updateThemeMeta(id, { prefersDark: false, depth: 0, fonts: { "font-sans": "", "font-mono": "JetBrains Mono" } });
    snap = await repo.snapshot();
    expect(diagnose(snap)).toEqual([]);
    [t] = readThemes(snap);
    expect(t.prefersDark).toBe(false);
    expect(t.depth).toBe(0);
    expect(t.fonts).toEqual({ "font-display": "Plus Jakarta Sans", "font-mono": "JetBrains Mono" });
  });

  it("isolates custom raw values per mode in dual-mode themes", async () => {
    fig.maxModes = 4;
    await repo.createTheme(plan({
      name: "split",
      modes: {
        light: { "base-100": "white", primary: "oklch(0.45 0.18 260)" },
        dark: { "base-100": "slate-950", "base-200": "slate-900", "base-content": "slate-100", primary: "sky-400", "primary-content": "sky-950" },
      },
    }));
    const snap = await repo.snapshot();
    expect(diagnose(snap)).toEqual([]);
    const [t] = readThemes(snap);
    expect(t.modes.light?.primary.raw).toBe("oklch(0.45 0.18 260)");
    expect(t.modes.dark?.primary.raw).toBeUndefined();
    expect(t.modes.dark?.primary.ref).toBe("sky-400");
    const json = JSON.parse(toSaiderJson(t, "tailwind"));
    expect(json.modes.light.primary).toBe("oklch(0.45 0.18 260)");
    expect(json.modes.dark.primary).toBe("sky-400");
  });
});

describe("doctor on Figma: fixes converge to a healthy file", () => {
  beforeEach(async () => { await repo.installSystem("tailwind"); });

  it("repairs a theme broken in many ways at once", async () => {
    const id = await repo.createTheme(plan({ name: "ocean" }));
    const col = fig.collections.get(id)!;
    const byName = (n: string) => [...fig.variables.values()].find((v) => v.variableCollectionId === id && v.name === n)!;
    byName("color/accent").remove();
    byName("color/primary").setValueForMode(col.modes[0].modeId, { r: 0.012, g: 0.41, b: 0.63, a: 1 });
    byName("color/primary-content").name = "Color/Primary_Content";
    byName("radius/box").scopes = ["ALL_SCOPES"];
    col.renameMode(col.modes[0].modeId, "Mode 1");
    const extra = fig.variablesApi.createVariable("color/primary/hover", col, "COLOR");
    extra.setValueForMode(col.modes[0].modeId, { r: 0, g: 0, b: 0, a: 1 });

    expect(diagnose(await repo.snapshot()).length).toBeGreaterThan(4);
    await healAll();
    const s = await repo.snapshot();
    expect(diagnose(s)).toEqual([]);
    expect(readThemes(s)[0].values.primary.ref).toBe("sky-700");
  });

  it("adopts a legacy theme collection that points to an old color collection", async () => {
    const old = fig.variablesApi.createVariableCollection("Tailwind Colors");
    const sky = fig.variablesApi.createVariable("Sky/700", old, "COLOR");
    sky.setValueForMode(old.modes[0].modeId, { r: 3 / 255, g: 105 / 255, b: 161 / 255, a: 1 });
    const legacy = fig.variablesApi.createVariableCollection("Theme / ocean");
    const p = fig.variablesApi.createVariable("color/primary", legacy, "COLOR");
    p.setValueForMode(legacy.modes[0].modeId, { type: "VARIABLE_ALIAS", id: sky.id });

    const first = diagnose(await repo.snapshot());
    expect(first.map((i: Issue) => i.rule)).toEqual(["unmanaged-theme"]);
    await healAll();
    const s = await repo.snapshot();
    expect(diagnose(s)).toEqual([]);
    const [t] = readThemes(s);
    expect(t.values.primary.ref).toBe("sky-700");
    expect(p.removed).toBe(false);
  });

  it("reinstalls missing system primitives", async () => {
    const sysCol = [...fig.collections.values()].find((c) => c.name === "Saider / Tailwind")!;
    const victim = [...fig.variables.values()].find((v) => v.variableCollectionId === sysCol.id && v.name === "color/rose/950")!;
    victim.remove();
    await healAll();
    expect(diagnose(await repo.snapshot())).toEqual([]);
  });

  it("applies recreate-token, remove-mode, set-root-system, and migrate-theme fixes", async () => {
    const id = await repo.createTheme(plan({ name: "ocean" }));
    const col = fig.collections.get(id)!;
    const borderVar = [...fig.variables.values()].find((v) => v.variableCollectionId === id && v.name === "border")!;
    borderVar.resolvedType = "STRING";
    col.modes.push({ modeId: "m:extra", name: "Dark" });
    fig.api.root.setPluginData("saider.system", "");

    await healAll();
    expect(diagnose(await repo.snapshot())).toEqual([]);
    expect(col.modes).toHaveLength(1);
    expect(fig.api.root.getPluginData("saider.system")).toBe("tailwind");

    col.setPluginData("saider", JSON.stringify({ kind: "theme", theme: "ocean", system: "tailwind", schemaVersion: 0, isDefault: true }));
    await repo.applyFix({ type: "migrate-theme", collectionId: id, from: 0 });
    expect(diagnose(await repo.snapshot())).toEqual([]);
  });

  it("rejects adopt-theme with empty or colliding name", async () => {
    await repo.createTheme(plan({ name: "ocean" }));
    const legacy = fig.variablesApi.createVariableCollection("Theme / ocean");
    await expect(repo.applyFix({ type: "adopt-theme", collectionId: legacy.id, name: "🎨", system: "tailwind" })).rejects.toMatchObject({
      detail: { code: "empty-name" },
    });
    await expect(repo.applyFix({ type: "adopt-theme", collectionId: legacy.id, name: "ocean", system: "tailwind" })).rejects.toMatchObject({
      detail: { code: "theme-exists" },
    });
  });
});
