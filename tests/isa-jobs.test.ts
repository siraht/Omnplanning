import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { executeISAJobOperation, ISAJobRepository } from "../src/isa/jobs.js";
import { ISARepository } from "../src/isa/repository.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

function withRepositories(run: (storage: PlanningRepository, isa: ISARepository, jobs: ISAJobRepository) => void) {
  const storage = new PlanningRepository(":memory:");
  try { run(storage, new ISARepository(storage.db), new ISAJobRepository(storage.db)); }
  finally { storage.close(); }
}

describe("persisted ISA jobs", () => {
  it("freezes inputs and atomically publishes a content-addressed audit", () => withRepositories((_storage, isa, jobs) => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const candidate = isa.createCandidate({
      bundle, expectedBase: null,
      actorSource: { actorId: "job-test", actorType: "user", source: "ISA job acceptance" },
      createdAt: "2026-07-23T18:00:00.000Z"
    });
    const queued = jobs.create({
      operation: "audit", input: { candidateRevisionId: candidate.envelope.candidateRevisionId },
      createdAt: "2026-07-23T18:01:00.000Z"
    });
    expect(queued).toMatchObject({ status: "queued", operationVersion: "isa-job/1", output: null });
    const claimed = jobs.claim(queued.id, "2026-07-23T18:02:00.000Z");
    const result = executeISAJobOperation(isa, claimed, (progress) => jobs.updateProgress(queued.id, progress, "2026-07-23T18:02:30.000Z"));
    const completed = jobs.complete(queued.id, result, "2026-07-23T18:03:00.000Z");
    expect(completed).toMatchObject({ status: "completed", output: { semanticRootHash: bundle.artifact.semanticRootHash } });
    expect(completed.outputHash).toMatch(/^isa-job-output-v1:[a-f0-9]{64}$/);
    expect(completed.inputHash).toMatch(/^isa-job-input-v1:[a-f0-9]{64}$/);
  }));

  it("acknowledges queued and running cancellation without publishing partial output", () => withRepositories((_storage, _isa, jobs) => {
    const queued = jobs.create({ operation: "hierarchy", input: {}, createdAt: "2026-07-23T19:00:00.000Z" });
    expect(jobs.requestCancellation(queued.id, "2026-07-23T19:00:00.100Z")).toMatchObject({ status: "cancelled", output: null });

    const running = jobs.create({ operation: "hierarchy", input: {}, createdAt: "2026-07-23T19:01:00.000Z" });
    jobs.claim(running.id, "2026-07-23T19:01:00.010Z");
    expect(jobs.requestCancellation(running.id, "2026-07-23T19:01:00.020Z").status).toBe("cancellation_requested");
    expect(jobs.cancelClaimed(running.id, "2026-07-23T19:01:00.030Z")).toMatchObject({ status: "cancelled", outputHash: null, output: null });
  }));

  it("interrupts abandoned workers and retries the exact frozen input", () => withRepositories((_storage, _isa, jobs) => {
    const first = jobs.create({ operation: "hierarchy", input: { cursor: 7 }, budget: { maxItems: 25 }, createdAt: "2026-07-23T20:00:00.000Z" });
    jobs.claim(first.id, "2026-07-23T20:00:01.000Z");
    expect(jobs.recoverInterrupted("2026-07-23T20:01:00.000Z")).toBe(1);
    const interrupted = jobs.getRequired(first.id);
    expect(interrupted.status).toBe("interrupted");
    const retry = jobs.retry(first.id, "2026-07-23T20:02:00.000Z");
    expect(retry).toMatchObject({ status: "queued", parentJobId: first.id, inputHash: first.inputHash, input: first.input, budget: first.budget });
  }));

  it("publishes an honest cursor when a hierarchy page exhausts its item budget", () => withRepositories((_storage, isa, jobs) => {
    const job = jobs.create({ operation: "hierarchy", input: {}, budget: { maxItems: 1 } });
    const claimed = jobs.claim(job.id);
    const result = executeISAJobOperation(isa, claimed);
    expect(result).toMatchObject({ completeness: "complete", output: { page: { returned: 0, nextCursor: null }, completeness: "complete_recorded_forest" } });
    expect(jobs.complete(job.id, result).status).toBe("completed");
  }));

  it("includes artifact-scoped jobs in complete deletion", () => withRepositories((_storage, isa, jobs) => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const candidate = isa.createCandidate({ bundle, expectedBase: null, actorSource: { actorId: "job-test", actorType: "user", source: "deletion" }, createdAt: "2026-07-23T21:00:00.000Z" });
    jobs.create({ operation: "audit", input: { candidateRevisionId: candidate.envelope.candidateRevisionId } });
    expect(isa.deleteArtifact(bundle.artifact.id).deleted.jobs).toBe(1);
    expect(jobs.list()).toEqual([]);
  }));
});
