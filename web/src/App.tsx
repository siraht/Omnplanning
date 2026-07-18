import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, post } from "./api";
import type {
  CompilePreview,
  EvidenceIngestionPreview,
  EvidenceProposal,
  ForecastEnvelope,
  InterviewState,
  PlanningWorld,
  Question,
  RecentCase,
  Route,
  RoutePlanningEnvelope,
  RoutePlanningRequestSnapshot,
  RoutePlanningResult
} from "./types";

const requiredQuestionIds = [
  "safety_domains",
  "success_criteria",
  "minimum_result",
  "resolution_rule",
  "horizon_end",
  "current_reality",
  "constraints",
  "resources",
  "route_ideas"
];

type View = "loading" | "create" | "interview" | "review" | "workspace";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function formatDate(value?: string): string {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? "brand--compact" : ""}`} aria-label="Omnplanning">
      <span className="brand__mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>Omnplanning</span>
    </div>
  );
}

function StatusLine({ state }: { state: "checking" | "ready" | "reduced" }) {
  return (
    <div className={`system-status system-status--${state}`}>
      <span aria-hidden="true" />
      {state === "checking" ? "Checking local runtime" : state === "ready" ? "Local runtime ready" : "Planning available · forecasting reduced"}
    </div>
  );
}

function CreatePlan({ onCreated, onResume }: { onCreated: (state: InterviewState) => void; onResume: (record: RecentCase) => void }) {
  const [goal, setGoal] = useState("");
  const [template, setTemplate] = useState("business_launch");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recentCases, setRecentCases] = useState<RecentCase[]>([]);

  useEffect(() => {
    api<{ cases: RecentCase[] }>("/api/cases")
      .then((result) => setRecentCases(result.cases ?? []))
      .catch(() => setRecentCases([]));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!goal.trim()) return;
    setBusy(true);
    setError("");
    try {
      const created = await post<{ caseId: string }>("/api/cases", { goal, template });
      localStorage.setItem("omnplanning.caseId", created.caseId);
      const interview = await post<InterviewState>("/api/interview/start", { caseId: created.caseId });
      localStorage.setItem("omnplanning.interviewId", interview.interviewId);
      onCreated(interview);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="welcome">
      <section className="welcome__story" aria-labelledby="welcome-title">
        <p className="eyebrow">Local-first planning system · Field note 01</p>
        <h1 id="welcome-title">Turn a consequential goal into a plan you can interrogate.</h1>
        <p className="welcome__lede">
          Build backwards from observable success, compare genuinely different routes, and keep every assumption,
          forecast, and change attached to its evidence.
        </p>
        <ol className="method-strip" aria-label="Planning method">
          <li><span>01</span> Define what counts</li>
          <li><span>02</span> Map constraints</li>
          <li><span>03</span> Test distinct routes</li>
          <li><span>04</span> Revise from evidence</li>
        </ol>
      </section>

      <div className="start-column">
      <section className="start-card" aria-labelledby="start-title">
        <div className="start-card__index">NEW CASE / 001</div>
        <h2 id="start-title">What are you trying to make true?</h2>
        <p>Start rough. The interview will turn the goal into explicit, reviewable fields.</p>
        <form onSubmit={submit}>
          <label htmlFor="goal">Your goal</label>
          <textarea
            id="goal"
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder="Launch a sustainable consulting offer in 90 days…"
            rows={4}
            required
            autoFocus
          />
          <label htmlFor="template">Planning lens</label>
          <select id="template" value={template} onChange={(event) => setTemplate(event.target.value)}>
            <option value="business_launch">Business launch</option>
            <option value="skill_acquisition">Skill acquisition</option>
            <option value="decision_evaluation">Decision evaluation</option>
          </select>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="button button--primary button--wide" disabled={busy || !goal.trim()}>
            {busy ? "Opening the fieldbook…" : "Begin planning"}
            <span aria-hidden="true">↗</span>
          </button>
        </form>
        <p className="privacy-note"><span aria-hidden="true">◇</span> Stored locally. No AI provider is required.</p>
      </section>
      {recentCases.length > 0 && (
        <section className="recent-cases" aria-labelledby="recent-title">
          <div><p className="eyebrow">Preserved locally</p><h2 id="recent-title">Recent plans</h2></div>
          <div className="recent-cases__list">
            {recentCases.slice(0, 4).map((record) => (
              <button key={record.id} onClick={() => onResume(record)}>
                <span>{record.userGoal}</span>
                <small>{record.interview?.status === "compiled" ? `${record.versionCount} versions` : `Interview ${record.interview?.status ?? record.status}`} · Updated {formatDate(record.updatedAt)}</small>
                <b aria-hidden="true">→</b>
              </button>
            ))}
          </div>
        </section>
      )}
      </div>
    </main>
  );
}

function AnswerField({ question, onSubmit, busy }: { question: Question; onSubmit: (answer: string | string[]) => void; busy: boolean }) {
  const [text, setText] = useState("");
  const [flags, setFlags] = useState<string[]>([]);
  const options = ["financial", "employment", "legal", "medical", "safety", "mental_health", "other"];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (question.answerType === "safety_flags") onSubmit(flags);
    else if (question.answerType === "list") onSubmit(text.split("\n").map((item) => item.trim()).filter(Boolean));
    else onSubmit(text.trim());
  }

  const valid = question.answerType === "safety_flags" || Boolean(text.trim());
  return (
    <form className="answer-form" onSubmit={submit}>
      {question.answerType === "safety_flags" ? (
        <fieldset className="flag-grid">
          <legend className="sr-only">Sensitive domains</legend>
          {options.map((option) => (
            <label key={option} className={flags.includes(option) ? "flag flag--selected" : "flag"}>
              <input
                type="checkbox"
                checked={flags.includes(option)}
                onChange={() => setFlags((current) => current.includes(option) ? current.filter((item) => item !== option) : [...current, option])}
              />
              <span>{option.replace("_", " ")}</span>
            </label>
          ))}
        </fieldset>
      ) : question.answerType === "date" ? (
        <>
          <input
            className="answer-input"
            aria-label={question.prompt}
            aria-describedby="date-answer-hint"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            pattern="\d{4}-\d{2}-\d{2}"
            placeholder="YYYY-MM-DD"
            value={text}
            onChange={(event) => setText(event.target.value)}
            required
            autoFocus
          />
          <p className="field-hint" id="date-answer-hint">Use four digits for the year, then month and day, for example 2026-10-31.</p>
        </>
      ) : (
        <textarea
          className="answer-textarea"
          aria-label={question.prompt}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={question.answerType === "list" ? `${question.examples[0]}\nAdd another on a new line` : question.examples[0]}
          rows={question.answerType === "list" ? 6 : 5}
          required
          autoFocus
        />
      )}
      {question.answerType === "list" && <p className="field-hint">One item per line. Keep hard limits separate from preferences.</p>}
      {question.answerType === "safety_flags" && <p className="field-hint">Leave all unselected when none apply.</p>}
      <button className="button button--primary" disabled={busy || !valid}>
        {busy ? "Recording…" : "Record and continue"}<span aria-hidden="true">→</span>
      </button>
    </form>
  );
}

function Interview({ state, onAnswered, onReady }: { state: InterviewState; onAnswered: (state: InterviewState) => void; onReady: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const question = state.question ?? (state.status === "ready" ? state.optionalQuestions?.[0] : undefined);
  const optional = Boolean(question && !question.requiredForCompile);
  const index = optional ? requiredQuestionIds.length : question ? requiredQuestionIds.indexOf(question.id) : requiredQuestionIds.length;
  const progress = Math.max(0, ((index + (question ? 0 : 1)) / requiredQuestionIds.length) * 100);

  async function answer(value: string | string[]) {
    if (!question) return;
    setBusy(true);
    setError("");
    try {
      const updated = await post<InterviewState>("/api/interview/answer", {
        interviewId: state.interviewId,
        questionId: question.id,
        answer: value
      });
      onAnswered(updated);
      if (updated.status === "ready" && (updated.optionalQuestions?.length ?? 0) === 0) onReady();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (!question) return <main id="main-content" className="center-state"><div className="spinner" /><p>Preparing your review…</p></main>;
  return (
    <main id="main-content" className="interview-shell">
      <aside className="interview-rail" aria-label="Interview progress">
        <p className="eyebrow">Minimum planning interview</p>
        <div className="progress-number">{optional ? "✓" : String(index + 1).padStart(2, "0")}<span>/{requiredQuestionIds.length}</span></div>
        <div className="progress-track" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
        <p>Each answer changes a named part of the plan. You’ll review the full compilation before anything is committed.</p>
        <dl>
          <div><dt>Touches</dt><dd>{question.affectedFields.join(", ")}</dd></div>
          <div><dt>Mode</dt><dd>Deterministic · local</dd></div>
        </dl>
      </aside>
      <section className="question-card" aria-labelledby="question-title">
        <p className="question-card__type">{optional ? "Optional refinement" : "Required field"} · {question.answerType.replace("_", " ")}</p>
        <h1 id="question-title">{question.prompt}</h1>
        <div className="why-note"><span>WHY THIS MATTERS</span><p>{question.why}</p></div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <AnswerField key={question.id} question={question} onSubmit={answer} busy={busy} />
        {optional && <button className="text-button optional-skip" onClick={onReady}>Review without optional details</button>}
      </section>
    </main>
  );
}

function Review({ preview, onApprove, busy, error }: { preview: CompilePreview; onApprove: () => void; busy: boolean; error: string }) {
  const changes = preview.proposedChanges;
  return (
    <main id="main-content" className="review-shell">
      <header className="review-heading">
        <p className="eyebrow">Compilation preview · No changes committed</p>
        <h1>Read the plan before it becomes the plan.</h1>
        <p>The compiler mapped your answers into explicit outcome, reality, route, safety, and uncertainty records.</p>
      </header>
      <section className="review-grid" aria-label="Proposed plan changes">
        <article className="review-block review-block--outcome">
          <span className="review-block__number">01 / OUTCOME</span>
          <h2>{preview.preview.outcome.targetOutcome}</h2>
          <p className="minimum-result">Minimum: {changes.minimumAcceptableResult}</p>
          <ul>{changes.successCriteria.map((item) => <li key={item}>{item}</li>)}</ul>
        </article>
        <article className="review-block">
          <span className="review-block__number">02 / BOUNDARIES</span>
          <h2>Through {formatDate(changes.horizon.endsAt)}</h2>
          <h3>Hard constraints</h3>
          <ul>{changes.constraints.map((item) => <li key={item}>{item}</li>)}</ul>
          <h3>Available resources</h3>
          <ul>{changes.resources.map((item) => <li key={item}>{item}</li>)}</ul>
        </article>
        <article className="review-block review-block--routes">
          <span className="review-block__number">03 / POLICIES TO COMPARE</span>
          <div className="route-preview-list">
            {changes.routePolicies.map((route, index) => <div key={route}><b>{String.fromCharCode(65 + index)}</b><span>{route}</span><em>Unquantified</em></div>)}
          </div>
          <p className="semantic-note">These are separate intervention policies. Their outcome probabilities will never be normalized into route-choice weights.</p>
        </article>
      </section>
      {changes.remainingQuestions.length > 0 && (
        <section className="remaining-note"><b>{changes.remainingQuestions.length} optional question{changes.remainingQuestions.length === 1 ? "" : "s"} remain</b><span>They remain visible as unresolved follow-up prompts after approval.</span></section>
      )}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="approval-bar">
        <div><b>Approval creates an immutable plan version.</b><span>You can inspect and restore prior versions later.</span></div>
        <button className="button button--primary" onClick={onApprove} disabled={busy}>{busy ? "Committing…" : "Approve this plan"}<span aria-hidden="true">✓</span></button>
      </div>
    </main>
  );
}

function ProbabilityLabel({ route }: { route: Route }) {
  const assessment = route.outcomeProbabilityAssessment;
  if (assessment.valueMode === "numeric") return <strong>{Math.round((assessment.numericProbability ?? 0) * 100)}%</strong>;
  if (assessment.valueMode === "credal_interval") return <strong>{assessment.credalRange?.map((item) => `${Math.round(item * 100)}%`).join("–")}</strong>;
  return <strong className="unquantified">Not quantified</strong>;
}

function Overview({ world }: { world: PlanningWorld }) {
  return (
    <div className="workspace-grid">
      <section className="panel panel--outcome">
        <div className="panel__label">Outcome contract</div>
        <h2>{world.outcome.targetOutcome}</h2>
        <p className="minimum-result">Minimum acceptable result</p>
        <p>{world.outcome.minimumAcceptableResult}</p>
        <ul className="check-list">{world.outcome.successCriteria.map((item) => <li key={item}>{item}</li>)}</ul>
        <div className="resolution-rule"><b>Frozen resolution rule</b><span>{world.outcome.resolutionRule}</span></div>
      </section>
      <section className="panel">
        <div className="panel__label">Current reality</div>
        <h2>Starting from what is true now</h2>
        <p>{world.currentReality.baselineState}</p>
        <div className="split-list"><div><h3>Resources</h3><ul>{world.currentReality.resources.map((item) => <li key={item}>{item}</li>)}</ul></div><div><h3>Hard constraints</h3><ul>{world.currentReality.constraints.map((item) => <li key={item}>{item}</li>)}</ul></div></div>
      </section>
      <section className="panel panel--signal">
        <div className="panel__label">Watch conditions</div>
        <h2>Signals that should change the plan</h2>
        <h3>Tripwires</h3><ul>{world.monitoring.tripwires.map((item) => <li key={item}>{item}</li>)}</ul>
        <h3>Stop-losses</h3><ul>{world.monitoring.stopLosses.map((item) => <li key={item}>{item}</li>)}</ul>
      </section>
      <section className="panel panel--unknowns">
        <div className="panel__label">Epistemic inventory</div>
        <h2>{world.currentReality.unknowns.length} unresolved unknown{world.currentReality.unknowns.length === 1 ? "" : "s"}</h2>
        <ul>{world.currentReality.unknowns.map((item) => <li key={item}>{item}</li>)}</ul>
      </section>
    </div>
  );
}

function Routes({ world }: { world: PlanningWorld }) {
  return <div className="route-frontier">{world.routes.map((route, index) => (
    <article className="route-card" key={route.id}>
      <div className="route-card__head"><span>ROUTE {String.fromCharCode(65 + index)}</span><ProbabilityLabel route={route} /></div>
      <h2>{route.interventionPolicy}</h2><p>{route.pathNarrative}</p>
      <dl className="semantic-ledger"><div><dt>Outcome estimate</dt><dd>{route.outcomeProbabilityAssessment.semantics.replaceAll("_", " ")}</dd></div><div><dt>Uncertainty</dt><dd>{route.outcomeProbabilityAssessment.uncertaintyStatus}</dd></div><div><dt>Calibration</dt><dd>{route.outcomeProbabilityAssessment.calibrationScope.status.replaceAll("_", " ")}</dd></div></dl>
      <div className="route-card__columns"><div><h3>Leading indicators</h3><ul>{route.leadingIndicators.map((item) => <li key={item}>{item}</li>)}</ul></div><div><h3>Decision triggers</h3><ul>{route.decisionTriggers.map((item) => <li key={item}>{item}</li>)}</ul></div></div>
      <details><summary>Assumptions and evidence</summary><h3>Assumptions</h3><ul>{route.outcomeProbabilityAssessment.assumptionSet.map((item) => <li key={item}>{item}</li>)}</ul><h3>Evidence basis</h3>{route.outcomeProbabilityAssessment.evidenceBasis.length ? <ul>{route.outcomeProbabilityAssessment.evidenceBasis.map((item) => <li key={item}>{item}</li>)}</ul> : <p>No evidence linked yet.</p>}</details>
    </article>
  ))}</div>;
}

type RouteWorksheet = {
  reversibleTask: string;
  outcomeTask: string;
  maintenance: string;
  risk: string;
  evidence: string;
  stopLoss: string;
  testHours: number;
  outcomeHours: number;
  maintenanceHours: number;
  estimatedWeeklyLoad: number;
  outcomeValue: number;
  reversibility: number;
  downside: number;
};

function initialRouteWorksheet(route: Route): RouteWorksheet {
  return {
    reversibleTask: `Run the first reversible test for: ${route.interventionPolicy}`,
    outcomeTask: `Complete the outcome-producing step for: ${route.interventionPolicy}`,
    maintenance: `Maintain the result produced by: ${route.interventionPolicy}`,
    risk: `This route consumes more capacity than expected`,
    evidence: `Accepted evidence that the reversible test changed the decision`,
    stopLoss: `Stop this route if it breaches a confirmed hard constraint twice`,
    testHours: 6,
    outcomeHours: 8,
    maintenanceHours: 4,
    estimatedWeeklyLoad: 10,
    outcomeValue: 60,
    reversibility: 60,
    downside: 10
  };
}

function restoredRouteWorksheet(route: Route, request?: RoutePlanningRequestSnapshot): RouteWorksheet {
  const fallback = initialRouteWorksheet(route);
  const saved = request?.routes.find((candidate) => candidate.routeId === route.id);
  if (!saved) return fallback;
  const resourceId = request?.resources.find((resource) => resource.id === "focus-hours")?.id ?? request?.resources[0]?.id;
  const tasks = saved.workItems.filter((item) => item.kind === "task");
  const reversible = saved.workItems.find((item) => item.id === `task-test:${route.id}`) ?? tasks[0];
  const outcome = saved.workItems.find((item) => item.id === `task-outcome:${route.id}`) ?? tasks[1];
  const maintenance = saved.workItems.find((item) => item.kind === "maintenance");
  const hours = (item: RoutePlanningRequestSnapshot["routes"][number]["workItems"][number] | undefined) =>
    resourceId && item ? item.resourceRequirements[resourceId] : undefined;
  return {
    reversibleTask: reversible?.label ?? fallback.reversibleTask,
    outcomeTask: outcome?.label ?? fallback.outcomeTask,
    maintenance: maintenance?.label ?? fallback.maintenance,
    risk: saved.risks[0]?.label ?? fallback.risk,
    evidence: saved.evidenceNeeds[0]?.label ?? fallback.evidence,
    stopLoss: saved.stopLosses[0]?.trigger ?? fallback.stopLoss,
    testHours: hours(reversible) ?? fallback.testHours,
    outcomeHours: hours(outcome) ?? fallback.outcomeHours,
    maintenanceHours: hours(maintenance) ?? fallback.maintenanceHours,
    estimatedWeeklyLoad: saved.softConstraintValues.preferred_weekly_load ?? fallback.estimatedWeeklyLoad,
    outcomeValue: saved.utilityTermScores.outcome_value ?? fallback.outcomeValue,
    reversibility: saved.utilityTermScores.reversibility ?? fallback.reversibility,
    downside: saved.downsideExposure
  };
}

export function RoutePlanner({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const previous = [...(world.computationRuns ?? [])]
    .reverse()
    .find((run) => run.methodUsed === "omnplanning:backwards_route_planner")?.outputs.routePlanning;
  const previousRequest = previous?.requestSnapshot;
  const previousResource = previousRequest?.resources.find((resource) => resource.id === "focus-hours") ?? previousRequest?.resources[0];
  const previousWeight = (id: string, fallback: number) =>
    Number(((previousRequest?.preferences.terms.find((term) => term.id === id)?.weight ?? fallback / 100) * 100).toFixed(2));
  const horizonDays = world.case.horizon.startsAt && world.case.horizon.endsAt
    ? Math.ceil((new Date(world.case.horizon.endsAt).getTime() - new Date(world.case.horizon.startsAt).getTime()) / 86_400_000)
    : 42;
  const [periods, setPeriods] = useState(previousRequest?.periods ?? Math.max(2, Math.min(52, Math.ceil(horizonDays / 7))));
  const [weeklyCapacity, setWeeklyCapacity] = useState(previousResource?.capacityPerPeriod ?? 10);
  const [unavailableWeeks, setUnavailableWeeks] = useState(() => Object.entries(previousResource?.capacityByPeriod ?? {})
    .filter(([, capacity]) => capacity === 0)
    .map(([period]) => period)
    .sort((left, right) => Number(left) - Number(right))
    .join(", "));
  const [outcomeWeight, setOutcomeWeight] = useState(previousWeight("outcome_value", 60));
  const [reversibilityWeight, setReversibilityWeight] = useState(previousWeight("reversibility", 40));
  const [riskAversion, setRiskAversion] = useState(previousRequest?.preferences.riskAversion ?? 0.2);
  const [decisionRule, setDecisionRule] = useState<"max_net_utility" | "minimax_regret" | "maximin">(previousRequest?.preferences.decisionRule ?? "max_net_utility");
  const [worksheets, setWorksheets] = useState<Record<string, RouteWorksheet>>(() =>
    Object.fromEntries(world.routes.map((route) => [route.id, restoredRouteWorksheet(route, previousRequest)]))
  );
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<RoutePlanningResult | undefined>(previous);
  const [previewPayload, setPreviewPayload] = useState<Record<string, unknown>>();
  const [busy, setBusy] = useState<"preview" | "approve" | "">("");
  const [error, setError] = useState("");

  function update(routeId: string, field: keyof RouteWorksheet, value: string | number) {
    setWorksheets({ ...worksheets, [routeId]: { ...worksheets[routeId], [field]: value } });
  }

  function buildPayload() {
    const calendar = Object.fromEntries(
      unavailableWeeks
        .split(",")
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value >= 1 && value <= periods)
        .map((period) => [String(period), 0])
    );
    const range = (weight: number): [number, number] => [Math.max(0, weight / 100 - 0.3), Math.min(1, weight / 100 + 0.3)];
    return {
      periods,
      periodLabel: "week",
      resources: [{ id: "focus-hours", label: "Available focus hours", capacityPerPeriod: weeklyCapacity, capacityByPeriod: calendar }],
      preferences: {
        confirmed: true,
        decisionRule,
        terms: [
          { id: "outcome_value", label: "Outcome value", weight: outcomeWeight / 100, weightRange: range(outcomeWeight), unit: "utility points", defaulted: false },
          { id: "reversibility", label: "Reversibility", weight: reversibilityWeight / 100, weightRange: range(reversibilityWeight), unit: "utility points", defaulted: false }
        ],
        riskAversion,
        robustnessThresholds: { moderate: 45, strong: 70 }
      },
      states: [{ id: "expected", label: "Expected operating conditions" }, { id: "stress", label: "Declared stress conditions" }],
      softConstraints: [{
        id: "preferred_weekly_load",
        label: "Preferred weekly load",
        operator: "lte",
        threshold: weeklyCapacity,
        unit: "hours per week",
        penaltyPerUnit: 2,
        provenance: ["user-confirmed route worksheet"]
      }],
      routes: world.routes.map((route) => {
        const draft = worksheets[route.id];
        const id = (kind: string) => `${kind}:${route.id}`;
        return {
          routeId: route.id,
          milestones: [
            { id: id("milestone-evidence"), label: `Decision evidence for ${route.interventionPolicy}`, successEvidence: draft.evidence },
            { id: id("milestone-outcome"), label: `Resolve ${route.interventionPolicy}`, duePeriod: periods, successEvidence: world.outcome.resolutionRule }
          ],
          workItems: [
            {
              id: id("task-test"), kind: "task", label: draft.reversibleTask,
              milestoneId: id("milestone-evidence"), dependencies: [], durationPeriods: 1,
              resourceRequirements: { "focus-hours": draft.testHours },
              riskIds: [id("risk")], evidenceIds: [id("evidence")], maintenanceIds: [id("maintenance")], stopLossIds: [id("stop-loss")]
            },
            {
              id: id("task-outcome"), kind: "task", label: draft.outcomeTask,
              milestoneId: id("milestone-outcome"), dependencies: [id("task-test")], durationPeriods: 1,
              resourceRequirements: { "focus-hours": draft.outcomeHours },
              riskIds: [id("risk")], evidenceIds: [id("evidence")], maintenanceIds: [id("maintenance")], stopLossIds: [id("stop-loss")]
            },
            {
              id: id("maintenance"), kind: "maintenance", label: draft.maintenance,
              milestoneId: id("milestone-outcome"), dependencies: [id("task-outcome")], durationPeriods: 1,
              resourceRequirements: { "focus-hours": draft.maintenanceHours }
            }
          ],
          risks: [{ id: id("risk"), label: draft.risk, threatenedWorkItemIds: [id("task-test"), id("task-outcome")], mitigation: "Reduce scope or choose the alternate route before breaching the stop-loss." }],
          evidenceNeeds: [{ id: id("evidence"), label: draft.evidence, supportedWorkItemIds: [id("task-test"), id("task-outcome")], resolutionRule: world.outcome.resolutionRule }],
          stopLosses: [{ id: id("stop-loss"), label: `Stop-loss for ${route.interventionPolicy}`, trigger: draft.stopLoss, affectedWorkItemIds: [id("task-test"), id("task-outcome")] }],
          utilityTermScores: { outcome_value: draft.outcomeValue, reversibility: draft.reversibility },
          stateTermScores: {
            expected: { outcome_value: draft.outcomeValue, reversibility: draft.reversibility },
            stress: { outcome_value: Math.max(0, draft.outcomeValue - 15), reversibility: Math.max(0, draft.reversibility - 10) }
          },
          downsideExposure: draft.downside,
          reversibilityLoss: Math.max(0, 10 - draft.reversibility / 10),
          softConstraintValues: { preferred_weekly_load: draft.estimatedWeeklyLoad }
        };
      })
    };
  }

  async function preview(event: FormEvent) {
    event.preventDefault();
    if (!confirmed) { setError("Confirm that you reviewed the route details, scores, and capacity assumptions."); return; }
    if (outcomeWeight + reversibilityWeight <= 0) { setError("At least one decision weight must be positive."); return; }
    const routePlanning = buildPayload();
    setBusy("preview"); setError("");
    try {
      const envelope = await post<RoutePlanningEnvelope>("/api/routes/plan", { caseId: world.case.id, routePlanning, approve: false });
      setResult(envelope.routePlanning);
      setPreviewPayload(routePlanning);
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  async function approve() {
    if (!previewPayload) return;
    setBusy("approve"); setError("");
    try {
      const envelope = await post<RoutePlanningEnvelope>("/api/routes/plan", {
        caseId: world.case.id,
        routePlanning: previewPayload,
        approve: true
      });
      setResult(envelope.routePlanning);
      setPreviewPayload(undefined);
      await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  const routeLabel = (routeId?: string) => world.routes.find((route) => route.id === routeId)?.interventionPolicy ?? "No feasible route";
  return (
    <div className="planner-layout">
      <form className="panel planner-form" onSubmit={preview}>
        <div className="panel__label">Constraint-first worksheet</div>
        <h2>Build backwards from the outcome</h2>
        <p>Review every proposed task and score. This worksheet creates a preview; nothing changes until you approve that exact preview.</p>
        {previousRequest && <p className="field-hint">Loaded the assumptions from the last approved route plan. Any edit requires a new preview and approval.</p>}
        {world.routes.length < 2 && <p className="inline-error" role="alert">Add at least two distinct routes through the interview before comparing a plan.</p>}
        <div className="planner-controls">
          <label>Planning weeks<input type="number" min="2" max="52" value={periods} onChange={(event) => setPeriods(Number(event.target.value))} /></label>
          <label>Focus hours / week<input type="number" min="1" value={weeklyCapacity} onChange={(event) => setWeeklyCapacity(Number(event.target.value))} /></label>
          <label>Unavailable weeks<input value={unavailableWeeks} onChange={(event) => setUnavailableWeeks(event.target.value)} placeholder="3, 7" /><span className="field-hint">Comma-separated week numbers become zero-capacity calendar periods.</span></label>
          <label>Decision rule<select value={decisionRule} onChange={(event) => setDecisionRule(event.target.value as typeof decisionRule)}><option value="max_net_utility">Max net utility</option><option value="minimax_regret">Minimize maximum regret</option><option value="maximin">Maximize worst-state utility</option></select></label>
          <label>Outcome-value weight<input type="number" min="0" max="100" value={outcomeWeight} onChange={(event) => setOutcomeWeight(Number(event.target.value))} /></label>
          <label>Reversibility weight<input type="number" min="0" max="100" value={reversibilityWeight} onChange={(event) => setReversibilityWeight(Number(event.target.value))} /></label>
          <label>Downside multiplier<input type="number" min="0" max="5" step="0.01" value={riskAversion} onChange={(event) => setRiskAversion(Number(event.target.value))} /></label>
        </div>
        <p className="field-hint">Weights are normalized. Sensitivity checks vary each by ±30 percentage points and report when the preferred route reverses.</p>
        <div className="route-worksheets">{world.routes.map((route, index) => {
          const draft = worksheets[route.id];
          return <details key={route.id} open={index === 0}><summary>Route {String.fromCharCode(65 + index)} · {route.interventionPolicy}</summary><div className="worksheet-grid">
            <label>First reversible task<input value={draft.reversibleTask} onChange={(event) => update(route.id, "reversibleTask", event.target.value)} required /></label>
            <label>Outcome-producing task<input value={draft.outcomeTask} onChange={(event) => update(route.id, "outcomeTask", event.target.value)} required /></label>
            <label>Maintenance work<input value={draft.maintenance} onChange={(event) => update(route.id, "maintenance", event.target.value)} required /></label>
            <label>Primary risk<input value={draft.risk} onChange={(event) => update(route.id, "risk", event.target.value)} required /></label>
            <label>Evidence required<input value={draft.evidence} onChange={(event) => update(route.id, "evidence", event.target.value)} required /></label>
            <label>Stop-loss trigger<input value={draft.stopLoss} onChange={(event) => update(route.id, "stopLoss", event.target.value)} required /></label>
            <label>Test hours<input type="number" min="0.1" step="0.1" value={draft.testHours} onChange={(event) => update(route.id, "testHours", Number(event.target.value))} /></label>
            <label>Outcome-step hours<input type="number" min="0.1" step="0.1" value={draft.outcomeHours} onChange={(event) => update(route.id, "outcomeHours", Number(event.target.value))} /></label>
            <label>Maintenance hours<input type="number" min="0.1" step="0.1" value={draft.maintenanceHours} onChange={(event) => update(route.id, "maintenanceHours", Number(event.target.value))} /></label>
            <label>Estimated weekly load<input type="number" min="0" value={draft.estimatedWeeklyLoad} onChange={(event) => update(route.id, "estimatedWeeklyLoad", Number(event.target.value))} /></label>
            <label>Outcome-value score<input type="number" min="0" max="100" value={draft.outcomeValue} onChange={(event) => update(route.id, "outcomeValue", Number(event.target.value))} /></label>
            <label>Reversibility score<input type="number" min="0" max="100" value={draft.reversibility} onChange={(event) => update(route.id, "reversibility", Number(event.target.value))} /></label>
            <label>Downside exposure<input type="number" min="0" value={draft.downside} onChange={(event) => update(route.id, "downside", Number(event.target.value))} /></label>
          </div></details>;
        })}</div>
        <label className="confirmation-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I reviewed these planning assumptions and want a deterministic preview.</span></label>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <button className="button button--primary" disabled={busy !== "" || world.routes.length < 2}>{busy === "preview" ? "Building backwards…" : "Preview route plan"}</button>
      </form>
      <section className="planner-results" aria-live="polite">{!result ? <div className="empty-state empty-state--tall"><b>No route plan preview yet.</b><span>Confirm the worksheet to test calendars, dependencies, hard feasibility, soft tradeoffs, regret, and robustness.</span></div> : <>
        <article className="planner-verdict"><div><span>{result.comparison.recommendationStatus.replaceAll("_", " ")}</span><em>{result.comparison.decisionRule.replaceAll("_", " ")}</em></div><h2>{routeLabel(result.comparison.recommendedRouteId)}</h2><p>{result.semantics}</p>{result.comparison.recommendationStatus === "preference_sensitive" && <p className="semantic-note">The recommendation reverses inside the declared weight ranges. Inspect the alternatives before committing.</p>}</article>
        <div className="plan-comparison">{result.plans.map((plan) => <article key={plan.routeId} className={`plan-card plan-card--${plan.feasibility}`}><header><span>{plan.feasibility}</span><b>{routeLabel(plan.routeId)}</b></header><div className="measure-row"><div><span>Net utility</span><strong>{plan.measures.net_utility.value.toFixed(1)}</strong></div><div><span>Regret</span><strong>{plan.measures.regret.value.toFixed(1)}</strong></div><div><span>Worst state</span><strong>{plan.measures.robust_utility.value.toFixed(1)}</strong></div></div><ol className="schedule-list">{plan.schedule.scheduledTasks.map((task) => <li key={task.taskId}><span>W{task.startPeriod}{task.endPeriod !== task.startPeriod ? `–${task.endPeriod}` : ""}</span>{plan.nodes.find((node) => node.id === task.taskId)?.label ?? task.taskId}</li>)}</ol>{plan.hardConstraintFailures.length > 0 && <ul className="constraint-failures">{plan.hardConstraintFailures.map((failure) => <li key={failure}>{failure}</li>)}</ul>}<details><summary>Measure semantics</summary>{Object.values(plan.measures).map((item) => <p key={item.kind}><b>{item.kind.replaceAll("_", " ")}:</b> {item.value.toFixed(2)} {item.unit} · {item.direction}. {item.semantics}</p>)}</details></article>)}</div>
        {previewPayload && <div className="approval-bar"><div><b>Preview only</b><span>Approve this exact request hash {result.requestHash.slice(0, 12)}… as a new restorable plan version.</span></div><button className="button button--primary" onClick={approve} disabled={busy !== ""}>{busy === "approve" ? "Committing…" : "Approve route plan"}</button></div>}
      </>}</section>
    </div>
  );
}

function Execution({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [evidenceIds, setEvidenceIds] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function transition(taskId: string, status: "in_progress" | "blocked" | "completed" | "cancelled") {
    const rationale = rationales[taskId]?.trim();
    if (!rationale) { setError("Add a short rationale before changing task state."); return; }
    if (status === "cancelled" && !window.confirm("Cancel this task as a new plan version?")) return;
    const evidenceId = evidenceIds[taskId];
    setBusy(taskId); setError("");
    try {
      await post(`/api/tasks/${taskId}/status`, {
        caseId: world.case.id,
        status,
        rationale,
        completionEvidenceIds: status === "completed" && evidenceId ? [evidenceId] : []
      });
      setRationales({ ...rationales, [taskId]: "" });
      await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }
  const acceptedEvidence = world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change");
  return (
    <section className="execution-view">
      <header><div><p className="eyebrow">Operational graph</p><h2>Work that currently follows from the plan</h2></div><span className="state-pill">{world.tasks.length} task{world.tasks.length === 1 ? "" : "s"}</span></header>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="task-lane">{world.tasks.map((task, index) => {
        const status = task.execution?.status ?? "queued";
        const terminal = status === "completed" || status === "cancelled";
        return <article key={task.id} className={`task-card task-card--${status}`}><div className="task-card__number"><span>{String(index + 1).padStart(2, "0")}</span><em>{status.replace("_", " ")}</em></div><div><h3>{task.label}</h3>{task.execution && <p>{task.execution.rationale}</p>}</div>{!terminal && <div className="task-actions"><label htmlFor={`task-rationale-${task.id}`}>Transition rationale</label><input id={`task-rationale-${task.id}`} value={rationales[task.id] ?? ""} onChange={(event) => setRationales({ ...rationales, [task.id]: event.target.value })} placeholder="What changed, and why?" />{status === "in_progress" && <><label htmlFor={`task-evidence-${task.id}`}>Completion evidence</label><select id={`task-evidence-${task.id}`} value={evidenceIds[task.id] ?? ""} onChange={(event) => setEvidenceIds({ ...evidenceIds, [task.id]: event.target.value })}><option value="">Select accepted evidence</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select></>}<div className="button-row">{status === "queued" && <button className="button button--primary" onClick={() => transition(task.id, "in_progress")} disabled={busy === task.id}>Start task</button>}{status === "blocked" && <button className="button button--primary" onClick={() => transition(task.id, "in_progress")} disabled={busy === task.id}>Resume task</button>}{status === "in_progress" && <><button className="button button--quiet" onClick={() => transition(task.id, "blocked")} disabled={busy === task.id}>Mark blocked</button><button className="button button--primary" onClick={() => transition(task.id, "completed")} disabled={busy === task.id || !evidenceIds[task.id]}>Complete with evidence</button></>}<button className="text-button" onClick={() => transition(task.id, "cancelled")} disabled={busy === task.id}>Cancel</button></div></div>}</article>;
      })}</div>
      <p className="semantic-note">Every transition records a rationale and creates a restorable plan version. Completion additionally requires an accepted evidence record.</p>
    </section>
  );
}

export function EvidenceView({ world, proposals, refresh }: { world: PlanningWorld; proposals: EvidenceProposal[]; refresh: () => Promise<void> }) {
  const [captureMode, setCaptureMode] = useState<"manual" | "file">("manual");
  const [observation, setObservation] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [reliability, setReliability] = useState<"low" | "medium" | "high" | "unknown">("unknown");
  const [direction, setDirection] = useState<"positive" | "negative" | "mixed" | "neutral">("neutral");
  const [dependencyId, setDependencyId] = useState("");
  const [duplicateId, setDuplicateId] = useState("");
  const [proposeUpdate, setProposeUpdate] = useState(false);
  const [updateTarget, setUpdateTarget] = useState<"knownFacts" | "unknowns" | "leadingIndicators" | "decisionTriggers">("knownFacts");
  const [updateValue, setUpdateValue] = useState("");
  const [updateAssumptions, setUpdateAssumptions] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [fileObservedAt, setFileObservedAt] = useState("");
  const [fileFormat, setFileFormat] = useState<"text" | "csv" | "json">("text");
  const [importPrefix, setImportPrefix] = useState("");
  const [ingestionPreview, setIngestionPreview] = useState<EvidenceIngestionPreview>();
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const acceptedEvidence = world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change");
  const routeLabel = (id: string) => world.routes.find((route) => route.id === id)?.interventionPolicy ?? id;

  async function propose(event: FormEvent) {
    event.preventDefault(); setBusy("new"); setError("");
    if (dependencyId && dependencyId === duplicateId) {
      setBusy(""); setError("The same accepted evidence cannot be marked both dependent and duplicate."); return;
    }
    if (proposeUpdate && (updateTarget === "leadingIndicators" || updateTarget === "decisionTriggers") && !routeId) {
      setBusy(""); setError("Choose an affected route for a route-level update rule."); return;
    }
    if (proposeUpdate && !updateAssumptions.trim()) {
      setBusy(""); setError("State at least one assumption before proposing a plan update."); return;
    }
    try {
      await post("/api/evidence", { caseId: world.case.id, evidence: {
        sourceType: "manual_observation", sourceRecordId: sourceId, observation,
        observedAt: new Date().toISOString(), provenance: ["manual entry in Omnplanning web"],
        affectedVariables: ["user-recorded observation"], affectedRoutes: routeId ? [routeId] : [],
        descriptiveStrength: "moderate", direction, reliability, freshness: "fresh",
        dependencyLinks: dependencyId ? [dependencyId] : [], duplicateEvidenceLinks: duplicateId ? [duplicateId] : [],
        ...(proposeUpdate ? { proposedUpdateRule: {
          contractVersion: "1.0", id: `web-rule:${sourceId}`, operation: "append_unique",
          description: `Append reviewed evidence to ${updateTarget}.`,
          assumptions: updateAssumptions.split("\n").map((item) => item.trim()).filter(Boolean),
          target: updateTarget === "knownFacts" || updateTarget === "unknowns"
            ? { entityType: "current_reality", field: updateTarget }
            : { entityType: "route", entityId: routeId, field: updateTarget },
          value: updateValue.trim() || observation.trim()
        }} : {})
      }});
      setObservation(""); setSourceId(""); setRouteId(""); setDependencyId(""); setDuplicateId("");
      setProposeUpdate(false); setUpdateValue(""); setUpdateAssumptions(""); await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  async function review(id: string, decision: "accept_no_change" | "propose_change" | "reject") {
    const rationale = rationales[id]?.trim();
    if (!rationale) { setError("Add a review rationale before deciding."); return; }
    setBusy(id); setError("");
    try { await post(`/api/evidence/${id}/review`, { decision, rationale }); await refresh(); }
    catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  async function applyChange(proposal: EvidenceProposal) {
    if (!proposal.impactPreview) return;
    setBusy(proposal.id); setError("");
    try {
      await post("/api/replan", {
        caseId: world.case.id,
        evidenceProposalId: proposal.id,
        approve: true,
        previewHash: proposal.impactPreview.previewHash
      });
      await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  async function selectFile(file?: File) {
    setIngestionPreview(undefined); setError("");
    if (!file) { setFileName(""); setFileContent(""); setFileObservedAt(""); return; }
    if (file.size > 256 * 1024) { setError("Evidence files are limited to 256 KiB."); return; }
    const lower = file.name.toLocaleLowerCase();
    const format = lower.endsWith(".csv") ? "csv" : lower.endsWith(".json") ? "json" : lower.endsWith(".txt") || lower.endsWith(".md") ? "text" : undefined;
    if (!format) { setError("Choose a .txt, .md, .csv, or .json file."); return; }
    try {
      const content = await file.text();
      setFileName(file.name); setFileContent(content); setFileFormat(format); setFileObservedAt(new Date().toISOString());
      if (!importPrefix) setImportPrefix(file.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, ""));
    } catch { setError("The selected file could not be read as UTF-8 text."); }
  }

  function ingestionPayload() {
    return {
      format: fileFormat,
      fileName,
      content: fileContent,
      defaults: {
        sourceRecordIdPrefix: importPrefix,
        observedAt: fileObservedAt,
        provenance: ["user-selected local file in Omnplanning web"],
        affectedVariables: ["imported observation"],
        affectedRoutes: routeId ? [routeId] : [],
        descriptiveStrength: "moderate",
        direction,
        reliability,
        freshness: "fresh",
        dependencyLinks: dependencyId ? [dependencyId] : [],
        duplicateEvidenceLinks: duplicateId ? [duplicateId] : []
      }
    };
  }

  async function previewFile(event: FormEvent) {
    event.preventDefault(); setBusy("file-preview"); setError(""); setIngestionPreview(undefined);
    if (!fileName || !fileContent || !importPrefix) { setBusy(""); setError("Choose a non-empty file and provide a source ID prefix."); return; }
    try {
      const result = await post<{ ingestionPreview: EvidenceIngestionPreview }>("/api/evidence/ingest", {
        caseId: world.case.id, ingestion: ingestionPayload(), approve: false
      });
      setIngestionPreview(result.ingestionPreview);
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  async function importFile() {
    if (!ingestionPreview) return;
    setBusy("file-import"); setError("");
    try {
      await post("/api/evidence/ingest", {
        caseId: world.case.id,
        ingestion: ingestionPayload(),
        approve: true,
        previewHash: ingestionPreview.previewHash
      });
      setFileName(""); setFileContent(""); setFileObservedAt(""); setImportPrefix(""); setIngestionPreview(undefined); await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }

  const pending = proposals.filter((item) => item.status === "review_needed");
  const changes = proposals.filter((item) => item.status === "change_proposed");
  const reviewed = proposals.filter((item) => item.status === "accepted_no_change" || item.status === "applied" || item.status === "rejected").reverse();
  return (
    <div className="evidence-layout">
      <section className="evidence-form panel"><div className="panel__label">Evidence intake</div><h2>Bring observations into review</h2><p>Intake creates proposals only. Forecasts, probabilities, and plan fields remain unchanged until the appropriate review and approval steps finish.</p>
        <div className="capture-tabs" role="tablist" aria-label="Evidence intake method">
          <button type="button" role="tab" aria-selected={captureMode === "manual"} onClick={() => setCaptureMode("manual")}>Manual</button>
          <button type="button" role="tab" aria-selected={captureMode === "file"} onClick={() => setCaptureMode("file")}>Text / CSV / JSON</button>
        </div>
        {captureMode === "manual" ? <form onSubmit={propose}>
          <label htmlFor="observation">What did you observe?</label><textarea id="observation" rows={4} value={observation} onChange={(event) => setObservation(event.target.value)} required />
          <label htmlFor="source-id">Unique source record ID</label><input id="source-id" value={sourceId} onChange={(event) => setSourceId(event.target.value)} pattern="[A-Za-z0-9][A-Za-z0-9_.:\-]*" placeholder="customer-call-2026-07-17" required />
          <EvidenceMetadataFields world={world} routeId={routeId} setRouteId={setRouteId} reliability={reliability} setReliability={setReliability} direction={direction} setDirection={setDirection} dependencyId={dependencyId} setDependencyId={setDependencyId} duplicateId={duplicateId} setDuplicateId={setDuplicateId} acceptedEvidence={acceptedEvidence} />
          <label className="confirmation-check"><input type="checkbox" checked={proposeUpdate} onChange={(event) => setProposeUpdate(event.target.checked)} /><span>Declare a bounded descriptive update rule for this evidence</span></label>
          {proposeUpdate && <fieldset className="update-rule-fields"><legend>Proposed update rule</legend>
            <label htmlFor="update-target">Target field</label><select id="update-target" value={updateTarget} onChange={(event) => setUpdateTarget(event.target.value as typeof updateTarget)}><option value="knownFacts">Current reality · known fact</option><option value="unknowns">Current reality · unresolved unknown</option><option value="leadingIndicators">Affected route · leading indicator</option><option value="decisionTriggers">Affected route · decision trigger</option></select>
            <label htmlFor="update-value">Value to append</label><textarea id="update-value" rows={2} value={updateValue} onChange={(event) => setUpdateValue(event.target.value)} placeholder="Defaults to the observation above" />
            <label htmlFor="update-assumptions">Rule assumptions (one per line)</label><textarea id="update-assumptions" rows={3} value={updateAssumptions} onChange={(event) => setUpdateAssumptions(event.target.value)} required />
            <p className="field-hint">This rule can append only a known fact, unknown, route indicator, or route trigger. It cannot change a probability or forecast.</p>
          </fieldset>}
          <button className="button button--primary" disabled={busy === "new"}>{busy === "new" ? "Recording…" : "Record proposal"}</button>
        </form> : <form onSubmit={previewFile}>
          <label htmlFor="evidence-file">Local evidence file</label><input id="evidence-file" type="file" accept=".txt,.md,.csv,.json,text/plain,text/csv,application/json" onChange={(event) => void selectFile(event.target.files?.[0])} />
          <p className="field-hint">The browser reads UTF-8 content locally, then sends bounded text—not a file path. Limit: 256 KiB and 200 records.</p>
          <label htmlFor="import-prefix">Source record ID prefix</label><input id="import-prefix" value={importPrefix} onChange={(event) => { setImportPrefix(event.target.value); setIngestionPreview(undefined); }} pattern="[A-Za-z0-9][A-Za-z0-9_.:\-]*" required />
          <EvidenceMetadataFields world={world} routeId={routeId} setRouteId={(value) => { setRouteId(value); setIngestionPreview(undefined); }} reliability={reliability} setReliability={(value) => { setReliability(value); setIngestionPreview(undefined); }} direction={direction} setDirection={(value) => { setDirection(value); setIngestionPreview(undefined); }} dependencyId={dependencyId} setDependencyId={(value) => { setDependencyId(value); setIngestionPreview(undefined); }} duplicateId={duplicateId} setDuplicateId={(value) => { setDuplicateId(value); setIngestionPreview(undefined); }} acceptedEvidence={acceptedEvidence} />
          <button className="button button--primary" disabled={busy === "file-preview" || !fileContent}>{busy === "file-preview" ? "Parsing safely…" : "Preview import"}</button>
          {ingestionPreview && <div className="ingestion-preview" aria-live="polite"><div><b>{ingestionPreview.recordCount} proposal{ingestionPreview.recordCount === 1 ? "" : "s"}</b><span>{ingestionPreview.byteLength.toLocaleString()} bytes · {ingestionPreview.format.toUpperCase()}</span></div><ol>{ingestionPreview.records.slice(0, 5).map((record) => <li key={record.sourceRecordId}><b>{record.sourceRecordId}</b><span>{record.observation}</span></li>)}</ol>{ingestionPreview.recordCount > 5 && <p>Plus {ingestionPreview.recordCount - 5} more records.</p>}{ingestionPreview.warnings.length > 0 && <ul className="constraint-failures">{ingestionPreview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}<p className="hash-note">Preview {ingestionPreview.previewHash.slice(0, 16)}…</p><button type="button" className="button button--primary" onClick={importFile} disabled={busy === "file-import"}>{busy === "file-import" ? "Importing…" : `Import ${ingestionPreview.recordCount} proposal${ingestionPreview.recordCount === 1 ? "" : "s"}`}</button></div>}
        </form>}
      </section>
      <section className="review-queue"><header><div><p className="eyebrow">Review queue</p><h2>{pending.length} awaiting judgment</h2></div></header>
        {error && <p className="inline-error" role="alert">{error}</p>}
        {pending.length === 0 ? <div className="empty-state"><b>No evidence waiting.</b><span>New proposals will stay here until accepted, previewed, or rejected.</span></div> : pending.map((item) => <article className="evidence-card" key={item.id}><EvidenceCardSummary item={item} routeLabel={routeLabel} /><label htmlFor={`rationale-${item.id}`}>Review rationale</label><textarea id={`rationale-${item.id}`} rows={2} value={rationales[item.id] ?? ""} onChange={(event) => setRationales({ ...rationales, [item.id]: event.target.value })} /><div className="button-row"><button className="button button--quiet" onClick={() => review(item.id, "reject")} disabled={busy === item.id}>Reject</button><button className="button button--quiet" onClick={() => review(item.id, "accept_no_change")} disabled={busy === item.id}>Accept descriptive</button>{item.proposedUpdateRule && <button className="button button--primary" onClick={() => review(item.id, "propose_change")} disabled={busy === item.id || item.duplicateEvidenceLinks.length > 0}>{busy === item.id ? "Building preview…" : "Preview update"}</button>}</div>{item.duplicateEvidenceLinks.length > 0 && item.proposedUpdateRule && <p className="semantic-note">Linked duplicate evidence can be retained descriptively, but it cannot independently apply an update rule.</p>}</article>)}
        {changes.length > 0 && <section className="change-review"><header><p className="eyebrow">Exact replan previews</p><h2>{changes.length} ready for approval</h2></header>{changes.map((item) => <article className="impact-card" key={item.id}>{item.impactPreview && <><div className="impact-flags"><span>Plan field changes</span><span>Forecast unchanged</span><span>Probability unchanged</span></div><h3>{item.proposedUpdateRule?.description}</h3>{item.impactPreview.changes.map((change) => <div className="impact-diff" key={`${change.entityId ?? "reality"}:${change.field}`}><p><b>{change.entityType === "route" ? routeLabel(change.entityId ?? "") : "Current reality"}</b> · {change.field}</p><div><span>Before</span><ul>{change.before.length ? change.before.map((value) => <li key={value}>{value}</li>) : <li>Empty</li>}</ul></div><div className="impact-diff__after"><span>Append</span><strong>{change.appendedValue}</strong></div></div>)}<p className="hash-note">Based on version {item.impactPreview.baseVersionId.slice(0, 8)} · preview {item.impactPreview.previewHash.slice(0, 16)}…</p><button className="button button--primary" onClick={() => applyChange(item)} disabled={busy === item.id}>{busy === item.id ? "Committing…" : "Approve this exact replan"}</button></>}</article>)}</section>}
        {reviewed.length > 0 && <details className="evidence-history"><summary>Reviewed evidence history ({reviewed.length})</summary>{reviewed.map((item) => <article key={item.id}><div><span>{item.status.replaceAll("_", " ")}</span><em>{item.reliability} reliability</em></div><h3>{item.observation}</h3><p>{item.review?.rationale}</p>{item.application && <small>Committed in version {item.application.committedVersionId.slice(0, 8)} · evidence {item.application.evidenceRecordId.slice(0, 8)}</small>}</article>)}</details>}
      </section>
    </div>
  );
}

function EvidenceMetadataFields({ world, routeId, setRouteId, reliability, setReliability, direction, setDirection, dependencyId, setDependencyId, duplicateId, setDuplicateId, acceptedEvidence }: {
  world: PlanningWorld;
  routeId: string;
  setRouteId: (value: string) => void;
  reliability: "low" | "medium" | "high" | "unknown";
  setReliability: (value: "low" | "medium" | "high" | "unknown") => void;
  direction: "positive" | "negative" | "mixed" | "neutral";
  setDirection: (value: "positive" | "negative" | "mixed" | "neutral") => void;
  dependencyId: string;
  setDependencyId: (value: string) => void;
  duplicateId: string;
  setDuplicateId: (value: string) => void;
  acceptedEvidence: PlanningWorld["evidence"];
}) {
  return <div className="evidence-metadata"><label>Affected route (optional)<select aria-label="Affected route" value={routeId} onChange={(event) => setRouteId(event.target.value)}><option value="">No route selected</option>{world.routes.map((route) => <option key={route.id} value={route.id}>{route.interventionPolicy}</option>)}</select></label><label>Reliability<select aria-label="Evidence reliability" value={reliability} onChange={(event) => setReliability(event.target.value as typeof reliability)}><option value="unknown">Unknown</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label><label>Direction<select aria-label="Evidence direction" value={direction} onChange={(event) => setDirection(event.target.value as typeof direction)}><option value="neutral">Neutral</option><option value="positive">Positive</option><option value="negative">Negative</option><option value="mixed">Mixed</option></select></label><label>Depends on accepted evidence<select aria-label="Depends on accepted evidence" value={dependencyId} onChange={(event) => setDependencyId(event.target.value)}><option value="">Independent / not declared</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select></label><label>Duplicates accepted evidence<select aria-label="Duplicates accepted evidence" value={duplicateId} onChange={(event) => setDuplicateId(event.target.value)}><option value="">Not a duplicate</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select></label></div>;
}

function EvidenceCardSummary({ item, routeLabel }: { item: EvidenceProposal; routeLabel: (id: string) => string }) {
  return <><div className="evidence-card__meta"><span>{item.reliability} reliability</span><span>{item.freshness}</span>{item.proposedUpdateRule && <span>update rule</span>}</div><h3>{item.observation}</h3><p>Source: {item.sourceRecordId} · {item.sourceType.replaceAll("_", " ")}</p>{item.affectedRoutes.length > 0 && <p>Routes: {item.affectedRoutes.map(routeLabel).join(", ")}</p>}<details><summary>Provenance and dependence</summary><ul>{item.provenance.map((value) => <li key={value}>{value}</li>)}</ul><p>Dependent links: {item.dependencyLinks.length ? item.dependencyLinks.join(", ") : "none"}</p><p>Duplicate links: {item.duplicateEvidenceLinks.length ? item.duplicateEvidenceLinks.join(", ") : "none"}</p></details>{item.proposedUpdateRule && <div className="rule-summary"><b>{item.proposedUpdateRule.description}</b><span>{item.proposedUpdateRule.target.entityType.replace("_", " ")} · {item.proposedUpdateRule.target.field} · append unique</span><strong>{item.proposedUpdateRule.value}</strong></div>}</>;
}

function ForecastView({ world }: { world: PlanningWorld }) {
  const [openingCash, setOpeningCash] = useState(10000);
  const [monthlyExpenses, setMonthlyExpenses] = useState(5000);
  const [referenceIncome, setReferenceIncome] = useState(2500);
  const [routeIncome, setRouteIncome] = useState<Record<string, number>>(() => Object.fromEntries(world.routes.map((route) => [route.id, 6000])));
  const [result, setResult] = useState<ForecastEnvelope>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = world.case.horizon.startsAt?.slice(0, 10);
  const end = world.case.horizon.endsAt?.slice(0, 10);
  const periodCount = start && end ? Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) : 0;
  const perDay = (monthly: number) => Math.round((monthly / 30.4375) * 100) / 100;
  const policy = (income: number, suffix: string) => ({ recurringCashFlows: [
    { id: `income-${suffix}`, label: "Average daily receipts", direction: "inflow", amountPerPeriod: { kind: "fixed", value: perDay(income), provenance: ["user-entered monthly average converted using 30.4375 days"] } },
    { id: `expenses-${suffix}`, label: "Average daily expenses", direction: "outflow", amountPerPeriod: { kind: "fixed", value: perDay(monthlyExpenses), provenance: ["user-entered monthly average converted using 30.4375 days"] } }
  ], oneTimeCashFlows: [], taxRate: 0, dependenceAssumption: "independent" });

  async function run(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setResult(undefined);
    try {
      if (periodCount < 1) throw new Error("The approved plan needs a valid future horizon before forecasting.");
      const policies: Record<string, ReturnType<typeof policy>> = { [`reference:${world.case.id}`]: policy(referenceIncome, "reference") };
      world.routes.forEach((route, index) => { policies[route.id] = policy(routeIncome[route.id] ?? 0, `route-${index + 1}`); });
      setResult(await post<ForecastEnvelope>("/api/simulate", { caseId: world.case.id, seed: 17, samples: 2000, financialRunway: {
        currency: "USD", openingCash, shortfallThreshold: 0, periodCount, step: "daily",
        assumptions: ["Monthly averages are converted to a daily fixed flow for the exact approved horizon.", "No outside financing is added during the horizon."], policies
      }}));
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }

  const policyLabel = (id: string) => id.startsWith("reference:") ? "Continue current operations" : world.routes.find((route) => route.id === id)?.interventionPolicy ?? id;
  return (
    <div className="forecast-layout"><section className="panel forecast-form"><div className="panel__label">Omndiction contract v1</div><h2>Financial runway</h2><p>Compare separate policy-conditioned estimates over the exact approved horizon. Inputs remain assumptions until linked to accepted evidence.</p>
      <form onSubmit={run}><div className="number-grid"><label>Opening cash<input type="number" min="0" value={openingCash} onChange={(e) => setOpeningCash(Number(e.target.value))} /></label><label>Monthly expenses<input type="number" min="0" value={monthlyExpenses} onChange={(e) => setMonthlyExpenses(Number(e.target.value))} /></label></div><label>Current-policy monthly income<input type="number" min="0" value={referenceIncome} onChange={(e) => setReferenceIncome(Number(e.target.value))} /></label>{world.routes.map((route) => <label key={route.id}>{route.interventionPolicy} · monthly income<input type="number" min="0" value={routeIncome[route.id] ?? 0} onChange={(e) => setRouteIncome({ ...routeIncome, [route.id]: Number(e.target.value) })} /></label>)}<p className="field-hint">Model: {periodCount} daily steps · fixed independent flows · seed 17 · 2,000 samples</p>{error && <p className="inline-error" role="alert">{error}</p>}<button className="button button--primary" disabled={busy}>{busy ? "Running 2,000 samples…" : "Run policy forecasts"}</button></form>
    </section><section className="forecast-results" aria-live="polite">{!result ? <div className="empty-state empty-state--tall"><b>No forecast run yet.</b><span>Enter bounded assumptions to compare cash-shortfall risk. Results are persisted in Omndiction’s append-only ledger.</span></div> : <><p className="semantic-note">{result.semantics}</p>{result.results.map(({ run }) => { const output = run.domain_output; return <article className="forecast-card" key={run.policy_id}><div className="forecast-card__top"><span>{policyLabel(run.policy_id)}</span><em>{run.sample_count.toLocaleString()} samples</em></div><div className="risk-number"><strong>{Math.round(output.shortfallProbability * 100)}%</strong><span>cash-shortfall probability</span></div><div className="quantiles"><div><span>10th percentile</span><b>${Math.round(output.endingBalanceQuantiles["0.1"] ?? 0).toLocaleString()}</b></div><div><span>Median ending cash</span><b>${Math.round(output.endingBalanceQuantiles["0.5"] ?? 0).toLocaleString()}</b></div><div><span>90th percentile</span><b>${Math.round(output.endingBalanceQuantiles["0.9"] ?? 0).toLocaleString()}</b></div></div><p>Dependence: {output.dependenceAssumption}. This is an insufficient-history scenario estimate, not a calibrated promise.</p></article>; })}</>}</section></div>
  );
}

function DecisionView({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const options = world.routes.map((route) => route.interventionPolicy);
  const [decisionPoint, setDecisionPoint] = useState("Which route should start the next reversible test?");
  const [chosenOption, setChosenOption] = useState(options[0] ?? "");
  const [rationale, setRationale] = useState("");
  const [assumptions, setAssumptions] = useState("");
  const [reversibility, setReversibility] = useState<"easy" | "costly" | "irreversible">("easy");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function record(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await post("/api/decisions", { caseId: world.case.id, decision: {
        decisionPoint, options, chosenOption, rationale,
        assumptions: assumptions.split("\n").map((item) => item.trim()).filter(Boolean),
        trigger: "Explicit decision recorded in the Omnplanning workspace", reversibility
      }});
      setRationale(""); setAssumptions(""); await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }
  return <div className="decision-layout"><section className="panel decision-form"><div className="panel__label">Explicit commitment</div><h2>Record a route decision</h2><p>The journal preserves the alternatives, choice, rationale, assumptions, trigger, and reversibility in a new plan version.</p><form onSubmit={record}><label htmlFor="decision-point">Decision point</label><input id="decision-point" value={decisionPoint} onChange={(event) => setDecisionPoint(event.target.value)} required /><label htmlFor="chosen-route">Chosen route</label><select id="chosen-route" value={chosenOption} onChange={(event) => setChosenOption(event.target.value)}>{options.map((option) => <option key={option}>{option}</option>)}</select><label htmlFor="decision-rationale">Rationale</label><textarea id="decision-rationale" rows={4} value={rationale} onChange={(event) => setRationale(event.target.value)} required /><label htmlFor="decision-assumptions">Assumptions (one per line)</label><textarea id="decision-assumptions" rows={3} value={assumptions} onChange={(event) => setAssumptions(event.target.value)} /><label htmlFor="decision-reversibility">Reversibility</label><select id="decision-reversibility" value={reversibility} onChange={(event) => setReversibility(event.target.value as typeof reversibility)}><option value="easy">Easy to reverse</option><option value="costly">Costly to reverse</option><option value="irreversible">Irreversible</option></select>{error && <p className="inline-error" role="alert">{error}</p>}<button className="button button--primary" disabled={busy || options.length < 2}>{busy ? "Recording…" : "Approve and record decision"}</button>{options.length < 2 && <p className="field-hint">At least two distinct routes are required before recording a route decision.</p>}</form></section><section className="decision-journal"><header><p className="eyebrow">Decision journal</p><h2>{world.decisions.length} recorded decision{world.decisions.length === 1 ? "" : "s"}</h2></header>{world.decisions.length === 0 ? <div className="empty-state empty-state--tall"><b>No route decision recorded.</b><span>Unquantified routes remain alternatives until you explicitly choose one.</span></div> : <div className="decision-list">{[...world.decisions].reverse().map((decision) => <article key={decision.id}><div><span>{decision.approvalState}</span><em>{decision.reversibility} to reverse</em></div><h3>{decision.decisionPoint}</h3><strong>{decision.chosenOption}</strong><p>{decision.rationale}</p>{decision.assumptions.length > 0 && <details><summary>Assumptions</summary><ul>{decision.assumptions.map((item) => <li key={item}>{item}</li>)}</ul></details>}<small>{formatDate(decision.createdAt)} · Rejected: {decision.rejectedOptions.join(", ")}</small></article>)}</div>}</section></div>;
}

function History({ world, onRestored }: { world: PlanningWorld; onRestored: () => Promise<void> }) {
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  async function restore(versionId: string) {
    if (!window.confirm("Restore this snapshot as a new version? Existing history will be preserved.")) return;
    setBusy(versionId); setError("");
    try { await post(`/api/cases/${world.case.id}/versions/${versionId}/restore`, {}); await onRestored(); }
    catch (caught) { setError(errorMessage(caught)); } finally { setBusy(""); }
  }
  return <section className="history-view"><header><div><p className="eyebrow">Immutable history</p><h2>{world.planVersions.length} plan version{world.planVersions.length === 1 ? "" : "s"}</h2></div><a className="button button--quiet" href={`/api/cases/${world.case.id}/dossier`} target="_blank" rel="noreferrer">Export dossier ↗</a></header>{error && <p className="inline-error" role="alert">{error}</p>}<ol className="version-list">{[...world.planVersions].reverse().map((version, index) => <li key={version.id}><span className="version-dot" /><div><p>{index === 0 ? "CURRENT" : version.trigger.replaceAll("_", " ")}</p><h3>{version.changeSummary}</h3><span>{formatDate(version.createdAt)} · {version.tags.join(" · ")}</span></div>{index !== 0 && <button className="text-button" onClick={() => restore(version.id)} disabled={busy === version.id}>{busy === version.id ? "Restoring…" : "Restore as new version"}</button>}</li>)}</ol></section>;
}

function Workspace({ world, proposals, refresh, onNew }: { world: PlanningWorld; proposals: EvidenceProposal[]; refresh: () => Promise<void>; onNew: () => void }) {
  const [tab, setTab] = useState("overview");
  const tabs = [["overview", "Overview"], ["routes", "Route frontier"], ["planner", "Plan routes"], ["execution", "Execution"], ["evidence", `Evidence${proposals.filter((item) => item.status === "review_needed").length ? ` (${proposals.filter((item) => item.status === "review_needed").length})` : ""}`], ["decisions", "Decisions"], ["forecast", "Runway"], ["history", "History"]];
  return <main id="main-content" className="workspace"><header className="workspace-heading"><div><p className="eyebrow">Active planning case · {world.case.domainTags.join(" / ")}</p><h1>{world.case.userGoal}</h1><p>{formatDate(world.case.horizon.startsAt)} → {formatDate(world.case.horizon.endsAt)}</p></div><button className="text-button" onClick={onNew}>Start another plan</button></header><nav className="workspace-tabs" role="tablist" aria-label="Planning workspace">{tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</nav><div role="tabpanel" className="workspace-content">{tab === "overview" && <Overview world={world} />}{tab === "routes" && <Routes world={world} />}{tab === "planner" && <RoutePlanner world={world} refresh={refresh} />}{tab === "execution" && <Execution world={world} refresh={refresh} />}{tab === "evidence" && <EvidenceView world={world} proposals={proposals} refresh={refresh} />}{tab === "decisions" && <DecisionView world={world} refresh={refresh} />}{tab === "forecast" && <ForecastView world={world} />}{tab === "history" && <History world={world} onRestored={refresh} />}</div></main>;
}

export function App() {
  const [view, setView] = useState<View>("loading");
  const [runtime, setRuntime] = useState<"checking" | "ready" | "reduced">("checking");
  const [interview, setInterview] = useState<InterviewState>();
  const [preview, setPreview] = useState<CompilePreview>();
  const [world, setWorld] = useState<PlanningWorld>();
  const [proposals, setProposals] = useState<EvidenceProposal[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const initialized = useRef(false);

  const refresh = useMemo(() => async () => {
    const caseId = localStorage.getItem("omnplanning.caseId");
    if (!caseId) return;
    const [caseData, evidenceData] = await Promise.all([
      api<{ world: PlanningWorld }>(`/api/cases/${caseId}`),
      api<{ proposals: EvidenceProposal[] }>(`/api/cases/${caseId}/evidence-proposals`)
    ]);
    setWorld(caseData.world); setProposals(evidenceData.proposals); setView("workspace");
  }, []);

  async function prepareReview(interviewId: string) {
    setBusy(true); setError("");
    try { setPreview(await post<CompilePreview>("/api/compile", { interviewId, approve: false })); setView("review"); }
    catch (caught) { setError(errorMessage(caught)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    api<{ omndiction?: { capabilities?: Array<{ id: string; status: string }> }; engine?: unknown }>("/api/health")
      .then((health) => setRuntime(health.omndiction?.capabilities?.some((item) => item.id === "financial_runway" && item.status === "available") ? "ready" : "reduced"))
      .catch(() => setRuntime("reduced"));
    const caseId = localStorage.getItem("omnplanning.caseId");
    const interviewId = localStorage.getItem("omnplanning.interviewId");
    if (!caseId) { setView("create"); return; }
    if (!interviewId) { refresh().catch(() => setView("create")); return; }
    api<InterviewState>(`/api/interviews/${interviewId}`).then((state) => {
      setInterview(state);
      if (state.status === "compiled") return refresh();
      if (state.status === "ready" && (state.optionalQuestions?.length ?? 0) === 0) {
        return prepareReview(state.interviewId);
      }
      setView("interview");
    }).catch((caught) => {
      if (caught instanceof ApiError && caught.status === 404) refresh().catch(() => setView("create"));
      else { setError(errorMessage(caught)); setView("create"); }
    });
  }, [refresh]);

  async function approve() {
    if (!interview) return;
    setBusy(true); setError("");
    try {
      const committed = await post<CompilePreview>("/api/compile", { interviewId: interview.interviewId, approve: true });
      setWorld(committed.world); setInterview({ ...interview, status: "compiled" }); await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }

  async function resumeCase(record: RecentCase) {
    localStorage.setItem("omnplanning.caseId", record.id);
    setError("");
    try {
      if (record.interview) {
        localStorage.setItem("omnplanning.interviewId", record.interview.id);
        const state = await api<InterviewState>(`/api/interviews/${record.interview.id}`);
        setInterview(state);
        if (state.status === "active") { setView("interview"); return; }
        if (state.status === "ready" && (state.optionalQuestions?.length ?? 0) === 0) {
          await prepareReview(state.interviewId);
          return;
        }
        if (state.status === "ready") { setView("interview"); return; }
      } else {
        localStorage.removeItem("omnplanning.interviewId");
      }
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
      setView("create");
    }
  }

  function newPlan() {
    localStorage.removeItem("omnplanning.caseId"); localStorage.removeItem("omnplanning.interviewId");
    setInterview(undefined); setPreview(undefined); setWorld(undefined); setProposals([]); setError(""); setView("create");
  }

  return <div className="app-shell"><header className="topbar"><Brand compact /><StatusLine state={runtime} /></header>{error && view === "create" && <p className="global-error" role="alert">{error}</p>}{view === "loading" && <main id="main-content" className="center-state"><div className="spinner" /><p>Opening your local fieldbook…</p></main>}{view === "create" && <CreatePlan onCreated={(state) => { setInterview(state); setView("interview"); }} onResume={resumeCase} />}{view === "interview" && interview && <Interview state={interview} onAnswered={setInterview} onReady={() => prepareReview(interview.interviewId)} />}{view === "review" && preview && <Review preview={preview} onApprove={approve} busy={busy} error={error} />}{view === "workspace" && world && <Workspace world={world} proposals={proposals} refresh={refresh} onNew={newPlan} />}</div>;
}
