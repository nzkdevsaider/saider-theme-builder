import { deltaE } from "./color";
import type { Snapshot } from "./model";
import { defaultRef, SCHEMA } from "./schema";
import { nearestPrimitive, type PrimitiveSystem } from "./systems";
import { readThemes } from "./themes";

export interface MigratedToken {
  ref: string;
  value: string | number;
  delta: number;
}

export interface MigratedThemePlan {
  collectionId: string;
  name: string;
  tokens: Record<string, MigratedToken>;
}

export interface SystemMigrationPlan {
  fromSystem: string | null;
  toSystem: string;
  themes: MigratedThemePlan[];
}

export function planSystemMigration(snapshot: Snapshot, target: PrimitiveSystem): SystemMigrationPlan {
  const sysCol = snapshot.collections.find((c) => c.meta.kind === "system");
  const fromSystem = sysCol?.meta.system ?? snapshot.rootSystem ?? null;
  const themes = readThemes(snapshot).map((t): MigratedThemePlan => {
    const tokens: Record<string, MigratedToken> = {};
    for (const def of SCHEMA.tokens) {
      const cur = t.values[def.key]?.value;
      if (cur !== undefined) {
        const near = nearestPrimitive(target, def.kind, cur, deltaE);
        tokens[def.key] = { ref: near.ref, value: near.value, delta: Math.round(near.delta * 100) / 100 };
      } else {
        const fallback = defaultRef(target, def);
        tokens[def.key] = { ref: fallback.ref, value: fallback.value, delta: 0 };
      }
    }
    return { collectionId: t.collectionId, name: t.name, tokens };
  });
  return { fromSystem, toSystem: target.id, themes };
}
