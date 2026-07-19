import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { previewMethodTaskProposal } from "../src/planning/methodTaskProposal.js";

function example(): any {
  return JSON.parse(readFileSync(resolve("examples/planning-methods.json"), "utf8"));
}

describe("method output task proposals", () => {
  it("preserves ordered regression actions and declared costs without inventing project completion fields", () => {
    const request = example();
    const before = structuredClone(request);
    const proposal = previewMethodTaskProposal({ request, selectedMethod: "goal_regression" });

    expect(proposal).toMatchObject({
      committed: false,
      selectedMethod: "goal_regression",
      sourceGuarantee: "exact",
      taskCandidates: [
        expect.objectContaining({ sourceId: "collect-evidence", dependencyCandidateIds: [], declaredCost: 2, selectedByDefault: true }),
        expect.objectContaining({ sourceId: "design-pilot", dependencyCandidateIds: [expect.stringContaining("collect-evidence")], declaredCost: 3, selectedByDefault: true }),
        expect.objectContaining({ sourceId: "deliver-pilot", dependencyCandidateIds: [expect.stringContaining("design-pilot")], declaredCost: 4, selectedByDefault: true })
      ]
    });
    expect(proposal.taskCandidates.every((candidate) => candidate.missingProjectFields.includes("completion_evidence"))).toBe(true);
    expect(proposal.proposalHash).toHaveLength(64);
    expect(request).toEqual(before);
  });

  it("preserves explicit critical-path dependencies and duration units", () => {
    const request = example();
    const proposal = previewMethodTaskProposal({ request, selectedMethod: "critical_path" });

    expect(proposal.taskCandidates).toEqual([
      expect.objectContaining({ sourceId: "research", dependencyCandidateIds: [], declaredDuration: 2, durationUnit: "week" }),
      expect.objectContaining({ sourceId: "design", dependencyCandidateIds: [expect.stringContaining("research")], declaredDuration: 2, durationUnit: "week" }),
      expect.objectContaining({ sourceId: "legal", dependencyCandidateIds: [expect.stringContaining("research")], declaredDuration: 1, durationUnit: "week" }),
      expect.objectContaining({ sourceId: "deliver", dependencyCandidateIds: [expect.stringContaining("design"), expect.stringContaining("legal")], declaredDuration: 3, durationUnit: "week" })
    ]);
  });

  it("preserves automatically resolved partial-order constraints as proposed dependencies", () => {
    const request = example();
    request.methods = ["partial_order"];
    request.partialOrder = {
      initialFacts: [],
      steps: [
        { id: "produce", label: "Produce", preconditions: [], addEffects: ["token"], deleteEffects: [] },
        { id: "consume", label: "Consume", preconditions: ["token"], addEffects: ["done"], deleteEffects: [] },
        { id: "disrupt", label: "Disrupt", preconditions: [], addEffects: [], deleteEffects: ["token"] }
      ],
      orderings: [{ before: "produce", after: "consume" }],
      causalLinks: [{ producer: "produce", consumer: "consume", condition: "token" }],
      resolutionMode: "resolve"
    };

    const proposal = previewMethodTaskProposal({ request, selectedMethod: "partial_order" });

    expect(proposal.taskCandidates).toEqual([
      expect.objectContaining({ sourceId: "produce", dependencyCandidateIds: [] }),
      expect.objectContaining({ sourceId: "consume", dependencyCandidateIds: [expect.stringContaining("produce")] }),
      expect.objectContaining({ sourceId: "disrupt", dependencyCandidateIds: [expect.stringContaining("consume")] })
    ]);
    expect(proposal.warnings).toContain("The partial-order resolver added 1 acyclic threat-resolution constraint; each is preserved as a proposed dependency and still requires human review.");
  });

  it("rejects methods that are absent, infeasible, or non-actionable", () => {
    const request = example();
    request.methods = ["temporal_network"];
    expect(() => previewMethodTaskProposal({ request, selectedMethod: "goal_regression" })).toThrow(/selectedMethod/);
    expect(() => previewMethodTaskProposal({ request, selectedMethod: "temporal_network" })).toThrow(/selectedMethod/);
  });
});
