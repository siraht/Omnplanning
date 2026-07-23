# Omnplanning CLI contract

`omnplan-v2` is a local-first planning interface for humans, shell scripts, and tool-using agents. Discovery, reads, previews, diagnostics, and typed computation are explicit commands; no read or preview command commits a plan change.

## Discover before acting

```bash
omnplan-v2 capabilities
omnplan-v2 robot-docs
omnplan-v2 schema
omnplan-v2 schema planning-methods
omnplan-v2 completion bash
```

`capabilities` is the authoritative machine-readable inventory. It describes mutation behavior, output forms, exit codes, local storage, environment variables, and safety boundaries. `schema` is generated from the same Zod validators used at runtime, so an agent can validate input without copying a drifting hand-written contract. `robot-docs` is intentionally Markdown, and `completion` intentionally emits shell source; all other discovery commands emit JSON.

## Inspect and triage

```bash
omnplan-v2 doctor --db .omnplanning/omnplanning-v2.db
omnplan-v2 list --db .omnplanning/omnplanning-v2.db
omnplan-v2 show --case <case-id> --db .omnplanning/omnplanning-v2.db
omnplan-v2 status --case <case-id> --db .omnplanning/omnplanning-v2.db
omnplan-v2 triage --db .omnplanning/omnplanning-v2.db
```

`doctor` checks Node, an existing SQLite file in read-only mode, and the packaged local Python engine. A missing database is a warning because a fresh installation may legitimately have no cases; a corrupt or unreadable existing database is a failure. `show` is bounded by default and exposes the complete validated `PlanningWorld` only with `--full`. `status` combines monitoring alerts, blockers, evidence review, pending reinterview questions, next actions, route semantics, current version, assumptions, and escalation boundaries. `triage` ranks all cases as `urgent`, `review`, `ready`, or `clear` and does not update any status while inspecting them.

## Preview and commit

```bash
omnplan-v2 new --goal "Pay off my debt in one year" --template debt_payoff --dry-run
omnplan-v2 new --goal "Pay off my debt in one year" --template debt_payoff
```

`new --dry-run` and `init-sample --dry-run` validate and describe the candidate without opening or creating SQLite. A committed command returns `committed: true` and its identifiers. Preview case identifiers are illustrative because a committed case normally receives fresh identifiers and timestamps. Set `SOURCE_DATE_EPOCH` to a non-negative integer Unix timestamp when generated `new` output must be byte-identical across processes; that opt-in freezes the timestamp and derives a deterministic identifier stream from the command's template and goal. Leave it unset for normal persisted work so separate creations retain distinct identities.

Imports and workspace restores use a stronger two-step contract: the first call validates the entire artifact and returns its exact content hash with `committed: false`; the caller must repeat the command with that exact `--approve-hash`. Case deletion requires both an exact repeated case identifier and the uppercase word `DELETE`. Backups are written with owner-only permissions.

## Analyze a deep project corpus

```bash
omnplan-v2 schema project-corpus
omnplan-v2 project-analyze --input examples/project-dogfood-corpus.json
omnplan-v2 project-analyze --compact --input examples/life-goal-dogfood-corpus.json
omnplan-v2 project-artifact-preview --input artifact-preview-request.json
omnplan-v2 project-revision-preview --baseline accepted-projects.json --candidate revised-projects.json
omnplan-v2 method-task-preview --input examples/planning-methods.json --method goal_regression
```

`project-analyze` validates one to 100 hierarchical projects and emits one non-mutating analysis receipt. Atomic leaves require an owner, declared hours, one deliverable, and completion evidence; route-specific leaves use explicit decision conditions; alternative dependency groups join mutually exclusive branches; access and approval gates retain their external authority. The default `routeSearch.strategy: "exhaustive"` enumerates every declared route up to the request budget, applies hard cost/time/risk caps, computes active-task critical paths, and ranks feasible routes with the declared max-utility, maximin, or minimax-regret rule. If the complete tree exceeds that budget, it returns `budget_exhausted` rather than disguising a partial result as exhaustive. A declared execution model uses bounded start-time backtracking over dependencies, multi-period capacity calendars, earliest starts, lead times, and deadlines. A completed schedule carries a `feasible_witness` or `exhaustive_infeasibility` receipt; exhaustion of `executionModel.maxExpandedStates` returns project-level `budget_exhausted`, no selected route or sensitivity, and no approval eligibility. Opt-in `routeSearch.strategy: "constraint_pruned"` adds `maxExpandedNodes` and skips a partial branch only when monotone hard constraints prove every completion infeasible; completion retains the global guarantee and reports evaluated/pruned counts and reasons, but either node or route budget ending withholds selection and sensitivity. Opt-in `routeSearch.strategy: "deterministic_beam"` uses the declared `beamWidth` to evaluate a bounded, reproducible candidate set; its `searched` receipt reports evaluated count, declared count, coverage fraction, heuristic, and `best_evaluated_only` guarantee. A searched candidate can guide further analysis but cannot be approved into a case as though it were globally optimal.

`project-artifact-preview` accepts a JSON request naming a bounded Markdown or plain-text artifact and returns a read-only, content-addressed extraction proposal. Every task candidate retains its source line, checklist completion state, section, and possible authority-gate hints; completed checklist rows are not selected by default. The command does not invent project dependencies, deliverables, evidence, route decisions, calibrated estimates, or case state.

`project-revision-preview` analyzes a frozen accepted corpus and candidate corpus without mutating either. It reports added, updated, removed, and unchanged source tasks, decisions, and evaluated routes; feasibility changes; selected-route changes; active-work changes; critical-path membership and duration deltas; and declared measure deltas. If either side used bounded search, the comparison is labeled `evaluated_candidates_only` and makes no global-route claim. The browser enforces the same review-before-replacement boundary.

`method-task-preview` re-runs one frozen method request and converts a completed actionable method into a content-addressed task proposal. It preserves source identifiers, repeated occurrences, declared ordering, resolver-added partial-order constraints, and declared costs or durations without converting their units. Set `partialOrder.resolutionMode` to `resolve` to search bounded promotion/demotion branches; the result exposes its state and added-ordering limits, and a budget stop cannot produce a task proposal. The proposal never enters case state directly: a person must choose a dependency-closed candidate set, complete ownership, focused effort, deliverables, evidence, risks, authority gates, and route conditions in structured project authoring, then separately analyze and approve the exact project route.

An optional life-goal profile adds a one-to-twenty-year horizon, values, desired and protected conditions, declared behavioral traits and contradiction signals, supporting conditions with acquisition/maintenance work, persistent tensions, review cadences, and replan triggers. Recurring leaves declare occurrences per year plus start/end years; their hours mean hours per occurrence. The result preserves legacy one-pass `totalTaskHours` and separately reports `lifecycleTaskHours`, `peakAnnualRecurringHours`, `peakRecurringYear`, and route-level life-goal coverage. These quantities describe the declared model and never predict adherence.

`--compact` runs the same selected exhaustive, constraint-pruned, or deterministic-beam analysis, then omits route arrays and work-breakdown trees while retaining each leading route, search receipt, profile, diagnostics, counts, and a retrieval hint. Use it for agents and overview screens; omit it when every evaluated route and task node is required. The API accepts the equivalent top-level `detail: "compact"` beside `request`.

The packaged practical corpus is reproducible with `npm run dogfood:projects:generate`; the life-goal corpus uses `npm run dogfood:life-goals:generate`. Their matching analyze commands suppress npm runner noise so stdout remains one JSON document. Every decision quantity, life condition, trait label, and support status is a benchmark input, not a probability, diagnosis, personality inference, or current market/professional advice.

## Govern work with an Ideal State Artifact

`ideal-state` is the normative intent surface. Its create command supports a storage-free compile, candidate creation remains separate from approval, and a revision approval binds a frozen recorded-dependency impact receipt. Public subcommands cover show/audit/diff/impact, primary hierarchy, longitudinal and direction health, four export profiles, import preview, patterns, traces and pursuit coverage, fresh scope packages, planning audit, Omndiction purpose/receipt flow, current-state snapshots, criterion evaluation, gaps, and reevaluation.

```bash
omnplan-v2 schema ideal-state-authoring
omnplan-v2 ideal-state create --input authoring.json --dry-run
omnplan-v2 ideal-state create --input authoring.json --db plan.db
omnplan-v2 ideal-state impact --candidate <revision-id> --db plan.db
omnplan-v2 ideal-state approve --candidate <revision-id> --approve-hash <exact-hash> --db plan.db
```

Trace traversal and impact are bounded and label recorded-graph completeness. Hierarchy approval pins exact participant roots and atomically preserves one primary parent. Health projections never reduce a portfolio or life direction to task count or one percentage. See [ISA_GUIDE.md](ISA_GUIDE.md) for every workflow, HTTP route family, storage/recovery contract, privacy boundary, and troubleshooting path.

## Approve a debt-payoff operating plan

```bash
omnplan-v2 schema debt-payoff-approval
omnplan-v2 debt-plan --input examples/debt-payoff.json
omnplan-v2 debt-approval-preview --case <case-id> --input examples/debt-payoff.json --strategy avalanche --rationale "Current statements support this route."
omnplan-v2 debt-approve --case <case-id> --input examples/debt-payoff.json --strategy avalanche --rationale "Current statements support this route." --approve-hash <preview-hash>
```

`debt-plan` remains non-mutating and ranks only deterministic cash-flow consequences under the declared inputs. `debt-approval-preview` requires a feasible named strategy and human rationale, binds the result to the current case version and exact debt inputs, and names task, route, decision, dependency, monitoring, safety-profile, and revalidation effects. `debt-approve` accepts only that exact hash and creates one case version. The selected route’s outcome probability remains unquantified; modeled payoff months and interest retain their conditional cash-flow semantics. Changed inputs or strategy reset stale debt-task completion, while byte-identical approval preserves valid execution evidence.

## Output and exits

Structured commands write exactly one UTF-8 JSON document followed by a newline to stdout. Diagnostics and errors use stderr. Help, robot docs, completion scripts, and selected export formats are intentionally textual. Large schedules are omitted from `debt-plan` unless `--include-schedule` is present, and the result includes an explicit retrieval hint.

- Exit `0` means success, including an explicit non-committing preview.
- Exit `1` means contract validation, runtime, missing input, unavailable dependency, or failed diagnostic.
- Exit `2` means invalid command or arguments.

Errors use `{ "error": { "code", "message", "hint", "details"? } }`. Zod failures expose bounded issue paths, codes, and messages rather than a stack trace. Unknown commands use Commander suggestions and the same JSON envelope.

## Compatibility boundary

`capabilities.contractVersion` versions the CLI discovery contract. Versioned modeling inputs carry their own schema versions, and live schemas are the source of truth. Output fields may be added compatibly within a contract version; fields are not silently repurposed. Model outputs remain conditional on declared inputs, evidence, estimands, policies, assumptions, and information cutoffs. No reachability, utility, cost, route weight, or descriptive score is relabeled as an outcome probability.
