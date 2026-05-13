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
npm run verify
npm run cli -- smoke
```
