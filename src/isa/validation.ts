import type { z } from "zod";
import {
  idealStateBundleSchema,
  type IdealStateBundle,
  type IdealStateCriterionRevision,
  type TraceEdgeRevision
} from "./domain.js";

export type ISADiagnosticSeverity = "error" | "warning" | "advisory";

export type ISADiagnostic = {
  severity: ISADiagnosticSeverity;
  code: string;
  path: string;
  message: string;
  repair: string;
};

export type ISAValidationResult = {
  ok: boolean;
  diagnostics: ISADiagnostic[];
  bundle?: IdealStateBundle;
};

function diagnostic(
  severity: ISADiagnosticSeverity,
  code: string,
  path: string,
  message: string,
  repair: string
): ISADiagnostic {
  return { severity, code, path, message, repair };
}

function zodDiagnostics(error: z.ZodError): ISADiagnostic[] {
  return error.issues.map((issue) => diagnostic(
    "error",
    "invalid_contract",
    issue.path.map(String).join(".") || "bundle",
    issue.message,
    "Correct this field against the live ISA JSON Schema; do not discard or coerce the invalid value."
  ));
}

function duplicateValues(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates].sort();
}

function cycleFromParents(criteria: IdealStateCriterionRevision[]): string[] | undefined {
  const parents = new Map(criteria.map((criterion) => [criterion.entityId, criterion.content.parentId]));
  for (const start of parents.keys()) {
    const path: string[] = [];
    const index = new Map<string, number>();
    let current: string | undefined = start;
    while (current) {
      const prior = index.get(current);
      if (prior !== undefined) return [...path.slice(prior), current];
      index.set(current, path.length);
      path.push(current);
      current = parents.get(current);
    }
  }
  return undefined;
}

function dependencyCycle(criteria: IdealStateCriterionRevision[]): string[] | undefined {
  const graph = new Map(criteria.map((criterion) => [
    criterion.entityId,
    criterion.content.relationships
      .filter((relationship) => relationship.relation === "depends_on")
      .map((relationship) => relationship.targetCriterionId)
  ]));
  const active = new Set<string>();
  const complete = new Set<string>();
  const path: string[] = [];
  const visit = (id: string): string[] | undefined => {
    if (active.has(id)) return [...path.slice(path.indexOf(id)), id];
    if (complete.has(id)) return undefined;
    active.add(id);
    path.push(id);
    for (const target of graph.get(id) ?? []) {
      const cycle = visit(target);
      if (cycle) return cycle;
    }
    path.pop();
    active.delete(id);
    complete.add(id);
    return undefined;
  };
  for (const id of graph.keys()) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return undefined;
}

function allRevisionIds(bundle: IdealStateBundle): Set<string> {
  return new Set([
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
  ].map((revision) => revision.revisionId));
}

function traceCoverage(edges: TraceEdgeRevision[]): {
  pursued: Set<string>;
  measured: Set<string>;
} {
  const pursued = new Set<string>();
  const measured = new Set<string>();
  for (const edge of edges) {
    if (["pursues_criterion", "protects_criterion", "informs_decision", "monitor_for_criterion"].includes(edge.content.relation)) {
      pursued.add(edge.content.targetId);
    }
    if (["measures_criterion", "evidence_for_criterion"].includes(edge.content.relation)) measured.add(edge.content.targetId);
  }
  return { pursued, measured };
}

/** Validate one normalized artifact aggregate and return precise, repair-oriented diagnostics. */
export function validateIdealStateBundle(input: unknown): ISAValidationResult {
  const parsed = idealStateBundleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, diagnostics: zodDiagnostics(parsed.error) };
  const bundle = parsed.data;
  const diagnostics: ISADiagnostic[] = [];
  const allRevisions = allRevisionIds(bundle);
  const manifestRefs = [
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
    ...bundle.artifact.normativeTraceEdgeRevisionIds
  ];
  for (const revisionId of manifestRefs) {
    if (!allRevisions.has(revisionId)) diagnostics.push(diagnostic(
      "error", "missing_manifest_revision", "artifact", `Manifest references missing revision ${revisionId}.`,
      "Restore the exact immutable revision or create a new candidate manifest that does not reference it."
    ));
  }
  for (const revisionId of allRevisions) {
    if (!manifestRefs.includes(revisionId) && !bundle.verificationPolicies.some((policy) => policy.revisionId === revisionId)) {
      diagnostics.push(diagnostic(
        "warning", "unselected_component_revision", revisionId, `Revision ${revisionId} is present but not selected by the manifest.`,
        "Remove it from the portable aggregate or select it explicitly; immutable storage may retain it outside the manifest."
      ));
    }
  }

  const everyRevision = [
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
  for (const duplicate of duplicateValues(everyRevision.map((item) => item.revisionId))) diagnostics.push(diagnostic(
    "error", "duplicate_revision_id", "bundle", `Revision ID ${duplicate} is reused.`,
    "Assign a new opaque revision ID; never overwrite or alias an immutable revision."
  ));
  for (const duplicate of duplicateValues(bundle.criteria.map((item) => item.entityId))) diagnostics.push(diagnostic(
    "error", "duplicate_criterion_id", "criteria", `Criterion ID ${duplicate} is reused.`,
    "Preserve one lineage identity and assign a new opaque ID to the distinct criterion."
  ));
  for (const duplicate of duplicateValues(bundle.criteria.map((item) => item.content.displayKey))) diagnostics.push(diagnostic(
    "error", "duplicate_display_key", "criteria", `Display key ${duplicate} is reused.`,
    "Allocate the next monotonic display key; never recycle a retired key."
  ));

  const criteria = new Map(bundle.criteria.map((criterion) => [criterion.entityId, criterion]));
  const policies = new Map(bundle.verificationPolicies.map((policy) => [policy.revisionId, policy]));
  const facets = new Map(bundle.intentFacets.map((facet) => [facet.entityId, facet]));
  const measurements = new Set(bundle.measurementDefinitions.map((measurement) => measurement.revisionId));
  for (const criterion of bundle.criteria) {
    const path = `criteria.${criterion.entityId}`;
    if (criterion.content.parentId && !criteria.has(criterion.content.parentId)) diagnostics.push(diagnostic(
      "error", "missing_parent_criterion", `${path}.parentId`, `Parent ${criterion.content.parentId} does not exist in this artifact.`,
      "Restore the selected parent revision or explicitly reparent the criterion in a candidate revision."
    ));
    const validAnchor = criterion.content.anchors.some((anchor) => {
      if (anchor.kind === "derived_claim") return Boolean(anchor.derivationRationale);
      return facets.get(anchor.id)?.content.reviewState === "reviewed";
    });
    if (!validAnchor) diagnostics.push(diagnostic(
      "error", "unanchored_criterion", `${path}.anchors`, "Criterion has no reviewed intent facet or justified derived-claim anchor.",
      "Link a reviewed facet grounded in a principal statement, or record and review the exact derived-claim rationale."
    ));
    if (criterion.content.atomicity.mode === "leaf") {
      const policy = criterion.content.verificationPolicyRevisionId
        ? policies.get(criterion.content.verificationPolicyRevisionId)
        : undefined;
      if (!policy) diagnostics.push(diagnostic(
        "error", "missing_verification_policy", `${path}.verificationPolicyRevisionId`, "Leaf has no selected authoritative verification policy revision.",
        "Create one two-sided policy for this exact criterion revision and select it before approval."
      ));
      else {
        if (policy.content.criterionId !== criterion.entityId || policy.content.criterionRevisionHash !== criterion.componentHash) {
          diagnostics.push(diagnostic(
            "error", "verification_binding_mismatch", `${path}.verificationPolicyRevisionId`, "Verification policy is not bound to this exact criterion ID and revision hash.",
            "Regenerate the policy against this criterion revision; do not reuse a policy from a different semantic version."
          ));
        }
        for (const check of policy.content.checks) {
          if (check.measurementDefinitionRevisionId && !measurements.has(check.measurementDefinitionRevisionId)) {
            diagnostics.push(diagnostic(
              "error", "missing_measurement_definition", `${path}.verification.${check.checkId}`,
              `Check references missing measurement revision ${check.measurementDefinitionRevisionId}.`,
              "Select the exact frozen measurement revision or remove the quantitative claim."
            ));
          }
        }
      }
    }
    if (criterion.content.protectedObligation && criterion.content.applicability.kind === "conditional") {
      if (!criterion.content.applicability.activationEventRequired || !criterion.content.applicability.protectedObligationBypassReviewed) {
        diagnostics.push(diagnostic(
          "error", "conditional_guardrail_bypass", `${path}.applicability`, "A protected obligation can disappear without a frozen activation event and explicit bypass review.",
          "Make the obligation unconditional, factor it into an enclosing required/all container, or bind a genuine route-specific safeguard to an auditable activation event."
        ));
      }
    }
  }

  const hierarchyCycle = cycleFromParents(bundle.criteria);
  if (hierarchyCycle) diagnostics.push(diagnostic(
    "error", "criterion_hierarchy_cycle", "criteria", `Criterion parent cycle: ${hierarchyCycle.join(" -> ")}.`,
    "Reparent at least one criterion through an explicit candidate revision; containers must form a forest."
  ));
  const causalCycle = dependencyCycle(bundle.criteria);
  if (causalCycle) diagnostics.push(diagnostic(
    "error", "criterion_dependency_cycle", "criteria.relationships", `Required dependency cycle: ${causalCycle.join(" -> ")}.`,
    "Replace the circular dependency with a time-indexed feedback model or remove the invalid direction."
  ));

  const childrenByParent = new Map<string, IdealStateCriterionRevision[]>();
  for (const criterion of bundle.criteria) {
    if (!criterion.content.parentId) continue;
    const children = childrenByParent.get(criterion.content.parentId) ?? [];
    children.push(criterion);
    childrenByParent.set(criterion.content.parentId, children);
  }
  for (const container of bundle.criteria.filter((criterion) => criterion.content.atomicity.mode === "container")) {
    const children = childrenByParent.get(container.entityId) ?? [];
    if (children.length === 0) diagnostics.push(diagnostic(
      "error", "empty_container", `criteria.${container.entityId}`, "Container has no probe-able leaf or subcontainer children.",
      "Add directly owned criteria or retire this articulation-only container."
    ));
    const tiers = new Set(children.map((child) => child.content.obligationTier));
    if (tiers.size > 1) diagnostics.push(diagnostic(
      "error", "mixed_obligation_composition", `criteria.${container.entityId}.compositionPolicy`, "One truth aggregation mixes required, target, or stretch obligations.",
      "Factor each obligation tier into a separate subcontainer and summarize their state distributions separately."
    ));
    if (container.content.compositionPolicy?.operator === "at_least" && container.content.compositionPolicy.threshold > children.length) {
      diagnostics.push(diagnostic(
        "error", "impossible_composition_threshold", `criteria.${container.entityId}.compositionPolicy`, "at_least threshold exceeds direct child count.",
        "Lower the threshold only if intent supports it, or add the genuinely required alternatives."
      ));
    }
    if (container.content.compositionPolicy?.operator !== "all" && children.some((child) => child.content.protectedObligation)) {
      diagnostics.push(diagnostic(
        "error", "bypassable_protected_obligation", `criteria.${container.entityId}.compositionPolicy`, "A protected obligation sits beneath a bypassable any/at_least branch.",
        "Move shared protected obligations into an enclosing required/all container."
      ));
    }
  }

  const { pursued } = traceCoverage(bundle.normativeTraceEdges);
  for (const criterion of bundle.criteria.filter((item) => item.content.obligationTier === "required" && item.content.atomicity.mode === "leaf")) {
    if (!pursued.has(criterion.entityId)) diagnostics.push(diagnostic(
      "warning", "required_criterion_without_path", `criteria.${criterion.entityId}`, "Required criterion has no recorded pursuit, protection, decision, or monitor trace.",
      "Link a credible path, record accepted evidence that it already holds, or explicitly mark no path and replan."
    ));
  }
  for (const facet of bundle.intentFacets.filter((item) => item.content.reviewState === "reviewed" && item.content.materiality === "load_bearing")) {
    if (!bundle.criteria.some((criterion) => criterion.content.anchors.some((anchor) => anchor.kind === "intent_facet" && anchor.id === facet.entityId))) {
      diagnostics.push(diagnostic(
        "error", "uncovered_intent_facet", `intentFacets.${facet.entityId}`, "Reviewed load-bearing intent facet has no criterion coverage.",
        "Add an anchored criterion or explicitly revise the facet's materiality/review decision."
      ));
    }
  }
  if (["task", "case"].includes(bundle.artifact.scopeType)) {
    const activeFog = bundle.fog.filter((item) => item.content.inScope && ["captured", "question_stated", "researchable", "blocked"].includes(item.content.disposition));
    if (activeFog.length > 0) diagnostics.push(diagnostic(
      "error", "bounded_scope_undispositioned_fog", "fog", `Bounded scope retains ${activeFog.length} undispositioned in-scope fog item(s).`,
      "Research, decide, transfer, accept residual uncertainty, or explicitly drop each in-scope item before closure."
    ));
  }
  if (bundle.artifact.governanceProfile === "governed" && bundle.stakeholders.length === 0) diagnostics.push(diagnostic(
    "error", "governed_scope_without_stakeholders", "stakeholders", "Governed artifact has no explicit affected-stakeholder review.",
    "Record affected roles and authority even when the review concludes there are no external stakeholders."
  ));

  const componentEntityIds = new Set(everyRevision.map((item) => item.entityId));
  for (const edge of bundle.normativeTraceEdges) {
    if (!componentEntityIds.has(edge.content.sourceId) || !componentEntityIds.has(edge.content.targetId)) diagnostics.push(diagnostic(
      "error", "orphaned_normative_trace", `normativeTraceEdges.${edge.entityId}`, "Normative trace endpoint is absent from the selected artifact aggregate.",
      "Restore the exact endpoint revision or retire/recreate the edge against current stable identities."
    ));
  }

  diagnostics.sort((left, right) =>
    ["error", "warning", "advisory"].indexOf(left.severity) - ["error", "warning", "advisory"].indexOf(right.severity)
    || left.code.localeCompare(right.code)
    || left.path.localeCompare(right.path)
  );
  return { ok: !diagnostics.some((item) => item.severity === "error"), diagnostics, bundle };
}

/** Return articulation and trace findings without accepting or mutating generated interpretations. */
export function auditIdealStateBundle(input: unknown): ISAValidationResult {
  const result = validateIdealStateBundle(input);
  if (!result.bundle) return result;
  const diagnostics = [...result.diagnostics];
  const bundle = result.bundle;
  const experiential = bundle.criteria.filter((criterion) =>
    criterion.content.claimRole === "outcome"
    && criterion.content.verificationPolicyRevisionId
    && bundle.verificationPolicies.find((policy) => policy.revisionId === criterion.content.verificationPolicyRevisionId)
      ?.content.checks.some((check) => check.type === "human_experience_rubric")
  );
  for (const criterion of experiential) {
    const antecedents = criterion.content.relationships.filter((relationship) => relationship.relation === "depends_on");
    if (antecedents.length === 0) diagnostics.push(diagnostic(
      "advisory", "experiential_outcome_without_antecedent", `criteria.${criterion.entityId}`,
      "Experiential outcome has no separately labeled supporting-condition hypothesis.",
      "Consider an antecedent criterion when it would improve planning, but do not let the proxy replace the person's experience report."
    ));
  }
  for (const measurement of bundle.measurementDefinitions) {
    if (measurement.content.gamingRisks.length === 0) diagnostics.push(diagnostic(
      "warning", "measurement_without_gaming_review", `measurementDefinitions.${measurement.entityId}`,
      "Measurement definition has no recorded metric-gaming risk.",
      "Record why optimizing this metric could diverge from intent, even when the conclusion is low risk."
    ));
  }
  diagnostics.sort((left, right) => left.code.localeCompare(right.code) || left.path.localeCompare(right.path));
  return { ok: !diagnostics.some((item) => item.severity === "error"), diagnostics, bundle };
}
