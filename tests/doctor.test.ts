import { describe, it, expect } from "vitest";
import { contrastRatio } from "../src/core/color";
import { diagnose } from "../src/core/doctor";
import { getSystem } from "../src/core/systems";
import { healthySnapshot, themeVar, pid } from "./helpers";

const rules = (s: Parameters<typeof diagnose>[0]) => diagnose(s).map((i) => i.rule);

describe("doctor · healthy file", () => {
  it("reports nothing", () => {
    expect(diagnose(healthySnapshot(["ocean", "sunset"]))).toEqual([]);
  });
});

describe("doctor · system", () => {
  it("themes without an installed system → install the system", () => {
    const s = healthySnapshot();
    s.collections = s.collections.filter((c) => c.meta.kind !== "system");
    s.rootSystem = null;
    const i = diagnose(s).find((x) => x.rule === "system-missing")!;
    expect(i.fix).toEqual({ type: "install-system", system: "tailwind" });
  });
  it("the file system does not match the collection → fix the file record", () => {
    const s = healthySnapshot();
    s.rootSystem = null;
    expect(diagnose(s)[0]).toMatchObject({ rule: "root-mismatch", fix: { type: "set-root-system", system: "tailwind" } });
  });
  it("primitives missing from the system collection → repair", () => {
    const s = healthySnapshot();
    const sysCol = s.collections[0];
    sysCol.variableIds = sysCol.variableIds.filter((id) => id !== pid("color", "rose-950"));
    expect(rules(s)).toContain("system-drift");
  });
  it("multiple system collections → error without automatic fix", () => {
    const s = healthySnapshot();
    s.collections.push({ ...s.collections[0], id: "c:sys-2", variableIds: [] });
    const issue = diagnose(s).find((i) => i.rule === "multiple-systems")!;
    expect(issue).toMatchObject({ severity: "error", params: { count: 2 } });
    expect(issue.fix).toBeUndefined();
  });
});

describe("doctor · tokens", () => {
  it("missing token → create it with the default value", () => {
    const s = healthySnapshot();
    const c = s.collections[1];
    c.variableIds = c.variableIds.filter((id) => id !== "v:ocean:accent");
    expect(diagnose(s)[0]).toMatchObject({ rule: "missing-token", fix: { type: "create-token", key: "accent", ref: "teal-400" } });
  });
  it("drifted name → rename instead of recreating", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "primary-content").name = "Color/Primary_Content";
    expect(diagnose(s)[0]).toMatchObject({ rule: "name-drift", fix: { type: "rename-var", name: "color/primary-content" } });
  });
  it("literal value → link to the closest primitive", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "primary").value = { kind: "literal", value: "#0285c8" };
    expect(diagnose(s)[0]).toMatchObject({ rule: "literal-value", severity: "error", fix: { type: "relink", ref: "sky-600" } });
  });
  it("intentional hybrid custom literal (with rawValue) is allowed and still checked for contrast", () => {
    const s = healthySnapshot();
    const v = themeVar(s, "ocean", "primary");
    v.value = { kind: "literal", value: "#6d28d8" };
    v.rawValue = "oklch(0.5 0.2 290)";
    expect(diagnose(s)).toEqual([]);

    // Low contrast custom color still triggers contrast warning
    v.value = { kind: "literal", value: "#facc15" };
    expect(diagnose(s)[0]).toMatchObject({ rule: "contrast", params: { bg: "primary", fg: "primary-content" } });
  });
  it("optional font variables with FONT_FAMILY scope are recognized without extra-token error", () => {
    const s = healthySnapshot();
    s.variables["v:ocean:font-display"] = {
      id: "v:ocean:font-display", name: "font/display", collectionId: "c:ocean",
      type: "STRING", scopes: ["FONT_FAMILY"], value: { kind: "literal", value: "Plus Jakarta Sans" },
    };
    s.collections[1].variableIds.push("v:ocean:font-display");
    expect(diagnose(s)).toEqual([]);

    s.variables["v:ocean:font-display"].type = "COLOR";
    expect(diagnose(s)[0]).toMatchObject({ rule: "wrong-type", params: { name: "font/display", actual: "COLOR", expected: "STRING" } });
  });
  it("broken alias → fall back to the default value", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "primary").value = { kind: "alias", targetId: "p:gone" };
    expect(diagnose(s)[0]).toMatchObject({ rule: "broken-alias", fix: { type: "relink", ref: "blue-600" } });
  });
  it("alias to a foreign collection → relink to the system equivalent", () => {
    const s = healthySnapshot();
    s.collections.push({ id: "c:old", name: "Tailwind Colors", modes: [{ modeId: "m", name: "Mode 1" }], meta: {}, variableIds: ["old:sky"] });
    s.variables["old:sky"] = { id: "old:sky", name: "Sky/600", collectionId: "c:old", type: "COLOR", scopes: [], value: { kind: "literal", value: "#0284c7" } };
    themeVar(s, "ocean", "primary").value = { kind: "alias", targetId: "old:sky" };
    expect(diagnose(s)[0]).toMatchObject({ rule: "foreign-alias", fix: { type: "relink", ref: "sky-600" } });
  });
  it("radius pointing at the spacing scale → relink to the right scale", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "radius-box").value = { kind: "alias", targetId: pid("size", "2") };
    expect(diagnose(s)[0]).toMatchObject({ rule: "wrong-scale", fix: { type: "relink", ref: "lg" } });
  });
  it("wrong type → recreate, flagged as destructive", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "border").type = "STRING";
    expect(diagnose(s)[0]).toMatchObject({ rule: "wrong-type", destructive: true });
  });
  it("empty value → relink to default primitive", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "primary").value = { kind: "none" };
    expect(diagnose(s)[0]).toMatchObject({ rule: "empty-value", severity: "error", fix: { type: "relink", ref: "blue-600" } });
  });
  it("wrong scopes → fix them", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "radius-box").scopes = ["ALL_SCOPES"];
    expect(diagnose(s)[0]).toMatchObject({ rule: "wrong-scopes", fix: { type: "set-scopes", scopes: ["CORNER_RADIUS"] } });
  });
  it("variable outside the Schema → delete, flagged as destructive", () => {
    const s = healthySnapshot();
    s.variables["x"] = { id: "x", name: "color/primary/hover", collectionId: "c:ocean", type: "COLOR", scopes: [], value: { kind: "alias", targetId: pid("color", "sky-700") } };
    s.collections[1].variableIds.push("x");
    expect(diagnose(s)[0]).toMatchObject({ rule: "extra-token", destructive: true, fix: { type: "delete-var", variableId: "x" } });
  });
});

describe("doctor · theme collection", () => {
  it("extra modes → remove them (destructive)", () => {
    const s = healthySnapshot();
    s.collections[1].modes.push({ modeId: "m2", name: "Dark" });
    expect(diagnose(s)[0]).toMatchObject({ rule: "extra-modes", destructive: true });
  });
  it("misnamed mode → rename to Light/Dark", () => {
    const s = healthySnapshot();
    s.collections[1].modes[0].name = "Mode 1";
    expect(diagnose(s)[0]).toMatchObject({ rule: "mode-name", fix: { type: "rename-mode", name: "Light" } });
  });
  it("dual-mode collection (Light + Dark) is healthy and checks per-mode issues", () => {
    const s = healthySnapshot();
    const c = s.collections[1];
    c.modes.push({ modeId: "m:ocean:dark", name: "Dark" });
    c.meta.modes = { light: "m:ocean", dark: "m:ocean:dark" };
    for (const id of c.variableIds) {
      const v = s.variables[id];
      v.valuesByMode = { "m:ocean": v.value, "m:ocean:dark": v.value };
    }
    expect(diagnose(s)).toEqual([]);

    // Break an alias only in dark mode
    themeVar(s, "ocean", "primary").valuesByMode!["m:ocean:dark"] = { kind: "alias", targetId: "p:gone" };
    expect(diagnose(s)[0]).toMatchObject({ rule: "broken-alias", fix: { type: "relink", modeId: "m:ocean:dark" } });
  });
  it("outdated Schema → migrate, skipping token checks until migrated", () => {
    const s = healthySnapshot();
    s.collections[1].meta.schemaVersion = 0;
    expect(rules(s)).toEqual(["schema-outdated"]);
  });
  it("Schema newer than the plugin → read-only, no fix", () => {
    const s = healthySnapshot();
    s.collections[1].meta.schemaVersion = 99;
    const i = diagnose(s);
    expect(i.map((x) => x.rule)).toEqual(["schema-newer"]);
    expect(i[0].fix).toBeUndefined();
  });
  it("unmanaged collection with a theme name → adopt", () => {
    const s = healthySnapshot();
    s.collections[1].meta = {};
    expect(diagnose(s)[0]).toMatchObject({ rule: "unmanaged-theme", fix: { type: "adopt-theme", name: "ocean" } });
  });
  it("unmanaged collection with emoji-only or colliding name → safe unique slug", () => {
    const s = healthySnapshot(["ocean"]);
    s.collections.push(
      { id: "c:emoji", name: "Theme / 🎨", modes: [{ modeId: "m1", name: "Mode 1" }], meta: {}, variableIds: [] },
      { id: "c:dup-legacy", name: "Theme / Ocean", modes: [{ modeId: "m2", name: "Mode 1" }], meta: {}, variableIds: [] },
    );
    const adopted = diagnose(s).filter((i) => i.rule === "unmanaged-theme");
    expect(adopted.find((i) => i.collectionId === "c:emoji")?.fix).toMatchObject({ type: "adopt-theme", name: "theme" });
    expect(adopted.find((i) => i.collectionId === "c:dup-legacy")?.fix).toMatchObject({ type: "adopt-theme", name: "ocean-2" });
  });
  it("duplicate theme names → avoids colliding with already-taken suffixed names", () => {
    const s = healthySnapshot(["ocean", "ocean-2"]);
    s.collections.push({ ...s.collections[1], id: "c:ocean-dup", meta: { ...s.collections[1].meta, isDefault: false } });
    const dup = diagnose(s).find((i) => i.rule === "duplicate-theme")!;
    expect(dup.fix).toEqual({ type: "rename-theme", collectionId: "c:ocean-dup", name: "ocean-3" });
  });
  it("foreign alias resolving to a non-hex string for a color token → falls back to default ref instead of empty ref", () => {
    const s = healthySnapshot();
    s.collections.push({ id: "c:bad", name: "Bad", modes: [{ modeId: "m", name: "Mode 1" }], meta: {}, variableIds: ["bad:str"] });
    s.variables["bad:str"] = { id: "bad:str", name: "NotColor", collectionId: "c:bad", type: "STRING", scopes: [], value: { kind: "literal", value: "not-a-hex" } };
    themeVar(s, "ocean", "primary").value = { kind: "alias", targetId: "bad:str" };
    const issue = diagnose(s).find((i) => i.rule === "foreign-alias")!;
    expect(issue.fix).toMatchObject({ type: "relink", ref: "blue-600" });
  });
  it("no default theme → mark the first one", () => {
    const s = healthySnapshot(["ocean", "sunset"]);
    s.collections[1].meta.isDefault = false;
    expect(diagnose(s)[0]).toMatchObject({ rule: "default-theme", params: { multiple: false }, fix: { type: "set-default", collectionId: "c:ocean" } });
  });
  it("multiple default themes → flag multiple and keep the first", () => {
    const s = healthySnapshot(["ocean", "sunset"]);
    s.collections[2].meta.isDefault = true;
    expect(diagnose(s)[0]).toMatchObject({ rule: "default-theme", params: { multiple: true }, fix: { type: "set-default", collectionId: "c:ocean" } });
  });
  it("misnamed theme collection → rename collection", () => {
    const s = healthySnapshot();
    s.collections[1].name = "Ocean Legacy";
    expect(diagnose(s)[0]).toMatchObject({ rule: "collection-name", fix: { type: "rename-theme", collectionId: "c:ocean", name: "ocean" } });
  });
});

describe("doctor · contrast", () => {
  it("warns when a pair falls below 4.5:1 and suggests the closest primitive fix that reaches >= 4.5:1", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "primary-content").value = { kind: "alias", targetId: pid("color", "blue-500") };
    const i = diagnose(s)[0];
    expect(i).toMatchObject({ rule: "contrast", severity: "warning", params: { bg: "primary", fg: "primary-content" } });
    expect(i.fix).toMatchObject({ type: "relink", variableId: "v:ocean:primary-content", kind: "color" });
    if (i.fix?.type === "relink") {
      const sys = getSystem("tailwind")!;
      expect(contrastRatio(sys.colors["blue-600"], sys.colors[i.fix.ref])).toBeGreaterThanOrEqual(4.5);
    }
  });
});
