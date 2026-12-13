import { describe, it, expect } from "vitest";
import { readThemes } from "../src/core/themes";
import { toSaiderJson, toCss } from "../src/core/exporter";
import { healthySnapshot, themeVar, pid } from "./helpers";

describe("readThemes", () => {
  it("lists managed themes with their references and values", () => {
    const s = healthySnapshot(["ocean", "sunset"]);
    themeVar(s, "ocean", "primary").value = { kind: "alias", targetId: pid("color", "sky-600") };
    const [ocean, sunset] = readThemes(s);
    expect(ocean).toMatchObject({ name: "ocean", isDefault: true, readOnly: false });
    expect(ocean.values.primary).toEqual({ ref: "sky-600", value: "#0284c7" });
    expect(ocean.values["radius-box"]).toEqual({ ref: "lg", value: 8 });
    expect(sunset.isDefault).toBe(false);
  });
  it("marks themes from a newer format as read-only", () => {
    const s = healthySnapshot();
    s.collections[1].meta.schemaVersion = 99;
    expect(readThemes(s)[0].readOnly).toBe(true);
  });
  it("leaves tokens that do not point to a primitive without a ref", () => {
    const s = healthySnapshot();
    themeVar(s, "ocean", "primary").value = { kind: "literal", value: "#123456" };
    expect(readThemes(s)[0].values.primary).toEqual({ value: "#123456" });
  });
});

describe("exporter", () => {
  const theme = readThemes(healthySnapshot())[0];
  it("Saider JSON: references, never hex, in Schema order with explicit DaisyUI v5 metadata", () => {
    const json = JSON.parse(toSaiderJson(theme, "tailwind"));
    expect(json.$saider).toBe(1);
    expect(json.name).toBe("ocean");
    expect(json.system).toBe("tailwind");
    expect(json["color-scheme"]).toBe("light");
    expect(json["prefers-dark"]).toBe(false);
    expect(json.depth).toBe(0);
    expect(json.noise).toBe(0);
    expect(json.primary).toBe("blue-600");
    expect(json["radius-field"]).toBe("default");
    expect(Object.keys(json).slice(7, 9)).toEqual(["base-100", "base-200"]);
    expect(JSON.stringify(json)).not.toMatch(/#[0-9a-f]{6}/i);
  });
  it("CSS: variables per data-theme with resolved values, depth, noise, and computed color-scheme", () => {
    const css = toCss([theme]);
    expect(css).toContain('[data-theme="ocean"]');
    expect(css).toContain(":root,");
    expect(css).toContain("--color-primary: #2563eb;");
    expect(css).toContain("--radius-field: 0.25rem;");
    expect(css).toContain("--border: 1px;");
    expect(css).toContain("--depth: 0;");
    expect(css).toContain("--noise: 0;");
    expect(css).toContain("color-scheme: light;");
  });
  it("exports hybrid raw values (oklch, rem, var), fonts, depth/noise, and prefers-dark media query", () => {
    const hybrid = {
      ...theme,
      prefersDark: true,
      depth: 1 as const,
      noise: 1 as const,
      fonts: { "font-display": "Plus Jakarta Sans", "font-sans": "Inter", "font-mono": "JetBrains Mono" },
      values: {
        ...theme.values,
        primary: { value: "#0284c7", raw: "oklch(58.8% 0.158 241.966)" },
        "radius-box": { value: 9.6, raw: "0.6rem" },
      },
      modes: {
        light: {
          ...theme.values,
          primary: { value: "#0284c7", raw: "oklch(58.8% 0.158 241.966)" },
          "radius-box": { value: 9.6, raw: "0.6rem" },
        },
      },
    };
    const json = JSON.parse(toSaiderJson(hybrid, "tailwind"));
    expect(json["prefers-dark"]).toBe(true);
    expect(json.depth).toBe(1);
    expect(json.noise).toBe(1);
    expect(json["font-display"]).toBe("Plus Jakarta Sans");
    expect(json.primary).toBe("oklch(58.8% 0.158 241.966)");
    expect(json["radius-box"]).toBe("0.6rem");

    const css = toCss([hybrid]);
    expect(css).toContain("--color-primary: oklch(58.8% 0.158 241.966);");
    expect(css).toContain("--radius-box: 0.6rem;");
    expect(css).toContain("--depth: 1;");
    expect(css).toContain("--noise: 1;");
    expect(css).toContain("--font-display: Plus Jakarta Sans;");
    expect(css).toContain("@media (prefers-color-scheme: dark)");
  });
  it("dual-mode theme: exports modes.light/dark JSON and [data-mode=\"dark\"] CSS", () => {
    const dual = {
      ...theme,
      schemes: ["light", "dark"] as ("light" | "dark")[],
      modes: {
        light: theme.values,
        dark: { ...theme.values, "base-100": { ref: "slate-950", value: "#020617" }, primary: { ref: "sky-400", value: "#38bdf8" } },
      },
    };
    const json = JSON.parse(toSaiderJson(dual, "tailwind"));
    expect(json.modes.light.primary).toBe("blue-600");
    expect(json.modes.dark.primary).toBe("sky-400");
    expect(json.modes.dark["base-100"]).toBe("slate-950");

    const css = toCss([dual]);
    expect(css).toContain(":root,\n[data-theme=\"ocean\"]");
    expect(css).toContain(':root[data-mode="dark"],\n[data-theme="ocean"][data-mode="dark"]');
    expect(css).toContain("color-scheme: dark;");
    expect(css).toContain("--color-base-100: #020617;");
  });
});
