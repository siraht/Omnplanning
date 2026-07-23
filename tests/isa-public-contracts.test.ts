import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import {
  criterionEvaluationRecordSchema,
  currentStateSnapshotSchema,
  gapAssessmentSchema,
  idealStateBundleSchema,
  learningRecordSchema
} from "../src/isa/domain.js";
import { isaAuthoringRequestSchema } from "../src/isa/authoring.js";

const contracts = [
  ["ideal-state-bundle", idealStateBundleSchema],
  ["authoring-request", isaAuthoringRequestSchema],
  ["current-state", currentStateSnapshotSchema],
  ["criterion-evaluation", criterionEvaluationRecordSchema],
  ["gap-assessment", gapAssessmentSchema],
  ["learning-record", learningRecordSchema]
] as const;

const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(resolve(path), "utf8"));

describe("generated ISA public contracts", () => {
  for (const [slug, zodSchema] of contracts) {
    it(`keeps the ${slug} JSON Schema and example aligned with Zod`, () => {
      const schema = readJson(`contracts/isa/${slug}-v1.schema.json`);
      const example = readJson(`contracts/isa/${slug}-v1.example.json`);
      const validate = new Ajv2020({ allErrors: true, strict: false, validateFormats: false }).compile(schema);
      expect(validate(example), JSON.stringify(validate.errors, null, 2)).toBe(true);
      expect(zodSchema.safeParse(example).success).toBe(true);
    });
  }

  it("keeps mutable assessment claims outside the approved ideal-state artifact", () => {
    const bundle = readJson("contracts/isa/ideal-state-bundle-v1.example.json");
    const snapshot = readJson("contracts/isa/current-state-v1.example.json");
    const artifact = bundle.artifact as Record<string, unknown>;
    expect(idealStateBundleSchema.safeParse({ ...bundle, artifact: { ...artifact, currentClaimIds: snapshot.currentClaimIds } }).success).toBe(false);
    expect(currentStateSnapshotSchema.safeParse({ ...snapshot, criterionRevisionIds: artifact.criterionRevisionIds }).success).toBe(false);
  });

  it("requires evaluations and gaps to bind exact immutable inputs", () => {
    const evaluation = readJson("contracts/isa/criterion-evaluation-v1.example.json");
    const gap = readJson("contracts/isa/gap-assessment-v1.example.json");
    const missingPolicyHash = { ...evaluation };
    delete missingPolicyHash.verificationPolicyHash;
    expect(criterionEvaluationRecordSchema.safeParse(missingPolicyHash).success).toBe(false);
    expect(gapAssessmentSchema.safeParse({ ...gap, evaluationContextHash: "ambient-latest-state" }).success).toBe(false);
  });
});
