import { describe, expect, it } from "vitest";
import { collectAttachedForecasts, forecastModelLabel, forecastTarget, localDateTimeValue, policyLabel, shortHash } from "./forecastModel";
import type { PlanningWorld } from "./types";

function worldFixture(): PlanningWorld {
  return {
    case: { id: "case-1", userGoal: "Stay solvent", status: "active", domainTags: [], horizon: { label: "90 days" } },
    outcome: { targetOutcome: "Solvent practice", minimumAcceptableResult: "No shortfall", successCriteria: [], resolutionRule: "Ledger balance" },
    currentReality: { baselineState: "Operating", resources: [], constraints: [], knownFacts: [], unknowns: [] },
    routes: [{
      id: "route-1", pathNarrative: "Pilot", interventionPolicy: "Sell a bounded pilot", decisionTriggers: [], leadingIndicators: [],
      outcomeProbabilityAssessment: { eventDefinition: "Pilot succeeds", valueMode: "unquantified", uncertaintyStatus: "unknown", semantics: "outcome probability", assumptionSet: [], evidenceBasis: [], calibrationScope: { status: "insufficient_history" } },
      utility: { expectedUtility: 0, terms: [] }
    }],
    tasks: [], evidence: [], decisions: [], reinterviewQueue: [],
    monitoring: { tripwires: [], stopLosses: [], reinterviewCadence: "weekly" }, planVersions: [],
    computationRuns: [
      {
        id: "run-1", createdAt: "2026-07-17T10:00:00.000Z", methodUsed: "omndiction:financial_runway",
        outputs: { policyId: "route-1", forecasts: [{
          forecast_id: "forecast-1", scenario_id: "scenario-1", scenario_hash: "1234567890abcdef",
          model_id: "financial_runway", model_version: "1.0", reference_policy_id: "reference:case-1",
          intervention_policy_id: "route-1", event_id: "cash_shortfall", prediction: { prediction_type: "binary", probability: 0.25 },
          calibration_status: "insufficient_history", diagnostics: []
        }] }
      },
      {
        id: "resolution-1", createdAt: "2026-07-17T11:00:00.000Z", methodUsed: "omndiction:forecast_resolution",
        outputs: { forecastId: "forecast-1", resolutionEvidenceIds: ["evidence-1"], resolution: { actual_binary: false },
          score: { score_id: "score-1", forecast_id: "forecast-1", rule: "brier", value: 0.0625, lower_is_better: true, diagnostics: ["Lower is better."] } }
      }
    ]
  };
}

describe("forecast browser model", () => {
  it("joins immutable forecast runs to their later resolution records", () => {
    const world = worldFixture();
    const attached = collectAttachedForecasts(world);
    expect(attached).toHaveLength(1);
    expect(attached[0].resolution).toMatchObject({ evidenceIds: ["evidence-1"], score: { rule: "brier", value: 0.0625 } });
    expect(forecastTarget(attached[0].forecast)).toBe("cash_shortfall");
    expect(forecastModelLabel("financial_runway_monte_carlo")).toBe("Monte Carlo forecast");
    expect(forecastModelLabel("financial_runway_deterministic_baseline")).toBe("Deterministic baseline");
    expect(policyLabel(world, "route-1")).toBe("Sell a bounded pilot");
    expect(policyLabel(world, "reference:case-1")).toBe("Continue current operations");
    expect(shortHash("1234567890abcdef")).toBe("1234567890ab…");
  });

  it("formats datetime-local values without shifting the represented instant", () => {
    const instant = new Date("2026-07-17T12:34:00.000Z");
    expect(new Date(localDateTimeValue(instant)).getTime()).toBe(instant.getTime());
  });
});
