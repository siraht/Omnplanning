import { performance } from "node:perf_hooks";
import { domainSeparatedHash } from "./canonical.js";
import { PlanningRepository } from "../storage/repository.js";

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

/** Exercise the real normalized SQLite schema at the ratified M2 reference scale. */
export function runISASQLiteBenchmark(criteriaCount = 10_000, traceCount = 100_000): Record<string, unknown> {
  const storage = new PlanningRepository(":memory:");
  try {
    const db = storage.db;
    const artifactId = "isa-benchmark-artifact";
    const firstManifest = "isar-benchmark-v1";
    const secondManifest = "isar-benchmark-v2";
    const semanticHash = `isa-sem-v1:${"a".repeat(64)}`;
    const envelopeHash = `isa-env-v1:${"b".repeat(64)}`;
    const impactHash = `isa-impact-v1:${"c".repeat(64)}`;
    const started = performance.now();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO isa_artifacts(id, scope_type, scope_id, current_approved_version,
           current_manifest_revision_id, current_semantic_root_hash, current_manifest_envelope_hash,
           created_at, updated_at) VALUES (?, 'system', ?, 1, ?, ?, ?, ?, ?)`
      ).run(artifactId, artifactId, firstManifest, semanticHash, envelopeHash, "2026-07-23T00:00:00.000Z", "2026-07-23T00:00:00.000Z");
      const insertManifest = db.prepare(
        `INSERT INTO isa_manifests(revision_id, artifact_id, status, approved_version,
           candidate_semantic_root_hash, candidate_manifest_envelope_hash, impact_preview_hash,
           bundle_json, creator_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', '{}', ?)`
      );
      insertManifest.run(firstManifest, artifactId, "approved", 1, semanticHash, envelopeHash, impactHash, "2026-07-23T00:00:00.000Z");
      insertManifest.run(secondManifest, artifactId, "candidate", null, semanticHash, envelopeHash, impactHash, "2026-07-23T00:01:00.000Z");
      const insertComponent = db.prepare(
        `INSERT INTO isa_component_revisions(revision_id, entity_type, entity_id, schema_version,
           component_hash, revision_json, created_at) VALUES (?, 'criterion', ?, 1, ?, ?, ?)`
      );
      const insertSelection = db.prepare(
        `INSERT INTO isa_manifest_components(manifest_revision_id, revision_id, component_role, entity_id, component_hash)
         VALUES (?, ?, 'criterion', ?, ?)`
      );
      for (let index = 0; index < criteriaCount; index += 1) {
        const entityId = `criterion-${index.toString().padStart(6, "0")}`;
        const revisionId = `criterion-revision-${index.toString().padStart(6, "0")}`;
        const componentHash = domainSeparatedHash("omnplanning:isa:benchmark-component:v1\0", "isa-component-v1:", { entityId, revisionId });
        insertComponent.run(revisionId, entityId, componentHash, JSON.stringify({ entityId, revisionId, componentHash, content: { displayKey: `ISC-${index + 1}`, statement: `Benchmark criterion ${index}` } }), "2026-07-23T00:00:00.000Z");
        insertSelection.run(firstManifest, revisionId, entityId, componentHash);
        insertSelection.run(secondManifest, revisionId, entityId, componentHash);
      }
      db.exec("CREATE TEMP TABLE benchmark_traces(edge_id TEXT PRIMARY KEY, source_id TEXT, target_id TEXT, relation TEXT, lifecycle TEXT)");
      const insertStagedTrace = db.prepare(
        "INSERT INTO benchmark_traces(edge_id, source_id, target_id, relation, lifecycle) VALUES (?, ?, ?, 'pursues_criterion', 'approved')"
      );
      for (let index = 0; index < traceCount; index += 1) insertStagedTrace.run(
        `edge-${index.toString().padStart(7, "0")}`,
        `task-${index.toString().padStart(7, "0")}`,
        `criterion-${(index % criteriaCount).toString().padStart(6, "0")}`
      );
    })();
    const projectionStarted = performance.now();
    db.transaction(() => {
      db.prepare("DELETE FROM isa_trace_projection WHERE manifest_revision_id = ?").run(firstManifest);
      db.prepare(
        `INSERT INTO isa_trace_projection(artifact_id, manifest_revision_id, edge_id, source_id, target_id, relation, lifecycle)
         SELECT ?, ?, edge_id, source_id, target_id, relation, lifecycle FROM benchmark_traces ORDER BY edge_id`
      ).run(artifactId, firstManifest);
      const insertCriterion = db.prepare(
        `INSERT INTO isa_criterion_projection(artifact_id, manifest_revision_id, criterion_id, criterion_revision_id,
         parent_id, ancestor_ids_json, display_key, obligation_tier, lifecycle_state, search_text)
         VALUES (?, ?, ?, ?, NULL, '[]', ?, 'required', 'active', ?)`
      );
      for (let index = 0; index < criteriaCount; index += 1) {
        const entityId = `criterion-${index.toString().padStart(6, "0")}`;
        insertCriterion.run(artifactId, firstManifest, entityId, `criterion-revision-${index.toString().padStart(6, "0")}`, `ISC-${index + 1}`, `isc-${index + 1} benchmark criterion ${index}`);
      }
    })();
    const projectionRebuildMs = performance.now() - projectionStarted;
    const targetId = `criterion-${Math.floor(criteriaCount / 2).toString().padStart(6, "0")}`;
    const query = db.prepare(
      `SELECT edge_id, source_id, relation FROM isa_trace_projection
       WHERE artifact_id = ? AND target_id = ? ORDER BY relation, edge_id LIMIT 200`
    );
    const queryRuns: number[] = [];
    let reverseTraceMatches = 0;
    for (let run = 0; run < 9; run += 1) {
      const queryStarted = performance.now();
      reverseTraceMatches = query.all(artifactId, targetId).length;
      queryRuns.push(performance.now() - queryStarted);
    }
    const projectionRows = db.prepare(
      `SELECT edge_id, source_id, target_id, relation, lifecycle FROM isa_trace_projection
       WHERE artifact_id = ? AND manifest_revision_id = ? ORDER BY edge_id`
    ).all(artifactId, firstManifest);
    const projectionHash = domainSeparatedHash("omnplanning:isa:benchmark-projection:v1\0", "isa-projection-v1:", projectionRows);
    const totalMs = performance.now() - started;
    const componentCount = Number((db.prepare("SELECT COUNT(*) AS count FROM isa_component_revisions").get() as { count: number }).count);
    const selectionCount = Number((db.prepare("SELECT COUNT(*) AS count FROM isa_manifest_components").get() as { count: number }).count);
    const queryPlan = (db.prepare(
      `EXPLAIN QUERY PLAN SELECT edge_id FROM isa_trace_projection
       WHERE artifact_id = ? AND target_id = ? ORDER BY relation, edge_id LIMIT 200`
    ).all(artifactId, targetId) as Array<{ detail: string }>).map((row) => row.detail);
    const criterionPageQuery = db.prepare(
      `SELECT criterion_id, display_key FROM isa_criterion_projection WHERE artifact_id = ? AND manifest_revision_id = ?
       AND search_text LIKE ? ORDER BY display_key, criterion_id LIMIT 250`
    );
    const criterionPageRuns: number[] = [];
    let criterionPageMatches = 0;
    for (let run = 0; run < 9; run += 1) {
      const pageStarted = performance.now();
      criterionPageMatches = criterionPageQuery.all(artifactId, firstManifest, "%benchmark criterion 25%").length;
      criterionPageRuns.push(performance.now() - pageStarted);
    }
    const criterionBrowseQueryPlan = (db.prepare(
      `EXPLAIN QUERY PLAN SELECT criterion_id FROM isa_criterion_projection WHERE artifact_id = ? AND manifest_revision_id = ?
       ORDER BY display_key, criterion_id LIMIT 250`
    ).all(artifactId, firstManifest) as Array<{ detail: string }>).map((row) => row.detail);
    return {
      benchmark: "isa-m2-sqlite-normalized-ledger",
      criteriaCount,
      traceCount,
      componentCount,
      selectionCount,
      structuralSharingProven: componentCount === criteriaCount && selectionCount === criteriaCount * 2,
      projectionRebuildMs,
      reverseTraceQueryP95Ms: percentile(queryRuns, 0.95),
      reverseTraceMatches,
      criterionPageP95Ms: percentile(criterionPageRuns, 0.95),
      criterionPageMatches,
      criterionBrowseQueryPlan,
      projectionHash,
      queryPlan,
      totalMs,
      budgets: { totalMs: 2_000, projectionRebuildMs: 2_000, reverseTraceQueryP95Ms: 200, criterionPageP95Ms: 200 },
      withinBudget: totalMs <= 2_000 && projectionRebuildMs <= 2_000 && percentile(queryRuns, 0.95) <= 200 && percentile(criterionPageRuns, 0.95) <= 200,
      limitations: [
        "This isolates normalized SQLite persistence, structural sharing, projection rebuild, and indexed lookup; semantic bundle validation is covered by repository acceptance tests.",
        "In-memory SQLite removes filesystem variance; release rehearsal must repeat on the declared persistent reference host."
      ]
    };
  } finally {
    storage.close();
  }
}
