import { z } from "zod";
import { taskExecutionStatusSchema, type PlanningWorld } from "../domain/schema.js";

export const taskTransitionSchema = z.object({
  status: taskExecutionStatusSchema,
  rationale: z.string().trim().min(1).max(5_000),
  completionEvidenceIds: z.array(z.string().min(1)).default([]),
  completionEvidenceClaims: z.array(z.object({ requirement: z.string().trim().min(1), evidenceId: z.string().min(1) })).default([])
});

export const taskGateResolutionSchema = z.object({
  rationale: z.string().trim().min(1).max(5_000),
  evidenceClaims: z.array(z.object({ requirement: z.string().trim().min(1), evidenceId: z.string().min(1) })).min(1).max(20)
});

export type TaskTransition = z.infer<typeof taskTransitionSchema>;

const allowedTransitions: Record<TaskTransition["status"], TaskTransition["status"][]> = {
  queued: ["in_progress", "cancelled"],
  in_progress: ["blocked", "completed", "cancelled"],
  blocked: ["in_progress", "cancelled"],
  completed: [],
  cancelled: []
};

/** Returns unfinished task prerequisites from the authoritative plan graph. */
export function taskPrerequisiteBlockers(world: PlanningWorld, taskId: string): Array<{ taskId: string; label: string; status: string }> {
  const sequencingTypes = new Set(["requires", "enables", "sequence"]);
  const predecessorIds = world.graph.edges
    .filter((edge) => edge.toNodeId === taskId && sequencingTypes.has(edge.type))
    .map((edge) => edge.fromNodeId);
  return [...new Set(predecessorIds)].flatMap((predecessorId) => {
    const predecessor = world.tasks.find((task) => task.id === predecessorId);
    if (!predecessor || predecessor.type !== "task" || predecessor.execution?.status === "completed") return [];
    return [{ taskId: predecessor.id, label: predecessor.label, status: predecessor.execution?.status ?? "queued" }];
  }).sort((left, right) => left.label.localeCompare(right.label) || left.taskId.localeCompare(right.taskId));
}

export function transitionTask(world: PlanningWorld, taskId: string, rawTransition: unknown): PlanningWorld {
  const transition = taskTransitionSchema.parse(rawTransition);
  const task = world.tasks.find((item) => item.id === taskId);
  if (!task) throw new Error(`task not found: ${taskId}`);
  const currentStatus = task.execution?.status ?? "queued";
  if (!allowedTransitions[currentStatus].includes(transition.status)) {
    throw new Error(`task cannot transition from ${currentStatus} to ${transition.status}`);
  }
  if (transition.status === "in_progress") {
    const blockers = taskPrerequisiteBlockers(world, taskId);
    if (blockers.length) throw new Error(`task prerequisites are incomplete: ${blockers.map((blocker) => `${blocker.label} (${blocker.status})`).join(", ")}`);
    const pendingGates = task.activationGates?.filter((gate) => gate.status === "pending") ?? [];
    if (pendingGates.length) throw new Error(`task activation gates are unresolved: ${pendingGates.map((gate) => `${gate.kind} from ${gate.owner}`).join(", ")}`);
  }
  const acceptedEvidenceIds = new Set(
    world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change").map((item) => item.id)
  );
  const claimedEvidenceIds = transition.completionEvidenceClaims.map((claim) => claim.evidenceId);
  const unknownEvidence = [...transition.completionEvidenceIds, ...claimedEvidenceIds].filter((id) => !acceptedEvidenceIds.has(id));
  if (unknownEvidence.length) throw new Error(`completion evidence is not accepted: ${unknownEvidence.join(", ")}`);
  if (transition.status === "completed" && transition.completionEvidenceIds.length === 0) {
    throw new Error("completed tasks require at least one accepted evidence record");
  }
  if (transition.status !== "completed" && transition.completionEvidenceIds.length > 0) {
    throw new Error("completion evidence may only be attached when completing a task");
  }
  if (transition.status !== "completed" && transition.completionEvidenceClaims.length > 0) {
    throw new Error("completion evidence claims may only be attached when completing a task");
  }
  if (task.completionContract) {
    const requirements = task.completionContract.requiredEvidence;
    const claims = transition.completionEvidenceClaims;
    const claimRequirements = claims.map((claim) => claim.requirement);
    const missing = requirements.filter((requirement) => !claimRequirements.includes(requirement));
    const extra = claimRequirements.filter((requirement) => !requirements.includes(requirement));
    if (transition.status === "completed" && (missing.length || extra.length || new Set(claimRequirements).size !== claimRequirements.length)) {
      throw new Error(`completion evidence coverage must map every declared requirement exactly; missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}`);
    }
    const claimedIds = new Set(claimedEvidenceIds);
    const suppliedIds = new Set(transition.completionEvidenceIds);
    if (transition.status === "completed" && (claimedIds.size !== suppliedIds.size || [...claimedIds].some((id) => !suppliedIds.has(id)))) {
      throw new Error("completion evidence ids must exactly match the declared requirement claims");
    }
  } else if (transition.completionEvidenceClaims.length > 0) {
    throw new Error("completion evidence claims require a task completion contract");
  }
  const execution = {
    status: transition.status,
    updatedAt: new Date().toISOString(),
    rationale: transition.rationale,
    completionEvidenceIds: transition.completionEvidenceIds,
    completionEvidenceClaims: transition.completionEvidenceClaims
  };
  const updateNode = (node: PlanningWorld["tasks"][number]) =>
    node.id === taskId ? { ...node, execution } : node;
  return {
    ...world,
    tasks: world.tasks.map(updateNode),
    graph: { ...world.graph, nodes: world.graph.nodes.map(updateNode) }
  };
}

/** Resolves one externally owned task gate from exact, accepted evidence coverage and requeues the task only after every gate is satisfied. */
export function resolveTaskActivationGate(world: PlanningWorld, taskId: string, gateId: string, rawResolution: unknown, now = new Date()): PlanningWorld {
  const resolution = taskGateResolutionSchema.parse(rawResolution);
  const task = world.tasks.find((item) => item.id === taskId);
  if (!task) throw new Error(`task not found: ${taskId}`);
  const gate = task.activationGates?.find((candidate) => candidate.id === gateId);
  if (!gate) throw new Error(`task activation gate not found: ${gateId}`);
  if (gate.status === "satisfied") throw new Error(`task activation gate is already satisfied: ${gateId}`);
  const acceptedEvidenceIds = new Set(world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change").map((item) => item.id));
  const unknownEvidence = resolution.evidenceClaims.filter((claim) => !acceptedEvidenceIds.has(claim.evidenceId)).map((claim) => claim.evidenceId);
  if (unknownEvidence.length) throw new Error(`activation-gate evidence is not accepted: ${[...new Set(unknownEvidence)].join(", ")}`);
  const claimRequirements = resolution.evidenceClaims.map((claim) => claim.requirement);
  const missing = gate.requiredEvidence.filter((requirement) => !claimRequirements.includes(requirement));
  const extra = claimRequirements.filter((requirement) => !gate.requiredEvidence.includes(requirement));
  if (missing.length || extra.length || new Set(claimRequirements).size !== claimRequirements.length) {
    throw new Error(`activation-gate evidence must map every declared requirement exactly; missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}`);
  }
  const resolvedAt = now.toISOString();
  const update = (node: PlanningWorld["tasks"][number]) => {
    if (node.id !== taskId) return node;
    const activationGates = node.activationGates!.map((candidate) => candidate.id === gateId ? {
      ...candidate,
      status: "satisfied" as const,
      evidenceClaims: resolution.evidenceClaims,
      resolvedAt,
      rationale: resolution.rationale
    } : candidate);
    const allSatisfied = activationGates.every((candidate) => candidate.status === "satisfied");
    const execution = allSatisfied && node.execution?.status === "blocked" ? {
      ...node.execution,
      status: "queued" as const,
      updatedAt: resolvedAt,
      rationale: "Every declared activation gate is supported by accepted evidence; the task is queued behind its graph prerequisites."
    } : node.execution;
    return { ...node, activationGates, execution };
  };
  return { ...world, tasks: world.tasks.map(update), graph: { ...world.graph, nodes: world.graph.nodes.map(update) } };
}
