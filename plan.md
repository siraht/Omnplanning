# Omnplanning v2: AI Backwards-Planning Tool Connected to Omndiction

## Summary

Build a new local-first Omnplanning v2 that is adjacent to Omndiction, uses `/home/travis/Projects/Omndiction/pro55synthesis_v4.md` as design doctrine, and is intended to replace the current Omnplanning prototype after mining it for useful primitives.

The product is a universal backwards-planning system for serious solo operators. It starts with an AI interview workspace, compiles messy human goals into a formal planning ontology, runs deterministic and probabilistic planning methods under explicit contracts, then produces a living plan dossier plus execution dashboard.

Core intent:

- Omndiction answers: "What futures are plausible under assumptions, evidence, and actions?"
- Omnplanning answers: "Given a desired future, what paths, decisions, evidence, and adaptive actions best move me there?"
- The connection is not a hard Omndiction runtime dependency in v1. It is spec-informed: ScenarioOS concepts shape the ontology, route scoring, evidence ledger, uncertainty labels, and calibration design.
- AI is the translator/interviewer/compiler, not the sole planner. Deterministic code owns schemas, validation, scoring, simulation, ledgers, and repeatable updates.
- Probabilities are always conditional on a horizon, policy/intervention, model class, assumptions, and evidence. Route probabilities are not treated as mutually exclusive unless the scenario contract says they are.

## Architecture

Use a TypeScript app plus Python engine.

- TypeScript/React: AI interview workspace, dossier, dashboard, route portfolio, evidence ledger, decision journal, reinterview queue, API orchestration.
- Python engine: Monte Carlo simulation, constraint solving, route/risk/evidence scoring, probabilistic modeling, future causal/Omndiction integration.
- Local-first storage: SQLite first behind a repository boundary; optional local Postgres-compatible storage later. Keep immutable ledgers separate from mutable read models, with encrypted data directory support later.
- Current Omnplanning app: mine useful concepts, tests, and CLI/API ideas, then replace with v2 architecture rather than incremental refactor.

Primary system object: `PlanningWorld`.

`PlanningWorld` is not centered on only outcomes, routes, or decisions. It is a multi-view ontology. Each interface is a projection over the same model:

- Outcome-state view: desired destination, current reality, gap, preconditions, success criteria.
- Route view: alternative paths, policies, assumptions, evidence, probability assessments, utility, downside, regret.
- Decision view: decision points, options, constraints, reversibility, triggers, approvals.
- Execution view: tasks, dependencies, schedule, capacity, blockers, next actions.
- Evidence view: observations, files, metrics, provenance, confidence, missing evidence.
- Scenario view: Omndiction-informed futures, event definitions, leading indicators, resolution rules.
- Monitoring view: tripwires, reinterview prompts, drift, calibration, stop-losses.
- Dossier/dashboard view: strategic artifact plus operational control surface.

## Core Types And Interfaces

Add these public model contracts first.

- `PlanningCase`
  - id, createdAt, updatedAt, userGoal, horizon, domainTags, privacyTags, status.
- `PlanningWorld`
  - case metadata, ontology graph, compiled scenario spec, routes, tasks, decisions, evidence, ledgers, computation runs.
- `OutcomeContract`
  - target outcome, success criteria, non-goals, resolution rule, maintenance condition, minimum acceptable result.
- `CurrentReality`
  - baseline state, resources, constraints, stakeholders, known facts, unknowns, stale assumptions.
- `ProbabilityAssessment`
  - event definition, horizon, policy/intervention context, model/assumption set, evidence basis, probability or credal range, calibration status, semantics.
- `PlanGraph`
  - typed nodes: outcome, state, gap, variable, resource, constraint, action, task, milestone, route, scenario, evidence, decision, risk, metric.
  - typed edges: requires, enables, blocks, measures, updates, causes, assumes, constrains, resolves, alternatives_to.
- `RouteScenario`
  - route id, path narrative, intervention policy, outcome probability assessment under that policy, optional route-selection weight, expected utility, downside exposure, regret, robustness, value of information, leading indicators, decision triggers.
- `ScenarioSpec`
  - Omndiction-compatible planning scenario: query type, reference policy, intervention policies, variables, scenario events, resolution/scoring contract.
- `EvidenceRecord`
  - source type, observation, metric/file/task event, timestamp, provenance, affected variables/routes, strength, direction, reliability, freshness, update rule or review status.
- `DecisionRecord`
  - decision point, options, chosen option, rejected options, rationale, assumptions, trigger, reversibility, approval state.
- `ReinterviewPrompt`
  - question, reason, affected uncertainty, expected decision impact, urgency, answer schema.
- `ComputationRun`
  - method used, inputs hash, outputs, confidence, warnings, disagreement with other methods.

Public API endpoints:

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

## Implementation Plan

### 1. Mine Current Omnplanning Prototype

Read and preserve the strongest current ideas:

- Backwards phases, route scenarios, ScenarioSpec, probability summary, evidence updates, forecast, calibration, route portfolio, decision gate, commitment ladder, stop-loss, dashboard exports.
- Treat current TypeScript modules as prototype/reference, not final architecture.
- Create a migration note mapping old concepts to new `PlanningWorld` objects.
- Explicitly fix inherited probability ambiguity: normalized route-choice weights, route success probabilities, and scenario event probabilities must become separate fields.

Deliverable: `docs/omnplanning-v2-architecture.md` plus type mapping from current `PlanResult` to new ontology.

### 2. Define The Universal Planning Ontology

Implement schema-first.

- Create TypeScript Zod schemas for UI/API contracts.
- Create matching Python Pydantic models for computation engine.
- Define `PlanGraph` as the source of truth.
- Require every plan to have outcome, current reality, routes, evidence ledger, decision ledger, and monitoring contract.
- Allow sparse plans, but label missing fields as unknown rather than silently inventing facts.

Validation rules:

- Every route must map to an outcome contract.
- Every probability must declare the event being estimated, horizon, policy/intervention context, model/assumption set, evidence basis, and calibration/confidence status.
- Every task must support at least one route, risk control, evidence need, or maintenance objective.
- Every scenario must declare partitioned, overlapping, or ranked/qualitative semantics; only partitioned scenario probabilities may be normalized or summed to 1.
- Route success probabilities and route-selection weights must be stored and displayed separately.
- Every recommendation must cite the assumptions and evidence that support it.

### 3. Build AI Interview Workspace

Create two interview modes over the same ontology:

- Adaptive minimum: ask only high-impact missing questions until the plan is satisfactory enough to generate.
- Deep alignment: thorough structured interview across outcome, current state, constraints, preferences, evidence, tradeoffs, risks, and monitoring.

AI responsibilities:

- Parse goal and context.
- Identify missing high-impact fields.
- Convert answers into structured ontology updates.
- Translate qualitative scenarios into calculable variables and assumptions without fabricating numeric priors.
- Propose quantitative priors only when they are tagged as data-estimated, user-elicited, expert-elicited, or heuristic.
- Generate reinterview prompts when evidence is missing, stale, contradictory, or decision-relevant.
- Explain assumptions and uncertainty.

AI must not silently finalize probabilities, causal claims, or irreversible recommendations. It proposes; validators and computation runs formalize.

### 4. Build Planning Computation Ensemble

Run multiple methods concurrently and synthesize them into one integrated answer.

Do not average incompatible outputs into fake precision. The ensemble reconciles methods by query type, probability semantics, shared assumptions, and decision rule; disagreement is an output, not a defect to hide.

Required v1 methods:

- Route/risk/evidence scoring.
- Monte Carlo simulation for timing, capacity, downside, and outcome bands, using explicit input distributions and fixed seeds for reproducibility.
- Constraint/solver pass for schedule, dependency, capacity, and hard constraints.
- Decision analysis for expected utility, regret, reversibility, value of information.
- Symbolic graph checks for missing dependencies, unsupported tasks, unresolved blockers, circular assumptions.
- Advisory AI critique pass to identify incoherence, missing perspectives, and weak assumptions.

The final output should show:

- Integrated recommendation.
- Decision rule and tradeoff weights used.
- Method agreement/disagreement.
- Confidence status.
- Top assumptions.
- What would change the recommendation.
- Best next evidence to collect.
- Recommended plan changes requiring user approval.

### 5. Build Dossier And Dashboard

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

Dashboard views:

- Current best route.
- Next actions.
- Blockers.
- Route outcome probabilities, route-selection weights, and uncertainty labels.
- Evidence queue.
- Reinterview queue.
- Decision journal.
- Scenario/risk watchlist.
- Progress and current reality drift.
- Plan changes awaiting approval.

All views must read/write the same `PlanningWorld`.

### 6. Build Evidence Ledger And Living Updates

Support v1 evidence sources:

- Manual observations.
- Task completion events.
- Metric entries.
- Uploaded files.
- CSV/JSON imports.
- Notes and decision journal entries.

Design integration seams now:

- `EvidenceConnector` interface.
- `FileEvidenceConnector`.
- Future connectors for calendar, tasks, finance, analytics, wearables, CRM, docs.

On evidence arrival:

- Attach the evidence to affected variables/routes.
- Apply a declared likelihood/update rule when one exists; otherwise mark the evidence as review-needed instead of inventing a posterior update.
- Re-run computation ensemble.
- Produce proposed plan changes.
- Queue reinterview prompts for missing or ambiguous evidence.
- Preserve prior state, posterior state, update rule, and warnings in the immutable ledger.
- Require user approval for commits, pivots, irreversible changes, or major task rewrites.

### 7. Omndiction Integration Path

V1:

- Load Omndiction synthesis document.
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

- Omnplanning can call Omndiction as a runtime service for scenario forecasts, posterior updates, causal simulations, and calibration diagnostics.

## UX Requirements

First screen is the AI interview workspace.

- No marketing page.
- User starts by entering a desired outcome.
- The tool shows a live ontology sidebar: known, unknown, assumptions, constraints, routes, evidence needs.
- User can switch between Adaptive and Deep interview.
- After enough context, generate dossier/dashboard.
- User can continue answering questions, uploading evidence, or approving proposed replans.
- The system should remain useful as decision support in sensitive domains, while clearly labeling uncertainty, assumptions, escalation needs, and non-professional status for medical, legal, financial, safety, and similar decisions.

## Test Plan

Schema tests:

- Invalid plans fail closed.
- Sparse plans preserve unknowns.
- Route outcome probabilities require evidence basis and confidence label.
- Probability records require event definition, conditioning context, and semantics.
- Route success probability and route-selection weight cannot occupy the same field.
- Scenarios require resolution/scoring semantics.
- Overlapping scenario probabilities are not normalized as a partition.
- Evidence records require provenance and affected targets.
- Evidence records without update rules create review-needed prompts instead of posterior deltas.

Interview tests:

- Minimal interview asks only high-impact missing questions.
- Deep interview covers all ontology layers.
- Contradictory answers create clarification prompts.
- Sensitive-domain plans remain functional but label uncertainty and assumptions.

Computation tests:

- Monte Carlo outputs stable quantiles with fixed seed.
- Monte Carlo reports input distributions and sensitivity to dominant priors/assumptions.
- Solver respects hard constraints before utility ranking.
- Route scoring changes when relevant evidence with a declared update rule arrives.
- Value-of-information ranking prioritizes evidence that can change decisions.
- Method disagreement is surfaced, not hidden.
- Incompatible method outputs are not averaged into a precise-looking recommendation.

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
- A user can create a more aligned plan using Deep mode.
- The same plan can be viewed as dossier, dashboard, route portfolio, evidence ledger, decision journal, and reinterview queue.
- Evidence updates either change route beliefs through declared update rules or queue review prompts without overwriting history.
- The tool can explain why the current path is recommended and what would change it.
- The tool can explain whether displayed probabilities are outcome probabilities, event probabilities, or route-selection weights.
- Current Omnplanning functionality is either migrated, intentionally replaced, or documented as out of scope.

## Assumptions And Defaults

- Build Omnplanning v2 as a replacement-grade architecture, not an incremental patch.
- Use local-first storage by default.
- Use manual/file evidence in v1, with connector interfaces for future integrations.
- AI is a structured compiler/interviewer/critic, not the source of unchecked truth.
- Sparse evidence still produces provisional outputs, but with confidence labels and reinterview prompts.
- Replanning recommends changes; the user approves major plan updates.
- Omndiction integration begins spec-informed and becomes runtime-based later.
- Reference anchors: current Omndiction synthesis document at `/home/travis/Projects/Omndiction/pro55synthesis_v4.md`, current Omnplanning prototype at `/home/travis/Projects/Omnplanning`, and recent research pointers verified on 2026-05-13 for design context rather than direct product requirements:
  - https://arxiv.org/abs/2605.07707 - "Hierarchical Task Network Planning with LLM-Generated Heuristics" for HTN heuristic inspiration.
  - https://arxiv.org/abs/2510.18442 - "PlanU: Large Language Model Reasoning through Planning under Uncertainty" for LLM planning under stochastic environment uncertainty.
  - https://arxiv.org/abs/2603.07670 - "Memory for Autonomous LLM Agents:Mechanisms, Evaluation, and Emerging Frontiers" for evidence/memory design context.
