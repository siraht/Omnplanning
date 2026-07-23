import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CURRENT_SCHEMA_VERSION,
  planningCaseSchema,
  planningWorldSchema,
  type PlanVersion,
  type PlanningWorld
} from "../domain/schema.js";
import { hashJson, validatePlanningWorld } from "../domain/validation.js";
import { parseInterviewSession, type InterviewSession } from "../interview/workflow.js";
import { evidenceProposalSchema, type EvidenceProposal } from "../evidence/review.js";
import {
  newNotification,
  notificationSchema,
  type NotificationCandidate,
  type NotificationRecord
} from "../notifications/outbox.js";
import {
  caseArchiveSchema,
  portfolioArchiveSchema,
  sealCaseArchive,
  sealPortfolioArchive,
  sealWorkspaceBackup,
  workspaceBackupSchema,
  type CaseArchive,
  type PortfolioArchive,
  type WorkspaceBackup
} from "./archive.js";
import { assistantProposalSchema, type AssistantProposal } from "../ai/proposals.js";
import {
  planningPortfolioRequestSchema,
  type PlanningPortfolioAnalysis,
  type PlanningPortfolioRequest
} from "../planning/portfolio.js";
import { ISARepository } from "../isa/repository.js";
import { ISAJobRepository } from "../isa/jobs.js";

const CURRENT_EVENT_VERSION = 1;
const migrationsDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../../migrations");

export type LedgerEventType =
  | "case_created"
  | "evidence_recorded"
  | "decision_recorded"
  | "plan_version_created"
  | "version_restored"
  | "computation_recorded"
  | "manual_edit"
  | "interview_started"
  | "interview_answered"
  | "interview_mode_changed"
  | "interview_cancelled"
  | "interview_compiled"
  | "evidence_proposed"
  | "evidence_reviewed"
  | "notification_queued"
  | "notification_delivery_attempted"
  | "notification_acknowledged"
  | "assistant_proposal_created"
  | "assistant_proposal_reviewed";

export type LedgerEntry = {
  id: string;
  caseId: string;
  eventType: LedgerEventType;
  actorSource: Record<string, unknown>;
  payload: Record<string, unknown>;
  createdAt: string;
  eventVersion?: number;
};

export type StoredIdempotentResponse = {
  status: number;
  body: unknown;
};

export type PlanningCaseSummary = {
  id: string;
  userGoal: string;
  status: string;
  updatedAt: string;
  horizon: PlanningWorld["case"]["horizon"];
  versionCount: number;
};

export type CaseDeletionReceipt = {
  caseId: string;
  deletedAt: string;
  deleted: Record<
    "assistantProposals" | "notifications" | "evidenceProposals" | "interviews" | "versions" | "readModels" | "ledgerEntries" | "idempotencyRecords" | "cases",
    number
  >;
};

export type PortfolioMemberSnapshot = {
  caseId: string;
  caseVersionId: string | null;
  caseSnapshotHash: string;
};

export type StoredPlanningPortfolio = {
  id: string;
  status: "draft" | "approved";
  currentVersionId: string | null;
  request: PlanningPortfolioRequest;
  requestHash: string;
  memberSnapshots: PortfolioMemberSnapshot[];
  createdAt: string;
  updatedAt: string;
};

export type StoredPortfolioVersion = {
  id: string;
  portfolioId: string;
  parentVersionId: string | null;
  request: PlanningPortfolioRequest;
  requestHash: string;
  analysis: PlanningPortfolioAnalysis;
  analysisHash: string;
  memberSnapshots: PortfolioMemberSnapshot[];
  previewHash: string;
  changeSummary: string;
  actorSource: Record<string, unknown>;
  createdAt: string;
};

export class IdempotencyConflictError extends Error {
  readonly code = "idempotency_conflict";
}

export class LedgerIntegrityError extends Error {
  readonly code = "ledger_integrity_error";
}

export class PortfolioMembershipConflictError extends Error {
  readonly code = "portfolio_membership_conflict";
}

export class PlanningRepository {
  readonly db: Database.Database;

  constructor(path = ".omnplanning/omnplanning-v2.db") {
    if (path !== ":memory:") {
      const createdDirectory = mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      if (createdDirectory) chmodSync(createdDirectory, 0o700);
    }
    this.db = new Database(path);
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("busy_timeout = 5000");
    if (path !== ":memory:") this.db.pragma("journal_mode = WAL");
    this.migrate();
    if (path !== ":memory:") {
      for (const file of [path, `${path}-wal`, `${path}-shm`]) {
        if (existsSync(file)) chmodSync(file, 0o600);
      }
    }
  }

  close(): void {
    this.db.close();
  }

  listCases(): PlanningCaseSummary[] {
    const rows = this.db
      .prepare(
        `SELECT planning_cases.id, user_goal, status, updated_at, payload_json,
                (SELECT COUNT(*) FROM plan_versions WHERE case_id = planning_cases.id) AS version_count
         FROM planning_cases
         ORDER BY updated_at DESC, id ASC`
      )
      .all() as Array<{
        id: string;
        user_goal: string;
        status: string;
        updated_at: string;
        payload_json: string;
        version_count: number;
      }>;
    return rows.map((row) => {
      const caseRecord = planningCaseSchema.parse(JSON.parse(row.payload_json));
      return {
        id: row.id,
        userGoal: row.user_goal,
        status: row.status,
        updatedAt: row.updated_at,
        horizon: caseRecord.horizon,
        versionCount: row.version_count
      };
    });
  }

  getLatestInterviewSession(caseId: string): InterviewSession | undefined {
    const row = this.db
      .prepare(
        `SELECT state_json FROM interview_sessions
         WHERE case_id = ?
         ORDER BY updated_at DESC, id DESC
         LIMIT 1`
      )
      .get(caseId) as { state_json: string } | undefined;
    return row ? parseInterviewSession(JSON.parse(row.state_json)) : undefined;
  }

  migrate(): void {
    this.db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
    const applied = new Set(
      (this.db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>).map(
        (row) => row.version
      )
    );
    const migrations = readdirSync(migrationsDirectory)
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .map((name) => ({ name, version: Number(name.split("_", 1)[0]) }))
      .sort((left, right) => left.version - right.version);
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      const sql = readFileSync(resolve(migrationsDirectory, migration.name), "utf8");
      this.db.transaction(() => {
        this.db.exec(sql);
        this.db
          .prepare("INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, ?)")
          .run(migration.version, new Date().toISOString());
      })();
    }
  }

  saveNewWorld(world: PlanningWorld): void {
    const validation = validatePlanningWorld(world);
    if (!validation.ok) throw new Error(`invalid PlanningWorld: ${validation.errors.join("; ")}`);
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO planning_cases(id, schema_version, user_goal, status, payload_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          world.case.id,
          CURRENT_SCHEMA_VERSION,
          world.case.userGoal,
          world.case.status,
          JSON.stringify(world.case),
          world.case.createdAt,
          now
        );
      this.appendLedger({
        id: randomUUID(),
        caseId: world.case.id,
        eventType: "case_created",
        actorSource: world.case.actorSource ?? { actorType: "system", actorId: "unknown", source: "repository" },
        payload: { world },
        createdAt: now
      });
      this.upsertReadModel(world, world.planVersions.at(-1)?.id);
      for (const version of world.planVersions) this.insertPlanVersion(version, world);
    });
    tx();
  }

  getWorld(caseId: string): PlanningWorld | undefined {
    const row = this.db.prepare("SELECT world_json FROM planning_world_read_models WHERE case_id = ?").get(caseId) as
      | { world_json: string }
      | undefined;
    if (!row) return undefined;
    return planningWorldSchema.parse(JSON.parse(row.world_json));
  }

  listVersions(caseId: string): PlanVersion[] {
    const rows = this.db
      .prepare("SELECT id, snapshot_json FROM plan_versions WHERE case_id = ? ORDER BY created_at ASC")
      .all(caseId) as Array<{ id: string; snapshot_json: string }>;
    return rows
      .map((row) =>
        planningWorldSchema
          .parse(JSON.parse(row.snapshot_json))
          .planVersions.find((version) => version.id === row.id)
      )
      .filter((item): item is PlanVersion => Boolean(item));
  }

  getVersionSnapshot(caseId: string, versionId: string): PlanningWorld | undefined {
    const row = this.db
      .prepare("SELECT snapshot_json FROM plan_versions WHERE case_id = ? AND id = ?")
      .get(caseId, versionId) as { snapshot_json: string } | undefined;
    return row ? planningWorldSchema.parse(JSON.parse(row.snapshot_json)) : undefined;
  }

  restoreVersion(caseId: string, versionId: string, actorSource: Record<string, unknown>): PlanningWorld {
    const snapshot = this.getVersionSnapshot(caseId, versionId);
    if (!snapshot) throw new Error(`version not found: ${versionId}`);
    const current = this.getWorld(caseId);
    if (!current) throw new Error(`case not found: ${caseId}`);
    const now = new Date().toISOString();
    const restoredVersion: PlanVersion = {
      ...snapshot.planVersions.at(-1)!,
      id: randomUUID(),
      createdAt: now,
      parentVersionId: current.planVersions.at(-1)?.id,
      trigger: "restore",
      changeSummary: `Restored snapshot from ${versionId}.`,
      actorSource: actorSource as PlanVersion["actorSource"],
      snapshotHash: hashJson(snapshot),
      ledgerSequence: this.latestLedgerSequence(caseId),
      ledgerHash: this.ledgerHash(caseId),
      tags: ["restore"]
    };
    const restored: PlanningWorld = {
      ...snapshot,
      planVersions: [...current.planVersions, restoredVersion],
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
        payload: { restoredFromVersionId: versionId, newVersionId: restoredVersion.id, world: restored },
        createdAt: now
      });
      this.upsertReadModel(restored, restoredVersion.id);
      this.insertPlanVersion(restoredVersion, restored);
    });
    tx();
    return restored;
  }

  commitWorld(
    proposed: PlanningWorld,
    actorSource: Record<string, unknown>,
    trigger: PlanVersion["trigger"],
    changeSummary: string
  ): PlanningWorld {
    const current = this.getWorld(proposed.case.id);
    if (!current) throw new Error(`case not found: ${proposed.case.id}`);
    const now = new Date().toISOString();
    const version: PlanVersion = {
      id: randomUUID(),
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: now,
      actorSource: actorSource as PlanVersion["actorSource"],
      provenance: ["approved world commit"],
      caseId: proposed.case.id,
      parentVersionId: current.planVersions.at(-1)?.id,
      trigger,
      snapshotHash: hashJson(proposed),
      ledgerSequence: this.latestLedgerSequence(proposed.case.id),
      ledgerHash: this.ledgerHash(proposed.case.id),
      changeSummary,
      tags: [trigger]
    };
    const committed: PlanningWorld = {
      ...proposed,
      updatedAt: now,
      planVersions: [...current.planVersions, version]
    };
    const validation = validatePlanningWorld(committed);
    if (!validation.ok) throw new Error(`invalid committed PlanningWorld: ${validation.errors.join("; ")}`);
    this.db.transaction(() => {
      this.appendLedger({
        id: randomUUID(),
        caseId: committed.case.id,
        eventType: "plan_version_created",
        actorSource,
        payload: { versionId: version.id, world: committed },
        createdAt: now
      });
      this.db
        .prepare(
          `UPDATE planning_cases SET schema_version = ?, user_goal = ?, status = ?, payload_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          CURRENT_SCHEMA_VERSION,
          committed.case.userGoal,
          committed.case.status,
          JSON.stringify(committed.case),
          now,
          committed.case.id
        );
      this.upsertReadModel(committed, version.id);
      this.insertPlanVersion(version, committed);
    })();
    return committed;
  }

  createInterviewSession(session: InterviewSession, actorSource: Record<string, unknown>): void {
    const parsed = parseInterviewSession(session);
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO interview_sessions(id, case_id, schema_version, mode, status, state_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          parsed.id,
          parsed.caseId,
          CURRENT_SCHEMA_VERSION,
          parsed.mode,
          parsed.status,
          JSON.stringify(parsed),
          parsed.createdAt,
          parsed.updatedAt
        );
      this.appendLedger({
        id: randomUUID(),
        caseId: parsed.caseId,
        eventType: "interview_started",
        actorSource,
        payload: { interviewId: parsed.id, mode: parsed.mode },
        createdAt: parsed.createdAt
      });
    })();
  }

  getInterviewSession(interviewId: string): InterviewSession | undefined {
    const row = this.db.prepare("SELECT state_json FROM interview_sessions WHERE id = ?").get(interviewId) as
      | { state_json: string }
      | undefined;
    return row ? parseInterviewSession(JSON.parse(row.state_json)) : undefined;
  }

  saveInterviewSession(
    session: InterviewSession,
    actorSource: Record<string, unknown>,
    eventType: "interview_answered" | "interview_mode_changed" | "interview_cancelled" | "interview_compiled",
    eventPayload: Record<string, unknown>
  ): void {
    const parsed = parseInterviewSession(session);
    this.db.transaction(() => {
      const result = this.db
        .prepare(
          `UPDATE interview_sessions SET mode = ?, status = ?, state_json = ?, updated_at = ?
           WHERE id = ? AND case_id = ?`
        )
        .run(parsed.mode, parsed.status, JSON.stringify(parsed), parsed.updatedAt, parsed.id, parsed.caseId);
      if (result.changes !== 1) throw new Error(`interview session not found: ${parsed.id}`);
      this.appendLedger({
        id: randomUUID(),
        caseId: parsed.caseId,
        eventType,
        actorSource,
        payload: { interviewId: parsed.id, ...eventPayload },
        createdAt: parsed.updatedAt
      });
    })();
  }

  createEvidenceProposal(proposal: EvidenceProposal): void {
    this.createEvidenceProposals([proposal]);
  }

  createEvidenceProposals(proposals: EvidenceProposal[]): void {
    const parsedProposals = proposals.map((proposal) => evidenceProposalSchema.parse(proposal));
    if (parsedProposals.length === 0) throw new Error("at least one evidence proposal is required");
    this.db.transaction(() => {
      for (const parsed of parsedProposals) {
        this.db
          .prepare(
            `INSERT INTO evidence_proposals(id, case_id, source_record_id, status, proposal_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            parsed.id,
            parsed.caseId,
            parsed.sourceRecordId,
            parsed.status,
            JSON.stringify(parsed),
            parsed.createdAt,
            parsed.updatedAt
          );
        this.appendLedger({
          id: randomUUID(),
          caseId: parsed.caseId,
          eventType: "evidence_proposed",
          actorSource: parsed.actorSource,
          payload: { proposal: parsed },
          createdAt: parsed.createdAt
        });
      }
    })();
  }

  getEvidenceProposal(proposalId: string): EvidenceProposal | undefined {
    const row = this.db.prepare("SELECT proposal_json FROM evidence_proposals WHERE id = ?").get(proposalId) as
      | { proposal_json: string }
      | undefined;
    return row ? evidenceProposalSchema.parse(JSON.parse(row.proposal_json)) : undefined;
  }

  listEvidenceProposals(caseId: string, status?: EvidenceProposal["status"]): EvidenceProposal[] {
    const rows = status
      ? (this.db
          .prepare(
            "SELECT proposal_json FROM evidence_proposals WHERE case_id = ? AND status = ? ORDER BY created_at ASC"
          )
          .all(caseId, status) as Array<{ proposal_json: string }>)
      : (this.db
          .prepare("SELECT proposal_json FROM evidence_proposals WHERE case_id = ? ORDER BY created_at ASC")
          .all(caseId) as Array<{ proposal_json: string }>);
    return rows.map((row) => evidenceProposalSchema.parse(JSON.parse(row.proposal_json)));
  }

  syncNotifications(caseId: string, candidates: NotificationCandidate[], actorSource: Record<string, unknown>, now = new Date()): NotificationRecord[] {
    if (!this.getWorld(caseId)) throw new Error(`case not found: ${caseId}`);
    const activeKeys = new Set(candidates.map((candidate) => `${candidate.kind}:${candidate.sourceType}:${candidate.sourceId}`));
    this.db.transaction(() => {
      for (const candidate of candidates) {
        const notification = newNotification(caseId, candidate, now);
        const inserted = this.db.prepare(
          `INSERT OR IGNORE INTO notification_outbox(
             id, case_id, kind, urgency, title, body, source_type, source_id, status, attempt_count,
             available_at, created_at, updated_at, acknowledged_at, last_error
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
        ).run(
          notification.id, caseId, notification.kind, notification.urgency, notification.title, notification.body,
          notification.sourceType, notification.sourceId, notification.status, notification.attemptCount,
          notification.availableAt, notification.createdAt, notification.updatedAt
        );
        if (inserted.changes === 1) {
          this.appendLedger({
            id: randomUUID(), caseId, eventType: "notification_queued", actorSource,
            payload: { notificationId: notification.id, kind: notification.kind, sourceType: notification.sourceType, sourceId: notification.sourceId },
            createdAt: notification.createdAt
          });
        }
      }
      const open = this.db.prepare(
        `SELECT id, kind, source_type, source_id FROM notification_outbox
         WHERE case_id = ? AND status IN ('pending', 'delivery_attempted')`
      ).all(caseId) as Array<{ id: string; kind: string; source_type: string; source_id: string }>;
      for (const record of open) {
        const key = `${record.kind}:${record.source_type}:${record.source_id}`;
        if (activeKeys.has(key)) continue;
        this.db.prepare(
          `UPDATE notification_outbox SET status = 'dismissed', acknowledged_at = ?, updated_at = ? WHERE id = ?`
        ).run(now.toISOString(), now.toISOString(), record.id);
        this.appendLedger({
          id: randomUUID(), caseId, eventType: "notification_acknowledged", actorSource,
          payload: { notificationId: record.id, status: "dismissed", rationale: "source condition is no longer active" },
          createdAt: now.toISOString()
        });
      }
    })();
    return this.listNotifications(caseId);
  }

  listNotifications(caseId: string): NotificationRecord[] {
    const rows = this.db.prepare(
      `SELECT id, case_id, kind, urgency, title, body, source_type, source_id, status, attempt_count,
              available_at, created_at, updated_at, acknowledged_at, last_error
       FROM notification_outbox WHERE case_id = ? ORDER BY created_at DESC, id ASC`
    ).all(caseId) as Array<Record<string, string | number | null>>;
    return rows.map((row) => notificationSchema.parse({
      id: row.id,
      caseId: row.case_id,
      kind: row.kind,
      urgency: row.urgency,
      title: row.title,
      body: row.body,
      sourceType: row.source_type,
      sourceId: row.source_id,
      status: row.status,
      attemptCount: row.attempt_count,
      availableAt: row.available_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      acknowledgedAt: row.acknowledged_at ?? undefined,
      lastError: row.last_error ?? undefined
    }));
  }

  beginNotificationDelivery(caseId: string, notificationId: string, actorSource: Record<string, unknown>, now = new Date()): NotificationRecord {
    const current = this.listNotifications(caseId).find((item) => item.id === notificationId);
    if (!current) throw new Error(`notification not found: ${notificationId}`);
    if (current.status !== "pending" && current.status !== "failed") throw new Error(`notification ${notificationId} cannot begin delivery from ${current.status}`);
    this.db.transaction(() => {
      this.db.prepare(
        `UPDATE notification_outbox SET status = 'delivery_attempted', attempt_count = attempt_count + 1,
         updated_at = ?, acknowledged_at = NULL, last_error = NULL WHERE id = ? AND case_id = ?`
      ).run(now.toISOString(), notificationId, caseId);
      this.appendLedger({
        id: randomUUID(), caseId, eventType: "notification_delivery_attempted", actorSource,
        payload: { notificationId, attemptedStatus: "delivery_attempted" }, createdAt: now.toISOString()
      });
    })();
    return this.listNotifications(caseId).find((item) => item.id === notificationId)!;
  }

  acknowledgeNotification(
    caseId: string,
    notificationId: string,
    status: "delivered" | "failed" | "dismissed",
    rationale: string,
    actorSource: Record<string, unknown>,
    now = new Date()
  ): NotificationRecord {
    const current = this.listNotifications(caseId).find((item) => item.id === notificationId);
    if (!current) throw new Error(`notification not found: ${notificationId}`);
    if (!rationale.trim()) throw new Error("notification acknowledgment requires a rationale");
    if (status === "delivered" && current.status !== "delivery_attempted") {
      throw new Error("delivery cannot be acknowledged before an explicit delivery attempt");
    }
    if (status === "failed" && current.status !== "delivery_attempted") {
      throw new Error("failure cannot be acknowledged before an explicit delivery attempt");
    }
    if (status === "dismissed" && current.status === "delivered") throw new Error("delivered notifications cannot be dismissed");
    const timestamp = now.toISOString();
    this.db.transaction(() => {
      this.db.prepare(
        `UPDATE notification_outbox SET status = ?, updated_at = ?, acknowledged_at = ?, last_error = ?
         WHERE id = ? AND case_id = ?`
      ).run(status, timestamp, status === "delivered" || status === "dismissed" ? timestamp : null, status === "failed" ? rationale.trim() : null, notificationId, caseId);
      this.appendLedger({
        id: randomUUID(), caseId, eventType: "notification_acknowledged", actorSource,
        payload: { notificationId, status, rationale: rationale.trim() }, createdAt: timestamp
      });
    })();
    return this.listNotifications(caseId).find((item) => item.id === notificationId)!;
  }

  createAssistantProposal(proposal: AssistantProposal, actorSource: Record<string, unknown>): void {
    const parsed = assistantProposalSchema.parse(proposal);
    if (parsed.status !== "previewed") throw new Error("new assistant proposals must be previewed");
    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO assistant_proposals(id, case_id, purpose, status, proposal_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(parsed.id, parsed.caseId, parsed.purpose, parsed.status, JSON.stringify(parsed), parsed.createdAt, parsed.updatedAt);
      this.appendLedger({
        id: randomUUID(), caseId: parsed.caseId, eventType: "assistant_proposal_created", actorSource,
        payload: { proposalId: parsed.id, proposalHash: parsed.proposalHash, purpose: parsed.purpose, boundary: parsed.boundary },
        createdAt: parsed.createdAt
      });
    })();
  }

  getAssistantProposal(proposalId: string): AssistantProposal | undefined {
    const row = this.db.prepare("SELECT proposal_json FROM assistant_proposals WHERE id = ?").get(proposalId) as { proposal_json: string } | undefined;
    return row ? assistantProposalSchema.parse(JSON.parse(row.proposal_json)) : undefined;
  }

  listAssistantProposals(caseId: string): AssistantProposal[] {
    const rows = this.db.prepare(
      "SELECT proposal_json FROM assistant_proposals WHERE case_id = ? ORDER BY created_at DESC, id ASC"
    ).all(caseId) as Array<{ proposal_json: string }>;
    return rows.map((row) => assistantProposalSchema.parse(JSON.parse(row.proposal_json)));
  }

  saveAssistantProposalReview(proposal: AssistantProposal, actorSource: Record<string, unknown>): void {
    const parsed = assistantProposalSchema.parse(proposal);
    const review = parsed.review;
    if (parsed.status === "previewed" || !review) throw new Error("assistant proposal has not been reviewed");
    this.db.transaction(() => {
      const updated = this.db.prepare(
        "UPDATE assistant_proposals SET status = ?, proposal_json = ?, updated_at = ? WHERE id = ? AND case_id = ? AND status = 'previewed'"
      ).run(parsed.status, JSON.stringify(parsed), parsed.updatedAt, parsed.id, parsed.caseId);
      if (updated.changes !== 1) throw new Error(`assistant proposal is missing or already reviewed: ${parsed.id}`);
      this.appendLedger({
        id: randomUUID(), caseId: parsed.caseId, eventType: "assistant_proposal_reviewed", actorSource,
        payload: { proposalId: parsed.id, proposalHash: parsed.proposalHash, status: parsed.status, rationale: review.rationale },
        createdAt: review.reviewedAt
      });
    })();
  }

  saveEvidenceReview(proposal: EvidenceProposal): void {
    const parsed = evidenceProposalSchema.parse(proposal);
    if (parsed.status === "review_needed" || !parsed.review) throw new Error("evidence proposal has not been reviewed");
    const review = parsed.review;
    this.db.transaction(() => {
      const result = this.db
        .prepare("UPDATE evidence_proposals SET status = ?, proposal_json = ?, updated_at = ? WHERE id = ?")
        .run(parsed.status, JSON.stringify(parsed), parsed.updatedAt, parsed.id);
      if (result.changes !== 1) throw new Error(`evidence proposal not found: ${parsed.id}`);
      this.appendLedger({
        id: randomUUID(),
        caseId: parsed.caseId,
        eventType: "evidence_reviewed",
        actorSource: review.reviewer,
        payload: {
          proposalId: parsed.id,
          decision: review.decision,
          rationale: review.rationale,
          modelStateChanged: false,
          planStateChanged: parsed.status === "accepted_no_change" || parsed.status === "applied",
          impactPreviewHash: parsed.impactPreview?.previewHash,
          committedVersionId: parsed.application?.committedVersionId
        },
        createdAt: review.reviewedAt
      });
    })();
  }

  rebuildReadModel(caseId: string): PlanningWorld {
    const entries = this.verifiedLedger(caseId);
    let world: PlanningWorld | undefined;
    for (const entry of entries) {
      const upcast = this.upcastEvent(entry);
      if (
        (upcast.eventType === "case_created" ||
          upcast.eventType === "plan_version_created" ||
          upcast.eventType === "version_restored") &&
        upcast.payload.world
      ) {
        world = planningWorldSchema.parse(upcast.payload.world);
      }
    }
    if (!world) throw new LedgerIntegrityError(`No replayable world snapshot exists for case ${caseId}`);
    const currentVersionId = world.planVersions.at(-1)?.id;
    this.upsertReadModel(world, currentVersionId);
    return world;
  }

  exportCaseArchive(caseId: string, now = new Date()): CaseArchive {
    const world = this.getWorld(caseId);
    if (!world) throw new Error(`case not found: ${caseId}`);
    const ledger = this.listLedger(caseId).map((entry) => ({
      sourceSequence: Number(entry.sequence),
      id: String(entry.id),
      eventType: String(entry.eventType),
      eventVersion: Number(entry.eventVersion),
      actorSource: entry.actorSource as Record<string, unknown>,
      payload: entry.payload as Record<string, unknown>,
      payloadHash: String(entry.payloadHash),
      createdAt: String(entry.createdAt)
    }));
    const versions = (this.db.prepare(
      `SELECT id, parent_version_id, trigger, snapshot_json, snapshot_hash, ledger_sequence, ledger_hash,
              change_summary, tags_json, created_at, actor_source_json
       FROM plan_versions WHERE case_id = ? ORDER BY created_at ASC, id ASC`
    ).all(caseId) as Array<Record<string, string | number | null>>).map((row) => ({
      id: String(row.id),
      parentVersionId: row.parent_version_id ? String(row.parent_version_id) : undefined,
      trigger: String(row.trigger),
      snapshot: planningWorldSchema.parse(JSON.parse(String(row.snapshot_json))),
      snapshotHash: String(row.snapshot_hash),
      ledgerSequence: Number(row.ledger_sequence),
      ledgerHash: String(row.ledger_hash),
      changeSummary: String(row.change_summary),
      tags: JSON.parse(String(row.tags_json)) as string[],
      createdAt: String(row.created_at),
      actorSource: JSON.parse(String(row.actor_source_json)) as Record<string, unknown>
    }));
    const interviews = (this.db.prepare(
      `SELECT id, case_id, mode, status, state_json, created_at, updated_at
       FROM interview_sessions WHERE case_id = ? ORDER BY created_at ASC, id ASC`
    ).all(caseId) as Array<Record<string, string>>).map((row) => ({
      id: row.id,
      caseId: row.case_id,
      mode: row.mode,
      status: row.status,
      state: JSON.parse(row.state_json) as Record<string, unknown>,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
    const assistantProposals = (this.db.prepare(
      `SELECT id, case_id, purpose, status, proposal_json, created_at, updated_at
       FROM assistant_proposals WHERE case_id = ? ORDER BY created_at ASC, id ASC`
    ).all(caseId) as Array<Record<string, string>>).map((row) => ({
      id: row.id,
      caseId: row.case_id,
      purpose: row.purpose,
      status: row.status,
      proposal: JSON.parse(row.proposal_json) as Record<string, unknown>,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
    return sealCaseArchive({
      contractVersion: "1.0",
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: now.toISOString(),
      caseId,
      world,
      ledger,
      versions,
      interviews,
      evidenceProposals: this.listEvidenceProposals(caseId),
      notifications: this.listNotifications(caseId),
      assistantProposals
    });
  }

  importCaseArchive(input: unknown): PlanningWorld {
    const archive = caseArchiveSchema.parse(input);
    if (this.getWorld(archive.caseId) || this.db.prepare("SELECT 1 FROM planning_cases WHERE id = ?").get(archive.caseId)) {
      throw new Error(`case already exists: ${archive.caseId}`);
    }
    this.db.transaction(() => this.insertArchivedCase(archive))();
    return this.getWorld(archive.caseId)!;
  }

  exportPortfolioArchive(portfolioId: string, now = new Date()): PortfolioArchive {
    const portfolio = this.getPortfolio(portfolioId);
    if (!portfolio) throw new Error(`portfolio not found: ${portfolioId}`);
    const versions = this.listPortfolioVersions(portfolioId);
    const ledger = this.listPortfolioLedger(portfolioId);
    return sealPortfolioArchive({
      contractVersion: "1.0",
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: now.toISOString(),
      portfolioId,
      status: portfolio.status,
      currentVersionId: portfolio.currentVersionId,
      request: portfolio.request,
      requestHash: portfolio.requestHash,
      memberSnapshots: portfolio.memberSnapshots,
      createdAt: portfolio.createdAt,
      updatedAt: portfolio.updatedAt,
      versions: versions.map((version) => ({ ...version, analysis: version.analysis as unknown as Record<string, unknown> })),
      ledger: ledger.map((entry) => ({
        sourceSequence: Number(entry.sequence),
        id: String(entry.id),
        eventVersion: Number(entry.eventVersion),
        eventType: String(entry.eventType),
        actorSource: entry.actorSource as Record<string, unknown>,
        payload: entry.payload as Record<string, unknown>,
        payloadHash: String(entry.payloadHash),
        createdAt: String(entry.createdAt)
      }))
    });
  }

  exportWorkspaceBackup(now = new Date()): WorkspaceBackup {
    const exportedAt = now.toISOString();
    const isa = new ISARepository(this.db);
    return sealWorkspaceBackup(
      this.listCases().map((record) => this.exportCaseArchive(record.id, now)),
      exportedAt,
      this.listPortfolios().map((portfolio) => this.exportPortfolioArchive(portfolio.id, now)),
      isa.listArtifactIds().map((artifactId) => isa.exportArchive(artifactId, exportedAt)),
      isa.exportHierarchyWorkspace(),
      new ISAJobRepository(this.db).list()
    );
  }

  importWorkspaceBackup(input: unknown): { importedCaseIds: string[]; importedPortfolioIds: string[]; importedArtifactIds: string[]; backupHash: string } {
    const backup = workspaceBackupSchema.parse(input);
    for (const archive of backup.cases) {
      if (this.db.prepare("SELECT 1 FROM planning_cases WHERE id = ?").get(archive.caseId)) {
        throw new Error(`case already exists: ${archive.caseId}`);
      }
    }
    for (const archive of backup.portfolios ?? []) if (this.db.prepare("SELECT 1 FROM planning_portfolios WHERE id = ?").get(archive.portfolioId)) throw new Error(`portfolio already exists: ${archive.portfolioId}`);
    for (const archive of backup.idealStates ?? []) if (this.db.prepare("SELECT 1 FROM isa_artifacts WHERE id = ?").get(archive.artifactId)) throw new Error(`ISA artifact already exists: ${archive.artifactId}`);
    this.db.transaction(() => {
      for (const archive of backup.cases) this.insertArchivedCase(archive);
      for (const archive of backup.portfolios ?? []) this.insertArchivedPortfolio(archive);
      const isa = new ISARepository(this.db);
      for (const archive of backup.idealStates ?? []) isa.importArchive(archive);
      if (backup.idealStateHierarchy) isa.importHierarchyWorkspace(backup.idealStateHierarchy);
      if (backup.idealStateJobs) new ISAJobRepository(this.db).import(backup.idealStateJobs, backup.exportedAt);
    })();
    return {
      importedCaseIds: backup.cases.map((archive) => archive.caseId),
      importedPortfolioIds: (backup.portfolios ?? []).map((archive) => archive.portfolioId),
      importedArtifactIds: (backup.idealStates ?? []).map((archive) => archive.artifactId),
      backupHash: backup.backupHash
    };
  }

  savePortfolioDraft(input: unknown, actorSource: Record<string, unknown>, now = new Date()): StoredPlanningPortfolio {
    const request = planningPortfolioRequestSchema.parse(input);
    const snapshots = this.snapshotPortfolioMembers(request);
    const requestHash = hashJson(request);
    const timestamp = now.toISOString();
    this.db.transaction(() => {
      const current = this.db.prepare("SELECT status, current_version_id, request_hash FROM planning_portfolios WHERE id = ?").get(request.portfolioId) as { status: "draft" | "approved"; current_version_id: string | null; request_hash: string } | undefined;
      const storedSnapshots = current ? this.listPortfolioMemberSnapshots(request.portfolioId) : [];
      const unchangedApproval = current?.status === "approved" && current.current_version_id && current.request_hash === requestHash && hashJson(storedSnapshots) === hashJson(snapshots);
      const status = unchangedApproval ? "approved" : "draft";
      this.db.prepare(
        `INSERT INTO planning_portfolios(id, schema_version, name, outcome, status, current_version_id, request_json, request_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET schema_version=excluded.schema_version, name=excluded.name,
           outcome=excluded.outcome, status=?, request_json=excluded.request_json,
           request_hash=excluded.request_hash, updated_at=excluded.updated_at`
      ).run(request.portfolioId, CURRENT_SCHEMA_VERSION, request.name, request.outcome, status, JSON.stringify(request), requestHash, timestamp, timestamp, status);
      this.replacePortfolioMembers(request.portfolioId, snapshots, timestamp);
      this.appendPortfolioLedger(request.portfolioId, "portfolio_draft_saved", actorSource, {
        requestHash,
        memberSnapshots: snapshots,
        status
      }, timestamp);
    })();
    return this.getPortfolio(request.portfolioId)!;
  }

  getPortfolio(portfolioId: string): StoredPlanningPortfolio | undefined {
    const row = this.db.prepare(
      `SELECT id, status, current_version_id, request_json, request_hash, created_at, updated_at
       FROM planning_portfolios WHERE id = ?`
    ).get(portfolioId) as Record<string, string | null> | undefined;
    if (!row) return undefined;
    const rawRequest = JSON.parse(String(row.request_json)) as unknown;
    if (hashJson(rawRequest) !== row.request_hash) throw new LedgerIntegrityError(`Portfolio request hash mismatch: ${portfolioId}`);
    return {
      id: String(row.id),
      status: row.status as "draft" | "approved",
      currentVersionId: row.current_version_id,
      request: planningPortfolioRequestSchema.parse(rawRequest),
      requestHash: String(row.request_hash),
      memberSnapshots: this.listPortfolioMemberSnapshots(portfolioId),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at)
    };
  }

  listPortfolios(): StoredPlanningPortfolio[] {
    const ids = this.db.prepare("SELECT id FROM planning_portfolios ORDER BY updated_at DESC, id ASC").all() as Array<{ id: string }>;
    return ids.map((row) => this.getPortfolio(row.id)!);
  }

  currentPortfolioMemberSnapshots(input: unknown): PortfolioMemberSnapshot[] {
    return this.snapshotPortfolioMembers(planningPortfolioRequestSchema.parse(input));
  }

  approvePortfolio(
    input: unknown,
    analysis: PlanningPortfolioAnalysis,
    memberSnapshots: PortfolioMemberSnapshot[],
    previewHash: string,
    changeSummary: string,
    actorSource: Record<string, unknown>,
    now = new Date()
  ): StoredPortfolioVersion {
    const request = planningPortfolioRequestSchema.parse(input);
    const requestHash = hashJson(request);
    if (analysis.portfolioId !== request.portfolioId || analysis.requestHash !== requestHash) throw new Error("portfolio analysis does not match the request");
    if (analysis.status !== "completed" || !analysis.selected) throw new Error("only a completed portfolio recommendation may be approved");
    const selected = analysis.selected;
    if (!changeSummary.trim()) throw new Error("portfolio approval requires a change summary");
    const sortedSnapshots = [...memberSnapshots].sort((left, right) => left.caseId.localeCompare(right.caseId));
    const currentSnapshots = this.snapshotPortfolioMembers(request);
    if (hashJson(sortedSnapshots) !== hashJson(currentSnapshots)) throw new Error("portfolio member cases changed after preview");
    const expectedPreviewHash = hashJson({ requestHash, analysisHash: hashJson(analysis), memberSnapshots: currentSnapshots });
    if (previewHash !== expectedPreviewHash) throw new Error("portfolio preview hash does not match the exact request, analysis, and case snapshots");
    const timestamp = now.toISOString();
    const versionId = randomUUID();
    this.db.transaction(() => {
      const portfolio = this.db.prepare("SELECT request_hash, current_version_id FROM planning_portfolios WHERE id = ?").get(request.portfolioId) as { request_hash: string; current_version_id: string | null } | undefined;
      if (!portfolio) throw new Error(`portfolio not found: ${request.portfolioId}`);
      if (portfolio.request_hash !== requestHash) throw new Error("saved portfolio draft changed after preview");
      this.db.prepare(
        `INSERT INTO portfolio_versions(id, portfolio_id, parent_version_id, request_json, request_hash,
          analysis_json, analysis_hash, member_snapshots_json, preview_hash, change_summary, actor_source_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(versionId, request.portfolioId, portfolio.current_version_id, JSON.stringify(request), requestHash, JSON.stringify(analysis), hashJson(analysis), JSON.stringify(currentSnapshots), previewHash, changeSummary.trim(), JSON.stringify(actorSource), timestamp);
      this.db.prepare(
        "UPDATE planning_portfolios SET status = 'approved', current_version_id = ?, updated_at = ? WHERE id = ?"
      ).run(versionId, timestamp, request.portfolioId);
      this.replacePortfolioMembers(request.portfolioId, currentSnapshots, timestamp);
      this.appendPortfolioLedger(request.portfolioId, "portfolio_focus_set_approved", actorSource, {
        versionId,
        parentVersionId: portfolio.current_version_id,
        previewHash,
        requestHash,
        analysisHash: hashJson(analysis),
        selected: selected.selections,
        memberSnapshots: currentSnapshots,
        changeSummary: changeSummary.trim()
      }, timestamp);
    })();
    return this.getPortfolioVersion(request.portfolioId, versionId)!;
  }

  getPortfolioVersion(portfolioId: string, versionId: string): StoredPortfolioVersion | undefined {
    const row = this.db.prepare(
      `SELECT id, portfolio_id, parent_version_id, request_json, request_hash, analysis_json, analysis_hash,
              member_snapshots_json, preview_hash, change_summary, actor_source_json, created_at
       FROM portfolio_versions WHERE portfolio_id = ? AND id = ?`
    ).get(portfolioId, versionId) as Record<string, string | null> | undefined;
    if (!row) return undefined;
    const rawRequest = JSON.parse(String(row.request_json)) as unknown;
    const analysis = JSON.parse(String(row.analysis_json)) as PlanningPortfolioAnalysis;
    const memberSnapshots = JSON.parse(String(row.member_snapshots_json)) as PortfolioMemberSnapshot[];
    if (hashJson(rawRequest) !== row.request_hash) throw new LedgerIntegrityError(`Portfolio version request hash mismatch: ${versionId}`);
    if (hashJson(analysis) !== row.analysis_hash) throw new LedgerIntegrityError(`Portfolio version analysis hash mismatch: ${versionId}`);
    if (analysis.requestHash !== row.request_hash) throw new LedgerIntegrityError(`Portfolio version analysis references a different request: ${versionId}`);
    const expectedPreviewHash = hashJson({ requestHash: row.request_hash, analysisHash: row.analysis_hash, memberSnapshots });
    if (expectedPreviewHash !== row.preview_hash) throw new LedgerIntegrityError(`Portfolio version preview hash mismatch: ${versionId}`);
    return {
      id: String(row.id),
      portfolioId: String(row.portfolio_id),
      parentVersionId: row.parent_version_id,
      request: planningPortfolioRequestSchema.parse(rawRequest),
      requestHash: String(row.request_hash),
      analysis,
      analysisHash: String(row.analysis_hash),
      memberSnapshots,
      previewHash: String(row.preview_hash),
      changeSummary: String(row.change_summary),
      actorSource: JSON.parse(String(row.actor_source_json)) as Record<string, unknown>,
      createdAt: String(row.created_at)
    };
  }

  listPortfolioVersions(portfolioId: string): StoredPortfolioVersion[] {
    const ids = this.db.prepare("SELECT id FROM portfolio_versions WHERE portfolio_id = ? ORDER BY created_at ASC, id ASC").all(portfolioId) as Array<{ id: string }>;
    return ids.map((row) => this.getPortfolioVersion(portfolioId, row.id)!);
  }

  listPortfolioLedger(portfolioId: string): Array<Record<string, unknown>> {
    const rows = this.db.prepare(
      `SELECT sequence, id, event_version, event_type, actor_source_json, payload_json, payload_hash, created_at
       FROM portfolio_ledger_entries WHERE portfolio_id = ? ORDER BY sequence ASC`
    ).all(portfolioId) as Array<Record<string, string | number>>;
    return rows.map((row) => {
      if (Number(row.event_version) !== CURRENT_EVENT_VERSION) throw new LedgerIntegrityError(`Unsupported portfolio ledger event version ${row.event_version} at sequence ${row.sequence}`);
      const payload = JSON.parse(String(row.payload_json)) as Record<string, unknown>;
      if (hashJson(payload) !== row.payload_hash) throw new LedgerIntegrityError(`Portfolio ledger payload hash mismatch at sequence ${row.sequence}`);
      return {
        sequence: Number(row.sequence), id: String(row.id), eventVersion: Number(row.event_version),
        eventType: String(row.event_type), actorSource: JSON.parse(String(row.actor_source_json)),
        payload, payloadHash: String(row.payload_hash), createdAt: String(row.created_at)
      };
    });
  }

  deletePortfolio(portfolioId: string): { portfolioId: string; deletedVersions: number; deletedLedgerEntries: number; deletedMembers: number; deletedPortfolios: number } {
    if (!this.db.prepare("SELECT 1 FROM planning_portfolios WHERE id = ?").get(portfolioId)) throw new Error(`portfolio not found: ${portfolioId}`);
    const counts = {
      portfolioId,
      deletedVersions: Number((this.db.prepare("SELECT COUNT(*) AS count FROM portfolio_versions WHERE portfolio_id = ?").get(portfolioId) as { count: number }).count),
      deletedLedgerEntries: Number((this.db.prepare("SELECT COUNT(*) AS count FROM portfolio_ledger_entries WHERE portfolio_id = ?").get(portfolioId) as { count: number }).count),
      deletedMembers: Number((this.db.prepare("SELECT COUNT(*) AS count FROM portfolio_case_members WHERE portfolio_id = ?").get(portfolioId) as { count: number }).count),
      deletedPortfolios: 0
    };
    this.db.transaction(() => {
      counts.deletedPortfolios = this.db.prepare("DELETE FROM planning_portfolios WHERE id = ?").run(portfolioId).changes;
    })();
    return counts;
  }

  deleteCase(caseId: string, now = new Date()): CaseDeletionReceipt {
    if (!this.db.prepare("SELECT 1 FROM planning_cases WHERE id = ?").get(caseId)) throw new Error(`case not found: ${caseId}`);
    const memberships = this.db.prepare("SELECT portfolio_id FROM portfolio_case_members WHERE case_id = ? ORDER BY portfolio_id").all(caseId) as Array<{ portfolio_id: string }>;
    if (memberships.length) throw new PortfolioMembershipConflictError(`case ${caseId} belongs to portfolios ${memberships.map((item) => item.portfolio_id).join(", ")}; remove it from or delete those portfolios before deleting the case`);
    const deleted = {
      assistantProposals: 0,
      notifications: 0,
      evidenceProposals: 0,
      interviews: 0,
      versions: 0,
      readModels: 0,
      ledgerEntries: 0,
      idempotencyRecords: 0,
      cases: 0
    };
    this.db.transaction(() => {
      deleted.assistantProposals = this.db.prepare("DELETE FROM assistant_proposals WHERE case_id = ?").run(caseId).changes;
      deleted.notifications = this.db.prepare("DELETE FROM notification_outbox WHERE case_id = ?").run(caseId).changes;
      deleted.evidenceProposals = this.db.prepare("DELETE FROM evidence_proposals WHERE case_id = ?").run(caseId).changes;
      deleted.interviews = this.db.prepare("DELETE FROM interview_sessions WHERE case_id = ?").run(caseId).changes;
      deleted.versions = this.db.prepare("DELETE FROM plan_versions WHERE case_id = ?").run(caseId).changes;
      deleted.readModels = this.db.prepare("DELETE FROM planning_world_read_models WHERE case_id = ?").run(caseId).changes;
      deleted.ledgerEntries = this.db.prepare("DELETE FROM ledger_entries WHERE case_id = ?").run(caseId).changes;
      deleted.idempotencyRecords = this.db.prepare("DELETE FROM idempotency_records WHERE case_id = ?").run(caseId).changes;
      deleted.cases = this.db.prepare("DELETE FROM planning_cases WHERE id = ?").run(caseId).changes;
    })();
    return { caseId, deletedAt: now.toISOString(), deleted };
  }

  exportWorld(caseId: string): string {
    const world = this.getWorld(caseId);
    if (!world) throw new Error(`case not found: ${caseId}`);
    return JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, exportedAt: new Date().toISOString(), world }, null, 2);
  }

  listLedger(caseId: string): Array<Record<string, unknown>> {
    return this.verifiedLedger(caseId).map((entry) => ({
      sequence: entry.sequence,
      id: entry.id,
      eventType: entry.eventType,
      eventVersion: entry.eventVersion,
      actorSource: entry.actorSource,
      payload: entry.payload,
      payloadHash: entry.payloadHash,
      createdAt: entry.createdAt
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

  getIdempotentResponse(
    scope: string,
    idempotencyKey: string,
    request: Record<string, unknown>
  ): StoredIdempotentResponse | undefined {
    const row = this.db
      .prepare(
        `SELECT request_hash, response_status, response_json
         FROM idempotency_records WHERE scope = ? AND idempotency_key = ?`
      )
      .get(scope, idempotencyKey) as
      | { request_hash: string; response_status: number; response_json: string }
      | undefined;
    if (!row) return undefined;
    if (row.request_hash !== hashJson(request)) {
      throw new IdempotencyConflictError("idempotency key was already used with a different request");
    }
    return { status: row.response_status, body: JSON.parse(row.response_json) as unknown };
  }

  storeIdempotentResponse(
    scope: string,
    idempotencyKey: string,
    request: Record<string, unknown>,
    response: StoredIdempotentResponse
  ): void {
    const existing = this.getIdempotentResponse(scope, idempotencyKey, request);
    if (existing) return;
    const params = request.params as Record<string, unknown> | undefined;
    const body = request.body as Record<string, unknown> | undefined;
    const responseBody = response.body as Record<string, unknown> | undefined;
    const caseId = [body?.caseId, params?.id, responseBody?.caseId].find((value) => typeof value === "string" && value.trim()) as string | undefined;
    this.db
      .prepare(
        `INSERT INTO idempotency_records(scope, idempotency_key, request_hash, response_status, response_json, created_at, case_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(scope, idempotencyKey, hashJson(request), response.status, JSON.stringify(response.body), new Date().toISOString(), caseId ?? null);
  }

  private insertArchivedCase(archive: CaseArchive): void {
    const world = archive.world;
    this.db.prepare(
      `INSERT INTO planning_cases(id, schema_version, user_goal, status, payload_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(archive.caseId, archive.schemaVersion, world.case.userGoal, world.case.status, JSON.stringify(world.case), world.case.createdAt, world.updatedAt);
    for (const entry of archive.ledger) {
      this.db.prepare(
        `INSERT INTO ledger_entries(id, case_id, schema_version, event_version, event_type, actor_source_json,
          payload_json, payload_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(entry.id, archive.caseId, archive.schemaVersion, entry.eventVersion, entry.eventType, JSON.stringify(entry.actorSource), JSON.stringify(entry.payload), entry.payloadHash, entry.createdAt);
    }
    for (const version of archive.versions) {
      this.db.prepare(
        `INSERT INTO plan_versions(id, case_id, schema_version, parent_version_id, trigger, snapshot_json,
          snapshot_hash, ledger_sequence, ledger_hash, change_summary, tags_json, created_at, actor_source_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(version.id, archive.caseId, archive.schemaVersion, version.parentVersionId ?? null, version.trigger, JSON.stringify(version.snapshot), version.snapshotHash, version.ledgerSequence, version.ledgerHash, version.changeSummary, JSON.stringify(version.tags), version.createdAt, JSON.stringify(version.actorSource));
    }
    const latestSequence = (this.db.prepare("SELECT COALESCE(MAX(sequence), 0) AS sequence FROM ledger_entries WHERE case_id = ?").get(archive.caseId) as { sequence: number }).sequence;
    this.db.prepare(
      `INSERT INTO planning_world_read_models(case_id, schema_version, current_version_id, world_json, world_hash,
        rebuilt_through_sequence, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(archive.caseId, archive.schemaVersion, world.planVersions.at(-1)?.id ?? null, JSON.stringify(world), hashJson(world), latestSequence, world.updatedAt ?? archive.exportedAt);
    for (const interview of archive.interviews) {
      this.db.prepare(
        `INSERT INTO interview_sessions(id, case_id, schema_version, mode, status, state_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(interview.id, archive.caseId, archive.schemaVersion, interview.mode, interview.status, JSON.stringify(interview.state), interview.createdAt, interview.updatedAt);
    }
    for (const proposal of archive.evidenceProposals) {
      this.db.prepare(
        `INSERT INTO evidence_proposals(id, case_id, source_record_id, status, proposal_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(proposal.id, archive.caseId, proposal.sourceRecordId, proposal.status, JSON.stringify(proposal), proposal.createdAt, proposal.updatedAt);
    }
    for (const notification of archive.notifications) {
      this.db.prepare(
        `INSERT INTO notification_outbox(id, case_id, kind, urgency, title, body, source_type, source_id, status,
          attempt_count, available_at, created_at, updated_at, acknowledged_at, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(notification.id, archive.caseId, notification.kind, notification.urgency, notification.title, notification.body, notification.sourceType, notification.sourceId, notification.status, notification.attemptCount, notification.availableAt, notification.createdAt, notification.updatedAt, notification.acknowledgedAt ?? null, notification.lastError ?? null);
    }
    for (const proposal of archive.assistantProposals) {
      this.db.prepare(
        `INSERT INTO assistant_proposals(id, case_id, purpose, status, proposal_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(proposal.id, archive.caseId, proposal.purpose, proposal.status, JSON.stringify(proposal.proposal), proposal.createdAt, proposal.updatedAt);
    }
  }

  private insertArchivedPortfolio(archive: PortfolioArchive): void {
    this.db.prepare(
      `INSERT INTO planning_portfolios(id, schema_version, name, outcome, status, current_version_id,
        request_json, request_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`
    ).run(
      archive.portfolioId,
      archive.schemaVersion,
      archive.request.name,
      archive.request.outcome,
      archive.status,
      JSON.stringify(archive.request),
      archive.requestHash,
      archive.createdAt,
      archive.updatedAt
    );
    const memberInsert = this.db.prepare(
      `INSERT INTO portfolio_case_members(portfolio_id, case_id, case_version_id, case_snapshot_hash, joined_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const snapshot of archive.memberSnapshots) memberInsert.run(archive.portfolioId, snapshot.caseId, snapshot.caseVersionId, snapshot.caseSnapshotHash, archive.createdAt);

    const pending = [...archive.versions];
    const inserted = new Set<string>();
    while (pending.length) {
      const index = pending.findIndex((version) => !version.parentVersionId || inserted.has(version.parentVersionId));
      if (index < 0) throw new Error(`portfolio version history cannot be ordered: ${archive.portfolioId}`);
      const [version] = pending.splice(index, 1);
      this.db.prepare(
        `INSERT INTO portfolio_versions(id, portfolio_id, parent_version_id, request_json, request_hash,
          analysis_json, analysis_hash, member_snapshots_json, preview_hash, change_summary, actor_source_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        version.id,
        archive.portfolioId,
        version.parentVersionId,
        JSON.stringify(version.request),
        version.requestHash,
        JSON.stringify(version.analysis),
        version.analysisHash,
        JSON.stringify(version.memberSnapshots),
        version.previewHash,
        version.changeSummary,
        JSON.stringify(version.actorSource),
        version.createdAt
      );
      inserted.add(version.id);
    }
    if (archive.currentVersionId) this.db.prepare("UPDATE planning_portfolios SET current_version_id = ? WHERE id = ?").run(archive.currentVersionId, archive.portfolioId);

    const ledgerInsert = this.db.prepare(
      `INSERT INTO portfolio_ledger_entries(id, portfolio_id, event_version, event_type, actor_source_json,
        payload_json, payload_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const entry of archive.ledger) ledgerInsert.run(entry.id, archive.portfolioId, entry.eventVersion, entry.eventType, JSON.stringify(entry.actorSource), JSON.stringify(entry.payload), entry.payloadHash, entry.createdAt);
  }

  private upsertReadModel(world: PlanningWorld, currentVersionId?: string): void {
    this.db
      .prepare(
        `INSERT INTO planning_world_read_models(case_id, schema_version, current_version_id, world_json, world_hash,
          rebuilt_through_sequence, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(case_id) DO UPDATE SET schema_version=excluded.schema_version,
           current_version_id=excluded.current_version_id, world_json=excluded.world_json,
           world_hash=excluded.world_hash, rebuilt_through_sequence=excluded.rebuilt_through_sequence,
           updated_at=excluded.updated_at`
      )
      .run(
        world.case.id,
        CURRENT_SCHEMA_VERSION,
        currentVersionId,
        JSON.stringify(world),
        hashJson(world),
        this.latestLedgerSequence(world.case.id),
        new Date().toISOString()
      );
  }

  private snapshotPortfolioMembers(request: PlanningPortfolioRequest): PortfolioMemberSnapshot[] {
    return request.cases.map((member) => {
      const world = this.getWorld(member.caseId);
      if (!world) throw new Error(`portfolio member case not found: ${member.caseId}`);
      return {
        caseId: member.caseId,
        caseVersionId: world.planVersions.at(-1)?.id ?? null,
        caseSnapshotHash: hashJson(world)
      };
    }).sort((left, right) => left.caseId.localeCompare(right.caseId));
  }

  private listPortfolioMemberSnapshots(portfolioId: string): PortfolioMemberSnapshot[] {
    const rows = this.db.prepare(
      `SELECT case_id, case_version_id, case_snapshot_hash FROM portfolio_case_members
       WHERE portfolio_id = ? ORDER BY case_id`
    ).all(portfolioId) as Array<{ case_id: string; case_version_id: string | null; case_snapshot_hash: string }>;
    return rows.map((row) => ({ caseId: row.case_id, caseVersionId: row.case_version_id, caseSnapshotHash: row.case_snapshot_hash }));
  }

  private replacePortfolioMembers(portfolioId: string, snapshots: PortfolioMemberSnapshot[], timestamp: string): void {
    this.db.prepare("DELETE FROM portfolio_case_members WHERE portfolio_id = ?").run(portfolioId);
    const insert = this.db.prepare(
      `INSERT INTO portfolio_case_members(portfolio_id, case_id, case_version_id, case_snapshot_hash, joined_at)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const snapshot of snapshots) insert.run(portfolioId, snapshot.caseId, snapshot.caseVersionId, snapshot.caseSnapshotHash, timestamp);
  }

  private appendPortfolioLedger(portfolioId: string, eventType: string, actorSource: Record<string, unknown>, payload: Record<string, unknown>, createdAt: string): void {
    const payloadJson = JSON.stringify(payload);
    this.db.prepare(
      `INSERT INTO portfolio_ledger_entries(id, portfolio_id, event_version, event_type, actor_source_json, payload_json, payload_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(randomUUID(), portfolioId, CURRENT_EVENT_VERSION, eventType, JSON.stringify(actorSource), payloadJson, hashJson(payload), createdAt);
  }

  private insertPlanVersion(version: PlanVersion, world: PlanningWorld): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO plan_versions(id, case_id, schema_version, parent_version_id, trigger, snapshot_json,
          snapshot_hash, ledger_sequence, ledger_hash, change_summary, tags_json, created_at, actor_source_json)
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
        `INSERT INTO ledger_entries(id, case_id, schema_version, event_version, event_type, actor_source_json,
          payload_json, payload_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.caseId,
        CURRENT_SCHEMA_VERSION,
        entry.eventVersion ?? CURRENT_EVENT_VERSION,
        entry.eventType,
        JSON.stringify(entry.actorSource),
        payloadJson,
        hashJson(entry.payload),
        entry.createdAt
      );
  }

  private verifiedLedger(caseId: string): Array<{
    sequence: number;
    id: string;
    eventType: LedgerEventType;
    eventVersion: number;
    actorSource: Record<string, unknown>;
    payload: Record<string, unknown>;
    payloadHash: string;
    createdAt: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT sequence, id, event_type, event_version, actor_source_json, payload_json, payload_hash, created_at
         FROM ledger_entries WHERE case_id = ? ORDER BY sequence ASC`
      )
      .all(caseId) as Array<Record<string, string | number>>;
    return rows.map((row) => {
      const payload = JSON.parse(String(row.payload_json)) as Record<string, unknown>;
      if (hashJson(payload) !== row.payload_hash) {
        throw new LedgerIntegrityError(`Ledger payload hash mismatch at sequence ${row.sequence}`);
      }
      return {
        sequence: Number(row.sequence),
        id: String(row.id),
        eventType: String(row.event_type) as LedgerEventType,
        eventVersion: Number(row.event_version),
        actorSource: JSON.parse(String(row.actor_source_json)) as Record<string, unknown>,
        payload,
        payloadHash: String(row.payload_hash),
        createdAt: String(row.created_at)
      };
    });
  }

  private upcastEvent<T extends { eventVersion: number }>(entry: T): T {
    if (entry.eventVersion !== CURRENT_EVENT_VERSION) {
      throw new LedgerIntegrityError(`Unsupported event version ${entry.eventVersion}`);
    }
    return entry;
  }

  private latestLedgerSequence(caseId: string): number {
    const row = this.db
      .prepare("SELECT COALESCE(MAX(sequence), 0) AS sequence FROM ledger_entries WHERE case_id = ?")
      .get(caseId) as { sequence: number };
    return row.sequence;
  }

  private ledgerHash(caseId: string): string {
    const rows = this.db
      .prepare("SELECT payload_hash FROM ledger_entries WHERE case_id = ? ORDER BY sequence")
      .all(caseId) as Array<{ payload_hash: string }>;
    return hashJson(rows.map((row) => row.payload_hash));
  }
}
