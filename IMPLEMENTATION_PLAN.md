# Omnplanning v2 implementation plan

## Authority and audited state

`plan.md` is the normative product specification. This file controls build order, records what is actually present, and defines acceptance. A type, endpoint, kernel contract, or explanatory string is not an implemented capability unless a realistic user path invokes working behavior and tests prove its semantics.

Audited starting state on 2026-07-17:

- `/home/travis/Projects/Omnplanning_wplanbranch` is the canonical v2 repository. It has the right semantic foundation—typed `PlanningWorld`, separate probability/choice/allocation fields, a TypeScript/Python envelope, SQLite tables, exports, and privacy declarations—but is only a Phase 0 scaffold.
- `/home/travis/Projects/Omnplanning` is a broad non-git prototype. Its UI and report ideas are migration input, while its heuristic route assignment, normalized route “probabilities,” automatic evidence deltas, self-audit status, and report proliferation are explicitly non-authoritative.
- Current v2 simulation is synthetic, solve/replan aliases scoring, interview and SSE responses are fixed, evidence writes only an audit record, idempotency keys are not enforced, replay/upcasting is absent, template graphs leak sample references, and there is no browser UI. Those endpoints must become real or return a typed `capability_unavailable` response until implemented.
- The full product remains aspirational. The immediate target is one trustworthy end-to-end loop for a 90-day solo service-business launch, integrated with Omndiction’s financial-runway slice.

## Progress and decisions

Status on 2026-07-17 after closing the selective prototype-migration milestone:

- M0’s recoverable foundation is complete across `d51cc6c`, `e524f20`, and `94a2a57`: ordered migrations independent of the working directory, foreign keys and WAL, event upcasting and replay, projection rebuild, snapshot validation, restore-as-history, idempotent API mutations, isolated sparse templates, truthful engine capabilities, and typed failure behavior. Production asset packaging and startup regression coverage were added in `f2a7b16` after dogfooding found a missing-migrations release defect.
- M1’s deterministic manual path is complete in `013dd6b`: persisted adaptive interviews, nine required high-impact questions, optional follow-ups, answer validation and contradiction checks, sensitive-domain boundaries, preview-only compilation, and explicit approval. Provider-neutral AI wording and compilation remain optional and unimplemented; manual operation is the supported path.
- M2 is complete across `ef0944a`, `c68fbb9`, `5caeeba`, `41d67eb`, `0fe4b0c`, `5f7fc9c`, `16b00b1`, `89c0148`, and `224d068`: forward/backward calendar solving, multi-period capacity, unavailable periods, cycle diagnostics, route-specific milestone/task/maintenance/risk/evidence/stop-loss graphs, hard-before-soft feasibility, separately typed utility/downside/regret/robustness measures, explicit max-utility/minimax-regret/maximin rules, preference-reversal diagnostics, preview/approval, replay-safe versions, and an approved-request-restoring browser worksheet. Golden tests cover all three template domains, and production dogfooding found three medium issues that were fixed and regression-verified; no high-severity findings remain.
- M3 is complete across `ef0944a`, `a4f2add`, `05bb9c8`, `caf9e00`, `416cf3c`, `7d44455`, `7e43fbb`, and `15468c7`: evidence proposals carry source identity, content hashes, file/record provenance, reliability, dependence, duplicate links, and explicit accept-no-change/reject review; bounded UTF-8 text, Markdown, CSV, and JSON parsers enforce byte, record, depth, and node budgets without accepting server paths; versioned append-only update rules can target only known facts, unresolved unknowns, route indicators, or route triggers; exact impact previews name before/after state and preserve forecast/probability invariants; approval is stale/hash guarded, idempotent, replayable, and creates one version; restore appends history; duplicate-linked evidence cannot independently apply a rule. Tasks remain evidence-gated and constrained. Production dogfooding covered manual and batch intake, all review terminal states, exact approval, reload, restore-and-return, desktop, and narrow screens; its one medium browser-validation defect was fixed and regression-verified.
- M4 is complete across `727dae7`, `21c3b26`, `2894b5e`, `4118aad`, `b3743c7`, `c8534ae`, `23bddf6`, `0ca8402`, `8f29540`, `fb850b4`, `0fad46a`, `422a696`, and `088f1a3`: byte-identical cross-project fixtures; runway and service-capacity adapters; exact contract/time-grid validation; capability negotiation, timeout/output limits, and reduced-mode errors; separate policy-conditioned forecasts; immutable input/scenario/evidence/model/policy hashes in `PlanningWorld.computationRuns`; browser scenario builders for financial runway and priority/deadline capacity; persisted run history with Monte Carlo/baseline identity, assumptions, diagnostics, evidence snapshots, calibration state, and hashes; and accepted-evidence-backed binary/continuous resolution through the Omndiction ledger with proper-score display. Production dogfooding used the real sibling runtime, resolved a forecast, survived reload, and fixed three findings with no open issue.
- M5 is complete across `630325c`, `0ff46cf`, `1b8d46b`, `a4f2add`, `05bb9c8`, `842ece6`, the M2–M4 browser commits, and `ce3ce87`, `efe52dc`, `4d4baae`, `1f3d7bd`, `c61b008`, `7ae1aed`, `97fdc5c`, `698cdb8`, `36555f4`, `3ddaaa7`, `61efa5f`, and `5be19ab`: the production fieldbook now has a unified Tasks/Dependencies/Monitoring/Reinterview loop; editable linked tripwires and stop-losses; due-date evaluation and overdue/triggered/cleared states; exact, stale-guarded reinterview answer previews; terminal answer/dismissal history; approved dependency and trace inspection; accessible nested tabs; explicit empty/loading/reduced/error states; narrow layouts; and reduced-motion behavior. Production dogfooding found one high, one medium, and one low issue; all were fixed and reverified, including monitoring-link reconciliation and execution-state preservation across replans.
- M6 is complete across `c9174a0`, `705ed3a`, `e5a682a`, `2d075a7`, `9531848`, and `2943bfb`: `PROTOTYPE_FEATURE_DISPOSITION.md` maps every prototype core module and surface to migrated, replaced, deferred, or rejected; the frozen prototype remains untouched; approved route plans now derive one source-hashed operating guide with outcome-first backwards phases, explicit five-stage commitment ladders, route playbooks, live stop-loss posture, and no inferred probability semantics; browser/API/CLI paths export Markdown, task CSV, timeline CSV, and Mermaid. Production dogfooding exercised a fresh two-route case, route switching, all four downloads, reload, keyboard navigation, 390px layout, reduced motion, no-plan failure behavior, and a monitoring trigger that moved both linked routes to exit. Its one low console issue was fixed and reverified with clean browser logs.

Implementation decisions now fixed by evidence:

- The browser workspace uses a focused fieldbook rather than migrating the prototype’s report forest. Primary navigation is limited to overview, route frontier, route planning, execution, evidence, decisions, runway, and history.
- Recent cases come from SQLite and reopen through persisted interview state; browser storage only remembers the active selection and is never the only route to preserved data.
- Financial-runway UI inputs are visibly user-entered assumptions. For an arbitrary approved horizon, monthly averages are converted to exact daily fixed flows with the conversion stated in the scenario assumptions; no calendar mismatch is silently rounded.
- Task execution is a versioned state machine, and completion requires accepted evidence. UI state cannot outrun the replayable `PlanningWorld` or treat a button click as proof.
- Cross-policy forecasts are displayed as separate conditional estimates with insufficient-history language. Omnplanning does not normalize them or convert them into a route recommendation without a separately declared decision rule.

Next implementation order is now: operations and optional intelligence, then full release acceptance. M2–M6 are closed, so the remaining work is operational depth, privacy/packaging, contract-gated advanced kernels, optional assistance, and cross-project release proof.

### Second implementation campaign closure matrix

The second campaign closes the remaining aspiration in dependency order. A row is complete only when its contracts, working user path, replay behavior, failure behavior, and acceptance tests all exist; documentation or an unavailable capability advertisement alone does not close it.

| Workstream | Status | Required implementation | Closure evidence |
| --- | --- | --- | --- |
| M2 route and schedule depth | **Complete — 2026-07-17** | Backwards milestone generation from dated outcomes; route-specific task, maintenance, risk, evidence, and stop-loss nodes; hard and soft constraints; dependency-cycle diagnostics; capacity calendars; deterministic utility, downside, regret, robustness, and explicit decision-rule comparison | Business-launch, skill-acquisition, and decision-evaluation golden worlds exercise feasible and infeasible routes. Every displayed measure carries its semantic kind, changing declared preferences can reverse a recommendation without changing forecast probabilities, and production dogfood verifies create → compare → preview → approve → reload on desktop and narrow screens. |
| M3 evidence ingestion and replanning | **Complete — 2026-07-17** | Bounded UTF-8 text, Markdown, CSV, and JSON ingestion; provenance and duplicate/dependence review; versioned update-rule contracts; typed impact previews; accept/reject/no-change review; approved plan-change commits; restore-based undo; task and evidence replay parity | Parser security/budget tests, update-rule invariant tests, stale/hash/idempotency/API/replay tests, browser workflow tests, 81-test repository verification, and production dogfooding prove that descriptive evidence cannot mutate forecast state, only declared rules can propose a traceable patch, approval creates exactly one version, terminal reviews stay visible, duplicates cannot compound changes, and restore/reload remain coherent. |
| M4 forecast lifecycle | **Complete — 2026-07-17** | Attach every Omndiction result to `PlanningWorld.computationRuns`; persist scenario, input/output, evidence, model, and policy hashes; record observations and resolve binary/numeric targets; display proper scores and scoring state; declare route decision rules; integrate service-capacity forecasts beside runway forecasts | Contract/integration/API tests prove seeded reproduction, policy separation, immutable attachment, evidence-backed resolution, proper scoring, fail-closed incompatibility, and reduced mode. Browser tests and real-runtime production dogfooding prove financial/capacity inputs, model-distinguished history, frozen provenance inspection, early binary resolution, Brier display, persistence, and responsive use. |
| M5 living workspace | **Complete — 2026-07-17** | Editable monitoring/tripwires; overdue and triggered states; user-controlled reinterview; approved replan preview; route/task dependency inspection; explicit loading/empty/reduced/error states; keyboard, narrow-screen, and reduced-motion behavior | Contract/API/browser tests cover monitoring CRUD and state transitions, exact/stale reinterview approval, dismissal history, task/dependency inspection, and keyboard tabs. Production dogfooding completed create → interview → compare → approve → execute → monitor → reinterview → replan → reload without CLI edits, verified desktop/390px/reduced-motion/error states, and closed all findings. |
| M6 selective prototype migration | **Complete — 2026-07-17** | Publish a feature-disposition inventory. Reimplement backwards phases, stop-losses, commitment ladders, playbooks, dependency views, monitoring concepts, and useful exports against v2 contracts; explicitly reject heuristic route probabilities, modulo task assignment, fabricated evidence changes, generic report proliferation, and self-certified quality | The complete inventory is in `PROTOTYPE_FEATURE_DISPOSITION.md`. Operating-guide and export contract tests prove frozen-request/source-hash parity, backwards ordering, five explicit postures, infeasibility/trigger gates, and absence of inferred probability fields. API/browser tests and production dogfooding prove both route playbooks, live monitoring-to-exit behavior, four downloads, reload, keyboard, 390px, reduced motion, and clean failure behavior. The prototype was never modified. |
| M7 operations and optional intelligence | **Not started** | Contract-gated robust/viability/evidence-selection kernels; notification outbox with explicit delivery state; richer JSON/Markdown/CSV exports; backup/restore; complete case export and deletion; restrictive local permissions; provider-neutral assistant proposal boundary with preview, redaction, consent, retention metadata, validation, and deterministic fallback | Clean installation and upgrade work outside the repository directory; backup/restore round-trips; deletion is confirmed and complete; privacy and adversarial assistant tests pass; notifications never claim delivery before acknowledgment; every advanced kernel has an applicability gate and baseline. |
| Cross-cutting release | **Not started** | Zod/Python/JSON-Schema fixture parity, property tests, migration and replay fixtures, subprocess crash/malformed/timeout/cancel/restart checks, API and browser integration tests, dependency audits, path and file-ingestion security tests, clean-install packaging, and placeholder-success scans | `npm run verify` plus clean-environment and production-mode acceptance scripts pass from a clean checkout. The status ledger names any intentionally unavailable research capability and the concrete evidence required to promote it. |

Implementation order from this point is M7 operations and optional assistant → full acceptance. The complete M2–M6 planning, evidence, forecasting, living-workspace, and operating-guide loops are closed.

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

## Verification matrix

Every milestone includes schema parity tests between Zod, Python models, JSON Schema, and cross-project fixtures; property tests for probability and graph invariants; migration/upcaster/replay fixtures; subprocess crash, malformed-output, timeout, cancellation, and restart tests; API integration tests; and golden domain workflows. CI runs type checking, unit/integration tests, builds, security audit, clean-install smoke, and explicit scans for placeholder success strings.

The browser acceptance pass follows realistic workflows and records screenshots/video for every discovered issue. High-severity issues are fixed before the slice is called human-ready. Accessibility checks include keyboard-only use, focus order, labels, landmarks, contrast, reduced motion, and narrow-screen layout. Security checks cover dependency advisories, path traversal, unsafe file import, local file permissions, secret logging, consent boundaries, and denial-of-service budgets.

## Human-ready definition

A milestone is human-ready only when a user can discover and finish its workflow, see why the system is asking or recommending something, correct bad compilation, recover from mistakes, export their data, and distinguish known facts, assumptions, defaults, forecasts, and unresolved questions. Structural validation cannot produce labels such as “healthy,” “usable,” or “calibrated.” Synthetic fixtures are labeled as demonstrations and never appear as user evidence.

## Commit and status discipline

Implementation proceeds in thin vertical commits: one contract or migration, one behavior, its tests, then documentation. The repository stays buildable at commit boundaries. This plan is updated when a milestone changes status, when evidence invalidates an assumption, or when a deferral becomes necessary; unchecked aspiration is never marked complete to improve apparent progress.
