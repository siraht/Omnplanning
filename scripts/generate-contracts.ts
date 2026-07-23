import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { probabilityAssessmentSchema } from "../src/domain/schema.js";
import {
  assumptionRevisionSchema,
  criterionEvaluationRecordSchema,
  criterionRevisionSchema,
  currentStateSnapshotSchema,
  fogRevisionSchema,
  gapAssessmentSchema,
  idealStateArtifactSchema,
  idealStateBundleSchema,
  learningRecordSchema,
  measurementDefinitionRevisionSchema,
  stakeholderRevisionSchema,
  traceEdgeRevisionSchema,
  verificationPolicyRevisionSchema
} from "../src/isa/domain.js";
import { analysisPurposeSliceSchema } from "../src/isa/interoperability.js";
import { isaAuthoringRequestSchema } from "../src/isa/authoring.js";
import { isaScopePackageSchema, isaScopeProposalSchema } from "../src/isa/scopePackage.js";
import { operationalTraceInputSchema, traceTraversalRequestSchema } from "../src/isa/trace.js";
import { criterionEvaluationPreviewRequestSchema, criterionEvidenceSchema } from "../src/isa/evaluation.js";
import { reevaluationSignalSchema } from "../src/isa/evaluationLifecycle.js";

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

const isaContracts = [
  ["ideal-state-artifact", "IdealStateArtifact", idealStateArtifactSchema],
  ["ideal-state-bundle", "IdealStateBundle", idealStateBundleSchema],
  ["authoring-request", "ISAAuthoringRequest", isaAuthoringRequestSchema],
  ["criterion", "IdealStateCriterionRevision", criterionRevisionSchema],
  ["verification-policy", "VerificationPolicyRevision", verificationPolicyRevisionSchema],
  ["fog", "FogRevision", fogRevisionSchema],
  ["stakeholder", "StakeholderRevision", stakeholderRevisionSchema],
  ["assumption", "AssumptionRevision", assumptionRevisionSchema],
  ["measurement-definition", "MeasurementDefinitionRevision", measurementDefinitionRevisionSchema],
  ["current-state", "CurrentStateSnapshot", currentStateSnapshotSchema],
  ["gap-assessment", "GapAssessment", gapAssessmentSchema],
  ["learning-record", "LearningRecord", learningRecordSchema],
  ["criterion-evaluation", "CriterionEvaluationRecord", criterionEvaluationRecordSchema],
  ["trace-edge", "TraceEdgeRevision", traceEdgeRevisionSchema],
  ["operational-trace", "OperationalTraceInput", operationalTraceInputSchema],
  ["trace-traversal", "TraceTraversalRequest", traceTraversalRequestSchema],
  ["scope-package", "ISAScopePackage", isaScopePackageSchema],
  ["scope-proposal", "ISAScopeProposal", isaScopeProposalSchema]
  ,["evaluation-preview-request", "CriterionEvaluationPreviewRequest", criterionEvaluationPreviewRequestSchema]
  ,["criterion-evidence", "CriterionEvidence", criterionEvidenceSchema]
  ,["reevaluation-signal", "ReevaluationSignal", reevaluationSignalSchema]
] as const;

/** Generate a named public ISA contract directly from its authoritative Zod schema. */
export function isaJsonSchema(slug: string, title: string, source: z.ZodType): JsonSchema {
  const schema = z.toJSONSchema(source, { target: "draft-2020-12", io: "input" }) as JsonSchema;
  schema.$id = `https://omnplanning.local/contracts/isa/${slug}-v1.schema.json`;
  schema.title = `Omnplanning ${title} v1`;
  return schema;
}

function hash(prefix: string, digit: string): string {
  return `${prefix}:${digit.repeat(64)}`;
}

function projectionExamples() {
  const bundle = idealStateBundleSchema.parse(JSON.parse(readFileSync(resolve("examples/isa/software-suite.json"), "utf8")));
  const criterion = bundle.criteria.find((item) => item.content.verificationPolicyRevisionId !== undefined);
  if (!criterion?.content.verificationPolicyRevisionId) throw new Error("software ISA fixture has no verifiable leaf criterion");
  const policy = bundle.verificationPolicies.find((item) => item.revisionId === criterion.content.verificationPolicyRevisionId);
  if (!policy) throw new Error("software ISA fixture criterion references a missing verification policy");
  const currentState = currentStateSnapshotSchema.parse({
    id: "ics_55555555-5555-4555-8555-555555555555",
    artifactId: bundle.artifact.id,
    artifactSemanticRootHash: bundle.artifact.semanticRootHash,
    informationCutoff: "2026-07-23T13:00:00.000Z",
    acceptedObservationIds: ["observation.contract-probe.2026-07-23"],
    currentClaimIds: ["claim.contracts-match"],
    resourceState: { runtime: "node-24", repository: "clean" },
    activeOperationalBounds: ["No network dependency during contract validation."],
    stakeholderObservationIds: [],
    unresolvedConflicts: [],
    missingness: [],
    collectionCoverage: policy.content.checks[0].observationCoverage,
    observationLatency: "One complete probe run.",
    snapshotHash: hash("isa-current-state-v1", "5"),
    createdAt: "2026-07-23T13:00:01.000Z",
    actorSource: { actorId: "fixture-evaluator", actorType: "engine", source: "deterministic projection example" }
  });
  const evaluation = criterionEvaluationRecordSchema.parse({
    id: "ice_66666666-6666-4666-8666-666666666666",
    artifactId: bundle.artifact.id,
    artifactVersion: bundle.artifact.version,
    criterionId: criterion.entityId,
    criterionRevisionHash: criterion.componentHash,
    verificationPolicyRevisionId: policy.revisionId,
    verificationPolicyHash: policy.componentHash,
    currentStateSnapshotId: currentState.id,
    assumptionRevisionIds: bundle.artifact.normativeAssumptionRevisionIds,
    measurementDefinitionRevisionIds: bundle.artifact.normativeMeasurementDefinitionRevisionIds,
    evaluatedAt: "2026-07-23T13:01:00.000Z",
    evaluationWindow: "The exact version-pinned contract probe run.",
    checkResults: [{ checkId: policy.content.checks[0].checkId, result: "pass", evidenceIds: ["evidence.contract-probe.2026-07-23"], diagnostic: "All frozen contract assertions passed." }],
    combinerResult: "pass",
    observedPredicateResult: "observed_true",
    evidenceLinks: [{ evidenceId: "evidence.contract-probe.2026-07-23", checkId: policy.content.checks[0].checkId, role: "resolves", modality: "observation", scope: policy.content.checks[0].scope, observedAt: "2026-07-23T13:00:30.000Z", availableAt: "2026-07-23T13:00:31.000Z", producerId: "fixture-probe", eligibility: "eligible" }],
    evaluator: "omnplanning deterministic evaluator v1",
    evaluatorAuthority: policy.content.checks[0].evaluatorAuthority,
    methodProvenance: "Version-pinned deterministic contract probe.",
    thresholdInputs: {},
    uncertaintyNotes: [],
    exceptionNotes: [],
    eligibilityDiagnostics: ["Evidence role and information cutoff are eligible."],
    independenceDiagnostics: ["Probe result was not supplied by the artifact under test."],
    idempotencyKey: "fixture:contract-probe:2026-07-23:v1",
    resultHash: hash("isa-evaluation-v1", "6")
  });
  const gap = gapAssessmentSchema.parse({
    id: "iga_77777777-7777-4777-8777-777777777777",
    artifactId: bundle.artifact.id,
    artifactSemanticRootHash: bundle.artifact.semanticRootHash,
    currentStateSnapshotHash: currentState.snapshotHash,
    evaluationSelectionReceiptHash: hash("isa-evaluation-selection-v1", "7"),
    evaluationIds: [evaluation.id],
    assumptionRevisionIds: bundle.artifact.normativeAssumptionRevisionIds,
    measurementDefinitionRevisionIds: bundle.artifact.normativeMeasurementDefinitionRevisionIds,
    calculationVersion: "isa-gap-calculation/1",
    applicabilityLanguageVersion: "isa-applicability/1",
    compositionLanguageVersion: "isa-composition/1",
    evaluationContextHash: hash("isa-evaluation-context-v1", "7"),
    criterionStates: { [criterion.entityId]: "holds" },
    observationCoverageLimits: [],
    responsibleAssumptionIds: bundle.assumptions.map((item) => item.entityId),
    assessmentHash: hash("isa-gap-v1", "7"),
    createdAt: "2026-07-23T13:02:00.000Z"
  });
  const learning = learningRecordSchema.parse({
    id: "ilr_88888888-8888-4888-8888-888888888888",
    artifactId: bundle.artifact.id,
    artifactVersion: bundle.artifact.version,
    conjecture: "The frozen contracts are interoperable across the supported runtimes.",
    refutedOrUpdatedBy: [evaluation.id],
    learned: "The exact checked contract revisions passed; broader runtime compatibility remains outside this observation.",
    artifactChanged: false,
    affectedCriterionIds: [criterion.entityId],
    decisionOrEvidenceIds: ["evidence.contract-probe.2026-07-23"],
    recordedAt: "2026-07-23T13:03:00.000Z",
    actorSource: { actorId: "fixture-reviewer", actorType: "user", source: "projection example review" }
  });
  return { bundle, currentState, evaluation, gap, learning };
}

const examples = projectionExamples();

const outputs = [
  {
    path: resolve("contracts/planning-probability-v1.schema.json"),
    serialized: `${JSON.stringify(probabilityAssessmentJsonSchema(), null, 2)}\n`
  },
  {
    path: resolve("contracts/isa/analysis-purpose-slice-v1.schema.json"),
    serialized: `${JSON.stringify(analysisPurposeSliceJsonSchema(), null, 2)}\n`
  },
  ...isaContracts.map(([slug, title, schema]) => ({
    path: resolve(`contracts/isa/${slug}-v1.schema.json`),
    serialized: `${JSON.stringify(isaJsonSchema(slug, title, schema), null, 2)}\n`
  })),
  ...[
    ["ideal-state-bundle", examples.bundle],
    ["authoring-request", JSON.parse(readFileSync(resolve("examples/isa/authoring-website-launch.json"), "utf8"))],
    ["current-state", examples.currentState],
    ["criterion-evaluation", examples.evaluation],
    ["gap-assessment", examples.gap],
    ["learning-record", examples.learning]
  ].map(([slug, example]) => ({
    path: resolve(`contracts/isa/${slug}-v1.example.json`),
    serialized: `${JSON.stringify(example, null, 2)}\n`
  }))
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
