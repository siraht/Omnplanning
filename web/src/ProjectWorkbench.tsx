import { ChangeEvent, useMemo, useState } from "react";
import { api, post } from "./api";

type ProjectCorpusInput = {
  contractVersion: "1.0";
  corpusId: string;
  projects: Array<{
    projectId: string;
    title: string;
    outcome: string;
    currentState: string;
    successCriteria: string[];
    decisions: Array<{ id: string; question: string; options: Array<{ id: string; label: string }> }>;
    tasks: Array<{ id: string; kind: "summary" | "atomic" }>;
  }>;
};

type Gate = {
  kind: "access" | "approval";
  taskId: string;
  owner: string;
  criterion: string;
  status: string;
};

type Route = {
  routeId: string;
  selections: Record<string, string>;
  feasible: boolean;
  infeasibilityReasons: string[];
  activeAtomicTaskIds: string[];
  atomicTaskCount: number;
  totalTaskHours: number;
  criticalPathHours: number;
  criticalPathTaskIds: string[];
  totalCost: number;
  routeRisk: number;
  evidenceStrength: number;
  reversibility: number;
  gates: Gate[];
  expectedUtility: number;
  worstStateUtility: number;
  maximumRegret: number;
};

type WorkItem = {
  id: string;
  label: string;
  kind: "summary" | "atomic";
  workstream: string;
  owner: string;
  estimatedHours?: number;
  deliverable?: string;
  children: WorkItem[];
};

type ProjectAnalysis = {
  projectId: string;
  title: string;
  status: "completed" | "infeasible" | "budget_exhausted";
  diagnostics: string[];
  hierarchyDepth: number;
  declaredTaskCount: number;
  declaredAtomicTaskCount: number;
  routeCombinationCount: number;
  feasibleRouteCount: number;
  selectedRouteId: string | null;
  selectedRoute: Route | null;
  routes: Route[];
  workBreakdown: WorkItem[];
};

type CorpusAnalysis = {
  corpusId: string;
  requestHash: string;
  committed: false;
  semantics: string;
  summary: {
    projects: number;
    completed: number;
    infeasible: number;
    budgetExhausted: number;
    declaredAtomicTasks: number;
    routeCombinations: number;
    feasibleRoutes: number;
  };
  projects: ProjectAnalysis[];
};

function displayId(value: string): string {
  return value.replaceAll("=", " → ").replaceAll("|", " · ").replaceAll("-", " ").replaceAll("_", " ");
}

function money(value: number): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function taskIndex(items: WorkItem[]): Map<string, WorkItem> {
  const index = new Map<string, WorkItem>();
  const visit = (item: WorkItem) => {
    index.set(item.id, item);
    item.children.forEach(visit);
  };
  items.forEach(visit);
  return index;
}

function TaskTree({ items, activeIds }: { items: WorkItem[]; activeIds: Set<string> }) {
  return (
    <ol className="project-tree">
      {items.map((item) => {
        const active = item.kind === "summary" || activeIds.has(item.id);
        return (
          <li key={item.id} className={active ? "" : "project-tree__inactive"}>
            <div>
              <span>{item.kind === "summary" ? item.workstream : item.estimatedHours ? `${item.estimatedHours}h` : "task"}</span>
              <strong>{item.label}</strong>
              {item.deliverable && <small>{item.deliverable}</small>}
            </div>
            {item.children.length > 0 && <TaskTree items={item.children} activeIds={activeIds} />}
          </li>
        );
      })}
    </ol>
  );
}

/** Read-only workbench for validating a complete project corpus and every bounded route combination. */
export function ProjectWorkbench() {
  const [requestText, setRequestText] = useState("");
  const [loaded, setLoaded] = useState<ProjectCorpusInput>();
  const [result, setResult] = useState<CorpusAnalysis>();
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<"load" | "analyze" | "">("");
  const [error, setError] = useState("");

  const selected = result?.projects.find((project) => project.projectId === selectedProjectId) ?? result?.projects[0];
  const selectedInput = loaded?.projects.find((project) => project.projectId === selected?.projectId);
  const tasks = useMemo(() => taskIndex(selected?.workBreakdown ?? []), [selected]);
  const visibleProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return result?.projects ?? [];
    return (result?.projects ?? []).filter((project) => `${project.title} ${project.projectId}`.toLowerCase().includes(normalized));
  }, [query, result]);

  function filterProjects(value: string) {
    setQuery(value);
    const normalized = value.trim().toLowerCase();
    const firstMatch = result?.projects.find((project) => !normalized || `${project.title} ${project.projectId}`.toLowerCase().includes(normalized));
    if (firstMatch) setSelectedProjectId(firstMatch.projectId);
  }

  async function loadExample() {
    setBusy("load");
    setError("");
    try {
      const corpus = await api<ProjectCorpusInput>("/api/projects/examples/twenty-projects");
      setLoaded(corpus);
      setRequestText(JSON.stringify(corpus, null, 2));
      setResult(undefined);
      setSelectedProjectId("");
      setQuery("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The example corpus could not be loaded.");
    } finally {
      setBusy("");
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const text = await file.text();
      const corpus = JSON.parse(text) as ProjectCorpusInput;
      setRequestText(JSON.stringify(corpus, null, 2));
      setLoaded(corpus);
      setResult(undefined);
      setSelectedProjectId("");
      setQuery("");
    } catch {
      setError("That file is not valid project-corpus JSON.");
    } finally {
      event.target.value = "";
    }
  }

  async function analyze() {
    setBusy("analyze");
    setError("");
    try {
      const corpus = JSON.parse(requestText) as ProjectCorpusInput;
      const analysis = await post<CorpusAnalysis>("/api/projects/analyze", { request: corpus });
      setLoaded(corpus);
      setResult(analysis);
      setSelectedProjectId(analysis.projects[0]?.projectId ?? "");
      setQuery("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The corpus could not be analyzed.");
    } finally {
      setBusy("");
    }
  }

  function exportAnalysis() {
    if (!result) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([`${JSON.stringify(result, null, 2)}\n`], { type: "application/json" }));
    link.download = `${result.corpusId}-analysis.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <main id="main-content" className="project-lab">
      <header className="project-lab__hero">
        <div>
          <p className="eyebrow">Bounded exhaustive planning · Route atlas</p>
          <h1>Inspect the work. Compare every declared path.</h1>
          <p>
            Decompose projects into independently completable leaves, preserve access and approval gates, then rank
            every route without inventing probabilities or silently truncating the possibility tree.
          </p>
        </div>
      </header>

      <section className="project-lab__intake" aria-labelledby="project-input-title">
        <div className="project-lab__brief">
          <span className="project-lab__folio">INPUT / 20×</span>
          <h2 id="project-input-title">Project corpus</h2>
          <p>Load the packaged field-test corpus, import your own JSON contract, or edit the request directly.</p>
          <div className="project-lab__actions">
            <button className="button button--quiet" onClick={loadExample} disabled={Boolean(busy)}>
              {busy === "load" ? "Loading…" : "Load 20-project field test"}
            </button>
            <label className="button button--quiet project-file-button">
              Import corpus
              <input type="file" accept="application/json,.json" onChange={importFile} />
            </label>
          </div>
          {loaded && (
            <dl className="project-lab__loaded">
              <div><dt>Corpus</dt><dd>{loaded.corpusId}</dd></div>
              <div><dt>Projects</dt><dd>{loaded.projects.length}</dd></div>
              <div><dt>Atomic leaves</dt><dd>{loaded.projects.reduce((sum, project) => sum + project.tasks.filter((task) => task.kind === "atomic").length, 0)}</dd></div>
              <div><dt>Decisions</dt><dd>{loaded.projects.reduce((sum, project) => sum + project.decisions.length, 0)}</dd></div>
            </dl>
          )}
        </div>
        <div className="project-lab__editor">
          <label htmlFor="project-corpus-json">Project-corpus JSON</label>
          <textarea
            id="project-corpus-json"
            value={requestText}
            onChange={(event) => { setRequestText(event.target.value); setLoaded(undefined); setResult(undefined); }}
            rows={12}
            spellCheck={false}
            placeholder="Load the field test or paste a project-corpus contract…"
          />
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="button button--primary" onClick={analyze} disabled={Boolean(busy) || !requestText.trim()}>
            {busy === "analyze" ? "Enumerating routes…" : "Analyze every declared route"}<span aria-hidden="true">→</span>
          </button>
          <p className="field-hint">Preview only. The request and analysis do not mutate a planning case.</p>
        </div>
      </section>

      {!result && (
        <section className="project-lab__empty" aria-live="polite">
          <b>NO ROUTE ATLAS YET</b>
          <span>Load or import a corpus, then run the bounded exhaustive analysis.</span>
        </section>
      )}

      {result && (
        <section className="project-results" aria-labelledby="project-results-title">
          <header className="project-results__header">
            <div>
              <p className="eyebrow">Analysis receipt · {result.requestHash.slice(0, 12)}</p>
              <h2 id="project-results-title">{result.summary.completed}/{result.summary.projects} projects resolved</h2>
              <p>{result.semantics}</p>
            </div>
            <button className="button button--quiet" onClick={exportAnalysis}>Export analysis JSON</button>
          </header>
          <dl className="project-results__metrics">
            <div><dt>Atomic tasks</dt><dd>{result.summary.declaredAtomicTasks}</dd></div>
            <div><dt>Complete routes</dt><dd>{result.summary.routeCombinations}</dd></div>
            <div><dt>Feasible routes</dt><dd>{result.summary.feasibleRoutes}</dd></div>
            <div><dt>Truncated trees</dt><dd>{result.summary.budgetExhausted}</dd></div>
          </dl>

          <div className="project-atlas">
            <aside className="project-atlas__index" aria-label="Analyzed projects">
              <label htmlFor="project-filter">Filter projects</label>
              <input id="project-filter" type="search" value={query} onChange={(event) => filterProjects(event.target.value)} placeholder="Website, taxes, music…" />
              <div className="project-atlas__list">
                {visibleProjects.map((project) => (
                  <button
                    key={project.projectId}
                    aria-current={selected?.projectId === project.projectId ? "true" : undefined}
                    onClick={() => setSelectedProjectId(project.projectId)}
                  >
                    <span>{String((result?.projects.indexOf(project) ?? 0) + 1).padStart(2, "0")}</span>
                    <strong>{project.title}</strong>
                    <small>{project.declaredAtomicTaskCount} leaves · {project.feasibleRouteCount}/{project.routeCombinationCount} routes</small>
                  </button>
                ))}
              </div>
            </aside>

            {selected && (
              <article className="project-atlas__sheet">
                <header>
                  <div>
                    <span className={`project-status project-status--${selected.status}`}>{displayId(selected.status)}</span>
                    <h2>{selected.title}</h2>
                    {selectedInput && <p>{selectedInput.outcome}</p>}
                  </div>
                  <dl>
                    <div><dt>Depth</dt><dd>{selected.hierarchyDepth}</dd></div>
                    <div><dt>Tasks</dt><dd>{selected.declaredTaskCount}</dd></div>
                    <div><dt>Routes</dt><dd>{selected.routeCombinationCount}</dd></div>
                  </dl>
                </header>

                {selected.selectedRoute ? (
                  <>
                    <section className="selected-route" aria-labelledby="selected-route-title">
                      <div>
                        <p className="eyebrow">Recommended declared route</p>
                        <h3 id="selected-route-title">{displayId(selected.selectedRoute.routeId)}</h3>
                      </div>
                      <dl>
                        <div><dt>Critical path</dt><dd>{selected.selectedRoute.criticalPathHours}h</dd></div>
                        <div><dt>Total work</dt><dd>{selected.selectedRoute.totalTaskHours}h</dd></div>
                        <div><dt>Option cost</dt><dd>{money(selected.selectedRoute.totalCost)}</dd></div>
                        <div><dt>Route risk</dt><dd>{selected.selectedRoute.routeRisk}/100</dd></div>
                        <div><dt>Evidence</dt><dd>{selected.selectedRoute.evidenceStrength}/100</dd></div>
                        <div><dt>Max regret</dt><dd>{selected.selectedRoute.maximumRegret}</dd></div>
                      </dl>
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>01</span><div><h3>Decision selections</h3><p>Each option activates its own work and participates in every complete route combination.</p></div></div>
                      <div className="selection-ledger">
                        {Object.entries(selected.selectedRoute.selections).map(([decision, option]) => {
                          const definition = selectedInput?.decisions.find((item) => item.id === decision);
                          const selectedOption = definition?.options.find((item) => item.id === option);
                          return <div key={decision}><span>{definition?.question ?? displayId(decision)}</span><strong>{selectedOption?.label ?? displayId(option)}</strong></div>;
                        })}
                      </div>
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>02</span><div><h3>Critical path</h3><p>The longest declared dependency chain, using active alternative prerequisites for this route.</p></div></div>
                      <ol className="critical-chain">
                        {selected.selectedRoute.criticalPathTaskIds.map((taskId, index) => (
                          <li key={taskId}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{tasks.get(taskId)?.label ?? displayId(taskId)}</strong><small>{tasks.get(taskId)?.estimatedHours ?? 0}h · {tasks.get(taskId)?.owner ?? "unassigned"}</small></div></li>
                        ))}
                      </ol>
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>03</span><div><h3>Access and approval gates</h3><p>Open authority and access obligations stay visible instead of masquerading as ordinary execution work.</p></div></div>
                      {selected.selectedRoute.gates.length ? (
                        <div className="gate-ledger">
                          {selected.selectedRoute.gates.map((gate, index) => (
                            <article key={`${gate.taskId}-${gate.kind}-${index}`}>
                              <span>{gate.kind} · {displayId(gate.status)}</span>
                              <strong>{gate.criterion}</strong>
                              <small>{gate.owner} · {tasks.get(gate.taskId)?.label ?? gate.taskId}</small>
                            </article>
                          ))}
                        </div>
                      ) : <p className="empty-state">No open gates were declared for this route.</p>}
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>04</span><div><h3>All route candidates</h3><p>Infeasible alternatives remain in the record with exact failure reasons.</p></div></div>
                      <div className="route-table-wrap">
                        <table className="route-table">
                          <thead><tr><th>Route</th><th>State</th><th>Hours</th><th>Cost</th><th>Risk</th><th>Worst state</th><th>Max regret</th></tr></thead>
                          <tbody>{selected.routes.map((route) => (
                            <tr key={route.routeId} className={route.routeId === selected.selectedRouteId ? "route-table__selected" : ""}>
                              <td>{displayId(route.routeId)}</td>
                              <td>{route.feasible ? "Feasible" : <><abbr title={route.infeasibilityReasons.join(" ")}>Blocked</abbr><span className="sr-only">: {route.infeasibilityReasons.join(" ")}</span></>}</td>
                              <td>{route.criticalPathHours}h</td>
                              <td>{money(route.totalCost)}</td>
                              <td>{route.routeRisk}</td>
                              <td>{route.worstStateUtility}</td>
                              <td>{route.maximumRegret}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </section>

                    <section className="project-section">
                      <div className="project-section__heading"><span>05</span><div><h3>Complete work breakdown</h3><p>Inactive route branches stay visible but recede; selected-route leaves remain fully inspectable.</p></div></div>
                      <TaskTree items={selected.workBreakdown} activeIds={new Set(selected.selectedRoute.activeAtomicTaskIds)} />
                    </section>
                  </>
                ) : (
                  <section className="project-lab__empty">
                    <b>No feasible route selected.</b>
                    <span>{selected.diagnostics.join(" ")}</span>
                  </section>
                )}
              </article>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
