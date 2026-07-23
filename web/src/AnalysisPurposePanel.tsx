import { useEffect, useState } from "react";
import { ApiError, api } from "./api";
import type { PlanningWorld } from "./types";

type Criterion = {
  entityId: string;
  revisionId: string;
  content: {
    displayKey: string;
    statement: string;
    claimRole: string;
    lifecycleState: string;
    atomicity: { mode: string };
  };
};

type Bundle = {
  artifact: { id: string; version: number; revisionId: string; semanticRootHash: string };
  criteria: Criterion[];
};

type ISAInspection = { approved: { bundle: Bundle } | null };

export type AnalysisPurposeSlice = {
  sliceId: string;
  expiresAt: string;
  source: { artifactId: string; artifactVersion: number; semanticRootHash: string };
  purpose: {
    criterionLinks: Array<{ criterionId: string; statement: string }>;
  };
  disclosureManifest: {
    fieldsDisclosed: string[];
    fieldsRedacted: string[];
    fieldsOmitted: string[];
  };
  [key: string]: unknown;
};

type PurposePreview = {
  slice: AnalysisPurposeSlice;
  sliceHash: string;
  disclosure: {
    selectedCriterionCount: number;
    selectedMeasurementCount: number;
    selectedFogCount: number;
    disclosedFieldCount: number;
    omittedCategories: string[];
  };
  machineValidatedClaims: string[];
  humanAttestedClaims: string[];
  boundaries: string[];
};

/** Review the exact ISA projection disclosed to one Omndiction forecast capability. */
export function AnalysisPurposePanel({
  world,
  capabilityId,
  onChange
}: {
  world: PlanningWorld;
  capabilityId: "financial_runway" | "service_capacity";
  onChange: (purpose: AnalysisPurposeSlice | undefined, required: boolean) => void;
}) {
  const [bundle, setBundle] = useState<Bundle>();
  const [criterionId, setCriterionId] = useState("");
  const [decisionThreshold, setDecisionThreshold] = useState(
    capabilityId === "financial_runway"
      ? "Prefer a policy only when its shortfall risk and downside balance improve under the same frozen assumptions."
      : "Prefer a policy only when overload and deadline-miss risk improve without violating protected constraints."
  );
  const [reviewed, setReviewed] = useState(false);
  const [preview, setPreview] = useState<PurposePreview>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setBusy(true);
    api<ISAInspection>(`/api/ideal-state-scopes/${encodeURIComponent(world.case.id)}`)
      .then((inspection) => {
        if (!active) return;
        const approved = inspection.approved?.bundle;
        setBundle(approved);
        const first = approved?.criteria.find((criterion) =>
          criterion.content.atomicity.mode === "leaf" && criterion.content.lifecycleState === "active"
        );
        setCriterionId(first?.entityId ?? "");
        onChange(undefined, Boolean(approved));
      })
      .catch((caught) => {
        if (!active) return;
        if (caught instanceof ApiError && caught.status === 404) {
          setBundle(undefined);
          onChange(undefined, false);
        } else {
          setError(caught instanceof Error ? caught.message : "The approved ideal state could not be loaded.");
          onChange(undefined, true);
        }
      })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [capabilityId, world.case.id]);

  const eligible = bundle?.criteria.filter((criterion) =>
    criterion.content.atomicity.mode === "leaf" && criterion.content.lifecycleState === "active"
  ) ?? [];

  function invalidate() {
    setPreview(undefined);
    onChange(undefined, Boolean(bundle));
  }

  async function previewPurpose() {
    if (!bundle || !criterionId || !reviewed) return;
    setBusy(true);
    setError("");
    try {
      const now = new Date();
      const actionIds = [`reference:${world.case.id}`, ...world.routes.map((route) => route.id)];
      if (actionIds.length < 2) actionIds.push("action.no-change");
      const result = await api<PurposePreview>(
        `/api/ideal-states/${encodeURIComponent(bundle.artifact.id)}/analysis-purposes/preview`,
        {
          method: "POST",
          body: JSON.stringify({
            request: {
              criterionIds: [criterionId],
              analysisKind: "forecast",
              capabilityId,
              querySemantics: "passive_forecast",
              createdAt: now.toISOString(),
              expiresAt: new Date(now.getTime() + 30 * 60 * 1_000).toISOString(),
              informationCutoff: now.toISOString(),
              reviewedBy: "local-user",
              reviewedAt: now.toISOString(),
              actionAuthority: "not_requested",
              decision: {
                decisionId: `decision.${capabilityId.replaceAll("_", "-")}`,
                question: capabilityId === "financial_runway"
                  ? "Which declared operating policy best protects financial runway?"
                  : "Which declared operating policy best protects service capacity?",
                actionIds,
                resultWouldChangeDecision: decisionThreshold,
                decisionRuleProfile: "robust_expected_utility/1"
              },
              prohibitedUses: [
                "Do not interpret the passive forecast as an intervention effect.",
                "Do not close the linked ideal-state criterion from this forecast."
              ],
              containsPersonalData: false,
              reconciliationToken: `reconcile:${bundle.artifact.id}:v${bundle.artifact.version}:${capabilityId}`
            }
          })
        }
      );
      setPreview(result);
      onChange(result.slice, true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The purpose preview could not be prepared.");
      onChange(undefined, true);
    } finally {
      setBusy(false);
    }
  }

  if (busy && !bundle) {
    return <aside className="purpose-panel purpose-panel--loading" aria-live="polite">Checking for an approved ideal state…</aside>;
  }
  if (!bundle) {
    return <aside className="purpose-panel purpose-panel--optional"><strong>No approved ideal state is linked.</strong><p>This lab can run in legacy unbound mode. Approve an Ideal State Artifact to get criterion-bound disclosure and receipts.</p></aside>;
  }
  return <aside className="purpose-panel" aria-label="Analysis purpose review">
    <header><div><p className="eyebrow">Purpose and disclosure gate</p><h3>Bind this run to an approved outcome</h3></div><span className={preview ? "purpose-status purpose-status--ready" : "purpose-status"}>{preview ? "Reviewed" : "Required"}</span></header>
    <p>Select the criterion this analysis serves. Omnplanning sends only this bounded projection—not principal statements, stakeholder records, evidence bodies, or unrelated criteria.</p>
    <label>Linked leaf criterion<select name="analysis-purpose-criterion" autoComplete="off" value={criterionId} onChange={(event) => { setCriterionId(event.target.value); invalidate(); }}>{eligible.map((criterion) => <option key={criterion.entityId} value={criterion.entityId}>{criterion.content.displayKey} · {criterion.content.statement}</option>)}</select></label>
    <label>What result would change the decision?<textarea name="analysis-purpose-decision-threshold" autoComplete="off" rows={3} value={decisionThreshold} onChange={(event) => { setDecisionThreshold(event.target.value); invalidate(); }} /></label>
    <label className="confirmation-check"><input type="checkbox" name="analysis-purpose-reviewed" checked={reviewed} onChange={(event) => { setReviewed(event.target.checked); invalidate(); }} /><span>I attest that this criterion is substantively relevant and approve the minimum disclosure shown below.</span></label>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <button type="button" className="button button--quiet" disabled={busy || !reviewed || !criterionId} onClick={previewPurpose}>{busy ? "Validating purpose…" : preview ? "Refresh reviewed purpose" : "Review exact disclosure"}</button>
    {preview && <div className="purpose-receipt" aria-live="polite">
      <div className="purpose-claim-grid"><section><b>Machine validated</b><ul>{preview.machineValidatedClaims.map((claim) => <li key={claim}>{claim}</li>)}</ul></section><section><b>Human attested</b><ul>{preview.humanAttestedClaims.map((claim) => <li key={claim}>{claim}</li>)}</ul></section></div>
      <details><summary>Exact disclosure · {preview.disclosure.disclosedFieldCount} fields</summary><dl><div><dt>Disclosed</dt><dd>{preview.slice.disclosureManifest.fieldsDisclosed.join(", ")}</dd></div><div><dt>Redacted</dt><dd>{preview.slice.disclosureManifest.fieldsRedacted.join(", ")}</dd></div><div><dt>Omitted</dt><dd>{preview.slice.disclosureManifest.fieldsOmitted.join(", ")}</dd></div><div><dt>Slice hash</dt><dd>{preview.sliceHash}</dd></div><div><dt>Expires</dt><dd>{new Date(preview.slice.expiresAt).toLocaleString()}</dd></div></dl></details>
      <p>{preview.boundaries.at(-1)}</p>
    </div>}
  </aside>;
}
