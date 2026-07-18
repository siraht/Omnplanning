import { z } from "zod";
import { hashJson } from "../domain/validation.js";

const nonEmpty = z.string().trim().min(1);

const robustRouteRequestSchema = z.object({
  contractVersion: z.literal("1.0"),
  kernel: z.literal("robust_route_scoring"),
  sampleSetId: nonEmpty,
  lossSemantics: nonEmpty,
  tailAlpha: z.number().gt(0.5).lt(1),
  ambiguityRadii: z.array(z.number().nonnegative()).min(1).max(20),
  lossLipschitzConstant: z.number().positive(),
  comparability: z.object({
    sameResolutionRule: z.literal(true),
    sameHorizon: z.literal(true),
    sampleUnit: nonEmpty,
    samplingProcess: nonEmpty,
    iidLikeDeclared: z.literal(true),
    radiusRule: nonEmpty
  }),
  routes: z.array(z.object({
    routeId: nonEmpty,
    lossSamples: z.array(z.number().finite()).min(5).max(10_000)
  })).min(2).max(50)
}).superRefine((request, context) => {
  const counts = new Set(request.routes.map((route) => route.lossSamples.length));
  if (counts.size !== 1) context.addIssue({ code: "custom", path: ["routes"], message: "comparable route samples must have equal counts" });
  const ids = request.routes.map((route) => route.routeId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", path: ["routes"], message: "route IDs must be unique" });
  if (new Set(request.ambiguityRadii).size !== request.ambiguityRadii.length) context.addIssue({ code: "custom", path: ["ambiguityRadii"], message: "ambiguity radii must be unique" });
});

const viabilityRequestSchema = z.object({
  contractVersion: z.literal("1.0"),
  kernel: z.literal("finite_state_viability"),
  mode: z.enum(["robust_nondeterministic", "chance_constrained"]),
  horizonSteps: z.number().int().positive().max(100),
  initialStateId: nonEmpty,
  states: z.array(z.object({ id: nonEmpty, label: nonEmpty })).min(1).max(500),
  safeStateIds: z.array(nonEmpty).min(1),
  controls: z.array(z.object({ id: nonEmpty, label: nonEmpty })).min(1).max(100),
  transitions: z.array(z.object({
    fromStateId: nonEmpty,
    controlId: nonEmpty,
    toStateId: nonEmpty,
    probability: z.number().min(0).max(1).optional()
  })).min(1).max(50_000),
  chanceThreshold: z.number().min(0).max(1).optional(),
  chanceThresholdConfirmed: z.boolean().optional()
}).superRefine((request, context) => {
  const stateIds = new Set(request.states.map((state) => state.id));
  const controlIds = new Set(request.controls.map((control) => control.id));
  if (!stateIds.has(request.initialStateId)) context.addIssue({ code: "custom", path: ["initialStateId"], message: "initial state is not declared" });
  request.safeStateIds.forEach((id, index) => {
    if (!stateIds.has(id)) context.addIssue({ code: "custom", path: ["safeStateIds", index], message: "safe state is not declared" });
  });
  request.transitions.forEach((transition, index) => {
    if (!stateIds.has(transition.fromStateId) || !stateIds.has(transition.toStateId)) context.addIssue({ code: "custom", path: ["transitions", index], message: "transition references an unknown state" });
    if (!controlIds.has(transition.controlId)) context.addIssue({ code: "custom", path: ["transitions", index, "controlId"], message: "transition references an unknown control" });
  });
  if (request.mode === "chance_constrained") {
    if (request.chanceThreshold === undefined || request.chanceThresholdConfirmed !== true) context.addIssue({ code: "custom", path: ["chanceThreshold"], message: "chance mode requires a user-confirmed threshold" });
    if (request.transitions.some((transition) => transition.probability === undefined)) context.addIssue({ code: "custom", path: ["transitions"], message: "chance mode requires every transition probability" });
    const groups = new Map<string, number>();
    request.transitions.forEach((transition) => {
      const key = `${transition.fromStateId}\u0000${transition.controlId}`;
      groups.set(key, (groups.get(key) ?? 0) + (transition.probability ?? 0));
    });
    for (const [key, total] of groups) {
      if (Math.abs(total - 1) > 1e-9) context.addIssue({ code: "custom", path: ["transitions"], message: `transition probabilities for ${key.replace("\u0000", "/")} sum to ${total}, not 1` });
    }
  } else if (request.transitions.some((transition) => transition.probability !== undefined)) {
    context.addIssue({ code: "custom", path: ["transitions"], message: "robust nondeterministic mode must not attach probabilities" });
  }
});

const evidenceSelectionRequestSchema = z.object({
  contractVersion: z.literal("1.0"),
  kernel: z.literal("evidence_selection"),
  budget: z.number().positive(),
  delayPenaltyPerDay: z.number().nonnegative(),
  decisionFactors: z.array(z.object({ id: nonEmpty, value: z.number().nonnegative() })).min(1).max(200),
  candidates: z.array(z.object({
    id: nonEmpty,
    label: nonEmpty,
    cost: z.number().positive(),
    delayDays: z.number().nonnegative(),
    riskPenalty: z.number().nonnegative(),
    coversFactorIds: z.array(nonEmpty).min(1)
  })).min(1).max(100),
  guaranteeAssumptions: z.object({
    coverageValueIsMonotone: z.boolean(),
    coverageValueIsSubmodular: z.boolean(),
    unitCosts: z.boolean(),
    verifiedAgainstDeclaredFactors: z.boolean()
  })
}).superRefine((request, context) => {
  const factors = new Set(request.decisionFactors.map((factor) => factor.id));
  const factorIds = request.decisionFactors.map((factor) => factor.id);
  if (new Set(factorIds).size !== factorIds.length) context.addIssue({ code: "custom", path: ["decisionFactors"], message: "decision factor IDs must be unique" });
  const candidateIds = request.candidates.map((candidate) => candidate.id);
  if (new Set(candidateIds).size !== candidateIds.length) context.addIssue({ code: "custom", path: ["candidates"], message: "candidate IDs must be unique" });
  request.candidates.forEach((candidate, index) => candidate.coversFactorIds.forEach((factorId) => {
    if (!factors.has(factorId)) context.addIssue({ code: "custom", path: ["candidates", index, "coversFactorIds"], message: `unknown decision factor ${factorId}` });
  }));
  if (request.guaranteeAssumptions.unitCosts) {
    const first = request.candidates[0]?.cost;
    if (request.candidates.some((candidate) => Math.abs(candidate.cost - first) > 1e-9)) context.addIssue({ code: "custom", path: ["candidates"], message: "unit-cost guarantee was declared but candidate costs differ" });
  }
});

export const kernelRequestSchema = z.discriminatedUnion("kernel", [
  robustRouteRequestSchema,
  viabilityRequestSchema,
  evidenceSelectionRequestSchema
]);

export type KernelRequest = z.infer<typeof kernelRequestSchema>;

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function robustRouteScoring(request: z.infer<typeof robustRouteRequestSchema>) {
  const maxRadius = Math.max(...request.ambiguityRadii);
  const routes = request.routes.map((route) => {
    const sortedDescending = [...route.lossSamples].sort((left, right) => right - left);
    const tailCount = Math.max(1, Math.ceil(route.lossSamples.length * (1 - request.tailAlpha)));
    const empiricalMeanLoss = mean(route.lossSamples);
    const empiricalCvarLoss = mean(sortedDescending.slice(0, tailCount));
    const sensitivity = [...request.ambiguityRadii].sort((a, b) => a - b).map((radius) => ({
      radius,
      meanLossUpperBound: empiricalMeanLoss + request.lossLipschitzConstant * radius,
      cvarLossUpperBound: empiricalCvarLoss + (request.lossLipschitzConstant * radius) / (1 - request.tailAlpha)
    }));
    return {
      routeId: route.routeId,
      sampleCount: route.lossSamples.length,
      empiricalMeanLoss,
      empiricalCvarLoss,
      tailSampleCount: tailCount,
      sensitivity,
      conservativeLossAtMaxRadius: sensitivity.find((item) => item.radius === maxRadius)!.cvarLossUpperBound
    };
  });
  const recommendedRouteId = [...routes].sort((left, right) => left.conservativeLossAtMaxRadius - right.conservativeLossAtMaxRadius || left.routeId.localeCompare(right.routeId))[0]?.routeId;
  return {
    contractVersion: "1.0" as const,
    kernel: request.kernel,
    requestHash: hashJson(request),
    status: "completed" as const,
    semantics: `${request.lossSemantics}; lower loss is better; outputs are loss summaries and bounds, never probabilities`,
    guarantee: "Empirical mean/CVaR are exact for the supplied samples. Wasserstein-1 sensitivity uses the declared Lipschitz upper bound; it is conservative and is not an exact distributional optimizer.",
    assumptionsUsed: request.comparability,
    recommendedRouteId,
    routes
  };
}

function transitionsByStateControl(request: z.infer<typeof viabilityRequestSchema>) {
  const grouped = new Map<string, typeof request.transitions>();
  for (const transition of request.transitions) {
    const key = `${transition.fromStateId}\u0000${transition.controlId}`;
    grouped.set(key, [...(grouped.get(key) ?? []), transition]);
  }
  return grouped;
}

function finiteStateViability(request: z.infer<typeof viabilityRequestSchema>) {
  const safe = new Set(request.safeStateIds);
  const grouped = transitionsByStateControl(request);
  if (request.mode === "robust_nondeterministic") {
    const sets: string[][] = [request.safeStateIds.slice().sort()];
    for (let step = 0; step < request.horizonSteps; step += 1) {
      const next = new Set(sets[0]);
      const current = request.states.filter((state) => safe.has(state.id) && request.controls.some((control) => {
        const successors = grouped.get(`${state.id}\u0000${control.id}`) ?? [];
        return successors.length > 0 && successors.every((transition) => next.has(transition.toStateId));
      })).map((state) => state.id).sort();
      sets.unshift(current);
    }
    return {
      contractVersion: "1.0" as const,
      kernel: request.kernel,
      requestHash: hashJson(request),
      status: "completed" as const,
      mode: request.mode,
      guarantee: "Exact finite-horizon backward viability for the declared finite transition relation, treating multiple successors as adversarial nondeterminism.",
      initialStateViable: sets[0].includes(request.initialStateId),
      viableStateIdsByStep: sets
    };
  }
  let values = Object.fromEntries(request.states.map((state) => [state.id, safe.has(state.id) ? 1 : 0]));
  const valuesByStep: Array<Record<string, number>> = [values];
  for (let step = 0; step < request.horizonSteps; step += 1) {
    const nextValues = values;
    values = Object.fromEntries(request.states.map((state) => {
      if (!safe.has(state.id)) return [state.id, 0];
      const controlValues = request.controls.map((control) => (grouped.get(`${state.id}\u0000${control.id}`) ?? [])
        .reduce((sum, transition) => sum + (transition.probability ?? 0) * (nextValues[transition.toStateId] ?? 0), 0));
      return [state.id, Math.max(0, ...controlValues)];
    }));
    valuesByStep.unshift(values);
  }
  return {
    contractVersion: "1.0" as const,
    kernel: request.kernel,
    requestHash: hashJson(request),
    status: "completed" as const,
    mode: request.mode,
    guarantee: "Exact finite-horizon dynamic program for the declared finite transition probabilities and user-confirmed chance threshold.",
    chanceThreshold: request.chanceThreshold!,
    initialSafeProbability: values[request.initialStateId] ?? 0,
    initialStateViable: (values[request.initialStateId] ?? 0) >= request.chanceThreshold!,
    safeProbabilityByStep: valuesByStep
  };
}

function evidenceSelection(request: z.infer<typeof evidenceSelectionRequestSchema>) {
  const factorValue = new Map(request.decisionFactors.map((factor) => [factor.id, factor.value]));
  const guaranteed = request.guaranteeAssumptions.coverageValueIsMonotone
    && request.guaranteeAssumptions.coverageValueIsSubmodular
    && request.guaranteeAssumptions.unitCosts
    && request.guaranteeAssumptions.verifiedAgainstDeclaredFactors
    && request.delayPenaltyPerDay === 0
    && request.candidates.every((candidate) => candidate.riskPenalty === 0);
  const selected: string[] = [];
  const covered = new Set<string>();
  let spent = 0;
  const iterations: Array<Record<string, unknown>> = [];
  while (true) {
    const feasible = request.candidates.filter((candidate) => !selected.includes(candidate.id) && spent + candidate.cost <= request.budget + 1e-9).map((candidate) => {
      const newFactors = candidate.coversFactorIds.filter((id) => !covered.has(id));
      const coverageGain = newFactors.reduce((sum, id) => sum + (factorValue.get(id) ?? 0), 0);
      const adjustedGain = coverageGain - candidate.riskPenalty - request.delayPenaltyPerDay * candidate.delayDays;
      return { candidate, newFactors, coverageGain, adjustedGain, score: guaranteed ? coverageGain : adjustedGain / candidate.cost };
    }).filter((item) => item.adjustedGain > 0);
    if (feasible.length === 0) break;
    feasible.sort((left, right) => right.score - left.score || left.candidate.id.localeCompare(right.candidate.id));
    const chosen = feasible[0];
    selected.push(chosen.candidate.id);
    spent += chosen.candidate.cost;
    chosen.newFactors.forEach((id) => covered.add(id));
    iterations.push({ candidateId: chosen.candidate.id, coverageGain: chosen.coverageGain, adjustedGain: chosen.adjustedGain, cumulativeCost: spent, newlyCoveredFactorIds: chosen.newFactors });
  }
  const baseline: string[] = [];
  let baselineSpent = 0;
  for (const candidate of request.candidates) {
    if (baselineSpent + candidate.cost <= request.budget + 1e-9) {
      baseline.push(candidate.id);
      baselineSpent += candidate.cost;
    }
  }
  return {
    contractVersion: "1.0" as const,
    kernel: request.kernel,
    requestHash: hashJson(request),
    status: "completed" as const,
    guaranteeStatus: guaranteed ? "greedy_1_minus_1_over_e_for_declared_coverage_objective" : "heuristic_no_approximation_claim",
    guarantee: guaranteed
      ? "The standard greedy 1-1/e coverage guarantee applies because monotonicity, submodularity, verified factors, equal costs, and zero delay/risk penalties were all declared and validated."
      : "No approximation guarantee is claimed; adjusted value-per-cost is a transparent heuristic because one or more guarantee conditions are absent.",
    selectedCandidateIds: selected,
    spent,
    coveredFactorIds: [...covered].sort(),
    iterations,
    baseline: { method: "input_order_first_feasible", selectedCandidateIds: baseline, spent: baselineSpent }
  };
}

export function runKernelPreview(rawRequest: unknown) {
  const request = kernelRequestSchema.parse(rawRequest);
  if (request.kernel === "robust_route_scoring") return robustRouteScoring(request);
  if (request.kernel === "finite_state_viability") return finiteStateViability(request);
  return evidenceSelection(request);
}
