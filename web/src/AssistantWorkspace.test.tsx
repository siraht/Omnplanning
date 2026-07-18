// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantWorkspace } from "./AssistantWorkspace";
import type { AssistantProposal, PlanningWorld } from "./types";

const world = { case: { id: "case-1" } } as PlanningWorld;
const proposal: AssistantProposal = {
  contractVersion: "1.0",
  id: "proposal-1",
  caseId: "case-1",
  purpose: "plan_critique",
  status: "previewed",
  boundary: {
    provider: "deterministic_local",
    model: "omnplanning-rules-v1",
    localVsRemote: "local",
    fieldsSent: ["currentReality.unknowns"],
    redactionsApplied: [],
    retentionTrainingSetting: "not_sent",
    userConsentState: "not_required_local"
  },
  request: { promptTemplateId: "omnplanning.plan_critique.v1", redactedPayload: { "currentReality.unknowns": ["pilot demand"] }, requestHash: "request-hash" },
  response: {
    summary: "One unknown should be resolved before commitment.",
    observations: ["Pilot demand remains unresolved."],
    suggestedQuestion: {
      question: "What is now known about pilot demand?",
      reason: "The answer can update a descriptive field.",
      affectedUncertainty: "pilot demand",
      expectedDecisionImpact: "high",
      urgency: "medium",
      answerType: "text"
    }
  },
  deterministicFallback: true,
  responseHash: "response-hash",
  proposalHash: "proposal-hash",
  createdAt: "2026-07-17T12:00:00.000Z",
  updatedAt: "2026-07-17T12:00:00.000Z"
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("assistant proposal workspace", () => {
  it("keeps local critique optional and applies only the exact reviewed question", async () => {
    const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
      calls.push({ url, body });
      const responseBody = !init?.method
        ? { proposals: [] }
        : url.includes("/review")
          ? { proposal: { ...proposal, status: "applied", review: { rationale: body?.rationale, reviewedAt: "2026-07-17T13:00:00.000Z", proposalHash: proposal.proposalHash } } }
          : { proposal };
      return new Response(JSON.stringify(responseBody), { status: url.includes("/review") ? 200 : 201, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<AssistantWorkspace world={world} refresh={refresh} />);
    expect(await screen.findByText("The normal interview and planning workflows remain fully usable without one.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create local critique" }));
    expect(await screen.findByText("One unknown should be resolved before commitment.")).toBeInTheDocument();
    expect(screen.getByText("Deterministic local")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add exact question" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Review rationale"), { target: { value: "This directly addresses the recorded uncertainty." } });
    fireEvent.click(screen.getByRole("button", { name: "Add exact question" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls.at(-1)).toEqual({
      url: "/api/assistant/proposals/proposal-1/review",
      body: {
        caseId: "case-1",
        decision: "apply",
        proposalHash: "proposal-hash",
        rationale: "This directly addresses the recorded uncertainty."
      }
    });
  });
});
