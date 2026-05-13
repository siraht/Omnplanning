# Omnplanning v2 Architecture Notes

## Prototype Mining Summary

The current prototype at `/home/travis/Projects/Omnplanning` contains strong primitives worth preserving:

- Backwards phases and dependency-aware task plans.
- Route scenarios, route matrix, route frontier, route portfolio, route switch triggers, and commitment ladder.
- ScenarioSpec, outcome forecast, schedule forecast, calibration, resolution checklist, evidence gaps, learning agenda, stop-loss, decision gate, dashboard exports, and flat task CSV.
- CLI/API ergonomics around saved JSON plans and Markdown reports.

The v2 architecture treats those modules as reference behavior, not as direct source. The main inherited risk is overloaded numeric semantics: fields such as `probability`, `confidence`, `score`, `expectedUtility`, and `allocation` appear close together and can be read as comparable when they are not.

## PlanResult To PlanningWorld Mapping

| Prototype concept | v2 object | Migration rule |
| --- | --- | --- |
| `PlanRequest.goal` | `PlanningCase.userGoal`, `OutcomeContract.targetOutcome` | Preserve text; mark unresolved success criteria as unknown. |
| `PlanRequest.horizon` | `PlanningCase.horizon`, `ProbabilityAssessment.horizon` | Copy as a horizon label until concrete dates are elicited. |
| `Phase` | `PlanGraph` operational `milestone` nodes | Keep exit criteria as graph payload/provenance. |
| `Task` | `PlanGraph` operational `task` nodes | Dependencies become `requires` or `sequence` edges. |
| `RouteScenario.probability` | `RouteScenario.outcomeProbabilityAssessment.numericProbability` only when semantics are confirmed | Never migrate a generic probability without event definition, horizon, policy context, model class, assumptions, evidence basis, calibration status, and route-outcome semantics. |
| `RouteScenario.confidenceInterval` | `ProbabilityAssessment.credalRange` only when it is a probability interval | Otherwise attach as diagnostic uncertainty, not probability. |
| Route portfolio allocation | `RouteScenario.portfolioAllocationWeights` | Store as resource shares, never as probabilities. |
| Route decision ranking | `DecisionRecord` and route utility terms | Scores are decision-analysis outputs, not posterior probabilities. |
| `EvidenceObservation` | `EvidenceRecord` | Strength/direction remain descriptive metadata unless an explicit update rule converts them. |
| Calibration/resolution ledger | `EvidenceRecord`, `ComputationRun`, `PlanVersion` | Preserve as append-only records with schema version and provenance. |
| Stop-loss/tripwire outputs | `MonitoringContract` | Convert to tripwires, stop-losses, and reinterview triggers. |
| Dashboard/export reports | Dossier/dashboard projections | Read from the same `PlanningWorld`; report generation never mutates state. |

## Probability Semantics Fix

V2 separates:

- Route outcome probabilities: conditional on a route policy/intervention and model assumptions.
- Route-choice weights: a declared mutually exclusive choice-set posture, normalized only inside that choice set.
- Portfolio allocation weights: resource-budget shares, constrained per resource budget.
- Scenario event probabilities: partition members only when the scenario set is mutually exclusive and collectively exhaustive; otherwise marginal or qualitative.

Any prototype field named only `probability`, `score`, or `confidence` must be assigned one of those semantics or migrated as an unquantified diagnostic.

## Omndiction Alignment

`/home/travis/Projects/Omndiction/pro55synthesis_v4.md` frames ScenarioOS as a probabilistic causal scenario engine. Omnplanning v2 adopts the compatible parts:

- formal events and resolution rules,
- policy-conditioned probabilities,
- explicit causal identifiability gates,
- evidence/update ledgers,
- calibration scope,
- decision rules and utility contracts.

The Phase 0 implementation is spec-informed only. It does not require Omndiction at runtime.
