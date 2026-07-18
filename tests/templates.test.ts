import { describe, expect, it } from "vitest";
import { validatePlanningWorld } from "../src/domain/validation.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";
import { reproducibleIdentity } from "../src/reproducibility.js";

describe("plan templates", () => {
  it("creates isolated valid worlds with fresh references", () => {
    const first = seedWorldFromTemplate("business_launch", "Launch a service business");
    const second = seedWorldFromTemplate("business_launch", "Launch a service business");
    expect(validatePlanningWorld(first).ok).toBe(true);
    expect(validatePlanningWorld(second).ok).toBe(true);
    expect(first.id).not.toBe(second.id);
    expect(first.case.id).not.toBe(second.case.id);
    expect(first.outcome.id).not.toBe(second.outcome.id);
    expect(first.routes[0].id).not.toBe(second.routes[0].id);
    expect(first.graph.nodes.map((node) => node.id)).not.toEqual(second.graph.nodes.map((node) => node.id));
    expect(first.planVersions[0].id).not.toBe(second.planVersions[0].id);

    const payloadTargets = new Set([first.outcome.id, ...first.routes.map((route) => route.id)]);
    for (const node of first.graph.nodes) {
      if (node.payloadRef) expect(payloadTargets.has(node.payloadRef)).toBe(true);
    }
    const nodeIds = new Set(first.graph.nodes.map((node) => node.id));
    for (const edge of first.graph.edges) {
      expect(nodeIds.has(edge.fromNodeId)).toBe(true);
      expect(nodeIds.has(edge.toNodeId)).toBe(true);
    }
    expect(first.tasks[0]).toEqual(first.graph.nodes.find((node) => node.id === first.tasks[0].id));
    expect(first.monitoring.checks).toEqual([
      expect.objectContaining({ kind: "tripwire", status: "watching", routeIds: [first.routes[0].id], taskIds: [first.tasks[0].id] }),
      expect.objectContaining({ kind: "stop_loss", status: "watching", routeIds: [first.routes[0].id], taskIds: [first.tasks[0].id] })
    ]);
  });

  it("does not leak business-launch content into other archetypes", () => {
    const skill = seedWorldFromTemplate("skill_acquisition", "Learn conversational Spanish");
    const decision = seedWorldFromTemplate("decision_evaluation", "Choose between two job offers");
    expect(JSON.stringify(skill)).not.toMatch(/consulting|prospect|client income/i);
    expect(JSON.stringify(decision)).not.toMatch(/consulting|prospect|client income/i);
    expect(skill.routes[0].pathNarrative).toContain("practice");
    expect(decision.routes[0].pathNarrative).toContain("options");
  });

  it("freezes template timestamps and identifiers only when reproducibility is requested", () => {
    const environment = { SOURCE_DATE_EPOCH: "1784390400" };
    const first = seedWorldFromTemplate(
      "business_launch",
      "Launch a reproducible service",
      undefined,
      reproducibleIdentity("template-test", environment)
    );
    const second = seedWorldFromTemplate(
      "business_launch",
      "Launch a reproducible service",
      undefined,
      reproducibleIdentity("template-test", environment)
    );
    expect(first).toEqual(second);
    expect(first.createdAt).toBe("2026-07-18T16:00:00.000Z");
    expect(first.case.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(() => reproducibleIdentity("bad", { SOURCE_DATE_EPOCH: "tomorrow" })).toThrow(/non-negative integer/);
  });

  it("starts debt payoff from verification and safety rather than generic business work", () => {
    const debt = seedWorldFromTemplate("debt_payoff", "Pay off my debt in a year");
    expect(validatePlanningWorld(debt).ok).toBe(true);
    expect(debt.case.domainTags).toEqual(["debt_payoff"]);
    expect(debt.currentReality.unknowns).toEqual(expect.arrayContaining([
      "Need details on balances",
      "Need details on APRs",
      "Need details on emergency buffer"
    ]));
    expect(debt.routes[0].pathNarrative).toContain("contractual balance");
    expect(debt.routes[0].interventionPolicy).toContain("essential obligations");
  });

  it("keeps all generated numbers explicitly non-probabilistic or unquantified", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a service business");
    const route = world.routes[0];
    expect(route.outcomeProbabilityAssessment.valueMode).toBe("unquantified");
    expect(route.outcomeProbabilityAssessment.numericProbability).toBeUndefined();
    expect(route.routeChoiceWeight?.rationale).toContain("not an outcome probability");
    expect(route.utility.terms.every((term) => term.defaulted)).toBe(true);
  });
});
