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
        `### ${route.id}`,
        route.pathNarrative,
        `- Outcome probability semantics: ${assessment.semantics}`,
        `- Quantification: ${probability}`,
        `- Policy context: ${assessment.policyContext}`,
        `- Utility: ${route.utility.expectedUtility} (${route.utility.scale}; ${route.utility.transform})`,
        `- Route-choice weight: ${route.routeChoiceWeight ? `${route.routeChoiceWeight.weight} in ${route.routeChoiceWeight.choiceSetId}` : "not declared"}`,
        `- Portfolio allocations: ${Object.values(route.portfolioAllocationWeights).map((item) => `${item.resourceBudgetId}=${item.weight}`).join(", ") || "none"}`
      ].join("\n");
    })
    .join("\n\n");
  return `# ${world.case.userGoal}

Schema version: ${world.schemaVersion}

## Outcome Contract

${world.outcome.targetOutcome}

Success criteria:
${world.outcome.successCriteria.map((item) => `- ${item}`).join("\n")}

Resolution rule: ${world.outcome.resolutionRule}

## Current Reality

${world.currentReality.baselineState}

Unknowns:
${world.currentReality.unknowns.map((item) => `- ${item}`).join("\n") || "- None recorded"}

## Routes

${routes}

## Monitoring

Tripwires:
${world.monitoring.tripwires.map((item) => `- ${item}`).join("\n")}

## Version History

${world.planVersions.map((version) => `- ${version.id}: ${version.trigger} - ${version.changeSummary}`).join("\n")}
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
