import { figmaRgbToHex, hexToFigmaRgb } from "../core/color";
import type { Fix } from "../core/doctor";
import { fail, toAppError } from "../core/errors";
import { collapseOps } from "../core/migrations";
import { modeLabel, systemCollectionName, themeCollectionName, type CollectionMeta, type ColorScheme, type Snapshot, type VarType, type VarValue } from "../core/model";
import { slugify, type ImportPlan } from "../core/parser";
import { figmaNameOf, FONT_TOKENS, SCHEMA, SCHEMA_VERSION, tokenByKey, type FontKey, type TokenDef } from "../core/schema";
import { getSystem, primitiveVarName, resolveRef, scaleOf, type PrimitiveSystem, type TokenKind } from "../core/systems";
import { planSystemMigration } from "../core/system-migration";
import type { FixReport } from "./messages";

const META_KEY = "saider";
const RAW_KEY = "saider.raw";
const ROOT_SYSTEM_KEY = "saider.system";

export interface FigmaLike {
  variables: Pick<PluginAPI["variables"],
    "getLocalVariableCollectionsAsync" | "getLocalVariablesAsync" | "getVariableByIdAsync" |
    "getVariableCollectionByIdAsync" | "createVariableCollection" | "createVariable" | "createVariableAlias">;
  root: Pick<DocumentNode, "getPluginData" | "setPluginData">;
  commitUndo(): void;
}

const readMeta = (c: VariableCollection): CollectionMeta => {
  try { return JSON.parse(c.getPluginData(META_KEY) || "{}"); } catch { return {}; }
};
const writeMeta = (c: VariableCollection, meta: CollectionMeta) => c.setPluginData(META_KEY, JSON.stringify(meta));
const readRaw = (v: Variable): string | undefined => {
  const raw = v.getPluginData(RAW_KEY);
  return raw || undefined;
};
const writeRaw = (v: Variable, raw: string | undefined) => v.setPluginData(RAW_KEY, raw ?? "");
const typeOf = (kind: TokenKind): VariableResolvedDataType => (kind === "color" ? "COLOR" : "FLOAT");

function toVarValue(raw: VariableValue | undefined): VarValue {
  if (raw === undefined) return { kind: "none" };
  if (typeof raw === "object" && raw !== null && "type" in raw && raw.type === "VARIABLE_ALIAS") return { kind: "alias", targetId: raw.id };
  if (typeof raw === "object" && raw !== null && "r" in raw) return { kind: "literal", value: figmaRgbToHex(raw) };
  return { kind: "literal", value: raw as string | number | boolean };
}

export class Repository {
  constructor(private api: FigmaLike) {}

  async snapshot(): Promise<Snapshot> {
    const cols = await this.api.variables.getLocalVariableCollectionsAsync();
    const vars = await this.api.variables.getLocalVariablesAsync();
    const firstMode = new Map(cols.map((c) => [c.id, c.modes[0]?.modeId]));
    const variables: Snapshot["variables"] = {};
    for (const v of vars) {
      const mode = firstMode.get(v.variableCollectionId);
      const rawValue = readRaw(v);
      variables[v.id] = {
        id: v.id, name: v.name, collectionId: v.variableCollectionId, type: v.resolvedType as VarType,
        scopes: [...v.scopes], value: toVarValue(mode ? v.valuesByMode[mode] : undefined),
        ...(rawValue ? { rawValue } : {}),
      };
    }
    return {
      rootSystem: this.api.root.getPluginData(ROOT_SYSTEM_KEY) || null,
      collections: cols.map((c) => ({
        id: c.id, name: c.name, modes: c.modes.map((m) => ({ ...m })), meta: readMeta(c), variableIds: [...c.variableIds],
      })),
      variables,
    };
  }

  private async systemCollection(): Promise<{ col: VariableCollection; sys: PrimitiveSystem } | null> {
    const cols = await this.api.variables.getLocalVariableCollectionsAsync();
    for (const c of cols) {
      const meta = readMeta(c);
      if (meta.kind === "system") {
        const sys = getSystem(meta.system);
        if (sys) return { col: c, sys };
      }
    }
    return null;
  }

  private async themeCollections(): Promise<VariableCollection[]> {
    return (await this.api.variables.getLocalVariableCollectionsAsync()).filter((c) => readMeta(c).kind === "theme");
  }

  private async varsOf(col: VariableCollection): Promise<Variable[]> {
    return (await this.api.variables.getLocalVariablesAsync()).filter((v) => v.variableCollectionId === col.id);
  }

  private async loadPrimitives(): Promise<{ sys: PrimitiveSystem; byName: Map<string, Variable> }> {
    const s = await this.systemCollection();
    if (!s) fail("no-system", {});
    const vars = await this.varsOf(s.col);
    return { sys: s.sys, byName: new Map(vars.map((v) => [v.name, v])) };
  }

  private resolvePrimitive(index: { sys: PrimitiveSystem; byName: Map<string, Variable> }, kind: TokenKind, ref: string): Variable {
    if (!resolveRef(index.sys, kind, ref)) fail("unknown-ref", { ref, system: index.sys.label });
    const name = primitiveVarName(kind, ref);
    const v = index.byName.get(name);
    if (!v) fail("missing-primitive", { name });
    return v;
  }

  private async collection(id: string): Promise<VariableCollection> {
    const c = await this.api.variables.getVariableCollectionByIdAsync(id);
    if (!c) fail("collection-gone", {});
    return c;
  }

  private async variable(id: string): Promise<Variable> {
    const v = await this.api.variables.getVariableByIdAsync(id);
    if (!v) fail("variable-gone", {});
    return v;
  }

  private async installSystemCore(systemId: string): Promise<void> {
    const sys = getSystem(systemId);
    if (!sys) fail("unknown-system", { system: systemId });
    const existing = await this.systemCollection();
    if (existing) fail("system-exists", { system: existing.sys.label });
    const col = this.api.variables.createVariableCollection(systemCollectionName(sys.label));
    col.renameMode(col.modes[0].modeId, sys.label);
    writeMeta(col, { kind: "system", system: sys.id, systemVersion: sys.version });
    await this.syncPrimitives(col, sys);
    this.api.root.setPluginData(ROOT_SYSTEM_KEY, sys.id);
  }

  async installSystem(systemId: string): Promise<void> {
    await this.installSystemCore(systemId);
    this.api.commitUndo();
  }

  async migrateSystem(targetSystemId: string, targetOverride?: PrimitiveSystem): Promise<void> {
    const target = targetOverride ?? getSystem(targetSystemId);
    if (!target) fail("unknown-system", { system: targetSystemId });
    const current = await this.systemCollection();
    if (!current) fail("no-system", {});
    if (current.sys.id === target.id) fail("system-exists", { system: target.label });

    const plan = planSystemMigration(await this.snapshot(), target);
    const newCol = this.api.variables.createVariableCollection(systemCollectionName(target.label));
    newCol.renameMode(newCol.modes[0].modeId, target.label);
    writeMeta(newCol, { kind: "system", system: target.id, systemVersion: target.version });
    await this.syncPrimitives(newCol, target);

    const newPrims = { sys: target, byName: new Map((await this.varsOf(newCol)).map((v) => [v.name, v])) };

    for (const theme of plan.themes) {
      const col = await this.collection(theme.collectionId);
      const varsByName = new Map((await this.varsOf(col)).map((v) => [v.name, v]));

      for (const def of SCHEMA.tokens) {
        const entry = theme.tokens[def.key];
        if (!entry) continue;
        const primVar = this.resolvePrimitive(newPrims, def.kind, entry.ref);
        const v = this.writeTokenWithTarget(col, def, primVar, varsByName.get(def.figmaName));
        writeRaw(v, undefined);
        varsByName.set(def.figmaName, v);
      }
      writeMeta(col, { ...readMeta(col), system: target.id });
    }

    this.api.root.setPluginData(ROOT_SYSTEM_KEY, target.id);
    current.col.remove();
    this.api.commitUndo();
  }

  private async syncPrimitives(col: VariableCollection, sys: PrimitiveSystem): Promise<void> {
    const mode = col.modes[0].modeId;
    const byName = new Map((await this.varsOf(col)).map((v) => [v.name, v]));
    for (const kind of ["color", "radius", "size"] as TokenKind[]) {
      for (const [ref, val] of Object.entries(scaleOf(sys, kind))) {
        const name = primitiveVarName(kind, ref);
        let v = byName.get(name);
        if (v && v.resolvedType !== typeOf(kind)) { v.remove(); v = undefined; }
        if (!v) v = this.api.variables.createVariable(name, col, typeOf(kind));
        v.setValueForMode(mode, kind === "color" ? hexToFigmaRgb(String(val)) : Number(val));
        v.scopes = [];
      }
    }
  }

  private async assertNameFree(name: string, exceptId?: string) {
    for (const c of await this.themeCollections()) {
      if (c.id !== exceptId && readMeta(c).theme === name) fail("theme-exists", { name });
    }
  }

  private writeTokenWithTarget(col: VariableCollection, def: TokenDef, target: Variable, existing?: Variable): Variable {
    const v = existing ?? this.api.variables.createVariable(def.figmaName, col, typeOf(def.kind));
    v.setValueForMode(col.modes[0].modeId, this.api.variables.createVariableAlias(target));
    v.scopes = [...def.scopes] as VariableScope[];
    return v;
  }

  async createTheme(plan: ImportPlan): Promise<string> {
    if (!plan.ok || !plan.rows.length) fail("plan-invalid", {});
    const prims = await this.loadPrimitives();
    if (prims.sys.id !== plan.targetSystem) fail("plan-system-mismatch", { plan: plan.targetSystem, project: prims.sys.id });
    await this.assertNameFree(plan.name);

    type PlannedEntry = { def: TokenDef; target?: Variable; literal?: VariableValue; raw?: string };
    const entries: PlannedEntry[] = [];
    for (const row of plan.rows) {
      const def = tokenByKey(row.key);
      if (!def) fail("unknown-token", { key: row.key });
      if (row.ref) {
        entries.push({ def, target: this.resolvePrimitive(prims, def.kind, row.ref), raw: row.raw });
      } else if (row.status === "custom" && row.value !== undefined) {
        const literal: VariableValue = def.kind === "color" ? hexToFigmaRgb(String(row.value)) : Number(row.value);
        entries.push({ def, literal, raw: row.raw ?? String(row.value) });
      } else {
        fail("plan-invalid", {});
      }
    }

    const hasDefault = (await this.themeCollections()).some((c) => readMeta(c).isDefault);
    const col = this.api.variables.createVariableCollection(themeCollectionName(plan.name));
    const modeId = col.modes[0].modeId;
    col.renameMode(modeId, modeLabel(plan.scheme));

    writeMeta(col, {
      kind: "theme",
      theme: plan.name,
      system: prims.sys.id,
      schemaVersion: SCHEMA_VERSION,
      isDefault: !hasDefault,
      colorScheme: plan.scheme,
      prefersDark: !!plan.prefersDark,
      depth: plan.depth === 1 ? 1 : 0,
      noise: plan.noise === 1 ? 1 : 0,
    });

    for (const entry of entries) {
      const v = this.api.variables.createVariable(entry.def.figmaName, col, typeOf(entry.def.kind));
      v.setValueForMode(modeId, entry.target ? this.api.variables.createVariableAlias(entry.target) : entry.literal!);
      if (entry.raw !== undefined) writeRaw(v, entry.raw);
      v.scopes = [...entry.def.scopes] as VariableScope[];
    }

    for (const fontDef of FONT_TOKENS) {
      const fontVal = plan.fonts?.[fontDef.key];
      if (!fontVal) continue;
      const v = this.api.variables.createVariable(fontDef.figmaName, col, "STRING");
      v.setValueForMode(modeId, fontVal);
      v.scopes = [...fontDef.scopes] as VariableScope[];
    }

    this.api.commitUndo();
    return col.id;
  }

  private async editableTheme(id: string): Promise<VariableCollection> {
    const col = await this.collection(id);
    const meta = readMeta(col);
    if (meta.kind !== "theme") fail("not-managed", {});
    if ((meta.schemaVersion ?? 1) > SCHEMA_VERSION) fail("theme-newer", {});
    return col;
  }

  async updateTheme(id: string, values: Record<string, string>): Promise<void> {
    const col = await this.editableTheme(id);
    const prims = await this.loadPrimitives();
    const varsByName = new Map((await this.varsOf(col)).map((v) => [v.name, v]));

    const resolved: { def: TokenDef; target: Variable; existing?: Variable }[] = [];
    for (const [key, ref] of Object.entries(values)) {
      const def = tokenByKey(key);
      if (!def) fail("unknown-token", { key });
      resolved.push({ def, target: this.resolvePrimitive(prims, def.kind, ref), existing: varsByName.get(def.figmaName) });
    }

    for (const { def, target, existing } of resolved) {
      const v = this.writeTokenWithTarget(col, def, target, existing);
      writeRaw(v, undefined);
    }
    this.api.commitUndo();
  }

  async updateThemeMeta(
    id: string,
    patch: { prefersDark?: boolean; depth?: 0 | 1; noise?: 0 | 1; fonts?: Partial<Record<FontKey, string>> },
  ): Promise<void> {
    const col = await this.editableTheme(id);
    const meta = readMeta(col);
    writeMeta(col, {
      ...meta,
      ...(patch.prefersDark !== undefined ? { prefersDark: patch.prefersDark } : {}),
      ...(patch.depth !== undefined ? { depth: patch.depth } : {}),
      ...(patch.noise !== undefined ? { noise: patch.noise } : {}),
    });

    if (patch.fonts) {
      const varsByName = new Map((await this.varsOf(col)).map((v) => [v.name, v]));
      const modeId = col.modes[0].modeId;
      for (const fontDef of FONT_TOKENS) {
        if (!(fontDef.key in patch.fonts)) continue;
        const val = (patch.fonts[fontDef.key] ?? "").trim();
        const existing = varsByName.get(fontDef.figmaName);
        if (!val) {
          existing?.remove();
        } else {
          const v = existing ?? this.api.variables.createVariable(fontDef.figmaName, col, "STRING");
          v.setValueForMode(modeId, val);
          v.scopes = [...fontDef.scopes] as VariableScope[];
        }
      }
    }
    this.api.commitUndo();
  }

  async setThemeScheme(id: string, scheme: ColorScheme): Promise<void> {
    const col = await this.editableTheme(id);
    const meta = readMeta(col);
    col.renameMode(col.modes[0].modeId, modeLabel(scheme));
    writeMeta(col, { ...meta, colorScheme: scheme });
    if (meta.colorScheme === scheme) return;
    this.api.commitUndo();
  }

  private async renameThemeCore(id: string, rawName: string): Promise<void> {
    const name = slugify(rawName);
    if (!name) fail("empty-name", {});
    const col = await this.editableTheme(id);
    await this.assertNameFree(name, id);
    col.name = themeCollectionName(name);
    writeMeta(col, { ...readMeta(col), theme: name });
  }

  async renameTheme(id: string, rawName: string): Promise<void> {
    await this.renameThemeCore(id, rawName);
    this.api.commitUndo();
  }

  private async setDefaultCore(id: string): Promise<void> {
    await this.editableTheme(id);
    for (const c of await this.themeCollections()) writeMeta(c, { ...readMeta(c), isDefault: c.id === id });
  }

  async setDefault(id: string): Promise<void> {
    await this.setDefaultCore(id);
    this.api.commitUndo();
  }

  async deleteTheme(id: string): Promise<void> {
    const col = await this.editableTheme(id);
    const wasDefault = !!readMeta(col).isDefault;
    col.remove();
    if (wasDefault) {
      const next = (await this.themeCollections()).sort((a, b) => a.name.localeCompare(b.name))[0];
      if (next) writeMeta(next, { ...readMeta(next), isDefault: true });
    }
    this.api.commitUndo();
  }

  private async applyFixCore(
    fix: Fix,
    getPrims: () => Promise<{ sys: PrimitiveSystem; byName: Map<string, Variable> }>,
    invalidatePrims: () => void,
  ): Promise<void> {
    switch (fix.type) {
      case "install-system":
        await this.installSystemCore(fix.system);
        invalidatePrims();
        break;
      case "repair-system": {
        const s = await this.systemCollection();
        if (!s) fail("no-system", {});
        await this.syncPrimitives(s.col, s.sys);
        invalidatePrims();
        break;
      }
      case "set-root-system":
        this.api.root.setPluginData(ROOT_SYSTEM_KEY, fix.system);
        break;
      case "create-token": {
        const def = tokenByKey(fix.key);
        if (!def) fail("unknown-token", { key: fix.key });
        const target = this.resolvePrimitive(await getPrims(), def.kind, fix.ref);
        this.writeTokenWithTarget(await this.collection(fix.collectionId), def, target);
        break;
      }
      case "relink": {
        const v = await this.variable(fix.variableId);
        const col = await this.collection(v.variableCollectionId);
        const target = this.resolvePrimitive(await getPrims(), fix.kind, fix.ref);
        v.setValueForMode(col.modes[0].modeId, this.api.variables.createVariableAlias(target));
        writeRaw(v, undefined);
        break;
      }
      case "rename-var":
        (await this.variable(fix.variableId)).name = fix.name;
        break;
      case "set-scopes":
        (await this.variable(fix.variableId)).scopes = fix.scopes as VariableScope[];
        break;
      case "delete-var":
        (await this.variable(fix.variableId)).remove();
        break;
      case "recreate-token": {
        const def = tokenByKey(fix.key);
        if (!def) fail("unknown-token", { key: fix.key });
        const target = this.resolvePrimitive(await getPrims(), def.kind, fix.ref);
        const col = await this.collection(fix.collectionId);
        (await this.variable(fix.variableId)).remove();
        this.writeTokenWithTarget(col, def, target);
        break;
      }
      case "rename-mode":
        (await this.collection(fix.collectionId)).renameMode(fix.modeId, fix.name);
        break;
      case "remove-mode":
        (await this.collection(fix.collectionId)).removeMode(fix.modeId);
        break;
      case "rename-theme":
        await this.renameThemeCore(fix.collectionId, fix.name);
        break;
      case "adopt-theme": {
        const name = slugify(fix.name);
        if (!name) fail("empty-name", {});
        const col = await this.collection(fix.collectionId);
        await this.assertNameFree(name, fix.collectionId);
        const hasDefault = (await this.themeCollections()).some((c) => readMeta(c).isDefault);
        writeMeta(col, { kind: "theme", theme: name, system: fix.system, schemaVersion: SCHEMA_VERSION, isDefault: !hasDefault });
        break;
      }
      case "migrate-theme":
        await this.migrateTheme(fix.collectionId, fix.from, getPrims);
        break;
      case "set-default":
        await this.setDefaultCore(fix.collectionId);
        break;
    }
  }

  async applyFix(fix: Fix): Promise<void> {
    let cached: { sys: PrimitiveSystem; byName: Map<string, Variable> } | null = null;
    await this.applyFixCore(fix, async () => (cached ??= await this.loadPrimitives()), () => { cached = null; });
    this.api.commitUndo();
  }

  async applyFixes(fixes: Fix[]): Promise<FixReport> {
    const report: FixReport = { done: 0, failed: [] };
    let cached: { sys: PrimitiveSystem; byName: Map<string, Variable> } | null = null;
    const getPrims = async () => (cached ??= await this.loadPrimitives());
    const invalidate = () => { cached = null; };
    for (const fix of fixes) {
      try {
        await this.applyFixCore(fix, getPrims, invalidate);
        report.done++;
      } catch (e) {
        report.failed.push(toAppError(e));
      }
    }
    if (report.done > 0) this.api.commitUndo();
    return report;
  }

  private async migrateTheme(
    id: string,
    from: number,
    getPrims: () => Promise<{ sys: PrimitiveSystem; byName: Map<string, Variable> }>,
  ): Promise<void> {
    const col = await this.collection(id);
    const find = async (key: string) => (await this.varsOf(col)).find((v) => v.name === figmaNameOf(key));
    for (const op of collapseOps(from)) {
      if (op.op === "rename") {
        const v = await find(op.from);
        if (v && !(await find(op.to))) v.name = figmaNameOf(op.to);
      } else if (op.op === "remove") {
        (await find(op.token))?.remove();
      } else if (!(await find(op.token))) {
        const def = tokenByKey(op.token);
        if (!def) continue;
        if ("ref" in op.default) {
          const target = this.resolvePrimitive(await getPrims(), def.kind, op.default.ref);
          this.writeTokenWithTarget(col, def, target);
        } else {
          const src = await find(op.default.copyFrom);
          const value = src?.valuesByMode[col.modes[0].modeId];
          const v = this.api.variables.createVariable(def.figmaName, col, typeOf(def.kind));
          if (value !== undefined) v.setValueForMode(col.modes[0].modeId, value);
          v.scopes = [...def.scopes] as VariableScope[];
        }
      }
    }
    writeMeta(col, { ...readMeta(col), schemaVersion: SCHEMA_VERSION });
  }
}
