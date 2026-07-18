import { describe, expect, it } from "vitest";
import { validatePlanningWorld } from "../src/domain/validation.js";
import {
  answerInterview,
  cancelInterview,
  changeInterviewMode,
  compileInterview,
  interviewProgress,
  questions,
  startInterview,
  type InterviewSession
} from "../src/interview/workflow.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";

function futureDate(days = 120): string {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function completeRequiredInterview(caseId: string): InterviewSession {
  let session = startInterview(caseId);
  const answers: Record<string, unknown> = {
    safety_domains: ["financial"],
    success_criteria: ["One paid pilot", "Delivery completed within twenty hours"],
    minimum_result: "One paid pilot with a repeatable delivery checklist",
    resolution_rule: "Resolve from a signed scope, reconciled payment, and completed delivery checklist",
    horizon_end: futureDate(),
    current_reality: "I have ten hours per week, three warm prospects, and no defined offer",
    constraints: ["No debt", "Maximum twenty delivery hours per week"],
    resources: ["Ten hours per week", "USD 5,000 launch budget"],
    route_ideas: ["Direct outreach to a narrow paid pilot", "Partner-led referrals"]
  };
  while (session.currentQuestionId) {
    const questionId = session.currentQuestionId;
    session = answerInterview(session, questionId, answers[questionId]);
  }
  return session;
}

function completeDeepInterview(caseId: string): InterviewSession {
  let session = startInterview(caseId, "deep");
  const answers: Record<string, unknown> = {
    safety_domains: [],
    success_criteria: ["One accepted paid pilot", "Delivery stays below twelve hours"],
    minimum_result: "One paid pilot with a reusable delivery checklist",
    resolution_rule: "Resolve from a signed scope, reconciled payment, and accepted delivery record",
    horizon_end: futureDate(),
    current_reality: "Two qualified prospects are available and the offer is not yet tested",
    constraints: ["No debt", "Maximum twelve delivery hours per client"],
    resources: ["Eight hours per week", "Two qualified introductions"],
    route_ideas: ["Direct fixed-scope pilot", "Partner-referred diagnostic"],
    utility_priorities: ["Preserve cash", "Keep commitments reversible"],
    evidence_needs: ["Buyer willingness to pay", "Observed delivery effort"],
    non_goals: ["Hiring a team", "Building a broad product suite"],
    maintenance_condition: "The offer remains deliverable below twelve hours for eight weeks",
    stakeholders: ["Buyer", "Referral partner", "Plan owner"],
    known_facts: ["Two prospects accepted discovery calls"],
    route_mechanisms: ["Direct outreach compresses the buyer-feedback loop", "Partner trust improves qualified conversion"],
    first_reversible_tests: ["Offer five prospects a fixed-scope paid pilot", "Ask two partners for one diagnostic referral each"],
    leading_indicators: ["Qualified response rate", "Paid conversion", "Delivery hours"],
    decision_triggers: ["Expand after two accepted pilots", "Pause if delivery exceeds twelve hours"],
    risk_register: ["Custom requests make delivery unrepeatable", "Partner leads are not decision makers"],
    evidence_sources: ["Signed proposal and payment record", "Time log and accepted delivery checklist"],
    monitoring_tripwires: ["Weekly capacity falls below six hours", "A buyer requests regulated advice"],
    monitoring_stop_losses: ["Stop if delivery exceeds the confirmed twelve-hour ceiling"],
    reinterview_cadence: "Weekly for six weeks, then monthly"
  };
  while (session.currentQuestionId) {
    const questionId = session.currentQuestionId;
    session = answerInterview(session, questionId, answers[questionId]);
  }
  return session;
}

describe("adaptive interview workflow", () => {
  it("asks high-impact missing questions until the minimum compile gate passes", () => {
    const session = completeRequiredInterview("case-1");
    expect(session.status).toBe("ready");
    expect(session.askedQuestionIds).toEqual(
      Object.values(questions)
        .filter((question) => question.requiredForCompile)
        .map((question) => question.id)
    );
    expect(session.answers.utility_priorities).toBeUndefined();
    expect(session.answers.evidence_needs).toBeUndefined();
  });

  it("rejects contradictions instead of silently compiling them", () => {
    let session = startInterview("case-1");
    session = answerInterview(session, "constraints", ["Ten hours per week"]);
    expect(() => answerInterview(session, "resources", ["Ten hours per week"])).toThrow(
      "the same item cannot be both a resource and a hard constraint"
    );
  });

  it("separates a natural-language route comparison into distinct policies", () => {
    const session = answerInterview(
      startInterview("case-1"),
      "route_ideas",
      ["A fixed-scope workshop against a four-week implementation pilot"]
    );
    expect(session.answers.route_ideas).toEqual([
      "A fixed-scope workshop",
      "a four-week implementation pilot"
    ]);
  });

  it("compiles a valid sparse world without inventing outcome probabilities", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a sustainable consulting offer");
    const session = completeRequiredInterview(world.case.id);
    const compiled = compileInterview(world, session, {
      actorId: "test-user",
      actorType: "user",
      source: "test"
    });
    const validation = validatePlanningWorld(compiled);
    expect(validation.ok).toBe(true);
    expect(compiled.case.status).toBe("draft");
    expect(compiled.routes).toHaveLength(2);
    expect(compiled.routes.every((route) => route.outcomeProbabilityAssessment.valueMode === "unquantified")).toBe(
      true
    );
    expect(compiled.routes.every((route) => route.routeChoiceWeight === undefined)).toBe(true);
    expect(compiled.domainSafetyProfile?.sensitiveDomainFlags).toEqual(["financial"]);
    expect(compiled.reinterviewQueue.map((item) => item.question)).toEqual([
      questions.utility_priorities.prompt,
      questions.evidence_needs.prompt
    ]);
    expect(compiled.monitoring.checks).toHaveLength(3);
    expect(compiled.monitoring.checks.every((check) => check.status === "watching")).toBe(true);
    expect(compiled.monitoring.checks.flatMap((check) => check.routeIds)).toEqual(
      expect.arrayContaining(compiled.routes.map((route) => route.id))
    );
  });

  it("runs a deep interview through every declared ontology layer and compiles the answers", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a deeply specified pilot");
    const session = completeDeepInterview(world.case.id);
    expect(session.mode).toBe("deep");
    expect(session.status).toBe("ready");
    expect(interviewProgress(session)).toMatchObject({ answered: session.askedQuestionIds.length, required: session.askedQuestionIds.length });
    const compiled = compileInterview(world, session, { actorId: "deep-user", actorType: "user", source: "test" });
    const validation = validatePlanningWorld(compiled);
    expect(validation.errors).toEqual([]);
    expect(validation.ok).toBe(true);
    expect(compiled.outcome).toMatchObject({
      nonGoals: ["Hiring a team", "Building a broad product suite"],
      maintenanceCondition: "The offer remains deliverable below twelve hours for eight weeks"
    });
    expect(compiled.currentReality.stakeholders).toEqual(["Buyer", "Referral partner", "Plan owner"]);
    expect(compiled.currentReality.knownFacts).toContain("Two prospects accepted discovery calls");
    expect(compiled.routes.map((route) => route.pathNarrative)).toEqual([
      "Direct outreach compresses the buyer-feedback loop",
      "Partner trust improves qualified conversion"
    ]);
    expect(compiled.tasks.map((task) => task.label)).toEqual([
      "Offer five prospects a fixed-scope paid pilot",
      "Ask two partners for one diagnostic referral each"
    ]);
    expect(compiled.routes.every((route) => route.leadingIndicators.includes("Paid conversion"))).toBe(true);
    expect(compiled.graph.nodes.filter((node) => node.type === "risk")).toHaveLength(2);
    expect(compiled.graph.nodes.find((node) => node.type === "evidence")?.label).toContain("Signed proposal and payment record");
    expect(compiled.monitoring).toMatchObject({
      tripwires: ["Weekly capacity falls below six hours", "A buyer requests regulated advice"],
      stopLosses: ["Stop if delivery exceeds the confirmed twelve-hour ceiling"],
      reinterviewCadence: "Weekly for six weeks, then monthly"
    });
    expect(compiled.monitoring.checks).toHaveLength(3);
    expect(compiled.reinterviewQueue).toEqual([]);
  });

  it("switches depth without losing answers and recomputes the exact compile gate", () => {
    let session = startInterview("case-mode", "adaptive");
    session = answerInterview(session, "safety_domains", []);
    session = answerInterview(session, "success_criteria", ["One observable result"]);
    const deep = changeInterviewMode(session, "deep");
    expect(deep.answers).toEqual(session.answers);
    expect(deep.mode).toBe("deep");
    expect(interviewProgress(deep)).toMatchObject({ answered: 2, required: 24 });
    const focused = changeInterviewMode(deep, "adaptive");
    expect(focused.mode).toBe("adaptive");
    expect(interviewProgress(focused)).toMatchObject({ answered: 2, required: 9 });
  });

  it("cancels an unfinished interview without accepting later answers", () => {
    const cancelled = cancelInterview(startInterview("case-cancel"));
    expect(cancelled).toMatchObject({ status: "cancelled", currentQuestionId: undefined });
    expect(() => answerInterview(cancelled, "safety_domains", [])).toThrow("cancelled interviews cannot accept more answers");
  });

  it("requires deep route and evidence details to align with their parent records", () => {
    let routeSession = startInterview("case-1", "deep");
    routeSession = answerInterview(routeSession, "route_ideas", ["Route A", "Route B"]);
    expect(() => answerInterview(routeSession, "route_mechanisms", ["Only one mechanism"])).toThrow("exactly one item for each of the 2 routes");

    let evidenceSession = startInterview("case-1", "deep");
    evidenceSession = answerInterview(evidenceSession, "evidence_needs", ["Demand", "Delivery"]);
    expect(() => answerInterview(evidenceSession, "evidence_sources", ["One source"])).toThrow("exactly one item for each of the 2 evidence needs");
  });
});
