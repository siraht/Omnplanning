import { describe, expect, it } from "vitest";
import { evaluateLongitudinalEvidenceHealth, projectDirectionPortfolioHealth } from "../src/isa/longitudinal.js";

const base = {
  artifactId: "isa-a",
  criterionRole: "guardrail" as const,
  reviewIntervalSeconds: 3_600,
  maximumDetectionLatencySeconds: 300,
  observationCoverage: "adequate" as const
};

describe("ISA longitudinal evidence health", () => {
  it("surfaces recorded protected-condition violations and consent withdrawal only after ingestion", () => {
    const result = evaluateLongitudinalEvidenceHealth({
      evaluatedAt: "2026-07-23T12:00:00.000Z",
      monitors: [
        { ...base, monitorId: "m-unobserved", criterionId: "c-unobserved" },
        { ...base, monitorId: "m-violation", criterionId: "c-safe", latestObservation: { observationId: "o-v", observedAt: "2026-07-23T11:58:00.000Z", ingestedAt: "2026-07-23T11:59:00.000Z", finding: "violation", accepted: true } },
        { ...base, monitorId: "m-consent", criterionId: "c-consent", criterionRole: "authority", latestObservation: { observationId: "o-c", observedAt: "2026-07-23T11:57:00.000Z", ingestedAt: "2026-07-23T11:59:00.000Z", finding: "consent_withdrawn", accepted: true } }
      ]
    });
    expect(result.recordedViolationCriterionIds).toEqual(["c-safe"]);
    expect(result.recordedConsentWithdrawalCriterionIds).toEqual(["c-consent"]);
    expect(result.unobservedCriterionIds).toEqual(["c-unobserved"]);
    expect(result.awarenessBoundary).toMatch(/cannot detect or deny unobserved/);
  });

  it("reports breached detection latency and due recurring reviews without rewriting history", () => {
    const result = evaluateLongitudinalEvidenceHealth({
      evaluatedAt: "2026-07-23T12:00:00.000Z",
      monitors: [
        { ...base, monitorId: "m-late", criterionId: "c-late", latestObservation: { observationId: "o-late", observedAt: "2026-07-23T10:00:00.000Z", ingestedAt: "2026-07-23T10:30:00.000Z", finding: "holds", accepted: true } },
        { ...base, monitorId: "m-due", criterionId: "c-due", lastReviewAt: "2026-07-23T10:00:00.000Z", latestObservation: { observationId: "o-due", observedAt: "2026-07-23T09:59:00.000Z", ingestedAt: "2026-07-23T10:00:00.000Z", finding: "holds", accepted: true } }
      ]
    });
    expect(result.states.find((item) => item.monitorId === "m-late")?.state).toBe("detection_overdue");
    expect(result.states.find((item) => item.monitorId === "m-due")?.state).toBe("review_due");
  });

  it("rejects duplicate monitor and direction identities before ambiguous aggregation", () => {
    const monitor = { ...base, monitorId: "duplicate", criterionId: "criterion" };
    expect(() => evaluateLongitudinalEvidenceHealth({ evaluatedAt: "2026-07-23T12:00:00.000Z", monitors: [monitor, monitor] })).toThrow(/monitor IDs must be unique/);
    const direction = { artifactId: "same", scopeType: "project", title: "Same", allocationState: "unknown", criterionStates: [] };
    expect(() => projectDirectionPortfolioHealth([direction, direction])).toThrow(/one state per artifact/);
  });
});

describe("ISA portfolio and life-direction health", () => {
  it("keeps obligations, protection, allocation, recurrence, and tradeoffs separate", () => {
    const result = projectDirectionPortfolioHealth([
      {
        artifactId: "isa-life", scopeType: "life_direction", title: "Sustainable creative life", allocationState: "reserve_at_risk", seasonOrHorizon: "2026–2036",
        unresolvedTradeoffIds: ["time-versus-income"],
        criterionStates: [
          { criterionId: "health", tier: "required", role: "guardrail", state: "stale", reviewDue: true },
          { criterionId: "practice", tier: "target", role: "outcome", state: "holds" },
          { criterionId: "reach", tier: "stretch", role: "outcome", state: "not_evaluated" }
        ]
      }
    ]);
    expect(result.overallPercentage).toBeNull();
    expect(result.protectedAtRisk).toEqual([{ artifactId: "isa-life", criterionId: "health", state: "stale" }]);
    expect(result.allocationRisks[0]?.state).toBe("reserve_at_risk");
    expect(result.unresolvedTradeoffs[0]?.tradeoffId).toBe("time-versus-income");
  });
});
