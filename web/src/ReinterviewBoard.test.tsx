// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReinterviewBoard } from "./ReinterviewBoard";
import type { PlanningWorld, ReinterviewResponsePreview } from "./types";

function worldFixture(): PlanningWorld {
  return {
    case: { id: "case-1", userGoal: "Learn from delivery", status: "active", domainTags: [], horizon: { label: "Six weeks" } },
    outcome: { targetOutcome: "Deliver", minimumAcceptableResult: "One pilot", successCriteria: [], resolutionRule: "Accepted delivery" },
    currentReality: { baselineState: "Pilot complete", resources: [], constraints: [], knownFacts: ["Pilot completed"], unknowns: ["How many delivery hours were required?"] },
    routes: [], tasks: [], evidence: [], decisions: [],
    reinterviewQueue: [{ id: "prompt-1", question: "How many delivery hours were required?", reason: "Capacity is unverified.", affectedUncertainty: "service hours", expectedDecisionImpact: "high", urgency: "high", answerSchema: { answerType: "text" }, status: "pending" }],
    monitoring: { tripwires: [], stopLosses: [], reinterviewCadence: "at each decision trigger" }, planVersions: [{ id: "version-1", createdAt: "2026-07-17T12:00:00.000Z", trigger: "initial", changeSummary: "Created", tags: [] }]
  };
}

const preview: ReinterviewResponsePreview = {
  contractVersion: "1.0", promptId: "prompt-1", baseVersionId: "version-1", answer: "Six hours", rationale: "Measured from the accepted delivery log.",
  changes: {
    knownFactsBefore: ["Pilot completed"],
    knownFactsAfter: ["Pilot completed", "How many delivery hours were required? — Six hours"],
    unknownsBefore: ["How many delivery hours were required?"], unknownsAfter: [], promptStatusBefore: "pending", promptStatusAfter: "answered"
  },
  changesForecastState: false, changesProbabilityState: false, previewHash: "1234567890abcdef"
};

describe("reinterview board", () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url: String(input), body });
      return new Response(JSON.stringify(body.approve === false ? { preview } : {}), { status: 200, headers: { "content-type": "application/json" } });
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows and approves the exact answer diff without forecast claims", async () => {
    const refresh = vi.fn(async () => undefined);
    render(<ReinterviewBoard world={worldFixture()} refresh={refresh} />);
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Six hours" } });
    fireEvent.change(screen.getByLabelText("Source and rationale"), { target: { value: "Measured from the accepted delivery log." } });
    fireEvent.click(screen.getByRole("button", { name: "Preview exact response" }));
    expect(await screen.findByText("Forecast unchanged")).toBeInTheDocument();
    expect(screen.getByText("How many delivery hours were required? — Six hours")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve this exact response" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toMatchObject({ approve: false, answer: "Six hours" });
    expect(calls[1].body).toMatchObject({ approve: true, previewHash: "1234567890abcdef", answer: "Six hours" });
  });

  it("creates a user-authored follow-up with explicit impact and answer semantics", async () => {
    const refresh = vi.fn(async () => undefined);
    render(<ReinterviewBoard world={worldFixture()} refresh={refresh} />);
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "Did the client renew?" } });
    fireEvent.change(screen.getByLabelText("Why it matters"), { target: { value: "Renewal changes the route decision." } });
    fireEvent.change(screen.getByLabelText("Affected uncertainty"), { target: { value: "repeat demand" } });
    fireEvent.change(screen.getByLabelText("Decision impact"), { target: { value: "high" } });
    fireEvent.change(screen.getByLabelText("Answer type"), { target: { value: "date" } });
    fireEvent.click(screen.getByRole("button", { name: "Add follow-up question" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls[0]).toMatchObject({
      url: "/api/reinterview/prompts",
      body: { caseId: "case-1", prompt: { question: "Did the client renew?", expectedDecisionImpact: "high", answerType: "date" } }
    });
  });
});
