import { describe, it, expect } from "vitest";
import { planImport } from "../src/core/parser";

const presets = (import.meta as unknown as {
  glob: (pattern: string, opts: { query: string; import: string; eager: boolean }) => Record<string, string>;
}).glob("../themes/*.saider.json", { query: "?raw", import: "default", eager: true });

const entries = Object.entries(presets).sort(([a], [b]) => a.localeCompare(b));

describe("local theme presets", () => {
  it.skipIf(entries.length === 0)("every preset in themes/*.saider.json parses cleanly against tailwind", () => {
    for (const [file, raw] of entries) {
      const plan = planImport(raw, "tailwind");
      expect(plan.ok, `${file} failed: ${JSON.stringify(plan.errors)}`).toBe(true);
      expect(plan.rows.every((r) => r.status !== "unresolved"), `${file} has unresolved rows`).toBe(true);
    }
  });
});
