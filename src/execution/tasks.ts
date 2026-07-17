import { z } from "zod";
import { taskExecutionStatusSchema, type PlanningWorld } from "../domain/schema.js";

export const taskTransitionSchema = z.object({
  status: taskExecutionStatusSchema,
  rationale: z.string().trim().min(1).max(5_000),
  completionEvidenceIds: z.array(z.string().min(1)).default([])
});

export type TaskTransition = z.infer<typeof taskTransitionSchema>;

const allowedTransitions: Record<TaskTransition["status"], TaskTransition["status"][]> = {
  queued: ["in_progress", "cancelled"],
  in_progress: ["blocked", "completed", "cancelled"],
  blocked: ["in_progress", "cancelled"],
  completed: [],
  cancelled: []
};

export function transitionTask(world: PlanningWorld, taskId: string, rawTransition: unknown): PlanningWorld {
  const transition = taskTransitionSchema.parse(rawTransition);
  const task = world.tasks.find((item) => item.id === taskId);
  if (!task) throw new Error(`task not found: ${taskId}`);
  const currentStatus = task.execution?.status ?? "queued";
  if (!allowedTransitions[currentStatus].includes(transition.status)) {
    throw new Error(`task cannot transition from ${currentStatus} to ${transition.status}`);
  }
  const acceptedEvidenceIds = new Set(
    world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change").map((item) => item.id)
  );
  const unknownEvidence = transition.completionEvidenceIds.filter((id) => !acceptedEvidenceIds.has(id));
  if (unknownEvidence.length) throw new Error(`completion evidence is not accepted: ${unknownEvidence.join(", ")}`);
  if (transition.status === "completed" && transition.completionEvidenceIds.length === 0) {
    throw new Error("completed tasks require at least one accepted evidence record");
  }
  if (transition.status !== "completed" && transition.completionEvidenceIds.length > 0) {
    throw new Error("completion evidence may only be attached when completing a task");
  }
  const execution = {
    status: transition.status,
    updatedAt: new Date().toISOString(),
    rationale: transition.rationale,
    completionEvidenceIds: transition.completionEvidenceIds
  };
  const updateNode = (node: PlanningWorld["tasks"][number]) =>
    node.id === taskId ? { ...node, execution } : node;
  return {
    ...world,
    tasks: world.tasks.map(updateNode),
    graph: { ...world.graph, nodes: world.graph.nodes.map(updateNode) }
  };
}
