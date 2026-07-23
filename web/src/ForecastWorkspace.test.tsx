// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ForecastWorkspace } from "./ForecastWorkspace";
import type { PlanningWorld } from "./types";

function worldFixture(withRun = false): PlanningWorld {
  const world = {
    case: { id: "case-forecast", userGoal: "Keep a pilot sustainable", status: "active", horizon: { label: "90 days", startsAt: "2026-07-01T00:00:00.000Z", endsAt: "2026-09-29T00:00:00.000Z" }, domainTags: ["business_launch"] },
    outcome: { targetOutcome: "Sustainable pilot", successCriteria: [], minimumAcceptableResult: "No shortfall", resolutionRule: "Reconciled ledger" },
    currentReality: { baselineState: "One route", resources: [], constraints: [], knownFacts: [], unknowns: [] },
    routes: [{ id: "route-pilot", pathNarrative: "Pilot", interventionPolicy: "Sell a bounded pilot", leadingIndicators: [], decisionTriggers: [], outcomeProbabilityAssessment: {}, utility: { expectedUtility: 0, terms: [] } }],
    tasks: [], evidence: [{ id: "evidence-ledger", observation: "Reconciled ledger shows a threshold crossing", reviewStatus: "no_change" }], decisions: [], reinterviewQueue: [], monitoring: { tripwires: [], stopLosses: [], reinterviewCadence: "weekly" }, planVersions: [{ id: "version-1", createdAt: "2026-07-01T00:00:00.000Z", trigger: "initial", changeSummary: "Created", tags: [] }], computationRuns: []
  } as unknown as PlanningWorld;
  if (withRun) world.computationRuns = [{
    id: "computation-1", createdAt: "2026-07-17T12:00:00.000Z", methodUsed: "omndiction:financial_runway", inputsHash: "input-hash-1234567890", codeModelVersion: "1.2.0", randomSeed: 17,
    outputs: {
      scenarioHash: "scenario-hash-1234567890", sourceWorldVersionId: "version-1", policyId: "route-pilot", evidenceSnapshotIds: ["evidence-ledger"],
      analysisPurposeSliceId: "aps_reviewed",
      analysisReceiptHash: "ar-v1:receipt-hash",
      analysisReceipt: {
        receiptId: "ar_reviewed",
        request: { machineValidatedPurposeClaims: ["recipient", "capability"], humanAttestedPurposeClaims: ["criterion relevance"] },
        outputs: { resultRole: "analytical_context" },
        forecastLifecycle: { criterionEvaluationCreated: false }
      },
      scenario: { domain: "financial_runway", assumptions: ["No outside financing."], resolution: { resolution_date: "2026-09-29" } },
      forecasts: [{
        forecast_id: "forecast:pilot:shortfall", scenario_id: "scenario-1", scenario_hash: "scenario-hash-1234567890", model_id: "financial_runway_monte_carlo", model_version: "1.2.0", reference_policy_id: "reference:case-forecast", intervention_policy_id: "route-pilot", event_id: "cash_shortfall", prediction: { prediction_type: "binary", probability: 0.2 }, calibration_status: "insufficient_history", diagnostics: ["Synthetic history is not calibration."]
      }]
    }, diagnostics: ["Run completed."], warnings: ["Policy forecasts stay separate."], outcomeStatus: "completed", computationalBudget: { maxWallClockSeconds: 120, maxIterationsOrSamples: 2_000 }
  }];
  return world;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("forecast workspace", () => {
  it("builds and attaches financial and service-capacity scenarios", async () => {
    const world = worldFixture();
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("ideal-state-scopes")) return new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404, headers: { "content-type": "application/json" } });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>; calls.push({ url, body });
      const financialOutput = { currency: "USD", openingCash: 10_000, shortfallProbability: 0.2, endingBalanceQuantiles: { "0.1": -500, "0.5": 4_000, "0.9": 8_000 }, deterministicEndingBalance: 4_000, balancePath: [], sensitivityDrivers: [], dependenceAssumption: "independent" };
      const capacityOutput = { unit: "clients", startingBacklogUnits: 1, backlogTripwireUnits: 3, overloadProbability: 0.25, endingBacklogQuantiles: { "0.5": 1.5 }, deterministicEndingBacklog: 1, deterministicOverload: false, meanUtilization: 0.7, backlogPath: [], serviceDiscipline: "non_preemptive_priority", staffingCalendarPeriods: [], dependenceAssumption: "independent", serviceClasses: [{ id: "urgent", label: "Urgent commitments", priority: 1, deadlinePeriods: 7, deadlineMissProbability: 0.1, endingBacklogQuantiles: {}, deterministicEndingBacklog: 0, deterministicDeadlineMiss: false, path: [] }] };
      const isCapacity = url === "/api/capacity";
      return new Response(JSON.stringify({ attachedWorldVersionId: "version-2", computationRunIds: ["run-1", "run-2"], scenarioId: "scenario-1", semantics: "Policy-conditioned outcomes remain separate and are not normalized.", results: ["reference:case-forecast", "route-pilot"].map((policyId) => ({ run: { run_id: `run:${policyId}`, scenario_id: "scenario-1", policy_id: policyId, model_id: isCapacity ? "service_capacity" : "financial_runway", model_version: "1.0", random_seed: 17, sample_count: 2_000, forecasts: [], domain_output: isCapacity ? capacityOutput : financialOutput, diagnostics: [] } })) }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<ForecastWorkspace world={world} refresh={refresh} />);

    fireEvent.click(screen.getByRole("button", { name: "Run and attach forecasts" }));
    expect(await screen.findAllByText("cash-shortfall probability")).toHaveLength(2);
    expect(calls[0].url).toBe("/api/simulate");
    expect(calls[0].body).toMatchObject({ seed: 17, samples: 2_000, financialRunway: { periodCount: 90, step: "daily" } });
    expect(Object.keys((calls[0].body.financialRunway as { policies: Record<string, unknown> }).policies)).toEqual(["reference:case-forecast", "route-pilot"]);

    fireEvent.click(screen.getByRole("tab", { name: "Service capacity" }));
    fireEvent.click(screen.getByRole("button", { name: "Run and attach capacity forecasts" }));
    expect(await screen.findAllByText("capacity-overload probability")).toHaveLength(2);
    expect(calls[1].url).toBe("/api/capacity");
    const capacity = calls[1].body.serviceCapacity as { policies: Record<string, { serviceClasses: Array<{ demandShare: number }> }> };
    expect(Object.keys(capacity.policies)).toEqual(["reference:case-forecast", "route-pilot"]);
    expect(capacity.policies["route-pilot"].serviceClasses.map((item) => item.demandShare)).toEqual([0.4, 0.6]);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("shows frozen run provenance and resolves an attached forecast with accepted evidence", async () => {
    const world = worldFixture(true);
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("ideal-state-scopes")) return new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404, headers: { "content-type": "application/json" } });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>; calls.push({ url, body });
      return new Response(JSON.stringify({ forecastId: "forecast:pilot:shortfall", computationRunId: "resolution-1", versionId: "version-2", bundle: { observation: {}, resolution: { actual_binary: true }, score: { score_id: "score-1", forecast_id: "forecast:pilot:shortfall", rule: "brier", value: 0.64, lower_is_better: true, diagnostics: [] } } }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<ForecastWorkspace world={world} refresh={refresh} />);

    fireEvent.click(screen.getByRole("tab", { name: /Run history/ }));
    expect(screen.getByText("20% event probability")).toBeInTheDocument();
    expect(screen.getByText("Analytical context · criterion unchanged")).toBeInTheDocument();
    expect(screen.getByText("Receipt ar_reviewed · no criterion evaluation created")).toBeInTheDocument();
    expect(screen.getByText("Monte Carlo forecast · model 1.2.0")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Frozen inputs, hashes, and diagnostics"));
    expect(screen.getByText("input-hash-1…")).toBeInTheDocument();
    expect(screen.getByText("No outside financing.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record cash shortfall outcome for Monte Carlo forecast" }));
    fireEvent.click(screen.getByLabelText("Reconciled ledger shows a threshold crossing"));
    fireEvent.click(screen.getByRole("button", { name: "Record outcome and proper score" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls[0].url).toBe("/api/forecasts/forecast%3Apilot%3Ashortfall/resolve");
    expect(calls[0].body).toMatchObject({ caseId: "case-forecast", actualBinary: true, evidenceIds: ["evidence-ledger"], quality: "high" });
  });
});
