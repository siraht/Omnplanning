import type { PlanningWorld } from "../domain/schema.js";

export type KernelStatus = "completed" | "skipped" | "failed";

export type KernelDiagnostic = {
  kernelName: string;
  phase: "phase1" | "phase2" | "phase3_deferred";
  status: KernelStatus;
  targetQuestion: string;
  assumptionsRequired: string[];
  output?: Record<string, unknown>;
  warnings: string[];
};

export type MathematicalKernelContract = {
  kernelName: string;
  phase: KernelDiagnostic["phase"];
  targetQuestion: string;
  inputRequirements: string[];
  assumptions: string[];
  outputContract: string;
  guaranteeStatus: "exact" | "approximation" | "diagnostic" | "deferred";
  failureModes: string[];
  canRun(world: PlanningWorld): { ok: boolean; missing: string[] };
  run(world: PlanningWorld): KernelDiagnostic;
};

export const kernelContracts: MathematicalKernelContract[] = [
  {
    kernelName: "distributionally_robust_route_scoring",
    phase: "phase2",
    targetQuestion: "Does a route remain acceptable under nearby plausible scenario-sample distributions?",
    inputRequirements: ["comparable scenario samples", "loss variable", "tail level", "ambiguity-radius rule"],
    assumptions: ["scenario samples are comparable", "loss sign convention is declared", "ambiguity set is justified"],
    outputContract: "nominal utility, CVaR, robust lower bound, radius sensitivity, or skip diagnostic",
    guaranteeStatus: "approximation",
    failureModes: ["heterogeneous evidence ledger", "unsupported ambiguity radius", "missing loss variable"],
    canRun: () => ({ ok: false, missing: ["typed robust_route_scoring request with comparable loss samples is required"] }),
    run: () => ({ kernelName: "distributionally_robust_route_scoring", phase: "phase2", status: "skipped", targetQuestion: kernelContracts[0].targetQuestion, assumptionsRequired: kernelContracts[0].assumptions, warnings: ["PlanningWorld evidence is not treated as a scenario sample. Use the typed preview kernel."] })
  },
  {
    kernelName: "stochastic_viability_guardrails",
    phase: "phase2",
    targetQuestion: "Can the plan stay inside hard constraints and chance constraints over time?",
    inputRequirements: ["state variables", "safe set", "control/action set", "transition assumptions"],
    assumptions: ["safe set is declared", "dynamics are explicit", "chance threshold is user-approved"],
    outputContract: "deterministic feasible set, chance-constrained viability estimate, or skip diagnostic",
    guaranteeStatus: "diagnostic",
    failureModes: ["underspecified safe set", "missing dynamics", "unapproved risk threshold"],
    canRun: () => ({ ok: false, missing: ["typed finite_state_viability request with states, controls, safe set, and transitions is required"] }),
    run: () => ({ kernelName: "stochastic_viability_guardrails", phase: "phase2", status: "skipped", targetQuestion: kernelContracts[1].targetQuestion, assumptionsRequired: kernelContracts[1].assumptions, warnings: ["Descriptive constraints are not dynamics. Use the typed preview kernel."] })
  },
  {
    kernelName: "adaptive_evidence_selection",
    phase: "phase2",
    targetQuestion: "Which next evidence item has the highest expected decision impact after cost, delay, and risk?",
    inputRequirements: ["candidate evidence items", "cost model", "decision-impact model"],
    assumptions: ["monotone net marginal value", "adaptive-submodularity conditions", "budget declared"],
    outputContract: "guaranteed greedy ranking or heuristic ranking with violated assumptions",
    guaranteeStatus: "approximation",
    failureModes: ["missing cost model", "non-monotone value model", "no candidate evidence items"],
    canRun: () => ({ ok: false, missing: ["typed evidence_selection request with costs, delays, risks, factors, and budget is required"] }),
    run: () => ({ kernelName: "adaptive_evidence_selection", phase: "phase2", status: "skipped", targetQuestion: kernelContracts[2].targetQuestion, assumptionsRequired: kernelContracts[2].assumptions, warnings: ["Reinterview prompts alone do not establish a value/cost model. Use the typed preview kernel."] })
  },
  ...[
    "online_portfolio_updates",
    "anytime_valid_monitoring",
    "sheaf_view_consistency",
    "optimal_transport_route_generation",
    "formal_causal_identification",
    "max_plus_scheduling"
  ].map((kernelName): MathematicalKernelContract => ({
    kernelName,
    phase: "phase3_deferred",
    targetQuestion: "Deferred Phase 3+ kernel with contract placeholder.",
    inputRequirements: ["Phase 3 implementation gate"],
    assumptions: ["core loop has been proven in real use"],
    outputContract: "explicit deferred/skipped diagnostic",
    guaranteeStatus: "deferred",
    failureModes: ["not implemented in Phase 0/1"],
    canRun: () => ({ ok: false, missing: ["deferred to Phase 3+"] }),
    run: () => ({
      kernelName,
      phase: "phase3_deferred",
      status: "skipped",
      targetQuestion: "Deferred Phase 3+ kernel with contract placeholder.",
      assumptionsRequired: ["core loop has been proven in real use"],
      warnings: ["deferred to Phase 3+"]
    })
  }))
];
