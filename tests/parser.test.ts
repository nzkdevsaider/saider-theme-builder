import { describe, it, expect } from "vitest";
import { planImport, overrideRow, setPlanScheme } from "../src/core/parser";

const row = (plan: ReturnType<typeof planImport>, key: string) => plan.rows.find((r) => r.key === key)!;

describe("planImport · validation", () => {
  it("rejects invalid JSON", () => {
    const p = planImport("{ nope", "tailwind");
    expect(p.ok).toBe(false);
    expect(p.errors).toEqual([{ code: "invalid-json", params: {} }]);
  });
  it("requires a name", () => {
    expect(planImport({ primary: "sky-600" }, "tailwind").errors.map((e) => e.code)).toEqual(["missing-name"]);
  });
  it("slugifies the name", () => {
    expect(planImport({ name: "My Dark Théme" }, "tailwind").name).toBe("my-dark-theme");
  });
  it("rejects themes from a newer Schema version", () => {
    const p = planImport({ $saider: 99, name: "x" }, "tailwind");
    expect(p.ok).toBe(false);
    expect(p.errors).toContainEqual({ code: "schema-newer", params: { version: 99, supported: 1 } });
  });
  it("rejects non-integer, non-positive, or non-numeric $saider versions", () => {
    for (const bad of ["v1", null, 0, -1, 1.5, true, ""]) {
      const p = planImport({ $saider: bad, name: "x" }, "tailwind");
      expect(p.ok).toBe(false);
      expect(p.errors).toContainEqual({ code: "invalid-schema-version", params: { value: String(bad) } });
    }
  });
  it("parses DaisyUI v5 metadata (prefers-dark, depth, noise) and typography tokens", () => {
    const p = planImport({
      name: "ukiyo",
      "color-scheme": "dark",
      "prefers-dark": true,
      depth: 1,
      noise: 1,
      "font-display": "Plus Jakarta Sans",
      "font-sans": "Inter",
      "font-mono": "JetBrains Mono",
      foo: "bar",
    }, "tailwind");
    expect(p.ok).toBe(true);
    expect(p.unknownKeys).toEqual(["foo"]);
    expect(p.schemes).toEqual(["dark"]);
    expect(p.prefersDark).toBe(true);
    expect(p.depth).toBe(1);
    expect(p.noise).toBe(1);
    expect(p.fonts).toEqual({
      "font-display": "Plus Jakarta Sans",
      "font-sans": "Inter",
      "font-mono": "JetBrains Mono",
    });
  });
  it("infers color-scheme from base-100 when omitted and supports setPlanScheme", () => {
    const darkInferred = planImport({ name: "night", "base-100": "slate-950" }, "tailwind");
    expect(darkInferred.schemes).toEqual(["dark"]);
    const toggled = setPlanScheme(darkInferred, "light");
    expect(toggled.schemes).toEqual(["light"]);
    expect(toggled.modes.light).toBeDefined();
    expect(toggled.modes.dark).toBeUndefined();
  });
  it("parses dual-mode JSON with modes.light and modes.dark and overrides per mode", () => {
    const p = planImport({
      $saider: 1,
      name: "ocean",
      system: "tailwind",
      modes: {
        light: { "base-100": "white", primary: "sky-600" },
        dark: { "base-100": "slate-950", primary: "nope-1" },
      },
    }, "tailwind");
    expect(p.schemes).toEqual(["light", "dark"]);
    expect(p.ok).toBe(false);
    expect(p.modes.light?.find((r) => r.key === "primary")?.ref).toBe("sky-600");
    expect(p.modes.dark?.find((r) => r.key === "primary")?.status).toBe("unresolved");

    const fixed = overrideRow(p, "primary", "sky-400", "dark");
    expect(fixed.ok).toBe(true);
    expect(fixed.modes.dark?.find((r) => r.key === "primary")).toMatchObject({ status: "manual", ref: "sky-400" });
  });
  it("rejects invalid modes object", () => {
    expect(planImport({ name: "x", modes: {} }, "tailwind").ok).toBe(false);
    expect(planImport({ name: "x", modes: { sepia: {} } }, "tailwind").ok).toBe(false);
  });
});

describe("planImport · value resolution", () => {
  it("a valid reference stays as 'ref'", () => {
    const r = row(planImport({ name: "x", primary: "sky-600" }, "tailwind"), "primary");
    expect(r).toMatchObject({ status: "ref", ref: "sky-600", value: "#0284c7" });
  });
  it("hybrid cascade: preserves #hex, oklch(), px/rem, and var() as exact custom values alongside Tailwind refs", () => {
    const p = planImport({
      name: "hybrid",
      "base-100": "stone-100",
      primary: "oklch(58.8% 0.158 241.966)",
      secondary: "#6d28d8",
      accent: "var(--brand-accent)",
      "radius-field": "rounded-xl",
      "radius-box": "0.6rem",
      "size-field": 10,
    }, "tailwind");
    expect(p.ok).toBe(true);
    expect(row(p, "base-100")).toMatchObject({ status: "ref", ref: "stone-100", value: "#f5f5f4" });
    expect(row(p, "primary")).toMatchObject({ status: "custom", raw: "oklch(58.8% 0.158 241.966)" });
    expect(row(p, "primary").value).toMatch(/^#[0-9a-f]{6}$/);
    expect(row(p, "secondary")).toMatchObject({ status: "custom", value: "#6d28d8", raw: "#6d28d8" });
    expect(row(p, "accent")).toMatchObject({ status: "custom", raw: "var(--brand-accent)", ref: "teal-400" });
    expect(row(p, "radius-field")).toMatchObject({ status: "ref", ref: "xl" });
    expect(row(p, "radius-box")).toMatchObject({ status: "custom", value: 9.6, raw: "0.6rem" });
    expect(row(p, "size-field")).toMatchObject({ status: "custom", value: 10, raw: "10px" });
  });
  it("a missing token uses the Schema default", () => {
    const r = row(planImport({ name: "x" }, "tailwind"), "radius-box");
    expect(r).toMatchObject({ status: "default", ref: "lg", value: 8 });
  });
  it("an unknown reference stays 'unresolved' and blocks creation", () => {
    const p = planImport({ name: "x", primary: "sky-650" }, "tailwind");
    expect(row(p, "primary").status).toBe("unresolved");
    expect(p.ok).toBe(false);
  });
});

describe("planImport · system", () => {
  it("without 'system' it assumes the project one", () => {
    const p = planImport({ name: "x" }, "tailwind");
    expect(p.sourceSystem).toBe("tailwind");
    expect(p.needsReconversion).toBe(false);
  });
  it("a different system flags reconversion; hex values snap and unknown refs stay unresolved", () => {
    const p = planImport({ name: "x", system: "radix", primary: "#0284c7", secondary: "violet9" }, "tailwind");
    expect(p.needsReconversion).toBe(true);
    expect(row(p, "primary")).toMatchObject({ status: "exact", ref: "sky-600" });
    expect(row(p, "secondary").status).toBe("unresolved");
  });
});

describe("overrideRow", () => {
  it("lets you pick another primitive and unblocks creation", () => {
    const p = planImport({ name: "x", primary: "sky-650" }, "tailwind");
    const p2 = overrideRow(p, "primary", "sky-700");
    expect(row(p2, "primary")).toMatchObject({ status: "manual", ref: "sky-700", value: "#0369a1" });
    expect(p2.ok).toBe(true);
  });
  it("rejects an override that does not exist in the system", () => {
    const p = planImport({ name: "x" }, "tailwind");
    expect(() => overrideRow(p, "primary", "nope-1")).toThrow(expect.objectContaining({ detail: { code: "unknown-ref", params: { ref: "nope-1", system: "Tailwind" } } }));
  });
});
