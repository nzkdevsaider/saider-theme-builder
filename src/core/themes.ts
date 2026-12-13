import { isDark } from "./color";
import type { CollectionSnap, ColorScheme, Snapshot, VarSnap } from "./model";
import { FONT_TOKENS, SCHEMA, SCHEMA_VERSION, type FontKey } from "./schema";
import { getSystem, parsePrimitiveVarName, scaleOf, type PrimitiveSystem } from "./systems";

export interface ThemeValue {
  ref?: string;
  value?: string | number;
  raw?: string;
}

export interface ThemeInfo {
  collectionId: string;
  name: string;
  isDefault: boolean;
  schemaVersion: number;
  readOnly: boolean;
  scheme: ColorScheme;
  values: Record<string, ThemeValue>;
  prefersDark: boolean;
  depth: 0 | 1;
  noise: 0 | 1;
  fonts: Partial<Record<FontKey, string>>;
}

function readValues(vars: VarSnap[], s: Snapshot, sys: PrimitiveSystem | null, inSystem: Set<string>): Record<string, ThemeValue> {
  const values: Record<string, ThemeValue> = {};
  for (const def of SCHEMA.tokens) {
    const v = vars.find((x) => x.name === def.figmaName);
    if (!v) continue;
    const raw = v.rawValue;
    if (v.value.kind === "literal" && typeof v.value.value !== "boolean") {
      values[def.key] = raw ? { value: v.value.value, raw } : { value: v.value.value };
    } else if (v.value.kind === "alias" && inSystem.has(v.value.targetId)) {
      const target = s.variables[v.value.targetId];
      const p = target && parsePrimitiveVarName(target.name);
      if (p && sys && p.kind === def.kind) {
        values[def.key] = raw ? { ref: p.ref, value: scaleOf(sys, p.kind)[p.ref], raw } : { ref: p.ref, value: scaleOf(sys, p.kind)[p.ref] };
      }
    }
  }
  return values;
}

function readFonts(vars: VarSnap[]): Partial<Record<FontKey, string>> {
  const fonts: Partial<Record<FontKey, string>> = {};
  for (const def of FONT_TOKENS) {
    const v = vars.find((x) => x.name === def.figmaName);
    if (v && v.value.kind === "literal" && typeof v.value.value === "string" && v.value.value.trim()) {
      fonts[def.key] = v.value.value.trim();
    }
  }
  return fonts;
}

export function resolveThemeScheme(c: CollectionSnap, values: Record<string, ThemeValue>): ColorScheme {
  if (c.meta.colorScheme === "light" || c.meta.colorScheme === "dark") return c.meta.colorScheme;
  const legacyModes = (c.meta as { modes?: Partial<Record<ColorScheme, string>> }).modes;
  if (legacyModes?.dark && !legacyModes?.light) return "dark";
  if (legacyModes?.light && !legacyModes?.dark) return "light";
  const base = values["base-100"]?.value;
  return typeof base === "string" && isDark(base) ? "dark" : "light";
}

export function readThemes(s: Snapshot): ThemeInfo[] {
  const sysCol = s.collections.find((c) => c.meta.kind === "system");
  const sys = getSystem(sysCol?.meta.system ?? s.rootSystem);
  const inSystem = new Set(sysCol?.variableIds ?? []);

  return s.collections
    .filter((c) => c.meta.kind === "theme")
    .map((c) => {
      const vars = c.variableIds.map((id) => s.variables[id]).filter(Boolean) as VarSnap[];
      const values = readValues(vars, s, sys, inSystem);
      const version = c.meta.schemaVersion ?? 1;
      return {
        collectionId: c.id,
        name: c.meta.theme ?? c.name,
        isDefault: !!c.meta.isDefault,
        schemaVersion: version,
        readOnly: version > SCHEMA_VERSION,
        scheme: resolveThemeScheme(c, values),
        values,
        prefersDark: !!c.meta.prefersDark,
        depth: (c.meta.depth === 1 ? 1 : 0) as 0 | 1,
        noise: (c.meta.noise === 1 ? 1 : 0) as 0 | 1,
        fonts: readFonts(vars),
      };
    })
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}
