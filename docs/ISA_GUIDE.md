# Ideal State Artifact guide

An Ideal State Artifact (ISA) is Omnplanning’s versioned statement of desired reality. It records literal intent, reviewed interpretations, testable criteria, protections, authority, verification, assumptions, measurements, and unresolved fog. It does not replace projects, tasks, evidence, forecasts, or decisions: it explains what those objects serve and what would count as a real outcome.

```text
intent → criteria → routes/work/analysis → accepted observations → evaluation
```

Task completion never closes an outcome criterion. A forecast is analytical context, not an observation of its predicted future. Omndiction may return uncertainty under a reviewed purpose slice, but only Omnplanning’s separate evidence/evaluation path can update criterion state.

## Small human workflow

In the browser, create or open a case and choose **Ideal state**.

1. Enter the goal in the principal’s own words. That text remains visibly literal.
2. Describe the present problem, successful state, minimum outcome, observable outcomes, protections, unacceptable outcomes, stakeholders, principles, constraints, and material unknowns.
3. Classify governance inputs. Unknown is valid and may raise the minimum governance profile.
4. Review the compiled artifact without writes. Literal text and system-derived interpretations remain separate.
5. Inspect the criterion atlas, coverage, authority, fog, diagnostics, and preflight challenges.
6. Create a candidate. This still does not change the approved ISA.
7. Confirm and approve the exact candidate hash. For revisions, review the frozen recorded-graph blast radius first.
8. Trace work to criteria, add current-state observations, preview and approve evaluations, and derive a gap assessment as separate operations.

Approved artifacts offer `human`, `resume`, `portable`, and `audit` Markdown profiles. Portable is lossless. Human and resume are intentionally lossy and say so.

For a revision, the review shows affected evaluations, plans, forecasts, trace cutoff, completeness, conservative staleness, and receipt hash. A relevant approved trace appended afterward invalidates approval; an append in a proven-unrelated partition does not. Recreate the candidate to review a new receipt.

## CLI workflow

Discover live contracts before scripting:

```bash
omnplan-v2 capabilities
omnplan-v2 schema ideal-state-authoring
omnplan-v2 robot-docs
omnplan-v2 ideal-state --help
```

Create, inspect, and approve:

```bash
omnplan-v2 ideal-state create --input authoring.json --dry-run
omnplan-v2 ideal-state create --input authoring.json --db plan.db
omnplan-v2 ideal-state audit --candidate <revision-id> --db plan.db
omnplan-v2 ideal-state diff --candidate <revision-id> --db plan.db
omnplan-v2 ideal-state impact --candidate <revision-id> --max-nodes 5000 --max-edges 20000 --max-depth 16 --db plan.db
omnplan-v2 ideal-state approve --candidate <revision-id> --approve-hash <exact-hash> --db plan.db
omnplan-v2 ideal-state show --artifact <artifact-id> --db plan.db
```

Operate the intent graph and fresh contexts:

```bash
omnplan-v2 ideal-state trace-append --input trace.json --db plan.db
omnplan-v2 ideal-state trace --input traversal.json --db plan.db
omnplan-v2 ideal-state coverage --artifact <artifact-id> --work work.json --db plan.db
omnplan-v2 ideal-state scope-create --input scope-request.json --db plan.db
omnplan-v2 ideal-state scope-reconcile --input proposal.json --db plan.db
omnplan-v2 ideal-state planning-audit --input project-links.json --db plan.db
```

Assess reality without rewriting intent:

```bash
omnplan-v2 ideal-state current-state-append --input snapshot.json --db plan.db
omnplan-v2 ideal-state evaluation-preview --input evaluation-request.json
omnplan-v2 ideal-state evaluation-approve --input approved-evaluation.json --db plan.db
omnplan-v2 ideal-state gap-create --input gap-request.json --db plan.db
omnplan-v2 ideal-state reevaluate --input signals.json
omnplan-v2 ideal-state longitudinal-health --input monitors.json
omnplan-v2 ideal-state direction-health --input directions.json
```

Model uncertainty under minimum disclosure:

```bash
omnplan-v2 ideal-state purpose-preview --input purpose-request.json --db plan.db
omnplan-v2 ideal-state analysis-run --input reviewed-run.json --db plan.db
omnplan-v2 ideal-state receipt-ingest --input returned-receipt.json --db plan.db
omnplan-v2 ideal-state receipts --artifact <artifact-id> --db plan.db
```

Manage exact primary-parent hierarchy definitions:

```bash
omnplan-v2 ideal-state hierarchy-show --artifact <artifact-id> --db plan.db
omnplan-v2 ideal-state hierarchy-approve --input membership.json --expected-prior none --db plan.db
```

Hierarchy approval is atomic. A child has at most one active primary parent. Memberships pin exact roots and parent-owned constraint revisions. Stale pins, cycles, multiple parents, and inherited conflicts block. A bridge criterion remains independently evaluated; child completion alone cannot close it.

Run large work through the durable control plane:

```bash
omnplan-v2 schema ideal-state-job
omnplan-v2 job submit --input examples/isa/job-hierarchy.json --db plan.db
omnplan-v2 job show --job <job-id> --db plan.db
omnplan-v2 job cancel --job <job-id> --db plan.db
omnplan-v2 job retry --job <job-id> --db plan.db
```

Audit, impact, export, and hierarchy jobs freeze their exact inputs, capability version, and budgets. They persist progress, enforce output ceilings, publish only an atomic complete or explicitly partial result, and never publish abandoned work. Cancellation is durable; an isolated API/CLI worker cannot commit after cancellation. A restart marks orphaned work `interrupted`, and retry creates a new job linked to the old job while preserving the same input hash.

## HTTP API

The browser uses the same contracts. JSON mutations require `content-type: application/json`, an `idempotency-key`, and local actor headers (`x-actor-id`, `x-actor-type`, `x-actor-source`). Main routes are:

| Purpose | Method and route |
|---|---|
| Compile/create | `POST /api/ideal-states/preview`, `POST /api/ideal-states` |
| Inspect | `GET /api/ideal-states/:artifactId`, `GET /api/ideal-state-scopes/:scopeId` |
| Bounded criterion browse | `GET /api/ideal-states/:artifactId/criteria?query=&parent=&cursor=&limit=`, `GET /api/ideal-states/:artifactId/criteria/:criterionId` |
| Audit/diff/impact | `GET /api/ideal-state-candidates/:revisionId/{audit,diff,impact}` |
| Exact approval | `POST /api/ideal-state-candidates/:revisionId/approve` |
| Export/import preview | `GET /api/ideal-states/:artifactId/export`, `POST /api/ideal-states/import-preview` |
| Trace/coverage | routes under `/api/ideal-states/:artifactId` for traces, traversal, and pursuit coverage |
| Hierarchy | `GET /api/ideal-state-hierarchy`, `POST /api/ideal-state-hierarchy/memberships` |
| Long-horizon health | `POST /api/ideal-state-health/longitudinal`, `POST /api/ideal-state-health/directions` |
| Purpose/receipts | purpose preview, analysis run, receipt ingestion/listing under `/api/ideal-states/:artifactId` |
| Assessment | current-state, evaluation preview/approval, gap, and reevaluation routes under `/api/ideal-states/:artifactId` |
| Durable jobs | `POST /api/ideal-state-jobs`, `GET /api/ideal-state-jobs/:jobId`, `POST .../{cancel,retry}` |

Validation errors use stable codes. Preview routes do not mutate. Mutations are idempotent or use exact base/approval hashes. Cancellation or Omndiction failure commits no partial receipt or evaluation.

## Long-horizon and monitoring semantics

Portfolio and life-direction output intentionally has `overallPercentage: null`. It keeps obligation tiers, protected conditions, recurrence, resource reserves, tradeoffs, allocation risk, and stale/disputed/unknown states separate. It never equates activity with life progress.

Longitudinal health only surfaces accepted ingested observations. It distinguishes recorded violation, consent withdrawal, ambiguity, missed detection latency, review due, and never observed. “Never observed” is not “safe.” Detection latency starts at a recorded observation; the product does not claim awareness of an event never recorded.

## Storage, privacy, and recovery

- SQLite keeps immutable revisions, manifests, events, traces, assessments, purpose receipts, impact receipts, and hierarchy contexts.
- Workspace backup `1.4` includes ISA archives, the cross-artifact hierarchy ledger, and hash-validated job history. Restore imports every artifact before hierarchy memberships and interrupts any formerly active worker rather than inventing a result.
- ISA deletion removes histories, traces, receipts, memberships, artifact-scoped jobs, and every frozen context touched by it.
- The server binds loopback only and has no remote authentication contract.
- Purpose slices name selected, redacted, retained, and omitted fields. A receipt can attest configured handling, not deletion by an external party.
- Human/resume exports are not backups. Use portable export or workspace backup.

## Scale and truthful limits

Traversal and impact requests carry node/edge/depth budgets and return `complete_recorded_graph` or `bounded_partial` with a frontier. Completeness describes recorded dependencies, not every consequence. Graph visualization is never the only navigation path. Approved criteria also have an indexed, semantic-root-ETagged API with stable filter-bound cursors and 250-row ceilings; selecting one criterion loads its immutable detail. The browser keeps at most 100 criterion rows in the DOM at once and progressively reveals more.

`benchmarks/isa-m8-release.json` covers 100/1,000, 10,000/100,000, and 50,000/500,000 criterion/trace tiers plus 50,000 criteria across 100 artifacts. It records runtime, cache conditions, indexes, budgets, and limitations. `benchmarks/isa-m8-corpus-audit.json` covers 20 projects and 20 life goals as synthetic declared dogfood; none is approved intent, field evidence, or advice.

## Troubleshooting

- `candidate base changed`: inspect reconciliation and deliberately rebase or abandon.
- `relevant dependency changed after impact preview`: recreate the candidate and review its new receipt.
- `bounded_partial`: raise the budget or accept conservative staleness; never relabel it complete.
- `interrupted` job: inspect diagnostics, then use `job retry` to preserve the frozen input while creating a new execution identity.
- stale hierarchy pin or inherited conflict: resolve it and approve a new atomic context.
- no approved ISA in a forecast lab: unlinked analysis remains allowed and explicitly unlinked.
- Omndiction unavailable: verify executable allowlisting, capability negotiation, limits, and local runtime path. No synthetic fallback is produced.
