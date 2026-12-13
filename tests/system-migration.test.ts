import { describe, it, expect } from "vitest";
import { planImport } from "../src/core/parser";
import { planSystemMigration } from "../src/core/system-migration";
import type { PrimitiveSystem } from "../src/core/systems";
import { Repository } from "../src/plugin/repository";
import { FakeFigma } from "./fake-figma";

const mockRadix: PrimitiveSystem = {
  id: "radix",
  label: "Radix",
  version: 1,
  colors: {
    "slate-1": "#ffffff",
    "slate-2": "#f3f4f6",
    "slate-3": "#e5e7eb",
    "slate-11": "#111827",
    "slate-12": "#020617",
    "blue-9": "#2563eb",
    "blue-10": "#38bdf8",
    "violet-9": "#7c3aed",
    "teal-9": "#2dd4bf",
    "teal-12": "#042f2e",
    "amber-9": "#fbbf24",
    "amber-12": "#451a03",
    "green-9": "#15803d",
    "green-1": "#f0fdf4",
    "red-9": "#b91c1c",
    "red-1": "#fef2f2",
    "sky-9": "#0ea5e9",
    "sky-12": "#082f49",
  },
  radius: { "r-1": 4, "r-2": 8 },
  spacing: { "sp-px": 1, "sp-1": 4, "sp-2": 8 },
};

describe("system migration", () => {
  it("plans and migrates a dual-mode theme from tailwind to another system in one undo step", async () => {
    const fig = new FakeFigma();
    fig.maxModes = 4;
    const repo = new Repository(fig.api);
    await repo.installSystem("tailwind");

    const dualPlan = planImport({
      name: "ocean",
      modes: {
        light: { "base-100": "white", primary: "blue-600", "radius-box": "lg" },
        dark: { "base-100": "slate-950", primary: "sky-400", "radius-box": "lg" },
      },
    }, "tailwind");
    const themeId = await repo.createTheme(dualPlan);

    const preview = planSystemMigration(await repo.snapshot(), mockRadix);
    expect(preview.fromSystem).toBe("tailwind");
    expect(preview.toSystem).toBe("radix");
    expect(preview.themes[0].modes.light?.primary.ref).toBe("blue-9");
    expect(preview.themes[0].modes.dark?.["base-100"].ref).toBe("slate-12");
    expect(preview.themes[0].modes.dark?.primary.ref).toBe("blue-10");
    expect(preview.themes[0].modes.light?.["radius-box"].ref).toBe("r-2");

    const undoBefore = fig.undoCommits;
    await repo.migrateSystem("radix", mockRadix);
    expect(fig.undoCommits - undoBefore).toBe(1);

    const snap = await repo.snapshot();
    expect(snap.rootSystem).toBe("radix");
    const sysCols = snap.collections.filter((c) => c.meta.kind === "system");
    expect(sysCols).toHaveLength(1);
    expect(sysCols[0].name).toBe("Saider / Radix");

    const themeCol = snap.collections.find((c) => c.id === themeId)!;
    expect(themeCol.meta.system).toBe("radix");
    const primaryVar = Object.values(snap.variables).find((v) => v.collectionId === themeId && v.name === "color/primary")!;
    const lightTarget = primaryVar.valuesByMode![themeCol.meta.modes!.light!];
    const darkTarget = primaryVar.valuesByMode![themeCol.meta.modes!.dark!];
    expect(lightTarget.kind).toBe("alias");
    expect(darkTarget.kind).toBe("alias");
    if (lightTarget.kind === "alias") expect(snap.variables[lightTarget.targetId].name).toBe("color/blue/9");
    if (darkTarget.kind === "alias") expect(snap.variables[darkTarget.targetId].name).toBe("color/blue/10");
  });
});
