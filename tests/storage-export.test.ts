import { chmodSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decisionListCsv, dossierMarkdown, evidenceListCsv, monitoringListCsv, taskListCsv } from "../src/export/exporters.js";
import { hashJson } from "../src/domain/validation.js";
import { createEvidenceProposal } from "../src/evidence/review.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { startInterview } from "../src/interview/workflow.js";
import { analyzePlanningPortfolio, planningPortfolioRequestSchema } from "../src/planning/portfolio.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { executeISAJobOperation, ISAJobRepository } from "../src/isa/jobs.js";
import {
  IdempotencyConflictError,
  LedgerIntegrityError,
  PlanningRepository
} from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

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
      expect(dossierMarkdown(loaded!)).toContain("## Decision Journal");
      expect(dossierMarkdown(loaded!)).toContain("## Computation Provenance");
      expect(taskListCsv(loaded!)).toContain("node-task-1");
      expect(decisionListCsv(loaded!)).toContain("decision_point,approval_state");
      expect(evidenceListCsv(loaded!)).toContain("observation,source_type,review_status");
      expect(monitoringListCsv(loaded!)).toContain("condition,status,due_at");
    });
  });

  it("applies ordered migrations and enables foreign keys", () => {
    withRepository((repo) => {
      const versions = repo.db.prepare("SELECT version FROM schema_migrations ORDER BY version").all();
      expect(versions).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }, { version: 6 }, { version: 7 }, { version: 8 }, { version: 9 }, { version: 10 }, { version: 11 }, { version: 12 }, { version: 13 }]);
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

  it("restricts the local database directory and files", () => {
    const dir = mkdtempSync(join(tmpdir(), "omnplanning-permissions-"));
    const nested = join(dir, "private");
    const path = join(nested, "planning.db");
    try {
      const repo = new PlanningRepository(path);
      try {
        repo.saveNewWorld(buildSampleWorld());
        expect(statSync(nested).mode & 0o777).toBe(0o700);
        expect(statSync(path).mode & 0o777).toBe(0o600);
        for (const suffix of ["-wal", "-shm"]) {
          expect(statSync(`${path}${suffix}`).mode & 0o077).toBe(0);
        }
      } finally {
        repo.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves permissions on an existing database parent", () => {
    const dir = mkdtempSync(join(tmpdir(), "omnplanning-existing-parent-"));
    chmodSync(dir, 0o755);
    try {
      const repo = new PlanningRepository(join(dir, "planning.db"));
      try {
        expect(statSync(dir).mode & 0o777).toBe(0o755);
        expect(statSync(join(dir, "planning.db")).mode & 0o777).toBe(0o600);
      } finally {
        repo.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds migrations independently of the process working directory", () => {
    const originalDirectory = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), "omnplanning-cwd-"));
    try {
      process.chdir(dir);
      const repo = new PlanningRepository(join(dir, "nested", "test.db"));
      try {
        expect(repo.db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get()).toEqual({ count: 13 });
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

  it("round-trips a complete hashed case archive into a clean repository", () => {
    withRepository((source) => {
      const world = buildSampleWorld();
      const actor = { actorId: "archive-test", actorType: "user" as const, source: "test" };
      source.saveNewWorld(world);
      source.createInterviewSession(startInterview(world.case.id), actor);
      source.createEvidenceProposal(createEvidenceProposal(world.case.id, {
        sourceType: "manual_observation",
        sourceRecordId: "archive-evidence-1",
        observation: "A reviewed pilot note exists",
        observedAt: "2026-07-17T12:00:00.000Z",
        provenance: ["reviewed pilot note"],
        affectedVariables: ["pilot demand"],
        affectedRoutes: [],
        descriptiveStrength: "weak",
        direction: "neutral",
        reliability: "medium",
        freshness: "fresh",
        dependencyLinks: [],
        duplicateEvidenceLinks: []
      }, actor));
      source.syncNotifications(world.case.id, [{
        kind: "tripwire",
        urgency: "medium",
        title: "Review the pilot",
        body: "The pilot review is due",
        sourceType: "monitoring_check",
        sourceId: "archive-check-1",
        availableAt: "2026-07-17T12:00:00.000Z"
      }], actor, new Date("2026-07-17T12:00:00.000Z"));
      source.db.prepare(
        `INSERT INTO assistant_proposals(id, case_id, purpose, status, proposal_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run("assistant-1", world.case.id, "critique", "previewed", JSON.stringify({ deterministic: true }), "2026-07-17T12:00:00.000Z", "2026-07-17T12:00:00.000Z");

      const archive = source.exportCaseArchive(world.case.id, new Date("2026-07-17T13:00:00.000Z"));
      const { archiveHash: _hash, ...archiveBody } = archive;
      expect(archive.archiveHash).toBe(hashJson(archiveBody));
      expect(archive).toMatchObject({
        contractVersion: "1.0",
        caseId: world.case.id,
        interviews: [{ caseId: world.case.id }],
        evidenceProposals: [{ sourceRecordId: "archive-evidence-1" }],
        notifications: [{ sourceId: "archive-check-1" }],
        assistantProposals: [{ id: "assistant-1" }]
      });

      const target = new PlanningRepository(":memory:");
      try {
        expect(target.importCaseArchive(archive)).toEqual(source.getWorld(world.case.id));
        expect(target.listLedger(world.case.id)).toEqual(source.listLedger(world.case.id));
        expect(target.exportCaseArchive(world.case.id, new Date("2026-07-17T13:00:00.000Z"))).toEqual(archive);
      } finally {
        target.close();
      }
    });
  });

  it("rejects archive tampering even when only a nested ledger payload changes", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      const archive = repo.exportCaseArchive(world.case.id, new Date("2026-07-17T13:00:00.000Z"));
      const tampered = structuredClone(archive);
      tampered.ledger[0].payload = { altered: true };
      const { archiveHash: _archiveHash, ...body } = tampered;
      tampered.archiveHash = hashJson(body);
      const target = new PlanningRepository(":memory:");
      try {
        expect(() => target.importCaseArchive(tampered)).toThrow(/ledger payload hash mismatch/);
        expect(target.listCases()).toEqual([]);
      } finally {
        target.close();
      }

    });
  });

  it("backs up and atomically restores multiple cases", () => {
    withRepository((repo) => {
      const first = buildSampleWorld();
      const second = seedWorldFromTemplate("decision_evaluation", "Choose a bounded second route");
      repo.saveNewWorld(first);
      repo.saveNewWorld(second);
      const request = planningPortfolioRequestSchema.parse({
        portfolioId: "portable-program",
        name: "Portable two-case program",
        outcome: "Preserve the approved cross-case program in a workspace backup.",
        periods: 2,
        resources: [{ id: "time", label: "Focus time", unit: "hours", kind: "renewable", capacity: 10, protectedReserve: 2 }],
        scenarios: [{ id: "declared", label: "Declared conditions", weight: 1 }],
        cases: [
          { caseId: first.case.id, label: first.case.userGoal, category: "floor", required: true, routes: [{ id: first.routes[0].id, label: first.routes[0].interventionPolicy, scenarioUtility: { declared: 80 }, resourceDemandByPeriod: { time: { "1": 2 } }, schedule: { startPeriod: 1, endPeriod: 1, deadlinePeriod: 1 } }] },
          { caseId: second.case.id, label: second.case.userGoal, category: "choice", required: false, routes: [{ id: second.routes[0].id, label: second.routes[0].interventionPolicy, scenarioUtility: { declared: 70 }, resourceDemandByPeriod: { time: { "2": 3 } }, schedule: { startPeriod: 2, endPeriod: 2, deadlinePeriod: 2, startsAfter: [{ caseId: first.case.id, routeId: first.routes[0].id }] } }] }
        ],
        decisionRule: { mode: "max_weighted_utility", minimumSelectedCases: 1, maximumSelectedCases: 2 }
      });
      const actor = { actorId: "backup-test", actorType: "user", source: "test" };
      const draft = repo.savePortfolioDraft(request, actor);
      const analysis = analyzePlanningPortfolio(request);
      const previewHash = hashJson({ requestHash: analysis.requestHash, analysisHash: hashJson(analysis), memberSnapshots: draft.memberSnapshots });
      const approved = repo.approvePortfolio(request, analysis, draft.memberSnapshots, previewHash, "Approve portable program.", actor);
      const isa = new ISARepository(repo.db);
      const idealState = rehashIdealStateBundle(validISABundle());
      const isaCandidate = isa.createCandidate({ bundle: idealState, expectedBase: null, actorSource: actor, createdAt: "2026-07-17T13:50:00.000Z" });
      isa.approveCandidate({ candidateRevisionId: isaCandidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(isaCandidate.envelope), actorSource: actor, approvedAt: "2026-07-17T13:51:00.000Z" });
      const jobRepository = new ISAJobRepository(repo.db);
      const job = jobRepository.create({ operation: "audit", input: { artifactId: idealState.artifact.id }, createdAt: "2026-07-17T13:52:00.000Z" });
      jobRepository.complete(job.id, executeISAJobOperation(isa, jobRepository.claim(job.id), undefined), "2026-07-17T13:53:00.000Z");
      const backup = repo.exportWorkspaceBackup(new Date("2026-07-17T14:00:00.000Z"));
      expect(backup.contractVersion).toBe("1.4");
      expect(backup.cases.map((item) => item.caseId).sort()).toEqual([first.case.id, second.case.id].sort());
      expect(backup.portfolios).toEqual([expect.objectContaining({ portfolioId: request.portfolioId, currentVersionId: approved.id, versions: [expect.objectContaining({ id: approved.id })] })]);
      expect(backup.idealStates).toEqual([expect.objectContaining({ artifactId: idealState.artifact.id })]);
      expect(backup.idealStateJobs).toEqual([expect.objectContaining({ id: job.id, status: "completed" })]);

      const target = new PlanningRepository(":memory:");
      try {
        expect(target.importWorkspaceBackup(backup)).toMatchObject({
          importedCaseIds: expect.arrayContaining([first.case.id, second.case.id]),
          importedPortfolioIds: [request.portfolioId],
          importedArtifactIds: [idealState.artifact.id],
          backupHash: backup.backupHash
        });
        expect(target.getWorld(first.case.id)).toEqual(first);
        expect(target.getPortfolio(request.portfolioId)).toMatchObject({ status: "approved", currentVersionId: approved.id, request });
        expect(target.listPortfolioVersions(request.portfolioId)).toEqual(repo.listPortfolioVersions(request.portfolioId));
        expect(target.listPortfolioLedger(request.portfolioId).map((entry) => entry.eventType)).toEqual(["portfolio_draft_saved", "portfolio_focus_set_approved"]);
        expect(new ISARepository(target.db).exportArchive(idealState.artifact.id, backup.exportedAt)).toEqual(backup.idealStates?.[0]);
        expect(new ISAJobRepository(target.db).list()).toEqual(backup.idealStateJobs);
        expect(() => target.importWorkspaceBackup(backup)).toThrow(/case already exists/);
        expect(target.listCases()).toHaveLength(2);
      } finally {
        target.close();
      }

      const legacy = structuredClone(backup) as any;
      delete legacy.portfolios;
      delete legacy.idealStates;
      legacy.contractVersion = "1.0";
      const { backupHash: _legacyHash, ...legacyBody } = legacy;
      legacy.backupHash = hashJson(legacyBody);
      const legacyTarget = new PlanningRepository(":memory:");
      try {
        expect(legacyTarget.importWorkspaceBackup(legacy)).toMatchObject({ importedPortfolioIds: [] });
      } finally {
        legacyTarget.close();
      }

      const tampered = structuredClone(backup) as any;
      tampered.portfolios[0].versions[0].analysis.status = "infeasible";
      const { archiveHash: _portfolioHash, ...portfolioBody } = tampered.portfolios[0];
      tampered.portfolios[0].archiveHash = hashJson(portfolioBody);
      const { backupHash: _tamperedHash, ...tamperedBody } = tampered;
      tampered.backupHash = hashJson(tamperedBody);
      const tamperTarget = new PlanningRepository(":memory:");
      try {
        expect(() => tamperTarget.importWorkspaceBackup(tampered)).toThrow(/portfolio version analysis hash mismatch/);
        expect(tamperTarget.listCases()).toEqual([]);
      } finally {
        tamperTarget.close();
      }
    });
  });

  it("deletes every case-owned record, including operational replay data", () => {
    withRepository((repo) => {
      const world = buildSampleWorld();
      repo.saveNewWorld(world);
      repo.createInterviewSession(startInterview(world.case.id), { actorId: "delete-test", actorType: "user", source: "test" });
      repo.storeIdempotentResponse("POST:/api/test", "delete-idempotency", { params: {}, body: { caseId: world.case.id } }, { status: 200, body: { caseId: world.case.id } });
      const receipt = repo.deleteCase(world.case.id, new Date("2026-07-17T15:00:00.000Z"));
      expect(receipt).toMatchObject({
        caseId: world.case.id,
        deleted: { cases: 1, readModels: 1, versions: 1, ledgerEntries: 2, interviews: 1, idempotencyRecords: 1 }
      });
      for (const table of ["planning_cases", "planning_world_read_models", "plan_versions", "ledger_entries", "interview_sessions", "evidence_proposals", "notification_outbox", "assistant_proposals", "idempotency_records"]) {
        expect(repo.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()).toEqual({ count: 0 });
      }
    });
  });
});
