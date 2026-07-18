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
  "evidence_needs",
  "non_goals",
  "maintenance_condition",
  "stakeholders",
  "known_facts",
  "route_mechanisms",
  "first_reversible_tests",
  "leading_indicators",
  "decision_triggers",
  "risk_register",
  "evidence_sources",
  "monitoring_tripwires",
  "monitoring_stop_losses",
  "reinterview_cadence"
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
  requiredInDeep?: boolean;
  examples: string[];
};

export type InterviewSession = {
  id: string;
  caseId: string;
  schemaVersion: number;
  mode: "adaptive" | "deep";
  status: "active" | "ready" | "compiled" | "cancelled";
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
  mode: z.enum(["adaptive", "deep"]),
  status: z.enum(["active", "ready", "compiled", "cancelled"]),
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
    requiredInDeep: true,
    examples: ["Preserve cash", "Limit weekly hours", "Keep options reversible"]
  },
  evidence_needs: {
    id: "evidence_needs",
    prompt: "What evidence could materially change the route choice?",
    why: "The plan should seek decision-changing evidence, not collect facts indiscriminately.",
    affectedFields: ["graph.evidence", "reinterviewQueue"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Prospect willingness to pay", "Observed delivery time per client"]
  },
  non_goals: {
    id: "non_goals",
    prompt: "Which outcomes are explicitly outside this plan, even if they sound attractive?",
    why: "Non-goals prevent route and task scope from expanding beyond the accepted outcome.",
    affectedFields: ["outcome.nonGoals"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Building a broad product suite", "Hiring before the first repeatable sale"]
  },
  maintenance_condition: {
    id: "maintenance_condition",
    prompt: "After success is reached, what condition must remain true for it to count as sustained?",
    why: "A maintenance condition distinguishes a transient win from the durable state the plan is meant to create.",
    affectedFields: ["outcome.maintenanceCondition"],
    answerType: "text",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Delivery remains within ten hours per client for the following eight weeks"]
  },
  stakeholders: {
    id: "stakeholders",
    prompt: "Who can materially enable, block, approve, use, or be harmed by this plan?",
    why: "Stakeholders expose dependencies, consent boundaries, and failure modes that a solo task list misses.",
    affectedFields: ["currentReality.stakeholders", "graph"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Prospective buyer", "Delivery partner", "Household budget co-owner"]
  },
  known_facts: {
    id: "known_facts",
    prompt: "Which concrete facts are already verified, separate from interpretations or hopes?",
    why: "The evidence layer needs a clean boundary between observed facts and assumptions.",
    affectedFields: ["currentReality.knownFacts"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Three named prospects agreed to a discovery call"]
  },
  route_mechanisms: {
    id: "route_mechanisms",
    prompt: "For each route, in the same order, what mechanism is supposed to connect its policy to the outcome?",
    why: "Distinct route names are not enough; causal and operational review needs an explicit mechanism for each route.",
    affectedFields: ["routes[].pathNarrative", "graph.edges[].mechanismAssumptions"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Narrow outreach creates fast buyer feedback and a bounded first sale"]
  },
  first_reversible_tests: {
    id: "first_reversible_tests",
    prompt: "For each route, in the same order, what is the first reversible test?",
    why: "A route becomes executable only when its next action is bounded, observable, and cheap to reverse.",
    affectedFields: ["tasks", "graph"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Offer a fixed-scope paid pilot to five qualified prospects"]
  },
  leading_indicators: {
    id: "leading_indicators",
    prompt: "Which early observable signals would indicate that a route mechanism is working?",
    why: "Leading indicators create feedback before the final outcome resolves.",
    affectedFields: ["routes[].leadingIndicators", "scenarioSpec.variables"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Qualified reply rate", "Paid-pilot conversion", "Delivery hours per client"]
  },
  decision_triggers: {
    id: "decision_triggers",
    prompt: "Which observations should cause a route to be expanded, paused, switched, or stopped?",
    why: "Predeclared triggers reduce hindsight bias and keep commitment proportional to evidence.",
    affectedFields: ["routes[].decisionTriggers", "monitoring"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Pause if fewer than two of twenty qualified prospects request a proposal"]
  },
  risk_register: {
    id: "risk_register",
    prompt: "Which concrete risks could break the route mechanisms or violate a hard boundary?",
    why: "Named risks can be linked to routes, evidence, and stop conditions instead of living as generic warnings.",
    affectedFields: ["graph.risks", "graph.edges"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["The pilot is profitable only if delivery stays below twenty hours"]
  },
  evidence_sources: {
    id: "evidence_sources",
    prompt: "For each evidence need, in the same order, what source or record could resolve it?",
    why: "Evidence without provenance cannot safely update a plan or forecast.",
    affectedFields: ["graph.evidence", "evidence.provenance"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Signed proposal and reconciled payment record"]
  },
  monitoring_tripwires: {
    id: "monitoring_tripwires",
    prompt: "Which changes in reality should force an immediate plan review?",
    why: "Tripwires keep the plan responsive to drift in constraints, resources, assumptions, or evidence.",
    affectedFields: ["monitoring.tripwires", "monitoring.checks"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Available weekly capacity falls below six hours"]
  },
  monitoring_stop_losses: {
    id: "monitoring_stop_losses",
    prompt: "Which boundary, if crossed, means commitment must stop or unwind?",
    why: "Stop-losses turn safety and downside limits into operational decision rules.",
    affectedFields: ["monitoring.stopLosses", "monitoring.checks"],
    answerType: "list",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Stop paid acquisition if validated acquisition cost exceeds the confirmed ceiling"]
  },
  reinterview_cadence: {
    id: "reinterview_cadence",
    prompt: "How often should the full plan be revisited while it is active?",
    why: "A declared cadence prevents unresolved assumptions from silently aging into facts.",
    affectedFields: ["monitoring.reinterviewCadence"],
    answerType: "text",
    requiredForCompile: false,
    requiredInDeep: true,
    examples: ["Weekly during the first six weeks, then monthly"]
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
  "evidence_needs",
  "non_goals",
  "maintenance_condition",
  "stakeholders",
  "known_facts",
  "route_mechanisms",
  "first_reversible_tests",
  "leading_indicators",
  "decision_triggers",
  "risk_register",
  "evidence_sources",
  "monitoring_tripwires",
  "monitoring_stop_losses",
  "reinterview_cadence"
];

function requiredForSession(question: InterviewQuestion, mode: InterviewSession["mode"]): boolean {
  return question.requiredForCompile || (mode === "deep" && question.requiredInDeep === true);
}

export function nextQuestion(session: InterviewSession): InterviewQuestion | undefined {
  const missingRequired = priority.find((id) => requiredForSession(questions[id], session.mode) && session.answers[id] === undefined);
  if (missingRequired) return questions[missingRequired];
  return undefined;
}

export function optionalQuestions(session: InterviewSession): InterviewQuestion[] {
  if (session.mode === "deep") return [];
  return (["utility_priorities", "evidence_needs"] as const)
    .filter((id) => session.answers[id] === undefined)
    .map((id) => questions[id]);
}

export function interviewProgress(session: InterviewSession): { answered: number; required: number; total: number } {
  const requiredIds = priority.filter((id) => requiredForSession(questions[id], session.mode));
  return { answered: requiredIds.filter((id) => session.answers[id] !== undefined).length, required: requiredIds.length, total: priority.length };
}

export function startInterview(caseId: string, mode: InterviewSession["mode"] = "adaptive"): InterviewSession {
  const now = new Date().toISOString();
  const session: InterviewSession = {
    id: randomUUID(),
    caseId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    mode,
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
  if (session.status === "cancelled") throw new Error("cancelled interviews cannot accept more answers");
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
    const values = listAnswer.min(requiredForSession(question, session.mode) ? 1 : 0).parse(rawAnswer);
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
  const routeIdeas = answers.route_ideas as string[] | undefined;
  for (const alignedId of ["route_mechanisms", "first_reversible_tests"] as const) {
    const aligned = answers[alignedId] as string[] | undefined;
    if (routeIdeas && aligned && aligned.length !== routeIdeas.length) {
      throw new Error(`${alignedId} requires exactly one item for each of the ${routeIdeas.length} routes, in the same order`);
    }
  }
  const evidenceNeeds = answers.evidence_needs as string[] | undefined;
  const evidenceSources = answers.evidence_sources as string[] | undefined;
  if (evidenceNeeds && evidenceSources && evidenceSources.length !== evidenceNeeds.length) {
    throw new Error(`evidence_sources requires exactly one item for each of the ${evidenceNeeds.length} evidence needs, in the same order`);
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

export function changeInterviewMode(session: InterviewSession, mode: InterviewSession["mode"]): InterviewSession {
  if (session.status === "compiled") throw new Error("compiled interviews cannot change mode");
  if (session.status === "cancelled") throw new Error("cancelled interviews cannot change mode");
  const changed = { ...session, mode, updatedAt: new Date().toISOString(), currentQuestionId: undefined };
  const next = nextQuestion(changed);
  return {
    ...changed,
    status: next ? "active" : "ready",
    currentQuestionId: next?.id,
    askedQuestionIds: next && !changed.askedQuestionIds.includes(next.id)
      ? [...changed.askedQuestionIds, next.id]
      : changed.askedQuestionIds
  };
}

export function cancelInterview(session: InterviewSession): InterviewSession {
  if (session.status === "compiled") throw new Error("compiled interviews cannot be cancelled");
  if (session.status === "cancelled") return session;
  return { ...session, status: "cancelled", currentQuestionId: undefined, updatedAt: new Date().toISOString() };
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
  const nonGoals = (session.answers.non_goals as string[] | undefined) ?? current.outcome.nonGoals;
  const maintenanceCondition = (session.answers.maintenance_condition as string | undefined) ?? current.outcome.maintenanceCondition;
  const stakeholders = (session.answers.stakeholders as string[] | undefined) ?? current.currentReality.stakeholders;
  const knownFacts = (session.answers.known_facts as string[] | undefined) ?? [];
  const routeMechanisms = (session.answers.route_mechanisms as string[] | undefined) ?? routeIdeas;
  const firstTests = (session.answers.first_reversible_tests as string[] | undefined) ?? routeIdeas.map((idea) => `Define the first reversible test for: ${idea}`);
  const leadingIndicators = (session.answers.leading_indicators as string[] | undefined) ?? [];
  const deepDecisionTriggers = (session.answers.decision_triggers as string[] | undefined) ?? [];
  const risks = (session.answers.risk_register as string[] | undefined) ?? [];
  const evidenceSources = (session.answers.evidence_sources as string[] | undefined) ?? [];
  const compiledTripwires = (session.answers.monitoring_tripwires as string[] | undefined) ?? ["A hard constraint changes", "New evidence could reverse the preferred route"];
  const compiledStopLosses = (session.answers.monitoring_stop_losses as string[] | undefined) ?? ["Do not make irreversible commitments from unconfirmed utility weights or unquantified forecasts."];
  const reinterviewCadence = (session.answers.reinterview_cadence as string | undefined) ?? "At each decision trigger or material evidence update.";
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
    resolutionRule: requireText(session, "resolution_rule"),
    nonGoals,
    maintenanceCondition
  };
  const outcomeNodeId = randomUUID();
  const routeNodes: PlanningWorld["graph"]["nodes"] = [];
  const taskNodes: PlanningWorld["tasks"] = [];
  const evidenceNodes: PlanningWorld["graph"]["nodes"] = [];
  const riskNodes: PlanningWorld["graph"]["nodes"] = [];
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
      label: firstTests[index],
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
        mechanismAssumptions: [routeMechanisms[index]]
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
      pathNarrative: routeMechanisms[index],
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
      leadingIndicators,
      decisionTriggers: deepDecisionTriggers.length ? deepDecisionTriggers : [`Reassess route ${index + 1} when decision-changing evidence arrives.`]
    };
  });

  for (const [needIndex, need] of (evidenceNeeds.length ? evidenceNeeds : ["Identify decision-changing evidence"]).entries()) {
    const evidenceNodeId = randomUUID();
    evidenceNodes.push({
      id: evidenceNodeId,
      layer: "epistemic",
      type: "evidence",
      label: evidenceSources[needIndex] ? `${need} — source: ${evidenceSources[needIndex]}` : need,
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

  for (const risk of risks) {
    const riskNodeId = randomUUID();
    riskNodes.push({ id: riskNodeId, layer: "epistemic", type: "risk", label: risk, status: "assumed" });
    for (const routeNode of routeNodes) {
      edges.push({
        id: randomUUID(),
        fromNodeId: riskNodeId,
        toNodeId: routeNode.id,
        type: "threatens",
        strength: "moderate",
        confidence: "low",
        mechanismAssumptions: [risk]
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
  const linkedRouteIds = routes.map((route) => route.id);
  const monitoringChecks: PlanningWorld["monitoring"]["checks"] = [
    ...compiledTripwires.map((condition, index) => ({
      ...base,
      id: randomUUID(),
      provenance: [...base.provenance, "compiled monitoring contract"],
      kind: "tripwire" as const,
      label: `Tripwire ${index + 1}`,
      condition,
      status: "watching" as const,
      routeIds: linkedRouteIds,
      taskIds: taskNodes.map((task) => task.id),
      evidenceIds: []
    })),
    ...compiledStopLosses.map((condition, index) => ({
      ...base,
      id: randomUUID(),
      provenance: [...base.provenance, "compiled monitoring contract"],
      kind: "stop_loss" as const,
      label: `Stop-loss ${index + 1}`,
      condition,
      status: "watching" as const,
      routeIds: linkedRouteIds,
      taskIds: taskNodes.map((task) => task.id),
      evidenceIds: []
    }))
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
      stakeholders,
      knownFacts: [...new Set([requireText(session, "current_reality"), ...knownFacts])],
      unknowns: optionalQuestions(session).map((question) => question.prompt),
      staleAssumptions: []
    },
    graph: { nodes: [outcomeNode, ...routeNodes, ...taskNodes, ...evidenceNodes, ...riskNodes], edges },
    scenarioSpec: {
      ...base,
      id: randomUUID(),
      queryType: "decision",
      referencePolicy: "Continue without an approved route.",
      interventionPolicies: routeIdeas,
      variables: ["outcome resolution", "hard constraints", "available resources", ...leadingIndicators, ...evidenceNeeds],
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
      tripwires: compiledTripwires,
      reinterviewCadence,
      driftMetrics: [],
      stopLosses: compiledStopLosses,
      checks: monitoringChecks
    },
    computationRuns: []
  };
}
