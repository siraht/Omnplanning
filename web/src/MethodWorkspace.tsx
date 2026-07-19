import { useMemo, useState } from "react";
import { post } from "./api";
import type { ArtifactTaskIntake } from "./GuidedProjectAuthor";
import type { PlanningWorld } from "./types";

type MethodResult = {
  method: string;
  status: "completed" | "infeasible" | "budget_exhausted";
  guarantee: "exact" | "bounded_approximation" | "diagnostic";
  semantics: string;
  additions: string[];
  diagnostics: string[];
  output: Record<string, unknown>;
};

type MethodAnalysis = {
  requestId: string;
  requestHash: string;
  semantics: string;
  results: MethodResult[];
  composition: string[];
};

type MethodTaskProposal = {
  committed: false;
  requestId: string;
  requestHash: string;
  selectedMethod: string;
  sourceGuarantee: string;
  proposalHash: string;
  semantics: string;
  taskCandidates: Array<{
    candidateId: string;
    sourceMethod: string;
    sourceId: string;
    occurrence: number;
    label: string;
    dependencyCandidateIds: string[];
    declaredCost?: number;
    declaredDuration?: number;
    durationUnit?: string;
    selectedByDefault: true;
    missingProjectFields: string[];
  }>;
  warnings: string[];
  handoffBoundary: string;
};

const actionableMethods = new Set(["goal_regression", "htn_decomposition", "and_or", "critical_path", "partial_order", "state_reachability"]);

function starterRequest(world: PlanningWorld) {
  const actions = [
    { id: "illustrative-investigate", label: "Illustrative: investigate the gap", preconditions: ["current-state-known"], addEffects: ["evidence-ready"], deleteEffects: [], cost: 1 },
    { id: "illustrative-execute", label: "Illustrative: execute a bounded route", preconditions: ["evidence-ready"], addEffects: ["outcome-achieved"], deleteEffects: [], cost: 2 }
  ];
  return {
    contractVersion: "1.0",
    requestId: `illustrative-method-lab:${world.case.id}`,
    methods: ["goal_regression", "htn_decomposition", "and_or", "critical_path", "partial_order", "temporal_network", "state_reachability"],
    goalRegression: {
      initialFacts: ["current-state-known"], goalFacts: ["outcome-achieved"], actions,
      algorithm: "a_star", beamWidth: 20, maxExpandedStates: 1000
    },
    htn: {
      initialFacts: ["current-state-known"], rootTasks: ["illustrative-outcome"],
      tasks: [
        { id: "illustrative-outcome", label: "Illustrative outcome", kind: "compound" },
        { id: "investigate-task", label: "Investigate", kind: "primitive", actionId: "illustrative-investigate" },
        { id: "execute-task", label: "Execute", kind: "primitive", actionId: "illustrative-execute" }
      ],
      methods: [{ id: "evidence-first", taskId: "illustrative-outcome", label: "Evidence first", preconditions: ["current-state-known"], orderedSubtasks: ["investigate-task", "execute-task"], priority: 0 }],
      actions, maxExpandedTasks: 1000
    },
    andOr: {
      rootId: "ready", nodes: [
        { id: "ready", label: "Illustrative readiness", kind: "and", children: ["required-proof", "route-choice"], available: true, cost: 0 },
        { id: "required-proof", label: "Required proof", kind: "leaf", children: [], available: true, cost: 1 },
        { id: "route-choice", label: "Route choice", kind: "or", children: ["route-a", "route-b"], available: true, cost: 0 },
        { id: "route-a", label: "Illustrative route A", kind: "leaf", children: [], available: true, cost: 2 },
        { id: "route-b", label: "Illustrative route B", kind: "leaf", children: [], available: true, cost: 3 }
      ]
    },
    criticalPath: {
      durationUnit: "week", targetDeadline: 5,
      tasks: [
        { id: "investigate", label: "Illustrative investigation", dependencies: [], optimisticDuration: 1, mostLikelyDuration: 2, pessimisticDuration: 3 },
        { id: "execute", label: "Illustrative execution", dependencies: ["investigate"], optimisticDuration: 1, mostLikelyDuration: 2, pessimisticDuration: 4 }
      ]
    },
    partialOrder: {
      initialFacts: ["current-state-known"],
      steps: [
        { id: "investigate", label: "Investigate", preconditions: ["current-state-known"], addEffects: ["evidence-ready"], deleteEffects: [] },
        { id: "execute", label: "Execute", preconditions: ["evidence-ready"], addEffects: ["outcome-achieved"], deleteEffects: [] },
        { id: "archive-evidence", label: "Archive temporary evidence", preconditions: [], addEffects: ["evidence-archived"], deleteEffects: ["evidence-ready"] }
      ],
      orderings: [{ before: "investigate", after: "execute" }],
      causalLinks: [{ producer: "investigate", consumer: "execute", condition: "evidence-ready" }],
      resolutionMode: "resolve", maxResolutionStates: 1000, maxAddedOrderings: 20
    },
    temporalNetwork: {
      events: ["start", "evidence-ready", "outcome"], anchorEvent: "start",
      constraints: [
        { fromEvent: "start", toEvent: "evidence-ready", minimumLag: 1, maximumLag: 3 },
        { fromEvent: "evidence-ready", toEvent: "outcome", minimumLag: 1, maximumLag: 2 }
      ]
    },
    stateReachability: {
      states: ["current", "evidence-ready", "outcome"], initialState: "current", goalStates: ["outcome"],
      transitions: [
        { id: "investigate", label: "Investigate", fromState: "current", toState: "evidence-ready", cost: 1 },
        { id: "execute", label: "Execute", fromState: "evidence-ready", toState: "outcome", cost: 2 }
      ],
      maxExpandedStates: 1000
    }
  };
}

/** Human contract editor and result explainer for the deterministic planning-method engine. */
export function MethodWorkspace({ world, onSendToProject }: { world: PlanningWorld; onSendToProject?: (intake: ArtifactTaskIntake) => void }) {
  const starter = useMemo(() => JSON.stringify(starterRequest(world), null, 2), [world.case.id]);
  const [document, setDocument] = useState(starter);
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<MethodAnalysis>();
  const [analyzedRequest, setAnalyzedRequest] = useState<Record<string, unknown>>();
  const [proposalMethod, setProposalMethod] = useState("");
  const [proposal, setProposal] = useState<MethodTaskProposal>();
  const [proposalSelections, setProposalSelections] = useState<Record<string, boolean>>({});
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function analyze() {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const request = JSON.parse(document) as unknown;
      const response = await post<{ committed: false; result: MethodAnalysis }>("/api/methods/analyze", { request });
      setResult(response.result);
      setAnalyzedRequest(request as Record<string, unknown>);
      const firstActionable = response.result.results.find((item) => item.status === "completed" && actionableMethods.has(item.method))?.method ?? "";
      setProposalMethod(firstActionable);
      setProposal(undefined);
      setProposalSelections({});
      setProposalError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The planning method contract is invalid.");
    } finally {
      setBusy(false);
    }
  }

  async function previewTasks() {
    if (!analyzedRequest || !proposalMethod) return;
    setProposalBusy(true);
    setProposalError("");
    try {
      const next = await post<MethodTaskProposal>("/api/methods/tasks/preview", {
        request: { contractVersion: "1.0", request: analyzedRequest, selectedMethod: proposalMethod }
      });
      setProposal(next);
      setProposalSelections(Object.fromEntries(next.taskCandidates.map((candidate) => [candidate.candidateId, candidate.selectedByDefault])));
    } catch (caught) {
      setProposalError(caught instanceof Error ? caught.message : "The selected method could not produce a task proposal.");
    } finally {
      setProposalBusy(false);
    }
  }

  function sendToProject() {
    if (!proposal || !onSendToProject) return;
    const selected = proposal.taskCandidates.filter((candidate) => proposalSelections[candidate.candidateId]);
    const selectedIds = new Set(selected.map((candidate) => candidate.candidateId));
    if (selected.some((candidate) => candidate.dependencyCandidateIds.some((id) => !selectedIds.has(id)))) return;
    onSendToProject({
      proposalHash: proposal.proposalHash,
      sourceLabel: `Planning method ${proposal.requestId} · ${proposal.selectedMethod} · request ${proposal.requestHash} · declared costs and durations retain their original units`,
      tasks: selected.map((candidate) => ({
        candidateId: candidate.candidateId,
        label: candidate.label,
        workstream: `Method · ${candidate.sourceMethod.replaceAll("_", " ")}`,
        owner: "Unassigned",
        defaultHours: 1,
        dependencyCandidateIds: candidate.dependencyCandidateIds
      }))
    });
  }

  const completed = result?.results.filter((item) => item.status === "completed").length ?? 0;
  const proposalMethods = result?.results.filter((item) => item.status === "completed" && actionableMethods.has(item.method)) ?? [];
  const selectedCandidates = proposal?.taskCandidates.filter((candidate) => proposalSelections[candidate.candidateId]) ?? [];
  const selectedCandidateIds = new Set(selectedCandidates.map((candidate) => candidate.candidateId));
  const missingDependencies = proposal?.taskCandidates.flatMap((candidate) => !proposalSelections[candidate.candidateId] ? [] : candidate.dependencyCandidateIds.filter((id) => !selectedCandidateIds.has(id)).map((id) => ({ candidate: candidate.label, dependencyId: id }))) ?? [];
  return (
    <div className="method-workspace">
      <header>
        <p className="eyebrow">Planning method foundry</p>
        <h2>Choose the structure that fits the problem</h2>
        <p>Run backwards regression, decomposition, prerequisite logic, critical path, plan-space checks, temporal propagation, and state reachability as distinct methods. They compose through explicit additions and never vote, invent facts, or turn costs into probabilities.</p>
      </header>
      <div className="method-layout">
        <section className="analysis-contract">
          <div className="analysis-contract__intro">
            <h3>Versioned method request</h3>
            <p>The starter is labeled illustrative. Replace its facts, actions, methods, durations, costs, events, and transitions with values you can defend, then remove methods that do not apply.</p>
            <strong>Exact guarantees apply only to the declared finite model. PERT deadline probability is an uncalibrated normal approximation and remains labeled separately.</strong>
          </div>
          <label htmlFor="method-json">Planning method request</label>
          <textarea
            id="method-json"
            className="analysis-json"
            rows={32}
            spellCheck={false}
            value={document}
            onChange={(event) => { setDocument(event.target.value); setConfirmed(false); setResult(undefined); setAnalyzedRequest(undefined); setProposal(undefined); setProposalSelections({}); setProposalError(""); }}
          />
          <label className="analysis-confirm">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            <span>I reviewed every fact, action, method, cost, duration, constraint, and transition. Any illustrative value left in the request is intentionally synthetic.</span>
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="button-row">
            <button className="button button--quiet" onClick={() => { setDocument(starter); setConfirmed(false); setResult(undefined); setAnalyzedRequest(undefined); setProposal(undefined); setProposalSelections({}); setError(""); setProposalError(""); }}>Reset illustrative contract</button>
            <button className="button button--primary" disabled={!confirmed || busy} onClick={() => void analyze()}>{busy ? "Checking structures…" : "Analyze without committing"}</button>
          </div>
        </section>
        <section className="method-results" aria-live="polite">
          {!result ? (
            <div className="empty-state empty-state--tall"><b>No method analysis yet.</b><span>Review the illustrative contract, replace unsupported values, and confirm the exact finite model before running it.</span></div>
          ) : (
            <>
              <article className="method-summary">
                <div><span>{completed}/{result.results.length}</span><strong>methods completed</strong></div>
                <div><span>{result.requestHash.slice(0, 12)}</span><strong>frozen request hash</strong></div>
                <p>{result.semantics}</p>
              </article>
              <div className="method-cards">
                {result.results.map((item) => (
                  <article key={item.method} className={`method-card method-card--${item.status}`}>
                    <header><span>{item.status.replaceAll("_", " ")}</span><em>{item.guarantee.replaceAll("_", " ")}</em></header>
                    <h3>{item.method.replaceAll("_", " ")}</h3>
                    <p>{item.semantics}</p>
                    {item.additions.length > 0 && <ol>{item.additions.map((addition) => <li key={addition}>{addition}</li>)}</ol>}
                    <details><summary>Diagnostics and complete output</summary><ul>{item.diagnostics.map((diagnostic) => <li key={diagnostic}>{diagnostic}</li>)}</ul><pre>{JSON.stringify(item.output, null, 2)}</pre></details>
                  </article>
                ))}
              </div>
              {onSendToProject && proposalMethods.length > 0 && <section className="method-handoff" aria-labelledby="method-handoff-title">
                <header><div><p className="eyebrow">Governed method handoff</p><h3 id="method-handoff-title">Turn one result into an editable project proposal</h3><p>Choose one successful method. The proposal preserves its source IDs and ordering, then stops before inventing ownership, effort, proof, risks, authority, alternatives, or route scores.</p></div></header>
                <div className="method-handoff__controls"><label>Source method<select value={proposalMethod} onChange={(event) => { setProposalMethod(event.target.value); setProposal(undefined); setProposalSelections({}); setProposalError(""); }}>{proposalMethods.map((item) => <option key={item.method} value={item.method}>{item.method.replaceAll("_", " ")} · {item.guarantee.replaceAll("_", " ")}</option>)}</select></label><button className="button button--quiet" onClick={() => void previewTasks()} disabled={proposalBusy || !proposalMethod}>{proposalBusy ? "Building proposal…" : "Preview task handoff"}</button></div>
                {proposalError && <p className="inline-error" role="alert">{proposalError}</p>}
                {proposal && <div className="method-handoff__proposal">
                  <div className="method-handoff__receipt"><span>Proposal {proposal.proposalHash.slice(0, 12)}</span><span>{proposal.sourceGuarantee.replaceAll("_", " ")}</span><span>{selectedCandidates.length}/{proposal.taskCandidates.length} selected</span></div>
                  <ol>{proposal.taskCandidates.map((candidate) => <li key={candidate.candidateId}><label><input type="checkbox" checked={Boolean(proposalSelections[candidate.candidateId])} onChange={(event) => setProposalSelections({ ...proposalSelections, [candidate.candidateId]: event.target.checked })} /><span><b>{candidate.label}</b><small>{candidate.sourceId} · {candidate.dependencyCandidateIds.length} declared prerequisite{candidate.dependencyCandidateIds.length === 1 ? "" : "s"}{candidate.declaredCost !== undefined ? ` · cost ${candidate.declaredCost}` : ""}{candidate.declaredDuration !== undefined ? ` · duration ${candidate.declaredDuration} ${candidate.durationUnit}` : ""}</small></span></label></li>)}</ol>
                  {missingDependencies.length > 0 && <p className="method-handoff__dependency-warning" role="note">Restore every selected task's prerequisite before handoff: {missingDependencies.map((item) => `${item.candidate} needs ${item.dependencyId}`).join("; ")}.</p>}
                  <ul>{proposal.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
                  <footer><p>{proposal.handoffBoundary}</p><button className="button button--primary" disabled={!selectedCandidates.length || Boolean(missingDependencies.length)} onClick={sendToProject}>Send {selectedCandidates.length} selected task{selectedCandidates.length === 1 ? "" : "s"} to Project build</button></footer>
                </div>}
              </section>}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
