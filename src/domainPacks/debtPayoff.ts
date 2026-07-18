import { z } from "zod";
import { hashJson } from "../domain/validation.js";

const nonEmpty = z.string().trim().min(1);
const money = z.number().finite().nonnegative();

/** One debt balance and the contractual inputs needed for a payoff projection. */
export const debtAccountSchema = z.object({
  id: nonEmpty.regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/),
  name: nonEmpty,
  balance: money.positive(),
  annualPercentageRate: z.number().finite().min(0).max(100),
  minimumPayment: money,
  status: z.enum(["current", "past_due", "collections", "legal_action"]).default("current"),
  rateType: z.enum(["fixed", "variable", "unknown"]).default("unknown"),
  provenance: z.array(nonEmpty).min(1)
});

/** Complete user-confirmed inputs for the deterministic debt-payoff pack. */
export const debtPayoffInputSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, "startMonth must use YYYY-MM"),
  currency: z.string().regex(/^[A-Z]{3}$/).default("USD"),
  accounts: z.array(debtAccountSchema).min(1).max(100),
  monthlyDebtBudget: money.positive(),
  currentEmergencyBuffer: money,
  targetEmergencyBuffer: money,
  monthlyBufferContribution: money.default(0),
  horizonMonths: z.number().int().min(1).max(600).default(360),
  incomeStability: z.enum(["stable", "variable", "interrupted", "unknown"]),
  assumptions: z.array(nonEmpty).min(1)
}).superRefine((value, context) => {
  const ids = value.accounts.map((account) => account.id);
  if (ids.length !== new Set(ids).size) {
    context.addIssue({ code: "custom", path: ["accounts"], message: "debt account ids must be unique" });
  }
  if (value.targetEmergencyBuffer < value.currentEmergencyBuffer) {
    context.addIssue({
      code: "custom",
      path: ["targetEmergencyBuffer"],
      message: "targetEmergencyBuffer must be at least currentEmergencyBuffer"
    });
  }
});

export type DebtAccount = z.infer<typeof debtAccountSchema>;
export type DebtPayoffInput = z.infer<typeof debtPayoffInputSchema>;
export type DebtStrategy = "avalanche" | "snowball" | "buffer_then_avalanche";

export type DebtPayoffMonth = {
  month: number;
  monthLabel: string;
  debtBudget: number;
  bufferContribution: number;
  interestCharged: number;
  payments: Record<string, number>;
  endingBalances: Record<string, number>;
  cumulativeBuffer: number;
};

export type DebtPayoffProjection = {
  strategy: DebtStrategy;
  feasible: boolean;
  status: "paid_off" | "horizon_exhausted" | "minimums_exceed_budget" | "negative_amortization";
  payoffMonths?: number;
  payoffDate?: string;
  requiredMonthlyBudgetForHorizon?: number;
  totalInterest: number;
  totalPaid: number;
  peakBalance: number;
  minimumPaymentTotal: number;
  bufferTargetMonth?: number;
  accountPayoffMonths: Record<string, number>;
  schedule: DebtPayoffMonth[];
  diagnostics: string[];
};

export type DebtPayoffAction = {
  id: string;
  phase: "stabilize" | "verify" | "execute" | "review" | "finish";
  label: string;
  rationale: string;
  dependencies: string[];
  evidenceRequired: string[];
  escalation?: string;
};

export type DebtPayoffPlan = {
  contractVersion: "1.0";
  inputHash: string;
  semantics: "deterministic contractual-cashflow projection; no probability or personalized financial-advice claim";
  currency: string;
  projections: DebtPayoffProjection[];
  comparison: {
    costMinimizingStrategy?: DebtStrategy;
    fastestStrategy?: DebtStrategy;
    recommendationScope: string;
    interestDifference: number;
    payoffMonthDifference: number;
  };
  actions: DebtPayoffAction[];
  evidenceChecklist: string[];
  tripwires: string[];
  professionalReviewGates: string[];
  assumptions: string[];
  diagnostics: string[];
};

type AccountState = DebtAccount & { balanceCents: number; minimumCents: number };

function cents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

function dollars(value: number): number {
  return Math.round(value) / 100;
}

function addMonths(startMonth: string, offset: number): string {
  const [year, month] = startMonth.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function orderedTargets(accounts: AccountState[], strategy: DebtStrategy): AccountState[] {
  const active = accounts.filter((account) => account.balanceCents > 0);
  if (strategy === "snowball") {
    return [...active].sort((left, right) =>
      left.balanceCents - right.balanceCents
      || right.annualPercentageRate - left.annualPercentageRate
      || left.id.localeCompare(right.id)
    );
  }
  return [...active].sort((left, right) =>
    right.annualPercentageRate - left.annualPercentageRate
    || left.balanceCents - right.balanceCents
    || left.id.localeCompare(right.id)
  );
}

function projection(input: DebtPayoffInput, strategy: DebtStrategy): DebtPayoffProjection {
  const accounts: AccountState[] = input.accounts.map((account) => ({
    ...account,
    balanceCents: cents(account.balance),
    minimumCents: cents(account.minimumPayment)
  }));
  const initialBalance = accounts.reduce((sum, account) => sum + account.balanceCents, 0);
  const monthlyBudget = cents(input.monthlyDebtBudget);
  const bufferTarget = cents(input.targetEmergencyBuffer);
  let buffer = cents(input.currentEmergencyBuffer);
  const requestedBufferContribution = cents(input.monthlyBufferContribution);
  const schedule: DebtPayoffMonth[] = [];
  const accountPayoffMonths: Record<string, number> = {};
  const diagnostics: string[] = [];
  let totalInterest = 0;
  let totalPaid = 0;
  let peakBalance = initialBalance;
  let bufferTargetMonth: number | undefined = buffer >= bufferTarget ? 0 : undefined;

  for (let month = 1; month <= input.horizonMonths; month += 1) {
    if (accounts.every((account) => account.balanceCents === 0)) break;
    let interestThisMonth = 0;
    for (const account of accounts) {
      if (account.balanceCents === 0) continue;
      const interest = Math.round(account.balanceCents * account.annualPercentageRate / 1200);
      account.balanceCents += interest;
      interestThisMonth += interest;
    }
    totalInterest += interestThisMonth;
    peakBalance = Math.max(peakBalance, accounts.reduce((sum, account) => sum + account.balanceCents, 0));

    const requiredMinimum = accounts.reduce(
      (sum, account) => sum + Math.min(account.minimumCents, account.balanceCents),
      0
    );
    let bufferContribution = 0;
    if (strategy === "buffer_then_avalanche" && buffer < bufferTarget) {
      bufferContribution = Math.min(
        requestedBufferContribution,
        bufferTarget - buffer,
        Math.max(0, monthlyBudget - requiredMinimum)
      );
    }
    const debtBudget = monthlyBudget - bufferContribution;
    if (requiredMinimum > debtBudget) {
      diagnostics.push(
        `Required minimum payments ${dollars(requiredMinimum)} exceed the available debt budget ${dollars(debtBudget)} in month ${month}.`
      );
      return {
        strategy,
        feasible: false,
        status: "minimums_exceed_budget",
        totalInterest: dollars(totalInterest),
        totalPaid: dollars(totalPaid),
        peakBalance: dollars(peakBalance),
        minimumPaymentTotal: dollars(requiredMinimum),
        ...(bufferTargetMonth !== undefined ? { bufferTargetMonth } : {}),
        accountPayoffMonths,
        schedule,
        diagnostics
      };
    }

    const payments: Record<string, number> = Object.fromEntries(accounts.map((account) => [account.id, 0]));
    let remaining = debtBudget;
    for (const account of accounts) {
      const payment = Math.min(account.minimumCents, account.balanceCents);
      account.balanceCents -= payment;
      payments[account.id] += payment;
      remaining -= payment;
    }
    for (const account of orderedTargets(accounts, strategy)) {
      if (remaining <= 0) break;
      const payment = Math.min(account.balanceCents, remaining);
      account.balanceCents -= payment;
      payments[account.id] += payment;
      remaining -= payment;
    }

    const paid = Object.values(payments).reduce((sum, value) => sum + value, 0);
    totalPaid += paid;
    buffer += bufferContribution;
    if (bufferTargetMonth === undefined && buffer >= bufferTarget) bufferTargetMonth = month;
    for (const account of accounts) {
      if (account.balanceCents === 0 && accountPayoffMonths[account.id] === undefined) {
        accountPayoffMonths[account.id] = month;
      }
    }
    schedule.push({
      month,
      monthLabel: addMonths(input.startMonth, month - 1),
      debtBudget: dollars(debtBudget),
      bufferContribution: dollars(bufferContribution),
      interestCharged: dollars(interestThisMonth),
      payments: Object.fromEntries(Object.entries(payments).map(([id, value]) => [id, dollars(value)])),
      endingBalances: Object.fromEntries(accounts.map((account) => [account.id, dollars(account.balanceCents)])),
      cumulativeBuffer: dollars(buffer)
    });

    const endingBalance = accounts.reduce((sum, account) => sum + account.balanceCents, 0);
    const principalReduction = initialBalance + totalInterest - totalPaid;
    if (month >= 12 && endingBalance > 0 && principalReduction >= initialBalance) {
      diagnostics.push("The declared payment budget did not reduce principal during the first twelve months.");
      return {
        strategy,
        feasible: false,
        status: "negative_amortization",
        totalInterest: dollars(totalInterest),
        totalPaid: dollars(totalPaid),
        peakBalance: dollars(peakBalance),
        minimumPaymentTotal: dollars(requiredMinimum),
        ...(bufferTargetMonth !== undefined ? { bufferTargetMonth } : {}),
        accountPayoffMonths,
        schedule,
        diagnostics
      };
    }
  }

  const paidOff = accounts.every((account) => account.balanceCents === 0);
  const payoffMonths = paidOff ? schedule.length : undefined;
  if (!paidOff) diagnostics.push(`Debt remains after the declared ${input.horizonMonths}-month projection horizon.`);
  return {
    strategy,
    feasible: paidOff,
    status: paidOff ? "paid_off" : "horizon_exhausted",
    ...(payoffMonths !== undefined ? { payoffMonths, payoffDate: addMonths(input.startMonth, payoffMonths - 1) } : {}),
    totalInterest: dollars(totalInterest),
    totalPaid: dollars(totalPaid),
    peakBalance: dollars(peakBalance),
    minimumPaymentTotal: dollars(cents(input.accounts.reduce((sum, account) => sum + account.minimumPayment, 0))),
    ...(bufferTargetMonth !== undefined ? { bufferTargetMonth } : {}),
    accountPayoffMonths,
    schedule,
    diagnostics
  };
}

function requiredBudgetForHorizon(input: DebtPayoffInput, strategy: DebtStrategy): number | undefined {
  const totalBalance = input.accounts.reduce((sum, account) => sum + account.balance, 0);
  let lowCents = 1;
  let highCents = Math.max(cents(input.monthlyDebtBudget), cents(totalBalance / input.horizonMonths));
  const succeeds = (budgetCents: number) => projection(
    { ...input, monthlyDebtBudget: dollars(budgetCents) },
    strategy
  ).status === "paid_off";
  while (!succeeds(highCents) && highCents < 100_000_000_000) highCents *= 2;
  if (!succeeds(highCents)) return undefined;
  while (lowCents < highCents) {
    const midpoint = Math.floor((lowCents + highCents) / 2);
    if (succeeds(midpoint)) highCents = midpoint;
    else lowCents = midpoint + 1;
  }
  return dollars(lowCents);
}

function actionPlan(input: DebtPayoffInput, projections: DebtPayoffProjection[]): DebtPayoffAction[] {
  const accountNames = input.accounts.map((account) => account.name).join(", ");
  const hasEscalation = input.accounts.some((account) => account.status !== "current");
  return [
    {
      id: "debt.verify",
      phase: "verify",
      label: "Reconcile every balance, APR, minimum, due date, and account status",
      rationale: `The projection is only as current as the contractual records for ${accountNames}.`,
      dependencies: [],
      evidenceRequired: ["latest creditor statements", "payment due dates", "rate-change notices", "account status records"]
    },
    {
      id: "debt.stabilize",
      phase: "stabilize",
      label: "Protect housing, utilities, food, transport, insurance, and required minimum payments",
      rationale: "A debt tactic is infeasible if it consumes money needed for safety-critical obligations or misses required minimums.",
      dependencies: ["debt.verify"],
      evidenceRequired: ["confirmed monthly essential-obligation total", "confirmed monthly debt budget"],
      ...(hasEscalation
        ? { escalation: "Before discretionary extra payments, get jurisdiction-appropriate advice for past-due, collection, or legal-action accounts." }
        : {})
    },
    {
      id: "debt.buffer",
      phase: "stabilize",
      label: "Fund the confirmed emergency-buffer gap without dropping below required minimums",
      rationale: `The declared gap is ${input.currency} ${(input.targetEmergencyBuffer - input.currentEmergencyBuffer).toFixed(2)}; the buffer route caps contributions when minimums would otherwise be missed.`,
      dependencies: ["debt.stabilize"],
      evidenceRequired: ["separate liquid-buffer balance", "monthly transfer record"]
    },
    {
      id: "debt.execute",
      phase: "execute",
      label: "Approve one payment order and automate only the confirmed minimums",
      rationale: `The comparison exposes payoff time and interest for ${projections.map((item) => item.strategy).join(", ")}; cost minimization is only one preference.`,
      dependencies: ["debt.stabilize"],
      evidenceRequired: ["approved strategy", "autopay confirmations", "first extra-payment receipt"]
    },
    {
      id: "debt.review_options",
      phase: "execute",
      label: "Request written hardship, rate-reduction, fee-waiver, or refinance terms where applicable",
      rationale: "A lower contractual cost can dominate payment-order optimization, but fees, term extension, collateral, taxes, and eligibility must be compared explicitly.",
      dependencies: ["debt.verify"],
      evidenceRequired: ["written offer terms", "fees", "new APR", "new term", "total repayment", "collateral or tax consequences"],
      escalation: "Use a qualified nonprofit counselor, attorney, tax professional, or regulated adviser when account status or proposed terms require it."
    },
    {
      id: "debt.monthly_review",
      phase: "review",
      label: "Reconcile statements monthly and re-run the projection after any material change",
      rationale: "Variable rates, income interruption, new fees, missed payments, and changed essentials invalidate a frozen cash-flow projection.",
      dependencies: ["debt.execute"],
      evidenceRequired: ["monthly statements", "payment receipts", "buffer balance", "updated essential-obligation total"]
    },
    {
      id: "debt.rollover",
      phase: "finish",
      label: "After each payoff, roll the released payment to the next approved target",
      rationale: "Keeping the total debt budget constant is the mechanism that produces the projected payoff dates.",
      dependencies: ["debt.monthly_review"],
      evidenceRequired: ["zero-balance statement", "updated scheduled extra payment"]
    },
    {
      id: "debt.closeout",
      phase: "finish",
      label: "Verify zero balances, stop obsolete autopays, and preserve payoff records",
      rationale: "A simulated zero is not resolution; creditor records and reconciled accounts are the evidence of completion.",
      dependencies: ["debt.rollover"],
      evidenceRequired: ["zero-balance statements", "final bank reconciliation", "closed-autopay confirmations"]
    }
  ];
}

/** Build three deterministic payoff projections and the evidence-gated operating plan around them. */
export function planDebtPayoff(value: unknown): DebtPayoffPlan {
  const input = debtPayoffInputSchema.parse(value);
  const strategies: DebtStrategy[] = ["avalanche", "snowball"];
  if (input.targetEmergencyBuffer > input.currentEmergencyBuffer && input.monthlyBufferContribution > 0) {
    strategies.push("buffer_then_avalanche");
  }
  const projections = strategies.map((strategy) => ({
    ...projection(input, strategy),
    requiredMonthlyBudgetForHorizon: requiredBudgetForHorizon(input, strategy)
  }));
  const feasible = projections.filter((item) => item.feasible && item.payoffMonths !== undefined);
  const byInterest = [...feasible].sort((left, right) =>
    left.totalInterest - right.totalInterest
    || (left.payoffMonths ?? Number.POSITIVE_INFINITY) - (right.payoffMonths ?? Number.POSITIVE_INFINITY)
    || left.strategy.localeCompare(right.strategy)
  );
  const byTime = [...feasible].sort((left, right) =>
    (left.payoffMonths ?? Number.POSITIVE_INFINITY) - (right.payoffMonths ?? Number.POSITIVE_INFINITY)
    || left.totalInterest - right.totalInterest
    || left.strategy.localeCompare(right.strategy)
  );
  const collectionAccounts = input.accounts.filter((account) => account.status !== "current");
  const variableAccounts = input.accounts.filter((account) => account.rateType !== "fixed");
  const diagnostics = [
    "Interest is accrued monthly at APR/12, rounded to cents; fees, taxes, grace periods, daily compounding, and changing minimums are not inferred.",
    "Payment-order comparisons are deterministic assumption scenarios, not forecasts of income, behavior, creditor action, or future rates.",
    ...(variableAccounts.length
      ? [`Re-run when rates change or become known for: ${variableAccounts.map((account) => account.name).join(", ")}.`]
      : []),
    ...(input.incomeStability !== "stable"
      ? ["Income is not declared stable; preserve a feasible buffer and stress-test the monthly budget before approval."]
      : [])
  ];
  return {
    contractVersion: "1.0",
    inputHash: hashJson(input),
    semantics: "deterministic contractual-cashflow projection; no probability or personalized financial-advice claim",
    currency: input.currency,
    projections,
    comparison: {
      ...(byInterest[0] ? { costMinimizingStrategy: byInterest[0].strategy } : {}),
      ...(byTime[0] ? { fastestStrategy: byTime[0].strategy } : {}),
      recommendationScope: "Mathematical comparison under the declared balances, APRs, minimums, budget, buffer rule, and monthly-interest approximation; user values and professional review still govern approval.",
      interestDifference: byInterest.length > 1 ? dollars(cents(byInterest.at(-1)!.totalInterest - byInterest[0].totalInterest)) : 0,
      payoffMonthDifference: byTime.length > 1 ? (byTime.at(-1)!.payoffMonths! - byTime[0].payoffMonths!) : 0
    },
    actions: actionPlan(input, projections),
    evidenceChecklist: [
      "latest statement for every open debt",
      "APR and whether each rate is fixed, variable, promotional, or unknown",
      "minimum payment and due date for every account",
      "past-due, collections, lawsuit, garnishment, lien, tax, or secured-debt status",
      "monthly essential obligations and genuinely available debt budget",
      "current and target liquid emergency buffer",
      "written terms for any consolidation, refinance, settlement, or hardship option"
    ],
    tripwires: [
      "A required minimum payment would be missed.",
      "Income or the available debt budget falls materially below the declared input.",
      "An APR, fee, minimum payment, or promotional period changes.",
      "A debt becomes past due, enters collections, or receives legal process.",
      "Essential obligations or the protected emergency buffer would be consumed.",
      "New borrowing is needed to sustain the payment plan."
    ],
    professionalReviewGates: [
      ...(collectionAccounts.length
        ? [`Get jurisdiction-appropriate review before acting on ${collectionAccounts.map((account) => account.name).join(", ")} because status is not current.`]
        : []),
      "Review insolvency, settlement, tax, secured-debt, lawsuit, garnishment, or bankruptcy implications with a qualified professional before choosing an irreversible action.",
      "Compare consolidation or refinance offers using written total-cost and term disclosures, not the advertised payment alone."
    ],
    assumptions: input.assumptions,
    diagnostics
  };
}
