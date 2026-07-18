import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { validatePlanningWorld } from "../src/domain/validation.js";
import {
  applyProjectIntegration,
  previewProjectIntegration
} from "../src/planning/projectIntegration.js";

const actor = { actorId: "planner", actorType: "user" as const, source: "project integration test" };
const projectId = "third-space-deck-mobility";

function corpus(): unknown {
  return JSON.parse(readFileSync(resolve("examples/project-dogfood-corpus.json"), "utf8"));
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
        replacesPriorProjectLayer: false
      }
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
    expect(projectTasks.find((task) => task.id.endsWith("obtain-final-acceptance"))?.execution).toMatchObject({
      status: "blocked",
      rationale: expect.stringContaining("approval from")
    });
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
    expect(validatePlanningWorld(integrated)).toMatchObject({ ok: true, errors: [] });
  });

  it("rejects stale approval and preserves execution only for byte-identical source tasks", () => {
    const world = buildSampleWorld();
    const request = corpus() as any;
    const preview = previewProjectIntegration(world, request, projectId);
    const changedWorld = { ...world, updatedAt: "2026-07-18T17:01:00.000Z" };
    expect(() => applyProjectIntegration(changedWorld, request, projectId, preview.previewHash, actor)).toThrow(/stale/);

    const integrated = applyProjectIntegration(world, request, projectId, preview.previewHash, actor);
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
    const reapplied = applyProjectIntegration(advanced, request, projectId, revisedPreview.previewHash, actor);
    expect(reapplied.tasks.find((task) => task.id === retainedId)?.execution?.status).toBe("in_progress");

    const project = request.projects.find((candidate: any) => candidate.projectId === projectId);
    project.tasks.find((task: any) => task.id === "measure-deck").label += " precisely";
    const editedPreview = previewProjectIntegration(reapplied, request, projectId);
    const edited = applyProjectIntegration(reapplied, request, projectId, editedPreview.previewHash, actor);
    expect(edited.tasks.find((task) => task.id === retainedId)?.execution?.status).toBe("queued");
  });
});
