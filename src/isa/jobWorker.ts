import { parentPort, workerData } from "node:worker_threads";
import { executeISAJobOperation, ISAJobRepository, type ISAJobProgress } from "./jobs.js";
import { ISARepository } from "./repository.js";
import { PlanningRepository } from "../storage/repository.js";

const input = workerData as { dbPath: string; jobId: string };
const storage = new PlanningRepository(input.dbPath);

try {
  const jobs = new ISAJobRepository(storage.db);
  const job = jobs.getRequired(input.jobId);
  const result = executeISAJobOperation(new ISARepository(storage.db), job, (progress: ISAJobProgress) => {
    parentPort?.postMessage({ type: "progress", progress });
  });
  parentPort?.postMessage({ type: "result", result });
} catch (error) {
  parentPort?.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
} finally {
  storage.close();
}
