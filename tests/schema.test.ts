import { describe, it, expect } from "vitest";
import { defaultRef, SCHEMA, SCHEMA_VERSION, tokenByKey, tokenByFigmaName } from "../src/core/schema";
import { getSystem, resolveRef, primitiveVarName, parsePrimitiveVarName, type PrimitiveSystem } from "../src/core/systems";

describe("SCHEMA v1", () => {
  it("defines 26 tokens with unique keys", () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(SCHEMA.tokens).toHaveLength(26);
    expect(new Set(SCHEMA.tokens.map((t) => t.key)).size).toBe(26);
  });
  it("maps JSON keys to Figma variable names", () => {
    expect(tokenByKey("primary-content")?.figmaName).toBe("color/primary-content");
    expect(tokenByKey("radius-field")?.figmaName).toBe("radius/field");
    expect(tokenByKey("border")?.figmaName).toBe("border");
    expect(tokenByFigmaName("size/selector")?.key).toBe("size-selector");
  });
  it("every default resolves to a valid primitive in tailwind and in any custom system", () => {
    const sys = getSystem("tailwind")!;
    for (const t of SCHEMA.tokens) {
      const r = defaultRef(sys, t);
      expect(r.ref, t.key).toBeTruthy();
      expect(resolveRef(sys, t.kind, r.ref), t.key).not.toBeNull();
    }

    const customSys: PrimitiveSystem = {
      id: "custom",
      label: "Custom",
      version: 1,
      colors: { "paper": "#ffffff", "ink": "#111827", "brand-main": "#2563eb", "muted-bg": "#f3f4f6" },
      radius: { "r-sm": 4, "r-md": 8 },
      spacing: { "sp-px": 1, "sp-1": 4 },
    };
    for (const t of SCHEMA.tokens) {
      const r = defaultRef(customSys, t);
      expect(resolveRef(customSys, t.kind, r.ref), t.key).not.toBeNull();
    }
    expect(defaultRef(customSys, tokenByKey("base-100")!).ref).toBe("paper");
    expect(defaultRef(customSys, tokenByKey("primary")!).ref).toBe("brand-main");
    expect(defaultRef(customSys, tokenByKey("radius-box")!).ref).toBe("r-md");
    expect(defaultRef(customSys, tokenByKey("border")!).ref).toBe("sp-px");
  });
});

describe("tailwind system", () => {
  const sys = getSystem("tailwind")!;
  it("resolves references per scale kind", () => {
    expect(resolveRef(sys, "color", "sky-600")).toEqual({ ref: "sky-600", value: "#0284c7" });
    expect(resolveRef(sys, "radius", "lg")).toEqual({ ref: "lg", value: 8 });
    expect(resolveRef(sys, "size", "1.5")).toEqual({ ref: "1.5", value: 6 });
    expect(resolveRef(sys, "size", "px")).toEqual({ ref: "px", value: 1 });
  });
  it("accepts lenient aliases", () => {
    expect(resolveRef(sys, "radius", "rounded-lg")?.ref).toBe("lg");
    expect(resolveRef(sys, "radius", "rounded")?.ref).toBe("default");
    expect(resolveRef(sys, "color", "Sky-600")?.ref).toBe("sky-600");
    expect(resolveRef(sys, "size", "1_5")?.ref).toBe("1.5");
  });
  it("returns null for unknown references", () => {
    expect(resolveRef(sys, "color", "sky-650")).toBeNull();
    expect(resolveRef(sys, "radius", "huge")).toBeNull();
  });
  it("round-trips between a reference and a Figma variable name", () => {
    expect(primitiveVarName("color", "sky-600")).toBe("color/sky/600");
    expect(primitiveVarName("color", "white")).toBe("color/white");
    expect(primitiveVarName("size", "1.5")).toBe("spacing/1_5");
    expect(primitiveVarName("radius", "lg")).toBe("radius/lg");
    expect(parsePrimitiveVarName("color/sky/600")).toEqual({ kind: "color", ref: "sky-600" });
    expect(parsePrimitiveVarName("spacing/1_5")).toEqual({ kind: "size", ref: "1.5" });
    expect(parsePrimitiveVarName("screen/md")).toBeNull();
  });
});
