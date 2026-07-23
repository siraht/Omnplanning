import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { buildHierarchyEvaluationContext } from "./hierarchy.js";
import { runISASQLiteBenchmark } from "./sqliteBenchmark.js";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const uuid = (index: number) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;

export type ISAReleaseBenchmarkOptions = {
  smallCriteria?: number;
  smallTraces?: number;
  mediumCriteria?: number;
  mediumTraces?: number;
  largeCriteria?: number;
  largeTraces?: number;
  hierarchyArtifacts?: number;
  hierarchyCriteria?: number;
};

function sqliteTier(name: "small" | "medium" | "large", criteria: number, traces: number, budgetMs: number) {
  const started = performance.now();
  const result = runISASQLiteBenchmark(criteria, traces);
  const observedMs = performance.now() - started;
  return {
    name, criteria, traces, cacheState: "fresh in-memory SQLite; process runtime may be warm", completeness: "complete",
    observedMs, projectionRebuildMs: result.projectionRebuildMs, reverseTraceQueryP95Ms: result.reverseTraceQueryP95Ms,
    criterionPageP95Ms: result.criterionPageP95Ms,
    queryPlanUsesReverseIndex: (result.queryPlan as string[]).some((line) => line.includes("idx_isa_trace_reverse")),
    queryPlanUsesCriterionBrowseIndex: (result.criterionBrowseQueryPlan as string[]).some((line) => line.includes("idx_isa_criterion_browse")),
    structuralSharingProven: result.structuralSharingProven, budgetMs,
    withinBudget: observedMs <= budgetMs
      && Number(result.reverseTraceQueryP95Ms) <= 200
      && Number(result.criterionPageP95Ms) <= 200
      && (result.criterionBrowseQueryPlan as string[]).some((line) => line.includes("idx_isa_criterion_browse"))
  };
}

function hierarchyTier(artifactCount: number, criterionCount: number) {
  const artifacts = Array.from({ length: artifactCount }, (_, index) => ({
    artifactId: `isa_${uuid(index + 1)}`, version: 1, semanticRootHash: `isa-sem-v1:${digest(`artifact:${index}`)}`
  }));
  const criteriaPerChild = Math.ceil(criterionCount / Math.max(1, artifactCount - 1));
  let allocated = 0;
  const memberships = artifacts.slice(1).map((child, index) => {
    const count = Math.min(criteriaPerChild, criterionCount - allocated);
    const childCriterionIds = Array.from({ length: Math.max(1, count) }, (_, criterionIndex) => `criterion-${index + 1}-${criterionIndex + 1}`);
    allocated += count;
    return {
      membershipId: `ihm_${uuid(10_000 + index)}`, membershipRevisionId: `ihmr_${uuid(20_000 + index)}`,
      ownerParentArtifactId: artifacts[0]!.artifactId, parentSemanticRootHash: artifacts[0]!.semanticRootHash,
      childArtifactId: child.artifactId, childSemanticRootHash: child.semanticRootHash,
      allocation: { parentCriterionId: `portfolio-criterion-${index + 1}`, childCriterionIds, mode: "all" as const },
      inheritedConstraints: [], createdAt: "2026-07-23T00:00:00.000Z"
    };
  });
  const started = performance.now();
  const context = buildHierarchyEvaluationContext({ artifacts, memberships });
  const fullContextMs = performance.now() - started;
  const sliceStarted = performance.now();
  const slice = buildHierarchyEvaluationContext({ artifacts: artifacts.slice(0, 2), memberships: memberships.slice(0, 1) });
  const boundedSliceMs = performance.now() - sliceStarted;
  return {
    name: "hierarchy" as const, artifactCount, criterionCount: allocated, cacheState: "in-process immutable inputs",
    completeness: context.completeness, fullContextMs, boundedSliceMs, contextHash: context.contextHash,
    boundedSliceHash: slice.contextHash, fullBudgetMs: 10_000, boundedSliceBudgetMs: 200,
    withinBudget: context.completeness === "complete_recorded_forest" && fullContextMs <= 10_000 && boundedSliceMs <= 200
  };
}

/** Run release-scale persistence, reverse-index, and hierarchy acceptance tiers with explicit budgets. */
export function runISAReleaseBenchmarks(options: ISAReleaseBenchmarkOptions = {}) {
  const sizes = {
    small: [options.smallCriteria ?? 100, options.smallTraces ?? 1_000, 100] as const,
    medium: [options.mediumCriteria ?? 10_000, options.mediumTraces ?? 100_000, 2_000] as const,
    large: [options.largeCriteria ?? 50_000, options.largeTraces ?? 500_000, 15_000] as const
  };
  const tiers = [
    sqliteTier("small", ...sizes.small), sqliteTier("medium", ...sizes.medium), sqliteTier("large", ...sizes.large),
    hierarchyTier(options.hierarchyArtifacts ?? 100, options.hierarchyCriteria ?? 50_000)
  ];
  return {
    benchmark: "isa-m8-release-scale",
    referenceDisclosure: {
      declaredReference: "4 dedicated x86-64 vCPU, 16 GiB RAM, local SSD, Node 24",
      actual: { node: process.version, platform: process.platform, architecture: process.arch },
      calibration: "Local acceptance run; SQLite tiers are fresh in-memory runs and do not claim persistent-SSD field performance."
    },
    tiers,
    withinBudget: tiers.every((tier) => tier.withinBudget),
    boundaries: [
      "The hierarchy full-context tier is an acceptance stress test; interactive clients request bounded slices rather than rendering all criteria.",
      "Cancellation and honest traversal exhaustion are contract tests because this synchronous microbenchmark completes each declared corpus.",
      "These timings establish software regression budgets on this host, not universal latency guarantees."
    ]
  };
}
