import { describe, expect, it } from "vitest";
import { resolveTaskActivationGate, transitionTask } from "../src/execution/tasks.js";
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

  it("refuses to start downstream work until every graph prerequisite is complete", () => {
    const world = buildSampleWorld();
    const predecessor = world.tasks[0];
    const dependent = { ...predecessor, id: "dependent-task", label: "Publish the accepted result", execution: { ...predecessor.execution!, status: "queued" as const, rationale: "Waiting for prerequisite evidence.", completionEvidenceIds: [] } };
    const withDependency = {
      ...world,
      tasks: [...world.tasks, dependent],
      graph: {
        ...world.graph,
        nodes: [...world.graph.nodes, dependent],
        edges: [...world.graph.edges, {
          id: "dependency-edge", fromNodeId: predecessor.id, toNodeId: dependent.id,
          type: "enables" as const, mechanismAssumptions: ["Declared test dependency"]
        }]
      }
    };
    expect(() => transitionTask(withDependency, dependent.id, { status: "in_progress", rationale: "Starting early." })).toThrow(/task prerequisites are incomplete/);
    const completedPredecessor = {
      ...withDependency,
      tasks: withDependency.tasks.map((task) => task.id === predecessor.id ? { ...task, execution: { ...task.execution!, status: "completed" as const, completionEvidenceIds: ["prior-proof"] } } : task),
      graph: { ...withDependency.graph, nodes: withDependency.graph.nodes.map((task) => task.id === predecessor.id ? { ...task, execution: { ...task.execution!, status: "completed" as const, completionEvidenceIds: ["prior-proof"] } } : task) }
    };
    expect(transitionTask(completedPredecessor, dependent.id, { status: "in_progress", rationale: "Prerequisite is complete." }).tasks.find((task) => task.id === dependent.id)?.execution?.status).toBe("in_progress");
  });

  it("resolves external activation gates only from exact accepted-evidence coverage", () => {
    const base = buildSampleWorld();
    const taskId = base.tasks[0].id;
    const evidence = {
      schemaVersion: 1 as const, id: "approval-proof", createdAt: "2026-07-18T00:00:00.000Z",
      provenance: ["accepted approval"], sourceType: "file_upload" as const, sourceRecordId: "approval-source",
      observation: "The client signed the launch approval.", timestamp: "2026-07-18T00:00:00.000Z",
      affectedVariables: ["launch approval"], affectedRoutes: [base.routes[0].id], descriptiveStrength: "strong" as const,
      direction: "positive" as const, reliability: "high" as const, freshness: "fresh" as const,
      dependencyLinks: [], duplicateEvidenceLinks: [], reviewStatus: "applied" as const
    };
    const activationGates = [{
      id: "approval:launch", kind: "approval" as const, owner: "client", criterion: "Launch accepted",
      requiredEvidence: ["Signed launch approval"], status: "pending" as const
    }];
    const blocked = {
      ...base, evidence: [evidence],
      tasks: base.tasks.map((task) => task.id === taskId ? { ...task, activationGates, execution: { ...task.execution!, status: "blocked" as const, rationale: "Client approval is pending." } } : task),
      graph: { ...base.graph, nodes: base.graph.nodes.map((task) => task.id === taskId ? { ...task, activationGates, execution: { ...task.execution!, status: "blocked" as const, rationale: "Client approval is pending." } } : task) }
    };
    expect(() => transitionTask(blocked, taskId, { status: "in_progress", rationale: "Bypass approval." })).toThrow(/activation gates are unresolved/);
    expect(() => resolveTaskActivationGate(blocked, taskId, "approval:launch", {
      rationale: "Wrong requirement.", evidenceClaims: [{ requirement: "Email", evidenceId: evidence.id }]
    })).toThrow(/missing: Signed launch approval/);
    const resolved = resolveTaskActivationGate(blocked, taskId, "approval:launch", {
      rationale: "The signed approval was reviewed and accepted.",
      evidenceClaims: [{ requirement: "Signed launch approval", evidenceId: evidence.id }]
    }, new Date("2026-07-18T01:00:00.000Z"));
    expect(resolved.tasks[0]).toMatchObject({
      activationGates: [{ status: "satisfied", evidenceClaims: [{ requirement: "Signed launch approval", evidenceId: evidence.id }] }],
      execution: { status: "queued" }
    });
    expect(transitionTask(resolved, taskId, { status: "in_progress", rationale: "Approval and prerequisites are clear." }).tasks[0].execution?.status).toBe("in_progress");
  });
});
