import { FormEvent, useEffect, useMemo, useState } from "react";
import { patch, post, remove } from "./api";
import type { MonitoringCheck, PlanningWorld } from "./types";

type Draft = {
  kind: "tripwire" | "stop_loss";
  label: string;
  condition: string;
  dueAt: string;
  routeIds: string[];
  taskIds: string[];
};

const emptyDraft = (): Draft => ({ kind: "tripwire", label: "", condition: "", dueAt: "", routeIds: [], taskIds: [] });

function message(error: unknown): string {
  return error instanceof Error ? error.message : "The monitoring change could not be saved.";
}

function dateTimeLocal(value?: string): string {
  if (!value) return "";
  const instant = new Date(value);
  const local = new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function displayDate(value?: string): string {
  if (!value) return "No due date";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function draftFrom(check: MonitoringCheck): Draft {
  return {
    kind: check.kind,
    label: check.label,
    condition: check.condition,
    dueAt: dateTimeLocal(check.dueAt),
    routeIds: check.routeIds,
    taskIds: check.taskIds
  };
}

function toggle(values: string[], id: string): string[] {
  return values.includes(id) ? values.filter((value) => value !== id) : [...values, id];
}

export function MonitoringBoard({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const checks = world.monitoring.checks ?? [];
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState("");
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [evidenceIds, setEvidenceIds] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notificationPreferences, setNotificationPreferences] = useState(world.monitoring.notificationPreferences ?? { onLaunchDigest: true, osNotifications: false, highUrgencyOnly: true });
  const acceptedEvidence = world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change");
  const trackedConditions = useMemo(() => new Set(checks.map((check) => check.condition)), [checks]);
  const legacyTripwires = world.monitoring.tripwires.filter((condition) => !trackedConditions.has(condition));
  const legacyStopLosses = world.monitoring.stopLosses.filter((condition) => !trackedConditions.has(condition));
  const urgentCount = checks.filter((check) => check.status === "overdue" || check.status === "triggered").length;

  useEffect(() => {
    setNotificationPreferences(world.monitoring.notificationPreferences ?? { onLaunchDigest: true, osNotifications: false, highUrgencyOnly: true });
  }, [world.monitoring.notificationPreferences]);

  async function saveNotificationPreferences(next: typeof notificationPreferences) {
    setBusy("notification-preferences");
    setError("");
    setNotice("");
    try {
      let approved = next;
      if (next.osNotifications && !notificationPreferences.osNotifications) {
        if (typeof Notification === "undefined") throw new Error("This browser does not support operating-system notifications.");
        const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
        if (permission !== "granted") throw new Error("Operating-system notification permission was not granted; the case preference remains off.");
        approved = { ...next, osNotifications: true };
      }
      await post(`/api/cases/${world.case.id}/notification-preferences`, { caseId: world.case.id, preferences: approved });
      setNotificationPreferences(approved);
      setNotice("Notification preferences saved in a new plan version.");
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  function resetForm() {
    setEditingId("");
    setDraft(emptyDraft());
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(editingId ? `edit:${editingId}` : "create");
    setError("");
    setNotice("");
    const check = {
      kind: draft.kind,
      label: draft.label.trim(),
      condition: draft.condition.trim(),
      dueAt: draft.dueAt ? new Date(draft.dueAt).toISOString() : undefined,
      routeIds: draft.routeIds,
      taskIds: draft.taskIds
    };
    try {
      if (editingId) {
        await patch(`/api/monitoring/checks/${editingId}`, { caseId: world.case.id, check });
        setNotice("Monitoring check updated in a new plan version.");
      } else {
        await post("/api/monitoring/checks", { caseId: world.case.id, check });
        setNotice("Monitoring check added to the plan.");
      }
      resetForm();
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  function edit(check: MonitoringCheck) {
    setEditingId(check.id);
    setDraft(draftFrom(check));
    setError("");
    setNotice("");
    document.getElementById("monitoring-editor")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  async function discard(check: MonitoringCheck) {
    if (!window.confirm(`Delete “${check.label}”? The prior version remains restorable.`)) return;
    setBusy(`delete:${check.id}`);
    setError("");
    setNotice("");
    try {
      await remove(`/api/monitoring/checks/${check.id}`, { caseId: world.case.id });
      if (editingId === check.id) resetForm();
      setNotice("Monitoring check deleted; its prior versions remain in history.");
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  async function evaluate() {
    setBusy("evaluate");
    setError("");
    setNotice("");
    try {
      const result = await post<{ committed: boolean; changedIds: string[] }>("/api/monitoring/evaluate", { caseId: world.case.id });
      setNotice(result.changedIds.length
        ? `${result.changedIds.length} check${result.changedIds.length === 1 ? "" : "s"} moved to overdue.`
        : "Due dates checked; no status changed.");
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  async function transition(check: MonitoringCheck, status: "watching" | "triggered" | "cleared") {
    const rationale = rationales[check.id]?.trim();
    if (!rationale) {
      setError("Add a rationale before changing a monitoring state.");
      return;
    }
    setBusy(`transition:${check.id}`);
    setError("");
    setNotice("");
    try {
      await post(`/api/monitoring/checks/${check.id}/transition`, {
        caseId: world.case.id,
        status,
        rationale,
        evidenceIds: evidenceIds[check.id] ? [evidenceIds[check.id]] : []
      });
      setRationales({ ...rationales, [check.id]: "" });
      setEvidenceIds({ ...evidenceIds, [check.id]: "" });
      setNotice(`“${check.label}” is now ${status}.`);
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="monitoring-layout">
      <section id="monitoring-editor" className="panel monitoring-editor" aria-labelledby="monitoring-editor-title">
        <div className="panel__label">Editable watch contract</div>
        <h2 id="monitoring-editor-title">{editingId ? "Edit this check" : "Track a condition"}</h2>
        <p>Attach a tripwire or stop-loss to the routes and tasks it can change. A due date enables automatic overdue detection.</p>
        <form onSubmit={save}>
          <label htmlFor="monitoring-kind">Type</label>
          <select id="monitoring-kind" value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as Draft["kind"] })}>
            <option value="tripwire">Tripwire · prompts review</option>
            <option value="stop_loss">Stop-loss · pauses commitment</option>
          </select>
          <label htmlFor="monitoring-label">Short label</label>
          <input id="monitoring-label" value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} required />
          <label htmlFor="monitoring-condition">Observable condition</label>
          <textarea id="monitoring-condition" rows={3} value={draft.condition} onChange={(event) => setDraft({ ...draft, condition: event.target.value })} placeholder="What observable event should change the plan?" required />
          <label htmlFor="monitoring-due">Review due (optional)</label>
          <input id="monitoring-due" type="datetime-local" value={draft.dueAt} onChange={(event) => setDraft({ ...draft, dueAt: event.target.value })} />
          <fieldset className="link-picker">
            <legend>Related routes</legend>
            {world.routes.map((route) => <label key={route.id}><input type="checkbox" checked={draft.routeIds.includes(route.id)} onChange={() => setDraft({ ...draft, routeIds: toggle(draft.routeIds, route.id) })} /><span>{route.interventionPolicy}</span></label>)}
          </fieldset>
          <fieldset className="link-picker">
            <legend>Related tasks</legend>
            {world.tasks.length ? world.tasks.map((task) => <label key={task.id}><input type="checkbox" checked={draft.taskIds.includes(task.id)} onChange={() => setDraft({ ...draft, taskIds: toggle(draft.taskIds, task.id) })} /><span>{task.label}</span></label>) : <p>No tasks exist yet.</p>}
          </fieldset>
          <div className="button-row">
            {editingId && <button type="button" className="button button--quiet" onClick={resetForm}>Cancel edit</button>}
            <button className="button button--primary" disabled={Boolean(busy)}>{busy === "create" || busy === `edit:${editingId}` ? "Saving…" : editingId ? "Save check" : "Add check"}</button>
          </div>
        </form>
      </section>

      <section className="monitoring-register" aria-labelledby="monitoring-register-title">
        <header>
          <div><p className="eyebrow">Live register</p><h2 id="monitoring-register-title">{checks.length} tracked condition{checks.length === 1 ? "" : "s"}</h2></div>
          <div className="monitoring-register__actions"><span className={`state-pill ${urgentCount ? "state-pill--urgent" : ""}`}>{urgentCount} need attention</span><button className="button button--quiet" onClick={evaluate} disabled={Boolean(busy)}>{busy === "evaluate" ? "Checking…" : "Check due dates"}</button></div>
        </header>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <p className="live-notice" aria-live="polite">{notice}</p>
        <fieldset className="notification-preferences" disabled={Boolean(busy)}>
          <legend>Per-case alerts</legend>
          <p>Choose how this case gets your attention. OS delivery works while Omnplanning is open and is marked delivered only after the browser confirms display.</p>
          <label><input type="checkbox" checked={notificationPreferences.onLaunchDigest} onChange={(event) => void saveNotificationPreferences({ ...notificationPreferences, onLaunchDigest: event.target.checked })} /><span>Show the launch digest</span></label>
          <label><input type="checkbox" checked={notificationPreferences.osNotifications} onChange={(event) => void saveNotificationPreferences({ ...notificationPreferences, osNotifications: event.target.checked })} /><span>Send operating-system alerts</span></label>
          <label><input type="checkbox" checked={notificationPreferences.highUrgencyOnly} onChange={(event) => void saveNotificationPreferences({ ...notificationPreferences, highUrgencyOnly: event.target.checked })} /><span>Limit OS alerts to high urgency</span></label>
        </fieldset>
        {checks.length === 0 ? <div className="empty-state empty-state--tall"><b>No tracked conditions.</b><span>Add the first check, or turn one of the legacy conditions below into an editable record.</span></div> : <div className="monitoring-cards">{checks.map((check) => {
          const routeNames = check.routeIds.map((id) => world.routes.find((route) => route.id === id)?.interventionPolicy ?? id);
          const taskNames = check.taskIds.map((id) => world.tasks.find((task) => task.id === id)?.label ?? id);
          return <article key={check.id} className={`monitoring-card monitoring-card--${check.status}`}>
            <header><div><span>{check.kind.replace("_", "-")}</span><h3>{check.label}</h3></div><em>{check.status}</em></header>
            <p>{check.condition}</p>
            <dl><div><dt>Review due</dt><dd>{displayDate(check.dueAt)}</dd></div><div><dt>Routes</dt><dd>{routeNames.length ? routeNames.join(" · ") : "All / not scoped"}</dd></div><div><dt>Tasks</dt><dd>{taskNames.length ? taskNames.join(" · ") : "None linked"}</dd></div></dl>
            {check.statusReason && <p className="monitoring-card__reason"><b>Latest judgment</b>{check.statusReason}</p>}
            <div className="monitoring-card__controls">
              <label htmlFor={`monitoring-rationale-${check.id}`}>State-change rationale</label>
              <input id={`monitoring-rationale-${check.id}`} value={rationales[check.id] ?? ""} onChange={(event) => setRationales({ ...rationales, [check.id]: event.target.value })} placeholder="What happened, and how do you know?" />
              <label htmlFor={`monitoring-evidence-${check.id}`}>Accepted evidence (optional)</label>
              <select id={`monitoring-evidence-${check.id}`} value={evidenceIds[check.id] ?? ""} onChange={(event) => setEvidenceIds({ ...evidenceIds, [check.id]: event.target.value })}><option value="">No evidence linked</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select>
              <div className="button-row">
                {(check.status === "watching" || check.status === "overdue") && <button className="button button--primary" onClick={() => transition(check, "triggered")} disabled={Boolean(busy)}>Record trigger</button>}
                {check.status !== "cleared" && <button className="button button--quiet" onClick={() => transition(check, "cleared")} disabled={Boolean(busy)}>Clear</button>}
                {(check.status === "triggered" || check.status === "cleared") && <button className="button button--quiet" onClick={() => transition(check, "watching")} disabled={Boolean(busy)}>Return to watching</button>}
              </div>
            </div>
            <footer><button className="text-button" onClick={() => edit(check)} disabled={Boolean(busy)}>Edit</button><button className="text-button" onClick={() => discard(check)} disabled={Boolean(busy)}>Delete</button></footer>
          </article>;
        })}</div>}
        {(legacyTripwires.length > 0 || legacyStopLosses.length > 0) && <details className="legacy-conditions"><summary>Untracked legacy conditions ({legacyTripwires.length + legacyStopLosses.length})</summary>{legacyTripwires.length > 0 && <><h3>Tripwires</h3><ul>{legacyTripwires.map((item) => <li key={item}>{item}</li>)}</ul></>}{legacyStopLosses.length > 0 && <><h3>Stop-losses</h3><ul>{legacyStopLosses.map((item) => <li key={item}>{item}</li>)}</ul></>}</details>}
      </section>
    </div>
  );
}
