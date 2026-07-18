import { FormEvent, useEffect, useState } from "react";
import { post } from "./api";
import type { OutcomeContractRevisionEnvelope, PlanningWorld } from "./types";

function message(error: unknown): string {
  return error instanceof Error ? error.message : "The outcome contract revision could not be prepared.";
}

function initialDraft(world: PlanningWorld) {
  return {
    targetOutcome: world.outcome.targetOutcome,
    minimumAcceptableResult: world.outcome.minimumAcceptableResult,
    successCriteria: world.outcome.successCriteria.join("\n"),
    resolutionRule: world.outcome.resolutionRule
  };
}

export function OutcomeContractEditor({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [draft, setDraft] = useState(() => initialDraft(world));
  const [preview, setPreview] = useState<OutcomeContractRevisionEnvelope["preview"]>();
  const [busy, setBusy] = useState<"preview" | "approve" | "">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setDraft(initialDraft(world));
    setPreview(undefined);
  }, [world]);

  function revise(field: keyof typeof draft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setPreview(undefined);
    setError("");
    setNotice("");
  }

  function revision() {
    return {
      targetOutcome: draft.targetOutcome.trim(),
      minimumAcceptableResult: draft.minimumAcceptableResult.trim(),
      successCriteria: draft.successCriteria.split("\n").map((item) => item.trim()).filter(Boolean),
      resolutionRule: draft.resolutionRule.trim()
    };
  }

  async function prepare(event: FormEvent) {
    event.preventDefault();
    setBusy("preview"); setError(""); setNotice("");
    try {
      const envelope = await post<OutcomeContractRevisionEnvelope>(`/api/cases/${world.case.id}/outcome-revision`, {
        revision: revision(),
        approve: false
      });
      setPreview(envelope.preview);
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  async function approve() {
    if (!preview) return;
    setBusy("approve"); setError(""); setNotice("");
    try {
      await post<OutcomeContractRevisionEnvelope>(`/api/cases/${world.case.id}/outcome-revision`, {
        revision: preview.after,
        approve: true,
        previewHash: preview.previewHash
      });
      setNotice("Outcome contract revision approved, versioned, and ready for new route forecasts.");
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy("");
    }
  }

  const valid = Boolean(
    draft.targetOutcome.trim()
    && draft.minimumAcceptableResult.trim()
    && draft.resolutionRule.trim()
    && draft.successCriteria.split("\n").some((item) => item.trim())
  );

  return (
    <details className="outcome-revision">
      <summary>Revise this outcome contract</summary>
      <form onSubmit={prepare}>
        <p>Preview an exact revision before approval. Any change resets current route probabilities to unquantified because their event boundary may have changed; prior values remain in immutable history.</p>
        <label>Target outcome<textarea rows={3} value={draft.targetOutcome} onChange={(event) => revise("targetOutcome", event.target.value)} /></label>
        <label>Minimum acceptable result<textarea rows={2} value={draft.minimumAcceptableResult} onChange={(event) => revise("minimumAcceptableResult", event.target.value)} /></label>
        <label>Success criteria<textarea rows={5} value={draft.successCriteria} onChange={(event) => revise("successCriteria", event.target.value)} /><small>One observable criterion per line.</small></label>
        <label>Frozen resolution rule<textarea rows={3} value={draft.resolutionRule} onChange={(event) => revise("resolutionRule", event.target.value)} /></label>
        {error && <p className="inline-error" role="alert">{error}</p>}
        {notice && <p className="success-note" role="status">{notice}</p>}
        <button className="button button--quiet" disabled={!valid || Boolean(busy)}>{busy === "preview" ? "Preparing…" : "Preview exact revision"}</button>
      </form>
      {preview && (
        <section className="outcome-revision__preview" aria-label="Exact outcome contract revision preview">
          <p className="eyebrow">Approval boundary</p>
          <h3>{preview.invalidatedRouteAssessmentIds.length} route assessment{preview.invalidatedRouteAssessmentIds.length === 1 ? "" : "s"} will become unquantified</h3>
          <dl>
            <div><dt>Target</dt><dd>{preview.after.targetOutcome}</dd></div>
            <div><dt>Minimum</dt><dd>{preview.after.minimumAcceptableResult}</dd></div>
            <div><dt>Resolution</dt><dd>{preview.after.resolutionRule}</dd></div>
          </dl>
          <p className="hash-note">Base {preview.baseWorldHash.slice(0, 16)}… · preview {preview.previewHash.slice(0, 16)}…</p>
          <button className="button button--primary" onClick={() => void approve()} disabled={Boolean(busy)}>{busy === "approve" ? "Committing…" : "Approve exact revision"}</button>
        </section>
      )}
    </details>
  );
}
