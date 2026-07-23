import { describe, expect, it } from "vitest";
import { analysisPurposeSliceHash, canonicalJson, domainSeparatedHash } from "../src/isa/canonical.js";

describe("ISA canonical JSON and domain hashing", () => {
  it("normalizes object ordering without reordering arrays", () => {
    expect(canonicalJson({ z: [2, 1], a: { beta: true, alpha: null } })).toBe(
      '{"a":{"alpha":null,"beta":true},"z":[2,1]}'
    );
    expect(canonicalJson({ "😀": 1, "é": 2, a: 3 })).toBe('{"a":3,"é":2,"😀":1}');
  });

  it("rejects values outside the finite JSON contract", () => {
    expect(() => canonicalJson({ value: Number.NaN })).toThrow(/non-finite/);
    expect(() => canonicalJson({ value: undefined })).toThrow(/unsupported/);
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => canonicalJson(cycle)).toThrow(/reference cycle/);
  });

  it("separates purpose hashes from other semantic domains", () => {
    const value = { purpose: "same bytes" };
    expect(analysisPurposeSliceHash(value)).toMatch(/^aps-v1:[a-f0-9]{64}$/);
    expect(analysisPurposeSliceHash(value)).not.toBe(domainSeparatedHash("other:v1\0", "aps-v1:", value));
  });
});
