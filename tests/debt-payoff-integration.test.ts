import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { validatePlanningWorld } from "../src/domain/validation.js";
import { applyDebtPayoffIntegration, previewDebtPayoffIntegration } from "../src/domainPacks/debtPayoffIntegration.js";
import type { PlanningWorld } from "../src/domain/schema.js";
import { taskPrerequisiteBlockers, transitionTask } from "../src/execution/tasks.js";

const actor = { actorId: "debt-owner", actorType: "user" as const, source: "debt integration test" };
const approval = {
  contractVersion: "1.0",
  request: {
    contractVersion: "1.0",
    startMonth: "2026-08",
    currency: "USD",
    accounts: [
      { id: "card-a", name: "Card A", balance: 3200, annualPercentageRate: 24, minimumPayment: 100, status: "current", rateType: "fixed", provenance: ["statement:a"] },
      { id: "card-b", name: "Card B", balance: 1800, annualPercentageRate: 14, minimumPayment: 70, status: "current", rateType: "fixed", provenance: ["statement:b"] }
    ],
    monthlyDebtBudget: 650,
    currentEmergencyBuffer: 1000,
    targetEmergencyBuffer: 1000,
    monthlyBufferContribution: 0,
    horizonMonths: 24,
    incomeStability: "stable",
    assumptions: ["No new charges are added."]
  },
  selectedStrategy: "avalanche" as const,
  rationale: "Choose the lowest modeled interest while preserving the confirmed buffer."
};

function addAcceptedEvidence(world: PlanningWorld, id: string, observation: string): PlanningWorld {
  return {
    ...world,
    evidence: [...world.evidence, {
      schemaVersion: 1,
      id,
      createdAt: "2026-07-18T23:00:00.000Z",
      provenance: ["debt execution acceptance"],
      sourceType: "file_upload",
      sourceRecordId: `source:${id}`,
      observation,
      timestamp: "2026-07-18T23:00:00.000Z",
      affectedVariables: ["debt plan completion"],
      affectedRoutes: [],
      descriptiveStrength: "strong",
      direction: "neutral",
      reliability: "high",
      freshness: "fresh",
      dependencyLinks: [],
      duplicateEvidenceLinks: [],
      reviewStatus: "no_change"
    }]
  };
}

function completeDebtLayer(initial: PlanningWorld, pass: string): PlanningWorld {
  let world = initial;
  const taskIds = world.tasks.filter((task) => task.id.startsWith("domain:debt-payoff:task:")).map((task) => task.id).sort();
  let evidenceOrdinal = 0;
  for (let iteration = 0; iteration < taskIds.length + 2; iteration += 1) {
    let progressed = false;
    for (const taskId of taskIds) {
      let task = world.tasks.find((candidate) => candidate.id === taskId)!;
      if (task.execution?.status === "completed" || taskPrerequisiteBlockers(world, taskId).length) continue;
      if (task.execution?.status === "queued") {
        world = transitionTask(world, taskId, { status: "in_progress", rationale: `All prerequisites cleared for ${pass}.` });
        progressed = true;
      }
      task = world.tasks.find((candidate) => candidate.id === taskId)!;
      if (task.execution?.status !== "in_progress") continue;
      const claims = task.completionContract!.requiredEvidence.map((requirement) => {
        const evidenceId = `${pass}:completion:${evidenceOrdinal++}`;
        world = addAcceptedEvidence(world, evidenceId, requirement);
        return { requirement, evidenceId };
      });
      world = transitionTask(world, taskId, {
        status: "completed",
        rationale: `Mapped every debt-pack completion requirement during ${pass}.`,
        completionEvidenceIds: claims.map((claim) => claim.evidenceId),
        completionEvidenceClaims: claims
      });
      progressed = true;
    }
    if (taskIds.every((taskId) => world.tasks.find((task) => task.id === taskId)?.execution?.status === "completed")) return world;
    if (!progressed) throw new Error(`debt execution acceptance stalled during ${pass}`);
  }
  throw new Error(`debt execution acceptance exceeded its deterministic pass budget during ${pass}`);
}

describe("debt payoff case integration", () => {
  it("compiles a feasible exact strategy into an unquantified route and evidence-gated work", () => {
    const world = buildSampleWorld();
    const preview = previewDebtPayoffIntegration(world, approval);
    expect(preview).toMatchObject({
      committed: false,
      selectedStrategy: "avalanche",
      effects: { executableTasks: 8, blockedTasks: 0, monitoringChecks: 6, caseSafetyProfileChanged: true }
    });
    const applied = applyDebtPayoffIntegration(world, approval, preview.previewHash, actor, { now: new Date("2026-07-18T22:00:00.000Z") });
    expect(applied.routes.find((route) => route.id.endsWith("route:avalanche"))?.outcomeProbabilityAssessment).toMatchObject({
      valueMode: "unquantified",
      qualitativeStatus: "not_quantified",
      priorSourceType: "none"
    });
    expect(applied.tasks.filter((task) => task.id.startsWith("domain:debt-payoff:task:"))).toHaveLength(8);
    expect(applied.tasks.every((task) => !task.id.startsWith("domain:debt-payoff:task:") || task.execution?.status === "queued")).toBe(true);
    expect(applied.decisions.find((decision) => decision.id.endsWith("decision:strategy"))).toMatchObject({ chosenOption: "avalanche", approvalState: "approved" });
    expect(applied.case.domainTags).toContain("financial");
    expect(applied.domainSafetyProfile?.sensitiveDomainFlags).toContain("financial");
    expect(validatePlanningWorld(applied)).toMatchObject({ ok: true, errors: [] });
  });

  it("refuses infeasible, unavailable, and stale approvals", () => {
    const world = buildSampleWorld();
    expect(() => previewDebtPayoffIntegration(world, { ...approval, selectedStrategy: "buffer_then_avalanche" })).toThrow(/not available/);
    const impossible = { ...approval, request: { ...approval.request, monthlyDebtBudget: 50 } };
    expect(() => previewDebtPayoffIntegration(world, impossible)).toThrow(/cannot be approved/);
    const preview = previewDebtPayoffIntegration(world, approval);
    expect(() => applyDebtPayoffIntegration(world, { ...approval, rationale: "A different approval rationale." }, preview.previewHash, actor)).toThrow(/stale/);
  });

  it("preserves a qualified-review gate for non-current accounts", () => {
    const world = buildSampleWorld();
    const escalated = {
      ...approval,
      request: {
        ...approval.request,
        accounts: approval.request.accounts.map((account, index) => index === 0 ? { ...account, status: "collections" as const } : account)
      }
    };
    const preview = previewDebtPayoffIntegration(world, escalated);
    expect(preview.effects.blockedTasks).toBe(1);
    const applied = applyDebtPayoffIntegration(world, escalated, preview.previewHash, actor);
    expect(applied.tasks.find((task) => task.id.endsWith("task:debt.stabilize"))).toMatchObject({
      execution: { status: "blocked" },
      activationGates: [expect.objectContaining({ owner: "appropriately qualified professional", status: "pending" })]
    });
  });

  it("preserves byte-identical work and names completed work that changed inputs must revalidate", () => {
    const world = buildSampleWorld();
    const preview = previewDebtPayoffIntegration(world, approval);
    const applied = applyDebtPayoffIntegration(world, approval, preview.previewHash, actor);
    const completed = {
      ...applied,
      tasks: applied.tasks.map((task) => task.id.endsWith("task:debt.verify") && task.execution
        ? { ...task, execution: { ...task.execution, status: "completed" as const, completionEvidenceIds: ["proof"], completionEvidenceClaims: task.completionContract!.requiredEvidence.map((requirement) => ({ requirement, evidenceId: "proof" })) } }
        : task),
      graph: {
        ...applied.graph,
        nodes: applied.graph.nodes.map((task) => task.id.endsWith("task:debt.verify") && task.execution
          ? { ...task, execution: { ...task.execution, status: "completed" as const, completionEvidenceIds: ["proof"], completionEvidenceClaims: task.completionContract!.requiredEvidence.map((requirement) => ({ requirement, evidenceId: "proof" })) } }
          : task)
      },
      evidence: [{
        schemaVersion: 1 as const, id: "proof", createdAt: "2026-07-18T22:00:00.000Z", provenance: ["test"], sourceType: "file_upload" as const,
        observation: "Accepted current debt statements", timestamp: "2026-07-18T22:00:00.000Z", affectedVariables: ["debt balances"], affectedRoutes: [],
        descriptiveStrength: "strong" as const, direction: "neutral" as const, reliability: "high" as const, freshness: "fresh" as const,
        dependencyLinks: [], duplicateEvidenceLinks: [], reviewStatus: "no_change" as const
      }]
    };
    const stablePreview = previewDebtPayoffIntegration(completed, approval);
    const stable = applyDebtPayoffIntegration(completed, approval, stablePreview.previewHash, actor);
    expect(stable.tasks.find((task) => task.id.endsWith("task:debt.verify"))?.execution?.status).toBe("completed");
    const changedApproval = { ...approval, request: { ...approval.request, accounts: approval.request.accounts.map((account) => account.id === "card-a" ? { ...account, balance: 3000 } : account) } };
    const changedPreview = previewDebtPayoffIntegration(stable, changedApproval);
    expect(changedPreview.effects.revalidationTaskIds).toContain("domain:debt-payoff:task:debt.verify");
    const changed = applyDebtPayoffIntegration(stable, changedApproval, changedPreview.previewHash, actor);
    expect(changed.tasks.find((task) => task.id.endsWith("task:debt.verify"))?.execution?.status).toBe("queued");
  });

  it("completes every pack action, replans changed statements, and recompletes with fresh proof", () => {
    const base = buildSampleWorld();
    const initialPreview = previewDebtPayoffIntegration(base, approval);
    const integrated = applyDebtPayoffIntegration(base, approval, initialPreview.previewHash, actor);
    const completed = completeDebtLayer(integrated, "initial-debt-pass");
    expect(completed.tasks.filter((task) => task.id.startsWith("domain:debt-payoff:task:")).every((task) => task.execution?.status === "completed")).toBe(true);
    expect(validatePlanningWorld(completed)).toMatchObject({ ok: true, errors: [] });

    const revisedApproval = {
      ...approval,
      request: {
        ...approval.request,
        accounts: approval.request.accounts.map((account) => account.id === "card-a" ? { ...account, balance: 2800 } : account)
      },
      rationale: "Reapprove avalanche after reconciling the lower current statement balance."
    };
    const revisionPreview = previewDebtPayoffIntegration(completed, revisedApproval);
    expect(revisionPreview.effects.revalidationTaskIds).toHaveLength(8);
    const revised = applyDebtPayoffIntegration(completed, revisedApproval, revisionPreview.previewHash, actor);
    expect(revised.tasks.filter((task) => task.id.startsWith("domain:debt-payoff:task:")).every((task) => task.execution?.status === "queued")).toBe(true);
    const recompleted = completeDebtLayer(revised, "revised-debt-pass");
    expect(recompleted.tasks.filter((task) => task.id.startsWith("domain:debt-payoff:task:")).every((task) => task.execution?.status === "completed")).toBe(true);
    expect(recompleted.evidence.some((evidence) => evidence.id.startsWith("revised-debt-pass:"))).toBe(true);
    expect(validatePlanningWorld(recompleted)).toMatchObject({ ok: true, errors: [] });
  });
});
