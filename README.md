# Omnplanning v2

Omnplanning is a local-first, evidence-aware backwards-planning workspace. Its current vertical slice turns a rough goal into a reviewed `PlanningWorld`, keeps plan versions and evidence auditable in SQLite, checks structured execution capacity, and invokes the sibling Omndiction runtime for policy-conditioned financial-runway forecasts.

Every numeric field preserves its semantics. Outcome probabilities, route-choice weights, resource allocations, utilities, and descriptive scores are separate contracts; unsupported capabilities fail explicitly instead of returning synthetic success.

## Run the workspace

Requirements: Node.js 24+, Python 3.11+, and the Omndiction repository at `../Omndiction` for runway forecasts.

```bash
npm install
python3 -m venv .venv
.venv/bin/pip install -r engine/requirements.txt
npm run dev
```

Open `http://localhost:5176`. The Vite development server proxies the API on port 5175. Case data is stored in `.omnplanning/omnplanning-v2.db`; mutating API requests are idempotent and include explicit local actor metadata.

For the production-served bundle:

```bash
npm run build
npm start
```

Open `http://localhost:5175`. The build copies versioned migrations into the server distribution and the verification workflow boots the production entry point before considering the build valid.

The production server binds `127.0.0.1` by default and accepts Host and Origin values only for `localhost`, `127.0.0.1`, or `::1`. `OMNPLANNING_HOST` may select one of those explicit loopback forms; remote binding is rejected because the local service has no network-authentication contract. Put an authenticated gateway in front of a future shared deployment rather than exposing this process directly.

## Tailnet web access

On a machine that is logged into Tailscale, one command builds the production application, starts it on loopback, and creates a dedicated tailnet-only HTTPS mapping:

```bash
npm run tailscale:serve
```

The command prints the final URL, which has this form:

```text
https://<machine>.<tailnet>.ts.net:15434/
```

The setup is intentionally non-destructive:

- Omnplanning remains bound to `127.0.0.1:5175`.
- Only the exact generated `https://…ts.net:<port>` Host and Origin are trusted.
- Port `15434` is used when available; `25434` is the fallback.
- Existing Tailscale Serve mappings are inspected and never reset.
- An unmanaged process occupying the local port is reported and never killed.
- Runtime state and logs remain under the ignored `.run/` directory.
- Case data remains in `.omnplanning/omnplanning-v2.db`.
- A user systemd service keeps the server alive when available; other systems use a managed background process.

Inspect or stop only this project’s managed process and mapping:

```bash
npm run tailscale:status
npm run tailscale:off
```

Useful overrides are `OMNPLANNING_PORT`, `OMNPLANNING_DB`, `OMNPLANNING_NODE_BIN`, `TS_SERVE_HTTPS_PORT`, `TS_SERVE_HTTPS_FALLBACK_PORT`, and `TS_USE_SUDO=1`. Node.js 24 or newer, `tailscale`, `jq`, `curl`, `flock`, `ss`, and `sha256sum` are required. Tailscale Serve is tailnet-only; the scripts never enable Funnel.

## Verify

```bash
npm run verify
npm run verify:release
```

`verify` runs server and browser type checks, the full unit/integration suite including the real Omndiction subprocess contract, server and web production builds, a packaged-production startup smoke test, contract freshness, placeholder-success detection, and the CLI/engine smoke workflow. `verify:release` adds an isolated tarball install and a high-severity dependency audit.

Useful focused commands:

```bash
npm test
npm run cli -- smoke
npm run cli -- new --goal "Launch a bounded paid pilot"
npm run cli -- export --case <case-id> --format markdown
npm run cli -- export --case <case-id> --format operating-guide
npm run cli -- export --case <case-id> --format operating-graph
```

The CLI is designed for humans and agents to discover safely before acting. `capabilities` returns the stable machine-readable command, output, exit-code, locality, and safety contract; `robot-docs` prints a paste-ready operating guide; `schema` exposes the live JSON Schema for every typed input; and `doctor`, `list`, `show`, `status`, and `triage` provide bounded diagnostics and operational views. Case creation supports a storage-free preview and returns a JSON receipt when committed:

```bash
npm run cli -- capabilities
npm run cli -- schema planning-methods
npm run cli -- new --goal "Launch a bounded paid pilot" --dry-run
npm run cli -- doctor --db .omnplanning/omnplanning-v2.db
npm run cli -- triage --db .omnplanning/omnplanning-v2.db
```

Structured commands emit one JSON document to stdout and reserve stderr for a stable error document with a repair hint. Usage errors exit 2, while validation, runtime, and failed diagnostics exit 1. See [`docs/CLI.md`](docs/CLI.md) for the complete automation contract and compatibility boundary.

## Ideal states, evidence, and prediction

The **Ideal state** workspace turns rough intent into a reviewed, versioned system of criteria, protections, verification policies, authority, assumptions, measurements, and honest fog. Literal wording remains separate from derived interpretations. Candidate creation and exact approval are distinct; revisions freeze and display the recorded-graph blast radius, and a relevant dependency append forces a fresh review.

Tasks can pursue criteria but cannot satisfy them. Forecasts can inform decisions but cannot observe their own future outcomes. Current-state snapshots, accepted evidence, criterion evaluations, gaps, purpose-bound Omndiction receipts, hierarchy contexts, and long-horizon health therefore remain separate immutable records. Portfolio and life-direction health intentionally has no overall progress percentage.

```bash
npm run cli -- ideal-state create --input examples/isa/authoring-website-launch.json --dry-run
npm run cli -- ideal-state patterns
npm run cli -- job submit --input examples/isa/job-hierarchy.json --db plan.db
npm run dogfood:isa:corpora:check
npm run benchmark:isa:m8
```

See [`docs/ISA_GUIDE.md`](docs/ISA_GUIDE.md) for the browser flow, full CLI and HTTP surfaces, hierarchy and monitoring semantics, backup/privacy boundaries, and failure recovery. The authoritative implementation and acceptance record is [`docs/ISA_INTEGRATION_PLAN.md`](docs/ISA_INTEGRATION_PLAN.md).

## Implemented workflows and limits

The browser supports adaptive or 24-question deep interviews with preserved mode switching and answer revision; compilation preview and approval with a correctable target; exact post-approval outcome-contract revision that invalidates stale forecasts and appends history; outcome/current-reality inspection; distinct route policies; constraint-first backwards route planning with capacity calendars and explicit decision rules; evidence-gated task transitions; approved route/task dependency inspection; editable linked tripwires and stop-losses; overdue/triggered/cleared monitoring states; exact user-controlled reinterview answers and dismissal history; approved decision records; bounded manual/file evidence intake; dependence and duplicate disclosure; accepted-no-change/rejection review; declared append-only update rules; exact replan preview and approval; real Omndiction financial-runway and priority/deadline service-capacity forecasts; immutable run provenance; accepted-evidence-backed binary/continuous resolution; proper-score history; and non-mutating robust-loss, finite-state-viability, and evidence-selection previews.

The Methods workspace and `methods-analyze` CLI expose seven additional planning structures over one versioned, non-mutating contract: minimum-cost backward goal regression, declared HTN decomposition, minimum-cost AND/OR prerequisites, PERT/critical path and slack, partial-order causal-link diagnosis plus bounded deterministic promotion/demotion resolution, exact simple-temporal-network propagation, and finite-state minimum-cost reachability. HTN actions can carry Boolean and numeric preconditions/effects, conditional effects, numeric invariants, duration, and resource-unit accounting; these remain sequential declared quantities rather than a concurrency model. Partial-order resolution protects explicit and initial-fact support, publishes every added constraint and search limit, and refuses a feasibility claim when its budget ends; its first valid resolution is not presented as an ordering optimum. Methods keep separate guarantees and report exactly what each adds; costs, durations, slack, and reachability are never relabeled as probabilities. A completed actionable result can be converted into a content-addressed task proposal, reviewed as a dependency-closed set, and handed into structured project authoring. The handoff preserves source identifiers and effective ordering, including resolver-added dependencies, but deliberately leaves ownership, effort, deliverables, evidence, risks, gates, and route conditions for human completion before project analysis and exact case approval. Start with the labeled illustrative example:

```bash
npm run cli -- methods-analyze --input examples/planning-methods.json
npm run cli -- method-task-preview --input examples/planning-methods.json --method goal_regression
```

See [`docs/PLANNING_METHODS.md`](docs/PLANNING_METHODS.md) for contracts, algorithms, assumptions, complexity, and refusal behavior.

The Project Route Atlas and `project-analyze` CLI handle deeper projects with ten or more independently completable leaves. A project contract combines one hierarchical work breakdown with decision options, route-specific tasks, alternative prerequisite joins, access and approval gates, scenarios, hard cost/time/risk caps, critical paths, and a bounded route tree. Exhaustive search remains the default and fails truthfully when the complete tree exceeds its budget. Exact constraint-pruned search can skip whole branches only when monotone hard facts prove that no later choice can repair them; a completed receipt counts every evaluated and safely rejected route and remains globally approval-eligible, while either search budget ending returns no recommendation. When a project declares resource calendars, the shared scheduler now backtracks over bounded start-time assignments rather than treating one greedy priority order as proof: a complete result carries either a feasible witness or an exhaustive infeasibility guarantee, and `executionModel.maxExpandedStates` exhaustion withholds route ranking, sensitivity, and approval. Opt-in deterministic beam search reports evaluated coverage and a `best_evaluated_only` guarantee, and its `searched` candidates cannot be approved as global results. `project-artifact-preview` and the browser artifact reviewer deterministically extract line-provenanced candidates from bounded Markdown or plain text; completed rows remain visible but unselected, and no extracted wording becomes project state until a person chooses candidates and completes the missing deliverables, evidence, dependencies, estimates, gates, alternatives, and decision inputs in structured authoring. Before replacing an accepted analysis, `project-revision-preview` and the browser revision reviewer compare the frozen baseline and candidate, including source tasks and decisions, evaluated-route feasibility, selected work, route measures, and critical-path membership and duration; non-exhaustive comparisons are explicitly scoped to evaluated candidates. Case integration then previews exact task, decision, dependency, and monitoring additions, updates, removals, unchanged records, and execution evidence that must be revalidated; when the selected project changes the execution policy, the same preview names every route forecast that approval will conservatively return to unquantified. Approved project critical-path membership appears on live tasks as the longest declared focused-work chain, never as an elapsed-time forecast or schedule guarantee. Live execution enforces graph prerequisites, resolves access/consent/approval gates only from exact accepted-evidence mappings, and requires every declared completion proof before a compiled project task can close. Byte-identical reapproval preserves execution history; a changed upstream contract resets completed or in-progress descendants whose evidence is now stale while retaining still-valid satisfied gates. The packaged 20-project field corpus covers websites, facilities, procurement, taxes, business operations, learning, data migration, career work, and backup systems:

```bash
npm run dogfood:projects:generate
npm run dogfood:projects:analyze > project-analysis.json
npm run cli -- schema project-corpus
npm run cli -- project-revision-preview --baseline accepted-projects.json --candidate revised-projects.json
```

The same contract can carry a one-to-twenty-year life-direction profile. It adds desired and protected life conditions, explicitly declared learnable character practices, supporting environmental/relational/financial/health/skill/system conditions, persistent tensions with resolution rules, replan triggers, monthly/quarterly/annual review cadences, and recurring-task start/end years. Route analysis then reports one-pass work, horizon-wide lifecycle effort, peak annual recurring load, and route-level coverage; sustainability can participate in utility and enforce a hard annual-capacity limit.

The packaged life-goal benchmark exercises 20 deliberately different directions, 1,253 atomic tasks, and all 1,620 declared routes under steady, adaptive, and opportunity-seeking benchmark orientations:

```bash
npm run dogfood:life-goals:generate
npm run dogfood:life-goals:analyze > life-goal-analysis.json
npm run cli -- project-analyze --input examples/life-goal-dogfood-corpus.json > exhaustive-life-goal-analysis.json
```

The dogfood command uses `--compact`, retaining selected routes, life profiles, coverage, gates, and diagnostics while omitting the exhaustive route rows and work breakdowns with an explicit retrieval hint. The final command emits the full analysis.

Open **Project route lab** in the web header to load either field corpus. Route Atlas analyzes a compact overview, retrieves full evaluated detail for the selected project on demand, bounds route rows to 15 by default, and exposes search/state filters plus an explicit show-all control. Its search receipt distinguishes exact exhaustive coverage from bounded candidate search. For exhaustive results, its sensitivity view reports the runner-up decision margin, Pareto routes, dominance, exact one-weight and one-scenario tie thresholds for expected-utility choices, hard-cap slack, and alternatives excluded only by one near-miss cap; searched results scope every comparison to evaluated candidates and never claim a global optimum. These are one-way declared-input checks, not probabilities or a global robustness proof; maximin and minimax-regret omit linear weight thresholds because their extrema change piecewise. The examples’ task hours, costs, scenario weights, utilities, risks, evidence scores, reversibility scores, supporting-condition statuses, and personality-adjacent labels are declared synthetic benchmark values, not researched facts, diagnoses, probabilities, or advice; replace them with consented current evidence and responsible professional approval for real decisions.

The debt-payoff planning lens and workspace address the original “pay off my debt” failure directly. A user enters statement-derived balances, APRs, minimums, account status, a genuinely available monthly debt budget, and buffer requirements. The deterministic pack compares avalanche, snowball, and optional buffer-first routes month by month; reports modeled payoff time, interest, the budget required to hit the chosen horizon, and infeasibility; and produces a specific evidence-gated action sequence, re-run tripwires, and professional-review gates. It never treats a payment order as a probability or generic financial directive.

```bash
npm run cli -- debt-plan --input examples/debt-payoff.json
npm run cli -- debt-plan --input examples/debt-payoff.json --include-schedule
npm run cli -- debt-approval-preview --case <case-id> --input examples/debt-payoff.json --strategy avalanche --rationale "Current records support this route."
npm run cli -- debt-approve --case <case-id> --input examples/debt-payoff.json --strategy avalanche --rationale "Current records support this route." --approve-hash <preview-hash>
```

The first command returns an agent-friendly summary and omits monthly rows with an explicit retrieval hint. The second emits the complete payment schedule. Approval remains separate from mathematical ranking: a person chooses one feasible strategy, records a rationale, reviews its exact version-bound effects, and supplies the returned hash to commit it. The approved strategy becomes an explicitly unquantified route, an approved decision, eight dependency-ordered tasks with exact completion evidence, professional-review gates when account status requires them, six tripwire checks, and an immutable computation receipt. Changed balances or strategy reset stale debt-task completion for revalidation while an exact reapproval preserves valid work. The labeled Debt payoff tab provides the same compare → choose → preview → approve path.

Operational surfaces include a receipt-tracked local notification digest with per-case preferences, deterministic local assistant critiques behind an inspectable proposal/privacy/hash boundary, complete hashed case archives and workspace backups, preview-first restore, complete confirmed deletion, version diffs, and safe Markdown/JSON/CSV/PDF/static-HTML/iCalendar exports. An approved route plan also produces one cohesive operating guide with outcome-first backwards phases, an explicit probe/hedge/commit/maintain/exit ladder, evidence and risk playbooks, live monitoring-driven posture, and source-linked Markdown, task CSV, timeline CSV, Mermaid, and iCalendar downloads.

Omndiction runway and service-capacity v1 accept independent mechanisms only and label forecasts insufficient-history until comparable resolved history supports stronger calibration claims. Durable background compute-job streaming/cancellation and the Phase 3+ research kernels remain typed unavailable until their promotion evidence exists; active engine processes and Omndiction requests already have tested fail-closed cancellation. The assistant boundary accepts injected local or remote providers, but the production package intentionally bundles no network provider or credentials and remains fully useful through deterministic local review. The exact promotion gates and frozen prototype disposition are documented in `IMPLEMENTATION_PLAN.md` and `PROTOTYPE_FEATURE_DISPOSITION.md`.
