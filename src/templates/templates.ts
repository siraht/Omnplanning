import { randomUUID } from "node:crypto";
import { CURRENT_SCHEMA_VERSION, type PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";

export type TemplateId = "business_launch" | "skill_acquisition" | "decision_evaluation" | "debt_payoff";
type ActorSource = {
  actorId: string;
  actorType: "user" | "system" | "ai" | "import" | "engine";
  source: string;
};

export const templateCatalog = [
  {
    id: "business_launch",
    name: "Business launch",
    focusAreas: ["offer", "market evidence", "runway", "sales channel", "delivery capacity"],
    routeLabel: "Validate and launch",
    routeNarrative: "Clarify the offer, validate demand, secure a paid pilot, then establish sustainable delivery.",
    policy: "Run bounded validation before scaling commitments.",
    indicators: ["qualified conversations", "paid pilot", "delivery capacity"]
  },
  {
    id: "skill_acquisition",
    name: "Skill acquisition",
    focusAreas: ["target proficiency", "practice cadence", "feedback loops", "assessment proof", "maintenance"],
    routeLabel: "Practice with feedback",
    routeNarrative: "Define observable proficiency, practice deliberately, obtain feedback, and pass a realistic assessment.",
    policy: "Use repeated practice and external feedback before claiming proficiency.",
    indicators: ["practice completed", "feedback quality", "assessment performance"]
  },
  {
    id: "decision_evaluation",
    name: "Decision evaluation",
    focusAreas: ["options", "constraints", "reversibility", "utility terms", "evidence that would flip the choice"],
    routeLabel: "Compare reversible options",
    routeNarrative: "Define the options and decision rule, gather decision-changing evidence, then choose or run a reversible test.",
    policy: "Prefer reversible tests until the decisive constraints and tradeoffs are confirmed.",
    indicators: ["options clarified", "tradeoffs confirmed", "decision-changing evidence"]
  },
  {
    id: "debt_payoff",
    name: "Debt payoff",
    focusAreas: ["creditor statements", "balances", "APRs", "minimum payments", "essential obligations", "monthly debt budget", "emergency buffer", "account status"],
    routeLabel: "Stabilize and compare payoff orders",
    routeNarrative: "Verify every contractual balance and payment, protect essential obligations and required minimums, compare payoff orders, then reconcile and re-project monthly.",
    policy: "Use only statement-verified inputs; protect essential obligations, minimums, and the confirmed buffer before discretionary extra payments.",
    indicators: ["all accounts reconciled", "minimums current", "principal declining", "buffer protected"]
  }
] as const;

export function seedWorldFromTemplate(
  templateId: TemplateId,
  goal: string,
  actorSource: ActorSource = { actorId: "local-user", actorType: "user", source: `template:${templateId}` },
  options: { now?: Date; idFactory?: () => string } = {}
): PlanningWorld {
  const template = templateCatalog.find((item) => item.id === templateId);
  if (!template) throw new Error(`unknown template ${templateId}`);
  const now = options.now ? new Date(options.now) : new Date();
  const nextId = options.idFactory ?? randomUUID;
  const createdAt = now.toISOString();
  const horizonEnd = new Date(now);
  horizonEnd.setUTCDate(horizonEnd.getUTCDate() + 90);
  const base = {
    schemaVersion: CURRENT_SCHEMA_VERSION as 1,
    createdAt,
    actorSource,
    provenance: [`template:${templateId}:v1`, "unconfirmed defaults require interview review"]
  };
  const caseId = nextId();
  const outcomeId = nextId();
  const realityId = nextId();
  const routeId = nextId();
  const probabilityId = nextId();
  const scenarioId = nextId();
  const scenarioEventId = nextId();
  const monitoringId = nextId();
  const worldId = nextId();
  const outcomeNodeId = nextId();
  const routeNodeId = nextId();
  const taskNodeId = nextId();
  const evidenceNodeId = nextId();
  const horizon = { label: "90 days — confirm during interview", startsAt: createdAt, endsAt: horizonEnd.toISOString() };
  const initialTripwire = "Required interview information remains unresolved.";
  const initialStopLoss = "Do not make irreversible commitments from unconfirmed template defaults.";
  const outcome = {
    ...base,
    id: outcomeId,
    targetOutcome: goal,
    successCriteria: [`User-confirmed success criteria for ${template.name}`],
    nonGoals: [],
    resolutionRule: "Define an observable resolution rule during the interview.",
    maintenanceCondition: "Confirm whether and how the result must be maintained.",
    minimumAcceptableResult: "Define the minimum acceptable result during the interview."
  };
  const probabilityAssessment = {
    ...base,
    id: probabilityId,
    eventDefinition: `Achieve the confirmed minimum result for: ${goal}`,
    targetEstimand: "interventional" as const,
    horizon,
    policyContext: template.policy,
    modelClass: "unquantified template placeholder",
    assumptionSet: ["Route, constraints, and evidence have not been confirmed."],
    evidenceBasis: [],
    valueMode: "unquantified" as const,
    qualitativeStatus: "insufficient_history" as const,
    priorSourceType: "none" as const,
    calibrationScope: { status: "insufficient_history" as const },
    uncertaintyStatus: "unknown" as const,
    semantics: "route_outcome_under_policy" as const
  };
  const route = {
    ...base,
    id: routeId,
    outcomeContractId: outcomeId,
    pathNarrative: template.routeNarrative,
    interventionPolicy: template.policy,
    outcomeProbabilityAssessment: probabilityAssessment,
    routeChoiceWeight: {
      choiceSetId: `provisional:${caseId}`,
      weight: 1,
      rationale: "Only one provisional route exists; this is a choice-set weight, not an outcome probability."
    },
    portfolioAllocationWeights: {},
    utility: {
      utilityFunctionId: `unconfirmed:${caseId}`,
      scale: "unconfirmed 0-100 placeholder",
      direction: "maximize" as const,
      transform: "No aggregation until the user confirms terms, units, and weights.",
      expectedUtility: 0,
      terms: [
        {
          id: nextId(),
          label: "User-confirmed outcome value",
          weight: 1,
          unit: "unconfirmed utility points",
          defaulted: true
        }
      ]
    },
    downsideExposure: 0,
    regret: 0,
    robustness: "not_established" as const,
    valueOfInformation: 0,
    leadingIndicators: [...template.indicators],
    decisionTriggers: ["Reassess after the interview establishes constraints and decision-changing evidence."]
  };
  const taskNode = {
    id: taskNodeId,
    layer: "operational" as const,
    type: "task" as const,
    label: "Complete the minimum planning interview",
    status: "unknown" as const,
    execution: {
      status: "queued" as const,
      updatedAt: createdAt,
      rationale: "Created by the sparse template; confirm through the planning interview.",
      completionEvidenceIds: []
    }
  };
  const graph = {
    nodes: [
      {
        id: outcomeNodeId,
        layer: "strategic" as const,
        type: "outcome" as const,
        label: goal,
        status: "assumed" as const,
        payloadRef: outcomeId
      },
      {
        id: routeNodeId,
        layer: "strategic" as const,
        type: "route" as const,
        label: template.routeLabel,
        status: "assumed" as const,
        payloadRef: routeId
      },
      taskNode,
      {
        id: evidenceNodeId,
        layer: "epistemic" as const,
        type: "evidence" as const,
        label: "Decision-changing evidence to identify",
        status: "unknown" as const
      }
    ],
    edges: [
      {
        id: nextId(),
        fromNodeId: routeNodeId,
        toNodeId: outcomeNodeId,
        type: "targets" as const,
        mechanismAssumptions: []
      },
      {
        id: nextId(),
        fromNodeId: taskNodeId,
        toNodeId: routeNodeId,
        type: "supports" as const,
        strength: "strong" as const,
        confidence: "medium" as const,
        mechanismAssumptions: []
      },
      {
        id: nextId(),
        fromNodeId: evidenceNodeId,
        toNodeId: routeNodeId,
        type: "affects" as const,
        strength: "moderate" as const,
        confidence: "low" as const,
        mechanismAssumptions: []
      }
    ]
  };
  const worldWithoutVersions = {
    ...base,
    id: worldId,
    case: {
      ...base,
      id: caseId,
      userGoal: goal,
      horizon,
      domainTags: [templateId],
      privacyTags: ["local_only"],
      status: "interviewing" as const
    },
    utilityPreferences: {},
    outcome,
    currentReality: {
      ...base,
      id: realityId,
      baselineState: "Only the user-stated goal and selected template are known.",
      resources: [],
      constraints: [],
      stakeholders: ["user"],
      knownFacts: [`User stated goal: ${goal}`],
      unknowns: template.focusAreas.map((area) => `Need details on ${area}`),
      staleAssumptions: []
    },
    graph,
    scenarioSpec: {
      ...base,
      id: scenarioId,
      queryType: "decision" as const,
      referencePolicy: "Continue without a confirmed plan.",
      interventionPolicies: [template.policy],
      variables: ["confirmed outcome", "available capacity", "hard constraints", ...template.indicators],
      scenarioEvents: [
        {
          id: scenarioEventId,
          label: "Confirmed minimum result achieved",
          semantics: "overlapping" as const,
          probabilityAssessmentId: probabilityId,
          resolutionRule: outcome.resolutionRule
        }
      ],
      resolutionScoringContract: "No numeric forecast or score until the event, resolver, and evidence are confirmed."
    },
    routes: [route],
    tasks: [taskNode],
    decisions: [],
    evidence: [],
    reinterviewQueue: [],
    monitoring: {
      ...base,
      id: monitoringId,
      tripwires: [initialTripwire],
      reinterviewCadence: "At the next planning session until the minimum ontology is complete.",
      driftMetrics: [],
      stopLosses: [initialStopLoss],
      checks: [
        {
          ...base,
          id: nextId(),
          provenance: [...base.provenance, "template monitoring contract"],
          kind: "tripwire" as const,
          label: "Interview remains incomplete",
          condition: initialTripwire,
          status: "watching" as const,
          routeIds: [routeId],
          taskIds: [taskNodeId],
          evidenceIds: []
        },
        {
          ...base,
          id: nextId(),
          provenance: [...base.provenance, "template monitoring contract"],
          kind: "stop_loss" as const,
          label: "Defaults are still provisional",
          condition: initialStopLoss,
          status: "watching" as const,
          routeIds: [routeId],
          taskIds: [taskNodeId],
          evidenceIds: []
        }
      ],
      notificationPreferences: { onLaunchDigest: true, osNotifications: false, highUrgencyOnly: true }
    },
    computationRuns: []
  };
  const version = {
    ...base,
    id: nextId(),
    caseId,
    trigger: "initial_compile" as const,
    snapshotHash: hashJson(worldWithoutVersions),
    ledgerSequence: 0,
    ledgerHash: hashJson([]),
    changeSummary: `Created sparse ${template.name} world from the user goal; all template defaults remain provisional.`,
    tags: ["template", templateId, "needs-interview"]
  };
  return { ...worldWithoutVersions, planVersions: [version] };
}
