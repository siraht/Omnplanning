import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { afterEach, describe, expect, it } from "vitest";
import { probabilityAssessmentSchema } from "../src/domain/schema.js";
import { EngineClient } from "../src/engine/client.js";
import { findPackageRoot } from "../src/runtimePaths.js";

const packageRoot = findPackageRoot(import.meta.url);
const jsonSchema = JSON.parse(readFileSync(resolve(packageRoot, "contracts/planning-probability-v1.schema.json"), "utf8")) as Record<string, unknown>;
const example = JSON.parse(readFileSync(resolve(packageRoot, "contracts/planning-probability-v1.example.json"), "utf8")) as Record<string, unknown>;
const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
const validateJsonSchema = ajv.compile(jsonSchema);
const clients: EngineClient[] = [];

function client(): EngineClient {
  const created = new EngineClient();
  clients.push(created);
  return created;
}

afterEach(async () => {
  await Promise.all(clients.splice(0).map((item) => item.stop()));
});

describe("probability contract parity", () => {
  it("accepts the same versioned fixture through Zod, JSON Schema, and Pydantic", async () => {
    expect(probabilityAssessmentSchema.safeParse(example).success).toBe(true);
    expect(validateJsonSchema(example), JSON.stringify(validateJsonSchema.errors)).toBe(true);
    const engine = client();
    const validated = await engine.request("validate_probability", { assessment: example });
    expect(validated.error).toBeUndefined();
    expect(validated.result).toMatchObject({ assessmentId: "pa-bootstrap-outcome", valueMode: "unquantified", semantics: "route_outcome_under_policy" });
    const pydanticContract = await engine.request("probability_contract");
    expect(pydanticContract.error).toBeUndefined();
    type PropertySchema = { enum?: string[]; anyOf?: Array<{ enum?: string[] }> };
    const enumValues = (schema: PropertySchema) => schema.enum ?? schema.anyOf?.find((item) => item.enum)?.enum;
    const pythonSchema = pydanticContract.result?.jsonSchema as { required: string[]; properties: Record<string, PropertySchema> };
    const typescriptSchema = jsonSchema as { required: string[]; properties: Record<string, PropertySchema> };
    expect(new Set(pythonSchema.required)).toEqual(new Set(typescriptSchema.required));
    for (const field of ["targetEstimand", "valueMode", "qualitativeStatus", "priorSourceType", "uncertaintyStatus", "semantics"]) {
      expect(enumValues(pythonSchema.properties[field])).toEqual(enumValues(typescriptSchema.properties[field]));
    }
  });

  it("rejects the same boundary violations in all three validators", async () => {
    const cases: Array<{ name: string; mutate: (value: Record<string, any>) => void }> = [
      { name: "numeric mode without a probability", mutate: (value) => { value.valueMode = "numeric"; delete value.qualitativeStatus; } },
      { name: "unquantified mode carrying a probability", mutate: (value) => { value.numericProbability = 0.5; } },
      { name: "empty assumption set", mutate: (value) => { value.assumptionSet = []; } },
      { name: "unknown calibration status", mutate: (value) => { value.calibrationScope.status = "invented"; } },
      { name: "unknown actor type", mutate: (value) => { value.actorSource.actorType = "robot"; } }
    ];
    const engine = client();
    for (const invalidCase of cases) {
      const value = structuredClone(example) as Record<string, any>;
      invalidCase.mutate(value);
      expect(probabilityAssessmentSchema.safeParse(value).success, invalidCase.name).toBe(false);
      expect(validateJsonSchema(value), `${invalidCase.name}: ${JSON.stringify(validateJsonSchema.errors)}`).toBe(false);
      const result = await engine.request("validate_probability", { assessment: value });
      expect(result.error, invalidCase.name).toMatchObject({ code: "request_failed" });
    }
  });
});
