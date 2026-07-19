import { z } from "zod";
import { hashJson } from "../domain/validation.js";
import {
  analyzeProjectCorpus,
  projectCorpusRequestSchema,
  type DecomposedProject,
  type DecomposedProjectAnalysis,
  type ProjectCorpusRequest,
  type ProjectRouteAnalysis
} from "./projectDecomposition.js";

/** Exact input contract for comparing an accepted project corpus with a candidate revision. */
export const projectRevisionRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  baseline: projectCorpusRequestSchema,
  candidate: projectCorpusRequestSchema
});

export type ProjectRevisionRequest = z.infer<typeof projectRevisionRequestSchema>;

type IdentifierChanges = {
  addedIds: string[];
  updatedIds: string[];
  removedIds: string[];
  unchangedIds: string[];
};

export type ProjectRevisionImpact = {
  projectId: string;
  title: string;
  changeKind: "added" | "removed" | "updated" | "unchanged";
  comparisonScope: "all_declared_routes" | "evaluated_candidates_only" | "no_selected_route";
  baselineStatus: DecomposedProjectAnalysis["status"] | null;
  candidateStatus: DecomposedProjectAnalysis["status"] | null;
  selectedRoute: {
    before: string | null;
    after: string | null;
    changed: boolean;
  };
  sourceTasks: IdentifierChanges;
  sourceDecisions: IdentifierChanges;
  routes: IdentifierChanges & {
    feasibilityChangedIds: string[];
  };
  activeTasks: {
    addedIds: string[];
    removedIds: string[];
    unchangedIds: string[];
  };
  criticalPath: {
    beforeTaskIds: string[];
    afterTaskIds: string[];
    addedTaskIds: string[];
    removedTaskIds: string[];
    beforeHours: number | null;
    afterHours: number | null;
    hoursDelta: number | null;
  };
  selectedRouteMeasures: Array<{
    measure: "total_task_hours" | "lifecycle_task_hours" | "peak_annual_recurring_hours" | "total_cost" | "route_risk" | "expected_utility" | "worst_state_utility" | "maximum_regret";
    before: number;
    after: number;
    delta: number;
  }>;
  warnings: string[];
};

export type ProjectRevisionPreview = {
  contractVersion: "1.0";
  committed: false;
  baselineHash: string;
  candidateHash: string;
  changed: boolean;
  previewHash: string;
  semantics: "read-only downstream project revision impact; declared quantities are not probabilities";
  projectChanges: {
    addedIds: string[];
    removedIds: string[];
    commonIds: string[];
  };
  impacts: ProjectRevisionImpact[];
  approvalBoundary: string;
};

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();

function identifierChanges<T extends { id: string }>(baseline: T[], candidate: T[]): IdentifierChanges {
  const before = new Map(baseline.map((item) => [item.id, item]));
  const after = new Map(candidate.map((item) => [item.id, item]));
  const commonIds = sorted([...before.keys()].filter((id) => after.has(id)));
  return {
    addedIds: sorted([...after.keys()].filter((id) => !before.has(id))),
    updatedIds: commonIds.filter((id) => hashJson(before.get(id)) !== hashJson(after.get(id))),
    removedIds: sorted([...before.keys()].filter((id) => !after.has(id))),
    unchangedIds: commonIds.filter((id) => hashJson(before.get(id)) === hashJson(after.get(id)))
  };
}

function selectedRouteMeasures(before: ProjectRouteAnalysis | null, after: ProjectRouteAnalysis | null): ProjectRevisionImpact["selectedRouteMeasures"] {
  if (!before || !after) return [];
  const values = [
    ["total_task_hours", before.totalTaskHours, after.totalTaskHours],
    ["lifecycle_task_hours", before.lifecycleTaskHours, after.lifecycleTaskHours],
    ["peak_annual_recurring_hours", before.peakAnnualRecurringHours, after.peakAnnualRecurringHours],
    ["total_cost", before.totalCost, after.totalCost],
    ["route_risk", before.routeRisk, after.routeRisk],
    ["expected_utility", before.expectedUtility, after.expectedUtility],
    ["worst_state_utility", before.worstStateUtility, after.worstStateUtility],
    ["maximum_regret", before.maximumRegret, after.maximumRegret]
  ] as const;
  return values.map(([measure, beforeValue, afterValue]) => ({
    measure,
    before: beforeValue,
    after: afterValue,
    delta: Number((afterValue - beforeValue).toFixed(4))
  })).filter((item) => item.delta !== 0);
}

function noRouteImpact(
  project: DecomposedProject,
  analysis: DecomposedProjectAnalysis,
  changeKind: "added" | "removed"
): ProjectRevisionImpact {
  const route = analysis.selectedRoute;
  const after = changeKind === "added";
  return {
    projectId: project.projectId,
    title: project.title,
    changeKind,
    comparisonScope: route ? (analysis.routeSearch.guarantee === "global_over_declared_routes" ? "all_declared_routes" : "evaluated_candidates_only") : "no_selected_route",
    baselineStatus: after ? null : analysis.status,
    candidateStatus: after ? analysis.status : null,
    selectedRoute: { before: after ? null : analysis.selectedRouteId, after: after ? analysis.selectedRouteId : null, changed: true },
    sourceTasks: {
      addedIds: after ? sorted(project.tasks.map((task) => task.id)) : [],
      updatedIds: [],
      removedIds: after ? [] : sorted(project.tasks.map((task) => task.id)),
      unchangedIds: []
    },
    sourceDecisions: {
      addedIds: after ? sorted(project.decisions.map((decision) => decision.id)) : [],
      updatedIds: [],
      removedIds: after ? [] : sorted(project.decisions.map((decision) => decision.id)),
      unchangedIds: []
    },
    routes: {
      addedIds: after ? sorted(analysis.routes.map((item) => item.routeId)) : [],
      updatedIds: [],
      removedIds: after ? [] : sorted(analysis.routes.map((item) => item.routeId)),
      unchangedIds: [],
      feasibilityChangedIds: []
    },
    activeTasks: {
      addedIds: after ? sorted(route?.activeAtomicTaskIds ?? []) : [],
      removedIds: after ? [] : sorted(route?.activeAtomicTaskIds ?? []),
      unchangedIds: []
    },
    criticalPath: {
      beforeTaskIds: after ? [] : route?.criticalPathTaskIds ?? [],
      afterTaskIds: after ? route?.criticalPathTaskIds ?? [] : [],
      addedTaskIds: after ? route?.criticalPathTaskIds ?? [] : [],
      removedTaskIds: after ? [] : route?.criticalPathTaskIds ?? [],
      beforeHours: after ? null : route?.criticalPathHours ?? null,
      afterHours: after ? route?.criticalPathHours ?? null : null,
      hoursDelta: null
    },
    selectedRouteMeasures: [],
    warnings: [after ? "This project has no accepted baseline in the compared corpus." : "Removing this project removes its entire declared route model from the candidate corpus."]
  };
}

function compareProject(
  baseline: DecomposedProject,
  candidate: DecomposedProject,
  before: DecomposedProjectAnalysis,
  after: DecomposedProjectAnalysis
): ProjectRevisionImpact {
  const beforeRoutes = before.routes.map((route) => ({ id: route.routeId, route }));
  const afterRoutes = after.routes.map((route) => ({ id: route.routeId, route }));
  const routes = identifierChanges(beforeRoutes, afterRoutes);
  const beforeRouteMap = new Map(beforeRoutes.map((item) => [item.id, item.route]));
  const afterRouteMap = new Map(afterRoutes.map((item) => [item.id, item.route]));
  const commonRouteIds = sorted([...beforeRouteMap.keys()].filter((id) => afterRouteMap.has(id)));
  const beforeActive = new Set(before.selectedRoute?.activeAtomicTaskIds ?? []);
  const afterActive = new Set(after.selectedRoute?.activeAtomicTaskIds ?? []);
  const beforePath = before.selectedRoute?.criticalPathTaskIds ?? [];
  const afterPath = after.selectedRoute?.criticalPathTaskIds ?? [];
  const sourceTasks = identifierChanges(baseline.tasks, candidate.tasks);
  const sourceDecisions = identifierChanges(baseline.decisions, candidate.decisions);
  const changed = hashJson(baseline) !== hashJson(candidate);
  const comparisonScope = !before.selectedRoute || !after.selectedRoute
    ? "no_selected_route" as const
    : before.routeSearch.guarantee === "global_over_declared_routes" && after.routeSearch.guarantee === "global_over_declared_routes"
      ? "all_declared_routes" as const
      : "evaluated_candidates_only" as const;
  const warnings = [
    ...(comparisonScope === "evaluated_candidates_only" ? ["At least one analysis used bounded search, so route changes describe evaluated candidates rather than the global route set."] : []),
    ...(comparisonScope === "no_selected_route" ? ["At least one model has no selected feasible route, so selected-route and critical-path comparisons are incomplete."] : []),
    ...(before.selectedRouteId !== after.selectedRouteId ? ["The leading route changed; inspect option, gate, capacity, and preference changes before accepting the candidate."] : [])
  ];
  return {
    projectId: candidate.projectId,
    title: candidate.title,
    changeKind: changed ? "updated" : "unchanged",
    comparisonScope,
    baselineStatus: before.status,
    candidateStatus: after.status,
    selectedRoute: { before: before.selectedRouteId, after: after.selectedRouteId, changed: before.selectedRouteId !== after.selectedRouteId },
    sourceTasks,
    sourceDecisions,
    routes: {
      ...routes,
      feasibilityChangedIds: commonRouteIds.filter((id) => beforeRouteMap.get(id)!.feasible !== afterRouteMap.get(id)!.feasible)
    },
    activeTasks: {
      addedIds: sorted([...afterActive].filter((id) => !beforeActive.has(id))),
      removedIds: sorted([...beforeActive].filter((id) => !afterActive.has(id))),
      unchangedIds: sorted([...beforeActive].filter((id) => afterActive.has(id)))
    },
    criticalPath: {
      beforeTaskIds: beforePath,
      afterTaskIds: afterPath,
      addedTaskIds: sorted(afterPath.filter((id) => !beforePath.includes(id))),
      removedTaskIds: sorted(beforePath.filter((id) => !afterPath.includes(id))),
      beforeHours: before.selectedRoute?.criticalPathHours ?? null,
      afterHours: after.selectedRoute?.criticalPathHours ?? null,
      hoursDelta: before.selectedRoute && after.selectedRoute
        ? Number((after.selectedRoute.criticalPathHours - before.selectedRoute.criticalPathHours).toFixed(4))
        : null
    },
    selectedRouteMeasures: selectedRouteMeasures(before.selectedRoute, after.selectedRoute),
    warnings
  };
}

/** Analyze both frozen corpora and disclose every material downstream route impact without mutating either corpus or a case. */
export function previewProjectRevision(input: unknown): ProjectRevisionPreview {
  const request = projectRevisionRequestSchema.parse(input);
  const baseline = request.baseline as ProjectCorpusRequest;
  const candidate = request.candidate as ProjectCorpusRequest;
  const baselineHash = hashJson(baseline);
  const candidateHash = hashJson(candidate);
  const beforeAnalysis = analyzeProjectCorpus(baseline);
  const afterAnalysis = analyzeProjectCorpus(candidate);
  const beforeProjects = new Map(baseline.projects.map((project) => [project.projectId, project]));
  const afterProjects = new Map(candidate.projects.map((project) => [project.projectId, project]));
  const beforeResults = new Map(beforeAnalysis.projects.map((project) => [project.projectId, project]));
  const afterResults = new Map(afterAnalysis.projects.map((project) => [project.projectId, project]));
  const addedIds = sorted([...afterProjects.keys()].filter((id) => !beforeProjects.has(id)));
  const removedIds = sorted([...beforeProjects.keys()].filter((id) => !afterProjects.has(id)));
  const commonIds = sorted([...beforeProjects.keys()].filter((id) => afterProjects.has(id)));
  const impacts = [
    ...commonIds.map((id) => compareProject(beforeProjects.get(id)!, afterProjects.get(id)!, beforeResults.get(id)!, afterResults.get(id)!)),
    ...addedIds.map((id) => noRouteImpact(afterProjects.get(id)!, afterResults.get(id)!, "added")),
    ...removedIds.map((id) => noRouteImpact(beforeProjects.get(id)!, beforeResults.get(id)!, "removed"))
  ].sort((left, right) => left.projectId.localeCompare(right.projectId));
  const projectChanges = { addedIds, removedIds, commonIds };
  const previewHash = hashJson({ baselineHash, candidateHash, projectChanges, impacts });
  return {
    contractVersion: "1.0",
    committed: false,
    baselineHash,
    candidateHash,
    changed: baselineHash !== candidateHash,
    previewHash,
    semantics: "read-only downstream project revision impact; declared quantities are not probabilities",
    projectChanges,
    impacts,
    approvalBoundary: "This preview changes no project or case. Accept the exact candidate hash explicitly before replacing the analyzed project model."
  };
}
