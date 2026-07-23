import { diffIdealStateBundles } from "./artifact.js";
import {
  auditISAReadiness,
  compileISAAuthoringRequest,
  type ISAAuthoringCompilation
} from "./authoring.js";
import { exportISAJSON, exportISAMarkdown, type ISAExportProfile } from "./export.js";
import { ISARepository, type StoredISACandidate } from "./repository.js";
import { isaCandidateApprovalHash } from "./versioning.js";
import { computeRevisionImpact } from "./revisionImpact.js";

export type ISAActorSource = {
  actorId: string;
  actorType: "user" | "system" | "ai" | "import" | "engine";
  source: string;
};

/** Present a candidate together with the exact approval capability it requires. */
export function describeISACandidate(candidate: StoredISACandidate) {
  return {
    status: candidate.status,
    approvedVersion: candidate.approvedVersion,
    envelope: candidate.envelope,
    approvalHash: candidate.status === "candidate" ? isaCandidateApprovalHash(candidate.envelope) : null,
    audit: auditISAReadiness(candidate.bundle),
    bundle: candidate.bundle
  };
}

/** Compile and persist an initial reviewed authoring request as an ordinary candidate only. */
export function createAuthoredISACandidate(input: {
  repository: ISARepository;
  request: unknown;
  actorSource: ISAActorSource;
  expiresAt?: string;
}): { committed: true; operation: "ideal-state.create"; candidate: ReturnType<typeof describeISACandidate>; currentState: ISAAuthoringCompilation["currentState"] } {
  const compiled = compileISAAuthoringRequest(input.request);
  if (!compiled.approvable) {
    const failures = compiled.diagnostics.filter((item) => item.severity === "error");
    throw new TypeError(`authored ISA is not approvable: ${failures.map((item) => `${item.code}@${item.path}`).join(", ") || "interpretations require review"}`);
  }
  const existing = input.repository.findArtifactId(compiled.bundle.artifact.scopeType, compiled.bundle.artifact.scopeId);
  if (existing && existing !== compiled.bundle.artifact.id) {
    throw new TypeError(`scope already belongs to ISA artifact ${existing}; edit that stable artifact instead of creating a replacement identity`);
  }
  const candidate = input.repository.createCandidate({
    bundle: compiled.bundle,
    expectedBase: input.repository.currentBase(compiled.bundle.artifact.id),
    actorSource: input.actorSource,
    createdAt: compiled.bundle.artifact.approvedAt,
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {})
  });
  return {
    committed: true,
    operation: "ideal-state.create",
    candidate: describeISACandidate(candidate),
    currentState: compiled.currentState
  };
}

/** Resolve an ISA by artifact ID or project scope and include pending candidates. */
export function showISA(repository: ISARepository, selector: { artifactId?: string; scopeId?: string }) {
  const artifactId = selector.artifactId ?? (selector.scopeId ? repository.findArtifactId("project", selector.scopeId) : undefined);
  if (!artifactId) throw new Error(`ISA artifact not found for ${selector.scopeId ? `scope ${selector.scopeId}` : "selector"}`);
  const approved = repository.getApprovedBundle(artifactId);
  return {
    artifactId,
    currentBase: repository.currentBase(artifactId),
    approved: approved ? { bundle: approved, audit: auditISAReadiness(approved) } : null,
    manifests: repository.listCandidates(artifactId).map(describeISACandidate)
  };
}

/** Compare one stored candidate with its exact approved base. */
export function diffISACandidate(repository: ISARepository, candidateRevisionId: string) {
  const candidate = repository.getCandidate(candidateRevisionId);
  if (!candidate) throw new Error(`ISA candidate not found: ${candidateRevisionId}`);
  const base = candidate.envelope.base
    ? repository.getApprovedBundle(candidate.envelope.artifactId, candidate.envelope.base.version)
    : undefined;
  return {
    candidateRevisionId,
    base: candidate.envelope.base,
    impactPreviewHash: candidate.envelope.impactPreviewHash,
    diff: base ? diffIdealStateBundles(base, candidate.bundle) : {
      addedEntityIds: [
        ...candidate.bundle.principalStatements,
        ...candidate.bundle.intentFacets,
        candidate.bundle.problem,
        candidate.bundle.vision,
        candidate.bundle.goal,
        ...candidate.bundle.stakeholders,
        ...candidate.bundle.stakeholderTensions,
        ...candidate.bundle.principles,
        ...candidate.bundle.constraints,
        ...candidate.bundle.outOfScope,
        ...candidate.bundle.assumptions,
        ...candidate.bundle.measurementDefinitions,
        ...candidate.bundle.criteria,
        ...candidate.bundle.verificationPolicies,
        ...candidate.bundle.fog,
        ...candidate.bundle.normativeTraceEdges
      ].map((item) => item.entityId).sort(),
      removedEntityIds: [],
      changedEntityIds: []
    }
  };
}

/** Preview a candidate's transitive recorded-graph blast radius under explicit traversal budgets. */
export function previewISACandidateImpact(
  repository: ISARepository,
  candidateRevisionId: string,
  budget: { maxNodes: number; maxEdges: number; maxDepth: number } = { maxNodes: 5_000, maxEdges: 20_000, maxDepth: 16 }
) {
  const candidate = repository.getCandidate(candidateRevisionId);
  if (!candidate?.envelope.base) throw new TypeError("revision impact requires a candidate with an approved base");
  const frozen = repository.getFrozenRevisionImpact(candidateRevisionId);
  if (frozen) return frozen;
  const base = repository.getApprovedBundle(candidate.envelope.artifactId, candidate.envelope.base.version);
  if (!base) throw new TypeError("revision impact base is unavailable");
  const changes = diffIdealStateBundles(base, candidate.bundle);
  const startIds = [...new Set([...changes.changedEntityIds, ...changes.removedEntityIds])].sort();
  const traversal = startIds.length ? repository.traverseOperationalTraces({
    artifactId: candidate.envelope.artifactId,
    startIds,
    direction: "both",
    maxNodes: budget.maxNodes,
    maxEdges: budget.maxEdges,
    maxDepth: budget.maxDepth
  }) : undefined;
  const archive = repository.exportArchive(candidate.envelope.artifactId, candidate.envelope.createdAt);
  const operationalTraces = (traversal?.edges ?? []).map(({ sequence: _sequence, edgeHash: _edgeHash, ...edge }) => edge);
  return computeRevisionImpact({
    base,
    candidate: candidate.bundle,
    criterionEvaluations: archive.criterionEvaluations,
    gapAssessments: archive.gapAssessments,
    analysisReceipts: archive.analysisReceipts,
    operationalTraces,
    dependencyCoverage: traversal?.completeness ?? "complete_recorded_graph",
    cutoffSequence: traversal?.cutoffSequence ?? 0,
    frontierNodeIds: traversal?.frontierNodeIds ?? [],
    budget: { maxNodes: budget.maxNodes, maxEdges: budget.maxEdges }
  });
}

/** Approve exactly one stored candidate; the supplied hash is the human confirmation boundary. */
export function approveISACandidate(input: {
  repository: ISARepository;
  candidateRevisionId: string;
  approvalHash: string;
  actorSource: ISAActorSource;
  approvedAt: string;
}) {
  const approved = input.repository.approveCandidate({
    candidateRevisionId: input.candidateRevisionId,
    approvalHash: input.approvalHash,
    actorSource: input.actorSource,
    approvedAt: input.approvedAt
  });
  return { committed: true, operation: "ideal-state.approve", candidate: describeISACandidate(approved) };
}

/** Export only an approved artifact under one explicit loss profile. */
export function exportApprovedISA(input: {
  repository: ISARepository;
  artifactId: string;
  profile: ISAExportProfile;
  format: "json" | "markdown";
  freshnessCutoff?: string;
}) {
  const bundle = input.repository.getApprovedBundle(input.artifactId);
  if (!bundle) throw new Error(`approved ISA artifact not found: ${input.artifactId}`);
  return input.format === "json"
    ? exportISAJSON(bundle, input.profile, input.freshnessCutoff)
    : exportISAMarkdown(bundle, input.profile, input.freshnessCutoff);
}
