import type { PlanningWorld } from "../domain/schema.js";
import { validatePlanningWorld } from "../domain/validation.js";
import { kernelContracts, type KernelDiagnostic } from "./contracts.js";

export type EnsembleMethodResult = {
  method: string;
  status: "completed" | "failed" | "skipped";
  output?: Record<string, unknown>;
  warnings: string[];
};

export type EnsembleReport = {
  recommendation: string;
  decisionRule: string;
  methodResults: EnsembleMethodResult[];
  kernelDiagnostics: KernelDiagnostic[];
  warnings: string[];
};

function runBoundary(method: string, fn: () => Record<string, unknown>): EnsembleMethodResult {
  try {
    return { method, status: "completed", output: fn(), warnings: [] };
  } catch (error) {
    return {
      method,
      status: "failed",
      warnings: [error instanceof Error ? error.message : "unknown method failure"]
    };
  }
}

export function runComputationEnsemble(world: PlanningWorld): EnsembleReport {
  const validation = validatePlanningWorld(world);
  if (!validation.ok) {
    return {
      recommendation: "fail closed until schema validation passes",
      decisionRule: "validation gate before computation",
      methodResults: [{ method: "schema_validation", status: "failed", warnings: validation.errors }],
      kernelDiagnostics: kernelContracts.map((contract) => contract.run(world)),
      warnings: validation.errors
    };
  }

  const methodResults: EnsembleMethodResult[] = [
    runBoundary("route_risk_evidence_scoring", () => ({
      scores: world.routes.map((route) => ({
        routeId: route.id,
        score: route.utility.expectedUtility - route.downsideExposure + route.valueOfInformation,
        semantics: "decision-analysis score, not probability"
      }))
    })),
    runBoundary("symbolic_graph_checks", () => ({
      unsupportedTasks: world.tasks.filter((task) => !world.graph.edges.some((edge) => edge.fromNodeId === task.id)).map((task) => task.id)
    })),
    runBoundary("model_diagnostic_pass", () => ({
      uncertaintyAction: world.evidence.length === 0 ? "widen uncertainty and request evidence" : "evidence present"
    })),
    runBoundary("assistant_proposal_boundary", () => ({
      status: "available through explicit preview and exact-hash review",
      defaultExecution: "deterministic local fallback",
      privacy: "no provider call is made by this ensemble"
    }))
  ];

  const best = world.routes
    .map((route) => ({ route, score: route.utility.expectedUtility - route.downsideExposure + route.valueOfInformation }))
    .sort((a, b) => b.score - a.score)[0];

  return {
    recommendation: best ? `Current recommendation by declared utility/risk/VOI rule: ${best.route.id}` : "no route available",
    decisionRule: "maximize expected utility minus downside exposure plus capped value of information; do not maximize route probability alone",
    methodResults,
    kernelDiagnostics: kernelContracts.map((contract) => contract.run(world)),
    warnings: [...validation.warnings, "Monte Carlo and solver are available through the Python engine protocol; this in-process report keeps method outputs separate."]
  };
}
