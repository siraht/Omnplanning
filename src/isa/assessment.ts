import { domainSeparatedHash } from "./canonical.js";
import {
  criterionEvaluationRecordSchema,
  currentStateSnapshotSchema,
  gapAssessmentSchema,
  type CriterionEvaluationRecord,
  type CurrentStateSnapshot,
  type GapAssessment
} from "./domain.js";

/** Hash a frozen current-reality snapshot without trusting its claimed digest. */
export function currentStateSnapshotHash(input: Omit<CurrentStateSnapshot, "snapshotHash">): string {
  return domainSeparatedHash("omnplanning:isa:current-state:v1\0", "isa-current-state-v1:", input);
}

/** Create an immutable current-state snapshot with a reproducible content hash. */
export function sealCurrentStateSnapshot(input: Omit<CurrentStateSnapshot, "snapshotHash">): CurrentStateSnapshot {
  return currentStateSnapshotSchema.parse({ ...input, snapshotHash: currentStateSnapshotHash(input) });
}

/** Hash an evaluation result while excluding its self-declared digest. */
export function criterionEvaluationHash(input: Omit<CriterionEvaluationRecord, "resultHash">): string {
  return domainSeparatedHash("omnplanning:isa:criterion-evaluation:v1\0", "isa-evaluation-v1:", input);
}

/** Create an append-only evaluation record whose hash binds every selected input. */
export function sealCriterionEvaluation(input: Omit<CriterionEvaluationRecord, "resultHash">): CriterionEvaluationRecord {
  return criterionEvaluationRecordSchema.parse({ ...input, resultHash: criterionEvaluationHash(input) });
}

/** Hash a derived gap projection without accepting its asserted digest. */
export function gapAssessmentHash(input: Omit<GapAssessment, "assessmentHash">): string {
  return domainSeparatedHash("omnplanning:isa:gap-assessment:v1\0", "isa-gap-v1:", input);
}

/** Create a reproducible gap assessment over exact ISA/current-state/evaluation inputs. */
export function sealGapAssessment(input: Omit<GapAssessment, "assessmentHash">): GapAssessment {
  return gapAssessmentSchema.parse({ ...input, assessmentHash: gapAssessmentHash(input) });
}
