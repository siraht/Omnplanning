import { ChangeEvent, useState } from "react";
import { post, remove } from "./api";
import type { PlanningWorld } from "./types";

type RestorePreview = {
  archiveHash?: string;
  backupHash?: string;
  caseId?: string;
  goal?: string;
  caseCount?: number;
  cases?: Array<{ caseId: string; goal: string }>;
  portfolioCount?: number;
  portfolios?: Array<{ portfolioId: string; name: string; versionCount: number }>;
  counts?: Record<string, number>;
};

type PendingRestore = {
  kind: "case" | "workspace";
  document: unknown;
  preview: RestorePreview;
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : "The local data operation failed.";
}

export function RestoreData({ onRestored }: { onRestored: () => Promise<void> }) {
  const [pending, setPending] = useState<PendingRestore>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function inspect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    setPending(undefined);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("Restore files must be 5 MB or smaller in the browser. Use the CLI for larger local backups.");
      const document = JSON.parse(await file.text()) as Record<string, unknown>;
      const kind = Array.isArray(document.cases) && typeof document.backupHash === "string" ? "workspace" : "case";
      const endpoint = kind === "workspace" ? "/api/backups/workspace/restore" : "/api/cases/import";
      const key = kind === "workspace" ? "backup" : "archive";
      const result = await post<{ preview: RestorePreview }>(endpoint, { [key]: document, approve: false });
      setPending({ kind, document, preview: result.preview });
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function restore() {
    if (!pending) return;
    setBusy(true);
    setError("");
    try {
      const endpoint = pending.kind === "workspace" ? "/api/backups/workspace/restore" : "/api/cases/import";
      const key = pending.kind === "workspace" ? "backup" : "archive";
      const previewHash = pending.preview.backupHash ?? pending.preview.archiveHash;
      await post(endpoint, { [key]: pending.document, approve: true, previewHash });
      setPending(undefined);
      await onRestored();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="restore-data" aria-labelledby="restore-data-title">
      <div>
        <p className="eyebrow">Recovery</p>
        <h2 id="restore-data-title">Restore verified local data</h2>
        <p>Choose a case archive or workspace backup. Omnplanning validates every nested contract and content hash before showing an approval preview.</p>
      </div>
      <label className="button button--quiet restore-data__picker">
        {busy && !pending ? "Validating…" : "Choose JSON backup"}
        <input type="file" accept="application/json,.json" onChange={(event) => void inspect(event)} disabled={busy} />
      </label>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {pending && (
        <div className="restore-preview">
          <span>{pending.kind === "workspace" ? `${pending.preview.caseCount} cases · ${pending.preview.portfolioCount ?? 0} portfolios` : "Single case archive"}</span>
          <h3>{pending.preview.goal ?? pending.preview.cases?.map((item) => item.goal).join(" · ")}</h3>
          {pending.preview.portfolios?.length ? <p>{pending.preview.portfolios.map((item) => `${item.name} (${item.versionCount} version${item.versionCount === 1 ? "" : "s"})`).join(" · ")}</p> : null}
          <code>{pending.preview.backupHash ?? pending.preview.archiveHash}</code>
          <p>Existing case IDs are never overwritten. Approval imports this exact validated hash.</p>
          <div className="button-row">
            <button className="button button--quiet" onClick={() => setPending(undefined)} disabled={busy}>Cancel</button>
            <button className="button button--primary" onClick={() => void restore()} disabled={busy}>{busy ? "Restoring…" : "Approve exact restore"}</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function DataOperations({ world, onDeleted }: { world: PlanningWorld; onDeleted: () => void }) {
  const [confirmCaseId, setConfirmCaseId] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmed = confirmCaseId === world.case.id && confirmation === "DELETE";

  async function deleteCase() {
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      await remove(`/api/cases/${world.case.id}`, { confirmCaseId, confirmation });
      onDeleted();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="data-operations">
      <section className="data-export panel">
        <p className="eyebrow">Portable local records</p>
        <h2>Export and back up</h2>
        <p>The case archive includes the current world, immutable versions, verified ledger, interviews, evidence reviews, notifications, and assistant proposals. The workspace backup packages every local case plus portfolio requests, approved focus sets, member snapshots, and immutable portfolio history.</p>
        <div className="data-export__links">
          <a className="button button--primary" href={`/api/cases/${world.case.id}/archive`} download>Download case archive</a>
          <a className="button button--quiet" href={`/api/cases/${world.case.id}/dossier`} download>Download readable dossier</a>
          <a className="button button--quiet" href={`/api/cases/${world.case.id}/exports/dossier.pdf`} download>Download PDF dossier</a>
          <a className="button button--quiet" href={`/api/cases/${world.case.id}/exports/dossier.html`} download>Download shareable HTML</a>
          <a className="button button--quiet" href="/api/backups/workspace" download>Back up workspace</a>
        </div>
        <details className="data-export__registers">
          <summary>Download interoperable registers</summary>
          <div>
            <a href={`/api/cases/${world.case.id}/exports/world.json`} download>Current world JSON</a>
            <a href={`/api/cases/${world.case.id}/exports/task-register.csv`} download>Task register CSV</a>
            <a href={`/api/cases/${world.case.id}/exports/decisions.csv`} download>Decision journal CSV</a>
            <a href={`/api/cases/${world.case.id}/exports/evidence.csv`} download>Evidence ledger CSV</a>
            <a href={`/api/cases/${world.case.id}/exports/monitoring.csv`} download>Monitoring register CSV</a>
          </div>
        </details>
        <p className="semantic-note">Archives are content-hashed JSON. Keep them private: they contain the planning case and its provenance.</p>
      </section>
      <section className="delete-case panel" aria-labelledby="delete-case-title">
        <p className="eyebrow">Permanent local deletion</p>
        <h2 id="delete-case-title">Delete this case completely</h2>
        <p>Download an archive first if you may need the plan again. Deletion removes the case, versions, ledger, interviews, review queues, notifications, assistant proposals, and case-linked idempotency records.</p>
        <label>Repeat the case ID<input value={confirmCaseId} onChange={(event) => setConfirmCaseId(event.target.value)} placeholder={world.case.id} autoComplete="off" /></label>
        <label>Type DELETE<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" /></label>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <button className="button button--danger" disabled={!confirmed || busy} onClick={() => void deleteCase()}>{busy ? "Deleting local records…" : "Permanently delete case"}</button>
      </section>
    </div>
  );
}
