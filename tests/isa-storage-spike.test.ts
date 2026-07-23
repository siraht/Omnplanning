import { describe, expect, it } from "vitest";
import {
  buildMediumSpikeFixture,
  createSpikeComponent,
  createSpikeManifest,
  rebuildSpikeProjection,
  runMediumStorageSpike,
  SpikeReverseTraceIndex
} from "../src/isa/storageSpike.js";

describe("ISA M0 normalized storage spike", () => {
  it("structurally shares unchanged components while changing the manifest root", () => {
    const fixture = buildMediumSpikeFixture(100, 1_000);
    const changed = createSpikeComponent("criterion-7", "criterion-revision-7-2", {
      statement: "Criterion 7 now has reviewed, changed semantics.",
      obligationTier: "required"
    });
    const revisionIds = fixture.manifest.componentRevisionIds.map((id) =>
      id === "criterion-revision-7-1" ? changed.revisionId : id
    );
    const next = createSpikeManifest("artifact-medium", "artifact-medium-revision-2", 2, revisionIds);
    expect(next.semanticRootHash).not.toBe(fixture.manifest.semanticRootHash);
    expect(revisionIds.filter((id) => fixture.manifest.componentRevisionIds.includes(id))).toHaveLength(99);
    expect(fixture.components.filter((item) => item.entityId !== "criterion-7").every((item) =>
      item.componentHash === createSpikeComponent(item.entityId, item.revisionId, item.payload).componentHash
    )).toBe(true);
  });

  it("rebuilds the same projection and refuses event or hash gaps", () => {
    const first = buildMediumSpikeFixture(10, 100).manifest;
    const second = createSpikeManifest("artifact-medium", "artifact-medium-revision-2", 2, first.componentRevisionIds);
    const events = [
      { sequence: 1 as const, eventType: "isa_manifest_approved" as const, manifest: first },
      { sequence: 2 as const, eventType: "isa_manifest_approved" as const, manifest: second }
    ];
    expect(rebuildSpikeProjection(events).projectionHash).toBe(rebuildSpikeProjection(structuredClone(events)).projectionHash);
    expect(() => rebuildSpikeProjection([{ ...events[0], sequence: 2 }])).toThrow(/sequence gap/);
    expect(() => rebuildSpikeProjection([{ ...events[0], manifest: { ...first, semanticRootHash: "isa-sem-v1:bad" } }])).toThrow(/hash mismatch/);
  });

  it("returns bounded indexed reverse traces with an honest continuation", () => {
    const fixture = buildMediumSpikeFixture(10, 100);
    const index = new SpikeReverseTraceIndex(fixture.edges);
    const first = index.reverse("criterion-3", { limit: 3, workBudget: 2 });
    expect(first).toMatchObject({ examined: 2, totalMatching: 10, completeness: "budget_ended", nextOffset: 2 });
    const rest = index.reverse("criterion-3", { offset: first.nextOffset, limit: 20, workBudget: 20 });
    expect(rest).toMatchObject({ examined: 8, completeness: "complete_recorded_graph" });
  });

  it("proves the reference medium corpus without hiding timing or completeness", () => {
    const report = runMediumStorageSpike() as {
      corpus: { criteria: number; traces: number };
      proofs: Record<string, boolean>;
      timingsMs: Record<string, number>;
    };
    expect(report.corpus).toEqual({ criteria: 10_000, traces: 100_000 });
    expect(Object.values(report.proofs)).toEqual([true, true, true]);
    expect(report.timingsMs.indexedQuery).toBeLessThan(100);
    expect(report.timingsMs.total).toBeLessThan(5_000);
  }, 10_000);
});
