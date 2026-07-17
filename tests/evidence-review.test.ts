import { describe, expect, it } from "vitest";
import {
  acceptedEvidenceRecord,
  createEvidenceProposal,
  reviewEvidenceProposal
} from "../src/evidence/review.js";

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
});
