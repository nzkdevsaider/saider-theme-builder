import { contrastRatio, isDark } from "../../core/color";
import { CONTRAST_PAIRS, type FontKey } from "../../core/schema";
import { useT } from "../i18n";

type Values = Record<string, string | number | undefined>;
const c = (v: Values, k: string) => String(v[k] ?? "transparent");
const px = (v: Values, k: string, fb: number) => `${Number(v[k] ?? fb)}px`;

const NOISE_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.14'/%3E%3C/svg%3E\")";

export function Preview({
  values,
  depth = 0,
  noise = 0,
  fonts,
  onGoDoctor,
}: {
  values: Values;
  depth?: 0 | 1;
  noise?: 0 | 1;
  fonts?: Partial<Record<FontKey, string>>;
  onGoDoctor?: () => void;
}) {
  const t = useT();
  const box = px(values, "radius-box", 8);
  const field = px(values, "radius-field", 4);
  const sel = px(values, "radius-selector", 8);
  const border = `${px(values, "border", 1)} solid ${c(values, "base-300")}`;
  const weak = CONTRAST_PAIRS.filter(([a, b]) => typeof values[a] === "string" && typeof values[b] === "string" && contrastRatio(String(values[a]), String(values[b])) < 4.5);
  const dark = typeof values["base-100"] === "string" && isDark(String(values["base-100"]));

  const depthCard = depth ? "0 1px 0 0 inset rgba(255,255,255,0.18), 0 4px 10px -2px rgba(0,0,0,0.18)" : undefined;
  const depthBtn = depth ? "0 1px 0 0 inset rgba(255,255,255,0.28), 0 2px 4px rgba(0,0,0,0.22)" : undefined;
  const depthField = depth ? "inset 0 1px 2px rgba(0,0,0,0.14)" : undefined;
  const noiseImg = noise ? NOISE_SVG : undefined;

  const sansFont = fonts?.["font-sans"] ? `${fonts["font-sans"]}, var(--sans)` : undefined;
  const displayFont = fonts?.["font-display"] ? `${fonts["font-display"]}, var(--serif)` : undefined;
  const monoFont = fonts?.["font-mono"] ? `${fonts["font-mono"]}, var(--mono)` : undefined;

  return (
    <div>
      <div
        class="preview"
        style={{
          backgroundColor: c(values, "base-100"),
          backgroundImage: noiseImg,
          color: c(values, "base-content"),
          border,
          fontFamily: sansFont,
        }}
        aria-label={t.preview.aria(dark)}
      >
        <div
          class="card"
          style={{
            backgroundColor: c(values, "base-200"),
            backgroundImage: noiseImg,
            borderRadius: box,
            border,
            boxShadow: depthCard,
          }}
        >
          <div style={{ fontWeight: 600, fontSize: "13px", fontFamily: displayFont }}>{t.preview.cardTitle}</div>
          <div style={{ opacity: 0.75, margin: "2px 0 10px" }}>{t.preview.cardBody}</div>
          <div
            style={{
              backgroundColor: c(values, "base-100"),
              border,
              borderRadius: field,
              padding: "6px 10px",
              opacity: 0.85,
              boxShadow: depthField,
              fontFamily: monoFont,
            }}
          >
            {t.preview.field}
          </div>
          <div class="btns" style={{ marginTop: "10px" }}>
            {(["primary", "secondary", "accent", "neutral"] as const).map((k) => (
              <span
                key={k}
                class="btn"
                style={{
                  backgroundColor: c(values, k),
                  backgroundImage: noiseImg,
                  color: c(values, `${k}-content`),
                  borderRadius: field,
                  boxShadow: depthBtn,
                }}
              >
                {k[0].toUpperCase() + k.slice(1)}
              </span>
            ))}
          </div>
        </div>
        <div class="badges">
          {(["info", "success", "warning", "error"] as const).map((k) => (
            <span
              key={k}
              class="badge"
              style={{
                backgroundColor: c(values, k),
                backgroundImage: noiseImg,
                color: c(values, `${k}-content`),
                borderRadius: sel,
                boxShadow: depthBtn,
              }}
            >
              {k}
            </span>
          ))}
          <span
            style={{
              marginLeft: "auto",
              width: "32px",
              height: "18px",
              borderRadius: sel,
              backgroundColor: c(values, "primary"),
              position: "relative",
              display: "inline-block",
              boxShadow: depthField,
            }}
          >
            <span
              style={{
                position: "absolute",
                right: "2px",
                top: "2px",
                width: "14px",
                height: "14px",
                borderRadius: sel,
                backgroundColor: c(values, "primary-content"),
                boxShadow: depthBtn,
              }}
            />
          </span>
        </div>
      </div>
      {weak.length > 0 && (
        onGoDoctor ? (
          <div class="banner warning" style={{ marginTop: "8px", marginBottom: 0 }}>
            <span class="grow">
              {t.preview.lowContrast(weak.map(([a, b]) => `${a} / ${b} ${contrastRatio(String(values[a]), String(values[b])).toFixed(1)}:1`).join(", "))}
            </span>
            <button onClick={onGoDoctor}>{t.preview.openDoctor}</button>
          </div>
        ) : (
          <p class="muted" style={{ marginTop: "8px" }}>
            {t.preview.lowContrast(weak.map(([a, b]) => `${a} / ${b} ${contrastRatio(String(values[a]), String(values[b])).toFixed(1)}:1`).join(", "))}
          </p>
        )
      )}
    </div>
  );
}

export function ThemeStrip({ values }: { values: Values }) {
  return (
    <div class="strip" style={{ background: c(values, "base-100"), color: c(values, "base-content") }} aria-hidden="true">
      <span class="aa">Aa</span>
      {["primary", "secondary", "accent", "neutral"].map((k) => <span key={k} class="dot" style={{ background: c(values, k) }} />)}
    </div>
  );
}
