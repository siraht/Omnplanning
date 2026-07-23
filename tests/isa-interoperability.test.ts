import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { analysisPurposeSliceHash } from "../src/isa/canonical.js";
import { analysisPurposeSliceSchema, analysisReceiptSchema } from "../src/isa/interoperability.js";

const fixturePath = resolve("contracts/isa/analysis-purpose-slice-v1.example.json");

describe("ISA analysis-purpose slice v1", () => {
  it("validates the minimal reviewed disclosure and hashes it deterministically", () => {
    const parsed = analysisPurposeSliceSchema.parse(JSON.parse(readFileSync(fixturePath, "utf8")));
    expect(parsed.recipient.runtimeId).toBe("omndiction");
    expect(parsed.disclosureManifest.fieldsOmitted).toContain("evidenceBodies");
    expect(analysisPurposeSliceHash(parsed)).toMatch(/^aps-v1:[a-f0-9]{64}$/);
    expect(analysisPurposeSliceHash({ ...parsed })).toBe(analysisPurposeSliceHash(parsed));
  });

  it("publishes byte-identical fixtures and the Omnplanning-owned schema to both repositories", () => {
    expect(readFileSync(fixturePath, "utf8")).toBe(
      readFileSync(resolve("../Omndiction/contracts/fixtures/omnplanning-analysis-purpose-slice-v1.json"), "utf8")
    );
    const schemaPath = resolve("contracts/isa/analysis-purpose-slice-v1.schema.json");
    expect(readFileSync(schemaPath, "utf8")).toBe(
      readFileSync(resolve("../Omndiction/contracts/schemas/analysis-purpose-slice-v1.schema.json"), "utf8")
    );
    const validate = new Ajv2020({ allErrors: true, strict: false, validateFormats: false }).compile(
      JSON.parse(readFileSync(schemaPath, "utf8"))
    );
    expect(validate(JSON.parse(readFileSync(fixturePath, "utf8"))), JSON.stringify(validate.errors)).toBe(true);
  });

  it("fails closed on semantic fields outside the extension namespace", () => {
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
    fixture.hiddenInstruction = "silently broaden the purpose";
    expect(analysisPurposeSliceSchema.safeParse(fixture).success).toBe(false);
  });

  it("requires a decision purpose for causal analysis and binds the recipient capability", () => {
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
    fixture.purpose.analysisKind = "causal_analysis";
    delete fixture.purpose.decision;
    expect(analysisPurposeSliceSchema.safeParse(fixture).success).toBe(false);
    fixture.purpose.decision = JSON.parse(readFileSync(fixturePath, "utf8")).purpose.decision;
    fixture.recipient.capabilityId = "different_capability";
    expect(analysisPurposeSliceSchema.safeParse(fixture).success).toBe(false);
  });
});

describe("Omndiction analysis receipt v1", () => {
  const receiptPath = resolve("contracts/omndiction/analysis-receipt-v1.example.json");

  it("echoes the exact purpose hash without claiming criterion evaluation", () => {
    const purpose = analysisPurposeSliceSchema.parse(JSON.parse(readFileSync(fixturePath, "utf8")));
    const receipt = analysisReceiptSchema.parse(JSON.parse(readFileSync(receiptPath, "utf8")));
    expect(receipt.purpose.sliceHash).toBe(analysisPurposeSliceHash(purpose));
    expect(receipt.forecastLifecycle.criterionEvaluationCreated).toBe(false);
    expect(receipt.outputs.resultRole).toBe("analytical_context");
  });

  it("publishes byte-identical fixtures and the Omndiction-owned schema to both repositories", () => {
    expect(readFileSync(receiptPath, "utf8")).toBe(
      readFileSync(resolve("../Omndiction/contracts/fixtures/omndiction-analysis-receipt-v1.json"), "utf8")
    );
    const schemaPath = resolve("contracts/omndiction/analysis-receipt-v1.schema.json");
    expect(readFileSync(schemaPath, "utf8")).toBe(
      readFileSync(resolve("../Omndiction/contracts/schemas/analysis-receipt-v1.schema.json"), "utf8")
    );
    const validate = new Ajv2020({ allErrors: true, strict: false, validateFormats: false }).compile(
      JSON.parse(readFileSync(schemaPath, "utf8"))
    );
    expect(validate(JSON.parse(readFileSync(receiptPath, "utf8"))), JSON.stringify(validate.errors)).toBe(true);
  });

  it("refuses to present incomplete output as actionable without a certificate", () => {
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
    receipt.status = "partial";
    receipt.completeness.status = "budget_ended";
    receipt.completeness.guarantee = "partial";
    receipt.outputs.actionability = "actionable";
    expect(analysisReceiptSchema.safeParse(receipt).success).toBe(false);
  });

  it("requires causal identification provenance for a causal result", () => {
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
    receipt.method.querySemantics = "causal_effect";
    expect(analysisReceiptSchema.safeParse(receipt).success).toBe(false);
  });
});
