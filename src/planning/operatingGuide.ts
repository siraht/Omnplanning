import type { MonitoringCheck, PlanningWorld } from "../domain/schema.js";
import { routePlanningRequestSchema, type RoutePlanningResult } from "./routePlanner.js";

export type OperatingWorkItem = {
  id: string;
  label: string;
  kind: "task" | "maintenance" | "evidence";
  status: "queued" | "in_progress" | "blocked" | "completed" | "cancelled" | "evidence_needed";
  startPeriod?: number;
  endPeriod?: number;
  duePeriod?: number;
  dependencies: string[];
  resourceRequirements: Record<string, number>;
  riskIds: string[];
  evidenceIds: string[];
  maintenanceIds: string[];
  stopLossIds: string[];
};

export type BackwardsPhase = {
  milestoneId: string;
  label: string;
  duePeriod: number;
  distanceFromOutcome: number;
  successEvidence: string;
  workItems: OperatingWorkItem[];
};

export type CommitmentPosture = "probe" | "hedge" | "commit" | "maintain" | "exit";

export type CommitmentStage = {
  posture: CommitmentPosture;
  available: boolean;
  active: boolean;
  action: string;
  gate: string;
  sourceIds: string[];
};

export type RouteOperatingGuide = {
  routeId: string;
  label: string;
  feasibility: "feasible" | "infeasible";
  decisionPosition: "recommended_by_confirmed_rule" | "feasible_alternative" | "infeasible";
  currentPosture: CommitmentPosture;
  postureReason: string;
  backwardsPhases: BackwardsPhase[];
  commitmentLadder: CommitmentStage[];
  evidenceGates: Array<{ id: string; label: string; resolutionRule: string; supportedWorkItemIds: string[] }>;
  risks: Array<{ id: string; label: string; mitigation: string; threatenedWorkItemIds: string[] }>;
  stopConditions: Array<{ id: string; label: string; trigger: string; affectedWorkItemIds: string[]; monitoringStatus?: MonitoringCheck["status"] }>;
  monitoringChecks: Array<Pick<MonitoringCheck, "id" | "kind" | "label" | "condition" | "status" | "dueAt" | "taskIds" | "evidenceIds">>;
  hardConstraintFailures: string[];
};

export type OperatingGuide = {
  contractVersion: "1.0";
  caseId: string;
  goal: string;
  generatedAt: string;
  source: {
    computationRunId: string;
    requestHash: string;
    worldVersionId?: string;
  };
  semantics: "approved deterministic operating view; contains no inferred outcome probabilities";
  periodLabel: string;
  decision: {
    rule: RoutePlanningResult["comparison"]["decisionRule"];
    recommendationStatus: RoutePlanningResult["comparison"]["recommendationStatus"];
    recommendedRouteId?: string;
    sensitivityWinners: string[];
  };
  routes: RouteOperatingGuide[];
};

export class OperatingGuideUnavailableError extends Error {
  readonly code = "approved_route_plan_required";
}

type ApprovedRoutePlan = {
  run: PlanningWorld["computationRuns"][number];
  result: RoutePlanningResult;
};

function approvedRoutePlan(world: PlanningWorld): ApprovedRoutePlan {
  const run = [...world.computationRuns].reverse().find((item) => item.methodUsed === "omnplanning:backwards_route_planner");
  if (!run) throw new OperatingGuideUnavailableError("Approve a backwards route plan before opening the operating guide.");
  const candidate = run.outputs.routePlanning;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new OperatingGuideUnavailableError("The latest route-plan computation has no readable result.");
  }
  const result = candidate as Partial<RoutePlanningResult>;
  const request = routePlanningRequestSchema.safeParse(result.requestSnapshot);
  if (
    result.contractVersion !== "1.0" ||
    typeof result.requestHash !== "string" ||
    !request.success ||
    !Array.isArray(result.plans) ||
    !result.comparison ||
    !Array.isArray(result.comparison.sensitivityWinners)
  ) {
    throw new OperatingGuideUnavailableError("The latest route-plan computation does not satisfy the v1 operating-guide contract.");
  }
  return { run, result: candidate as RoutePlanningResult };
}

function routeLabel(world: PlanningWorld, routeId: string): string {
  return world.routes.find((route) => route.id === routeId)?.interventionPolicy ?? routeId;
}

function executionStatus(world: PlanningWorld, itemId: string, kind: OperatingWorkItem["kind"]): OperatingWorkItem["status"] {
  if (kind === "evidence") return "evidence_needed";
  return world.tasks.find((task) => task.id === itemId)?.execution?.status ?? "queued";
}

function routeChecks(world: PlanningWorld, routeId: string, workItemIds: Set<string>, evidenceIds: Set<string>) {
  return world.monitoring.checks.filter((check) =>
    check.routeIds.includes(routeId) ||
    check.taskIds.some((id) => workItemIds.has(id)) ||
    check.evidenceIds.some((id) => evidenceIds.has(id))
  );
}

function currentPosture(
  feasible: boolean,
  recommended: boolean,
  sensitive: boolean,
  work: OperatingWorkItem[],
  checks: MonitoringCheck[]
): { posture: CommitmentPosture; reason: string } {
  const triggered = checks.filter((check) => check.status === "triggered");
  if (!feasible) return { posture: "exit", reason: "Hard constraints make the approved route plan infeasible." };
  if (triggered.length) {
    return { posture: "exit", reason: `A linked monitoring condition is triggered: ${triggered.map((check) => check.label).join("; ")}.` };
  }
  const execution = work.filter((item) => item.kind !== "evidence");
  if (execution.length > 0 && execution.every((item) => item.status === "completed" || item.status === "cancelled")) {
    return { posture: "maintain", reason: "All executable work is terminal; preserve the result and continue monitoring." };
  }
  if (recommended && !sensitive) {
    return { posture: "commit", reason: "The confirmed decision rule has a stable recommendation and no linked stop condition is triggered." };
  }
  if (recommended) {
    return { posture: "probe", reason: "The confirmed decision rule is preference-sensitive, so resolve explicit evidence gates before deeper commitment." };
  }
  return { posture: "hedge", reason: "This is a feasible alternative; preserve reversible options while the recommended route is tested." };
}

function commitmentLadder(
  posture: CommitmentPosture,
  phases: BackwardsPhase[],
  evidenceGates: RouteOperatingGuide["evidenceGates"],
  stopConditions: RouteOperatingGuide["stopConditions"],
  checks: MonitoringCheck[],
  feasibility: RouteOperatingGuide["feasibility"]
): CommitmentStage[] {
  const work = phases.flatMap((phase) => phase.workItems);
  const tasks = work.filter((item) => item.kind === "task");
  const maintenance = work.filter((item) => item.kind === "maintenance");
  const unresolvedEvidence = work.filter((item) => item.kind === "evidence").map((item) => item.id);
  const active = (candidate: CommitmentPosture) => posture === candidate;
  return [
    {
      posture: "probe",
      available: evidenceGates.length > 0 || unresolvedEvidence.length > 0,
      active: active("probe"),
      action: "Resolve the route's declared evidence questions with accepted observations before increasing irreversible effort.",
      gate: evidenceGates.length ? evidenceGates.map((item) => item.resolutionRule).join("; ") : "No explicit evidence gate is declared.",
      sourceIds: [...new Set([...evidenceGates.map((item) => item.id), ...unresolvedEvidence])]
    },
    {
      posture: "hedge",
      available: feasibility === "feasible",
      active: active("hedge"),
      action: "Keep this feasible route available through reversible prerequisite work without treating it as the selected outcome policy.",
      gate: "Advance only through explicit decision approval or a newly approved route-plan comparison.",
      sourceIds: tasks.filter((item) => item.dependencies.length === 0).map((item) => item.id)
    },
    {
      posture: "commit",
      available: feasibility === "feasible" && tasks.length > 0,
      active: active("commit"),
      action: "Execute scheduled task work in dependency order under the confirmed decision rule.",
      gate: "Continue while hard constraints remain feasible and no linked stop-loss is triggered.",
      sourceIds: tasks.map((item) => item.id)
    },
    {
      posture: "maintain",
      available: maintenance.length > 0 || checks.length > 0,
      active: active("maintain"),
      action: "Run declared maintenance work and keep monitoring conditions current after delivery.",
      gate: checks.length ? checks.map((check) => check.condition).join("; ") : "No monitoring condition is linked.",
      sourceIds: [...maintenance.map((item) => item.id), ...checks.map((check) => check.id)]
    },
    {
      posture: "exit",
      available: feasibility === "infeasible" || stopConditions.length > 0,
      active: active("exit"),
      action: "Pause further route investment, preserve the audit trail, and replan before resuming.",
      gate: stopConditions.length ? stopConditions.map((item) => item.trigger).join("; ") : "Hard schedule infeasibility blocks commitment.",
      sourceIds: stopConditions.map((item) => item.id)
    }
  ];
}

export function buildOperatingGuide(world: PlanningWorld): OperatingGuide {
  const { run, result } = approvedRoutePlan(world);
  const request = result.requestSnapshot;
  const recommendedRouteId = result.comparison.recommendedRouteId;
  const sensitive = result.comparison.recommendationStatus === "preference_sensitive";
  const routes = result.plans.map((plan): RouteOperatingGuide => {
    if (plan.feasibility === "budget_exhausted") {
      throw new OperatingGuideUnavailableError("An unresolved schedule-search budget cannot produce an approved operating guide.");
    }
    const feasibility = plan.feasibility;
    const route = request.routes.find((item) => item.routeId === plan.routeId);
    if (!route) throw new OperatingGuideUnavailableError(`The approved result has no frozen request for route ${plan.routeId}.`);
    const nodeById = new Map(plan.nodes.map((node) => [node.id, node]));
    const scheduleById = new Map(plan.schedule.scheduledTasks.map((item) => [item.taskId, item]));
    const workByMilestone = new Map<string, OperatingWorkItem[]>();
    for (const item of route.workItems) {
      const node = nodeById.get(item.id);
      const scheduled = scheduleById.get(item.id);
      const work: OperatingWorkItem = {
        id: item.id,
        label: node?.label ?? item.label,
        kind: item.kind,
        status: executionStatus(world, item.id, item.kind),
        startPeriod: scheduled?.startPeriod,
        endPeriod: scheduled?.endPeriod,
        duePeriod: node?.duePeriod,
        dependencies: [...item.dependencies],
        resourceRequirements: { ...item.resourceRequirements },
        riskIds: [...item.riskIds],
        evidenceIds: [...item.evidenceIds],
        maintenanceIds: [...item.maintenanceIds],
        stopLossIds: [...item.stopLossIds]
      };
      workByMilestone.set(item.milestoneId, [...(workByMilestone.get(item.milestoneId) ?? []), work]);
    }
    const milestoneDue = new Map(
      plan.nodes.filter((node) => node.kind === "milestone").map((node) => [node.id, node.duePeriod ?? request.periods])
    );
    const orderedMilestones = [...route.milestones].sort((left, right) =>
      (milestoneDue.get(right.id) ?? request.periods) - (milestoneDue.get(left.id) ?? request.periods) || left.id.localeCompare(right.id)
    );
    const backwardsPhases = orderedMilestones.map((milestone, index): BackwardsPhase => ({
      milestoneId: milestone.id,
      label: milestone.label,
      duePeriod: milestoneDue.get(milestone.id) ?? request.periods,
      distanceFromOutcome: index,
      successEvidence: milestone.successEvidence,
      workItems: [...(workByMilestone.get(milestone.id) ?? [])].sort((left, right) =>
        (right.startPeriod ?? right.duePeriod ?? 0) - (left.startPeriod ?? left.duePeriod ?? 0) || left.id.localeCompare(right.id)
      )
    }));
    const workItemIds = new Set(route.workItems.map((item) => item.id));
    const evidenceIds = new Set(route.evidenceNeeds.map((item) => item.id));
    const checks = routeChecks(world, route.routeId, workItemIds, evidenceIds);
    const stopConditions = route.stopLosses.map((item) => ({
      ...item,
      monitoringStatus: checks.find((check) =>
        check.kind === "stop_loss" &&
        (check.routeIds.includes(route.routeId) || check.taskIds.some((id) => item.affectedWorkItemIds.includes(id)))
      )?.status
    }));
    const posture = currentPosture(
      feasibility === "feasible",
      recommendedRouteId === plan.routeId,
      sensitive,
      backwardsPhases.flatMap((phase) => phase.workItems),
      checks
    );
    const evidenceGates = route.evidenceNeeds.map((item) => ({ ...item }));
    return {
      routeId: plan.routeId,
      label: routeLabel(world, plan.routeId),
      feasibility,
      decisionPosition: feasibility === "infeasible"
        ? "infeasible"
        : recommendedRouteId === plan.routeId
          ? "recommended_by_confirmed_rule"
          : "feasible_alternative",
      currentPosture: posture.posture,
      postureReason: posture.reason,
      backwardsPhases,
      commitmentLadder: commitmentLadder(posture.posture, backwardsPhases, evidenceGates, stopConditions, checks, feasibility),
      evidenceGates,
      risks: route.risks.map((item) => ({ ...item })),
      stopConditions,
      monitoringChecks: checks.map((check) => ({
        id: check.id,
        kind: check.kind,
        label: check.label,
        condition: check.condition,
        status: check.status,
        dueAt: check.dueAt,
        taskIds: [...check.taskIds],
        evidenceIds: [...check.evidenceIds]
      })),
      hardConstraintFailures: [...plan.hardConstraintFailures]
    };
  });
  return {
    contractVersion: "1.0",
    caseId: world.case.id,
    goal: world.case.userGoal,
    generatedAt: run.createdAt,
    source: {
      computationRunId: run.id,
      requestHash: result.requestHash,
      worldVersionId: run.provenance.find((item) => item.startsWith("world-version:"))?.slice("world-version:".length)
    },
    semantics: "approved deterministic operating view; contains no inferred outcome probabilities",
    periodLabel: request.periodLabel,
    decision: {
      rule: result.comparison.decisionRule,
      recommendationStatus: result.comparison.recommendationStatus,
      recommendedRouteId,
      sensitivityWinners: [...result.comparison.sensitivityWinners]
    },
    routes
  };
}
