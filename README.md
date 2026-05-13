# Omnplanning v2

Local-first backwards-planning foundation based on `plan.md`.

Phase 0 includes:

- TypeScript Zod schemas for the `PlanningWorld` ontology.
- Python Pydantic models and NDJSON engine subprocess protocol.
- Explicit probability semantics for route outcomes, route-choice weights, portfolio allocation weights, and scenario events.
- Validation gates for graph layers, probability modes, evidence application, route weights, and sensitive-domain safety profiles.
- CLI smoke test and architecture mapping from the old prototype.

Run:

```bash
npm install
python3 -m venv .venv
.venv/bin/pip install -r engine/requirements.txt
npm run verify
npm run cli -- smoke
```

Useful local commands:

```bash
npm run cli -- init-sample
npm run cli -- export --case case-001 --format markdown
npm run dev:api
```

The API listens on `http://localhost:5175` by default. Mutating endpoints require `idempotency-key`, `x-actor-id`, and `x-actor-source` metadata.
