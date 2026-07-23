import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { probabilityAssessmentSchema } from "../src/domain/schema.js";
import { analysisPurposeSliceSchema } from "../src/isa/interoperability.js";

type JsonSchema = Record<string, unknown> & { allOf?: unknown[] };

export function probabilityAssessmentJsonSchema(): JsonSchema {
  const schema = z.toJSONSchema(probabilityAssessmentSchema, { target: "draft-2020-12", io: "input" }) as JsonSchema;
  schema.$id = "https://omnplanning.local/contracts/planning-probability-v1.schema.json";
  schema.title = "Omnplanning ProbabilityAssessment v1";
  schema.allOf = [
    {
      if: { properties: { valueMode: { const: "numeric" } }, required: ["valueMode"] },
      then: { required: ["numericProbability"], not: { anyOf: [{ required: ["credalRange"] }] } }
    },
    {
      if: { properties: { valueMode: { const: "credal_interval" } }, required: ["valueMode"] },
      then: { required: ["credalRange"], not: { anyOf: [{ required: ["numericProbability"] }] } }
    },
    {
      if: { properties: { valueMode: { const: "unquantified" } }, required: ["valueMode"] },
      then: {
        required: ["qualitativeStatus"],
        not: { anyOf: [{ required: ["numericProbability"] }, { required: ["credalRange"] }] }
      }
    }
  ];
  return schema;
}

/** Generate the Omnplanning-owned structural schema for a minimum-disclosure purpose slice. */
export function analysisPurposeSliceJsonSchema(): JsonSchema {
  const schema = z.toJSONSchema(analysisPurposeSliceSchema, { target: "draft-2020-12", io: "input" }) as JsonSchema;
  schema.$id = "https://omnplanning.local/contracts/isa/analysis-purpose-slice-v1.schema.json";
  schema.title = "Omnplanning AnalysisPurposeSlice v1";
  schema.description = "Reviewed, expiring, minimum-necessary intent context for one Omndiction operation. Runtime semantic validation additionally enforces chronology, decision purpose, and recipient capability bindings.";
  return schema;
}

const outputs = [
  {
    path: resolve("contracts/planning-probability-v1.schema.json"),
    serialized: `${JSON.stringify(probabilityAssessmentJsonSchema(), null, 2)}\n`
  },
  {
    path: resolve("contracts/isa/analysis-purpose-slice-v1.schema.json"),
    serialized: `${JSON.stringify(analysisPurposeSliceJsonSchema(), null, 2)}\n`
  }
];
if (process.argv.includes("--check")) {
  const stale = outputs.filter((entry) => readFileSync(entry.path, "utf8") !== entry.serialized);
  if (stale.length > 0) {
    process.stderr.write(`${stale.map((entry) => entry.path).join(", ")} stale; run npm run contracts:generate\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("Generated JSON Schemas are current.\n");
  }
} else {
  for (const entry of outputs) writeFileSync(entry.path, entry.serialized);
  process.stdout.write(`Wrote ${outputs.map((entry) => entry.path).join(", ")}.\n`);
}
