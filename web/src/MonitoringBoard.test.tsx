// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MonitoringBoard } from "./MonitoringBoard";
import type { PlanningWorld } from "./types";

function worldFixture(): PlanningWorld {
  return {
    case: { id: "case-1", userGoal: "Keep delivery bounded", status: "active", domainTags: [], horizon: { label: "Six weeks" } },
    outcome: { targetOutcome: "Deliver", minimumAcceptableResult: "One pilot", successCriteria: [], resolutionRule: "Accepted delivery" },
    currentReality: { baselineState: "One pilot", resources: [], constraints: [], knownFacts: [], unknowns: [] },
    routes: [{
      id: "route-1", interventionPolicy: "Run a bounded pilot", pathNarrative: "Test", leadingIndicators: [], decisionTriggers: [],
      outcomeProbabilityAssessment: { eventDefinition: "Delivered", valueMode: "unquantified", uncertaintyStatus: "unknown", semantics: "route_outcome_under_policy", assumptionSet: [], evidenceBasis: [], calibrationScope: { status: "insufficient_history" } }, utility: { expectedUtility: 0, terms: [] }
    }],
    tasks: [{ id: "task-1", label: "Deliver the pilot", status: "known" }],
    evidence: [{ id: "evidence-1", observation: "Calendar reconciliation", reviewStatus: "no_change" }], decisions: [], reinterviewQueue: [],
    monitoring: {
      tripwires: ["Capacity falls below demand", "Legacy signal"], stopLosses: [], reinterviewCadence: "weekly",
      notificationPreferences: { onLaunchDigest: true, osNotifications: false, highUrgencyOnly: true },
      checks: [{ id: "check-1", kind: "tripwire", label: "Capacity gap", condition: "Capacity falls below demand", dueAt: "2026-07-20T12:00:00.000Z", status: "overdue", statusReason: "The due date passed.", routeIds: ["route-1"], taskIds: ["task-1"], evidenceIds: [] }]
    },
    planVersions: []
  };
}

describe("monitoring board", () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      const body = String(input).endsWith("/evaluate") ? { committed: false, changedIds: [] } : {};
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("edits linked checks through an idempotent PATCH mutation", async () => {
    const refresh = vi.fn(async () => undefined);
    render(<MonitoringBoard world={worldFixture()} refresh={refresh} />);
    expect(screen.getByText("1 need attention")).toBeInTheDocument();
    expect(screen.getByText("Untracked legacy conditions (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("heading", { name: "Edit this check" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Short label"), { target: { value: "Capacity threshold" } });
    fireEvent.click(screen.getByRole("button", { name: "Save check" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    const call = calls.find((item) => item.url.endsWith("/api/monitoring/checks/check-1"));
    expect(call?.init?.method).toBe("PATCH");
    expect(JSON.parse(String(call?.init?.body))).toMatchObject({
      caseId: "case-1",
      check: { label: "Capacity threshold", routeIds: ["route-1"], taskIds: ["task-1"] }
    });
  });

  it("requests browser permission before enabling versioned OS alerts", async () => {
    class BrowserNotification {
      static permission = "default";
      static requestPermission = vi.fn(async () => "granted");
    }
    vi.stubGlobal("Notification", BrowserNotification);
    const refresh = vi.fn(async () => undefined);
    render(<MonitoringBoard world={worldFixture()} refresh={refresh} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Send operating-system alerts" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(BrowserNotification.requestPermission).toHaveBeenCalledOnce();
    const call = calls.find((item) => item.url.endsWith("/api/cases/case-1/notification-preferences"));
    expect(JSON.parse(String(call?.init?.body))).toEqual({
      caseId: "case-1",
      preferences: { onLaunchDigest: true, osNotifications: true, highUrgencyOnly: true }
    });
  });

  it("requires a rationale and can bind a trigger to accepted evidence", async () => {
    const refresh = vi.fn(async () => undefined);
    render(<MonitoringBoard world={worldFixture()} refresh={refresh} />);
    fireEvent.click(screen.getByRole("button", { name: "Record trigger" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Add a rationale");
    fireEvent.change(screen.getByLabelText("State-change rationale"), { target: { value: "The reconciled calendar is below committed load." } });
    fireEvent.change(screen.getByLabelText("Accepted evidence (optional)"), { target: { value: "evidence-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Record trigger" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    const call = calls.find((item) => item.url.endsWith("/check-1/transition"));
    expect(call?.init?.method).toBe("POST");
    expect(JSON.parse(String(call?.init?.body))).toMatchObject({
      status: "triggered",
      evidenceIds: ["evidence-1"],
      rationale: "The reconciled calendar is below committed load."
    });
  });
});
