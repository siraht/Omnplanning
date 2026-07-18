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

## Verify

```bash
npm run verify
```

This runs server and browser type checks, the full unit/integration suite including the real Omndiction subprocess contract, server and web production builds, a packaged-production startup smoke test, and the CLI/engine smoke workflow.

Useful focused commands:

```bash
npm test
npm run cli -- smoke
npm run cli -- new --goal "Launch a bounded paid pilot"
npm run cli -- export --case <case-id> --format markdown
npm run cli -- export --case <case-id> --format operating-guide
npm run cli -- export --case <case-id> --format operating-graph
```

## Implemented workflows and limits

The browser supports case creation and recovery, required and optional interview questions, compilation preview and approval, outcome/current-reality inspection, distinct route policies, constraint-first backwards route planning with capacity calendars and explicit decision rules, evidence-gated task transitions, approved route/task dependency inspection, editable linked tripwires and stop-losses, overdue/triggered/cleared monitoring states, exact user-controlled reinterview answers and dismissal history, approved decision records, bounded manual/file evidence intake, dependence and duplicate disclosure, accepted-no-change/rejection review, declared append-only update rules, exact replan preview and approval, real Omndiction financial-runway and priority/deadline service-capacity forecasts, immutable run provenance, accepted-evidence-backed binary/continuous resolution, proper-score history, version history, restore, and dossier export. An approved route plan also produces one cohesive operating guide with outcome-first backwards phases, an explicit probe/hedge/commit/maintain/exit ladder, evidence and risk playbooks, live monitoring-driven posture, and source-linked Markdown, task CSV, timeline CSV, and Mermaid downloads.

Omndiction runway and service-capacity v1 accept independent mechanisms only and label forecasts insufficient-history until comparable resolved history supports stronger calibration claims. The frozen prototype disposition is documented in `PROTOTYPE_FEATURE_DISPOSITION.md`. Backup/restore, complete case export/deletion, restrictive local permissions, notifications, contract-gated advanced kernels, and optional provider-neutral assistance remain tracked in `IMPLEMENTATION_PLAN.md`.
