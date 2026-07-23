import { describe, expect, it } from "vitest";
import {
  createIdealStateBundle,
  createISAId,
  diffIdealStateBundles,
  finalizeIdealStateBundle,
  normalizeIdealStateBundle,
  rehashIdealStateBundle
} from "../src/isa/artifact.js";
import { validateIdealStateBundle } from "../src/isa/validation.js";
import { validISABundle } from "./helpers/isaFixture.js";

describe("canonical ISA aggregate operations", () => {
  it("creates deterministically without mutating the caller's draft", () => {
    const draft = validISABundle();
    const before = structuredClone(draft);
    const first = createIdealStateBundle(draft);
    const second = createIdealStateBundle(draft);
    expect(first.ok).toBe(true);
    expect(first.bundle).toEqual(second.bundle);
    expect(draft).toEqual(before);
  });

  it("allocates opaque typed identity without content-derived reuse", () => {
    expect(createISAId("isc", () => "01234567-89ab-4cde-8fab-0123456789ab")).toBe(
      "isc_01234567-89ab-4cde-8fab-0123456789ab"
    );
    expect(() => createISAId("ISC", () => "01234567-89ab-4cde-8fab-0123456789ab")).toThrow(/prefix/);
    expect(() => createISAId("isc", () => "not-a-uuid")).toThrow(/UUIDv4/);
  });

  it("finalizes exact component, semantic, and envelope hashes", () => {
    const result = finalizeIdealStateBundle(validISABundle());
    expect(result.ok, JSON.stringify(result.diagnostics, null, 2)).toBe(true);
    expect(result.bundle?.artifact.semanticRootHash).toMatch(/^isa-sem-v1:[a-f0-9]{64}$/);
    expect(result.bundle?.artifact.manifestEnvelopeHash).toMatch(/^isa-env-v1:[a-f0-9]{64}$/);
    expect(validateIdealStateBundle(result.bundle).ok).toBe(true);
    expect(rehashIdealStateBundle(result.bundle)).toEqual(result.bundle);
  });

  it("keeps provenance out of semantics but inside the envelope", () => {
    const original = rehashIdealStateBundle(validISABundle());
    const changed = structuredClone(original);
    changed.artifact.actorSource = { actorId: "different-reviewer", actorType: "user", source: "second approval" };
    changed.artifact.approvedAt = "2026-07-23T13:00:00.000Z";
    changed.principalStatements[0].actorSource = { actorId: "different-import", actorType: "import", source: "verified migration" };
    const rehashed = rehashIdealStateBundle(changed);
    expect(rehashed.artifact.semanticRootHash).toBe(original.artifact.semanticRootHash);
    expect(rehashed.artifact.manifestEnvelopeHash).not.toBe(original.artifact.manifestEnvelopeHash);
  });

  it("preserves structural sharing and stable identity across a semantic edit", () => {
    const before = rehashIdealStateBundle(validISABundle());
    const edited = structuredClone(before);
    edited.criteria[0].revisionId = "iscr_33333333-3333-4333-8333-333333333335";
    edited.artifact.criterionRevisionIds = [edited.criteria[0].revisionId];
    edited.criteria[0].content.statement = "The accepted delivery contract passes its complete version-pinned deterministic probe.";
    const after = rehashIdealStateBundle(edited);
    const diff = diffIdealStateBundles(before, after);
    expect(after.criteria[0].entityId).toBe(before.criteria[0].entityId);
    expect(after.artifact.semanticRootHash).not.toBe(before.artifact.semanticRootHash);
    expect(diff.changedEntityIds).toEqual(expect.arrayContaining([
      before.criteria[0].entityId,
      before.verificationPolicies[0].entityId,
      before.normativeTraceEdges[0].entityId
    ]));
    expect(diff.unchangedEntityIds).toEqual(expect.arrayContaining([
      before.problem.entityId,
      before.vision.entityId,
      before.goal.entityId
    ]));
  });

  it("normalizes set ordering before hashing", () => {
    const left = validISABundle();
    left.principalStatements[0].provenance = ["z", "a"];
    const right = validISABundle();
    right.principalStatements[0].provenance = ["a", "z"];
    expect(normalizeIdealStateBundle(left)).toEqual(normalizeIdealStateBundle(right));
    expect(rehashIdealStateBundle(left).artifact.semanticRootHash).toBe(rehashIdealStateBundle(right).artifact.semanticRootHash);
  });
});
