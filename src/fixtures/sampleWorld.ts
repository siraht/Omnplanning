import { CURRENT_SCHEMA_VERSION, type PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";

const now = "2026-05-12T12:00:00.000Z";
const actorSource = { actorId: "local-user", actorType: "user" as const, source: "sample-fixture" };

export function buildSampleWorld(): PlanningWorld {
  const base = { schemaVersion: 1 as const, createdAt: now, actorSource, provenance: ["sample"] };
  const outcome = {
    ...base,
    id: "outcome-business-launch",
    targetOutcome: "Launch a profitable solo consulting offer in 90 days",
    successCriteria: ["first paid customer", "offer page published", "delivery workflow tested"],
    nonGoals: ["raise venture funding"],
    resolutionRule: "Resolved by signed payment record and delivered first engagement.",
    maintenanceCondition: "Can sustain delivery under 25 hours per week.",
    minimumAcceptableResult: "One qualified pilot customer with a signed scope."
  };
  const caseRecord = {
    ...base,
    id: "case-001",
    userGoal: outcome.targetOutcome,
    horizon: { label: "90 days", startsAt: now, endsAt: "2026-08-10T12:00:00.000Z" },
    domainTags: ["business"],
    privacyTags: ["local_only"],
    status: "draft" as const
  };
  const probabilityAssessment = {
    ...base,
    id: "pa-bootstrap-outcome",
    eventDefinition: "At least one paid consulting customer by the 90-day horizon under the bootstrap outreach route.",
    targetEstimand: "interventional" as const,
    horizon: caseRecord.horizon,
    policyContext: "bootstrap outreach policy",
    modelClass: "heuristic phase-0 planning model",
    assumptionSet: ["10 targeted conversations per week", "offer remains in consulting scope"],
    evidenceBasis: ["user-stated network access"],
    valueMode: "unquantified" as const,
    qualitativeStatus: "insufficient_history" as const,
    priorSourceType: "heuristic" as const,
    calibrationScope: { status: "insufficient_history" as const },
    uncertaintyStatus: "wide" as const,
    semantics: "route_outcome_under_policy" as const
  };
  const route = {
    ...base,
    id: "route-bootstrap",
    outcomeContractId: outcome.id,
    pathNarrative: "Start with direct outreach and a narrow paid pilot offer.",
    interventionPolicy: "Run weekly outreach, validate pain, sell one pilot, then refine delivery.",
    outcomeProbabilityAssessment: probabilityAssessment,
    routeChoiceWeight: { choiceSetId: "primary-route-choice", weight: 1, rationale: "Only route in sparse Phase 0 sample." },
    portfolioAllocationWeights: {
      weekly_attention: { resourceBudgetId: "weekly_attention", weight: 0.7, rationale: "Most attention goes to customer discovery." }
    },
    utility: {
      utilityFunctionId: "business-launch-v1",
      scale: "0-100",
      direction: "maximize" as const,
      transform: "weighted additive after confirming user weights",
      expectedUtility: 62,
      terms: [
        { id: "revenue", label: "Revenue learning", weight: 0.45, unit: "utility points", defaulted: true },
        { id: "optionality", label: "Future optionality", weight: 0.35, unit: "utility points", defaulted: true }
      ]
    },
    downsideExposure: 14,
    regret: 8,
    robustness: "not_established" as const,
    valueOfInformation: 9,
    leadingIndicators: ["reply rate", "qualified calls booked"],
    decisionTriggers: ["less than 2 qualified calls after 3 weeks"]
  };
  const graph = {
    nodes: [
      { id: "node-outcome", layer: "strategic" as const, type: "outcome" as const, label: "90-day launch", status: "known" as const, payloadRef: outcome.id },
      { id: "node-route", layer: "strategic" as const, type: "route" as const, label: "Bootstrap outreach", status: "assumed" as const, payloadRef: route.id },
      { id: "node-task-1", layer: "operational" as const, type: "task" as const, label: "List 30 qualified prospects", status: "unknown" as const },
      { id: "node-evidence-1", layer: "epistemic" as const, type: "evidence" as const, label: "Prospect response data", status: "unknown" as const }
    ],
    edges: [
      { id: "edge-route-targets", fromNodeId: "node-route", toNodeId: "node-outcome", type: "targets" as const, mechanismAssumptions: [] },
      { id: "edge-task-supports", fromNodeId: "node-task-1", toNodeId: "node-route", type: "supports" as const, strength: "strong" as const, confidence: "medium" as const, mechanismAssumptions: [] },
      { id: "edge-evidence-affects", fromNodeId: "node-evidence-1", toNodeId: "node-route", type: "affects" as const, strength: "moderate" as const, confidence: "medium" as const, mechanismAssumptions: [] }
    ]
  };
  const worldWithoutVersions = {
    ...base,
    id: "world-001",
    case: caseRecord,
    utilityPreferences: {},
    outcome,
    currentReality: {
      ...base,
      id: "reality-001",
      baselineState: "User has a broad consulting goal and early network access.",
      resources: ["10 hours per week", "existing professional network"],
      constraints: ["no paid ads until offer clarity"],
      stakeholders: ["user"],
      knownFacts: ["90-day horizon"],
      unknowns: ["conversion rate", "offer price"],
      staleAssumptions: []
    },
    graph,
    scenarioSpec: {
      ...base,
      id: "scenario-001",
      queryType: "decision" as const,
      referencePolicy: "continue undefined exploration",
      interventionPolicies: [route.interventionPolicy],
      variables: ["qualified conversations", "pilot revenue", "weekly capacity"],
      scenarioEvents: [
        {
          id: "event-paid-customer",
          label: "Paid customer by horizon",
          semantics: "overlapping" as const,
          probabilityAssessmentId: probabilityAssessment.id,
          resolutionRule: outcome.resolutionRule
        }
      ],
      resolutionScoringContract: "Brier scoring only after comparable resolved route-outcome cases exist."
    },
    routes: [route],
    tasks: graph.nodes.filter((node) => node.type === "task"),
    decisions: [],
    evidence: [],
    reinterviewQueue: [],
    monitoring: {
      ...base,
      id: "monitoring-001",
      tripwires: ["No qualified calls after 3 weeks"],
      reinterviewCadence: "weekly",
      driftMetrics: ["reply rate", "calls booked"],
      stopLosses: ["Pause outreach script if negative replies exceed useful feedback."],
      checks: [],
      notificationPreferences: { onLaunchDigest: true, osNotifications: false, highUrgencyOnly: true }
    },
    planVersions: [],
    computationRuns: []
  };
  return {
    ...worldWithoutVersions,
    planVersions: [
      {
        ...base,
        id: "version-001",
        caseId: caseRecord.id,
        trigger: "initial_compile" as const,
        snapshotHash: hashJson(worldWithoutVersions),
        ledgerSequence: 0,
        ledgerHash: hashJson([]),
        changeSummary: "Initial sparse sample plan.",
        tags: ["sample"]
      }
    ]
  };
}
