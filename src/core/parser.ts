import { deltaE, isDark, parseHex } from "./color";
import { appError, fail, type AppError } from "./errors";
import { migrateValues, type MigrationOp } from "./migrations";
import type { ColorScheme } from "./model";
import { SCHEMA, SCHEMA_VERSION, type TokenDef } from "./schema";
import { getSystem, nearestPrimitive, resolveRef, type PrimitiveSystem, type TokenKind } from "./systems";

export type RowStatus = "ref" | "exact" | "snapped" | "reconverted" | "default" | "manual" | "unresolved";

export interface ImportRow {
  key: string;
  kind: TokenKind;
  input?: string | number;
  status: RowStatus;
  ref?: string;
  value?: string | number;
  delta?: number;
}

export interface ImportPlan {
  ok: boolean;
  errors: AppError[];
  name: string;
  sourceSystem: string;
  targetSystem: string;
  needsReconversion: boolean;
  schemaVersionIn: number;
  migrations: MigrationOp[];
  unknownKeys: string[];
  schemes: ColorScheme[];
  modes: Partial<Record<ColorScheme, ImportRow[]>>;
  rows: ImportRow[];
}

const RESERVED = new Set(["$saider", "name", "system", "color-scheme", "modes"]);
const RETIRED = new Set(["depth", "noise"]);
const SCHEME_ORDER: ColorScheme[] = ["light", "dark"];

export function slugify(name: string): string {
  return name
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function isColorScheme(v: unknown): v is ColorScheme {
  return v === "light" || v === "dark";
}

function toPx(input: string | number): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  const m = /^(-?\d*\.?\d+)\s*(px|rem)?$/i.exec(input.trim());
  if (!m) return null;
  return parseFloat(m[1]) * (m[2]?.toLowerCase() === "rem" ? 16 : 1);
}

function fromLiteral(target: PrimitiveSystem, def: TokenDef, literal: string | number): Omit<ImportRow, "key" | "kind" | "input"> {
  const near = nearestPrimitive(target, def.kind, literal, deltaE);
  const delta = Math.round(near.delta * 100) / 100;
  return { status: delta === 0 ? "exact" : "snapped", ref: near.ref, value: near.value, delta };
}

function resolveRow(def: TokenDef, input: unknown, target: PrimitiveSystem, source: PrimitiveSystem | null, reconvert: boolean): ImportRow {
  const base = { key: def.key, kind: def.kind };
  if (input === undefined || input === null || input === "") {
    const r = resolveRef(target, def.kind, def.default)!;
    return { ...base, status: "default", ref: r.ref, value: r.value };
  }
  if (typeof input !== "string" && typeof input !== "number") {
    return { ...base, status: "unresolved" };
  }

  if (def.kind === "color") {
    if (typeof input !== "string") return { ...base, input, status: "unresolved" };
    const hex = parseHex(input);
    if (hex) return { ...base, input, ...fromLiteral(target, def, hex) };
  } else if (typeof input === "number") {
    return { ...base, input, ...fromLiteral(target, def, input) };
  }

  const str = String(input);
  if (reconvert) {
    const src = source && resolveRef(source, def.kind, str);
    if (!src) {
      const px = def.kind !== "color" ? toPx(str) : null;
      if (px !== null) return { ...base, input, ...fromLiteral(target, def, px) };
      return { ...base, input, status: "unresolved" };
    }
    const lit = fromLiteral(target, def, src.value);
    return { ...base, input, ...lit, status: lit.status === "exact" ? "exact" : "reconverted" };
  }

  const direct = resolveRef(target, def.kind, str);
  if (direct) return { ...base, input, status: "ref", ref: direct.ref, value: direct.value };
  if (def.kind !== "color") {
    const px = toPx(str);
    if (px !== null) return { ...base, input, ...fromLiteral(target, def, px) };
  }
  return { ...base, input, status: "unresolved" };
}

function finalize(plan: ImportPlan): ImportPlan {
  const allResolved =
    plan.schemes.length > 0 &&
    plan.schemes.every((s) => {
      const rows = plan.modes[s];
      return !!rows && rows.length > 0 && rows.every((r) => r.status !== "unresolved");
    });
  return { ...plan, rows: plan.modes[plan.schemes[0]] ?? [], ok: plan.errors.length === 0 && allResolved };
}

function inferSchemeFromRows(rows: ImportRow[]): ColorScheme {
  const base = rows.find((r) => r.key === "base-100")?.value;
  return typeof base === "string" && isDark(base) ? "dark" : "light";
}

export function planImport(raw: string | Record<string, unknown>, projectSystem: string): ImportPlan {
  const empty: ImportPlan = {
    ok: false, errors: [], name: "", sourceSystem: projectSystem, targetSystem: projectSystem,
    needsReconversion: false, schemaVersionIn: SCHEMA_VERSION, migrations: [], unknownKeys: [],
    schemes: [], modes: {}, rows: [],
  };

  let data: Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed)) throw new Error();
      data = parsed;
    } catch {
      return { ...empty, errors: [appError("invalid-json", {})] };
    }
  } else data = raw;

  const target = getSystem(projectSystem);
  if (!target) return { ...empty, errors: [appError("system-unavailable", { system: projectSystem })] };

  const errors: AppError[] = [];
  const name = typeof data.name === "string" ? slugify(data.name) : "";
  if (!name) errors.push(appError("missing-name", {}));

  const rawVersion = data.$saider;
  const parsedVersion =
    rawVersion === undefined
      ? SCHEMA_VERSION
      : typeof rawVersion === "number" || (typeof rawVersion === "string" && rawVersion.trim() !== "")
        ? Number(rawVersion)
        : Number.NaN;
  const validVersion = Number.isInteger(parsedVersion) && parsedVersion >= 1;
  const version = validVersion ? parsedVersion : SCHEMA_VERSION;

  if (!validVersion) {
    errors.push(appError("invalid-schema-version", { value: String(rawVersion) }));
  }

  const sourceSystem = typeof data.system === "string" && data.system ? data.system.toLowerCase() : projectSystem;
  const reconvert = sourceSystem !== projectSystem;
  const source = getSystem(sourceSystem);
  const known = new Set(SCHEMA.tokens.map((t) => t.key));

  const unknownSet = new Set<string>();
  let appliedMigrations: MigrationOp[] = [];
  let migErrorAdded = false;

  const resolveTokenMap = (rawTokens: Record<string, unknown>): ImportRow[] => {
    const values: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawTokens)) {
      if (!RESERVED.has(k) && !RETIRED.has(k)) values[k] = v;
    }
    let migValues = values;
    if (validVersion) {
      const mig = migrateValues(values, version);
      if (!migErrorAdded) {
        if (mig.status === "newer") { errors.push(appError("schema-newer", { version, supported: SCHEMA_VERSION })); migErrorAdded = true; }
        if (mig.status === "broken-chain") { errors.push(appError("broken-migration", { version })); migErrorAdded = true; }
      }
      migValues = mig.values;
      if (appliedMigrations.length === 0) appliedMigrations = mig.applied.map((a) => a.op);
    }
    for (const k of Object.keys(migValues)) if (!known.has(k)) unknownSet.add(k);
    return SCHEMA.tokens.map((def) => resolveRow(def, migValues[def.key], target, source, reconvert));
  };

  const modes: Partial<Record<ColorScheme, ImportRow[]>> = {};
  let schemes: ColorScheme[] = [];

  if ("modes" in data && data.modes !== undefined) {
    if (!isPlainObject(data.modes)) {
      errors.push(appError("invalid-json", {}));
    } else {
      const keys = Object.keys(data.modes);
      if (keys.length === 0 || keys.some((k) => !isColorScheme(k))) {
        errors.push(appError("invalid-json", {}));
      } else {
        for (const s of SCHEME_ORDER) {
          if (!(s in data.modes)) continue;
          const entry = data.modes[s];
          if (!isPlainObject(entry)) {
            errors.push(appError("invalid-json", {}));
            continue;
          }
          schemes.push(s);
          modes[s] = resolveTokenMap(entry);
        }
      }
    }
  } else {
    const rows = resolveTokenMap(data);
    const scheme: ColorScheme = isColorScheme(data["color-scheme"]) ? data["color-scheme"] : inferSchemeFromRows(rows);
    schemes = [scheme];
    modes[scheme] = rows;
  }

  return finalize({
    ...empty, errors, name, sourceSystem, needsReconversion: reconvert, schemaVersionIn: version,
    migrations: appliedMigrations, unknownKeys: [...unknownSet], schemes, modes, rows: modes[schemes[0]] ?? [],
  });
}

export function overrideRow(plan: ImportPlan, key: string, ref: string, scheme?: ColorScheme): ImportPlan {
  const sys = getSystem(plan.targetSystem);
  if (!sys) fail("unknown-system", { system: plan.targetSystem });
  const targetScheme = scheme ?? plan.schemes[0];
  const sourceRows = targetScheme ? plan.modes[targetScheme] : undefined;
  if (!targetScheme || !sourceRows) fail("mode-missing", { scheme: String(targetScheme ?? "") });

  const row = sourceRows.find((r) => r.key === key);
  if (!row) fail("unknown-token", { key });
  const r = resolveRef(sys, row.kind, ref);
  if (!r) fail("unknown-ref", { ref, system: sys.label });

  const updatedRows = sourceRows.map((x) => (x.key === key ? { ...x, status: "manual" as const, ref: r.ref, value: r.value, delta: undefined } : x));
  const nextModes = { ...plan.modes, [targetScheme]: updatedRows };
  return finalize({ ...plan, modes: nextModes });
}

export function setPlanScheme(plan: ImportPlan, scheme: ColorScheme): ImportPlan {
  if (plan.schemes.length !== 1) return plan;
  const current = plan.schemes[0];
  if (current === scheme) return plan;
  const rows = plan.modes[current] ?? plan.rows;
  return finalize({ ...plan, schemes: [scheme], modes: { [scheme]: rows }, rows });
}

export function previewValues(rows: ImportRow[]): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}
