import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { findPackageRoot } from "../src/runtimePaths.js";
import { PlanningRepository } from "../src/storage/repository.js";

const migrationDirectory = resolve(findPackageRoot(import.meta.url), "migrations");
const migrations = readdirSync(migrationDirectory)
  .filter((name) => /^\d+_.+\.sql$/.test(name))
  .map((name) => ({ name, version: Number(name.split("_", 1)[0]) }))
  .sort((left, right) => left.version - right.version);

describe("ordered migration fixtures", () => {
  it("upgrades preserved data from every historical schema version", () => {
    for (let startingVersion = 0; startingVersion <= migrations.length; startingVersion += 1) {
      const directory = mkdtempSync(join(tmpdir(), `omnplanning-migration-v${startingVersion}-`));
      const path = join(directory, "fixture.db");
      const world = buildSampleWorld();
      try {
        const fixture = new Database(path);
        fixture.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
        for (const migration of migrations.slice(0, startingVersion)) {
          fixture.exec(readFileSync(resolve(migrationDirectory, migration.name), "utf8"));
          fixture.prepare("INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, ?)").run(migration.version, "2026-07-17T00:00:00.000Z");
        }
        if (startingVersion >= 1) {
          fixture.prepare(
            `INSERT INTO planning_cases(id, schema_version, user_goal, status, payload_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(world.case.id, 1, world.case.userGoal, world.case.status, JSON.stringify(world.case), world.case.createdAt, world.updatedAt);
          fixture.prepare(
            `INSERT INTO planning_world_read_models(case_id, schema_version, current_version_id, world_json, world_hash, rebuilt_through_sequence, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(world.case.id, 1, world.planVersions.at(-1)?.id, JSON.stringify(world), "historical-fixture-hash", 0, world.updatedAt ?? world.createdAt);
        }
        fixture.close();

        const upgraded = new PlanningRepository(path);
        try {
          expect(upgraded.db.prepare("SELECT version FROM schema_migrations ORDER BY version").all()).toEqual(migrations.map(({ version }) => ({ version })));
          expect(upgraded.db.prepare("PRAGMA table_info(ledger_entries)").all()).toEqual(expect.arrayContaining([expect.objectContaining({ name: "event_version" })]));
          expect(upgraded.db.prepare("PRAGMA table_info(idempotency_records)").all()).toEqual(expect.arrayContaining([expect.objectContaining({ name: "case_id" })]));
          for (const table of ["interview_sessions", "evidence_proposals", "notification_outbox", "assistant_proposals", "planning_portfolios", "portfolio_case_members", "portfolio_versions", "portfolio_ledger_entries"]) {
            expect(upgraded.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
          }
          if (startingVersion >= 1) expect(upgraded.getWorld(world.case.id)).toEqual(world);
        } finally {
          upgraded.close();
        }
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });
});
