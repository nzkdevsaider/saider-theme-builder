import { contrastRatio, deltaE, isDark, relativeLuminance } from "./color";
import type { ColorScheme } from "./model";
import { CONTRAST_PAIRS, defaultRef, SCHEMA } from "./schema";
import { nearestPrimitive, type PrimitiveSystem } from "./systems";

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

function extremeColors(sys: PrimitiveSystem): { lightest: string; darkest: string } {
  const entries = Object.entries(sys.colors);
  let lightest = entries[0][0], maxL = -1;
  let darkest = entries[0][0], minL = 2;
  for (const [ref, hex] of entries) {
    const lum = relativeLuminance(hex);
    if (lum > maxL) { maxL = lum; lightest = ref; }
    if (lum < minL) { minL = lum; darkest = ref; }
  }
  return { lightest, darkest };
}

function pickInFamily(sys: PrimitiveSystem, family: string, shade: number, fallbackHex: string): string {
  const candidate = `${family}-${shade}`;
  if (candidate in sys.colors) return candidate;
  return nearestPrimitive(sys, "color", fallbackHex, deltaE).ref;
}

function invertColorRef(sys: PrimitiveSystem, ref: string, neutralFamily: string, target: ColorScheme): string {
  if (ref === "white") return target === "dark" ? pickInFamily(sys, neutralFamily, 950, "#020617") : pickInFamily(sys, neutralFamily, 50, "#ffffff");
  if (ref === "black") return target === "light" ? pickInFamily(sys, neutralFamily, 50, "#ffffff") : pickInFamily(sys, neutralFamily, 950, "#020617");
  const parsed = parseRef(ref);
  if (!parsed) return ref;
  const inv = INVERT_SHADE[parsed.shade] ?? 500;
  return `${parsed.family}-${inv}` in sys.colors ? `${parsed.family}-${inv}` : ref;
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
  return `${family}-${next}` in sys.colors ? `${family}-${next}` : ref;
}

function detectNeutralFamily(source: Record<string, string>): string {
  for (const key of ["base-200", "base-300", "base-100", "base-content", "neutral"]) {
    const parsed = source[key] ? parseRef(source[key]) : null;
    if (parsed) return parsed.family;
  }
  return "slate";
}

function ensureContrast(sys: PrimitiveSystem, bgRef: string, fgRef: string, preferDarkFg: boolean, extremes: { lightest: string; darkest: string }): string {
  const bgHex = sys.colors[bgRef];
  const fgHex = sys.colors[fgRef];
  if (!bgHex) return fgRef;
  if (fgHex && contrastRatio(bgHex, fgHex) >= 4.5) return fgRef;

  const parsedFg = parseRef(fgRef);
  const parsedBg = parseRef(bgRef);
  const family = parsedFg?.family ?? parsedBg?.family ?? "gray";

  const darkCandidates = [
    pickInFamily(sys, family, 950, "#030712"),
    pickInFamily(sys, family, 900, "#111827"),
    extremes.darkest,
  ];
  const lightCandidates = [
    "white" in sys.colors ? "white" : extremes.lightest,
    pickInFamily(sys, family, 50, "#f9fafb"),
    pickInFamily(sys, family, 100, "#f3f4f6"),
    extremes.lightest,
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
  const extremes = extremeColors(sys);
  const out: Record<string, string> = {};

  for (const def of SCHEMA.tokens) {
    const src = sourceRefs[def.key] || defaultRef(sys, def).ref;
    if (def.kind !== "color") {
      out[def.key] = src;
      continue;
    }

    if (def.key === "base-100") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 950, "#020617") : ("white" in sys.colors ? "white" : extremes.lightest);
    } else if (def.key === "base-200") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 900, "#0f172a") : pickInFamily(sys, neutralFamily, 100, "#f1f5f9");
    } else if (def.key === "base-300") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 800, "#1e293b") : pickInFamily(sys, neutralFamily, 200, "#e2e8f0");
    } else if (def.key === "base-content") {
      out[def.key] = targetScheme === "dark" ? pickInFamily(sys, neutralFamily, 100, "#f1f5f9") : pickInFamily(sys, neutralFamily, 900, "#0f172a");
    } else if (def.key === "neutral" || def.key === "neutral-content") {
      out[def.key] = invertColorRef(sys, src, neutralFamily, targetScheme);
    } else if (def.key.endsWith("-content")) {
      out[def.key] = invertColorRef(sys, src, neutralFamily, targetScheme);
    } else {
      out[def.key] = adaptBrandRef(sys, src, targetScheme);
    }
  }

  for (const [bgKey, fgKey] of CONTRAST_PAIRS) {
    const bgRef = out[bgKey];
    const bgHex = sys.colors[bgRef];
    if (!bgHex) continue;
    const preferDarkFg = !isDark(bgHex);
    out[fgKey] = ensureContrast(sys, bgRef, out[fgKey], preferDarkFg, extremes);
  }

  return out;
}
