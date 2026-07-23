import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const directory = mkdtempSync(join(tmpdir(), "omnplanning-isa-cli-"));
const database = join(directory, "isa.db");
const cli = resolve("src/cli.ts");
const input = resolve("examples/isa/authoring-website-launch.json");

function run(args: string[]) {
  return spawnSync(process.execPath, ["--import=tsx", cli, ...args], {
    encoding: "utf8", cwd: resolve("."), env: process.env, maxBuffer: 64 * 1024 * 1024
  });
}

afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe.sequential("ideal-state CLI lifecycle", () => {
  it("lists and proposes versioned review-only patterns", () => {
    const listed = run(["ideal-state", "patterns"]);
    expect(listed.status, listed.stderr).toBe(0);
    expect(JSON.parse(listed.stdout)).toMatchObject({ contractVersion: "isa-patterns/1", patterns: expect.arrayContaining([expect.objectContaining({ id: "website-launch" })]) });
    const proposed = run(["ideal-state", "patterns", "--pattern", "website-launch", "--artifact", "isa_example"]);
    expect(proposed.status, proposed.stderr).toBe(0);
    expect(JSON.parse(proposed.stdout)).toMatchObject({ committed: false, proposal: { lifecycle: "review_needed", artifactId: "isa_example" } });
  });

  it("previews authoring without creating storage", () => {
    const previewDatabase = join(directory, "preview.db");
    const result = run(["ideal-state", "create", "--input", input, "--dry-run", "--db", previewDatabase]);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(previewDatabase)).toBe(false);
    expect(JSON.parse(result.stdout)).toMatchObject({ committed: false, approvable: true, governance: { selectedProfile: "governed", downgradeRefused: true } });
  });

  it("projects monitor and life-direction health without a database", () => {
    const monitors = join(directory, "monitors.json");
    writeFileSync(monitors, JSON.stringify({ evaluatedAt: "2026-07-23T12:00:00.000Z", monitors: [{
      monitorId: "m1", criterionId: "c1", artifactId: "isa-one", criterionRole: "guardrail",
      reviewIntervalSeconds: 3600, maximumDetectionLatencySeconds: 300, observationCoverage: "unknown"
    }] }));
    const monitorResult = run(["ideal-state", "longitudinal-health", "--input", monitors]);
    expect(monitorResult.status, monitorResult.stderr).toBe(0);
    expect(JSON.parse(monitorResult.stdout)).toMatchObject({ unobservedCriterionIds: ["c1"] });

    const directions = join(directory, "directions.json");
    writeFileSync(directions, JSON.stringify([{ artifactId: "life", scopeType: "life_direction", title: "Life", allocationState: "unknown", criterionStates: [] }]));
    const directionResult = run(["ideal-state", "direction-health", "--input", directions]);
    expect(directionResult.status, directionResult.stderr).toBe(0);
    expect(JSON.parse(directionResult.stdout)).toMatchObject({ overallPercentage: null, byScope: { life_direction: 1 } });
  });

  it("creates, inspects, audits, diffs, approves, runs a durable job, and round-trips portable Markdown", () => {
    const createdProcess = run(["ideal-state", "create", "--input", input, "--db", database]);
    expect(createdProcess.status, createdProcess.stderr).toBe(0);
    const created = JSON.parse(createdProcess.stdout);
    const artifactId = created.candidate.bundle.artifact.id as string;
    const candidateId = created.candidate.envelope.candidateRevisionId as string;
    const approvalHash = created.candidate.approvalHash as string;
    expect(run(["ideal-state", "show", "--scope", "third-space-website-launch", "--db", database]).status).toBe(0);
    expect(JSON.parse(run(["ideal-state", "audit", "--candidate", candidateId, "--db", database]).stdout)).toMatchObject({ ready: expect.any(Boolean), coverage: expect.any(Object) });
    expect(JSON.parse(run(["ideal-state", "diff", "--candidate", candidateId, "--db", database]).stdout)).toMatchObject({ base: null, diff: { addedEntityIds: expect.any(Array) } });
    const approved = run(["ideal-state", "approve", "--candidate", candidateId, "--approve-hash", approvalHash, "--approved-at", "2026-07-23T21:01:00.000Z", "--db", database]);
    expect(approved.status, approved.stderr).toBe(0);
    expect(JSON.parse(approved.stdout)).toMatchObject({ committed: true, candidate: { status: "approved", approvedVersion: 1 } });
    const jobRequest = join(directory, "audit-job.json");
    writeFileSync(jobRequest, JSON.stringify({ operation: "audit", input: { artifactId }, budget: { maxOutputBytes: 1_000_000 } }));
    const job = run(["job", "submit", "--input", jobRequest, "--db", database]);
    expect(job.status, job.stderr).toBe(0);
    const jobBody = JSON.parse(job.stdout);
    expect(jobBody).toMatchObject({ committed: true, job: { status: "completed", output: { semanticRootHash: created.candidate.bundle.artifact.semanticRootHash } } });
    expect(JSON.parse(run(["job", "show", "--job", jobBody.job.id, "--db", database]).stdout)).toMatchObject({ job: { outputHash: jobBody.job.outputHash } });
    const markdown = run(["ideal-state", "export", "--artifact", artifactId, "--profile", "portable", "--format", "markdown", "--freshness-cutoff", "2026-07-23T21:01:00.000Z", "--db", database]);
    expect(markdown.status, markdown.stderr).toBe(0);
    const markdownPath = join(directory, "portable.md");
    writeFileSync(markdownPath, markdown.stdout);
    const imported = run(["ideal-state", "import-preview", "--input", markdownPath]);
    expect(imported.status, imported.stderr).toBe(0);
    expect(JSON.parse(imported.stdout)).toMatchObject({ committed: false, replacementEligible: true, bundle: { artifact: { id: artifactId } } });
  }, 15_000);
});
