# Frozen prototype feature disposition

This inventory is the migration boundary between the broad prototype at `/home/travis/Projects/Omnplanning` and canonical v2. The prototype is read-only evidence of product ideas, not a source package: code is reimplemented against v2 contracts, and a feature is considered migrated only when a real user path and acceptance tests exercise it.

Status meanings:

- **Migrated** — v2 has a semantically valid replacement and a working user path.
- **M6** — selected for the current operating-guide/export slice.
- **Replaced** — the user need is covered by a deliberately different v2 workflow.
- **Deferred M7** — useful only after an applicability contract, operational foundation, or privacy boundary exists.
- **Rejected** — the feature's mechanism or report shape conflicts with v2's product and semantic rules.

## Core module inventory

| Prototype module | Status | v2 disposition and rationale |
| --- | --- | --- |
| `acceleration.ts` | Deferred M7 | Schedule acceleration needs a declared cost/constraint contract; v2 will not infer a safe shortcut from task scores. |
| `actionConfidence.ts` | Rejected | Its synthetic confidence band combines descriptive fields. v2 exposes dependency, evidence, and forecast state separately. |
| `actionQueue.ts` | Replaced | Approved graph tasks and their versioned execution states are the canonical queue. |
| `adaptiveReplan.ts` | Replaced | Evidence review, exact impact preview, reinterview, and explicit route-plan approval form the replayable replan path. |
| `allocation.ts` | Replaced | `routeChoiceWeight` and `portfolioAllocationWeights` are distinct declared contracts; probability-weighted/Kelly-style automatic allocation is rejected. |
| `assumptions.ts` | Replaced | Current-reality unknowns, evidence provenance, forecast assumptions, and reinterview prompts preserve assumptions without a synthetic criticality score. |
| `audit.ts` | Rejected | Self-certified plan health is not acceptance evidence; v2 uses invariant tests, verification, and retained dogfood findings. |
| `board.ts` | Migrated | The browser task board operates on approved graph tasks and requires rationale plus accepted evidence for completion. |
| `bottleneckRisk.ts` | Replaced | The dependency inspector shows actual prerequisite and trace links; a probability-weighted bottleneck score is intentionally absent. |
| `bundle.ts` | Deferred M7 | Complete case export and backup manifests belong to the operations milestone, with round-trip and privacy tests. |
| `bundleWriter.ts` | Deferred M7 | Filesystem bundle writing waits for restrictive permissions, collision handling, and verified restore. |
| `cadence.ts` | Migrated | Editable dated monitoring checks and user-controlled reinterview cadence replace generated review prose. |
| `calibration.ts` | Replaced | Omndiction owns forecast identity, resolution, and proper scores; v2 never infers calibration from plan structure. |
| `capacityPlan.ts` | Replaced | The deterministic capacity-calendar solver and Omndiction service-capacity model cover distinct planning and forecast questions. |
| `commitmentLadder.ts` | M6 | Reimplemented from reversible work, accepted decision posture, evidence gates, maintenance, stop-losses, and task state—never generated route probabilities. |
| `compare.ts` | Replaced | Constraint-first route comparison uses confirmed utility terms and explicit max-utility, minimax-regret, or maximin rules. |
| `control.ts` | Migrated | Tasks, monitoring, reinterview, evidence review, and approved replanning form the living control loop. |
| `counterfactuals.ts` | Deferred M7 | Counterfactual analysis requires a contract-gated kernel with identifiable interventions, applicability checks, and a baseline. |
| `critique.ts` | Deferred M7 | A provider-neutral assistant may propose critique after preview/consent/redaction boundaries; deterministic structural validation remains separate. |
| `dailyBrief.ts` | Rejected | A generic generated report duplicates the task and monitoring workspace without adding authoritative state. |
| `decision.ts` | Migrated | Route comparison and the approved decision journal preserve decision rule, alternatives, reversibility, rationale, and history. |
| `decisionGate.ts` | M6 | Useful gate semantics move into the commitment ladder and playbook using explicit evidence and stop-loss conditions. |
| `dependencyMap.ts` | Migrated | The dependency inspector exposes frozen route-plan order, schedule periods, and risk/evidence/maintenance/stop-loss traces. |
| `doctor.ts` | Replaced | `npm run verify`, production smoke, clean-install checks, and explicit capability errors replace a self-reported doctor summary. |
| `dossier.ts` | Migrated | The case dossier exports the typed world without treating generated commentary as new plan truth. |
| `evidenceGaps.ts` | Replaced | Route-plan evidence needs, unresolved unknowns, forecast evidence snapshots, and reinterview prompts keep gaps attached to decisions. |
| `evidenceIntake.ts` | Migrated | Bounded text/Markdown/CSV/JSON preview and proposal review replace generated observation templates. |
| `experiments.ts` | Deferred M7 | Evidence selection needs a value-of-information kernel with declared applicability and a deterministic baseline. |
| `exporters.ts` | M6 | Reimplement useful, source-linked operating guide, task CSV, timeline CSV, and Mermaid graph exports; reject probability-lift columns. |
| `focusPlan.ts` | Rejected | A separate focus report would duplicate executable task state and silently impose prioritization. |
| `forecast.ts` | Replaced | The hard-constraint scheduler handles dates; Omndiction handles supported probabilistic forecasts with immutable scenario/model identity. |
| `goalIntake.ts` | Migrated | Persisted adaptive interview and exact compilation preview provide the goal-intake workflow. |
| `graphExport.ts` | M6 | Add a deterministic Mermaid export of the approved route-plan graph, including trace-node kinds and source hash. |
| `handoff.ts` | Rejected | Generic handoff prose is not authoritative; task rationale, dependencies, evidence requirements, and version history are portable state. |
| `health.ts` | Rejected | Structural completeness cannot certify a plan as healthy, usable, or likely to succeed. |
| `journal.ts` | Migrated | Approved decision records, immutable computation runs, evidence reviews, ledger entries, and plan versions provide typed history. |
| `learningAgenda.ts` | Deferred M7 | Sequenced evidence selection waits for the same applicability-gated value-of-information kernel as experiments. |
| `leverage.ts` | Deferred M7 | Leverage analysis needs causal and resource semantics; v2 will not rank tasks from an opaque composite score. |
| `memo.ts` | Rejected | A generic decision memo duplicates the approved decision record and operating guide while risking narrative drift. |
| `metrics.ts` | Replaced | Typed monitoring conditions and Omndiction forecast targets preserve metric semantics rather than mixing them in a scorecard. |
| `mitigation.ts` | Migrated | Every route-plan risk carries an explicit mitigation and affected work trace visible in dependencies and playbooks. |
| `nextBest.ts` | Replaced | Feasible scheduled tasks plus dependency/task state and the M6 commitment ladder expose the next reversible move without a hidden ranking score. |
| `normalize.ts` | Replaced | Zod validation, migration upcasters, and replay-safe storage replace permissive legacy normalization. |
| `omndiction.ts` | Replaced | Versioned cross-project contracts, capability negotiation, budgets, and typed failure isolate the sibling runtime. |
| `omndictionTrace.ts` | Replaced | Computation runs retain input/scenario/evidence/model/policy hashes and proper semantics; the prototype's probability influence narrative is rejected. |
| `openapi.ts` | Deferred M7 | A generated public API contract is useful after operations endpoints stabilize and contract parity is enforced in release acceptance. |
| `outcomeContract.ts` | Migrated | Interview compilation produces an editable outcome contract with target, success criteria, minimum result, and resolution rule. |
| `outcomeForecast.ts` | Replaced | Supported policy-conditioned Omndiction forecasts remain separate estimates and are never normalized into a route distribution. |
| `outcomeMonitor.ts` | Migrated | Editable tripwire/stop-loss checks and forecast resolution provide the monitoring path. |
| `planner.ts` | Replaced | Sparse interview compilation and explicit route-plan request/preview/approval replace one-shot generic plan generation. |
| `policy.ts` | Replaced | The confirmed route decision rule and approved decision journal replace thresholds derived from generated probabilities. |
| `priorities.ts` | Rejected | Probability-lift priority buckets conflate unsupported quantities; schedule feasibility, dependencies, and explicit task state govern work. |
| `progress.ts` | Migrated | Task transitions are versioned, rationale-bearing, evidence-gated, and preserved across compatible replans. |
| `projectAudit.ts` | Rejected | Source-file and endpoint presence cannot self-certify completion; milestone closure requires tests and retained production dogfood. |
| `readiness.ts` | Migrated | Dependency order and task execution status expose readiness directly. |
| `resolution.ts` | Replaced | Evidence-backed Omndiction resolution records observations and proper scores against frozen forecasts. |
| `resolutionChecklist.ts` | Replaced | Accepted-evidence requirements and resolution contracts live with tasks, outcomes, and forecast history rather than a generic checklist. |
| `risk.ts` | Migrated | Route planning requires typed risks, affected work items, mitigations, and graph traces. |
| `roadmap.ts` | M6 | Recast as backwards phases in one operating guide sourced from the approved schedule. |
| `routeFrontier.ts` | Migrated | The route frontier displays feasibility, utility/loss measures, sensitivity, and explicit decision-rule output without probability normalization. |
| `routeMatrix.ts` | Migrated | The planner worksheet and comparison view expose route inputs and separately typed comparison measures. |
| `routePlaybook.ts` | M6 | Reimplemented from approved plan nodes, explicit evidence resolution rules, risks/mitigations, stop-loss triggers, monitoring, and task state. |
| `routePortfolio.ts` | Deferred M7 | Portfolio optimization needs explicit budgets, allocation semantics, and an applicability-gated baseline; generated probability shares are rejected. |
| `routeSwitch.ts` | M6 | Route-specific stop-losses, monitoring state, evidence gates, and decision sensitivity become explicit reconsideration conditions in playbooks. |
| `runbook.ts` | M6 | Consolidated into the operating guide rather than another generic report. |
| `scenarioSpec.ts` | Migrated | Typed Omndiction scenario adapters preserve reference/intervention policy, event, evidence, horizon, and resolution semantics. |
| `scheduleRisk.ts` | Replaced | Hard infeasibility and solver diagnostics are displayed now; stochastic schedule-risk estimation is deferred until a validated model exists. |
| `scheduler.ts` | Migrated | The forward/backward multi-period capacity solver rejects cycles and hard-constraint failures. |
| `schema.ts` | Replaced | Canonical Zod, Python, and JSON contract fixtures own schema parity; the prototype plan schema is retired. |
| `scoreAudit.ts` | Rejected | Explaining a fabricated composite does not make it meaningful; v2 presents typed source measures and provenance. |
| `sprint.ts` | Rejected | Generated sprint scope would duplicate tasks while silently choosing capacity and priority assumptions. |
| `stopLoss.ts` | Migrated | Stop-loss nodes trace to route work and editable monitoring checks have watching, overdue, triggered, and cleared states. |
| `store.ts` | Replaced | SQLite migrations, events, snapshots, projections, restore-as-history, and idempotency provide recoverable storage. |
| `stress.ts` | Deferred M7 | Robust/viability stress kernels require explicit state sets, applicability gates, and deterministic baselines. |
| `summary.ts` | Migrated | The browser overview and dossier summarize canonical world fields without certifying quality. |
| `taskAnalysis.ts` | Replaced | Graph edges, route-plan traces, deterministic schedules, and task execution state make dependency and route support explicit. |
| `types.ts` | Replaced | `PlanningWorld`, route-planning, evidence, monitoring, and Omndiction contracts are the canonical type system. |
| `unblockPlan.ts` | Replaced | The dependency inspector identifies exact unmet prerequisites; v2 does not generate speculative unblock tasks. |
| `uncertainty.ts` | Replaced | Unknowns, probability assessment modes, calibration status, sensitivity reversals, and forecast diagnostics remain separate typed uncertainty signals. |
| `updater.ts` | Migrated | Only declared append-only update rules can produce an exact, stale-guarded plan-change preview and approved version. |
| `validation.ts` | Migrated | World, graph, probability-semantics, replay, API, and cross-project contract invariants fail closed. |
| `whatIf.ts` | Deferred M7 | What-if analysis belongs to a contract-gated counterfactual kernel with a visible baseline, not heuristic field deltas. |
| `workstreams.ts` | M6 | Useful grouping is reimplemented as source-linked backwards phases, avoiding a second task hierarchy. |

`planner.test.ts` is prototype-only test evidence and is not migrated as a feature. Its assertions around normalized generated route probabilities, plan-health scores, and probability-lift tasks document mechanisms v2 explicitly rejects.

## Surface disposition

| Prototype surface | Status | Decision |
| --- | --- | --- |
| One-shot goal-to-plan CLI and generic plan API | Replaced | v2 requires persisted interview, preview, approval, and versioned mutation metadata. |
| Large generated report directory | Rejected | v2 keeps a focused browser fieldbook, one cohesive operating guide, and a small set of machine-usable exports. |
| Markdown plan | M6 | The operating-guide Markdown export is source-hashed and limited to approved backwards phases, commitments, playbooks, and semantic notes. |
| Task/timeline CSV | M6 | CSV exports use stable ids, actual schedule/task state, dependencies, and traces; heuristic probability columns are omitted. |
| Calendar ICS | Deferred M7 | Calendar export needs explicit calendar origin, time zone, collision, and update semantics. |
| Mermaid/DOT/JSON graph | M6 / Deferred M7 | Mermaid ships in M6 as a portable approved-plan view; richer graph formats wait for export contract stabilization. |
| JSON Schema and OpenAPI | Deferred M7 | Release acceptance will generate and parity-check public contracts after operations stabilize. |
| Stored plan bundles | Deferred M7 | Complete export, backup, restore, and deletion ship together so portability and privacy are testable end to end. |
| Prototype web dashboard/report browser | Replaced | The v2 fieldbook owns interview, comparison, execution, evidence, decisions, forecasts, monitoring, and history as live canonical workflows. |

## Rejected mechanisms

These boundaries apply even when a prototype screen or report looked useful:

- Route outcome probabilities are never generated by normalizing heuristic route scores, and policy-conditioned outcome forecasts are never normalized across routes.
- Tasks are never assigned to routes by array position or modulo arithmetic; every route, milestone, dependency, risk, evidence, maintenance, and stop-loss link is explicit input.
- Recording an answer, completing a task, or accepting descriptive evidence never fabricates an observation, adjusts a forecast, or narrows an interval.
- Structural counts and source-file presence never yield labels such as healthy, calibrated, human-ready, or complete.
- New generic reports are not a substitute for canonical state. M6 adds one operating guide and four interoperable export formats, all derived from the latest approved route plan.
