# Omnplanning v2: AI Backwards-Planning Tool — Spec-Aligned With Omndiction

## Summary

Build a new local-first Omnplanning v2 that is adjacent to Omndiction, uses `/home/travis/Projects/Omndiction/pro55synthesis_v4.md` as a design input, and is intended to replace the current Omnplanning prototype after mining it for useful primitives.

The product is a domain-general backwards-planning system for serious solo operators. It starts with an AI interview workspace, compiles messy human goals into a formal planning ontology, runs deterministic and probabilistic planning methods under explicit contracts, then produces a living plan dossier plus execution dashboard.

This document is the normative product specification. [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) is the authoritative execution order, audited status ledger, and release gate. The canonical v2 implementation remains in this repository while `/home/travis/Projects/Omnplanning` is preserved as migration material; no prototype probability, score, confidence, or evidence-update behavior may be carried over without assigning and validating its semantics.

For ideal-state articulation and its cross-project purpose/receipt protocol, [`docs/ISA_INTEGRATION_PLAN.md`](docs/ISA_INTEGRATION_PLAN.md) is the adopted normative extension. It owns the distinctions among desired reality, current reality, action, evidence, forecasts, decisions, and evaluation. Where older phasing text describes Omndiction as only spec-informed or defers runtime integration, the adopted ISA plan supersedes that integration boundary with an independently installable, minimum-disclosure local protocol; it does not weaken the local-first or failure-honesty requirements here.

Core intent:

- Omndiction answers: "What futures are plausible under assumptions, evidence, and actions?"
- Omnplanning answers: "Given a desired future, what paths, decisions, evidence, and adaptive actions best move me there?"
- The projects remain independently installable. When Omndiction is configured, Omnplanning uses the versioned, redacted ISA purpose-slice and immutable receipt protocol; otherwise the planning loop degrades honestly without fabricating analytical results.
- AI is the translator/interviewer/compiler, not the sole planner. Deterministic code owns schemas, validation, scoring, simulation, ledgers, and repeatable updates.
- Probabilities are always conditional on a horizon, policy/intervention, model class, assumptions, and evidence. Route outcome probabilities are conditional on different policies and are not normalized against each other; only explicit route-choice weights can form a mutually exclusive choice distribution.
- Probabilistic estimates with different estimands, horizons, assumptions, or policy contexts are not averaged or compared as if they were exchangeable. Cross-route comparison happens through a declared decision rule, not through normalization of route outcome probabilities.

## Architecture

Use a TypeScript frontend/API layer plus a Python computation engine, connected by a well-defined subprocess protocol.

- TypeScript/React: AI interview workspace, dossier, dashboard, route portfolio, evidence ledger, decision journal, reinterview queue, API orchestration.
- Python engine: Monte Carlo simulation, constraint solving, route/risk/evidence scoring, probabilistic modeling, future causal/Omndiction integration.
- Local-first storage: SQLite first behind a repository boundary; optional local Postgres-compatible storage later. Keep immutable ledgers separate from mutable read models. Implement a Phase 0/1 privacy baseline: local file permissions, explicit export paths, redaction-aware sharing, deletion semantics, and no silent cloud sync. Design encryption, retention, export, deletion, and access-control hooks from the start, and do not position sensitive-domain use as production-ready until these controls exist.
- LLM/data boundary: every AI call declares model/provider, local-vs-remote status, fields sent, redactions applied, retention/training setting, and user consent state. Uploaded files, sensitive fields, and raw evidence are not sent to a remote LLM/API unless the user explicitly approves that transfer for the case or connector. Prompt/response logs are privacy-tagged, redactable, and excluded from telemetry by default.
- Current Omnplanning app: mine useful concepts, tests, and CLI/API ideas, then replace with v2 architecture rather than incremental refactor.

### IPC And Engine Protocol

The TypeScript layer communicates with the Python engine via a structured subprocess protocol: newline-delimited JSON over stdio. It is not ad hoc HTTP and not unstructured stdin/stdout:

- TypeScript spawns a single long-lived Python process at app startup using a managed child-process wrapper.
- Phase 0/1 long-running compute is single-flight unless an explicit worker pool is added. If a second compute request arrives while one is active, the TypeScript layer queues it or returns a busy/cancel option rather than allowing hidden concurrent mutation of engine state.
- Messages are newline-delimited JSON over stdin/stdout with a `{ id, method, params, schemaVersion }` request envelope and `{ id, result, error, warnings, schemaVersion }` response envelope. Application data never travels outside this envelope.
- Stderr is reserved for engine-level diagnostics and crash traces, never for application data.
- Every request has a configurable timeout: default 30s for scoring, 120s for Monte Carlo, and 300s for a full ensemble run. On timeout, the TypeScript layer first sends a cancellation message when the engine is responsive; if cancellation fails, it kills and restarts the engine process. If the process is killed, every in-flight engine request is marked aborted/timed-out rather than silently retried or partially committed.
- Engine health check: a `ping` method returns engine version, protocol version, loaded model count, and memory usage. The TypeScript layer calls this on startup, after process restart, and on request failure when no long-running compute is occupying the single-flight engine.
- Graceful degradation: if the Python engine fails to start or repeatedly crashes, the TypeScript layer enters reduced mode. Interview, evidence logging, dossier viewing, version history, export, and manual plan editing remain functional; computation-dependent features show an engine-unavailable state with retry.
- The engine protocol is versioned. The TypeScript layer checks protocol compatibility on startup and refuses incompatible versions with clear upgrade instructions.

### Real-Time Protocol

The application uses Server-Sent Events for real-time communication between backend and frontend:

- Interview streaming: LLM responses stream token-by-token to the interview workspace.
- Computation progress: ensemble runs emit progress events such as `{ phase, method, progress, elapsed, estimatedRemaining }` so the UI can show a multi-stage progress indicator.
- Evidence arrival: when background evidence processing completes, the frontend receives an event to refresh affected views.
- Cancellation: SSE is server-to-client only, so cancellation uses the HTTP `AbortController` for the active request where available plus explicit cancel endpoints for server-side work. The user can cancel a long-running simulation or interview response without killing the app; cancellation creates a `ComputationRun`/interview event with status `cancelled` and no committed partial state unless explicitly approved.

### Schema Versioning

All persisted data carries an explicit schema version:

- Persisted payload-bearing records include `schema_version INTEGER NOT NULL` or equivalent version metadata. Pure join/lookup tables may rely on the database-level schema version in the migrations table instead of redundant row versions.
- Immutable ledger entries are never migrated in place. New schema versions add append-only event types, new columns/tables, or versioned upcasters that replay older entries into upgraded read models.
- Mutable read models, including `PlanningWorld` projections, are derived state and can be rebuilt by replaying ledger entries through versioned upcasters into the current schema.
- On app startup, the storage layer checks schema version and runs forward-only migrations before the app becomes interactive. Migrations are idempotent and tested against snapshot fixtures of every prior schema version.
- Schema version history and migration scripts live in `migrations/` with one numbered file per version.
- The export format includes schema version so imported plans can be migrated on ingest.

## Phasing

### Phase 0: Foundation

Scope: project scaffolding, core types, storage layer, engine subprocess protocol, and schema versioning.

- Mine the current Omnplanning prototype.
- Implement TypeScript Zod schemas and Python Pydantic models for the core ontology subset needed for a single-route plan.
- Implement SQLite storage with schema versioning and ledger/read-model separation.
- Implement engine subprocess protocol with health check, timeout, and graceful degradation.
- Ship no UI beyond a CLI smoke test.

### Phase 1: Core Loop

Scope: interview to compile to plan to execute to evidence to replan.

- AI interview workspace with Adaptive mode only; Deep mode is deferred to Phase 2.
- Planning computation: route/risk/evidence scoring, Monte Carlo simulation, constraint/solver pass, decision analysis, symbolic graph checks, model diagnostic pass, and AI critique pass.
- Dossier generation as a read-only strategic artifact.
- Dashboard with next actions, blockers, route outcome probabilities, route-choice weights, portfolio allocation weights, evidence queue, and reinterview queue.
- Evidence ledger with manual observations, task events, metric entries, and file uploads.
- Plan versioning with snapshot-on-approve and restore.
- Export: Markdown dossier, JSON full export, and flat task-list export.
- Initial plan templates for three high-leverage archetypes: business launch, skill acquisition, and decision evaluation.

### Phase 2: Depth

Scope: advanced interview, first mathematical kernels, richer dashboard, notifications, and spec-informed Omndiction integration.

- Deep interview mode.
- Advanced kernels 1-3: distributionally robust scoring, stochastic viability, and adaptive evidence selection.
- Decision journal and scenario/risk watchlist views.
- Notification infrastructure: on-launch digest and OS notifications for tripwires.
- Omndiction v1 integration through local config extraction.
- PDF export, calendar export, and static HTML dossier sharing.

### Phase 3: Sophistication

Scope: remaining kernels, Omndiction runtime integration, evidence connectors, and collaboration.

- Advanced kernels 4-9: online portfolio updates, anytime-valid monitoring, sheaf consistency, optimal transport route generation, formal causal identification, and max-plus scheduling.
- Omndiction v2/v3 runtime integration.
- Evidence connectors beyond manual/file sources.
- Plan sharing with comment/annotation layer for advisors.
- Encryption, retention, access-control, and redaction workflows hardened before sensitive-domain production positioning; Phase 0/1 still includes the basic privacy/data-boundary controls above.

Primary system object: `PlanningWorld`.

`PlanningWorld` is not centered on only outcomes, routes, or decisions. It is a multi-view ontology. Each interface is a projection over the same model:

- Outcome-state view: desired destination, current reality, gap, preconditions, success criteria.
- Route view: alternative paths, policies, assumptions, evidence, probability assessments, utility, downside, regret.
- Decision view: decision points, options, constraints, reversibility, triggers, approvals.
- Execution view: tasks, dependencies, schedule, capacity, blockers, next actions.
- Evidence view: observations, files, metrics, provenance, source reliability, extraction confidence, missing evidence.
- Scenario view: Omndiction-informed futures, event definitions, leading indicators, resolution rules.
- Monitoring view: tripwires, reinterview prompts, notifications/reminders, drift, calibration, stop-losses.
- Dossier/dashboard view: strategic artifact plus operational control surface.

## Core Types And Interfaces

### Versioning Note

All types below are schema-versioned. When a type definition changes, the schema version increments and a migration is added. Types marked `(ledger)` are append-only and never mutated in place. Types marked `(read-model)` are derived state rebuildable from ledger replay.

Add these public model contracts first.

Unless explicitly noted, persisted model records carry `id`, `schemaVersion`, `createdAt`, `updatedAt` where applicable, `actor/source` for writes, and provenance for externally sourced claims.

- `PlanningCase`
  - id, createdAt, updatedAt, userGoal, horizon, domainTags, privacyTags, status.
- `PlanningWorld`
  - case metadata, domain safety profile, utility preferences, ontology graph, compiled scenario spec, routes, tasks, decisions, evidence, ledgers, computation runs.
  - `(read-model)` rebuildable from ledger replay.
- `PlanVersion`
  - version id, case id, parent version id if any, createdAt, actor/source, trigger, snapshot hash, change summary, tags.
  - Every user-approved replan, manual edit, import, or restore creates a new `PlanVersion` with a full `PlanningWorld` snapshot and the ledger sequence/hash it was derived from. Restore appends a restore event and creates a new current version whose snapshot is copied from the selected prior version; it does not delete or mutate later versions.
- `OutcomeContract`
  - target outcome, success criteria, non-goals, resolution rule, maintenance condition, minimum acceptable result.
- `CurrentReality`
  - baseline state, resources, constraints, stakeholders, known facts, unknowns, stale assumptions.
- `DomainSafetyProfile`
  - sensitive domain flags, harm constraints, escalation triggers, non-professional boundary text, blocked recommendation classes.
- `ProbabilityAssessment`
  - event definition, horizon, policy/intervention context, model/assumption set, evidence basis, target estimand, value mode, numeric probability if quantified, credal range if interval-valued, qualitative/no-quantification status if unquantified, prior/source type, calibration scope, uncertainty status, semantics.
- `PlanGraph`
  - Nodes are organized into three layers with distinct semantics:
    - Strategic layer: outcome, state, gap, scenario, route.
    - Operational layer: action, task, milestone, resource, constraint.
    - Epistemic layer: evidence, decision, risk, metric, variable.
  - Edges within a layer use layer-appropriate semantics: operational edges such as requires, enables, blocks, sequence; strategic edges such as alternatives_to, resolves, targets; epistemic edges such as measures, updates, assumes, informs.
  - Cross-layer edges connect the layers, such as a task `supports` a route, evidence `affects` a variable, a decision `selects` a route, or a risk `threatens` a milestone. Cross-layer edges require both a relationship type and a strength/confidence qualifier.
  - Causal edges within or across layers require temporal direction, mechanism assumptions, evidence status, and identifiability status when used for action guidance. Operational precedence cycles are invalid unless explicitly marked as iterative loops with exit criteria; causal feedback loops require time-indexed variables.
  - Valid edge-type constraints are enforced by schema; the valid combinations are declared in a static edge-type matrix.
- `RouteScenario`
  - route id, path narrative, intervention policy, outcome probability assessment under that policy, optional route-choice weight with choice-set id, optional portfolio allocation weights keyed by resource-budget id, expected utility with declared utility function/scale, downside exposure, regret, robustness, value of information, leading indicators, decision triggers.
- `PlanTemplate`
  - template id, name, domain tags, description, archetype, pre-populated ontology skeleton, common route shapes, risk categories, evidence types, interview focus areas, customization points, version.
- `ScenarioSpec`
  - Omndiction-shaped planning scenario: query type, reference policy, intervention policies, variables, scenario events, resolution/scoring contract.
- `EvidenceRecord`
  - source type, source record id/linkage, observation, metric/file/task event, timestamp, provenance, affected variables/routes, descriptive strength/direction, reliability, freshness, extraction confidence when AI/file parsing is used, dependency/duplicate-evidence links, update rule or review status.
- `DecisionRecord`
  - decision point, options, chosen option, rejected options, rationale, assumptions, utility terms with direction/scale/transform, tradeoff weights, trigger, reversibility, approval state.
- `ReinterviewPrompt`
  - question, reason, affected uncertainty, expected decision impact, urgency, answer schema.
- `ComputationRun`
  - method used, input schema versions, inputs hash, code/model version, random seed if any, outputs, diagnostics, uncertainty status, warnings, disagreement with other methods.
  - computational budget: max wall-clock seconds, max iterations/samples, memory ceiling.
  - outcome status: completed, timed-out, crashed, cancelled, skipped.
  - partial results: if timed out or cancelled, the best result available at interruption, with an incompleteness flag. Partial results are never committed as plan changes without explicit user approval and a visible incompleteness warning.
- `MathematicalKernelContract`
  - kernel name, target question, input requirements, assumptions, output contract, guarantee/approximation status, computational budget, failure modes, citation/reference anchors.
  - retry policy: max retries, backoff, and conditions under which retry is meaningful.

Public API endpoints:

- `POST /api/cases`
- `POST /api/interview/start`
- `POST /api/interview/answer`
- `POST /api/compile`
- `POST /api/plan`
- `POST /api/evidence`
- `POST /api/replan`
- `POST /api/simulate`
- `POST /api/solve`
- `GET /api/cases/:id/dossier`
- `GET /api/cases/:id/dashboard`
- `GET /api/cases/:id/reinterview`
- `GET /api/cases/:id/ledger`

Streaming endpoints:

- `GET /api/interview/:id/stream`
- `GET /api/compute/:id/stream`
- `POST /api/interview/:id/cancel`
- `POST /api/compute/:id/cancel`

Versioning endpoints:

- `GET /api/cases/:id/versions`
- `GET /api/cases/:id/versions/:versionId`
- `POST /api/cases/:id/versions/:versionId/restore`
- `GET /api/cases/:id/version-diff?from=:v1&to=:v2`

All mutating endpoints against an existing case must carry a case id in path or body, actor/source, and idempotency key so evidence and replan writes are auditable and retry-safe. Case-creation endpoints return the case id and still require actor/source and idempotency metadata. Route definitions must avoid path shadowing; for example, `version-diff` is not nested under `versions/:versionId`.

## Implementation Plan

### 1. Mine Current Omnplanning Prototype (Phase 0)

Read and preserve the strongest current ideas:

- Backwards phases, route scenarios, ScenarioSpec, probability summary, evidence updates, forecast, calibration, route portfolio, decision gate, commitment ladder, stop-loss, dashboard exports.
- Treat current TypeScript modules as prototype/reference, not final architecture.
- Create a migration note mapping old concepts to new `PlanningWorld` objects.
- Explicitly fix inherited probability ambiguity: normalized route-choice weights, route outcome probabilities, portfolio allocation weights, and scenario event probabilities must become separate fields. Do not migrate any prototype field named generically `probability`, `score`, or `confidence` without assigning its semantics.

Deliverable: `docs/omnplanning-v2-architecture.md` plus type mapping from current `PlanResult` to new ontology.

### 2. Define The Domain-General Planning Ontology (Phase 0)

Implement schema-first.

- Create TypeScript Zod schemas for UI/API contracts.
- Create matching Python Pydantic models for computation engine.
- Define `PlanGraph` as the canonical current ontology projection/read model; immutable ledgers remain the source of truth for history, audit, and rebuild.
- Require every plan to have outcome, current reality, routes, evidence ledger, decision ledger, and monitoring contract.
- Allow sparse plans, but label missing fields as unknown rather than silently inventing facts.

Validation rules:

- Every route must map to an outcome contract.
- Every probability assessment must declare the event being estimated, target estimand, horizon, policy/intervention context, model/assumption set, evidence basis, quantification status, and calibration/uncertainty status.
- Probability value modes are mutually exclusive: a single assessment is numeric, credal-interval, or unquantified/qualitative, not a mixture.
- Numeric probabilities and credal-range bounds must be on the [0, 1] scale, and intervals must have lower bound less than or equal to upper bound.
- No numeric probability may be inferred from utility scores, evidence strength labels, route-choice weights, portfolio allocation weights, LLM confidence, or fluent explanation quality.
- Probability assessments may be compared, ranked, or combined only when their event definitions, horizons, conditioning contexts, and model classes are compatible; otherwise the UI must label the comparison as a decision-analysis comparison under different policies.
- Every task must support at least one route, risk control, evidence need, or maintenance objective.
- Every scenario must declare partitioned, overlapping, or ranked/qualitative semantics. Partitioned means mutually exclusive and collectively exhaustive. Fully quantified partitioned scenario probabilities must sum to 1 within a declared tolerance; partially quantified partitions cannot be normalized by filling gaps silently. Ranked/qualitative scenarios must never be displayed as probabilities.
- Route outcome probabilities, route-choice weights, and portfolio allocation weights must be stored and displayed separately.
- Portfolio allocation weights are resource shares, not probabilities.
- Route-choice weights must declare the mutually exclusive and collectively exhaustive choice set they range over and sum to 1 within tolerance only inside that declared set.
- Portfolio allocation weights must declare the resource budget they allocate, and sum constraints apply per resource budget rather than across unrelated resources.
- Calibration claims must state reference class, comparable-history count, resolved-outcome count, resolution rule, horizon, and policy context; otherwise the status is insufficient history.
- Causal claims must declare identifiability status, positivity/overlap assumptions where applicable, and whether the estimand is observational, interventional, or counterfactual. Non-identifiable effects can be simulated only as assumption-driven scenarios.
- Sensitive-domain cases must include a `DomainSafetyProfile` before recommendations are generated.
- Every recommendation must cite the assumptions, evidence, utility terms, tradeoff weights, and safety constraints that support it.
- Default utility or tradeoff weights must be labeled as defaults and cannot support irreversible or sensitive-domain recommendations until confirmed or replaced.
- Utility scores must declare direction, scale, and transformation before aggregation, and must never be displayed or interpreted as probabilities.
- Expected-utility comparisons require the same utility function, horizon, and transformation pipeline across compared routes unless the output explicitly says the quantities are not directly comparable.
- Independence, dependence, and correlation assumptions must be explicit whenever they materially affect scoring, simulation, or evidence updates. Silent independence defaults are disallowed.
- Evidence updates must track source dependence and duplicate derivations so the same underlying observation is not counted twice as independent evidence.

### 3. Build AI Interview Workspace (Phase 1, Phase 2)

Create the interview system with progressive capability:

- Phase 1 - Adaptive minimum: ask only high-impact missing questions until the plan passes minimum ontology and decision-quality gates. Template-seeded starts can pre-populate the ontology skeleton and focus the interview on customization points.
- Phase 2 - Deep alignment: thorough structured interview across outcome, current state, constraints, preferences, evidence, tradeoffs, risks, and monitoring.

Interview infrastructure:

- All AI responses stream via SSE. The frontend renders progressively.
- Users can navigate back to a prior interview question and revise their answer. Revisions create immutable answer-revision events and re-run affected compilation/validation. If the case already has an approved plan, the revision creates a draft `PlanVersion`; the current version pointer changes only after user approval.
- Interview state is persisted so the user can close the app mid-interview and resume later.

AI responsibilities:

- Parse goal and context.
- Identify missing high-impact fields.
- Convert answers into structured ontology updates.
- Translate qualitative scenarios into calculable variables and assumptions without fabricating numeric priors.
- Propose quantitative priors only when they are tagged as data-estimated, user-elicited, expert-elicited, or heuristic. Heuristic priors are uncalibrated defaults, must trigger sensitivity analysis, and cannot by themselves justify irreversible or sensitive-domain recommendations.
- Subjective elicitation must run basic coherence checks, and LLM confidence or fluent explanation quality must never be treated as a calibrated prior.
- Generate reinterview prompts when evidence is missing, stale, contradictory, or decision-relevant.
- Explain assumptions and uncertainty.

AI must not silently finalize probabilities, causal claims, or irreversible recommendations. It proposes; validators and computation runs formalize.

### 4. Build Planning Computation Ensemble (Phase 1+)

Run multiple methods where dependencies allow and synthesize them into one integrated answer.

Do not average incompatible outputs into fake precision. The ensemble reconciles methods by query type, probability semantics, shared assumptions, and decision rule; disagreement is an output, not a defect to hide.

Failure isolation: each method runs in its own logical error boundary inside the engine. Methods with high crash risk or heavy dependencies run in an isolated worker subprocess when available; otherwise a crash of the single Python engine is recorded as an engine-level crash and all in-flight engine requests are marked aborted. A method that raises, times out, is cancelled, or returns malformed output is recorded as failed in the `ComputationRun` with error details. The ensemble continues with remaining methods when their inputs are still valid and the engine process remains healthy. The dossier and dashboard show which methods contributed, failed, crashed the engine, timed out, cancelled, or skipped, with retry options for failed methods.

Required v1 methods:

- Route/risk/evidence scoring.
- Monte Carlo simulation for timing, capacity, downside, and outcome bands, using explicit input distributions, dependency/correlation assumptions, and recorded seeds; tests use fixed seeds for reproducibility. Monte Carlo outputs are conditional simulation summaries under declared assumptions, not empirical proof of real-world probabilities.
- Constraint/solver pass for schedule, dependency, capacity, and hard constraints.
- Decision analysis for expected utility under a declared utility function, regret, reversibility, risk constraints, multi-objective tradeoffs, decision thresholds, and value of information. The recommended action is chosen by the declared decision rule, not by maximum success probability alone.
- Symbolic graph checks for missing dependencies, unsupported tasks, unresolved blockers, circular assumptions.
- Model diagnostic pass that widens uncertainty or fails closed when inputs, assumptions, or solver/model checks are inadequate.
- Advisory AI critique pass to identify incoherence, missing perspectives, and weak assumptions.
- Advanced mathematical kernels run only when their `MathematicalKernelContract` input and assumption gates pass; otherwise they return a skipped/unsupported diagnostic instead of decorative math.

The final output should show:

- Integrated recommendation.
- Decision rule and tradeoff weights used.
- Units, normalization, and transformations for utility terms.
- Dependency, independence, and correlation assumptions used in simulation or scoring.
- Method agreement/disagreement.
- Uncertainty/calibration status.
- Top assumptions.
- Sensitivity analysis: what assumptions, evidence, thresholds, or utility weights would change the recommendation.
- Best next evidence to collect.
- Recommended plan changes requiring user approval.

### 5. Add Advanced Mathematical Kernels (Phase 2+)

These kernels are not decorative. Each one must improve a specific planning failure mode, declare when it is applicable, and produce outputs that the dossier/dashboard can explain. They are split into delivery tiers based on how often they will fire for real solo-operator planning cases and how critical they are to the core planning loop.

#### Phase 2 Kernels

1. Distributionally robust route scoring and coherent downside risk.
   - Change: Add a route scorer that can compute nominal expected utility, coherent risk measures such as loss-side CVaR/expected shortfall at a declared tail level and sign convention, and distributionally robust lower bounds over an ambiguity set such as a Wasserstein ball around a comparable empirical scenario-sample distribution.
   - Rationale: Personal and strategic plans usually have tiny, biased samples. A route can look best under one fragile prior while failing under nearby plausible data-generating distributions. Distributionally robust optimization asks whether the route still works under the worst distribution in a declared neighborhood, while coherent risk measures avoid false comfort from averages and expose tail loss. This directly improves route selection, stop-loss design, and sensitive-domain conservatism.
   - Efficiency/guardrail: Use this first for low-dimensional route metrics and finite scenario samples where tractable convex or linear reformulations exist. Always declare the loss variable, tail level, ambiguity-radius rule, and radius sensitivity. Do not treat the heterogeneous evidence ledger itself as an IID empirical distribution. Do not describe a tail level as Bayesian credibility or calibration. If the ambiguity set is arbitrary or unsupported by evidence, return "robustness not established" rather than a fake robust score.

2. Stochastic viability and reachability for guardrails.
   - Change: Add a viability/reachability kernel pass for hard constraints such as cash runway, health limits, legal/safety boundaries, capacity ceilings, and irreversible commitments, with deterministic invariance separated from probabilistic chance constraints.
   - Rationale: Expected utility is not enough when the path to success can pass through ruin, burnout, illegal action, or unrecoverable commitment. Viability theory asks whether there exists a policy that keeps the state inside an acceptable set over time. This makes stop-losses and tripwires mathematically primary instead of after-the-fact warnings.
   - Efficiency/guardrail: Start with coarse discrete state abstractions and chance-constrained dynamic programming. Output either a deterministic feasible set, a viability probability against a declared threshold, or a skip diagnostic. If the safe set or dynamics are underspecified, output the missing state/control assumptions rather than approving a route.

3. Adaptive submodular evidence and action selection.
   - Change: Treat the evidence queue, probe tasks, and optional exploratory actions as an adaptive stochastic optimization problem under budget, time, and attention constraints.
   - Rationale: The tool should not merely list evidence gaps; it should choose the next evidence item whose expected decision impact is highest after cost, delay, and risk are considered. Adaptive submodularity gives sufficient conditions under which a greedy policy has an approximation guarantee for sequential information gathering. This is an efficient way to turn value-of-information from a slogan into a policy with a stated guarantee when the assumptions really hold.
   - Efficiency/guardrail: Use greedy/lazy-greedy selection as a guaranteed approximation only when the net marginal-value model, including cost handling or a stop option, satisfies the required monotonicity and adaptive-submodularity conditions. Otherwise label the ranking heuristic, expose the violated assumption, and do not claim an approximation bound.

#### Phase 3+ Kernels

4. Online convex optimization for route portfolio updates.
   - Change: Propose updates to decision-policy route-choice weights and portfolio allocation weights with online convex optimization or mirror-descent-style rules, with regret tracked against hindsight baselines.
   - Rationale: Living plans receive evidence over time, so re-ranking routes from scratch can overreact to noise and make execution unstable. Online convex optimization gives a disciplined middle ground: translate evidence into declared convex losses, adapt weights as those losses arrive, and track regret against the best fixed or slowly varying policy in hindsight. This improves portfolio posture, pacing, and evidence-driven adaptation when the loss model is valid.
   - Efficiency/guardrail: Use simple convex losses over normalized weights first. Keep route outcome probabilities and posterior beliefs separate from decision-policy weights, and record learning rate, projection constraints, and regret baseline. Route-choice weights are a policy/posture representation, not a hidden instruction to randomize a real-world choice unless the user has explicitly adopted a mixed policy. Do not run one OCO update across unrelated resource budgets. If route-switching costs or objectives are nonconvex/discontinuous, mark regret accounting as heuristic rather than guaranteed.

5. Anytime-valid martingale monitoring.
   - Change: Use confidence sequences, e-values, or test-martingale style monitors for repeated evidence checks, tripwires, and calibration diagnostics.
   - Rationale: A living planner will repeatedly peek at metrics and evidence. Ordinary fixed-time thresholds can become invalid under optional stopping, causing false alarms and spurious route switches. Time-uniform martingale methods keep error control valid as evidence arrives sequentially, which makes monitoring and replan triggers much less sloppy.
   - Efficiency/guardrail: Use this for recurring numeric metrics with a declared filtration/time index, sampling cadence, and null/baseline process. If data collection is too irregular, adaptively chosen in an unmodeled way, or endogenous to the plan actions being evaluated, label the monitor descriptive rather than inferential.

6. Sheaf-theoretic consistency for the multi-view ontology.
   - Change: Model the outcome, route, task, evidence, decision, and dashboard projections as local sections over a cellular sheaf, then compute consistency residuals or obstruction diagnostics when local views fail to glue into one coherent `PlanningWorld`.
   - Rationale: The plan explicitly says every interface is a projection over the same model. Applied sheaf theory is almost exactly the mathematics of local data with compatibility constraints. It can expose contradictions such as a task that is feasible in the execution view but violates a route assumption, or evidence that updates a metric in one view but not the scenario it measures. This gives a principled consistency checker beyond ad hoc graph validation.
   - Efficiency/guardrail: Start with linear/sheaf-laplacian residuals over typed fields, declared restriction maps, and unit-normalized comparable quantities, then explain the offending overlaps. Treat this as a compatibility diagnostic, not a certificate of truth, probability, or causal validity. Do not require users to understand sheaves; expose it as "view consistency diagnostics."

7. Entropic optimal transport and Schrodinger bridges for route generation.
   - Change: Add an optional route-generation kernel that treats planning as steering a distribution over current states toward a target outcome distribution under a declared transition model, control cost, entropy, and constraints.
   - Rationale: Most planning tools score hand-written routes. Entropic optimal transport and Schrodinger bridge methods can generate candidate path families by asking for a minimum-relative-entropy controlled transition from current reality to target state. This is a natural mathematical form of backwards planning under uncertainty and can reveal route families a human interview did not name.
   - Efficiency/guardrail: Use only when the state variables, endpoint distributions, and coarse transition kernel/model are declared. Generated paths are candidate routes, not evidence that the route is likely or causally effective unless the transition and intervention semantics are separately justified. Otherwise keep route generation interview-driven.

8. Formal causal identification, transportability, and proxy-confounding checks.
   - Change: Upgrade the causal gate from "declare identifiability status" to running explicit identification/transportability/proxy-confounding checklists where possible, including do-calculus/ID-style checks for interventional claims and transportability checks before importing evidence from analogous cases.
   - Rationale: Routes are interventions. Evidence from another person, domain, or historical policy is not automatically usable for this user and this policy. Formal causal identification prevents the tool from presenting correlation as action guidance, and transportability/proximal ideas help decide when imperfect proxy evidence can still inform the plan.
   - Efficiency/guardrail: Run formal checks only against an explicit causal graph or temporally unrolled structural model with recorded assumptions, positivity/overlap requirements, and available observed/proxy variables. Proxy-based checks must declare proxy roles and the rank/completeness-style assumptions they need. Most solo-operator cases will not satisfy strong causal assumptions. That is fine: the output should say "assumption-driven scenario only" and rank evidence needed to improve identification.

9. Max-plus/tropical scheduling for dependency timing.
   - Change: Represent precedence-heavy schedules with max-plus algebra/tropical semiring operations for critical path, slack, bottleneck, and delay-propagation calculations.
   - Rationale: The execution layer has project-network structure. Max-plus algebra is purpose-built for systems where completion times are maxima of predecessor completion times plus durations. It gives fast exact computations for deterministic dependency timing and clean sensitivity analysis before adding stochastic overlays.
   - Efficiency/guardrail: Use first for deterministic precedence/DAG critical-path calculations and max-plus models that actually fit synchronization-style timing. Do not use it for resource-constrained scheduling, causal probability, or belief updates. Feed its outputs into schedule-risk simulation instead of mixing time algebra with belief updates.

### 6. Build Dossier And Dashboard (Phase 1+)

Dossier sections:

- Outcome contract.
- Current reality.
- Backwards map from destination to present.
- Route portfolio.
- Scenario bundle.
- Decision gates.
- Evidence plan.
- Execution plan.
- Risk/stop-loss plan.
- Monitoring/reinterview plan.
- Calibration/resolution plan.
- Version history and change log.

Dashboard views:

- Current recommended route or portfolio posture.
- Next actions.
- Blockers.
- Route outcome probabilities, route-choice weights, portfolio allocation weights, and uncertainty labels.
- Evidence queue.
- Reinterview queue.
- Decision journal.
- Scenario/risk watchlist.
- Progress and current reality drift.
- Plan changes awaiting approval.
- Version history, diff, and restore controls.

All views must read from the same current `PlanningWorld`; edits write commands or ledger events that rebuild/update that same model. Read-only artifacts such as the dossier do not mutate state directly.

### Export And Sharing

Phase 1 exports:

- Markdown dossier as a single `.md` file.
- JSON export of the complete `PlanningWorld` with schema version, importable into another Omnplanning instance.
- Execution plan as a flat task list in CSV or JSON for external task managers.

Phase 2 exports:

- PDF dossier with formatting, charts, and route visualizations.
- Calendar export as `.ics` or direct calendar API push.
- Static HTML dossier: a self-contained read-only file suitable for sharing with advisors, mentors, or collaborators who do not have Omnplanning installed, with explicit redaction/export warnings and no active network calls by default.
- Plan diff report between two versions, exportable as Markdown or PDF.

### 7. Build Evidence Ledger And Living Updates (Phase 1+)

Support v1 evidence sources:

- Manual observations.
- Task completion events.
- Metric entries.
- Uploaded files stored locally, with extracted summaries linked back to source spans where possible.
- CSV/JSON imports.
- Notes and decision journal entries.

Design integration seams now:

- `EvidenceConnector` interface.
- `FileEvidenceConnector`.
- Future connectors for calendar, tasks, finance, analytics, wearables, CRM, docs.

On evidence arrival:

- Attach the evidence to affected variables/routes.
- Apply a declared likelihood/update rule only when its assumptions pass; otherwise mark the evidence as review-needed instead of inventing a posterior update. Deterministic state updates, such as task completion or metric replacement, are separate from Bayesian belief updates.
- Treat descriptive evidence strength/direction as prioritization metadata, not as a likelihood ratio or posterior delta unless an explicit update rule converts it. Track source dependence so copied, summarized, or re-uploaded evidence does not get counted as independent support.
- Re-run the computation ensemble when affected model state changes; otherwise update review queues and audit state without pretending the evidence changed beliefs.
- Produce proposed plan changes only when a model update, constraint violation, or explicit review finding supports them; otherwise record a no-change audit note.
- Queue reinterview prompts for missing or ambiguous evidence.
- Preserve prior state, resulting state if updated, update rule, source-dependence links, and warnings in the immutable ledger.
- Require user approval for commits, pivots, irreversible changes, or major task rewrites.

### 8. Omndiction Integration Path (Phase 2+)

V1:

- If configured and present, load the Omndiction synthesis document. If the local path is missing, continue with a bundled minimal ScenarioOS-inspired configuration and record an integration warning rather than failing the planner.
- Extract/encode ScenarioOS doctrine into local configuration:
  - scenario semantics
  - probability labels, conditioning, and partition/overlap rules
  - causal caution
  - identifiability gates before causal claims
  - evidence/update loop
  - calibration/resolution rules
  - decision metrics
- Generate Omndiction trace showing how planning artifacts map to ScenarioOS concepts.

V2:

- Shared `ScenarioSpec`, evidence ledger, forecast ledger, and scoring contracts.

V3:

- Omnplanning can call Omndiction as a runtime service for scenario forecasts, posterior updates, causal simulations, and calibration diagnostics under the same declared probability, evidence, and causal contracts.

## UX Requirements

First screen is the AI interview workspace.

- No marketing page.
- User starts by entering a desired outcome.
- The tool shows a live ontology sidebar: known, unknown, assumptions, constraints, routes, evidence needs.
- User can optionally start from a plan template that pre-populates common structure for the domain archetype. The template is a starting point, not a constraint; every pre-populated element can be overridden or removed during the interview.
- User can switch between Adaptive and Deep interview once Deep mode is available.
- After minimum ontology, safety, and decision-quality gates pass, generate dossier/dashboard.
- User can continue answering questions, uploading evidence, or approving proposed replans.
- Every approved replan or manual edit creates a plan version. The user can view version history, compare versions, and restore any prior version.
- Undo is restore-based: restoring a prior version creates a new version pointing back to the restored snapshot and does not delete later versions.
- User can export dossiers and full plan data, and can generate read-only artifacts for sharing with advisors or collaborators.
- The system can support sensitive-domain planning only as bounded decision support, while clearly labeling uncertainty, assumptions, escalation needs, blocked recommendation classes, and non-professional status for medical, legal, financial, safety, and similar decisions. Emergency, regulated, or high-risk recommendations are blocked or redirected to qualified professionals according to the `DomainSafetyProfile`.

### Notifications And Reminders

- On app launch: if tripwires have fired, reinterview prompts are pending, evidence is stale, or plan changes await approval, show a digest summary before the dashboard.
- OS notifications are optional and user-configured for high-urgency tripwire fires and overdue reinterview prompts.
- Daily/weekly digest is optional future scope: a summary of plan health, pending items, and upcoming decision points, delivered by local notification or email if configured.
- Notification preferences are per case.

## Test Plan

Performance and resilience tests:

- Engine subprocess protocol accepts only valid NDJSON envelopes, rejects malformed messages, and never sends application data on stderr.
- Engine subprocess crash during computation produces a clear error, not a hung UI. The engine restarts and the computation can be retried.
- Computation ensemble completes within declared time budget. Methods that exceed their individual timeout are cancelled or terminated and recorded as timed out without blocking the ensemble when the engine remains healthy. If the engine process is killed, all in-flight requests are marked aborted/timed-out.
- Plan version snapshot and restore round-trip correctly.
- Schema migration from every prior version to current version succeeds against fixture data without data loss.
- Export/import round-trip: JSON export of a plan can be imported into a fresh instance and produces an equivalent `PlanningWorld`.
- SSE progress streams can be cancelled through the explicit cancel endpoint, and cancelled runs do not commit partial results unless approved.
- Remote LLM calls respect privacy tags, consent state, redaction settings, and telemetry/logging exclusions.

Schema tests:

- Invalid plans fail closed.
- Sparse plans preserve unknowns.
- Route outcome probabilities require evidence basis and uncertainty/calibration label.
- Probability assessments require event definition, target estimand, conditioning context, quantification status, and semantics.
- Probability value modes are mutually exclusive.
- Numeric probabilities and credal ranges must stay within [0, 1], with valid interval ordering.
- Probability comparisons fail validation when event definitions, horizons, conditioning contexts, or model classes are incompatible unless explicitly routed through a decision-analysis comparison.
- Route success probability, route-choice weight, and portfolio allocation weight cannot occupy the same field.
- Route-choice weights require a declared mutually exclusive choice set and sum to 1 within tolerance only inside that set.
- Portfolio allocation weights require a declared resource budget and satisfy sum constraints per budget.
- Calibration claims require reference class, comparable-history count, resolved-outcome count, resolution rule, horizon, and policy context.
- Scenarios require resolution/scoring semantics.
- Quantified partitioned scenario probabilities sum to 1 within tolerance; overlapping scenario probabilities are never normalized as a partition.
- Causal-effect recommendations fail validation when identifiability status is missing.
- Proxy-confounding checks require declared proxy roles and assumptions before they can improve identifiability status.
- Sensitive-domain plans require a `DomainSafetyProfile`.
- Decision records require utility terms, direction/scale/transform, units/normalization where applicable, and user-stated or default tradeoff weights.
- Utility scores are never displayed as probabilities or aggregated before scale transformations are declared.
- Expected-utility comparisons fail when utility functions, horizons, or transformations differ without an explicit non-comparability label.
- Default tradeoff weights are labeled and cannot authorize irreversible or sensitive-domain recommendations without confirmation.
- Evidence records require provenance and affected targets.
- Evidence strength/direction fields, LLM confidence, route-choice weights, and portfolio allocation weights do not create posterior deltas unless an explicit update rule passes.
- Evidence source-dependence links prevent duplicate/copy-derived observations from being counted as independent evidence.
- Evidence records without update rules create review-needed prompts instead of posterior deltas.
- Evidence records with update rules still create review-needed prompts when update-rule assumptions fail.
- Evidence updates that do not support a model or task change create a no-change audit note.

Interview tests:

- Minimal interview asks only high-impact missing questions until minimum ontology and decision-quality gates pass.
- Deep interview covers all ontology layers.
- Contradictory answers create clarification prompts.
- Subjective probability elicitation rejects incoherent ranges, distinguishes elicited priors from calibrated probabilities, and never treats LLM confidence as calibration evidence.
- Sensitive-domain plans remain decision-support only and include uncertainty labels, assumptions, blocked recommendation classes, and escalation boundaries.

Computation tests:

- Monte Carlo outputs stable quantiles with fixed test seed and records run seeds.
- Monte Carlo reports input distributions, dependency/correlation assumptions, and sensitivity to dominant priors/assumptions, and labels outputs as conditional simulation summaries.
- Method crashes, timeouts, cancellation, and malformed outputs are recorded as failed computation runs without blocking unrelated methods.
- Solver respects hard constraints before utility ranking.
- Route scoring changes when relevant evidence with a declared update rule arrives and does not change when the evidence is only descriptive/review-needed/no-change.
- Value-of-information ranking prioritizes evidence that can change decisions after collection cost, delay, and risk are considered.
- Model diagnostics widen uncertainty or fail closed when inputs or assumptions are inadequate.
- Method disagreement is surfaced, not hidden.
- Incompatible method outputs are not averaged into a precise-looking recommendation.
- Advanced mathematical kernels skip with explicit diagnostics when their assumption gates fail.
- Robust route scoring refuses Wasserstein/DRO claims when samples are not comparable or the empirical distribution is only a heterogeneous evidence ledger.
- Robust route scoring surfaces ambiguity-radius sensitivity instead of a single unexplained robustness number.
- Viability checks flag or reject routes according to their declared deterministic hard-constraint or chance-constraint contract.
- Adaptive evidence ranking reports whether the greedy policy has a valid approximation guarantee or is only a heuristic.
- Online portfolio updates report the convex loss, learning rate, projection constraints, and regret baseline before claiming regret guarantees.
- Online portfolio updates never rewrite route outcome probabilities or posterior beliefs as if they were decision-policy weights, and do not update unrelated resource budgets in one normalized vector.
- Anytime-valid monitors preserve error-control claims under repeated checks or label themselves descriptive.
- Sheaf consistency diagnostics identify incompatible view overlaps.
- Route-generation kernels label generated paths as candidates until transition-kernel and intervention semantics justify stronger claims.

End-to-end scenarios:

- Launch a business in 90 days.
- Pay off debt by a deadline.
- Learn a skill to measurable proficiency.
- Improve health/energy with guardrails.
- Complete a creative project.
- Decide between multiple career paths.
- Plan a complex ambiguous life transition.

Acceptance criteria:

- A user can create a plan from sparse input using Adaptive mode.
- After Phase 2, a user can create a more aligned plan using Deep mode.
- The same plan can be viewed as dossier, dashboard, route portfolio, evidence ledger, decision journal, and reinterview queue.
- Evidence updates either change model state through declared update rules, queue review prompts, or record no-change audit notes without overwriting history.
- The tool can explain why the current route or portfolio posture is recommended and what would change it.
- The tool can explain whether displayed numbers are outcome probabilities, event probabilities, route-choice weights, or portfolio allocation weights.
- The tool can explain which advanced mathematical kernels ran, which skipped, what assumptions they required, and how each changed or failed to change the recommendation.
- A user can view plan version history, compare any two versions, and restore a prior version without data loss.
- A user can export the dossier as Markdown, export the full plan as JSON, and import a JSON plan into a fresh instance.
- Current Omnplanning functionality is either migrated, intentionally replaced, or documented as out of scope.

## Assumptions And Defaults

- Build Omnplanning v2 as a replacement-grade architecture, not an incremental patch.
- Use local-first storage by default.
- Use manual/file evidence in v1, with connector interfaces for future integrations.
- AI is a structured compiler/interviewer/critic, not the source of unchecked truth.
- Sparse evidence can produce provisional outputs with uncertainty labels and reinterview prompts, but the system may refuse quantification and return qualitative uncertainty when numeric estimates would be misleading.
- Advanced math is used only as contract-gated decision support; no kernel may override validation, safety, provenance, or user approval requirements.
- Replanning may recommend changes; when it does, the user approves major plan updates.
- Plan templates are optional accelerators, not constraints. They pre-populate common structure but every element is user-overridable.
- Advanced mathematical kernels 4-9 are deferred to Phase 3+. They are designed and contracted now but not implemented until the core planning loop is proven in real use.
- The Python engine is a managed subprocess, not a separate server. If it fails, the app degrades gracefully rather than becoming unusable.
- Omndiction integration begins spec-informed and becomes runtime-based later.
- Reference anchors: current Omndiction synthesis document at `/home/travis/Projects/Omndiction/pro55synthesis_v4.md`, current Omnplanning prototype at `/home/travis/Projects/Omnplanning`, and research/method anchors for design context rather than direct product requirements. Recheck source metadata before implementing each kernel, and treat preprints as inspiration until the relevant method is independently validated for this product context:
  - https://arxiv.org/abs/2605.07707 - "Hierarchical Task Network Planning with LLM-Generated Heuristics" for HTN heuristic inspiration.
  - https://arxiv.org/abs/2510.18442 - "PlanU: Large Language Model Reasoning through Planning under Uncertainty" for LLM planning under stochastic environment uncertainty.
  - https://arxiv.org/abs/2603.07670 - "Memory for Autonomous LLM Agents:Mechanisms, Evaluation, and Emerging Frontiers" for evidence/memory design context.
  - https://arxiv.org/abs/1505.05116 - Wasserstein distributionally robust optimization for finite-sample route robustness.
  - https://doi.org/10.1111/1467-9965.00068 - coherent risk measures for downside-risk axioms.
  - https://doi.org/10.21314/JOR.2000.038 - CVaR optimization for tractable tail-risk scoring.
  - https://arxiv.org/abs/1002.1140 - stochastic viability and dynamic programming for guardrail feasibility.
  - https://arxiv.org/abs/1003.3967 - adaptive submodularity for sequential evidence/action selection.
  - https://www.cs.cmu.edu/~maz/publications/techconvex.pdf - online convex programming for route portfolio updates with regret accounting.
  - https://arxiv.org/abs/1808.03204 - time-uniform martingale bounds for anytime-valid monitoring.
  - https://doi.org/10.1007/978-3-642-36104-3 - topological signal processing/applied sheaves for multi-view consistency diagnostics.
  - https://arxiv.org/abs/1412.4430 - optimal transport and Schrodinger bridges from a stochastic-control viewpoint for route generation.
  - https://proceedings.mlr.press/r0/pearl95a.html - do-calculus for formal causal action semantics.
  - https://cdn.aaai.org/AAAI/2006/AAAI06-191.pdf - ID-style identification of joint interventional distributions.
  - https://doi.org/10.1609/aaai.v26i1.8232 - transportability of causal effects across domains.
  - https://doi.org/10.1093/biomet/asy038 - proxy-variable identification for causal effects with unmeasured confounding.
  - https://doi.org/10.1007/s10626-019-00294-w - max-plus linear discrete-event systems for scheduling and synchronization.
