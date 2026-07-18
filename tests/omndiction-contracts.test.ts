import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import {
  compileFinancialRunwayScenario,
  compileServiceCapacityScenario,
  financialRunwayRequestSchema,
  referencePolicyId,
  serviceCapacityScenarioSpecSchema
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

function capacityInput(world = buildSampleWorld()) {
  const parameters = (hours: number) => ({
    demandUnitsPerPeriod: {
      kind: "triangular" as const,
      low: 1,
      mode: 2,
      high: 3,
      provenance: ["accepted inquiry history"]
    },
    serviceHoursPerUnit: {
      kind: "fixed" as const,
      value: 4,
      provenance: ["accepted delivery log"]
    },
    availableHoursPerPeriod: {
      kind: "fixed" as const,
      value: hours,
      provenance: ["confirmed calendar"]
    },
    startingBacklogUnits: 1,
    backlogTripwireUnits: 3,
    dependenceAssumption: "independent" as const,
    serviceDiscipline: "non_preemptive_priority" as const,
    serviceClasses: [
      {
        id: "urgent",
        label: "Urgent commitments",
        priority: 1,
        demandShare: 0.4,
        serviceHoursMultiplier: 0.75,
        startingBacklogUnits: 1,
        backlogTripwireUnits: 1,
        deadlinePeriods: 1
      },
      {
        id: "standard",
        label: "Standard commitments",
        priority: 2,
        demandShare: 0.6,
        serviceHoursMultiplier: 1.1,
        startingBacklogUnits: 0,
        backlogTripwireUnits: 3,
        deadlinePeriods: 3
      }
    ],
    staffingCalendar: []
  });
  return {
    unit: "clients",
    periodCount: 4,
    step: "weekly" as const,
    assumptions: ["No within-period abandonment or preemption."],
    policies: {
      [referencePolicyId(world.case.id)]: parameters(10),
      [world.routes[0].id]: parameters(16)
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

describe("Omnplanning to Omndiction service-capacity contract", () => {
  it("publishes a fixture that is byte-identical to Omndiction's capacity fixture", () => {
    const local = readFileSync(resolve("contracts/omndiction/service-capacity-v1.example.json"), "utf8");
    const sibling = readFileSync(
      resolve("../Omndiction/contracts/fixtures/omnplanning-service-capacity-v1.json"),
      "utf8"
    );
    expect(local).toBe(sibling);
    expect(serviceCapacityScenarioSpecSchema.parse(JSON.parse(local)).domain).toBe("service_capacity");
  });

  it("compiles frozen priority classes, deadlines, and policy capacity", () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-08-14T12:00:00.000Z";
    const scenario = compileServiceCapacityScenario(
      world,
      capacityInput(world),
      new Date("2026-07-17T18:00:00Z")
    );
    expect(scenario.reference_policy.id).toBe("reference:case-001");
    expect(scenario.resolution.event_definitions.map((event) => event.id)).toEqual([
      "capacity_overload",
      "deadline_miss.standard",
      "deadline_miss.urgent"
    ]);
    expect(scenario.resolution.secondary_outcomes).toEqual([
      "backlog_units.standard",
      "backlog_units.urgent"
    ]);
    expect(scenario.domain_parameters.policies).toHaveProperty("route-bootstrap");
  });

  it("rejects incomparable service classes and starting states", () => {
    const world = buildSampleWorld();
    world.case.horizon.startsAt = "2026-07-17T12:00:00.000Z";
    world.case.horizon.endsAt = "2026-08-14T12:00:00.000Z";
    const mismatchedClasses = capacityInput(world);
    mismatchedClasses.policies[world.routes[0].id].serviceClasses[0].deadlinePeriods = 2;
    expect(() => compileServiceCapacityScenario(world, mismatchedClasses)).toThrow(/same frozen service classes/);
    const mismatchedBacklog = capacityInput(world);
    mismatchedBacklog.policies[world.routes[0].id].startingBacklogUnits = 2;
    mismatchedBacklog.policies[world.routes[0].id].serviceClasses[0].startingBacklogUnits = 2;
    expect(() => compileServiceCapacityScenario(world, mismatchedBacklog)).toThrow(/share the observed starting backlog/);
  });
});
