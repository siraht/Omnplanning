import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { IdealStateBundle, IdealStateCriterionRevision, VerificationPolicyRevision } from "../src/isa/domain.js";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { validISABundle } from "../tests/helpers/isaFixture.js";

const at = "2026-07-23T12:00:00.000Z";
const actorSource = { actorId: "fixture-author", actorType: "system" as const, source: "deterministic ISA fixture generator" };
const componentHash = `isa-component-v1:${"0".repeat(64)}`;

function uuid(number: number): string {
  const value = number.toString(16).padStart(12, "0");
  return `${value.slice(4)}-${value.slice(8)}-4${value.slice(9)}-8${value.slice(9)}-${value}`;
}

function id(prefix: string, number: number): string {
  return `${prefix}_${uuid(number)}`;
}

function addTrace(bundle: IdealStateBundle, target: IdealStateCriterionRevision, number: number): void {
  const trace = structuredClone(bundle.normativeTraceEdges[0]);
  trace.entityId = id("ite", number);
  trace.revisionId = id("iter", number + 1);
  trace.content.targetId = target.entityId;
  trace.content.targetRevisionHash = componentHash;
  trace.componentHash = componentHash;
  bundle.normativeTraceEdges.push(trace);
  bundle.artifact.normativeTraceEdgeRevisionIds.push(trace.revisionId);
}

function addLeaf(
  bundle: IdealStateBundle,
  number: number,
  displayKey: string,
  criterionChanges: Partial<IdealStateCriterionRevision["content"]>,
  checkChanges: Partial<VerificationPolicyRevision["content"]["checks"][number]> = {}
): IdealStateCriterionRevision {
  const criterion = structuredClone(bundle.criteria[0]);
  const policy = structuredClone(bundle.verificationPolicies[0]);
  criterion.entityId = id("isc", number);
  criterion.revisionId = id("iscr", number + 1);
  criterion.content.displayKey = displayKey;
  criterion.content.verificationPolicyRevisionId = id("ivpr", number + 3);
  criterion.content = { ...criterion.content, ...criterionChanges };
  criterion.componentHash = componentHash;
  policy.entityId = id("ivp", number + 2);
  policy.revisionId = id("ivpr", number + 3);
  policy.content.criterionId = criterion.entityId;
  policy.content.criterionRevisionHash = componentHash;
  policy.content.checks = [{ ...policy.content.checks[0], ...checkChanges }];
  policy.componentHash = componentHash;
  bundle.criteria.push(criterion);
  bundle.verificationPolicies.push(policy);
  bundle.artifact.criterionRevisionIds.push(criterion.revisionId);
  addTrace(bundle, criterion, number + 4);
  return criterion;
}

function addContainer(
  bundle: IdealStateBundle,
  number: number,
  displayKey: string,
  tier: "required" | "target" | "stretch",
  operator: "all" | "any" | "at_least"
): IdealStateCriterionRevision {
  const container = structuredClone(bundle.criteria[0]);
  container.entityId = id("isc", number);
  container.revisionId = id("iscr", number + 1);
  container.content.displayKey = displayKey;
  container.content.statement = `${displayKey} groups explicitly composed alternative or shared conditions.`;
  container.content.rationale = "The container makes composition inspectable without pretending to carry evidence.";
  container.content.obligationTier = tier;
  container.content.atomicity = { mode: "container", probes: [] };
  delete container.content.verificationPolicyRevisionId;
  container.content.compositionPolicy = operator === "at_least" ? { operator, threshold: 1 } : { operator };
  container.content.protectedObligation = false;
  container.componentHash = componentHash;
  bundle.criteria.push(container);
  bundle.artifact.criterionRevisionIds.push(container.revisionId);
  addTrace(bundle, container, number + 2);
  return container;
}

function addMeasurement(bundle: IdealStateBundle, number: number, label: string, unit: string) {
  const measurement = {
    entityType: "measurement_definition" as const,
    entityId: id("imd", number),
    revisionId: id("imdr", number + 1),
    schemaVersion: 1 as const,
    createdAt: at,
    actorSource,
    provenance: ["synthetic analytic fixture"],
    content: {
      label,
      purpose: `Evaluate ${label} under a frozen operational definition.`,
      estimandOrQuantity: label,
      population: "All declared units in the fixture scope.",
      inclusionRules: ["Records available by the frozen cutoff."],
      exclusionRules: ["Test, duplicate, and revoked records."],
      samplingFrame: "The complete declared operational ledger for the evaluation window.",
      unit,
      scale: "ratio",
      direction: "lower_better" as const,
      validRange: [0, 100000] as [number, number],
      timezone: "UTC",
      clock: "monotonic runtime plus synchronized UTC event time",
      window: "Frozen criterion evaluation window.",
      aggregation: "Predeclared arithmetic mean and stated percentile when required.",
      roundingRule: "Round only display values; compare unrounded values.",
      dataSource: "Accepted fixture observations.",
      missingDataTreatment: "Missing required records produce indeterminate status.",
      outlierPolicy: "Retain valid extremes; correct only provenance-backed data errors.",
      qualityGates: ["Complete provenance", "Frozen information cutoff"],
      calculationId: `fixture.${label.toLowerCase().replaceAll(" ", "_")}.v1`,
      proxyLimitations: ["Synthetic records do not establish real-world validity."],
      gamingRisks: ["Optimizing the metric could sacrifice an unmeasured protected condition."],
      compatibility: "Breaking semantic changes require a new revision.",
      unitConversionProvenance: [],
      normative: true
    },
    componentHash
  };
  bundle.measurementDefinitions.push(measurement);
  bundle.artifact.normativeMeasurementDefinitionRevisionIds.push(measurement.revisionId);
  return measurement;
}

function softwareFixture(): IdealStateBundle {
  const bundle = validISABundle();
  bundle.artifact.title = "Trustworthy prediction and planning suite";
  bundle.artifact.scopeType = "system";
  bundle.artifact.scopeId = "system.omn-suite";
  bundle.artifact.governanceProfile = "standard";
  bundle.problem.content.statement = "A sophisticated suite can optimize the wrong target or overclaim uncertain output.";
  bundle.vision.content.experientialDescription = "A user can inspect why every plan and prediction exists and what evidence would refute it.";
  bundle.goal.content.statement = "Ship an independently installable planning and prediction suite with explicit semantic boundaries.";
  bundle.criteria[0].content.statement = "All frozen public contracts pass deterministic cross-runtime conformance probes.";
  bundle.criteria[0].content.claimRole = "process_integrity";
  return rehashIdealStateBundle(bundle);
}

function physicalOperationsFixture(): IdealStateBundle {
  const bundle = validISABundle();
  bundle.artifact.title = "Cold-plunge refill redesign";
  bundle.artifact.scopeId = "project.cold-plunge-refill";
  bundle.artifact.governanceProfile = "standard";
  const duration = addMeasurement(bundle, 100, "Closing refill duration", "minutes");
  bundle.criteria[0].content.statement = "The complete nightly refill process takes no more than 25 minutes.";
  bundle.criteria[0].content.claimRole = "outcome";
  bundle.criteria[0].content.temporalMode = "recurring";
  bundle.criteria[0].content.horizon = {
    mode: "recurring",
    startsAt: at,
    timezone: "UTC",
    calendar: "Gregorian",
    boundary: "closed",
    recurrenceRule: "Every closing shift for 30 consecutive observed operating days.",
    observationLatency: "One closing shift",
    clockSource: "calibrated shift timer"
  };
  bundle.verificationPolicies[0].content.checks[0] = {
    ...bundle.verificationPolicies[0].content.checks[0],
    type: "quantitative_threshold",
    measurementDefinitionRevisionId: duration.revisionId,
    threshold: { operator: "lte", values: [25], unit: "minutes" },
    procedure: "Time each complete refill from drain start through sanitation sign-off.",
    evaluationMode: "review_required"
  };
  const guardrail = addLeaf(bundle, 120, "ISC-2", {
    claimRole: "guardrail",
    temporalMode: "continuous_guard",
    scopeRole: "bridge",
    statement: "The approved sanitation procedure remains complete during every refill route.",
    rationale: "Closing-time improvement cannot bypass sanitation.",
    polarity: "must_hold",
    obligationTier: "required",
    protectedObligation: true,
    horizon: {
      mode: "continuous_guard",
      startsAt: at,
      endsAt: "2027-07-23T12:00:00.000Z",
      timezone: "UTC",
      calendar: "Gregorian",
      boundary: "closed",
      observationLatency: "One closing shift",
      clockSource: "accepted sanitation log timestamps"
    }
  }, {
    type: "document_or_artifact_review",
    procedure: "Review complete sanitation records and monitoring gaps for every observed refill.",
    observationCoverage: {
      required: true,
      opportunityModel: "One sanitation opportunity per refill event.",
      expectedOpportunitiesOrDuration: "All recorded refill events in the window.",
      observableOpportunitiesOrDuration: "Refills with an operational sanitation monitor.",
      monitoredPopulationOrTime: "Every plunge refill in the business space.",
      detectionSensitivity: 0.99,
      expectedLatency: "One closing shift",
      missingOrCensoredIntervalsPolicy: "Any monitoring gap makes the affected window partially observed.",
      lateArrivalPolicy: "Late records append a reevaluation; they do not rewrite prior knowledge.",
      minimumCoverage: 1,
      nonDetectionConclusion: "supports_absence_with_coverage"
    },
    evaluationMode: "review_required"
  });
  const alternative = addContainer(bundle, 140, "ISC-3", "target", "any");
  const caster = addLeaf(bundle, 150, "ISC-4", {
    parentId: alternative.entityId,
    obligationTier: "target",
    statement: "A purchased refill manifold fits the measured plumbing and operating envelope.",
    applicability: {
      kind: "conditional",
      languageVersion: "isa-applicability/1",
      expression: { op: "eq", path: "route.id", value: "route.buy-manifold" },
      activationEventRequired: true,
      protectedObligationBypassReviewed: true
    }
  });
  const diy = addLeaf(bundle, 170, "ISC-5", {
    parentId: alternative.entityId,
    obligationTier: "target",
    statement: "A reversible DIY manifold prototype fits the measured plumbing and operating envelope.",
    applicability: {
      kind: "conditional",
      languageVersion: "isa-applicability/1",
      expression: { op: "eq", path: "route.id", value: "route.diy-manifold" },
      activationEventRequired: true,
      protectedObligationBypassReviewed: true
    }
  });
  addLeaf(bundle, 190, "ISC-6", {
    obligationTier: "stretch",
    statement: "The selected refill route reduces median closing labor by at least 35 minutes.",
    rationale: "This upside is valuable but cannot weaken the required duration and sanitation minimums."
  });
  void guardrail;
  void caster;
  void diy;
  return rehashIdealStateBundle(bundle);
}

function researchDecisionFixture(): IdealStateBundle {
  const bundle = validISABundle();
  bundle.artifact.title = "Leakage-safe model selection research decision";
  bundle.artifact.scopeId = "project.model-research-decision";
  bundle.artifact.governanceProfile = "standard";
  const brier = addMeasurement(bundle, 220, "Blocked-time Brier score", "score");
  bundle.criteria[0].content.claimRole = "model_quality";
  bundle.criteria[0].content.statement = "The candidate forecast model improves blocked-time Brier score over the frozen baseline by at least 0.02.";
  bundle.criteria[0].content.resolutionRule = "Observed true only from the preregistered blocked-time cohort and complete fixed-sample protocol; false when the complete interval excludes the margin; otherwise indeterminate.";
  bundle.verificationPolicies[0].content.checks[0] = {
    ...bundle.verificationPolicies[0].content.checks[0],
    type: "statistical_model_evaluation",
    measurementDefinitionRevisionId: brier.revisionId,
    procedure: "Run the preregistered leakage-safe blocked-time comparison once on the frozen cohort.",
    statisticalProtocol: {
      framework: "frequentist",
      profile: "fixed_sample/1",
      estimand: "Mean paired Brier-score difference on the frozen future-time cohort.",
      uncertaintyOutput: "95% paired bootstrap interval with practical effect size.",
      errorOrLossCriterion: "One-sided alpha 0.025 and minimum practical improvement 0.02.",
      minimumEffectiveInformation: "At least 200 independently resolved forecast targets across four time blocks.",
      stoppingRule: "Evaluate once after the frozen sample is complete.",
      multiplicityProfile: "holm/1",
      missingnessProfile: "complete_case_assumption/1 with bounds_mnar/1 sensitivity",
      dependenceTreatment: "Cluster bootstrap by resolution period.",
      robustnessAndSensitivity: ["Alternative block boundaries", "MNAR bounds", "baseline specification"],
      distributionShiftProfile: "temporal_holdout/1",
      preregistered: true
    },
    evaluationMode: "review_required"
  };
  bundle.assumptions.push({
    entityType: "assumption",
    entityId: id("ias", 240),
    revisionId: id("iasr", 241),
    schemaVersion: 1,
    createdAt: at,
    actorSource,
    provenance: ["research protocol review"],
    content: {
      label: "Temporal cohort represents intended use",
      statement: "The frozen future-time cohort is informative for the named deployment context.",
      semanticScope: "Model-quality comparison only.",
      origin: "Research design review.",
      use: "measurement",
      reviewState: "accepted_provisional",
      adverseEvidenceOrReviewMethod: "Distribution-shift diagnostics and use-context review.",
      evidenceIds: [],
      owner: "research lead",
      affectedEntityIds: [bundle.criteria[0].entityId],
      normative: true
    },
    componentHash
  });
  bundle.artifact.normativeAssumptionRevisionIds.push(bundle.assumptions[0].revisionId);
  return rehashIdealStateBundle(bundle);
}

function lifeDirectionFixture(): IdealStateBundle {
  const bundle = validISABundle();
  bundle.artifact.title = "Sustainable long-horizon creative life direction";
  bundle.artifact.scopeType = "life_direction";
  bundle.artifact.scopeId = "life-direction.creative-sustainability";
  bundle.artifact.governanceProfile = "governed";
  bundle.artifact.sensitivity = "restricted";
  bundle.criteria[0].content.statement = "The principal reports that creative work remains meaningful and sustainable in the current life season.";
  bundle.criteria[0].content.resolutionRule = "The principal's reviewed rubric report can observe true or false; absence of a current report is indeterminate and no proxy can overrule it.";
  bundle.verificationPolicies[0].content.checks[0] = {
    ...bundle.verificationPolicies[0].content.checks[0],
    type: "human_experience_rubric",
    procedure: "The principal completes the versioned meaning-and-sustainability rubric after a reflection interval.",
    evaluatorCapabilityId: "principal-experience-rubric/1",
    evaluatorAuthority: [{ authorityId: "authority.principal", role: "principal", scope: "own lived experience", adjudicationMode: "self_attestation" }],
    evaluationMode: "review_required",
    incompleteResultPolicy: "indeterminate"
  };
  bundle.stakeholders.push({
    entityType: "stakeholder",
    entityId: id("ist", 260),
    revisionId: id("istr", 261),
    schemaVersion: 1,
    createdAt: at,
    actorSource,
    provenance: ["explicit affected-role review"],
    content: {
      identityOrRole: "Household member affected by time and financial commitments",
      affectedAreas: ["shared time", "shared financial commitments"],
      decisionAuthority: ["consent for shared commitments"],
      consentRequirement: "explicit_consent",
      recognizedAuthorityScope: "Shared commitments only; not the principal's private experience.",
      approvalEvidenceContract: "Current explicit agreement to the specific shared commitment.",
      approvalExpiryOrRevocationRule: "Withdrawal applies on ingestion and blocks new affected action.",
      tensionIds: [],
      reviewTrigger: "New material commitment, life-season change, or consent withdrawal.",
      sensitivity: "restricted"
    },
    componentHash
  });
  bundle.artifact.stakeholderRevisionIds.push(bundle.stakeholders[0].revisionId);
  addLeaf(bundle, 280, "ISC-2", {
    claimRole: "guardrail",
    temporalMode: "recurring",
    scopeRole: "bridge",
    obligationTier: "required",
    protectedObligation: true,
    statement: "Every new shared time or financial commitment has current affected-person consent.",
    rationale: "Creative pursuit cannot override another person's authority over shared commitments.",
    horizon: {
      mode: "recurring",
      startsAt: at,
      timezone: "UTC",
      calendar: "Gregorian",
      boundary: "closed",
      recurrenceRule: "At each new shared commitment and quarterly review.",
      observationLatency: "Before commitment",
      clockSource: "accepted agreement record time"
    }
  }, {
    type: "external_authority_approval",
    procedure: "The affected person reviews the exact commitment and records current approval or refusal.",
    evaluatorCapabilityId: "affected-person-approval/1",
    evaluatorAuthority: [{ authorityId: "authority.affected-person", role: "stakeholder", scope: "shared commitment", adjudicationMode: "explicit_approval" }],
    evaluationMode: "external_approval_required"
  });
  addLeaf(bundle, 300, "ISC-3", {
    claimRole: "antecedent",
    obligationTier: "target",
    statement: "The principal has at least two protected creative sessions in a typical week.",
    rationale: "This is a chosen supporting practice, not proof of meaningful experience."
  });
  addLeaf(bundle, 320, "ISC-4", {
    claimRole: "antecedent",
    obligationTier: "stretch",
    statement: "The principal completes one optional public creative release per quarter.",
    rationale: "Public release is optional upside and cannot offset sustainability or consent failures."
  });
  bundle.fog.push({
    entityType: "fog",
    entityId: id("ifg", 340),
    revisionId: id("ifgr", 341),
    schemaVersion: 1,
    createdAt: at,
    actorSource,
    provenance: ["principal review"],
    content: {
      question: "Which creative medium should receive the largest share of the next life season?",
      whyItMatters: "The choice affects practice design but not the protected conditions.",
      imprecisionReason: "Future energy, collaborators, and learning remain genuinely uncertain.",
      affectedVisionIds: [bundle.vision.entityId],
      affectedCriterionIds: [],
      affectedDecisionIds: ["decision.next-season-medium"],
      affectedRouteIds: [],
      potentialInformationSources: ["bounded experiments", "principal reflection"],
      decisionImpact: {
        materiality: "medium",
        provenance: "Principal qualitative assessment; no compatible numeric decision model exists.",
        thresholdEffects: ["Could change the next-season practice route."]
      },
      researchBudget: "Two reversible four-week trials.",
      stopRule: "Choose provisionally after two trials or when the season begins.",
      owner: "principal",
      reviewTrigger: "Life-season review.",
      disposition: "accepted_residual_uncertainty",
      resultingReference: "decision.next-season-medium",
      dispositionRationale: "The life direction can remain approved while this seasonal choice stays open.",
      inScope: true
    },
    componentHash
  });
  bundle.artifact.fogRevisionIds.push(bundle.fog[0].revisionId);
  return rehashIdealStateBundle(bundle);
}

const fixtures = {
  "software-suite.json": softwareFixture(),
  "physical-operations.json": physicalOperationsFixture(),
  "research-decision.json": researchDecisionFixture(),
  "life-direction.json": lifeDirectionFixture()
};
const directory = resolve("examples/isa");
const serialized = Object.fromEntries(Object.entries(fixtures).map(([name, value]) => [name, `${JSON.stringify(value, null, 2)}\n`]));

if (process.argv.includes("--check")) {
  const stale = Object.entries(serialized).filter(([name, value]) => {
    try {
      return readFileSync(resolve(directory, name), "utf8") !== value;
    } catch {
      return true;
    }
  });
  if (stale.length > 0) {
    process.stderr.write(`ISA fixtures are stale: ${stale.map(([name]) => name).join(", ")}\n`);
    process.exitCode = 1;
  } else process.stdout.write("Generated ISA analytic fixtures are current.\n");
} else {
  mkdirSync(directory, { recursive: true });
  for (const [name, value] of Object.entries(serialized)) writeFileSync(resolve(directory, name), value);
  process.stdout.write(`Wrote ${Object.keys(serialized).length} ISA analytic fixtures.\n`);
}
