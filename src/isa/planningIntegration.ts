import { z } from "zod";
import { hashJson } from "../domain/validation.js";
import { decomposedProjectSchema, type DecomposedProject } from "../planning/projectDecomposition.js";
import type { MethodTaskProposal } from "../planning/methodTaskProposal.js";
import type { OperatingGuide } from "../planning/operatingGuide.js";
import type { RoutePlanningResult } from "../planning/routePlanner.js";
import type { IdealStateBundle } from "./domain.js";
import { operationalTraceInputSchema, type OperationalTraceInput } from "./trace.js";

const nonEmpty = z.string().trim().min(1);

/** Stable planning-side record presented for explicit ISA linkage. */
export type PlanningTraceRecord = {
  id: string;
  kind: "project" | "route" | "task" | "decision" | "risk" | "stop_loss" | "monitor" | "evidence" | "dependency" | "operating_guide" | "analysis";
  label: string;
  revisionHash: string;
  provenance: string[];
};

/** Human-reviewed mapping from a planning record to one ISA obligation or uncertainty. */
export const planningISALinkSchema = z.object({
  sourceId: nonEmpty,
  targetId: nonEmpty,
  relation: z.enum(["pursues_criterion", "protects_criterion", "enforces_constraint", "informs_decision", "resolves_fog", "requires_criterion", "threatens_criterion", "monitor_for_criterion", "measures_criterion"]),
  rationale: nonEmpty.optional(),
  lifecycle: z.enum(["proposed", "review_needed", "approved"]).default("review_needed")
}).strict();

export type PlanningISALink = z.infer<typeof planningISALinkSchema>;

/** Criterion-aware review projection for one planning handoff. */
export type CriterionAwarePlanningAudit = {
  projectId: string;
  inventoryHash: string;
  proposalHash: string;
  records: PlanningTraceRecord[];
  proposedTraces: OperationalTraceInput[];
  diagnostics: {
    untracedActionIds: string[];
    uncoveredRequiredCriterionIds: string[];
    invalidLinkMessages: string[];
    methodHandoffGaps: string[];
  };
  approvable: boolean;
  semanticBoundary: string;
};

const planningHash = (value: unknown) => `sha256:${hashJson(value)}`;

/** Extract stable task, dependency, decision, and project identities from a decomposed project. */
export function projectTraceInventory(input: unknown): PlanningTraceRecord[] {
  const project = decomposedProjectSchema.parse(input);
  const records: PlanningTraceRecord[] = [{
    id: project.projectId,
    kind: "project",
    label: project.title,
    revisionHash: planningHash(project),
    provenance: [`project:${project.projectId}`]
  }];
  for (const task of project.tasks) if (task.kind === "atomic") {
    records.push({ id: task.id, kind: "task", label: task.label, revisionHash: planningHash(task), provenance: [`project:${project.projectId}`, `workstream:${task.workstream}`] });
    for (const dependencyId of task.dependencies) records.push({
      id: `dependency:${dependencyId}->${task.id}`,
      kind: "dependency",
      label: `${dependencyId} enables ${task.id}`,
      revisionHash: planningHash({ dependencyId, taskId: task.id }),
      provenance: [`task:${task.id}`]
    });
  }
  for (const decision of project.decisions) records.push({
    id: decision.id,
    kind: "decision",
    label: decision.question,
    revisionHash: planningHash(decision),
    provenance: [`project:${project.projectId}`]
  });
  return records.sort((left, right) => left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id));
}

/** Extract route work, risks, stop-losses, and evidence from a deterministic route analysis. */
export function routeTraceInventory(result: RoutePlanningResult): PlanningTraceRecord[] {
  return result.plans.flatMap((plan) => [
    { id: plan.routeId, kind: "route" as const, label: plan.routeId, revisionHash: planningHash({ requestHash: result.requestHash, plan }), provenance: [`route-analysis:${result.previewHash}`] },
    ...plan.nodes.map((node): PlanningTraceRecord => ({
      id: node.id,
      kind: node.kind === "maintenance" || node.kind === "milestone" ? "task" : node.kind,
      label: node.label,
      revisionHash: planningHash({ requestHash: result.requestHash, node }),
      provenance: [`route:${plan.routeId}`, `route-analysis:${result.previewHash}`]
    }))
  ]).sort((left, right) => left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id));
}

/** Extract evidence gates, monitors, risks, stop conditions, and work from the human operating view. */
export function operatingGuideTraceInventory(guide: OperatingGuide): PlanningTraceRecord[] {
  const records: PlanningTraceRecord[] = [{
    id: `operating-guide:${guide.caseId}:${guide.source.requestHash}`,
    kind: "operating_guide",
    label: `Operating guide for ${guide.goal}`,
    revisionHash: planningHash(guide),
    provenance: [`computation-run:${guide.source.computationRunId}`]
  }];
  for (const route of guide.routes) {
    for (const phase of route.backwardsPhases) for (const work of phase.workItems) records.push({
      id: work.id, kind: "task", label: work.label, revisionHash: planningHash(work), provenance: [`route:${route.routeId}`, `milestone:${phase.milestoneId}`]
    });
    for (const risk of route.risks) records.push({ id: risk.id, kind: "risk", label: risk.label, revisionHash: planningHash(risk), provenance: [`route:${route.routeId}`] });
    for (const stop of route.stopConditions) records.push({ id: stop.id, kind: "stop_loss", label: stop.label, revisionHash: planningHash(stop), provenance: [`route:${route.routeId}`] });
    for (const evidence of route.evidenceGates) records.push({ id: evidence.id, kind: "evidence", label: evidence.label, revisionHash: planningHash(evidence), provenance: [`route:${route.routeId}`] });
    for (const monitor of route.monitoringChecks) records.push({ id: monitor.id, kind: "monitor", label: monitor.label, revisionHash: planningHash(monitor), provenance: [`route:${route.routeId}`] });
  }
  return [...new Map(records.map((record) => [`${record.kind}\0${record.id}`, record])).values()]
    .sort((left, right) => left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id));
}

/** Preserve method provenance while making all project-completion fields visibly unresolved. */
export function methodHandoffTraceInventory(proposal: MethodTaskProposal): PlanningTraceRecord[] {
  return proposal.taskCandidates.map((candidate) => ({
    id: candidate.candidateId,
    kind: "task",
    label: candidate.label,
    revisionHash: planningHash({ requestHash: proposal.requestHash, candidate }),
    provenance: [`method:${proposal.selectedMethod}`, `method-source:${candidate.sourceId}`, `proposal:${proposal.proposalHash}`]
  }));
}

/** Compile explicit human-reviewed mappings into exact-base operational trace proposals and coverage diagnostics. */
export function auditCriterionAwareProject(input: {
  project: DecomposedProject;
  bundle: IdealStateBundle;
  links: unknown[];
  actorSource: OperationalTraceInput["actorSource"];
  createdAt: string;
  idForLink: (link: PlanningISALink, index: number) => string;
  additionalRecords?: PlanningTraceRecord[];
  methodProposal?: MethodTaskProposal;
}): CriterionAwarePlanningAudit {
  const project = decomposedProjectSchema.parse(input.project);
  const links = input.links.map((link) => planningISALinkSchema.parse(link));
  const records = [...projectTraceInventory(project), ...(input.additionalRecords ?? [])];
  const recordById = new Map(records.map((record) => [record.id, record]));
  const isaRecords = new Map<string, { kind: "criterion" | "constraint" | "fog"; hash: string }>([
    ...input.bundle.criteria.map((item) => [item.entityId, { kind: "criterion" as const, hash: item.componentHash }] as const),
    ...input.bundle.constraints.map((item) => [item.entityId, { kind: "constraint" as const, hash: item.componentHash }] as const),
    ...input.bundle.fog.map((item) => [item.entityId, { kind: "fog" as const, hash: item.componentHash }] as const)
  ]);
  const invalidLinkMessages: string[] = [];
  const proposedTraces: OperationalTraceInput[] = [];
  links.forEach((link, index) => {
    const source = recordById.get(link.sourceId);
    const target = isaRecords.get(link.targetId);
    if (!source) invalidLinkMessages.push(`Unknown planning source: ${link.sourceId}`);
    if (!target) invalidLinkMessages.push(`Unknown criterion, constraint, or fog target: ${link.targetId}`);
    if (!source || !target) return;
    const kindMismatch = (
      (["pursues_criterion", "protects_criterion", "requires_criterion", "threatens_criterion", "monitor_for_criterion", "measures_criterion"].includes(link.relation) && target.kind !== "criterion")
      || (link.relation === "enforces_constraint" && target.kind !== "constraint")
      || (link.relation === "resolves_fog" && target.kind !== "fog")
    );
    if (kindMismatch) {
      invalidLinkMessages.push(`${link.relation} cannot target ${target.kind} ${link.targetId}`);
      return;
    }
    proposedTraces.push(operationalTraceInputSchema.parse({
      id: input.idForLink(link, index),
      artifactId: input.bundle.artifact.id,
      expectedArtifactVersion: input.bundle.artifact.version,
      expectedManifestRevisionId: input.bundle.artifact.revisionId,
      expectedSemanticRootHash: input.bundle.artifact.semanticRootHash,
      source: { id: source.id, kind: source.kind, revisionHash: source.revisionHash },
      target: { id: link.targetId, kind: target.kind, revisionHash: target.hash },
      relation: link.relation,
      ...(link.rationale ? { rationale: link.rationale } : {}),
      lifecycle: link.lifecycle,
      authoringSource: "human",
      validFrom: input.createdAt,
      actorSource: input.actorSource,
      createdAt: input.createdAt
    }));
  });
  const actionIds = records.filter((record) => ["task", "decision", "risk", "stop_loss", "monitor"].includes(record.kind)).map((record) => record.id);
  const linkedSources = new Set(proposedTraces.map((trace) => trace.source.id));
  const pursuedCriteria = new Set(proposedTraces.filter((trace) => ["pursues_criterion", "protects_criterion", "requires_criterion"].includes(trace.relation)).map((trace) => trace.target.id));
  const requiredCriteria = input.bundle.criteria.filter((criterion) =>
    criterion.content.atomicity.mode === "leaf" && criterion.content.obligationTier === "required" && criterion.content.lifecycleState === "active"
  ).map((criterion) => criterion.entityId);
  const methodHandoffGaps = input.methodProposal
    ? [...new Set(input.methodProposal.taskCandidates.flatMap((candidate) => candidate.missingProjectFields))].sort()
    : [];
  const inventoryHash = hashJson(records);
  const proposalHash = hashJson({ inventoryHash, links, proposedTraces });
  const diagnostics = {
    untracedActionIds: actionIds.filter((id) => !linkedSources.has(id)).sort(),
    uncoveredRequiredCriterionIds: requiredCriteria.filter((id) => !pursuedCriteria.has(id)).sort(),
    invalidLinkMessages,
    methodHandoffGaps
  };
  return {
    projectId: project.projectId,
    inventoryHash,
    proposalHash,
    records,
    proposedTraces,
    diagnostics,
    approvable: Object.values(diagnostics).every((items) => items.length === 0),
    semanticBoundary: "This audit proves recorded planning-to-intent coverage only. Task completion, route selection, and method output never establish that an outcome criterion holds."
  };
}
