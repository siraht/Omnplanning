import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import {
  compileFinancialRunwayScenario,
  financialRunwayRequestSchema,
  referencePolicyId
} from "../src/omndiction/contracts.js";
import { omndictionScenarioSpecSchema } from "../src/omndiction/contracts.js";

function financialInput(world = buildSampleWorld()) {
  const cashFlows = (income: number) => ({
    recurringCashFlows: [
      {
        id: `income-${income}`,
        label: "Monthly receipts",
        direction: "inflow" as const,
        amountPerPeriod: {
          kind: "triangular" as const,
          low: income * 0.5,
          mode: income,
          high: income * 1.5,
          provenance: ["user-elicited range"]
        }
      },
      {
        id: `expenses-${income}`,
        label: "Monthly expenses",
        direction: "outflow" as const,
        amountPerPeriod: {
          kind: "normal" as const,
          mean: 5_000,
          standardDeviation: 500,
          minimum: 3_000,
          maximum: 7_000,
          provenance: ["three-month expense history"]
        }
      }
    ],
    oneTimeCashFlows: [],
    taxRate: 0.25,
    dependenceAssumption: "independent" as const
  });
  return {
    currency: "USD",
    openingCash: 18_000,
    shortfallThreshold: 0,
    periodCount: 3,
    step: "monthly" as const,
    assumptions: ["No financing is added during the horizon."],
    policies: {
      [referencePolicyId(world.case.id)]: cashFlows(2_500),
      [world.routes[0].id]: cashFlows(5_000)
    }
  };
}

describe("Omnplanning to Omndiction financial-runway contract", () => {
  it("publishes a fixture that is byte-identical to Omndiction's contract fixture", () => {
    const local = readFileSync(resolve("contracts/omndiction/financial-runway-v1.example.json"), "utf8");
    const sibling = readFileSync(
      resolve("../Omndiction/contracts/fixtures/omnplanning-financial-runway-v1.json"),
      "utf8"
    );
    expect(local).toBe(sibling);
    expect(omndictionScenarioSpecSchema.parse(JSON.parse(local)).contract_version).toBe("1.0");
  });

  it("maps the planning world into explicit reference and intervention policies", () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-10-17T12:00:00.000Z";
    const scenario = compileFinancialRunwayScenario(world, financialInput(world), new Date("2026-07-17T18:00:00Z"));
    expect(scenario.reference_policy.id).toBe("reference:case-001");
    expect(scenario.intervention_policies.map((policy) => policy.id)).toEqual(["route-bootstrap"]);
    expect(scenario.scenario_semantics).toBe("overlapping");
    expect(scenario.resolution.scoring_plan.scenario_distribution).toBe("score_events_separately");
    expect(scenario.domain_parameters.policies).toHaveProperty("reference:case-001");
    expect(scenario.domain_parameters.policies).toHaveProperty("route-bootstrap");
    expect(scenario.assumptions).toContain("Cash-flow distributions are independent in financial-runway contract v1.");
  });

  it("requires exactly one input set for every declared policy", () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-10-17T12:00:00.000Z";
    const input = financialInput(world);
    delete input.policies[world.routes[0].id];
    expect(() => compileFinancialRunwayScenario(world, input)).toThrow(/missing=route-bootstrap/);
    expect(() =>
      compileFinancialRunwayScenario(world, {
        ...financialInput(world),
        policies: { ...financialInput(world).policies, "route-undeclared": financialInput(world).policies[referencePolicyId(world.case.id)] }
      })
    ).toThrow(/extra=route-undeclared/);
  });

  it("rejects distributions whose shape is under-specified", () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-10-17T12:00:00.000Z";
    const input = financialInput(world);
    const reference = input.policies[referencePolicyId(world.case.id)];
    reference.recurringCashFlows[0].amountPerPeriod = {
      kind: "normal",
      provenance: ["missing spread"]
    } as never;
    expect(financialRunwayRequestSchema.safeParse(input).success).toBe(false);
  });
});
