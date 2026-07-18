# Planning method engine

The planning method engine answers structural questions that ordinary task lists blur together: which prior states are required, how a domain method decomposes a goal, whether prerequisites are conjunctive or alternative, which tasks control a deadline, whether a partially ordered plan has a causal threat, whether time bounds are mutually consistent, and whether an explicit state transition path reaches the goal.

It is deliberately non-mutating. `methods-analyze` and `POST /api/methods/analyze` return a frozen request hash and one result per selected method. Applying those additions to a case remains a separate M8 approval workflow. No method infers facts, actions, costs, durations, dependencies, probabilities, or satisfied preconditions from prose.

## Contract and workflow

`PlanningMethodRequest` version 1.0 lists selected methods in execution order and includes the matching typed payload for each. IDs are stable restricted identifiers, collections are bounded, numeric costs and durations are nonnegative, and method-specific validators reject contradictory effects or duration ordering. Duplicate methods and missing payloads fail before any algorithm runs.

```bash
npm run cli -- methods-analyze --input examples/planning-methods.json
```

The CLI emits `{ committed: false, result }`. The local web Methods workspace provides the same contract and starts with an explicitly illustrative example. Users must confirm that every remaining illustrative value is intentionally synthetic before running it. Results show status, guarantee, semantics, explicit additions, diagnostics, and complete method output; nothing enters the case ledger.

### Deep project decomposition and route analysis

`project-analyze`, `POST /api/projects/analyze`, and the browser Route Atlas use the separate `ProjectCorpusRequest` 1.0 contract for projects that need a full hierarchical work breakdown and a cross-cutting decision tree at the same time. Summary tasks organize work. Atomic leaves must be independently completable, fit the declared hour limit, produce one deliverable, and name completion evidence. Dependencies are conjunctive; each alternative dependency group requires exactly one active member, which lets an unconditional acceptance task join mutually exclusive route branches. Decision conditions activate route-specific leaves, while access requirements and approval gates preserve who controls work outside the ordinary task owner.

The analyzer validates the hierarchy and DAG, enumerates the complete bounded Cartesian option tree, keeps infeasible routes with exact reasons, computes active work and the critical path, applies hard cost/time/risk caps, calculates scenario utility from explicitly weighted decision quantities, and selects by max expected utility, maximin, or minimax regret. It refuses silent truncation when `maxRouteCombinations` is too small. Runtime is `O(R × (T + D + S))` after validation for `R` complete routes, `T` tasks/dependencies, `D` selected decisions, and `S` scenarios, so exact enumeration is intentionally bounded.

The result is non-mutating and deterministic for a frozen request. Costs, task hours, scenario weights, utility, risk, evidence strength, reversibility, and regret are declared decision-model quantities; none is an inferred fact or outcome probability. The packaged 20-project fixture proves breadth and refusal behavior, but it is a benchmark rather than an automatically researched or approved real-world plan.

## Algorithms and guarantees

**Backward goal regression.** Actions declare preconditions, add effects, delete effects, and deterministic cost. Search starts from required goal facts and regresses through actions that establish a required fact without deleting another unresolved requirement. A* uses the maximum minimum-achiever cost among unsatisfied facts, an admissible lower bound, so a completed unbounded-budget result has minimum declared action cost. Beam mode keeps only the declared number of best frontier states and is labeled a bounded approximation. Unknown achievers, cycles through fact sets, and state budgets produce explicit infeasible or budget-exhausted results. Runtime is exponential in the worst case and bounded by `maxExpandedStates`; retained frontier memory is bounded by the reachable fact sets or beam width.

**Hierarchical task-network decomposition.** Tasks are primitive or compound. Primitive tasks reference explicit actions; compound tasks use declared methods with preconditions and ordered subtasks. The engine selects the first applicable method by ascending priority and stable ID, expands recursively, and applies primitive effects in order. “Exact” means exact execution of that deterministic selection rule, not globally optimal choice among HTN alternatives. Missing method/action/task references, recursive decomposition, unsupported primitive preconditions, and expansion budgets fail explicitly. Runtime is linear in the selected expansion unless recursive branching is introduced later.

**AND/OR prerequisite graph.** Leaf nodes declare availability and cost. An AND node is feasible only when every child is feasible and sums their costs. An OR node chooses its lowest-cost feasible child with stable ID tie-breaking. Acyclic results are exact for the declared graph; unavailable leaves, unknown children, and cycles report infeasibility. Memoization makes runtime `O(nodes + edges)` after validation.

**PERT and critical path.** Each task declares optimistic, most-likely, and pessimistic duration with `o ≤ m ≤ p`. Expected duration is `(o + 4m + p) / 6`; variance is `((p − o) / 6)²`. A forward/backward CPM pass returns earliest/latest start and finish, slack, controlling predecessor path, and expected project duration. Those schedule quantities are exact functions of the declared PERT expectations. When a target deadline is present, the engine also reports a normal approximation using variance along one deterministic controlling path; this probability is explicitly uncalibrated and assumes independent task durations. Parallel critical paths and correlated durations require Omndiction schedule simulation rather than this approximation. Runtime is `O(tasks + dependencies)` after topological sorting.

**Partial-order plan-space checks.** Steps declare preconditions and add/delete effects; orderings and causal links are explicit. Transitive closure detects ordering cycles. Every non-initial precondition must have a producer that adds it and is ordered before its consumer. Any other step that deletes a linked condition and is not ordered before the producer or after the consumer is an unresolved threat. Results are exact symbolic diagnostics for the declared steps. Runtime is `O(steps³ + links × steps)` in the current clear implementation.

**Simple temporal network.** Each constraint bounds `toEvent − fromEvent` between a minimum and maximum lag. The engine converts bounds to difference constraints and performs all-pairs closure. A negative diagonal proves inconsistency; otherwise each event gets its tightest derivable earliest/latest window relative to the anchor, with null for an unbounded side. Results are exact over real-valued time points and run in `O(events³)` time and `O(events²)` memory.

**Finite-state reachability.** States and directed transitions are finite and explicit; each transition has deterministic nonnegative cost. Stable uniform-cost search returns the minimum-cost path to any goal state. Exhausted frontiers prove non-reachability inside the declared graph; search budgets return `budget_exhausted` rather than a false infeasibility claim. Runtime is `O((states + transitions) log states)` within the declared expansion bound.

## Composition and semantic boundaries

Methods compose as a pipeline, not an ensemble. Goal regression can propose required actions; HTN can expand a domain method; AND/OR analysis can choose feasible prerequisite branches; partial-order checks can expose threats; temporal propagation can tighten windows; critical-path analysis can identify schedule control; resource scheduling can then test calendars and capacity; decision analysis can compare surviving routes. The result’s `composition` field records what each selected method added and its guarantee.

Existing `solveExecutionPlan` remains the hard-resource scheduling baseline. It validates routes, dependencies, durations, earliest/deadline periods, multi-period resource requirements, and per-period capacity calendars in forward or backward direction. It is kept separate because a method contract without a live route and resource world cannot honestly validate case-specific resource ownership.

Costs are user-defined planning costs, durations use the declared unit, slack is a schedule difference, and reachability is a Boolean/path property. The only probability-like M8 output is the separately labeled PERT normal deadline approximation. Outcome probabilities, reference-class forecasts, stochastic schedules, causal effects, utilities, regret, and resource allocations retain their own Omndiction or decision contracts.

## Current limits

The engine does not infer an ontology from natural language, solve continuous nonlinear planning, backtrack across HTN methods after a chosen method fails, resolve partial-order threats automatically, model conditional effects, handle concurrent action interference beyond causal-link deletion, combine calendar resources inside the STN, or persist additions into an approved route graph. Those are visible M8 follow-ons. An advanced method will ship only with a typed applicability gate, a transparent baseline, analytic/adversarial fixtures, a human review path, and a reason it improves or complements the simpler method.
