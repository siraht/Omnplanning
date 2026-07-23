import { describe, expect, it } from "vitest";
import {
  auditISAReadiness,
  classifyISAGovernance,
  compileISAAuthoringRequest,
  proposeISAPattern
} from "../src/isa/authoring.js";

const request = {
  interviewId: "interview-website-launch",
  scopeId: "project-third-space-site",
  createdAt: "2026-07-23T12:00:00.000Z",
  literalGoal: "I want to launch a website that the client can confidently operate.",
  whyItMatters: "The launch should produce a useful business asset rather than a pile of completed tickets.",
  currentProblem: "Content, approval authority, and operational ownership are not yet jointly explicit.",
  currentReality: "A rough brief exists, but access, content inventory, and analytics ownership are unresolved.",
  experientialVision: "The client understands the site, trusts it, and can maintain it without emergency support.",
  minimumAcceptableState: "The approved priority pages are usable, accessible, observable, and recoverable in production.",
  protectedConditions: ["No production launch occurs without the named client approver's current sign-off."],
  unacceptableOutcomes: ["Private client material is exposed publicly."],
  stakeholders: ["Client approver", "People using assistive technology"],
  principles: ["Prefer reusable design-system components over one-off page fixes."],
  hardConstraints: ["Meet the agreed WCAG conformance target before launch."],
  observableOutcomes: ["Every priority page passes the approved launch review.", "Analytics and rollback are tested by their named owners."],
  resolutionRule: "Resolve from the signed launch review, accessibility report, production smoke test, analytics event check, and rollback rehearsal.",
  maintenanceCondition: "Review uptime, broken journeys, security updates, and content ownership every month for the first quarter.",
  materialUnknowns: ["Which team owns post-launch conversion experiments?"],
  metricGamingRisks: ["A page can pass automated checks while remaining confusing to real users."],
  horizonEndsAt: "2026-10-23T12:00:00.000Z",
  governance: {
    sensitiveDomains: [],
    irreversibleCommitment: "no" as const,
    affectedPeople: "others" as const,
    dataSensitivity: "internal" as const,
    externalAuthority: "present" as const,
    decisionStakes: "medium" as const,
    modelDependentDecision: "no" as const
  },
  requestedProfile: "essential" as const,
  interpretationsReviewed: true
};

describe("governed ISA authoring", () => {
  it("never uses unknown risk inputs to justify the essential profile", () => {
    expect(classifyISAGovernance({
      sensitiveDomains: [], irreversibleCommitment: "unknown", affectedPeople: "unknown",
      dataSensitivity: "unknown", externalAuthority: "unknown", decisionStakes: "unknown",
      modelDependentDecision: "unknown"
    })).toMatchObject({ minimumProfile: "standard", selectedProfile: "standard", downgradeRefused: false });
    expect(classifyISAGovernance(request.governance, "essential")).toMatchObject({
      minimumProfile: "governed",
      selectedProfile: "governed",
      downgradeRefused: true
    });
  });

  it("deterministically compiles reviewed answers without conflating literal and derived text", () => {
    const first = compileISAAuthoringRequest(request);
    const second = compileISAAuthoringRequest(structuredClone(request));
    expect(first.bundle).toEqual(second.bundle);
    expect(first.approvable, JSON.stringify(first.diagnostics, null, 2)).toBe(true);
    expect(first.governance).toMatchObject({ selectedProfile: "governed", downgradeRefused: true });
    expect(first.literalStatementIds).not.toEqual(first.derivedInterpretationIds);
    expect(first.bundle.principalStatements[0].content.verbatimText).toBe(request.literalGoal);
    expect(first.bundle.intentFacets.every((item) => item.content.derivationType === "interpretation")).toBe(true);
    expect(first.bundle.principles.map((item) => item.content.statement)).toEqual(request.principles);
    expect(first.bundle.criteria).toEqual(expect.arrayContaining([
      expect.objectContaining({ content: expect.objectContaining({ claimRole: "guardrail", protectedObligation: true, statement: request.protectedConditions[0] }) }),
      expect.objectContaining({ content: expect.objectContaining({ claimRole: "anti", polarity: "must_not_hold", statement: request.unacceptableOutcomes[0] }) })
    ]));
  });

  it("keeps unreviewed interpretation as a candidate that cannot be approved", () => {
    const result = compileISAAuthoringRequest({ ...request, interpretationsReviewed: false });
    expect(result.approvable).toBe(false);
    expect(result.bundle.intentFacets.every((item) => item.content.reviewState === "proposed")).toBe(true);
  });

  it("binds identity to the authoring session rather than mutable semantic wording", () => {
    const first = compileISAAuthoringRequest(request);
    const edited = compileISAAuthoringRequest({ ...request, literalGoal: "Reworded goal with the same authoring identity." });
    const laterSession = compileISAAuthoringRequest({ ...request, interviewId: "later-review-session" });
    expect(edited.bundle.artifact.id).toBe(first.bundle.artifact.id);
    expect(edited.bundle.artifact.revisionId).toBe(first.bundle.artifact.revisionId);
    expect(laterSession.bundle.artifact.id).not.toBe(first.bundle.artifact.id);
  });

  it("surfaces deterministic preflight blockers without mutating the candidate", () => {
    const compiled = compileISAAuthoringRequest(request);
    const before = structuredClone(compiled.bundle);
    const audit = auditISAReadiness(compiled.bundle);
    expect(audit.coverage.reviewedLoadBearingFacets).toBeGreaterThan(0);
    expect(audit.preflight.map((item) => item.code)).toEqual(expect.arrayContaining([
      "tasks_can_complete_without_outcome",
      "metric_passes_vision_fails",
      "omitted_stakeholder",
      "cheaper_reversible_probe",
      "missing_maintenance"
    ]));
    expect(compiled.bundle).toEqual(before);
  });

  it("returns versioned pattern proposals in review-needed state only", () => {
    const proposal = proposeISAPattern("website-launch", "isa-example");
    expect(proposal).toMatchObject({
      contractVersion: "isa-patterns/1",
      artifactId: "isa-example",
      lifecycle: "review_needed"
    });
    expect(proposal.proposedOperations).toEqual(expect.arrayContaining([expect.objectContaining({ approvalState: "unreviewed" })]));
  });
});
