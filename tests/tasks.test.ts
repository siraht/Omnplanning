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

  it("maps every project completion requirement to accepted evidence before completion", () => {
    const base = buildSampleWorld();
    const taskId = base.tasks[0].id;
    const contract = {
      deliverable: "Installed and accepted mobility system",
      requiredEvidence: ["Load-test record", "Owner acceptance"],
      projectId: "mobility",
      sourceTaskId: "install",
      approvedPreviewHash: "preview-hash"
    };
    const evidence = ["load-test", "acceptance"].map((id, index) => ({
      schemaVersion: 1 as const,
      id,
      createdAt: `2026-07-17T18:0${index}:00.000Z`,
      provenance: ["accepted project proof"],
      sourceType: "task_event" as const,
      sourceRecordId: `${id}-source`,
      observation: id === "load-test" ? "The declared load test passed." : "The owner signed acceptance.",
      timestamp: `2026-07-17T18:0${index}:00.000Z`,
      affectedVariables: ["project completion"],
      affectedRoutes: [base.routes[0].id],
      descriptiveStrength: "strong" as const,
      direction: "positive" as const,
      reliability: "high" as const,
      freshness: "fresh" as const,
      dependencyLinks: [], duplicateEvidenceLinks: [], reviewStatus: "no_change" as const
    }));
    const withContract = {
      ...base,
      evidence,
      tasks: base.tasks.map((task) => task.id === taskId ? { ...task, completionContract: contract } : task),
      graph: { ...base.graph, nodes: base.graph.nodes.map((task) => task.id === taskId ? { ...task, completionContract: contract } : task) }
    };
    const started = transitionTask(withContract, taskId, { status: "in_progress", rationale: "Started installation." });
    expect(() => transitionTask(started, taskId, {
      status: "completed", rationale: "Only one proof attached.", completionEvidenceIds: ["load-test"],
      completionEvidenceClaims: [{ requirement: "Load-test record", evidenceId: "load-test" }]
    })).toThrow(/missing: Owner acceptance/);

    const completed = transitionTask(started, taskId, {
      status: "completed",
      rationale: "Both declared completion requirements are supported by reviewed records.",
      completionEvidenceIds: ["load-test", "acceptance"],
      completionEvidenceClaims: [
        { requirement: "Load-test record", evidenceId: "load-test" },
        { requirement: "Owner acceptance", evidenceId: "acceptance" }
      ]
    });
    expect(completed.tasks[0].execution).toMatchObject({
      status: "completed",
      completionEvidenceClaims: [
        { requirement: "Load-test record", evidenceId: "load-test" },
        { requirement: "Owner acceptance", evidenceId: "acceptance" }
      ]
    });
  });
});
