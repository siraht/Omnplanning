import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { caseStatus, diagnoseInstallation, listWorkspaceCases, showCase, triageWorkspace } from "../src/cliWorkspace.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { PlanningRepository } from "../src/storage/repository.js";

const temporaryDirectories: string[] = [];

function repositoryWithSample(
  configure?: (world: ReturnType<typeof buildSampleWorld>) => void
): { repository: PlanningRepository; caseId: string; path: string } {
  const directory = mkdtempSync(join(tmpdir(), "omnplanning-cli-workspace-"));
  temporaryDirectories.push(directory);
  const path = join(directory, "workspace.db");
  const repository = new PlanningRepository(path);
  const world = buildSampleWorld();
  configure?.(world);
  repository.saveNewWorld(world);
  return { repository, caseId: world.case.id, path };
}

afterEach(() => {
  while (temporaryDirectories.length) rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
});

describe("CLI workspace views", () => {
  it("lists and bounds case summaries while preserving an explicit full view", () => {
    const { repository, caseId } = repositoryWithSample();
    try {
      expect(listWorkspaceCases(repository)).toMatchObject({ count: 1, cases: [{ id: caseId }] });
      expect(showCase(repository, caseId)).toMatchObject({ caseId, validation: { ok: true } });
      expect(showCase(repository, caseId, true)).toHaveProperty("world.case.id", caseId);
      expect(() => showCase(repository, "missing")).toThrow(/case not found/);
    } finally {
      repository.close();
    }
  });

  it("builds actionable status and deterministically ranked triage", () => {
    const { repository, caseId } = repositoryWithSample();
    try {
      const status = caseStatus(repository, caseId) as { attention: { level: string }; nextActions: unknown[]; routes: unknown[] };
      expect(["urgent", "review", "ready", "clear"]).toContain(status.attention.level);
      expect(status.nextActions.length).toBeGreaterThan(0);
      expect(status.routes.length).toBeGreaterThan(0);
      expect(triageWorkspace(repository)).toMatchObject({ count: 1, queue: [{ caseId }] });
    } finally {
      repository.close();
    }
  });

  it("reports shared route assumptions once in the operational boundary summary", () => {
    const repeatedAssumption = "Accepted statements remain current.";
    const { repository, caseId } = repositoryWithSample((world) => {
      world.routes[0].outcomeProbabilityAssessment.assumptionSet = [
        repeatedAssumption,
        repeatedAssumption
      ];
    });
    try {
      const status = caseStatus(repository, caseId) as { boundaries: { assumptions: string[] } };
      expect(status.boundaries.assumptions).toEqual([repeatedAssumption]);
    } finally {
      repository.close();
    }
  });

  it("diagnoses an existing database without requiring an engine check", async () => {
    const { repository, path } = repositoryWithSample();
    repository.close();
    const result = await diagnoseInstallation({ dbPath: path, skipEngine: true }) as { ok: boolean; status: string; checks: Array<{ id: string; status: string }> };
    expect(result.ok).toBe(true);
    expect(result.status).toBe("degraded");
    expect(result.checks).toContainEqual(expect.objectContaining({ id: "database", status: "pass" }));
  });
});
