import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { validatePlanningWorld } from "../src/domain/validation.js";
import {
  applyProjectIntegration,
  previewProjectIntegration
} from "../src/planning/projectIntegration.js";
import { resolveTaskActivationGate } from "../src/execution/tasks.js";
import { transitionMonitoringCheck } from "../src/monitoring/workflow.js";

const actor = { actorId: "planner", actorType: "user" as const, source: "project integration test" };
const projectId = "third-space-deck-mobility";

function corpus(): unknown {
  return JSON.parse(readFileSync(resolve("examples/project-dogfood-corpus.json"), "utf8"));
}

function lifeCorpus(): any {
  return JSON.parse(readFileSync(resolve("examples/life-goal-dogfood-corpus.json"), "utf8"));
}

describe("approved project integration", () => {
  it("previews exact case effects without changing the planning world", () => {
    const world = buildSampleWorld();
    const before = structuredClone(world);
    const preview = previewProjectIntegration(world, corpus(), projectId);
    expect(preview).toMatchObject({
      committed: false,
      caseId: world.case.id,
      projectId,
      analysis: {
        status: "completed",
        selectedRouteId: "fabrication-route=qualified-fabricator|mobility-mechanism=lift-end-wheels"
      },
      effects: {
        executableTasks: 19,
        blockedTasks: 1,
        decisionRecords: 2,
        replacesPriorProjectLayer: false,
        policyContextChanged: true,
        invalidatedRouteAssessmentIds: [world.routes[0].outcomeProbabilityAssessment.id]
      }
    });
    expect(preview.effects.changes.find((change) => change.entityType === "task")).toMatchObject({
      addedIds: expect.arrayContaining([`project:${projectId}:task:measure-deck`]),
      updatedIds: [],
      removedIds: [],
      unchangedIds: []
    });
    expect(preview.previewHash).toHaveLength(64);
    expect(world).toEqual(before);
  });

  it("compiles the approved route into tasks, graph dependencies, decisions, and a frozen run", () => {
    const world = buildSampleWorld();
    const request = corpus();
    const preview = previewProjectIntegration(world, request, projectId);
    const integrated = applyProjectIntegration(
      world,
      request,
      projectId,
      preview.previewHash,
      actor,
      { now: new Date("2026-07-18T17:00:00.000Z") }
    );
    const prefix = `project:${projectId}:`;
    const projectTasks = integrated.tasks.filter((task) => task.id.startsWith(`${prefix}task:`));
    const projectDecisions = integrated.decisions.filter((decision) => decision.id.startsWith(`${prefix}decision:`));
    expect(projectTasks).toHaveLength(preview.effects.executableTasks);
    expect(projectTasks.find((task) => task.id.endsWith("measure-deck"))?.completionContract).toMatchObject({
      projectId,
      sourceTaskId: "measure-deck",
      deliverable: expect.any(String),
      requiredEvidence: expect.any(Array),
      approvedPreviewHash: preview.previewHash
    });
    expect(projectTasks.find((task) => task.id.endsWith("obtain-final-acceptance"))?.execution).toMatchObject({
      status: "blocked",
      rationale: expect.stringContaining("approval from")
    });
    expect(projectTasks.find((task) => task.id.endsWith("obtain-final-acceptance"))?.activationGates).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "approval", owner: expect.any(String), status: "pending", requiredEvidence: expect.any(Array) })
    ]));
    expect(projectDecisions).toHaveLength(2);
    expect(projectDecisions.every((decision) => decision.approvalState === "approved")).toBe(true);
    expect(integrated.graph.edges.filter((edge) => edge.id.startsWith(prefix))).toHaveLength(preview.effects.dependencyEdges);
    expect(integrated.computationRuns.at(-1)).toMatchObject({
      id: expect.stringMatching(/^project:third-space-deck-mobility:run:/),
      methodUsed: "bounded_exhaustive_project_route_analysis",
      inputsHash: preview.requestHash,
      outputs: {
        selectedRouteId: preview.analysis.selectedRouteId,
        approvedPreviewHash: preview.previewHash
      }
    });
    expect(integrated.routes[0].outcomeProbabilityAssessment).toMatchObject({
      valueMode: "unquantified",
      modelClass: "unquantified after project execution policy change",
      qualitativeStatus: "insufficient_history"
    });
    expect(integrated.routes[0].outcomeProbabilityAssessment.provenance.at(-1)).toContain(preview.previewHash);
    expect(validatePlanningWorld(integrated)).toMatchObject({ ok: true, errors: [] });
  });

  it("rejects stale approval and preserves execution only for byte-identical source tasks", () => {
    const world = buildSampleWorld();
    const request = corpus() as any;
    const preview = previewProjectIntegration(world, request, projectId);
    const changedWorld = { ...world, updatedAt: "2026-07-18T17:01:00.000Z" };
    expect(() => applyProjectIntegration(changedWorld, request, projectId, preview.previewHash, actor)).toThrow(/stale/);

    const integrated = applyProjectIntegration(world, request, projectId, preview.previewHash, actor);
    const unrelatedEdit = structuredClone(request);
    const unrelatedProject = unrelatedEdit.projects.find((candidate: any) => candidate.projectId !== projectId);
    unrelatedProject.outcome += " with an unrelated wording revision";
    const unrelatedPreview = previewProjectIntegration(integrated, unrelatedEdit, projectId);
    expect(unrelatedPreview.requestHash).not.toBe(preview.requestHash);
    expect(unrelatedPreview.projectSourceHash).toBe(preview.projectSourceHash);
    expect(unrelatedPreview.effects.policyContextChanged).toBe(false);
    expect(unrelatedPreview.effects.invalidatedRouteAssessmentIds).toEqual([]);
    const retainedId = `project:${projectId}:task:measure-deck`;
    const advanced = {
      ...integrated,
      tasks: integrated.tasks.map((task) => task.id === retainedId && task.execution
        ? { ...task, execution: { ...task.execution, status: "in_progress" as const, rationale: "Work started." } }
        : task),
      graph: {
        ...integrated.graph,
        nodes: integrated.graph.nodes.map((node) => node.id === retainedId && node.execution
          ? { ...node, execution: { ...node.execution, status: "in_progress" as const, rationale: "Work started." } }
          : node)
      }
    };
    const revisedPreview = previewProjectIntegration(advanced, request, projectId);
    expect(revisedPreview.effects.policyContextChanged).toBe(false);
    expect(revisedPreview.effects.invalidatedRouteAssessmentIds).toEqual([]);
    expect(revisedPreview.effects.changes.find((change) => change.entityType === "task")?.unchangedIds).toHaveLength(19);
    const reapplied = applyProjectIntegration(advanced, request, projectId, revisedPreview.previewHash, actor);
    expect(reapplied.tasks.find((task) => task.id === retainedId)?.execution?.status).toBe("in_progress");

    const project = request.projects.find((candidate: any) => candidate.projectId === projectId);
    project.tasks.find((task: any) => task.id === "measure-deck").label += " precisely";
    const editedPreview = previewProjectIntegration(reapplied, request, projectId);
    expect(editedPreview.effects.policyContextChanged).toBe(true);
    expect(editedPreview.effects.changes.find((change) => change.entityType === "task")?.updatedIds).toContain(retainedId);
    const edited = applyProjectIntegration(reapplied, request, projectId, editedPreview.previewHash, actor);
    expect(edited.tasks.find((task) => task.id === retainedId)?.execution?.status).toBe("queued");
  });

  it("preserves satisfied external gates across byte-identical project reapproval", () => {
    const world = buildSampleWorld();
    const request = corpus();
    const preview = previewProjectIntegration(world, request, projectId);
    const integrated = applyProjectIntegration(world, request, projectId, preview.previewHash, actor);
    const gatedTask = integrated.tasks.find((task) => task.activationGates?.some((gate) => gate.status === "pending"));
    const gate = gatedTask?.activationGates?.find((candidate) => candidate.status === "pending");
    expect(gatedTask).toBeDefined();
    expect(gate).toBeDefined();
    const evidence = {
      schemaVersion: 1 as const,
      id: "project-gate-proof",
      createdAt: "2026-07-18T18:00:00.000Z",
      provenance: ["accepted project gate evidence"],
      sourceType: "file_upload" as const,
      sourceRecordId: "project-gate-source",
      observation: "The external owner satisfied the declared project gate.",
      timestamp: "2026-07-18T18:00:00.000Z",
      affectedVariables: ["project activation gate"],
      affectedRoutes: [integrated.routes[0].id],
      descriptiveStrength: "strong" as const,
      direction: "positive" as const,
      reliability: "high" as const,
      freshness: "fresh" as const,
      dependencyLinks: [],
      duplicateEvidenceLinks: [],
      reviewStatus: "no_change" as const
    };
    const withEvidence = { ...integrated, evidence: [...integrated.evidence, evidence] };
    const resolved = resolveTaskActivationGate(withEvidence, gatedTask!.id, gate!.id, {
      rationale: "Reviewed accepted evidence against every declared gate requirement.",
      evidenceClaims: gate!.requiredEvidence.map((requirement) => ({ requirement, evidenceId: evidence.id }))
    }, new Date("2026-07-18T18:01:00.000Z"));

    const reapprovalPreview = previewProjectIntegration(resolved, request, projectId);
    expect(reapprovalPreview.effects.policyContextChanged).toBe(false);
    expect(reapprovalPreview.effects.changes.find((change) => change.entityType === "task")?.unchangedIds).toContain(gatedTask!.id);
    const reapplied = applyProjectIntegration(resolved, request, projectId, reapprovalPreview.previewHash, actor);
    expect(reapplied.tasks.find((task) => task.id === gatedTask!.id)).toMatchObject({
      activationGates: [{
        id: gate!.id,
        status: "satisfied",
        evidenceClaims: gate!.requiredEvidence.map((requirement) => ({ requirement, evidenceId: evidence.id }))
      }],
      execution: { status: "queued" }
    });
    expect(validatePlanningWorld(reapplied)).toMatchObject({ ok: true, errors: [] });
  });

  it("requires revalidation of completed downstream work when an upstream source task changes", () => {
    const world = buildSampleWorld();
    const request = corpus() as any;
    const preview = previewProjectIntegration(world, request, projectId);
    const integrated = applyProjectIntegration(world, request, projectId, preview.previewHash, actor);
    const upstreamId = `project:${projectId}:task:measure-deck`;
    const dependentId = integrated.graph.edges.find((edge) => edge.fromNodeId === upstreamId && edge.type === "enables")?.toNodeId;
    expect(dependentId).toBeDefined();
    const completed = {
      ...integrated,
      tasks: integrated.tasks.map((task) => [upstreamId, dependentId].includes(task.id) && task.execution
        ? { ...task, execution: { ...task.execution, status: "completed" as const, rationale: "Previously accepted.", completionEvidenceIds: ["historic-proof"] } }
        : task),
      graph: {
        ...integrated.graph,
        nodes: integrated.graph.nodes.map((task) => [upstreamId, dependentId].includes(task.id) && task.execution
          ? { ...task, execution: { ...task.execution, status: "completed" as const, rationale: "Previously accepted.", completionEvidenceIds: ["historic-proof"] } }
          : task)
      }
    };
    const editedRequest = structuredClone(request);
    editedRequest.projects.find((candidate: any) => candidate.projectId === projectId).tasks.find((task: any) => task.id === "measure-deck").label += " under the revised acceptance wording";

    const editedPreview = previewProjectIntegration(completed, editedRequest, projectId);
    expect(editedPreview.effects.revalidationTaskIds).toEqual(expect.arrayContaining([upstreamId, dependentId!]));
    expect(editedPreview.effects.changes.find((change) => change.entityType === "task")?.updatedIds).toEqual(expect.arrayContaining([upstreamId, dependentId!]));
    const reapplied = applyProjectIntegration(completed, editedRequest, projectId, editedPreview.previewHash, actor);
    expect(reapplied.tasks.find((task) => task.id === upstreamId)?.execution).toMatchObject({ status: "queued", rationale: expect.stringContaining("requires revalidation") });
    expect(reapplied.tasks.find((task) => task.id === dependentId)?.execution).toMatchObject({ status: "queued", rationale: expect.stringContaining("requires revalidation") });
  });

  it("clears numeric forecasts when an approved project changes the execution policy", () => {
    const base = buildSampleWorld();
    const numeric: typeof base = {
      ...base,
      routes: base.routes.map((route) => ({
        ...route,
        outcomeProbabilityAssessment: {
          ...route.outcomeProbabilityAssessment,
          valueMode: "numeric" as const,
          numericProbability: 0.62,
          qualitativeStatus: undefined
        }
      }))
    };
    const preview = previewProjectIntegration(numeric, corpus(), projectId);
    const integrated = applyProjectIntegration(numeric, corpus(), projectId, preview.previewHash, actor);

    expect(preview.effects.invalidatedRouteAssessmentIds).toEqual(["pa-bootstrap-outcome"]);
    expect(integrated.routes[0].outcomeProbabilityAssessment.numericProbability).toBeUndefined();
    expect(integrated.routes[0].outcomeProbabilityAssessment.valueMode).toBe("unquantified");
    expect(integrated.computationRuns.at(-1)?.outputs.invalidatedRouteAssessmentIds).toEqual([
      "pa-bootstrap-outcome"
    ]);
    expect(validatePlanningWorld(integrated)).toMatchObject({ ok: true, errors: [] });
  });

  it("compiles life protections and replan triggers into ordinary evidence-backed monitoring", () => {
    const world = buildSampleWorld();
    const request = lifeCorpus();
    const lifeProjectId = "enduring-partnership-and-family-life";
    const preview = previewProjectIntegration(world, request, lifeProjectId);
    expect(preview.effects.monitoringChecks).toBeGreaterThanOrEqual(5);

    const integrated = applyProjectIntegration(world, request, lifeProjectId, preview.previewHash, actor, { now: new Date("2026-07-18T17:00:00.000Z") });
    const prefix = `project:${lifeProjectId}:monitor:`;
    const checks = integrated.monitoring.checks.filter((check) => check.id.startsWith(prefix));
    expect(checks).toHaveLength(preview.effects.monitoringChecks);
    expect(checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "stop_loss", status: "watching", label: expect.stringContaining("Protected floor") }),
      expect.objectContaining({ kind: "tripwire", status: "watching", label: "Life-direction replan trigger" })
    ]));
    expect(checks.flatMap((check) => check.taskIds).every((taskId) => integrated.tasks.some((task) => task.id === taskId))).toBe(true);

    const triggered = transitionMonitoringCheck(integrated, checks.find((check) => check.kind === "tripwire")!.id, "triggered", "Observed evidence invalidated the current direction.", [], actor, new Date("2026-07-19T17:00:00.000Z"));
    expect(triggered.monitoring.checks.find((check) => check.id === checks.find((item) => item.kind === "tripwire")!.id)).toMatchObject({ status: "triggered", statusReason: "Observed evidence invalidated the current direction." });
    expect(validatePlanningWorld(triggered)).toMatchObject({ ok: true, errors: [] });
  });

  it("compiles prospective recurring occurrences as distinct executable case work", () => {
    const world = buildSampleWorld();
    const request = corpus() as any;
    const project = request.projects.find((candidate: any) => candidate.projectId === projectId);
    project.executionModel = {
      periods: 130,
      periodsPerYear: 52,
      periodLabel: "week",
      schedulingDirection: "forward",
      resources: [{ id: "operator", label: "Operator capacity", capacityPerPeriod: 4, capacityByPeriod: {} }]
    };
    for (const task of project.tasks.filter((candidate: any) => candidate.kind === "atomic")) task.schedule = {
      resourceRequirements: { operator: 1 }, durationPeriods: 1, earliestPeriod: 1, procurementLeadPeriods: 0
    };
    const practice = project.tasks.find((task: any) => task.id === "measure-deck");
    practice.executionPattern = "recurring";
    practice.cadence = {
      occurrencesPerYear: 4,
      startsInYear: 1,
      endsInYear: 2,
      reviewEvidence: ["Quarterly mobility evidence"],
      lifecycle: { status: "piloting", asOfYear: 1, rationale: "Test the measurement practice for two years." },
      seasonalWindows: [],
      missedCycles: [],
      continuationRule: { reviewEveryOccurrences: 4, continueWhen: ["Measurements prevent rework"], pauseWhen: ["Operator capacity is constrained"], stopWhen: ["Two reviews show no useful effect"] }
    };

    const preview = previewProjectIntegration(world, request, projectId);
    expect(preview.analysis.selectedRoute?.occurrenceSchedule).toMatchObject({ status: "feasible", plannedOccurrences: 8 });
    expect(preview.effects.executableTasks).toBe(26);
    const integrated = applyProjectIntegration(world, request, projectId, preview.previewHash, actor);
    const occurrenceTasks = integrated.tasks.filter((task) => task.id.includes("task:measure-deck@y"));
    expect(occurrenceTasks).toHaveLength(8);
    expect(integrated.tasks.some((task) => task.id === `project:${projectId}:task:measure-deck`)).toBe(false);
    expect(occurrenceTasks[0].label).toContain("year 1, occurrence 1");
    expect(validatePlanningWorld(integrated)).toMatchObject({ ok: true, errors: [] });
  });

  it("refuses to compile a bounded-search candidate as though it were a global route result", () => {
    const request = corpus() as any;
    const project = request.projects.find((candidate: any) => candidate.projectId === projectId);
    project.maxRouteCombinations = 2;
    project.routeSearch = { strategy: "deterministic_beam", beamWidth: 2 };
    expect(() => previewProjectIntegration(buildSampleWorld(), request, projectId)).toThrow(/cannot be approved from searched analysis/);
  });
});
