import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, post, remove } from "./api";
import type { PlanningWorld, RecentCase } from "./types";

type PortfolioSummary = {
  id: string;
  name: string;
  outcome: string;
  status: "draft" | "approved" | "stale" | "invalid";
  memberCount: number;
  currentVersionId: string | null;
  updatedAt: string;
  changedCaseCount: number;
};

type RouteReference = { caseId: string; routeId: string };
type PortfolioRoute = {
  id: string;
  label: string;
  scenarioUtility: Record<string, number>;
  resourceDemand: Record<string, number>;
  resourceDemandByPeriod: Record<string, Record<string, number>>;
  dependencies: RouteReference[];
  exclusions: RouteReference[];
  schedule?: { startPeriod: number; endPeriod: number; deadlinePeriod?: number; startsAfter: RouteReference[] };
  reversibility: number;
};
type PortfolioCase = {
  caseId: string;
  label: string;
  category: string;
  required: boolean;
  priorityWeight: number;
  priorityTier: number;
  routes: PortfolioRoute[];
};
type SupportingCondition = {
  id: string;
  label: string;
  owner: string;
  status: "secured" | "at_risk" | "missing" | "unknown" | "not_applicable";
  requiredForApproval: boolean;
  duePeriod?: number;
  caseIds: string[];
  rationale: string;
};
type PortfolioProgram = {
  accountableOwner: string;
  decisionOwners: string[];
  strategicPriorities: string[];
  reviewCadencePeriods: number;
  nextReviewPeriod: number;
  targetPeriod: number;
  supportingConditions: SupportingCondition[];
};
type PortfolioGoal = {
  id: string;
  label: string;
  kind: "outcome" | "milestone" | "capability" | "condition";
  parentId?: string;
  caseIds: string[];
  supportingConditionIds: string[];
};

type PortfolioRequest = {
  contractVersion: "1.0";
  portfolioId: string;
  name: string;
  outcome: string;
  periods: number;
  periodLabel: string;
  resources: Array<{ id: string; label: string; unit: string; kind: "renewable" | "consumable"; capacity: number; protectedReserve: number; capacityByPeriod: Record<string, number> }>;
  scenarios: Array<{ id: string; label: string; weight: number }>;
  cases: PortfolioCase[];
  program?: PortfolioProgram;
  goals: PortfolioGoal[];
  reinforcements: Array<{ left: RouteReference; right: RouteReference; utilityBonus: number; rationale: string }>;
  diversityFloors: Record<string, number>;
  decisionRule: { mode: string; minimumSelectedCases: number; maximumSelectedCases?: number };
  maxCombinations: number;
  maxAnalysisCells: number;
};

type Selection = {
  selectionId: string;
  selections: Record<string, string | null>;
  feasible: boolean;
  infeasibilityReasons: string[];
  expectedUtility: number;
  worstStateUtility: number;
  maximumRegret: number;
  peakResourceUtilization: number;
  reinforcementUtility: number;
};

type PortfolioAnalysis = {
  status: "completed" | "infeasible" | "budget_exhausted";
  semantics: string;
  diagnostics: string[];
  combinationCountExact: string;
  feasibleCount: number;
  selected: Selection | null;
  selections: Selection[];
  paretoSelectionIds: string[];
  reversalConditions: string[];
  opportunityCosts: Array<{ caseId: string; selectedRouteId: string | null; bestAlternativeRouteId: string | null; expectedUtilityDelta: number; feasibilityNote: string }>;
};

type PortfolioPreview = {
  portfolioId: string;
  committed: false;
  request: PortfolioRequest;
  analysis: PortfolioAnalysis;
  previewHash: string;
  approvalBoundary: string;
};

type PortfolioVersion = {
  id: string;
  createdAt: string;
  changeSummary: string;
  request: PortfolioRequest;
  analysis: PortfolioAnalysis;
};

type PortfolioInspection = {
  status: "draft" | "approved" | "stale";
  stored: { id: string; request: PortfolioRequest; currentVersionId: string | null; updatedAt: string };
  approvedVersion: PortfolioVersion | null;
  changedCases: Array<{ caseId: string; approvedVersionId: string | null; currentVersionId: string | null }>;
  focusSet: Record<string, string | null>;
  governance?: PortfolioProgram | null;
  goals?: PortfolioGoal[];
  calendar: Array<{ caseId: string; caseLabel: string; routeId: string; routeLabel: string; resourceId: string; period: number; demand: number }>;
  timeline?: Array<{ caseId: string; caseLabel: string; routeId: string; routeLabel: string; startPeriod: number; endPeriod: number; deadlinePeriod: number | null; startsAfter: RouteReference[] }>;
  nextActions: Array<{ caseId: string; caseLabel: string; taskId: string; title: string; executionStatus: string; rationale?: string }>;
  versionHistory?: Array<{ id: string; parentVersionId: string | null; createdAt: string; changeSummary: string; requestHash: string; analysisHash: string; selections: Record<string, string | null> }>;
};

type RouteDraft = { baseUtility: number; stressUtility: number; hours: number; cash: number; activePeriods: string; dependencies: string; exclusions: string; startPeriod: number; endPeriod: number; deadlinePeriod: number; startsAfter: string };
type CaseDraft = { selected: boolean; required: boolean; category: string; priorityWeight: number; priorityTier: number; routes: Record<string, RouteDraft> };
type SupportingConditionDraft = Omit<SupportingCondition, "duePeriod" | "caseIds"> & { duePeriod: number; caseIds: string };
type GoalDraft = Omit<PortfolioGoal, "parentId" | "caseIds" | "supportingConditionIds"> & { parentId: string; caseIds: string; supportingConditionIds: string };

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Portfolio operation failed.";
}

function parseReferences(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean).map((item) => {
    const separator = item.lastIndexOf(":");
    if (separator < 1 || separator === item.length - 1) throw new Error(`Route reference “${item}” must use caseId:routeId.`);
    return { caseId: item.slice(0, separator), routeId: item.slice(separator + 1) };
  });
}

function parseLines(value: string): string[] {
  return value.split("\n").map((item) => item.trim()).filter(Boolean);
}

function routeDefaults(route: PlanningWorld["routes"][number], periods: number): RouteDraft {
  return {
    baseUtility: route.utility.expectedUtility,
    stressUtility: Math.max(0, route.utility.expectedUtility - 15),
    hours: 2,
    cash: 0,
    activePeriods: Array.from({ length: periods }, (_, index) => index + 1).join(","),
    dependencies: "",
    exclusions: "",
    startPeriod: 1,
    endPeriod: periods,
    deadlinePeriod: periods,
    startsAfter: ""
  };
}

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

function selectionLabels(request: PortfolioRequest, caseId: string, routeId: string | null) {
  const member = (Array.isArray(request?.cases) ? request.cases : []).find((item) => item.caseId === caseId);
  return {
    caseLabel: member?.label ?? caseId,
    routeLabel: routeId ? member?.routes.find((route) => route.id === routeId)?.label ?? routeId : "Defer this case"
  };
}

function referenceLabel(request: PortfolioRequest, reference: RouteReference): string {
  const labels = selectionLabels(request, reference.caseId, reference.routeId);
  return `${labels.caseLabel} / ${labels.routeLabel}`;
}

/** Provides a complete local workflow for authoring, approving, and operating cross-case portfolios. */
export function PortfolioWorkspace() {
  const [cases, setCases] = useState<RecentCase[]>([]);
  const [worlds, setWorlds] = useState<Record<string, PlanningWorld>>({});
  const [caseDrafts, setCaseDrafts] = useState<Record<string, CaseDraft>>({});
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([]);
  const [inspection, setInspection] = useState<PortfolioInspection>();
  const [preview, setPreview] = useState<PortfolioPreview>();
  const [portfolioId, setPortfolioId] = useState(`portfolio-${new Date().toISOString().slice(0, 10)}`);
  const [name, setName] = useState("My active focus portfolio");
  const [outcome, setOutcome] = useState("Advance the most valuable compatible goals while protecting non-negotiable capacity.");
  const [periods, setPeriods] = useState(8);
  const [timeCapacity, setTimeCapacity] = useState(12);
  const [timeReserve, setTimeReserve] = useState(2);
  const [cashCapacity, setCashCapacity] = useState(0);
  const [cashReserve, setCashReserve] = useState(0);
  const [baseWeight, setBaseWeight] = useState(2);
  const [stressWeight, setStressWeight] = useState(1);
  const [decisionRule, setDecisionRule] = useState("max_weighted_utility");
  const [minimumSelected, setMinimumSelected] = useState(1);
  const [maximumSelected, setMaximumSelected] = useState(2);
  const [accountableOwner, setAccountableOwner] = useState("Me");
  const [decisionOwnersText, setDecisionOwnersText] = useState("Me");
  const [strategicPrioritiesText, setStrategicPrioritiesText] = useState("Protect non-negotiable foundations\nAdvance one compounding capability");
  const [reviewCadencePeriods, setReviewCadencePeriods] = useState(1);
  const [nextReviewPeriod, setNextReviewPeriod] = useState(1);
  const [targetPeriod, setTargetPeriod] = useState(8);
  const [supportingConditions, setSupportingConditions] = useState<SupportingConditionDraft[]>([]);
  const [goals, setGoals] = useState<GoalDraft[]>([]);
  const [diversityText, setDiversityText] = useState("");
  const [reinforcementText, setReinforcementText] = useState("");
  const [assumptionsReviewed, setAssumptionsReviewed] = useState(false);
  const [changeSummary, setChangeSummary] = useState("Approve this portfolio focus set and its protected resource floors.");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function reloadPortfolios() {
    const result = await api<{ portfolios: PortfolioSummary[] }>("/api/portfolios");
    setPortfolios(result.portfolios);
  }

  useEffect(() => {
    void Promise.all([api<{ cases: RecentCase[] }>("/api/cases"), api<{ portfolios: PortfolioSummary[] }>("/api/portfolios")])
      .then(async ([caseResult, portfolioResult]) => {
        setCases(caseResult.cases);
        setPortfolios(portfolioResult.portfolios);
        const loaded = await Promise.all(caseResult.cases.map((record) => api<{ world: PlanningWorld }>(`/api/cases/${record.id}`)));
        const worldMap = Object.fromEntries(loaded.map(({ world }) => [world.case.id, world]));
        setWorlds(worldMap);
        setCaseDrafts(Object.fromEntries(caseResult.cases.map((record) => [record.id, {
          selected: false,
          required: false,
          category: record.horizon.label.includes("year") ? "long-horizon" : "active",
          priorityWeight: 1,
          priorityTier: 1,
          routes: Object.fromEntries((worldMap[record.id]?.routes ?? []).map((route) => [route.id, routeDefaults(route, 8)]))
        }])));
      })
      .catch((caught) => setError(message(caught)));
  }, []);

  const selectedCaseCount = useMemo(() => Object.values(caseDrafts).filter((draft) => draft.selected).length, [caseDrafts]);

  function updateCase(caseId: string, patch: Partial<CaseDraft>) {
    setCaseDrafts((current) => ({ ...current, [caseId]: { ...current[caseId], ...patch } }));
  }

  function updateRoute(caseId: string, routeId: string, patch: Partial<RouteDraft>) {
    setCaseDrafts((current) => ({
      ...current,
      [caseId]: { ...current[caseId], routes: { ...current[caseId].routes, [routeId]: { ...current[caseId].routes[routeId], ...patch } } }
    }));
  }

  function updateSupportingCondition(index: number, patch: Partial<SupportingConditionDraft>) {
    setSupportingConditions((current) => current.map((condition, candidate) => candidate === index ? { ...condition, ...patch } : condition));
  }

  function updateGoal(index: number, patch: Partial<GoalDraft>) {
    setGoals((current) => current.map((goal, candidate) => candidate === index ? { ...goal, ...patch } : goal));
  }

  function addSupportingCondition() {
    setSupportingConditions((current) => {
      let suffix = current.length + 1;
      while (current.some((item) => item.id === `condition-${suffix}`)) suffix += 1;
      return [...current, { id: `condition-${suffix}`, label: "", owner: accountableOwner, status: "unknown", requiredForApproval: true, duePeriod: 1, caseIds: "", rationale: "" }];
    });
  }

  function addGoal() {
    setGoals((current) => {
      let suffix = current.length + 1;
      while (current.some((item) => item.id === `goal-${suffix}`)) suffix += 1;
      return [...current, { id: `goal-${suffix}`, label: "", kind: "milestone", parentId: "", caseIds: "", supportingConditionIds: "" }];
    });
  }

  function buildRequest(): PortfolioRequest {
    const selected = cases.filter((record) => caseDrafts[record.id]?.selected);
    if (selected.length < 2) throw new Error("Select at least two cases to coordinate.");
    if (maximumSelected < minimumSelected) throw new Error("Maximum selected cases must be at least the minimum.");
    if (!assumptionsReviewed) throw new Error("Review and confirm the declared utilities, demands, timing, ownership, and supporting conditions before previewing.");
    const decisionOwners = parseLines(decisionOwnersText);
    const strategicPriorities = parseLines(strategicPrioritiesText);
    if (!decisionOwners.length || !strategicPriorities.length) throw new Error("Declare at least one decision owner and one strategic priority.");
    const resources: PortfolioRequest["resources"] = [{ id: "focus-time", label: "Protected focus time", unit: "hours", kind: "renewable", capacity: timeCapacity, protectedReserve: timeReserve, capacityByPeriod: {} }];
    if (cashCapacity > 0) resources.push({ id: "cash", label: "Deployable cash", unit: "currency units", kind: "consumable", capacity: cashCapacity, protectedReserve: cashReserve, capacityByPeriod: {} });
    const diversityFloors = Object.fromEntries(parseLines(diversityText).map((line) => {
      const [category, count] = line.split("|").map((part) => part.trim());
      if (!category || !Number.isInteger(Number(count))) throw new Error(`Diversity floor “${line}” must use category|count.`);
      return [category, Number(count)];
    }));
    const reinforcements = parseLines(reinforcementText).map((line) => {
      const [left, right, bonus, rationale] = line.split("|").map((part) => part.trim());
      const [leftRef] = parseReferences(left);
      const [rightRef] = parseReferences(right);
      if (!rationale || !Number.isFinite(Number(bonus))) throw new Error(`Reinforcement “${line}” must use leftCase:route|rightCase:route|bonus|rationale.`);
      return { left: leftRef, right: rightRef, utilityBonus: Number(bonus), rationale };
    });
    return {
      contractVersion: "1.0",
      portfolioId: portfolioId.trim(), name: name.trim(), outcome: outcome.trim(), periods, periodLabel: "week",
      resources,
      scenarios: [
        { id: "base", label: "Declared base conditions", weight: baseWeight },
        { id: "stress", label: "Declared capacity stress", weight: stressWeight }
      ],
      program: {
        accountableOwner: accountableOwner.trim(),
        decisionOwners,
        strategicPriorities,
        reviewCadencePeriods,
        nextReviewPeriod,
        targetPeriod,
        supportingConditions: supportingConditions.map((condition) => ({
          id: condition.id.trim(),
          label: condition.label.trim(),
          owner: condition.owner.trim(),
          status: condition.status,
          requiredForApproval: condition.requiredForApproval,
          ...(condition.duePeriod > 0 ? { duePeriod: condition.duePeriod } : {}),
          caseIds: condition.caseIds.split(",").map((item) => item.trim()).filter(Boolean),
          rationale: condition.rationale.trim()
        }))
      },
      goals: goals.map((goal) => ({
        id: goal.id.trim(),
        label: goal.label.trim(),
        kind: goal.kind,
        ...(goal.parentId.trim() ? { parentId: goal.parentId.trim() } : {}),
        caseIds: goal.caseIds.split(",").map((item) => item.trim()).filter(Boolean),
        supportingConditionIds: goal.supportingConditionIds.split(",").map((item) => item.trim()).filter(Boolean)
      })),
      cases: selected.map((record) => {
        const draft = caseDrafts[record.id];
        const world = worlds[record.id];
        return {
          caseId: record.id,
          label: world.case.userGoal,
          category: draft.category,
          required: draft.required,
          priorityWeight: draft.priorityWeight,
          priorityTier: draft.priorityTier,
          routes: world.routes.map((route) => {
            const values = draft.routes[route.id] ?? routeDefaults(route, periods);
            const periodParts = values.activePeriods.split(",").map((period) => period.trim()).filter(Boolean);
            const activePeriods = periodParts.map(Number);
            if (!activePeriods.length || activePeriods.some((period) => !Number.isInteger(period) || period < 1 || period > periods)) throw new Error(`${world.case.userGoal} / ${route.interventionPolicy}: active weeks must be comma-separated whole numbers from 1 through ${periods}.`);
            return {
              id: route.id,
              label: route.interventionPolicy,
              scenarioUtility: { base: values.baseUtility, stress: values.stressUtility },
              resourceDemand: Object.fromEntries(cashCapacity > 0 ? [["cash", values.cash]] : []),
              resourceDemandByPeriod: { "focus-time": Object.fromEntries(activePeriods.map((period) => [String(period), values.hours])) },
              dependencies: parseReferences(values.dependencies),
              exclusions: parseReferences(values.exclusions),
              schedule: {
                startPeriod: values.startPeriod,
                endPeriod: values.endPeriod,
                ...(values.deadlinePeriod > 0 ? { deadlinePeriod: values.deadlinePeriod } : {}),
                startsAfter: parseReferences(values.startsAfter)
              },
              reversibility: 50
            };
          })
        };
      }),
      reinforcements,
      diversityFloors,
      decisionRule: { mode: decisionRule, minimumSelectedCases: minimumSelected, maximumSelectedCases: maximumSelected },
      maxCombinations: 10_000,
      maxAnalysisCells: 2_000_000
    };
  }

  async function saveAndPreview(event: FormEvent) {
    event.preventDefault();
    setBusy("preview"); setError("");
    try {
      const request = buildRequest();
      const result = await post<{ preview: PortfolioPreview }>("/api/portfolios/drafts", { request });
      setPreview(result.preview); setInspection(undefined);
      await reloadPortfolios();
    } catch (caught) { setError(message(caught)); } finally { setBusy(""); }
  }

  async function approve() {
    if (!preview) return;
    setBusy("approve"); setError("");
    try {
      const result = await post<{ inspection: PortfolioInspection }>(`/api/portfolios/${preview.portfolioId}/approve`, {
        request: preview.request, previewHash: preview.previewHash, changeSummary
      });
      setInspection(result.inspection); setPreview(undefined);
      await reloadPortfolios();
    } catch (caught) { setError(message(caught)); } finally { setBusy(""); }
  }

  async function openPortfolio(id: string) {
    setBusy(`open:${id}`); setError("");
    try { setInspection(await api<PortfolioInspection>(`/api/portfolios/${id}`)); setPreview(undefined); }
    catch (caught) { setError(message(caught)); } finally { setBusy(""); }
  }

  function editInspection() {
    if (!inspection) return;
    const request = inspection.stored.request;
    setPortfolioId(request.portfolioId); setName(request.name); setOutcome(request.outcome); setPeriods(request.periods);
    const time = request.resources.find((resource) => resource.id === "focus-time") as { capacity?: number; protectedReserve?: number } | undefined;
    const cash = request.resources.find((resource) => resource.id === "cash") as { capacity?: number; protectedReserve?: number } | undefined;
    setTimeCapacity(time?.capacity ?? 12); setTimeReserve(time?.protectedReserve ?? 2); setCashCapacity(cash?.capacity ?? 0); setCashReserve(cash?.protectedReserve ?? 0);
    setBaseWeight(request.scenarios.find((scenario) => scenario.id === "base")?.weight ?? 2); setStressWeight(request.scenarios.find((scenario) => scenario.id === "stress")?.weight ?? 1);
    setDecisionRule(request.decisionRule.mode); setMinimumSelected(request.decisionRule.minimumSelectedCases); setMaximumSelected(request.decisionRule.maximumSelectedCases ?? request.cases.length);
    setAccountableOwner(request.program?.accountableOwner ?? "Me");
    setDecisionOwnersText((request.program?.decisionOwners ?? ["Me"]).join("\n"));
    setStrategicPrioritiesText((request.program?.strategicPriorities ?? [request.outcome]).join("\n"));
    setReviewCadencePeriods(request.program?.reviewCadencePeriods ?? 1);
    setNextReviewPeriod(request.program?.nextReviewPeriod ?? 1);
    setTargetPeriod(request.program?.targetPeriod ?? request.periods);
    setSupportingConditions((request.program?.supportingConditions ?? []).map((condition) => ({ ...condition, duePeriod: condition.duePeriod ?? 0, caseIds: condition.caseIds.join(", ") })));
    setGoals((request.goals ?? []).map((goal) => ({ ...goal, parentId: goal.parentId ?? "", caseIds: goal.caseIds.join(", "), supportingConditionIds: goal.supportingConditionIds.join(", ") })));
    setDiversityText(Object.entries(request.diversityFloors).map(([category, count]) => `${category}|${count}`).join("\n"));
    setReinforcementText(request.reinforcements.map((reinforcement) => {
      return `${reinforcement.left.caseId}:${reinforcement.left.routeId}|${reinforcement.right.caseId}:${reinforcement.right.routeId}|${reinforcement.utilityBonus}|${reinforcement.rationale}`;
    }).join("\n"));
    setCaseDrafts((current) => Object.fromEntries(cases.map((record) => {
      const member = request.cases.find((item) => item.caseId === record.id);
      if (!member) return [record.id, { ...current[record.id], selected: false }];
      return [record.id, {
        selected: true, required: member.required, category: member.category, priorityWeight: member.priorityWeight, priorityTier: member.priorityTier,
        routes: Object.fromEntries(worlds[record.id].routes.map((route) => {
          const saved = member.routes.find((candidate) => candidate.id === route.id);
          const periodsByRoute = Object.keys(saved?.resourceDemandByPeriod?.["focus-time"] ?? {}).join(",");
          return [route.id, {
            baseUtility: saved?.scenarioUtility?.base ?? route.utility.expectedUtility,
            stressUtility: saved?.scenarioUtility?.stress ?? Math.max(0, route.utility.expectedUtility - 15),
            hours: Object.values(saved?.resourceDemandByPeriod?.["focus-time"] ?? {})[0] ?? 0,
            cash: saved?.resourceDemand?.cash ?? 0,
            activePeriods: periodsByRoute,
            dependencies: (saved?.dependencies ?? []).map((reference) => `${reference.caseId}:${reference.routeId}`).join(", "),
            exclusions: (saved?.exclusions ?? []).map((reference) => `${reference.caseId}:${reference.routeId}`).join(", "),
            startPeriod: saved?.schedule?.startPeriod ?? 1,
            endPeriod: saved?.schedule?.endPeriod ?? request.periods,
            deadlinePeriod: saved?.schedule?.deadlinePeriod ?? request.periods,
            startsAfter: (saved?.schedule?.startsAfter ?? []).map((reference) => `${reference.caseId}:${reference.routeId}`).join(", ")
          }];
        }))
      }];
    })));
    setAssumptionsReviewed(false); setInspection(undefined); setPreview(undefined); window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function restore(versionId: string) {
    if (!inspection || !window.confirm("Restore this historical request as a draft? Approved history stays intact.")) return;
    setBusy(`restore:${versionId}`); setError("");
    try {
      await post(`/api/portfolios/${inspection.stored.id}/versions/${versionId}/restore`, {});
      await openPortfolio(inspection.stored.id); await reloadPortfolios();
    } catch (caught) { setError(message(caught)); } finally { setBusy(""); }
  }

  async function deletePortfolio() {
    if (!inspection || !window.confirm(`Delete portfolio “${inspection.stored.request.name}” and its portfolio history? Member cases will remain.`)) return;
    setBusy("delete"); setError("");
    try {
      await remove(`/api/portfolios/${inspection.stored.id}`, { confirmPortfolioId: inspection.stored.id, confirmation: "DELETE" });
      setInspection(undefined); setPreview(undefined); await reloadPortfolios();
    } catch (caught) { setError(message(caught)); } finally { setBusy(""); }
  }

  return <main id="main-content" className="portfolio-workspace">
    <header className="portfolio-heading"><div><p className="eyebrow">Program and portfolio cockpit</p><h1>Choose a set that can coexist.</h1><p>Coordinate independently versioned cases against shared time, money, priority, dependency, exclusion, diversity, and protected-floor constraints. Scenario weights express judgment, not probabilities.</p></div><div className="portfolio-heading__count"><strong>{portfolios.length}</strong><span>saved portfolios</span></div></header>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <section className="portfolio-register" aria-labelledby="saved-portfolios"><header><div><p className="eyebrow">Saved locally</p><h2 id="saved-portfolios">Portfolio register</h2></div></header>{portfolios.length === 0 ? <p className="empty-state">No portfolio yet. Select at least two cases below.</p> : <div>{portfolios.map((portfolio) => <button key={portfolio.id} onClick={() => void openPortfolio(portfolio.id)} disabled={Boolean(busy)}><span className={`portfolio-status portfolio-status--${portfolio.status}`}>{portfolio.status}</span><strong>{portfolio.name}</strong><small>{portfolio.memberCount} cases · {portfolio.changedCaseCount ? `${portfolio.changedCaseCount} changed` : "case snapshots current"}</small><b aria-hidden="true">→</b></button>)}</div>}</section>
    {inspection ? <PortfolioCockpit inspection={inspection} busy={busy} onEdit={editInspection} onRestore={restore} onDelete={deletePortfolio} /> : <>
      <form className="portfolio-author" onSubmit={saveAndPreview}>
        <section className="panel portfolio-contract"><div className="panel__label">Portfolio contract</div><h2>Name the shared outcome and hard floors</h2><div className="portfolio-field-grid"><label>Stable portfolio ID<input value={portfolioId} onChange={(event) => setPortfolioId(event.target.value)} pattern="[A-Za-z0-9][A-Za-z0-9_.:\-]*" required /></label><label>Portfolio name<input value={name} onChange={(event) => setName(event.target.value)} required /></label><label className="portfolio-wide">Shared outcome<textarea rows={3} value={outcome} onChange={(event) => setOutcome(event.target.value)} required /></label><label>Planning weeks<input type="number" min="1" max="520" value={periods} onChange={(event) => setPeriods(Number(event.target.value))} /></label><label>Decision rule<select value={decisionRule} onChange={(event) => setDecisionRule(event.target.value)}><option value="max_weighted_utility">Maximum weighted utility</option><option value="lexicographic_priority">Lexicographic priorities</option><option value="minimax_regret">Minimize maximum regret</option><option value="maximin">Maximize worst state</option></select></label><label>Minimum active cases<input type="number" min="0" value={minimumSelected} onChange={(event) => setMinimumSelected(Number(event.target.value))} /></label><label>Maximum active cases<input type="number" min="1" value={maximumSelected} onChange={(event) => setMaximumSelected(Number(event.target.value))} /></label></div></section>
        <section className="panel portfolio-program">
          <header><div><div className="panel__label">Program operating contract</div><h2>Assign ownership, review cadence, and enabling conditions</h2><p>The optimizer treats required missing or unknown conditions as hard blockers. At-risk conditions remain feasible and surface as reversal conditions.</p></div></header>
          <div className="portfolio-field-grid"><label>Accountable owner<input value={accountableOwner} onChange={(event) => setAccountableOwner(event.target.value)} required /></label><label>Review every N weeks<input type="number" min="1" max={periods} value={reviewCadencePeriods} onChange={(event) => setReviewCadencePeriods(Number(event.target.value))} /></label><label>Next review week<input type="number" min="1" max={periods} value={nextReviewPeriod} onChange={(event) => setNextReviewPeriod(Number(event.target.value))} /></label><label>Program target week<input type="number" min="1" max={periods} value={targetPeriod} onChange={(event) => setTargetPeriod(Number(event.target.value))} /></label><label>Decision owners · one per line<textarea rows={3} value={decisionOwnersText} onChange={(event) => setDecisionOwnersText(event.target.value)} required /></label><label>Strategic priorities · one per line<textarea rows={3} value={strategicPrioritiesText} onChange={(event) => setStrategicPrioritiesText(event.target.value)} required /></label></div>
          <div className="portfolio-subregister"><header><div><h3>Supporting conditions</h3><p>Record access, approvals, life conditions, staffing, infrastructure, or other prerequisites with an explicit owner and status.</p></div><button type="button" className="button button--quiet" onClick={addSupportingCondition}>Add condition</button></header>{supportingConditions.length === 0 ? <p className="empty-state">No supporting condition declared. Add every prerequisite that could invalidate this program.</p> : supportingConditions.map((condition, index) => <article key={`${condition.id}:${index}`}><div className="portfolio-condition-grid"><label>Condition ID<input value={condition.id} onChange={(event) => updateSupportingCondition(index, { id: event.target.value })} required /></label><label>Condition<input value={condition.label} onChange={(event) => updateSupportingCondition(index, { label: event.target.value })} required /></label><label>Owner<input value={condition.owner} onChange={(event) => updateSupportingCondition(index, { owner: event.target.value })} required /></label><label>Status<select value={condition.status} onChange={(event) => updateSupportingCondition(index, { status: event.target.value as SupportingCondition["status"] })}><option value="secured">Secured</option><option value="at_risk">At risk</option><option value="missing">Missing</option><option value="unknown">Unknown</option><option value="not_applicable">Not applicable</option></select></label><label>Due week · 0 for none<input type="number" min="0" max={periods} value={condition.duePeriod} onChange={(event) => updateSupportingCondition(index, { duePeriod: Number(event.target.value) })} /></label><label>Related case IDs · comma separated<input value={condition.caseIds} onChange={(event) => updateSupportingCondition(index, { caseIds: event.target.value })} /></label><label className="portfolio-wide">Why this condition matters<textarea rows={2} value={condition.rationale} onChange={(event) => updateSupportingCondition(index, { rationale: event.target.value })} required /></label><label className="confirmation-check"><input type="checkbox" checked={condition.requiredForApproval} onChange={(event) => updateSupportingCondition(index, { requiredForApproval: event.target.checked })} /><span>Block approval while missing or unknown</span></label></div><button type="button" className="text-button" onClick={() => setSupportingConditions((current) => current.filter((_, candidate) => candidate !== index))}>Remove condition</button></article>)}</div>
          <div className="portfolio-subregister"><header><div><h3>Goal hierarchy</h3><p>Connect outcomes, milestones, capabilities, and conditions to parent goals, real case IDs, and supporting-condition IDs.</p></div><button type="button" className="button button--quiet" onClick={addGoal}>Add goal</button></header>{goals.length === 0 ? <p className="empty-state">The shared outcome is the implicit root. Add child goals when the program needs an explicit hierarchy.</p> : goals.map((goal, index) => <article key={`${goal.id}:${index}`}><div className="portfolio-goal-grid"><label>Goal ID<input value={goal.id} onChange={(event) => updateGoal(index, { id: event.target.value })} required /></label><label>Goal<input value={goal.label} onChange={(event) => updateGoal(index, { label: event.target.value })} required /></label><label>Kind<select value={goal.kind} onChange={(event) => updateGoal(index, { kind: event.target.value as PortfolioGoal["kind"] })}><option value="outcome">Outcome</option><option value="milestone">Milestone</option><option value="capability">Capability</option><option value="condition">Condition</option></select></label><label>Parent goal ID · optional<input value={goal.parentId} onChange={(event) => updateGoal(index, { parentId: event.target.value })} /></label><label>Related case IDs · comma separated<input value={goal.caseIds} onChange={(event) => updateGoal(index, { caseIds: event.target.value })} /></label><label>Condition IDs · comma separated<input value={goal.supportingConditionIds} onChange={(event) => updateGoal(index, { supportingConditionIds: event.target.value })} /></label></div><button type="button" className="text-button" onClick={() => setGoals((current) => current.filter((_, candidate) => candidate !== index))}>Remove goal</button></article>)}</div>
        </section>
        <section className="portfolio-resource-grid"><article className="panel"><div className="panel__label">Renewable resource</div><h2>Weekly focus capacity</h2><label>Total hours<input type="number" min="0.1" step="0.1" value={timeCapacity} onChange={(event) => setTimeCapacity(Number(event.target.value))} /></label><label>Weekly focus reserve<input type="number" min="0" step="0.1" value={timeReserve} onChange={(event) => setTimeReserve(Number(event.target.value))} /></label></article><article className="panel"><div className="panel__label">Consumable resource</div><h2>Deployable cash</h2><label>Total budget<input type="number" min="0" step="1" value={cashCapacity} onChange={(event) => setCashCapacity(Number(event.target.value))} /></label><label>Cash reserve<input type="number" min="0" step="1" value={cashReserve} onChange={(event) => setCashReserve(Number(event.target.value))} /></label></article><article className="panel"><div className="panel__label">Decision conditions</div><h2>Scenario weights</h2><label>Base weight<input type="number" min="0" step="0.1" value={baseWeight} onChange={(event) => setBaseWeight(Number(event.target.value))} /></label><label>Stress weight<input type="number" min="0" step="0.1" value={stressWeight} onChange={(event) => setStressWeight(Number(event.target.value))} /></label></article></section>
        <section className="portfolio-cases"><header><div><p className="eyebrow">Independent case membership</p><h2>Select and parameterize real routes</h2><p>{selectedCaseCount} selected. Utilities are declared decision values; weekly hours, cash, timing, deadlines, and precedence are hard constraints.</p></div></header>{cases.length < 2 ? <p className="inline-error">Create and compile at least two cases before building a portfolio.</p> : cases.map((record) => { const world = worlds[record.id]; const draft = caseDrafts[record.id]; if (!world || !draft) return null; return <article key={record.id} className={`portfolio-case ${draft.selected ? "portfolio-case--selected" : ""}`}><header><label className="portfolio-case__toggle"><input type="checkbox" checked={draft.selected} onChange={(event) => updateCase(record.id, { selected: event.target.checked })} /><span>Include</span></label><div><h3>{world.case.userGoal}</h3><p>{world.routes.length} real route{world.routes.length === 1 ? "" : "s"} · case {record.id}</p></div></header>{draft.selected && <div className="portfolio-case__body"><div className="portfolio-case-controls"><label>Category<input value={draft.category} onChange={(event) => updateCase(record.id, { category: event.target.value })} /></label><label>Priority tier<input type="number" min="1" max="100" value={draft.priorityTier} onChange={(event) => updateCase(record.id, { priorityTier: Number(event.target.value) })} /></label><label>Priority multiplier<input type="number" min="0.1" step="0.1" value={draft.priorityWeight} onChange={(event) => updateCase(record.id, { priorityWeight: Number(event.target.value) })} /></label><label className="confirmation-check"><input type="checkbox" checked={draft.required} onChange={(event) => updateCase(record.id, { required: event.target.checked })} /><span>Required floor</span></label></div>{world.routes.map((route) => { const values = draft.routes[route.id]; return <fieldset className="portfolio-route" key={route.id}><legend>{route.interventionPolicy} · route {route.id}</legend><div className="portfolio-route-grid"><label>Base utility<input type="number" value={values.baseUtility} onChange={(event) => updateRoute(record.id, route.id, { baseUtility: Number(event.target.value) })} /></label><label>Stress utility<input type="number" value={values.stressUtility} onChange={(event) => updateRoute(record.id, route.id, { stressUtility: Number(event.target.value) })} /></label><label>Hours / active week<input type="number" min="0" step="0.1" value={values.hours} onChange={(event) => updateRoute(record.id, route.id, { hours: Number(event.target.value) })} /></label><label>Active weeks<input value={values.activePeriods} onChange={(event) => updateRoute(record.id, route.id, { activePeriods: event.target.value })} placeholder="1,2,3" /></label>{cashCapacity > 0 && <label>Cash demand<input type="number" min="0" value={values.cash} onChange={(event) => updateRoute(record.id, route.id, { cash: Number(event.target.value) })} /></label>}<label>Start week<input type="number" min="1" max={periods} value={values.startPeriod} onChange={(event) => updateRoute(record.id, route.id, { startPeriod: Number(event.target.value) })} /></label><label>End week<input type="number" min="1" max={periods} value={values.endPeriod} onChange={(event) => updateRoute(record.id, route.id, { endPeriod: Number(event.target.value) })} /></label><label>Deadline week<input type="number" min="1" max={periods} value={values.deadlinePeriod} onChange={(event) => updateRoute(record.id, route.id, { deadlinePeriod: Number(event.target.value) })} /></label><button type="button" className="text-button portfolio-wide" onClick={() => updateRoute(record.id, route.id, { activePeriods: Array.from({ length: periods }, (_, index) => index + 1).join(","), startPeriod: 1, endPeriod: periods, deadlinePeriod: periods })}>Use the full 1–{periods} week horizon</button><label className="portfolio-wide">Selection dependencies<input value={values.dependencies} onChange={(event) => updateRoute(record.id, route.id, { dependencies: event.target.value })} placeholder="case-id:route-id, …" /></label><label className="portfolio-wide">Starts after · temporal precedence<input value={values.startsAfter} onChange={(event) => updateRoute(record.id, route.id, { startsAfter: event.target.value })} placeholder="case-id:route-id, …" /></label><label className="portfolio-wide">Mutual exclusions<input value={values.exclusions} onChange={(event) => updateRoute(record.id, route.id, { exclusions: event.target.value })} placeholder="case-id:route-id, …" /></label></div></fieldset>; })}</div>}</article>; })}</section>
        <section className="portfolio-advanced panel"><div><div className="panel__label">Composition rules</div><h2>Diversity and reinforcement</h2><p>Use stable IDs shown in each case and route. These are deterministic utility/resource statements, never probabilities.</p></div><label>Diversity floors · one category|count per line<textarea rows={4} value={diversityText} onChange={(event) => setDiversityText(event.target.value)} placeholder="financial-floor|1" /></label><label>Reinforcements · leftCase:route|rightCase:route|bonus|rationale<textarea rows={4} value={reinforcementText} onChange={(event) => setReinforcementText(event.target.value)} placeholder="case-a:route-a|case-b:route-b|10|The first extends runway for the second." /></label></section>
        <label className="portfolio-review-confirmation"><input type="checkbox" checked={assumptionsReviewed} onChange={(event) => setAssumptionsReviewed(event.target.checked)} /><span><strong>I reviewed every declared value and hard constraint.</strong> Utilities and scenario weights are judgments, not probabilities; demands, reserves, conditions, timing, deadlines, dependencies, and exclusions are intended to determine feasibility.</span></label>
        <button className="button button--primary portfolio-preview-button" disabled={busy !== "" || selectedCaseCount < 2 || !assumptionsReviewed}>{busy === "preview" ? "Enumerating complete focus sets…" : "Save draft and preview every focus set"}</button>
      </form>
      {preview && <PortfolioPreviewPanel preview={preview} changeSummary={changeSummary} setChangeSummary={setChangeSummary} onApprove={approve} busy={busy} />}
    </>}
  </main>;
}

function PortfolioPreviewPanel({ preview, changeSummary, setChangeSummary, onApprove, busy }: { preview: PortfolioPreview; changeSummary: string; setChangeSummary: (value: string) => void; onApprove: () => void; busy: string }) {
  const analysis = preview.analysis;
  const comparable = analysis.selections.filter((selection) => selection.feasible).slice(0, 20);
  return <section className="portfolio-preview" aria-live="polite"><header><div><p className="eyebrow">Exact approval preview</p><h2>{analysis.status === "completed" ? "A jointly feasible focus set exists." : analysis.status === "infeasible" ? "No declared focus set satisfies every hard constraint." : "The complete tree exceeds the declared budget."}</h2><p>{analysis.semantics}</p></div><div className="portfolio-preview__counts"><strong>{analysis.feasibleCount}</strong><span>feasible / {analysis.combinationCountExact}</span></div></header><div className="portfolio-diagnostics">{analysis.diagnostics.map((item) => <p key={item}>{item}</p>)}</div>{analysis.selected && <><div className="portfolio-measures"><div><span>Expected utility</span><strong>{analysis.selected.expectedUtility}</strong></div><div><span>Worst state</span><strong>{analysis.selected.worstStateUtility}</strong></div><div><span>Maximum regret</span><strong>{analysis.selected.maximumRegret}</strong></div><div><span>Peak capacity</span><strong>{Math.round(analysis.selected.peakResourceUtilization * 100)}%</strong></div></div><div className="portfolio-focus-set">{Object.entries(analysis.selected.selections).map(([caseId, routeId]) => { const labels = selectionLabels(preview.request, caseId, routeId); return <div key={caseId}><span>{labels.caseLabel}</span><strong>{labels.routeLabel}</strong><small>{caseId} · {routeId ?? "deferred"}</small></div>; })}</div><section className="portfolio-alternatives"><header><div><p className="eyebrow">Feasible comparison frontier</p><h3>Compare the recommendation with ranked feasible sets</h3><p>Showing {comparable.length} of {analysis.feasibleCount} feasible sets in decision-rule order. Pareto-efficient sets are marked.</p></div></header><div>{comparable.map((selection, index) => <article key={selection.selectionId} className={selection.selectionId === analysis.selected?.selectionId ? "portfolio-alternative--selected" : ""}><header><span>#{index + 1}{selection.selectionId === analysis.selected?.selectionId ? " · recommended" : ""}</span>{analysis.paretoSelectionIds.includes(selection.selectionId) && <b>Pareto</b>}</header><div className="portfolio-alternative__choices">{Object.entries(selection.selections).map(([caseId, routeId]) => { const labels = selectionLabels(preview.request, caseId, routeId); return <p key={caseId}><span>{labels.caseLabel}</span><strong>{labels.routeLabel}</strong></p>; })}</div><dl><div><dt>Expected</dt><dd>{selection.expectedUtility}</dd></div><div><dt>Worst</dt><dd>{selection.worstStateUtility}</dd></div><div><dt>Regret</dt><dd>{selection.maximumRegret}</dd></div><div><dt>Peak</dt><dd>{Math.round(selection.peakResourceUtilization * 100)}%</dd></div></dl></article>)}</div></section><details><summary>Reversal conditions and opportunity cost</summary><ul>{analysis.reversalConditions.map((item) => <li key={item}>{item}</li>)}</ul>{analysis.opportunityCosts.map((item) => { const labels = selectionLabels(preview.request, item.caseId, item.bestAlternativeRouteId); return <p key={item.caseId}><b>{labels.caseLabel}</b>: alternate {labels.routeLabel}; expected-utility delta {item.expectedUtilityDelta}.</p>; })}</details><div className="portfolio-approval"><p>{preview.approvalBoundary}</p><label>Approval summary<input value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} required /></label><button className="button button--primary" onClick={onApprove} disabled={busy !== "" || !changeSummary.trim()}>{busy === "approve" ? "Verifying snapshots…" : "Approve this exact focus set"}</button></div></>}</section>;
}

function PortfolioCockpit({ inspection, busy, onEdit, onRestore, onDelete }: { inspection: PortfolioInspection; busy: string; onEdit: () => void; onRestore: (versionId: string) => void; onDelete: () => void }) {
  const version = inspection.approvedVersion;
  const history = inspection.versionHistory?.length ? inspection.versionHistory : version ? [{ id: version.id, parentVersionId: null, createdAt: version.createdAt, changeSummary: version.changeSummary, requestHash: "", analysisHash: "", selections: version.analysis.selected?.selections ?? {} }] : [];
  const governance = inspection.governance ?? inspection.stored.request.program ?? null;
  const goals = inspection.goals ?? inspection.stored.request.goals ?? [];
  return <section className="portfolio-cockpit"><header><div><p className="eyebrow">{inspection.status} portfolio · {inspection.stored.id}</p><h2>{inspection.stored.request.name}</h2><p>{inspection.stored.request.outcome}</p></div><div className="button-row"><button className="button button--quiet" onClick={onEdit}>Edit and reanalyze</button><button className="button button--danger" onClick={onDelete} disabled={busy === "delete"}>{busy === "delete" ? "Deleting…" : "Delete portfolio"}</button></div></header>{inspection.status === "stale" && <div className="portfolio-stale" role="alert"><strong>Reanalysis required</strong><p>{inspection.changedCases.length} member case{inspection.changedCases.length === 1 ? " changed" : "s changed"} after this focus set was approved. No allocation changed silently.</p><ul>{inspection.changedCases.map((item) => <li key={item.caseId}>{item.caseId}: {item.approvedVersionId ?? "unversioned"} → {item.currentVersionId ?? "unversioned"}</li>)}</ul></div>}{!version ? <div className="empty-state">This portfolio is a draft. Edit it to produce an exact preview.</div> : <><div className="portfolio-measures"><div><span>Expected utility</span><strong>{version.analysis.selected?.expectedUtility ?? "—"}</strong></div><div><span>Worst state</span><strong>{version.analysis.selected?.worstStateUtility ?? "—"}</strong></div><div><span>Maximum regret</span><strong>{version.analysis.selected?.maximumRegret ?? "—"}</strong></div><div><span>Joint capacity peak</span><strong>{Math.round((version.analysis.selected?.peakResourceUtilization ?? 0) * 100)}%</strong></div></div>{governance && <section className="portfolio-governance"><header><div><p className="eyebrow">Program governance</p><h3>{governance.accountableOwner} is accountable</h3><p>Review every {governance.reviewCadencePeriods} week{governance.reviewCadencePeriods === 1 ? "" : "s"}; next review W{governance.nextReviewPeriod}; program target W{governance.targetPeriod}.</p></div><div><span>Decision owners</span><strong>{governance.decisionOwners.join(" · ")}</strong></div></header><div className="portfolio-governance__priorities">{governance.strategicPriorities.map((priority) => <p key={priority}>{priority}</p>)}</div><div className="portfolio-condition-register">{governance.supportingConditions.length ? governance.supportingConditions.map((condition) => <article key={condition.id}><span className={`portfolio-condition-status portfolio-condition-status--${condition.status}`}>{statusLabel(condition.status)}</span><strong>{condition.label}</strong><small>{condition.owner}{condition.duePeriod ? ` · due W${condition.duePeriod}` : ""}{condition.requiredForApproval ? " · hard condition" : ""}</small><p>{condition.rationale}</p></article>) : <p>No supporting conditions declared.</p>}</div></section>}{goals.length > 0 && <section className="portfolio-goal-map"><p className="eyebrow">Goal hierarchy</p>{goals.map((goal) => <article key={goal.id}><span>{goal.kind}</span><strong>{goal.label}</strong><small>{goal.parentId ? `Supports ${goal.parentId}` : "Root goal"}{goal.caseIds.length ? ` · ${goal.caseIds.length} linked case${goal.caseIds.length === 1 ? "" : "s"}` : ""}</small></article>)}</section>}<section className="portfolio-cockpit-grid"><article><p className="eyebrow">Approved focus set</p>{Object.entries(inspection.focusSet).map(([caseId, routeId]) => { const labels = selectionLabels(inspection.stored.request, caseId, routeId); return <div className="portfolio-cockpit-row" key={caseId}><span>{labels.caseLabel}</span><strong>{labels.routeLabel}</strong></div>; })}</article><article><p className="eyebrow">Cross-case calendar</p>{inspection.calendar.length ? inspection.calendar.map((item) => <div className="portfolio-cockpit-row" key={`${item.caseId}:${item.routeId}:${item.resourceId}:${item.period}`}><span>W{item.period} · {item.caseLabel}</span><strong>{item.demand} {item.resourceId}</strong></div>) : <p>No period demand declared.</p>}</article><article><p className="eyebrow">Unified next actions</p>{inspection.nextActions.length ? inspection.nextActions.map((item) => <div className="portfolio-action" key={`${item.caseId}:${item.taskId}`}><span>{statusLabel(item.executionStatus)}</span><strong>{item.title}</strong><small>{item.caseLabel}</small></div>) : <p>No open tasks in the approved cases.</p>}</article></section>{inspection.timeline && inspection.timeline.length > 0 && <section className="portfolio-timeline"><header><p className="eyebrow">Verified cross-case sequence</p><h3>Route windows, deadlines, and precedence</h3></header>{inspection.timeline.map((item) => <article key={`${item.caseId}:${item.routeId}`}><div><span>W{item.startPeriod}–{item.endPeriod}</span><strong>{item.caseLabel}</strong><small>{item.routeLabel}</small></div><p>{item.deadlinePeriod ? `Deadline W${item.deadlinePeriod}` : "No route deadline"}{item.startsAfter.length ? ` · starts after ${item.startsAfter.map((reference) => referenceLabel(inspection.stored.request, reference)).join(", ")}` : " · no temporal predecessor"}</p></article>)}</section>}<section className="portfolio-history"><p className="eyebrow">Immutable portfolio history · {history.length} version{history.length === 1 ? "" : "s"}</p>{history.map((item) => <article key={item.id}><div><strong>{item.changeSummary}</strong><small>{new Date(item.createdAt).toLocaleString()} · {item.id}</small></div><button className="text-button" onClick={() => onRestore(item.id)} disabled={busy === `restore:${item.id}`}>{busy === `restore:${item.id}` ? "Restoring…" : "Restore request as draft"}</button></article>)}</section></>}</section>;
}
