import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CURRENT_SCHEMA_VERSION, decisionRecordSchema, type PlanningWorld } from "../domain/schema.js";

export const decisionInputSchema = z.object({
  decisionPoint: z.string().trim().min(1).max(5_000),
  options: z.array(z.string().trim().min(1).max(1_000)).min(2).max(30),
  chosenOption: z.string().trim().min(1).max(1_000),
  rationale: z.string().trim().min(1).max(10_000),
  assumptions: z.array(z.string().trim().min(1).max(1_000)).max(50).default([]),
  trigger: z.string().trim().min(1).max(2_000).default("Manual user decision"),
  reversibility: z.enum(["easy", "costly", "irreversible"]),
  tradeoffWeights: z.record(z.string(), z.number()).default({})
});

export function recordApprovedDecision(
  world: PlanningWorld,
  rawInput: unknown,
  actorSource: { actorId: string; actorType: "user" | "system" | "ai" | "import" | "engine"; source: string }
): PlanningWorld {
  const input = decisionInputSchema.parse(rawInput);
  if (!input.options.includes(input.chosenOption)) throw new Error("chosenOption must be one of the declared options");
  const now = new Date().toISOString();
  const decision = decisionRecordSchema.parse({
    id: randomUUID(),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: now,
    actorSource,
    provenance: ["explicit user decision"],
    decisionPoint: input.decisionPoint,
    options: [...new Set(input.options)],
    chosenOption: input.chosenOption,
    rejectedOptions: [...new Set(input.options.filter((option) => option !== input.chosenOption))],
    rationale: input.rationale,
    assumptions: input.assumptions,
    utilityTerms: [],
    tradeoffWeights: input.tradeoffWeights,
    trigger: input.trigger,
    reversibility: input.reversibility,
    approvalState: "approved"
  });
  return { ...world, decisions: [...world.decisions, decision], updatedAt: now };
}
