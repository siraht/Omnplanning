import { z } from "zod";
import { hashJson } from "../domain/validation.js";
import {
  analyzePlanningMethods,
  planningMethodRequestSchema,
  type PlanningMethodRequest
} from "./methodEngine.js";

const actionableMethodSchema = z.enum([
  "goal_regression",
  "htn_decomposition",
  "and_or",
  "critical_path",
  "partial_order",
  "state_reachability"
]);

/** Contract for converting one completed structural method result into a review-only task proposal. */
export const methodTaskProposalRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  request: planningMethodRequestSchema,
  selectedMethod: actionableMethodSchema
}).superRefine((value, context) => {
  if (!value.request.methods.includes(value.selectedMethod)) {
    context.addIssue({ code: "custom", path: ["selectedMethod"], message: "selectedMethod must be present in the planning method request" });
  }
});

export type MethodTaskCandidate = {
  candidateId: string;
  sourceMethod: z.infer<typeof actionableMethodSchema>;
  sourceId: string;
  occurrence: number;
  label: string;
  dependencyCandidateIds: string[];
  declaredCost?: number;
  declaredDuration?: number;
  durationUnit?: string;
  selectedByDefault: true;
  missingProjectFields: Array<"owner" | "focused_hours" | "deliverable" | "completion_evidence" | "risk_and_stop_rules" | "authority_gates" | "route_conditions">;
};

export type MethodTaskProposal = {
  contractVersion: "1.0";
  committed: false;
  requestId: string;
  requestHash: string;
  selectedMethod: z.infer<typeof actionableMethodSchema>;
  sourceGuarantee: "exact" | "bounded_approximation" | "diagnostic";
  proposalHash: string;
  semantics: "method-derived task proposal; no candidate is approved project or case state";
  taskCandidates: MethodTaskCandidate[];
  warnings: string[];
  handoffBoundary: string;
};

type CandidateSeed = {
  sourceId: string;
  label: string;
  dependencyIndexes: number[];
  declaredCost?: number;
  declaredDuration?: number;
  durationUnit?: string;
};

const outputIds = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** Read only structurally valid direct orderings from a completed method result. */
function outputOrderings(value: unknown): Array<{ before: string; after: string }> {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is { before: string; after: string } => Boolean(
    item && typeof item === "object"
    && typeof (item as { before?: unknown }).before === "string"
    && typeof (item as { after?: unknown }).after === "string"
  ));
}

function sequentialSeeds(
  ids: string[],
  labelFor: (id: string) => string,
  costFor?: (id: string) => number | undefined
): CandidateSeed[] {
  return ids.map((id, index) => ({
    sourceId: id,
    label: labelFor(id),
    dependencyIndexes: index ? [index - 1] : [],
    ...(costFor ? { declaredCost: costFor(id) } : {})
  }));
}

function proposalSeeds(request: PlanningMethodRequest, selectedMethod: z.infer<typeof actionableMethodSchema>, output: Record<string, unknown>): CandidateSeed[] {
  if (selectedMethod === "goal_regression") {
    const actions = new Map(request.goalRegression!.actions.map((action) => [action.id, action]));
    return sequentialSeeds(outputIds(output.actionIds), (id) => actions.get(id)!.label, (id) => actions.get(id)!.cost);
  }
  if (selectedMethod === "htn_decomposition") {
    const tasks = new Map(request.htn!.tasks.map((task) => [task.id, task]));
    const actions = new Map(request.htn!.actions.map((action) => [action.id, action]));
    return sequentialSeeds(
      outputIds(output.primitiveTaskIds),
      (id) => tasks.get(id)!.label,
      (id) => actions.get(tasks.get(id)!.actionId!)!.cost
    );
  }
  if (selectedMethod === "and_or") {
    const nodes = new Map(request.andOr!.nodes.map((node) => [node.id, node]));
    return outputIds(output.selectedLeafIds).map((id) => ({
      sourceId: id,
      label: nodes.get(id)!.label,
      dependencyIndexes: [],
      declaredCost: nodes.get(id)!.cost
    }));
  }
  if (selectedMethod === "critical_path") {
    const tasks = request.criticalPath!.tasks;
    const indexes = new Map(tasks.map((task, index) => [task.id, index]));
    return tasks.map((task) => ({
      sourceId: task.id,
      label: task.label,
      dependencyIndexes: task.dependencies.map((id) => indexes.get(id)!),
      declaredDuration: task.mostLikelyDuration,
      durationUnit: request.criticalPath!.durationUnit
    }));
  }
  if (selectedMethod === "partial_order") {
    const steps = request.partialOrder!.steps;
    const indexes = new Map(steps.map((step, index) => [step.id, index]));
    const resolvedOrderings = outputOrderings(output.resolvedOrderings);
    const effectiveOrderings = resolvedOrderings.length ? resolvedOrderings : request.partialOrder!.orderings;
    return steps.map((step) => ({
      sourceId: step.id,
      label: step.label,
      dependencyIndexes: [...new Set(effectiveOrderings.filter((ordering) => ordering.after === step.id).map((ordering) => indexes.get(ordering.before)!))]
    }));
  }
  const transitions = new Map(request.stateReachability!.transitions.map((transition) => [transition.id, transition]));
  return sequentialSeeds(outputIds(output.transitionIds), (id) => transitions.get(id)!.label, (id) => transitions.get(id)!.cost);
}

function candidateId(method: string, sourceId: string, occurrence: number): string {
  return `method-${method}-${sourceId}-${occurrence}`;
}

/** Re-run the frozen method request and build a deterministic human-review proposal from one completed result. */
export function previewMethodTaskProposal(input: unknown): MethodTaskProposal {
  const parsed = methodTaskProposalRequestSchema.parse(input);
  const analysis = analyzePlanningMethods(parsed.request);
  const result = analysis.results.find((item) => item.method === parsed.selectedMethod)!;
  if (result.status !== "completed") {
    throw new Error(`${parsed.selectedMethod} cannot propose tasks because its result is ${result.status}`);
  }
  const seeds = proposalSeeds(parsed.request, parsed.selectedMethod, result.output);
  if (!seeds.length) throw new Error(`${parsed.selectedMethod} completed without actionable task or transition records`);
  const sourceCounts = new Map<string, number>();
  const taskCandidates = seeds.map((seed, index): MethodTaskCandidate => {
    const occurrence = (sourceCounts.get(seed.sourceId) ?? 0) + 1;
    sourceCounts.set(seed.sourceId, occurrence);
    return {
      candidateId: candidateId(parsed.selectedMethod, seed.sourceId, occurrence),
      sourceMethod: parsed.selectedMethod,
      sourceId: seed.sourceId,
      occurrence,
      label: seed.label,
      dependencyCandidateIds: seed.dependencyIndexes.map((dependencyIndex) => {
        const dependency = seeds[dependencyIndex];
        const priorOccurrences = seeds.slice(0, dependencyIndex + 1).filter((item) => item.sourceId === dependency.sourceId).length;
        return candidateId(parsed.selectedMethod, dependency.sourceId, priorOccurrences);
      }),
      ...(seed.declaredCost !== undefined ? { declaredCost: seed.declaredCost } : {}),
      ...(seed.declaredDuration !== undefined ? { declaredDuration: seed.declaredDuration } : {}),
      ...(seed.durationUnit ? { durationUnit: seed.durationUnit } : {}),
      selectedByDefault: true,
      missingProjectFields: ["owner", "focused_hours", "deliverable", "completion_evidence", "risk_and_stop_rules", "authority_gates", "route_conditions"]
    };
  });
  const proposalHash = hashJson({ requestHash: analysis.requestHash, selectedMethod: parsed.selectedMethod, sourceGuarantee: result.guarantee, taskCandidates });
  const addedResolutionOrderings = parsed.selectedMethod === "partial_order" ? outputOrderings(result.output.addedOrderings) : [];
  return {
    contractVersion: "1.0",
    committed: false,
    requestId: analysis.requestId,
    requestHash: analysis.requestHash,
    selectedMethod: parsed.selectedMethod,
    sourceGuarantee: result.guarantee,
    proposalHash,
    semantics: "method-derived task proposal; no candidate is approved project or case state",
    taskCandidates,
    warnings: [
      "Method costs and durations retain their declared units and are not converted into focused hours.",
      "Dependency candidates preserve only ordering declared by the selected method; they do not invent route alternatives, risks, evidence, authority, resources, or approval.",
      ...(addedResolutionOrderings.length ? [`The partial-order resolver added ${addedResolutionOrderings.length} acyclic threat-resolution constraint${addedResolutionOrderings.length === 1 ? "" : "s"}; each is preserved as a proposed dependency and still requires human review.`] : []),
      ...(result.guarantee === "bounded_approximation" ? ["The selected method contains an approximation; inspect its diagnostics before using the proposal."] : [])
    ],
    handoffBoundary: "A person must select candidates and complete atomicity, ownership, effort, deliverables, evidence, gates, risks, alternatives, and route decision inputs before project analysis or case approval."
  };
}
