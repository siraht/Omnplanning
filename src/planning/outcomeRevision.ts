import { z } from "zod";
import type { PlanningWorld } from "../domain/schema.js";
import { hashJson, validatePlanningWorld } from "../domain/validation.js";

const nonEmpty = z.string().trim().min(1);

export const outcomeContractRevisionSchema = z.object({
  targetOutcome: nonEmpty,
  minimumAcceptableResult: nonEmpty,
  successCriteria: z.array(nonEmpty).min(1),
  resolutionRule: nonEmpty
}).strict();

export type OutcomeContractRevision = z.infer<typeof outcomeContractRevisionSchema>;

export type OutcomeContractRevisionPreview = {
  contractVersion: "1.0";
  caseId: string;
  baseWorldHash: string;
  before: OutcomeContractRevision;
  after: OutcomeContractRevision;
  invalidatedRouteAssessmentIds: string[];
  previewHash: string;
};

type ActorSource = {
  actorId: string;
  actorType: "user" | "system" | "ai" | "import" | "engine";
  source: string;
};

function contractFromWorld(world: PlanningWorld): OutcomeContractRevision {
  return {
    targetOutcome: world.outcome.targetOutcome,
    minimumAcceptableResult: world.outcome.minimumAcceptableResult,
    successCriteria: world.outcome.successCriteria,
    resolutionRule: world.outcome.resolutionRule
  };
}

/**
 * Builds a content-addressed, non-mutating outcome-contract revision preview.
 * Every contract change invalidates live route probabilities because the scored
 * event or its resolution boundary may no longer match the prior assessment.
 */
export function previewOutcomeContractRevision(
  world: PlanningWorld,
  revision: OutcomeContractRevision
): OutcomeContractRevisionPreview {
  const after = outcomeContractRevisionSchema.parse(revision);
  const before = contractFromWorld(world);
  if (hashJson(before) === hashJson(after)) throw new Error("outcome contract revision does not change the current contract");
  const baseWorldHash = hashJson(world);
  const previewCore = {
    contractVersion: "1.0" as const,
    caseId: world.case.id,
    baseWorldHash,
    before,
    after,
    invalidatedRouteAssessmentIds: world.routes.map((route) => route.outcomeProbabilityAssessment.id)
  };
  return { ...previewCore, previewHash: hashJson(previewCore) };
}

/**
 * Applies exactly the approved preview and conservatively marks every route
 * probability unquantified while preserving the prior value in version history.
 */
export function applyOutcomeContractRevision(
  world: PlanningWorld,
  revision: OutcomeContractRevision,
  previewHash: string,
  actorSource: ActorSource
): PlanningWorld {
  const preview = previewOutcomeContractRevision(world, revision);
  if (preview.previewHash !== previewHash) throw new Error("outcome contract revision preview is stale or does not match the approved fields");
  const now = new Date().toISOString();
  const invalidationReason = `Outcome contract revised; prior assessment invalidated from preview ${preview.previewHash}.`;
  const proposed: PlanningWorld = {
    ...world,
    updatedAt: now,
    actorSource,
    case: {
      ...world.case,
      userGoal: preview.after.targetOutcome,
      updatedAt: now,
      actorSource
    },
    outcome: {
      ...world.outcome,
      ...preview.after,
      updatedAt: now,
      actorSource,
      provenance: [...world.outcome.provenance, invalidationReason]
    },
    routes: world.routes.map((route) => ({
      ...route,
      updatedAt: now,
      actorSource,
      outcomeProbabilityAssessment: {
        ...route.outcomeProbabilityAssessment,
        updatedAt: now,
        actorSource,
        provenance: [...route.outcomeProbabilityAssessment.provenance, invalidationReason],
        eventDefinition: preview.after.minimumAcceptableResult,
        modelClass: "unquantified after outcome contract revision",
        assumptionSet: ["The revised outcome contract requires a new forecast against the new event and resolution boundary."],
        evidenceBasis: [],
        valueMode: "unquantified",
        numericProbability: undefined,
        credalRange: undefined,
        qualitativeStatus: "insufficient_history",
        priorSourceType: "none",
        calibrationScope: { status: "insufficient_history" },
        uncertaintyStatus: "unknown"
      }
    })),
    graph: {
      ...world.graph,
      nodes: world.graph.nodes.map((node) =>
        node.type === "outcome" && (node.payloadRef === world.outcome.id || !node.payloadRef)
          ? { ...node, label: preview.after.targetOutcome }
          : node
      )
    }
  };
  const validation = validatePlanningWorld(proposed);
  if (!validation.ok) throw new Error(`invalid outcome contract revision: ${validation.errors.join("; ")}`);
  return proposed;
}
