import { describe, expect, it } from "vitest";
import { runISASQLiteBenchmark } from "../src/isa/sqliteBenchmark.js";

describe("M2 normalized SQLite scale proof", () => {
  it("structurally shares revisions and rebuilds indexed projections", () => {
    const result = runISASQLiteBenchmark(200, 2_000);
    expect(result).toMatchObject({
      criteriaCount: 200,
      traceCount: 2_000,
      componentCount: 200,
      selectionCount: 400,
      structuralSharingProven: true,
      reverseTraceMatches: 10,
      withinBudget: true
    });
    expect(result.projectionHash).toMatch(/^isa-projection-v1:[a-f0-9]{64}$/);
    expect((result.queryPlan as string[]).join(" ")).toMatch(/idx_isa_trace_reverse/);
  });
});
