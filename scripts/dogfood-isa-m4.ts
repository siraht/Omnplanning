import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileISAAuthoringRequest } from "../src/isa/authoring.js";
import { auditCriterionAwareProject } from "../src/isa/planningIntegration.js";
import { ISARepository } from "../src/isa/repository.js";
import { sealISAScopeProposal } from "../src/isa/scopePackage.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { projectCorpusRequestSchema } from "../src/planning/projectDecomposition.js";
import { PlanningRepository } from "../src/storage/repository.js";

const actor = { actorId: "m4-dogfood-owner", actorType: "user" as const, source: "M4 full-project dogfood" };
const createdAt = "2026-07-23T22:00:00.000Z";

/** Run the complete M4 pursuit loop against a real 10+ step corpus project and fail on any semantic gap. */
function main(): void {
  const authoring = JSON.parse(readFileSync(resolve("examples/isa/authoring-website-launch.json"), "utf8"));
  const projectCorpus = projectCorpusRequestSchema.parse(JSON.parse(readFileSync(resolve("examples/project-dogfood-corpus.json"), "utf8")));
  const project = projectCorpus.projects[0];
  const compiled = compileISAAuthoringRequest(authoring);
  if (!compiled.approvable) throw new Error("dogfood authoring request is no longer approvable");
  const storage = new PlanningRepository(":memory:");
  try {
    const repository = new ISARepository(storage.db);
    const candidate = repository.createCandidate({ bundle: compiled.bundle, expectedBase: null, actorSource: actor, createdAt });
    repository.approveCandidate({ candidateRevisionId: candidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(candidate.envelope), actorSource: actor, approvedAt: createdAt });
    const requiredCriteria = compiled.bundle.criteria.filter((criterion) =>
      criterion.content.atomicity.mode === "leaf" && criterion.content.obligationTier === "required" && criterion.content.lifecycleState === "active"
    );
    const actions = [
      ...project.tasks.filter((task) => task.kind === "atomic").map((task) => ({ id: task.id, relation: "pursues_criterion" as const })),
      ...project.decisions.map((decision) => ({ id: decision.id, relation: "requires_criterion" as const }))
    ];
    const links = actions.map((action, index) => ({
      sourceId: action.id,
      targetId: requiredCriteria[index % requiredCriteria.length].entityId,
      relation: action.relation,
      lifecycle: "approved" as const
    }));
    const audit = auditCriterionAwareProject({
      project,
      bundle: compiled.bundle,
      links,
      actorSource: actor,
      createdAt,
      idForLink: () => randomUUID()
    });
    if (!audit.approvable) throw new Error(`criterion-aware planning audit failed: ${JSON.stringify(audit.diagnostics)}`);
    for (const trace of audit.proposedTraces) repository.appendOperationalTrace(trace);
    const atomicWork = project.tasks.filter((task) => task.kind === "atomic").map((task) => ({ id: task.id }));
    const coverage = repository.pursuitCoverage(compiled.bundle.artifact.id, atomicWork);
    if (coverage.untracedWorkIds.length || coverage.uncoveredRequiredCriterionIds.length) {
      throw new Error(`pursuit coverage failed: ${JSON.stringify(coverage)}`);
    }
    const traversal = repository.traverseOperationalTraces({
      artifactId: compiled.bundle.artifact.id,
      startIds: requiredCriteria.map((criterion) => criterion.entityId),
      direction: "reverse",
      maxNodes: 5_000,
      maxEdges: 20_000,
      maxDepth: 8
    });
    if (traversal.completeness !== "complete_recorded_graph") throw new Error("dogfood traversal unexpectedly exhausted its budget");
    const pkg = repository.createScopePackage({
      artifactId: compiled.bundle.artifact.id,
      criterionIds: [requiredCriteria[0].entityId],
      assignment: "Propose one explicit project-level pursuit bridge without changing the approved desired state.",
      createdAt: "2026-07-23T22:01:00.000Z"
    });
    const bridge = {
      ...audit.proposedTraces[0],
      id: randomUUID(),
      source: { id: project.projectId, kind: "project" as const, revisionHash: audit.records.find((record) => record.id === project.projectId)!.revisionHash },
      target: { id: requiredCriteria[0].entityId, kind: "criterion" as const, revisionHash: requiredCriteria[0].componentHash },
      createdAt: "2026-07-23T22:02:00.000Z",
      validFrom: "2026-07-23T22:02:00.000Z"
    };
    const accepted = repository.reconcileScopeProposal({
      proposal: sealISAScopeProposal({ contractVersion: "1.0", packageHash: pkg.packageHash, proposedTraces: [bridge], findings: ["The project as a whole pursues the launch outcome."], createdAt: bridge.createdAt }),
      reconciledAt: "2026-07-23T22:03:00.000Z"
    });
    const refusedReplay = repository.reconcileScopeProposal({
      proposal: sealISAScopeProposal({ contractVersion: "1.0", packageHash: pkg.packageHash, proposedTraces: [], findings: ["Replay after trace cutoff changed."], createdAt: "2026-07-23T22:04:00.000Z" }),
      reconciledAt: "2026-07-23T22:05:00.000Z"
    });
    if (accepted.status !== "accepted" || refusedReplay.status !== "refused_stale") throw new Error("scope reconciliation did not enforce its frozen cutoff");
    process.stdout.write(`${JSON.stringify({
      dogfood: "M4 full website project",
      projectId: project.projectId,
      atomicTasks: atomicWork.length,
      decisions: project.decisions.length,
      requiredCriteria: requiredCriteria.length,
      operationalTraces: repository.listOperationalTraces(compiled.bundle.artifact.id).length,
      audit: { approvable: audit.approvable, diagnostics: audit.diagnostics },
      coverage,
      traversal: { completeness: traversal.completeness, visitedNodes: traversal.visitedNodeIds.length, edges: traversal.edges.length, receiptHash: traversal.receiptHash },
      scopeReconciliation: { accepted: accepted.status, replay: refusedReplay.status },
      outcomeBoundary: "No criterion evaluation was created; full task tracing remains distinct from outcome evidence."
    }, null, 2)}\n`);
  } finally {
    storage.close();
  }
}

main();
