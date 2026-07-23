import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { auditISAReadiness } from "./authoring.js";
import { canonicalJson, domainSeparatedHash } from "./canonical.js";
import { isaExportProfileSchema } from "./export.js";
import { exportApprovedISA, previewISACandidateImpact } from "./operations.js";
import { ISARepository } from "./repository.js";

export const isaJobOperationSchema = z.enum(["audit", "impact", "export", "hierarchy"]);
export type ISAJobOperation = z.infer<typeof isaJobOperationSchema>;

export const isaJobStatusSchema = z.enum([
  "queued", "running", "cancellation_requested", "cancelled", "completed", "partial", "failed", "interrupted"
]);
export type ISAJobStatus = z.infer<typeof isaJobStatusSchema>;

export const isaJobBudgetSchema = z.object({
  maxNodes: z.number().int().positive().max(1_000_000).default(50_000),
  maxEdges: z.number().int().positive().max(5_000_000).default(500_000),
  maxDepth: z.number().int().positive().max(256).default(32),
  maxItems: z.number().int().positive().max(1_000_000).default(50_000),
  maxOutputBytes: z.number().int().positive().max(20 * 1024 * 1024).default(5 * 1024 * 1024)
}).default({ maxNodes: 50_000, maxEdges: 500_000, maxDepth: 32, maxItems: 50_000, maxOutputBytes: 5 * 1024 * 1024 });
export type ISAJobBudget = z.infer<typeof isaJobBudgetSchema>;

export const isaJobRequestSchema = z.object({
  operation: isaJobOperationSchema,
  input: z.unknown(),
  budget: isaJobBudgetSchema.optional()
});

const progressSchema = z.object({
  phase: z.string().min(1),
  completedUnits: z.number().int().nonnegative(),
  totalUnits: z.number().int().nonnegative().nullable(),
  message: z.string().min(1)
});

export type ISAJobProgress = z.infer<typeof progressSchema>;

export const isaJobRecordSchema = z.object({
  id: z.string().min(1), parentJobId: z.string().min(1).nullable(), operation: isaJobOperationSchema,
  operationVersion: z.literal("isa-job/1"), status: isaJobStatusSchema, inputHash: z.string().min(1),
  input: z.unknown(), budget: isaJobBudgetSchema, progress: progressSchema,
  outputHash: z.string().min(1).nullable(), output: z.unknown().nullable(),
  diagnostics: z.array(z.object({ code: z.string().min(1), message: z.string().min(1) })),
  cancellationRequestedAt: z.string().datetime().nullable(), createdAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(), finishedAt: z.string().datetime().nullable(), updatedAt: z.string().datetime()
}).superRefine((job, context) => {
  const expectedInputHash = domainSeparatedHash("omnplanning:isa-job-input:v1\0", "isa-job-input-v1:", {
    operation: job.operation, operationVersion: job.operationVersion, input: job.input, budget: job.budget
  });
  if (job.inputHash !== expectedInputHash) context.addIssue({ code: "custom", path: ["inputHash"], message: "job input hash mismatch" });
  const expectedOutputHash = job.output === null ? null : domainSeparatedHash("omnplanning:isa-job-output:v1\0", "isa-job-output-v1:", job.output);
  if (job.outputHash !== expectedOutputHash) context.addIssue({ code: "custom", path: ["outputHash"], message: "job output hash mismatch" });
  if (["completed", "partial"].includes(job.status) && job.output === null) context.addIssue({ code: "custom", path: ["output"], message: "published job status requires output" });
  if (!["completed", "partial"].includes(job.status) && job.output !== null) context.addIssue({ code: "custom", path: ["output"], message: "non-published job status cannot contain output" });
});
export type ISAJobRecord = z.infer<typeof isaJobRecordSchema>;

type JobRow = {
  id: string; parent_job_id: string | null; operation: string; operation_version: string; status: string;
  input_hash: string; input_json: string; budget_json: string; progress_json: string;
  output_hash: string | null; output_json: string | null; diagnostics_json: string;
  cancellation_requested_at: string | null; created_at: string; started_at: string | null;
  finished_at: string | null; updated_at: string;
};

function parseRow(row: JobRow): ISAJobRecord {
  return isaJobRecordSchema.parse({
    id: row.id,
    parentJobId: row.parent_job_id,
    operation: isaJobOperationSchema.parse(row.operation),
    operationVersion: row.operation_version as "isa-job/1",
    status: isaJobStatusSchema.parse(row.status),
    inputHash: row.input_hash,
    input: JSON.parse(row.input_json),
    budget: isaJobBudgetSchema.parse(JSON.parse(row.budget_json)),
    progress: progressSchema.parse(JSON.parse(row.progress_json)),
    outputHash: row.output_hash,
    output: row.output_json === null ? null : JSON.parse(row.output_json),
    diagnostics: z.array(z.object({ code: z.string(), message: z.string() })).parse(JSON.parse(row.diagnostics_json)),
    cancellationRequestedAt: row.cancellation_requested_at,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    updatedAt: row.updated_at
  });
}

/** Durable control plane for bounded ISA batch work. Semantic artifacts never depend on a job row. */
export class ISAJobRepository {
  constructor(readonly db: Database.Database) {}

  /** Mark workers lost across a process restart as interrupted and explicitly retryable. */
  recoverInterrupted(at = new Date().toISOString()): number {
    return this.db.prepare(
      `UPDATE isa_jobs SET status = 'interrupted', finished_at = ?, updated_at = ?,
       diagnostics_json = ? WHERE status IN ('running', 'cancellation_requested')`
    ).run(at, at, JSON.stringify([{ code: "worker_interrupted", message: "The worker stopped before publishing an atomic result; retry with the same frozen inputs." }])).changes;
  }

  create(input: { operation: unknown; input: unknown; budget?: unknown; createdAt?: string; id?: string; parentJobId?: string | null }): ISAJobRecord {
    const operation = isaJobOperationSchema.parse(input.operation);
    const budget = isaJobBudgetSchema.parse(input.budget ?? {});
    const createdAt = input.createdAt ?? new Date().toISOString();
    const id = input.id ?? `isaj_${randomUUID()}`;
    const frozen = { operation, operationVersion: "isa-job/1", input: input.input, budget };
    const inputHash = domainSeparatedHash("omnplanning:isa-job-input:v1\0", "isa-job-input-v1:", frozen);
    const progress: ISAJobProgress = { phase: "queued", completedUnits: 0, totalUnits: null, message: "Waiting for an available local worker." };
    this.db.prepare(
      `INSERT INTO isa_jobs(id, parent_job_id, operation, operation_version, status, input_hash, input_json,
       budget_json, progress_json, output_hash, output_json, diagnostics_json, cancellation_requested_at,
       created_at, started_at, finished_at, updated_at) VALUES (?, ?, ?, 'isa-job/1', 'queued', ?, ?, ?, ?, NULL, NULL, '[]', NULL, ?, NULL, NULL, ?)`
    ).run(id, input.parentJobId ?? null, operation, inputHash, canonicalJson(input.input), canonicalJson(budget), canonicalJson(progress), createdAt, createdAt);
    return this.getRequired(id);
  }

  get(id: string): ISAJobRecord | undefined {
    const row = this.db.prepare("SELECT * FROM isa_jobs WHERE id = ?").get(id) as JobRow | undefined;
    return row ? parseRow(row) : undefined;
  }

  getRequired(id: string): ISAJobRecord {
    const job = this.get(id);
    if (!job) throw new Error(`ISA job not found: ${id}`);
    return job;
  }

  list(): ISAJobRecord[] {
    return (this.db.prepare("SELECT * FROM isa_jobs ORDER BY created_at, id").all() as JobRow[]).map(parseRow);
  }

  /** Restore diagnostic job history; non-terminal workers are conservatively interrupted. */
  import(records: unknown, at = new Date().toISOString()): ISAJobRecord[] {
    const parsed = z.array(isaJobRecordSchema).parse(records);
    if (this.db.prepare("SELECT 1 FROM isa_jobs LIMIT 1").get()) throw new Error("cannot import ISA jobs into a workspace that already contains job history");
    const insert = this.db.prepare(
      `INSERT INTO isa_jobs(id, parent_job_id, operation, operation_version, status, input_hash, input_json,
       budget_json, progress_json, output_hash, output_json, diagnostics_json, cancellation_requested_at,
       created_at, started_at, finished_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.db.transaction(() => {
      for (const job of parsed) {
        const wasActive = ["queued", "running", "cancellation_requested"].includes(job.status);
        const status = wasActive ? "interrupted" : job.status;
        const progress = wasActive ? { phase: "interrupted", completedUnits: 0, totalUnits: null, message: "Backup restore cannot resume a former worker; retry the exact frozen inputs explicitly." } : job.progress;
        const diagnostics = wasActive ? [...job.diagnostics, { code: "worker_not_restored", message: "The backup contained non-terminal work; no partial result was restored." }] : job.diagnostics;
        insert.run(job.id, job.parentJobId, job.operation, job.operationVersion, status, job.inputHash,
          canonicalJson(job.input), canonicalJson(job.budget), canonicalJson(progress), job.outputHash,
          job.output === null ? null : canonicalJson(job.output), canonicalJson(diagnostics), job.cancellationRequestedAt,
          job.createdAt, job.startedAt, wasActive ? at : job.finishedAt, wasActive ? at : job.updatedAt);
      }
    })();
    return this.list();
  }

  claim(id: string, at = new Date().toISOString()): ISAJobRecord {
    const changed = this.db.prepare(
      `UPDATE isa_jobs SET status = 'running', started_at = COALESCE(started_at, ?), updated_at = ?,
       progress_json = ? WHERE id = ? AND status = 'queued'`
    ).run(at, at, canonicalJson({ phase: "starting", completedUnits: 0, totalUnits: null, message: "Worker claimed the frozen input." }), id).changes;
    if (changed !== 1) throw new Error(`ISA job is not queued: ${id}`);
    return this.getRequired(id);
  }

  updateProgress(id: string, progress: ISAJobProgress, at = new Date().toISOString()): ISAJobRecord {
    const parsed = progressSchema.parse(progress);
    this.db.prepare(
      "UPDATE isa_jobs SET progress_json = ?, updated_at = ? WHERE id = ? AND status IN ('running', 'cancellation_requested')"
    ).run(canonicalJson(parsed), at, id);
    return this.getRequired(id);
  }

  requestCancellation(id: string, at = new Date().toISOString()): ISAJobRecord {
    const job = this.getRequired(id);
    if (["completed", "partial", "failed", "cancelled", "interrupted"].includes(job.status)) return job;
    if (job.status === "queued") {
      this.db.prepare(
        `UPDATE isa_jobs SET status = 'cancelled', cancellation_requested_at = ?, finished_at = ?, updated_at = ?,
         progress_json = ? WHERE id = ? AND status = 'queued'`
      ).run(at, at, at, canonicalJson({ phase: "cancelled", completedUnits: 0, totalUnits: null, message: "Cancelled before execution; no result was published." }), id);
    } else {
      this.db.prepare(
        `UPDATE isa_jobs SET status = 'cancellation_requested', cancellation_requested_at = ?, updated_at = ?,
         progress_json = ? WHERE id = ? AND status = 'running'`
      ).run(at, at, canonicalJson({ ...job.progress, phase: "cancellation_requested", message: "Cancellation requested; partial work will not be published." }), id);
    }
    return this.getRequired(id);
  }

  cancelClaimed(id: string, at = new Date().toISOString()): ISAJobRecord {
    this.db.prepare(
      `UPDATE isa_jobs SET status = 'cancelled', finished_at = ?, updated_at = ?, output_hash = NULL, output_json = NULL,
       progress_json = ? WHERE id = ? AND status IN ('running', 'cancellation_requested')`
    ).run(at, at, canonicalJson({ phase: "cancelled", completedUnits: 0, totalUnits: null, message: "Worker stopped; no partial result was published." }), id);
    return this.getRequired(id);
  }

  complete(id: string, result: { output: unknown; completeness: "complete" | "partial"; diagnostics?: Array<{ code: string; message: string }> }, at = new Date().toISOString()): ISAJobRecord {
    const current = this.getRequired(id);
    if (current.status === "cancellation_requested") return this.cancelClaimed(id, at);
    if (current.status !== "running") throw new Error(`ISA job is not running: ${id}`);
    const outputJson = canonicalJson(result.output);
    if (Buffer.byteLength(outputJson, "utf8") > current.budget.maxOutputBytes) {
      return this.fail(id, "output_budget_exceeded", `Output exceeded the frozen ${current.budget.maxOutputBytes}-byte ceiling. Narrow the request or raise the declared budget.`, at);
    }
    const status = result.completeness === "complete" ? "completed" : "partial";
    const progress = { phase: status, completedUnits: 1, totalUnits: 1, message: status === "completed" ? "Atomic result published." : "Bounded partial result published with explicit omissions." };
    this.db.prepare(
      `UPDATE isa_jobs SET status = ?, output_hash = ?, output_json = ?, diagnostics_json = ?, progress_json = ?,
       finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`
    ).run(status, domainSeparatedHash("omnplanning:isa-job-output:v1\0", "isa-job-output-v1:", result.output), outputJson, canonicalJson(result.diagnostics ?? []), canonicalJson(progress), at, at, id);
    return this.getRequired(id);
  }

  fail(id: string, code: string, message: string, at = new Date().toISOString()): ISAJobRecord {
    this.db.prepare(
      `UPDATE isa_jobs SET status = 'failed', diagnostics_json = ?, progress_json = ?, output_hash = NULL,
       output_json = NULL, finished_at = ?, updated_at = ? WHERE id = ? AND status IN ('running', 'cancellation_requested')`
    ).run(canonicalJson([{ code, message }]), canonicalJson({ phase: "failed", completedUnits: 0, totalUnits: null, message: "No result was published." }), at, at, id);
    return this.getRequired(id);
  }

  retry(id: string, at = new Date().toISOString()): ISAJobRecord {
    const original = this.getRequired(id);
    if (!["completed", "partial", "failed", "cancelled", "interrupted"].includes(original.status)) {
      throw new Error("only terminal or interrupted ISA jobs can be retried");
    }
    return this.create({ operation: original.operation, input: original.input, budget: original.budget, parentJobId: original.id, createdAt: at });
  }
}

const auditInputSchema = z.object({ candidateRevisionId: z.string().min(1).optional(), artifactId: z.string().min(1).optional() }).refine(
  (value) => Boolean(value.candidateRevisionId) !== Boolean(value.artifactId), "provide exactly one candidateRevisionId or artifactId"
);
const impactInputSchema = z.object({ candidateRevisionId: z.string().min(1) });
const exportInputSchema = z.object({ artifactId: z.string().min(1), profile: isaExportProfileSchema.default("human"), format: z.enum(["json", "markdown"]).default("json"), freshnessCutoff: z.string().datetime().optional() });
const hierarchyInputSchema = z.object({ artifactId: z.string().min(1).optional(), cursor: z.number().int().nonnegative().default(0) });

/** Execute one frozen job input. Callers own process isolation and cancellation between phases. */
export function executeISAJobOperation(repository: ISARepository, job: ISAJobRecord, progress?: (value: ISAJobProgress) => void): { output: unknown; completeness: "complete" | "partial"; diagnostics?: Array<{ code: string; message: string }> } {
  progress?.({ phase: "validating", completedUnits: 0, totalUnits: 3, message: "Validating the frozen operation input." });
  if (job.operation === "audit") {
    const input = auditInputSchema.parse(job.input);
    const bundle = input.candidateRevisionId
      ? repository.getCandidate(input.candidateRevisionId)?.bundle
      : repository.getApprovedBundle(input.artifactId!);
    if (!bundle) throw new Error("the frozen audit target is unavailable");
    progress?.({ phase: "computing", completedUnits: 1, totalUnits: 3, message: "Auditing the immutable manifest." });
    return { output: { target: input, audit: auditISAReadiness(bundle), semanticRootHash: bundle.artifact.semanticRootHash }, completeness: "complete" };
  }
  if (job.operation === "impact") {
    const input = impactInputSchema.parse(job.input);
    progress?.({ phase: "computing", completedUnits: 1, totalUnits: 3, message: "Traversing the bounded recorded dependency graph." });
    const impact = previewISACandidateImpact(repository, input.candidateRevisionId, job.budget);
    return { output: impact, completeness: impact.completeness === "complete_recorded_graph" ? "complete" : "partial", diagnostics: impact.boundaries.map((message) => ({ code: "recorded_graph_boundary", message })) };
  }
  if (job.operation === "export") {
    const input = exportInputSchema.parse(job.input);
    progress?.({ phase: "computing", completedUnits: 1, totalUnits: 3, message: "Rendering the selected immutable export profile." });
    const body = exportApprovedISA({ repository, ...input });
    return { output: { mediaType: input.format === "markdown" ? "text/markdown" : "application/json", body }, completeness: "complete" };
  }
  const input = hierarchyInputSchema.parse(job.input);
  progress?.({ phase: "computing", completedUnits: 1, totalUnits: 3, message: "Reading a bounded primary-parent hierarchy slice." });
  const all = repository.listHierarchyMemberships(input.artifactId);
  const items = all.slice(input.cursor, input.cursor + job.budget.maxItems);
  const nextCursor = input.cursor + items.length < all.length ? input.cursor + items.length : null;
  return {
    output: {
      memberships: items,
      page: { cursor: input.cursor, limit: job.budget.maxItems, returned: items.length, totalRecorded: all.length, nextCursor },
      completeness: nextCursor === null ? "complete_recorded_forest" : "bounded_partial",
      boundary: "Completeness applies only to active memberships recorded in this local workspace."
    },
    completeness: nextCursor === null ? "complete" : "partial",
    ...(nextCursor === null ? {} : { diagnostics: [{ code: "item_budget_exhausted", message: `Resume with cursor ${nextCursor}.` }] })
  };
}
