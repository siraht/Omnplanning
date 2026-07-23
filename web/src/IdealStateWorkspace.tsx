import { FormEvent, useDeferredValue, useEffect, useMemo, useState, type CSSProperties } from "react";
import { ApiError, api, post } from "./api";
import type { PlanningWorld } from "./types";
import { IdealStateEvaluationPanel } from "./IdealStateEvaluationPanel";

type Diagnostic = { severity: "error" | "warning" | "advisory"; code: string; path: string; message: string; repair?: string };
type Criterion = {
  entityId: string;
  content: {
    displayKey: string;
    statement: string;
    parentId?: string;
    obligationTier: string;
    claimRole: string;
    polarity: string;
    temporalMode: string;
    protectedObligation: boolean;
  };
};
type Bundle = {
  artifact: { id: string; revisionId: string; title: string; governanceProfile: string; version: number; semanticRootHash: string };
  principalStatements: Array<{ entityId: string; content: { verbatimText: string } }>;
  intentFacets: Array<{ entityId: string; content: { label: string; derivationType: string; reviewState: string; rationale: string } }>;
  problem: { content: { statement: string; whyItMatters: string } };
  vision: { content: { experientialDescription: string } };
  goal: { content: { statement: string } };
  criteria: Criterion[];
  fog: Array<{ entityId: string; content: { question: string; disposition: string } }>;
};
type Readiness = {
  ready: boolean;
  coverage: { reviewedLoadBearingFacets: number; coveredLoadBearingFacets: number; requiredCriteria: number; requiredCriteriaWithPath: number };
  fog: { active: number; dispositioned: number };
  authority: { criteriaWithAuthority: number; criteriaMissingAuthority: number; governedStakeholders: number };
  diagnostics: Diagnostic[];
  preflight: Array<{ code: string; question: string; evidence: string[]; severity: "challenge" | "blocker" }>;
};
type Preview = {
  committed: false;
  approvable: boolean;
  governance: { minimumProfile: string; selectedProfile: string; triggers: string[]; unresolvedInputs: string[]; downgradeRefused: boolean };
  audit: Readiness;
  bundle: Bundle;
};
type CandidateDescription = {
  status: "candidate" | "approved" | "superseded" | "abandoned";
  approvedVersion: number | null;
  envelope: { candidateRevisionId: string; impactPreviewHash: string };
  approvalHash: string | null;
  audit: Readiness;
  bundle: Bundle;
};
type CandidateReceipt = { committed: true; candidate: CandidateDescription };
type ISAInspection = { artifactId: string; approved: { bundle: Bundle; audit: Readiness } | null; manifests: CandidateDescription[] };
type PursuitCoverage = {
  tracedWorkIds: string[];
  untracedWorkIds: string[];
  pursuedCriterionIds: string[];
  uncoveredRequiredCriterionIds: string[];
  warnings: string[];
};
type RevisionImpact = {
  completeness: "complete_recorded_graph" | "bounded_partial" | "unknown";
  cutoffSequence: number;
  affected: { criterionEvaluationIds: string[]; gapAssessmentIds: string[]; analysisReceiptHashes: string[]; planningRecordIds: string[]; forecastRecordIds: string[]; traceEdgeIds: string[] };
  conservativeStaleness: { required: boolean; broadenedRecordIds: string[]; frontierNodeIds: string[]; reason?: string };
  boundaries: string[];
  receiptHash: string;
};
type HierarchyMembership = {
  membershipId: string;
  membershipRevisionId: string;
  ownerParentArtifactId: string;
  parentSemanticRootHash: string;
  childArtifactId: string;
  childSemanticRootHash: string;
  allocation: { parentCriterionId: string; childCriterionIds: string[]; mode: string; threshold?: number };
  inheritedConstraints: Array<{ constraintId: string; statement: string; originArtifactId: string }>;
};

type Draft = {
  literalGoal: string;
  whyItMatters: string;
  currentProblem: string;
  currentReality: string;
  experientialVision: string;
  minimumAcceptableState: string;
  protectedConditions: string;
  unacceptableOutcomes: string;
  stakeholders: string;
  principles: string;
  hardConstraints: string;
  observableOutcomes: string;
  resolutionRule: string;
  maintenanceCondition: string;
  materialUnknowns: string;
  metricGamingRisks: string;
};

const asLines = (value: string) => value.split("\n").map((item) => item.trim()).filter(Boolean);
const humanize = (value: string) => value.replaceAll("_", " ");

function CriterionBranch({ criterion, all, depth = 0 }: { criterion: Criterion; all: Criterion[]; depth?: number }) {
  const children = all.filter((item) => item.content.parentId === criterion.entityId);
  return (
    <li className={`isa-criterion isa-criterion--${criterion.content.claimRole}`} style={{ "--criterion-depth": depth } as CSSProperties}>
      <div>
        <span>{criterion.content.displayKey}</span>
        <strong>{criterion.content.statement}</strong>
        <small>
          {humanize(criterion.content.obligationTier)} · {humanize(criterion.content.claimRole)} · {humanize(criterion.content.temporalMode)}
          {criterion.content.protectedObligation ? " · protected" : ""}
        </small>
      </div>
      {children.length > 0 && <ol>{children.map((child) => <CriterionBranch key={child.entityId} criterion={child} all={all} depth={depth + 1} />)}</ol>}
    </li>
  );
}

function CriterionTree({ criteria }: { criteria: Criterion[] }) {
  const roots = criteria.filter((item) => !item.content.parentId || !criteria.some((candidate) => candidate.entityId === item.content.parentId));
  return <ol className="isa-criterion-tree">{roots.map((criterion) => <CriterionBranch key={criterion.entityId} criterion={criterion} all={criteria} />)}</ol>;
}

function CriterionAtlas({ criteria }: { criteria: Criterion[] }) {
  const [query, setQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(100);
  const deferredQuery = useDeferredValue(query.trim().toLocaleLowerCase("en-US"));
  const matches = useMemo(() => deferredQuery
    ? criteria.filter((criterion) => `${criterion.content.displayKey} ${criterion.content.statement}`.toLocaleLowerCase("en-US").includes(deferredQuery))
    : criteria, [criteria, deferredQuery]);
  const visible = matches.slice(0, visibleLimit);
  useEffect(() => { setVisibleLimit(100); }, [deferredQuery]);
  return <section className="isa-criteria-panel"><header><div><p className="eyebrow">Criterion atlas</p><h4>{criteria.length} testable claims</h4></div><small>Guardrails and anti-criteria carry a coral edge.</small></header>
    {criteria.length > 100 && <div className="isa-criterion-tools"><label htmlFor="isa-criterion-search">Search criteria</label><input id="isa-criterion-search" name="isa-criterion-search" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Display key or statement" /><small aria-live="polite">Showing {visible.length} of {matches.length} matching criteria. The view stays bounded; the approved projection API supports stable cursor pages.</small></div>}
    {deferredQuery ? <ol className="isa-criterion-tree">{visible.map((criterion) => <CriterionBranch key={criterion.entityId} criterion={criterion} all={[]} />)}</ol> : <CriterionTree criteria={visible} />}
    {visible.length < matches.length && <button className="button" type="button" onClick={() => setVisibleLimit((current) => current + 100)}>Show next {Math.min(100, matches.length - visible.length)} criteria</button>}
    {matches.length === 0 && <p role="status">No criteria match this search.</p>}
  </section>;
}

function TextArea({ label, value, onChange, hint, rows = 4 }: { label: string; value: string; onChange: (value: string) => void; hint?: string; rows?: number }) {
  const id = `isa-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
  return <label className="isa-field" htmlFor={id}><span id={`${id}-label`}>{label}</span><textarea id={id} name={id} autoComplete="off" aria-labelledby={`${id}-label`} aria-describedby={hint ? `${id}-hint` : undefined} rows={rows} value={value} onChange={(event) => onChange(event.target.value)} required />{hint && <small id={`${id}-hint`}>{hint}</small>}</label>;
}

/** Guided, review-first authoring workspace for a case's stable Ideal State Artifact. */
export function IdealStateWorkspace({ world }: { world: PlanningWorld }) {
  const [createdAt] = useState(() => new Date().toISOString());
  const [draft, setDraft] = useState<Draft>(() => ({
    literalGoal: world.case.userGoal,
    whyItMatters: "The completed work should create the intended real-world benefit, not merely close tasks.",
    currentProblem: `The desired state for “${world.case.userGoal}” is not yet explicit enough to govern every planning decision.`,
    currentReality: world.currentReality.baselineState,
    experientialVision: `The people responsible for ${world.case.userGoal} understand the result, trust it, and can sustain it without avoidable crisis work.`,
    minimumAcceptableState: world.outcome.minimumAcceptableResult,
    protectedConditions: world.monitoring.stopLosses.join("\n") || "No irreversible commitment occurs before its named approval gate is satisfied.",
    unacceptableOutcomes: "The checklist is completed while the intended outcome still fails.",
    stakeholders: "Decision owner\nPeople who bear the outcome's costs or risks",
    principles: "Prefer reversible learning before expensive commitment.\nPreserve evidence and decision rationale.",
    hardConstraints: world.currentReality.constraints.join("\n") || "Stay within declared legal, safety, time, and resource boundaries.",
    observableOutcomes: world.outcome.successCriteria.join("\n"),
    resolutionRule: world.outcome.resolutionRule,
    maintenanceCondition: "Review protected conditions, ownership, and evidence at the declared operating cadence.",
    materialUnknowns: world.currentReality.unknowns.join("\n") || "Which assumption would most change the selected route?",
    metricGamingRisks: "A proxy can pass while the lived outcome remains poor."
  }));
  const [sensitiveDomains, setSensitiveDomains] = useState<string[]>([]);
  const [affectedPeople, setAffectedPeople] = useState("others");
  const [dataSensitivity, setDataSensitivity] = useState("internal");
  const [externalAuthority, setExternalAuthority] = useState("present");
  const [decisionStakes, setDecisionStakes] = useState("medium");
  const [irreversibleCommitment, setIrreversibleCommitment] = useState("unknown");
  const [modelDependentDecision, setModelDependentDecision] = useState("unknown");
  const [reviewed, setReviewed] = useState(false);
  const [approvalConfirmed, setApprovalConfirmed] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [candidate, setCandidate] = useState<CandidateDescription>();
  const [approved, setApproved] = useState<Bundle>();
  const [approvedAudit, setApprovedAudit] = useState<Readiness>();
  const [busy, setBusy] = useState<"preview" | "candidate" | "approve" | "load">();
  const [error, setError] = useState("");
  const [pursuitCoverage, setPursuitCoverage] = useState<PursuitCoverage>();
  const [revisionImpact, setRevisionImpact] = useState<RevisionImpact>();
  const [hierarchyMemberships, setHierarchyMemberships] = useState<HierarchyMembership[]>([]);

  const request = useMemo(() => ({
    interviewId: `isa-web-${world.case.id}`,
    scopeId: world.case.id,
    createdAt,
    ...draft,
    protectedConditions: asLines(draft.protectedConditions),
    unacceptableOutcomes: asLines(draft.unacceptableOutcomes),
    stakeholders: asLines(draft.stakeholders),
    principles: asLines(draft.principles),
    hardConstraints: asLines(draft.hardConstraints),
    observableOutcomes: asLines(draft.observableOutcomes),
    materialUnknowns: asLines(draft.materialUnknowns),
    metricGamingRisks: asLines(draft.metricGamingRisks),
    ...(world.case.horizon.endsAt ? { horizonEndsAt: new Date(world.case.horizon.endsAt).toISOString() } : {}),
    governance: { sensitiveDomains, irreversibleCommitment, affectedPeople, dataSensitivity, externalAuthority, decisionStakes, modelDependentDecision },
    requestedProfile: "essential",
    interpretationsReviewed: reviewed
  }), [affectedPeople, createdAt, dataSensitivity, decisionStakes, draft, externalAuthority, irreversibleCommitment, modelDependentDecision, reviewed, sensitiveDomains, world.case.horizon.endsAt, world.case.id]);

  useEffect(() => {
    let active = true;
    setBusy("load");
    api<ISAInspection>(`/api/ideal-state-scopes/${encodeURIComponent(world.case.id)}`).then((result) => {
      if (!active) return;
      setApproved(result.approved?.bundle);
      setApprovedAudit(result.approved?.audit);
      setCandidate([...result.manifests].reverse().find((item) => item.status === "candidate"));
    }).catch((caught) => {
      if (!(caught instanceof ApiError && caught.status === 404)) setError(caught instanceof Error ? caught.message : "Could not load the ideal state.");
    }).finally(() => { if (active) setBusy(undefined); });
    return () => { active = false; };
  }, [world.case.id]);

  useEffect(() => {
    if (!approved) { setPursuitCoverage(undefined); return; }
    let active = true;
    api<PursuitCoverage>(`/api/ideal-states/${encodeURIComponent(approved.artifact.id)}/pursuit-coverage`, {
      method: "POST",
      body: JSON.stringify({ work: world.tasks.map((task) => ({ id: task.id })) })
    }).then((result) => {
      if (active && Array.isArray(result.tracedWorkIds) && Array.isArray(result.untracedWorkIds) && Array.isArray(result.pursuedCriterionIds) && Array.isArray(result.uncoveredRequiredCriterionIds)) setPursuitCoverage(result);
    })
      .catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : "Could not audit plan-to-intent coverage."); });
    return () => { active = false; };
  }, [approved, world.tasks]);

  useEffect(() => {
    if (!candidate || candidate.bundle.artifact.version <= 1) { setRevisionImpact(undefined); return; }
    let active = true;
    api<RevisionImpact>(`/api/ideal-state-candidates/${encodeURIComponent(candidate.envelope.candidateRevisionId)}/impact`)
      .then((result) => { if (active) setRevisionImpact(result); })
      .catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : "Could not compute the recorded-graph revision impact."); });
    return () => { active = false; };
  }, [candidate]);

  useEffect(() => {
    if (!approved) { setHierarchyMemberships([]); return; }
    let active = true;
    api<{ memberships: HierarchyMembership[] }>(`/api/ideal-state-hierarchy?artifact=${encodeURIComponent(approved.artifact.id)}`)
      .then((result) => { if (active) setHierarchyMemberships(Array.isArray(result.memberships) ? result.memberships : []); })
      .catch((caught) => { if (active) setError(caught instanceof Error ? caught.message : "Could not load hierarchy memberships."); });
    return () => { active = false; };
  }, [approved]);

  const update = (key: keyof Draft) => (value: string) => { setDraft((current) => ({ ...current, [key]: value })); setPreview(undefined); };

  async function previewArtifact(event: FormEvent) {
    event.preventDefault(); setBusy("preview"); setError(""); setApprovalConfirmed(false);
    try {
      setPreview(await api<Preview>("/api/ideal-states/preview", { method: "POST", body: JSON.stringify({ request }) }));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The ideal state could not be compiled."); }
    finally { setBusy(undefined); }
  }

  async function createCandidate() {
    setBusy("candidate"); setError("");
    try {
      const result = await post<CandidateReceipt>("/api/ideal-states", { request });
      setCandidate(result.candidate); setPreview(undefined);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The candidate could not be created."); }
    finally { setBusy(undefined); }
  }

  async function approveCandidate() {
    if (!candidate?.approvalHash) return;
    setBusy("approve"); setError("");
    try {
      const result = await post<CandidateReceipt>(`/api/ideal-state-candidates/${encodeURIComponent(candidate.envelope.candidateRevisionId)}/approve`, {
        approvalHash: candidate.approvalHash,
        approvedAt: new Date().toISOString()
      });
      setCandidate(undefined); setApproved(result.candidate.bundle); setApprovedAudit(result.candidate.audit); setApprovalConfirmed(false);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The exact candidate could not be approved."); }
    finally { setBusy(undefined); }
  }

  const activeBundle = candidate?.bundle ?? preview?.bundle ?? approved;
  const activeAudit = candidate?.audit ?? preview?.audit ?? approvedAudit;
  return (
    <section className="isa-workspace" aria-labelledby="isa-title">
      <header className="isa-heading">
        <div>
          <p className="eyebrow">Ideal State Artifact · intent before itinerary</p>
          <h2 id="isa-title">Draw the destination sharply enough to challenge the route.</h2>
          <p>Keep the principal’s words intact, expose every interpretation, then approve the exact criterion system the plan must pursue.</p>
        </div>
        <div className="isa-heading__seal" aria-label={approved ? "Approved ideal state" : candidate ? "Candidate awaiting approval" : "Draft ideal state"}>
          <span>{approved ? "SEALED" : candidate ? "REVIEW" : "DRAFT"}</span>
          <strong>{approved?.artifact.version ?? candidate?.bundle.artifact.version ?? "00"}</strong>
          <small>{approved ? "approved version" : candidate ? "candidate held" : "no mutation"}</small>
        </div>
      </header>

      {!candidate && !approved && <form className="isa-authoring" onSubmit={previewArtifact}>
        <section className="isa-authoring__section">
          <div className="isa-section-index"><span>01</span><strong>North star</strong><small>Literal intent stays literal.</small></div>
          <div className="isa-field-grid">
            <TextArea label="Your goal, in your own words" value={draft.literalGoal} onChange={update("literalGoal")} hint="This sentence is preserved verbatim and never silently rewritten." rows={3} />
            <TextArea label="Why it matters" value={draft.whyItMatters} onChange={update("whyItMatters")} rows={3} />
            <TextArea label="Problem in the present" value={draft.currentProblem} onChange={update("currentProblem")} />
            <TextArea label="Current reality" value={draft.currentReality} onChange={update("currentReality")} />
            <TextArea label="What the successful state feels like" value={draft.experientialVision} onChange={update("experientialVision")} rows={5} />
            <TextArea label="Minimum acceptable state" value={draft.minimumAcceptableState} onChange={update("minimumAcceptableState")} rows={3} />
          </div>
        </section>
        <section className="isa-authoring__section">
          <div className="isa-section-index"><span>02</span><strong>Edges & proof</strong><small>One observable item per line.</small></div>
          <div className="isa-field-grid">
            <TextArea label="Observable outcomes" value={draft.observableOutcomes} onChange={update("observableOutcomes")} hint="Each line becomes a criterion with its own identity." />
            <TextArea label="Resolution rule" value={draft.resolutionRule} onChange={update("resolutionRule")} />
            <TextArea label="Conditions to protect" value={draft.protectedConditions} onChange={update("protectedConditions")} />
            <TextArea label="Unacceptable outcomes" value={draft.unacceptableOutcomes} onChange={update("unacceptableOutcomes")} />
            <TextArea label="Maintenance after success" value={draft.maintenanceCondition} onChange={update("maintenanceCondition")} />
            <TextArea label="Metric-gaming risks" value={draft.metricGamingRisks} onChange={update("metricGamingRisks")} />
          </div>
        </section>
        <section className="isa-authoring__section">
          <div className="isa-section-index"><span>03</span><strong>Authority & fog</strong><small>Unknown is a valid answer—not a low-risk answer.</small></div>
          <div className="isa-field-grid">
            <TextArea label="Affected people and authorities" value={draft.stakeholders} onChange={update("stakeholders")} />
            <TextArea label="Principles" value={draft.principles} onChange={update("principles")} />
            <TextArea label="Hard constraints" value={draft.hardConstraints} onChange={update("hardConstraints")} />
            <TextArea label="Material unknowns" value={draft.materialUnknowns} onChange={update("materialUnknowns")} />
          </div>
          <fieldset className="isa-governance">
            <legend>Governance classification inputs</legend>
            <label>Affected people<select name="isa-affected-people" autoComplete="off" value={affectedPeople} onChange={(event) => setAffectedPeople(event.target.value)}><option value="none">None</option><option value="self_only">Self only</option><option value="others">Others</option><option value="unknown">Unknown</option></select></label>
            <label>Data sensitivity<select name="isa-data-sensitivity" autoComplete="off" value={dataSensitivity} onChange={(event) => setDataSensitivity(event.target.value)}><option value="public">Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option><option value="restricted">Restricted</option><option value="unknown">Unknown</option></select></label>
            <label>External authority<select name="isa-external-authority" autoComplete="off" value={externalAuthority} onChange={(event) => setExternalAuthority(event.target.value)}><option value="none">None</option><option value="present">Present</option><option value="unknown">Unknown</option></select></label>
            <label>Decision stakes<select name="isa-decision-stakes" autoComplete="off" value={decisionStakes} onChange={(event) => setDecisionStakes(event.target.value)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="unknown">Unknown</option></select></label>
            <label>Irreversible commitment<select name="isa-irreversible-commitment" autoComplete="off" value={irreversibleCommitment} onChange={(event) => setIrreversibleCommitment(event.target.value)}><option value="no">No</option><option value="yes">Yes</option><option value="unknown">Unknown</option></select></label>
            <label>Model-dependent decision<select name="isa-model-dependent-decision" autoComplete="off" value={modelDependentDecision} onChange={(event) => setModelDependentDecision(event.target.value)}><option value="no">No</option><option value="yes">Yes</option><option value="unknown">Unknown</option></select></label>
            <div className="isa-domain-flags"><span>Sensitive domains</span>{["medical", "legal", "financial", "safety", "employment", "mental_health", "regulated", "other"].map((domain) => <label key={domain}><input type="checkbox" name="isa-sensitive-domains" value={domain} checked={sensitiveDomains.includes(domain)} onChange={() => setSensitiveDomains((current) => current.includes(domain) ? current.filter((item) => item !== domain) : [...current, domain])} />{humanize(domain)}</label>)}</div>
          </fieldset>
        </section>
        <label className="isa-review-check"><input type="checkbox" name="isa-interpretations-reviewed" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} /><span><strong>I reviewed the intended interpretations.</strong> The compiler may propose derived facets, but they remain visibly distinct from my literal statement.</span></label>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <button className="button button--primary" disabled={busy === "preview"}>{busy === "preview" ? "Compiling without writes…" : "Compile review artifact"}<span aria-hidden="true">↗</span></button>
      </form>}

      {activeBundle && <section className="isa-review-surface" aria-live="polite">
        <header>
          <div><p className="eyebrow">Compiled review surface</p><h3>{activeBundle.artifact.title}</h3></div>
          <span className={`isa-profile isa-profile--${activeBundle.artifact.governanceProfile}`}>{humanize(activeBundle.artifact.governanceProfile)} profile</span>
        </header>
        <div className="isa-intent-ledger">
          <article className="isa-intent-ledger__literal"><span>Principal · literal</span><blockquote>{activeBundle.principalStatements[0]?.content.verbatimText}</blockquote><small>Immutable source wording</small></article>
          <article className="isa-intent-ledger__derived"><span>System · derived interpretations</span>{activeBundle.intentFacets.map((facet) => <div key={facet.entityId}><strong>{facet.content.label}</strong><small>{humanize(facet.content.reviewState)} · {humanize(facet.content.derivationType)}</small></div>)}</article>
        </div>
        <div className="isa-review-grid">
          <article><span>Problem</span><p>{activeBundle.problem.content.statement}</p></article>
          <article><span>Vision</span><p>{activeBundle.vision.content.experientialDescription}</p></article>
          <article><span>Goal</span><p>{activeBundle.goal.content.statement}</p></article>
        </div>
        <CriterionAtlas criteria={activeBundle.criteria} />
        {activeAudit && <section className="isa-audit-panel">
          <header><div><p className="eyebrow">Readiness audit</p><h4>{activeAudit.diagnostics.some((item) => item.severity === "error") ? "Resolve semantic errors before approval" : activeAudit.ready ? "Structurally ready for deliberate approval" : "Approvable intent; pursuit paths still needed"}</h4></div><strong>{activeAudit.diagnostics.filter((item) => item.severity === "error").length} errors</strong></header>
          <dl><div><dt>Intent coverage</dt><dd>{activeAudit.coverage.coveredLoadBearingFacets}/{activeAudit.coverage.reviewedLoadBearingFacets}</dd></div><div><dt>Execution paths</dt><dd>{activeAudit.coverage.requiredCriteriaWithPath}/{activeAudit.coverage.requiredCriteria}</dd></div><div><dt>Active fog</dt><dd>{activeAudit.fog.active}</dd></div><div><dt>Authority gaps</dt><dd>{activeAudit.authority.criteriaMissingAuthority}</dd></div></dl>
          <ol>{activeAudit.preflight.map((item) => <li key={item.code} className={item.severity === "blocker" ? "is-blocker" : ""}><span>{item.severity}</span><p>{item.question}</p></li>)}</ol>
          {activeAudit.diagnostics.length > 0 && <details><summary>{activeAudit.diagnostics.length} semantic diagnostics</summary>{activeAudit.diagnostics.map((item) => <article key={`${item.code}-${item.path}`}><strong>{item.severity} · {humanize(item.code)}</strong><p>{item.message}</p>{item.repair && <small>{item.repair}</small>}</article>)}</details>}
        </section>}
        {preview && <div className="isa-commit-bar"><div><span>PREVIEW / NO WRITES</span><p>{preview.approvable ? "This reviewed artifact can be staged as a candidate." : "Review the interpretations and resolve semantic errors first."}</p></div><button className="button button--primary" type="button" disabled={!preview.approvable || busy === "candidate"} onClick={createCandidate}>{busy === "candidate" ? "Holding candidate…" : "Create exact candidate"}<span aria-hidden="true">→</span></button></div>}
        {candidate && <div className="isa-approval-dock"><div><span>CANDIDATE HELD · CASE UNCHANGED</span><code translate="no">{candidate.envelope.impactPreviewHash}</code><p>Approval will make this exact semantic root the current ISA. It still does not generate or mutate tasks.</p></div><label><input type="checkbox" name="isa-exact-approval-confirmed" checked={approvalConfirmed} onChange={(event) => setApprovalConfirmed(event.target.checked)} /> I reviewed the literal intent, derived facets, criterion tree, audit, and exact impact hash.</label><button className="button button--primary" disabled={!approvalConfirmed || busy === "approve"} onClick={approveCandidate}>{busy === "approve" ? "Sealing…" : "Approve this exact ISA"}<span aria-hidden="true">◆</span></button></div>}
        {candidate && candidate.bundle.artifact.version > 1 && <section className="isa-audit-panel" aria-labelledby="isa-impact-title">
          <header><div><p className="eyebrow">Revision blast radius</p><h4 id="isa-impact-title">{revisionImpact ? humanize(revisionImpact.completeness) : "Computing bounded recorded-graph impact…"}</h4></div>{revisionImpact && <strong>{revisionImpact.conservativeStaleness.required ? "CONSERVATIVE STALENESS" : "COMPLETE RECORDED GRAPH"}</strong>}</header>
          {revisionImpact && <><dl><div><dt>Evaluations affected</dt><dd>{revisionImpact.affected.criterionEvaluationIds.length}</dd></div><div><dt>Planning records affected</dt><dd>{revisionImpact.affected.planningRecordIds.length}</dd></div><div><dt>Forecasts affected</dt><dd>{revisionImpact.affected.forecastRecordIds.length}</dd></div><div><dt>Trace cutoff</dt><dd>{revisionImpact.cutoffSequence}</dd></div></dl>
            {revisionImpact.conservativeStaleness.reason && <p><strong>Approval warning.</strong> {revisionImpact.conservativeStaleness.reason}</p>}
            <details><summary>Impact receipt and honesty boundary</summary><code translate="no">{revisionImpact.receiptHash}</code><ul>{revisionImpact.boundaries.map((boundary) => <li key={boundary}>{boundary}</li>)}</ul></details></>}
        </section>}
        {approved && <nav className="isa-export-rack" aria-label="Ideal state exports"><span>Approved artifact exports</span>{["human", "resume", "portable", "audit"].map((profile) => <a key={profile} href={`/api/ideal-states/${encodeURIComponent(approved.artifact.id)}/export?profile=${profile}&format=markdown`} download>{profile}.md</a>)}</nav>}
        {approved && hierarchyMemberships.length > 0 && <section className="isa-audit-panel" aria-labelledby="isa-hierarchy-title">
          <header><div><p className="eyebrow">Primary hierarchy</p><h4 id="isa-hierarchy-title">Exact parent and child semantic roots</h4></div><strong>{hierarchyMemberships.length} active membership{hierarchyMemberships.length === 1 ? "" : "s"}</strong></header>
          <ol>{hierarchyMemberships.map((membership) => <li key={membership.membershipRevisionId}><strong>{membership.ownerParentArtifactId === approved.artifact.id ? "Owns child" : "Owned by parent"}</strong><p><code translate="no">{membership.ownerParentArtifactId}</code> → <code translate="no">{membership.childArtifactId}</code></p><small>{humanize(membership.allocation.mode)} allocation · {membership.allocation.childCriterionIds.length} child criteria · {membership.inheritedConstraints.length} inherited constraints</small></li>)}</ol>
          <p><strong>Hierarchy is not automatic closure.</strong> Child completion remains insufficient while a required integration bridge is unverified, stale, or disputed.</p>
        </section>}
        {approved && pursuitCoverage && <section className="isa-audit-panel" aria-labelledby="isa-pursuit-title">
          <header><div><p className="eyebrow">Intent → pursuit</p><h4 id="isa-pursuit-title">{pursuitCoverage.untracedWorkIds.length ? "The plan still contains untraced work" : "Every current task has a recorded purpose link"}</h4></div><strong>{pursuitCoverage.tracedWorkIds.length}/{world.tasks.length} tasks traced</strong></header>
          <dl><div><dt>Untraced work</dt><dd>{pursuitCoverage.untracedWorkIds.length}</dd></div><div><dt>Criteria pursued</dt><dd>{pursuitCoverage.pursuedCriterionIds.length}</dd></div><div><dt>Required criteria without work</dt><dd>{pursuitCoverage.uncoveredRequiredCriterionIds.length}</dd></div></dl>
          {pursuitCoverage.untracedWorkIds.length > 0 && <details><summary>Inspect untraced task identities</summary><ul>{pursuitCoverage.untracedWorkIds.map((id) => <li key={id}><code translate="no">{id}</code></li>)}</ul></details>}
          <p><strong>Coverage is not completion.</strong> Task status cannot satisfy an outcome criterion; only a separate eligible evaluation can do that.</p>
        </section>}
        {approved && approved.criteria.some((criterion) => Boolean((criterion.content as Criterion["content"] & { atomicity?: unknown }).atomicity)) && Array.isArray((approved as Bundle & { verificationPolicies?: unknown[] }).verificationPolicies) && <IdealStateEvaluationPanel bundle={approved} onError={setError} />}
      </section>}
      {busy === "load" && <p role="status">Checking for an existing ideal state…</p>}
    </section>
  );
}
