import { describe, expect, it } from "vitest";
import { runISAReleaseBenchmarks } from "../src/isa/releaseBenchmark.js";

describe("ISA release-scale benchmark contracts", () => {
  it("enforces indexed persistence and bounded hierarchy budgets on a compact CI corpus", () => {
    const report = runISAReleaseBenchmarks({
      smallCriteria: 20, smallTraces: 100, mediumCriteria: 50, mediumTraces: 500,
      largeCriteria: 100, largeTraces: 1_000, hierarchyArtifacts: 8, hierarchyCriteria: 500
    });
    expect(report.withinBudget).toBe(true);
    expect(report.tiers.map((tier) => tier.name)).toEqual(["small", "medium", "large", "hierarchy"]);
    for (const tier of report.tiers.slice(0, 3)) expect(tier).toMatchObject({ completeness: "complete", queryPlanUsesReverseIndex: true, structuralSharingProven: true });
    expect(report.tiers[3]).toMatchObject({ completeness: "complete_recorded_forest", criterionCount: 500 });
    expect(report.boundaries.join(" ")).toMatch(/not universal latency guarantees/);
  });
});
