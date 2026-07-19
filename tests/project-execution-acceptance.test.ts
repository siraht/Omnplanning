import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { PlanningWorld } from "../src/domain/schema.js";
import { validatePlanningWorld } from "../src/domain/validation.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { resolveTaskActivationGate, taskPrerequisiteBlockers, transitionTask } from "../src/execution/tasks.js";
import { applyProjectIntegration, previewProjectIntegration } from "../src/planning/projectIntegration.js";

const projectId = "third-space-deck-mobility";
const actor = { actorId: "field-owner", actorType: "user" as const, source: "project execution acceptance" };

function corpus(): any {
  return JSON.parse(readFileSync(resolve("examples/project-dogfood-corpus.json"), "utf8"));
}

function addAcceptedEvidence(world: PlanningWorld, id: string, observation: string): PlanningWorld {
  const evidence = {
    schemaVersion: 1 as const,
    id,
    createdAt: "2026-07-18T20:00:00.000Z",
    provenance: ["field execution acceptance fixture", `observation:${observation}`],
    sourceType: "file_upload" as const,
    sourceRecordId: `source:${id}`,
    observation,
    timestamp: "2026-07-18T20:00:00.000Z",
    affectedVariables: ["project task completion"],
    affectedRoutes: [world.routes[0].id],
    descriptiveStrength: "strong" as const,
    direction: "positive" as const,
    reliability: "high" as const,
    freshness: "fresh" as const,
    dependencyLinks: [],
    duplicateEvidenceLinks: [],
    reviewStatus: "no_change" as const
  };
  return { ...world, evidence: [...world.evidence, evidence] };
}

function completeProjectLayer(initial: PlanningWorld, pass: string): PlanningWorld {
  let world = initial;
  const projectTaskIds = world.tasks.filter((task) => task.id.startsWith(`project:${projectId}:task:`)).map((task) => task.id).sort();
  let evidenceOrdinal = 0;
  for (let iteration = 0; iteration < projectTaskIds.length + 2; iteration += 1) {
    let progress = false;
    for (const taskId of projectTaskIds) {
      let task = world.tasks.find((candidate) => candidate.id === taskId)!;
      if (task.execution?.status === "completed") continue;
      for (const gate of task.activationGates?.filter((candidate) => candidate.status === "pending") ?? []) {
        const evidenceClaims = gate.requiredEvidence.map((requirement) => {
          const evidenceId = `${pass}:gate:${evidenceOrdinal++}`;
          world = addAcceptedEvidence(world, evidenceId, requirement);
          return { requirement, evidenceId };
        });
        world = resolveTaskActivationGate(world, taskId, gate.id, {
          rationale: `Accepted every declared gate artifact during ${pass}.`,
          evidenceClaims
        }, new Date("2026-07-18T20:01:00.000Z"));
        progress = true;
      }
      task = world.tasks.find((candidate) => candidate.id === taskId)!;
      if (taskPrerequisiteBlockers(world, taskId).length) continue;
      if (task.execution?.status === "queued" || task.execution?.status === "blocked") {
        world = transitionTask(world, taskId, { status: "in_progress", rationale: `All prerequisites and activation gates are clear for ${pass}.` });
        progress = true;
      }
      task = world.tasks.find((candidate) => candidate.id === taskId)!;
      if (task.execution?.status !== "in_progress") continue;
      const claims = task.completionContract!.requiredEvidence.map((requirement) => {
        const evidenceId = `${pass}:completion:${evidenceOrdinal++}`;
        world = addAcceptedEvidence(world, evidenceId, requirement);
        return { requirement, evidenceId };
      });
      world = transitionTask(world, taskId, {
        status: "completed",
        rationale: `Mapped every exact completion requirement to accepted evidence during ${pass}.`,
        completionEvidenceIds: [...new Set(claims.map((claim) => claim.evidenceId))],
        completionEvidenceClaims: claims
      });
      progress = true;
    }
    if (projectTaskIds.every((taskId) => world.tasks.find((task) => task.id === taskId)?.execution?.status === "completed")) return world;
    if (!progress) throw new Error(`project execution acceptance stalled during ${pass}`);
  }
  throw new Error(`project execution acceptance exceeded its deterministic pass budget during ${pass}`);
}

describe("field project execution acceptance", () => {
  it("completes, revises, revalidates, and recompletes a packaged project through exact evidence contracts", () => {
    const request = corpus();
    const base = buildSampleWorld();
    const preview = previewProjectIntegration(base, request, projectId);
    const integrated = applyProjectIntegration(base, request, projectId, preview.previewHash, actor);

    const completed = completeProjectLayer(integrated, "first-pass");
    const firstPassTasks = completed.tasks.filter((task) => task.id.startsWith(`project:${projectId}:task:`));
    expect(firstPassTasks).toHaveLength(19);
    expect(firstPassTasks.every((task) => task.execution?.status === "completed")).toBe(true);
    expect(firstPassTasks.every((task) => task.execution?.completionEvidenceClaims?.length === task.completionContract?.requiredEvidence.length)).toBe(true);
    expect(firstPassTasks.flatMap((task) => task.activationGates ?? []).every((gate) => gate.status === "satisfied")).toBe(true);
    expect(validatePlanningWorld(completed)).toMatchObject({ ok: true, errors: [] });

    const revisedRequest = structuredClone(request);
    const project = revisedRequest.projects.find((candidate: any) => candidate.projectId === projectId);
    project.tasks.find((task: any) => task.id === "measure-deck").completionEvidence.push("Revised dimensional review record");
    const revisionPreview = previewProjectIntegration(completed, revisedRequest, projectId);
    expect(revisionPreview.effects.revalidationTaskIds.length).toBeGreaterThan(1);
    const reapplied = applyProjectIntegration(completed, revisedRequest, projectId, revisionPreview.previewHash, actor);
    const revalidationTasks = reapplied.tasks.filter((task) => revisionPreview.effects.revalidationTaskIds.includes(task.id));
    expect(revalidationTasks.every((task) => task.execution?.status === "queued")).toBe(true);
    expect(reapplied.tasks.find((task) => task.id.endsWith("obtain-final-acceptance"))?.activationGates).toEqual(expect.arrayContaining([expect.objectContaining({ status: "satisfied" })]));

    const recompleted = completeProjectLayer(reapplied, "revision-pass");
    expect(recompleted.tasks.filter((task) => task.id.startsWith(`project:${projectId}:task:`)).every((task) => task.execution?.status === "completed")).toBe(true);
    expect(recompleted.tasks.find((task) => task.id.endsWith("measure-deck"))?.execution?.completionEvidenceClaims).toEqual(expect.arrayContaining([
      expect.objectContaining({ requirement: "Revised dimensional review record" })
    ]));
    expect(validatePlanningWorld(recompleted)).toMatchObject({ ok: true, errors: [] });
  });
});
