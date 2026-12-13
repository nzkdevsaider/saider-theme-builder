export type Hex = string;

export function parseHex(input: string): Hex | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return "#" + h;
}

const fromLinear = (c: number) => {
  const x = Math.max(0, Math.min(1, c));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
};

function parseHueDeg(raw: string): number | null {
  const s = raw.toLowerCase();
  if (s === "none") return 0;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|rad|grad|turn)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  switch (m[2] ?? "deg") {
    case "deg": return n;
    case "rad": return (n * 180) / Math.PI;
    case "grad": return n * 0.9;
    case "turn": return n * 360;
    default: return null;
  }
}

export function parseOklch(input: string): Hex | null {
  const m = /^oklch\(\s*([^/\s]+)\s+([^/\s]+)\s+([^/\s]+)(?:\s*\/\s*([^/\s]+))?\s*\)$/i.exec(input.trim());
  if (!m) return null;

  const [, rawL, rawC, rawH, rawA] = m;
  const lMatch = /^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/.exec(rawL);
  const cMatch = /^([+-]?(?:\d+\.?\d*|\.\d+))(%?)$/.exec(rawC);
  const hDeg = parseHueDeg(rawH);
  if (!lMatch || !cMatch || hDeg === null) return null;

  if (rawA !== undefined && !/^(?:none|[+-]?(?:\d+\.?\d*|\.\d+)%?)$/i.test(rawA)) return null;

  const L = Math.max(0, Math.min(1, lMatch[2] === "%" ? Number(lMatch[1]) / 100 : Number(lMatch[1])));
  const C = cMatch[2] === "%" ? (Number(cMatch[1]) / 100) * 0.4 : Number(cMatch[1]);
  if (!Number.isFinite(L) || !Number.isFinite(C) || C < 0) return null;

  const rad = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const mm = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * mm + 1.7076147010 * s;

  return figmaRgbToHex({ r: fromLinear(rLin), g: fromLinear(gLin), b: fromLinear(bLin) });
}

export function parseColor(input: string): Hex | null {
  return parseHex(input) ?? parseOklch(input);
}

function channels(hex: Hex): [number, number, number] {
  const h = hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function toOklab(hex: Hex): [number, number, number] {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function deltaE(a: Hex, b: Hex): number {
  const [l1, a1, b1] = toOklab(a);
  const [l2, a2, b2] = toOklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100;
}

export function relativeLuminance(hex: Hex): number {
  const [r, g, b] = channels(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: Hex, b: Hex): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function isDark(hex: Hex): boolean {
  return relativeLuminance(hex) < 0.18;
}

export function hexToFigmaRgb(hex: Hex): { r: number; g: number; b: number; a: number } {
  const [r, g, b] = channels(hex);
  return { r, g, b, a: 1 };
}

export function figmaRgbToHex(c: { r: number; g: number; b: number }): Hex {
  const to = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return "#" + to(c.r) + to(c.g) + to(c.b);
}
