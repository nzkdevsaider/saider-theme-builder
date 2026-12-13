import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { generateCounterpart } from "../../core/counterpart";
import { toSaiderJson } from "../../core/exporter";
import { oppositeScheme, type ColorScheme } from "../../core/model";
import { FONT_TOKENS, tokenByKey, type FontKey } from "../../core/schema";
import { resolveRef, type PrimitiveSystem } from "../../core/systems";
import type { ThemeInfo, ThemeValue } from "../../core/themes";
import { errorMessage } from "../../i18n";
import { copy, download, notify, send } from "../bridge";
import { TOKEN_GROUPS, duplicateTemplate } from "../helpers";
import { useT } from "../i18n";
import { Picker } from "./Picker";
import { Preview } from "./Preview";

const toRefs = (vals: Record<string, ThemeValue> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(vals ?? {}).map(([k, v]) => [k, v.ref ?? ""]));

function SectionLabel({ title, tip }: { title: string; tip: string }) {
  return (
    <div class="label-row">
      <p class="label">{title}</p>
      <button type="button" class="info-tip" data-tip={tip} aria-label={tip}>i</button>
    </div>
  );
}

export function EditView({ theme, sys, onBack, onGoDoctor, onDuplicate }: {
  theme: ThemeInfo; sys: PrimitiveSystem; onBack: () => void; onGoDoctor: () => void; onDuplicate: (json: string) => void;
}) {
  const t = useT();
  const [activeScheme, setActiveScheme] = useState<ColorScheme>(theme.schemes[0] ?? "light");

  useEffect(() => {
    if (!theme.schemes.includes(activeScheme)) setActiveScheme(theme.schemes[0] ?? "light");
  }, [theme.schemes, activeScheme]);

  const initialByScheme = useMemo(() => {
    const out: Partial<Record<ColorScheme, Record<string, string>>> = {};
    for (const s of theme.schemes) out[s] = toRefs(theme.modes[s] ?? theme.values);
    return out;
  }, [theme]);

  const prevInitial = useRef(initialByScheme);
  const [drafts, setDrafts] = useState<Partial<Record<ColorScheme, Record<string, string>>>>(initialByScheme);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState(theme.name);
  const [fonts, setFonts] = useState<Partial<Record<FontKey, string>>>(theme.fonts);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [addingMode, setAddingMode] = useState(false);
  const [confirmRemoveMode, setConfirmRemoveMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setName(theme.name); }, [theme.name]);
  useEffect(() => { setFonts(theme.fonts); }, [theme.fonts]);

  useEffect(() => {
    const prev = prevInitial.current;
    prevInitial.current = initialByScheme;
    setDrafts((cur) => {
      const next: Partial<Record<ColorScheme, Record<string, string>>> = {};
      for (const s of theme.schemes) {
        const init = initialByScheme[s] ?? {};
        const prevMap = prev[s] ?? {};
        const curMap = cur[s];
        if (!curMap) {
          next[s] = init;
        } else {
          const merged = { ...curMap };
          for (const [k, v] of Object.entries(init)) {
            if (curMap[k] === prevMap[k] || !(k in curMap)) merged[k] = v;
          }
          next[s] = merged;
        }
      }
      return next;
    });
  }, [initialByScheme, theme.schemes]);

  const currentInitial = initialByScheme[activeScheme] ?? {};
  const draft = drafts[activeScheme] ?? currentInitial;
  const setDraft = (next: Record<string, string>) => setDrafts((cur) => ({ ...cur, [activeScheme]: next }));
  const currentThemeValues = theme.modes[activeScheme] ?? theme.values;

  const changed = Object.keys(draft).filter((k) => draft[k] && draft[k] !== currentInitial[k]);
  const values = useMemo(() => {
    const out: Record<string, string | number> = {};
    for (const [k, ref] of Object.entries(draft)) {
      const def = tokenByKey(k);
      const r = def && ref ? resolveRef(sys, def.kind, ref) : null;
      if (r) out[k] = r.value;
      else if (currentThemeValues[k]?.value !== undefined) out[k] = currentThemeValues[k].value!;
    }
    return out;
  }, [draft, sys, currentThemeValues]);

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg(null); setError(null);
    try { await fn(); if (ok) { setMsg(ok); notify(ok); } }
    catch (e) {
      const text = errorMessage(t, e);
      setError(text);
      notify(text, true);
    }
    finally { setBusy(false); }
  };

  const save = () => act(
    () => send({ type: "update-theme", id: theme.collectionId, scheme: activeScheme, values: Object.fromEntries(changed.map((k) => [k, draft[k]])) }),
    t.edit.saved,
  );
  const rename = () => name.trim() && name !== theme.name && act(() => send({ type: "rename-theme", id: theme.collectionId, name }));
  const remove = () => act(async () => {
    await send({ type: "delete-theme", id: theme.collectionId });
    notify(t.notify.themeDeleted);
    onBack();
  });

  const isDual = theme.schemes.length > 1;
  const missingScheme = oppositeScheme(activeScheme);

  const addCounterpart = (auto: boolean) => act(async () => {
    const baseRefs = { ...currentInitial, ...draft };
    const nextValues = auto ? generateCounterpart(sys, baseRefs, missingScheme) : baseRefs;
    await send({ type: "add-theme-mode", id: theme.collectionId, scheme: missingScheme, values: nextValues });
    setAddingMode(false);
    setActiveScheme(missingScheme);
  }, t.modes.modeAdded(t.modes[missingScheme]));

  const removeActiveMode = () => act(async () => {
    const removed = activeScheme;
    await send({ type: "remove-theme-mode", id: theme.collectionId, scheme: removed });
    setConfirmRemoveMode(false);
    setActiveScheme(oppositeScheme(removed));
  }, t.modes.modeRemoved(t.modes[activeScheme]));

  const switchSingleScheme = (next: ColorScheme) => {
    if (next === activeScheme || theme.readOnly || busy) return;
    act(async () => {
      await send({ type: "set-theme-scheme", id: theme.collectionId, scheme: next });
      setActiveScheme(next);
    });
  };

  const updateMeta = (patch: { prefersDark?: boolean; depth?: 0 | 1; noise?: 0 | 1; fonts?: Partial<Record<FontKey, string>> }) =>
    act(() => send({ type: "update-theme-meta", id: theme.collectionId, ...patch }));

  const saveFont = (key: FontKey) => {
    const next = (fonts[key] ?? "").trim();
    const current = (theme.fonts[key] ?? "").trim();
    if (next !== current) updateMeta({ fonts: { [key]: next } });
  };

  const json = () => toSaiderJson(theme, sys.id);

  return (
    <div>
      <div class="head">
        <button class="ghost" onClick={onBack} aria-label={t.common.back}>&#x25C0;</button>
        <h2>{theme.name}</h2>
        {theme.isDefault && <span class="pill">{t.common.defaultPill}</span>}
        <button class="primary" disabled={!changed.length || busy || theme.readOnly} onClick={save}>
          {t.edit.save(changed.length)}
        </button>
      </div>

      {theme.readOnly && (
        <div class="section"><div class="banner warning">{t.edit.readOnly(theme.schemaVersion)}</div></div>
      )}

      <div class="section">
        <div class="toolbar" style={{ flexWrap: "wrap", marginBottom: "8px" }}>
          <div class="segmented" role="group" aria-label={t.modes.schemeLabel}>
            {(["light", "dark"] as ColorScheme[]).map((s) => {
              const hasMode = theme.schemes.includes(s);
              if (isDual) {
                return (
                  <button key={s} aria-pressed={activeScheme === s} onClick={() => { setActiveScheme(s); setOpen(null); setConfirmRemoveMode(false); }}>
                    {t.modes[s]}
                  </button>
                );
              }
              return (
                <button key={s} aria-pressed={hasMode} disabled={theme.readOnly || busy} onClick={() => switchSingleScheme(s)}>
                  {t.modes[s]}
                </button>
              );
            })}
          </div>
          <span class="grow" />
          {!isDual && !theme.readOnly && !addingMode && (
            <button disabled={busy} onClick={() => setAddingMode(true)}>
              {t.modes.addMode(t.modes[missingScheme])}
            </button>
          )}
          {isDual && !theme.readOnly && !confirmRemoveMode && (
            <button class="ghost" disabled={busy} onClick={() => setConfirmRemoveMode(true)}>
              {t.modes.removeMode(t.modes[activeScheme])}
            </button>
          )}
        </div>

        {addingMode && (
          <div class="banner info stack">
            <span>{t.modes.addMode(t.modes[missingScheme])}</span>
            <div class="banner-actions">
              <div class="banner-actions-left">
                <button class="primary" disabled={busy} onClick={() => addCounterpart(true)}>{t.modes.autoGenerate}</button>
                <button disabled={busy} onClick={() => addCounterpart(false)}>{t.modes.copyCurrent}</button>
              </div>
              <button class="ghost" disabled={busy} onClick={() => { setAddingMode(false); setError(null); }}>{t.modes.keepAsIs}</button>
            </div>
          </div>
        )}

        {confirmRemoveMode && (
          <div class="banner error">
            <span class="grow">{t.modes.removeModeWarning(t.modes[activeScheme])}</span>
            <button onClick={() => setConfirmRemoveMode(false)}>{t.common.cancel}</button>
            <button class="danger" disabled={busy} onClick={removeActiveMode}>{t.edit.delete}</button>
          </div>
        )}

        {error && <div class="banner error" role="alert">{error}</div>}

        <Preview values={values} depth={theme.depth} noise={theme.noise} fonts={fonts} onGoDoctor={onGoDoctor} />
        {msg && <p class="muted" style={{ marginTop: "8px" }}>{msg}</p>}
      </div>

      <div class="section">
        <p class="label">{t.edit.nameLabel}</p>
        <input type="text" value={name} disabled={theme.readOnly} onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={rename} onKeyDown={(e) => e.key === "Enter" && rename()} aria-label={t.edit.nameAria} />
      </div>

      <div class="section">
        <SectionLabel title={t.edit.options} tip={t.edit.tips.options} />
        <div class="toggle-row">
          <label class="toggle-item">
            <input type="checkbox" checked={theme.prefersDark} disabled={theme.readOnly || busy}
              onChange={(e) => updateMeta({ prefersDark: (e.target as HTMLInputElement).checked })} />
            {t.edit.prefersDark}
          </label>
          <label class="toggle-item">
            <input type="checkbox" checked={theme.depth === 1} disabled={theme.readOnly || busy}
              onChange={(e) => updateMeta({ depth: (e.target as HTMLInputElement).checked ? 1 : 0 })} />
            {t.edit.depth}
          </label>
          <label class="toggle-item">
            <input type="checkbox" checked={theme.noise === 1} disabled={theme.readOnly || busy}
              onChange={(e) => updateMeta({ noise: (e.target as HTMLInputElement).checked ? 1 : 0 })} />
            {t.edit.noise}
          </label>
        </div>
      </div>

      <div class="section">
        <SectionLabel title={t.edit.typography} tip={t.edit.tips.typography} />
        <div class="font-list">
          {FONT_TOKENS.map((f) => (
            <div class="font-field" key={f.key}>
              <label htmlFor={`font-${f.key}`}>{f.key}</label>
              <input id={`font-${f.key}`} type="text" class="font-input" value={fonts[f.key] ?? ""} placeholder={t.edit.fontPlaceholder}
                disabled={theme.readOnly}
                onInput={(e) => setFonts((cur) => ({ ...cur, [f.key]: (e.target as HTMLInputElement).value }))}
                onBlur={() => saveFont(f.key)}
                onKeyDown={(e) => e.key === "Enter" && saveFont(f.key)} />
            </div>
          ))}
        </div>
      </div>

      {TOKEN_GROUPS.map((g) => (
        <div class="section" key={g.group}>
          <SectionLabel title={t.groups[g.group]} tip={t.edit.tips[g.group]} />
          <table class="report">
            <tbody>
              {g.keys.map((k) => {
                const def = tokenByKey(k)!;
                const ref = draft[k];
                const hex = def.kind === "color" && ref ? sys.colors[ref] : undefined;
                return [
                  <tr key={k}>
                    <td class="key">{k}</td>
                    <td>
                      {ref === currentInitial[k] && currentThemeValues[k]?.raw ? (
                        <span class="chip">
                          {def.kind === "color" && typeof values[k] === "string" && <span class="sw" style={{ background: String(values[k]) }} />}
                          {currentThemeValues[k].raw}
                          <span class="status custom">{t.status.custom}</span>
                        </span>
                      ) : ref ? (
                        <span class="chip">{hex && <span class="sw" style={{ background: hex }} />}{ref}
                          {def.kind !== "color" && <span class="faint">{String(values[k])}px</span>}
                        </span>
                      ) : <span class="status unresolved">{t.edit.noPrimitive}</span>}
                      {ref !== currentInitial[k] && <span class="faint"> · {t.edit.edited}</span>}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button class="ghost" disabled={theme.readOnly} aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>{t.common.change}</button>
                    </td>
                  </tr>,
                  open === k && (
                    <tr key={`${k}-p`}><td colSpan={3}>
                      <Picker sys={sys} kind={def.kind} value={ref} onPick={(r) => { setDraft({ ...draft, [k]: r }); setOpen(null); }} />
                    </td></tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      ))}

      <div class="section">
        <SectionLabel title={t.edit.actions} tip={t.edit.tips.actions} />
        <div class="toolbar" style={{ flexWrap: "wrap" }}>
          <button onClick={() => download(`${theme.name}.saider.json`, json())}>{t.edit.downloadJson}</button>
          <button onClick={() => copy(json()).then(() => setMsg(t.edit.jsonCopied))}>{t.edit.copyJson}</button>
          <button onClick={() => onDuplicate(duplicateTemplate(theme, sys.id))}>{t.edit.duplicate}</button>
          {!theme.isDefault && <button disabled={busy} onClick={() => act(() => send({ type: "set-default", id: theme.collectionId }))}>{t.edit.makeDefault}</button>}
        </div>
      </div>

      <div class="section">
        {confirmDelete ? (
          <div class="banner error">
            <span class="grow">{t.edit.deleteWarning}</span>
            <button onClick={() => setConfirmDelete(false)}>{t.common.cancel}</button>
            <button class="danger" disabled={busy} onClick={remove}>{t.edit.delete}</button>
          </div>
        ) : (
          <button class="danger" onClick={() => setConfirmDelete(true)}>{t.edit.deleteTheme}</button>
        )}
      </div>
    </div>
  );
}
