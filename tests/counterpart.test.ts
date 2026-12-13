import { describe, it, expect } from "vitest";
import { contrastRatio, isDark, relativeLuminance } from "../src/core/color";
import { generateCounterpart } from "../src/core/counterpart";
import { CONTRAST_PAIRS, defaultRef, SCHEMA } from "../src/core/schema";
import { getSystem } from "../src/core/systems";

const sys = getSystem("tailwind")!;

const lightDefaults = Object.fromEntries(SCHEMA.tokens.map((t) => [t.key, defaultRef(sys, t).ref]));

describe("generateCounterpart", () => {
  it("generates a WCAG-compliant dark mode from a light theme while preserving shapes and hue families", () => {
    const dark = generateCounterpart(sys, lightDefaults, "dark");

    expect(Object.keys(dark).sort()).toEqual(SCHEMA.tokens.map((t) => t.key).sort());
    expect(isDark(sys.colors[dark["base-100"]])).toBe(true);
    expect(isDark(sys.colors[dark["base-200"]])).toBe(true);
    expect(isDark(sys.colors[dark["base-300"]])).toBe(true);
    // Surface elevation: base-100 <= base-200 <= base-300 luminance in dark mode
    expect(relativeLuminance(sys.colors[dark["base-100"]])).toBeLessThanOrEqual(relativeLuminance(sys.colors[dark["base-200"]]));
    expect(relativeLuminance(sys.colors[dark["base-200"]])).toBeLessThanOrEqual(relativeLuminance(sys.colors[dark["base-300"]]));

    // Shapes preserved
    for (const k of ["radius-selector", "radius-field", "radius-box", "size-selector", "size-field", "border"]) {
      expect(dark[k]).toBe(lightDefaults[k]);
    }
    // Brand hue family preserved
    expect(dark.primary.startsWith("blue-")).toBe(true);
    expect(dark.secondary.startsWith("violet-")).toBe(true);

    // Every WCAG contrast pair meets >= 4.5:1
    for (const [bg, fg] of CONTRAST_PAIRS) {
      const ratio = contrastRatio(sys.colors[dark[bg]], sys.colors[dark[fg]]);
      expect(ratio, `${bg}/${fg} (${dark[bg]}/${dark[fg]}) ratio=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("generates a WCAG-compliant light mode from a dark theme", () => {
    const dark = generateCounterpart(sys, lightDefaults, "dark");
    const light = generateCounterpart(sys, dark, "light");

    expect(isDark(sys.colors[light["base-100"]])).toBe(false);
    expect(isDark(sys.colors[light["base-200"]])).toBe(false);
    expect(relativeLuminance(sys.colors[light["base-100"]])).toBeGreaterThanOrEqual(relativeLuminance(sys.colors[light["base-200"]]));

    for (const [bg, fg] of CONTRAST_PAIRS) {
      const ratio = contrastRatio(sys.colors[light[bg]], sys.colors[light[fg]]);
      expect(ratio, `${bg}/${fg} (${light[bg]}/${light[fg]}) ratio=${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
