# ISA integration plan for Omnplanning and Omndiction

- **Status:** Implemented cross-project authority; M0–M8 complete
- **Date:** 2026-07-23
- **Last reviewed:** 2026-07-23
- **Primary owner:** Omnplanning
- **Participating runtime:** Omndiction
- **Source concept:** [LifeOS — The ISA: Ideal State Articulation](./LIFEOS%20%20The%20ISA%20%E2%80%94%20Ideal%20State%20Articulation.md)
- **Related authorities:** `../plan.md`, `../IMPLEMENTATION_PLAN.md`, and `/data/projects/Omndiction/IMPLEMENTATION_PLAN.md`

## Implementation record

This section is the append-only human progress ledger for the implementation run. Code, tests, immutable application ledgers, and Git history remain the proof of implementation; this record explains decisions, lessons, verification, and any honest frontier.

### 2026-07-23 — adoption and baseline

- **Decision:** The user explicitly adopted this plan for full implementation. It is now the controlling ISA integration specification. Existing project plans remain authoritative for capabilities outside this integration; conflicts inside this integration resolve in favor of the semantic and safety boundaries here unless a later dated decision records otherwise.
- **Historical-context check:** The private session archive returned bounded older Omnplanning/Omndiction context but no direct evidence for the exact side-chat task. Several workspace associations were unreviewed and the project-context packs disclosed lexical fallback. The live plan, linked LifeOS source, current user instruction, and repository state therefore control; archived excerpts are corroborating evidence only.
- **Workspace preservation:** `omnplanning-v2-revisions.md` and `plan_audit_fixes.diff` were pre-existing untracked user files and remain untouched. This plan and its linked LifeOS source are in scope and will be committed.
- **Baseline verification:** Omnplanning passes 321/321 tests on Node 24 after restoring its local Python engine environment. Omndiction initially passed 299/301 tests; the two failures exposed Python 3.13 `argparse` formatting drift in agent-facing typo suggestions. Commit `541e2fa` fixes the compatibility defect and the full Omndiction suite now passes 302/302 tests.
- **Environment lesson:** The repository had been relocated with stale Python virtual-environment shebangs, and the interactive `node` shim was Bun while native dependencies targeted Node 24. Verification must use the declared Node 24 runtime and repository-local virtual environments. Clean-install acceptance must prove relocation-safe setup rather than depending on these repaired development environments.
- **Next gate:** Implement the M3 local authoring, interview, audit, profiled Markdown, CLI, API, and web workflows over the canonical M2 ledger.

### 2026-07-23 — M0 complete

- **Names and doctrine:** Commit `c95b41e` ratifies every persistence-affecting v1 decision. Commits `5fad316` (Omnplanning) and `55ee66a` (Omndiction) align the older product/implementation authorities with the adopted ownership, semantic, privacy, degradation, and independent-installability boundaries.
- **Executable cross-project contracts:** Omnplanning commits `0d4f36f` and `a56c1c2` define the strict purpose-slice and receipt mirrors, canonical wire hashing, producer-owned JSON Schemas, fixtures, and AJV/Zod freshness gates. Omndiction commits `466fad8` and `de26195` add native immutable Pydantic validation, public contract/OpenAPI/SDK exposure, producer-owned receipt generation, and byte-identical mirrors. Unknown semantic fields, invalid chronology/capability binding, causal outputs without identification provenance, and incomplete actionable results without an anytime certificate fail closed.
- **Storage spike:** Commit `e4ce8fc` proves normalized immutable revisions, structural sharing, deterministic semantic-root hashing, ordered projection rebuild, and indexed bounded reverse-trace lookup on the medium corpus of 10,000 criteria and 100,000 traces. Seven disclosed warm runs on the development host produced 218.24 ms total p95 and 0.055 ms indexed-query p95, inside the ratified 2,000 ms and 200 ms gates. `benchmarks/isa-m0-storage-spike.json` records the environment, every run, proofs, budgets, and the honest limitation that M2 must repeat the result through SQLite.
- **Hashing lesson:** Content identity binds the validated raw wire document. Parsing an ISO timestamp into language-native datetime objects can normalize `.000Z` to `Z`; hashing a parser's reserialization caused cross-language drift. Both runtimes now validate first but hash the original canonical wire representation, preserving the ratified no-implicit-timestamp-normalization rule.
- **Verification:** Omnplanning passes contract generation, TypeScript/web type checks, and 336/336 tests across 66 files. Omndiction passes schema freshness, Ruff, strict MyPy across 49 source files, and its complete test suite. The cross-repository tests validate both fixtures through Zod, AJV, and Pydantic and compare all producer/consumer artifacts byte-for-byte.
- **M0 exit judgment:** Complete. Reviewers have separate typed fields for intent criteria, decisions, analysis roles, result completeness, resolution/scoring, and criterion evaluation; all persistence decisions are frozen; cross-project fixtures agree; and the scale spike proves the selected storage/index design. The representative business forecast fixture is intentionally only a contract fixture—M1 must add the required software, physical-operations, research-decision, and life-direction analytic ISA fixtures before its exit.

### 2026-07-23 — M1 complete

- **Core model and rule semantics:** Commits `4976150`, `32f28b3`, and `2635f1b` implement the bounded `isa-applicability/1` AST, explicit four-state applicability, non-vacuous composition receipts, and immutable revisions for principal intent, problem, vision, goal, criteria, verification, fog, stakeholders, tensions, principles, constraints, out-of-scope declarations, assumptions, measurements, traces, learning, current-state snapshots, evaluations, gaps, and approved manifests. Validators reject malformed atomicity, unreviewed anchors, missing authority, hierarchy/dependency cycles, unsafe guardrail bypass, mixed-tier composition, missing measurement/policy bindings, uncovered load-bearing intent, and orphaned traces with stable diagnostic codes and repair guidance.
- **Pure aggregate operations:** Commits `19e6544` and `f27407f` provide caller-controlled typed identity allocation and replay-pure create, normalize, component-hash, semantic-root, manifest-envelope, finalize, structural diff, validate, and audit functions. Component semantics exclude provenance; approval envelopes include it. Cross-revision hashes are resolved before final canonical ordering, so one rehash pass reaches a deterministic fixed point.
- **Public contracts and examples:** Commit `a2c0504` publishes generated Draft 2020-12 schemas for the complete public ISA artifact/bundle and every criterion, verification, stakeholder, fog, assumption, measurement, trace, current-state, evaluation, gap, and learning contract. Deterministic current-state, evaluation, gap, learning, and full-bundle examples pass both authoritative Zod parsing and independent AJV validation. The tests prove that changing-reality fields cannot be smuggled into the approved ideal-state artifact and that projections bind exact immutable inputs.
- **Analytic dogfood:** Commit `dc9bc7c` generates checked-in, reproducible software-suite, cold-plunge physical-operations, leakage-safe research-decision, and long-horizon life-direction fixtures. They exercise required/target/stretch tiers, conditional buy-versus-DIY routes, an independently protected recurring sanitation bridge, statistical protocol provenance, lived-experience self-authority, affected-person consent, and accepted residual uncertainty. Applicability plus `any` composition resolves the selected alternative while an inactive sibling cannot erase the shared guardrail.
- **Lessons:** Canonical ordering cannot depend on stale component hashes; revision collections must be re-normalized after policy and trace bindings receive their resolved endpoint hashes. Tests and callers must select normalized records by stable semantic identity, never array position. Generated JSON Schema protects structural interchange, while cross-record semantic validation remains an explicit runtime step and must not be implied by schema acceptance alone.
- **Verification:** Schema and fixture freshness checks pass, server and web TypeScript checks pass, and the complete Omnplanning suite passes 366/366 tests across 71 files on the declared Node 24 runtime. Commit `f02e390` gives the high-interaction life-direction authoring scenario the same explicit test budget as its sibling after full-suite contention revealed a false five-second timeout; isolated behavior remained correct.
- **M1 exit judgment:** Complete. All four required analytic domains validate and rehash identically; invalid compound, unanchored, circular, authority-free, and statistically underspecified artifacts fail with repairs; conditional alternatives, recurring bridge guardrails, and separate minimum/target/stretch semantics resolve without enum workarounds; and aggregate creation, normalization, hashing, diff, and audit are deterministic and non-mutating.

### 2026-07-23 — M2 complete

- **Normalized immutable ledger:** Commit `1bdbe01` adds ordered migration `007_isa_ledger.sql` and the SQLite authority for artifact lineages, immutable component revisions, candidate/approved manifests, exact manifest selections, semantic events, reverse traces, criterion ancestry, current-state snapshots, criterion evaluations, gaps, learning, and migration receipts. Candidate creation binds an exact approved base; approval binds the base, candidate semantic/envelope hashes, complete impact preview, disclosure summary, and expiry in one approval hash.
- **Atomicity and concurrency:** Candidate creation rechecks its base inside the write transaction (`8bf3ec0`); approval rechecks status and the complete base identity under the transaction, updates lifecycle projection, appends the approval event, and rebuilds indexed projections atomically. An injected failure after all writes but before commit leaves the candidate active, no approved base, and no partial projection. Independent candidates may coexist, but a later approval cannot overwrite an intervening browser/CLI/agent approval: it receives a deterministic three-way receipt naming base/current identities, both change sets, and entity-level collisions. Immutable revision-ID reuse with changed content fails closed.
- **Replay, restore, and hierarchy:** Commit `69e4819` proves deterministic projection replay, including an explicit v1-to-v2 approval-event upcast. Restoring historical semantics creates a new candidate and consumes a new version only after explicit approval; it never rewinds the ledger. Atomic reparent dogfood moves a conditional route criterion to exactly one new parent and rebuilds its ancestor closure in the same transaction, with the approved projection containing neither a zero-parent nor two-parent intermediate state.
- **Assessment history:** Commit `434d429` adds content-derived seals and append-only persistence for current-state snapshots, criterion evaluations, gaps, and learning. Writes verify approved semantic roots/versions, criterion and policy component hashes, assumption/measurement membership, snapshot/evaluation references, supersession scope, and idempotency. Accepted evidence or a new judgment appends; it never mutates the prior record.
- **Migration and lifecycle parity:** Commit `b0ed2a7` provides a preview-first pre-ISA compiler. It preserves every legacy success criterion, minimum, maintenance guardrail, constraint, non-goal, stakeholder label, stale assumption, and unknown with a field-level hashed receipt; emits current reality separately; refuses unreviewed intent or a changed source snapshot; and leaves the legacy world byte-equivalent. Commits `e56d196` and `62355c8` seal complete artifact histories, include them in atomic workspace backup v1.2, validate every nested hash during import, rebuild derived projections, retain v1.0/1.1 compatibility, and report/delete every ISA-owned record plus only that artifact's newly unreferenced components.
- **SQLite scale proof:** Commit `d281348` repeats the medium scale experiment through the real migrated schema. The checked Node 24 run stores 10,000 component revisions selected by two manifests and rebuilds 100,000 trace rows in 200.94 ms; indexed reverse lookup is 0.047 ms p95; the full run is 1,732.09 ms. Structural sharing, deterministic projection hashing, and the `idx_isa_trace_reverse` query plan are proven inside the ratified 2,000/2,000/200 ms budgets. The recorded limitation is that this run uses in-memory SQLite to remove filesystem variance; M8 repeats persistent-host rehearsal.
- **Lessons:** Candidate concurrency is a lifecycle/provenance concern even when semantic roots happen to agree, so comparisons use the complete base identity. Derived projections are disposable and replayable; normative manifests, events, evaluations, and receipts are not. Migration cannot honestly turn arbitrary legacy prose into proven atomic criteria, so the original fields and warnings remain inspectable and approval requires explicit intent review. Garbage collection must be scoped to the explicitly deleted artifact rather than sweeping unrelated unreachable revisions.
- **Verification:** Migration upgrades pass from every historical schema version. Schema/fixture freshness and server/web type checks pass. The complete Omnplanning suite passes 378/378 tests across 75 files on Node 24, including interruption, concurrency, event upcast, restore, reparenting, archive tamper, workspace backup, deletion, migration, assessment-ledger, and SQLite-scale acceptance.
- **M2 exit judgment:** Complete. A pre-ISA fixture upgrades without loss or dual writes; replay is hash-identical; interrupted approval is atomic; concurrent candidates cannot overwrite or reuse identity; reparenting produces exactly the intended parent and closure; and standalone plus workspace archive/restore/deletion cover every M2 record class.

### 2026-07-23 — M3 complete

- **Governed authoring and audits:** Commit `0ea3856` adds the deterministic, non-persistent authoring compiler and `4007cd7` exposes its safe application lifecycle. Unknown risk inputs never justify the essential profile; mandatory governed triggers cannot be downgraded; literal principal wording and derived intent facets retain distinct identities and labels; protected conditions and unacceptable outcomes compile to protected recurring guardrail/anti-criteria; current reality is sealed separately against the candidate semantic root. Coverage, fog, authority, maintenance, omitted-stakeholder, metric-gaming, task-completion, and reversible-probe challenges are deterministic and non-mutating. Commit `833de7b` records an identity lesson caught at the gate: production identity is bound to the externally supplied authoring-session seed, never semantic goal or scope text, so rewording cannot manufacture a new machine identity.
- **Profiled interchange:** Commit `0ca4c9c` implements human, resume, portable, and audit JSON/Markdown profiles with exact freshness cutoff, included/omitted/redacted record classes, replacement eligibility, and a hash-bound base64url envelope. Only portable exports may replace canonical state; human and resume profiles are mechanically refused. Hostile Markdown headings and fence-like content cannot escape or replace the embedded envelope, and portable round-trip preserves every stable ID, component, policy, and normative trace.
- **CLI, API, discovery, and patterns:** Commits `be842b7` and `7ef128e` provide create/preview, show-by-artifact/scope, readiness audit, exact-base diff, hash-bound approve, profiled export, and import-preview workflows. Preview is storage-free; mutating HTTP operations are idempotent; invalid and stale approval hashes fail without state change. Commit `010aac1` publishes the live authoring validator through CLI discovery and generated Draft 2020-12 schema/example artifacts. Commit `d013197` exposes versioned pattern catalogs and review-needed proposals through CLI and HTTP; tests prove pattern proposals cannot persist an artifact or approve fields, authority, or thresholds.
- **Human web workflow:** Commit `045e223` adds a lazy-loaded, responsive Ideal State workspace that turns an ordinary case goal into a reviewed ISA without JSON. The field-atlas UI uses explicit governance inputs, makes unknown risk visible, presents literal wording on a distinct immutable-source surface, presents derived interpretations separately, renders the criterion hierarchy, preflight questions, semantic diagnostics, and coverage/fog/authority registers, and requires separate confirmations for candidate creation and exact approval. Approved artifacts expose all four named export profiles. Form labels, names, descriptions, reduced motion, focus behavior, long-content wrapping, tabular numerics, touch behavior, and mobile layout were checked against the current Web Interface Guidelines.
- **Browser and lifecycle dogfood:** A fresh real `business_launch` case was created in isolated SQLite, opened through the actual Vite/Express application, authored in the Ideal State tab, compiled without writes, reviewed on the literal/derived and criterion/audit surfaces, staged as a candidate, approved through the exact impact hash, and inspected at the four export links. Chromium reported no page or console errors. The resulting case retained exactly its original single plan version and original goal after both candidate and ISA approval, proving that the ISA lifecycle is separate from planning-case mutation. The CLI website-launch scenario independently completed create/show/audit/diff/approve/portable-export/import-preview with stable IDs and traces.
- **Lessons:** A compiler can be deterministic without deriving durable identity from semantic content: it must receive a generated identity seed. Audit readiness and artifact semantic validity are related but distinct; preflight challenges remain visible even when a candidate is structurally approvable. A readable Markdown projection is not inherently portable, and replacement eligibility must be a checked contract rather than prose. Candidate creation and approval are deliberately separate commitments; a polished UI must not collapse them into one optimistic action.
- **Verification:** Contract and analytic-fixture freshness pass; server and web TypeScript checks pass; the production web bundle builds; focused CLI/API/browser suites pass; and the complete Omnplanning suite passes 400/400 tests across 81 files on Node 24. The complete suite covers deterministic compilation, governance escalation, identity stability, non-mutation, invalid approval, idempotent replay, pattern non-persistence, profiled round-trip, accessibility-oriented component behavior, and all earlier milestone regressions.
- **M3 exit judgment:** Complete. A person can create and approve a reviewed ISA from a rough goal without editing JSON; literal and derived intent are visibly and structurally distinct; portable Markdown round-trips without identity or trace loss; lossy profiles cannot masquerade as replacement artifacts; and generated previews, candidates, patterns, and even approved ISA manifests do not mutate the planning case. The next gate is M4 trace-graph and planning integration.

### 2026-07-23 — M4 complete

- **Operational graph:** Commit `c5cfdd1` adds ordered migration `008_isa_operational_trace.sql`, exact-base append-only operational edges, forward/reverse indexes, lifecycle and bitemporal bounds, idempotent edge seals, and bounded traversal. Every traversal freezes a sequence cutoff and returns either `complete_recorded_graph` or `bounded_partial`, including visited nodes, selected edges, frontier, used/declared budgets, and the explicit boundary that completeness describes the recorded graph only. ISA endpoint hashes are verified against the approved manifest; changed bases and immutable edge-ID reuse fail closed.
- **Scope packages:** The same commit implements minimum-disclosure, content-addressed assignment packages and non-authoritative proposals. Packages bind the complete approved base, trace cutoff, selected criteria and ancestors, governance identities, assumptions/measurements, allowed operations, prohibited mutations, disclosure, expiry, and byte/edge budgets. Reconciliation is atomic and records accepted or `refused_stale`, `refused_conflict`, or `refused_expired` receipts. A changed ISA base or any intervening operational trace invalidates the package; no proposal directly edits an approved manifest or planning case.
- **Planning integration:** Commit `6a5fb5f` extracts revision-bound inventories from decomposed projects, method task proposals, route analyses, and operating guides, including tasks, dependencies, decisions, routes, risks, stop-losses, evidence gates, and monitors. Explicit reviewed mappings compile to operational edges, while unknown targets, kind-invalid relations, untraced actions, uncovered required criteria, and unresolved method-handoff fields remain blocking diagnostics. The contract states and tests enforce that planning coverage is not criterion satisfaction.
- **Product surfaces and lifecycle:** Commit `9a9f656` exposes trace append/traversal, coverage, scope issue/reconcile, and planning audit through CLI and API, publishes four runtime-derived JSON Schemas, and advertises exact-base/bounded/fail-closed behavior through discovery. Commit `c683725` adds a plain-language pursuit register to the approved web workspace. Commit `51636ea` round-trips traces, packages, and reconciliation receipts through artifact/workspace archives, rebuilds safely, includes them in complete-deletion receipts, and preserves compatibility with archives that predate M4.
- **Dogfood:** Commit `8f6740a` runs the complete M4 loop over the real 29-atomic-task Geringer Construction website project. It approves the authored website ISA; explicitly maps 29 tasks and two decisions across six required criteria; appends 31 reviewed links; reports zero untraced actions and zero uncovered required criteria; completes a reverse traversal of 37 nodes and 31 edges; accepts one frozen package proposal; and refuses its replay after the trace cutoff changes. The final report records that no criterion evaluation was created: even complete plan tracing and hypothetical completion cannot masquerade as outcome evidence, while an achieved outcome remains independently evaluable against the unchanged criterion regardless of route.
- **Lessons:** Normative derivation belongs in the approved manifest, while mutable pursuit history belongs in an append-only operational ledger. Graph completeness must always name its frozen cutoff and real boundary. A task can legitimately serve a criterion, constraint, decision, dependency, or fog item without proving the desired state exists. Fresh-context work is safe only when its authority, disclosure, base, cutoff, and mutation envelope are machine-checkable rather than implied by a prompt.
- **Verification:** Migration upgrades from every historical schema version; type checks; public contract generation; archive/restore/deletion; CLI/API regressions; planning adapters; traversal budgets; idempotency; concurrency; and production web build pass. The checked dogfood command is `npm run dogfood:isa:m4`. M4 exit is complete; M5 now owns evaluation preview/approval, evidence health, recurring/expiring state, reevaluation, learning, and reopening.

### 2026-07-23 — M5 complete

- **Evidence-health evaluation:** Commit `a441a8c` introduces a non-persistent criterion-evaluation preview and exact-hash approval boundary. Evidence is checked against the frozen criterion and policy for role, modality, scope, observed/available time, information cutoff, expiry, measurement revision, evaluator capability, authority, independence, preregistration, multiplicity, selection timing, leakage, and observation coverage. A forecast cannot serve as actual-outcome evidence; a human-experience check requires human attestation; external approval requires an authority record; unavailable, circular, post-selected, post-cutoff, expired, measurement-drifted, or coverage-limited support is excluded or downgraded rather than laundered into a pass.
- **Projection states and reproducibility:** The same commit derives content-addressed gap assessments from an exact current-state snapshot, approved semantic root, selected evaluation IDs, assumptions, measurements, calculation/language versions, and cutoff. Leaves distinguish `holds`, `does_not_hold`, `partially_observed`, `indeterminate`, `disputed`, `conflicting`, `inactive`, and `stale`; containers preserve unresolved children through the existing non-vacuous composition engine. Commit `19d277d` proves simultaneous opposite judgments remain `conflicting`, while explicit adjudication remains `disputed`. Repeating identical semantic inputs produces the same assessment hash; evidence expiry changes the projection without rewriting the historical evaluation.
- **Reopening and learning:** Commit `3dba481` turns recorded monitor, evidence-expiry, recurrence, conflicting-evidence, consent-withdrawal, protected-condition, assumption-revision, and measurement-revision signals into conservative reevaluate, reopen, revise-artifact, or escalate actions. Only signals detected and available by the frozen cutoff participate; the receipt explicitly refuses to claim awareness of unobserved real-world changes. Existing append-only learning records remain the human-reviewed durable explanation of what changed and whether an ISA revision followed.
- **Product surfaces:** Commit `64a5eb9` exposes current-state append, evaluation preview/approval, deterministic gap creation, and reevaluation through CLI/API and publishes runtime-derived evidence, preview-request, and signal schemas. Commit `001e3b8` adds a web reality-check path: a person selects a criterion and evidence modality, records observation coverage and expiry, hashes the evidence description locally, sees requested versus effective judgment and every exclusion, then separately approves the exact evaluation. Commit `32267d8` keeps the optional pursuit register defensive when an older or malformed response is encountered.
- **Adversarial closure:** Commit `8f726b2` closes three remaining audit findings: unresolved metric-gaming risk makes support ineligible, duplicate dependence groups cannot masquerade as independent evidence, and missing frozen evaluator authority blocks approval. Tests also cover passive forecast misuse, circular producer/evaluator identity, post-selection, monitoring outage, partial observation, expiry, invalid approval hash, current-state binding, immutable history, and the outcome-versus-task boundary.
- **Verification and exit judgment:** Generated contracts and analytic fixtures are fresh; server and web type checks pass; the production web bundle builds; and the complete suite passes 413/413 tests across 85 files. Every required M5 state is distinguishable; historical evaluations are immutable; gaming, absence-of-evidence, post-selection, leakage, dependence, and circularity fail closure; gaps are keyed only by their selected semantic inputs; and human-experience/external-authority modalities have explicit review paths. M5 is complete. M6 now owns the real Omndiction subprocess loop and purpose/receipt panels.

### 2026-07-23 — M6 complete

- **Purpose-bound runtime and fail-closed negotiation:** Omndiction commits `c04ba1f` and `acc5ef0` bind the real `forecast` command to an exact reviewed purpose slice and advertise the supported purpose/receipt contracts and checks. Runtime validation covers recipient, capability, expiry, contract version, analysis kind, query semantics, criterion horizon, explicit prohibitions, and action authority. The receipt records the exact disclosure manifest, executable/capability/environment provenance, seeded-environment determinism, native uncertainty representation, ledger references, lifecycle references, and the invariant `criterionEvaluationCreated: false`. Adversarial tests refuse expired, misdirected, prohibited, unauthorized, structurally irrelevant, and passive-as-intervention requests.
- **Complete consequential-operation receipt surface:** Omndiction commits `370c38c` and `ed695d5` add purpose validation and immutable receipts to decision analysis, experiment design, backtesting/model evaluation, causal estimation, and promoted model-block execution. Decision receipts retain the selected rule; causal receipts retain the estimand, identification assumptions, and identification status; held-out evaluation is labeled model-quality evidence rather than outcome evidence. Commit `f1eb5c7` fixes the receipt seal to hash the exact null-omitted JSON emitted on the wire after the real consumer caught an internal-versus-serialized representation mismatch.
- **Minimum disclosure and exact ingestion:** Omnplanning commit `305ac89` compiles an approved artifact into the minimum criterion/measurement/fog/decision projection, enumerates disclosed/redacted/omitted fields, and separates machine-checkable bindings from human relevance, disclosure, decision-change, and action-authority attestations. Commits `331d2d0`, `45d2b03`, and `fd25864` negotiate the installed sibling capability, dispatch purpose files with mode `0600`, validate every returned operation/revision/scenario/policy/hash/lifecycle/relevance binding, append receipts through migration `009_isa_analysis_receipts.sql`, and preserve them through archive, restore, workspace backup, and complete deletion. Equivalent cross-runtime ISO timestamp spellings compare by instant while the exact purpose and receipt hashes remain mandatory (`c781e18`).
- **API, CLI, and human workflow:** Commits `a8d0ef7`, `e248046`, and `06b2918` expose purpose preview, purpose-bound execution, external receipt ingestion, and receipt listing through HTTP and CLI, and attach the same reviewed contract to the existing financial-runway and service-capacity labs. Commit `bd517ef` adds the review-first purpose panel: an approved ISA requires an active leaf criterion, a decision-change threshold, explicit human attestation, and exact disclosure review before execution; machine claims and human claims are visibly distinct. The result banner says “analytical context · criterion unchanged.” Browser dogfooding found that this boundary disappeared from the main view after reload even though the ledger was durable; commit `0b33218` now renders the same receipt identity and non-evaluation boundary on every immutable run-history card.
- **Real-runtime dogfood and lessons:** Commit `0f18f50` authors and approves a fresh governed financial-runway ISA, selects the exact observable-outcome criterion by stable semantic identity, previews four disclosed fields while redacting stakeholder/private rationale and omitting evidence bodies/unrelated state, runs 512 samples through `/data/projects/Omndiction/.venv/bin/omndiction`, ingests exactly one receipt, and proves directly from SQLite that the linked artifact still has zero criterion evaluations. This run caught two interop defects: list position is not criterion identity, and equivalent timestamp instants are not guaranteed to retain one lexical spelling across runtimes. Production browser dogfooding then caught a third: a date-only scenario ending on the same calendar day as a noon criterion was incorrectly compared with an invented 23:59:59 instant. Omndiction commit `6370cd7` compares structural relevance at the scenario’s declared date granularity while retaining earlier-date refusal.
- **Browser acceptance:** In a fresh isolated production database, Chromium loaded the built Express/Vite application, authored the sample case’s ISA, compiled a no-write review, created and separately approved the exact candidate, opened Forecasts, selected an approved leaf, attested relevance, reviewed the four-field disclosure, and attached two real 2,000-sample policy forecasts. The visible result and both persisted history cards reported analytical context, the receipt IDs, seven machine validations, two human attestations, and no criterion evaluation. Reload preserved the receipts. A 375-pixel viewport reported `scrollWidth === clientWidth`, including the purpose-gated forecast and immutable history; the browser console and page-error logs were empty.
- **Verification and exit judgment:** Omndiction passes Ruff, strict MyPy across 50 source files, and all 316 tests. Omnplanning passes generated-contract freshness, server/web TypeScript checks, Python docstring checks, all 421 tests across 88 files, both production builds, live production-server smoke, CLI smoke, and placeholder-release checks. The installed real subprocess path, every required fail-closed purpose check, machine-versus-human UI distinction, disclosure manifest, forecast non-closure, and separate forecast resolution/model scoring/criterion evaluation boundaries are proven. M6 is complete; M7 now owns revision impact, hierarchy evaluation contexts, inherited-constraint conflicts, bridge criteria, portfolio/life projections, and longitudinal review.

### 2026-07-23 — M8 complete

- **Corpus migration and honest review boundary:** Commit `27d8a4e` migrates and audits all 20 project and 20 long-horizon life-goal dogfood records through the real authoring compiler. The 40 candidates contain 509 criteria and are structurally candidate-ready, but none is silently approved intent, field advice, or evidence. Their 1,794 task links remain deliberately `review_needed` and untraced because no human supplied the semantic mappings; this is a product-honesty result, not missing synthetic data.
- **Release-scale evidence:** Commits `7f40b1c`, `8b2ca6f`, and `a267389` enforce small (100/1,000), medium (10,000/100,000), large (50,000/500,000), and 100-artifact/50,000-criterion hierarchy tiers. The final Node 24 acceptance run completed every tier inside budget: small 33.66 ms, medium 1,749.02 ms, large 8,571.21 ms, hierarchy full context 57.32 ms, bounded hierarchy slice 0.93 ms, reverse-trace p95 0.042 ms, and 50,000-criterion filtered-page p95 4.45 ms. Both reverse traversal and criterion browsing prove their real SQLite indexes. These are regression measurements on the disclosed host, not universal latency promises.
- **Cancellable operations and bounded views:** Commits `25cb75a`, `f93f0db`, and `c190895` add persisted `ISAJobRecord`s for audit, impact, export, and hierarchy work with immutable input/capability hashes, declared budgets, progress, output ceilings, isolated workers, durable cancellation, atomic complete-or-explicitly-partial publication, restart interruption, exact-input retry, CLI/API control surfaces, workspace-backup 1.4 round-trip, and complete deletion. Commit `8b2ca6f` adds semantic-root ETags, stable filter-bound cursor pages capped at 250 rows, indexed search, and lazy criterion detail. Commit `96ccabb` keeps the browser atlas at 100 DOM rows per slice with deferred search and progressive disclosure. A production API run published one content-addressed hierarchy result and cancelled a second isolated worker with `output: null`.
- **Human readiness, security, and documentation:** Commits `55f0629`, `ce3914a`, `a2ec37a`, `30dcabb`, `fbd48ed`, and `a267389` publish the operator guide and machine discovery; bound adversarial long-horizon input; add stable form identities, focus treatment, responsive long-list behavior, and large-list containment; and reduce the audited dependency graph to zero known vulnerabilities. Accessibility and responsive review used the current Web Interface Guidelines. Default exports still omit sensitive evidence bodies, the server remains loopback-only, and unsigned remote producers remain ineligible for automated criterion evaluation.
- **Fresh-eyes production dogfood:** A fresh production Express/Vite database completed ordinary case creation, ISA authoring, compile-without-write, candidate creation, exact approval, approved reload, version-2 blast-radius review, and export inspection. A real approved operational trace made one forecast visibly affected at cutoff 1 under `complete_recorded_graph`. Mobile Chromium at 375×812 reported `scrollWidth === clientWidth` (360 px content width), and browser console/page-error logs were empty. Dogfooding found one user-facing semantic defect: the review heading said “resolve blockers” when the candidate was approvable but lacked pursuit paths. Commit `a521ba0` now distinguishes “Approvable intent; pursuit paths still needed” from semantic errors and full pursuit readiness.
- **Complete release evidence:** `npm run verify:release` passes contract and corpus freshness, server/web type checks, Python docstrings, all 444 tests across 94 files, both production builds, live production smoke, engine/CLI smoke, placeholder-success refusal checks, clean tarball install/CLI/web startup, and a zero-vulnerability audit. Omndiction independently passes Ruff, strict MyPy across 50 source files, and all 316 tests. Migration 13 upgrades every historical workspace in order; corruption, cancellation, archive/restore, job interruption/retry, deletion, contract freshness, impact invalidation, and bounded-page behavior all have acceptance coverage.
- **Lessons and honest frontier:** Cancellation is a persisted semantic state, not merely a disconnected HTTP request; a cancelled worker must be unable to publish even if computation races termination. A large UI needs both a bounded data contract and a bounded DOM. Matching content hashes authenticate change detection, not producer identity. “Complete” still means complete only over the frozen recorded graph, synthetic dogfood still lacks field validity, and the 1,794 unreviewed pursuit mappings remain visible work for their human owners. Remote authentication/signing, real-world measurement validity, and user review cannot be manufactured by this release.

**M8 exit judgment:** Complete. Clean-install CLI and production-browser paths are semantically aligned; large reads are indexed and bounded; large operations are persisted, cancellable, restart-safe, and explicit about partiality; all named corpora and release tiers are checked; no placeholder or synthetic result is presented as real-world truth.

This document specifies and records the implemented integration of the LifeOS Ideal State Artifact (ISA) into Omnplanning and Omndiction without weakening either project's existing semantic, evidence, privacy, or failure-honesty contracts. The milestone status and implementation record distinguish delivered capability from the explicitly retained honest frontier. Existing project plans remain authoritative for capability outside this integration.

## Executive decision

ISA should become the normative layer of the combined planning and prediction system:

- **The ISA defines desired reality:** what should become true, remain true, never become true, or become known before action.
- **Omnplanning owns pursuit:** articulation, decomposition, routes, tasks, constraints, decisions, execution, monitoring, evidence review, criterion evaluation, and replanning.
- **Omndiction owns uncertainty:** resolvable questions, information-conditioned forecasts, explicitly justified action-conditioned/causal analyses, decision analyses, experiments, model evaluation, resolution, and proper scoring.
- **The evidence ledger connects them:** accepted observations can support or refute criteria; forecasts can inform decisions but cannot by themselves prove that a desired state exists.

The canonical ISA will be a typed, versioned, content-addressed logical aggregate over normalized immutable revisions in Omnplanning's existing local-first storage and event history. ISA Markdown will support distinct human, resume, portable, and audit projections rather than pretending one file can be simultaneously minimal and lossless. Omndiction will consume a narrow, redacted, versioned analysis-purpose slice and return immutable analysis receipts. It will not own or mutate an ISA.

The system should make this trace inspectable:

```text
principal and stakeholder statements
  -> ideal-state criteria
    -> uncertainties, decisions, routes, and safeguards
      -> tasks, experiments, forecasts, and monitors
        -> accepted evidence and resolved outcomes
          -> criterion evaluations
            -> maintain, replan, revise, defer, or stop
```

## Product thesis

Omnplanning already models current reality, desired outcomes, possible routes, constraints, evidence, tasks, decisions, and monitoring. Omndiction already models possible future reality and evaluates how well its forecasts correspond to resolved reality. What is missing is one stable semantic object that answers why every ISA-linked downstream operation exists while allowing explicitly unlinked research to remain honest about that status.

Without that object, a sophisticated planner can optimize the wrong target and a sophisticated predictor can answer a question that cannot change a decision. ISA closes that gap by making intent explicit, durable, decomposable, assessable, and traceable.

The combined product should answer six questions for every substantial effort:

1. What state of reality is wanted, protected, forbidden, or still too unclear to specify?
2. What evidence would show that each claim is satisfied, violated, stale, or still unknown?
3. What work, decision, or information could affect each claim?
4. What possible routes exist, and which are feasible under authority, resource, safety, and ethical constraints?
5. Which uncertainties are material enough to forecast, research, experiment on, or monitor?
6. What did pursuit teach us about reality and about what was actually wanted?

## Intended user experience

A person should be able to begin with a statement as rough as “I want this business to run without taking over my life” or “ship a trustworthy forecasting suite” and then:

1. Preserve their literal statement and its provenance.
2. Describe the problem, experiential vision, boundaries, principles, hard constraints, stakeholders, and current reality.
3. Separate precise claims from honest fog.
4. Decompose the ideal state into stable criteria with explicit two-sided resolution and evidence requirements.
5. Audit criterion coverage, atomicity, authority, measurability, contradictions, and metric-gaming risk.
6. Generate or attach routes, decisions, tasks, experiments, forecasts, monitors, and stop conditions.
7. See exactly which criterion, fog item, decision, dependency, or safety obligation each operation serves and which required criteria have no credible path.
8. Use Omndiction under an explicit purpose contract, prioritizing uncertainties that can change a decision or protect a criterion while permitting clearly labeled standalone research.
9. Execute work and review evidence without automatically treating activity as outcome achievement.
10. Evaluate criteria from accepted evidence, with human review where human judgment or authority is irreducible.
11. Detect stale evidence, violated safeguards, changed assumptions, and changed intent.
12. Preview the complete recorded-graph blast radius—or an explicit partial/unknown boundary—before approving an ISA revision.
13. Resume later from a compact, explicitly bounded scope package backed by the canonical artifact and explicit ledger cutoffs rather than reconstructing intent from conversation history.

## Scope

This integration includes:

- A typed ISA domain model and immutable version history.
- Stable, hierarchical ideal-state criteria.
- Conditional applicability, alternative composition, and minimum/target/stretch articulation.
- Explicit vision, principles, constraints, out-of-scope declarations, and stakeholder authority.
- Reviewed intent facets, first-class assumptions and measurement definitions, current-state snapshots, and reproducible gap assessments.
- Honest fog and a governed fog-disposition lifecycle.
- Criterion-specific verification strategies and immutable evaluation records.
- Trace links across criteria, tasks, routes, decisions, risks, monitors, evidence, forecasts, and model evaluations.
- Coverage, satisfaction, evidence-health, uncertainty, and execution projections.
- Revision preview, blast-radius analysis, and conservative invalidation.
- Optimistic candidate concurrency and derived fresh-context scope packages.
- Project, program, portfolio, and long-horizon ISA hierarchies.
- Profiled ISA Markdown import/export, including a lossless portable profile.
- Omnplanning web, CLI, API, archive, backup, and operating-guide support.
- Versioned Omnplanning-to-Omndiction analysis-purpose-slice and analysis-receipt contracts.
- Migration of existing outcome contracts, decomposed projects, life goals, and cross-project fixtures.
- Dogfood across software, business, physical operations, procurement, life planning, research, and probabilistic decision use cases.
- Enforced scale, cancellation, pagination, performance, privacy, and hostile-content boundaries.

## Out of scope for the first release

- Treating an AI-generated criterion set as approved human intent.
- Allowing Omndiction or a model provider to mutate or close ISA criteria.
- Replacing typed planning, forecasting, evidence, or execution contracts with free-form Markdown.
- Using criterion counts as a productivity score or personal performance score.
- Claiming universal truth from finite tests or synthetic dogfood.
- Inferring a person's values, identity, mental state, or consent without explicit review.
- Multi-user synchronization, network identity, or conflict-free collaborative editing before an authenticated collaboration contract exists.
- Public cloud storage or automatic transmission of private ISA content.
- A universal ontology of human flourishing, morality, or life success.
- Automatically converting forecasts into actions in safety-sensitive domains.

## Principles

### Intent before optimization

No route ranking, forecast, experiment, or optimization should be presented as decision-relevant unless it identifies the criterion, decision, or material uncertainty it serves.

### Desired reality is not predicted reality

An ideal-state criterion is normative. A forecast is descriptive and conditional. A utility is preferential. A task is operational. Evidence is epistemic. These quantities and records must never be silently substituted for one another.

### Criteria are not tasks

Completing every task does not prove the desired outcome exists. A criterion may become satisfied through an unplanned route, and completed work may fail to satisfy any criterion. Work and truth remain separate graphs connected by explicit trace links.

### Specification is not assessment

The approved ISA specifies what should hold. Current-reality snapshots, criterion evaluations, evidence health, pursuit status, and gap assessments describe what appears to hold now. Those changing assessments must be version-bound projections over immutable observations; they must not rewrite the desired-state definition or become duplicated mutable fields inside it.

### Evidence is necessary but governed

Every satisfaction or violation judgment must cite eligible accepted evidence of the declared modality or a reproducible derivation over such evidence. Evidence can be documentary, computational, observational, experiential, authoritative, or statistical. Acceptance establishes provenance and review status, not truth or eligibility for every use. “Tool evidence” is not restricted to automated tests, but unsupported assertion is not closure. Missing observations, missing incidents, and missing records are unknown—not evidence of absence—unless the verification policy establishes adequate observation coverage and a rule for interpreting non-detection.

### Unknown is a valid state

Fog, insufficient history, conflicting evidence, disputed resolution, and irreducible uncertainty remain visible. The system must not reward false precision.

### Probability is conditional, not confidence decoration

A probability is valid only for a named event or quantity, information cutoff, conditioning context, horizon, and modeling or elicitation procedure. Missing information is not `0.5`; evidence strength is not a probability; and a probability that an event occurs is not the probability that a criterion is good, important, or correctly articulated. Statistical and forecast outputs retain their method-appropriate uncertainty representation, dependence assumptions, interval/distribution semantics, and validity boundaries when those affect decisions rather than being collapsed into an unexplained scalar.

### Prediction is not intervention

An observational or passive forecast does not by itself estimate what would happen if an action were chosen. Comparing actions requires an explicit causal, experimental, structural, or otherwise justified action-conditioned contract, including its identification and transport assumptions. When that boundary cannot be justified, the system may describe association or scenario sensitivity but must not label the result an intervention effect or an optimal policy.

### Articulation evolves under refutation

A failed probe may reveal a broken implementation, an invalid assumption, an inadequate measurement, or a mistaken criterion. The revision trail must preserve which interpretation changed and why.

### Stable identity enables safe change

Criterion IDs never silently renumber or get reused. Splits retain ancestry; merges and removals leave tombstones and decision records. All downstream references remain resolvable.

### Human authority remains explicit

Literal user intent is an anchor, not permission to override affected people, professional boundaries, consent, law, or safety. Every criterion with an external authority or affected stakeholder names that authority.

### Progress is multidimensional

No single percentage can faithfully combine articulation coverage, task execution, criterion satisfaction, evidence freshness, unresolved uncertainty, and guardrail health. The UI may summarize each dimension but must not collapse them into an unlabeled master score.

### Projections may multiply; truth may not

Markdown, web views, CLI summaries, reports, calendars, and diagrams may all project the same ISA. They must be derived from one canonical structured version and must never become divergent parallel authorities.

### Disclose the minimum necessary slice

An analysis receives only the criterion, decision, measurement, and authority fields required for its declared purpose. Parent-artifact content, unrelated stakeholders, private rationale, and raw evidence stay local unless separately approved. A cryptographic hash can check byte integrity against a trusted expected hash; by itself it authenticates neither the producer nor the content's legitimacy, and it does not make sensitive content safe to disclose.

### Large artifacts remain bounded and interruptible

Validation, coverage, diff, impact, export, and hierarchy traversal operate over declared budgets, support cancellation, and return honest incomplete receipts when a bound is reached. Interactive views use indexed projections and bounded slices rather than loading an entire program or life hierarchy into memory or the DOM.

## Non-negotiable semantic distinctions

| Concept | Meaning | Must not be represented as |
| --- | --- | --- |
| Principal statement | A person's literal expression of intent | Verified interpretation or permission |
| Vision | Experiential description of the wanted future | A directly measured claim |
| Criterion | A scoped normative claim whose assessment rule names what observations count for, against, or leave it unresolved | A task, score, forecast, or assertion of objective value |
| Anti-criterion | A probe-able forbidden predicate derived from boundaries or guardrails | A generic risk label or claim that silence proves safety |
| Antecedent criterion | A condition believed to help produce an experiential outcome | Proof that the experience will occur |
| Constraint | A non-compensable bound on eligible solutions within its declared scope, version, and authority posture | A soft preference, utility weight, or timeless law of nature |
| Principle | Declared guidance for design and tradeoffs, with rationale and scope | An objective universal truth or hard feasibility constraint unless promoted explicitly |
| Assumption | A defeasible belief used to derive, plan, measure, or model | A known fact, constraint, or approved criterion |
| Measurement definition | Frozen semantics for a metric, population, unit, window, and calculation | The observed value of that metric |
| Fog | An in-scope question not yet precise or probe-able | A guessed criterion or hidden assumption |
| Current-state snapshot | Versioned description of observed present reality at a cutoff | The desired state or a live mutable singleton |
| Gap assessment | Derived comparison between one ISA revision and one current-state snapshot | A new source of evidence or an ISA mutation |
| Task | A completable action | Evidence that its intended result occurred |
| Evidence | A provenance-bearing observation or artifact accepted for review | Automatic truth, universal eligibility, probability, or utility |
| Criterion evaluation | A version-bound judgment supported by accepted evidence | Mutation of the underlying evidence |
| Forecast | A distribution conditional on a frozen information set and, only when justified, a policy/intervention | Progress, confidence in intent, criterion satisfaction, or an unqualified causal effect |
| Resolution | Recorded actual outcome under a frozen rule | Proof that a forecast was well calibrated |
| Model-quality evaluation | Cohort-level predictive or inferential assessment | Judgment from one surprising outcome |
| Decision recommendation | Result under declared actions, constraints, consequences, beliefs, preferences, and decision rule | Universal best action or causal conclusion from prediction alone |

These distinctions extend the projects' existing rule that probabilities, choice weights, allocations, utilities, evidence strength, and descriptive scores are separate contracts.

## Target architecture

```mermaid
flowchart TB
    subgraph OP["Omnplanning — normative and operational owner"]
        ISA["Approved ISA revision manifest"]
        STATE["Current-state snapshots"]
        GAP["Derived gap and health projections"]
        TRACE["Intent and pursuit trace graph"]
        PLAN["Routes, methods, projects, portfolios"]
        EXEC["Tasks, gates, monitors, evidence review"]
        EVAL["Append-only criterion evaluations"]
        REVISE["Candidate ISA revision"]
        ISA --> TRACE
        ISA --> GAP
        STATE --> GAP
        TRACE --> PLAN
        PLAN --> EXEC
        EXEC --> EVAL
        EVAL --> GAP
        GAP --> PLAN
        GAP --> REVISE
        REVISE -. explicit approval .-> ISA
    end

    subgraph OD["Omndiction — epistemic runtime"]
        PURPOSE["Redacted, version-bound purpose slice"]
        SCENARIO["Scenario / causal / decision contract"]
        ANALYSIS["Forecast, experiment, model, or decision analysis"]
        RECEIPT["Immutable analysis receipt"]
        PURPOSE --> SCENARIO --> ANALYSIS --> RECEIPT
    end

    TRACE --> PURPOSE
    RECEIPT --> EXEC
```

### Ownership boundary

| Capability | Owner | Consumer |
| --- | --- | --- |
| ISA schema and versions | Omnplanning | Omndiction sees narrow references |
| Criterion authoring and approval | Omnplanning | None |
| Current-state snapshots and gap projections | Omnplanning | Omndiction sees only approved purpose inputs |
| Measurement and assumption registries | Omnplanning owns planning semantics; Omndiction owns model-local semantics | Both exchange frozen definitions through the purpose slice |
| Criterion trace graph | Omnplanning | Omndiction receives relevant slice |
| Evidence review | Omnplanning | Omndiction may receive approved evidence IDs and bounded values |
| Criterion evaluation | Omnplanning | Omndiction can supply analytical evidence only |
| Scenario, estimand, policy, and resolution contracts | Omndiction | Omnplanning stores request/result provenance |
| Forecast/model scoring ledger | Omndiction | Omnplanning can link score records |
| Decision and causal algorithms | Omndiction for uncertainty-aware analyses; Omnplanning for planning-route rules | Both through explicit contracts |
| Replanning and execution invalidation | Omnplanning | Omndiction forecasts may be marked stale by source-version change |

## Canonical artifact and persistence

### Structured source of truth

The canonical ISA is a logical `IdealStateArtifact`, but it must not be persisted as one repeatedly copied JSON blob. Large artifacts use normalized immutable entity revisions plus an approved manifest that names the exact revision of every included section, criterion, verification policy, fog entry, stakeholder record, and single-owned hierarchy membership definition.

The artifact lineage carries:

- A stable artifact ID.
- A monotonic approved-version number within the lineage; candidates use independent revision IDs and do not consume or predict approval numbers.
- Schema version.
- Semantic-root and manifest-envelope hashes with distinct meanings.
- Case, project, program, portfolio, or life-direction scope.
- Created and approved timestamps.
- Actor and source provenance.
- Single-owned hierarchy memberships plus derived parent/child indexes when hierarchical.
- Immutable prior approved manifests and append-only lifecycle events.
- A current read projection rebuilt from events.

An approved ISA version is an immutable manifest over immutable component revisions. Unchanged components are structurally shared across artifact versions. Editing creates a candidate manifest based on an exact approved base version. Candidate approval requires the base hash, candidate semantic-root hash, and impact-preview hash, then appends one atomic approval event rather than overwriting history.

The append-only semantic event ledger is authoritative for lifecycle transitions. Candidate, approved, superseded, and abandoned status is derived from that ledger rather than mutated inside an immutable manifest. Approved manifests are durable checkpoints and exchange boundaries; current tables, status summaries, search indexes, and denormalized JSON are rebuildable projections. A transaction may not commit an approval event unless all referenced component revisions and the impact receipt already exist and validate.

### Identity and hash discipline

Human references and machine identity serve different needs:

- Every artifact, criterion, fog entry, verification policy, assumption, measurement, and trace edge receives an opaque globally unique immutable ID.
- A criterion also receives a human-facing display key such as `ISC-7`, unique and never reused within one artifact lineage.
- Splits preserve the original display key as a container or tombstone and allocate descendant keys without renumbering unrelated criteria.
- Imported display keys are preserved when conflict-free; machine IDs are namespaced or remapped through an explicit import table.

Hashes must use a frozen canonical-JSON algorithm with domain-separated prefixes and explicit rules for numbers, timestamps, Unicode, object keys, ordered arrays, and semantic sets. Store distinct hashes for:

- Component content.
- The semantic root over normalized normative component references and semantic schema/rule versions.
- The full manifest envelope, including lineage/provenance fields that need integrity protection but do not change desired-state meaning.
- A revision-impact receipt.
- Export bytes.
- A redacted interoperability slice.

Created/approved timestamps, actor provenance, signatures, and approval-event IDs are bound by the manifest-envelope or event hash but do not participate in the semantic root; otherwise identical desired-state content would appear semantically changed merely because it was approved at another time or by another actor. Volatile projection fields such as cache timestamps participate in neither. Content hashes provide integrity and identity, not confidentiality or producer authentication; they must not be exposed as a substitute for access control, signatures, or redaction.

### Markdown projections and portable exchange

The system should support `ISA.md` because it is readable, portable, diffable, and useful for agent resumption. It is not canonical while a case exists in Omnplanning storage.

Markdown round-trip requirements:

- Every structured field has a defined serialization or an explicit extension block.
- Criterion IDs, hierarchy, types, statuses, and trace references survive round-trip.
- Unknown fields or unsupported schema versions fail closed rather than disappearing.
- Import produces a non-mutating preview and normalized diff.
- Approval requires the exact preview hash.
- Export includes artifact ID, approved version, schema version, semantic-root hash, manifest-envelope hash, and export-bytes hash.
- Re-import of a byte-equivalent or semantically equivalent export is recognized as no change.
- Decisions, learning, and verification entries point to durable ledger records rather than embedding private evidence bodies by default.

One format should not pretend to optimize simultaneously for portability, privacy, and readability. Support explicit export profiles:

- `human`: concise, optionally redacted, readable projection; labeled non-round-trippable when fields are omitted.
- `resume`: compact intent, open fog, current attention, and bounded trace slice for a fresh human or agent context; never a source of truth.
- `portable`: lossless artifact manifest and component data, with canonical extension blocks and hash manifest; eligible for import preview.
- `audit`: portable content plus selected evaluation, decision, learning, and provenance stubs; private evidence bodies remain separately governed.

Every export declares its profile, source artifact/version, included record classes, omitted record classes, redaction manifest, and freshness cutoff. Only a complete compatible `portable` export can propose replacement of canonical ISA state. A human or resume export can seed a new candidate but cannot silently overwrite an existing artifact.

The default body should retain the useful ISA sections while allowing structured extensions:

1. Problem
2. Vision
3. Out of Scope
4. Principles
5. Constraints
6. Stakeholders and Authority
7. Dependencies
8. Goal
9. Criteria
10. Not Yet Specified
11. Bridge Criteria
12. Test Strategy
13. Pursuit Map
14. Decisions
15. Learning
16. Verification

“Pursuit Map” replaces a code-specific “Features” assumption and can contain project features, physical work, research, decisions, practices, experiments, or other actions.

## Core Omnplanning domain model

The names below are proposed semantic contracts, not final TypeScript syntax.

### `IdealStateArtifact`

Required fields:

- `id`
- `schemaVersion`
- `version`: allocated monotonically only when this manifest is approved
- `revisionId`
- `scopeType`: `task`, `case`, `project`, `program`, `portfolio`, `life_direction`, or `system`
- `scopeId`
- `title`
- `problemRevisionId`
- `visionRevisionId`
- `goalRevisionId`
- `principalStatementRevisionIds[]`
- `intentFacetRevisionIds[]`
- `stakeholderRevisionIds[]`
- `stakeholderTensionRevisionIds[]`
- `principleRevisionIds[]`
- `constraintRevisionIds[]`
- `outOfScopeRevisionIds[]`
- `criterionRevisionIds[]`
- `fogRevisionIds[]`
- `normativeAssumptionRevisionIds[]`
- `normativeMeasurementDefinitionRevisionIds[]`
- `dependencyRevisionIds[]`
- `ownedHierarchyMembershipRevisionIds[]`
- `normativeTraceEdgeRevisionIds[]`
- `createdAt`
- optional `approvedAt`
- `actorSource`
- `semanticRootHash`
- `manifestEnvelopeHash`

Optional semantic fields should cover horizon, maintenance policy, review cadence, sensitivity classification, and retention policy. Exact child revisions selected for an aggregate assessment belong to a separate evaluation/planning context, not reciprocal fields in both semantic roots. Supersession belongs only to the ledger-derived status projection.

An `ISACandidateEnvelope` carries its candidate revision ID, exact `baseVersion`, `baseRevisionId`, `baseSemanticRootHash`, `baseManifestEnvelopeHash`, `candidateSemanticRootHash`, `candidateManifestEnvelopeHash`, creator/time provenance, and optional expiry. Candidate/approved/superseded/abandoned status, current approved version, and supersession links belong to a ledger-derived `ArtifactRevisionStatusProjection`; they are not fields whose mutation can change the meaning of an immutable manifest. Candidate-only base references are carried by the candidate envelope and approval event, not included as normative desired-state content.

Decision, learning, evidence, evaluation, execution, and current-state ledgers link to artifact and entity IDs but are not copied into the normative manifest. An audit or resume projection selects explicit ledger cutoffs. The approval event records the decision and learning references that justified a revision without making every later operational record create a new ISA version.

### Principal statements

Each literal statement needs:

- Stable ID.
- Verbatim text.
- Speaker or source.
- Authority scope.
- Captured timestamp.
- Consent and sensitivity classification.
- Supersession or clarification links.

Criteria trace to one or more principal statements or to an explicitly named derived claim. The system must distinguish direct restatement, interpretation, safety derivation, stakeholder obligation, and technical necessity.

Coverage must not depend on an opaque language model deciding whether prose “sounds covered.” During articulation, reviewed `IntentFacet` records name the load-bearing surfaces of the problem, vision, goal, boundaries, and stakeholder obligations. Each facet has a stable ID, label, source spans, derivation type, rationale, and materiality. Criteria anchor to facets; facets anchor to literal statements or approved derivations. An assistant may propose missing facets, but only reviewed facets participate in blocking coverage calculations.

### Stakeholders and authority

Each stakeholder entry needs:

- Identity or role without requiring unnecessary personal data.
- Affected areas.
- Decision authority.
- Consent or approval requirement and recognized authority scope.
- Required approval-evidence contract and expiry/revocation rule.
- Conflicts or tensions with other stakeholder goals.
- Review trigger.

Current consent, approval, or withdrawal is an authority observation/evaluation in the current-state and evidence ledgers, not mutable state inside the normative stakeholder definition. No criterion requiring another person's participation, data, body, property, reputation, or ongoing labor may be treated as operationally authorized without current eligible authority evidence.

Conflicting stakeholder criteria are not resolved by averaging preferences or allowing the artifact owner to assign hidden weights. A normative `StakeholderTensionDefinition` names the affected criteria, each party's authority and protected rights, negotiation or escalation procedure, permitted decision rule, and review trigger. A separate operational `StakeholderTensionState` records the evidence-bound current posture—unreviewed, negotiating, agreed, blocked, or disputed—at a cutoff. Where no legitimate decision rule or current consent exists, the affected action remains blocked even if a utility model favors it.

### Principles, constraints, and out-of-scope declarations

These remain separate first-class types:

- `Principle`: general guidance, rationale, applicability scope, and affected domains; substrate independence is optional, not presumed.
- `Constraint`: hard bound, source of authority, applicability, review condition, and derived anti-criterion IDs.
- `OutOfScope`: excluded outcome or capability, rationale, scope, and derived anti-criterion IDs where probe-able.

A principle does not become a hard constraint accidentally. A constraint cannot be relaxed by route utility. Out-of-scope content cannot silently become a task through automated decomposition.

### Exceptions and waivers

Reality sometimes requires a bounded exception, but an exception must not rewrite history or make a violated criterion appear to hold. An immutable `ExceptionGrant` needs the affected criterion or constraint revision, exact scope, authorizing party, authority evidence, rationale, compensating controls, start/end time, and review trigger. Revocation, expiry acknowledgement, and renewal are append-only lifecycle events; effective exception state is derived at the assessment cutoff rather than mutated on the grant.

An active authorized exception can permit a bounded action or change the artifact's operational posture, but the criterion projection remains `does_not_hold` or `indeterminate` as warranted and displays `accepted_exception` separately. Expiry is derived from the frozen assessment time and reactivates the ordinary gate on the next evaluation; schedulers must surface it within the declared monitor latency. A recorded revocation reactivates the gate on ingestion. Legal, consent, safety, and protected-condition exceptions require authority that the system can name; absence of that authority is not overridable through utility or a generic acknowledgement.

### Current-state snapshots and gap assessments

Current reality remains outside the ISA definition. `CurrentStateSnapshot` freezes accepted observations and reviewed current-state claims, resource state, active operational bounds, stakeholder observations, and the information cutoff used for one assessment or planning run. Calling a claim “accepted” does not turn it into an infallible fact. The snapshot references evidence rather than copying mutable evidence bodies and records unresolved conflicts, missingness, collection coverage, and observation latency where material.

`GapAssessment` is a deterministic, reproducible projection over already-frozen inputs; it does not make the evidence collection or statistical evaluation that produced those inputs deterministic. It joins:

- One approved ISA semantic-root hash.
- One current-state snapshot hash.
- One evaluation-selection receipt listing the eligible evaluation IDs/hashes chosen at a declared ledger cutoff.
- The exact normative and operational assumption revisions in the dependency closure.
- The exact measurement-definition revisions used by those evaluations and current-state observations.
- One calculation implementation version.
- The applicability/resolution language versions and evaluation context hash.

It reports which criteria appear satisfied, violated, indeterminate, inapplicable, stale, or blocked from evaluation, plus the evidence, observation-coverage limits, and assumptions responsible. It is never accepted as new evidence and never mutates either source. Planning, progress, and “what next?” views must identify the exact gap-assessment inputs they display.

### Assumption registry

Assumptions are first-class because hidden assumptions are a primary source of invalid plans and forecasts. `AssumptionRecord` needs:

- Globally unique ID and human label.
- Exact statement and semantic scope.
- Origin and provenance.
- `use`: intent derivation, measurement, planning, forecasting, causal identification, utility, or operations.
- Current review state: `proposed`, `accepted_provisional`, `supported`, `refuted`, `stale`, or `retired`.
- Adverse evidence or review method when one can be stated.
- Evidence links, owner, review date, and expiry trigger.
- Affected criteria, verification policies, decisions, routes, tasks, and model contracts.

Assumption state is descriptive and must not be presented as a calibrated probability. A changed or refuted assumption runs the same dependency-aware impact engine as an ISA revision. Assumptions used only inside Omndiction remain model-local, but any assumption that changes the interpretation of an ISA-linked result must appear in the redacted purpose slice or receipt.

Only assumptions that define the meaning or derivation of the ideal state, a constraint, or a verification policy are pinned as normative ISA components. Planning, forecasting, utility, and current-reality assumptions live in the external assumption ledger and are frozen by the specific gap assessment, route analysis, decision, or purpose slice that uses them. Updating those descriptive assumptions can stale downstream work without creating a new desired-state version; changing a normative assumption requires an ISA revision.

### Measurement-definition registry

Quantitative criteria require frozen `MeasurementDefinition` records so a metric cannot change meaning while retaining the same label. Each definition needs:

- Metric ID, label, purpose, and version.
- Estimand or quantity being measured.
- Population, inclusion/exclusion rules, and sampling frame.
- Unit, scale, direction, and valid range.
- Timezone, clock, window, aggregation, percentile, and rounding rules.
- Data source, missing-data treatment, outlier policy, and quality gates.
- Instrument/sensor calibration, precision, detection limits, measurement-error model, and unit-conversion provenance when applicable.
- Calculation implementation or formula identifier.
- Known proxy limitations and gaming risks.
- Backward-compatibility and supersession links.

Observed metric values remain evidence records. Changing a measurement definition creates a new revision and invalidates every recorded evaluation, monitor, or analysis that depended on the old semantics; incomplete dependency coverage produces conservative staleness rather than a claim that no other effect exists.

Measurement definitions referenced by criterion statements or verification policies are normative ISA components. Model-internal diagnostics and temporary planning metrics remain owned by their computation contracts unless promoted into the ISA through an explicit revision.

### `IdealStateCriterion`

Every criterion needs:

- `id`: globally unique and permanent within the ISA lineage.
- `displayKey`: stable human key within the artifact lineage.
- `parentId`: optional container criterion.
- `claimRole`, `temporalMode`, and `scopeRole`: orthogonal facets from the taxonomy below.
- `polarity`: `must_hold` or `must_not_hold` for the positively stated predicate.
- `statement`: one scoped claim.
- `rationale`: why it is load-bearing.
- `anchors[]`: reviewed intent facets, each ultimately linked to principal statements or approved derivations.
- `scope`: population, system boundary, environment, or affected domain.
- `horizon`: point, interval, deadline, or recurrence rule with explicit timezone/calendar, open/closed boundaries, grace/latency semantics, and clock source where relevant.
- `applicability`: unconditional or a safe declarative condition over named decisions, routes, seasons, states, or events.
- `resolutionRule`: what observations count for the stated predicate, count against it, or leave it unresolved.
- `adverseObservation`: a human-readable example of evidence that would count against the normative criterion after polarity is applied; it may be non-decisive and must not contradict the authoritative resolution rule.
- `verificationPolicyRevisionId`.
- `authority`: who may approve or adjudicate it.
- `obligationTier`: `required`, `target`, or `stretch`; applicability determines whether a criterion in that tier is active in a specific assessment context.
- `compositionPolicy`: containers only; `all`, `any`, or `at_least` over direct children.
- `relationships[]`: typed criterion-to-criterion dependencies or tensions.
- `lifecycleState`: `active`, `retired`, or `tombstone`.
- `createdInVersion` and optional `retiredInVersion`.
- `splitFrom`, `mergedFrom`, or `supersededBy` lineage.

Container criteria organize coverage and declare how applicable children compose; they do not carry independent evidence when their children are the actual probe-able leaves. `at_least` names an integer threshold and rejects an impossible threshold. Composition is limited to these inspectable operators in v1 rather than arbitrary executable expressions. A container may not mix obligation tiers in one truth aggregation: it either composes children of one tier or exposes a separate subcontainer per tier. Context-only information belongs in rationale, evidence, fog, or a decision link—not in an “informational criterion” whose satisfaction would have no normative meaning. A leaf must have one primary resolution rule. If two parts can independently pass or fail, they must be split.

The stored statement should describe one observable predicate without hiding negation in modal prose; `polarity` says whether that predicate is required to hold or required not to hold. The UI can render natural “must” or “must not” language. `claimRole = anti` requires `polarity = must_not_hold` and a positively stated forbidden predicate; this is a validation error, not merely a warning, when violated. Guardrails normally state a protected predicate with `must_hold`; any inverted form requires an explicit normalized rendering so users never have to reason through double negation.

Conditional applicability is required for route-specific, season-specific, triggered, or authority-dependent criteria. Applicability expressions use a bounded declarative language over frozen IDs and values; user code and side effects are forbidden. The evaluation projection distinguishes “not applicable in this assessment context” from “not evaluated.” A condition cannot hide a hard guardrail merely because a preferred route was not selected.

Recurring criteria create stable window-instance IDs from the frozen recurrence rule. Evidence is assigned by event time under the declared late-arrival policy; evaluation time and ingestion time remain separate. A deadline criterion can be unresolved before its deadline and negatively resolved after it only according to its resolution rule—lateness is not inferred merely because a task is open, and later success does not rewrite whether the original deadline was met.

All declarative rule languages in this feature—applicability, composition, evidence eligibility, actionability, and invalidation—must be versioned, total, deterministic, side-effect-free, and terminating under an explicit evaluation budget. They can inspect only their frozen input context; ambient clock, network, filesystem, randomness, locale, and implicit database reads are forbidden. Normalized rule ASTs, not source formatting, participate in semantic hashes, and every rule evaluation returns the language version and input hash.

Applicability is evaluated separately as `active`, `inactive`, `indeterminate`, or `error`. Only a proven `inactive` child is excluded from a container; an indeterminate or failed applicability rule cannot make an obligation disappear. Prospective route analysis evaluates the ISA once per candidate route context. A route-specific condition may activate additional obligations for that route, but route choice cannot deactivate globally required outcomes, inherited constraints, authority gates, or protected criteria. The selected route and assessment phase are frozen inputs, so a retrospective evaluation cannot rewrite which obligations applied while an action was taken.

Container composition uses an explicit uncertainty-preserving truth table over active children. A child is true only when its normative state is `holds` with current eligible evidence, false only when it is `does_not_hold` with current eligible evidence, and unresolved for not-evaluated, partial, stale, conflicting, disputed, or indeterminate inputs. For at least one active child:

- `all` is true when every child is true, false when any child is false, and otherwise unresolved.
- `any` is true when any child is true, false when every child is false, and otherwise unresolved.
- `at_least(k)` is true when at least `k` children are true, false when even treating every unresolved child as true cannot reach `k`, and otherwise unresolved.

A container with no active children has `applicabilityState = inactive` only when its own applicability is proven inactive; otherwise its satisfaction remains unresolved rather than vacuously true. Disputed evidence never resolves a composition by being coerced to true or false. The proof receipt records each child's applicability state, normalized truth value, evidence-health gate, and selected alternative.

Required authority, inherited constraint, guardrail, anti, and bridge criteria may not sit only beneath an `any` or sub-threshold `at_least` branch where another child can bypass them. Shared non-bypassable obligations are factored into an enclosing `all` container. A genuinely route-specific safeguard may remain conditional inside its route branch only when selecting that route is a frozen, auditable activation event and no broader obligation is weakened.

Any criterion designated as a protected right, consent requirement, hard constraint enforcement, or non-bypassable safeguard must use `obligationTier = required`. Target or stretch labels cannot weaken it. Conversely, not every anti-criterion is automatically a hard gate; its authority source and obligation tier must be explicit so a preference is not laundered into a right or constraint.

### Faceted criterion taxonomy

A single `kind` enum becomes brittle because purpose, temporal behavior, and hierarchy role combine independently. V1 therefore uses three facets.

`claimRole`:

| Role | Purpose | Example evaluation |
| --- | --- | --- |
| `outcome` | External or internal state ultimately wanted | Observed state meets threshold by horizon |
| `anti` | Forbidden state derived from a boundary | Eligible observations establish non-detection under the declared coverage contract, or detect the forbidden predicate |
| `guardrail` | Condition that must remain true during pursuit | Eligible observations establish the protected predicate across the declared window and account for coverage gaps |
| `antecedent` | Condition believed to support an experience or outcome, whether controllable or external | Condition exists; no claim that it guarantees the outcome |
| `epistemic` | Knowledge required for responsible choice | Evidence reaches declared adequacy or uncertainty bound |
| `authority` | Access, consent, or approval requirement | Exact accepted authority evidence exists and is current |
| `process_integrity` | Required integrity of pursuit | Audit confirms required review or provenance occurred |
| `model_quality` | Fitness of a model for a named use | Predeclared cohort evaluation beats baseline and passes diagnostics |

`temporalMode`:

- `point`
- `deadline`
- `window`
- `recurring`
- `continuous_guard`

`scopeRole`:

- `local`
- `inherited`
- `bridge`

This allows, for example, a recurring bridge guardrail or a deadline-bound local authority criterion without inventing a new enum member. Experiential claims should generally combine an outcome criterion assessed by the responsible person with separately labeled antecedent criteria. Antecedents must never be presented as deterministic causes unless supported by an appropriate causal contract.

### Derived assessment states

One overloaded checkbox is insufficient, but duplicating current evaluation and evidence state inside an immutable criterion would create two sources of truth. The criterion stores only its definition and lifecycle. A version-bound `CriterionStateProjection` derives four orthogonal dimensions from frozen context and eligible records selected by the verification policy and any explicit adjudication—not simply whichever record was appended last.

`applicabilityState`:

- `active`
- `inactive`
- `indeterminate`
- `error`

`satisfactionState`:

- `not_evaluated`
- `holds`
- `does_not_hold`
- `partially_observed`
- `indeterminate`
- `disputed`

`evidenceHealth` is recorded per required check/evidence slot:

- `missing`
- `pending_review`
- `accepted_current`
- `accepted_stale`
- `conflicting`
- `ineligible`

The criterion-level evidence summary preserves every required slot, optional/pending item, dependence group, and conflict; it does not force possibly coexisting conditions into one lossy enum. A derived blocking label may use a documented precedence (`conflicting`/`ineligible`, then `missing`/`stale`, then `pending_review`, then `accepted_current`) only over required slots, while still exposing the underlying set.

`pursuitState` is recorded per route/work package:

- `no_path`
- `planned`
- `active`
- `blocked`
- `monitoring`
- `not_needed`

The criterion-level pursuit summary may therefore show, for example, one active route and one blocked alternative at the same time. A single “blocked” badge cannot hide an available route, and one active task cannot hide that required coverage is still missing.

Derived operational attention can be `healthy`, `at_risk`, `blocked`, `overdue`, `needs_review`, or `unknown`, but it must retain the underlying dimensions and reasons. “Pass” and “fail” are reserved for a verification check. Evaluations record whether the criterion's stated predicate was observed true, false, indeterminate, or disputed; the projection applies `polarity` to derive `holds` or `does_not_hold`. This makes an anti-criterion inspectable without inverting raw observations or pretending absence was measured when it was not. Concurrent eligible evaluations that disagree project as `disputed` or `indeterminate` under the frozen conflict rule until an authorized adjudication resolves their use; timestamp order is never an implicit truth rule.

When evidence expires, a previously holding criterion projects with `evidenceHealth = accepted_stale` and unresolved/indeterminate current satisfaction; expiry alone is never negative evidence. It can project as `does_not_hold` only when eligible current observations and the resolution policy support that conclusion. Current-state, dependency, or ISA changes can also make the prior evaluation inapplicable or semantically stale. The old evaluation record remains immutable. Projection caches are keyed by artifact semantic root, current-state snapshot, evaluation-selection receipt, exact assumption/measurement revision set, evaluation context, and implementation/rule versions, so unrelated ledger appends do not invalidate them and they remain safely disposable.

### `VerificationPolicy`

Each leaf criterion has exactly one authoritative verification policy so competing test documents cannot drift. The policy may contain multiple checks and an explicit `all`, `any`, or `at_least` combiner when honest evaluation requires independent modalities. It includes:

- Criterion ID, exact criterion-revision hash, and owning artifact version.
- One or more typed checks and their aggregation rule.
- Check or adjudication procedure for each check.
- Measurement-definition revision, threshold, and units when quantitative.
- Scope, sampling frame, and evaluation window.
- Observation-coverage contract: monitored population/time, detection sensitivity, expected latency, downtime/gaps, and what—if anything—non-detection permits the evaluator to conclude.
- Required evidence roles and minimum quality.
- Versioned evaluator-capability ID plus the person, authority, or service allowed to perform the check.
- Independence requirements.
- Freshness or recurrence policy.
- Missing-data and disputed-result policy.
- False-positive, false-negative, and metric-gaming risks.
- For inferential checks, the declared statistical framework, estimand, uncertainty output, error or loss criterion, minimum effective sample information, stopping rule, multiplicity handling, and robustness/sensitivity analyses.
- Whether evaluation may be automated, must be reviewed, or must be externally approved.
- Earliest admissible evidence time, information cutoff, and optional preregistration lock time.
- Computational budget and incomplete-result policy for automated checks.

Supported verification types should include:

- `deterministic_assertion`
- `quantitative_threshold`
- `windowed_rate`
- `document_or_artifact_review`
- `human_experience_rubric`
- `external_authority_approval`
- `statistical_model_evaluation`
- `forecast_resolution`
- `causal_identification_gate`
- `cross_system_probe`

“Universal” claims must be translated into an honest bounded scope. Finite tests may establish a declared empirical or operational guarantee, not metaphysical universality. A continuous guard or anti-criterion cannot pass merely because no incident was logged: its policy must establish observation coverage, detection limitations, and the treatment of monitoring gaps. Gaps normally yield `indeterminate`; they are not silently imputed as safe periods.

A policy changed after admissible evidence begins creates a new policy revision and cannot retroactively certify the old evaluation window. The impact preview identifies possible outcome-aware threshold changes, leakage, optional stopping, multiplicity, or evaluator conflicts. Frequentist error guarantees, Bayesian posterior statements, conformal coverage claims, and decision-theoretic loss summaries retain their own semantics and are never relabeled as one another. Multiple checks do not permit evidence-counting theater: the combiner, independence rule, and minimum eligible evidence are frozen before evaluation.

Evaluator capabilities publish input/output schemas, supported verification types, determinism or seed behavior, side effects, locality, trust level, computational limits, authority requirements, and semantic version. Missing or incompatible capabilities make the check unavailable; they never fall back to a similarly named tool. Built-ins and future plugins use the same registry, but third-party evaluators remain proposal-only until their isolation, identity, and promotion evidence satisfy the operations plan.

### `CriterionEvaluationRecord`

Criterion evaluation is append-only and version-bound. Each record needs:

- Evaluation ID.
- Artifact ID and version.
- Criterion ID and exact criterion-revision hash.
- Verification-policy revision and hash.
- Current-state snapshot, exact assumption revisions, and measurement-definition revisions used.
- Evaluated timestamp and evaluation window.
- Per-check results plus the frozen combiner result.
- Observed predicate result: `observed_true`, `observed_false`, `partially_observed`, `indeterminate`, or `disputed`; polarity is applied only in the derived state projection.
- Evidence links and evidence roles.
- Evaluator identity and authority.
- Tool or method provenance.
- Threshold inputs and computed value where applicable.
- Uncertainty, disagreement, or exception notes.
- Eligibility and independence diagnostics.
- Idempotency key and optional adjudication/supersession reason.
- Result hash.
- Superseded evaluation link when reevaluated.

No mutable flag on a criterion should be the only record of why it is considered satisfied.

### Epistemic and probabilistic semantics

The system must preserve the kind of uncertainty a method actually supports instead of manufacturing one universal “confidence” field:

- Deterministic checks return a result within a declared environment and input boundary; they do not assign a probability of universal correctness.
- Statistical estimates retain the estimand, sampling/assignment mechanism, point estimate or distribution, interval semantics, effective sample information, missingness assumptions, and model diagnostics.
- Forecasts retain the event/quantity definition, horizon, information cutoff, conditioning set, predictive distribution, reference class or baseline when applicable, and calibration domain.
- Expert or user elicitations identify whose belief was elicited, the protocol, timestamp, conditioning information, aggregation rule, and whether the number is a personal credence rather than an empirical frequency.
- Human-experience criteria privilege the report of the person whose experience is being assessed within their declared authority. A proxy observer or model cannot overrule that report; absence of a report is indeterminate, not a negative experience.

Within a declared exhaustive outcome space, a probability measure must be coherent and normalize to one; finite categorical probabilities must sum to one within a frozen numeric tolerance, while continuous outputs use valid densities/distributions rather than a nonsensical finite sum. If the outcome space may omit possibilities or the model cannot justify its probabilities, that is recorded as model incompleteness or ambiguity rather than repaired by assigning arbitrary mass or treating ignorance as a uniform distribution. Missing data are handled by the frozen policy, with sensitivity analysis when conclusions depend on the missingness mechanism. Dependence between evidence, criteria, outcomes, or forecast errors must be modeled or conservatively bounded when aggregation affects a decision; independence is never inferred from distinct record IDs. Point estimates may be shown for convenience only beside the uncertainty and validity information material to the decision.

Aleatory/epistemic, parameter/model, or within/between-source decompositions are recorded only when the method supports them and the decomposition matters to action; the product must not imply that those categories are uniquely identifiable in every model. Model averaging or ensemble spread is not automatically total uncertainty, and disagreement between models is not automatically calibrated probability mass.

Repeated looks, adaptive stopping, model selection, subgroup search, and multiple criteria can invalidate nominal error guarantees. A verification policy that makes an inferential pass/fail claim must either preregister and honor its design or use a method valid for its actual adaptive process. Exploratory findings remain labeled exploratory until independently confirmed or evaluated under a valid post-selection contract.

For stochastic algorithms, a random seed is provenance—not a guarantee of reproducibility across hardware, concurrency, library, or accelerator changes. Receipts record the execution environment and determinism level; Monte Carlo or randomized results report convergence diagnostics, effective samples/repetitions, and numerical uncertainty when material. A deterministic replay claim is allowed only for a declared platform/configuration that passes replay tests; otherwise the contract promises distributional or tolerance-bounded reproducibility.

### Evidence roles

An evidence link must name its role:

- `supports`
- `refutes`
- `resolves`
- `authorizes`
- `measures`
- `context_only`
- `provenance_only`

Accepted evidence can still be ineligible for a particular criterion because it is stale, dependent, duplicated, outside the declared population, collected after the information cutoff, or produced by the same process it is supposed to independently verify.

Eligibility is recorded per evidence-to-check link, not as a global property of the evidence. The link names the verification requirement, observed and available times, admissible extracted fields or transform, dependence group, eligibility result, and exclusion reason. One evidence record may therefore be eligible for one criterion, context-only for another, and temporally leaked for a third without being copied or relabeled.

Evidence time is bitemporal: `observedAt` describes when the underlying event or state occurred, while `availableAt`/`recordedAt` describe when it could legitimately enter an analysis. Corrections and retractions append superseding records; they never rewrite what was available at an earlier forecast cutoff. Evaluations, forecasts, and backtests select evidence by the appropriate time axis and record late-arrival handling, preventing hindsight leakage while allowing current-state views to use later corrections transparently.

### Fog

`FogEntry` needs:

- Stable ID.
- Precise question if one can be stated.
- Why it matters.
- Current reason it cannot become a criterion.
- Affected vision, criteria, decisions, and routes.
- Potential information sources.
- Estimated decision impact, affected decision thresholds, and an explicit materiality rating with provenance; a numeric expected value is allowed only when a compatible decision model and update distribution exist, otherwise use a qualitative/interval assessment.
- Optional research budget, stop rule, and next observation date.
- Owner and review trigger.
- Disposition state.
- Resulting criterion, decision, out-of-scope declaration, accepted residual uncertainty, or transferred child-ISA reference.

Fog states:

- `captured`
- `question_stated`
- `researchable`
- `blocked`
- `graduated_to_criterion`
- `resolved_by_decision`
- `accepted_residual_uncertainty`
- `transferred`
- `dropped_with_rationale`

A bounded task cannot close with undispositioned in-scope fog. A persistent project or life ISA may retain active fog indefinitely, but every substantial execution run must state which fog was in scope and how it was dispositioned.

The system should prioritize fog by expected ability to change a decision, protect a criterion, or unblock articulation—not by how easy the question is to answer. Research may stop with accepted residual uncertainty when its frozen cost, time, risk, or information-value boundary is reached. “More research” is never an automatic recommendation.

### Decisions and learning

Existing `DecisionRecord` history should gain optional ISA links. A decision entry should record affected criterion IDs, fog IDs, considered options, rejected options, rationale, assumptions, authority, reversibility, and redecision triggers.

`LearningRecord` should use a strict structure:

- `conjecture`
- `refutedOrUpdatedBy`
- `learned`
- `artifactChanged`
- `affectedCriterionIds`
- `decisionOrEvidenceIds`
- `recordedAt`

Routine activity is not learning. A learning record exists only when understanding of reality, intent, measurement, or method changed.

### Criteria-to-decision mapping

Criteria define desired predicates; they do not implicitly define utility weights. A versioned `CriterionDecisionLink` explicitly states how one criterion participates in one decision:

- `feasibility_gate`: an applicable hard criterion excludes actions that cannot satisfy or protect it.
- `consequence_measure`: the criterion's measurement contributes a named consequence with units and scale.
- `information_target`: uncertainty about the criterion can change action.
- `stopping_or_redecision_trigger`: evidence about the criterion changes posture after action begins.
- `context_only`: the criterion explains the decision but is not numerically aggregated.

Any utility transform, target, direction, normalization range, weight, ambiguity range, and double-counting group remains part of the approved decision contract. The system never infers preference weights from criterion order, number, wording, obligation tier, or evidence volume. It warns when multiple criteria reuse the same underlying measure or causal pathway in a way that could double-count value.

The decision contract also declares the admissible actions, action-conditioned consequence model, time preference, risk and ambiguity treatment, resource opportunity costs, and choice rule. It distinguishes one-shot choices from sequential policies; a sequential contract freezes decision/observation times, state transitions, information available at each stage, recourse, commitment, and stopping/redecision rules so future information is not used early and option value is not ignored. Supported rules may include expected utility, constrained or chance-constrained choice, stochastic dominance, satisficing, minimax regret, and robust sensitivity analysis; the UI must not silently default among them when the choice could change. Partial orders such as stochastic dominance may leave options incomparable and must not be forced into a total ranking. Hard constraints and protected rights are feasibility gates, not very large negative utilities. A recommendation reports ties, incomparability, dominated options, sensitivity regions, and residual model uncertainty rather than inventing a uniquely “best” action.

For information gathering, value-of-information analysis uses the same frozen decision contract. Under an expected-utility contract it compares expected decision value under the proposed observation policy with the current policy, net of money, delay, risk, privacy, and option-expiry costs, and distinguishes sample information from the generally hypothetical perfect-information upper bound. Under robust, regret, satisficing, or partial-order rules it reports the corresponding rule-specific value or reduction in ambiguity and does not mislabel that quantity as expected value. It refuses a positive-value claim when the required joint distribution, observation model, update rule, or preference/choice rule is unavailable.

## Intent and pursuit trace graph

The ISA must not duplicate the existing planning graph. Add typed cross-graph trace edges between stable records. Normative derivation edges among statements, principles, constraints, and criteria are pinned in the approved manifest. Pursuit, decision, task, forecast, evidence, monitor, and evaluation edges live in append-only operational trace ledgers selected by explicit cutoffs, so ordinary execution does not create a new ISA revision.

Suggested relations:

- `derived_from_statement`
- `derived_from_principle`
- `enforces_constraint`
- `protects_criterion`
- `pursues_criterion`
- `causal_hypothesis_for_criterion`
- `measures_criterion`
- `threatens_criterion`
- `requires_criterion`
- `informs_decision`
- `resolves_fog`
- `forecast_for_criterion`
- `evidence_for_criterion`
- `monitor_for_criterion`
- `invalidates_if_changed`
- `bridges_to_criterion`

Trace edges carry globally unique source and target IDs, exact source and target revision hashes, relation, provenance, rationale, lifecycle, authoring source, and validity interval. Proposed AI-derived edges remain `review_needed`; deterministic structural edges are labeled derived and reproducible. Generic “strength” is forbidden unless the relation defines what that scale means. `pursues_criterion` records intended purpose, not effectiveness. `causal_hypothesis_for_criterion` records a defeasible mechanism and assumptions, not an identified effect; only a linked causal contract may support a causal claim.

The storage layer maintains forward and reverse indexes by artifact, entity, revision, and relation. Impact and coverage traverse only relation types relevant to the question, record visited nodes and limits, and return either a complete structural proof over the frozen recorded graph or an explicit budget-ended partial receipt. Such a proof says nothing about unrecorded real-world dependencies. Transitive-closure caches are optional disposable accelerators, never authoritative state.

### Coverage audit

Coverage should be computed from named surfaces rather than a criterion count floor.

The audit must detect:

- Reviewed intent facets with no container criterion.
- Container criteria without probe-able leaves.
- Containers with contradictory or impossible satisfaction composition.
- Leaf criteria without authoritative verification policies.
- Criteria without intent or derived-claim anchors.
- Conditional criteria whose applicability can never activate, can hide a hard guardrail, or references retired decisions and routes.
- Required criteria with no route, task, decision, experiment, monitor, or accepted explanation that the state is already satisfied.
- Tasks and analyses that trace to no criterion, decision, fog item, or safety obligation.
- Out-of-scope declarations and hard constraints with no anti-criterion where a probe is possible.
- Cross-domain compound criteria that need splitting.
- Contradictory criteria or ungoverned stakeholder tensions.
- Criteria whose evaluator lacks authority.
- Statistical claims without population, window, baseline, or missing-data policy.
- Statistical claims with unhandled multiplicity, adaptive stopping, dependence, selection, or distribution-shift risks.
- Quantitative claims without a frozen measurement definition.
- Continuous guards or absence claims without a detection and observation-coverage contract.
- Accepted assumptions without provenance, review triggers, or downstream links.
- Experiential outcomes represented only by proxy antecedents.
- Circular verification where the same unreviewed model output both creates and “proves” the criterion.
- Action recommendations that compare passive predictions as though they were intervention effects.
- Probabilities missing an event/quantity, conditioning context, horizon, information cutoff, source method, or calibration/validity boundary.
- Evaluation automation whose declared authority, independence, or computational completeness is insufficient.
- Orphaned or revision-stale trace links.
- Criteria that add articulation cost without changing scope, action, verification, protection, or decision quality.

The audit returns errors, warnings, and advisory improvements. Structural coverage over approved facet IDs is deterministic. Natural-language suggestions about a possibly omitted facet or weak semantic match remain advisory until a person accepts the facet or trace. The audit must never auto-approve generated facets, criteria, or semantic mappings.

## Hierarchy and bridge criteria

Large efforts use a primary-parent forest of ISAs rather than a monolith. Each ISA has at most one inheritance parent, which makes constraint provenance and precedence deterministic. Shared initiatives, cross-cutting goals, and many-to-many relationships use typed dependencies and bridge links rather than multiple inheritance.

Hierarchy rules:

- A `HierarchyMembershipDefinition` is owned once by the parent ISA, names stable parent/child lineage IDs and allocation semantics, and is indexed in both directions. The child does not embed a mirrored membership revision in its semantic root, avoiding cyclic hashes and contradictory dual ownership.
- Every hierarchy evaluation or plan freezes a `HierarchyEvaluationContext` containing the exact parent/child approved semantic roots, membership revisions, and inheritance-closure hash used. Updating a child does not rewrite the parent ISA, but it makes prior aggregate assessments historical/stale until a new context is evaluated.
- Membership and primary-parent indexes are reciprocal as projections, validated acyclic, and rebuildable from the single-owned definitions.
- Adding or reparenting a child is a workspace-level atomic approval group: it validates the unique-primary-parent constraint, retires the old parent's membership in a new parent manifest when necessary, adds the new membership, creates a child manifest with the new effective inherited-component closure, previews all involved blast radii, and commits every approval event or none. A transient or partial zero/two-parent or old-inheritance state is invalid.
- Hard constraints inherit downward unless explicitly scoped otherwise.
- A child may strengthen but not silently weaken an inherited constraint. Its approval freezes the exact effective inherited component revisions, origin IDs, and closure hash, not a reciprocal parent-manifest pointer.
- Conflicting inherited constraints block approval until a scoped exception is explicitly authorized at the source that owns the constraint.
- Principles inherit as guidance and require an explicit conflict record when not followed.
- Out-of-scope declarations inherit only when their declared scope includes the child.
- Parent criteria can be allocated across children but remain unresolved until the required child evidence and bridge criteria hold.
- Child satisfaction does not imply parent satisfaction when the parent includes integration or emergent outcomes.
- Bridge criteria verify seams between children, systems, stakeholders, or time horizons.
- V1 bridge criteria live on the least common owning ancestor and reference exact participant revisions; a separate seam artifact is deferred until a demonstrated case cannot fit this rule.
- Participants with no common owning ancestor must first be grouped under an explicitly approved integration ISA or remain separate with a dependency record; the system cannot fabricate an aggregate completion claim across unrelated roots.
- Changes run a downstream blast-radius pass before approval.

Portfolio and life-direction ISAs should use this hierarchy while preserving the existing distinctions among goal hierarchy, resource allocation, protected reserves, affected people, life seasons, recurring practices, and route-specific work.

## Progress and health projections

Present separate, labeled views:

### Articulation coverage

- Named goal surfaces covered by container criteria.
- Leaf criteria with complete verification policies.
- Active fog by materiality and decision impact.
- Stakeholder and authority coverage.

### Criterion state

- Currently applicable required criteria whose predicates hold.
- Required criteria that do not hold.
- Required criteria that are indeterminate, stale, disputed, or not evaluated.
- Target and stretch criteria by state, separately from required criteria.
- Protected and anti-criteria at risk.
- Recurring criteria by current window and trend, without converting adherence history into a forecast.

### Evidence health

- Current accepted evidence.
- Stale accepted evidence.
- Conflicting evidence.
- Pending review.
- Missing required evidence.

### Pursuit state

- Criteria with credible routes.
- Criteria blocked by dependencies or authority.
- Active tasks and experiments.
- Untraced work.
- Route and decision review triggers.

### Epistemic state

- Material uncertainties.
- Forecasted uncertainties.
- Insufficient-history boundaries.
- Resolved forecasts and model-evaluation status.
- High-value information opportunities.

No aggregate “ISA score” should ship initially. If a later summary is introduced, it must be a transparently labeled decision aid rather than a claim of objective progress.

An artifact may display “required state currently holds” only when the root composition proof resolves true over the currently applicable required branches—including declared `any` and `at_least` alternatives—all evidence used in that proof is current, no required bridge is unresolved, and no protected anti/guardrail criterion is disputed or does not hold. The proof receipt lists selected alternative branches, inapplicable branches, and excluded stale evidence. This is a time- and snapshot-bound assessment, not a permanent `complete` property of the artifact.

## Change, reopening, and blast radius

Every ISA candidate revision should produce a non-mutating preview that classifies:

- Added, edited, split, merged, retired, and unchanged criteria.
- Changed intent anchors.
- Changed scope, horizon, thresholds, resolution rules, evidence requirements, or authority.
- Newly derived or removed anti-criteria.
- Fog graduations and dispositions.
- Affected tasks, routes, decisions, monitors, evidence mappings, and child ISAs.
- Criterion evaluations that remain valid, become stale, or must be withdrawn from the current projection.
- Omndiction scenarios and forecasts whose target, policy, event, horizon, or decision purpose changed.
- Approved project integrations or operating guides requiring regeneration.
- Assumption, measurement-definition, applicability, composition, and current-state dependencies affected.
- Whether impact traversal completed, ended at a declared boundary, or exhausted its budget.

Impact analysis is sound only relative to the frozen schema, recorded dependency graph, rule versions, and declared traversal boundary. A complete traversal proves that every recorded dependency in that boundary was considered; it cannot prove that people captured every real-world dependency. Each receipt therefore binds the relevant normative roots and operational ledger/index cutoffs, reports dependency-graph health, orphan/untyped-edge warnings, boundary assumptions, and a completeness class of `complete_recorded_graph`, `bounded_partial`, or `unknown_due_to_integrity_error`. Approval verifies that those inputs are unchanged or requires a refreshed impact receipt, closing the preview/apply race. Product copy must not shorten `complete_recorded_graph` to “all consequences.”

Conservative invalidation rules:

- Only changes to an enumerated presentation-only field may preserve evaluations automatically. Rewording a criterion, resolution rule, adverse observation, scope, or rationale is treated as potentially semantic; a person may approve an explicit `semantics_unchanged` override with rationale and named authority, but that attestation does not prove semantic equivalence. Governed criteria require independent review or conservative invalidation; an AI similarity judgment cannot silently preserve validity.
- Scope, threshold, horizon, resolution, or authority changes invalidate affected evaluations.
- Applicability, composition, measurement, assumption, evidence-eligibility, or verification-policy changes invalidate every recorded dependent projection and evaluation reached by the relevant relation rules; incomplete or unhealthy dependency coverage causes conservative blocking or broader staleness rather than a false claim of exactness.
- Parent changes invalidate descendants only when inherited content or trace meaning changes.
- With a healthy complete recorded dependency graph, a changed criterion stales the forecasts and tasks reached through relevant relations rather than every analysis in the case. If dependency coverage is incomplete, the receipt may conservatively widen staleness and must say so.
- Historical evidence and evaluations remain immutable even when no longer current.
- Approval requires the exact candidate and impact-preview hash.

When a traversal budget ends, approval is blocked for changes that could weaken a hard constraint, authority condition, protected criterion, or verification boundary. Lower-risk presentation changes may proceed only if a schema-level comparison establishes that every semantic field and semantic reference is byte-for-byte unchanged; a bounded graph traversal alone cannot prove this.

## Omnplanning implementation surfaces

### Domain and validation

Add dedicated modules rather than expanding `src/domain/schema.ts` indefinitely:

- `src/idealState/contracts.ts`
- `src/idealState/validation.ts`
- `src/idealState/coverage.ts`
- `src/idealState/verification.ts`
- `src/idealState/trace.ts`
- `src/idealState/revision.ts`
- `src/idealState/markdown.ts`
- `src/idealState/hierarchy.ts`

Generated schemas and CLI help must document every public field. Validation errors must identify exact paths and actionable repairs.

### Scale and performance architecture

M0 must freeze reference hardware and committed benchmark fixtures at three sizes:

- Small: up to 50 criteria and 250 trace edges.
- Medium: up to 500 criteria and 5,000 trace edges.
- Large: up to 5,000 criteria and 50,000 trace edges in one artifact, with hierarchy benchmarks spanning at least 50,000 criteria through bounded slices.

The implementation should meet these initial budgets on the reference host, with final numbers ratified from measured baselines before M1 freezes storage:

- Warm summary, exact-ID lookup, search, and filter p95 at or below 200 ms for a large artifact.
- Initial small-artifact workspace ready within 500 ms after the shell is loaded; large-artifact overview within 1 second without rendering the full tree.
- Small validation and coverage audit below 250 ms; medium below 2 seconds.
- Large validation, impact, portable export, and hierarchy audits run as cancellable bounded jobs, report progress, and target completion below 10 seconds.
- No operation materializes an entire large hierarchy when a bounded ancestor, descendant, or relation slice suffices.

Required mechanisms include normalized rows, structural sharing, indexes on stable IDs and both trace directions, cursor pagination, incremental validation over changed components, memoized pure projections keyed by semantic inputs, virtualized trees/tables, lazy detail loading, compact CLI output with retrieval hints, and output-size ceilings. Benchmarks report fixture size, visited nodes, cache state, warmup protocol, repetitions, percentile method, variability, elapsed time, peak memory, and completeness guarantee on the frozen reference environment. Performance regressions fail release by both absolute budget and a reviewed relative threshold, using a noise policy that prevents one anomalous run from masquerading as either a regression or a pass.

Large operations use persisted `ISAJobRecord`s with frozen input hashes, operation/capability version, budget, progress counters, cancellation request, terminal status, output hash, and diagnostics. Restart marks abandoned workers interrupted and permits explicit retry from the same immutable inputs; no partial audit, impact, export, or reconciliation result may mutate canonical state. Structured logs and traces record operation IDs, entity counts, cache behavior, timings, and error codes while excluding sensitive statements and evidence bodies by default.

### Storage and events

Add versioned migrations for:

- ISA artifact identities, normalized immutable component revisions, candidate/approved manifests, and approval events.
- Atomic multi-manifest approval groups for hierarchy reparenting and other declared cross-artifact invariants.
- Criterion evaluation records.
- Normative and operational trace edges plus both-direction indexes.
- Current-state snapshots, assumption and measurement revisions, gap-projection cache keys, exception grants, and exception lifecycle events.
- Fog dispositions.
- Learning records.
- Scope-package and reconciliation receipts with governed expiry/cleanup.
- Persisted ISA job records when the existing compute-run contract cannot represent progress, restart recovery, or cancellation.
- ISA-specific idempotency and approval receipts where existing general records are insufficient.

Semantic events should include candidate creation/abandonment, approval, criterion evaluation/adjudication, fog disposition, hierarchy approval-group commit, and learning append. Evaluation staleness and invalidation are derived from changed dependency hashes rather than appended as a competing mutable truth; notification events may record that the derived condition was surfaced. Projection rebuild and archive round-trip must reproduce identical current state and hashes.

Each semantic stream records a monotonic sequence, previous-event hash, canonical payload hash, transaction/approval-group ID, and ledger-head checkpoint so accidental deletion, insertion, or reordering is detectable. Hash chaining is tamper-evidence relative to a trusted external checkpoint, not protection from an attacker who can rewrite the database and every local checkpoint; the threat model must state that boundary and reserve signatures or externally anchored roots for a future stronger audit mode.

Workspace diagnostics must verify referential integrity and trusted-hash consistency for manifest/component references, event order, ledger heads, index coverage, projection hashes, orphan records, expired jobs/packages, and cross-repository contract manifests. Producer authentication is a separate control and must not be inferred from matching hashes. Repair is preview-first and limited to rebuilding disposable projections/indexes or quarantining unreachable temporary records; it cannot synthesize missing semantic events, evidence, or approvals.

### Candidate concurrency and reconciliation

Every candidate records its exact base approved version/revision ID, semantic-root hash, and manifest-envelope hash. Approval uses optimistic concurrency over that complete base identity: even a newer approval with semantically identical content is a changed base whose provenance/lifecycle events must be acknowledged. If the approved base changed, the operation returns a structured three-way diff and requires explicit rebase or abandonment; last-write-wins is forbidden.

Reconciliation operates by stable entity IDs and revision ancestry:

- Independent component changes can merge deterministically.
- Concurrent changes to the same semantic field produce a conflict.
- Presentation-only and semantic conflicts remain distinguishable.
- Delete/edit, split/edit, hierarchy, constraint, and verification-policy conflicts always require review.
- A rebase reruns validation, coverage, and impact and produces a new approval hash.

The initial release remains single-user and local, but this contract protects concurrent browser tabs, CLI/API calls, background jobs, and multiple agent work contexts without pretending to provide collaborative identity or CRDT semantics.

### Scoped work packages for fresh contexts

Large artifacts need a safe way to give one human or agent only the context required for a coherent unit of work. Omnplanning should generate a derived `ISAScopePackage` containing:

- Source artifact ID and complete base identity: approved version/revision, semantic-root hash, and manifest-envelope hash.
- Optional exact current-state snapshot, evaluation-selection receipt, gap-assessment hash, and cutoff when the assignment depends on present reality.
- Selected criteria and required ancestors.
- Applicable inherited constraints, principles, stakeholders, and authority boundaries.
- Relevant fog, verification policies, assumptions, measurement definitions, and trace edges.
- The exact task, decision, forecast, or audit assignment.
- Allowed proposal operations and prohibited mutations.
- A disclosure/redaction manifest, package hash, expiry, and computation budget.

The package is never authoritative. A worker returns a typed proposal with stable IDs, evidence/provenance stubs, tests or checks performed, and package hash. Deterministic reconciliation validates the ISA base and every frozen descriptive dependency. An ISA change invokes the ordinary three-way rebase path; a current-state, evidence-selection, assumption, measurement, authority, or gap change reruns affected validation and marks conclusions that need refresh rather than treating an unchanged ISA root as sufficient. This preserves context quality and enables parallel thinking without allowing an excerpt to become policy.

### Interview and compilation

Authoring uses risk- and consequence-aware governance profiles rather than one maximal form:

- `essential`: a bounded low-consequence effort; literal goal, scope, required leaves, two-sided resolution, verification, and fog disposition.
- `standard`: a substantial project; adds current-state snapshot, stakeholders, principles/constraints, anti-criteria, assumptions, trace coverage, and maintenance.
- `governed`: safety-sensitive, regulated, high-cost, multi-stakeholder, irreversible, or model-dependent work; adds explicit authority, independent review, preregistration where relevant, privacy review, impact proof, and stricter evidence policies.

The system derives a minimum profile from declared domain flags, irreversibility, affected people, data sensitivity, external authority, and decision stakes, and it asks targeted follow-ups when those inputs are absent or contradictory. Unknown risk inputs cannot justify a lower profile. A user may elevate it. Downgrading below the derived minimum requires resolving the triggering fact with provenance, not clicking through a warning. This classifier is a workflow safeguard, not a guarantee that undeclared hazards were discovered. Profiles change completeness obligations, not the meaning or truth standard of a criterion.

Extend adaptive interviewing to elicit, in a human order:

1. Literal goal and why it matters.
2. Current problem and current reality.
3. Experiential vision.
4. Minimum acceptable state.
5. Protected conditions and unacceptable outcomes.
6. Stakeholders, authority, and consent.
7. Principles and hard constraints.
8. Observable outcome evidence.
9. Maintenance and recurrence.
10. Material unknowns and decisions.
11. Potential metric-gaming or proxy failure.

Compilation produces a candidate ISA, never an approved one. The user can edit every interpretation and see which words are literal versus derived.

Versioned criterion-pattern packs may propose common structures such as software release integrity, website launch, external approval, recurring maintenance, experiment stopping, or model evaluation. A pattern records its provenance, assumptions, domain boundary, and version; applying it creates ordinary review-needed components. Patterns never become an implicit universal ontology and never auto-approve values or thresholds.

Before approval, an **intent preflight** should challenge the candidate from several angles: omitted stakeholders, proxy failure, perverse incentives, ways every task could complete while the outcome fails, ways the metric could pass while the vision fails, irreversible commitments, missing maintenance, and cheaper reversible probes. Deterministic checks run locally; optional assistant suggestions remain labeled conjectures.

### Planning integration

- Backward planning begins from active criteria in an approved ISA revision, not only an undifferentiated outcome string.
- Decomposition requires every proposed atomic task to trace to a criterion, fog item, decision, dependency, or safety obligation.
- Route analysis reports criterion coverage, threatened criteria, and unsatisfied authority gates.
- Required applicable criteria and hard constraints gate feasibility before target/stretch utility; no weight can compensate for violating them.
- When the declared ideal state is proven inconsistent within the supported rule fragment, or no feasible route is found under the declared search space and current constraints, analysis returns an unsatisfiable core when available or a budget-bounded conflict/search receipt plus candidate revisions for review. Failure to find a route is never reported as proof that no route exists unless the algorithm's completeness conditions are met and recorded.
- Planning methods preserve criterion IDs through task proposals and project integration.
- Critical paths remain task-duration constructs and are not mislabeled as ideal-state progress.
- Evidence-selection analysis uses verification gaps and decision relevance.
- Value-of-information requests identify the exact fog or epistemic criterion they could resolve.
- Operating guides begin with ideal-state conditions and show how each phase produces or protects evidence for them.

Every recommended route should carry a `PursuitCoverageReceipt`: source ISA/current-state/exact-assumption/measurement/decision-contract hashes, applicable required criteria, the work or already-current evidence mapped to each, protected criteria and monitors, unsupported criteria, active exceptions, causal hypotheses, and the route search/feasibility guarantee. It distinguishes “recorded coverage,” “predicted likelihood of producing the state,” and “verified state”; none implies either of the others. A recommendation with incomplete recorded coverage is labeled exploratory and cannot enter the ordinary approval path as a complete route.

### Evidence and execution integration

- Accepted evidence remains separately reviewed under the existing evidence contract.
- Task completion evidence can be proposed as criterion evidence but never automatically accepted for that role.
- Criterion evaluation verifies exact evidence-role coverage.
- Monitors attach to recurring/continuous criteria, guardrails, anti-criteria, assumptions, and expiring evidence.
- Triggered monitors can mark a criterion at risk or request reevaluation; they do not silently rewrite it.
- Replanning previews show which criterion states and verification obligations motivate the change.

### Web workspace

Add an **Ideal state** workspace with progressive disclosure:

- Intent header with literal and interpreted views.
- Problem, vision, goal, guardrails, stakeholders, and scope editor.
- Criterion tree with role/time/scope facets, derived state, evidence health, and trace indicators.
- Criterion detail drawer with two-sided resolution, adverse observations, verification policy, evidence, evaluations, lineage, and affected work.
- Fog queue ordered by decision impact and review trigger.
- Coverage and contradiction audit.
- Trace view from intent to work to evidence.
- Revision comparison and blast-radius approval.
- Hierarchy view for parent, child, and bridge criteria.
- Export/import controls.

The same data should support task-oriented lenses rather than forcing every user to navigate the ontology directly:

- **Define:** intent, boundaries, criteria, fog, and preflight.
- **Decide:** material uncertainties, alternatives, action-conditioned versus descriptive outputs, assumptions, declared choice rule, sensitivity/ties, and what information could change action.
- **Pursue:** next actions, blockers, authority gates, and protected conditions.
- **Verify:** evidence and observation-coverage gaps, expiring evidence, checks, statistical validity boundaries, disputes, and current-state comparison.
- **Learn:** changed assumptions, refutations, decisions, revisions, and reopened criteria.

The interface must remain usable for a small ISA. An essential-profile artifact should open as a short guided page, while advanced hierarchy, statistical verification, and trace controls appear on demand. Large trees and traces use search, breadcrumbs, saved filters, virtualization, and bounded neighborhood views; graph visualization is an optional projection, never the only navigation method.

### CLI

Proposed command families:

```text
omnplan ideal-state create --case <id> --input <json>
omnplan ideal-state seed --case <id>
omnplan ideal-state show --case <id> [--version <n>]
omnplan ideal-state audit --case <id>
omnplan ideal-state diff --case <id> --candidate <file>
omnplan ideal-state approve --case <id> --candidate <file> --approve-hash <hash>
omnplan ideal-state export --case <id> --format markdown|json --profile human|resume|portable|audit
omnplan ideal-state import-preview --case <id> --input ISA.md
omnplan ideal-state trace --case <id> [--criterion <id>]
omnplan ideal-state impact --case <id> --candidate <file>
omnplan ideal-state next --case <id> [--limit <n>]
omnplan current-state snapshot-preview --case <id> --input <json>
omnplan current-state snapshot --case <id> --input <json> --approve-hash <hash>
omnplan gap assess --case <id> [--snapshot <id>]
omnplan criterion evaluate-preview --case <id> --criterion <id> --input <json>
omnplan criterion evaluate --case <id> --criterion <id> --input <json> --approve-hash <hash>
omnplan assumption list --case <id> [--state stale|refuted]
omnplan measurement show --case <id> --metric <id>
omnplan fog list --case <id>
omnplan fog disposition-preview --case <id> --fog <id> --input <json>
omnplan fog disposition --case <id> --fog <id> --input <json> --approve-hash <hash>
omnplan scope-package create --case <id> --input <json>
omnplan scope-package reconcile-preview --case <id> --input <proposal.json>
omnplan scope-package reconcile --case <id> --input <proposal.json> --approve-hash <hash>
omnplan job show --job <id>
omnplan job cancel --job <id>
omnplan job retry --job <id> --same-inputs
```

Commands follow the existing agent contract: JSON by default for structured operations, clean stdout/stderr separation, stable exit codes, no mutation without an explicit mutating verb, exact preview hashes, bounded input, and schemas discoverable through `capabilities` and `schema`. An ISA approval hash binds the complete base identity (version/revision, semantic root, and manifest envelope), candidate semantic root/envelope, full impact receipt including its completeness class, actor-visible disclosure summary, and expiry; the CLI does not ask users to coordinate several independent hashes manually.

### Local API

Versioned endpoints should expose:

- Current and historical ISA versions.
- Candidate validation and coverage audit.
- Revision preview and approval.
- Criterion evaluation preview and approval.
- Trace and blast-radius queries.
- Fog disposition.
- Markdown import/export.
- Hierarchy and bridge views.
- Current-state snapshots, gap assessments, assumptions, measurements, and scope packages.
- Job status, progress, cancellation, and exact-input retry for large audits, diffs, impacts, exports, and hierarchy operations.

Collection endpoints use stable cursor pagination and bounded field/detail expansion. Reads return semantic-root or projection ETags; candidate mutations require the expected base ETag in addition to idempotency keys, local actor metadata, and exact approval receipts consistent with existing case operations. A budget-ended graph response includes the visited count, frontier, omitted scope, and continuation or narrower-query hint rather than silently truncating.

### Archives, backup, and deletion

Case archives and workspace backups must include all ISA versions, evaluations, trace edges, fog dispositions, and learning records. Hash manifests, preview-first restore, full in-workspace deletion, and unknown-record refusal must extend to the new tables. Deletion receipts enumerate local canonical records, projections, jobs, and known managed backups removed, while explicitly warning that previously copied external exports or unmanaged backups cannot be recalled. Export defaults must avoid embedding sensitive evidence bodies in Markdown.

Retention may prune only expired derived caches, terminal jobs, abandoned scope packages, and component revisions proven unreachable from every approved manifest, active candidate, audit receipt, or retained backup reference. Preview freezes the candidate set and requires an exact apply hash. Approved manifests, semantic events, evidence/evaluation ledgers, stable-ID tombstones, and their required provenance are never selected by a generic cache-retention policy.

### Privacy and hostile-content boundary

Every principal statement, stakeholder record, criterion, fog entry, assumption, evidence link, learning record, and rationale supports a data classification and disclosure policy. Derived records inherit the most restrictive applicable classification unless a reviewed redaction creates a new bounded representation.

Security rules:

- Default exports use the least-disclosing profile and enumerate omissions.
- Interoperability slices carry only reviewed fields and never raw evidence bodies by default.
- Hashes and IDs are treated as metadata that can still leak correlation or enable guessing; they are not published unnecessarily.
- Markdown, HTML, Mermaid labels, CSV cells, filenames, and imported evidence are untrusted input. Rendering escapes active content, CSV export prevents formula execution, paths never come from document content, and imports enforce byte, depth, node, and record budgets.
- Assistant prompts receive an inspectable disclosure manifest, redaction list, provider-retention setting, and consent state before any non-local call.
- Deletion reports derived caches, exports, jobs, and scope packages as well as canonical records.
- Privacy and authority changes participate in blast-radius analysis and can stale previously authorized analyses even when the criterion wording did not change.

Optional encryption at rest remains a separately promoted operational capability; until it exists, the UI and documentation must not imply that local storage is encrypted merely because it is local.

Assistant and evaluator output is untrusted proposal content even when produced locally. It passes the same schema, size, active-content, disclosure, and authority checks as an import; prompt text or retrieved documents cannot grant tools, approve intent, relax a guardrail, or change recipient policy. Provenance records distinguish user text, retrieved content, model output, deterministic derivation, and approved human interpretation.

## Omndiction integration

### Analysis-purpose slice

Add a small versioned `AnalysisPurposeSlice` rather than importing the whole ISA. `ForecastUseContract` is too narrow because the same boundary serves causal analysis, experiments, model evaluation, optimization, and decision analysis. The slice is a reviewed disclosure artifact with its own content hash; the parent ISA hash remains local unless a strict reconciliation use requires it.

Required fields:

- `contract_version`
- Opaque `source_artifact_ref`, approved version, and local reconciliation token.
- `slice_hash`, creation time, expiry, and disclosure manifest.
- Criterion references containing opaque ID, criterion-revision hash, scoped statement, horizon, measurement definition, and relation to the analysis.
- Bounded fog and decision references required for the purpose.
- `relation`: `forecast_for`, `measure_for`, `model_quality_for`, `experiment_for`, `causal_analysis_for`, `optimization_for`, or `decision_analysis_for`
- `intended_use`
- Human-readable decision-change conditions plus an optional safe structured actionability rule.
- Optional typed minimum actionable difference with estimand, unit, direction, and threshold when the decision has a meaningful scalar indifference boundary; non-scalar decisions use the structured decision-change rule instead.
- When actions are compared, the admissible action set, decision-rule reference, and whether the requested quantities are predictive, causal/interventional, or explicitly hypothetical scenario outputs.
- The information cutoff, target population/context, and reference class or baseline when applicable.
- `prohibited_uses[]`
- Relevant assumption and current-state snapshot references.
- Authority and consent attestations containing only the minimum required status and provenance stubs.
- Data classification, approved recipient/runtime, and retention boundary.

At least one criterion, fog, or decision reference is required for an analysis described as ISA-linked. Standalone research remains allowed but is labeled unlinked.

### Scenario and analysis behavior

Omndiction should validate that:

- The purpose slice passes integrity and trusted-boundary provenance checks, is unexpired, is addressed to the active runtime, and requests only retention behavior the runtime declares it can enforce. A receipt can attest configured handling but cannot prove deletion by an external recipient.
- The modeling outcome and horizon correspond to the referenced purpose slice.
- The prediction-time information cutoff is preserved.
- Policy alternatives match the decision being informed.
- Any action comparison has a justified action-conditioned estimand. Observational prediction under the current policy cannot be relabeled as the outcome of choosing a different policy; consistency, exchangeability/confounding, positivity, interference, identification, and transport assumptions are explicit where relevant.
- The requested output is structurally comparable to a declared decision-change condition or uncertainty-resolution rule.
- A model-quality claim names a cohort, baseline, metric, evaluation protocol, and threshold.
- Consent and prohibited-use declarations allow the requested operation.
- Unsupported use fails closed without fabricating a criterion link.

Omndiction must not interpret a criterion's desired threshold as a forecast probability. It forecasts the relevant event or quantity under a frozen conditioning context and, only when justified, under interventions or policies; Omnplanning evaluates the criterion using its own resolution rule and accepted actual evidence. Scenario outputs without identified causal semantics remain labeled scenarios and cannot support “choose action A because it will cause Y.”

These validations establish structural consistency, not philosophical or practical relevance. Omndiction can prove that an estimand, unit, horizon, policy set, and declared actionability rule line up; it cannot prove that a person truly values the criterion, that an authority attestation is legitimate, or that the forecast will materially improve the decision. Those remain reviewed assertions with provenance. The result must distinguish machine-validated invariants from user- or planner-attested relevance.

### Analysis receipt

Every ISA-linked result returns an immutable `IntentAnalysisReceipt` containing:

- Analysis-purpose slice hash and expiry status at execution time.
- Disclosure-manifest hash and runtime/capability version.
- Scenario, model, data, assumption, execution-environment, determinism-level, and random-seed provenance where applicable.
- Opaque criterion/fog/decision references and exact criterion-revision hashes.
- Output semantics and units.
- Predictive distribution or inferential uncertainty in its native semantics, including dependence/correlation representation when required for downstream aggregation; point estimates alone are insufficient when uncertainty can change the decision.
- Forecast reference class/baseline and declared calibration domain when applicable.
- For causal results, the intervention, estimand, identification/transport assumptions, diagnostics, and sensitivity boundary; for noncausal scenarios, an explicit noncausal label.
- Diagnostics, failure boundaries, and typed calibration status when calibration is meaningful: evaluated-in-domain, failed, insufficient cohort, out-of-domain, stale, not evaluated, or not applicable—never an unlabeled “calibrated” badge.
- Decision-change or value-of-information interpretation when valid.
- Separate machine-validated and attested-purpose findings.
- Eligible evidence role: a forecast is normally `context_only` or may support an epistemic criterion; `measures` is available only to an eligible measurement/evaluation operation and never means a prediction measured the future outcome; no result is automatically `resolves` unless it is itself an approved resolution record under the criterion policy.
- Staleness conditions.
- Completeness guarantee, computational budget, and partial-result status.
- Result hash and ledger references.

A partial or budget-ended analysis is not actionable merely because it produced numbers. It may support a recommendation only when the algorithm supplies a valid anytime bound or certificate and the frozen decision rule proves the same action across the unresolved remainder; otherwise the receipt is informational/insufficient and preserves the unexamined frontier.

Forecast resolution distinguishes a realized outcome from `invalid`, `ambiguous`, `censored`, `not_yet_resolvable`, and `resolution_disputed` states under the precommitted rule. A scoring rule, aggregation weights, cohort, and treatment of invalid/censored cases are selected before outcomes are known. Proper scores evaluate probabilistic forecasts for the events they stated; calibration, discrimination, sharpness, and decision value answer different questions and must not be collapsed into one model-quality number.

Omnplanning stores the receipt as computation provenance and may propose links to its evidence ledger. A person or declared automated verifier still reviews criterion evaluation.

### Model quality as ISA criteria

For software and model-development ISAs, Omndiction can produce eligible evaluation evidence for `model_quality` criteria when the verification policy declares an Omndiction evaluation protocol.

Examples:

- Leakage-safe blocked-time Brier score beats the predeclared baseline by the required margin.
- A predeclared calibration diagnostic and its uncertainty bound meet a use-specific threshold over a frozen, representative resolved cohort with declared binning or nonparametric procedure.
- A new algorithm beats a simpler baseline on the committed benchmark and refuses the adversarial case.
- A causal estimator passes identification, overlap, balance, and sensitivity gates for its named use.

These remain cohort- and use-specific. One realized outcome never establishes general forecast quality, and passing one score does not imply calibration, discrimination, causal validity, robustness, or decision value not measured by that score. Comparisons report sampling uncertainty and practical effect size, not only a thresholded win.

Omndiction emits a content-hash-bound evaluation result, runtime provenance, and eligibility diagnostics; authenticated producer identity is required when the runtime is outside the configured local boundary. It does not append an Omnplanning `CriterionEvaluationRecord`. Omnplanning may deterministically evaluate the criterion without another click only when the already approved verification policy explicitly authorizes that exact Omndiction capability/version, the result is complete, all independence and cutoff gates pass, and the operation was pre-approved for automation. Otherwise the result is an evidence proposal requiring review.

### Omndiction web and CLI

The Scenario, Evaluation, Decision, and Model labs should show an optional **Decision purpose** panel:

- Linked criterion, fog item, and decision.
- Desired threshold versus forecasted quantity, clearly separated.
- What result would change the decision.
- Prohibited uses and authority status.
- Exactly which fields were disclosed, redacted, retained, and omitted.
- Which purpose claims were machine-validated versus merely attested.
- Whether the current result is actionable, informational, or insufficient.

CLI/API schemas should accept the same purpose slice and emit the same receipt. Existing unlinked contracts remain valid and explicitly report that no ideal-state purpose was supplied.

## Cross-project interoperability protocol

The projects remain independently installable. Do not create a runtime package cycle.

V1 treats the configured local Omndiction executable and local operating-system account as an explicitly limited trust boundary, not proof that the binary or its dependencies are benign. Omnplanning invokes an allowlisted executable without shell interpolation, pins or records the executable/package and capability-manifest hashes, minimizes inherited environment and secret access, uses private stdin/file-descriptor transport rather than sensitive command-line arguments, applies time/output/resource limits, and records complete request/result hashes. A content hash detects change after ingestion but does not authenticate an arbitrary producer. Remote runtimes or third-party plugins require an authenticated channel and signed runtime identity as a separate promotion gate; until then, an unsigned remote receipt is ineligible for automated criterion evaluation.

Protocol rules:

- Omnplanning owns the normative analysis-purpose-slice schema; Omndiction owns the analysis-receipt schema.
- Each frozen producer schema and fixture set is mirrored to its consumer: purpose slices into Omndiction, analysis receipts into Omnplanning.
- Contract-freshness tests compare content hashes across repositories in integration environments.
- Each repository validates producer and consumer fixtures, including negotiated handling of unknown fields, rejected breaking changes, disclosure minimization, and old-version reads. Unknown semantic fields fail closed unless the schema explicitly designates a preserved, non-executing extension namespace; consumers must never silently drop an unknown field and still claim lossless round-trip or equivalent validation.
- Omndiction publishes capability metadata for supported purpose-slice and receipt versions.
- Omnplanning negotiates versions before invoking Omndiction.
- Requests use an exact purpose-slice hash and opaque source reconciliation token; unknown, expired, recipient-mismatched, or altered slices fail closed.
- Results echo the purpose hash and source IDs.
- Cancellation or failure produces no partial criterion or evidence mutation.
- A newer ISA version does not alter old purpose slices or forecast records; Omnplanning marks their current applicability separately.
- Cross-project fixtures cover both success and intentional refusal.

Illustrative sequence:

1. Omnplanning freezes an approved ISA version.
2. A planning decision identifies material uncertainty tied to `ISC-7` and `DEC-2`.
3. Omnplanning previews a redacted Omndiction purpose slice, disclosure manifest, and scenario request.
4. The user approves the exact modeling boundary if sensitive or consequential.
5. Omndiction validates purpose, contract, model applicability, and information cutoff.
6. Omndiction returns a forecast or analysis plus an intent receipt.
7. Omnplanning records computation provenance and links the result to the decision as analytical context.
8. The decision engine compares feasible actions under declared preferences and safeguards.
9. Later observations resolve the frozen forecast and separately support criterion evaluation.
10. Scoring updates model evidence; criterion evaluation updates desired-state status; neither silently mutates the other.

## Migration from current Omnplanning data

Migration must be additive, deterministic, previewable, and conservative.

Use a staged strangler rollout rather than a big-bang replacement:

1. Generate read-only ISA candidates and parity diagnostics from legacy cases.
2. Allow explicit per-case opt-in after migration preview and approval.
3. For an ISA-authoritative case, derive the legacy `OutcomeContract` compatibility view from the approved ISA; do not dual-write both models.
4. Keep old cases on legacy writes until they opt in, while all readers tolerate both modes.
5. Make ISA authoritative by default only after corpus parity, rollback, archive, and browser/CLI acceptance pass.
6. Retire legacy writes in a later schema version while preserving read/upcast support.

The case records its authority mode and migration receipt. Rollback before any post-migration semantic write may return to legacy mode; after ISA-native revisions exist, rollback means exporting/restoring a prior backup or creating a deliberate reverse-migration proposal, never silently discarding new semantics.

### Existing `OutcomeContract`

- `targetOutcome` -> ISA goal and an outcome container criterion.
- `successCriteria[]` -> candidate leaf criteria with newly assigned permanent IDs.
- `nonGoals[]` -> out-of-scope declarations; derived anti-criteria are proposed for review, not fabricated as approved.
- `minimumAcceptableResult` -> required minimum-outcome criterion or threshold candidate.
- `resolutionRule` -> proposed verification content, split when it covers multiple criteria.
- `maintenanceCondition` -> a recurring or continuous-guard criterion candidate with the appropriate claim role.

Opaque IDs and human display keys are assigned once and stored. Neither may be a content hash because wording can change without changing identity; content revisions receive separate hashes.

### Existing `CurrentReality`

- `constraints[]` -> candidate hard constraints requiring source/authority confirmation.
- `unknowns[]` -> fog entries.
- `knownFacts[]` -> current-reality observations or provenance references, not criteria.
- `staleAssumptions[]` -> first-class assumption records requiring review; only genuinely unarticulated questions become fog.
- Resources and stakeholders remain current-reality records and gain trace links where relevant.

### Existing decomposed projects

- Project outcome, success criteria, non-goals, and normative assumptions seed a project ISA; current state seeds a separate `CurrentStateSnapshot` linked by the migration receipt.
- Reused quantitative terms create proposed measurement definitions; ambiguous units or windows block automatic evaluation.
- Task deliverables and required evidence remain task-completion contracts.
- A migration proposes task-to-criterion traces but requires audit before approval.
- Access, approval, and consent requirements map to authority criteria or safeguards.
- Decision options, scenarios, routes, hard caps, and schedules remain planning objects.
- Existing approved project analysis is not reinterpreted as ISA approval.

### Existing life-goal profiles

- Desired conditions -> outcome criteria.
- Protected conditions -> guardrail criteria with recurring or continuous temporal modes where appropriate.
- Anti-goals -> out-of-scope declarations and proposed anti-criteria.
- Identity practices -> explicitly chosen antecedent or recurring criteria, never diagnoses.
- Supporting conditions -> antecedent or guardrail/outcome criteria with recurring temporal modes depending on semantics.
- Affected people and consent requirements -> normative stakeholder/authority definitions; current consent evidence/state -> current-state and evidence records.
- Persistent tensions -> criterion relationships and decision rules.
- Life seasons and review systems -> horizon, recurrence, and reevaluation policies.

### Existing evidence and execution history

- No task becomes criterion-satisfied solely because it is complete.
- Existing accepted evidence may be proposed for a criterion evaluation if modality, scope, freshness, and provenance match.
- Existing forecasts retain their historical resolution and scoring semantics.
- Existing cases remain readable through adapters until migrated.
- Migration preview reports every inferred mapping, ambiguous item, and unmapped record.

### Existing Omndiction records

Existing scenario, forecast, observation, resolution, and score records remain valid without intent links. New optional purpose links are versioned additions. Historical ledgers must not be rewritten to imply an intent association that was not recorded at forecast time.

## Implementation milestones

Each milestone should land in small vertical commits with tests, documentation, and truthful capability discovery. A milestone is complete only when its user path works through the relevant public interfaces.

### M0 — Doctrine, names, and contract decisions

**Status: Complete on 2026-07-23.** Evidence and limitations are recorded in the implementation record above; all public paths introduced by M0 are covered by native and cross-repository tests.

Deliverables:

- Adopt the ownership and semantic boundaries in this plan.
- Choose final public names for ISA, criterion, purpose link, and analysis receipt.
- Freeze faceted criterion taxonomy, composition/applicability language, dual identity, hierarchy, derived-state, and authority semantics.
- Freeze uncertainty provenance, observation-coverage, evaluation-selection, forecast-resolution/scoring, and prediction-versus-intervention semantics.
- Choose the supported v1 decision rules and causal/statistical protocol profiles without inventing a universal confidence or optimization rule.
- Freeze normalized manifest/event authority, canonical hashing, candidate concurrency, export profiles, and staged migration strategy.
- Freeze reference hardware, benchmark corpora, budgets, and the minimum governance-profile triggers.
- Write JSON Schema sketches and compatibility policy.
- Add representative fixtures before storage or UI work.

Exit gate:

- Both repositories validate the same analysis-purpose-slice fixtures and each other's receipt fixtures.
- Reviewers can distinguish criteria, tasks, evidence, forecasts, decisions, and model-quality claims without overloaded fields.
- A storage spike proves structural sharing, projection rebuild, indexed reverse-trace lookup, and deterministic semantic-root hashing at medium scale.
- Every unresolved design choice that would change persistence is explicitly decided.

### M1 — Omnplanning core ISA contracts and validators

**Status: Complete on 2026-07-23.** The implementation record above identifies the contracts, fixtures, validation behavior, commits, lessons, and full-suite evidence.

Deliverables:

- Typed artifact, criteria, verification, fog, stakeholder, assumption, measurement, current-state, gap, learning, evaluation, and trace contracts.
- Atomicity, coverage, composition, applicability, lineage, hierarchy, authority, and semantic validators.
- Generated JSON Schemas and examples.
- Pure create, normalize, hash, diff, and audit functions.

Exit gate:

- Analytic fixtures cover software, physical operations, a research decision, and a life direction.
- Invalid compound, unanchored, circular, authority-free, and statistically underspecified criteria fail with precise repairs.
- Conditional alternatives, recurring bridge guardrails, and minimum/target/stretch criteria resolve under analytic fixtures without enum workarounds.
- Hashing and normalization are deterministic.

### M2 — Storage, versioning, events, and migration

**Status: Complete on 2026-07-23.** The implementation record above names the migration, ledger, replay/upcast, concurrency, restore, hierarchy, legacy migration, lifecycle, benchmark, and full-suite evidence.

Deliverables:

- Ordered database migrations.
- Normalized immutable component revisions, approved manifests, trace indexes, and criterion evaluation ledger.
- Replay/upcasting and projection rebuild.
- Optimistic candidate concurrency and deterministic three-way reconciliation.
- Preview-first staged migration from current outcome/project/life contracts without dual writes.
- Archive, backup, restore, and deletion parity.

Exit gate:

- A pre-ISA fixture upgrades without loss.
- Projection rebuild is byte- or semantic-hash identical.
- Interrupted writes cannot produce a partially approved ISA.
- Concurrent browser, CLI, and agent candidates cannot overwrite one another or reuse stable identities.
- Atomic reparenting cannot leave a child under zero/two parents or with the old inherited-component closure when the approved operation intended one new parent.
- Restore and deletion account for every new record.

### M3 — Authoring, interview, audit, and Markdown

**Status: Complete on 2026-07-23.** The implementation record above identifies the compiler, lifecycle surfaces, profiled interchange, browser dogfood, lessons, commits, and full-suite evidence.

Deliverables:

- Governance-profile-aware ISA interview and deterministic compiler.
- Structured web editor and criterion tree.
- Coverage/fog/authority audit, intent preflight, and versioned pattern proposals.
- Explicit human/resume/portable/audit Markdown and JSON export profiles.
- CLI and API create/show/audit/diff/approve flows.

Exit gate:

- A person can turn a rough goal into a reviewed ISA without editing JSON.
- Literal statements and AI-derived interpretations are visibly distinct.
- Portable Markdown round-trips without stable-ID or normative-trace loss.
- Redacted human/resume exports cannot masquerade as lossless replacement artifacts.
- No generated artifact mutates a case before approval.

### M4 — Trace graph and planning integration

Deliverables:

- Typed intent-to-pursuit trace edges.
- Indexed forward/reverse bounded traversal with structural-proof or budget-ended receipts.
- Derived scope packages and deterministic proposal reconciliation.
- Criterion-aware project decomposition, method handoff, route analysis, and operating guides.
- Untraced-work and uncovered-criterion diagnostics.
- Task, decision, risk, stop-loss, and monitor linking.

Exit gate:

- Every action in the dogfood plan traces to intent, fog, a decision, a dependency, or a safety obligation.
- Completing all tasks without outcome evidence does not close the outcome criterion.
- A newly achieved outcome can be evaluated even if the route changed.
- A stale or conflicting scope-package proposal cannot mutate the approved artifact.

### M5 — Verification, evidence health, and reopening

Deliverables:

- Criterion evaluation preview/approval.
- Current-state snapshots and reproducible gap assessments.
- Evidence-role, modality, scope, freshness, bitemporal cutoff, dependence, observation coverage, preregistration/adaptive-design, multiplicity, measurement-version, and authority enforcement.
- Recurring and expiring criteria.
- Monitor-triggered reevaluation.
- Learning records and reopen/revise lifecycle.

Exit gate:

- Holds, does-not-hold, indeterminate, stale, conflicting, disputed, and partially observed projections are distinguishable.
- Historical evaluations remain immutable.
- Metric-gaming, absence-of-evidence, post-selection, and circular-evidence fixtures refuse closure.
- Rebuilding a gap assessment from the same semantic inputs yields the same result, while changed selected evidence or used assumption/measurement revisions create a new keyed projection; unrelated ledger appends do not.
- Human-experience and external-authority criteria have usable review paths.

### M6 — Omndiction purpose and receipt integration

**Status: Complete on 2026-07-23.** The implementation record above names both repositories' purpose/receipt contracts, runtime checks, operation coverage, product surfaces, immutable ledger, dogfood defects, browser evidence, and full-suite verification.

Deliverables:

- Versioned redacted analysis-purpose-slice and analysis-receipt schemas and fixtures.
- Omndiction validation and capability negotiation.
- Native uncertainty, forecast-resolution/scoring, causal/action-conditioned, and decision-rule provenance in linked receipts.
- Analysis receipts on forecast, decision, experiment, evaluation, and relevant model operations.
- Omnplanning request preview and receipt ingestion.
- Purpose panels in relevant Omndiction labs.

Exit gate:

- A decision-relevant forecast runs end to end through the real subprocess boundary.
- Slice hash/version/expiry/recipient mismatch, prohibited use, insufficient authority, structurally irrelevant output, passive-prediction-as-intervention misuse, and unsupported contract version fail closed.
- The UI distinguishes machine-validated purpose alignment from human-attested relevance and displays the disclosure manifest.
- Forecast completion does not close an outcome criterion.
- Resolution and model scoring remain separate from criterion evaluation.

### M7 — Revision impact, hierarchy, portfolios, and life directions

**Status: Complete on 2026-07-23.** The implemented boundary is deliberately the frozen recorded world, not omniscience about reality.

- **Revision impact and exact approval:** Commit `7681157` adds complete-recorded-graph, bounded-partial, and unknown blast-radius receipts with explicit traversal budgets, frontiers, unaffected proofs, and conservative broadening. Commit `0570e0e` exposes the real repository traversal through API and CLI. Commit `300d76f` fixes a governance weakness found during review: revision impact is now frozen at candidate creation, persisted by migration 11, domain-hash validated, included in the exact approval preview hash with its cutoff and completeness, and preserved through archive/restore. Later traces cannot silently rewrite what was reviewed. Commit `829f686` proves that changed assumptions and measurement definitions stale their dependent evaluation and planning trace, while a complete graph avoids unrelated invalidation.
- **Hierarchy, inheritance, and bridges:** Commits `035e452` and `e524921` implement exact parent/child semantic-root pins, one active primary parent, atomic reparenting, immutable hierarchy contexts, provenance-preserving inherited constraints, conflict and stale-pin blockers, and bridge criteria that keep parent integration indeterminate even when child criteria hold. Commit `c02c9e8` adds complete workspace-backup/restore parity for active and retired memberships and frozen contexts, restores hierarchy only after every participant ISA exists, validates referenced revisions, and deletes all contexts touched by a deleted participant.
- **Portfolio, life-direction, and longitudinal health:** Commit `847b84a` adds accepted-observation-only recurring monitors with declared review and maximum detection latency, plus multidimensional project/program/portfolio/life-direction projections. Consent withdrawal and protected-condition violations appear only from accepted ingested observations; an absent observation stays explicitly unknown. Outcomes, obligation tiers, protected conditions, recurrence, resource reserves, tradeoffs, and allocation remain separate and `overallPercentage` is intentionally `null`. Commit `ee94c90` exposes those projections through machine-discoverable CLI and HTTP contracts.
- **Human review surface:** Commit `aba4a5c` displays revision completeness, affected evaluations/plans/forecasts, conservative-staleness reasons, cutoff, receipt identity, exact hierarchy pins, inherited-constraint counts, and the child-completion/integration boundary in the Ideal State workspace. Focused browser-component tests cover the exact pre-approval receipt surface.
- **Lessons and decisions:** “Complete” means complete over the frozen recorded graph at an explicit sequence, never complete knowledge of consequences. Candidate approval must bind the impact receipt itself rather than a recomputable live query. Cross-artifact hierarchy state belongs to workspace backup, not an individual artifact archive, because restoring one artifact cannot satisfy participant foreign keys or reproduce an atomic forest. Monitoring can promise surfacing latency only after a record enters the declared observation channel; it cannot claim that an unobserved real-world withdrawal or violation did not happen.

Exit evidence: analytic, repository, HTTP, CLI, web, archive, deletion, and workspace-backup tests cover all six deliverables. A criterion revision reaches recorded evaluations, planning records, and forecasts; bounded traversal broadens conservatively; bridge and inherited-constraint blockers refuse false closure; recorded violation/withdrawal and overdue monitoring states are distinct; and every long-horizon projection refuses a synthetic completion percentage.

Deliverables:

- Sound revision blast-radius preview over the frozen recorded dependency graph, with explicit complete-recorded-graph, partial, and unknown modes.
- Single-owned primary-parent forest, exact hierarchy-evaluation contexts, and provenance-preserving constraint inheritance without cyclic semantic hashes.
- Bridge criteria.
- Assumption and measurement-definition impact propagation.
- Portfolio and life-direction projections.
- Longitudinal evidence health and recurring review.

Exit gate:

- A changed criterion invalidates every recorded affected evaluation, plan, and forecast without staling unrelated records when dependency coverage is complete; incomplete coverage blocks or broadens staleness conservatively.
- Child completion cannot falsely close an unverified integration criterion.
- Conflicting inherited constraints and stale child revision pins block parent assessment rather than choosing an implicit winner.
- Recorded consent withdrawal and protected-condition violations surface on ingestion or at the declared monitor latency; the product never claims awareness of an unobserved real-world change.
- Long-horizon progress does not collapse into task count or one percentage.

### M8 — Human-ready release and complete dogfood

**Status: Complete on 2026-07-23.** The implementation evidence, measured budgets, production dogfood, lessons, and honest frontier are recorded in the append-only implementation record above.

Deliverables:

- Accessibility, responsive, performance, privacy, security, and release acceptance.
- Complete CLI/API/web documentation.
- Current 20-project and 20-life-goal corpora migrated and audited.
- Cross-project end-to-end examples and failure cases.
- Small, medium, large, and hierarchy performance benchmark reports with enforced budgets.
- Final fresh-eyes review and honest frontier.

Exit gate:

- The full integrated loop works from a clean install.
- Production browser and installed CLIs produce semantically equivalent results.
- Release checks cover migration, corruption, cancellation, archive, restore, and contract freshness.
- Indexed large-artifact views remain interactive, bounded jobs remain cancellable, and no result hides truncation or budget exhaustion.
- No placeholder capability or synthetic result is presented as field validity.

## Verification strategy

### Contract tests

- Stable IDs survive edits, splits, merges, retirement, export, and import.
- Human display keys never collide or get reused while opaque IDs remain globally unique.
- Compound criteria are rejected or explicitly represented as containers.
- `all`, `any`, and `at_least` composition and conditional applicability have analytic truth-table fixtures.
- Empty, inactive, indeterminate, disputed, stale, and failed-applicability branches cannot become vacuously satisfied.
- Every leaf has one authoritative verification policy with an explicit check combiner.
- Authority, stakeholder, scope, horizon, and recurrence invariants hold.
- Assumption, measurement-definition, current-state, and gap contracts remain semantically distinct.
- Unsupported schema versions fail with compatible-version guidance.

### Property and adversarial tests

- Artifact normalization and hash computation are deterministic.
- Changing only actor/time/signature provenance changes the manifest-envelope hash but not the semantic root; changing semantic content changes the semantic root.
- Structural sharing changes the semantic root while preserving unchanged component hashes.
- Hierarchy membership creates no parent/child semantic-hash cycle; changing a child leaves the parent's desired-state root unchanged while staling only aggregate contexts that selected the old child root.
- Event replay produces the same current artifact.
- Arbitrary revision ordering cannot reuse an ID.
- Stale-base approval cannot overwrite a concurrent revision; deterministic independent edits reconcile and semantic conflicts refuse.
- A newer base with the same semantic root but different approved revision/provenance still triggers acknowledgement/rebase instead of being mistaken for the original base.
- A relevant trace/dependency append after impact preview invalidates the approval receipt; unrelated partition appends do not when the receipt proves they are outside its boundary.
- Interrupted or concurrent hierarchy reparenting cannot leave a child with two primary parents or update only one parent manifest.
- Evidence cannot satisfy a criterion outside its scope or freshness window.
- Duplicate or dependent evidence cannot be counted as independent.
- A forecast cannot be supplied as actual-outcome evidence.
- A self-produced evaluation cannot satisfy an independence requirement, and no evaluation may use leaked or post-cutoff data.
- A post-evidence verification-policy change cannot retroactively certify the old window.
- A measurement-definition or critical-assumption change invalidates every recorded dependent projection; incomplete dependency coverage yields an explicit conservative result.
- A metric can pass while an anti-criterion fails, and overall required-state completion remains blocked.
- A task-complete world with no outcome evidence remains outcome-unverified.
- Absence of logged incidents without adequate observation coverage remains indeterminate rather than satisfying an anti-criterion or continuous guard.
- Missing probabilities are not imputed as `0.5`, dependent evidence is not multiplied as independent, and point forecasts cannot masquerade as complete distributions.
- Declared exhaustive categorical distributions contain finite probabilities in `[0,1]` that sum to one within a frozen numeric tolerance; supplied joint and marginal distributions pass consistency checks.
- Optional stopping, post-selection thresholds, unresolved multiplicity, or post-cutoff leakage cannot retain nominal statistical guarantees.
- A passive forecast cannot be used as an intervention effect, and a causal result without its identification assumptions cannot drive an action recommendation.
- Forecast resolution states such as invalid, ambiguous, censored, disputed, and not-yet-resolvable are not coerced into binary outcomes or scored as ordinary resolutions.
- Forecast scores use the precommitted rule, outcome encoding, cohort weights, and invalid/censored-case policy; changing any of them produces a new evaluation rather than rewriting the old score.
- Stochastic analyses report execution determinism and numerical uncertainty; a matching seed without a compatible environment cannot claim bitwise replay.

### Migration tests

- Every current template and stored-version fixture migrates or produces an exact blocker.
- No non-goal is silently converted to an approved anti-criterion.
- No current unknown is silently dropped.
- Life-goal consent and protected conditions retain meaning.
- Old Omndiction ledgers remain valid and unlinked.

### Cross-project tests

- Contract version negotiation.
- Purpose-slice, disclosure-manifest, and result hash echo.
- Expiry, recipient, redaction, and minimum-disclosure enforcement.
- Criterion/horizon/policy alignment.
- Cancellation before any partial Omnplanning mutation.
- Staleness after an ISA revision.
- Forecast resolution and scoring followed by separate criterion evaluation.
- Real Omndiction subprocess behavior rather than a mock-only contract.

### User-interface tests

- Keyboard-complete criterion tree, dialogs, tabs, and approval flows.
- Screen-reader relationships among criterion, verification, evidence, and work.
- No horizontal overflow at the supported mobile viewport.
- Reduced-motion behavior.
- Clear distinction among literal intent, interpretation, forecast, evidence, and evaluation.
- Probability views always show event/quantity, conditioning context, horizon, information cutoff, and source method; descriptive, causal, elicited, and scenario outputs are visually distinct.
- Uncertainty intervals/distributions, ties, sensitivity, missingness, and monitor gaps remain available without implying that one scalar is complete.
- Large ISA filtering, search, and progressive disclosure.
- Virtualized large-artifact navigation and bounded trace neighborhoods without inaccessible graph-only controls.
- Machine-validated and attested purpose claims remain visibly distinct.
- Small ISA path remains short and understandable.

### Operational tests

- Idempotent mutations.
- Interrupted candidate approval.
- Corrupt or partial ledger detection.
- Archive, backup, restore, and deletion completeness.
- Bounded Markdown/JSON parsing.
- Sensitive-content export defaults.
- Optimistic concurrency, scope-package reconciliation, and disposable-cache rebuild.
- Enforced small/medium/large benchmark budgets with cold/warm cache disclosure.
- Deterministic installed CLI and production-served browser behavior.

## Dogfood matrix

The first release should be exercised on at least these distinct structures:

1. **Omnplanning itself:** a project ISA covering semantic honesty, planning depth, usability, release, and known frontier.
2. **Omndiction itself:** model-quality, forecast-lifecycle, calibration, causal, decision, and operational criteria.
3. **Full website build:** experiential design, technical requirements, client authority, launch safeguards, and post-launch maintenance.
4. **Website launch only:** bridge criteria across content, DNS, analytics, accessibility, performance, approvals, and rollback.
5. **Cold-plunge refill redesign:** physical constraints, closing-time target, sanitation guardrail, landlord authority, uncertain measurements, and route choice.
6. **Movable deck:** safety anti-criteria, engineering evidence, reversible prototype, and external authority.
7. **Business sound system:** experiential outcome, acoustic measurement, procurement, mounting safety, cost, and reversibility.
8. **Yearly taxes:** document completeness, professional boundary, submission authority, dispute handling, and refund/amount-due resolution.
9. **Workstation purchase:** value-of-information, benchmark evidence, future workload uncertainty, budget, and decision sensitivity.
10. **Long-horizon life direction:** values, protected conditions, affected people, recurring practices, life seasons, and permanently active fog.
11. **Research project:** epistemic criteria, null result, stopping rules, source quality, and accepted residual uncertainty.
12. **Probabilistic operational decision:** forecast purpose, policy comparison, actual resolution, model scoring, and separate outcome evaluation.
13. **Alternative satisfaction routes:** two legitimate approaches activate different conditional criteria while sharing non-bypassable guardrails.
14. **Concurrent agent work:** two fresh-context scope packages change independent criteria, while a third conflicting change is refused and rebased.
15. **Metric-definition revision:** a percentile/window change stales every recorded dependent evaluation and forecast, preserves historical results, and exposes conservative uncertainty if dependency coverage is incomplete.
16. **Privacy-minimized analysis:** an Omndiction purpose slice omits unrelated life/stakeholder content, expires, and refuses replay to the wrong recipient.
17. **Large hierarchy:** 50,000 criteria across bounded child slices exercises search, impact, cancellation, pagination, and honest budget exhaustion.
18. **Prediction-versus-intervention trap:** observational demand forecasts are useful for description but refused as proof that a price or staffing change will cause the forecasted effect until a causal/action-conditioned contract is supplied.
19. **Adaptive experiment:** repeated looks, early stopping, subgroup exploration, and multiple outcomes demonstrate valid sequential inference or retain an exploratory label rather than claiming nominal significance.
20. **Correlated and partially observed risk:** dependent failures, a monitoring outage, censored outcomes, and an incomplete outcome space remain explicit through route choice, guardrail evaluation, and forecast scoring.

The existing 20-project and 20-life-goal corpora should then be migrated. The audit should measure missing intent anchors, compound success criteria, verification gaps, untraced tasks, missing anti-criteria, authority gaps, and fog quality. Corpus values remain declared synthetic inputs, not real-world evidence or advice.

## Human-ready acceptance

The integration is human-ready only when a real user can:

- Understand what an ISA is without reading the LifeOS source document.
- Create a useful small ISA without confronting the full ontology.
- Deepen a complex ISA without losing stable identity or prior work.
- Tell literal intent from system interpretation.
- Tell goals from tasks, forecasts, evidence, and scores.
- See what remains unknown and why it matters.
- See what observations would count against each required criterion, what would resolve it negatively under its policy, and what would leave it unknown.
- See which current-state snapshot, assumptions, and metric definitions support the displayed gap.
- Understand who has authority to judge or approve it.
- Trace every recommended action or analysis back to its purpose.
- Ask “what should I do or learn next, and why?” without reading the full ontology.
- Refuse or revise an incorrect interpretation before it affects a plan.
- Evaluate an outcome with accepted evidence.
- Reopen a satisfied criterion when evidence expires or reality changes.
- Preview every recorded downstream consequence of changing the desired state and see when dependency coverage is partial or unknown.
- Export a complete, readable artifact and resume from it later.
- Use alternative routes and concurrent fresh contexts without bypassing shared guardrails or overwriting newer intent.

The integration is not done if:

- It merely adds an `ISA.md` template.
- Criteria remain strings with checkboxes.
- Current criterion/evidence state is duplicated as mutable data inside the approved criterion definition.
- Task completion closes outcomes automatically.
- Forecasts are treated as evidence that outcomes occurred.
- Long-term life goals are reduced to one progress percentage.
- Markdown and SQLite can disagree about current truth.
- Large artifacts require rewriting one monolithic JSON blob or rendering an unbounded graph.
- Omndiction receives unrelated private context or claims to prove substantive human relevance from structural validation.
- Generated interpretations can be approved without explicit review.
- Existing cases or ledgers require destructive migration.
- The web path is substantially weaker than the CLI/API path.
- Cross-project integration is tested only with mocks.

## Risks and mitigations

| Risk | Consequence | Mitigation |
| --- | --- | --- |
| Criterion theater | Hundreds of trivial claims create an illusion of rigor | Coverage and atomicity audits; no count quotas |
| False binary precision | Complex human or empirical states are forced into dishonest yes/no claims | Scoped evaluation plans, partial/disputed states, recurring windows, human rubrics |
| Absence-of-evidence closure | No incident or report is mistaken for proof that a guardrail held | Observation-coverage contracts, monitoring-gap accounting, indeterminate-by-default non-detection |
| Goodhart's law | The measured proxy improves while the intended state degrades | Intent anchors, anti-criteria, metric-gaming analysis, independent evidence |
| Duplicate sources of truth | Markdown, UI, and database diverge | Structured canonical aggregate; explicit projection profiles; only portable export is lossless |
| Monolithic artifact amplification | One small edit rewrites, rehashes, and reloads thousands of unchanged records | Normalized immutable revisions, manifest roots, structural sharing, incremental projections |
| Taxonomy explosion | Time, scope, and purpose combinations require endless criterion kinds | Orthogonal claim, temporal, and scope facets |
| Conditional bypass | A route condition hides a shared guardrail or makes “done” easier | Restricted applicability language, protected inheritance, truth-table tests |
| Planning paralysis | Articulation becomes endless | Tiered completeness, explicit fog, bounded run scope, reversible probes |
| Privacy exposure | Deep life intent and evidence leak through exports or models | Local-first defaults, field-level sensitivity, redacted purpose slices, consent gates |
| Over-invalidation | Small wording changes erase valid work | Normalized semantic diff and relation-specific blast radius |
| Under-invalidation | Changed intent leaves stale plans and forecasts looking current | Version/hash binding and conservative semantic invalidation |
| False blast-radius completeness | A graph traversal is advertised as knowledge of every real-world consequence | Recorded-graph completeness labels, dependency-health audits, conservative unknown mode |
| Forecast/goal conflation | Probability is shown as progress or success | Separate contracts, UI labels, semantic tests, receipt roles |
| Probability laundering | Ignorance, evidence strength, or an opaque score is displayed as a calibrated probability | Typed uncertainty provenance, coherence checks, calibration domains, no universal confidence field |
| Intervention overclaim | Passive prediction or association is used to recommend an action as causal | Action-conditioned estimands, identification/transport assumptions, explicit noncausal scenario labels |
| Authority laundering | A principal's goal overrides affected people or professional boundaries | Stakeholder and authority contract; explicit consent and escalation |
| Circular verification | The producing system certifies itself | Independence requirements and evaluator provenance |
| Assumption or metric drift | Plans still look valid after a premise or calculation changes | First-class revisioned registries and dependency-aware invalidation |
| Concurrent overwrite | Browser, CLI, or agent candidates silently discard newer intent | Base hashes, optimistic concurrency, typed three-way reconciliation |
| Hash privacy misconception | Content-addressing is mistaken for confidentiality | Minimum-disclosure slices, explicit threat model, no unnecessary hash exposure |
| Relevance overclaim | Structural contract alignment is presented as proof that an analysis matters | Separate machine validation from human-attested purpose |
| Cross-repo schema drift | Integrations silently misinterpret fields | Frozen schemas, hash manifests, capability negotiation, fixtures |
| UI overload | The ontology becomes unusable | Progressive disclosure, templates, small-ISA path, task-focused views |
| Stale satisfaction | Old evidence makes a criterion appear permanently achieved | Freshness and recurrence policies, monitor-triggered reevaluation |
| Large-graph collapse | Audits or visualizations become slow, memory-heavy, or silently incomplete | Indexed bounded traversal, jobs, virtualization, benchmarks, explicit completeness receipts |

## Initial decision log

The following decisions are recommended by this plan and should be ratified during M0:

1. Omnplanning owns the canonical ISA.
2. Markdown is not the database authority; only the portable profile is lossless, while human, resume, and audit projections declare their inclusions and omissions.
3. Omndiction receives only a redacted analysis-purpose slice and cannot mutate criteria.
4. Criterion, execution, forecast, evidence, and decision semantics remain separate.
5. Approved criteria store definitions and lifecycle only; applicability, satisfaction, per-slot evidence health, and per-route pursuit state are derived projections rather than mutable duplicate truth.
6. Persistent life and project ISAs may retain governed fog; bounded runs may not close with undispositioned in-scope fog.
7. Stable IDs are generated once, preserved through edits, and never content-derived or reused.
8. Progress remains multidimensional; no master ISA score ships initially.
9. Existing records migrate by preview and approval; no destructive rewrite is permitted.
10. Model quality is evaluated over appropriate cohorts and baselines, never inferred from one outcome.
11. Approved ISA revisions are normalized immutable manifests with structural sharing, not copied monolithic blobs.
12. Criteria use orthogonal claim, temporal, and scope facets plus restricted composition and applicability.
13. Current-state snapshots, assumptions, and measurement definitions are first-class versioned inputs to reproducible gap assessments.
14. Machine identity and human display keys are separate and never reused.
15. Candidate approval uses the exact base version/revision plus semantic/envelope hashes and optimistic three-way reconciliation; last-write-wins is forbidden.
16. Authoring completeness is governed by consequence-aware essential, standard, and governed profiles.
17. Large operations are indexed, bounded, cancellable, benchmarked, and explicit about incomplete coverage.
18. Criterion obligation tiers are required, target, or stretch; context-only information is not modeled as a criterion.
19. Composition and applicability preserve unresolved states and forbid vacuous or conditional guardrail bypass.
20. Probabilities, inferential uncertainty, evidence strength, and ignorance remain separate typed semantics; prediction is not intervention.
21. Impact completeness is claimed only over the frozen recorded graph, never over unknown real-world dependencies.
22. Hierarchy membership is single-owned and exact multi-artifact evaluation contexts are external to semantic roots; atomic approval groups handle reparenting without hash cycles or partial inheritance.

## M0 ratified decisions

These choices are frozen for v1. A later change that alters persistence or interpretation requires an explicit compatibility decision and, where applicable, a schema version rather than an undocumented implementation shortcut.

| Topic | V1 decision |
| --- | --- |
| Public names | Product prose uses **Ideal State (ISA)** on first mention and **ideal state** in the simple path. The advanced/audit noun remains **ISA**. The canonical schema is `IdealStateArtifact`; “contract” describes its normative role but is not the type name. A criterion is an `IdealStateCriterion`, a cross-project link is an `AnalysisPurposeSlice`, and Omndiction returns an `AnalysisReceipt`. |
| Governance profiles | `essential` is permitted only for a single-principal, reversible, low-consequence task/case with no external authority, sensitive domain, protected right, automated action, or material legal/financial/safety effect. `standard` is the default for projects and decisions with affected stakeholders or material resources. `governed` is mandatory for life directions; safety, medical, legal, employment, mental-health, privacy-sensitive, or regulated scope; another person's body/data/property/reputation/labor; irreversible or externally published actions; autonomous execution; causal policy recommendations; or a declared material-loss threshold. Essential requires literal intent, goal, at least one required leaf with two-sided resolution, boundaries, current reality, fog disposition, and authority. Standard additionally requires reviewed facets, stakeholders, constraints, assumptions/measurements, traces, anti-criteria where applicable, and evidence plans. Governed additionally requires tension/consent handling, independent-review policy, threat/privacy review, monitoring/rollback, and a complete recorded-graph impact preview. |
| Identity | Machine IDs are lower-case type-prefixed UUIDv4 strings, generated once (`isa_…`, `isc_…`, `ivp_…`, and similar prefixes). Human display keys are lineage-local monotonic keys such as `ISC-7`; neither is content-derived or reused. Revision IDs use their own prefixed UUID. Tests may inject deterministic IDs but production generators may not derive identity from semantic content. |
| Canonical JSON and hashes | Semantic hashing uses a documented RFC 8785-compatible canonical JSON subset: Unicode strings preserved as JSON code points, object keys sorted by Unicode code point, arrays ordered by contract semantics, finite numbers only, and no `undefined`, non-finite number, ambient locale, or timestamp normalization. Sets are normalized explicitly before hashing. SHA-256 inputs are domain separated with `omnplanning:isa:semantic:v1\0`, `omnplanning:isa:manifest-envelope:v1\0`, `omnplanning:isa:component:v1\0`, and contract-specific equivalents. Serialized hashes expose prefixes `isa-sem-v1:`, `isa-env-v1:`, and `isa-component-v1:`. |
| Human rubric review | Governed human/experiential criteria require a second reviewer when they affect another stakeholder's rights/consent, gate a safety/legal/medical action, or would authorize automated closure. Self-authored life criteria otherwise require an explicit reflection attestation and a 24-hour cooling-off period only when the same action both creates the criterion and would mark it satisfied. A reviewer cannot satisfy an independence requirement when they produced the evidence under review. |
| Trace rationale | Rationale is optional for a direct leaf-to-task trace in an essential artifact when the relationship type and endpoints are self-explanatory. It is mandatory for derived intent, safety/authority links, analyses, decisions, route-specific applicability, exceptions, weakening/removal, and every standard/governed cross-kind link whose relevance is not a direct restatement. |
| Default purpose disclosure | The default slice may include only opaque artifact/criterion/fog/decision/measurement IDs, artifact semantic-root hash/version, one bounded criterion statement and scope/horizon, the frozen measurement definition needed to interpret the quantity, decision actions and change threshold, information cutoff, prohibited uses, authority posture, redaction/disclosure manifest, recipient, expiry, and reconciliation token. It excludes principal statements, unrelated criteria/stakeholders, private rationale, evidence bodies, contact data, protected attributes, and parent/life context unless each field is separately reviewed. |
| Declarative languages | Applicability uses `isa-applicability/1`, a bounded typed AST containing `all`, `any`, `not`, `eq`, `in`, `exists`, and ordered numeric/date comparisons over allowlisted frozen context paths. Actionability uses `isa-actionability/1`, an `all`/`any` predicate AST over named receipt outputs plus explicit completeness/authority gates. No string evaluation, user code, regex, recursion through external references, implicit I/O, clock, randomness, or unbounded collection operator is allowed. Nodes and depth are budgeted; unknown paths and budget exhaustion return `error`, never false. |
| Target/stretch summaries | Target and stretch criteria appear only in separately labeled counts and state distributions. They never increase required-state completion, offset a failed guardrail, or feed an unlabeled master score. |
| Pre-approved automatic evaluation | Only deterministic, total, version-pinned computational checks over already accepted eligible evidence may auto-evaluate: exact equality/set membership, bounded threshold/range checks, schema/test attestations with trusted local producer identity, and recurrence/expiry calculations. The approved policy must name the operation/version, evidence roles, measurements, cutoff, and authority. Human experience, consent, external authority, causal validity, statistical interpretation with unresolved diagnostics, and incomplete/budget-ended analysis always require review. |
| Statistical profiles | V1 profiles are `fixed_sample/1`, `group_sequential_alpha_spending/1`, and `always_valid_e_value/1`; multiplicity profiles `none_declared/1`, `holm/1`, `benjamini_hochberg/1`, and `hierarchical_gatekeeping/1`; missingness profiles `complete_case_assumption/1`, `ipw_mar/1`, `multiple_imputation_mar/1`, `bounds_mnar/1`, and `censoring_survival/1`; interval profiles `frequentist_ci/1`, `bayesian_credible_interval/1`, `bootstrap_interval/1`, and `prediction_interval/1`; calibration profiles `binary_reliability/1`, `multiclass_calibration/1`, and `continuous_pit/1`; shift profiles `none_assumed/1`, `covariate_shift_weighted/1`, `temporal_holdout/1`, and `stress_scenario/1`. Each must carry its own assumptions and diagnostics; unsupported combinations fail closed. |
| Decision and causal profiles | V1 decision rules are `expected_utility/1`, `maximin/1`, `minimax_regret/1`, `satisficing/1`, `robust_expected_utility/1`, and `value_of_information/1`. Required/guardrail feasibility is filtered before preference comparison. Robust or satisficing analysis is required when probabilities are credal/unquantified, model ambiguity is material, a non-compensable downside exists, or expected-utility rankings reverse within declared sensitivity bounds. Causal profiles are `randomized_experiment/1`, `backdoor_adjustment/1`, `instrumental_variable/1`, `difference_in_differences/1`, `regression_discontinuity/1`, `structural_causal_model/1`, and `partial_identification/1`; every result names estimand, assignment/exchangeability, interference, positivity/overlap, measurement, transport, and sensitivity posture as applicable. Association/scenario profiles may not emit intervention effects. |
| Observation coverage | Absence and continuous-guard claims require a frozen opportunity model, expected/observable opportunity counts or duration, monitoring window and latency, successful coverage numerator/denominator, detection limit or sensitivity where material, missing/censored intervals, late-arrival policy, and a policy threshold. Unless the approved policy proves its minimum coverage and no material unresolved outage, non-detection remains `partially_observed` or `indeterminate`; it never defaults to `holds`. |
| Performance reference and budgets | Reference environment is 4 dedicated x86-64 vCPU, 16 GiB RAM, local SSD, Node 24, Python 3.13, warm SQLite page cache only when labeled. Small = 100 criteria/1,000 traces; medium = 10,000/100,000; large = 50,000/500,000; hierarchy = 50,000 criteria across at least 100 artifacts. On reference hardware: small validation/hash/audit p95 ≤100 ms; medium indexed audit and reverse trace p95 ≤2 s; large bounded search/impact first page p95 ≤3 s and complete batch ≤15 s when it fits the declared budget; interactive indexed neighborhoods p95 ≤200 ms for ≤250 nodes; cancellation acknowledgement ≤250 ms. Warm runs must be no slower than 1.25× cold p95; CI enforces either these absolutes or a checked-in calibrated multiplier when reference hardware is unavailable, always labeling cold/warm, cache state, truncation, and completeness. The M0 spike may tighten but not silently relax these budgets. |
| Compatibility | Purpose-slice and receipt major versions are supported for the current and immediately previous major during a minimum 12-month deprecation window. Additive optional fields require a minor version and unknown non-executing extensions are preserved only inside the designated `extensions` object. Unknown semantic fields, unknown majors, expired versions, or removals fail closed. Deprecation appears in capability discovery for at least two releases and 90 days; removal requires a major release and migration guide. |

## Documentation obligations

Implementation must update:

- Omnplanning README, CLI guide, architecture notes, plan, implementation plan, generated schemas, and operating examples.
- Omndiction README, CLI guide, Scenario Lab, evaluation/model documentation, implementation plan, OpenAPI, SDK, and capability discovery.
- A dedicated conceptual guide explaining ideal state, current reality, possible reality, action, evidence, and evaluation in plain language.
- A migration guide for existing cases and project corpora.
- A privacy guide for life goals, stakeholder data, and purpose-slice redaction.
- A threat model covering untrusted imports/exports, hash metadata, concurrency, authority, and assistant disclosure.
- Algorithm documentation for coverage, atomicity, uncertainty-preserving composition, applicability, canonical hashing, blast radius, criterion evaluation, gap projection, reconciliation, and any automated derivation.
- A probability, statistics, causality, and decision-semantics guide covering conditioning, information cutoffs, forecast resolution/scoring, observation coverage, missingness, dependence, sequential/multiple testing, intervention identification, value of information, and supported choice rules.
- Performance documentation with benchmark fixtures, reference environment, budgets, complexity, indexes, cache semantics, and incomplete-result behavior.

Every public function, type, schema, command, endpoint, and field introduced by this integration must retain the repositories' current documentation and semantic-test standards.

## Final ideal state

When this work is complete, Omnplanning and Omndiction will form one coherent reality-navigation loop without becoming one coupled executable:

- A person can articulate what they actually want at any scale.
- The system can expose ambiguity without fabricating precision.
- Every plan and prediction can explain why it exists.
- Every criterion can explain what evidence would count for it, count against it, or leave it unresolved under a declared scope; the system does not promise decisive falsifiability where the claim or available observation process cannot support it.
- Every claimed achievement can point to eligible, current evidence.
- Every displayed gap can name its ISA revision, current-state snapshot, exact used assumptions and metric definitions, evaluation-selection receipt/cutoff, context, and rule versions.
- Every recorded material uncertainty can be connected to a decision, protection need, or articulation gap and evaluated for information value when the required decision model is available.
- Every revision can show its recorded downstream consequences and an honest completeness boundary before approval.
- Every forecast retains a frozen resolution rule and can reach an honest realized, invalid, ambiguous, censored, disputed, or not-yet-resolvable state; eligible realized outcomes can be scored without being confused with the desired state.
- Every run can resume from durable intent, evidence, decisions, and learning.
- Large hierarchies and concurrent fresh contexts remain responsive without weakening consistency or hiding incomplete analysis.
- Every cross-project analysis discloses only its reviewed purpose slice and distinguishes validated structure from attested human relevance.
- The system remains honest about uncertainty, authority, causality, values, and the frontier of what software can know.

That is the useful core of ISA for these projects: not a larger planning document, but a durable contract between intention, computation, action, evidence, and reality.
