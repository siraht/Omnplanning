import { describe, expect, it } from "vitest";
import { analysisPurposeSliceSchema } from "../src/isa/interoperability.js";
import { previewAnalysisPurposeSlice, type AnalysisPurposePreviewInput } from "../src/isa/purpose.js";
import { validISABundle } from "./helpers/isaFixture.js";

function request(): AnalysisPurposePreviewInput {
  const bundle = validISABundle();
  return {
    bundle,
    sliceId: "aps_77777777-7777-4777-8777-777777777777",
    criterionIds: [bundle.criteria[0]!.entityId],
    analysisKind: "forecast",
    capabilityId: "financial_runway",
    querySemantics: "passive_forecast",
    createdAt: "2026-07-23T12:00:00.000Z",
    expiresAt: "2026-07-24T12:00:00.000Z",
    informationCutoff: "2026-07-23T11:00:00.000Z",
    reviewedBy: "actor.owner",
    reviewedAt: "2026-07-23T11:55:00.000Z",
    actionAuthority: "not_requested",
    decision: {
      decisionId: "decision.delivery-route",
      question: "Which delivery route best protects the accepted contract?",
      actionIds: ["action.current", "action.alternative"],
      resultWouldChangeDecision: "Select the alternative only if downside risk is lower under the same evidence cutoff.",
      decisionRuleProfile: "robust_expected_utility/1"
    },
    prohibitedUses: [
      "Do not interpret a passive forecast as an intervention effect.",
      "Do not close the linked ideal-state criterion from this analysis."
    ],
    containsPersonalData: false,
    reconciliationToken: "reconcile:project.test:v1:decision.delivery-route"
  };
}

describe("ISA analysis-purpose previews", () => {
  it("projects only selected approved semantics with an exact disclosure manifest", () => {
    const preview = previewAnalysisPurposeSlice(request());
    expect(analysisPurposeSliceSchema.parse(preview.slice)).toEqual(preview.slice);
    expect(preview.sliceHash).toMatch(/^aps-v1:[a-f0-9]{64}$/);
    expect(preview.disclosure).toMatchObject({
      selectedCriterionCount: 1,
      selectedMeasurementCount: 0,
      selectedFogCount: 0
    });
    expect(preview.slice.disclosureManifest.fieldsOmitted).toContain("evidenceBodies");
    expect(preview.slice.disclosureManifest.fieldsDisclosed).not.toContain("principalStatements");
    expect(preview.machineValidatedClaims).not.toContain("criterion relevance to the requested analysis");
    expect(preview.humanAttestedClaims).toContain("criterion relevance to the requested analysis");
    expect(preview.boundaries.join(" ")).toContain("cannot close an ideal-state criterion");
  });

  it("fails closed on unknown, duplicate, inactive, and unbounded criterion projections", () => {
    expect(() => previewAnalysisPurposeSlice({ ...request(), criterionIds: ["isc_99999999-9999-4999-8999-999999999999"] }))
      .toThrow(/unknown criterion/);
    const duplicate = request();
    duplicate.criterionIds = [duplicate.criterionIds[0]!, duplicate.criterionIds[0]!];
    expect(() => previewAnalysisPurposeSlice(duplicate)).toThrow(/must be unique/);
    const inactive = request();
    inactive.bundle.criteria[0]!.content.lifecycleState = "retired";
    expect(() => previewAnalysisPurposeSlice(inactive)).toThrow(/inactive criterion/);
    const unbounded = request();
    unbounded.bundle.criteria[0]!.content.horizon = {
      mode: "point",
      timezone: "UTC",
      calendar: "Gregorian",
      boundary: "closed",
      clockSource: "reviewed clock"
    };
    expect(() => previewAnalysisPurposeSlice(unbounded)).toThrow(/no bounded analysis horizon/);
  });

  it("requires explicit decision purpose before action-conditioned or causal work", () => {
    const actionConditioned = request();
    actionConditioned.querySemantics = "action_conditioned_scenario";
    delete actionConditioned.decision;
    expect(() => previewAnalysisPurposeSlice(actionConditioned)).toThrow(/explicit decision purpose/);
    const causal = request();
    causal.analysisKind = "causal_analysis";
    causal.querySemantics = "causal_effect";
    delete causal.decision;
    expect(() => previewAnalysisPurposeSlice(causal)).toThrow(/explicit decision purpose/);
  });
});
