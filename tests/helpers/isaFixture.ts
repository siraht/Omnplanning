import type { IdealStateBundle } from "../../src/isa/domain.js";

const actorSource = { actorId: "actor-owner", actorType: "user" as const, source: "test fixture" };
const at = "2026-07-23T12:00:00.000Z";
const component = (letter: string) => `isa-component-v1:${letter.repeat(64)}`;

/** Build the smallest fully linked approved ISA aggregate for semantic tests. */
export function validISABundle(): IdealStateBundle {
  const principalId = "ips_11111111-1111-4111-8111-111111111111";
  const principalRevisionId = "ipsr_11111111-1111-4111-8111-111111111112";
  const facetId = "ifc_22222222-2222-4222-8222-222222222222";
  const facetRevisionId = "ifcr_22222222-2222-4222-8222-222222222223";
  const criterionId = "isc_33333333-3333-4333-8333-333333333333";
  const criterionRevisionId = "iscr_33333333-3333-4333-8333-333333333334";
  const policyId = "ivp_44444444-4444-4444-8444-444444444444";
  const policyRevisionId = "ivpr_44444444-4444-4444-8444-444444444445";
  const traceId = "ite_55555555-5555-4555-8555-555555555555";
  const traceRevisionId = "iter_55555555-5555-4555-8555-555555555556";
  return {
    artifact: {
      id: "isa_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      schemaVersion: 1,
      version: 1,
      revisionId: "isar_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab",
      scopeType: "project",
      scopeId: "project.test",
      title: "A small testable ideal state",
      governanceProfile: "essential",
      problemRevisionId: "ipbr_12121212-1212-4212-8212-121212121212",
      visionRevisionId: "ivsr_13131313-1313-4313-8313-131313131313",
      goalRevisionId: "iglr_14141414-1414-4414-8414-141414141414",
      principalStatementRevisionIds: [principalRevisionId],
      intentFacetRevisionIds: [facetRevisionId],
      stakeholderRevisionIds: [],
      stakeholderTensionRevisionIds: [],
      principleRevisionIds: [],
      constraintRevisionIds: [],
      outOfScopeRevisionIds: [],
      criterionRevisionIds: [criterionRevisionId],
      fogRevisionIds: [],
      normativeAssumptionRevisionIds: [],
      normativeMeasurementDefinitionRevisionIds: [],
      dependencyRevisionIds: [],
      ownedHierarchyMembershipRevisionIds: [],
      normativeTraceEdgeRevisionIds: [traceRevisionId],
      reviewCadence: "Review at delivery and after material intent change.",
      sensitivity: "internal",
      retentionPolicy: "Retain approved versions and append-only decisions until explicit artifact deletion.",
      createdAt: at,
      approvedAt: at,
      actorSource,
      semanticRootHash: `isa-sem-v1:${"e".repeat(64)}`,
      manifestEnvelopeHash: `isa-env-v1:${"f".repeat(64)}`
    },
    principalStatements: [{
      entityType: "principal_statement",
      entityId: principalId,
      revisionId: principalRevisionId,
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        verbatimText: "I need the shipped result to satisfy its accepted contract.",
        speakerOrSource: "artifact owner",
        authorityScope: "project delivery intent",
        capturedAt: at,
        consent: "implicit_for_self",
        sensitivity: "internal",
        clarificationOfIds: [],
        supersedesIds: []
      },
      componentHash: component("a")
    }],
    intentFacets: [{
      entityType: "intent_facet",
      entityId: facetId,
      revisionId: facetRevisionId,
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        label: "Accepted contract is satisfied",
        surface: "goal",
        sourceStatementIds: [principalId],
        sourceSpans: [{ statementId: principalId, start: 0, end: 63 }],
        derivationType: "direct_restatement",
        rationale: "This is the load-bearing desired outcome.",
        materiality: "load_bearing",
        reviewState: "reviewed"
      },
      componentHash: component("b")
    }],
    problem: {
      entityType: "problem",
      entityId: "ipb_12121212-1212-4212-8212-121212121211",
      revisionId: "ipbr_12121212-1212-4212-8212-121212121212",
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        statement: "Delivery can be declared complete without durable contract evidence.",
        whyItMatters: "Activity must not be confused with the desired result.",
        sourceStatementIds: [principalId]
      },
      componentHash: component("1")
    },
    vision: {
      entityType: "vision",
      entityId: "ivs_13131313-1313-4313-8313-131313131312",
      revisionId: "ivsr_13131313-1313-4313-8313-131313131313",
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        experientialDescription: "The owner can inspect why delivery is accepted and resume from durable evidence.",
        boundaries: ["No task checkbox substitutes for outcome evidence."],
        sourceStatementIds: [principalId]
      },
      componentHash: component("2")
    },
    goal: {
      entityType: "goal",
      entityId: "igl_14141414-1414-4414-8414-141414141413",
      revisionId: "iglr_14141414-1414-4414-8414-141414141414",
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        statement: "Ship a deliverable that satisfies the accepted contract.",
        scope: "The declared project deliverable.",
        horizon: "By 2026-08-23T12:00:00.000Z.",
        sourceStatementIds: [principalId]
      },
      componentHash: component("3")
    },
    stakeholders: [],
    stakeholderTensions: [],
    principles: [],
    constraints: [],
    outOfScope: [],
    assumptions: [],
    measurementDefinitions: [],
    criteria: [{
      entityType: "criterion",
      entityId: criterionId,
      revisionId: criterionRevisionId,
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        displayKey: "ISC-1",
        claimRole: "outcome",
        temporalMode: "deadline",
        scopeRole: "local",
        polarity: "must_hold",
        statement: "The accepted delivery contract passes its declared deterministic probe.",
        rationale: "Delivery is not complete without contract conformance.",
        anchors: [{ kind: "intent_facet", id: facetId }],
        scope: "The versioned project deliverable in the declared test environment.",
        horizon: {
          mode: "deadline",
          endsAt: "2026-08-23T12:00:00.000Z",
          timezone: "UTC",
          calendar: "Gregorian",
          boundary: "closed",
          clockSource: "system UTC synchronized before evaluation"
        },
        applicability: { kind: "unconditional" },
        resolutionRule: "Observed true only when the version-pinned contract probe exits zero; false when it produces a complete failing assertion; otherwise indeterminate.",
        adverseObservation: "The complete version-pinned probe reports a contract mismatch.",
        verificationPolicyRevisionId: policyRevisionId,
        authority: [{ authorityId: "authority.owner", role: "principal", scope: "project delivery", adjudicationMode: "explicit_approval" }],
        obligationTier: "required",
        atomicity: { mode: "leaf", probes: [{ probeId: "contract-probe", predicate: "version-pinned contract probe exits zero", canFailIndependently: true }] },
        relationships: [],
        lifecycleState: "active",
        createdInVersion: 1,
        splitFrom: [],
        mergedFrom: [],
        protectedObligation: false
      },
      componentHash: component("c")
    }],
    verificationPolicies: [{
      entityType: "verification_policy",
      entityId: policyId,
      revisionId: policyRevisionId,
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        criterionId,
        criterionRevisionHash: component("c"),
        owningArtifactVersion: 1,
        checks: [{
          checkId: "contract-probe",
          type: "deterministic_assertion",
          procedure: "Run the version-pinned contract probe in the declared local environment.",
          scope: "Accepted deliverable and declared test environment.",
          samplingFrame: "All assertions in the version-pinned deterministic probe.",
          evaluationWindow: "One complete run after build and before approval.",
          observationCoverage: {
            required: false,
            missingOrCensoredIntervalsPolicy: "Not applicable to a finite deterministic probe.",
            lateArrivalPolicy: "A later run creates a new evaluation.",
            nonDetectionConclusion: "none"
          },
          requiredEvidenceRoles: ["resolves"],
          minimumQuality: "Complete stdout/stderr, exit status, code revision, and environment identity.",
          evaluatorCapabilityId: "deterministic-contract-probe/1",
          evaluatorAuthority: [{ authorityId: "authority.owner", role: "principal", scope: "project delivery", adjudicationMode: "explicit_approval" }],
          independenceRequirement: "Probe implementation is reviewed separately from the result under test.",
          freshnessPolicy: "Result applies only to the exact code and contract revisions.",
          missingDataPolicy: "Missing output or interruption is indeterminate.",
          disputedResultPolicy: "Retain disputed and require authorized review.",
          falsePositiveRisk: "Probe omits a contract surface.",
          falseNegativeRisk: "Environment defect causes a non-product failure.",
          metricGamingRisk: "A narrow probe passes while user-visible behavior remains broken.",
          evaluationMode: "preapproved_automatic",
          computationalBudget: { wallClockMs: 30000 },
          incompleteResultPolicy: "indeterminate"
        }],
        combiner: { operator: "all" },
        conflictRule: "Conflicting complete runs are disputed until environment and revision identity are reconciled.",
        policyEffectiveAt: at
      },
      componentHash: component("d")
    }],
    fog: [],
    normativeTraceEdges: [{
      entityType: "trace_edge",
      entityId: traceId,
      revisionId: traceRevisionId,
      schemaVersion: 1,
      createdAt: at,
      actorSource,
      provenance: [],
      content: {
        sourceId: principalId,
        sourceRevisionHash: component("a"),
        targetId: criterionId,
        targetRevisionHash: component("c"),
        relation: "derived_from_statement",
        lifecycle: "approved",
        authoringSource: "human",
        validFrom: at,
        causalAssumptionIds: []
      },
      componentHash: component("e")
    }]
  };
}
