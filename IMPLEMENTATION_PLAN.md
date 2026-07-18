# Omnplanning v2 implementation plan

## Authority and audited state

`plan.md` is the normative product specification. This file controls build order, records what is actually present, and defines acceptance. A type, endpoint, kernel contract, or explanatory string is not an implemented capability unless a realistic user path invokes working behavior and tests prove its semantics.

Audited starting state on 2026-07-17:

- `/home/travis/Projects/Omnplanning_wplanbranch` was selected as the canonical v2 repository. At audit time it had the right semantic foundation—typed `PlanningWorld`, separate probability/choice/allocation fields, a TypeScript/Python envelope, SQLite tables, exports, and privacy declarations—but was only a Phase 0 scaffold.
- `/home/travis/Projects/Omnplanning` is a broad non-git prototype. Its UI and report ideas are migration input, while its heuristic route assignment, normalized route “probabilities,” automatic evidence deltas, self-audit status, and report proliferation are explicitly non-authoritative.
- The audited scaffold used synthetic simulation, aliased solve/replan to scoring, returned fixed interview/SSE responses, wrote evidence only to an audit record, did not enforce idempotency, lacked replay/upcasting, leaked sample graph references, and had no browser UI. The campaign required each endpoint to become real or return typed `capability_unavailable` until implemented.
- The campaign's first target was one trustworthy end-to-end loop for a 90-day solo service-business launch integrated with Omndiction’s financial-runway slice; the completed state below expands that loop without weakening it.

## Progress and decisions

Status on 2026-07-17 after completing M7 and cross-cutting release acceptance:

- M0’s recoverable foundation is complete across `d51cc6c`, `e524f20`, and `94a2a57`: ordered migrations independent of the working directory, foreign keys and WAL, event upcasting and replay, projection rebuild, snapshot validation, restore-as-history, idempotent API mutations, isolated sparse templates, truthful engine capabilities, and typed failure behavior. Production asset packaging and startup regression coverage were added in `f2a7b16` after dogfooding found a missing-migrations release defect.
- M1’s deterministic manual path is complete in `013dd6b`: persisted adaptive interviews, nine required high-impact questions, optional follow-ups, answer validation and contradiction checks, sensitive-domain boundaries, preview-only compilation, and explicit approval. Provider-neutral AI wording and compilation remain optional and unimplemented; manual operation is the supported path.
- M2 is complete across `ef0944a`, `c68fbb9`, `5caeeba`, `41d67eb`, `0fe4b0c`, `5f7fc9c`, `16b00b1`, `89c0148`, and `224d068`: forward/backward calendar solving, multi-period capacity, unavailable periods, cycle diagnostics, route-specific milestone/task/maintenance/risk/evidence/stop-loss graphs, hard-before-soft feasibility, separately typed utility/downside/regret/robustness measures, explicit max-utility/minimax-regret/maximin rules, preference-reversal diagnostics, preview/approval, replay-safe versions, and an approved-request-restoring browser worksheet. Golden tests cover all three template domains, and production dogfooding found three medium issues that were fixed and regression-verified; no high-severity findings remain.
- M3 is complete across `ef0944a`, `a4f2add`, `05bb9c8`, `caf9e00`, `416cf3c`, `7d44455`, `7e43fbb`, and `15468c7`: evidence proposals carry source identity, content hashes, file/record provenance, reliability, dependence, duplicate links, and explicit accept-no-change/reject review; bounded UTF-8 text, Markdown, CSV, and JSON parsers enforce byte, record, depth, and node budgets without accepting server paths; versioned append-only update rules can target only known facts, unresolved unknowns, route indicators, or route triggers; exact impact previews name before/after state and preserve forecast/probability invariants; approval is stale/hash guarded, idempotent, replayable, and creates one version; restore appends history; duplicate-linked evidence cannot independently apply a rule. Tasks remain evidence-gated and constrained. Production dogfooding covered manual and batch intake, all review terminal states, exact approval, reload, restore-and-return, desktop, and narrow screens; its one medium browser-validation defect was fixed and regression-verified.
- M4 is complete across `727dae7`, `21c3b26`, `2894b5e`, `4118aad`, `b3743c7`, `c8534ae`, `23bddf6`, `0ca8402`, `8f29540`, `fb850b4`, `0fad46a`, `422a696`, and `088f1a3`: byte-identical cross-project fixtures; runway and service-capacity adapters; exact contract/time-grid validation; capability negotiation, timeout/output limits, and reduced-mode errors; separate policy-conditioned forecasts; immutable input/scenario/evidence/model/policy hashes in `PlanningWorld.computationRuns`; browser scenario builders for financial runway and priority/deadline capacity; persisted run history with Monte Carlo/baseline identity, assumptions, diagnostics, evidence snapshots, calibration state, and hashes; and accepted-evidence-backed binary/continuous resolution through the Omndiction ledger with proper-score display. Production dogfooding used the real sibling runtime, resolved a forecast, survived reload, and fixed three findings with no open issue.
- M5 is complete across `630325c`, `0ff46cf`, `1b8d46b`, `a4f2add`, `05bb9c8`, `842ece6`, the M2–M4 browser commits, and `ce3ce87`, `efe52dc`, `4d4baae`, `1f3d7bd`, `c61b008`, `7ae1aed`, `97fdc5c`, `698cdb8`, `36555f4`, `3ddaaa7`, `61efa5f`, and `5be19ab`: the production fieldbook now has a unified Tasks/Dependencies/Monitoring/Reinterview loop; editable linked tripwires and stop-losses; due-date evaluation and overdue/triggered/cleared states; exact, stale-guarded reinterview answer previews; terminal answer/dismissal history; approved dependency and trace inspection; accessible nested tabs; explicit empty/loading/reduced/error states; narrow layouts; and reduced-motion behavior. Production dogfooding found one high, one medium, and one low issue; all were fixed and reverified, including monitoring-link reconciliation and execution-state preservation across replans.
- M6 is complete across `c9174a0`, `705ed3a`, `e5a682a`, `2d075a7`, `9531848`, and `2943bfb`: `PROTOTYPE_FEATURE_DISPOSITION.md` maps every prototype core module and surface to migrated, replaced, deferred, or rejected; the frozen prototype remains untouched; approved route plans now derive one source-hashed operating guide with outcome-first backwards phases, explicit five-stage commitment ladders, route playbooks, live stop-loss posture, and no inferred probability semantics; browser/API/CLI paths export Markdown, task CSV, timeline CSV, and Mermaid. Production dogfooding exercised a fresh two-route case, route switching, all four downloads, reload, keyboard navigation, 390px layout, reduced motion, no-plan failure behavior, and a monitoring trigger that moved both linked routes to exit. Its one low console issue was fixed and reverified with clean browser logs.
- M7 is complete across `3d4e518`, `a7502f6`, `a7cbd87`, `53c02c1`, `a33b27d`, `a043f34`, `c38030e`, `768ed9c`, `9c99e6c`, `24d437d`, `557dda9`, `33ba166`, `4e0dde3`, `03fb22d`, `9cc66c3`, `d5cbb28`, `a746d31`, `0a7b5b0`, `87c9ee3`, `8e533d1`, `c16ad16`, `6318427`, `217ff17`, `1f475fb`, `f688103`, `3212790`, `b32cb87`, `ff4e6bd`, and `2c09b33`: restrictive storage permissions; receipt-tracked notification delivery and per-case preferences; complete hashed case/workspace archives, preview-first restore, complete deletion, and CLI/browser data controls; richer JSON/Markdown/CSV plus safe static HTML, two-page PDF, iCalendar, and version-diff exports; provider-neutral assistant proposals with deterministic local fallback, exact payload/privacy/hash inspection, adversarial validation, and explicit review; three non-mutating typed analysis kernels with applicability, baseline, budget, assumption, and guarantee gates; and a persistent 24-question deep interview with SSE, cancellation, mode switching, and answer revision. Production dogfooding exercised the complete deep interview, route approval, valid/invalid kernel paths, assistant apply/reject, notification-denial truthfulness, every new export, deletion to zero case-linked rows, exact archive restore, keyboard, 390px, reduced motion, and clean reload. Its two medium findings—raw kernel validation and approved cases remaining draft—were fixed and reverified; no finding remains open.
- Cross-cutting release acceptance is complete across `332dd45`, `f4ccb3e`, `4163838`, `78fdca9`, `3e07371`, `2dae2d6`, and `86cbe20`: installed-package assets resolve outside the repository; a clean tarball consumer completes CLI and production-web round-trips; Zod, generated JSON Schema, and Pydantic accept and reject the same probability fixtures; seeded probability/graph properties enforce identity and semantic invariants; fixtures upgrade every stored schema version; managed-engine malformed output, timeout, crash, cancellation, and restart fail closed; durable job endpoints remain explicit typed unavailability; placeholder-success scans and dependency audits are release gates. `npm run verify:release` and Omndiction's `scripts/verify-release.sh` pass from isolated consumers.

Implementation decisions now fixed by evidence:

- The browser workspace uses a focused fieldbook rather than migrating the prototype’s report forest. Primary navigation is limited to overview, route frontier, route planning, execution, evidence, decisions, runway, and history.
- Recent cases come from SQLite and reopen through persisted interview state; browser storage only remembers the active selection and is never the only route to preserved data.
- Financial-runway UI inputs are visibly user-entered assumptions. For an arbitrary approved horizon, monthly averages are converted to exact daily fixed flows with the conversion stated in the scenario assumptions; no calendar mismatch is silently rounded.
- Task execution is a versioned state machine, and completion requires accepted evidence. UI state cannot outrun the replayable `PlanningWorld` or treat a button click as proof.
- Cross-policy forecasts are displayed as separate conditional estimates with insufficient-history language. Omnplanning does not normalize them or convert them into a route recommendation without a separately declared decision rule.
- The production package bundles no network AI provider or credentials. The provider-neutral adapter, privacy boundary, and failure fallback are implemented and tested; a concrete remote provider must meet the promotion ledger below before it becomes an end-user option.

M0–M7 and cross-project release acceptance are closed. Further work is evidence-gated promotion of intentionally unavailable Phase 3+ capabilities; it cannot weaken the implemented local workflows or probability semantics.

### Second implementation campaign closure matrix

The second campaign closes the remaining aspiration in dependency order. A row is complete only when its contracts, working user path, replay behavior, failure behavior, and acceptance tests all exist; documentation or an unavailable capability advertisement alone does not close it.

| Workstream | Status | Required implementation | Closure evidence |
| --- | --- | --- | --- |
| M2 route and schedule depth | **Complete — 2026-07-17** | Backwards milestone generation from dated outcomes; route-specific task, maintenance, risk, evidence, and stop-loss nodes; hard and soft constraints; dependency-cycle diagnostics; capacity calendars; deterministic utility, downside, regret, robustness, and explicit decision-rule comparison | Business-launch, skill-acquisition, and decision-evaluation golden worlds exercise feasible and infeasible routes. Every displayed measure carries its semantic kind, changing declared preferences can reverse a recommendation without changing forecast probabilities, and production dogfood verifies create → compare → preview → approve → reload on desktop and narrow screens. |
| M3 evidence ingestion and replanning | **Complete — 2026-07-17** | Bounded UTF-8 text, Markdown, CSV, and JSON ingestion; provenance and duplicate/dependence review; versioned update-rule contracts; typed impact previews; accept/reject/no-change review; approved plan-change commits; restore-based undo; task and evidence replay parity | Parser security/budget tests, update-rule invariant tests, stale/hash/idempotency/API/replay tests, browser workflow tests, 81-test repository verification, and production dogfooding prove that descriptive evidence cannot mutate forecast state, only declared rules can propose a traceable patch, approval creates exactly one version, terminal reviews stay visible, duplicates cannot compound changes, and restore/reload remain coherent. |
| M4 forecast lifecycle | **Complete — 2026-07-17** | Attach every Omndiction result to `PlanningWorld.computationRuns`; persist scenario, input/output, evidence, model, and policy hashes; record observations and resolve binary/numeric targets; display proper scores and scoring state; declare route decision rules; integrate service-capacity forecasts beside runway forecasts | Contract/integration/API tests prove seeded reproduction, policy separation, immutable attachment, evidence-backed resolution, proper scoring, fail-closed incompatibility, and reduced mode. Browser tests and real-runtime production dogfooding prove financial/capacity inputs, model-distinguished history, frozen provenance inspection, early binary resolution, Brier display, persistence, and responsive use. |
| M5 living workspace | **Complete — 2026-07-17** | Editable monitoring/tripwires; overdue and triggered states; user-controlled reinterview; approved replan preview; route/task dependency inspection; explicit loading/empty/reduced/error states; keyboard, narrow-screen, and reduced-motion behavior | Contract/API/browser tests cover monitoring CRUD and state transitions, exact/stale reinterview approval, dismissal history, task/dependency inspection, and keyboard tabs. Production dogfooding completed create → interview → compare → approve → execute → monitor → reinterview → replan → reload without CLI edits, verified desktop/390px/reduced-motion/error states, and closed all findings. |
| M6 selective prototype migration | **Complete — 2026-07-17** | Publish a feature-disposition inventory. Reimplement backwards phases, stop-losses, commitment ladders, playbooks, dependency views, monitoring concepts, and useful exports against v2 contracts; explicitly reject heuristic route probabilities, modulo task assignment, fabricated evidence changes, generic report proliferation, and self-certified quality | The complete inventory is in `PROTOTYPE_FEATURE_DISPOSITION.md`. Operating-guide and export contract tests prove frozen-request/source-hash parity, backwards ordering, five explicit postures, infeasibility/trigger gates, and absence of inferred probability fields. API/browser tests and production dogfooding prove both route playbooks, live monitoring-to-exit behavior, four downloads, reload, keyboard, 390px, reduced motion, and clean failure behavior. The prototype was never modified. |
| M7 operations and optional intelligence | **Complete — 2026-07-17** | Contract-gated robust/viability/evidence-selection kernels; notification outbox with explicit delivery state; richer JSON/Markdown/CSV exports; backup/restore; complete case export and deletion; restrictive local permissions; provider-neutral assistant proposal boundary with preview, redaction, consent, retention metadata, validation, and deterministic fallback | Clean installation and upgrade work outside the repository directory; backup/restore round-trips; deletion is confirmed and complete; privacy and adversarial assistant tests pass; notifications never claim delivery before acknowledgment; every advanced kernel has an applicability gate and baseline. Production dogfooding covered all new paths and closed its two findings. |
| Cross-cutting release | **Complete — 2026-07-17** | Zod/Python/JSON-Schema fixture parity, property tests, migration and replay fixtures, subprocess crash/malformed/timeout/cancel/restart checks, API and browser integration tests, dependency audits, path and file-ingestion security tests, clean-install packaging, and placeholder-success scans | `npm run verify:release` plus Omndiction's isolated wheel acceptance pass; generated schemas are current, the npm audit reports zero vulnerabilities, Omndiction's audit reports no known vulnerabilities, and the promotion ledger below names every intentional unavailability. |

Implementation order from this point is resolved-use evidence collection → individually justified Phase 3+ promotion. The complete M0–M7 planning, evidence, forecasting, living-workspace, operating, privacy, optional-assistance, and release loops are closed.

## Product outcome

A serious solo operator should be able to enter a messy goal, answer only the questions that materially improve the next decision, inspect and correct the compiled world, compare feasible policies using explicit decision rules and Omndiction forecasts, approve a plan, execute tasks, review new evidence with provenance, and replan without losing history. Every number must say whether it is an outcome probability, scenario-event probability, route-choice weight, resource allocation, utility, descriptive score, or uncertainty range.

## Canonical integrated loop

1. The user creates a case from a sparse goal or optional template.
2. An adaptive interview ranks missing fields by decision impact and asks one clear question at a time.
3. Deterministic compilation creates a sparse, editable `PlanningWorld`; unknowns remain unknown and template values remain labeled defaults.
4. Route generation produces distinct policies, dependencies, constraints, schedules, evidence needs, and decision triggers.
5. Omnplanning validates feasibility and utility semantics, then sends versioned policy-conditioned `ScenarioSpec` records to Omndiction for supported domains.
6. Omndiction returns versioned forecasts and diagnostics. Omnplanning preserves their event and policy semantics and applies a declared decision rule; it never normalizes cross-policy outcome probabilities.
7. The user approves a plan version, works the execution graph, and records evidence.
8. Evidence is reviewed for content, provenance, reliability, dependence, and applicable update rule before any model state changes. Accepted changes create a new version; rejected/no-change records remain auditable.
9. Monitoring tripwires and resolved outcomes drive reinterview, replanning, and forecast scoring.

## Architecture and ownership

- React/TypeScript owns the local application, interview state machine, deterministic compiler, plan graph, scheduling and constraint checks, evidence review, decision analysis, exports, and human-facing workflows.
- SQLite owns append-only events, idempotency records, immutable plan snapshots, projections, jobs, and local settings. Foreign keys are enabled and migrations resolve independently of the process working directory.
- The managed Python subprocess owns compute that benefits from Python. It advertises methods and versions, supports single-flight execution, timeout/cancellation, structured failure, deterministic seeds, and restart. It never returns success for an unavailable model.
- Omndiction is a separate package and repository. Integration uses versioned JSON/NDJSON contracts plus capability negotiation; neither project imports the other’s private modules.
- An optional provider-neutral AI adapter proposes interview wording, compilations, and critiques. Manual deterministic workflows remain usable without a provider. Every remote request previews fields, redactions, retention settings, and consent.

## Milestones and release gates

### M0 — Truthful and recoverable foundation

Implement migration discovery and ordering, foreign-key enforcement, idempotency storage and replay, canonical event envelopes, upcasters, projection rebuild, correct snapshot hashes, version diff/restore, template isolation, protocol version negotiation, engine crash/timeout/cancel behavior, and capability discovery. Replace placeholder endpoints with typed unavailable responses.

Exit gate: migration fixtures upgrade from every version; a projection rebuilt from the event log matches the stored hash; duplicate mutation keys return the original result without duplicate events; restore appends history; template instances have unique consistent references; engine failures do not hang or corrupt state; clean-checkout verify passes.

### M1 — Adaptive interview and deterministic compilation

Build a persisted interview session with a domain-general minimum ontology, contradiction detection, safety/profile gates, question ranking by expected decision impact, explicit answer provenance, template-default confirmation, and an optional AI wording/compiler adapter. The deterministic compiler must update `PlanningWorld` through proposed changes and user approval rather than generating a finished plan from a blank context.

Exit gate: sparse input yields an honest needs-context state and a useful first question; a complete business-launch fixture compiles into a valid world; contradictory answers produce clarification; unknowns remain visible; sensitive-domain cases fail closed until safety boundaries exist; provider absence has a complete manual path.

### M2 — Real route, dependency, capacity, and decision planning

Implement route construction, backwards milestones, task dependencies, hard/soft constraints, resource capacity, schedule feasibility, utility terms, downside and regret analysis, symbolic graph checks, and route-comparison diagnostics. Use transparent deterministic methods before advanced kernels.

Exit gate: hard constraints dominate utility ranking, dependency cycles are rejected unless explicitly iterative, tasks trace to routes/risks/evidence/maintenance, infeasible routes are visibly infeasible, and no score is displayed as a probability. Golden scenarios cover business launch, skill acquisition, and decision evaluation.

Closed 2026-07-17. The exit gate is covered by solver and route-planner golden tests, API preview/approval/replay tests, browser component tests, repository-wide verification, and a production dogfood run whose three medium findings were fixed. The dogfood evidence remains in local `dogfood-output/`; no finding is open.

### M3 — Evidence review, execution, and versioned replanning

Implement task state transitions, evidence proposals, file/CSV/JSON parsing, provenance, source dependence and duplicate detection, review/accept/reject/no-change decisions, declared update rules, model impact previews, plan-change approval, and restore-based undo. Recording an answer or clicking an experiment can never fabricate an observation.

Exit gate: descriptive evidence cannot change a forecast; evidence with a valid update rule can propose a change and explains it; duplicate sources are not counted independently; every accepted update creates one event and one version; rejection and no-change remain visible; replay reproduces the current world.

Closed 2026-07-17. The exit gate is covered by bounded-ingestion/parser tests, typed update-rule and exact-impact tests, API idempotency/staleness/replay/restore tests, browser component tests, repository-wide verification, and a production dogfood run. The run exercised manual and CSV intake, applied/accepted-no-change/rejected outcomes, exact approval, persisted route change, immutable history, restore-and-return, and narrow-screen behavior. Its one medium finding—an invalid Unicode-mode source-ID pattern—was fixed in `15468c7`; no finding remains open.

### M4 — Omndiction financial-runway integration

Compile relevant world fields and route policies into Omndiction contract v1, negotiate capabilities, invoke the local runtime with seed/budget/timeouts, persist forecast IDs and hashes, and render each policy-conditioned estimate with diagnostics, assumptions, uncertainty, and scoring state. Continue in reduced mode when Omndiction is unavailable.

Exit gate: the 90-day service-business case compares bootstrap policy scenarios using a declared utility/constraint rule; returned outcome probabilities remain separate; malformed/incompatible responses fail closed; repeated seeded runs reproduce; a resolved forecast links back to its Omnplanning case and evidence snapshot.

Closed 2026-07-17. The exit gate is covered by cross-project fixture parity, contract/unit/integration/API/browser tests, the 85-test repository gate, and production dogfooding against the real sibling CLI. The run attached financial and priority/deadline capacity forecasts for two policies, inspected immutable hashes/assumptions/evidence, resolved an early binary event from accepted evidence, displayed its Brier score after reload, and verified desktop/mobile behavior. All three findings—hidden model identity, UTC/local time drift, and a responsive tab-grid defect—were fixed; no finding remains open.

### M5 — Human-facing core workspace

Build a focused local web UI with these primary views: interview/compile, outcome and current reality, route frontier, execution graph, evidence review queue, decision journal, monitoring/tripwires, and version/export history. Prefer progressive disclosure over the prototype’s report forest. All repeated controls have contextual accessible names; destructive operations require confirmation and offer restore where possible.

Exit gate: a new user can complete the integrated demo without CLI or source edits; loading, empty, reduced, validation, computation, and error states are explicit; keyboard navigation and accessible names pass automated checks; critical workflow E2E tests and browser dogfooding pass without high-severity findings.

Closed 2026-07-17. The exit gate is covered by living-workspace contract and API tests, five focused browser suites, repository-wide verification, and a production dogfood run. The run completed the manual interview and route-plan flow, inspected dependencies, exercised task state and compatible reapproval, moved a stop-loss through overdue/triggered/cleared states, approved and dismissed reinterview prompts, survived reload, and verified keyboard, 390px, reduced-motion, validation-error, and clean-console behavior. Its three findings—retired monitoring links, task-progress reset on replan, and a cramped metadata row—were fixed in `3ddaaa7`, `61efa5f`, and `5be19ab`; no finding remains open.

### M6 — Selective prototype migration

Evaluate and reimplement the prototype’s useful backwards phases, stop-losses, commitment ladder, playbooks, exports, dependency views, and monitoring concepts against v2 contracts. Do not copy its route probability computation, modulo task assignment, heuristic evidence weights, automatic interval shrinkage, self-audit status, or generic task generation.

Exit gate: every prototype feature is mapped to migrated, intentionally replaced, or deferred with rationale; migrated numerical features have new semantic/invariant tests; the prototype remains read-only until the v2 acceptance suite demonstrates replacement coverage.

Closed 2026-07-17. `PROTOTYPE_FEATURE_DISPOSITION.md` inventories every prototype core module and surface without changing the frozen tree. The operating-guide contract derives backwards phases, five explicit commitment postures, evidence gates, mitigations, stop conditions, and monitoring state exclusively from the latest approved route-plan request and current versioned execution state. Unit/API/browser tests cover fail-closed absence, frozen source identity, phase ordering, infeasible and triggered exit gates, export contracts, and the absence of probability-like fields. The 108-test repository gate and production dogfood pass verified a fresh two-route workflow, all four downloaded artifacts, route switching, live monitoring-to-posture updates, reload, keyboard, 390px, reduced motion, and empty-state behavior. One low console issue was fixed in `2943bfb`; no finding remains open.

### M7 — Depth and operations

Add deep interview mode, first contract-gated robust/viability/evidence-selection kernels, notifications, richer exports, privacy hardening, packaging, backups, data deletion/export, and optional local/remote model providers. Broader domains and research kernels remain gated by resolved-use evidence.

Closed 2026-07-17. Deep fieldwork covers 24 persisted ontology questions and supports resumable switching, exact revision, cancellation, and streamed question state. Robust route loss, finite-state viability, and adaptive evidence selection run only from explicit typed inputs and never mutate the world; their guarantees narrow or disappear when declared assumptions fail. Notification records separate pending, attempted, delivered, failed, and dismissed states, and OS delivery requires a browser display receipt. Local data can be exported, backed up, hash-previewed, restored, and completely deleted; static sharing artifacts contain no scripts or remote dependencies. Provider-neutral assistant proposals expose exact redacted payloads, consent/retention state, hashes, and explicit apply/reject review, with a complete deterministic local path. The full release gate and production dogfood pass; both dogfood findings were fixed in `ff4e6bd` and `2c09b33`.

## Intentionally unavailable promotion ledger

- Durable background compute jobs remain unavailable at `/api/compute/:id/stream` and `/api/compute/:id/cancel`; both return typed `capability_unavailable` responses naming “Phase 3+ durable compute jobs.” The available managed engine can cancel and restart its active child process, interview SSE/cancellation is implemented, and Omndiction requests accept disconnect cancellation. Promotion requires a versioned job-creation/result contract, case/actor ownership, persisted lifecycle and restart recovery, replayable streaming with backpressure, bounded cancellation semantics, a browser workflow, and crash/timeout/cancel integration tests.
- Online portfolio updates, anytime-valid monitoring, sheaf-view consistency, optimal-transport route generation, formal causal identification, and max-plus scheduling remain `phase3_deferred` diagnostics. Each needs its own typed request/result contract, applicability and resource gate, transparent baseline, committed benchmark with a declared improvement or complementary-use criterion, failure/removal criteria, invariant and adversarial tests, a human workflow, and a compatible resolved-use cohort before its status can change.
- No remote AI network adapter or credential store ships in the production package. The provider interface and consent/redaction/retention boundary are available and adversarially tested, while deterministic local review is the default. A remote adapter requires a named provider/model with a verified zero-retention mode, secure credential configuration, exact per-case transfer preview and consent, response-contract enforcement, provider outage/timeout tests, and a user-visible disable/fallback path.

## Verification matrix

Every milestone includes schema parity tests between Zod, Python models, JSON Schema, and cross-project fixtures; property tests for probability and graph invariants; migration/upcaster/replay fixtures; subprocess crash, malformed-output, timeout, cancellation, and restart tests; API integration tests; and golden domain workflows. CI runs type checking, unit/integration tests, builds, security audit, clean-install smoke, and explicit scans for placeholder success strings.

The browser acceptance pass follows realistic workflows and records screenshots/video for every discovered issue. High-severity issues are fixed before the slice is called human-ready. Accessibility checks include keyboard-only use, focus order, labels, landmarks, contrast, reduced motion, and narrow-screen layout. Security checks cover dependency advisories, path traversal, unsafe file import, local file permissions, secret logging, consent boundaries, and denial-of-service budgets.

## Human-ready definition

A milestone is human-ready only when a user can discover and finish its workflow, see why the system is asking or recommending something, correct bad compilation, recover from mistakes, export their data, and distinguish known facts, assumptions, defaults, forecasts, and unresolved questions. Structural validation cannot produce labels such as “healthy,” “usable,” or “calibrated.” Synthetic fixtures are labeled as demonstrations and never appear as user evidence.

## Commit and status discipline

Implementation proceeds in thin vertical commits: one contract or migration, one behavior, its tests, then documentation. The repository stays buildable at commit boundaries. This plan is updated when a milestone changes status, when evidence invalidates an assumption, or when a deferral becomes necessary; unchecked aspiration is never marked complete to improve apparent progress.

## Third implementation campaign: universal planning suite

The 2026-07-18 re-audit returns to the original explicit intent: Omnplanning must help a person plan literally any legitimate desired outcome, use the full family of backwards-planning and decision methods where they fit, produce domain-specific actions rather than generic plan language, and remain a living operating system after the first plan is approved. The existing M0-M7 release is a strong single-case foundation; the next frontier is multi-case, multi-method, portfolio-aware planning with broader domain workflows and agent-grade interfaces.

This campaign is open. Universality means that every legitimate planning problem can be represented, decomposed, constrained, compared, monitored, or rejected with a useful explanation. It does not mean the software can guarantee any goal, infer missing reality, or safely automate decisions that require professional authority or real-world evidence.

### Exhaustive planning capability map

| Axis | Planning families the architecture must represent |
| --- | --- |
| Intent | achieve, avoid, maintain, recover, decide, explore, learn, create, coordinate, transform, optimize, prepare/contingency, allocate, schedule, negotiate, monitor, exit |
| Goal shape | binary outcome, threshold/range, continuous improvement, multi-objective, recurring maintenance, deadline, open-ended direction, portfolio/program, sequential milestones, state trajectory, bounded experiment, policy/control problem |
| Structure | backward chaining, forward progression, hierarchical task network, AND/OR prerequisite graph, partial-order/plan-space plan, critical path/PERT, resource-constrained schedule, temporal constraints, state transition system, scenario/decision tree, workflow/process, checklist/runbook, program/portfolio graph |
| Search/solve | deterministic propagation, topological scheduling, constraint satisfaction, dynamic programming, shortest/A-star/beam search, branch-and-bound, knapsack/allocation, Pareto search, local improvement, Monte Carlo tree search when justified, simulation optimization, robust/minimax search |
| Uncertainty | deterministic, interval/credal, stochastic duration/cost/outcome, unknown dependencies, model disagreement, scenario uncertainty, preference uncertainty, execution/adherence risk, external shock, adversarial/stress case |
| Decision | feasibility, dominance, expected utility, Pareto frontier, regret/minimax, chance/CVaR constraints, robust satisficing, reversibility/real options, value of information, experiment selection, route switch/stop-loss, portfolio/resource allocation |
| Execution | projects, milestones, tasks, habits/routines, dependencies, resources, calendars, queues, work-in-progress, delegation/ownership, evidence gates, approvals, blockers, monitoring, review cadence, replanning, version/undo |
| Scale | one action, one case, multi-route case, program with subgoals, portfolio of cases, organization/team plan, recurring operating cadence, shared advisor review |
| Human workflow | interview, import context, compile/correct, generate alternatives, compare, simulate, approve, schedule, execute, record evidence, review, replan, resolve, learn, export/share, archive/delete |
| Domain | finance/debt, business/launch, projects/operations, learning/education, professional transition, creative production, personal self-management, health guardrails, relationships/user-side decisions, household/logistics, events/travel, research, civic/community projects, emergency preparation, and user-defined domains |

### Safety and reality boundary

- Plans may organize high-stakes medical, legal, financial, safety, employment, credit, or regulated decisions only as bounded decision support with clear escalation/professional-review gates. The system cannot invent expertise or authorization.
- Illegal activity, harm optimization, manipulation, surveillance, discrimination, private-third-party sensitive inference, and plans that evade consent or safeguards remain blocked.
- Missing facts remain unknown. Domain templates provide questions, structures, and candidate mechanisms, never fabricated evidence, probabilities, deadlines, or success claims.
- Automated route choice or action is limited to explicit user-approved policies, reversible local mutations, and declared constraints. Irreversible real-world execution always requires the responsible human or authorized system.
- Advanced algorithms must beat or usefully complement a transparent baseline on the declared planning objective. Exotic math is removed or left unavailable when it adds ceremony without real decision value.

### M8 — Planning-method and decomposition engine

Define versioned method contracts that separate problem representation, algorithm applicability, result semantics, diagnostics, and guarantees. Implement transparent deterministic foundations first: backward goal regression from required end states; hierarchical task-network decomposition with declared methods and preconditions; AND/OR prerequisite and alternative graphs; partial-order/plan-space threat detection; critical path, slack, earliest/latest start, and PERT estimates; temporal and resource constraint propagation; state-machine reachability; and bounded A*/beam search over explicit actions and heuristics.

Methods compose instead of voting blindly. Backward regression proposes required states, HTN expands domain methods, the graph checker proves structural consistency, the scheduler assigns feasible time, and decision analysis compares surviving routes. An LLM may propose actions/methods but cannot mark preconditions satisfied or generate hidden costs/probabilities.

Exit gate: analytic fixtures match known HTN, AND/OR, partial-order, critical-path, temporal, reachability, and shortest-plan solutions; cycles, unsupported preconditions, resource infeasibility, and search-budget exhaustion produce actionable diagnostics; users can choose/compare methods and see exactly what each added to the approved graph.

### M9 — Programs, portfolios, and cross-case reality

Add a `PlanningPortfolio`/`ProgramWorld` above cases: goal hierarchy, shared outcomes, case membership, cross-case dependencies, exclusions, resource pools, budgets, owners, strategic priorities, deadlines, cadence, and portfolio versions. Existing case worlds remain independently replayable; portfolio events reference cases by stable id and never mutate them silently.

Implement deterministic portfolio feasibility, resource-conflict detection, precedence across cases, multi-budget allocation, weighted and lexicographic priorities, Pareto frontiers, bounded knapsack/selection, minimum-commitment and diversity constraints, opportunity-cost reporting, and a recommended focus set with reversal conditions. Probabilities remain in Omndiction forecasts; portfolio weights are decision/resource allocations, never forecasts.

Exit gate: a user can create several goals, group them into a program, express shared capacity/money/deadlines and exclusions, detect conflicts, compare feasible portfolios, approve a focus set, see a cross-case calendar and next-actions queue, and replan one case without corrupting portfolio history. Golden workflows cover debt payoff plus business launch, career transition plus skill acquisition, and a creative portfolio with shared weekly capacity.

### M10 — Stochastic, robust, and adaptive planning

Integrate Omndiction's general stochastic graph and reference-class outputs when available, then add planning-native uncertainty methods: PERT/Monte Carlo schedule risk with explicit duration/correlation assumptions; scenario trees; robust and chance-constrained scheduling; finite-state viability/reachability; minimax regret and robust satisficing; real-options/reversibility analysis; value of information and sequential evidence plans; and route-switch policies tied to observable triggers. Finite MDP/POMDP or bandit methods are allowed only when states, actions, transitions, observations, repeated feedback, and objective are explicitly declared.

Every adaptive proposal distinguishes belief updates, observed state changes, decision-policy weights, and resource allocations. No automatic evidence strength, LLM confidence, or heuristic score becomes a probability or likelihood.

Exit gate: fixed-seed scenarios reproduce; zero-variance models agree with deterministic schedules; correlation and ambiguity sensitivities are visible; hard safety/viability constraints dominate expected value; VOI recommends only evidence capable of changing a decision after cost/delay/risk; policy updates remain previewed, approved, replayable, and reversible where physically possible.

### M11 — Domain planning packs

Build packs as ontology/decomposition/interview/validation recipes over shared methods. Priority packs are debt payoff and financial recovery, business launch/validation, project delivery, professional transition, skill acquisition, creative production, personal routines/maintenance, health/energy guardrails, household/event logistics, research and writing, relationship/user-side decisions, and emergency/contingency preparation. Templates ask domain-specific questions and generate domain-specific work; “Pay off my debt in a year” must produce creditor/balance/rate/minimum-payment/cashflow/refinance/negotiation/emergency-buffer branches rather than generic milestones.

Each pack contains outcome contracts, current-reality fields, decomposition methods, common constraints/resources, evidence sources, risks, stop-losses, monitoring metrics, safe escalation rules, example routes, and golden/adversarial cases. Pack defaults are labeled and removable. Cross-pack composition is required: a career transition may combine skill, finance, health-capacity, and portfolio constraints in one program.

Exit gate: every pack completes interview → compile → route generation → compare → approve → execute → evidence → replan in browser and CLI; expert-sensitive packs surface review gates; synthetic examples are labeled; no pack's generic defaults survive as user facts without confirmation.

### M12 — Unified operator cockpit and visual modeling

Extend the fieldbook into three scales: case cockpit, program/portfolio cockpit, and review cockpit. Add global search/command palette, recent/pinned cases, goal hierarchy, portfolio frontier, cross-case resource/calendar heatmap, dependency and causal graph views, scenario/decision trees, timeline/Gantt and critical-path overlays, risk/evidence matrices, forecast/calibration views, method provenance, and a unified inbox for approvals, evidence, tripwires, reinterviews, blocked tasks, and forecast resolutions.

Editing is direct but ledger-backed: users can create/link/reorder nodes, change constraints and resources, compare versions, undo through restore, and preview downstream effects. Visualizations must remain accessible through equivalent tables/text, fit 390px screens, support keyboard navigation and reduced motion, and avoid decorative complexity that obscures planning state.

Exit gate: production dogfooding completes the original debt-payoff use case plus at least five other domain packs and a three-case portfolio without CLI/source edits; every graph/chart has a text equivalent; reload, narrow-screen, keyboard, screen-reader labels, version restore, cancellation, empty/partial/error states, and exports pass with no open high/medium issue.

### M13 — Agent-grade CLI, local API, and automation

Complete the in-tree CLI ergonomics pass. Add `list`, `show`, `status`, `doctor`, `capabilities --json`, `robot-docs guide`, `triage`, interview/compile/route/evidence/task/monitor/replan/portfolio verbs, stable JSON envelopes, documented exit codes, typo/alias recovery with exact corrected commands, `--dry-run` for mutations, deterministic ordering, `SOURCE_DATE_EPOCH`, `NO_COLOR`/CI/non-TTY behavior, shell completions, and schema-pinned regression tests. Bare invocation shows useful help and never launches an interactive surface.

Version the loopback HTTP API and generated OpenAPI after the command/service contract stabilizes. Provide idempotent bulk/NDJSON operations, pagination/filtering, import/export bundles, and a small typed SDK. CLI, API, web, and engine capabilities must have parity or explicit documented reasons for divergence.

Exit gate: fresh agents complete create → interview → compile → compare → approve → execute → evidence → replan → portfolio → export with discoverable commands and no external docs; stdout/stderr, exit codes, typo recovery, determinism, non-TTY behavior, dangerous-op gates, and clean-package behavior are regression-pinned.

### M14 — Evidence connectors, collaboration, and execution interoperability

Add local/user-authorized connectors in evidence order: files/folders with watch and deduplication, calendar, generic task CSV/JSON, finance CSV, analytics exports, Git/issues, and user-supplied HTTP/webhooks. Every connector previews scope, fields, redaction, cadence, provenance, deletions, and remote transfer before activation. Connectors append proposals; they never silently approve evidence or mutate plans.

Add advisor/team collaboration through portable comment/annotation/review bundles first, then optional local-network or hosted sync only after identity, authorization, conflict resolution, encryption, retention, audit, and offline semantics are designed. Ownership, approval authority, and delegated task status are explicit.

Exit gate: connector replay and duplicate handling are deterministic, revoked connectors stop cleanly, conflicts never overwrite history, and collaboration dogfood proves comment → proposal → authorized approval without leaking private case fields.

### M15 — Advanced research kernels and generation

Individually promote anytime-valid monitoring, sheaf/multi-view consistency, optimal-transport route generation, formal causal planning, max-plus scheduling, online portfolio optimization, morphological/cross-impact scenarios, MCTS, evolutionary search, simulation optimization, and learned heuristics only when each has a typed contract, simple baseline, committed benchmark, human interpretation, removal criterion, and applicable real or synthetic truth case. Generated routes are candidates until preconditions, causal semantics, constraints, and evidence pass.

Exit gate: every promoted kernel demonstrates a declared improvement or complementary use, refuses invalid inputs, exposes budget/convergence, and cannot bypass validation, safety, user approval, or probability semantics. Kernels that do not change a real decision or improve a measurable planning objective remain unavailable.

### M16 — Operations, privacy, plugins, and release

Implement durable bounded compute jobs with persisted lifecycle, restart recovery, replayable progress/backpressure, cancellation, ownership, and partial-result approval; encrypted-at-rest option; secure credentials only for promoted connectors/providers; retention policies; full workspace repair; plugin manifests and capability negotiation; performance budgets; structured logs/traces; deterministic builds; signed/versioned bundles; and supported-platform installation/update paths.

Release acceptance expands to storage/contract upgrades from every version, crash and interrupted-write recovery, fuzz/property tests, dependency/license/SBOM review, load and large-world benchmarks, accessibility, backup/delete/restore, cross-project parity, CLI agent simulations, and production browser dogfood across representative domains and portfolios.

### Documentation and code-quality contract

- Every public type, function, class, command, endpoint, schema field, planning method, and domain-pack recipe must be documented. Algorithm documentation states the problem class, inputs/outputs, semantics, assumptions, guarantees/approximations, complexity, determinism/seed behavior, failure modes, and a minimal example.
- New TypeScript exports require JSDoc when the contract is not self-evident; new Python public symbols require docstrings; non-obvious private algorithms carry rationale comments. Generated JSON Schema/OpenAPI/CLI help and web language are parity-tested against the contracts.
- Tests verify planning meaning rather than structural presence: known optimal plans, infeasible worlds, preference reversals, conservation/resource invariants, replay/idempotency, and refusal cases. Every advanced method ships with a simpler baseline.
- The release gate scans for undocumented public symbols, semantic placeholders, stale generated contracts/examples, nondeterministic output, and capability claims without working user paths.

### Campaign order and current status

| Order | Workstream | Status on 2026-07-18 |
| --- | --- | --- |
| 1 | M8 planning-method engine | **In progress; seven deterministic foundations ship through CLI, API, and web** |
| 2 | M9 programs/portfolios | **Open — highest-leverage new user scale** |
| 3 | M11 first domain packs, beginning with debt payoff | **Open; vertical slices may ship with M8/M9** |
| 4 | M12 unified cockpit | **Open; browser slices ship with each capability** |
| 5 | M13 CLI/API ergonomics | **In progress; formal CLI pass complete for the current command surface** |
| 6 | M10 stochastic/adaptive planning | **Open, synchronized with Omndiction M9-M14** |
| 7 | M14 connectors/collaboration | **Open, privacy and authority gated** |
| 8 | M15 research kernels | **Open, promoted individually** |
| 9 | M16 operations/plugins/release | **Open, continuous hardening plus final closure** |

M11 implementation progress on 2026-07-18: commits `bf80197`, `66266f2`, and `c640cf6` deliver the first debt-payoff vertical slice. A strict versioned contract models statement-derived balances, APRs, minimums, rate and delinquency status, monthly budget, emergency-buffer gap, income stability, horizon, provenance, and assumptions. The deterministic cents-based simulator compares avalanche, snowball, and buffer-then-avalanche routes; preserves minimums, rolls released payments forward, reports monthly schedules, payoff dates, total interest, horizon infeasibility, and the monthly budget required to meet the horizon. It adds statement/evidence checklists, dependency-ordered actions, change tripwires, and qualified-review gates for delinquency, collections, legal, tax, insolvency, secured-debt, refinance, or settlement issues. The source and clean-package CLI emit compact summaries by default with opt-in schedules; the local web GUI provides a responsive labeled form, comparison cards, action plan, guardrails, and JSON export. Analytic, strategy, infeasibility, buffer, escalation, API non-mutation, and browser tests pass. M11 remains **in progress** until the pack compiles an approved projection into the case task/route ledger and completes evidence/replan dogfood; the remaining domain packs are open.

M8 implementation progress on 2026-07-18: commits `0da1355`, `3ab26ff`, `d75ec4b`, and `e0218a7` add a versioned multi-method contract plus exact or bounded implementations for STRIPS-like backwards goal regression with A*/beam budgets, declared HTN decomposition, acyclic minimum-cost AND/OR evaluation, PERT/CPM earliest/latest/slack and critical paths, partial-order causal-link validation and delete-threat detection, exact simple temporal networks, and uniform-cost finite-state reachability. Each result carries status, guarantee, semantics, diagnostics, explicit graph additions, and a frozen request hash; methods compose in order instead of voting. Analytic and adversarial tests cover known minimum plans, impossible goals, budget exhaustion, HTN precondition failure, AND/OR and dependency cycles, PERT/slack values, plan-space threats, negative temporal cycles, and lowest-cost state paths. A labeled seven-method example runs from source and clean-package CLI; the API and responsive Methods workspace require explicit review and never mutate a case. M8 remains **in progress** until HTN alternative backtracking, richer action/state features, method-output-to-route-plan preview/approval, critical-path overlays on live tasks, and production browser dogfood close the full exit gate. Existing hard-resource scheduling remains the transparent baseline and is not duplicated inside this contract.

M13 implementation progress on 2026-07-18: commits `6a1c98b`, `e3bc863`, `3ca1f29`, `c8e021e`, and `b6d8eef` complete the formal ergonomics pass for the current CLI. The installed command now publishes a versioned capability/locality/mutation/output/exit/safety document, paste-ready robot guide, live JSON Schemas, and shell completions; shows useful help on bare invocation; suggests close command names; returns structured validation/runtime errors with repair hints and usage exit 2; diagnoses Node, existing SQLite, and the local engine without creating storage; lists and bounds case views; combines alerts, blockers, evidence review, reinterviews, next actions, routes, assumptions, and escalation boundaries in `status`; ranks workspace attention in `triage`; and previews case creation without opening SQLite. Mutations return JSON receipts, documentation ships in the tarball, and clean-install acceptance exercises discovery, schema access, dry-run non-mutation, triage, debt/method computation, and production web startup. The strict audit records 22 current command surfaces, 14 applied recommendations, two fresh-eyes rounds, no regression, and no scored surface below the polish bar. M13 remains **in progress** because interview/compile/route/evidence/task/monitor/replan/portfolio command parity, API versioning/OpenAPI, pagination/bulk operations, SDK generation, and `SOURCE_DATE_EPOCH` coverage await the corresponding stabilized application services.

Work remains in granular vertical commits, with the authoritative plan updated as evidence changes status. The campaign terminates only after fresh-eyes review, full release verification, agent CLI simulations, and production dogfooding converge, and every remaining improvement is explicitly blocked by missing real data, external authority/service, unsafe use, or failure to outperform a simpler transparent method.
