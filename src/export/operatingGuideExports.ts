import type { OperatingGuide, RouteOperatingGuide } from "../planning/operatingGuide.js";

function csvCell(value: string | number | undefined): string {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function csv(rows: Array<Array<string | number | undefined>>): string {
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

function displayStatus(value: string): string {
  return value.replaceAll("_", " ");
}

export function operatingGuideMarkdown(guide: OperatingGuide): string {
  const source = `Computation ${guide.source.computationRunId}; request ${guide.source.requestHash}; world version ${guide.source.worldVersionId ?? "unversioned"}`;
  const routes = guide.routes.map((route) => {
    const phases = route.backwardsPhases.map((phase) => `### ${phase.label}

- Due: ${guide.periodLabel} ${phase.duePeriod}
- Distance from outcome: ${phase.distanceFromOutcome}
- Success evidence: ${phase.successEvidence}

${phase.workItems.map((item) => `- [${item.id}] **${item.label}** — ${displayStatus(item.kind)}, ${displayStatus(item.status)}
  - Schedule: ${item.startPeriod === undefined ? `due ${guide.periodLabel} ${item.duePeriod ?? phase.duePeriod}` : `${guide.periodLabel} ${item.startPeriod}${item.endPeriod !== item.startPeriod ? `–${item.endPeriod}` : ""}`}
  - Dependencies: ${item.dependencies.join(", ") || "none"}
  - Trace: risks ${item.riskIds.join(", ") || "none"}; evidence ${item.evidenceIds.join(", ") || "none"}; maintenance ${item.maintenanceIds.join(", ") || "none"}; stop-losses ${item.stopLossIds.join(", ") || "none"}`).join("\n") || "- No work is attached to this milestone."}`).join("\n\n");
    const ladder = route.commitmentLadder.map((stage) => `- [${stage.active ? "x" : " "}] **${stage.posture.toUpperCase()}**${stage.available ? "" : " — unavailable"}: ${stage.action}
  - Gate: ${stage.gate}
  - Sources: ${stage.sourceIds.join(", ") || "none"}`).join("\n");
    return `## ${route.label}

- Route id: ${route.routeId}
- Feasibility: ${route.feasibility}
- Decision position: ${displayStatus(route.decisionPosition)}
- Current posture: ${route.currentPosture} — ${route.postureReason}

### Commitment ladder

${ladder}

### Backwards phases

${phases}

### Evidence gates

${route.evidenceGates.map((item) => `- [${item.id}] ${item.label}: ${item.resolutionRule} (supports ${item.supportedWorkItemIds.join(", ")})`).join("\n") || "- None declared."}

### Risks and mitigations

${route.risks.map((item) => `- [${item.id}] ${item.label}: ${item.mitigation} (threatens ${item.threatenedWorkItemIds.join(", ")})`).join("\n") || "- None declared."}

### Stop and monitoring conditions

${route.stopConditions.map((item) => `- [${item.id}] ${item.label}: ${item.trigger}${item.monitoringStatus ? ` — monitoring ${item.monitoringStatus}` : ""}`).join("\n") || "- No stop-loss is declared."}
${route.monitoringChecks.map((item) => `- [${item.id}] ${item.kind}: ${item.condition} — ${item.status}`).join("\n") || "- No additional monitoring check is linked."}
${route.hardConstraintFailures.length ? `\n### Hard-constraint failures\n\n${route.hardConstraintFailures.map((item) => `- ${item}`).join("\n")}` : ""}`;
  }).join("\n\n");
  return `# Operating guide: ${guide.goal}

Generated: ${guide.generatedAt}

Source: ${source}

Semantics: ${guide.semantics}.

Decision rule: ${displayStatus(guide.decision.rule)}; recommendation status: ${displayStatus(guide.decision.recommendationStatus)}; recommended route: ${guide.decision.recommendedRouteId ?? "none"}.

${routes}

---

This guide is a deterministic view of an approved route-planning request. Feasibility, utility, regret, robustness, commitment posture, and forecast probability are different semantics; this export does not infer or normalize outcome probabilities.
`;
}

export function operatingTasksCsv(guide: OperatingGuide): string {
  const rows: Array<Array<string | number | undefined>> = [[
    "case_id", "source_request_hash", "route_id", "route_label", "decision_position", "current_posture",
    "milestone_id", "milestone_label", "milestone_due_period", "work_item_id", "work_item_label", "kind", "status",
    "start_period", "end_period", "dependencies", "resources", "risk_ids", "evidence_ids", "maintenance_ids", "stop_loss_ids"
  ]];
  for (const route of guide.routes) {
    for (const phase of route.backwardsPhases) {
      for (const item of phase.workItems) {
        rows.push([
          guide.caseId, guide.source.requestHash, route.routeId, route.label, route.decisionPosition, route.currentPosture,
          phase.milestoneId, phase.label, phase.duePeriod, item.id, item.label, item.kind, item.status,
          item.startPeriod, item.endPeriod, item.dependencies.join("|"),
          Object.entries(item.resourceRequirements).map(([id, amount]) => `${id}=${amount}`).join("|"),
          item.riskIds.join("|"), item.evidenceIds.join("|"), item.maintenanceIds.join("|"), item.stopLossIds.join("|")
        ]);
      }
    }
  }
  return csv(rows);
}

export function operatingTimelineCsv(guide: OperatingGuide): string {
  const rows: Array<Array<string | number | undefined>> = [[
    "case_id", "source_request_hash", "route_id", "record_type", "record_id", "label", "milestone_id",
    "start_period", "end_period", "due_period", "status", "depends_on", "success_evidence"
  ]];
  for (const route of guide.routes) {
    for (const phase of route.backwardsPhases) {
      rows.push([
        guide.caseId, guide.source.requestHash, route.routeId, "milestone", phase.milestoneId, phase.label, phase.milestoneId,
        undefined, undefined, phase.duePeriod, route.feasibility, "", phase.successEvidence
      ]);
      for (const item of phase.workItems) {
        rows.push([
          guide.caseId, guide.source.requestHash, route.routeId, item.kind, item.id, item.label, phase.milestoneId,
          item.startPeriod, item.endPeriod, item.duePeriod ?? phase.duePeriod, item.status, item.dependencies.join("|"), ""
        ]);
      }
    }
  }
  return csv(rows);
}

function mermaidLabel(value: string): string {
  return value.replaceAll("\n", " ").replaceAll("\r", " ").replaceAll('"', "'").replace(/[\[\]{}]/g, "").trim();
}

function mermaidClass(route: RouteOperatingGuide, kind: string): string {
  if (route.feasibility === "infeasible") return "infeasible";
  if (kind === "milestone") return "milestone";
  if (kind === "risk" || kind === "stop_loss") return "hazard";
  if (kind === "evidence") return "evidence";
  if (kind === "maintenance") return "maintenance";
  return "task";
}

export function operatingGraphMermaid(guide: OperatingGuide): string {
  const lines = [
    `%% Omnplanning operating graph — request ${guide.source.requestHash}`,
    "flowchart LR",
    "  classDef milestone fill:#f4efe5,stroke:#463f34,stroke-width:2px;",
    "  classDef task fill:#e8f1ec,stroke:#2d5b46;",
    "  classDef maintenance fill:#e8eef4,stroke:#3b5972;",
    "  classDef evidence fill:#f3eafa,stroke:#67427c;",
    "  classDef hazard fill:#fae9e6,stroke:#8a3d32;",
    "  classDef infeasible fill:#eee,stroke:#777,stroke-dasharray: 4 3;"
  ];
  let nextId = 0;
  for (const route of guide.routes) {
    const ids = new Map<string, string>();
    const idFor = (sourceId: string) => {
      if (!ids.has(sourceId)) ids.set(sourceId, `n${nextId++}`);
      return ids.get(sourceId)!;
    };
    lines.push(`  subgraph route_${nextId}["${mermaidLabel(route.label)} — ${route.currentPosture}"]`);
    for (const phase of route.backwardsPhases) {
      const milestoneId = idFor(phase.milestoneId);
      lines.push(`    ${milestoneId}["${mermaidLabel(phase.label)} · ${guide.periodLabel} ${phase.duePeriod}"]:::${mermaidClass(route, "milestone")}`);
      for (const item of phase.workItems) {
        const itemId = idFor(item.id);
        lines.push(`    ${itemId}["${mermaidLabel(item.label)} · ${displayStatus(item.status)}"]:::${mermaidClass(route, item.kind)}`);
        lines.push(`    ${itemId} --> ${milestoneId}`);
        for (const dependency of item.dependencies) lines.push(`    ${idFor(dependency)} --> ${itemId}`);
      }
      for (const gate of route.evidenceGates.filter((item) => item.supportedWorkItemIds.some((id) => phase.workItems.some((work) => work.id === id)))) {
        const gateId = idFor(gate.id);
        lines.push(`    ${gateId}["Evidence: ${mermaidLabel(gate.label)}"]:::${mermaidClass(route, "evidence")}`);
        for (const supported of gate.supportedWorkItemIds.filter((id) => phase.workItems.some((work) => work.id === id))) lines.push(`    ${gateId} -.-> ${idFor(supported)}`);
      }
      for (const stop of route.stopConditions.filter((item) => item.affectedWorkItemIds.some((id) => phase.workItems.some((work) => work.id === id)))) {
        const stopId = idFor(stop.id);
        lines.push(`    ${stopId}["Stop: ${mermaidLabel(stop.label)}"]:::${mermaidClass(route, "stop_loss")}`);
        for (const affected of stop.affectedWorkItemIds.filter((id) => phase.workItems.some((work) => work.id === id))) lines.push(`    ${stopId} -.-> ${idFor(affected)}`);
      }
    }
    lines.push("  end");
  }
  return `${lines.join("\n")}\n`;
}
