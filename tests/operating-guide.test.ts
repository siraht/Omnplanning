import { describe, expect, it } from "vitest";
import { buildOperatingGuide, OperatingGuideUnavailableError } from "../src/planning/operatingGuide.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";
import { buildRoutePlanFixture } from "./helpers/routePlanFixture.js";

describe("approved operating guide", () => {
  it("fails closed when no approved backwards route plan exists", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a pilot");
    expect(() => buildOperatingGuide(world)).toThrow(OperatingGuideUnavailableError);
  });

  it("derives backwards phases, commitment ladders, and playbooks from the frozen request", () => {
    const { world, result } = buildRoutePlanFixture();
    const guide = buildOperatingGuide(world);
    const recommended = guide.routes.find((route) => route.routeId === result.comparison.recommendedRouteId)!;

    expect(guide.source.requestHash).toBe(result.requestHash);
    expect(guide.semantics).toContain("no inferred outcome probabilities");
    expect(JSON.stringify(guide)).not.toMatch(/numericProbability|probabilityLift|routeSupport/);
    expect(recommended.backwardsPhases.map((phase) => phase.duePeriod)).toEqual([6, 4]);
    expect(recommended.backwardsPhases[0].distanceFromOutcome).toBe(0);
    expect(recommended.backwardsPhases.flatMap((phase) => phase.workItems).map((item) => item.kind)).toEqual(
      expect.arrayContaining(["task", "maintenance", "evidence"])
    );
    expect(recommended.evidenceGates[0].resolutionRule).toContain("frozen rubric");
    expect(recommended.risks[0]).toMatchObject({ mitigation: "Keep scope bounded" });
    expect(recommended.stopConditions[0].trigger).toContain("breached twice");
    expect(recommended.commitmentLadder.map((stage) => stage.posture)).toEqual(["probe", "hedge", "commit", "maintain", "exit"]);
    expect(recommended.commitmentLadder.filter((stage) => stage.active)).toHaveLength(1);
    expect(recommended.currentPosture).toBe(result.comparison.recommendationStatus === "stable" ? "commit" : "probe");
  });

  it("uses infeasibility and triggered monitoring as explicit exit gates", () => {
    const infeasible = buildRoutePlanFixture({ infeasibleFirst: true });
    const infeasibleGuide = buildOperatingGuide(infeasible.world);
    expect(infeasibleGuide.routes[0]).toMatchObject({ feasibility: "infeasible", currentPosture: "exit" });
    expect(infeasibleGuide.routes[0].hardConstraintFailures.length).toBeGreaterThan(0);

    const fixture = buildRoutePlanFixture();
    const routeId = fixture.result.comparison.recommendedRouteId!;
    const taskId = fixture.result.plans.find((plan) => plan.routeId === routeId)!.nodes.find((node) => node.kind === "task")!.id;
    const triggered = {
      ...fixture.world,
      monitoring: {
        ...fixture.world.monitoring,
        checks: fixture.world.monitoring.checks.map((check, index) => index === 0 ? {
          ...check,
          kind: "stop_loss" as const,
          routeIds: [routeId],
          taskIds: [taskId],
          status: "triggered" as const,
          statusReason: "Observed twice",
          triggeredAt: new Date().toISOString()
        } : check)
      }
    };
    const route = buildOperatingGuide(triggered).routes.find((item) => item.routeId === routeId)!;
    expect(route.currentPosture).toBe("exit");
    expect(route.postureReason).toContain("triggered");
    expect(route.stopConditions[0].monitoringStatus).toBe("triggered");
  });
});
