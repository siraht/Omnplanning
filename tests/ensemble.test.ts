import { describe, expect, it } from "vitest";
import { runComputationEnsemble } from "../src/computation/ensemble.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";

describe("computation ensemble", () => {
  it("keeps decision scores separate from probabilities and skips gated kernels", () => {
    const report = runComputationEnsemble(buildSampleWorld());
    expect(report.decisionRule).toContain("do not maximize route probability alone");
    expect(report.methodResults.find((item) => item.method === "route_risk_evidence_scoring")?.output).toMatchObject({
      scores: [{ semantics: "decision-analysis score, not probability" }]
    });
    expect(report.kernelDiagnostics.some((item) => item.status === "skipped")).toBe(true);
  });
});
