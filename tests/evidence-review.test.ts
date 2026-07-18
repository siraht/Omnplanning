import { describe, expect, it } from "vitest";
import {
  applyEvidenceImpact,
  acceptedEvidenceRecord,
  createEvidenceProposal,
  markEvidenceApplied,
  previewEvidenceImpact,
  reviewEvidenceProposal
} from "../src/evidence/review.js";
import { hashJson } from "../src/domain/validation.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";

const actor = { actorId: "test-user", actorType: "user" as const, source: "test" };

function proposal() {
  return createEvidenceProposal(
    "case-1",
    {
      sourceType: "manual_observation",
      sourceRecordId: "source-1",
      observation: "Three prospects agreed to interviews",
      observedAt: new Date().toISOString(),
      provenance: ["manual entry", "prospect notes"],
      affectedVariables: ["qualified conversations"],
      affectedRoutes: ["route-1"],
      descriptiveStrength: "moderate",
      direction: "positive",
      reliability: "medium",
      freshness: "fresh",
      dependencyLinks: [],
      duplicateEvidenceLinks: []
    },
    actor
  );
}

describe("evidence review", () => {
  it("keeps a proposal out of the evidence ledger until human review", () => {
    const pending = proposal();
    expect(pending.status).toBe("review_needed");
    expect(() => acceptedEvidenceRecord(pending)).toThrow("only accepted evidence proposals");
  });

  it("accepts descriptive evidence without inventing a model update", () => {
    const accepted = reviewEvidenceProposal(
      proposal(),
      "accept_no_change",
      "The source is traceable, but no validated update rule exists.",
      actor
    );
    const record = acceptedEvidenceRecord(accepted);
    expect(record.reviewStatus).toBe("no_change");
    expect(record.updateRuleId).toBeUndefined();
    expect(record.provenance).toEqual(["manual entry", "prospect notes"]);
  });

  it("does not turn rejected evidence into a record", () => {
    const rejected = reviewEvidenceProposal(proposal(), "reject", "The note duplicates an unverified claim.", actor);
    expect(rejected.status).toBe("rejected");
    expect(() => acceptedEvidenceRecord(rejected)).toThrow("only accepted evidence proposals");
    expect(() => reviewEvidenceProposal(rejected, "reject", "again", actor)).toThrow("already reviewed");
  });

  it("previews and applies one typed descriptive patch without changing probability state", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a bounded pilot");
    const route = world.routes[0];
    const pending = createEvidenceProposal("case-1", {
      sourceType: "manual_observation",
      sourceRecordId: "source-update-1",
      observation: "Two prospects requested a fixed-scope workshop",
      observedAt: new Date().toISOString(),
      provenance: ["reviewed call notes"],
      affectedVariables: ["offer preference"],
      affectedRoutes: [route.id],
      descriptiveStrength: "moderate",
      direction: "positive",
      reliability: "medium",
      freshness: "fresh",
      dependencyLinks: [],
      duplicateEvidenceLinks: [],
      proposedUpdateRule: {
        contractVersion: "1.0",
        id: "append-workshop-indicator-v1",
        description: "Record the observed demand signal on the affected route.",
        assumptions: ["The call notes refer to separate prospects."],
        operation: "append_unique",
        target: { entityType: "route", entityId: route.id, field: "leadingIndicators" },
        value: "Two separate prospects request the fixed-scope workshop"
      }
    }, actor);
    const beforeProbability = hashJson(route.outcomeProbabilityAssessment);
    const preview = previewEvidenceImpact(pending, world);
    expect(preview).toMatchObject({
      changesPlanState: true,
      changesForecastState: false,
      changesProbabilityState: false,
      changes: [{ field: "leadingIndicators", semanticKind: "descriptive_plan_field" }]
    });
    const reviewed = reviewEvidenceProposal(pending, "propose_change", "The source and rule are bounded and traceable.", actor, preview);
    const applied = applyEvidenceImpact(world, reviewed, preview.previewHash, actor);
    expect(applied.world.routes[0].leadingIndicators).toContain("Two separate prospects request the fixed-scope workshop");
    expect(hashJson(applied.world.routes[0].outcomeProbabilityAssessment)).toBe(beforeProbability);
    expect(applied.evidence.reviewStatus).toBe("applied");
    const marked = markEvidenceApplied(reviewed, applied.evidence.id, "version-applied", actor);
    expect(acceptedEvidenceRecord(marked)).toMatchObject({ id: applied.evidence.id, reviewStatus: "applied" });
  });

  it("blocks duplicate-linked, no-op, stale, and hash-mismatched updates", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a bounded pilot");
    const route = world.routes[0];
    const rule = {
      contractVersion: "1.0" as const,
      id: "append-indicator-v1",
      description: "Append a route indicator.",
      assumptions: ["The observation is independently sourced."],
      operation: "append_unique" as const,
      target: { entityType: "route" as const, entityId: route.id, field: "leadingIndicators" as const },
      value: "A newly reviewed route indicator"
    };
    const make = (duplicateEvidenceLinks: string[] = [], value = rule.value) => createEvidenceProposal("case-1", {
      sourceType: "manual_observation", sourceRecordId: `source-${duplicateEvidenceLinks.length}-${value.length}`,
      observation: "Observed route signal", observedAt: new Date().toISOString(), provenance: ["notes"],
      affectedVariables: [], affectedRoutes: [route.id], descriptiveStrength: "weak", direction: "neutral",
      reliability: "unknown", freshness: "fresh", dependencyLinks: [], duplicateEvidenceLinks,
      proposedUpdateRule: { ...rule, value }
    }, actor);
    expect(() => previewEvidenceImpact(make(["evidence-existing"]), world)).toThrow("cannot independently apply");
    expect(() => previewEvidenceImpact(make([], route.leadingIndicators[0]), world)).toThrow("no plan change");
    const pending = make();
    const preview = previewEvidenceImpact(pending, world);
    const reviewed = reviewEvidenceProposal(pending, "propose_change", "Reviewed", actor, preview);
    expect(() => applyEvidenceImpact(world, reviewed, "wrong-hash", actor)).toThrow("hash does not match");
    const stale = { ...world, planVersions: world.planVersions.map((version, index) => index === world.planVersions.length - 1 ? { ...version, id: "new-version" } : version) };
    expect(() => applyEvidenceImpact(stale, reviewed, preview.previewHash, actor)).toThrow("preview is stale");
  });
});
