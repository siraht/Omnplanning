import { describe, expect, it } from "vitest";
import { planDebtPayoff } from "../src/domainPacks/debtPayoff.js";

function input() {
  return {
    startMonth: "2026-08",
    currency: "USD",
    accounts: [
      {
        id: "card-high",
        name: "High-rate card",
        balance: 4000,
        annualPercentageRate: 24,
        minimumPayment: 100,
        status: "current",
        rateType: "fixed",
        provenance: ["July statement"]
      },
      {
        id: "loan-low",
        name: "Lower-rate loan",
        balance: 2000,
        annualPercentageRate: 6,
        minimumPayment: 75,
        status: "current",
        rateType: "fixed",
        provenance: ["July statement"]
      }
    ],
    monthlyDebtBudget: 500,
    currentEmergencyBuffer: 500,
    targetEmergencyBuffer: 1500,
    monthlyBufferContribution: 100,
    horizonMonths: 120,
    incomeStability: "stable",
    assumptions: ["No new charges or fees."]
  };
}

describe("debt payoff domain pack", () => {
  it("matches a zero-interest single-account analytic payoff", () => {
    const value = input();
    value.accounts = [{
      id: "zero",
      name: "Zero-rate balance",
      balance: 1200,
      annualPercentageRate: 0,
      minimumPayment: 100,
      status: "current",
      rateType: "fixed",
      provenance: ["statement"]
    }];
    value.monthlyDebtBudget = 100;
    value.currentEmergencyBuffer = 1000;
    value.targetEmergencyBuffer = 1000;
    value.monthlyBufferContribution = 0;
    const result = planDebtPayoff(value);

    expect(result.projections).toHaveLength(2);
    expect(result.projections[0]).toMatchObject({ status: "paid_off", payoffMonths: 12, totalInterest: 0, totalPaid: 1200 });
  });

  it("shows the cost difference without turning it into a universal recommendation", () => {
    const result = planDebtPayoff(input());
    const avalanche = result.projections.find((item) => item.strategy === "avalanche")!;
    const snowball = result.projections.find((item) => item.strategy === "snowball")!;

    expect(avalanche.totalInterest).toBeLessThan(snowball.totalInterest);
    expect(result.comparison.costMinimizingStrategy).toBe("avalanche");
    expect(result.comparison.recommendationScope).toContain("user values");
    expect(result.semantics).toContain("no probability");
    expect(result.actions.map((item) => item.id)).toEqual(expect.arrayContaining(["debt.verify", "debt.execute", "debt.closeout"]));
  });

  it("preserves minimum payments while building the declared buffer", () => {
    const result = planDebtPayoff(input());
    const buffered = result.projections.find((item) => item.strategy === "buffer_then_avalanche")!;

    expect(buffered.schedule[0].bufferContribution).toBe(100);
    expect(Object.values(buffered.schedule[0].payments).reduce((sum, value) => sum + value, 0)).toBe(400);
    expect(buffered.bufferTargetMonth).toBe(10);
    expect(buffered.status).toBe("paid_off");
  });

  it("fails visibly when the declared budget cannot cover minimums", () => {
    const value = input();
    value.monthlyDebtBudget = 150;
    const result = planDebtPayoff(value);

    expect(result.projections.every((item) => !item.feasible)).toBe(true);
    expect(result.projections[0].status).toBe("minimums_exceed_budget");
    expect(result.projections[0].requiredMonthlyBudgetForHorizon).toBeGreaterThan(150);
    expect(result.comparison.costMinimizingStrategy).toBeUndefined();
  });

  it("calculates the budget needed to satisfy a shorter payoff horizon", () => {
    const value = input();
    value.horizonMonths = 12;
    const result = planDebtPayoff(value);
    const avalanche = result.projections.find((item) => item.strategy === "avalanche")!;

    expect(avalanche.status).toBe("horizon_exhausted");
    expect(avalanche.requiredMonthlyBudgetForHorizon).toBeGreaterThan(value.monthlyDebtBudget);
    const rerun = planDebtPayoff({ ...value, monthlyDebtBudget: avalanche.requiredMonthlyBudgetForHorizon! });
    expect(rerun.projections.find((item) => item.strategy === "avalanche")?.payoffMonths).toBeLessThanOrEqual(12);
  });

  it("adds a professional review gate for delinquent or legal-status accounts", () => {
    const value = input();
    value.accounts[0].status = "collections";
    const result = planDebtPayoff(value);

    expect(result.professionalReviewGates.join(" ")).toContain("High-rate card");
    expect(result.actions.find((item) => item.id === "debt.stabilize")?.escalation).toContain("jurisdiction");
  });
});
