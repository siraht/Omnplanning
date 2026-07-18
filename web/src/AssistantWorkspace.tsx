import { useEffect, useState } from "react";
import { api, post } from "./api";
import type { AssistantProposal, PlanningWorld } from "./types";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The assistant proposal could not be processed.";
}

export function AssistantWorkspace({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const [rationale, setRationale] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const result = await api<{ proposals: AssistantProposal[] }>(`/api/cases/${world.case.id}/assistant/proposals`);
    setProposals(result.proposals);
  }

  useEffect(() => {
    void load().catch((caught) => setError(errorMessage(caught)));
  }, [world.case.id]);

  async function propose() {
    setBusy("new");
    setError("");
    try {
      const result = await post<{ proposal: AssistantProposal }>(`/api/cases/${world.case.id}/assistant/proposals`, {});
      setProposals((current) => [result.proposal, ...current]);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  async function review(proposal: AssistantProposal, decision: "apply" | "reject") {
    setBusy(proposal.id);
    setError("");
    try {
      const result = await post<{ proposal: AssistantProposal }>(`/api/assistant/proposals/${proposal.id}/review`, {
        caseId: world.case.id,
        decision,
        proposalHash: proposal.proposalHash,
        rationale: rationale[proposal.id]
      });
      setProposals((current) => current.map((item) => item.id === proposal.id ? result.proposal : item));
      if (decision === "apply") await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="assistant-workspace">
      <header className="assistant-workspace__heading">
        <div>
          <p className="eyebrow">Optional proposal boundary</p>
          <h2>Ask for a critique without surrendering the plan</h2>
          <p>With no provider configured, Omnplanning runs a deterministic local review. Every result is a proposal: inspect the exact fields, redactions, retention state, output, and hash before adding its bounded question to the reinterview queue.</p>
        </div>
        <button className="button button--primary" onClick={() => void propose()} disabled={busy === "new"}>{busy === "new" ? "Reviewing locally…" : "Create local critique"}</button>
      </header>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {proposals.length === 0 ? (
        <div className="empty-state empty-state--tall"><b>No assistant proposal exists.</b><span>The normal interview and planning workflows remain fully usable without one.</span></div>
      ) : (
        <div className="assistant-proposals">
          {proposals.map((proposal) => (
            <article key={proposal.id} className="assistant-proposal">
              <header>
                <div><span>{proposal.status}</span><h3>{proposal.response.summary}</h3></div>
                <strong>{proposal.deterministicFallback ? "Deterministic local" : `${proposal.boundary.provider} · ${proposal.boundary.model}`}</strong>
              </header>
              {proposal.response.observations.length > 0 && <ul>{proposal.response.observations.map((item) => <li key={item}>{item}</li>)}</ul>}
              {proposal.response.suggestedQuestion && (
                <section className="assistant-question">
                  <span>Bounded proposed change · one review question</span>
                  <h4>{proposal.response.suggestedQuestion.question}</h4>
                  <p>{proposal.response.suggestedQuestion.reason}</p>
                  <small>{proposal.response.suggestedQuestion.urgency} urgency · {proposal.response.suggestedQuestion.expectedDecisionImpact} decision impact</small>
                </section>
              )}
              <details className="assistant-boundary">
                <summary>Inspect privacy and payload boundary</summary>
                <dl>
                  <div><dt>Execution</dt><dd>{proposal.boundary.localVsRemote}</dd></div>
                  <div><dt>Retention</dt><dd>{proposal.boundary.retentionTrainingSetting.replaceAll("_", " ")}</dd></div>
                  <div><dt>Consent</dt><dd>{proposal.boundary.userConsentState.replaceAll("_", " ")}</dd></div>
                  <div><dt>Redactions</dt><dd>{proposal.boundary.redactionsApplied.length || "None"}</dd></div>
                </dl>
                <p>Fields presented: {proposal.boundary.fieldsSent.join(" · ")}</p>
                <pre>{JSON.stringify(proposal.request.redactedPayload, null, 2)}</pre>
                <code>Proposal hash: {proposal.proposalHash}</code>
              </details>
              {proposal.status === "previewed" ? (
                <div className="assistant-review">
                  <label htmlFor={`assistant-rationale-${proposal.id}`}>Review rationale</label>
                  <textarea id={`assistant-rationale-${proposal.id}`} rows={2} value={rationale[proposal.id] ?? ""} onChange={(event) => setRationale((current) => ({ ...current, [proposal.id]: event.target.value }))} />
                  <div className="button-row">
                    <button className="button button--quiet" disabled={!rationale[proposal.id]?.trim() || busy === proposal.id} onClick={() => void review(proposal, "reject")}>Reject proposal</button>
                    <button className="button button--primary" disabled={!rationale[proposal.id]?.trim() || busy === proposal.id} onClick={() => void review(proposal, "apply")}>{busy === proposal.id ? "Recording…" : "Add exact question"}</button>
                  </div>
                </div>
              ) : <p className="semantic-note">{proposal.review?.rationale}</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
