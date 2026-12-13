import { useMemo } from "preact/hooks";
import { scaleOf, type PrimitiveSystem, type TokenKind } from "../../core/systems";
import { colorGrid } from "../helpers";
import { useT } from "../i18n";

interface Props {
  sys: PrimitiveSystem;
  kind: TokenKind;
  value?: string;
  onPick: (ref: string) => void;
}

function handleListboxKeyDown(e: KeyboardEvent, cols: number) {
  const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const container = e.currentTarget as HTMLElement;
  const options = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="option"]'));
  const idx = options.indexOf(document.activeElement as HTMLButtonElement);
  if (idx < 0 || options.length === 0) return;

  e.preventDefault();
  let next = idx;
  if (e.key === "ArrowRight") next = Math.min(options.length - 1, idx + 1);
  else if (e.key === "ArrowLeft") next = Math.max(0, idx - 1);
  else if (e.key === "ArrowDown") next = Math.min(options.length - 1, idx + cols);
  else if (e.key === "ArrowUp") next = Math.max(0, idx - cols);
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = options.length - 1;
  options[next]?.focus();
}

export function Picker({ sys, kind, value, onPick }: Props) {
  const t = useT();
  const grid = useMemo(() => colorGrid(sys), [sys]);

  if (kind !== "color") {
    const entries = Object.entries(scaleOf(sys, kind)).sort((a, b) => Number(a[1]) - Number(b[1]));
    return (
      <div class="picker scale" role="listbox" aria-label={t.picker.scaleAria} onKeyDown={(e) => handleListboxKeyDown(e, 1)}>
        {entries.map(([ref, v]) => (
          <button key={ref} class={ref === value ? "on" : ""} role="option" aria-selected={ref === value} onClick={() => onPick(ref)}>
            {ref} · {Number(v) >= 9999 ? "∞" : `${v}px`}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div class="picker" role="listbox" aria-label={t.picker.colorAria} onKeyDown={(e) => handleListboxKeyDown(e, 11)}>
      <div class="grid" role="presentation">
        {grid.families.map((f) => [
          <span key={f.name} class="fam" role="presentation" aria-hidden="true">{f.name}</span>,
          ...f.shades.map((s) => (
            <button key={s.ref} class={`cell${s.ref === value ? " on" : ""}`} style={{ background: s.hex }} title={`${s.ref} ${s.hex}`}
              role="option" aria-selected={s.ref === value} aria-label={s.ref} onClick={() => onPick(s.ref)} />
          )),
        ])}
      </div>
      <div class="toolbar" role="presentation" style={{ marginTop: "6px" }}>
        {grid.singles.map((s) => (
          <button key={s.ref} class={s.ref === value ? "on" : ""} role="option" aria-selected={s.ref === value} onClick={() => onPick(s.ref)} style={{ height: "24px" }}>
            <span class="chip"><span class="sw" style={{ background: s.hex }} />{s.ref}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
