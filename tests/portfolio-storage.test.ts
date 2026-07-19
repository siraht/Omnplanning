import { describe, expect, it } from "vitest";
import { hashJson } from "../src/domain/validation.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { analyzePlanningPortfolio, planningPortfolioRequestSchema } from "../src/planning/portfolio.js";
import { PlanningRepository, PortfolioMembershipConflictError } from "../src/storage/repository.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";

const actor = { actorId: "portfolio-test", actorType: "user", source: "test" };

function seededRepository() {
  const repository = new PlanningRepository(":memory:");
  const first = buildSampleWorld();
  const second = seedWorldFromTemplate("skill_acquisition", "Build a durable acquisition capability");
  repository.saveNewWorld(first);
  repository.saveNewWorld(second);
  return { repository, first, second };
}

function requestFor(caseIds: string[]) {
  return planningPortfolioRequestSchema.parse({
    contractVersion: "1.0",
    portfolioId: "program-1",
    name: "Financial floor and capability program",
    outcome: "Protect the floor while advancing one compounding capability.",
    periods: 2,
    periodLabel: "week",
    resources: [
      { id: "attention", label: "Focused attention", unit: "hours", kind: "renewable", capacity: 8, protectedReserve: 2 }
    ],
    scenarios: [
      { id: "base", label: "Expected operating conditions", weight: 2 },
      { id: "stress", label: "Capacity stress", weight: 1 }
    ],
    cases: [
      {
        caseId: caseIds[0], label: "Protect the floor", category: "floor", required: true, priorityTier: 1,
        routes: [{ id: "steady", label: "Steady route", scenarioUtility: { base: 80, stress: 90 }, resourceDemandByPeriod: { attention: { "1": 2, "2": 2 } } }]
      },
      {
        caseId: caseIds[1], label: "Build capability", category: "growth", required: false, priorityTier: 2,
        routes: [{ id: "focused", label: "Focused route", scenarioUtility: { base: 75, stress: 55 }, resourceDemandByPeriod: { attention: { "1": 3, "2": 3 } } }]
      }
    ],
    diversityFloors: { floor: 1 },
    decisionRule: { mode: "max_weighted_utility", minimumSelectedCases: 1, maximumSelectedCases: 2 }
  });
}

describe("portfolio persistence", () => {
  it("saves a referentially valid draft and prevents deletion of a member case", () => {
    const { repository, first, second } = seededRepository();
    try {
      const request = requestFor([first.case.id, second.case.id]);
      const stored = repository.savePortfolioDraft(request, actor, new Date("2026-07-18T10:00:00.000Z"));
      expect(stored).toMatchObject({ id: request.portfolioId, status: "draft", currentVersionId: null, requestHash: hashJson(request) });
      expect(stored.memberSnapshots).toHaveLength(2);
      expect(stored.memberSnapshots.every((snapshot) => snapshot.caseVersionId && snapshot.caseSnapshotHash)).toBe(true);
      expect(repository.listPortfolios()).toHaveLength(1);
      expect(() => repository.deleteCase(first.case.id)).toThrow(PortfolioMembershipConflictError);
      expect(repository.listPortfolioLedger(request.portfolioId)).toEqual([
        expect.objectContaining({ eventType: "portfolio_draft_saved", payload: expect.objectContaining({ requestHash: hashJson(request) }) })
      ]);
      expect(repository.deletePortfolio(request.portfolioId)).toMatchObject({ deletedMembers: 2, deletedLedgerEntries: 1, deletedPortfolios: 1 });
      expect(repository.deleteCase(first.case.id).deleted.cases).toBe(1);
    } finally {
      repository.close();
    }
  });

  it("approves only the exact analyzed request and member snapshots as an immutable version", () => {
    const { repository, first, second } = seededRepository();
    try {
      const request = requestFor([first.case.id, second.case.id]);
      const draft = repository.savePortfolioDraft(request, actor);
      const analysis = analyzePlanningPortfolio(request);
      const previewHash = hashJson({ requestHash: analysis.requestHash, analysisHash: hashJson(analysis), memberSnapshots: draft.memberSnapshots });
      const version = repository.approvePortfolio(request, analysis, draft.memberSnapshots, previewHash, "Approve bounded weekly focus set.", actor, new Date("2026-07-18T11:00:00.000Z"));
      expect(version).toMatchObject({ portfolioId: request.portfolioId, parentVersionId: null, previewHash, changeSummary: "Approve bounded weekly focus set." });
      expect(version.analysis.selected?.selections).toEqual({ [first.case.id]: "steady", [second.case.id]: "focused" });
      expect(repository.getPortfolio(request.portfolioId)).toMatchObject({ status: "approved", currentVersionId: version.id });
      expect(repository.listPortfolioVersions(request.portfolioId)).toEqual([version]);
      expect(repository.listPortfolioLedger(request.portfolioId).map((entry) => entry.eventType)).toEqual(["portfolio_draft_saved", "portfolio_focus_set_approved"]);

      const unchanged = repository.savePortfolioDraft(request, actor);
      expect(unchanged.status).toBe("approved");
      repository.commitWorld({
        ...first,
        currentReality: { ...first.currentReality, baselineState: `${first.currentReality.baselineState} Current capacity changed.` }
      }, actor, "manual_edit", "Update current capacity.");
      expect(repository.savePortfolioDraft(request, actor).status).toBe("draft");
      const revised = repository.savePortfolioDraft({ ...request, name: "Revised program" }, actor);
      expect(revised).toMatchObject({ status: "draft", currentVersionId: version.id });
      expect(repository.listPortfolioVersions(request.portfolioId)).toEqual([version]);
    } finally {
      repository.close();
    }
  });

  it("rejects approval if any independently versioned case changes after preview", () => {
    const { repository, first, second } = seededRepository();
    try {
      const request = requestFor([first.case.id, second.case.id]);
      const draft = repository.savePortfolioDraft(request, actor);
      const analysis = analyzePlanningPortfolio(request);
      const previewHash = hashJson({ requestHash: analysis.requestHash, analysisHash: hashJson(analysis), memberSnapshots: draft.memberSnapshots });
      repository.commitWorld({
        ...first,
        currentReality: { ...first.currentReality, baselineState: `${first.currentReality.baselineState} A new obligation was confirmed.` }
      }, actor, "manual_edit", "Record a new obligation.");
      expect(() => repository.approvePortfolio(request, analysis, draft.memberSnapshots, previewHash, "Approve stale focus set.", actor)).toThrow(/changed after preview/);
      expect(repository.getPortfolio(request.portfolioId)?.status).toBe("draft");
      expect(repository.listPortfolioVersions(request.portfolioId)).toEqual([]);
    } finally {
      repository.close();
    }
  });

  it("detects portfolio-ledger tampering before returning history", () => {
    const { repository, first, second } = seededRepository();
    try {
      const request = requestFor([first.case.id, second.case.id]);
      repository.savePortfolioDraft(request, actor);
      repository.db.prepare("UPDATE portfolio_ledger_entries SET payload_json = '{}' WHERE portfolio_id = ?").run(request.portfolioId);
      expect(() => repository.listPortfolioLedger(request.portfolioId)).toThrow(/payload hash mismatch/);
      repository.db.prepare("UPDATE portfolio_ledger_entries SET payload_json = ?, payload_hash = ?, event_version = 99 WHERE portfolio_id = ?")
        .run(JSON.stringify({ repaired: true }), hashJson({ repaired: true }), request.portfolioId);
      expect(() => repository.listPortfolioLedger(request.portfolioId)).toThrow(/Unsupported portfolio ledger event version/);
    } finally {
      repository.close();
    }
  });

  it("detects tampering in immutable portfolio request, analysis, and preview bindings", () => {
    const { repository, first, second } = seededRepository();
    try {
      const request = requestFor([first.case.id, second.case.id]);
      const draft = repository.savePortfolioDraft(request, actor);
      const analysis = analyzePlanningPortfolio(request);
      const previewHash = hashJson({ requestHash: analysis.requestHash, analysisHash: hashJson(analysis), memberSnapshots: draft.memberSnapshots });
      const version = repository.approvePortfolio(request, analysis, draft.memberSnapshots, previewHash, "Approve exact portfolio.", actor);

      repository.db.prepare("UPDATE portfolio_versions SET analysis_json = '{}' WHERE id = ?").run(version.id);
      expect(() => repository.getPortfolioVersion(request.portfolioId, version.id)).toThrow(/analysis hash mismatch/);
      repository.db.prepare("UPDATE portfolio_versions SET analysis_json = ?, preview_hash = 'tampered' WHERE id = ?").run(JSON.stringify(analysis), version.id);
      expect(() => repository.getPortfolioVersion(request.portfolioId, version.id)).toThrow(/preview hash mismatch/);

      repository.db.prepare("UPDATE planning_portfolios SET request_json = '{}' WHERE id = ?").run(request.portfolioId);
      expect(() => repository.getPortfolio(request.portfolioId)).toThrow(/request hash mismatch/);
    } finally {
      repository.close();
    }
  });
});
