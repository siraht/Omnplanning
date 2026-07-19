import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { planningPortfolioRequestSchema } from "../src/planning/portfolio.js";
import {
  approvePlanningPortfolio,
  inspectPlanningPortfolio,
  previewPlanningPortfolio,
  restorePortfolioVersionToDraft
} from "../src/planning/portfolioService.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";

const actor = { actorId: "portfolio-service-test", actorType: "user", source: "test" };

function setup() {
  const repository = new PlanningRepository(":memory:");
  const floor = buildSampleWorld();
  const growth = seedWorldFromTemplate("skill_acquisition", "Build a compounding skill");
  repository.saveNewWorld(floor);
  repository.saveNewWorld(growth);
  const request = planningPortfolioRequestSchema.parse({
    portfolioId: "bound-program",
    name: "Bound case program",
    outcome: "Advance both accepted cases within protected weekly capacity.",
    periods: 2,
    periodLabel: "week",
    resources: [{ id: "time", label: "Focus time", unit: "hours", kind: "renewable", capacity: 10, protectedReserve: 2 }],
    scenarios: [{ id: "declared", label: "Declared operating conditions", weight: 1 }],
    program: {
      accountableOwner: "Portfolio owner",
      decisionOwners: ["Portfolio owner"],
      strategicPriorities: ["Protect the floor", "Build durable capability"],
      reviewCadencePeriods: 1,
      nextReviewPeriod: 1,
      targetPeriod: 2,
      supportingConditions: [{ id: "calendar", label: "Protected calendar blocks", owner: "Portfolio owner", status: "secured", requiredForApproval: true, duePeriod: 1, caseIds: [], rationale: "The capacity only exists when protected." }]
    },
    goals: [{ id: "durable-program", label: "Create a durable operating program", kind: "outcome", caseIds: [], supportingConditionIds: ["calendar"] }],
    cases: [
      {
        caseId: floor.case.id, label: "Financial floor", category: "floor", required: true,
        routes: [{ id: floor.routes[0].id, label: floor.routes[0].pathNarrative, scenarioUtility: { declared: 80 }, resourceDemandByPeriod: { time: { "1": 2, "2": 2 } }, schedule: { startPeriod: 1, endPeriod: 2, deadlinePeriod: 2 } }]
      },
      {
        caseId: growth.case.id, label: "Skill growth", category: "growth", required: false,
        routes: [{ id: growth.routes[0].id, label: growth.routes[0].pathNarrative, scenarioUtility: { declared: 70 }, resourceDemandByPeriod: { time: { "1": 3, "2": 3 } }, schedule: { startPeriod: 1, endPeriod: 2, deadlinePeriod: 2 } }]
      }
    ],
    diversityFloors: { floor: 1 },
    decisionRule: { mode: "max_weighted_utility", minimumSelectedCases: 1, maximumSelectedCases: 2 }
  });
  return { repository, floor, growth, request };
}

describe("portfolio preview and approval service", () => {
  it("previews without mutation, then exposes an approved cross-case cockpit", () => {
    const { repository, floor, growth, request } = setup();
    try {
      const preview = previewPlanningPortfolio(repository, request);
      expect(preview).toMatchObject({ committed: false, portfolioId: request.portfolioId, analysis: { status: "completed" } });
      expect(repository.listPortfolios()).toEqual([]);
      repository.savePortfolioDraft(request, actor);
      const version = approvePlanningPortfolio(repository, request, preview.previewHash, "Approve two-case focus set.", actor);
      expect(version.analysis.selected?.selections).toEqual({ [floor.case.id]: floor.routes[0].id, [growth.case.id]: growth.routes[0].id });
      const inspection = inspectPlanningPortfolio(repository, request.portfolioId);
      expect(inspection).toMatchObject({
        status: "approved",
        changedCases: [],
        focusSet: version.analysis.selected?.selections,
        governance: { accountableOwner: "Portfolio owner", nextReviewPeriod: 1, targetPeriod: 2 },
        goals: [{ id: "durable-program" }],
        versionHistory: [{ id: version.id, parentVersionId: null, changeSummary: "Approve two-case focus set." }]
      });
      expect(inspection.calendar).toHaveLength(4);
      expect(inspection.calendar[0]).toMatchObject({ period: 1, resourceId: "time" });
      expect(inspection.timeline).toEqual(expect.arrayContaining([
        expect.objectContaining({ caseId: floor.case.id, startPeriod: 1, endPeriod: 2, deadlinePeriod: 2 }),
        expect.objectContaining({ caseId: growth.case.id, startPeriod: 1, endPeriod: 2, deadlinePeriod: 2 })
      ]));
      expect(inspection.nextActions.map((action) => action.caseId)).toEqual(expect.arrayContaining([floor.case.id, growth.case.id]));
    } finally {
      repository.close();
    }
  });

  it("rejects routes not present in their case and mismatched preview hashes", () => {
    const { repository, request } = setup();
    try {
      const invalid = structuredClone(request);
      invalid.cases[0].routes[0].id = "invented-route";
      expect(() => previewPlanningPortfolio(repository, invalid)).toThrow(/does not exist in the current case world/);
      repository.savePortfolioDraft(request, actor);
      expect(() => approvePlanningPortfolio(repository, request, "wrong-hash", "Approve.", actor)).toThrow(/stale or belongs to a different request/);
      expect(repository.listPortfolioVersions(request.portfolioId)).toEqual([]);
    } finally {
      repository.close();
    }
  });

  it("marks an approved portfolio stale after a case replan and restores history only as a draft", () => {
    const { repository, floor, request } = setup();
    try {
      repository.savePortfolioDraft(request, actor);
      const preview = previewPlanningPortfolio(repository, request);
      const version = approvePlanningPortfolio(repository, request, preview.previewHash, "Approve initial focus set.", actor);
      repository.commitWorld({
        ...floor,
        currentReality: { ...floor.currentReality, baselineState: `${floor.currentReality.baselineState} Capacity is temporarily lower.` }
      }, actor, "approved_replan", "Reflect lower capacity.");
      expect(inspectPlanningPortfolio(repository, request.portfolioId)).toMatchObject({
        status: "stale",
        changedCases: [{ caseId: floor.case.id, approvedVersionId: floor.planVersions.at(-1)?.id }]
      });
      const restored = restorePortfolioVersionToDraft(repository, request.portfolioId, version.id, actor);
      expect(restored).toMatchObject({ status: "draft", currentVersionId: version.id });
      expect(repository.listPortfolioVersions(request.portfolioId)).toHaveLength(1);
    } finally {
      repository.close();
    }
  });
});
