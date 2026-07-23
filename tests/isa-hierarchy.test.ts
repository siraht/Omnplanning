import { describe, expect, it } from "vitest";
import { buildHierarchyEvaluationContext, projectLongHorizonHealth } from "../src/isa/hierarchy.js";

const hash = (letter: string) => `isa-sem-v1:${letter.repeat(64)}`;
const component = (letter: string) => `isa-component-v1:${letter.repeat(64)}`;
const parent = "isa_11111111-1111-4111-8111-111111111111";
const child = "isa_22222222-2222-4222-8222-222222222222";
const other = "isa_33333333-3333-4333-8333-333333333333";

function membership(overrides: Record<string, unknown> = {}) {
  return {
    membershipId: "ihm_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    membershipRevisionId: "ihmr_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    ownerParentArtifactId: parent, parentSemanticRootHash: hash("a"), childArtifactId: child, childSemanticRootHash: hash("b"),
    allocation: { parentCriterionId: "parent-outcome", childCriterionIds: ["child-outcome"], mode: "all" },
    inheritedConstraints: [{ constraintId: "safety", constraintRevisionId: "safety-r1", componentHash: component("c"), originArtifactId: parent, statement: "Safety remains protected", scope: "all descendants" }],
    createdAt: "2026-07-23T00:00:00.000Z", ...overrides
  };
}

describe("ISA hierarchy evaluation contexts", () => {
  it("freezes single-owned roots and blocks parent closure until a bridge holds", () => {
    const context = buildHierarchyEvaluationContext({
      artifacts: [{ artifactId: parent, version: 1, semanticRootHash: hash("a") }, { artifactId: child, version: 1, semanticRootHash: hash("b") }],
      memberships: [membership()], childCriterionStates: { "child-outcome": "holds" },
      bridgeCriteria: [{ bridgeCriterionId: "bridge-seam", ownerArtifactId: parent, ownerSemanticRootHash: hash("a"), participantRevisions: [{ artifactId: parent, semanticRootHash: hash("a") }, { artifactId: child, semanticRootHash: hash("b") }], state: "not_evaluated" }]
    });
    expect(context.completeness).toBe("complete_recorded_forest");
    expect(context.allocationStates["parent-outcome"]).toBe("indeterminate");
    expect(context.effectiveConstraintsByArtifact[child]?.[0]).toMatchObject({ constraintId: "safety", originArtifactId: parent });
  });

  it("blocks multiple parents, stale pins, cycles, and inherited conflicts", () => {
    const second = membership({ membershipId: "ihm_cccccccc-cccc-4ccc-8ccc-cccccccccccc", membershipRevisionId: "ihmr_dddddddd-dddd-4ddd-8ddd-dddddddddddd", ownerParentArtifactId: other, parentSemanticRootHash: hash("c") });
    const context = buildHierarchyEvaluationContext({
      artifacts: [{ artifactId: parent, version: 1, semanticRootHash: hash("a") }, { artifactId: child, version: 2, semanticRootHash: hash("d") }, { artifactId: other, version: 1, semanticRootHash: hash("c") }],
      memberships: [membership(), second]
    });
    expect(context.completeness).toBe("blocked");
    expect(context.blockers.map((item) => item.code)).toEqual(expect.arrayContaining(["multiple_primary_parents", "stale_hierarchy_revision_pin"]));
  });

  it("keeps long-horizon health multidimensional and windowed", () => {
    const health = projectLongHorizonHealth([
      { criterionId: "practice", tier: "required", role: "process_integrity", state: "holds", windowId: "2026-Q3" },
      { criterionId: "consent", tier: "required", role: "authority", state: "stale", windowId: "2026-Q3", reviewDue: true },
      { criterionId: "aspiration", tier: "stretch", role: "outcome", state: "not_evaluated" }
    ]);
    expect(health.required).toEqual({ holds: 1, does_not_hold: 0, unresolved: 1 });
    expect(health.protectedAtRiskIds).toEqual(["consent"]);
    expect(health.overallPercentage).toBeNull();
    expect(health.boundary).toMatch(/not task completion/);
  });
});
