import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { composeCriterionStates, evaluateApplicability } from "../src/isa/rules.js";
import { validateIdealStateBundle } from "../src/isa/validation.js";

const names = ["software-suite", "physical-operations", "research-decision", "life-direction"];
const load = (name: string) => JSON.parse(readFileSync(resolve(`examples/isa/${name}.json`), "utf8"));

describe("M1 analytic ISA fixtures", () => {
  for (const name of names) {
    it(`validates and deterministically rehashes ${name}`, () => {
      const fixture = load(name);
      const result = validateIdealStateBundle(fixture);
      expect(result.ok, JSON.stringify(result.diagnostics, null, 2)).toBe(true);
      expect(rehashIdealStateBundle(fixture)).toEqual(fixture);
    });
  }

  it("models recurring bridge safeguards outside bypassable alternatives", () => {
    const fixture = load("physical-operations");
    const guardrail = fixture.criteria.find((item: any) => item.content.claimRole === "guardrail");
    expect(guardrail.content).toMatchObject({
      temporalMode: "continuous_guard",
      scopeRole: "bridge",
      obligationTier: "required",
      protectedObligation: true
    });
    const routeLeaves = fixture.criteria.filter((item: any) => item.content.parentId);
    expect(routeLeaves.map((item: any) => item.content.obligationTier)).toEqual(["target", "target"]);
    const routeStates = routeLeaves.map((item: any) => ({
      criterionId: item.entityId,
      applicability: evaluateApplicability(item.content.applicability.expression, { route: { id: "route.buy-manifold" } }).state,
      satisfaction: "holds" as const,
      evidenceCurrent: true
    }));
    expect(routeStates.map((item: any) => item.applicability).sort()).toEqual(["active", "inactive"]);
    expect(composeCriterionStates({ operator: "any" }, routeStates).result).toBe("true");
    expect(guardrail.content.parentId).toBeUndefined();
  });

  it("keeps required, target, and stretch obligations semantically separate", () => {
    for (const name of ["physical-operations", "life-direction"]) {
      const tiers = new Set(load(name).criteria.map((item: any) => item.content.obligationTier));
      expect(tiers).toEqual(new Set(["required", "target", "stretch"]));
    }
  });

  it("freezes statistical validity and preserves lived-experience authority", () => {
    const research = load("research-decision");
    expect(research.verificationPolicies[0].content.checks[0].statisticalProtocol).toMatchObject({
      profile: "fixed_sample/1",
      multiplicityProfile: "holm/1",
      distributionShiftProfile: "temporal_holdout/1",
      preregistered: true
    });
    const life = load("life-direction");
    const experientialCheck = life.verificationPolicies
      .flatMap((policy: any) => policy.content.checks)
      .find((check: any) => check.type === "human_experience_rubric");
    expect(experientialCheck).toMatchObject({
      type: "human_experience_rubric",
      evaluationMode: "review_required"
    });
    expect(life.fog[0].content.disposition).toBe("accepted_residual_uncertainty");
  });
});
