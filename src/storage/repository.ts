import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { CURRENT_SCHEMA_VERSION, planningWorldSchema, type PlanVersion, type PlanningWorld } from "../domain/schema.js";
import { hashJson, validatePlanningWorld } from "../domain/validation.js";

export type LedgerEventType =
  | "case_created"
  | "evidence_recorded"
  | "decision_recorded"
  | "plan_version_created"
  | "version_restored"
  | "computation_recorded"
  | "manual_edit";

export type LedgerEntry = {
  id: string;
  caseId: string;
  eventType: LedgerEventType;
  actorSource: Record<string, unknown>;
  payload: Record<string, unknown>;
  createdAt: string;
};

export class PlanningRepository {
  readonly db: Database.Database;

  constructor(path = ".omnplanning/omnplanning-v2.db") {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  migrate(): void {
    const migration = readFileSync(resolve("migrations/001_initial.sql"), "utf8");
    this.db.exec(migration);
  }

  saveNewWorld(world: PlanningWorld): void {
    const validation = validatePlanningWorld(world);
    if (!validation.ok) throw new Error(`invalid PlanningWorld: ${validation.errors.join("; ")}`);
    const now = new Date().toISOString();
    const worldHash = hashJson(world);
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO planning_cases(id, schema_version, user_goal, status, payload_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status=excluded.status, payload_json=excluded.payload_json, updated_at=excluded.updated_at`
        )
        .run(world.case.id, CURRENT_SCHEMA_VERSION, world.case.userGoal, world.case.status, JSON.stringify(world.case), world.case.createdAt, now);
      this.appendLedger({
        id: randomUUID(),
        caseId: world.case.id,
        eventType: "case_created",
        actorSource: world.case.actorSource ?? { actorType: "system", actorId: "unknown", source: "repository" },
        payload: { worldHash },
        createdAt: now
      });
      this.upsertReadModel(world, world.planVersions.at(-1)?.id);
      for (const version of world.planVersions) this.insertPlanVersion(version, world);
    });
    tx();
  }

  getWorld(caseId: string): PlanningWorld | undefined {
    const row = this.db.prepare("SELECT world_json FROM planning_world_read_models WHERE case_id = ?").get(caseId) as { world_json: string } | undefined;
    if (!row) return undefined;
    return planningWorldSchema.parse(JSON.parse(row.world_json));
  }

  listVersions(caseId: string): PlanVersion[] {
    const rows = this.db
      .prepare("SELECT snapshot_json FROM plan_versions WHERE case_id = ? ORDER BY created_at ASC")
      .all(caseId) as Array<{ snapshot_json: string }>;
    return rows.map((row) => planningWorldSchema.parse(JSON.parse(row.snapshot_json)).planVersions.at(-1)).filter((item): item is PlanVersion => Boolean(item));
  }

  getVersionSnapshot(caseId: string, versionId: string): PlanningWorld | undefined {
    const row = this.db.prepare("SELECT snapshot_json FROM plan_versions WHERE case_id = ? AND id = ?").get(caseId, versionId) as { snapshot_json: string } | undefined;
    return row ? planningWorldSchema.parse(JSON.parse(row.snapshot_json)) : undefined;
  }

  restoreVersion(caseId: string, versionId: string, actorSource: Record<string, unknown>): PlanningWorld {
    const snapshot = this.getVersionSnapshot(caseId, versionId);
    if (!snapshot) throw new Error(`version not found: ${versionId}`);
    const current = this.getWorld(caseId);
    const now = new Date().toISOString();
    const restoredVersion = {
      ...snapshot.planVersions.at(-1)!,
      id: randomUUID(),
      createdAt: now,
      parentVersionId: current?.planVersions.at(-1)?.id,
      trigger: "restore" as const,
      changeSummary: `Restored snapshot from ${versionId}.`,
      actorSource: actorSource as PlanVersion["actorSource"],
      snapshotHash: hashJson(snapshot),
      ledgerSequence: this.latestLedgerSequence(caseId),
      ledgerHash: this.ledgerHash(caseId),
      tags: ["restore"]
    };
    const restored: PlanningWorld = {
      ...snapshot,
      planVersions: [...snapshot.planVersions, restoredVersion],
      updatedAt: now
    };
    const validation = validatePlanningWorld(restored);
    if (!validation.ok) throw new Error(`invalid restored PlanningWorld: ${validation.errors.join("; ")}`);
    const tx = this.db.transaction(() => {
      this.appendLedger({
        id: randomUUID(),
        caseId,
        eventType: "version_restored",
        actorSource,
        payload: { restoredFromVersionId: versionId, newVersionId: restoredVersion.id },
        createdAt: now
      });
      this.upsertReadModel(restored, restoredVersion.id);
      this.insertPlanVersion(restoredVersion, restored);
    });
    tx();
    return restored;
  }

  exportWorld(caseId: string): string {
    const world = this.getWorld(caseId);
    if (!world) throw new Error(`case not found: ${caseId}`);
    return JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, exportedAt: new Date().toISOString(), world }, null, 2);
  }

  listLedger(caseId: string): Array<Record<string, unknown>> {
    const rows = this.db
      .prepare("SELECT sequence, id, event_type, actor_source_json, payload_json, payload_hash, created_at FROM ledger_entries WHERE case_id = ? ORDER BY sequence ASC")
      .all(caseId) as Array<Record<string, string | number>>;
    return rows.map((row) => ({
      sequence: row.sequence,
      id: row.id,
      eventType: row.event_type,
      actorSource: JSON.parse(String(row.actor_source_json)),
      payload: JSON.parse(String(row.payload_json)),
      payloadHash: row.payload_hash,
      createdAt: row.created_at
    }));
  }

  appendAuditEvent(entry: LedgerEntry): void {
    this.appendLedger(entry);
  }

  importWorld(payload: string): PlanningWorld {
    const parsed = JSON.parse(payload) as { world?: unknown };
    const world = planningWorldSchema.parse(parsed.world ?? parsed);
    this.saveNewWorld(world);
    return world;
  }

  private upsertReadModel(world: PlanningWorld, currentVersionId?: string): void {
    this.db
      .prepare(
        `INSERT INTO planning_world_read_models(case_id, schema_version, current_version_id, world_json, world_hash, rebuilt_through_sequence, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(case_id) DO UPDATE SET current_version_id=excluded.current_version_id, world_json=excluded.world_json,
           world_hash=excluded.world_hash, rebuilt_through_sequence=excluded.rebuilt_through_sequence, updated_at=excluded.updated_at`
      )
      .run(world.case.id, CURRENT_SCHEMA_VERSION, currentVersionId, JSON.stringify(world), hashJson(world), this.latestLedgerSequence(world.case.id), new Date().toISOString());
  }

  private insertPlanVersion(version: PlanVersion, world: PlanningWorld): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO plan_versions(id, case_id, schema_version, parent_version_id, trigger, snapshot_json, snapshot_hash,
          ledger_sequence, ledger_hash, change_summary, tags_json, created_at, actor_source_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        version.id,
        version.caseId,
        CURRENT_SCHEMA_VERSION,
        version.parentVersionId ?? null,
        version.trigger,
        JSON.stringify(world),
        version.snapshotHash,
        version.ledgerSequence,
        version.ledgerHash,
        version.changeSummary,
        JSON.stringify(version.tags),
        version.createdAt,
        JSON.stringify(version.actorSource ?? {})
      );
  }

  private appendLedger(entry: LedgerEntry): void {
    const payloadJson = JSON.stringify(entry.payload);
    this.db
      .prepare(
        `INSERT INTO ledger_entries(id, case_id, schema_version, event_type, actor_source_json, payload_json, payload_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(entry.id, entry.caseId, CURRENT_SCHEMA_VERSION, entry.eventType, JSON.stringify(entry.actorSource), payloadJson, hashJson(entry.payload), entry.createdAt);
  }

  private latestLedgerSequence(caseId: string): number {
    const row = this.db.prepare("SELECT COALESCE(MAX(sequence), 0) AS sequence FROM ledger_entries WHERE case_id = ?").get(caseId) as { sequence: number };
    return row.sequence;
  }

  private ledgerHash(caseId: string): string {
    const rows = this.db.prepare("SELECT payload_hash FROM ledger_entries WHERE case_id = ? ORDER BY sequence").all(caseId) as Array<{ payload_hash: string }>;
    return hashJson(rows.map((row) => row.payload_hash));
  }
}
