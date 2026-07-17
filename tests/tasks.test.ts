import { describe, expect, it } from "vitest";
import { transitionTask } from "../src/execution/tasks.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";

describe("task execution transitions", () => {
  it("moves queued work into progress in both task and graph projections", () => {
    const world = buildSampleWorld();
    const taskId = world.tasks[0].id;
    const updated = transitionTask(world, taskId, {
      status: "in_progress",
      rationale: "The user started the prospect list."
    });
    expect(updated.tasks[0].execution).toMatchObject({ status: "in_progress" });
    expect(updated.graph.nodes.find((node) => node.id === taskId)?.execution).toMatchObject({
      status: "in_progress"
    });
  });

  it("rejects invalid and evidence-free completion", () => {
    const world = buildSampleWorld();
    const taskId = world.tasks[0].id;
    expect(() => transitionTask(world, taskId, { status: "completed", rationale: "Done" })).toThrow(
      /cannot transition/
    );
    const started = transitionTask(world, taskId, { status: "in_progress", rationale: "Started" });
    expect(() => transitionTask(started, taskId, { status: "completed", rationale: "Done" })).toThrow(
      /accepted evidence/
    );
  });

  it("completes only with an accepted evidence record", () => {
    const world = buildSampleWorld();
    const taskId = world.tasks[0].id;
    const evidence = {
      schemaVersion: 1 as const,
      id: "evidence-task-complete",
      createdAt: "2026-07-17T18:00:00.000Z",
      provenance: ["accepted task observation"],
      sourceType: "task_event" as const,
      sourceRecordId: "task-complete-source",
      observation: "The prospect list contains thirty reviewed entries.",
      timestamp: "2026-07-17T18:00:00.000Z",
      affectedVariables: ["prospect list count"],
      affectedRoutes: [world.routes[0].id],
      descriptiveStrength: "strong" as const,
      direction: "positive" as const,
      reliability: "high" as const,
      freshness: "fresh" as const,
      dependencyLinks: [],
      duplicateEvidenceLinks: [],
      reviewStatus: "no_change" as const
    };
    const started = transitionTask(
      { ...world, evidence: [evidence] },
      taskId,
      { status: "in_progress", rationale: "Started" }
    );
    const completed = transitionTask(started, taskId, {
      status: "completed",
      rationale: "Verified from the accepted prospect-list observation.",
      completionEvidenceIds: [evidence.id]
    });
    expect(completed.tasks[0].execution).toMatchObject({
      status: "completed",
      completionEvidenceIds: [evidence.id]
    });
  });
});
