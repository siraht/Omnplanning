import { describe, expect, it } from "vitest";
import { auditCriterionAwareProject, projectTraceInventory } from "../src/isa/planningIntegration.js";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { validISABundle } from "./helpers/isaFixture.js";

const project = {
  projectId: "project.isa-dogfood",
  title: "ISA dogfood launch",
  outcome: "A human-accepted integrated release",
  currentState: "The integration is not yet released.",
  successCriteria: ["The release is accepted against outcome evidence."],
  scenarios: [{ id: "base", label: "Base", weight: 1 }],
  decisions: [{ id: "decision.route", question: "Which route?", options: [
    { id: "direct", label: "Direct", outcomeByScenario: { base: 80 }, risk: 20, evidenceStrength: 80, reversibility: 70 },
    { id: "probe", label: "Probe", outcomeByScenario: { base: 70 }, risk: 10, evidenceStrength: 90, reversibility: 90 }
  ] }],
  tasks: [
    { id: "task.build", label: "Build release", kind: "atomic", workstream: "delivery", owner: "team", dependencies: [], activeWhen: [], estimatedHours: 4, deliverable: "Release", completionEvidence: ["build log"], singleOutcome: true, independentlyCompletable: true },
    { id: "task.accept", label: "Accept outcome", kind: "atomic", workstream: "acceptance", owner: "owner", dependencies: ["task.build"], activeWhen: [], estimatedHours: 1, deliverable: "Acceptance record", completionEvidence: ["signed evaluation"], singleOutcome: true, independentlyCompletable: true }
    ,...Array.from({ length: 8 }, (_value, index) => ({
      id: `task.support-${index + 1}`,
      label: `Complete supporting check ${index + 1}`,
      kind: "atomic",
      workstream: "quality",
      owner: "team",
      dependencies: [],
      activeWhen: [],
      estimatedHours: 1,
      deliverable: `Check ${index + 1} record`,
      completionEvidence: [`check ${index + 1} log`],
      singleOutcome: true,
      independentlyCompletable: true
    }))
  ],
  accessRequirements: [],
  decisionRule: { mode: "max_expected_utility", weights: {}, costScale: 1000, timeScaleHours: 100 },
  routeSearch: { strategy: "exhaustive" }
};

describe("criterion-aware planning handoff", () => {
  it("surfaces every untraced action and uncovered required criterion", () => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const inventory = projectTraceInventory(project);
    expect(inventory.filter((record) => record.kind === "task")).toHaveLength(10);
    const audit = auditCriterionAwareProject({
      project: project as any,
      bundle,
      links: [{ sourceId: "task.accept", targetId: bundle.criteria[0].entityId, relation: "pursues_criterion", lifecycle: "approved" }],
      actorSource: { actorId: "owner", actorType: "user", source: "acceptance review" },
      createdAt: "2026-07-23T21:00:00.000Z",
      idForLink: () => "90000000-0000-4000-8000-000000000001"
    });
    expect(audit.diagnostics.uncoveredRequiredCriterionIds).toEqual([]);
    expect(audit.diagnostics.untracedActionIds).toContain("decision.route");
    expect(audit.diagnostics.untracedActionIds).toContain("task.build");
    expect(audit.approvable).toBe(false);
    expect(audit.semanticBoundary).toMatch(/never establish/);
  });

  it("accepts full action coverage while preserving the outcome-evidence boundary", () => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const targetId = bundle.criteria[0].entityId;
    const audit = auditCriterionAwareProject({
      project: project as any,
      bundle,
      links: [
        { sourceId: "task.build", targetId, relation: "pursues_criterion", lifecycle: "approved" },
        { sourceId: "task.accept", targetId, relation: "measures_criterion", lifecycle: "approved" },
        { sourceId: "decision.route", targetId, relation: "requires_criterion", lifecycle: "approved" }
        ,...Array.from({ length: 8 }, (_value, index) => ({ sourceId: `task.support-${index + 1}`, targetId, relation: "pursues_criterion", lifecycle: "approved" as const }))
      ],
      actorSource: { actorId: "owner", actorType: "user", source: "acceptance review" },
      createdAt: "2026-07-23T21:00:00.000Z",
      idForLink: (_link, index) => `90000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
    });
    expect(audit.approvable).toBe(true);
    expect(audit.proposedTraces).toHaveLength(11);
    expect(audit.semanticBoundary).toMatch(/Task completion/);
  });
});
