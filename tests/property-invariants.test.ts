import { describe, expect, it } from "vitest";
import { probabilityAssessmentSchema } from "../src/domain/schema.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { validatePlanningWorld, validateProbabilityCompatibility } from "../src/domain/validation.js";

function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe("generated probability and graph invariants", () => {
  it("accepts exactly bounded numeric and ordered credal probability values", () => {
    const random = sequence(0x0badc0de);
    const base = buildSampleWorld().routes[0].outcomeProbabilityAssessment;
    for (let index = 0; index < 250; index += 1) {
      const probability = random();
      const numeric = { ...base, valueMode: "numeric", numericProbability: probability, qualitativeStatus: undefined };
      expect(probabilityAssessmentSchema.safeParse(numeric).success).toBe(true);
      expect(probabilityAssessmentSchema.safeParse({ ...numeric, numericProbability: index % 2 ? 1 + random() : -random() - Number.EPSILON }).success).toBe(false);

      const left = random();
      const right = random();
      const lower = Math.min(left, right);
      const upper = Math.max(left, right);
      const credal = { ...base, valueMode: "credal_interval", credalRange: [lower, upper], qualitativeStatus: undefined };
      expect(probabilityAssessmentSchema.safeParse(credal).success).toBe(true);
      if (lower < upper) expect(probabilityAssessmentSchema.safeParse({ ...credal, credalRange: [upper, lower] }).success).toBe(false);
    }
  });

  it("keeps compatibility reflexive and mismatch diagnostics symmetric", () => {
    const assessment = buildSampleWorld().routes[0].outcomeProbabilityAssessment;
    expect(validateProbabilityCompatibility(assessment, assessment)).toMatchObject({ ok: true, errors: [] });
    const mismatch = { ...assessment, eventDefinition: "A different resolved event", policyContext: "A different intervention" };
    const forward = validateProbabilityCompatibility(assessment, mismatch);
    const reverse = validateProbabilityCompatibility(mismatch, assessment);
    expect(forward.ok).toBe(false);
    expect(reverse.ok).toBe(false);
    expect(new Set(forward.errors)).toEqual(new Set(reverse.errors));
  });

  it("is invariant to graph record order and always rejects missing or duplicate node identities", () => {
    const random = sequence(0x51a7e);
    const base = buildSampleWorld();
    for (let iteration = 0; iteration < 100; iteration += 1) {
      const world = structuredClone(base);
      world.graph.nodes.sort(() => random() - 0.5);
      world.graph.edges.sort(() => random() - 0.5);
      expect(validatePlanningWorld(world).ok).toBe(true);

      const missing = structuredClone(world);
      missing.graph.edges[iteration % missing.graph.edges.length].fromNodeId = `missing-node-${iteration}`;
      expect(validatePlanningWorld(missing)).toMatchObject({ ok: false });

      const duplicate = structuredClone(world);
      duplicate.graph.nodes.push(structuredClone(duplicate.graph.nodes[iteration % duplicate.graph.nodes.length]));
      expect(validatePlanningWorld(duplicate)).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.stringContaining("duplicate node id")]) });
    }
  });
});
