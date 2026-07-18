export type Question = {
  id: string;
  prompt: string;
  why: string;
  affectedFields: string[];
  answerType: "text" | "list" | "date" | "safety_flags";
  requiredForCompile: boolean;
  examples: string[];
};

export type InterviewState = {
  interviewId: string;
  caseId: string;
  mode: "adaptive";
  status: "active" | "ready" | "compiled";
  answers?: Record<string, string | string[]>;
  question?: Question;
  optionalQuestions?: Question[];
};

export type RecentCase = {
  id: string;
  userGoal: string;
  status: string;
  updatedAt: string;
  horizon: { label: string; startsAt?: string; endsAt?: string };
  versionCount: number;
  interview?: { id: string; status: "active" | "ready" | "compiled" };
};

export type ProbabilityAssessment = {
  eventDefinition: string;
  valueMode: "numeric" | "credal_interval" | "unquantified";
  numericProbability?: number;
  credalRange?: [number, number];
  qualitativeStatus?: string;
  uncertaintyStatus: string;
  semantics: string;
  assumptionSet: string[];
  evidenceBasis: string[];
  calibrationScope: { status: string };
};

export type Route = {
  id: string;
  pathNarrative: string;
  interventionPolicy: string;
  outcomeProbabilityAssessment: ProbabilityAssessment;
  routeChoiceWeight?: { weight: number; rationale: string };
  leadingIndicators: string[];
  decisionTriggers: string[];
  utility: { expectedUtility: number; terms: Array<{ label: string; defaulted: boolean }> };
};

export type PlanVersion = {
  id: string;
  createdAt: string;
  trigger: string;
  changeSummary: string;
  tags: string[];
};

export type EvidenceProposal = {
  id: string;
  caseId: string;
  status: "review_needed" | "accepted_no_change" | "change_proposed" | "applied" | "rejected";
  observation: string;
  sourceRecordId?: string;
  sourceType: string;
  observedAt: string;
  provenance: string[];
  affectedVariables: string[];
  affectedRoutes: string[];
  reliability: string;
  freshness: string;
  dependencyLinks: string[];
  duplicateEvidenceLinks: string[];
  proposedUpdateRule?: EvidenceUpdateRule;
  impactPreview?: EvidenceImpactPreview;
  review?: { rationale: string; decision: string; reviewedAt: string };
  application?: { committedVersionId: string; appliedAt: string; evidenceRecordId: string };
};

export type EvidenceUpdateRule = {
  contractVersion: "1.0";
  id: string;
  description: string;
  assumptions: string[];
  operation: "append_unique";
  target: {
    entityType: "current_reality" | "route";
    entityId?: string;
    field: "knownFacts" | "unknowns" | "leadingIndicators" | "decisionTriggers";
  };
  value: string;
};

export type EvidenceImpactPreview = {
  contractVersion: "1.0";
  proposalId: string;
  updateRuleId: string;
  baseVersionId: string;
  changes: Array<{
    entityType: "current_reality" | "route";
    entityId?: string;
    field: string;
    before: string[];
    after: string[];
    appendedValue: string;
    semanticKind: "descriptive_plan_field";
    explanation: string;
  }>;
  changesPlanState: true;
  changesForecastState: false;
  changesProbabilityState: false;
  dependenceDisclosed: boolean;
  previewHash: string;
};

export type EvidenceIngestionPreview = {
  contractVersion: "1.0";
  format: "text" | "csv" | "json";
  fileName: string;
  byteLength: number;
  contentSha256: string;
  recordCount: number;
  records: Array<{ sourceRecordId: string; observation: string; reliability: string; affectedRoutes: string[] }>;
  warnings: string[];
  previewHash: string;
};

export type PlanningWorld = {
  case: {
    id: string;
    userGoal: string;
    status: string;
    horizon: { label: string; startsAt?: string; endsAt?: string };
    domainTags: string[];
  };
  outcome: {
    targetOutcome: string;
    successCriteria: string[];
    minimumAcceptableResult: string;
    resolutionRule: string;
  };
  currentReality: {
    baselineState: string;
    resources: string[];
    constraints: string[];
    knownFacts: string[];
    unknowns: string[];
  };
  routes: Route[];
  tasks: Array<{
    id: string;
    label: string;
    status: string;
    execution?: {
      status: "queued" | "in_progress" | "blocked" | "completed" | "cancelled";
      updatedAt: string;
      rationale: string;
      completionEvidenceIds: string[];
    };
  }>;
  evidence: Array<{ id: string; observation: string; reviewStatus: string }>;
  decisions: Array<{
    id: string;
    createdAt: string;
    decisionPoint: string;
    options: string[];
    chosenOption?: string;
    rejectedOptions: string[];
    rationale: string;
    assumptions: string[];
    trigger: string;
    reversibility: "easy" | "costly" | "irreversible";
    approvalState: "draft" | "approved" | "rejected";
  }>;
  reinterviewQueue: Array<{ id: string; question: string; reason: string; urgency: string }>;
  monitoring: { tripwires: string[]; stopLosses: string[]; reinterviewCadence: string };
  planVersions: PlanVersion[];
  computationRuns?: Array<{
    id: string;
    methodUsed: string;
    outputs: { routePlanning?: RoutePlanningResult; [key: string]: unknown };
  }>;
};

export type RoutePlanningResult = {
  contractVersion: "1.0";
  requestHash: string;
  requestSnapshot?: RoutePlanningRequestSnapshot;
  semantics: string;
  preferenceContract: {
    confirmed: true;
    terms: Array<{ id: string; label: string; normalizedWeight: number; unit: string; defaulted: boolean }>;
    riskAversion: number;
  };
  plans: Array<{
    routeId: string;
    feasibility: "feasible" | "infeasible";
    schedule: {
      schedulingDirection: "forward" | "backward";
      scheduledTasks: Array<{ taskId: string; startPeriod: number; endPeriod: number; durationPeriods: number }>;
      unscheduledTasks: Array<{ taskId: string; reason: string }>;
      diagnostics: string[];
    };
    nodes: Array<{ id: string; kind: string; label: string; duePeriod?: number }>;
    hardConstraintFailures: string[];
    softConstraintResults: Array<{ constraintId: string; value: number; threshold: number; unit: string; violation: number; penalty: number }>;
    measures: Record<string, { kind: string; value: number; unit: string; direction: string; semantics: string }>;
    robustness: string;
  }>;
  comparison: {
    decisionRule: string;
    recommendedRouteId?: string;
    recommendationStatus: "stable" | "preference_sensitive" | "no_feasible_route";
    feasibleRouteIds: string[];
    sensitivityWinners: string[];
    reversalConditions: Array<{ weights: Record<string, number>; winner: string }>;
  };
  diagnostics: string[];
};

export type RoutePlanningRequestSnapshot = {
  periods: number;
  periodLabel: string;
  resources: Array<{
    id: string;
    label: string;
    capacityPerPeriod: number;
    capacityByPeriod?: Record<string, number>;
  }>;
  preferences: {
    confirmed: true;
    decisionRule: "max_net_utility" | "minimax_regret" | "maximin";
    terms: Array<{ id: string; weight: number }>;
    riskAversion: number;
  };
  routes: Array<{
    routeId: string;
    workItems: Array<{
      id: string;
      kind: "task" | "maintenance" | "evidence";
      label: string;
      resourceRequirements: Record<string, number>;
    }>;
    risks: Array<{ label: string }>;
    evidenceNeeds: Array<{ label: string }>;
    stopLosses: Array<{ trigger: string }>;
    utilityTermScores: Record<string, number>;
    downsideExposure: number;
    softConstraintValues: Record<string, number>;
  }>;
};

export type RoutePlanningEnvelope = {
  caseId: string;
  committed: boolean;
  proposedChangesRequireApproval: true;
  versionId?: string;
  routePlanning: RoutePlanningResult;
  world?: PlanningWorld;
};

export type CompilePreview = {
  caseId: string;
  interviewId: string;
  committed: boolean;
  proposedChangesRequireApproval: boolean;
  proposedChanges: {
    successCriteria: string[];
    minimumAcceptableResult: string;
    horizon: { label: string; startsAt?: string; endsAt?: string };
    routePolicies: string[];
    resources: string[];
    constraints: string[];
    safetyProfileAdded: boolean;
    remainingQuestions: string[];
  };
  preview: PlanningWorld;
  world?: PlanningWorld;
};

export type ForecastEnvelope = {
  semantics: string;
  results: Array<{
    run: {
      policy_id: string;
      sample_count: number;
      domain_output: {
        shortfallProbability: number;
        endingBalanceQuantiles: Record<string, number>;
        deterministicEndingBalance: number;
        balancePath: Array<Record<string, number | string>>;
        sensitivityDrivers: Array<Record<string, number | string>>;
        dependenceAssumption: string;
      };
      diagnostics: string[];
    };
  }>;
};
