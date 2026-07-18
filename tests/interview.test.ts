import { describe, expect, it } from "vitest";
import { validatePlanningWorld } from "../src/domain/validation.js";
import {
  answerInterview,
  compileInterview,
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
});
