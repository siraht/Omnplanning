import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";

const directory = mkdtempSync(join(tmpdir(), "omnplanning-cli-process-"));
const cli = resolve("src/cli.ts");

function run(args: string[]) {
  return spawnSync(process.execPath, ["--import=tsx", cli, ...args], { encoding: "utf8", cwd: resolve("."), maxBuffer: 64 * 1024 * 1024 });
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
        feasibleRoutes: 1040,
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
});
