import { describe, expect, it } from "vitest";
import { auditIdealStateBundle, validateIdealStateBundle } from "../src/isa/validation.js";
import { validISABundle } from "./helpers/isaFixture.js";

describe("ISA bundle semantic validation", () => {
  it("accepts a fully linked atomic essential artifact", () => {
    const result = validateIdealStateBundle(validISABundle());
    expect(result.ok, JSON.stringify(result.diagnostics, null, 2)).toBe(true);
    expect(result.diagnostics.map((item) => item.code)).toEqual(["required_criterion_without_path"]);
  });

  it("rejects unanchored, compound, authority-free, and statistically underspecified criteria with repairs", () => {
    const unanchored = validISABundle();
    unanchored.criteria[0].content.anchors = [{ kind: "derived_claim", id: "derived.unreviewed" }];
    const compound = validISABundle();
    compound.criteria[0].content.atomicity.probes.push({
      probeId: "second-probe",
      predicate: "a second predicate can fail independently",
      canFailIndependently: true
    });
    const authorityFree = validISABundle();
    authorityFree.criteria[0].content.authority = [];
    const statistical = validISABundle();
    statistical.verificationPolicies[0].content.checks[0].type = "statistical_model_evaluation";
    const results = [unanchored, compound, authorityFree, statistical].map(validateIdealStateBundle);
    expect(results.every((result) => !result.ok)).toBe(true);
    const messages = results.flatMap((result) => result.diagnostics)
      .map((item) => `${item.code}:${item.message}:${item.repair}`).join("\n");
    expect(messages).toMatch(/unanchored_criterion/);
    expect(messages).toMatch(/exactly one independently resolvable probe/);
    expect(messages).toMatch(/expected array to have >=1 items/);
    expect(messages).toMatch(/statistical evaluation requires a complete protocol/);
  });

  it("rejects circular hierarchy and required dependency graphs", () => {
    const bundle = validISABundle();
    const clone = structuredClone(bundle.criteria[0]);
    clone.entityId = "isc_66666666-6666-4666-8666-666666666666";
    clone.revisionId = "iscr_66666666-6666-4666-8666-666666666667";
    clone.content.displayKey = "ISC-2";
    clone.content.parentId = bundle.criteria[0].entityId;
    clone.content.verificationPolicyRevisionId = bundle.verificationPolicies[0].revisionId;
    clone.content.relationships = [{ targetCriterionId: bundle.criteria[0].entityId, relation: "depends_on", rationale: "circular fixture" }];
    bundle.criteria[0].content.parentId = clone.entityId;
    bundle.criteria[0].content.relationships = [{ targetCriterionId: clone.entityId, relation: "depends_on", rationale: "circular fixture" }];
    bundle.criteria.push(clone);
    bundle.artifact.criterionRevisionIds.push(clone.revisionId);
    const result = validateIdealStateBundle(bundle);
    expect(result.diagnostics.map((item) => item.code)).toEqual(expect.arrayContaining([
      "criterion_hierarchy_cycle",
      "criterion_dependency_cycle"
    ]));
  });

  it("audits metric gaming without converting advice into approval", () => {
    const bundle = validISABundle();
    const result = auditIdealStateBundle(bundle);
    expect(result.bundle).toEqual(bundle);
    expect(result.ok).toBe(true);
  });
});
