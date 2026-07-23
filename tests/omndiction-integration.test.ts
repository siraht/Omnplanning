import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { previewAnalysisPurposeSlice } from "../src/isa/purpose.js";
import { OmndictionClient } from "../src/omndiction/client.js";
import {
  compileFinancialRunwayScenario,
  referencePolicyId,
  serviceCapacityScenarioSpecSchema
} from "../src/omndiction/contracts.js";
import { validISABundle } from "./helpers/isaFixture.js";

const cli = resolve("../Omndiction/.venv/bin/omndiction");
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe.skipIf(!existsSync(cli))("real Omndiction integration", () => {
  it("negotiates capabilities and forecasts each policy through contract v1", async () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-10-17T12:00:00.000Z";
    const referenceId = referencePolicyId(world.case.id);
    const routeId = world.routes[0].id;
    const policy = (income: number) => ({
      recurringCashFlows: [
        {
          id: `income-${income}`,
          label: "Monthly receipts",
          direction: "inflow" as const,
          amountPerPeriod: { kind: "fixed" as const, value: income, provenance: ["integration fixture"] }
        },
        {
          id: `expenses-${income}`,
          label: "Monthly expenses",
          direction: "outflow" as const,
          amountPerPeriod: { kind: "fixed" as const, value: 5_000, provenance: ["integration fixture"] }
        }
      ],
      oneTimeCashFlows: [],
      taxRate: 0,
      dependenceAssumption: "independent" as const
    });
    const scenario = compileFinancialRunwayScenario(
      world,
      {
        currency: "USD",
        openingCash: 8_000,
        shortfallThreshold: 0,
        periodCount: 3,
        step: "monthly",
        assumptions: ["No financing is added during the horizon."],
        policies: { [referenceId]: policy(2_000), [routeId]: policy(7_000) }
      },
      new Date("2026-07-17T18:00:00Z")
    );
    const directory = mkdtempSync(join(tmpdir(), "omndiction-integration-test-"));
    temporaryDirectories.push(directory);
    const client = new OmndictionClient(cli, join(directory, "forecast-ledger.jsonl"), 30_000);

    const capabilities = await client.capabilities();
    expect(capabilities.capabilities).toContainEqual(
      expect.objectContaining({ id: "financial_runway", version: "1.0.0", status: "available" })
    );
    const [reference, route] = await Promise.all([
      client.forecast(scenario, referenceId, { seed: 7, samples: 256 }),
      client.forecast(scenario, routeId, { seed: 7, samples: 256 })
    ]);
    expect(reference.run.policy_id).toBe(referenceId);
    expect(route.run.policy_id).toBe(routeId);
    expect(reference.run.forecasts).toHaveLength(4);
    expect(route.run.forecasts).toHaveLength(4);
    expect(reference.run.domain_output.shortfallProbability).toBeGreaterThan(
      route.run.domain_output.shortfallProbability
    );
    expect(reference.ledgerEntries).toHaveLength(4);
    expect(route.ledgerEntries).toHaveLength(4);
    const purposeBundle = validISABundle();
    purposeBundle.criteria[0]!.content.statement =
      "The selected operating policy retains a positive cash balance through the 90-day horizon.";
    purposeBundle.criteria[0]!.content.scope = "Accepted business operating accounts and declared policy alternatives.";
    purposeBundle.criteria[0]!.content.horizon.endsAt = "2026-10-17T23:59:59.000Z";
    const purposeCreated = new Date();
    const purpose = previewAnalysisPurposeSlice({
      bundle: rehashIdealStateBundle(purposeBundle),
      sliceId: `aps_${randomUUID()}`,
      criterionIds: [purposeBundle.criteria[0]!.entityId],
      analysisKind: "forecast",
      capabilityId: "financial_runway",
      querySemantics: "passive_forecast",
      createdAt: purposeCreated.toISOString(),
      expiresAt: new Date(purposeCreated.getTime() + 86_400_000).toISOString(),
      informationCutoff: new Date(purposeCreated.getTime() - 120_000).toISOString(),
      reviewedBy: "actor.owner",
      reviewedAt: new Date(purposeCreated.getTime() - 60_000).toISOString(),
      actionAuthority: "not_requested",
      decision: {
        decisionId: "decision.operating-policy",
        question: "Which declared operating policy best protects runway?",
        actionIds: [referenceId, routeId],
        resultWouldChangeDecision: "Prefer the route only when its shortfall risk is lower under the same inputs.",
        decisionRuleProfile: "robust_expected_utility/1"
      },
      prohibitedUses: [
        "Do not interpret the passive forecast as an intervention effect.",
        "Do not close the linked ideal-state criterion from this forecast."
      ],
      reconciliationToken: "reconcile:project.test:v1:decision.operating-policy"
    });
    const purposeBound = await client.forecastWithPurpose(scenario, routeId, purpose.slice, {
      seed: 7,
      samples: 256
    });
    expect(purposeBound.analysisReceipt.purpose.sliceHash).toBe(purpose.sliceHash);
    expect(purposeBound.analysisReceipt.forecastLifecycle.criterionEvaluationCreated).toBe(false);
    expect(purposeBound.analysisReceipt.request.machineValidatedPurposeClaims).toContain("recipient");
    expect(purposeBound.analysisReceipt.request.humanAttestedPurposeClaims).toContain("criterion relevance");
    const binary = reference.run.forecasts.find(
      (forecast) => forecast.event_id === "cash_shortfall" && forecast.prediction.prediction_type === "binary"
    )!;
    const resolvedAt = "2026-10-17T18:00:00.000Z";
    const resolution = await client.resolveForecast({
      observation: {
        contract_version: "1.0",
        observation_id: "observation:integration-shortfall",
        scenario_id: scenario.scenario_id,
        observed_at: resolvedAt,
        available_at: resolvedAt,
        variable: "cash_shortfall",
        value: true,
        source: "integration fixture",
        provenance: ["accepted-evidence:integration"],
        quality: "high"
      },
      resolution: {
        contract_version: "1.0",
        resolution_id: "resolution:integration-shortfall",
        forecast_id: binary.forecast_id,
        resolved_at: resolvedAt,
        status: "resolved",
        actual_binary: true,
        observation_ids: ["observation:integration-shortfall"],
        resolver: "integration fixture",
        notes: "Resolved through the real sibling ledger."
      },
      scoreId: "score:integration-shortfall"
    });
    expect(resolution.score.rule).toBe("brier");
    expect(resolution.score.score_id).toBe("score:integration-shortfall");
  }, 30_000);

  it("runs the versioned service-capacity fixture through the sibling runtime", async () => {
    const scenario = serviceCapacityScenarioSpecSchema.parse(
      JSON.parse(readFileSync(resolve("contracts/omndiction/service-capacity-v1.example.json"), "utf8"))
    );
    const directory = mkdtempSync(join(tmpdir(), "omndiction-capacity-integration-test-"));
    temporaryDirectories.push(directory);
    const client = new OmndictionClient(cli, join(directory, "forecast-ledger.jsonl"), 30_000);
    const result = await client.forecastCapacity(scenario, "bounded-pilot", { seed: 19, samples: 256 });
    expect(result.run.model_id).toBe("service_capacity");
    expect(result.run.model_version).toBe("1.1.0");
    expect(result.run.forecasts).toHaveLength(8);
    expect(result.run.domain_output.serviceClasses.map((item) => item.id)).toEqual(["urgent", "standard"]);
    expect(result.ledgerEntries).toHaveLength(8);
  });
});

describe("Omndiction process cancellation", () => {
  it("kills an active forecast and returns an explicit cancellation code", async () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-10-17T12:00:00.000Z";
    const referenceId = referencePolicyId(world.case.id);
    const routeId = world.routes[0].id;
    const policy = {
      recurringCashFlows: [
        {
          id: "income",
          label: "Income",
          direction: "inflow" as const,
          amountPerPeriod: { kind: "fixed" as const, value: 1_000, provenance: ["cancellation fixture"] }
        }
      ],
      oneTimeCashFlows: [],
      taxRate: 0,
      dependenceAssumption: "independent" as const
    };
    const scenario = compileFinancialRunwayScenario(world, {
      currency: "USD",
      openingCash: 10_000,
      periodCount: 3,
      step: "monthly",
      assumptions: ["Cancellation test."],
      policies: { [referenceId]: policy, [routeId]: policy }
    });
    const directory = mkdtempSync(join(tmpdir(), "omndiction-cancellation-test-"));
    temporaryDirectories.push(directory);
    const client = new OmndictionClient(
      resolve("tests/fixtures/slow-omndiction.js"),
      join(directory, "ledger.jsonl"),
      30_000
    );
    const cancellation = new AbortController();
    const forecast = client.forecast(scenario, referenceId, { seed: 1, samples: 100, signal: cancellation.signal });
    setTimeout(() => cancellation.abort(), 50);
    await expect(forecast).rejects.toMatchObject({ code: "omndiction_cancelled" });
  });
});
