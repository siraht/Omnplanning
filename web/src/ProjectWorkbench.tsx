import { ChangeEvent, useMemo, useRef, useState } from "react";
import { api, post } from "./api";
import { ArtifactTaskIntake, AuthoredProjectCorpus, GuidedProjectAuthor } from "./GuidedProjectAuthor";
import type { PlanningWorld } from "./types";

type LifeGoalProfile = {
  horizonYears: number;
  values: string[];
  antiGoals?: string[];
  desiredConditions: Array<{ id: string; label: string; domain: string; currentEvidence: string[]; desiredEvidence: string[]; targetYear: number }>;
  protectedConditions: Array<{ id: string; label: string; failureSignal: string; responseTaskIds: string[] }>;
  identityTraits: Array<{ id: string; label: string; rationale: string; behavioralEvidence: string[]; contradictionSignals: string[]; practiceTaskIds: string[]; choiceEvidence?: string }>;
  supportingConditions: Array<{ id: string; label: string; kind: string; status: string; indicators: string[]; acquisitionTaskIds: string[]; maintenanceTaskIds: string[] }>;
  affectedPeople?: Array<{ id: string; nameOrRole: string; affectedAreas: string[]; consentStatus: string; consentEvidence: string[]; obligationTaskIds: string[]; reviewTrigger: string }>;
  lifeSeasons?: Array<{ id: string; label: string; startsInYear: number; endsInYear: number; conditions: string[]; resourceCapacityMultipliers: Record<string, number>; cadenceOverrides: Array<{ taskId: string; occurrencesPerYear: number }>; transitionTriggers: string[] }>;
  persistentTensions: Array<{ id: string; label: string; between: [string, string]; resolutionRule: string; reviewTaskId: string }>;
  reviewSystem: { monthlyTaskIds: string[]; quarterlyTaskIds: string[]; annualTaskIds: string[]; replanTriggers: string[] };
};

type ProjectCorpusInput = {
  contractVersion: "1.0";
  corpusId: string;
  projects: Array<{
    projectId: string;
    title: string;
    outcome: string;
    currentState: string;
    successCriteria: string[];
    lifeGoalProfile?: LifeGoalProfile;
    executionModel?: { periods: number; periodLabel: string; schedulingDirection: "forward" | "backward"; resources: Array<{ id: string; label: string }> };
    decisions: Array<{ id: string; question: string; options: Array<{ id: string; label: string }> }>;
    tasks: Array<{ id: string; kind: "summary" | "atomic" }>;
  }>;
};

type Gate = {
  kind: "access" | "approval" | "consent";
  taskId: string;
  owner: string;
  criterion: string;
  status: string;
};

type Route = {
  routeId: string;
  selections: Record<string, string>;
  feasible: boolean;
  infeasibilityReasons: string[];
  activeAtomicTaskIds: string[];
  atomicTaskCount: number;
  totalTaskHours: number;
  lifecycleTaskHours?: number;
  peakAnnualRecurringHours?: number;
  peakRecurringYear?: number | null;
  criticalPathHours: number;
  criticalPathTaskIds: string[];
  totalCost: number;
  optionFixedCost?: number;
  taskExpense?: number;
  routeRisk: number;
  evidenceStrength: number;
  reversibility: number;
  gates: Gate[];
  expectedUtility: number;
  worstStateUtility: number;
  maximumRegret: number;
  executionSchedule?: {
    status: "feasible" | "infeasible";
    semantics: string;
    schedulingDirection: "forward" | "backward";
    scheduledTasks: Array<{ taskId: string; startPeriod: number; endPeriod: number; durationPeriods: number; resourceRequirements: Record<string, number> }>;
    unscheduledTasks: Array<{ taskId: string; reason: string }>;
    resourceUtilization: Array<{ resourceId: string; period: number; used: number; capacity: number; utilization: number }>;
    diagnostics: string[];
  };
  occurrenceSchedule?: {
    status: "feasible" | "infeasible" | "budget_exhausted";
    semantics: string;
    totalOccurrences: number;
    plannedOccurrences: number;
    completedOccurrences: number;
    missedOccurrences: number;
    excusedOccurrences: number;
    suppressedOccurrences: number;
    taskSummaries: Array<{ taskId: string; lifecycleStatus: string; planned: number; observed: number; missed: number; excused: number; suppressed: number; continuationRuleDeclared: boolean }>;
    rollingLimitChecks: Array<{ taskId: string; periods: number; maxOccurrences: number; maxHours?: number; observedPeakOccurrences: number; observedPeakHours: number; satisfied: boolean }>;
    occurrences: Array<{ id: string; taskId: string; year: number; occurrence: number; lifecycleStatus: string; earliestPeriod: number; deadlinePeriod: number; durationPeriods: number; estimatedHours: number; disposition: string; evidence: string[] }>;
    diagnostics: string[];
  };
  lifeGoalCoverage?: Record<string, { covered: number; total: number; uncoveredIds?: string[]; uncoveredTaskIds?: string[] }>;
};

type WorkItem = {
  id: string;
  label: string;
  kind: "summary" | "atomic";
  workstream: string;
  owner: string;
  estimatedHours?: number;
  deliverable?: string;
  executionPattern?: "one_time" | "milestone" | "recurring";
  cadence?: { occurrencesPerYear: number; startsInYear: number; endsInYear?: number; reviewEvidence: string[] };
  children: WorkItem[];
};

type ProjectAnalysis = {
  projectId: string;
  title: string;
  status: "completed" | "searched" | "infeasible" | "budget_exhausted";
  diagnostics: string[];
  lifeGoalProfile?: LifeGoalProfile;
  hierarchyDepth: number;
  declaredTaskCount: number;
  declaredAtomicTaskCount: number;
  routeCombinationCount: number;
  routeSearch?: {
    strategy: "exhaustive" | "constraint_pruned" | "deterministic_beam";
    guarantee: string;
    evaluatedRouteCount: number;
    coverageFraction: number;
    beamWidth?: number;
    expandedPartialCount?: number;
    prunedRouteCount?: number;
    pruneReasons?: Array<{ reason: string; routeCount: number }>;
    limitReason?: "partial_node_budget" | "route_evaluation_budget";
  };
  feasibleRouteCount: number;
  selectedRouteId: string | null;
  selectedRoute: Route | null;
  sensitivity?: {
    semantics: string;
    recommendationStatus: "stable" | "preference_sensitive" | "constraint_sensitive" | "preference_and_constraint_sensitive";
    runnerUp: { routeId: string; criterion: string; selectedValue: number; alternateValue: number; margin: number } | null;
    paretoRouteIds: string[];
    selectedDominatesRouteIds: string[];
    routeIdsDominatingSelected: string[];
    preferenceReversals: Array<{ kind: "decision_weight" | "scenario_weight"; inputId: string; alternateRouteId: string; currentValue: number; tieValue: number; direction: "increase" | "decrease"; relativeChange: number }>;
    hardConstraintMargins: Array<{ constraint: string; cap: number; selectedValue: number; slack: number; slackFraction: number }>;
    nearFeasibleAlternatives: Array<{ routeId: string; constraint: string; cap: number; routeValue: number; relaxationRequired: number; relaxationFraction: number }>;
    diagnostics: string[];
    omittedDetail?: { preferenceReversals: number; nearFeasibleAlternatives: number; paretoRouteIds: number; selectedDominatesRouteIds: number; routeIdsDominatingSelected: number; hardConstraintMargins: number; hint: string };
  } | null;
  routes?: Route[];
  workBreakdown?: WorkItem[];
  omittedDetail?: { routes: number; workBreakdownTasks: number; hint: string };
};

type CorpusAnalysis = {
  corpusId: string;
  requestHash: string;
  committed: false;
  semantics: string;
  summary: {
    projects: number;
    completed: number;
    searched?: number;
    infeasible: number;
    budgetExhausted: number;
    declaredAtomicTasks: number;
    routeCombinations: number;
    feasibleRoutes: number;
    evaluatedRoutes?: number;
    lifeGoals?: number;
    declaredIdentityTraits?: number;
    declaredSupportingConditions?: number;
  };
  projects: ProjectAnalysis[];
};

type RevisionImpact = {
  projectId: string;
  title: string;
  changeKind: "added" | "removed" | "updated" | "unchanged";
  comparisonScope: "all_declared_routes" | "evaluated_candidates_only" | "no_selected_route";
  baselineStatus: ProjectAnalysis["status"] | null;
  candidateStatus: ProjectAnalysis["status"] | null;
  selectedRoute: { before: string | null; after: string | null; changed: boolean };
  sourceTasks: { addedIds: string[]; updatedIds: string[]; removedIds: string[]; unchangedIds: string[] };
  sourceDecisions: { addedIds: string[]; updatedIds: string[]; removedIds: string[]; unchangedIds: string[] };
  routes: { addedIds: string[]; updatedIds: string[]; removedIds: string[]; unchangedIds: string[]; feasibilityChangedIds: string[] };
  activeTasks: { addedIds: string[]; removedIds: string[]; unchangedIds: string[] };
  criticalPath: {
    beforeTaskIds: string[];
    afterTaskIds: string[];
    addedTaskIds: string[];
    removedTaskIds: string[];
    beforeHours: number | null;
    afterHours: number | null;
    hoursDelta: number | null;
  };
  selectedRouteMeasures: Array<{ measure: string; before: number; after: number; delta: number }>;
  warnings: string[];
};

type RevisionPreview = {
  committed: false;
  baselineHash: string;
  candidateHash: string;
  changed: boolean;
  previewHash: string;
  semantics: string;
  projectChanges: { addedIds: string[]; removedIds: string[]; commonIds: string[] };
  impacts: RevisionImpact[];
  approvalBoundary: string;
};

type IntegrationPreview = {
  committed: false;
  caseId: string;
  projectId: string;
  baseVersionId: string;
  requestHash: string;
  previewHash: string;
  effects: {
    executableTasks: number;
    blockedTasks: number;
    decisionRecords: number;
    dependencyEdges: number;
    monitoringChecks: number;
    replacesPriorProjectLayer: boolean;
    policyContextChanged: boolean;
    invalidatedRouteAssessmentIds: string[];
    revalidationTaskIds: string[];
    changes: Array<{
      entityType: "task" | "decision" | "dependency" | "monitoring";
      addedIds: string[];
      updatedIds: string[];
      removedIds: string[];
      unchangedIds: string[];
    }>;
  };
};

type ArtifactPreview = {
  committed: false;
  semantics: string;
  artifactId: string;
  fileName: string;
  contentHash: string;
  proposalHash: string;
  lineCount: number;
  taskCandidates: Array<{
    candidateId: string;
    label: string;
    workstream: string;
    owner: string;
    defaultHours: number;
    sourceLine: number;
    sourceExcerpt: string;
    completionState: "open" | "completed" | "unspecified";
    gateHints: Array<"access" | "approval" | "consent">;
    selectedByDefault: boolean;
  }>;
  outcomeCandidates: Array<{ text: string; sourceLine: number; heading: string }>;
  successCriterionCandidates: Array<{ text: string; sourceLine: number; heading: string }>;
  contextCandidates: Array<{ kind: string; text: string; sourceLine: number; heading: string }>;
  omittedCandidateCount: number;
  ignoredLineCount: number;
  warnings: string[];
};

function displayId(value: string): string {
  return value.replaceAll("=", " → ").replaceAll("|", " · ").replaceAll("-", " ").replaceAll("_", " ");
}

function money(value: number): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function taskIndex(items: WorkItem[]): Map<string, WorkItem> {
  const index = new Map<string, WorkItem>();
  const visit = (item: WorkItem) => {
    index.set(item.id, item);
    item.children.forEach(visit);
  };
  items.forEach(visit);
  return index;
}

function TaskTree({ items, activeIds }: { items: WorkItem[]; activeIds: Set<string> }) {
  return (
    <ol className="project-tree">
      {items.map((item) => {
        const active = item.kind === "summary" || activeIds.has(item.id);
        return (
          <li key={item.id} className={active ? "" : "project-tree__inactive"}>
            <div>
              <span>{item.kind === "summary" ? item.workstream : item.executionPattern === "recurring" ? `${item.cadence?.occurrencesPerYear ?? "?"}× / yr` : item.estimatedHours ? `${item.estimatedHours}h` : "task"}</span>
              <strong>{item.label}</strong>
              {item.deliverable && <small>{item.deliverable}{item.executionPattern === "recurring" ? ` · ${item.estimatedHours ?? 0}h each occurrence` : ""}</small>}
            </div>
            {item.children.length > 0 && <TaskTree items={item.children} activeIds={activeIds} />}
          </li>
        );
      })}
    </ol>
  );
}

function LifeArchitecture({ profile, route }: { profile: LifeGoalProfile; route: Route }) {
  const coverage = route.lifeGoalCoverage;
  const antiGoals = profile.antiGoals ?? [];
  const affectedPeople = profile.affectedPeople ?? [];
  const lifeSeasons = profile.lifeSeasons ?? [];
  const covered = coverage ? Object.values(coverage).reduce((sum, item) => sum + item.covered, 0) : 0;
  const total = coverage ? Object.values(coverage).reduce((sum, item) => sum + item.total, 0) : 0;
  return (
    <section className="project-section life-architecture" aria-labelledby="life-architecture-title">
      <div className="project-section__heading">
        <span>∞</span>
        <div>
          <p className="eyebrow">Longitudinal architecture · {profile.horizonYears}-year horizon</p>
          <h3 id="life-architecture-title">Conditions that make the direction livable</h3>
          <p>Traits are declared learnable behaviors, supports are maintained assets, and protected floors can override the nominal goal.</p>
        </div>
      </div>
      <div className="life-architecture__masthead">
        <div><span>Values</span><p>{profile.values.join(" · ")}</p></div>
        <div><span>Route coverage</span><strong>{coverage ? `${covered}/${total}` : "Not scored"}</strong><small>conditions, practices, supports, protections, tensions, and review cadences</small></div>
        <div><span>Peak practice load</span><strong>{route.peakAnnualRecurringHours ?? 0}h</strong><small>year {route.peakRecurringYear ?? "—"} · declared capacity, not an adherence forecast</small></div>
      </div>

      {antiGoals.length > 0 && <div className="life-architecture__boundaries"><span>Anti-goals</span><ul>{antiGoals.map((antiGoal) => <li key={antiGoal}>{antiGoal}</li>)}</ul></div>}

      <div className="life-architecture__conditions">
        <div>
          <h4>Desired conditions</h4>
          <ol>{profile.desiredConditions.map((condition) => (
            <li key={condition.id}>
              <span>Y{condition.targetYear} · {condition.domain}</span>
              <strong>{condition.label}</strong>
              <small>{condition.desiredEvidence.join(" · ")}</small>
            </li>
          ))}</ol>
        </div>
        <div>
          <h4>Protected floors</h4>
          <ol>{profile.protectedConditions.map((condition) => (
            <li key={condition.id}>
              <span>Override condition</span>
              <strong>{condition.label}</strong>
              <small>{condition.failureSignal}</small>
            </li>
          ))}</ol>
        </div>
      </div>

      <div className="life-architecture__grid">
        <section>
          <h4>Character practices</h4>
          {profile.identityTraits.map((trait) => (
            <article key={trait.id}>
              <span>Learnable behavior</span>
              <strong>{trait.label}</strong>
              <p>{trait.behavioralEvidence.join(" · ")}</p>
              {trait.choiceEvidence && <small>Chosen through: {trait.choiceEvidence}</small>}
              <small>Revisit when: {trait.contradictionSignals.join(" · ")}</small>
            </article>
          ))}
        </section>
        <section>
          <h4>Supporting conditions</h4>
          {profile.supportingConditions.map((condition) => (
            <article key={condition.id}>
              <span>{condition.kind} · {displayId(condition.status)}</span>
              <strong>{condition.label}</strong>
              <p>{condition.indicators.join(" · ")}</p>
            </article>
          ))}
        </section>
      </div>

      {(affectedPeople.length > 0 || lifeSeasons.length > 0) && <div className="life-architecture__grid">
        <section>
          <h4>Affected people and consent</h4>
          {affectedPeople.map((person) => <article key={person.id}>
            <span>{displayId(person.consentStatus)} · {person.affectedAreas.join(" · ")}</span>
            <strong>{person.nameOrRole}</strong>
            <p>{person.reviewTrigger}</p>
          </article>)}
        </section>
        <section>
          <h4>Changing life seasons</h4>
          {lifeSeasons.map((season) => <article key={season.id}>
            <span>Years {season.startsInYear}–{season.endsInYear}</span>
            <strong>{season.label}</strong>
            <p>{season.conditions.join(" · ")}</p>
            <small>Revisit when: {season.transitionTriggers.join(" · ")}</small>
          </article>)}
        </section>
      </div>}

      <div className="life-architecture__review">
        <section>
          <h4>Persistent tensions</h4>
          {profile.persistentTensions.map((tension) => (
            <article key={tension.id}>
              <span>{tension.between[0]} ↔ {tension.between[1]}</span>
              <strong>{tension.label}</strong>
              <p>{tension.resolutionRule}</p>
            </article>
          ))}
        </section>
        <section>
          <h4>Replan when reality changes</h4>
          <ul>{profile.reviewSystem.replanTriggers.map((trigger) => <li key={trigger}>{trigger}</li>)}</ul>
          <p className="life-architecture__cadence">Monthly steering · quarterly tradeoff review · annual zero-base continuation decision</p>
        </section>
      </div>
    </section>
  );
}

function RecurringProgram({ route, tasks }: { route: Route; tasks: Map<string, WorkItem> }) {
  const schedule = route.occurrenceSchedule;
  if (!schedule) return null;
  const visibleOccurrences = schedule.occurrences.slice(0, 24);
  return <section className="project-section recurring-program" aria-labelledby="recurring-program-title">
    <div className="project-section__heading"><span>↻</span><div><p className="eyebrow">Occurrence-expanded operations</p><h3 id="recurring-program-title">Every repeated commitment has a capacity window</h3><p>{schedule.semantics}. Observed misses remain evidence and are never silently rescheduled.</p></div></div>
    <dl className="recurring-program__metrics">
      <div><dt>State</dt><dd>{displayId(schedule.status)}</dd></div>
      <div><dt>Prospective</dt><dd>{schedule.plannedOccurrences}</dd></div>
      <div><dt>Completed evidence</dt><dd>{schedule.completedOccurrences}</dd></div>
      <div><dt>Missed / excused</dt><dd>{schedule.missedOccurrences} / {schedule.excusedOccurrences}</dd></div>
      <div><dt>Lifecycle-suppressed</dt><dd>{schedule.suppressedOccurrences}</dd></div>
    </dl>
    <div className="recurring-program__tasks">{schedule.taskSummaries.map((summary) => <article key={summary.taskId}>
      <span>{displayId(summary.lifecycleStatus)} · {summary.continuationRuleDeclared ? "continuation policy declared" : "continuation policy missing"}</span>
      <strong>{tasks.get(summary.taskId)?.label ?? displayId(summary.taskId)}</strong>
      <p>{summary.planned} planned · {summary.observed} completed · {summary.missed} missed · {summary.excused} excused · {summary.suppressed} suppressed</p>
    </article>)}</div>
    {schedule.rollingLimitChecks.length > 0 && <div className="recurring-program__limits">{schedule.rollingLimitChecks.map((check) => <article key={check.taskId} data-state={check.satisfied ? "satisfied" : "violated"}>
      <span>{check.satisfied ? "Within rolling limit" : "Rolling limit violated"}</span>
      <strong>{tasks.get(check.taskId)?.label ?? displayId(check.taskId)}</strong>
      <p>{check.observedPeakOccurrences}/{check.maxOccurrences} occurrences · {check.observedPeakHours}{check.maxHours === undefined ? "h observed" : `/${check.maxHours}h`} in any {check.periods}-period window</p>
    </article>)}</div>}
    <ol className="recurring-program__occurrences">{visibleOccurrences.map((occurrence) => <li key={occurrence.id}>
      <span>Y{occurrence.year} · #{occurrence.occurrence}</span>
      <div><strong>{tasks.get(occurrence.taskId)?.label ?? displayId(occurrence.taskId)}</strong><small>{displayId(occurrence.disposition)} · P{occurrence.earliestPeriod}–P{occurrence.deadlinePeriod} · {occurrence.estimatedHours}h</small></div>
    </li>)}</ol>
    {schedule.occurrences.length > visibleOccurrences.length && <p className="field-hint">Showing the first {visibleOccurrences.length} of {schedule.occurrences.length} inspectable occurrences; the exported analysis contains the complete ledger.</p>}
  </section>;
}

/** Analyze complete project corpora and optionally compile one exact approved route into the active case. */
export function ProjectWorkbench({ world, onCaseUpdated, taskIntake }: { world?: PlanningWorld; onCaseUpdated?: () => Promise<void>; taskIntake?: ArtifactTaskIntake }) {
  const Root = world ? "section" : "main";
  const [requestText, setRequestText] = useState("");
  const [loaded, setLoaded] = useState<ProjectCorpusInput>();
  const [analyzedCorpus, setAnalyzedCorpus] = useState<ProjectCorpusInput>();
  const [result, setResult] = useState<CorpusAnalysis>();
  const [detailedProject, setDetailedProject] = useState<ProjectAnalysis>();
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [query, setQuery] = useState("");
  const [routeQuery, setRouteQuery] = useState("");
  const [routeState, setRouteState] = useState<"all" | "feasible" | "blocked">("all");
  const [showAllRoutes, setShowAllRoutes] = useState(false);
  const [busy, setBusy] = useState<"load" | "analyze" | "">("");
  const [detailBusy, setDetailBusy] = useState(false);
  const [integrationPreview, setIntegrationPreview] = useState<IntegrationPreview>();
  const [integrationBusy, setIntegrationBusy] = useState<"preview" | "approve" | "">("");
  const [integrationMessage, setIntegrationMessage] = useState("");
  const [revisionPreview, setRevisionPreview] = useState<RevisionPreview>();
  const [revisionCandidate, setRevisionCandidate] = useState<ProjectCorpusInput>();
  const [artifactPreview, setArtifactPreview] = useState<ArtifactPreview>();
  const [artifactSelections, setArtifactSelections] = useState<Record<string, boolean>>({});
  const [artifactTaskIntake, setArtifactTaskIntake] = useState<ArtifactTaskIntake>();
  const [artifactBusy, setArtifactBusy] = useState(false);
  const [showAllArtifactTasks, setShowAllArtifactTasks] = useState(false);
  const [error, setError] = useState("");
  const detailSequence = useRef(0);

  const selectedSummary = result?.projects.find((project) => project.projectId === selectedProjectId) ?? result?.projects[0];
  const selected = detailedProject?.projectId === selectedSummary?.projectId ? detailedProject : selectedSummary;
  const selectedInput = loaded?.projects.find((project) => project.projectId === selected?.projectId);
  const tasks = useMemo(() => taskIndex(selected?.workBreakdown ?? []), [selected?.workBreakdown]);
  const visibleProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return result?.projects ?? [];
    return (result?.projects ?? []).filter((project) => `${project.title} ${project.projectId}`.toLowerCase().includes(normalized));
  }, [query, result]);
  const filteredRoutes = useMemo(() => {
    const normalized = routeQuery.trim().toLowerCase();
    return (selected?.routes ?? []).filter((route) => {
      if (routeState === "feasible" && !route.feasible) return false;
      if (routeState === "blocked" && route.feasible) return false;
      return !normalized || `${route.routeId} ${route.infeasibilityReasons.join(" ")}`.toLowerCase().includes(normalized);
    });
  }, [routeQuery, routeState, selected?.routes]);
  const displayedRoutes = showAllRoutes ? filteredRoutes : filteredRoutes.slice(0, 15);
  const selectedArtifactTasks = artifactPreview?.taskCandidates.filter((candidate) => artifactSelections[candidate.candidateId]) ?? [];
  const displayedArtifactTasks = showAllArtifactTasks ? artifactPreview?.taskCandidates ?? [] : artifactPreview?.taskCandidates.slice(0, 50) ?? [];

  function filterProjects(value: string) {
    setQuery(value);
    const normalized = value.trim().toLowerCase();
    const firstMatch = result?.projects.find((project) => !normalized || `${project.title} ${project.projectId}`.toLowerCase().includes(normalized));
    if (firstMatch && firstMatch.projectId !== selectedProjectId) void selectProject(firstMatch.projectId);
  }

  async function loadExample(path: string) {
    setBusy("load");
    setError("");
    try {
      const corpus = await api<ProjectCorpusInput>(path);
      setLoaded(corpus);
      setAnalyzedCorpus(undefined);
      setRequestText(JSON.stringify(corpus, null, 2));
      setResult(undefined);
      setDetailedProject(undefined);
      setSelectedProjectId("");
      setQuery("");
      setIntegrationPreview(undefined);
      setIntegrationMessage("");
      setRevisionPreview(undefined);
      setRevisionCandidate(undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The example corpus could not be loaded.");
    } finally {
      setBusy("");
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const text = await file.text();
      const corpus = JSON.parse(text) as ProjectCorpusInput;
      setRequestText(JSON.stringify(corpus, null, 2));
      setLoaded(corpus);
      setAnalyzedCorpus(undefined);
      setResult(undefined);
      setDetailedProject(undefined);
      setSelectedProjectId("");
      setQuery("");
      setIntegrationPreview(undefined);
      setIntegrationMessage("");
      setRevisionPreview(undefined);
      setRevisionCandidate(undefined);
    } catch {
      setError("That file is not valid project-corpus JSON.");
    } finally {
      event.target.value = "";
    }
  }

  async function previewArtifact(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setArtifactPreview(undefined);
    setArtifactTaskIntake(undefined);
    setShowAllArtifactTasks(false);
    try {
      if (file.size > 500_000) throw new Error("Planning artifacts must be 500 kB or smaller.");
      setArtifactBusy(true);
      const slug = file.name.toLowerCase().replace(/[^a-z0-9_.:-]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "planning-artifact";
      const preview = await post<ArtifactPreview>("/api/projects/artifacts/preview", {
        request: {
          contractVersion: "1.0",
          artifactId: `artifact-${slug}`,
          fileName: file.name,
          format: /\.(md|markdown)$/i.test(file.name) ? "markdown" : "plain_text",
          content: await file.text(),
          defaultOwner: "Unassigned",
          defaultHours: 1,
          maxCandidates: 250
        }
      });
      setArtifactPreview(preview);
      setArtifactSelections(Object.fromEntries(preview.taskCandidates.map((candidate) => [candidate.candidateId, candidate.selectedByDefault])));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The planning artifact could not be previewed.");
    } finally {
      setArtifactBusy(false);
      event.target.value = "";
    }
  }

  function sendArtifactTasksToAuthor() {
    if (!artifactPreview || !selectedArtifactTasks.length) return;
    setArtifactTaskIntake({
      proposalHash: artifactPreview.proposalHash,
      sourceLabel: `${artifactPreview.fileName} · sha256 ${artifactPreview.contentHash}`,
      tasks: selectedArtifactTasks.map(({ label, workstream, owner, defaultHours }) => ({ label, workstream, owner, defaultHours }))
    });
  }

  async function selectProject(projectId: string, corpus = loaded) {
    setSelectedProjectId(projectId);
    setDetailedProject(undefined);
    setRouteQuery("");
    setRouteState("all");
    setShowAllRoutes(false);
    setIntegrationPreview(undefined);
    setIntegrationMessage("");
    if (!corpus) return;
    const project = corpus.projects.find((candidate) => candidate.projectId === projectId);
    if (!project) return;
    const sequence = ++detailSequence.current;
    setDetailBusy(true);
    try {
      const detail = await post<CorpusAnalysis>("/api/projects/analyze", {
        request: { contractVersion: corpus.contractVersion, corpusId: `${corpus.corpusId}:detail:${projectId}`, projects: [project] }
      });
      if (sequence === detailSequence.current) setDetailedProject(detail.projects[0]);
    } catch (caught) {
      if (sequence === detailSequence.current) setError(caught instanceof Error ? caught.message : "Project detail could not be loaded.");
    } finally {
      if (sequence === detailSequence.current) setDetailBusy(false);
    }
  }

  async function analyzeCorpus(corpus: ProjectCorpusInput, acceptedRevision = false) {
    setBusy("analyze");
    setError("");
    try {
      if (!acceptedRevision && analyzedCorpus && JSON.stringify(analyzedCorpus) !== JSON.stringify(corpus)) {
        const preview = await post<RevisionPreview>("/api/projects/revisions/preview", {
          request: { contractVersion: "1.0", baseline: analyzedCorpus, candidate: corpus }
        });
        setRevisionPreview(preview);
        setRevisionCandidate(corpus);
        return;
      }
      const analysis = await post<CorpusAnalysis>("/api/projects/analyze", { request: corpus, detail: "compact" });
      setRequestText(JSON.stringify(corpus, null, 2));
      setLoaded(corpus);
      setAnalyzedCorpus(corpus);
      setResult(analysis);
      setDetailedProject(undefined);
      const firstProjectId = analysis.projects[0]?.projectId ?? "";
      setSelectedProjectId(firstProjectId);
      setQuery("");
      setIntegrationPreview(undefined);
      setIntegrationMessage("");
      setRevisionPreview(undefined);
      setRevisionCandidate(undefined);
      if (firstProjectId) await selectProject(firstProjectId, corpus);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The corpus could not be analyzed.");
    } finally {
      setBusy("");
    }
  }

  async function analyze() {
    try {
      await analyzeCorpus(JSON.parse(requestText) as ProjectCorpusInput);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The project-corpus JSON could not be read.");
    }
  }

  async function analyzeAuthored(corpus: AuthoredProjectCorpus) {
    await analyzeCorpus(corpus as unknown as ProjectCorpusInput);
  }

  async function acceptRevision() {
    if (!revisionCandidate) return;
    await analyzeCorpus(revisionCandidate, true);
  }

  function exportAnalysis() {
    if (!result) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([`${JSON.stringify(result, null, 2)}\n`], { type: "application/json" }));
    link.download = `${result.corpusId}-analysis.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function previewForCase() {
    if (!world || !loaded || !selected) return;
    setIntegrationBusy("preview");
    setIntegrationMessage("");
    setError("");
    try {
      setIntegrationPreview(await post<IntegrationPreview>(`/api/cases/${world.case.id}/projects/preview`, {
        request: loaded,
        projectId: selected.projectId
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The case integration preview could not be built.");
    } finally {
      setIntegrationBusy("");
    }
  }

  async function approveForCase() {
    if (!world || !loaded || !selected || !integrationPreview) return;
    setIntegrationBusy("approve");
    setIntegrationMessage("");
    setError("");
    try {
      await post(`/api/cases/${world.case.id}/projects/approve`, {
        request: loaded,
        projectId: selected.projectId,
        previewHash: integrationPreview.previewHash
      });
      setIntegrationPreview(undefined);
      setIntegrationMessage("The exact analyzed route is now part of this case's execution plan and immutable history.");
      await onCaseUpdated?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The project analysis could not be approved.");
    } finally {
      setIntegrationBusy("");
    }
  }

  return (
    <Root id={world ? undefined : "main-content"} className="project-lab">
      <header className="project-lab__hero">
        <div>
          <p className="eyebrow">Exact and bounded-candidate planning · Route atlas</p>
          <h1>Inspect the work. Compare declared paths honestly.</h1>
          <p>
            Decompose projects and long-horizon life directions into independently completable work, recurring
            practices, protected conditions, and explicit choices, then rank either every route or a disclosed candidate set without inventing probabilities.
          </p>
        </div>
      </header>

      <GuidedProjectAuthor world={world} onAnalyze={analyzeAuthored} artifactTaskIntake={artifactTaskIntake ?? taskIntake} />

      <section className="project-lab__intake" aria-labelledby="project-input-title">
        <div className="project-lab__brief">
          <span className="project-lab__folio">INPUT / TWO FIELD ATLASES</span>
          <h2 id="project-input-title">Project or life-goal corpus</h2>
          <p>Load a packaged field test, import an existing contract, or inspect and edit the generated JSON directly.</p>
          <div className="project-lab__actions">
            <button className="button button--quiet" onClick={() => loadExample("/api/projects/examples/twenty-projects")} disabled={Boolean(busy)}>
              {busy === "load" ? "Loading…" : "Load 20 practical projects"}
            </button>
            <button className="button button--quiet" onClick={() => loadExample("/api/projects/examples/life-goals")} disabled={Boolean(busy)}>
              {busy === "load" ? "Loading…" : "Load 20 life directions"}
            </button>
            <label className="button button--quiet project-file-button">
              Import corpus
              <input type="file" accept="application/json,.json" onChange={importFile} />
            </label>
            <label className="button button--quiet project-file-button">
              {artifactBusy ? "Extracting…" : "Extract planning artifact"}
              <input type="file" accept="text/markdown,text/plain,.md,.markdown,.txt" onChange={previewArtifact} disabled={artifactBusy} />
            </label>
          </div>
          {loaded && (
            <dl className="project-lab__loaded">
              <div><dt>Corpus</dt><dd>{loaded.corpusId}</dd></div>
              <div><dt>Projects</dt><dd>{loaded.projects.length}</dd></div>
              <div><dt>Atomic leaves</dt><dd>{loaded.projects.reduce((sum, project) => sum + project.tasks.filter((task) => task.kind === "atomic").length, 0)}</dd></div>
              <div><dt>Decisions</dt><dd>{loaded.projects.reduce((sum, project) => sum + project.decisions.length, 0)}</dd></div>
            </dl>
          )}
        </div>
        <div className="project-lab__editor">
          <label htmlFor="project-corpus-json">Project-corpus JSON</label>
          <textarea
            id="project-corpus-json"
            value={requestText}
            onChange={(event) => { setRequestText(event.target.value); setRevisionPreview(undefined); setRevisionCandidate(undefined); setIntegrationPreview(undefined); }}
            rows={12}
            spellCheck={false}
            placeholder="Load a field atlas or paste a project-corpus contract…"
          />
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="button button--primary" onClick={analyze} disabled={Boolean(busy) || !requestText.trim()}>
            {busy === "analyze" ? "Analyzing routes…" : "Analyze declared routes"}<span aria-hidden="true">→</span>
          </button>
          <p className="field-hint">Analysis is read-only. {world ? "The case changes only after you inspect and approve an exact route preview." : "No planning case is mutated."}</p>
        </div>
      </section>

      {revisionPreview && revisionCandidate && (
        <section className="project-revision" aria-labelledby="project-revision-title" aria-live="polite">
          <header>
            <div>
              <p className="eyebrow">Read-only revision preview · {revisionPreview.previewHash.slice(0, 12)}</p>
              <h2 id="project-revision-title">Review the downstream change before replacing the analysis</h2>
              <p>{revisionPreview.approvalBoundary}</p>
            </div>
            <span className="state-pill">{revisionPreview.impacts.filter((impact) => impact.changeKind !== "unchanged").length} changed project{revisionPreview.impacts.filter((impact) => impact.changeKind !== "unchanged").length === 1 ? "" : "s"}</span>
          </header>
          <div className="project-revision__hashes"><span>Accepted {revisionPreview.baselineHash.slice(0, 16)}</span><span>Candidate {revisionPreview.candidateHash.slice(0, 16)}</span></div>
          <div className="project-revision__impacts">
            {revisionPreview.impacts.map((impact) => (
              <article key={impact.projectId}>
                <header><div><span>{displayId(impact.changeKind)} · {displayId(impact.comparisonScope)}</span><h3>{impact.title}</h3><small>{impact.projectId}</small></div>{impact.selectedRoute.changed && <b>Leading route changed</b>}</header>
                <dl>
                  <div><dt>Source tasks</dt><dd>{impact.sourceTasks.addedIds.length} add · {impact.sourceTasks.updatedIds.length} edit · {impact.sourceTasks.removedIds.length} remove</dd></div>
                  <div><dt>Evaluated routes</dt><dd>{impact.routes.addedIds.length} add · {impact.routes.updatedIds.length} changed · {impact.routes.feasibilityChangedIds.length} feasibility shift</dd></div>
                  <div><dt>Selected work</dt><dd>{impact.activeTasks.addedIds.length} add · {impact.activeTasks.removedIds.length} remove</dd></div>
                  <div><dt>Critical path</dt><dd>{impact.criticalPath.beforeHours ?? "—"} → {impact.criticalPath.afterHours ?? "—"}h{impact.criticalPath.hoursDelta === null ? "" : ` · ${impact.criticalPath.hoursDelta >= 0 ? "+" : ""}${impact.criticalPath.hoursDelta}h`}</dd></div>
                </dl>
                <p className="project-revision__route"><span>Before</span><b>{impact.selectedRoute.before ? displayId(impact.selectedRoute.before) : "No selected route"}</b><span>After</span><b>{impact.selectedRoute.after ? displayId(impact.selectedRoute.after) : "No selected route"}</b></p>
                {(impact.criticalPath.addedTaskIds.length > 0 || impact.criticalPath.removedTaskIds.length > 0) && <p>{impact.criticalPath.addedTaskIds.length} tasks enter and {impact.criticalPath.removedTaskIds.length} leave the declared critical path.</p>}
                {impact.selectedRouteMeasures.length > 0 && <details><summary>Selected-route measure changes</summary><ul>{impact.selectedRouteMeasures.map((measure) => <li key={measure.measure}><b>{displayId(measure.measure)}</b>: {measure.before} → {measure.after} ({measure.delta >= 0 ? "+" : ""}{measure.delta})</li>)}</ul></details>}
                {impact.warnings.length > 0 && <ul className="project-revision__warnings">{impact.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
              </article>
            ))}
          </div>
          <footer><p>The currently displayed analysis remains accepted until you choose the exact candidate.</p><div><button className="button button--primary" onClick={() => void acceptRevision()} disabled={Boolean(busy)}>{busy === "analyze" ? "Replacing analysis…" : "Accept exact revision and analyze"}</button><button className="text-button" onClick={() => { setRevisionPreview(undefined); setRevisionCandidate(undefined); }} disabled={Boolean(busy)}>Keep editing</button></div></footer>
        </section>
      )}

      {artifactPreview && (
        <section className="artifact-proposal" aria-labelledby="artifact-proposal-title">
          <header>
            <div><p className="eyebrow">Artifact proposal · {artifactPreview.proposalHash.slice(0, 12)}</p><h2 id="artifact-proposal-title">Review extracted work before authoring</h2><p>{artifactPreview.fileName} produced {artifactPreview.taskCandidates.length} bounded candidate{artifactPreview.taskCandidates.length === 1 ? "" : "s"} from {artifactPreview.lineCount} lines. Nothing has changed in the case or project draft.</p></div>
            <span className="state-pill">{selectedArtifactTasks.length} selected</span>
          </header>
          <dl className="artifact-proposal__summary">
            <div><dt>Outcome clues</dt><dd>{artifactPreview.outcomeCandidates.length}</dd></div>
            <div><dt>Success clues</dt><dd>{artifactPreview.successCriterionCandidates.length}</dd></div>
            <div><dt>Context clues</dt><dd>{artifactPreview.contextCandidates.length}</dd></div>
            <div><dt>Ignored prose lines</dt><dd>{artifactPreview.ignoredLineCount}</dd></div>
          </dl>
          <div className="artifact-proposal__actions">
            <button className="text-button" onClick={() => setArtifactSelections(Object.fromEntries(artifactPreview.taskCandidates.map((candidate) => [candidate.candidateId, true])))}>Select all</button>
            <button className="text-button" onClick={() => setArtifactSelections({})}>Clear all</button>
          </div>
          <ol className="artifact-candidates">
            {displayedArtifactTasks.map((candidate) => <li key={candidate.candidateId}>
              <label>
                <input type="checkbox" checked={Boolean(artifactSelections[candidate.candidateId])} onChange={(event) => setArtifactSelections({ ...artifactSelections, [candidate.candidateId]: event.target.checked })} />
                <span><b>{candidate.label}</b><small>{candidate.workstream} · line {candidate.sourceLine} · {candidate.completionState}{candidate.gateHints.length ? ` · possible ${candidate.gateHints.join("/")} gate` : ""}</small></span>
              </label>
              <code>{candidate.sourceExcerpt}</code>
            </li>)}
          </ol>
          {artifactPreview.taskCandidates.length > 50 && <button className="button button--quiet" onClick={() => setShowAllArtifactTasks((value) => !value)}>{showAllArtifactTasks ? "Show first 50" : `Show all ${artifactPreview.taskCandidates.length}`}</button>}
          {artifactPreview.warnings.length > 0 && <ul className="artifact-proposal__warnings">{artifactPreview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          <div className="artifact-proposal__commit"><p>Sending candidates fills labels, sections, owners, and provisional hours only. You must still confirm atomicity, deliverables, completion evidence, dependencies, gates, estimates, alternatives, and every decision input.</p><button className="button button--primary" disabled={!selectedArtifactTasks.length} onClick={sendArtifactTasksToAuthor}>Send {selectedArtifactTasks.length} selected task{selectedArtifactTasks.length === 1 ? "" : "s"} to structured author</button></div>
        </section>
      )}

      {!result && (
        <section className="project-lab__empty" aria-live="polite">
          <b>NO ROUTE ATLAS YET</b>
          <span>Load or import a corpus, then run exhaustive or explicitly bounded candidate analysis.</span>
        </section>
      )}

      {result && (
        <section className="project-results" aria-labelledby="project-results-title">
          <header className="project-results__header">
            <div>
              <p className="eyebrow">Analysis receipt · {result.requestHash.slice(0, 12)}</p>
              <h2 id="project-results-title">{result.summary.completed + (result.summary.searched ?? 0)}/{result.summary.projects} projects produced route results</h2>
              <p>{result.semantics}</p>
            </div>
            <button className="button button--quiet" onClick={exportAnalysis}>Export analysis JSON</button>
          </header>
          <dl className="project-results__metrics">
            <div><dt>Atomic tasks</dt><dd>{result.summary.declaredAtomicTasks}</dd></div>
            <div><dt>Declared route space</dt><dd>{result.summary.routeCombinations}</dd></div>
            <div><dt>Evaluated routes</dt><dd>{result.summary.evaluatedRoutes ?? result.summary.routeCombinations}</dd></div>
            <div><dt>Feasible evaluated</dt><dd>{result.summary.feasibleRoutes}</dd></div>
            <div><dt>Bounded / exhausted</dt><dd>{result.summary.searched ?? 0} / {result.summary.budgetExhausted}</dd></div>
          </dl>

          <div className="project-atlas">
            <aside className="project-atlas__index" aria-label="Analyzed projects">
              <label htmlFor="project-filter">Filter projects</label>
              <input id="project-filter" type="search" value={query} onChange={(event) => filterProjects(event.target.value)} placeholder="Title or goal ID…" />
              <div className="project-atlas__list">
                {visibleProjects.map((project) => (
                  <button
                    key={project.projectId}
                    aria-current={selected?.projectId === project.projectId ? "true" : undefined}
                    onClick={() => void selectProject(project.projectId)}
                  >
                    <span>{String((result?.projects.indexOf(project) ?? 0) + 1).padStart(2, "0")}</span>
                    <strong>{project.title}</strong>
                    <small>{project.declaredAtomicTaskCount} leaves · {project.feasibleRouteCount}/{project.routeSearch?.evaluatedRouteCount ?? project.routeCombinationCount} evaluated</small>
                  </button>
                ))}
              </div>
            </aside>

            {selected && (
              <article className="project-atlas__sheet">
                <header>
                  <div>
                    <span className={`project-status project-status--${selected.status}`}>{displayId(selected.status)}</span>
                    <h2>{selected.title}</h2>
                    {selectedInput && <p>{selectedInput.outcome}</p>}
                  </div>
                  <dl>
                    <div><dt>Depth</dt><dd>{selected.hierarchyDepth}</dd></div>
                    <div><dt>Tasks</dt><dd>{selected.declaredTaskCount}</dd></div>
                    <div><dt>Routes</dt><dd>{selected.routeCombinationCount}</dd></div>
                    {selected.lifeGoalProfile && <div><dt>Horizon</dt><dd>{selected.lifeGoalProfile.horizonYears}y</dd></div>}
                  </dl>
                </header>

                {selected.status === "searched" && selected.routeSearch && <aside className="project-search-warning" role="note"><b>Bounded candidate search, not a global recommendation</b><p>{selected.routeSearch.evaluatedRouteCount} of {selected.routeCombinationCount} routes were evaluated with a deterministic beam{selected.routeSearch.beamWidth ? ` of ${selected.routeSearch.beamWidth}` : ""}. The leading candidate and every sensitivity result apply only to that evaluated set. Narrow the choices or run an exhaustive budget before case approval.</p></aside>}
                {selected.status === "completed" && selected.routeSearch?.strategy === "constraint_pruned" && <aside className="project-search-proof" role="note"><b>Global result with safe constraint pruning</b><p>All {selected.routeCombinationCount} routes are certified: {selected.routeSearch.evaluatedRouteCount} complete routes were evaluated and {selected.routeSearch.prunedRouteCount ?? 0} were proven hard-infeasible after {selected.routeSearch.expandedPartialCount ?? 0} partial assignments. Pruned branches cannot change the selected feasible route; their individual near-feasible detail is intentionally absent.</p>{selected.routeSearch.pruneReasons?.[0] && <small>Largest prune · {selected.routeSearch.pruneReasons[0].routeCount} routes · {selected.routeSearch.pruneReasons[0].reason}</small>}</aside>}
                {selected.status === "budget_exhausted" && selected.routeSearch?.strategy === "constraint_pruned" && <aside className="project-search-warning" role="alert"><b>Constraint search stopped without a recommendation</b><p>{selected.routeSearch.evaluatedRouteCount} complete and {selected.routeSearch.prunedRouteCount ?? 0} safely rejected routes were certified before the {selected.routeSearch.limitReason === "partial_node_budget" ? "partial-node" : "route-evaluation"} budget ended. Increase that budget or reduce the decision tree; evaluated routes are diagnostic and cannot be approved.</p></aside>}

                {selected.selectedRoute ? (
                  <>
                    <section className="selected-route" aria-labelledby="selected-route-title">
                      <div>
                        <p className="eyebrow">{selected.status === "searched" ? "Leading evaluated candidate" : "Recommended declared route"}</p>
                        <h3 id="selected-route-title">{displayId(selected.selectedRoute.routeId)}</h3>
                      </div>
                      <dl>
                        <div><dt>Critical path</dt><dd>{selected.selectedRoute.criticalPathHours}h</dd></div>
                        <div><dt>Active task pass</dt><dd>{selected.selectedRoute.totalTaskHours}h</dd></div>
                        {selected.selectedRoute.lifecycleTaskHours !== undefined && <div><dt>Lifecycle work</dt><dd>{selected.selectedRoute.lifecycleTaskHours}h</dd></div>}
                        {selected.selectedRoute.peakAnnualRecurringHours !== undefined && <div><dt>Peak annual load</dt><dd>{selected.selectedRoute.peakAnnualRecurringHours}h</dd></div>}
                        <div><dt>Total route cost</dt><dd>{money(selected.selectedRoute.totalCost)}</dd></div>
                        {selected.selectedRoute.executionSchedule && <div><dt>Schedule</dt><dd>{selected.selectedRoute.executionSchedule.status}</dd></div>}
                        <div><dt>Route risk</dt><dd>{selected.selectedRoute.routeRisk}/100</dd></div>
                        <div><dt>Evidence</dt><dd>{selected.selectedRoute.evidenceStrength}/100</dd></div>
                        <div><dt>Max regret</dt><dd>{selected.selectedRoute.maximumRegret}</dd></div>
                      </dl>
                    </section>

                    {selected.sensitivity && (
                      <section className="project-sensitivity" aria-labelledby="project-sensitivity-title">
                        <header>
                          <div><p className="eyebrow">One-way sensitivity</p><h3 id="project-sensitivity-title">What would change the route?</h3></div>
                          <strong>{displayId(selected.sensitivity.recommendationStatus)}</strong>
                        </header>
                        <div className="project-sensitivity__summary">
                          <div><span>Decision margin</span><b>{selected.sensitivity.runnerUp ? `${selected.sensitivity.runnerUp.margin} vs ${displayId(selected.sensitivity.runnerUp.routeId)}` : "Only feasible route"}</b></div>
                          <div><span>Pareto routes</span><b>{selected.sensitivity.paretoRouteIds.length}</b></div>
                          <div><span>Routes dominated by selection</span><b>{selected.sensitivity.selectedDominatesRouteIds.length}</b></div>
                        </div>
                        <div className="project-sensitivity__detail">
                          <article>
                            <h4>Closest preference reversals</h4>
                            {selected.sensitivity.preferenceReversals.length ? <ol>{selected.sensitivity.preferenceReversals.slice(0, 5).map((reversal) => (
                              <li key={`${reversal.kind}:${reversal.inputId}:${reversal.alternateRouteId}`}><b>{displayId(reversal.inputId)}</b><span>{reversal.direction} from {reversal.currentValue} to {reversal.tieValue} → {displayId(reversal.alternateRouteId)}</span></li>
                            ))}</ol> : <p>No exact one-weight reversal is published for this decision rule.</p>}
                          </article>
                          <article>
                            <h4>Hard-cap margins</h4>
                            {selected.sensitivity.hardConstraintMargins.length ? <ul>{selected.sensitivity.hardConstraintMargins.map((margin) => (
                              <li key={margin.constraint}><b>{displayId(margin.constraint)}</b><span>{margin.slack} remaining · cap {margin.cap}</span></li>
                            ))}</ul> : <p>No optional hard cap was declared.</p>}
                            {selected.sensitivity.nearFeasibleAlternatives.slice(0, 3).map((alternate) => <p key={`${alternate.routeId}:${alternate.constraint}`}>Relax {displayId(alternate.constraint)} by {alternate.relaxationRequired} to admit {displayId(alternate.routeId)}.</p>)}
                          </article>
                        </div>
                        {selected.sensitivity.omittedDetail && (selected.sensitivity.omittedDetail.preferenceReversals > 0 || selected.sensitivity.omittedDetail.nearFeasibleAlternatives > 0 || selected.sensitivity.omittedDetail.paretoRouteIds > 0) && <p className="project-sensitivity__omitted">{selected.sensitivity.omittedDetail.hint} · {selected.sensitivity.omittedDetail.preferenceReversals} reversals, {selected.sensitivity.omittedDetail.nearFeasibleAlternatives} near misses, and {selected.sensitivity.omittedDetail.paretoRouteIds} Pareto routes omitted here.</p>}
                        <small>{selected.sensitivity.semantics}</small>
                      </section>
                    )}

                    {world && selected.status === "completed" && (
                      <section className="project-case-approval" aria-labelledby="project-case-approval-title">
                        <div>
                          <p className="eyebrow">Active case integration</p>
                          <h3 id="project-case-approval-title">Compile this route into “{world.case.userGoal}”</h3>
                          <p>Preview the exact case effects first. Approval writes executable tasks, dependency edges, route decisions, the complete source model, and a versioned computation receipt.</p>
                        </div>
                        {!integrationPreview ? (
                          <button className="button button--quiet" onClick={() => void previewForCase()} disabled={Boolean(integrationBusy)}>
                            {integrationBusy === "preview" ? "Checking case effects…" : integrationMessage ? "Preview an updated integration" : "Review case changes"}
                          </button>
                        ) : (
                          <div className="project-case-approval__preview">
                            <dl>
                              <div><dt>Executable tasks</dt><dd>{integrationPreview.effects.executableTasks}</dd></div>
                              <div><dt>Initially blocked</dt><dd>{integrationPreview.effects.blockedTasks}</dd></div>
                              <div><dt>Approved choices</dt><dd>{integrationPreview.effects.decisionRecords}</dd></div>
                              <div><dt>Dependency edges</dt><dd>{integrationPreview.effects.dependencyEdges}</dd></div>
                              <div><dt>Monitoring checks</dt><dd>{integrationPreview.effects.monitoringChecks ?? 0}</dd></div>
                              <div><dt>Execution revalidation</dt><dd>{integrationPreview.effects.revalidationTaskIds?.length ?? 0}</dd></div>
                            </dl>
                            <p>{integrationPreview.effects.replacesPriorProjectLayer ? "This replaces the prior generated layer for this project; unchanged task sources retain their execution state." : "This adds a new generated project layer without changing unrelated case work."}</p>
                            <div className="project-case-approval__changes">
                              <h4>Exact change set</h4>
                              <ul>
                                {integrationPreview.effects.changes.map((change) => (
                                  <li key={change.entityType}>
                                    <b>{change.entityType}</b>
                                    <span>{change.addedIds.length} add · {change.updatedIds.length} update · {change.removedIds.length} remove · {change.unchangedIds.length} unchanged</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                            {integrationPreview.effects.policyContextChanged && (
                              <p className="project-case-approval__forecast-warning" role="note">
                                Approval changes the execution policy, so {integrationPreview.effects.invalidatedRouteAssessmentIds.length} existing route forecast{integrationPreview.effects.invalidatedRouteAssessmentIds.length === 1 ? "" : "s"} will become unquantified until rerun.
                              </p>
                            )}
                            {(integrationPreview.effects.revalidationTaskIds?.length ?? 0) > 0 && <p className="project-case-approval__forecast-warning" role="note">{integrationPreview.effects.revalidationTaskIds.length} in-progress or completed downstream task{integrationPreview.effects.revalidationTaskIds.length === 1 ? "" : "s"} will return to the queue because upstream source work changed. Prior versions and evidence remain in history.</p>}
                            <small>Exact preview · {integrationPreview.previewHash.slice(0, 16)} · base version {integrationPreview.baseVersionId.slice(0, 12)}</small>
                            <div>
                              <button className="button button--primary" onClick={() => void approveForCase()} disabled={Boolean(integrationBusy)}>
                                {integrationBusy === "approve" ? "Committing approved route…" : "Approve and add to case"}
                              </button>
                              <button className="text-button" onClick={() => setIntegrationPreview(undefined)} disabled={Boolean(integrationBusy)}>Keep editing</button>
                            </div>
                          </div>
                        )}
                        {integrationMessage && <p className="project-case-approval__success" role="status">{integrationMessage}</p>}
                      </section>
                    )}

                    {selected.lifeGoalProfile && <LifeArchitecture profile={selected.lifeGoalProfile} route={selected.selectedRoute} />}
                    {selected.selectedRoute.occurrenceSchedule && <RecurringProgram route={selected.selectedRoute} tasks={tasks} />}

                    <section className="project-section">
                      <div className="project-section__heading"><span>01</span><div><h3>Decision selections</h3><p>Each option activates its own work and participates in every complete route combination.</p></div></div>
                      <div className="selection-ledger">
                        {Object.entries(selected.selectedRoute.selections).map(([decision, option]) => {
                          const definition = selectedInput?.decisions.find((item) => item.id === decision);
                          const selectedOption = definition?.options.find((item) => item.id === option);
                          return <div key={decision}><span>{definition?.question ?? displayId(decision)}</span><strong>{selectedOption?.label ?? displayId(option)}</strong></div>;
                        })}
                      </div>
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>02</span><div><h3>Critical path</h3><p>The longest declared dependency chain, using active alternative prerequisites for this route.</p></div></div>
                      <ol className="critical-chain">
                        {selected.selectedRoute.criticalPathTaskIds.map((taskId, index) => (
                          <li key={taskId}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{tasks.get(taskId)?.label ?? displayId(taskId)}</strong><small>{tasks.get(taskId)?.estimatedHours ?? 0}h · {tasks.get(taskId)?.owner ?? "unassigned"}</small></div></li>
                        ))}
                      </ol>
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>03</span><div><h3>Hard resource schedule</h3><p>Declared dependencies, lead times, deadlines, unavailable periods, and shared capacity must all fit before a route is feasible.</p></div></div>
                      {selected.selectedRoute.executionSchedule ? <div className="project-schedule">
                        <dl>
                          <div><dt>Direction</dt><dd>{selected.selectedRoute.executionSchedule.schedulingDirection}</dd></div>
                          <div><dt>Finish</dt><dd>Period {Math.max(...selected.selectedRoute.executionSchedule.scheduledTasks.map((task) => task.endPeriod))}</dd></div>
                          <div><dt>Option fixed cost</dt><dd>{money(selected.selectedRoute.optionFixedCost ?? 0)}</dd></div>
                          <div><dt>Task expenses</dt><dd>{money(selected.selectedRoute.taskExpense ?? 0)}</dd></div>
                        </dl>
                        <div className="project-schedule__timeline"><ol>{[...selected.selectedRoute.executionSchedule.scheduledTasks].sort((left, right) => left.startPeriod - right.startPeriod || left.taskId.localeCompare(right.taskId)).slice(0, 120).map((scheduled) => <li key={scheduled.taskId}>
                          <span>{scheduled.startPeriod === scheduled.endPeriod ? `P${scheduled.startPeriod}` : `P${scheduled.startPeriod}–${scheduled.endPeriod}`}</span>
                          <div><strong>{tasks.get(scheduled.taskId)?.label ?? displayId(scheduled.taskId)}</strong><small>{Object.entries(scheduled.resourceRequirements).map(([id, amount]) => `${id} ${amount}`).join(" · ")}</small></div>
                        </li>)}</ol>
                        {selected.selectedRoute.executionSchedule.scheduledTasks.length > 120 && <p className="field-hint">Showing the first 120 of {selected.selectedRoute.executionSchedule.scheduledTasks.length} scheduled demands; export the analysis for the complete schedule.</p>}
                        </div>
                        <div className="project-schedule__resources">{selectedInput?.executionModel?.resources.map((resource) => {
                          const utilization = selected.selectedRoute!.executionSchedule!.resourceUtilization.filter((item) => item.resourceId === resource.id);
                          const peak = Math.max(0, ...utilization.map((item) => item.utilization));
                          const usedPeriods = utilization.filter((item) => item.used > 0).length;
                          return <article key={resource.id}><span>{resource.label}</span><strong>{Math.round(peak * 100)}% peak</strong><small>{usedPeriods} used {selectedInput.executionModel?.periodLabel ?? "period"}{usedPeriods === 1 ? "" : "s"}</small></article>;
                        })}</div>
                      </div> : <p className="empty-state">No shared resource calendar was declared. Critical-path hours alone do not prove that owners, equipment, money, or deadlines can coexist.</p>}
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>04</span><div><h3>Access and approval gates</h3><p>Open authority and access obligations stay visible instead of masquerading as ordinary execution work.</p></div></div>
                      {selected.selectedRoute.gates.length ? (
                        <div className="gate-ledger">
                          {selected.selectedRoute.gates.map((gate, index) => (
                            <article key={`${gate.taskId}-${gate.kind}-${index}`}>
                              <span>{gate.kind} · {displayId(gate.status)}</span>
                              <strong>{gate.criterion}</strong>
                              <small>{gate.owner} · {tasks.get(gate.taskId)?.label ?? gate.taskId}</small>
                            </article>
                          ))}
                        </div>
                      ) : <p className="empty-state">No open gates were declared for this route.</p>}
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>05</span><div><h3>All route candidates</h3><p>Infeasible alternatives remain in the record with exact failure reasons.</p></div></div>
                      {selected.routes ? <>
                        <div className="route-controls">
                          <label htmlFor="route-filter">Filter routes<input id="route-filter" type="search" value={routeQuery} onChange={(event) => setRouteQuery(event.target.value)} placeholder="Option or failure reason…" /></label>
                          <label htmlFor="route-state">Route state<select id="route-state" value={routeState} onChange={(event) => { setRouteState(event.target.value as typeof routeState); setShowAllRoutes(false); }}><option value="all">All states</option><option value="feasible">Feasible only</option><option value="blocked">Blocked only</option></select></label>
                          <div><span>{displayedRoutes.length} of {filteredRoutes.length} matching routes</span>{filteredRoutes.length > 15 && <button className="text-button" onClick={() => setShowAllRoutes((value) => !value)}>{showAllRoutes ? "Show first 15" : `Show all ${filteredRoutes.length}`}</button>}</div>
                        </div>
                        <div className="route-table-wrap">
                        <table className="route-table">
                          <thead><tr><th>Route</th><th>State</th><th>Hours</th>{selected.lifeGoalProfile && <th>Annual load</th>}<th>Cost</th><th>Risk</th><th>Worst state</th><th>Max regret</th></tr></thead>
                          <tbody>{displayedRoutes.map((route) => (
                            <tr key={route.routeId} className={route.routeId === selected.selectedRouteId ? "route-table__selected" : ""}>
                              <td>{displayId(route.routeId)}</td>
                              <td>{route.feasible ? "Feasible" : <><abbr title={route.infeasibilityReasons.join(" ")}>Blocked</abbr><span className="sr-only">: {route.infeasibilityReasons.join(" ")}</span></>}</td>
                              <td>{route.criticalPathHours}h</td>
                              {selected.lifeGoalProfile && <td>{route.peakAnnualRecurringHours ?? 0}h</td>}
                              <td>{money(route.totalCost)}</td>
                              <td>{route.routeRisk}</td>
                              <td>{route.worstStateUtility}</td>
                              <td>{route.maximumRegret}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                        </div>
                        {!displayedRoutes.length && <p className="project-detail-loading">No route matches this filter.</p>}
                      </> : <p className="project-detail-loading">{detailBusy ? "Loading all route candidates for this project…" : selected.omittedDetail?.hint}</p>}
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>06</span><div><h3>Complete work breakdown</h3><p>Inactive route branches stay visible but recede; selected-route leaves remain fully inspectable.</p></div></div>
                      {selected.workBreakdown
                        ? <TaskTree items={selected.workBreakdown} activeIds={new Set(selected.selectedRoute.activeAtomicTaskIds)} />
                        : <p className="project-detail-loading">{detailBusy ? "Loading the selected project's complete route and work detail…" : "Select this project again to load complete detail."}</p>}
                    </section>
                  </>
                ) : (
                  <section className="project-lab__empty">
                    <b>No feasible route selected.</b>
                    <span>{selected.diagnostics.join(" ")}</span>
                  </section>
                )}
              </article>
            )}
          </div>
        </section>
      )}
    </Root>
  );
}
