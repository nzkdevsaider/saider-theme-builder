import { useEffect, useState } from "preact/hooks";
import { isSafe, type Issue } from "../../core/doctor";
import { errorMessage, issueMessage } from "../../i18n";
import type { FixReport } from "../../plugin/messages";
import { notify, send } from "../bridge";
import { useT } from "../i18n";

const ORDER = { error: 0, warning: 1, info: 2 } as const;

export function DoctorTab({ issues }: { issues: Issue[] }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const validIds = new Set(issues.filter((i) => i.fix).map((i) => i.id));
    setSelected((cur) => {
      const next = new Set([...cur].filter((id) => validIds.has(id)));
      return next.size === cur.size ? cur : next;
    });
    setConfirmBatch(false);
  }, [issues]);

  const apply = async (list: Issue[]) => {
    setBusy(true); setError(null); setConfirm(null); setConfirmBatch(false);
    try {
      const report = (await send({ type: "apply-fixes", fixes: list.map((i) => i.fix!) })) as FixReport;
      notify(t.notify.fixesApplied(report.done, report.failed.length), report.failed.length > 0);
      if (report.failed.length) setError(report.failed.map((f) => errorMessage(t, f)).join("\n"));
      setSelected(new Set());
    } catch (e) { setError(errorMessage(t, e)); }
    finally { setBusy(false); }
  };

  const recheck = () => {
    setError(null);
    send({ type: "refresh" }).catch((e) => setError(errorMessage(t, e)));
  };

  if (!issues.length) {
    return (
      <div class="empty">
        <h3>{t.doctor.allGoodTitle}</h3>
        <p class="muted">{t.doctor.allGoodBody}</p>
        {error && <div class="banner error" role="alert">{error}</div>}
        <button onClick={recheck}>{t.doctor.recheck}</button>
      </div>
    );
  }

  const safe = issues.filter(isSafe);
  const fixable = issues.filter((i) => !!i.fix);
  const sorted = [...issues].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const selectedIssues = sorted.filter((i) => selected.has(i.id) && i.fix);
  const destructiveSelected = selectedIssues.filter((i) => i.destructive);
  const allSelected = fixable.length > 0 && selectedIssues.length === fixable.length;

  const toggleOne = (id: string) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmBatch(false);
  };

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(fixable.map((i) => i.id)));
    setConfirmBatch(false);
  };

  const onResolveSelected = () => {
    if (destructiveSelected.length > 0) setConfirmBatch(true);
    else apply(selectedIssues);
  };

  return (
    <div>
      <div class="section">
        <div class="toolbar" style={{ flexWrap: "wrap" }}>
          <span class="grow muted">{t.doctor.findings(issues.length)}</span>
          <button onClick={recheck} disabled={busy}>{t.doctor.check}</button>
          {selectedIssues.length > 0 ? (
            <button class="primary" disabled={busy} onClick={onResolveSelected}>
              {t.doctor.resolveSelected(selectedIssues.length)}
            </button>
          ) : (
            <button class="primary" disabled={!safe.length || busy} onClick={() => apply(safe)}>
              {t.doctor.fixSafe(safe.length)}
            </button>
          )}
        </div>
        {fixable.length > 1 && (
          <div class="toolbar" style={{ marginTop: "8px" }}>
            <label class="toggle-item muted">
              <input type="checkbox" checked={allSelected} disabled={busy} onChange={toggleAll} />
              {t.doctor.selectAll} ({selectedIssues.length}/{fixable.length})
            </label>
          </div>
        )}
      </div>

      {confirmBatch && (
        <div class="section">
          <div class="banner error">
            <span class="grow">{t.doctor.destructiveBatchWarning(destructiveSelected.length)}</span>
            <button onClick={() => setConfirmBatch(false)}>{t.common.cancel}</button>
            <button class="danger" disabled={busy} onClick={() => apply(selectedIssues)}>{t.doctor.confirm}</button>
          </div>
        </div>
      )}

      {error && <div class="section"><div class="banner error" role="alert" style={{ whiteSpace: "pre-line" }}>{error}</div></div>}

      {sorted.map((i) => (
        <div class="issue" key={i.id}>
          {i.fix ? (
            <input type="checkbox" checked={selected.has(i.id)} disabled={busy}
              aria-label={issueMessage(t, i)} onChange={() => toggleOne(i.id)} style={{ marginTop: "3px" }} />
          ) : (
            <span style={{ width: "13px", flex: "none" }} />
          )}
          <span class={`ico ${i.severity}`} role="img" aria-label={t.severity[i.severity]} />
          <div class="msg">
            {i.theme && <span class="faint">{i.theme} · </span>}{issueMessage(t, i)}
            {!i.fix && <div class="faint" style={{ marginTop: "2px" }}>{t.doctor.cannotResolve}</div>}
            {confirm === i.id && (
              <div class="banner error" style={{ marginTop: "6px", marginBottom: 0 }}>
                <span class="grow">{t.doctor.destructiveWarning}</span>
                <button onClick={() => setConfirm(null)}>{t.common.cancel}</button>
                <button class="danger" disabled={busy} onClick={() => apply([i])}>{t.doctor.confirm}</button>
              </div>
            )}
          </div>
          {i.fix && confirm !== i.id && (
            <button class={i.destructive ? "danger" : ""} disabled={busy} onClick={() => (i.destructive ? setConfirm(i.id) : apply([i]))}>
              {t.doctor.fix}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
