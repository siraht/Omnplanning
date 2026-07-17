import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dossierMarkdown, taskListCsv } from "../src/export/exporters.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import {
  IdempotencyConflictError,
  LedgerIntegrityError,
  PlanningRepository
} from "../src/storage/repository.js";

function withRepository(run: (repo: PlanningRepository) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "omnplanning-v2-"));
  try {
    const repo = new PlanningRepository(join(dir, "test.db"));
    try {
      run(repo);
    } finally {
      repo.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("repository and exports", () => {
  it("round-trips a world through SQLite and exports markdown/tasks", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      const loaded = repo.getWorld(world.case.id);
      expect(loaded?.id).toBe(world.id);
      expect(dossierMarkdown(loaded!)).toContain("Outcome probability semantics: route_outcome_under_policy");
      expect(taskListCsv(loaded!)).toContain("node-task-1");
    });
  });

  it("applies ordered migrations and enables foreign keys", () => {
    withRepository((repo) => {
      const versions = repo.db.prepare("SELECT version FROM schema_migrations ORDER BY version").all();
      expect(versions).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }]);
      expect(repo.db.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(() =>
        repo.appendAuditEvent({
          id: "orphan-event",
          caseId: "missing-case",
          eventType: "manual_edit",
          actorSource: { actorId: "test" },
          payload: {},
          createdAt: new Date().toISOString()
        })
      ).toThrow(/FOREIGN KEY constraint failed/);
    });
  });

  it("finds migrations independently of the process working directory", () => {
    const originalDirectory = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), "omnplanning-cwd-"));
    try {
      process.chdir(dir);
      const repo = new PlanningRepository(join(dir, "nested", "test.db"));
      try {
        expect(repo.db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get()).toEqual({ count: 4 });
      } finally {
        repo.close();
      }
    } finally {
      process.chdir(originalDirectory);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rebuilds the read model from replayable ledger snapshots", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      repo.db
        .prepare("UPDATE planning_world_read_models SET world_json = ?, world_hash = ? WHERE case_id = ?")
        .run("{}", "corrupt", world.case.id);
      const rebuilt = repo.rebuildReadModel(world.case.id);
      expect(rebuilt).toEqual(world);
      expect(repo.getWorld(world.case.id)).toEqual(world);
    });
  });

  it("detects tampering before returning or replaying ledger events", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      repo.db.prepare("UPDATE ledger_entries SET payload_json = ? WHERE case_id = ?").run("{}", world.case.id);
      expect(() => repo.listLedger(world.case.id)).toThrow(LedgerIntegrityError);
      expect(() => repo.rebuildReadModel(world.case.id)).toThrow("payload hash mismatch");
    });
  });

  it("fails replay when an event version has no upcaster", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      repo.db.prepare("UPDATE ledger_entries SET event_version = 99 WHERE case_id = ?").run(world.case.id);
      expect(() => repo.rebuildReadModel(world.case.id)).toThrow("Unsupported event version 99");
    });
  });

  it("stores idempotent responses and rejects key reuse with different input", () => {
    withRepository((repo) => {
      const request = { goal: "Launch a consulting offer" };
      const response = { status: 201, body: { caseId: "case-1" } };
      repo.storeIdempotentResponse("POST:/api/cases", "key-1", request, response);
      expect(repo.getIdempotentResponse("POST:/api/cases", "key-1", request)).toEqual(response);
      expect(() =>
        repo.getIdempotentResponse("POST:/api/cases", "key-1", { goal: "Different goal" })
      ).toThrow(IdempotencyConflictError);
    });
  });

  it("restores by appending a new version and remains replayable", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      const restored = repo.restoreVersion(world.case.id, world.planVersions[0].id, {
        actorId: "test-user",
        actorType: "user",
        source: "test"
      });
      expect(restored.planVersions).toHaveLength(2);
      expect(repo.listVersions(world.case.id)).toHaveLength(2);
      expect(repo.rebuildReadModel(world.case.id)).toEqual(restored);
    });
  });
});
