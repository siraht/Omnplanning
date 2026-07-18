import { describe, expect, it } from "vitest";
import { seedWorldFromTemplate } from "../src/templates/templates.js";
import { applyOutcomeContractRevision, previewOutcomeContractRevision } from "../src/planning/outcomeRevision.js";
import { validatePlanningWorld } from "../src/domain/validation.js";

const actor = { actorId: "test-user", actorType: "user" as const, source: "outcome revision test" };

describe("outcome contract revisions", () => {
  it("previews without mutation and applies only the approved content-addressed fields", () => {
    const world = seedWorldFromTemplate("debt_payoff", "Pay off debt", actor);
    world.routes[0].outcomeProbabilityAssessment = {
      ...world.routes[0].outcomeProbabilityAssessment,
      modelClass: "test probability",
      valueMode: "numeric",
      numericProbability: 0.65,
      qualitativeStatus: undefined,
      priorSourceType: "data_estimated",
      calibrationScope: { status: "uncalibrated" },
      uncertaintyStatus: "wide"
    };
    const revision = {
      targetOutcome: "Pay off debt while preserving a $2,000 buffer",
      minimumAcceptableResult: "Pay off every balance above 15% APR",
      successCriteria: ["Every high-interest balance is zero", "The buffer remains at least $2,000"],
      resolutionRule: "Resolve from creditor statements and a reconciled bank statement"
    };
    const before = structuredClone(world);
    const preview = previewOutcomeContractRevision(world, revision);
    expect(world).toEqual(before);
    expect(preview).toMatchObject({ before: { targetOutcome: "Pay off debt" }, after: revision });
    expect(preview.invalidatedRouteAssessmentIds).toEqual([world.routes[0].outcomeProbabilityAssessment.id]);

    const applied = applyOutcomeContractRevision(world, revision, preview.previewHash, actor);
    expect(applied.case.userGoal).toBe(revision.targetOutcome);
    expect(applied.outcome).toMatchObject(revision);
    expect(applied.graph.nodes.find((node) => node.type === "outcome")?.label).toBe(revision.targetOutcome);
    expect(applied.routes[0].outcomeProbabilityAssessment).toMatchObject({
      eventDefinition: revision.minimumAcceptableResult,
      valueMode: "unquantified",
      qualitativeStatus: "insufficient_history",
      priorSourceType: "none"
    });
    expect(applied.routes[0].outcomeProbabilityAssessment.numericProbability).toBeUndefined();
    expect(validatePlanningWorld(applied).ok).toBe(true);
  });

  it("rejects no-op, blank, and stale revisions", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch one pilot", actor);
    const current = {
      targetOutcome: world.outcome.targetOutcome,
      minimumAcceptableResult: world.outcome.minimumAcceptableResult,
      successCriteria: world.outcome.successCriteria,
      resolutionRule: world.outcome.resolutionRule
    };
    expect(() => previewOutcomeContractRevision(world, current)).toThrow(/does not change/);
    expect(() => previewOutcomeContractRevision(world, { ...current, targetOutcome: " " })).toThrow();
    const revision = { ...current, resolutionRule: "Resolve from an accepted paid invoice" };
    const preview = previewOutcomeContractRevision(world, revision);
    expect(() => applyOutcomeContractRevision(world, revision, "wrong", actor)).toThrow(/stale|match/);
    expect(() => applyOutcomeContractRevision(world, { ...revision, resolutionRule: "Different" }, preview.previewHash, actor)).toThrow(/stale|match/);
  });
});
