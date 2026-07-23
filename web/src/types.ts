export type Question = {
  id: string;
  prompt: string;
  why: string;
  affectedFields: string[];
  answerType: "text" | "list" | "date" | "safety_flags";
  requiredForCompile: boolean;
  requiredInDeep?: boolean;
  examples: string[];
};

export type InterviewState = {
  interviewId: string;
  caseId: string;
  mode: "adaptive" | "deep";
  status: "active" | "ready" | "compiled" | "cancelled";
  progress?: { answered: number; required: number; total: number };
  answers?: Record<string, string | string[]>;
  answeredQuestions?: Question[];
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

export type MonitoringCheck = {
  id: string;
  kind: "tripwire" | "stop_loss";
  label: string;
  condition: string;
  dueAt?: string;
  status: "watching" | "overdue" | "triggered" | "cleared";
  statusReason?: string;
  lastEvaluatedAt?: string;
  triggeredAt?: string;
  clearedAt?: string;
  routeIds: string[];
  taskIds: string[];
  evidenceIds: string[];
};

export type OperatingWorkItem = {
  id: string;
  label: string;
  kind: "task" | "maintenance" | "evidence";
  status: "queued" | "in_progress" | "blocked" | "completed" | "cancelled" | "evidence_needed";
  startPeriod?: number;
  endPeriod?: number;
  duePeriod?: number;
  dependencies: string[];
  resourceRequirements: Record<string, number>;
  riskIds: string[];
  evidenceIds: string[];
  maintenanceIds: string[];
  stopLossIds: string[];
};

export type RouteOperatingGuide = {
  routeId: string;
  label: string;
  feasibility: "feasible" | "infeasible";
  decisionPosition: "recommended_by_confirmed_rule" | "feasible_alternative" | "infeasible";
  currentPosture: "probe" | "hedge" | "commit" | "maintain" | "exit";
  postureReason: string;
  backwardsPhases: Array<{
    milestoneId: string;
    label: string;
    duePeriod: number;
    distanceFromOutcome: number;
    successEvidence: string;
    workItems: OperatingWorkItem[];
  }>;
  commitmentLadder: Array<{
    posture: "probe" | "hedge" | "commit" | "maintain" | "exit";
    available: boolean;
    active: boolean;
    action: string;
    gate: string;
    sourceIds: string[];
  }>;
  evidenceGates: Array<{ id: string; label: string; resolutionRule: string; supportedWorkItemIds: string[] }>;
  risks: Array<{ id: string; label: string; mitigation: string; threatenedWorkItemIds: string[] }>;
  stopConditions: Array<{ id: string; label: string; trigger: string; affectedWorkItemIds: string[]; monitoringStatus?: MonitoringCheck["status"] }>;
  monitoringChecks: Array<Pick<MonitoringCheck, "id" | "kind" | "label" | "condition" | "status" | "dueAt" | "taskIds" | "evidenceIds">>;
  hardConstraintFailures: string[];
};

export type OperatingGuide = {
  contractVersion: "1.0";
  caseId: string;
  goal: string;
  generatedAt: string;
  source: { computationRunId: string; requestHash: string; worldVersionId?: string };
  semantics: string;
  periodLabel: string;
  decision: {
    rule: string;
    recommendationStatus: "stable" | "preference_sensitive" | "no_feasible_route" | "schedule_budget_exhausted";
    recommendedRouteId?: string;
    sensitivityWinners: string[];
  };
  routes: RouteOperatingGuide[];
};

export type ReinterviewPrompt = {
  id: string;
  question: string;
  reason: string;
  affectedUncertainty: string;
  expectedDecisionImpact: "low" | "medium" | "high";
  urgency: "low" | "medium" | "high";
  answerSchema: { answerType?: string; [key: string]: unknown };
  status?: "pending" | "answered" | "dismissed";
  response?: { answer: string | string[]; rationale: string; respondedAt: string; previewHash: string };
  dismissal?: { rationale: string; dismissedAt: string };
};

export type ReinterviewResponsePreview = {
  contractVersion: "1.0";
  promptId: string;
  baseVersionId: string;
  answer: string | string[];
  rationale: string;
  changes: {
    knownFactsBefore: string[];
    knownFactsAfter: string[];
    unknownsBefore: string[];
    unknownsAfter: string[];
    promptStatusBefore: "pending";
    promptStatusAfter: "answered";
  };
  changesForecastState: false;
  changesProbabilityState: false;
  previewHash: string;
};

export type NotificationRecord = {
  id: string;
  caseId: string;
  kind: "tripwire" | "stop_loss" | "reinterview";
  urgency: "low" | "medium" | "high";
  title: string;
  body: string;
  sourceType: "monitoring_check" | "reinterview_prompt";
  sourceId: string;
  status: "pending" | "delivery_attempted" | "delivered" | "failed" | "dismissed";
  attemptCount: number;
  availableAt: string;
  createdAt: string;
  updatedAt: string;
  acknowledgedAt?: string;
  lastError?: string;
};

export type AssistantProposal = {
  contractVersion: "1.0";
  id: string;
  caseId: string;
  purpose: "plan_critique";
  status: "previewed" | "applied" | "rejected";
  boundary: {
    provider: string;
    model: string;
    localVsRemote: "local" | "remote";
    fieldsSent: string[];
    redactionsApplied: string[];
    retentionTrainingSetting: "not_sent" | "zero_retention" | "provider_default" | "unknown";
    userConsentState: "not_required_local" | "approved_for_case" | "denied" | "unknown";
  };
  request: { promptTemplateId: string; redactedPayload: Record<string, unknown>; requestHash: string };
  response: {
    summary: string;
    observations: string[];
    suggestedQuestion?: {
      question: string;
      reason: string;
      affectedUncertainty: string;
      expectedDecisionImpact: "low" | "medium" | "high";
      urgency: "low" | "medium" | "high";
      answerType: "text" | "list" | "date";
    };
  };
  deterministicFallback: boolean;
  fallbackReason?: string;
  responseHash: string;
  proposalHash: string;
  createdAt: string;
  updatedAt: string;
  review?: { rationale: string; reviewedAt: string; proposalHash: string };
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
  graph?: {
    nodes: Array<{ id: string; type: string; label: string; execution?: { status: string } }>;
    edges: Array<{ fromNodeId: string; toNodeId: string; type: string }>;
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
      completionEvidenceClaims?: Array<{ requirement: string; evidenceId: string }>;
    };
    completionContract?: {
      deliverable: string;
      requiredEvidence: string[];
      projectId: string;
      sourceTaskId: string;
      approvedPreviewHash: string;
    };
    activationGates?: Array<{
      id: string;
      kind: "access" | "approval" | "consent";
      owner: string;
      criterion: string;
      requiredEvidence: string[];
      status: "pending" | "satisfied";
      evidenceClaims?: Array<{ requirement: string; evidenceId: string }>;
      resolvedAt?: string;
      rationale?: string;
    }>;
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
  reinterviewQueue: ReinterviewPrompt[];
  monitoring: {
    tripwires: string[];
    stopLosses: string[];
    reinterviewCadence: string;
    checks?: MonitoringCheck[];
    notificationPreferences?: { onLaunchDigest: boolean; osNotifications: boolean; highUrgencyOnly: boolean };
  };
  planVersions: PlanVersion[];
  computationRuns?: ComputationRun[];
};

export type ForecastPrediction = {
  prediction_type: "binary" | "continuous" | "scenario_distribution";
  probability?: number;
  quantiles?: Array<{ level: number; value: number }>;
};

export type ForecastSummary = {
  forecast_id: string;
  scenario_id: string;
  scenario_hash: string;
  model_id: string;
  model_version: string;
  reference_policy_id: string;
  intervention_policy_id?: string | null;
  event_id?: string | null;
  target_variable?: string | null;
  prediction: ForecastPrediction;
  calibration_status: "not_applicable" | "insufficient_history" | "uncalibrated" | "calibrated";
  diagnostics: string[];
};

export type ForecastScore = {
  score_id: string;
  forecast_id: string;
  rule: string;
  value: number;
  lower_is_better: boolean;
  diagnostics: string[];
};

export type ComputationRun = {
  id: string;
  createdAt?: string;
  methodUsed: string;
  inputsHash?: string;
  codeModelVersion?: string;
  randomSeed?: number;
  provenance?: string[];
  outputs: {
    routePlanning?: RoutePlanningResult;
    contractVersion?: string;
    scenarioId?: string;
    scenarioHash?: string;
    scenario?: {
      domain?: string;
      assumptions?: string[];
      evidence_ids?: string[];
      resolution?: { resolution_date?: string; primary_outcome?: string };
      [key: string]: unknown;
    };
    sourceWorldVersionId?: string;
    evidenceSnapshotIds?: string[];
    policyId?: string;
    runId?: string;
    forecastIds?: string[];
    forecasts?: ForecastSummary[];
    domainOutput?: FinancialRunOutput | ServiceCapacityOutput;
    sourceComputationRunId?: string;
    forecastId?: string;
    prediction?: ForecastPrediction;
    resolutionEvidenceIds?: string[];
    observation?: Record<string, unknown>;
    resolution?: Record<string, unknown>;
    score?: ForecastScore;
    analysisPurposeSliceId?: string;
    analysisReceipt?: AnalysisReceiptSummary;
    analysisReceiptHash?: string;
    [key: string]: unknown;
  };
  diagnostics?: string[];
  warnings?: string[];
  uncertaintyStatus?: string;
  outcomeStatus?: string;
  computationalBudget?: { maxWallClockSeconds: number; maxIterationsOrSamples?: number; memoryCeilingMb?: number };
};

export type FinancialRunOutput = {
  currency: string;
  openingCash: number;
  shortfallProbability: number;
  endingBalanceQuantiles: Record<string, number>;
  deterministicEndingBalance: number;
  deterministicShortfall?: boolean;
  balancePath: Array<Record<string, unknown>>;
  sensitivityDrivers: Array<Record<string, unknown>>;
  dependenceAssumption: string;
};

export type ServiceCapacityOutput = {
  unit: string;
  startingBacklogUnits: number;
  backlogTripwireUnits: number;
  overloadProbability: number;
  endingBacklogQuantiles: Record<string, number>;
  deterministicEndingBacklog: number;
  deterministicOverload: boolean;
  meanUtilization: number;
  backlogPath: Array<Record<string, unknown>>;
  serviceDiscipline: string;
  staffingCalendarPeriods: number[];
  serviceClasses: Array<{
    id: string;
    label: string;
    priority: number;
    deadlinePeriods: number;
    deadlineMissProbability: number;
    endingBacklogQuantiles: Record<string, number>;
    deterministicEndingBacklog: number;
    deterministicDeadlineMiss: boolean;
    path: Array<Record<string, unknown>>;
  }>;
  dependenceAssumption: string;
};

export type RoutePlanningResult = {
  contractVersion: "1.0";
  baseVersionId: string;
  baseSnapshotHash: string;
  requestHash: string;
  previewHash: string;
  requestSnapshot?: RoutePlanningRequestSnapshot;
  semantics: string;
  preferenceContract: {
    confirmed: true;
    terms: Array<{ id: string; label: string; normalizedWeight: number; unit: string; defaulted: boolean }>;
    riskAversion: number;
  };
  plans: Array<{
    routeId: string;
    feasibility: "feasible" | "infeasible" | "budget_exhausted";
    schedule: {
      status: "feasible" | "infeasible" | "budget_exhausted";
      schedulingDirection: "forward" | "backward";
      search: {
        algorithm: "bounded_start_time_backtracking";
        guarantee: "feasible_witness" | "exhaustive_infeasibility" | "no_feasibility_claim";
        expandedStates: number;
        maxExpandedStates: number;
      };
      scheduledTasks: Array<{ taskId: string; startPeriod: number; endPeriod: number; durationPeriods: number }>;
      unscheduledTasks: Array<{ taskId: string; reason: string }>;
      diagnostics: string[];
    };
    nodes: Array<{
      id: string;
      routeId: string;
      kind: "task" | "maintenance" | "evidence" | "milestone" | "risk" | "stop_loss";
      label: string;
      duePeriod?: number;
      dependencies: string[];
      traceability: {
        outcomeContractId: string;
        milestoneId?: string;
        riskIds: string[];
        evidenceIds: string[];
        maintenanceIds: string[];
        stopLossIds: string[];
      };
    }>;
    hardConstraintFailures: string[];
    softConstraintResults: Array<{ constraintId: string; value: number; threshold: number; unit: string; violation: number; penalty: number }>;
    measures: Record<string, { kind: string; value: number; unit: string; direction: string; semantics: string }>;
    robustness: string;
  }>;
  comparison: {
    decisionRule: string;
    recommendedRouteId?: string;
    recommendationStatus: "stable" | "preference_sensitive" | "no_feasible_route" | "schedule_budget_exhausted";
    feasibleRouteIds: string[];
    sensitivityWinners: string[];
    reversalConditions: Array<{ weights: Record<string, number>; winner: string }>;
  };
  diagnostics: string[];
};

export type RoutePlanningRequestSnapshot = {
  periods: number;
  periodLabel: string;
  maxScheduleSearchStates?: number;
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
      dependencies?: string[];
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
    targetOutcome: string;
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

export type OutcomeContractRevision = {
  targetOutcome: string;
  minimumAcceptableResult: string;
  successCriteria: string[];
  resolutionRule: string;
};

export type OutcomeContractRevisionEnvelope = {
  caseId: string;
  committed: boolean;
  proposedChangesRequireApproval: true;
  versionId?: string;
  preview: {
    contractVersion: "1.0";
    caseId: string;
    baseWorldHash: string;
    before: OutcomeContractRevision;
    after: OutcomeContractRevision;
    invalidatedRouteAssessmentIds: string[];
    previewHash: string;
  };
  world?: PlanningWorld;
};

export type ForecastEnvelope = {
  attachedWorldVersionId: string;
  computationRunIds: string[];
  scenarioId: string;
  semantics: string;
  results: Array<{
    analysisReceipt?: AnalysisReceiptSummary;
    analysisReceiptHash?: string;
    run: {
      run_id: string;
      scenario_id: string;
      policy_id: string;
      model_id: "financial_runway";
      model_version: string;
      random_seed: number;
      sample_count: number;
      forecasts: ForecastSummary[];
      domain_output: FinancialRunOutput;
      diagnostics: string[];
    };
  }>;
};

export type CapacityForecastEnvelope = {
  attachedWorldVersionId: string;
  computationRunIds: string[];
  scenarioId: string;
  semantics: string;
  results: Array<{
    analysisReceipt?: AnalysisReceiptSummary;
    analysisReceiptHash?: string;
    run: {
      run_id: string;
      scenario_id: string;
      policy_id: string;
      model_id: "service_capacity";
      model_version: string;
      random_seed: number;
      sample_count: number;
      forecasts: ForecastSummary[];
      domain_output: ServiceCapacityOutput;
      diagnostics: string[];
    };
  }>;
};

export type AnalysisReceiptSummary = {
  receiptId: string;
  request: {
    machineValidatedPurposeClaims: string[];
    humanAttestedPurposeClaims: string[];
  };
  outputs: { resultRole: string };
  forecastLifecycle: { criterionEvaluationCreated: false };
};

export type ForecastResolutionEnvelope = {
  forecastId: string;
  computationRunId: string;
  versionId: string;
  bundle: {
    observation: Record<string, unknown>;
    resolution: Record<string, unknown>;
    score: ForecastScore;
  };
};
