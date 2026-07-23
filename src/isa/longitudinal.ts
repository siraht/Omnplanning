import { z } from "zod";
import { domainSeparatedHash } from "./canonical.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });

export const longitudinalMonitorInputSchema = z.object({
  monitorId: nonEmpty,
  criterionId: nonEmpty,
  artifactId: nonEmpty,
  criterionRole: z.enum(["outcome", "guardrail", "anti", "authority", "process_integrity", "epistemic", "antecedent", "model_quality"]),
  reviewIntervalSeconds: z.number().int().positive(),
  maximumDetectionLatencySeconds: z.number().int().positive(),
  observationCoverage: z.enum(["adequate", "partial", "unknown"]),
  lastReviewAt: isoDateTime.optional(),
  latestObservation: z.object({
    observationId: nonEmpty,
    observedAt: isoDateTime,
    ingestedAt: isoDateTime,
    finding: z.enum(["holds", "violation", "consent_withdrawn", "ambiguous"]),
    accepted: z.boolean()
  }).strict().optional()
}).strict();

export const longitudinalHealthRequestSchema = z.object({
  evaluatedAt: isoDateTime,
  monitors: z.array(longitudinalMonitorInputSchema).max(10_000)
}).strict().superRefine((request, context) => {
  const ids = request.monitors.map((item) => item.monitorId);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", path: ["monitors"], message: "monitor IDs must be unique" });
});

export type LongitudinalMonitorInput = z.infer<typeof longitudinalMonitorInputSchema>;
export type LongitudinalMonitorState = {
  monitorId: string;
  criterionId: string;
  state: "current" | "review_due" | "detection_overdue" | "never_observed" | "recorded_violation" | "recorded_consent_withdrawal" | "ambiguous";
  protectedConditionAtRisk: boolean;
  surfacedObservationId?: string;
  nextReviewDueAt?: string;
  detectionDeadlineAt?: string;
  boundary: string;
};

export type LongitudinalEvidenceHealth = {
  contractVersion: "1.0";
  evaluatedAt: string;
  states: LongitudinalMonitorState[];
  recordedViolationCriterionIds: string[];
  recordedConsentWithdrawalCriterionIds: string[];
  overdueCriterionIds: string[];
  unobservedCriterionIds: string[];
  observationCoverage: { adequate: number; partial: number; unknown: number };
  awarenessBoundary: string;
  projectionHash: string;
};

function addSeconds(value: string, seconds: number): string {
  return new Date(Date.parse(value) + seconds * 1_000).toISOString();
}

/**
 * Project recurring evidence health from accepted, timestamped records only.
 * The function can report review debt and bounded detection latency, but never
 * claims awareness of an external event that has not been ingested.
 */
export function evaluateLongitudinalEvidenceHealth(raw: {
  evaluatedAt: string;
  monitors: unknown[];
}): LongitudinalEvidenceHealth {
  const request = longitudinalHealthRequestSchema.parse(raw);
  const evaluatedAt = request.evaluatedAt;
  const now = Date.parse(evaluatedAt);
  const monitors = request.monitors;
  const states = monitors.map((monitor): LongitudinalMonitorState => {
    const protectedCondition = ["guardrail", "anti", "authority"].includes(monitor.criterionRole);
    const observation = monitor.latestObservation?.accepted ? monitor.latestObservation : undefined;
    const reviewBase = monitor.lastReviewAt ?? observation?.ingestedAt;
    const nextReviewDueAt = reviewBase ? addSeconds(reviewBase, monitor.reviewIntervalSeconds) : undefined;
    const detectionDeadlineAt = observation ? addSeconds(observation.observedAt, monitor.maximumDetectionLatencySeconds) : undefined;
    const common = {
      monitorId: monitor.monitorId,
      criterionId: monitor.criterionId,
      protectedConditionAtRisk: protectedCondition,
      ...(observation ? { surfacedObservationId: observation.observationId } : {}),
      ...(nextReviewDueAt ? { nextReviewDueAt } : {}),
      ...(detectionDeadlineAt ? { detectionDeadlineAt } : {})
    };
    if (observation?.finding === "violation") return { ...common, state: "recorded_violation", protectedConditionAtRisk: protectedCondition, boundary: "A recorded, accepted violation was ingested; this says nothing about unobserved events." };
    if (observation?.finding === "consent_withdrawn") return { ...common, state: "recorded_consent_withdrawal", protectedConditionAtRisk: true, boundary: "A recorded, accepted consent withdrawal was ingested; downstream authority must be reevaluated." };
    if (observation?.finding === "ambiguous") return { ...common, state: "ambiguous", protectedConditionAtRisk: protectedCondition, boundary: "The latest accepted observation is ambiguous and cannot establish that the condition holds." };
    if (!observation && !reviewBase) return { ...common, state: "never_observed", protectedConditionAtRisk: protectedCondition, boundary: "No accepted observation is recorded; absence of a record is not evidence that the condition holds." };
    if (observation && Date.parse(observation.ingestedAt) > Date.parse(detectionDeadlineAt!)) return { ...common, state: "detection_overdue", protectedConditionAtRisk: protectedCondition, boundary: "The observation was ingested after the declared maximum detection latency." };
    if (nextReviewDueAt && now >= Date.parse(nextReviewDueAt)) return { ...common, state: "review_due", protectedConditionAtRisk: protectedCondition, boundary: "The recurring review is due; the last observation remains historical rather than silently current." };
    return { ...common, state: "current", protectedConditionAtRisk: false, boundary: monitor.observationCoverage === "adequate" ? "The latest accepted observation is within the declared review window." : "The latest accepted observation is timely, but declared observation coverage is incomplete." };
  }).sort((left, right) => left.monitorId.localeCompare(right.monitorId));
  const coverage = { adequate: 0, partial: 0, unknown: 0 };
  for (const monitor of monitors) coverage[monitor.observationCoverage] += 1;
  const core = {
    contractVersion: "1.0" as const,
    evaluatedAt,
    states,
    recordedViolationCriterionIds: states.filter((item) => item.state === "recorded_violation").map((item) => item.criterionId).sort(),
    recordedConsentWithdrawalCriterionIds: states.filter((item) => item.state === "recorded_consent_withdrawal").map((item) => item.criterionId).sort(),
    overdueCriterionIds: states.filter((item) => ["review_due", "detection_overdue"].includes(item.state)).map((item) => item.criterionId).sort(),
    unobservedCriterionIds: states.filter((item) => item.state === "never_observed").map((item) => item.criterionId).sort(),
    observationCoverage: coverage,
    awarenessBoundary: "This projection sees accepted records available at evaluation time. It cannot detect or deny unobserved real-world changes."
  };
  return { ...core, projectionHash: domainSeparatedHash("omnplanning:isa:longitudinal-health:v1\0", "isa-longitudinal-health-v1:", core) };
}

export const directionHealthInputSchema = z.object({
  artifactId: nonEmpty,
  scopeType: z.enum(["project", "program", "portfolio", "life_direction"]),
  title: nonEmpty,
  allocationState: z.enum(["within_bounds", "reserve_at_risk", "overcommitted", "unknown"]),
  criterionStates: z.array(z.object({
    criterionId: nonEmpty,
    tier: z.enum(["required", "target", "stretch"]),
    role: z.enum(["outcome", "guardrail", "anti", "authority", "process_integrity", "epistemic", "antecedent", "model_quality"]),
    state: z.enum(["holds", "does_not_hold", "indeterminate", "stale", "disputed", "not_evaluated"]),
    reviewDue: z.boolean().default(false)
  }).strict()).max(5_000),
  unresolvedTradeoffIds: z.array(nonEmpty).max(1_000).default([]),
  seasonOrHorizon: nonEmpty.optional()
}).strict();

/** Preserve portfolio and life-direction health as a multidimensional ledger, never a task-derived score. */
export function projectDirectionPortfolioHealth(raw: unknown[]) {
  const directions = z.array(directionHealthInputSchema).max(1_000).parse(raw).sort((a, b) => a.artifactId.localeCompare(b.artifactId));
  if (new Set(directions.map((item) => item.artifactId)).size !== directions.length) throw new TypeError("direction health requires one state per artifact");
  const byScope = Object.fromEntries(["project", "program", "portfolio", "life_direction"].map((scopeType) => [scopeType, directions.filter((item) => item.scopeType === scopeType).length]));
  const protectedAtRisk = directions.flatMap((direction) => direction.criterionStates
    .filter((criterion) => ["guardrail", "anti", "authority"].includes(criterion.role) && criterion.state !== "holds")
    .map((criterion) => ({ artifactId: direction.artifactId, criterionId: criterion.criterionId, state: criterion.state })));
  const unresolvedRequired = directions.flatMap((direction) => direction.criterionStates
    .filter((criterion) => criterion.tier === "required" && criterion.state !== "holds")
    .map((criterion) => ({ artifactId: direction.artifactId, criterionId: criterion.criterionId, state: criterion.state })));
  const core = {
    contractVersion: "1.0" as const,
    directions,
    byScope,
    protectedAtRisk,
    unresolvedRequired,
    recurringReviewDue: directions.flatMap((direction) => direction.criterionStates.filter((criterion) => criterion.reviewDue).map((criterion) => ({ artifactId: direction.artifactId, criterionId: criterion.criterionId }))),
    allocationRisks: directions.filter((direction) => direction.allocationState !== "within_bounds").map((direction) => ({ artifactId: direction.artifactId, state: direction.allocationState })),
    unresolvedTradeoffs: directions.flatMap((direction) => direction.unresolvedTradeoffIds.map((tradeoffId) => ({ artifactId: direction.artifactId, tradeoffId }))),
    overallPercentage: null,
    boundary: "Direction health keeps outcome, protection, allocation, recurrence, tradeoffs, and uncertainty separate; activity and task count are not progress."
  };
  return { ...core, projectionHash: domainSeparatedHash("omnplanning:isa:direction-health:v1\0", "isa-direction-health-v1:", core) };
}
