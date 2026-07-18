# Debt payoff domain pack

The `debt-payoff` pack is a deterministic contractual-cashflow planner. It answers: under the balances, APRs, fixed minimums, monthly debt budget, and emergency-buffer rule declared now, what payment sequence results from each supported strategy, when does each account reach zero, how much modeled interest accrues, and what monthly budget would be required to meet the chosen horizon?

It does not forecast income, adherence, future rates, creditor action, credit scores, tax consequences, legal outcomes, or the probability of becoming debt free. It does not recommend settlement, bankruptcy, refinancing, consolidation, or missed payments. Those paths can change the contractual problem enough to dominate payment ordering, so the plan asks for written terms and creates qualified-review gates instead of guessing.

## Inputs and semantics

Every account requires a stable identifier, label, positive balance, APR from 0% through 100%, nonnegative minimum payment, current/past-due/collections/legal-action status, fixed/variable/unknown rate type, and provenance. The plan also requires a `YYYY-MM` start month, ISO currency, positive monthly debt budget, current and target liquid buffers, optional monthly buffer contribution, 1–600 month horizon, income-stability label, and explicit assumptions.

The monthly debt budget means money available after essential obligations. The model refuses a route when required minimums exceed that budget. A buffer-first route contributes only the requested amount, remaining buffer gap, and cash left after required minimums; it never sacrifices a declared minimum to reach the buffer target.

## Algorithm

All money is converted to integer cents. At each month the model:

1. accrues `round(balance × APR / 1200)` cents of interest;
2. reserves the smaller of each fixed minimum and its current balance;
3. applies an allowed buffer contribution for the buffer-first route;
4. pays every reserved minimum;
5. sends remaining debt budget to the highest-APR balance for avalanche, or the smallest balance for snowball, with stable tie-breaking;
6. rolls unused target payment through additional balances and records zero-balance months.

The complexity of one projection is `O(H × A log A)` time and `O(H × A)` output space for `H` months and `A` accounts. The contract caps both at 600 months and 100 accounts. The required-budget calculation uses a cent-precision monotone binary search around the same projection. Runs are deterministic; there is no random seed.

Monthly APR/12 and fixed minimums are deliberate approximations. Daily compounding, statement cycles, promotional expirations, fees, taxes, changing minimums, new transactions, and creditor-specific allocation rules are not inferred. The result lists this limitation and marks variable or unknown rates as re-run triggers.

## Strategy comparison

`costMinimizingStrategy` is the lowest modeled interest among routes that fully pay off within the horizon, with payoff time and stable strategy id as tie-breakers. `fastestStrategy` minimizes modeled payoff months. These labels are narrow mathematical comparisons, not a total recommendation: liquidity needs, behavior, legal priority, taxes, secured collateral, employer or benefit rules, and user preferences can reverse the practical choice.

When the declared budget misses the horizon, `requiredMonthlyBudgetForHorizon` reports the cent-precision budget that makes the same frozen strategy finish within it. This is a feasibility requirement under the assumptions, not evidence that the user can safely produce that cash.

## Failure and escalation

The contract rejects duplicate account ids, invalid dates/currencies, non-finite or negative money, invalid APRs, empty provenance or assumptions, an empty account set, an inverted buffer target, and budgets or horizons outside the declared bounds. A projection reports `minimums_exceed_budget`, `negative_amortization`, or `horizon_exhausted` rather than presenting a false payoff date.

Any past-due, collections, or legal-action account adds a named professional-review gate. The operating plan also gates insolvency, settlement, tax, secured-debt, lawsuit, garnishment, bankruptcy, consolidation, and refinance decisions behind qualified review and written total-cost terms.

## Interfaces

Use the bundled synthetic example from a source or installed package:

```bash
omnplan-v2 debt-plan --input examples/debt-payoff.json
omnplan-v2 debt-plan --input examples/debt-payoff.json --include-schedule
```

The local web workspace exposes the same contract in a keyboard-labeled form and renders route summaries, the evidence-gated action sequence, tripwires, review gates, and a portable JSON result. Both CLI and web are preview-only in this slice; approving the projection into the case ledger remains an explicit open milestone rather than a hidden mutation.
