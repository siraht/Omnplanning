import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { validatePlanningWorld } from "./domain/validation.js";
import type { PlanningWorld } from "./domain/schema.js";
import { EngineClient } from "./engine/client.js";
import type { PlanningRepository } from "./storage/repository.js";

export type DiagnosticCheck = {
  id: string;
  status: "pass" | "warn" | "fail";
  message: string;
  hint?: string;
  details?: Record<string, unknown>;
};

type QueuedAction = Record<string, unknown> & { id: string; executionStatus: string };

function actionQueue(world: PlanningWorld): QueuedAction[] {
  return world.tasks
    .map((task): QueuedAction => ({
      id: task.id,
      title: task.label,
      status: task.status,
      layer: task.layer,
      type: task.type,
      supports: world.graph.edges.filter((edge) => edge.fromNodeId === task.id).map((edge) => edge.toNodeId),
      executionStatus: task.execution?.status ?? "untracked",
      rationale: task.execution?.rationale
    }))
    .filter((task) => task.executionStatus !== "completed" && task.executionStatus !== "cancelled")
    .sort((left, right) => {
      const rank = (value: unknown): number => value === "blocked" ? 0 : value === "in_progress" ? 1 : value === "queued" ? 2 : 3;
      return rank(left.executionStatus) - rank(right.executionStatus) || String(left.id).localeCompare(String(right.id));
    });
}

/** Produces a compact, deterministic list of cases suitable for shell automation. */
export function listWorkspaceCases(repository: PlanningRepository): Record<string, unknown> {
  const cases = repository.listCases();
  return {
    schemaVersion: 1,
    count: cases.length,
    cases
  };
}

/** Produces a bounded case summary or the complete validated world on request. */
export function showCase(repository: PlanningRepository, caseId: string, full = false): Record<string, unknown> {
  const world = repository.getWorld(caseId);
  if (!world) throw new Error(`case not found: ${caseId}`);
  const validation = validatePlanningWorld(world);
  if (full) return { schemaVersion: 1, caseId, validation, world };
  return {
    schemaVersion: 1,
    caseId,
    goal: world.case.userGoal,
    status: world.case.status,
    horizon: world.case.horizon,
    domainTags: world.case.domainTags,
    targetOutcome: world.outcome.targetOutcome,
    minimumAcceptableResult: world.outcome.minimumAcceptableResult,
    counts: {
      routes: world.routes.length,
      tasks: world.tasks.length,
      decisions: world.decisions.length,
      evidence: world.evidence.length,
      reinterviewPrompts: world.reinterviewQueue.length,
      monitoringChecks: world.monitoring.checks.length,
      versions: world.planVersions.length,
      computations: world.computationRuns.length
    },
    currentVersion: world.planVersions.at(-1),
    validation
  };
}

/** Builds the one-call operational view a human or agent needs before acting. */
export function caseStatus(repository: PlanningRepository, caseId: string): Record<string, unknown> {
  const world = repository.getWorld(caseId);
  if (!world) throw new Error(`case not found: ${caseId}`);
  const actions = actionQueue(world);
  const blockers = world.graph.nodes
    .filter((node) => node.status === "unknown" || node.status === "review_needed" || node.execution?.status === "blocked")
    .map((node) => ({ id: node.id, label: node.label, status: node.status, executionStatus: node.execution?.status }));
  const evidenceReview = world.evidence
    .filter((record) => record.reviewStatus === "review_needed")
    .map((record) => ({ id: record.id, observation: record.observation, reliability: record.reliability, freshness: record.freshness }));
  const reinterview = world.reinterviewQueue
    .filter((prompt) => prompt.status === "pending")
    .sort((left, right) => {
      const rank = (value: "low" | "medium" | "high"): number => value === "high" ? 0 : value === "medium" ? 1 : 2;
      return rank(left.urgency) - rank(right.urgency) || rank(left.expectedDecisionImpact) - rank(right.expectedDecisionImpact) || left.id.localeCompare(right.id);
    })
    .map((prompt) => ({
      id: prompt.id,
      question: prompt.question,
      reason: prompt.reason,
      urgency: prompt.urgency,
      expectedDecisionImpact: prompt.expectedDecisionImpact
    }));
  const monitoringAlerts = world.monitoring.checks
    .filter((check) => check.status === "triggered" || check.status === "overdue")
    .map((check) => ({ id: check.id, label: check.label, kind: check.kind, status: check.status, reason: check.statusReason }));
  return {
    schemaVersion: 1,
    caseId,
    goal: world.case.userGoal,
    status: world.case.status,
    attention: {
      level: monitoringAlerts.some((alert) => alert.status === "triggered") || actions.some((action) => action.executionStatus === "blocked")
        ? "urgent"
        : reinterview.some((prompt) => prompt.urgency === "high") || blockers.length || evidenceReview.length
          ? "review"
          : actions.length
            ? "ready"
            : "clear",
      monitoringAlerts,
      blockers,
      evidenceReview,
      reinterview
    },
    nextActions: actions,
    routes: world.routes.map((route) => ({
      id: route.id,
      narrative: route.pathNarrative,
      probability: route.outcomeProbabilityAssessment,
      utility: route.utility,
      robustness: route.robustness,
      regret: route.regret,
      valueOfInformation: route.valueOfInformation
    })),
    currentVersion: world.planVersions.at(-1),
    boundaries: {
      assumptions: [...new Set(world.routes.flatMap((route) => route.outcomeProbabilityAssessment.assumptionSet))],
      escalationTriggers: world.domainSafetyProfile?.escalationTriggers ?? [],
      nonProfessionalBoundaryText: world.domainSafetyProfile?.nonProfessionalBoundaryText
    }
  };
}

/** Ranks every case by immediate attention need without changing persisted state. */
export function triageWorkspace(repository: PlanningRepository, selectedCaseId?: string): Record<string, unknown> {
  const cases = selectedCaseId
    ? repository.listCases().filter((candidate) => candidate.id === selectedCaseId)
    : repository.listCases();
  if (selectedCaseId && cases.length === 0) throw new Error(`case not found: ${selectedCaseId}`);
  const queue = cases.map((summary) => {
    const status = caseStatus(repository, summary.id) as {
      attention: { level: "urgent" | "review" | "ready" | "clear"; monitoringAlerts: unknown[]; blockers: unknown[]; evidenceReview: unknown[]; reinterview: unknown[] };
      nextActions: unknown[];
    };
    return {
      caseId: summary.id,
      goal: summary.userGoal,
      caseStatus: summary.status,
      attention: status.attention.level,
      counts: {
        alerts: status.attention.monitoringAlerts.length,
        blockers: status.attention.blockers.length,
        evidenceToReview: status.attention.evidenceReview.length,
        questions: status.attention.reinterview.length,
        nextActions: status.nextActions.length
      },
      nextAction: status.nextActions[0]
    };
  });
  const rank = { urgent: 0, review: 1, ready: 2, clear: 3 } as const;
  queue.sort((left, right) => rank[left.attention] - rank[right.attention] || left.caseId.localeCompare(right.caseId));
  return {
    schemaVersion: 1,
    scope: selectedCaseId ? "case" : "workspace",
    count: queue.length,
    summary: {
      urgent: queue.filter((item) => item.attention === "urgent").length,
      review: queue.filter((item) => item.attention === "review").length,
      ready: queue.filter((item) => item.attention === "ready").length,
      clear: queue.filter((item) => item.attention === "clear").length
    },
    queue
  };
}

/** Performs read-only runtime, storage, and local-engine diagnostics with repair hints. */
export async function diagnoseInstallation(options: { dbPath: string; skipEngine?: boolean }): Promise<Record<string, unknown>> {
  const checks: DiagnosticCheck[] = [];
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push(nodeMajor >= 24
    ? { id: "node_runtime", status: "pass", message: `Node ${process.versions.node} satisfies the supported runtime.` }
    : { id: "node_runtime", status: "fail", message: `Node ${process.versions.node} is unsupported.`, hint: "Install Node 24 or newer." });

  if (options.dbPath === ":memory:") {
    checks.push({ id: "database", status: "warn", message: "The diagnostic was pointed at an ephemeral in-memory database.", hint: "Pass --db with the persisted workspace path to verify storage." });
  } else if (!existsSync(options.dbPath)) {
    checks.push({ id: "database", status: "warn", message: `No database exists at ${resolve(options.dbPath)}.`, hint: "Create a case with 'omnplan-v2 new' or pass the correct --db path." });
  } else {
    try {
      const database = new Database(options.dbPath, { readonly: true, fileMustExist: true });
      try {
        const integrity = String(database.pragma("integrity_check", { simple: true }));
        const table = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'planning_cases'").get();
        const caseCount = table ? Number((database.prepare("SELECT COUNT(*) AS count FROM planning_cases").get() as { count: number }).count) : 0;
        checks.push(integrity === "ok" && table
          ? { id: "database", status: "pass", message: "SQLite integrity and schema checks passed.", details: { path: resolve(options.dbPath), caseCount } }
          : { id: "database", status: "fail", message: `SQLite check failed: ${integrity}.`, hint: "Restore a verified backup into a new database path." });
      } finally {
        database.close();
      }
    } catch (error) {
      checks.push({ id: "database", status: "fail", message: error instanceof Error ? error.message : "Database diagnostic failed.", hint: "Check the path, permissions, and backup integrity." });
    }
  }

  if (options.skipEngine) {
    checks.push({ id: "computation_engine", status: "warn", message: "Local computation-engine check was skipped by request.", hint: "Run doctor again without --skip-engine before relying on engine-backed scoring." });
  } else {
    const engine = new EngineClient();
    try {
      const ping = await engine.ping();
      checks.push(ping.error
        ? { id: "computation_engine", status: "fail", message: ping.error.message, hint: "Set OMNPLANNING_ENGINE_PYTHON to a Python 3.11+ executable with the packaged engine available.", details: { code: ping.error.code } }
        : { id: "computation_engine", status: "pass", message: "The local computation engine protocol is compatible.", details: ping.result });
    } catch (error) {
      checks.push({ id: "computation_engine", status: "fail", message: error instanceof Error ? error.message : "Engine diagnostic failed.", hint: "Verify Python 3.11+ and the packaged engine files." });
    } finally {
      await engine.stop();
    }
  }

  return {
    schemaVersion: 1,
    ok: checks.every((check) => check.status !== "fail"),
    status: checks.some((check) => check.status === "fail") ? "failed" : checks.some((check) => check.status === "warn") ? "degraded" : "healthy",
    checks
  };
}
