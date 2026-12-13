import { deltaE } from "./color";
import { nearestPrimitive, resolveRef, type PrimitiveSystem, type Resolved, type TokenKind } from "./systems";

export const SCHEMA_VERSION = 1;

export interface TokenDef {
  key: string;
  figmaName: string;
  kind: TokenKind;
  default: string | number;
  scopes: VariableScope[];
}

type VariableScope =
  | "ALL_SCOPES" | "FRAME_FILL" | "SHAPE_FILL" | "TEXT_FILL" | "STROKE_COLOR"
  | "CORNER_RADIUS" | "WIDTH_HEIGHT" | "GAP" | "STROKE_FLOAT" | "FONT_FAMILY";

export type FontKey = "font-display" | "font-sans" | "font-mono";

export interface FontTokenDef {
  key: FontKey;
  figmaName: string;
  scopes: ["FONT_FAMILY"];
}

export const FONT_TOKENS: FontTokenDef[] = [
  { key: "font-display", figmaName: "font/display", scopes: ["FONT_FAMILY"] },
  { key: "font-sans", figmaName: "font/sans", scopes: ["FONT_FAMILY"] },
  { key: "font-mono", figmaName: "font/mono", scopes: ["FONT_FAMILY"] },
];

const FILL: VariableScope[] = ["FRAME_FILL", "SHAPE_FILL", "STROKE_COLOR"];
const CONTENT: VariableScope[] = ["TEXT_FILL", "SHAPE_FILL", "STROKE_COLOR"];

const color = (key: string, def: string, content = false): TokenDef => ({
  key, figmaName: `color/${key}`, kind: "color", default: def, scopes: content ? CONTENT : FILL,
});

export const CONTRAST_PAIRS: [string, string][] = [
  ["base-100", "base-content"],
  ["base-200", "base-content"],
  ["primary", "primary-content"],
  ["secondary", "secondary-content"],
  ["accent", "accent-content"],
  ["neutral", "neutral-content"],
  ["info", "info-content"],
  ["success", "success-content"],
  ["warning", "warning-content"],
  ["error", "error-content"],
];

const BRAND: [string, string, string][] = [
  ["primary", "#2563eb", "#ffffff"],
  ["secondary", "#7c3aed", "#ffffff"],
  ["accent", "#2dd4bf", "#042f2e"],
  ["neutral", "#1f2937", "#f9fafb"],
  ["info", "#0ea5e9", "#082f49"],
  ["success", "#15803d", "#f0fdf4"],
  ["warning", "#fbbf24", "#451a03"],
  ["error", "#b91c1c", "#fef2f2"],
];

export const SCHEMA = {
  version: SCHEMA_VERSION,
  tokens: [
    color("base-100", "#ffffff"),
    color("base-200", "#f3f4f6"),
    color("base-300", "#e5e7eb"),
    color("base-content", "#111827", true),
    ...BRAND.flatMap(([k, bg, fg]) => [color(k, bg), color(`${k}-content`, fg, true)]),
    { key: "radius-selector", figmaName: "radius/selector", kind: "radius", default: 8, scopes: ["CORNER_RADIUS"] },
    { key: "radius-field", figmaName: "radius/field", kind: "radius", default: 4, scopes: ["CORNER_RADIUS"] },
    { key: "radius-box", figmaName: "radius/box", kind: "radius", default: 8, scopes: ["CORNER_RADIUS"] },
    { key: "size-selector", figmaName: "size/selector", kind: "size", default: 4, scopes: ["WIDTH_HEIGHT", "GAP"] },
    { key: "size-field", figmaName: "size/field", kind: "size", default: 4, scopes: ["WIDTH_HEIGHT", "GAP"] },
    { key: "border", figmaName: "border", kind: "size", default: 1, scopes: ["STROKE_FLOAT"] },
  ] as TokenDef[],
};

export function defaultRef(sys: PrimitiveSystem, def: TokenDef): Resolved {
  const override = sys.defaults?.[def.key];
  if (override) {
    const resolved = resolveRef(sys, def.kind, override);
    if (resolved) return resolved;
  }
  const near = nearestPrimitive(sys, def.kind, def.default, deltaE);
  return { ref: near.ref, value: near.value };
}

export function tokenByKey(key: string): TokenDef | undefined {
  return SCHEMA.tokens.find((t) => t.key === key);
}

export function tokenByFigmaName(name: string): TokenDef | undefined {
  return SCHEMA.tokens.find((t) => t.figmaName === name);
}

export function fontByKey(key: string): FontTokenDef | undefined {
  return FONT_TOKENS.find((f) => f.key === key);
}

export function fontByFigmaName(name: string): FontTokenDef | undefined {
  return FONT_TOKENS.find((f) => f.figmaName === name);
}

export function figmaNameOf(key: string): string {
  const known = tokenByKey(key);
  if (known) return known.figmaName;
  const m = /^(radius|size)-(.+)$/.exec(key);
  if (m) return `${m[1]}/${m[2]}`;
  return key === "border" ? "border" : `color/${key}`;
}
