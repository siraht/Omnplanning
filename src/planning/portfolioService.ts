import { hashJson } from "../domain/validation.js";
import type { PlanningWorld } from "../domain/schema.js";
import type {
  PlanningRepository,
  PortfolioMemberSnapshot,
  StoredPlanningPortfolio,
  StoredPortfolioVersion
} from "../storage/repository.js";
import {
  analyzePlanningPortfolio,
  planningPortfolioRequestSchema,
  type PlanningPortfolioAnalysis,
  type PlanningPortfolioRequest
} from "./portfolio.js";

export type PlanningPortfolioPreview = {
  contractVersion: "1.0";
  portfolioId: string;
  committed: false;
  request: PlanningPortfolioRequest;
  analysis: PlanningPortfolioAnalysis;
  memberSnapshots: PortfolioMemberSnapshot[];
  previewHash: string;
  approvalBoundary: string;
};

export type PortfolioCalendarItem = {
  caseId: string;
  caseLabel: string;
  routeId: string;
  routeLabel: string;
  resourceId: string;
  period: number;
  demand: number;
};

export type PortfolioNextAction = {
  caseId: string;
  caseLabel: string;
  taskId: string;
  title: string;
  executionStatus: string;
  rationale?: string;
};

export type PortfolioTimelineItem = {
  caseId: string;
  caseLabel: string;
  routeId: string;
  routeLabel: string;
  startPeriod: number;
  endPeriod: number;
  deadlinePeriod: number | null;
  startsAfter: Array<{ caseId: string; routeId: string }>;
};

export type PortfolioVersionSummary = {
  id: string;
  parentVersionId: string | null;
  createdAt: string;
  changeSummary: string;
  requestHash: string;
  analysisHash: string;
  selections: Record<string, string | null>;
};

export type PlanningPortfolioInspection = {
  contractVersion: "1.0";
  status: "draft" | "approved" | "stale";
  stored: StoredPlanningPortfolio;
  approvedVersion: StoredPortfolioVersion | null;
  currentMemberSnapshots: PortfolioMemberSnapshot[];
  changedCases: Array<{ caseId: string; approvedVersionId: string | null; currentVersionId: string | null }>;
  focusSet: Record<string, string | null>;
  governance: PlanningPortfolioRequest["program"] | null;
  goals: PlanningPortfolioRequest["goals"];
  calendar: PortfolioCalendarItem[];
  timeline: PortfolioTimelineItem[];
  nextActions: PortfolioNextAction[];
  versionHistory: PortfolioVersionSummary[];
};

function memberSnapshotChanges(approved: PortfolioMemberSnapshot[], current: PortfolioMemberSnapshot[]) {
  const approvedByCase = new Map(approved.map((snapshot) => [snapshot.caseId, snapshot]));
  return current.flatMap((snapshot) => {
    const baseline = approvedByCase.get(snapshot.caseId);
    return baseline?.caseSnapshotHash === snapshot.caseSnapshotHash ? [] : [{
      caseId: snapshot.caseId,
      approvedVersionId: baseline?.caseVersionId ?? null,
      currentVersionId: snapshot.caseVersionId
    }];
  });
}

function assertRoutesBelongToCases(repository: PlanningRepository, request: PlanningPortfolioRequest): Map<string, PlanningWorld> {
  const worlds = new Map<string, PlanningWorld>();
  for (const member of request.cases) {
    const world = repository.getWorld(member.caseId);
    if (!world) throw new Error(`portfolio member case not found: ${member.caseId}`);
    worlds.set(member.caseId, world);
    const routeIds = new Set(world.routes.map((route) => route.id));
    for (const route of member.routes) if (!routeIds.has(route.id)) {
      throw new Error(`portfolio route ${member.caseId}:${route.id} does not exist in the current case world`);
    }
  }
  return worlds;
}

/** Analyze a portfolio against exact current case versions without saving or approving it. */
export function previewPlanningPortfolio(repository: PlanningRepository, input: unknown): PlanningPortfolioPreview {
  const request = planningPortfolioRequestSchema.parse(input);
  assertRoutesBelongToCases(repository, request);
  const memberSnapshots = repository.currentPortfolioMemberSnapshots(request);
  const analysis = analyzePlanningPortfolio(request);
  const previewHash = hashJson({ requestHash: analysis.requestHash, analysisHash: hashJson(analysis), memberSnapshots });
  return {
    contractVersion: "1.0",
    portfolioId: request.portfolioId,
    committed: false,
    request,
    analysis,
    memberSnapshots,
    previewHash,
    approvalBoundary: "This preview does not change any case. Approval binds the exact request, recommendation, and current member-case snapshots into a new portfolio version."
  };
}

/** Recompute an exact preview and append an approved portfolio version only when its hash is unchanged. */
export function approvePlanningPortfolio(
  repository: PlanningRepository,
  input: unknown,
  expectedPreviewHash: string,
  changeSummary: string,
  actorSource: Record<string, unknown>,
  now = new Date()
): StoredPortfolioVersion {
  const request = planningPortfolioRequestSchema.parse(input);
  const stored = repository.getPortfolio(request.portfolioId);
  if (!stored) throw new Error(`portfolio draft not found: ${request.portfolioId}`);
  const preview = previewPlanningPortfolio(repository, request);
  if (preview.previewHash !== expectedPreviewHash) throw new Error("portfolio preview is stale or belongs to a different request");
  return repository.approvePortfolio(request, preview.analysis, preview.memberSnapshots, preview.previewHash, changeSummary, actorSource, now);
}

/** Build the portfolio cockpit from persisted history and current independent case states. */
export function inspectPlanningPortfolio(repository: PlanningRepository, portfolioId: string): PlanningPortfolioInspection {
  const stored = repository.getPortfolio(portfolioId);
  if (!stored) throw new Error(`portfolio not found: ${portfolioId}`);
  const currentMemberSnapshots = repository.currentPortfolioMemberSnapshots(stored.request);
  const approvedVersion = stored.currentVersionId ? repository.getPortfolioVersion(portfolioId, stored.currentVersionId) ?? null : null;
  const changedCases = approvedVersion ? memberSnapshotChanges(approvedVersion.memberSnapshots, currentMemberSnapshots) : [];
  const status = stored.status === "draft" ? "draft" : changedCases.length ? "stale" : "approved";
  const focusSet = approvedVersion?.analysis.selected?.selections ?? {};
  const worlds = new Map(stored.request.cases.map((member) => [member.caseId, repository.getWorld(member.caseId)!]));
  const calendar = stored.request.cases.flatMap((member): PortfolioCalendarItem[] => {
    const routeId = focusSet[member.caseId];
    const route = routeId ? member.routes.find((candidate) => candidate.id === routeId) : undefined;
    if (!route) return [];
    return Object.entries(route.resourceDemandByPeriod).flatMap(([resourceId, periods]) => Object.entries(periods).map(([period, demand]) => ({
      caseId: member.caseId,
      caseLabel: member.label,
      routeId: route.id,
      routeLabel: route.label,
      resourceId,
      period: Number(period),
      demand
    })));
  }).sort((left, right) => left.period - right.period || left.resourceId.localeCompare(right.resourceId) || left.caseId.localeCompare(right.caseId));
  const timeline = stored.request.cases.flatMap((member): PortfolioTimelineItem[] => {
    const routeId = focusSet[member.caseId];
    const route = routeId ? member.routes.find((candidate) => candidate.id === routeId) : undefined;
    if (!route?.schedule) return [];
    return [{
      caseId: member.caseId,
      caseLabel: member.label,
      routeId: route.id,
      routeLabel: route.label,
      startPeriod: route.schedule.startPeriod,
      endPeriod: route.schedule.endPeriod,
      deadlinePeriod: route.schedule.deadlinePeriod ?? null,
      startsAfter: route.schedule.startsAfter
    }];
  }).sort((left, right) => left.startPeriod - right.startPeriod || left.endPeriod - right.endPeriod || left.caseId.localeCompare(right.caseId));
  const nextActions = stored.request.cases.flatMap((member): PortfolioNextAction[] => {
    if (!focusSet[member.caseId]) return [];
    const world = worlds.get(member.caseId)!;
    return world.tasks.filter((task) => task.execution?.status !== "completed" && task.execution?.status !== "cancelled").map((task) => ({
      caseId: member.caseId,
      caseLabel: member.label,
      taskId: task.id,
      title: task.label,
      executionStatus: task.execution?.status ?? "untracked",
      rationale: task.execution?.rationale
    }));
  }).sort((left, right) => {
    const rank = (status: string) => status === "blocked" ? 0 : status === "in_progress" ? 1 : status === "queued" ? 2 : 3;
    return rank(left.executionStatus) - rank(right.executionStatus) || left.caseId.localeCompare(right.caseId) || left.taskId.localeCompare(right.taskId);
  });
  const versionHistory = repository.listPortfolioVersions(portfolioId).map((version) => ({
    id: version.id,
    parentVersionId: version.parentVersionId,
    createdAt: version.createdAt,
    changeSummary: version.changeSummary,
    requestHash: version.requestHash,
    analysisHash: version.analysisHash,
    selections: version.analysis.selected?.selections ?? {}
  })).reverse();
  return {
    contractVersion: "1.0",
    status,
    stored,
    approvedVersion,
    currentMemberSnapshots,
    changedCases,
    focusSet,
    governance: stored.request.program ?? null,
    goals: stored.request.goals,
    calendar,
    timeline,
    nextActions,
    versionHistory
  };
}

/** Copy an immutable historical portfolio request into the editable draft without re-approving it. */
export function restorePortfolioVersionToDraft(
  repository: PlanningRepository,
  portfolioId: string,
  versionId: string,
  actorSource: Record<string, unknown>,
  now = new Date()
): StoredPlanningPortfolio {
  const version = repository.getPortfolioVersion(portfolioId, versionId);
  if (!version) throw new Error(`portfolio version not found: ${versionId}`);
  return repository.savePortfolioDraft(version.request, actorSource, now);
}
