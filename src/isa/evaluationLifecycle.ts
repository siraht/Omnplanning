import { z } from "zod";
import { domainSeparatedHash } from "./canonical.js";
import type { GapAssessment, IdealStateBundle, LearningRecord } from "./domain.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });

/** Recorded signal that may invalidate or reopen one or more criterion projections. */
export const reevaluationSignalSchema = z.object({
  id: nonEmpty,
  kind: z.enum(["monitor_triggered", "evidence_expired", "recurrence_due", "new_conflicting_evidence", "consent_withdrawn", "protected_condition_violation", "assumption_revision_changed", "measurement_revision_changed"]),
  criterionIds: z.array(nonEmpty),
  detectedAt: isoDateTime,
  availableAt: isoDateTime,
  sourceRecordId: nonEmpty,
  rationale: nonEmpty
}).strict();

export type ReevaluationSignal = z.infer<typeof reevaluationSignalSchema>;

export type ReevaluationAction = {
  criterionId: string;
  priorState: GapAssessment["criterionStates"][string] | "not_projected";
  projectedState: "stale" | "disputed" | "blocked";
  action: "reevaluate" | "reopen" | "revise_artifact" | "escalate";
  signalIds: string[];
  rationale: string;
};

export type ReevaluationReceipt = {
  artifactId: string;
  artifactVersion: number;
  asOf: string;
  selectedSignalIds: string[];
  futureOrUnavailableSignalIds: string[];
  actions: ReevaluationAction[];
  awarenessBoundary: string;
  receiptHash: string;
};

/** Convert recorded, available signals into conservative reopen/revise actions without rewriting prior evaluations. */
export function assessReevaluation(input: { bundle: IdealStateBundle; gap?: GapAssessment; signals: unknown[]; asOf: string }): ReevaluationReceipt {
  const signals = input.signals.map((signal) => reevaluationSignalSchema.parse(signal));
  const eligible = signals.filter((signal) => signal.detectedAt <= input.asOf && signal.availableAt <= input.asOf);
  const future = signals.filter((signal) => !eligible.includes(signal));
  const actions: ReevaluationAction[] = [];
  for (const criterion of input.bundle.criteria.filter((item) => item.content.lifecycleState === "active")) {
    const relevant = eligible.filter((signal) => signal.criterionIds.includes(criterion.entityId));
    if (!relevant.length) continue;
    const kinds = new Set(relevant.map((signal) => signal.kind));
    const protectedViolation = kinds.has("consent_withdrawn") || kinds.has("protected_condition_violation");
    const semanticRevision = kinds.has("assumption_revision_changed") || kinds.has("measurement_revision_changed");
    const conflicting = kinds.has("new_conflicting_evidence");
    actions.push({
      criterionId: criterion.entityId,
      priorState: input.gap?.criterionStates[criterion.entityId] ?? "not_projected",
      projectedState: protectedViolation ? "blocked" : conflicting ? "disputed" : "stale",
      action: protectedViolation ? "escalate" : semanticRevision ? "revise_artifact" : input.gap?.criterionStates[criterion.entityId] === "holds" ? "reopen" : "reevaluate",
      signalIds: relevant.map((signal) => signal.id).sort(),
      rationale: relevant.map((signal) => signal.rationale).join(" ")
    });
  }
  const core = {
    artifactId: input.bundle.artifact.id,
    artifactVersion: input.bundle.artifact.version,
    asOf: input.asOf,
    selectedSignalIds: eligible.map((signal) => signal.id).sort(),
    futureOrUnavailableSignalIds: future.map((signal) => signal.id).sort(),
    actions,
    awarenessBoundary: "Only signals recorded and available by the declared cutoff are considered. This receipt never claims awareness of unobserved real-world changes."
  };
  return { ...core, receiptHash: domainSeparatedHash("omnplanning:isa:reevaluation:v1\0", "isa-reevaluation-v1:", core) };
}

/** Create a human-reviewed append-only learning record from one reevaluation or evaluation lesson. */
export function buildLearningRecord(input: Omit<LearningRecord, "artifactChanged"> & { artifactChanged?: boolean }): LearningRecord {
  return {
    ...input,
    artifactChanged: input.artifactChanged ?? false
  };
}
