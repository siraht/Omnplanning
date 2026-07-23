import { performance } from "node:perf_hooks";
import { domainSeparatedHash } from "./canonical.js";

/** Immutable normalized entity revision used by the M0 scale and persistence spike. */
export type SpikeComponentRevision = {
  entityId: string;
  revisionId: string;
  kind: "criterion" | "verification_policy";
  payload: Record<string, unknown>;
  componentHash: string;
};

/** Structurally shared approved manifest containing revision references rather than copied entities. */
export type SpikeManifest = {
  artifactId: string;
  revisionId: string;
  version: number;
  componentRevisionIds: string[];
  semanticRootHash: string;
};

/** One indexed intent-to-pursuit relationship in the spike corpus. */
export type SpikeTraceEdge = {
  edgeId: string;
  sourceId: string;
  targetId: string;
  relationship: "serves" | "protects" | "informs";
};

/** Honest bounded query receipt for a reverse-trace neighborhood. */
export type SpikeTraversalReceipt = {
  edges: SpikeTraceEdge[];
  examined: number;
  totalMatching: number;
  completeness: "complete_recorded_graph" | "budget_ended";
  nextOffset?: number;
};

/** Append-only approval event sufficient to rebuild the latest manifest projection. */
export type SpikeApprovalEvent = {
  sequence: number;
  eventType: "isa_manifest_approved";
  manifest: SpikeManifest;
};

/** Rebuilt projection over an ordered event stream. */
export type SpikeProjection = {
  latestByArtifact: Map<string, SpikeManifest>;
  lastSequence: number;
  projectionHash: string;
};

/** Hash one immutable normalized component revision. */
export function spikeComponentHash(value: Omit<SpikeComponentRevision, "componentHash">): string {
  return domainSeparatedHash("omnplanning:isa:component:v1\0", "isa-component-v1:", value);
}

/** Hash a manifest's normative content independently of actor/time envelope provenance. */
export function spikeSemanticRoot(value: Omit<SpikeManifest, "semanticRootHash">): string {
  const normalized = { ...value, componentRevisionIds: [...value.componentRevisionIds].sort() };
  return domainSeparatedHash("omnplanning:isa:semantic:v1\0", "isa-sem-v1:", normalized);
}

/** Build an immutable component revision while keeping identity separate from content. */
export function createSpikeComponent(
  entityId: string,
  revisionId: string,
  payload: Record<string, unknown>
): SpikeComponentRevision {
  const base = { entityId, revisionId, kind: "criterion" as const, payload };
  return { ...base, componentHash: spikeComponentHash(base) };
}

/** Build an approved structurally shared manifest from exact component revisions. */
export function createSpikeManifest(
  artifactId: string,
  revisionId: string,
  version: number,
  componentRevisionIds: string[]
): SpikeManifest {
  const base = { artifactId, revisionId, version, componentRevisionIds: [...componentRevisionIds].sort() };
  return { ...base, semanticRootHash: spikeSemanticRoot(base) };
}

/** Rebuild a deterministic latest-manifest projection from ordered approval events. */
export function rebuildSpikeProjection(events: SpikeApprovalEvent[]): SpikeProjection {
  const latestByArtifact = new Map<string, SpikeManifest>();
  let expected = 1;
  for (const event of events) {
    if (event.sequence !== expected) throw new Error(`event sequence gap: expected ${expected}, received ${event.sequence}`);
    if (spikeSemanticRoot({
      artifactId: event.manifest.artifactId,
      revisionId: event.manifest.revisionId,
      version: event.manifest.version,
      componentRevisionIds: event.manifest.componentRevisionIds
    }) !== event.manifest.semanticRootHash) {
      throw new Error(`manifest semantic hash mismatch at sequence ${event.sequence}`);
    }
    const previous = latestByArtifact.get(event.manifest.artifactId);
    if (previous && event.manifest.version !== previous.version + 1) {
      throw new Error(`artifact version gap for ${event.manifest.artifactId}`);
    }
    latestByArtifact.set(event.manifest.artifactId, event.manifest);
    expected += 1;
  }
  const snapshot = [...latestByArtifact.entries()].sort(([left], [right]) => left.localeCompare(right));
  return {
    latestByArtifact,
    lastSequence: events.length,
    projectionHash: domainSeparatedHash("omnplanning:isa:projection:v1\0", "isa-projection-v1:", snapshot)
  };
}

/** Indexed reverse-trace lookup with explicit page and work budgets. */
export class SpikeReverseTraceIndex {
  private readonly byTarget = new Map<string, SpikeTraceEdge[]>();

  constructor(edges: SpikeTraceEdge[]) {
    for (const edge of edges) {
      const bucket = this.byTarget.get(edge.targetId) ?? [];
      bucket.push(edge);
      this.byTarget.set(edge.targetId, bucket);
    }
    for (const bucket of this.byTarget.values()) bucket.sort((left, right) => left.edgeId.localeCompare(right.edgeId));
  }

  /** Read one deterministic bounded reverse-trace page without scanning unrelated partitions. */
  reverse(targetId: string, options: { offset?: number; limit: number; workBudget: number }): SpikeTraversalReceipt {
    if (!Number.isSafeInteger(options.limit) || options.limit < 1) throw new TypeError("limit must be a positive integer");
    if (!Number.isSafeInteger(options.workBudget) || options.workBudget < 1) {
      throw new TypeError("workBudget must be a positive integer");
    }
    const bucket = this.byTarget.get(targetId) ?? [];
    const offset = options.offset ?? 0;
    const count = Math.min(options.limit, options.workBudget, Math.max(0, bucket.length - offset));
    const edges = bucket.slice(offset, offset + count);
    const complete = offset + edges.length >= bucket.length;
    return {
      edges,
      examined: edges.length,
      totalMatching: bucket.length,
      completeness: complete ? "complete_recorded_graph" : "budget_ended",
      ...(complete ? {} : { nextOffset: offset + edges.length })
    };
  }
}

/** Deterministic medium-scale corpus used before committing to the normalized storage design. */
export function buildMediumSpikeFixture(criteriaCount = 10_000, traceCount = 100_000): {
  components: SpikeComponentRevision[];
  edges: SpikeTraceEdge[];
  manifest: SpikeManifest;
} {
  if (criteriaCount < 1 || traceCount < criteriaCount) throw new TypeError("spike counts must cover every criterion");
  const components = Array.from({ length: criteriaCount }, (_, index) =>
    createSpikeComponent(`criterion-${index}`, `criterion-revision-${index}-1`, {
      statement: `Criterion ${index} remains probe-able under its frozen scope.`,
      obligationTier: index % 10 === 0 ? "required" : "target"
    })
  );
  const edges = Array.from({ length: traceCount }, (_, index) => ({
    edgeId: `edge-${index.toString().padStart(8, "0")}`,
    sourceId: `task-${index}`,
    targetId: `criterion-${index % criteriaCount}`,
    relationship: index % 3 === 0 ? "protects" as const : index % 3 === 1 ? "serves" as const : "informs" as const
  }));
  return {
    components,
    edges,
    manifest: createSpikeManifest("artifact-medium", "artifact-medium-revision-1", 1, components.map((item) => item.revisionId))
  };
}

/** Run one enforceable medium-scale spike and return transparent timings and proofs. */
export function runMediumStorageSpike(): Record<string, unknown> {
  const startedAt = performance.now();
  const fixture = buildMediumSpikeFixture();
  const builtAt = performance.now();
  const index = new SpikeReverseTraceIndex(fixture.edges);
  const indexedAt = performance.now();
  const traversal = index.reverse("criterion-777", { limit: 100, workBudget: 100 });
  const queriedAt = performance.now();
  const projection = rebuildSpikeProjection([
    { sequence: 1, eventType: "isa_manifest_approved", manifest: fixture.manifest }
  ]);
  const rebuiltAt = performance.now();
  return {
    corpus: { criteria: fixture.components.length, traces: fixture.edges.length },
    proofs: {
      semanticRootDeterministic: fixture.manifest.semanticRootHash === createSpikeManifest(
        fixture.manifest.artifactId,
        fixture.manifest.revisionId,
        fixture.manifest.version,
        [...fixture.manifest.componentRevisionIds].reverse()
      ).semanticRootHash,
      projectionRootMatches: projection.latestByArtifact.get("artifact-medium")?.semanticRootHash === fixture.manifest.semanticRootHash,
      indexedReverseTrace: traversal.totalMatching === 10 && traversal.completeness === "complete_recorded_graph"
    },
    timingsMs: {
      buildAndHash: builtAt - startedAt,
      reverseIndex: indexedAt - builtAt,
      indexedQuery: queriedAt - indexedAt,
      projectionRebuild: rebuiltAt - queriedAt,
      total: rebuiltAt - startedAt
    }
  };
}
