import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";

const directory = mkdtempSync(join(tmpdir(), "omnplanning-cli-process-"));
const cli = resolve("src/cli.ts");

function run(args: string[], environment: Record<string, string> = {}) {
  return spawnSync(process.execPath, ["--import=tsx", cli, ...args], {
    encoding: "utf8",
    cwd: resolve("."),
    env: { ...process.env, ...environment },
    maxBuffer: 64 * 1024 * 1024
  });
}

afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("CLI process contract", () => {
  it("previews new cases without creating storage", () => {
    const database = join(directory, "preview.db");
    const result = run(["new", "--goal", "Reach a testable outcome", "--dry-run", "--db", database]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ committed: false, operation: "new", preview: { validation: { ok: true } } });
    expect(existsSync(database)).toBe(false);
  });

  it("emits byte-identical generated previews under SOURCE_DATE_EPOCH", () => {
    const database = join(directory, "reproducible-preview.db");
    const args = ["new", "--goal", "Reach one reproducible outcome", "--dry-run", "--db", database];
    const first = run(args, { SOURCE_DATE_EPOCH: "1784390400" });
    const second = run(args, { SOURCE_DATE_EPOCH: "1784390400" });
    expect(first.status).toBe(0);
    expect(first.stderr).toBe("");
    expect(first.stdout).toBe(second.stdout);
    expect(existsSync(database)).toBe(false);
  });

  it("returns structured errors and usage exit 2 for unknown commands", () => {
    const result = run(["not-a-command"]);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr)).toMatchObject({ error: { code: "unknown_command", hint: expect.any(String) } });
  });

  it("commits new cases with a structured receipt", () => {
    const database = join(directory, "committed.db");
    const result = run(["new", "--goal", "Reach a persisted outcome", "--db", database]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ committed: true, operation: "new", caseId: expect.any(String) });
    expect(existsSync(database)).toBe(true);
  });

  it("previews and commits an exact debt strategy into an existing case", () => {
    const database = join(directory, "debt-approval.db");
    const created = run(["new", "--goal", "Pay off debt safely", "--template", "debt_payoff", "--db", database]);
    expect(created.status).toBe(0);
    const caseId = JSON.parse(created.stdout).caseId as string;
    const rationale = "Current records support the lowest modeled interest route while preserving the buffer.";
    const preview = run([
      "debt-approval-preview", "--case", caseId, "--input", resolve("examples/debt-payoff.json"),
      "--strategy", "avalanche", "--rationale", rationale, "--db", database
    ]);
    expect(preview.status).toBe(0);
    expect(preview.stderr).toBe("");
    const previewReceipt = JSON.parse(preview.stdout);
    expect(previewReceipt).toMatchObject({ committed: false, selectedStrategy: "avalanche", effects: { executableTasks: 8 } });
    const approval = run([
      "debt-approve", "--case", caseId, "--input", resolve("examples/debt-payoff.json"),
      "--strategy", "avalanche", "--rationale", rationale, "--approve-hash", previewReceipt.previewHash, "--db", database
    ]);
    expect(approval.status).toBe(0);
    expect(approval.stderr).toBe("");
    expect(JSON.parse(approval.stdout)).toMatchObject({ committed: true, operation: "debt-approve", caseId, selectedStrategy: "avalanche" });
    const shown = run(["show", "--case", caseId, "--full", "--db", database]);
    expect(JSON.parse(shown.stdout).world).toMatchObject({
      routes: expect.arrayContaining([expect.objectContaining({ id: "domain:debt-payoff:route:avalanche" })]),
      tasks: expect.arrayContaining([expect.objectContaining({ id: "domain:debt-payoff:task:debt.verify" })])
    });
  });

  it("analyzes the complete twenty-project dogfood corpus as machine-readable JSON", () => {
    const result = run(["project-analyze", "--input", resolve("examples/project-dogfood-corpus.json")]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      corpusId: "twenty-real-projects-2026-07-18",
      committed: false,
      summary: {
        projects: 20,
        completed: 20,
        infeasible: 0,
        budgetExhausted: 0,
        declaredAtomicTasks: 541,
        routeCombinations: 82,
        feasibleRoutes: 72
      }
    });
  });

  it("emits a bounded life-goal receipt without changing exhaustive route analysis", () => {
    const result = run(["project-analyze", "--compact", "--input", resolve("examples/life-goal-dogfood-corpus.json")]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    const receipt = JSON.parse(result.stdout);
    expect(Buffer.byteLength(result.stdout)).toBeLessThan(500_000);
    expect(receipt).toMatchObject({
      corpusId: "twenty-long-horizon-life-goals-2026-07-18",
      detail: "compact",
      summary: {
        projects: 20,
        completed: 20,
        declaredAtomicTasks: 1253,
        routeCombinations: 1620,
        feasibleRoutes: 1356,
        lifeGoals: 20,
        declaredIdentityTraits: 100,
        declaredSupportingConditions: 160
      },
      projects: expect.arrayContaining([expect.objectContaining({
        projectId: "enduring-partnership-and-family-life",
        selectedRoute: expect.objectContaining({ lifeGoalCoverage: expect.any(Object) }),
        omittedDetail: { routes: 81, workBreakdownTasks: expect.any(Number), hint: expect.any(String) }
      })])
    });
    expect(receipt.projects[0].routes).toBeUndefined();
    expect(receipt.projects[0].workBreakdown).toBeUndefined();
  });

  it("previews project revisions as a non-mutating machine-readable receipt", () => {
    const corpus = resolve("examples/project-dogfood-corpus.json");
    const result = run(["project-revision-preview", "--baseline", corpus, "--candidate", corpus]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      committed: false,
      changed: false,
      impacts: expect.arrayContaining([expect.objectContaining({ changeKind: "unchanged", comparisonScope: "all_declared_routes" })])
    });
  });

  it("turns a completed method into a task proposal without mutating a case", () => {
    const result = run(["method-task-preview", "--input", resolve("examples/planning-methods.json"), "--method", "goal_regression"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      committed: false,
      selectedMethod: "goal_regression",
      taskCandidates: [
        expect.objectContaining({ sourceId: "collect-evidence", dependencyCandidateIds: [] }),
        expect.objectContaining({ sourceId: "design-pilot", dependencyCandidateIds: [expect.any(String)] }),
        expect.objectContaining({ sourceId: "deliver-pilot", dependencyCandidateIds: [expect.any(String)] })
      ]
    });
  });

  it("compares three governed portfolio workflows with bounded output", () => {
    const result = run(["portfolio-analyze", "--compact", "--input", resolve("examples/portfolio-workflows.json")]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    const receipt = JSON.parse(result.stdout);
    expect(Buffer.byteLength(result.stdout)).toBeLessThan(100_000);
    expect(receipt).toMatchObject({
      committed: false,
      compact: true,
      workflowCount: 3,
      results: [
        expect.objectContaining({ portfolioId: "debt-and-business-program", status: "completed", selected: expect.objectContaining({ selections: expect.any(Object) }) }),
        expect.objectContaining({ portfolioId: "career-and-skill-program", status: "completed", selected: expect.objectContaining({ selections: expect.any(Object) }) }),
        expect.objectContaining({ portfolioId: "creative-output-program", status: "completed", selected: expect.objectContaining({ selections: expect.any(Object) }) })
      ]
    });
    expect(receipt.results.every((item: Record<string, unknown>) => !("selections" in item))).toBe(true);
  });
});
