// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IdealStateWorkspace } from "./IdealStateWorkspace";
import type { PlanningWorld } from "./types";

const world = {
  case: { id: "case-isa", userGoal: "Launch a trustworthy website", status: "active", horizon: { label: "Quarter", endsAt: "2026-10-23T00:00:00.000Z" }, domainTags: ["website"] },
  outcome: { targetOutcome: "Launch", minimumAcceptableResult: "Priority journeys work", successCriteria: ["Every priority journey passes review"], resolutionRule: "Signed launch review" },
  currentReality: { baselineState: "A prototype exists", resources: [], constraints: ["Protect client records"], knownFacts: [], unknowns: ["Analytics owner"] },
  routes: [], tasks: [], evidence: [], decisions: [], reinterviewQueue: [],
  monitoring: { tripwires: [], stopLosses: ["No launch without sign-off"], reinterviewCadence: "monthly" }, planVersions: []
} as unknown as PlanningWorld;

const audit = {
  ready: true,
  coverage: { reviewedLoadBearingFacets: 1, coveredLoadBearingFacets: 1, requiredCriteria: 1, requiredCriteriaWithPath: 1 },
  fog: { active: 1, dispositioned: 0 },
  authority: { criteriaWithAuthority: 1, criteriaMissingAuthority: 0, governedStakeholders: 2 },
  diagnostics: [{ severity: "warning", code: "governance_downgrade_refused", path: "governanceProfile", message: "Governance was raised." }],
  preflight: [{ code: "metric_passes_vision_fails", question: "How could every metric pass while the vision fails?", evidence: [], severity: "challenge" }]
};
const bundle = {
  artifact: { id: "isa_case", revisionId: "isar_candidate", title: "Launch a trustworthy website", governanceProfile: "governed", version: 1, semanticRootHash: "isa-semantic-v1:abc" },
  principalStatements: [{ entityId: "principal", content: { verbatimText: world.case.userGoal } }],
  intentFacets: [{ entityId: "facet", content: { label: "Every priority journey passes review", derivationType: "interpretation", reviewState: "reviewed", rationale: "Explicit success answer" } }],
  problem: { content: { statement: "The launch state is implicit", whyItMatters: "Trust" } },
  vision: { content: { experientialDescription: "Visitors and operators trust the site" } },
  goal: { content: { statement: world.case.userGoal } },
  criteria: [{ entityId: "criterion", content: { displayKey: "ISC-1", statement: "Every priority journey passes review", obligationTier: "required", claimRole: "outcome", polarity: "must_hold", temporalMode: "point", protectedObligation: false } }],
  fog: [{ entityId: "fog", content: { question: "Who owns analytics?", disposition: "captured" } }]
};
const preview = { committed: false, approvable: true, governance: { minimumProfile: "governed", selectedProfile: "governed", triggers: ["other affected people"], unresolvedInputs: ["irreversibleCommitment"], downgradeRefused: true }, audit, bundle };
const candidate = { status: "candidate", approvedVersion: null, envelope: { candidateRevisionId: "isar_candidate", impactPreviewHash: "isa-impact-v1:exact" }, approvalHash: "isa-approval-v1:exact", audit, bundle };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Ideal State Artifact workspace", () => {
  it("preserves literal intent and previews derived interpretations without writes", async () => {
    const calls: Array<{ url: string; method?: string; body?: any }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input); calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("ideal-state-scopes")) return new Response(JSON.stringify({ error: { code: "isa_not_found", message: "not found" } }), { status: 404, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify(preview), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<IdealStateWorkspace world={world} />);
    expect(screen.getByRole("textbox", { name: /Your goal, in your own words/i })).toHaveValue(world.case.userGoal);
    fireEvent.click(screen.getByRole("checkbox", { name: /I reviewed the intended interpretations/i }));
    fireEvent.click(screen.getByRole("button", { name: /compile review artifact/i }));
    expect(await screen.findByText("Principal · literal")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Structurally ready for deliberate approval" })).toBeInTheDocument();
    expect(screen.getAllByText(world.case.userGoal).length).toBeGreaterThan(0);
    expect(screen.getByText("System · derived interpretations")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create exact candidate/i })).toBeEnabled();
    const previewCall = calls.find((item) => item.url === "/api/ideal-states/preview");
    expect(previewCall?.body.request).toMatchObject({ literalGoal: world.case.userGoal, interpretationsReviewed: true, governance: { affectedPeople: "others" } });
    expect(previewCall?.method).toBe("POST");
  });

  it("requires separate candidate and exact-approval confirmations", async () => {
    let stage = 0;
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input); calls.push(url);
      if (url.includes("ideal-state-scopes")) return new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404, headers: { "content-type": "application/json" } });
      if (url === "/api/ideal-states/preview") return new Response(JSON.stringify(preview), { status: 200, headers: { "content-type": "application/json" } });
      if (url === "/api/ideal-states") { stage = 1; return new Response(JSON.stringify({ committed: true, candidate }), { status: 201, headers: { "content-type": "application/json" } }); }
      stage = 2;
      return new Response(JSON.stringify({ committed: true, candidate: { ...candidate, status: "approved", approvedVersion: 1, approvalHash: null } }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<IdealStateWorkspace world={world} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /I reviewed the intended interpretations/i }));
    fireEvent.click(screen.getByRole("button", { name: /compile review artifact/i }));
    fireEvent.click(await screen.findByRole("button", { name: /create exact candidate/i }));
    const approve = await screen.findByRole("button", { name: /approve this exact ISA/i });
    expect(stage).toBe(1); expect(approve).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /I reviewed the literal intent/i }));
    expect(approve).toBeEnabled(); fireEvent.click(approve);
    await waitFor(() => expect(stage).toBe(2));
    expect(await screen.findByText("Approved artifact exports")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "portable.md" })).toHaveAttribute("href", expect.stringContaining("profile=portable"));
    expect(calls).toEqual(expect.arrayContaining(["/api/ideal-states", "/api/ideal-state-candidates/isar_candidate/approve"]));
  });

  it("shows a revision candidate's bounded impact before exact approval", async () => {
    const revisionCandidate = { ...candidate, bundle: { ...bundle, artifact: { ...bundle.artifact, version: 2 } } };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/impact")) return new Response(JSON.stringify({
        completeness: "complete_recorded_graph", cutoffSequence: 14,
        affected: { criterionEvaluationIds: ["evaluation-1"], gapAssessmentIds: [], analysisReceiptHashes: [], planningRecordIds: ["task-1"], forecastRecordIds: ["forecast-1"], traceEdgeIds: ["trace-1"] },
        conservativeStaleness: { required: false, broadenedRecordIds: [], frontierNodeIds: [] },
        boundaries: ["Completeness applies only to the frozen recorded dependency graph."], receiptHash: "isa-impact-receipt-v1:exact"
      }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ artifactId: bundle.artifact.id, approved: { bundle, audit }, manifests: [revisionCandidate] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<IdealStateWorkspace world={world} />);
    expect(await screen.findByRole("heading", { name: "complete recorded graph" })).toBeInTheDocument();
    expect(screen.getByText("COMPLETE RECORDED GRAPH")).toBeInTheDocument();
    expect(screen.getByText("Forecasts affected").nextElementSibling).toHaveTextContent("1");
    expect(screen.getByText(/frozen recorded dependency graph/)).toBeInTheDocument();
  });

  it("keeps large criterion atlases searchable and DOM-bounded", async () => {
    const criteria = Array.from({ length: 205 }, (_, index) => ({
      entityId: `criterion-${index + 1}`,
      content: { displayKey: `ISC-${index + 1}`, statement: `Observable claim ${index + 1}`, obligationTier: "required", claimRole: "outcome", polarity: "must_hold", temporalMode: "point", protectedObligation: false }
    }));
    const large = { ...bundle, criteria };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("pursuit-coverage")) return new Response(JSON.stringify({ tracedWorkIds: [], untracedWorkIds: [], pursuedCriterionIds: [], uncoveredRequiredCriterionIds: [], warnings: [] }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("ideal-state-hierarchy")) return new Response(JSON.stringify({ memberships: [] }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ artifactId: bundle.artifact.id, approved: { bundle: large, audit }, manifests: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<IdealStateWorkspace world={world} />);
    const search = await screen.findByRole("searchbox", { name: "Search criteria" });
    expect(screen.getByText("Observable claim 100")).toBeInTheDocument();
    expect(screen.queryByText("Observable claim 101")).not.toBeInTheDocument();
    expect(screen.getByText(/Showing 100 of 205/)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "claim 205" } });
    expect(await screen.findByText("Observable claim 205")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 1/)).toBeInTheDocument();
  });
});
