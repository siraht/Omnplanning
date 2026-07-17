import { describe, expect, it } from "vitest";
import { recordApprovedDecision } from "../src/decisions/journal.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";

const actor = { actorId: "test-user", actorType: "user" as const, source: "decision-test" };

describe("decision journal", () => {
  it("records the chosen and rejected alternatives with rationale", () => {
    const updated = recordApprovedDecision(
      buildSampleWorld(),
      {
        decisionPoint: "Which validation route should start first?",
        options: ["Direct outreach", "Partner referrals"],
        chosenOption: "Direct outreach",
        rationale: "It produces faster willingness-to-pay evidence within the current network.",
        assumptions: ["Ten weekly hours remain available."],
        trigger: "Interview compilation approved",
        reversibility: "easy"
      },
      actor
    );
    expect(updated.decisions[0]).toMatchObject({
      chosenOption: "Direct outreach",
      rejectedOptions: ["Partner referrals"],
      approvalState: "approved",
      reversibility: "easy"
    });
  });

  it("rejects a choice that was not declared", () => {
    expect(() =>
      recordApprovedDecision(
        buildSampleWorld(),
        {
          decisionPoint: "Choose",
          options: ["A", "B"],
          chosenOption: "C",
          rationale: "Invalid fixture",
          reversibility: "easy"
        },
        actor
      )
    ).toThrow(/declared options/);
  });
});
