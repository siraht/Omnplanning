import { FormEvent, useState } from "react";
import { post } from "./api";
import type { PlanningWorld, ReinterviewPrompt, ReinterviewResponsePreview } from "./types";

type PromptDraft = {
  question: string;
  reason: string;
  affectedUncertainty: string;
  expectedDecisionImpact: "low" | "medium" | "high";
  urgency: "low" | "medium" | "high";
  answerType: "text" | "list" | "date";
};

const newDraft = (): PromptDraft => ({
  question: "",
  reason: "",
  affectedUncertainty: "",
  expectedDecisionImpact: "medium",
  urgency: "medium",
  answerType: "text"
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The reinterview change could not be saved.";
}

function answerFor(prompt: ReinterviewPrompt, raw: string): string | string[] {
  return prompt.answerSchema.answerType === "list"
    ? raw.split("\n").map((item) => item.trim()).filter(Boolean)
    : raw.trim();
}

function formattedAnswer(answer: string | string[]): string {
  return Array.isArray(answer) ? answer.join(" · ") : answer;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function ReinterviewBoard({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [draft, setDraft] = useState<PromptDraft>(newDraft);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ReinterviewResponsePreview>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = world.reinterviewQueue.filter((prompt) => (prompt.status ?? "pending") === "pending");
  const history = world.reinterviewQueue.filter((prompt) => (prompt.status ?? "pending") !== "pending").reverse();

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy("create");
    setError("");
    setNotice("");
    try {
      await post("/api/reinterview/prompts", { caseId: world.case.id, prompt: draft });
      setDraft(newDraft());
      setNotice("Follow-up question added to the review queue.");
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  function updateAnswer(promptId: string, value: string) {
    setAnswers({ ...answers, [promptId]: value });
    if (preview?.promptId === promptId) setPreview(undefined);
  }

  function updateRationale(promptId: string, value: string) {
    setRationales({ ...rationales, [promptId]: value });
    if (preview?.promptId === promptId) setPreview(undefined);
  }

  async function previewResponse(prompt: ReinterviewPrompt) {
    const rawAnswer = answers[prompt.id] ?? "";
    const rationale = rationales[prompt.id]?.trim() ?? "";
    if (!rawAnswer.trim() || !rationale) {
      setError("Add an answer and a rationale before building the exact preview.");
      return;
    }
    setBusy(`preview:${prompt.id}`);
    setError("");
    setNotice("");
    try {
      const result = await post<{ preview: ReinterviewResponsePreview }>(`/api/reinterview/prompts/${prompt.id}/respond`, {
        caseId: world.case.id,
        answer: answerFor(prompt, rawAnswer),
        rationale,
        approve: false
      });
      setPreview(result.preview);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  async function approveResponse() {
    if (!preview) return;
    setBusy(`approve:${preview.promptId}`);
    setError("");
    setNotice("");
    try {
      await post(`/api/reinterview/prompts/${preview.promptId}/respond`, {
        caseId: world.case.id,
        answer: preview.answer,
        rationale: preview.rationale,
        approve: true,
        previewHash: preview.previewHash
      });
      setAnswers({ ...answers, [preview.promptId]: "" });
      setRationales({ ...rationales, [preview.promptId]: "" });
      setNotice("Exact reinterview response approved and versioned.");
      setPreview(undefined);
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  async function dismiss(prompt: ReinterviewPrompt) {
    const rationale = rationales[prompt.id]?.trim();
    if (!rationale) {
      setError("Add a rationale before dismissing a question.");
      return;
    }
    if (!window.confirm(`Dismiss “${prompt.question}”? The question and rationale will remain in history.`)) return;
    setBusy(`dismiss:${prompt.id}`);
    setError("");
    setNotice("");
    try {
      await post(`/api/reinterview/prompts/${prompt.id}/dismiss`, { caseId: world.case.id, rationale });
      setRationales({ ...rationales, [prompt.id]: "" });
      if (preview?.promptId === prompt.id) setPreview(undefined);
      setNotice("Question dismissed with its rationale preserved.");
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="reinterview-layout">
      <section className="panel reinterview-editor" aria-labelledby="reinterview-editor-title">
        <div className="panel__label">User-controlled follow-up</div>
        <h2 id="reinterview-editor-title">Ask the plan a new question</h2>
        <p>Create a bounded follow-up when reality changes or a decision still depends on an unresolved fact.</p>
        <form onSubmit={create}>
          <label htmlFor="new-prompt-question">Question</label>
          <textarea id="new-prompt-question" rows={3} value={draft.question} onChange={(event) => setDraft({ ...draft, question: event.target.value })} required />
          <label htmlFor="new-prompt-reason">Why it matters</label>
          <textarea id="new-prompt-reason" rows={2} value={draft.reason} onChange={(event) => setDraft({ ...draft, reason: event.target.value })} required />
          <label htmlFor="new-prompt-uncertainty">Affected uncertainty</label>
          <input id="new-prompt-uncertainty" value={draft.affectedUncertainty} onChange={(event) => setDraft({ ...draft, affectedUncertainty: event.target.value })} required />
          <div className="reinterview-editor__grid">
            <label htmlFor="new-prompt-impact">Decision impact<select id="new-prompt-impact" value={draft.expectedDecisionImpact} onChange={(event) => setDraft({ ...draft, expectedDecisionImpact: event.target.value as PromptDraft["expectedDecisionImpact"] })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
            <label htmlFor="new-prompt-urgency">Urgency<select id="new-prompt-urgency" value={draft.urgency} onChange={(event) => setDraft({ ...draft, urgency: event.target.value as PromptDraft["urgency"] })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
            <label htmlFor="new-prompt-answer-type">Answer type<select id="new-prompt-answer-type" value={draft.answerType} onChange={(event) => setDraft({ ...draft, answerType: event.target.value as PromptDraft["answerType"] })}><option value="text">Text</option><option value="list">List</option><option value="date">Date</option></select></label>
          </div>
          <button className="button button--primary" disabled={Boolean(busy)}>{busy === "create" ? "Adding…" : "Add follow-up question"}</button>
        </form>
      </section>

      <section className="reinterview-queue" aria-labelledby="reinterview-queue-title">
        <header><div><p className="eyebrow">Adaptive review queue</p><h2 id="reinterview-queue-title">{pending.length} question{pending.length === 1 ? "" : "s"} awaiting you</h2></div><span className="state-pill">Cadence · {world.monitoring.reinterviewCadence}</span></header>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <p className="live-notice" aria-live="polite">{notice}</p>
        {pending.length === 0 ? <div className="empty-state"><b>No follow-up is pending.</b><span>Create one when a changed fact or unresolved uncertainty could alter the next decision.</span></div> : <div className="prompt-list">{pending.map((prompt) => {
          const answerType = prompt.answerSchema.answerType ?? "text";
          const currentPreview = preview?.promptId === prompt.id ? preview : undefined;
          const appended = currentPreview?.changes.knownFactsAfter.filter((fact) => !currentPreview.changes.knownFactsBefore.includes(fact)) ?? [];
          const removedUnknowns = currentPreview?.changes.unknownsBefore.filter((fact) => !currentPreview.changes.unknownsAfter.includes(fact)) ?? [];
          return <article className={`prompt-card prompt-card--${prompt.urgency}`} key={prompt.id}>
            <header><div><span>{prompt.urgency} urgency</span><span>{prompt.expectedDecisionImpact} decision impact</span></div><em>{answerType.replace("_", " ")}</em></header>
            <h3>{prompt.question}</h3>
            <p>{prompt.reason}</p>
            <dl><dt>Affected uncertainty</dt><dd>{prompt.affectedUncertainty}</dd></dl>
            <label htmlFor={`prompt-answer-${prompt.id}`}>Your answer</label>
            {answerType === "date" ? <input id={`prompt-answer-${prompt.id}`} type="date" value={answers[prompt.id] ?? ""} onChange={(event) => updateAnswer(prompt.id, event.target.value)} /> : <textarea id={`prompt-answer-${prompt.id}`} rows={answerType === "list" ? 4 : 3} value={answers[prompt.id] ?? ""} onChange={(event) => updateAnswer(prompt.id, event.target.value)} placeholder={answerType === "list" ? "One item per line" : "What is now known?"} />}
            <label htmlFor={`prompt-rationale-${prompt.id}`}>Source and rationale</label>
            <textarea id={`prompt-rationale-${prompt.id}`} rows={2} value={rationales[prompt.id] ?? ""} onChange={(event) => updateRationale(prompt.id, event.target.value)} placeholder="How was this answer established?" />
            <div className="button-row"><button className="button button--quiet" onClick={() => dismiss(prompt)} disabled={Boolean(busy)}>Dismiss with rationale</button><button className="button button--primary" onClick={() => previewResponse(prompt)} disabled={Boolean(busy)}>{busy === `preview:${prompt.id}` ? "Building preview…" : "Preview exact response"}</button></div>
            {currentPreview && <section className="reinterview-preview" aria-label="Exact response preview">
              <div className="impact-flags"><span>Current reality changes</span><span>Forecast unchanged</span><span>Probability unchanged</span></div>
              <h4>Approve only this before-and-after change</h4>
              <div className="reinterview-preview__diff"><div><span>Add known fact</span>{appended.length ? appended.map((fact) => <strong key={fact}>{fact}</strong>) : <strong>No new fact</strong>}</div><div><span>Resolve unknown</span>{removedUnknowns.length ? removedUnknowns.map((fact) => <strong key={fact}>{fact}</strong>) : <strong>No matching unknown removed</strong>}</div></div>
              <p><b>Answer</b>{formattedAnswer(currentPreview.answer)}</p><p><b>Rationale</b>{currentPreview.rationale}</p>
              <p className="hash-note">Based on version {currentPreview.baseVersionId.slice(0, 8)} · preview {currentPreview.previewHash.slice(0, 16)}…</p>
              <button className="button button--primary" onClick={approveResponse} disabled={Boolean(busy)}>{busy === `approve:${prompt.id}` ? "Committing…" : "Approve this exact response"}</button>
            </section>}
          </article>;
        })}</div>}

        {history.length > 0 && <details className="reinterview-history"><summary>Answered and dismissed history ({history.length})</summary>{history.map((prompt) => <article key={prompt.id}><header><span>{prompt.status}</span><em>{prompt.response ? formatDate(prompt.response.respondedAt) : prompt.dismissal ? formatDate(prompt.dismissal.dismissedAt) : "Recorded"}</em></header><h3>{prompt.question}</h3>{prompt.response ? <><p><b>Answer</b>{formattedAnswer(prompt.response.answer)}</p><p><b>Rationale</b>{prompt.response.rationale}</p></> : prompt.dismissal && <p><b>Dismissal rationale</b>{prompt.dismissal.rationale}</p>}</article>)}</details>}
      </section>
    </div>
  );
}
