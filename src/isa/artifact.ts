import { randomUUID } from "node:crypto";
import { canonicalJson, domainSeparatedHash } from "./canonical.js";
import { idealStateBundleSchema, type IdealStateBundle } from "./domain.js";
import { normalizeApplicability } from "./rules.js";
import { validateIdealStateBundle, type ISADiagnostic } from "./validation.js";

type RevisionShape = {
  entityType: string;
  entityId: string;
  revisionId: string;
  schemaVersion: 1;
  createdAt: string;
  actorSource: { actorId: string; actorType: "user" | "system" | "ai" | "import" | "engine"; source: string };
  provenance: string[];
  content: unknown;
  componentHash: string;
};

/** Allocate a type-prefixed UUIDv4 without deriving stable identity from content. */
export function createISAId(prefix: string, generate: () => string = randomUUID): string {
  if (!/^[a-z][a-z0-9]*$/.test(prefix)) throw new TypeError("ISA ID prefix must be lower-case alphanumeric");
  const uuid = generate().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid)) {
    throw new TypeError("ISA identity generator must return a UUIDv4");
  }
  return `${prefix}_${uuid}`;
}

function deepNormalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(deepNormalize).sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const normalized = Object.fromEntries(
      Object.keys(record).sort().map((key) => [key, deepNormalize(record[key])])
    ) as Record<string, unknown>;
    if (
      normalized.kind === "conditional"
      && normalized.languageVersion === "isa-applicability/1"
      && normalized.expression
    ) {
      normalized.expression = normalizeApplicability(normalized.expression as Parameters<typeof normalizeApplicability>[0]);
    }
    return normalized;
  }
  return value;
}

/** Normalize every set-like ISA collection while preserving typed semantic distinctions. */
export function normalizeIdealStateBundle(input: unknown): IdealStateBundle {
  const parsed = idealStateBundleSchema.parse(input);
  return idealStateBundleSchema.parse(deepNormalize(parsed));
}

/** Hash one entity's stable identity and semantic content, excluding revision-envelope provenance. */
export function isaComponentHash(revision: RevisionShape): string {
  return domainSeparatedHash("omnplanning:isa:component:v1\0", "isa-component-v1:", {
    entityType: revision.entityType,
    entityId: revision.entityId,
    schemaVersion: revision.schemaVersion,
    content: revision.content
  });
}

function rehashRevision<T extends RevisionShape>(revision: T): T {
  return { ...revision, componentHash: isaComponentHash(revision) };
}

function revisions(bundle: IdealStateBundle): RevisionShape[] {
  return [
    ...bundle.principalStatements,
    ...bundle.intentFacets,
    bundle.problem,
    bundle.vision,
    bundle.goal,
    ...bundle.stakeholders,
    ...bundle.stakeholderTensions,
    ...bundle.principles,
    ...bundle.constraints,
    ...bundle.outOfScope,
    ...bundle.assumptions,
    ...bundle.measurementDefinitions,
    ...bundle.criteria,
    ...bundle.verificationPolicies,
    ...bundle.fog,
    ...bundle.normativeTraceEdges
  ];
}

function selectedRevisionIds(bundle: IdealStateBundle): Set<string> {
  return new Set([
    bundle.artifact.problemRevisionId,
    bundle.artifact.visionRevisionId,
    bundle.artifact.goalRevisionId,
    ...bundle.artifact.principalStatementRevisionIds,
    ...bundle.artifact.intentFacetRevisionIds,
    ...bundle.artifact.stakeholderRevisionIds,
    ...bundle.artifact.stakeholderTensionRevisionIds,
    ...bundle.artifact.principleRevisionIds,
    ...bundle.artifact.constraintRevisionIds,
    ...bundle.artifact.outOfScopeRevisionIds,
    ...bundle.artifact.criterionRevisionIds,
    ...bundle.artifact.fogRevisionIds,
    ...bundle.artifact.normativeAssumptionRevisionIds,
    ...bundle.artifact.normativeMeasurementDefinitionRevisionIds,
    ...bundle.artifact.normativeTraceEdgeRevisionIds,
    ...bundle.criteria.flatMap((criterion) => criterion.content.verificationPolicyRevisionId ?? [])
  ]);
}

function artifactSemanticFields(bundle: IdealStateBundle): Record<string, unknown> {
  const artifact = structuredClone(bundle.artifact) as unknown as Record<string, unknown>;
  for (const key of [
    "version", "revisionId", "createdAt", "approvedAt", "actorSource", "semanticRootHash", "manifestEnvelopeHash",
    "problemRevisionId", "visionRevisionId", "goalRevisionId", "principalStatementRevisionIds", "intentFacetRevisionIds",
    "stakeholderRevisionIds", "stakeholderTensionRevisionIds", "principleRevisionIds", "constraintRevisionIds",
    "outOfScopeRevisionIds", "criterionRevisionIds", "fogRevisionIds", "normativeAssumptionRevisionIds",
    "normativeMeasurementDefinitionRevisionIds", "normativeTraceEdgeRevisionIds"
  ]) delete artifact[key];
  const selected = selectedRevisionIds(bundle);
  const components = revisions(bundle)
    .filter((revision) => selected.has(revision.revisionId))
    .map((revision) => ({ entityType: revision.entityType, entityId: revision.entityId, componentHash: revision.componentHash }))
    .sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
  return { artifact, components };
}

/** Compute the normative root independently of approval number and provenance envelope. */
export function idealStateSemanticRoot(bundle: IdealStateBundle): string {
  return domainSeparatedHash("omnplanning:isa:semantic:v1\0", "isa-sem-v1:", artifactSemanticFields(bundle));
}

/** Compute the approval envelope hash over exact revisions and provenance. */
export function idealStateManifestEnvelopeHash(bundle: IdealStateBundle): string {
  const artifact = structuredClone(bundle.artifact) as unknown as Record<string, unknown>;
  delete artifact.semanticRootHash;
  delete artifact.manifestEnvelopeHash;
  const selected = selectedRevisionIds(bundle);
  const envelopes = revisions(bundle)
    .filter((revision) => selected.has(revision.revisionId))
    .sort((left, right) => left.revisionId.localeCompare(right.revisionId));
  return domainSeparatedHash("omnplanning:isa:manifest-envelope:v1\0", "isa-env-v1:", {
    artifact,
    semanticRootHash: bundle.artifact.semanticRootHash,
    selectedRevisionEnvelopes: envelopes
  });
}

/** Recompute component, semantic-root, and manifest-envelope hashes in dependency order. */
export function rehashIdealStateBundle(input: unknown): IdealStateBundle {
  const normalized = normalizeIdealStateBundle(input);
  const base = {
    ...normalized,
    principalStatements: normalized.principalStatements.map(rehashRevision),
    intentFacets: normalized.intentFacets.map(rehashRevision),
    problem: rehashRevision(normalized.problem),
    vision: rehashRevision(normalized.vision),
    goal: rehashRevision(normalized.goal),
    stakeholders: normalized.stakeholders.map(rehashRevision),
    stakeholderTensions: normalized.stakeholderTensions.map(rehashRevision),
    principles: normalized.principles.map(rehashRevision),
    constraints: normalized.constraints.map(rehashRevision),
    outOfScope: normalized.outOfScope.map(rehashRevision),
    assumptions: normalized.assumptions.map(rehashRevision),
    measurementDefinitions: normalized.measurementDefinitions.map(rehashRevision),
    criteria: normalized.criteria.map(rehashRevision),
    fog: normalized.fog.map(rehashRevision)
  };
  const hashByEntity = new Map(revisions({
    ...base,
    verificationPolicies: normalized.verificationPolicies,
    normativeTraceEdges: normalized.normativeTraceEdges
  }).map((revision) => [revision.entityId, revision.componentHash]));
  const verificationPolicies = normalized.verificationPolicies.map((policy) => rehashRevision({
    ...policy,
    content: {
      ...policy.content,
      criterionRevisionHash: hashByEntity.get(policy.content.criterionId) ?? policy.content.criterionRevisionHash
    }
  }));
  for (const policy of verificationPolicies) hashByEntity.set(policy.entityId, policy.componentHash);
  const normativeTraceEdges = normalized.normativeTraceEdges.map((edge) => rehashRevision({
    ...edge,
    content: {
      ...edge.content,
      sourceRevisionHash: hashByEntity.get(edge.content.sourceId) ?? edge.content.sourceRevisionHash,
      targetRevisionHash: hashByEntity.get(edge.content.targetId) ?? edge.content.targetRevisionHash
    }
  }));
  // Component hashes participate in the canonical ordering of revision sets. Normalize
  // once more after resolving all cross-revision hashes so the returned aggregate is
  // already at its fixed point rather than requiring a second rehash pass to reorder it.
  const withComponents = normalizeIdealStateBundle({ ...base, verificationPolicies, normativeTraceEdges });
  const semanticRootHash = idealStateSemanticRoot(withComponents);
  const withRoot = idealStateBundleSchema.parse({
    ...withComponents,
    artifact: { ...withComponents.artifact, semanticRootHash }
  });
  return idealStateBundleSchema.parse({
    ...withRoot,
    artifact: { ...withRoot.artifact, manifestEnvelopeHash: idealStateManifestEnvelopeHash(withRoot) }
  });
}

export type FinalizeISAResult = {
  ok: boolean;
  diagnostics: ISADiagnostic[];
  bundle?: IdealStateBundle;
};

/**
 * Create a hash-complete ISA value from caller-supplied identities and timestamps.
 * Allocation and clocks stay outside this function so replaying a draft is pure.
 */
export function createIdealStateBundle(input: unknown): FinalizeISAResult {
  return finalizeIdealStateBundle(structuredClone(input));
}

/** Create a canonical hash-complete aggregate, refusing semantic invalidity without mutation. */
export function finalizeIdealStateBundle(input: unknown): FinalizeISAResult {
  const before = validateIdealStateBundle(input);
  if (!before.bundle) return { ok: false, diagnostics: before.diagnostics };
  const bundle = rehashIdealStateBundle(before.bundle);
  const after = validateIdealStateBundle(bundle);
  return { ok: after.ok, diagnostics: after.diagnostics, bundle };
}

export type ISADiff = {
  fromSemanticRootHash: string;
  toSemanticRootHash: string;
  semanticallyEqual: boolean;
  addedEntityIds: string[];
  removedEntityIds: string[];
  changedEntityIds: string[];
  unchangedEntityIds: string[];
};

/** Diff normalized component semantics by stable entity identity rather than display order. */
export function diffIdealStateBundles(beforeInput: unknown, afterInput: unknown): ISADiff {
  const before = rehashIdealStateBundle(beforeInput);
  const after = rehashIdealStateBundle(afterInput);
  const left = new Map(revisions(before).map((revision) => [revision.entityId, revision.componentHash]));
  const right = new Map(revisions(after).map((revision) => [revision.entityId, revision.componentHash]));
  const addedEntityIds = [...right.keys()].filter((id) => !left.has(id)).sort();
  const removedEntityIds = [...left.keys()].filter((id) => !right.has(id)).sort();
  const shared = [...left.keys()].filter((id) => right.has(id));
  const changedEntityIds = shared.filter((id) => left.get(id) !== right.get(id)).sort();
  const unchangedEntityIds = shared.filter((id) => left.get(id) === right.get(id)).sort();
  return {
    fromSemanticRootHash: before.artifact.semanticRootHash,
    toSemanticRootHash: after.artifact.semanticRootHash,
    semanticallyEqual: before.artifact.semanticRootHash === after.artifact.semanticRootHash,
    addedEntityIds,
    removedEntityIds,
    changedEntityIds,
    unchangedEntityIds
  };
}
