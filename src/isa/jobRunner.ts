import { Worker } from "node:worker_threads";
import type Database from "better-sqlite3";
import { executeISAJobOperation, ISAJobRepository, type ISAJobRecord } from "./jobs.js";
import { ISARepository } from "./repository.js";

type WorkerMessage =
  | { type: "progress"; progress: ISAJobRecord["progress"] }
  | { type: "result"; result: Parameters<ISAJobRepository["complete"]>[1] }
  | { type: "error"; message: string };

/** Process-isolated local runner so a cancellation request can terminate CPU-heavy ISA work. */
export class ISAJobRunner {
  private readonly active = new Map<string, Worker>();

  constructor(readonly db: Database.Database, readonly jobs = new ISAJobRepository(db)) {}

  /** Start one queued job. File-backed databases use a worker; in-memory test databases yield locally. */
  start(id: string): ISAJobRecord {
    const claimed = this.jobs.claim(id);
    const dbPath = this.db.name;
    if (!dbPath || dbPath === ":memory:") {
      setImmediate(() => {
        try {
          const current = this.jobs.getRequired(id);
          if (current.status === "cancellation_requested") { this.jobs.cancelClaimed(id); return; }
          const result = executeISAJobOperation(new ISARepository(this.db), current, (progress) => this.jobs.updateProgress(id, progress));
          this.jobs.complete(id, result);
        } catch (error) {
          this.jobs.fail(id, "isa_job_failed", error instanceof Error ? error.message : String(error));
        }
      });
      return claimed;
    }
    const worker = new Worker(new URL("./jobWorker.js", import.meta.url), { workerData: { dbPath, jobId: id } });
    this.active.set(id, worker);
    worker.unref();
    let terminalMessage = false;
    worker.on("message", (message: WorkerMessage) => {
      if (message.type === "progress") {
        this.jobs.updateProgress(id, message.progress);
      } else if (message.type === "result") {
        terminalMessage = true;
        this.jobs.complete(id, message.result);
      } else {
        terminalMessage = true;
        this.jobs.fail(id, "isa_job_failed", message.message);
      }
    });
    worker.on("error", (error) => {
      terminalMessage = true;
      const current = this.jobs.get(id);
      if (current?.status === "cancellation_requested") this.jobs.cancelClaimed(id);
      else if (current?.status === "running") this.jobs.fail(id, "isa_job_worker_error", error.message);
    });
    worker.on("exit", (code) => {
      this.active.delete(id);
      const current = this.jobs.get(id);
      if (!terminalMessage && current?.status === "cancellation_requested") this.jobs.cancelClaimed(id);
      else if (!terminalMessage && current?.status === "running") this.jobs.fail(id, "isa_job_worker_exit", `Worker exited with code ${code} before publishing a result.`);
    });
    return claimed;
  }

  /** Acknowledge cancellation durably, then stop any active isolated worker. */
  async cancel(id: string): Promise<ISAJobRecord> {
    const requested = this.jobs.requestCancellation(id);
    const worker = this.active.get(id);
    if (worker && requested.status === "cancellation_requested") {
      await worker.terminate();
      const current = this.jobs.getRequired(id);
      return current.status === "cancellation_requested" ? this.jobs.cancelClaimed(id) : current;
    }
    return requested;
  }
}
