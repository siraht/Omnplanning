import { describe, expect, it } from "vitest";
import { runKernelPreview } from "../src/computation/kernels.js";

describe("contract-gated analysis kernels", () => {
  it("computes empirical loss summaries and conservative radius sensitivity without probability claims", () => {
    const result = runKernelPreview({
      contractVersion: "1.0",
      kernel: "robust_route_scoring",
      sampleSetId: "comparable-pilot-losses-v1",
      lossSemantics: "days late against the same accepted delivery rule",
      tailAlpha: 0.8,
      ambiguityRadii: [0, 0.1],
      lossLipschitzConstant: 2,
      comparability: {
        sameResolutionRule: true,
        sameHorizon: true,
        sampleUnit: "pilot cohort",
        samplingProcess: "five comparable historical cohorts per route policy",
        iidLikeDeclared: true,
        radiusRule: "0.1 equals the declared maximum cohort-shift tolerance"
      },
      routes: [
        { routeId: "route-a", lossSamples: [1, 2, 3, 4, 5] },
        { routeId: "route-b", lossSamples: [2, 3, 4, 5, 6] }
      ]
    });
    if (result.kernel !== "robust_route_scoring") throw new Error("unexpected kernel result");
    expect(result).toMatchObject({ status: "completed", recommendedRouteId: "route-a" });
    expect(result.routes[0]).toMatchObject({ routeId: "route-a", empiricalMeanLoss: 3, empiricalCvarLoss: 5, conservativeLossAtMaxRadius: 6 });
    expect(result.semantics).toContain("never probabilities");
    expect(result.guarantee).toContain("not an exact distributional optimizer");
  });

  it("rejects heterogeneous route samples rather than laundering evidence into a robust score", () => {
    expect(() => runKernelPreview({
      contractVersion: "1.0", kernel: "robust_route_scoring", sampleSetId: "mixed", lossSemantics: "loss",
      tailAlpha: 0.9, ambiguityRadii: [0.1], lossLipschitzConstant: 1,
      comparability: { sameResolutionRule: true, sameHorizon: true, sampleUnit: "case", samplingProcess: "declared", iidLikeDeclared: true, radiusRule: "declared" },
      routes: [{ routeId: "a", lossSamples: [1, 2, 3, 4, 5] }, { routeId: "b", lossSamples: [1, 2, 3, 4, 5, 6] }]
    })).toThrow("comparable route samples must have equal counts");
  });

  it("solves finite-horizon robust viability exactly for declared nondeterministic transitions", () => {
    const result = runKernelPreview({
      contractVersion: "1.0",
      kernel: "finite_state_viability",
      mode: "robust_nondeterministic",
      horizonSteps: 2,
      initialStateId: "strained",
      states: [{ id: "stable", label: "Stable" }, { id: "strained", label: "Strained" }, { id: "failed", label: "Failed" }],
      safeStateIds: ["stable", "strained"],
      controls: [{ id: "stabilize", label: "Stabilize" }, { id: "risk", label: "Risk" }],
      transitions: [
        { fromStateId: "stable", controlId: "stabilize", toStateId: "stable" },
        { fromStateId: "strained", controlId: "stabilize", toStateId: "stable" },
        { fromStateId: "stable", controlId: "risk", toStateId: "failed" },
        { fromStateId: "strained", controlId: "risk", toStateId: "failed" }
      ]
    });
    expect(result).toMatchObject({ mode: "robust_nondeterministic", initialStateViable: true });
    expect(result.guarantee).toContain("Exact finite-horizon backward viability");
  });

  it("uses chance thresholds only with confirmed normalized transition probabilities", () => {
    const result = runKernelPreview({
      contractVersion: "1.0", kernel: "finite_state_viability", mode: "chance_constrained", horizonSteps: 2,
      initialStateId: "safe", states: [{ id: "safe", label: "Safe" }, { id: "failed", label: "Failed" }], safeStateIds: ["safe"],
      controls: [{ id: "continue", label: "Continue" }], chanceThreshold: 0.7, chanceThresholdConfirmed: true,
      transitions: [
        { fromStateId: "safe", controlId: "continue", toStateId: "safe", probability: 0.8 },
        { fromStateId: "safe", controlId: "continue", toStateId: "failed", probability: 0.2 }
      ]
    });
    if (result.kernel !== "finite_state_viability" || result.mode !== "chance_constrained") throw new Error("unexpected kernel result");
    expect(result).toMatchObject({ initialStateViable: false, chanceThreshold: 0.7 });
    expect(result.initialSafeProbability).toBeCloseTo(0.64);
    expect(() => runKernelPreview({
      contractVersion: "1.0", kernel: "finite_state_viability", mode: "chance_constrained", horizonSteps: 1,
      initialStateId: "safe", states: [{ id: "safe", label: "Safe" }], safeStateIds: ["safe"], controls: [{ id: "stay", label: "Stay" }],
      chanceThreshold: 0.8, chanceThresholdConfirmed: false,
      transitions: [{ fromStateId: "safe", controlId: "stay", toStateId: "safe", probability: 1 }]
    })).toThrow("user-confirmed threshold");
  });

  it("claims the coverage guarantee only when every validated condition holds", () => {
    const guaranteed = runKernelPreview({
      contractVersion: "1.0", kernel: "evidence_selection", budget: 2, delayPenaltyPerDay: 0,
      decisionFactors: [{ id: "demand", value: 8 }, { id: "price", value: 5 }, { id: "delivery", value: 3 }],
      candidates: [
        { id: "interviews", label: "Interview buyers", cost: 1, delayDays: 2, riskPenalty: 0, coversFactorIds: ["demand", "price"] },
        { id: "pilot", label: "Run delivery pilot", cost: 1, delayDays: 5, riskPenalty: 0, coversFactorIds: ["delivery", "demand"] },
        { id: "survey", label: "Run survey", cost: 1, delayDays: 1, riskPenalty: 0, coversFactorIds: ["demand"] }
      ],
      guaranteeAssumptions: { coverageValueIsMonotone: true, coverageValueIsSubmodular: true, unitCosts: true, verifiedAgainstDeclaredFactors: true }
    });
    if (guaranteed.kernel !== "evidence_selection") throw new Error("unexpected kernel result");
    expect(guaranteed).toMatchObject({
      guaranteeStatus: "greedy_1_minus_1_over_e_for_declared_coverage_objective",
      selectedCandidateIds: ["interviews", "pilot"],
      baseline: { method: "input_order_first_feasible" }
    });

    const heuristic = runKernelPreview({
      contractVersion: "1.0", kernel: "evidence_selection", budget: 2, delayPenaltyPerDay: 1,
      decisionFactors: [{ id: "signal", value: 4 }],
      candidates: [{ id: "test", label: "Test", cost: 1, delayDays: 1, riskPenalty: 0, coversFactorIds: ["signal"] }],
      guaranteeAssumptions: { coverageValueIsMonotone: true, coverageValueIsSubmodular: true, unitCosts: true, verifiedAgainstDeclaredFactors: true }
    });
    if (heuristic.kernel !== "evidence_selection") throw new Error("unexpected kernel result");
    expect(heuristic.guaranteeStatus).toBe("heuristic_no_approximation_claim");
  });
});
