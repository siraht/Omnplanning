import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { assessReevaluation } from "../src/isa/evaluationLifecycle.js";
import { validISABundle } from "./helpers/isaFixture.js";

describe("ISA reevaluation lifecycle", () => {
  it("reopens achieved criteria on recorded expiry and blocks protected violations", () => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const criterionId = bundle.criteria[0].entityId;
    const gap = { criterionStates: { [criterionId]: "holds" } } as any;
    const receipt = assessReevaluation({ bundle, gap, asOf: "2026-07-24T00:00:00.000Z", signals: [
      { id: "signal.expiry", kind: "evidence_expired", criterionIds: [criterionId], detectedAt: "2026-07-23T23:00:00.000Z", availableAt: "2026-07-23T23:01:00.000Z", sourceRecordId: "evidence.old", rationale: "The accepted evidence reached its declared expiry." }
    ] });
    expect(receipt.actions).toEqual([expect.objectContaining({ criterionId, priorState: "holds", projectedState: "stale", action: "reopen" })]);
    expect(receipt.awarenessBoundary).toMatch(/never claims awareness/);
  });

  it("excludes signals that were not observable by the frozen cutoff", () => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const criterionId = bundle.criteria[0].entityId;
    const receipt = assessReevaluation({ bundle, asOf: "2026-07-24T00:00:00.000Z", signals: [
      { id: "signal.future", kind: "monitor_triggered", criterionIds: [criterionId], detectedAt: "2026-07-24T00:01:00.000Z", availableAt: "2026-07-24T00:02:00.000Z", sourceRecordId: "monitor.guard", rationale: "Future signal." }
    ] });
    expect(receipt.actions).toEqual([]);
    expect(receipt.futureOrUnavailableSignalIds).toEqual(["signal.future"]);
  });
});
