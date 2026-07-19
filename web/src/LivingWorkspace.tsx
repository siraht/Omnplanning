import { type KeyboardEvent, useState } from "react";
import { post } from "./api";
import { DependencyInspector } from "./DependencyInspector";
import { MonitoringBoard } from "./MonitoringBoard";
import { OperatingGuide } from "./OperatingGuide";
import { projectCriticalPathByTaskId } from "./projectExecutionContext";
import { ReinterviewBoard } from "./ReinterviewBoard";
import type { PlanningWorld } from "./types";

type LivingTab = "tasks" | "guide" | "dependencies" | "monitoring" | "reinterview";
type ActivationGate = NonNullable<PlanningWorld["tasks"][number]["activationGates"]>[number];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The task transition could not be saved.";
}

/** Returns unfinished task prerequisites from the case graph for immediate execution guidance. */
function prerequisiteBlockers(world: PlanningWorld, taskId: string): Array<{ id: string; label: string; status: string }> {
  const sequencingTypes = new Set(["requires", "enables", "sequence"]);
  const predecessorIds = world.graph?.edges
    .filter((edge) => edge.toNodeId === taskId && sequencingTypes.has(edge.type))
    .map((edge) => edge.fromNodeId) ?? [];
  return [...new Set(predecessorIds)].flatMap((id) => {
    const task = world.tasks.find((candidate) => candidate.id === id);
    if (!task || task.execution?.status === "completed") return [];
    return [{ id, label: task.label, status: task.execution?.status ?? "queued" }];
  });
}

function TaskBoard({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [evidenceIds, setEvidenceIds] = useState<Record<string, string>>({});
  const [evidenceClaims, setEvidenceClaims] = useState<Record<string, Record<string, string>>>({});
  const [gateEvidenceClaims, setGateEvidenceClaims] = useState<Record<string, Record<string, Record<string, string>>>>({});
  const [gateRationales, setGateRationales] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function transition(taskId: string, status: "in_progress" | "blocked" | "completed" | "cancelled") {
    const rationale = rationales[taskId]?.trim();
    if (!rationale) {
      setError("Add a short rationale before changing task state.");
      return;
    }
    if (status === "cancelled" && !window.confirm("Cancel this task as a new plan version?")) return;
    const task = world.tasks.find((candidate) => candidate.id === taskId);
    const claims = task?.completionContract?.requiredEvidence.map((requirement) => ({
      requirement,
      evidenceId: evidenceClaims[taskId]?.[requirement] ?? ""
    })) ?? [];
    const evidenceId = evidenceIds[taskId];
    const completionEvidenceIds = task?.completionContract
      ? [...new Set(claims.map((claim) => claim.evidenceId).filter(Boolean))]
      : evidenceId ? [evidenceId] : [];
    setBusy(taskId);
    setError("");
    try {
      await post(`/api/tasks/${taskId}/status`, {
        caseId: world.case.id,
        status,
        rationale,
        completionEvidenceIds: status === "completed" ? completionEvidenceIds : [],
        completionEvidenceClaims: status === "completed" && task?.completionContract ? claims : []
      });
      setRationales({ ...rationales, [taskId]: "" });
      setEvidenceClaims({ ...evidenceClaims, [taskId]: {} });
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  async function resolveGate(taskId: string, gate: ActivationGate) {
    const rationale = gateRationales[taskId]?.[gate.id]?.trim();
    if (!rationale) {
      setError("Add a short gate-resolution rationale before submitting evidence.");
      return;
    }
    const claims = gate.requiredEvidence.map((requirement) => ({
      requirement,
      evidenceId: gateEvidenceClaims[taskId]?.[gate.id]?.[requirement] ?? ""
    }));
    if (claims.some((claim) => !claim.evidenceId)) {
      setError("Map accepted evidence to every declared gate requirement.");
      return;
    }
    setBusy(taskId);
    setError("");
    try {
      await post(`/api/tasks/${encodeURIComponent(taskId)}/gates/${encodeURIComponent(gate.id)}/resolve`, {
        caseId: world.case.id,
        rationale,
        evidenceClaims: claims
      });
      setGateRationales({ ...gateRationales, [taskId]: { ...gateRationales[taskId], [gate.id]: "" } });
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy("");
    }
  }

  const acceptedEvidence = world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change");
  const criticalPaths = projectCriticalPathByTaskId(world);
  return (
    <section className="execution-view" aria-labelledby="task-board-title">
      <header><div><p className="eyebrow">Operational graph</p><h2 id="task-board-title">Work that currently follows from the plan</h2></div><span className="state-pill">{world.tasks.length} task{world.tasks.length === 1 ? "" : "s"}</span></header>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {world.tasks.length === 0
        ? <div className="empty-state empty-state--tall"><b>No executable tasks yet.</b><span>Approve a route plan to produce linked, versioned work.</span></div>
        : <div className="task-lane">{world.tasks.map((task, index) => {
          const status = task.execution?.status ?? "queued";
          const terminal = status === "completed" || status === "cancelled";
          const criticalPath = criticalPaths.get(task.id);
          const prerequisites = prerequisiteBlockers(world, task.id);
          const pendingActivationGates = task.activationGates?.filter((gate) => gate.status === "pending") ?? [];
          const completionReady = task.completionContract
            ? task.completionContract.requiredEvidence.every((requirement) => evidenceClaims[task.id]?.[requirement])
            : Boolean(evidenceIds[task.id]);
          return (
            <article key={task.id} className={`task-card task-card--${status}${criticalPath ? " task-card--critical" : ""}`}>
              <div className="task-card__number"><span>{String(index + 1).padStart(2, "0")}</span><em>{status.replace("_", " ")}</em></div>
              <div>
                <h3>{task.label}</h3>
                {criticalPath && <div className="task-card__critical" aria-label={`Critical source step ${criticalPath.sourcePosition} of ${criticalPath.sourceTaskCount}`}><b>Longest work chain · source step {criticalPath.sourcePosition}/{criticalPath.sourceTaskCount}</b><span>{criticalPath.projectTitle} · {criticalPath.criticalPathHours} declared hours{criticalPath.recurringOccurrence ? " · recurring occurrence" : ""}</span></div>}
                {prerequisites.length > 0 && <div className="task-card__prerequisites" role="note"><b>Waiting for {prerequisites.length} prerequisite{prerequisites.length === 1 ? "" : "s"}</b><ul>{prerequisites.map((prerequisite) => <li key={prerequisite.id}>{prerequisite.label} · {prerequisite.status.replace("_", " ")}</li>)}</ul></div>}
                {task.completionContract && <div className="task-card__contract"><b>Completion contract</b><span>Deliverable · {task.completionContract.deliverable}</span><ul>{task.completionContract.requiredEvidence.map((requirement) => <li key={requirement}>{requirement}</li>)}</ul></div>}
                {task.activationGates?.length ? <div className="task-card__gates">
                  <b>External gates · {pendingActivationGates.length} pending</b>
                  {task.activationGates.map((gate, gateIndex) => {
                    const gateReady = gate.requiredEvidence.every((requirement) => gateEvidenceClaims[task.id]?.[gate.id]?.[requirement]);
                    return <section key={gate.id} className={`task-gate task-gate--${gate.status}`}>
                      <header><span>{gate.kind} · {gate.status}</span><strong>{gate.owner}</strong></header>
                      <p>{gate.criterion}</p>
                      {gate.status === "pending" ? <>
                        {gate.requiredEvidence.map((requirement, requirementIndex) => <label key={requirement} htmlFor={`task-gate-evidence-${task.id}-${gateIndex}-${requirementIndex}`}>Evidence for {requirement}<select id={`task-gate-evidence-${task.id}-${gateIndex}-${requirementIndex}`} value={gateEvidenceClaims[task.id]?.[gate.id]?.[requirement] ?? ""} onChange={(event) => setGateEvidenceClaims({ ...gateEvidenceClaims, [task.id]: { ...gateEvidenceClaims[task.id], [gate.id]: { ...gateEvidenceClaims[task.id]?.[gate.id], [requirement]: event.target.value } } })}><option value="">Select accepted evidence</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select></label>)}
                        <label htmlFor={`task-gate-rationale-${task.id}-${gateIndex}`}>Gate resolution rationale<input id={`task-gate-rationale-${task.id}-${gateIndex}`} value={gateRationales[task.id]?.[gate.id] ?? ""} onChange={(event) => setGateRationales({ ...gateRationales, [task.id]: { ...gateRationales[task.id], [gate.id]: event.target.value } })} /></label>
                        <button className="button button--quiet" disabled={busy === task.id || !gateReady || !gateRationales[task.id]?.[gate.id]?.trim()} onClick={() => void resolveGate(task.id, gate)}>Resolve gate with evidence</button>
                      </> : <small>{gate.rationale} · {gate.evidenceClaims?.length ?? 0} mapped proof item{gate.evidenceClaims?.length === 1 ? "" : "s"}</small>}
                    </section>;
                  })}
                </div> : null}
                {task.execution && <p>{task.execution.rationale}</p>}
              </div>
              {!terminal && <div className="task-actions">
                <label htmlFor={`task-rationale-${task.id}`}>Transition rationale</label>
                <input id={`task-rationale-${task.id}`} value={rationales[task.id] ?? ""} onChange={(event) => setRationales({ ...rationales, [task.id]: event.target.value })} placeholder="What changed, and why?" />
                {status === "in_progress" && (task.completionContract
                  ? <div className="task-evidence-coverage">{task.completionContract.requiredEvidence.map((requirement, requirementIndex) => <label key={requirement} htmlFor={`task-evidence-${task.id}-${requirementIndex}`}>Evidence for {requirement}<select id={`task-evidence-${task.id}-${requirementIndex}`} value={evidenceClaims[task.id]?.[requirement] ?? ""} onChange={(event) => setEvidenceClaims({ ...evidenceClaims, [task.id]: { ...evidenceClaims[task.id], [requirement]: event.target.value } })}><option value="">Select accepted evidence</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select></label>)}</div>
                  : <><label htmlFor={`task-evidence-${task.id}`}>Completion evidence</label><select id={`task-evidence-${task.id}`} value={evidenceIds[task.id] ?? ""} onChange={(event) => setEvidenceIds({ ...evidenceIds, [task.id]: event.target.value })}><option value="">Select accepted evidence</option>{acceptedEvidence.map((item) => <option key={item.id} value={item.id}>{item.observation}</option>)}</select></>)}
                <div className="button-row">
                  {status === "queued" && <button className="button button--primary" onClick={() => transition(task.id, "in_progress")} disabled={busy === task.id || prerequisites.length > 0 || pendingActivationGates.length > 0}>Start task</button>}
                  {status === "blocked" && <button className="button button--primary" onClick={() => transition(task.id, "in_progress")} disabled={busy === task.id || prerequisites.length > 0 || pendingActivationGates.length > 0}>Resume task</button>}
                  {status === "in_progress" && <><button className="button button--quiet" onClick={() => transition(task.id, "blocked")} disabled={busy === task.id}>Mark blocked</button><button className="button button--primary" onClick={() => transition(task.id, "completed")} disabled={busy === task.id || !completionReady}>Complete with evidence</button></>}
                  <button className="text-button" onClick={() => transition(task.id, "cancelled")} disabled={busy === task.id}>Cancel</button>
                </div>
              </div>}
            </article>
          );
        })}</div>}
      <p className="semantic-note">Every transition records a rationale and creates a restorable plan version. Project gates and completion requirements must map every declared proof item to accepted evidence. Graph prerequisites remain blocking until their tasks complete. Longest-work-chain overlays sum declared focused hours; they are not elapsed-time forecasts, observed progress, or schedule guarantees.</p>
    </section>
  );
}

export function LivingWorkspace({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [tab, setTab] = useState<LivingTab>("tasks");
  const checks = world.monitoring.checks ?? [];
  const urgentChecks = checks.filter((check) => check.status === "overdue" || check.status === "triggered").length;
  const pendingQuestions = world.reinterviewQueue.filter((prompt) => (prompt.status ?? "pending") === "pending").length;
  const tabs: Array<{ id: LivingTab; label: string; detail: string }> = [
    { id: "tasks", label: "Tasks", detail: String(world.tasks.length) },
    { id: "guide", label: "Guide", detail: "Playbook" },
    { id: "dependencies", label: "Dependencies", detail: "Graph" },
    { id: "monitoring", label: "Monitoring", detail: urgentChecks ? `${urgentChecks} alert${urgentChecks === 1 ? "" : "s"}` : String(checks.length) },
    { id: "reinterview", label: "Reinterview", detail: pendingQuestions ? `${pendingQuestions} pending` : "Clear" }
  ];

  function moveTab(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = tabs.findIndex((item) => item.id === tab);
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : event.key === "ArrowRight"
          ? (currentIndex + 1) % tabs.length
          : (currentIndex - 1 + tabs.length) % tabs.length;
    const next = tabs[nextIndex].id;
    setTab(next);
    document.getElementById(`living-tab-${next}`)?.focus();
  }
  return (
    <div className="living-workspace">
      <header className="living-workspace__heading">
        <div><p className="eyebrow">Living plan loop</p><h2>Act, observe, and revise without losing the chain of evidence</h2><p>Tasks change execution state; monitoring detects drift; reinterview updates known reality through explicit approval.</p></div>
        <div className="living-workspace__pulse" aria-label={`${urgentChecks + pendingQuestions} open review signals`}><b>{urgentChecks + pendingQuestions}</b><span>open review signals</span></div>
      </header>
      <nav className="living-tabs" role="tablist" aria-label="Execution workspace" onKeyDown={moveTab}>
        {tabs.map((item) => <button key={item.id} id={`living-tab-${item.id}`} role="tab" tabIndex={tab === item.id ? 0 : -1} aria-selected={tab === item.id} aria-controls={`living-panel-${item.id}`} onClick={() => setTab(item.id)}><span>{item.label}</span><em>{item.detail}</em></button>)}
      </nav>
      <div className="living-panel" id={`living-panel-${tab}`} role="tabpanel" aria-labelledby={`living-tab-${tab}`}>
        {tab === "tasks" && <TaskBoard world={world} refresh={refresh} />}
        {tab === "guide" && <OperatingGuide world={world} />}
        {tab === "dependencies" && <DependencyInspector world={world} />}
        {tab === "monitoring" && <MonitoringBoard world={world} refresh={refresh} />}
        {tab === "reinterview" && <ReinterviewBoard world={world} refresh={refresh} />}
      </div>
    </div>
  );
}
