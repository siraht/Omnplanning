import { z } from "zod";
import type { PlanningWorld } from "../domain/schema.js";

const nonEmpty = z.string().trim().min(1);
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);

const amountDistributionSchema = z
  .object({
    kind: z.enum(["fixed", "normal", "triangular"]),
    value: z.number().nonnegative().optional(),
    mean: z.number().nonnegative().optional(),
    standardDeviation: z.number().positive().optional(),
    low: z.number().nonnegative().optional(),
    mode: z.number().nonnegative().optional(),
    high: z.number().nonnegative().optional(),
    minimum: z.number().nonnegative().default(0),
    maximum: z.number().positive().optional(),
    provenance: z.array(nonEmpty).min(1)
  })
  .superRefine((distribution, context) => {
    if (distribution.kind === "fixed" && distribution.value === undefined) {
      context.addIssue({ code: "custom", path: ["value"], message: "fixed distributions require value" });
    }
    if (
      distribution.kind === "normal" &&
      (distribution.mean === undefined || distribution.standardDeviation === undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["mean"],
        message: "normal distributions require mean and standardDeviation"
      });
    }
    if (
      distribution.kind === "triangular" &&
      (distribution.low === undefined || distribution.mode === undefined || distribution.high === undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["low"],
        message: "triangular distributions require low, mode, and high"
      });
    }
    if (
      distribution.low !== undefined &&
      distribution.mode !== undefined &&
      distribution.high !== undefined &&
      !(distribution.low <= distribution.mode && distribution.mode <= distribution.high)
    ) {
      context.addIssue({
        code: "custom",
        path: ["mode"],
        message: "triangular parameters must satisfy low <= mode <= high"
      });
    }
    if (distribution.maximum !== undefined && distribution.minimum > distribution.maximum) {
      context.addIssue({ code: "custom", path: ["maximum"], message: "maximum must be >= minimum" });
    }
    if (distribution.kind === "normal" && distribution.mean !== undefined) {
      if (distribution.mean < distribution.minimum) {
        context.addIssue({ code: "custom", path: ["mean"], message: "normal mean is below minimum" });
      }
      if (distribution.maximum !== undefined && distribution.mean > distribution.maximum) {
        context.addIssue({ code: "custom", path: ["mean"], message: "normal mean is above maximum" });
      }
    }
    if (distribution.kind === "triangular" && distribution.low !== undefined && distribution.high !== undefined) {
      if (distribution.low < distribution.minimum) {
        context.addIssue({ code: "custom", path: ["low"], message: "triangular low is below minimum" });
      }
      if (distribution.maximum !== undefined && distribution.high > distribution.maximum) {
        context.addIssue({ code: "custom", path: ["high"], message: "triangular high is above maximum" });
      }
    }
  });

const recurringCashFlowSchema = z.object({
  id: identifier,
  label: nonEmpty,
  direction: z.enum(["inflow", "outflow"]),
  amountPerPeriod: amountDistributionSchema,
  growthRatePerPeriod: z.number().gt(-1).max(5).default(0),
  startsPeriod: z.number().int().min(1).default(1),
  endsPeriod: z.number().int().min(1).optional(),
  taxable: z.boolean().default(false)
}).superRefine((flow, context) => {
  if (flow.endsPeriod !== undefined && flow.endsPeriod < flow.startsPeriod) {
    context.addIssue({ code: "custom", path: ["endsPeriod"], message: "endsPeriod must be >= startsPeriod" });
  }
  if (flow.direction === "outflow" && flow.taxable) {
    context.addIssue({ code: "custom", path: ["taxable"], message: "outflows cannot be taxable" });
  }
});

const oneTimeCashFlowSchema = z.object({
  id: identifier,
  label: nonEmpty,
  direction: z.enum(["inflow", "outflow"]),
  amount: amountDistributionSchema,
  period: z.number().int().min(1),
  taxable: z.boolean().default(false)
}).superRefine((flow, context) => {
  if (flow.direction === "outflow" && flow.taxable) {
    context.addIssue({ code: "custom", path: ["taxable"], message: "outflows cannot be taxable" });
  }
});

const policyRunwayParametersSchema = z.object({
  recurringCashFlows: z.array(recurringCashFlowSchema),
  oneTimeCashFlows: z.array(oneTimeCashFlowSchema).default([]),
  taxRate: z.number().min(0).max(1).default(0),
  dependenceAssumption: z.literal("independent")
}).superRefine((policy, context) => {
  const ids = [...policy.recurringCashFlows, ...policy.oneTimeCashFlows].map((flow) => flow.id);
  if (ids.length !== new Set(ids).size) {
    context.addIssue({ code: "custom", path: ["recurringCashFlows"], message: "cash-flow ids must be unique" });
  }
});

export const financialRunwayRequestSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  openingCash: z.number().nonnegative(),
  shortfallThreshold: z.number().nonnegative().default(0),
  periodCount: z.number().int().min(1).max(600),
  step: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"]),
  assumptions: z.array(nonEmpty).min(1),
  policies: z.record(identifier, policyRunwayParametersSchema)
});

export type FinancialRunwayRequest = z.infer<typeof financialRunwayRequestSchema>;

export const omndictionScenarioSpecSchema = z.object({
  contract_version: z.literal("1.0"),
  scenario_id: identifier,
  created_at: z.string().datetime({ offset: true }),
  prediction_time: z.string().datetime({ offset: true }),
  question: nonEmpty,
  domain: z.literal("financial_runway"),
  query_type: z.literal("decision_under_uncertainty"),
  reference_policy: z.object({
    id: identifier,
    description: nonEmpty,
    actions: z.array(nonEmpty),
    provenance: z.array(nonEmpty)
  }),
  intervention_policies: z.array(
    z.object({
      id: identifier,
      description: nonEmpty,
      actions: z.array(nonEmpty),
      provenance: z.array(nonEmpty)
    })
  ),
  scenario_semantics: z.literal("overlapping"),
  conditioning_context: z.record(z.string(), z.string()),
  time_horizon: z.object({
    start: z.string().date(),
    end: z.string().date(),
    step: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"])
  }),
  resolution: z.object({
    primary_outcome: z.literal("cash_balance"),
    secondary_outcomes: z.array(identifier),
    resolution_date: z.string().date(),
    resolver: nonEmpty,
    missing_outcome_policy: z.literal("mark_unresolved_not_failed"),
    counterfactual_claims_resolvable: z.literal(false),
    event_definitions: z.array(
      z.object({ id: z.literal("cash_shortfall"), label: nonEmpty, expression: nonEmpty, resolution_rule: nonEmpty })
    ),
    scoring_plan: z.object({
      binary: z.literal("brier"),
      continuous: z.enum(["weighted_interval_score", "crps"]),
      scenario_distribution: z.literal("score_events_separately")
    }),
    partition_assertion: z.literal("not_applicable"),
    gap_policy: z.literal("not_applicable")
  }),
  variables: z.array(
    z.object({
      name: z.literal("cash_balance"),
      kind: z.literal("continuous"),
      unit: z.string().regex(/^[A-Z]{3}$/),
      support: nonEmpty,
      observability: z.literal("observed"),
      time_behavior: z.literal("dynamic"),
      available_at_prediction_time: z.literal(true),
      initial_value: z.number().nonnegative(),
      initial_value_time: z.string().date(),
      missingness_mechanism: z.literal("known"),
      provenance: z.array(nonEmpty).min(1)
    })
  ),
  assumptions: z.array(nonEmpty).min(1),
  evidence_ids: z.array(identifier),
  domain_parameters: z.record(z.string(), z.unknown())
});

export type OmndictionScenarioSpec = z.infer<typeof omndictionScenarioSpecSchema>;

const forecastSummarySchema = z.object({
  forecast_id: identifier,
  scenario_id: identifier,
  scenario_hash: nonEmpty,
  model_id: identifier,
  model_version: nonEmpty,
  reference_policy_id: identifier,
  intervention_policy_id: identifier.nullable().optional(),
  event_id: identifier.nullable().optional(),
  target_variable: identifier.nullable().optional(),
  prediction: z.object({
    prediction_type: z.enum(["binary", "continuous", "scenario_distribution"]),
    probability: z.number().min(0).max(1).optional(),
    quantiles: z.array(z.object({ level: z.number().min(0).max(1), value: z.number() })).optional()
  }),
  calibration_status: z.enum(["not_applicable", "insufficient_history", "uncalibrated", "calibrated"]),
  diagnostics: z.array(nonEmpty)
});

export const omndictionRunEnvelopeSchema = z.object({
  run: z.object({
    contract_version: z.literal("1.0"),
    run_id: identifier,
    scenario_id: identifier,
    policy_id: identifier,
    model_id: z.literal("financial_runway"),
    model_version: nonEmpty,
    random_seed: z.number().int(),
    sample_count: z.number().int().positive(),
    forecasts: z.array(forecastSummarySchema).min(2),
    domain_output: z.object({
      currency: z.string().regex(/^[A-Z]{3}$/),
      openingCash: z.number().nonnegative(),
      shortfallProbability: z.number().min(0).max(1),
      endingBalanceQuantiles: z.record(z.string(), z.number()),
      deterministicEndingBalance: z.number(),
      deterministicShortfall: z.boolean(),
      balancePath: z.array(z.record(z.string(), z.unknown())),
      sensitivityDrivers: z.array(z.record(z.string(), z.unknown())),
      dependenceAssumption: z.literal("independent")
    }),
    diagnostics: z.array(nonEmpty)
  }),
  ledgerEntries: z.array(identifier).min(2)
});

export type OmndictionRunEnvelope = z.infer<typeof omndictionRunEnvelopeSchema>;

export const omndictionCapabilitiesSchema = z.object({
  contractVersion: z.literal("1.0"),
  runtimeVersion: nonEmpty,
  capabilities: z.array(
    z.object({
      id: identifier,
      version: nonEmpty,
      status: z.enum(["available", "unavailable"]),
      domains: z.array(identifier),
      prediction_types: z.array(z.enum(["binary", "continuous", "scenario_distribution"])),
      reason: nonEmpty.optional()
    })
  )
});

export type OmndictionCapabilities = z.infer<typeof omndictionCapabilitiesSchema>;

export function referencePolicyId(caseId: string): string {
  return `reference:${caseId}`;
}

function addUtcMonths(value: Date, months: number): Date {
  const targetMonth = value.getUTCMonth() + months;
  const year = value.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(value.getUTCDate(), lastDay)));
}

function expectedHorizonEnd(startDate: string, step: FinancialRunwayRequest["step"], periods: number): string {
  const start = new Date(`${startDate}T00:00:00Z`);
  if (step === "daily" || step === "weekly") {
    start.setUTCDate(start.getUTCDate() + periods * (step === "daily" ? 1 : 7));
    return start.toISOString().slice(0, 10);
  }
  const months = { monthly: 1, quarterly: 3, annual: 12 }[step];
  return addUtcMonths(start, periods * months).toISOString().slice(0, 10);
}

function mapDistribution(distribution: z.infer<typeof amountDistributionSchema>): Record<string, unknown> {
  return {
    kind: distribution.kind,
    value: distribution.value,
    mean: distribution.mean,
    standard_deviation: distribution.standardDeviation,
    low: distribution.low,
    mode: distribution.mode,
    high: distribution.high,
    minimum: distribution.minimum,
    maximum: distribution.maximum,
    provenance: distribution.provenance
  };
}

export function compileFinancialRunwayScenario(
  world: PlanningWorld,
  rawInput: unknown,
  predictionTime = new Date()
): OmndictionScenarioSpec {
  const input = financialRunwayRequestSchema.parse(rawInput);
  const policyIds = new Set([referencePolicyId(world.case.id), ...world.routes.map((route) => route.id)]);
  const inputPolicyIds = new Set(Object.keys(input.policies));
  const missing = [...policyIds].filter((id) => !inputPolicyIds.has(id));
  const extra = [...inputPolicyIds].filter((id) => !policyIds.has(id));
  if (missing.length || extra.length) {
    throw new Error(`financial policy inputs must match reference and route policies; missing=${missing}, extra=${extra}`);
  }
  if (!world.case.horizon.startsAt || !world.case.horizon.endsAt) {
    throw new Error("financial runway requires explicit horizon start and end dates");
  }
  const createdAt = predictionTime.toISOString();
  const start = world.case.horizon.startsAt.slice(0, 10);
  const end = world.case.horizon.endsAt.slice(0, 10);
  const expectedEnd = expectedHorizonEnd(start, input.step, input.periodCount);
  if (expectedEnd !== end) {
    throw new Error(
      `periodCount=${input.periodCount} with step=${input.step} ends at ${expectedEnd}, but the planning horizon ends at ${end}`
    );
  }
  for (const [policyId, policy] of Object.entries(input.policies)) {
    const invalidFlow = policy.oneTimeCashFlows.find((flow) => flow.period > input.periodCount);
    if (invalidFlow) {
      throw new Error(`one-time flow ${invalidFlow.id} exceeds periodCount for policy ${policyId}`);
    }
  }
  const mapPolicy = (policy: z.infer<typeof policyRunwayParametersSchema>) => ({
    recurring_cash_flows: policy.recurringCashFlows.map((flow) => ({
      id: flow.id,
      label: flow.label,
      direction: flow.direction,
      amount_per_period: mapDistribution(flow.amountPerPeriod),
      growth_rate_per_period: flow.growthRatePerPeriod,
      starts_period: flow.startsPeriod,
      ends_period: flow.endsPeriod,
      taxable: flow.taxable
    })),
    one_time_cash_flows: policy.oneTimeCashFlows.map((flow) => ({
      id: flow.id,
      label: flow.label,
      direction: flow.direction,
      amount: mapDistribution(flow.amount),
      period: flow.period,
      taxable: flow.taxable
    })),
    tax_rate: policy.taxRate,
    dependence_assumption: policy.dependenceAssumption
  });
  const scenario = {
    contract_version: "1.0",
    scenario_id: `omnplanning:${world.case.id}:${world.planVersions.at(-1)?.id ?? "unversioned"}`,
    created_at: createdAt,
    prediction_time: createdAt,
    question: `What is the financial runway under each declared policy for: ${world.case.userGoal}`,
    domain: "financial_runway",
    query_type: "decision_under_uncertainty",
    reference_policy: {
      id: referencePolicyId(world.case.id),
      description: world.scenarioSpec.referencePolicy,
      actions: [world.scenarioSpec.referencePolicy],
      provenance: [`omnplanning-case:${world.case.id}`]
    },
    intervention_policies: world.routes.map((route) => ({
      id: route.id,
      description: route.interventionPolicy,
      actions: [route.interventionPolicy],
      provenance: [`omnplanning-route:${route.id}`]
    })),
    scenario_semantics: "overlapping",
    conditioning_context: {
      currency: input.currency,
      omnplanningCaseId: world.case.id,
      omnplanningVersionId: world.planVersions.at(-1)?.id ?? "unversioned"
    },
    time_horizon: { start, end, step: input.step },
    resolution: {
      primary_outcome: "cash_balance",
      secondary_outcomes: [],
      resolution_date: end,
      resolver: "Reconciled user-approved cash account observations linked through the evidence ledger.",
      missing_outcome_policy: "mark_unresolved_not_failed",
      counterfactual_claims_resolvable: false,
      event_definitions: [
        {
          id: "cash_shortfall",
          label: "Cash shortfall by horizon",
          expression: `minimum cash_balance <= ${input.shortfallThreshold}`,
          resolution_rule: `Resolve true when an accepted cash balance is at or below ${input.shortfallThreshold} ${input.currency} before or on ${end}.`
        }
      ],
      scoring_plan: {
        binary: "brier",
        continuous: "weighted_interval_score",
        scenario_distribution: "score_events_separately"
      },
      partition_assertion: "not_applicable",
      gap_policy: "not_applicable"
    },
    variables: [
      {
        name: "cash_balance",
        kind: "continuous",
        unit: input.currency,
        support: "real",
        observability: "observed",
        time_behavior: "dynamic",
        available_at_prediction_time: true,
        initial_value: input.openingCash,
        initial_value_time: start,
        missingness_mechanism: "known",
        provenance: ["user-confirmed financial runway input"]
      }
    ],
    assumptions: [
      ...input.assumptions,
      "Cash-flow distributions are independent in financial-runway contract v1."
    ],
    evidence_ids: world.evidence.filter((item) => item.reviewStatus !== "rejected").map((item) => item.id),
    domain_parameters: {
      currency: input.currency,
      opening_cash: input.openingCash,
      shortfall_threshold: input.shortfallThreshold,
      period_count: input.periodCount,
      policies: Object.fromEntries(Object.entries(input.policies).map(([id, policy]) => [id, mapPolicy(policy)]))
    }
  };
  return omndictionScenarioSpecSchema.parse(scenario);
}
