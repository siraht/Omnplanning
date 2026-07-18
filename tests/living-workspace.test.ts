import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import {
  applyReinterviewResponse,
  createMonitoringCheck,
  createReinterviewPrompt,
  deleteMonitoringCheck,
  dismissReinterviewPrompt,
  evaluateMonitoringChecks,
  previewReinterviewResponse,
  transitionMonitoringCheck,
  updateMonitoringCheck,
  updateNotificationPreferences
} from "../src/monitoring/workflow.js";

const actor = { actorId: "test-user", actorType: "user" as const, source: "test" };

describe("living workspace contracts", () => {
  it("updates all per-case notification preferences as a validated world change", () => {
    const world = updateNotificationPreferences(buildSampleWorld(), {
      onLaunchDigest: false,
      osNotifications: true,
      highUrgencyOnly: false
    }, actor, new Date("2026-07-17T12:00:00.000Z"));
    expect(world.monitoring.notificationPreferences).toEqual({ onLaunchDigest: false, osNotifications: true, highUrgencyOnly: false });
    expect(world.monitoring.provenance).toContain("user-updated notification preferences");
    expect(() => updateNotificationPreferences(world, { onLaunchDigest: true, osNotifications: "yes", highUrgencyOnly: true }, actor)).toThrow();
  });

  it("creates, edits, evaluates, transitions, and deletes linked monitoring checks", () => {
    let world = buildSampleWorld();
    const routeId = world.routes[0].id;
    const taskId = world.tasks[0].id;
    world = createMonitoringCheck(world, {
      kind: "tripwire", label: "Prospect response", condition: "No qualified reply by Friday",
      dueAt: "2026-07-18T12:00:00.000Z", routeIds: [routeId], taskIds: [taskId]
    }, actor, new Date("2026-07-17T12:00:00.000Z"), "check-1");
    expect(world.monitoring.checks[0]).toMatchObject({ id: "check-1", status: "watching", routeIds: [routeId], taskIds: [taskId] });
    expect(world.monitoring.tripwires).toContain("No qualified reply by Friday");

    world = updateMonitoringCheck(world, "check-1", {
      kind: "stop_loss", label: "Prospect response", condition: "Pause after two failed outreach cycles",
      dueAt: "2026-07-18T12:00:00.000Z", routeIds: [routeId], taskIds: [taskId]
    }, actor, new Date("2026-07-17T13:00:00.000Z"));
    expect(world.monitoring.tripwires).not.toContain("No qualified reply by Friday");
    expect(world.monitoring.stopLosses).toContain("Pause after two failed outreach cycles");

    const evaluated = evaluateMonitoringChecks(world, actor, new Date("2026-07-19T12:00:00.000Z"));
    world = evaluated.world;
    expect(evaluated.changedIds).toEqual(["check-1"]);
    expect(world.monitoring.checks[0]).toMatchObject({ status: "overdue" });

    world = transitionMonitoringCheck(world, "check-1", "triggered", "Two outreach cycles failed.", [], actor, new Date("2026-07-19T13:00:00.000Z"));
    expect(world.monitoring.checks[0]).toMatchObject({ status: "triggered", evidenceIds: [] });
    world = transitionMonitoringCheck(world, "check-1", "cleared", "A qualified reply arrived.", [], actor, new Date("2026-07-20T13:00:00.000Z"));
    expect(world.monitoring.checks[0].status).toBe("cleared");
    world = deleteMonitoringCheck(world, "check-1", actor, new Date("2026-07-21T13:00:00.000Z"));
    expect(world.monitoring.checks).toEqual([]);
    expect(world.monitoring.stopLosses).not.toContain("Pause after two failed outreach cycles");
  });

  it("previews and applies exact reinterview responses without touching forecasts", () => {
    let world = buildSampleWorld();
    world = createReinterviewPrompt(world, {
      question: "How many hours did delivery require?", reason: "Capacity remains uncertain.",
      affectedUncertainty: "service hours", expectedDecisionImpact: "high", urgency: "high", answerType: "text"
    }, actor, new Date("2026-07-17T12:00:00.000Z"), "prompt-1");
    const preview = previewReinterviewResponse(world, "prompt-1", "Six hours", "Measured from the accepted timesheet.");
    expect(preview).toMatchObject({ changesForecastState: false, changesProbabilityState: false, changes: { promptStatusAfter: "answered" } });
    const forecastsBefore = world.computationRuns;
    world = applyReinterviewResponse(world, preview, actor, new Date("2026-07-17T13:00:00.000Z"));
    expect(world.reinterviewQueue.find((item) => item.id === "prompt-1")).toMatchObject({ status: "answered", response: { answer: "Six hours" } });
    expect(world.currentReality.knownFacts).toContain("How many hours did delivery require? — Six hours");
    expect(world.computationRuns).toEqual(forecastsBefore);
    expect(() => applyReinterviewResponse(world, preview, actor)).toThrow(/already answered/);
  });

  it("preserves dismissed prompts with rationale", () => {
    let world = createReinterviewPrompt(buildSampleWorld(), {
      question: "Is this still relevant?", reason: "The uncertainty may be stale.", affectedUncertainty: "scope",
      expectedDecisionImpact: "low", urgency: "low", answerType: "text"
    }, actor, new Date("2026-07-17T12:00:00.000Z"), "prompt-dismiss");
    world = dismissReinterviewPrompt(world, "prompt-dismiss", "The route was retired.", actor, new Date("2026-07-17T13:00:00.000Z"));
    expect(world.reinterviewQueue.at(-1)).toMatchObject({ status: "dismissed", dismissal: { rationale: "The route was retired." } });
  });
});
