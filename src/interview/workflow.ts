import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CURRENT_SCHEMA_VERSION, type PlanningWorld } from "../domain/schema.js";

const isoDateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "answer must use YYYY-MM-DD");
const textAnswer = z.string().trim().min(1).max(10_000);
const listAnswer = z.array(z.string().trim().min(1).max(1_000)).max(50);

function normalizeRouteIdeas(values: string[]): string[] {
  const expanded = values.length === 1
    ? values[0].split(/\s+(?:against|versus|vs\.?)\s+|\s*;\s*/iu)
    : values;
  const distinct = new Map<string, string>();
  for (const value of expanded) {
    const cleaned = value.trim().replace(/^(?:route\s+)?[a-z0-9]+[.):\-]\s+/iu, "");
    if (cleaned) distinct.set(cleaned.toLocaleLowerCase(), cleaned);
  }
  return [...distinct.values()];
}

export const questionIds = [
  "safety_domains",
  "success_criteria",
  "minimum_result",
  "resolution_rule",
  "horizon_end",
  "current_reality",
  "constraints",
  "resources",
  "route_ideas",
  "utility_priorities",
  "evidence_needs"
] as const;

export type QuestionId = (typeof questionIds)[number];
export type InterviewAnswer = string | string[];

export type InterviewQuestion = {
  id: QuestionId;
  prompt: string;
  why: string;
  affectedFields: string[];
  answerType: "text" | "list" | "date" | "safety_flags";
  requiredForCompile: boolean;
  examples: string[];
};

export type InterviewSession = {
  id: string;
  caseId: string;
  schemaVersion: number;
  mode: "adaptive";
  status: "active" | "ready" | "compiled";
  answers: Partial<Record<QuestionId, InterviewAnswer>>;
  askedQuestionIds: QuestionId[];
  currentQuestionId?: QuestionId;
  createdAt: string;
  updatedAt: string;
};

const interviewSessionSchema = z.object({
  id: z.string().min(1),
  caseId: z.string().min(1),
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  mode: z.literal("adaptive"),
  status: z.enum(["active", "ready", "compiled"]),
  answers: z.partialRecord(z.enum(questionIds), z.union([z.string(), z.array(z.string())])),
  askedQuestionIds: z.array(z.enum(questionIds)),
  currentQuestionId: z.enum(questionIds).optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true })
});

export function parseInterviewSession(value: unknown): InterviewSession {
  return interviewSessionSchema.parse(value);
}

const safetyFlags = ["medical", "legal", "financial", "safety", "employment", "mental_health", "other"] as const;
type SafetyFlag = (typeof safetyFlags)[number];

export const questions: Record<QuestionId, InterviewQuestion> = {
  safety_domains: {
    id: "safety_domains",
    prompt: "Does this plan involve any sensitive domains? Select all that apply, or submit an empty list.",
    why: "Sensitive plans need explicit boundaries before recommendations are generated.",
    affectedFields: ["domainSafetyProfile"],
    answerType: "safety_flags",
    requiredForCompile: true,
    examples: ["financial", "employment"]
  },
  success_criteria: {
    id: "success_criteria",
    prompt: "What observable facts would prove the outcome was achieved?",
    why: "A plan cannot work backwards until success has testable criteria.",
    affectedFields: ["outcome.successCriteria"],
    answerType: "list",
    requiredForCompile: true,
    examples: ["A signed first customer", "A measured proficiency score"]
  },
  minimum_result: {
    id: "minimum_result",
    prompt: "What is the minimum result that would still make this effort worthwhile?",
    why: "The minimum result separates viable routes from attractive but unnecessary scope.",
    affectedFields: ["outcome.minimumAcceptableResult"],
    answerType: "text",
    requiredForCompile: true,
    examples: ["One paid pilot with a repeatable delivery process"]
  },
  resolution_rule: {
    id: "resolution_rule",
    prompt: "Exactly how and from which evidence should success be resolved?",
    why: "A frozen resolution rule prevents the system from moving the goalposts later.",
    affectedFields: ["outcome.resolutionRule", "scenarioSpec.resolutionScoringContract"],
    answerType: "text",
    requiredForCompile: true,
    examples: ["Resolve from a signed invoice and reconciled payment record"]
  },
  horizon_end: {
    id: "horizon_end",
    prompt: "By what date should the minimum result be achieved? Use YYYY-MM-DD.",
    why: "Feasibility, forecasts, and scheduling all depend on one explicit horizon.",
    affectedFields: ["case.horizon", "routes[].outcomeProbabilityAssessment.horizon"],
    answerType: "date",
    requiredForCompile: true,
    examples: ["2026-10-17"]
  },
  current_reality: {
    id: "current_reality",
    prompt: "Describe the current situation in concrete terms, including what has already been tried.",
    why: "Backwards planning needs a real starting state rather than a generic template.",
    affectedFields: ["currentReality.baselineState", "currentReality.knownFacts"],
    answerType: "text",
    requiredForCompile: true,
    examples: ["I have ten hours per week and three warm prospects, but no defined offer"]
  },
  constraints: {
    id: "constraints",
    prompt: "Which hard limits or non-negotiables must every route respect?",
    why: "Hard constraints must eliminate infeasible routes before utility ranking.",
    affectedFields: ["currentReality.constraints", "graph.constraints"],
    answerType: "list",
    requiredForCompile: true,
    examples: ["No debt", "Maximum twenty delivery hours per week"]
  },
  resources: {
    id: "resources",
    prompt: "Which resources are actually available, with amounts or time limits where possible?",
    why: "Capacity and schedule checks need bounded resources rather than optimistic assumptions.",
    affectedFields: ["currentReality.resources", "graph.resources"],
    answerType: "list",
    requiredForCompile: true,
    examples: ["Ten hours per week", "USD 5,000 launch budget"]
  },
  route_ideas: {
    id: "route_ideas",
    prompt: "Which genuinely different policies or paths should the plan compare?",
    why: "Each route must represent a distinct intervention policy, not a renamed score.",
    affectedFields: ["routes", "scenarioSpec.interventionPolicies"],
    answerType: "list",
    requiredForCompile: true,
    examples: ["Direct outreach to a narrow paid pilot", "Partner-led referrals"]
  },
  utility_priorities: {
    id: "utility_priorities",
    prompt: "Besides achieving the outcome, which tradeoffs matter most?",
    why: "Route recommendations require user-confirmed values rather than hidden default weights.",
    affectedFields: ["utilityPreferences", "routes[].utility"],
    answerType: "list",
    requiredForCompile: false,
    examples: ["Preserve cash", "Limit weekly hours", "Keep options reversible"]
  },
  evidence_needs: {
    id: "evidence_needs",
    prompt: "What evidence could materially change the route choice?",
    why: "The plan should seek decision-changing evidence, not collect facts indiscriminately.",
    affectedFields: ["graph.evidence", "reinterviewQueue"],
    answerType: "list",
    requiredForCompile: false,
    examples: ["Prospect willingness to pay", "Observed delivery time per client"]
  }
};

const priority: QuestionId[] = [
  "safety_domains",
  "success_criteria",
  "minimum_result",
  "resolution_rule",
  "horizon_end",
  "current_reality",
  "constraints",
  "resources",
  "route_ideas",
  "utility_priorities",
  "evidence_needs"
];

export function nextQuestion(session: InterviewSession): InterviewQuestion | undefined {
  const missingRequired = priority.find((id) => questions[id].requiredForCompile && session.answers[id] === undefined);
  if (missingRequired) return questions[missingRequired];
  return undefined;
}

export function optionalQuestions(session: InterviewSession): InterviewQuestion[] {
  return priority.filter((id) => !questions[id].requiredForCompile && session.answers[id] === undefined).map((id) => questions[id]);
}

export function startInterview(caseId: string): InterviewSession {
  const now = new Date().toISOString();
  const session: InterviewSession = {
    id: randomUUID(),
    caseId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    mode: "adaptive",
    status: "active",
    answers: {},
    askedQuestionIds: [],
    createdAt: now,
    updatedAt: now
  };
  const question = nextQuestion(session);
  return {
    ...session,
    currentQuestionId: question?.id,
    askedQuestionIds: question ? [question.id] : []
  };
}

export function answerInterview(
  session: InterviewSession,
  questionId: QuestionId,
  rawAnswer: unknown
): InterviewSession {
  if (session.status === "compiled") throw new Error("compiled interviews cannot accept more answers");
  if (!questionIds.includes(questionId)) throw new Error(`unknown interview question: ${questionId}`);
  const question = questions[questionId];
  let answer: InterviewAnswer;
  if (question.answerType === "text") answer = textAnswer.parse(rawAnswer);
  else if (question.answerType === "date") {
    const value = isoDateOnly.parse(rawAnswer);
    const end = new Date(`${value}T23:59:59.000Z`);
    if (Number.isNaN(end.getTime()) || end <= new Date()) throw new Error("horizon_end must be a valid future date");
    answer = value;
  } else if (question.answerType === "safety_flags") {
    const flags = z.array(z.enum(safetyFlags)).max(safetyFlags.length).parse(rawAnswer);
    answer = [...new Set(flags)];
  } else {
    const values = listAnswer.min(question.requiredForCompile ? 1 : 0).parse(rawAnswer);
    answer = questionId === "route_ideas" ? normalizeRouteIdeas(values) : [...new Set(values)];
  }

  const answers = { ...session.answers, [questionId]: answer };
  const resources = questionId === "resources" ? (answer as string[]) : (answers.resources as string[] | undefined);
  const constraints = questionId === "constraints" ? (answer as string[]) : (answers.constraints as string[] | undefined);
  if (resources && constraints) {
    const normalizedResources = new Set(resources.map((value) => value.toLocaleLowerCase()));
    const overlap = constraints.filter((value) => normalizedResources.has(value.toLocaleLowerCase()));
    if (overlap.length) {
      throw new Error(`the same item cannot be both a resource and a hard constraint: ${overlap.join(", ")}`);
    }
  }

  const updated: InterviewSession = {
    ...session,
    answers,
    updatedAt: new Date().toISOString(),
    currentQuestionId: undefined
  };
  const next = nextQuestion(updated);
  return {
    ...updated,
    status: next ? "active" : "ready",
    currentQuestionId: next?.id,
    askedQuestionIds:
      next && !updated.askedQuestionIds.includes(next.id)
        ? [...updated.askedQuestionIds, next.id]
        : updated.askedQuestionIds
  };
}

function requireText(session: InterviewSession, id: QuestionId): string {
  const value = session.answers[id];
  if (typeof value !== "string") throw new Error(`interview answer is missing: ${id}`);
  return value;
}

function requireList(session: InterviewSession, id: QuestionId): string[] {
  const value = session.answers[id];
  if (!Array.isArray(value)) throw new Error(`interview answer is missing: ${id}`);
  return value;
}

function requireSafetyFlags(session: InterviewSession): SafetyFlag[] {
  return z.array(z.enum(safetyFlags)).parse(session.answers.safety_domains);
}

export function compileInterview(
  current: PlanningWorld,
  session: InterviewSession,
  actorSource: { actorId: string; actorType: "user" | "system" | "ai" | "import" | "engine"; source: string }
): PlanningWorld {
  if (session.caseId !== current.case.id) throw new Error("interview does not belong to this case");
  if (session.status !== "ready") throw new Error("interview has not passed the minimum compile gate");
  const now = new Date().toISOString();
  const horizonEnd = `${requireText(session, "horizon_end")}T23:59:59.000Z`;
  const horizon = { ...current.case.horizon, label: `Through ${requireText(session, "horizon_end")}`, endsAt: horizonEnd };
  const routeIdeas = requireList(session, "route_ideas");
  const priorities = (session.answers.utility_priorities as string[] | undefined) ?? [];
  const evidenceNeeds = (session.answers.evidence_needs as string[] | undefined) ?? [];
  const safety = requireSafetyFlags(session);
  const base = {
    schemaVersion: CURRENT_SCHEMA_VERSION as 1,
    createdAt: now,
    actorSource,
    provenance: [`interview:${session.id}`]
  };
  const outcome = {
    ...current.outcome,
    updatedAt: now,
    actorSource,
    provenance: [...current.outcome.provenance, `interview:${session.id}`],
    successCriteria: requireList(session, "success_criteria"),
    minimumAcceptableResult: requireText(session, "minimum_result"),
    resolutionRule: requireText(session, "resolution_rule")
  };
  const outcomeNodeId = randomUUID();
  const routeNodes: PlanningWorld["graph"]["nodes"] = [];
  const taskNodes: PlanningWorld["tasks"] = [];
  const evidenceNodes: PlanningWorld["graph"]["nodes"] = [];
  const edges: PlanningWorld["graph"]["edges"] = [];
  const routes: PlanningWorld["routes"] = routeIdeas.map((idea, index) => {
    const routeId = randomUUID();
    const routeNodeId = randomUUID();
    const taskNodeId = randomUUID();
    const probabilityId = randomUUID();
    routeNodes.push({
      id: routeNodeId,
      layer: "strategic",
      type: "route",
      label: idea,
      status: "assumed",
      payloadRef: routeId
    });
    const task = {
      id: taskNodeId,
      layer: "operational" as const,
      type: "task" as const,
      label: `Define the first reversible test for: ${idea}`,
      status: "unknown" as const,
      execution: {
        status: "queued" as const,
        updatedAt: now,
        rationale: `Created from approved route policy: ${idea}`,
        completionEvidenceIds: []
      }
    };
    taskNodes.push(task);
    edges.push(
      {
        id: randomUUID(),
        fromNodeId: routeNodeId,
        toNodeId: outcomeNodeId,
        type: "targets",
        mechanismAssumptions: []
      },
      {
        id: randomUUID(),
        fromNodeId: taskNodeId,
        toNodeId: routeNodeId,
        type: "supports",
        strength: "strong",
        confidence: "medium",
        mechanismAssumptions: []
      }
    );
    return {
      ...base,
      id: routeId,
      outcomeContractId: outcome.id,
      pathNarrative: idea,
      interventionPolicy: idea,
      outcomeProbabilityAssessment: {
        ...base,
        id: probabilityId,
        eventDefinition: outcome.minimumAcceptableResult,
        targetEstimand: "interventional" as const,
        horizon,
        policyContext: idea,
        modelClass: "unquantified interview compilation",
        assumptionSet: ["The route mechanism and forecast inputs still require evidence."],
        evidenceBasis: [],
        valueMode: "unquantified" as const,
        qualitativeStatus: "insufficient_history" as const,
        priorSourceType: "none" as const,
        calibrationScope: { status: "insufficient_history" as const },
        uncertaintyStatus: "unknown" as const,
        semantics: "route_outcome_under_policy" as const
      },
      portfolioAllocationWeights: {},
      utility: {
        utilityFunctionId: `unconfirmed:${session.caseId}`,
        scale: "unconfirmed 0-100 placeholder",
        direction: "maximize" as const,
        transform: "No aggregation until units and weights are confirmed.",
        expectedUtility: 0,
        terms: (priorities.length ? priorities : ["Confirm decision tradeoffs"]).map((label) => ({
          id: randomUUID(),
          label,
          weight: priorities.length ? 1 / priorities.length : 1,
          unit: "unconfirmed utility points",
          defaulted: true
        }))
      },
      downsideExposure: 0,
      regret: 0,
      robustness: "not_established" as const,
      valueOfInformation: 0,
      leadingIndicators: [],
      decisionTriggers: [`Reassess route ${index + 1} when decision-changing evidence arrives.`]
    };
  });

  for (const need of evidenceNeeds.length ? evidenceNeeds : ["Identify decision-changing evidence"]) {
    const evidenceNodeId = randomUUID();
    evidenceNodes.push({
      id: evidenceNodeId,
      layer: "epistemic",
      type: "evidence",
      label: need,
      status: "unknown"
    });
    for (const routeNode of routeNodes) {
      edges.push({
        id: randomUUID(),
        fromNodeId: evidenceNodeId,
        toNodeId: routeNode.id,
        type: "affects",
        strength: "moderate",
        confidence: "low",
        mechanismAssumptions: []
      });
    }
  }

  const outcomeNode = {
    id: outcomeNodeId,
    layer: "strategic" as const,
    type: "outcome" as const,
    label: outcome.targetOutcome,
    status: "known" as const,
    payloadRef: outcome.id
  };
  const reinterviewQueue: PlanningWorld["reinterviewQueue"] = optionalQuestions(session).map((question) => ({
    ...base,
    id: randomUUID(),
    question: question.prompt,
    reason: question.why,
    affectedUncertainty: question.affectedFields.join(", "),
    expectedDecisionImpact: "high",
    urgency: "medium",
    answerSchema: { answerType: question.answerType },
    status: "pending"
  }));
  const tripwires = ["A hard constraint changes", "New evidence could reverse the preferred route"];
  const stopLosses = ["Do not make irreversible commitments from unconfirmed utility weights or unquantified forecasts."];
  const linkedRouteIds = routes.map((route) => route.id);
  const monitoringChecks: PlanningWorld["monitoring"]["checks"] = [
    {
      ...base,
      id: randomUUID(),
      provenance: [...base.provenance, "compiled monitoring contract"],
      kind: "tripwire",
      label: "Hard constraint changed",
      condition: tripwires[0],
      status: "watching",
      routeIds: linkedRouteIds,
      taskIds: taskNodes.map((task) => task.id),
      evidenceIds: []
    },
    {
      ...base,
      id: randomUUID(),
      provenance: [...base.provenance, "compiled monitoring contract"],
      kind: "tripwire",
      label: "Decision-changing evidence arrived",
      condition: tripwires[1],
      status: "watching",
      routeIds: linkedRouteIds,
      taskIds: [],
      evidenceIds: []
    },
    {
      ...base,
      id: randomUUID(),
      provenance: [...base.provenance, "compiled monitoring contract"],
      kind: "stop_loss",
      label: "Irreversible commitment gate",
      condition: stopLosses[0],
      status: "watching",
      routeIds: linkedRouteIds,
      taskIds: taskNodes.map((task) => task.id),
      evidenceIds: []
    }
  ];
  return {
    ...current,
    updatedAt: now,
    actorSource,
    case: {
      ...current.case,
      updatedAt: now,
      actorSource,
      horizon,
      status: "draft"
    },
    domainSafetyProfile: safety.length
      ? {
          sensitiveDomainFlags: safety,
          harmConstraints: ["Keep outputs bounded decision support; do not issue professional directives."],
          escalationTriggers: ["Escalate emergency, regulated, or high-risk decisions to a qualified professional."],
          nonProfessionalBoundaryText: "This plan is not medical, legal, financial, safety, or other professional advice.",
          blockedRecommendationClasses: ["emergency instructions", "regulated professional directives", "irreversible action from defaults"]
        }
      : undefined,
    utilityPreferences: priorities.length ? { priorities, confirmedWeights: false } : {},
    outcome,
    currentReality: {
      ...current.currentReality,
      updatedAt: now,
      actorSource,
      provenance: [...current.currentReality.provenance, `interview:${session.id}`],
      baselineState: requireText(session, "current_reality"),
      resources: requireList(session, "resources"),
      constraints: requireList(session, "constraints"),
      knownFacts: [requireText(session, "current_reality")],
      unknowns: optionalQuestions(session).map((question) => question.prompt),
      staleAssumptions: []
    },
    graph: { nodes: [outcomeNode, ...routeNodes, ...taskNodes, ...evidenceNodes], edges },
    scenarioSpec: {
      ...base,
      id: randomUUID(),
      queryType: "decision",
      referencePolicy: "Continue without an approved route.",
      interventionPolicies: routeIdeas,
      variables: ["outcome resolution", "hard constraints", "available resources", ...evidenceNeeds],
      scenarioEvents: routes.map((route) => ({
        id: randomUUID(),
        label: `${outcome.minimumAcceptableResult} under ${route.interventionPolicy}`,
        semantics: "overlapping" as const,
        probabilityAssessmentId: route.outcomeProbabilityAssessment.id,
        resolutionRule: outcome.resolutionRule
      })),
      resolutionScoringContract: `${outcome.resolutionRule} Numeric scoring remains unavailable until a forecast is persisted.`
    },
    routes,
    tasks: taskNodes,
    decisions: [],
    evidence: [],
    reinterviewQueue,
    monitoring: {
      ...current.monitoring,
      updatedAt: now,
      actorSource,
      tripwires,
      reinterviewCadence: "At each decision trigger or material evidence update.",
      driftMetrics: [],
      stopLosses,
      checks: monitoringChecks
    },
    computationRuns: []
  };
}
