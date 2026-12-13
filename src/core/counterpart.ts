import { contrastRatio, isDark } from "./color";
import type { ColorScheme } from "./model";
import { CONTRAST_PAIRS, SCHEMA } from "./schema";
import { resolveRef, type PrimitiveSystem } from "./systems";

const INVERT_SHADE: Record<number, number> = {
  50: 950,
  100: 900,
  200: 800,
  300: 700,
  400: 600,
  500: 500,
  600: 400,
  700: 300,
  800: 200,
  900: 100,
  950: 50,
};

function parseRef(ref: string): { family: string; shade: number } | null {
  const m = /^(.+)-(\d+)$/.exec(ref);
  return m ? { family: m[1], shade: Number(m[2]) } : null;
}

function pickInFamily(sys: PrimitiveSystem, family: string, shade: number, fallback: string): string {
  const candidate = `${family}-${shade}`;
  if (candidate in sys.colors) return candidate;
  return fallback in sys.colors ? fallback : Object.keys(sys.colors)[0];
}

function invertColorRef(sys: PrimitiveSystem, ref: string, neutralFamily: string, target: ColorScheme): string {
  if (ref === "white") return target === "dark" ? pickInFamily(sys, neutralFamily, 950, "black") : "white";
  if (ref === "black") return target === "light" ? "white" : pickInFamily(sys, neutralFamily, 950, "black");
  const parsed = parseRef(ref);
  if (!parsed) return ref;
  const inv = INVERT_SHADE[parsed.shade] ?? 500;
  return pickInFamily(sys, parsed.family, inv, ref);
}

function adaptBrandRef(sys: PrimitiveSystem, ref: string, target: ColorScheme): string {
  const parsed = parseRef(ref);
  if (!parsed) return ref;
  const { family, shade } = parsed;
  let next = shade;
  if (target === "dark") {
    if (shade >= 800) next = 300;
    else if (shade >= 600) next = 400;
    else if (shade === 500) next = 400;
    else if (shade <= 200) next = 500;
  } else {
    if (shade <= 300) next = 600;
    else if (shade === 400) next = 600;
    else if (shade >= 800) next = 700;
  }
  return pickInFamily(sys, family, next, ref);
}

function detectNeutralFamily(source: Record<string, string>): string {
  for (const key of ["base-200", "base-300", "base-100", "base-content", "neutral"]) {
    const parsed = source[key] ? parseRef(source[key]) : null;
    if (parsed) return parsed.family;
  }
  return "slate";
}

function ensureContrast(sys: PrimitiveSystem, bgRef: string, fgRef: string, preferDarkFg: boolean): string {
  const bgHex = sys.colors[bgRef];
  const fgHex = sys.colors[fgRef];
  if (!bgHex) return fgRef;
  if (fgHex && contrastRatio(bgHex, fgHex) >= 4.5) return fgRef;

  const parsedFg = parseRef(fgRef);
  const parsedBg = parseRef(bgRef);
  const family = parsedFg?.family ?? parsedBg?.family ?? "gray";

  const darkCandidates = [
    pickInFamily(sys, family, 950, "black"),
    pickInFamily(sys, family, 900, "black"),
    "gray-950",
    "black",
  ];
  const lightCandidates = [
    "white",
    pickInFamily(sys, family, 50, "white"),
    pickInFamily(sys, family, 100, "white"),
    "gray-50",
  ];
  const ordered = preferDarkFg ? [...darkCandidates, ...lightCandidates] : [...lightCandidates, ...darkCandidates];

  let bestRef = fgRef;
  let bestRatio = fgHex ? contrastRatio(bgHex, fgHex) : 0;
  for (const cand of ordered) {
    const hex = sys.colors[cand];
    if (!hex) continue;
    const r = contrastRatio(bgHex, hex);
    if (r >= 4.5) return cand;
    if (r > bestRatio) {
      bestRatio = r;
      bestRef = cand;
    }
  }
  return bestRef;
}

export function generateCounterpart(
  sys: PrimitiveSystem,
  sourceRefs: Record<string, string>,
  targetScheme: ColorScheme,
): Record<string, string> {
  const neutralFamily = detectNeutralFamily(sourceRefs);
  const out: Record<string, string> = {};

  for (const def of SCHEMA.tokens) {
    const src = sourceRefs[def.key] || resolveRef(sys, def.kind, def.default)!.ref;
    if (def.kind !== "color") {
      out[def.key] = src;
      continue;
    }

    if (def.key === "base-100") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 950, "black") : "white";
    } else if (def.key === "base-200") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 900, "black") : pickInFamily(sys, neutralFamily, 100, "white");
    } else if (def.key === "base-300") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 800, "black") : pickInFamily(sys, neutralFamily, 200, "white");
    } else if (def.key === "base-content") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 100, "white") : pickInFamily(sys, neutralFamily, 900, "black");
    } else if (def.key === "neutral" || def.key === "neutral-content") {
      out[def.key] = invertColorRef(sys, src, neutralFamily, targetScheme);
    } else if (def.key.endsWith("-content")) {
      out[def.key] = invertColorRef(sys, src, neutralFamily, targetScheme);
    } else {
      out[def.key] = adaptBrandRef(sys, src, targetScheme);
    }
  }

  // Enforce WCAG >= 4.5:1 across all contrast pairs.
  for (const [bgKey, fgKey] of CONTRAST_PAIRS) {
    const bgRef = out[bgKey];
    const bgHex = sys.colors[bgRef];
    if (!bgHex) continue;
    const preferDarkFg = !isDark(bgHex);
    out[fgKey] = ensureContrast(sys, bgRef, out[fgKey], preferDarkFg);
  }

  return out;
}
