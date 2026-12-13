import { isDark } from "./color";
import type { CollectionSnap, ColorScheme, Snapshot, VarSnap, VarValue } from "./model";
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
  schemes: ColorScheme[];
  modes: Partial<Record<ColorScheme, Record<string, ThemeValue>>>;
  values: Record<string, ThemeValue>;
  prefersDark: boolean;
  depth: 0 | 1;
  noise: 0 | 1;
  fonts: Partial<Record<FontKey, string>>;
}

const SCHEME_ORDER: ColorScheme[] = ["light", "dark"];

export function varValueForMode(v: VarSnap, modeId?: string): VarValue {
  if (modeId && v.valuesByMode && modeId in v.valuesByMode) return v.valuesByMode[modeId];
  return v.value;
}

export function varRawForMode(v: VarSnap, modeId?: string): string | undefined {
  if (modeId && v.rawByMode && modeId in v.rawByMode) return v.rawByMode[modeId];
  return v.rawValue;
}

function readModeValues(
  vars: VarSnap[],
  modeId: string | undefined,
  s: Snapshot,
  sys: PrimitiveSystem | null,
  inSystem: Set<string>,
): Record<string, ThemeValue> {
  const values: Record<string, ThemeValue> = {};
  for (const def of SCHEMA.tokens) {
    const v = vars.find((x) => x.name === def.figmaName);
    if (!v) continue;
    const val = varValueForMode(v, modeId);
    const raw = varRawForMode(v, modeId);
    if (val.kind === "literal" && typeof val.value !== "boolean") {
      values[def.key] = raw ? { value: val.value, raw } : { value: val.value };
    } else if (val.kind === "alias" && inSystem.has(val.targetId)) {
      const target = s.variables[val.targetId];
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

export function resolveCollectionModes(
  c: CollectionSnap,
  vars: VarSnap[],
  s: Snapshot,
  sys: PrimitiveSystem | null,
  inSystem: Set<string>,
): { scheme: ColorScheme; modeId: string }[] {
  const existing = new Set(c.modes.map((m) => m.modeId));
  const out: { scheme: ColorScheme; modeId: string }[] = [];
  if (c.meta.modes) {
    for (const scheme of SCHEME_ORDER) {
      const id = c.meta.modes[scheme];
      if (id && existing.has(id)) out.push({ scheme, modeId: id });
    }
  }
  if (out.length > 0) return out;
  const first = c.modes[0];
  if (!first) return [];
  const vals = readModeValues(vars, first.modeId, s, sys, inSystem);
  const base = vals["base-100"]?.value;
  const inferred: ColorScheme = typeof base === "string" && isDark(base) ? "dark" : "light";
  return [{ scheme: inferred, modeId: first.modeId }];
}

export function readThemes(s: Snapshot): ThemeInfo[] {
  const sysCol = s.collections.find((c) => c.meta.kind === "system");
  const sys = getSystem(sysCol?.meta.system ?? s.rootSystem);
  const inSystem = new Set(sysCol?.variableIds ?? []);

  return s.collections
    .filter((c) => c.meta.kind === "theme")
    .map((c) => {
      const vars = c.variableIds.map((id) => s.variables[id]).filter(Boolean) as VarSnap[];
      const modeEntries = resolveCollectionModes(c, vars, s, sys, inSystem);
      const modes: Partial<Record<ColorScheme, Record<string, ThemeValue>>> = {};
      const schemes: ColorScheme[] = [];
      for (const { scheme, modeId } of modeEntries) {
        schemes.push(scheme);
        modes[scheme] = readModeValues(vars, modeId, s, sys, inSystem);
      }
      const primary = schemes[0];
      const values = (primary ? modes[primary] : undefined) ?? readModeValues(vars, c.modes[0]?.modeId, s, sys, inSystem);
      const version = c.meta.schemaVersion ?? 1;
      return {
        collectionId: c.id,
        name: c.meta.theme ?? c.name,
        isDefault: !!c.meta.isDefault,
        schemaVersion: version,
        readOnly: version > SCHEMA_VERSION,
        schemes: schemes.length ? schemes : (["light"] as ColorScheme[]),
        modes,
        values,
        prefersDark: !!c.meta.prefersDark,
        depth: (c.meta.depth === 1 ? 1 : 0) as 0 | 1,
        noise: (c.meta.noise === 1 ? 1 : 0) as 0 | 1,
        fonts: readFonts(vars),
      };
    })
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}
