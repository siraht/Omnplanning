import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dossierMarkdown, taskListCsv } from "../src/export/exporters.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { PlanningRepository } from "../src/storage/repository.js";

describe("repository and exports", () => {
  it("round-trips a world through SQLite and exports markdown/tasks", () => {
    const dir = mkdtempSync(join(tmpdir(), "omnplanning-v2-"));
    try {
      const repo = new PlanningRepository(join(dir, "test.db"));
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      const loaded = repo.getWorld(world.case.id);
      expect(loaded?.id).toBe(world.id);
      expect(dossierMarkdown(loaded!)).toContain("Outcome probability semantics: route_outcome_under_policy");
      expect(taskListCsv(loaded!)).toContain("node-task-1");
      repo.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
