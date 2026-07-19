import { z } from "zod";
import { taskExecutionStatusSchema, type PlanningWorld } from "../domain/schema.js";

export const taskTransitionSchema = z.object({
  status: taskExecutionStatusSchema,
  rationale: z.string().trim().min(1).max(5_000),
  completionEvidenceIds: z.array(z.string().min(1)).default([]),
  completionEvidenceClaims: z.array(z.object({ requirement: z.string().trim().min(1), evidenceId: z.string().min(1) })).default([])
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
