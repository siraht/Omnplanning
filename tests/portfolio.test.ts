import { describe, expect, it } from "vitest";
import { analyzePlanningPortfolio, planningPortfolioRequestSchema } from "../src/planning/portfolio.js";

function portfolioFixture() {
  return planningPortfolioRequestSchema.parse({
    contractVersion: "1.0" as const,
    portfolioId: "life-and-work-program",
    name: "Life and work focus set",
    outcome: "Advance financial stability and one growth direction without violating protected capacity.",
    periods: 4,
    periodLabel: "week",
    resources: [
      { id: "cash", label: "Deployable cash", unit: "USD", kind: "consumable" as const, capacity: 12_000, protectedReserve: 2_000, capacityByPeriod: {} },
      { id: "time", label: "Focused time", unit: "hours", kind: "renewable" as const, capacity: 12, protectedReserve: 2, capacityByPeriod: { "2": 8 } }
    ],
    scenarios: [
      { id: "stable", label: "Stable conditions", weight: 3 },
      { id: "downturn", label: "Revenue downturn", weight: 2 }
    ],
    cases: [
      {
        caseId: "debt",
        label: "Pay down expensive debt",
        category: "financial-floor",
        required: true,
        priorityWeight: 1.2,
        priorityTier: 1,
        routes: [{
          id: "accelerate",
          label: "Accelerated payoff",
          scenarioUtility: { stable: 85, downturn: 90 },
          resourceDemand: { cash: 4_000 },
          resourceDemandByPeriod: { time: { "1": 3, "2": 3 } },
          dependencies: [], exclusions: [], reversibility: 70
        }]
      },
      {
        caseId: "business",
        label: "Launch a service business",
        category: "growth",
        required: false,
        priorityWeight: 1,
        priorityTier: 2,
        routes: [{
          id: "validate",
          label: "Validate then launch",
          scenarioUtility: { stable: 92, downturn: 55 },
          resourceDemand: { cash: 6_000 },
          resourceDemandByPeriod: { time: { "2": 4, "3": 5 } },
          dependencies: [{ caseId: "debt", routeId: "accelerate" }], exclusions: [], reversibility: 65
        }]
      },
      {
        caseId: "creative",
        label: "Complete a creative release",
        category: "growth",
        required: false,
        priorityWeight: 0.8,
        priorityTier: 3,
        routes: [{
          id: "release",
          label: "Small complete release",
          scenarioUtility: { stable: 70, downturn: 65 },
          resourceDemand: { cash: 1_500 },
          resourceDemandByPeriod: { time: { "2": 3, "3": 4 } },
          dependencies: [], exclusions: [{ caseId: "business", routeId: "validate" }], reversibility: 80
        }]
      }
    ],
    reinforcements: [{
      left: { caseId: "debt", routeId: "accelerate" },
      right: { caseId: "business", routeId: "validate" },
      utilityBonus: 10,
      rationale: "Lower debt service extends launch runway."
    }],
    diversityFloors: { "financial-floor": 1, growth: 1 },
    decisionRule: { mode: "max_weighted_utility" as const, minimumSelectedCases: 2, maximumSelectedCases: 3 },
    maxCombinations: 32
  });
}

describe("cross-case portfolio planning", () => {
  it("enumerates focus sets and protects cash, blackout capacity, dependencies, exclusions, and diversity floors", () => {
    const result = analyzePlanningPortfolio(portfolioFixture());
    expect(result).toMatchObject({ status: "completed", combinationCount: 4, feasibleCount: 1 });
    expect(result.selected?.selections).toEqual({ debt: "accelerate", business: null, creative: "release" });
    expect(result.selected?.consumableUse.cash).toEqual({ used: 5_500, usableCapacity: 10_000, utilization: 0.55 });
    expect(result.selected?.renewableUse.find((item) => item.resourceId === "time" && item.period === 2)).toMatchObject({ used: 6, usableCapacity: 6, utilization: 1 });
    expect(result.paretoSelectionIds).toEqual([result.selected?.selectionId]);
    expect(result.selections.find((selection) => selection.selections.business === "validate")?.infeasibilityReasons.join(" ")).toContain("exceeds usable capacity");
    expect(result.reversalConditions.join(" ")).toContain("peaks at 100%");
  });

  it("changes the focus set when a constrained period gains enough usable capacity", () => {
    const fixture = portfolioFixture();
    fixture.resources[1].capacityByPeriod["2"] = 10;
    const result = analyzePlanningPortfolio(fixture);
    expect(result.status).toBe("completed");
    expect(result.selected?.selections).toEqual({ debt: "accelerate", business: "validate", creative: null });
    expect(result.selected?.reinforcementUtility).toBe(10);
    expect(result.opportunityCosts.find((item) => item.caseId === "business")).toMatchObject({ selectedRouteId: "validate", bestAlternativeRouteId: null });
  });

  it("is deterministic and truthfully stops before an oversized complete tree", () => {
    const fixture = portfolioFixture();
    const left = analyzePlanningPortfolio(fixture);
    const right = analyzePlanningPortfolio(fixture);
    expect(left.requestHash).toBe(right.requestHash);
    expect(left.selected).toEqual(right.selected);
    fixture.maxCombinations = 3;
    expect(analyzePlanningPortfolio(fixture)).toMatchObject({ status: "budget_exhausted", combinationCount: 4, selections: [] });
  });

  it("applies minimax, maximin, and lexicographic rules to the same feasible tree", () => {
    const fixture = portfolioFixture();
    fixture.resources[1].capacityByPeriod["2"] = 10;
    fixture.cases[0].routes.push({
      ...fixture.cases[0].routes[0],
      id: "resilient",
      label: "Resilient payoff",
      scenarioUtility: { stable: 70, downturn: 120 },
      resourceDemand: { cash: 4_000 },
      dependencies: [], exclusions: [], reversibility: 80
    });
    fixture.cases[1].routes[0].dependencies = [];
    fixture.diversityFloors = { "financial-floor": 1 };
    fixture.decisionRule.minimumSelectedCases = 1;
    fixture.maxCombinations = 64;
    const expectation = analyzePlanningPortfolio(fixture);
    fixture.decisionRule.mode = "maximin";
    const maximin = analyzePlanningPortfolio(fixture);
    fixture.decisionRule.mode = "minimax_regret";
    const regret = analyzePlanningPortfolio(fixture);
    expect(expectation.selected?.selectionId).not.toBe(maximin.selected?.selectionId);
    expect(regret.selected?.maximumRegret).toBeLessThanOrEqual(expectation.selected?.maximumRegret ?? Infinity);
    expect(maximin.selected?.worstStateUtility).toBeGreaterThanOrEqual(expectation.selected?.worstStateUtility ?? -Infinity);

    fixture.decisionRule.mode = "lexicographic_priority";
    fixture.cases[0].routes[0].scenarioUtility = { stable: 1, downturn: 1 };
    fixture.cases[0].routes[1].scenarioUtility = { stable: 2, downturn: 2 };
    fixture.cases[1].priorityTier = 1;
    fixture.cases[2].priorityTier = 2;
    const lexicographic = analyzePlanningPortfolio(fixture);
    expect(lexicographic.selected?.selections.debt).toBe("resilient");
  });

  it("returns finite, useful diagnostics when every complete selection is infeasible", () => {
    const fixture = portfolioFixture();
    fixture.resources[1].capacityByPeriod["2"] = 2;
    const result = analyzePlanningPortfolio(fixture);
    expect(result).toMatchObject({ status: "infeasible", feasibleCount: 0, selected: null, opportunityCosts: [] });
    expect(JSON.stringify(result)).not.toMatch(/Infinity|NaN/);
    expect(result.reversalConditions.join(" ")).toContain("usable capacity");
  });

  it("enforces an analysis-cell budget and exact counts before allocating a large tree", () => {
    const fixture = portfolioFixture();
    fixture.maxAnalysisCells = 10;
    const result = analyzePlanningPortfolio(fixture);
    expect(result).toMatchObject({ status: "budget_exhausted", combinationCountExact: "4" });
    expect(result.estimatedAnalysisCells).toBeGreaterThan(10);
    expect(result.diagnostics.join(" ")).toContain("analysis cells");
  });

  it("rejects invalid references and known infeasibility without a blocker", () => {
    const fixture = portfolioFixture() as any;
    fixture.cases[1].routes[0].dependencies = [{ caseId: "missing", routeId: "route" }];
    expect(() => planningPortfolioRequestSchema.parse(fixture)).toThrow(/unknown route reference/);
    fixture.cases[1].routes[0].dependencies = [];
    fixture.cases[1].routes[0].feasible = false;
    fixture.cases[1].routes[0].blockers = [];
    expect(() => planningPortfolioRequestSchema.parse(fixture)).toThrow(/requires at least one blocker/);
  });

  it("rejects duplicate reinforcement pairs so utility cannot be counted twice accidentally", () => {
    const fixture = portfolioFixture();
    fixture.reinforcements.push({ ...fixture.reinforcements[0], utilityBonus: 2, rationale: "Duplicate pair." });
    expect(() => planningPortfolioRequestSchema.parse(fixture)).toThrow(/only one reinforcement/);
  });

  it("enforces owned supporting conditions, program deadlines, and cross-case temporal precedence", () => {
    const fixture = portfolioFixture();
    fixture.cases[0].routes[0].schedule = { startPeriod: 1, endPeriod: 2, deadlinePeriod: 2, startsAfter: [] };
    fixture.cases[1].routes[0].resourceDemandByPeriod.time = { "3": 4, "4": 5 };
    fixture.cases[1].routes[0].schedule = {
      startPeriod: 3,
      endPeriod: 4,
      deadlinePeriod: 4,
      startsAfter: [{ caseId: "debt", routeId: "accelerate" }]
    };
    fixture.cases[2].routes[0].schedule = { startPeriod: 1, endPeriod: 4, deadlinePeriod: 4, startsAfter: [] };
    fixture.program = {
      accountableOwner: "Program owner",
      decisionOwners: ["Program owner", "Finance owner"],
      strategicPriorities: ["Protect the financial floor", "Create a compounding growth engine"],
      reviewCadencePeriods: 1,
      nextReviewPeriod: 1,
      targetPeriod: 4,
      supportingConditions: [{
        id: "access",
        label: "Required account access",
        owner: "Finance owner",
        status: "secured",
        requiredForApproval: true,
        duePeriod: 1,
        caseIds: ["debt"],
        rationale: "Execution cannot begin without authoritative balances."
      }]
    };
    fixture.goals = [
      { id: "durable-life", label: "Build a durable life and work system", kind: "outcome", caseIds: [], supportingConditionIds: [] },
      { id: "financial-floor", label: "Protect the financial floor", kind: "milestone", parentId: "durable-life", caseIds: ["debt"], supportingConditionIds: ["access"] }
    ];

    const scheduled = analyzePlanningPortfolio(fixture);
    expect(scheduled).toMatchObject({ status: "completed", selected: { selections: { debt: "accelerate", business: "validate", creative: null } } });
    expect(scheduled.diagnostics.join(" ")).toContain("Program accountability belongs to Program owner");

    fixture.cases[1].routes[0].schedule.startPeriod = 2;
    const overlapping = analyzePlanningPortfolio(fixture);
    expect(overlapping.selections.find((selection) => selection.selections.business === "validate")?.infeasibilityReasons.join(" ")).toContain("must start after");
    expect(overlapping.selected?.selections).toEqual({ debt: "accelerate", business: null, creative: "release" });

    fixture.program.supportingConditions[0].status = "missing";
    const blocked = analyzePlanningPortfolio(fixture);
    expect(blocked).toMatchObject({ status: "infeasible", selected: null });
    expect(blocked.reversalConditions.join(" ")).toContain("Required supporting condition");
  });

  it("rejects incoherent goal hierarchies and demands outside declared route windows", () => {
    const fixture = portfolioFixture() as any;
    fixture.goals = [
      { id: "left", label: "Left", kind: "outcome", parentId: "right" },
      { id: "right", label: "Right", kind: "milestone", parentId: "left" }
    ];
    expect(() => planningPortfolioRequestSchema.parse(fixture)).toThrow(/goal hierarchy contains a cycle/);
    fixture.goals = [];
    fixture.cases[0].routes[0].schedule = { startPeriod: 2, endPeriod: 4 };
    expect(() => planningPortfolioRequestSchema.parse(fixture)).toThrow(/demand period is outside the declared route schedule/);
  });
});
