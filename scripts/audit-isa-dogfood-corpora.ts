import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { auditISAReadiness, compileISAAuthoringRequest } from "../src/isa/authoring.js";

type CorpusProject = {
  projectId: string;
  title: string;
  outcome: string;
  successCriteria: string[];
  nonGoals: string[];
  assumptions: string[];
  currentState: string;
  tasks: Array<{ id: string; kind: string }>;
  accessRequirements: Array<{ label: string; owner: string; status: string }>;
  scenarios: Array<{ label: string }>;
  lifeGoalProfile?: {
    horizonYears: number;
    values: string[];
    antiGoals: string[];
    protectedConditions: Array<{ label: string; failureSignal: string }>;
    persistentTensions?: Array<{ label: string }>;
  } | null;
};

type Corpus = { corpusId: string; projects: CorpusProject[] };

function lines(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((item) => item?.trim()).filter((item): item is string => Boolean(item)))];
}

/** Convert one synthetic project/life benchmark into a reviewed ISA authoring candidate. */
function authoringRequest(project: CorpusProject, corpusId: string, index: number) {
  const life = project.lifeGoalProfile;
  const protectedConditions = life?.protectedConditions.map((item) => `${item.label}: ${item.failureSignal}`) ?? [
    "No irreversible or production commitment occurs before its named access and approval gates hold.",
    "The intended outcome must not be traded away merely to complete the task list."
  ];
  return {
    interviewId: `m8-${corpusId}-${String(index + 1).padStart(2, "0")}`,
    scopeId: project.projectId,
    createdAt: `2026-07-23T${String(Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}:00.000Z`,
    literalGoal: project.title,
    whyItMatters: project.outcome,
    currentProblem: `${project.currentState} The desired state, protections, proof, and authority must be explicit before route selection is treated as governed.`,
    currentReality: project.currentState,
    experientialVision: `${project.outcome} Responsible people can see why it holds, what remains unknown, and what must be protected over time.`,
    minimumAcceptableState: project.successCriteria[0] ?? project.outcome,
    protectedConditions,
    unacceptableOutcomes: lines([...(project.nonGoals ?? []), ...(life?.antiGoals ?? []), "All tasks close while the declared real-world outcome remains unverified."]),
    stakeholders: lines(["Decision owner", ...project.accessRequirements.map((item) => item.owner), life ? "People affected by this life direction whose consent or welfare is material" : undefined]),
    principles: lines([...(life?.values ?? []), "Prefer reversible learning before expensive commitment", "Preserve evidence, consent, and decision rationale"]),
    hardConstraints: lines(project.accessRequirements.map((item) => `${item.label} requires ${item.owner}; recorded status is ${item.status}.`).concat(protectedConditions)),
    observableOutcomes: project.successCriteria,
    resolutionRule: "Resolve each outcome independently from accepted evidence named in its verification check; task completion, forecasts, and unsupported assertion are insufficient.",
    maintenanceCondition: life ? `Review protected conditions, consent, evidence health, allocation, and route fit throughout the ${life.horizonYears}-year horizon.` : "Review outcome evidence, protections, ownership, and operational readiness after delivery at the declared cadence.",
    materialUnknowns: lines([...(project.assumptions ?? []).map((item) => `Does this assumption still hold: ${item}`), ...(project.scenarios ?? []).map((item) => `What changes under the scenario: ${item.label}?`), ...(life?.persistentTensions ?? []).map((item) => `How should this tension be governed: ${item.label}?`)]),
    metricGamingRisks: ["A proxy, checklist, or activity count can pass while the intended lived or operational outcome fails.", "Evidence can be stale, dependent, selectively observed, or outside the declared scope."],
    ...(life ? { horizonEndsAt: `${2026 + life.horizonYears}-07-23T23:59:59.000Z` } : {}),
    governance: {
      sensitiveDomains: life ? ["other"] : [], irreversibleCommitment: "unknown", affectedPeople: "others",
      dataSensitivity: life ? "confidential" : "internal", externalAuthority: project.accessRequirements.length ? "present" : "unknown",
      decisionStakes: life ? "high" : "medium", modelDependentDecision: "unknown"
    },
    requestedProfile: "essential",
    interpretationsReviewed: true
  };
}

function auditCorpus(path: string) {
  const corpus = JSON.parse(readFileSync(resolve(path), "utf8")) as Corpus;
  const projects = corpus.projects.map((project, index) => {
    const compiled = compileISAAuthoringRequest(authoringRequest(project, corpus.corpusId, index));
    const audit = auditISAReadiness(compiled.bundle);
    const diagnosticCounts = Object.fromEntries(["error", "warning", "advisory"].map((severity) => [severity, audit.diagnostics.filter((item) => item.severity === severity).length]));
    return {
      projectId: project.projectId,
      title: project.title,
      sourceAtomicTaskCount: project.tasks.filter((item) => item.kind === "atomic").length,
      migrationStatus: compiled.approvable ? "candidate_ready_for_explicit_approval" : "blocked",
      artifactId: compiled.bundle.artifact.id,
      semanticRootHash: compiled.bundle.artifact.semanticRootHash,
      criterionCount: compiled.bundle.criteria.length,
      antiCriterionCount: compiled.bundle.criteria.filter((item) => item.content.claimRole === "anti").length,
      activeFogCount: audit.fog.active,
      authorityGapCount: audit.authority.criteriaMissingAuthority,
      requiredCriterionPathGaps: audit.coverage.requiredCriteria - audit.coverage.requiredCriteriaWithPath,
      untracedTaskCount: project.tasks.filter((item) => item.kind === "atomic").length,
      untracedTaskBoundary: "Migration compiles intent candidates only; task-to-criterion links remain review-needed and are not fabricated.",
      diagnosticCounts,
      blockerCodes: audit.diagnostics.filter((item) => item.severity === "error").map((item) => item.code).sort()
    };
  });
  return {
    corpusId: corpus.corpusId,
    projectCount: projects.length,
    candidateReadyCount: projects.filter((item) => item.migrationStatus === "candidate_ready_for_explicit_approval").length,
    blockedCount: projects.filter((item) => item.migrationStatus === "blocked").length,
    totalCriteria: projects.reduce((sum, item) => sum + item.criterionCount, 0),
    totalActiveFog: projects.reduce((sum, item) => sum + item.activeFogCount, 0),
    totalAuthorityGaps: projects.reduce((sum, item) => sum + item.authorityGapCount, 0),
    totalUntracedTasks: projects.reduce((sum, item) => sum + item.untracedTaskCount, 0),
    projects
  };
}

const report = {
  contractVersion: "isa-corpus-audit/1",
  generatedAt: "2026-07-23T23:59:59.000Z",
  evidenceClass: "synthetic_declared_dogfood",
  approvalBoundary: "Every output is a reviewed candidate projection, not approved human intent, field evidence, or advice.",
  corpora: [auditCorpus("examples/project-dogfood-corpus.json"), auditCorpus("examples/life-goal-dogfood-corpus.json")]
};

const outputPath = resolve("benchmarks/isa-m8-corpus-audit.json");
const rendered = `${JSON.stringify(report, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(outputPath, "utf8") !== rendered) throw new Error("ISA corpus audit is stale; run npm run dogfood:isa:corpora");
} else {
  writeFileSync(outputPath, rendered);
}
process.stdout.write(`${JSON.stringify({
  corpora: report.corpora.map((item) => ({ id: item.corpusId, projects: item.projectCount, candidateReady: item.candidateReadyCount, blocked: item.blockedCount, criteria: item.totalCriteria, untracedTasks: item.totalUntracedTasks }))
}, null, 2)}\n`);
