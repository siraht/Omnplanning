import { z } from "zod";
import { analysisPurposeSliceHash } from "./canonical.js";
import { idealStateBundleSchema, type IdealStateBundle } from "./domain.js";
import {
  analysisPurposeSliceSchema,
  purposeAnalysisKindSchema,
  type AnalysisPurposeSlice
} from "./interoperability.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);

const purposePreviewInputSchema = z.object({
  bundle: idealStateBundleSchema,
  sliceId: z.string().regex(/^aps_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
  criterionIds: z.array(z.string()).min(1).max(100),
  fogIds: z.array(z.string()).max(100).default([]),
  analysisKind: purposeAnalysisKindSchema,
  capabilityId: identifier,
  querySemantics: z.enum([
    "descriptive",
    "passive_forecast",
    "action_conditioned_scenario",
    "causal_effect",
    "decision_analysis",
    "model_evaluation"
  ]),
  contractVersion: z.literal("1.0").default("1.0"),
  createdAt: isoDateTime,
  expiresAt: isoDateTime,
  informationCutoff: isoDateTime,
  reviewedBy: identifier,
  reviewedAt: isoDateTime,
  trustBoundary: z.enum(["local_account", "authenticated_remote"]).default("local_account"),
  actionAuthority: z.enum(["not_requested", "approved", "provisional", "insufficient", "disputed"]),
  relationship: z.enum(["informs_decision", "protects_criterion", "evaluates_criterion", "clarifies_fog"])
    .default("informs_decision"),
  decision: z.object({
    decisionId: identifier,
    question: nonEmpty.max(2_000),
    actionIds: z.array(identifier).min(2).max(100),
    resultWouldChangeDecision: nonEmpty.max(2_000),
    decisionRuleProfile: z.enum([
      "expected_utility/1",
      "maximin/1",
      "minimax_regret/1",
      "satisficing/1",
      "robust_expected_utility/1",
      "value_of_information/1"
    ])
  }).strict().optional(),
  prohibitedUses: z.array(nonEmpty).min(1).max(100),
  sensitivity: z.enum(["public", "internal", "confidential", "restricted"]).optional(),
  containsPersonalData: z.boolean().default(false),
  reconciliationToken: nonEmpty.max(512),
  extensions: z.record(z.string(), z.unknown()).default({})
}).strict();

export type AnalysisPurposePreviewInput = z.input<typeof purposePreviewInputSchema>;

export type AnalysisPurposePreview = {
  committed: false;
  slice: AnalysisPurposeSlice;
  sliceHash: string;
  disclosure: {
    selectedCriterionCount: number;
    selectedMeasurementCount: number;
    selectedFogCount: number;
    disclosedFieldCount: number;
    omittedCategories: string[];
  };
  machineValidatedClaims: string[];
  humanAttestedClaims: string[];
  boundaries: string[];
};

function purposeHorizon(criterion: IdealStateBundle["criteria"][number]): AnalysisPurposeSlice["purpose"]["criterionLinks"][number]["horizon"] {
  const source = criterion.content.horizon;
  const endsAt = source.endsAt ?? source.startsAt;
  if (!endsAt) throw new TypeError(`criterion ${criterion.entityId} has no bounded analysis horizon`);
  const temporalMode = source.mode === "window" ? "interval" : source.mode;
  return {
    ...(source.startsAt ? { startsAt: source.startsAt } : {}),
    endsAt,
    timezone: source.timezone,
    temporalMode
  };
}

/** Compile the minimum reviewed ISA projection needed for one exact Omndiction operation. */
export function previewAnalysisPurposeSlice(input: AnalysisPurposePreviewInput): AnalysisPurposePreview {
  const request = purposePreviewInputSchema.parse(input);
  if (["decision", "causal_analysis"].includes(request.analysisKind) && !request.decision) {
    throw new TypeError(`${request.analysisKind} requires an explicit decision purpose`);
  }
  if (request.querySemantics === "action_conditioned_scenario" && !request.decision) {
    throw new TypeError("action-conditioned analysis requires an explicit decision purpose");
  }
  const selectedCriteria = request.criterionIds.map((criterionId) => {
    const criterion = request.bundle.criteria.find((candidate) => candidate.entityId === criterionId);
    if (!criterion) throw new TypeError(`analysis purpose references unknown criterion ${criterionId}`);
    if (criterion.content.lifecycleState !== "active") {
      throw new TypeError(`analysis purpose cannot bind inactive criterion ${criterionId}`);
    }
    return criterion;
  });
  if (new Set(request.criterionIds).size !== request.criterionIds.length) {
    throw new TypeError("analysis purpose criterionIds must be unique");
  }
  const selectedFog = request.fogIds.map((fogId) => {
    const fog = request.bundle.fog.find((candidate) => candidate.entityId === fogId);
    if (!fog || !fog.content.inScope) throw new TypeError(`analysis purpose references unknown or out-of-scope fog ${fogId}`);
    return fog;
  });
  const policyRevisionIds = new Set(selectedCriteria.flatMap((criterion) =>
    criterion.content.verificationPolicyRevisionId ? [criterion.content.verificationPolicyRevisionId] : []
  ));
  const measurementRevisionIds = new Set(request.bundle.verificationPolicies
    .filter((policy) => policyRevisionIds.has(policy.revisionId))
    .flatMap((policy) => policy.content.checks.flatMap((check) =>
      check.measurementDefinitionRevisionId ? [check.measurementDefinitionRevisionId] : []
    )));
  const selectedMeasurements = request.bundle.measurementDefinitions.filter((measurement) =>
    measurementRevisionIds.has(measurement.revisionId)
  );
  if (selectedMeasurements.length !== measurementRevisionIds.size) {
    throw new TypeError("analysis purpose cannot resolve every criterion measurement revision");
  }
  const fieldsDisclosed = [
    "source.artifactId",
    "source.artifactVersion",
    ...selectedCriteria.map((_, index) => `purpose.criterionLinks[${index}]`),
    ...selectedFog.map((_, index) => `purpose.fogIds[${index}]`),
    ...(request.decision ? ["purpose.decision"] : []),
    ...selectedMeasurements.map((_, index) => `purpose.measurements[${index}]`)
  ];
  const fieldsOmitted = [
    "principalStatements",
    "stakeholders",
    "unrelatedCriteria",
    "unrelatedFog",
    "evidenceBodies",
    "privateRationale",
    "operationalHistory"
  ];
  const slice = analysisPurposeSliceSchema.parse({
    contractVersion: "1.0",
    schemaName: "omnplanning.analysis-purpose-slice",
    sliceId: request.sliceId,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    recipient: {
      runtimeId: "omndiction",
      capabilityId: request.capabilityId,
      trustBoundary: request.trustBoundary
    },
    source: {
      artifactId: request.bundle.artifact.id,
      artifactVersion: request.bundle.artifact.version,
      artifactRevisionId: request.bundle.artifact.revisionId,
      semanticRootHash: request.bundle.artifact.semanticRootHash
    },
    purpose: {
      analysisKind: request.analysisKind,
      criterionLinks: selectedCriteria.map((criterion) => ({
        criterionId: criterion.entityId,
        criterionRevisionId: criterion.revisionId,
        statement: criterion.content.statement,
        scope: criterion.content.scope,
        horizon: purposeHorizon(criterion),
        relationship: request.relationship,
        authority: {
          status: "approved",
          authorityIds: criterion.content.authority.map((authority) => authority.authorityId),
          humanAttested: true,
          machineValidated: true
        }
      })),
      fogIds: selectedFog.map((fog) => fog.entityId),
      ...(request.decision ? { decision: request.decision } : {}),
      measurements: selectedMeasurements.map((measurement) => ({
        measurementDefinitionId: measurement.entityId,
        revisionId: measurement.revisionId,
        label: measurement.content.label,
        quantity: measurement.content.estimandOrQuantity,
        unit: measurement.content.unit,
        population: measurement.content.population,
        window: measurement.content.window,
        calculationId: measurement.content.calculationId,
        knownLimitations: measurement.content.proxyLimitations
      }))
    },
    informationCutoff: request.informationCutoff,
    requestedContract: {
      capabilityId: request.capabilityId,
      contractVersion: request.contractVersion,
      querySemantics: request.querySemantics
    },
    prohibitedUses: request.prohibitedUses,
    authority: {
      reviewedBy: request.reviewedBy,
      reviewedAt: request.reviewedAt,
      disclosureApproved: true,
      actionAuthority: request.actionAuthority
    },
    disclosureManifest: {
      fieldsDisclosed,
      fieldsRedacted: ["principalStatements", "stakeholders", "privateRationale"],
      fieldsOmitted,
      sensitivity: request.sensitivity ?? request.bundle.artifact.sensitivity,
      containsPersonalData: request.containsPersonalData,
      reviewState: "human_approved"
    },
    reconciliationToken: request.reconciliationToken,
    extensions: request.extensions
  });
  return {
    committed: false,
    slice,
    sliceHash: analysisPurposeSliceHash(slice),
    disclosure: {
      selectedCriterionCount: selectedCriteria.length,
      selectedMeasurementCount: selectedMeasurements.length,
      selectedFogCount: selectedFog.length,
      disclosedFieldCount: fieldsDisclosed.length,
      omittedCategories: fieldsOmitted
    },
    machineValidatedClaims: [
      "approved artifact revision",
      "criterion identity and lifecycle",
      "criterion horizon",
      "measurement revision linkage",
      "recipient capability binding",
      "contract version and query semantics"
    ],
    humanAttestedClaims: [
      "criterion relevance to the requested analysis",
      "decision-change threshold",
      "minimum-necessary disclosure approval",
      "action authority"
    ],
    boundaries: [
      "This preview discloses no evidence bodies, stakeholder records, principal statements, or unrelated criteria.",
      "Machine validation confirms structure and bindings; it does not establish substantive relevance.",
      "An analysis receipt remains analytical context and cannot close an ideal-state criterion."
    ]
  };
}
