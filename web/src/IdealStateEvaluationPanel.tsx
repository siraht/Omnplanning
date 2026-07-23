import { FormEvent, useMemo, useState } from "react";
import { api, post } from "./api";

type EvaluationPreview = {
  approvalHash: string;
  requestedResult: string;
  effectiveResult: string;
  reviewMode: string;
  approvable: boolean;
  blockers: string[];
  warnings: string[];
  evidenceHealth: { eligible: number; ineligible: number; contextOnly: number; dependenceGroups: number; coverageLimited: boolean };
  semanticBoundary: string;
};

/** Human evidence-review path that keeps current reality and evaluation separate from the approved ideal state. */
export function IdealStateEvaluationPanel({ bundle, onError }: { bundle: any; onError: (message: string) => void }) {
  const leaves = bundle.criteria.filter((criterion: any) => criterion.content.atomicity.mode === "leaf" && criterion.content.lifecycleState === "active");
  const [criterionId, setCriterionId] = useState(leaves[0]?.entityId ?? "");
  const [observation, setObservation] = useState("");
  const [modality, setModality] = useState("observation");
  const [claimedResult, setClaimedResult] = useState("pass");
  const [validUntil, setValidUntil] = useState("");
  const [coverage, setCoverage] = useState("complete");
  const [preview, setPreview] = useState<EvaluationPreview>();
  const [request, setRequest] = useState<any>();
  const [approved, setApproved] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const criterion = leaves.find((item: any) => item.entityId === criterionId);
  const policy = bundle.verificationPolicies.find((item: any) => item.revisionId === criterion?.content.verificationPolicyRevisionId);
  const check = policy?.content.checks[0];
  const authorityIds = useMemo(() => criterion?.content.authority.map((item: any) => item.authorityId) ?? [], [criterion]);

  async function previewEvaluation(event: FormEvent) {
    event.preventDefault();
    if (!criterion || !check || !observation.trim()) return;
    setBusy(true); onError(""); setApproved(false); setConfirmed(false);
    try {
      const now = new Date().toISOString();
      const evidenceId = `evidence.web.${crypto.randomUUID()}`;
      const contentDigest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(observation.trim())))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      const snapshotBody = {
        id: `ics_${crypto.randomUUID()}`,
        artifactId: bundle.artifact.id,
        artifactSemanticRootHash: bundle.artifact.semanticRootHash,
        informationCutoff: now,
        acceptedObservationIds: [evidenceId],
        currentClaimIds: [], resourceState: {}, activeOperationalBounds: [], stakeholderObservationIds: [], unresolvedConflicts: [], missingness: coverage === "complete" ? [] : ["The observation window is not completely monitored."],
        collectionCoverage: { required: false, missingOrCensoredIntervalsPolicy: "Keep incomplete windows indeterminate.", lateArrivalPolicy: "Reopen when late evidence arrives.", nonDetectionConclusion: "none" },
        observationLatency: "Evidence available at this review.", createdAt: now,
        actorSource: { actorId: "local-user", actorType: "user", source: "web evidence review" }
      };
      const sealed = await api<{ committed: false; currentState: any }>("/api/ideal-state-current-states/preview", { method: "POST", body: JSON.stringify({ currentState: snapshotBody }) });
      await post(`/api/ideal-states/${encodeURIComponent(bundle.artifact.id)}/current-states`, { currentState: sealed.currentState });
      const evaluationRequest = {
        contractVersion: "1.0", evaluationId: `ice_${crypto.randomUUID()}`, bundle, criterionId, currentState: sealed.currentState,
        evidence: [{ evidenceId, checkId: check.checkId, role: check.requiredEvidenceRoles[0], modality, scope: check.scope, observedAt: now, availableAt: now, ...(validUntil ? { validUntil: new Date(validUntil).toISOString() } : {}), producerId: "evidence-provider", producerCapabilityIds: [check.evaluatorCapabilityId], authorityIds, contentHash: `sha256:${contentDigest}`, ...(coverage === "complete" ? {} : { observationCoverage: { observed: 1, expected: 2, censored: 1, monitoringOutage: coverage === "outage" } }) }],
        checkOutcomes: [{ checkId: check.checkId, claimedResult, evidenceIds: [evidenceId], diagnostic: observation.trim() }],
        evaluator: { id: "local-user", capabilityIds: [check.evaluatorCapabilityId], authorityIds, producedEvidenceIds: [] },
        evaluatedAt: now, evaluationWindow: check.evaluationWindow, methodProvenance: "Human-reviewed web evidence workflow.", thresholdInputs: {}, idempotencyKey: `web:${evidenceId}`
      };
      const result = await api<EvaluationPreview>("/api/ideal-state-evaluations/preview", { method: "POST", body: JSON.stringify({ request: evaluationRequest }) });
      setRequest(evaluationRequest); setPreview(result);
    } catch (caught) { onError(caught instanceof Error ? caught.message : "The evidence could not be reviewed."); }
    finally { setBusy(false); }
  }

  async function approve() {
    if (!preview || !request) return;
    setBusy(true); onError("");
    try {
      await post("/api/ideal-state-evaluations/approve", { request, approvalHash: preview.approvalHash });
      setApproved(true); setConfirmed(false);
    } catch (caught) { onError(caught instanceof Error ? caught.message : "The evaluation could not be approved."); }
    finally { setBusy(false); }
  }

  return <section className="isa-audit-panel" aria-labelledby="isa-evidence-title">
    <header><div><p className="eyebrow">Reality check</p><h4 id="isa-evidence-title">Evaluate an outcome without changing its definition</h4></div><strong>{approved ? "recorded" : preview ? "review" : "new"}</strong></header>
    <form className="isa-field-grid" onSubmit={previewEvaluation}>
      <label className="isa-field"><span>Criterion</span><select name="isa-evaluation-criterion" autoComplete="off" value={criterionId} onChange={(event) => { setCriterionId(event.target.value); setPreview(undefined); }} aria-label="Criterion to evaluate">{leaves.map((item: any) => <option key={item.entityId} value={item.entityId}>{item.content.displayKey} · {item.content.statement}</option>)}</select></label>
      <label className="isa-field"><span>Evidence modality</span><select name="isa-evaluation-modality" autoComplete="off" value={modality} onChange={(event) => setModality(event.target.value)} aria-label="Evidence modality"><option value="observation">Observation</option><option value="document">Document</option><option value="human_attestation">Human experience attestation</option><option value="external_authority_record">External authority record</option><option value="instrument_measurement">Instrument measurement</option><option value="experiment_result">Experiment result</option><option value="forecast">Forecast—not an observed outcome</option></select></label>
      <label className="isa-field"><span>Claimed check result</span><select name="isa-evaluation-claimed-result" autoComplete="off" value={claimedResult} onChange={(event) => setClaimedResult(event.target.value)} aria-label="Claimed check result"><option value="pass">Pass</option><option value="fail">Fail</option><option value="indeterminate">Indeterminate</option><option value="disputed">Disputed</option></select></label>
      <label className="isa-field"><span>Observation coverage</span><select name="isa-evaluation-coverage" autoComplete="off" value={coverage} onChange={(event) => setCoverage(event.target.value)} aria-label="Observation coverage"><option value="complete">Complete for this check</option><option value="partial">Partially observed</option><option value="outage">Monitoring outage</option></select></label>
      <label className="isa-field"><span>Evidence expiry (optional)</span><input name="isa-evaluation-expiry" autoComplete="off" type="datetime-local" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} /></label>
      <label className="isa-field"><span>What was observed and how?</span><textarea name="isa-evaluation-observation" autoComplete="off" rows={4} value={observation} onChange={(event) => setObservation(event.target.value)} required /></label>
      <button className="button button--primary" disabled={busy}>{busy ? "Checking eligibility…" : "Preview evidence judgment"}</button>
    </form>
    {preview && <div aria-live="polite"><p><strong>Requested:</strong> {preview.requestedResult.replaceAll("_", " ")} · <strong>Effective:</strong> {preview.effectiveResult.replaceAll("_", " ")}</p><p>{preview.semanticBoundary}</p><dl><div><dt>Eligible evidence</dt><dd>{preview.evidenceHealth.eligible}</dd></div><div><dt>Excluded evidence</dt><dd>{preview.evidenceHealth.ineligible}</dd></div><div><dt>Coverage limited</dt><dd>{preview.evidenceHealth.coverageLimited ? "yes" : "no"}</dd></div></dl>{preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}{!approved && <><label className="isa-review-check"><input type="checkbox" name="isa-evaluation-confirmed" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> I reviewed the evidence eligibility, effective result, authority, and exact evaluation.</label><button className="button button--primary" type="button" disabled={!confirmed || !preview.approvable || busy} onClick={approve}>Approve exact evaluation</button></>}</div>}
  </section>;
}
