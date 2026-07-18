import type { PlanningWorld } from "../domain/schema.js";

export function dossierMarkdown(world: PlanningWorld): string {
  const routes = world.routes
    .map((route) => {
      const assessment = route.outcomeProbabilityAssessment;
      const probability =
        assessment.valueMode === "numeric"
          ? `${Math.round((assessment.numericProbability ?? 0) * 100)}%`
          : assessment.valueMode === "credal_interval"
            ? `${assessment.credalRange?.[0]}-${assessment.credalRange?.[1]} credal range`
            : assessment.qualitativeStatus;
      return [
        `### ${route.interventionPolicy}`,
        `ID: ${route.id}`,
        route.pathNarrative,
        `- Outcome probability semantics: ${assessment.semantics}`,
        `- Quantification: ${probability}`,
        `- Policy context: ${assessment.policyContext}`,
        `- Utility: ${route.utility.expectedUtility} (${route.utility.scale}; ${route.utility.transform})`,
        `- Route-choice weight: ${route.routeChoiceWeight ? `${route.routeChoiceWeight.weight} in ${route.routeChoiceWeight.choiceSetId}` : "not declared"}`,
        `- Portfolio allocations: ${Object.values(route.portfolioAllocationWeights).map((item) => `${item.resourceBudgetId}=${item.weight}`).join(", ") || "none"}`,
        `- Leading indicators: ${route.leadingIndicators.join("; ") || "none recorded"}`,
        `- Decision triggers: ${route.decisionTriggers.join("; ") || "none recorded"}`
      ].join("\n");
    })
    .join("\n\n");
  return `# ${world.case.userGoal}

Schema version: ${world.schemaVersion}
Case ID: ${world.case.id}
Status: ${world.case.status}
Horizon: ${world.case.horizon.label}${world.case.horizon.startsAt || world.case.horizon.endsAt ? ` (${world.case.horizon.startsAt ?? "open"} to ${world.case.horizon.endsAt ?? "open"})` : ""}
Privacy tags: ${world.case.privacyTags.join(", ") || "none"}

## Outcome Contract

${world.outcome.targetOutcome}

Success criteria:
${world.outcome.successCriteria.map((item) => `- ${item}`).join("\n")}

Resolution rule: ${world.outcome.resolutionRule}

Minimum acceptable result: ${world.outcome.minimumAcceptableResult}

## Current Reality

${world.currentReality.baselineState}

Unknowns:
${world.currentReality.unknowns.map((item) => `- ${item}`).join("\n") || "- None recorded"}

Known facts:
${world.currentReality.knownFacts.map((item) => `- ${item}`).join("\n") || "- None recorded"}

Constraints:
${world.currentReality.constraints.map((item) => `- ${item}`).join("\n") || "- None recorded"}

Resources:
${world.currentReality.resources.map((item) => `- ${item}`).join("\n") || "- None recorded"}

## Routes

${routes}

## Execution Tasks

${world.tasks.map((task) => `- [${task.execution?.status === "completed" ? "x" : " "}] ${task.label} — ${task.execution?.status ?? task.status}${task.execution?.rationale ? ` — ${task.execution.rationale}` : ""}`).join("\n") || "- No tasks recorded"}

## Evidence Ledger

${world.evidence.map((record) => `- ${record.timestamp} — ${record.observation} (${record.reviewStatus}; ${record.reliability} reliability; ${record.freshness})`).join("\n") || "- No accepted evidence recorded"}

## Decision Journal

${world.decisions.map((decision) => `### ${decision.decisionPoint}\n\n- State: ${decision.approvalState}\n- Chosen option: ${decision.chosenOption ?? "none"}\n- Rejected options: ${decision.rejectedOptions.join("; ") || "none"}\n- Rationale: ${decision.rationale}\n- Assumptions: ${decision.assumptions.join("; ") || "none"}\n- Reversibility: ${decision.reversibility}\n- Trigger: ${decision.trigger}`).join("\n\n") || "No decisions recorded."}

## Monitoring

Tripwires:
${world.monitoring.tripwires.map((item) => `- ${item}`).join("\n")}

Stop-losses:
${world.monitoring.stopLosses.map((item) => `- ${item}`).join("\n") || "- None recorded"}

Checks:
${world.monitoring.checks.map((check) => `- ${check.kind}: ${check.label} — ${check.status}${check.dueAt ? ` — due ${check.dueAt}` : ""}${check.statusReason ? ` — ${check.statusReason}` : ""}`).join("\n") || "- No checks recorded"}

## Reinterview Queue

${world.reinterviewQueue.map((prompt) => `- ${prompt.status}: ${prompt.question} — ${prompt.urgency} urgency / ${prompt.expectedDecisionImpact} decision impact — ${prompt.reason}`).join("\n") || "- No reinterview prompts recorded"}

## Computation Provenance

${world.computationRuns.map((run) => `- ${run.createdAt}: ${run.methodUsed} — ${run.outcomeStatus}; uncertainty ${run.uncertaintyStatus}; input ${run.inputsHash}`).join("\n") || "- No computation runs recorded"}

## Version History

${world.planVersions.map((version) => `- ${version.createdAt} — ${version.id}: ${version.trigger} — ${version.changeSummary} — ledger sequence ${version.ledgerSequence}`).join("\n")}
`;
}

export function flatTaskList(world: PlanningWorld): Array<Record<string, string>> {
  return world.tasks.map((task) => ({
    id: task.id,
    title: task.label,
    status: task.status,
    layer: task.layer,
    type: task.type,
    supports: world.graph.edges.filter((edge) => edge.fromNodeId === task.id).map((edge) => edge.toNodeId).join("|")
  }));
}

export function taskListCsv(world: PlanningWorld): string {
  const rows = flatTaskList(world);
  const headers = ["id", "title", "status", "layer", "type", "supports"];
  return [headers.join(","), ...rows.map((row) => headers.map((header) => JSON.stringify(row[header] ?? "")).join(","))].join("\n");
}

function csv(rows: Array<Record<string, string | number | boolean | undefined>>, headers: string[]): string {
  return [headers.join(","), ...rows.map((row) => headers.map((header) => JSON.stringify(row[header] ?? "")).join(","))].join("\n");
}

export function decisionListCsv(world: PlanningWorld): string {
  return csv(world.decisions.map((decision) => ({
    id: decision.id,
    created_at: decision.createdAt,
    decision_point: decision.decisionPoint,
    approval_state: decision.approvalState,
    chosen_option: decision.chosenOption,
    rejected_options: decision.rejectedOptions.join("|"),
    rationale: decision.rationale,
    assumptions: decision.assumptions.join("|"),
    reversibility: decision.reversibility,
    trigger: decision.trigger
  })), ["id", "created_at", "decision_point", "approval_state", "chosen_option", "rejected_options", "rationale", "assumptions", "reversibility", "trigger"]);
}

export function evidenceListCsv(world: PlanningWorld): string {
  return csv(world.evidence.map((record) => ({
    id: record.id,
    timestamp: record.timestamp,
    observation: record.observation,
    source_type: record.sourceType,
    review_status: record.reviewStatus,
    reliability: record.reliability,
    freshness: record.freshness,
    direction: record.direction,
    affected_variables: record.affectedVariables.join("|"),
    affected_routes: record.affectedRoutes.join("|"),
    dependency_links: record.dependencyLinks.join("|"),
    duplicate_links: record.duplicateEvidenceLinks.join("|")
  })), ["id", "timestamp", "observation", "source_type", "review_status", "reliability", "freshness", "direction", "affected_variables", "affected_routes", "dependency_links", "duplicate_links"]);
}

export function monitoringListCsv(world: PlanningWorld): string {
  return csv(world.monitoring.checks.map((check) => ({
    id: check.id,
    kind: check.kind,
    label: check.label,
    condition: check.condition,
    status: check.status,
    due_at: check.dueAt,
    status_reason: check.statusReason,
    last_evaluated_at: check.lastEvaluatedAt,
    triggered_at: check.triggeredAt,
    cleared_at: check.clearedAt,
    route_ids: check.routeIds.join("|"),
    task_ids: check.taskIds.join("|"),
    evidence_ids: check.evidenceIds.join("|")
  })), ["id", "kind", "label", "condition", "status", "due_at", "status_reason", "last_evaluated_at", "triggered_at", "cleared_at", "route_ids", "task_ids", "evidence_ids"]);
}
