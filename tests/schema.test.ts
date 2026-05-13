import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { validatePlanningWorld, validateProbabilityCompatibility } from "../src/domain/validation.js";

describe("PlanningWorld validation", () => {
  it("accepts the sparse sample world and preserves evidence warning", () => {
    const result = validatePlanningWorld(buildSampleWorld());
    expect(result.ok).toBe(true);
    expect(result.warnings).toContain("plan has no evidence records yet; recommendations must remain provisional");
  });

  it("rejects reused probability fields for route outcome semantics", () => {
    const world = buildSampleWorld();
    world.routes[0].outcomeProbabilityAssessment.semantics = "decision_weight";
    const result = validatePlanningWorld(world);
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("route route-bootstrap outcome assessment must use route_outcome_under_policy semantics");
  });

  it("rejects incompatible probability comparisons", () => {
    const world = buildSampleWorld();
    const left = world.routes[0].outcomeProbabilityAssessment;
    const right = { ...left, policyContext: "different policy" };
    const result = validateProbabilityCompatibility(left, right);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("policy/intervention contexts differ");
  });
});
