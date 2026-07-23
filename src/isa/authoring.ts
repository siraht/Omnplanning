import { z } from "zod";
import { deterministicUuidFactory } from "../reproducibility.js";
import { seedWorldFromTemplate } from "../templates/templates.js";
import { sealCurrentStateSnapshot } from "./assessment.js";
import { rehashIdealStateBundle } from "./artifact.js";
import type { CurrentStateSnapshot, GovernanceProfile, IdealStateBundle } from "./domain.js";
import { previewLegacyWorldMigration } from "./legacyMigration.js";
import { auditIdealStateBundle, type ISADiagnostic } from "./validation.js";

const nonEmpty = z.string().trim().min(1).max(10_000);
const textList = z.array(z.string().trim().min(1).max(2_000)).max(100);

export const isaGovernanceInputsSchema = z.object({
  sensitiveDomains: z.array(z.enum(["medical", "legal", "financial", "safety", "employment", "mental_health", "regulated", "other"])),
  irreversibleCommitment: z.enum(["yes", "no", "unknown"]),
  affectedPeople: z.enum(["none", "self_only", "others", "unknown"]),
  dataSensitivity: z.enum(["public", "internal", "confidential", "restricted", "unknown"]),
  externalAuthority: z.enum(["none", "present", "unknown"]),
  decisionStakes: z.enum(["low", "medium", "high", "unknown"]),
  modelDependentDecision: z.enum(["yes", "no", "unknown"])
}).strict();

export type ISAGovernanceInputs = z.infer<typeof isaGovernanceInputsSchema>;

export const isaAuthoringRequestSchema = z.object({
  interviewId: nonEmpty,
  scopeId: nonEmpty,
  createdAt: z.string().datetime({ offset: true }),
  literalGoal: nonEmpty,
  whyItMatters: nonEmpty,
  currentProblem: nonEmpty,
  currentReality: nonEmpty,
  experientialVision: nonEmpty,
  minimumAcceptableState: nonEmpty,
  protectedConditions: textList,
  unacceptableOutcomes: textList,
  stakeholders: textList,
  principles: textList,
  hardConstraints: textList,
  observableOutcomes: textList.min(1),
  resolutionRule: nonEmpty,
  maintenanceCondition: nonEmpty.optional(),
  materialUnknowns: textList,
  metricGamingRisks: textList,
  horizonEndsAt: z.string().datetime({ offset: true }).optional(),
  governance: isaGovernanceInputsSchema,
  requestedProfile: z.enum(["essential", "standard", "governed"]).optional(),
  interpretationsReviewed: z.boolean()
}).strict();

export type ISAAuthoringRequest = z.infer<typeof isaAuthoringRequestSchema>;

const rank: Record<GovernanceProfile, number> = { essential: 0, standard: 1, governed: 2 };

export type GovernanceClassification = {
  minimumProfile: GovernanceProfile;
  selectedProfile: GovernanceProfile;
  triggers: string[];
  unresolvedInputs: string[];
  downgradeRefused: boolean;
};

/** Derive the minimum workflow burden; unknown hazards can never justify essential. */
export function classifyISAGovernance(
  rawInputs: unknown,
  requestedProfile?: GovernanceProfile
): GovernanceClassification {
  const inputs = isaGovernanceInputsSchema.parse(rawInputs);
  const triggers: string[] = [];
  const unresolvedInputs = Object.entries(inputs)
    .filter(([, value]) => value === "unknown")
    .map(([key]) => key)
    .sort();
  if (inputs.sensitiveDomains.length > 0) triggers.push(`sensitive domains: ${inputs.sensitiveDomains.join(", ")}`);
  if (inputs.irreversibleCommitment === "yes") triggers.push("irreversible commitment");
  if (inputs.affectedPeople === "others") triggers.push("other affected people");
  if (["confidential", "restricted"].includes(inputs.dataSensitivity)) triggers.push(`${inputs.dataSensitivity} data`);
  if (inputs.externalAuthority === "present") triggers.push("external authority");
  if (inputs.decisionStakes === "high") triggers.push("high decision stakes");
  if (inputs.modelDependentDecision === "yes") triggers.push("model-dependent decision");
  const governed = triggers.length > 0;
  const standard = governed || unresolvedInputs.length > 0 || inputs.decisionStakes === "medium" || inputs.affectedPeople === "unknown";
  const minimumProfile: GovernanceProfile = governed ? "governed" : standard ? "standard" : "essential";
  const requested = requestedProfile ?? minimumProfile;
  const downgradeRefused = rank[requested] < rank[minimumProfile];
  return {
    minimumProfile,
    selectedProfile: downgradeRefused ? minimumProfile : requested,
    triggers,
    unresolvedInputs,
    downgradeRefused
  };
}

export type ISAAuthoringCompilation = {
  bundle: IdealStateBundle;
  currentState: CurrentStateSnapshot;
  diagnostics: ISADiagnostic[];
  approvable: boolean;
  governance: GovernanceClassification;
  literalStatementIds: string[];
  derivedInterpretationIds: string[];
};

/** Deterministically compile reviewed form answers into a candidate without persistence. */
export function compileISAAuthoringRequest(input: unknown): ISAAuthoringCompilation {
  const request = isaAuthoringRequestSchema.parse(input);
  const governance = classifyISAGovernance(request.governance, request.requestedProfile);
  const worldUuid = deterministicUuidFactory(`isa-authoring-world/1\0${request.interviewId}\0${request.scopeId}`);
  const rawISAUuid = deterministicUuidFactory(`isa-authoring-identities/1\0${request.interviewId}\0${request.scopeId}`);
  const rawArtifactUuid = deterministicUuidFactory(`isa-artifact-scope/1\0project\0${request.scopeId}`)();
  const artifactUuid = `${rawArtifactUuid.slice(0, 14)}4${rawArtifactUuid.slice(15)}`;
  const isaUuid = () => {
    const value = rawISAUuid();
    return `${value.slice(0, 14)}4${value.slice(15)}`;
  };
  const createdAt = request.createdAt;
  const world = seedWorldFromTemplate("business_launch", request.literalGoal, {
    actorId: "isa-author",
    actorType: "user",
    source: `isa-interview:${request.interviewId}`
  }, { now: new Date(createdAt), idFactory: worldUuid });
  world.case.id = request.scopeId;
  world.case.userGoal = request.literalGoal;
  world.case.horizon = {
    label: request.horizonEndsAt ? `Until ${request.horizonEndsAt}` : "Open horizon pending explicit review",
    startsAt: createdAt,
    ...(request.horizonEndsAt ? { endsAt: request.horizonEndsAt } : {})
  };
  world.outcome.targetOutcome = request.literalGoal;
  world.outcome.successCriteria = request.observableOutcomes;
  world.outcome.minimumAcceptableResult = request.minimumAcceptableState;
  world.outcome.resolutionRule = request.resolutionRule;
  world.outcome.nonGoals = request.unacceptableOutcomes;
  if (request.maintenanceCondition) world.outcome.maintenanceCondition = request.maintenanceCondition;
  else delete world.outcome.maintenanceCondition;
  world.currentReality.baselineState = request.currentReality;
  world.currentReality.constraints = request.hardConstraints;
  world.currentReality.stakeholders = request.stakeholders;
  world.currentReality.unknowns = request.materialUnknowns;
  world.currentReality.resources = [];
  world.currentReality.knownFacts = [];
  world.currentReality.staleAssumptions = [];
  const migration = previewLegacyWorldMigration({
    world,
    actorSource: { actorId: "isa-author", actorType: "user", source: `isa-interview:${request.interviewId}` },
    createdAt,
    intentReviewed: request.interpretationsReviewed,
    allocateId: (prefix) => `${prefix}_${prefix === "isa" ? artifactUuid : isaUuid()}`
  });
  const edited = structuredClone(migration.bundle);
  edited.artifact.governanceProfile = governance.selectedProfile;
  edited.problem.content.statement = request.currentProblem;
  edited.problem.content.whyItMatters = request.whyItMatters;
  edited.vision.content.experientialDescription = request.experientialVision;
  edited.vision.content.boundaries = request.unacceptableOutcomes;
  edited.goal.content.statement = request.literalGoal;
  edited.goal.content.scope = request.scopeId;
  edited.goal.content.horizon = request.horizonEndsAt ?? "Open horizon pending explicit review.";
  for (const statement of request.principles) {
    const revisionId = `iprr_${isaUuid()}`;
    edited.principles.push({
      entityType: "principle",
      entityId: `ipr_${isaUuid()}`,
      revisionId,
      schemaVersion: 1,
      createdAt,
      actorSource: { actorId: "isa-author", actorType: "user", source: `isa-interview:${request.interviewId}` },
      provenance: ["explicit ISA authoring answer"],
      content: {
        statement,
        rationale: request.whyItMatters,
        applicabilityScope: request.scopeId,
        affectedDomains: request.governance.sensitiveDomains.length > 0 ? request.governance.sensitiveDomains : ["declared effort"],
        substrateIndependent: true
      },
      componentHash: `isa-component-v1:${"0".repeat(64)}`
    });
    edited.artifact.principleRevisionIds.push(revisionId);
  }
  const sourceLeaf = edited.criteria.find((item) => item.content.atomicity.mode === "leaf" && item.content.obligationTier === "required");
  const sourcePolicy = sourceLeaf
    ? edited.verificationPolicies.find((item) => item.revisionId === sourceLeaf.content.verificationPolicyRevisionId)
    : undefined;
  const sourceTrace = sourceLeaf
    ? edited.normativeTraceEdges.find((item) => item.content.targetId === sourceLeaf.entityId)
    : undefined;
  const addProtectedLeaf = (statement: string, anti: boolean, index: number) => {
    if (!sourceLeaf || !sourcePolicy || !sourceTrace) throw new Error("authoring compiler has no valid leaf template");
    const criterion = structuredClone(sourceLeaf);
    const policy = structuredClone(sourcePolicy);
    const trace = structuredClone(sourceTrace);
    criterion.entityId = `isc_${isaUuid()}`;
    criterion.revisionId = `iscr_${isaUuid()}`;
    criterion.content.displayKey = `ISC-${edited.criteria.length + 1}`;
    criterion.content.claimRole = anti ? "anti" : "guardrail";
    criterion.content.polarity = anti ? "must_not_hold" : "must_hold";
    criterion.content.statement = statement;
    criterion.content.rationale = anti
      ? "Explicitly named unacceptable outcome from reviewed authoring."
      : "Explicitly named protected condition from reviewed authoring.";
    criterion.content.anchors = [{
      kind: "derived_claim",
      id: `authoring.${anti ? "unacceptable" : "protected"}.${index + 1}`,
      derivationRationale: anti ? "Directly derived from the unacceptable-outcomes answer." : "Directly derived from the protected-conditions answer."
    }];
    criterion.content.temporalMode = "recurring";
    criterion.content.horizon = {
      mode: "recurring",
      startsAt: createdAt,
      timezone: "UTC",
      calendar: "Gregorian",
      boundary: "closed",
      recurrenceRule: "At every material commitment and scheduled ISA review.",
      observationLatency: "At the next accepted review.",
      clockSource: "accepted review record"
    };
    criterion.content.resolutionRule = anti
      ? `Observed true when accepted review establishes the forbidden predicate occurred: ${statement}; observed false only for a fully covered review window with no occurrence; otherwise indeterminate.`
      : `Observed true when accepted review establishes the condition held: ${statement}; observed false on a complete adverse observation; otherwise indeterminate.`;
    criterion.content.adverseObservation = anti ? `Accepted evidence shows the forbidden predicate occurred: ${statement}` : `Accepted evidence shows the protected condition failed: ${statement}`;
    criterion.content.obligationTier = "required";
    criterion.content.protectedObligation = true;
    criterion.content.relationships = [];
    delete criterion.content.parentId;
    policy.entityId = `ivp_${isaUuid()}`;
    policy.revisionId = `ivpr_${isaUuid()}`;
    policy.content.criterionId = criterion.entityId;
    policy.content.criterionRevisionHash = `isa-component-v1:${"0".repeat(64)}`;
    policy.content.checks[0].checkId = `authoring-${anti ? "anti" : "guardrail"}-${index + 1}`;
    policy.content.checks[0].procedure = `Review eligible observations against: ${criterion.content.resolutionRule}`;
    policy.content.checks[0].observationCoverage = {
      required: true,
      opportunityModel: "One observation opportunity per material commitment or scheduled review.",
      expectedOpportunitiesOrDuration: "Every declared opportunity in the evaluation window.",
      observableOpportunitiesOrDuration: "Opportunities covered by accepted records.",
      monitoredPopulationOrTime: request.scopeId,
      expectedLatency: "At the next accepted review.",
      missingOrCensoredIntervalsPolicy: "Any uncovered opportunity makes non-detection partially observed.",
      lateArrivalPolicy: "Late evidence appends a new evaluation.",
      minimumCoverage: 1,
      nonDetectionConclusion: anti ? "supports_absence_with_coverage" : "none"
    };
    criterion.content.verificationPolicyRevisionId = policy.revisionId;
    trace.entityId = `ite_${isaUuid()}`;
    trace.revisionId = `iter_${isaUuid()}`;
    trace.content.targetId = criterion.entityId;
    trace.content.targetRevisionHash = `isa-component-v1:${"0".repeat(64)}`;
    edited.criteria.push(criterion);
    edited.verificationPolicies.push(policy);
    edited.normativeTraceEdges.push(trace);
    edited.artifact.criterionRevisionIds.push(criterion.revisionId);
    edited.artifact.normativeTraceEdgeRevisionIds.push(trace.revisionId);
  };
  request.protectedConditions.forEach((statement, index) => addProtectedLeaf(statement, false, index));
  request.unacceptableOutcomes.forEach((statement, index) => addProtectedLeaf(statement, true, index));
  const bundle = rehashIdealStateBundle(edited);
  const audited = auditIdealStateBundle(bundle);
  const profileDiagnostics: ISADiagnostic[] = [];
  if (governance.downgradeRefused) profileDiagnostics.push({
    severity: "warning", code: "governance_downgrade_refused", path: "governanceProfile",
    message: `Requested profile is below the derived ${governance.minimumProfile} minimum.`,
    repair: "Resolve and document the triggering facts, or complete the derived governance workflow."
  });
  if (governance.selectedProfile === "governed" && request.stakeholders.length === 0) profileDiagnostics.push({
    severity: "error", code: "governed_authoring_without_stakeholders", path: "stakeholders",
    message: "Governed authoring requires explicit affected roles and authority review.",
    repair: "Name affected roles and their decision/consent authority; do not infer consent from silence."
  });
  if (request.protectedConditions.length > 0 && !request.maintenanceCondition) profileDiagnostics.push({
    severity: "warning", code: "protected_conditions_without_maintenance", path: "maintenanceCondition",
    message: "Protected conditions were elicited but no recurring maintenance contract was authored.",
    repair: "Add a two-sided recurring or continuous guardrail before approval."
  });
  if (request.metricGamingRisks.length === 0) profileDiagnostics.push({
    severity: "advisory", code: "metric_gaming_not_reviewed", path: "metricGamingRisks",
    message: "No proxy or metric-gaming failure mode was recorded.",
    repair: "Challenge how the observable outcomes could pass while the experiential vision fails."
  });
  const diagnostics = [...audited.diagnostics, ...profileDiagnostics].sort((left, right) => left.code.localeCompare(right.code));
  const { snapshotHash: _staleSnapshotHash, ...currentStateBody } = migration.currentState;
  const currentState = sealCurrentStateSnapshot({
    ...currentStateBody,
    artifactSemanticRootHash: bundle.artifact.semanticRootHash
  });
  return {
    bundle,
    currentState,
    diagnostics,
    approvable: request.interpretationsReviewed && !diagnostics.some((item) => item.severity === "error"),
    governance,
    literalStatementIds: bundle.principalStatements.map((item) => item.entityId),
    derivedInterpretationIds: bundle.intentFacets.map((item) => item.entityId)
  };
}

export type ISAReadinessAudit = {
  ready: boolean;
  coverage: { reviewedLoadBearingFacets: number; coveredLoadBearingFacets: number; requiredCriteria: number; requiredCriteriaWithPath: number };
  fog: { active: number; dispositioned: number };
  authority: { criteriaWithAuthority: number; criteriaMissingAuthority: number; governedStakeholders: number };
  diagnostics: ISADiagnostic[];
  preflight: Array<{ code: string; question: string; evidence: string[]; severity: "challenge" | "blocker" }>;
};

/** Run deterministic coverage, fog, authority, and intent-preflight challenges. */
export function auditISAReadiness(input: unknown): ISAReadinessAudit {
  const result = auditIdealStateBundle(input);
  if (!result.bundle) return {
    ready: false,
    coverage: { reviewedLoadBearingFacets: 0, coveredLoadBearingFacets: 0, requiredCriteria: 0, requiredCriteriaWithPath: 0 },
    fog: { active: 0, dispositioned: 0 },
    authority: { criteriaWithAuthority: 0, criteriaMissingAuthority: 0, governedStakeholders: 0 },
    diagnostics: result.diagnostics,
    preflight: []
  };
  const bundle = result.bundle;
  const reviewed = bundle.intentFacets.filter((item) => item.content.reviewState === "reviewed" && item.content.materiality === "load_bearing");
  const covered = reviewed.filter((facet) => bundle.criteria.some((criterion) => criterion.content.anchors.some((anchor) => anchor.id === facet.entityId)));
  const required = bundle.criteria.filter((item) => item.content.obligationTier === "required" && item.content.atomicity.mode === "leaf");
  const pathRelations = new Set(["pursues_criterion", "protects_criterion", "monitor_for_criterion", "evidence_for_criterion"]);
  const withPath = required.filter((criterion) => bundle.normativeTraceEdges.some((edge) => edge.content.targetId === criterion.entityId && pathRelations.has(edge.content.relation)));
  const activeFog = bundle.fog.filter((item) => ["captured", "question_stated", "researchable", "blocked"].includes(item.content.disposition));
  const missingAuthority = bundle.criteria.filter((item) => item.content.authority.length === 0);
  const preflight = [
    {
      code: "tasks_can_complete_without_outcome",
      question: "How could every planned task finish while the desired state still fails?",
      evidence: required.filter((item) => !withPath.includes(item)).map((item) => item.entityId),
      severity: (required.some((item) => !withPath.includes(item)) ? "blocker" : "challenge") as "blocker" | "challenge"
    },
    {
      code: "metric_passes_vision_fails",
      question: "How could every metric or document check pass while the experiential vision fails?",
      evidence: bundle.measurementDefinitions.flatMap((item) => item.content.gamingRisks),
      severity: "challenge" as const
    },
    {
      code: "omitted_stakeholder",
      question: "Who bears cost, risk, lost options, or consent burden but is not represented?",
      evidence: bundle.stakeholders.map((item) => item.content.identityOrRole),
      severity: (bundle.artifact.governanceProfile === "governed" && bundle.stakeholders.length === 0 ? "blocker" : "challenge") as "blocker" | "challenge"
    },
    {
      code: "cheaper_reversible_probe",
      question: "What cheaper reversible observation could invalidate the plan before commitment?",
      evidence: activeFog.flatMap((item) => item.content.potentialInformationSources),
      severity: "challenge" as const
    },
    {
      code: "missing_maintenance",
      question: "Which achieved conditions decay, recur, or need monitoring after initial success?",
      evidence: bundle.criteria.filter((item) => ["recurring", "continuous_guard"].includes(item.content.temporalMode)).map((item) => item.entityId),
      severity: (bundle.criteria.some((item) => ["recurring", "continuous_guard"].includes(item.content.temporalMode)) ? "challenge" : "blocker") as "blocker" | "challenge"
    }
  ];
  return {
    ready: result.ok && !preflight.some((item) => item.severity === "blocker"),
    coverage: { reviewedLoadBearingFacets: reviewed.length, coveredLoadBearingFacets: covered.length, requiredCriteria: required.length, requiredCriteriaWithPath: withPath.length },
    fog: { active: activeFog.length, dispositioned: bundle.fog.length - activeFog.length },
    authority: { criteriaWithAuthority: bundle.criteria.length - missingAuthority.length, criteriaMissingAuthority: missingAuthority.length, governedStakeholders: bundle.stakeholders.length },
    diagnostics: result.diagnostics,
    preflight
  };
}

export const ISA_PATTERN_PACK_VERSION = "isa-patterns/1" as const;

export const isaPatternCatalog = [
  { id: "software-release-integrity", label: "Software release integrity", domainBoundary: "Versioned software delivery", assumptions: ["A deterministic build/test surface exists"], proposedRoles: ["process_integrity", "guardrail"] },
  { id: "website-launch", label: "Website launch", domainBoundary: "Public website delivery", assumptions: ["Content, design, implementation, approvals, and operations are separately reviewable"], proposedRoles: ["outcome", "authority", "guardrail"] },
  { id: "recurring-operations", label: "Recurring operations", domainBoundary: "Repeated physical or service operation", assumptions: ["Opportunities and observation coverage can be counted"], proposedRoles: ["outcome", "guardrail"] },
  { id: "research-decision", label: "Research decision", domainBoundary: "Decision informed by empirical/model analysis", assumptions: ["The decision and validity boundary can be frozen"], proposedRoles: ["epistemic", "model_quality", "authority"] }
] as const;

/** Return a versioned, review-needed proposal; patterns never mutate or approve an ISA. */
export function proposeISAPattern(patternId: string, artifactId: string): Record<string, unknown> {
  const pattern = isaPatternCatalog.find((item) => item.id === patternId);
  if (!pattern) throw new Error(`unknown ISA pattern: ${patternId}`);
  return {
    contractVersion: ISA_PATTERN_PACK_VERSION,
    artifactId,
    pattern,
    lifecycle: "review_needed",
    proposedOperations: pattern.proposedRoles.map((claimRole) => ({ operation: "propose_criterion", claimRole, approvalState: "unreviewed" })),
    warning: "Pattern fields, authorities, thresholds, and applicability require explicit review and create ordinary candidate revisions only."
  };
}
