import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { OperatingGuide as OperatingGuideContract, PlanningWorld, RouteOperatingGuide } from "./types";

function words(value: string): string {
  return value.replaceAll("_", " ");
}

function linkedLabels(route: RouteOperatingGuide, ids: string[]): string {
  const labels = new Map<string, string>();
  for (const phase of route.backwardsPhases) {
    labels.set(phase.milestoneId, phase.label);
    for (const item of phase.workItems) labels.set(item.id, item.label);
  }
  for (const item of route.evidenceGates) labels.set(item.id, item.label);
  for (const item of route.risks) labels.set(item.id, item.label);
  for (const item of route.stopConditions) labels.set(item.id, item.label);
  for (const item of route.monitoringChecks) labels.set(item.id, item.label);
  return ids.map((id) => labels.get(id) ?? id).join(" · ") || "No linked record";
}

function GuideContent({ guide, route }: { guide: OperatingGuideContract; route: RouteOperatingGuide }) {
  return (
    <>
      <article className={`operating-posture operating-posture--${route.currentPosture}`}>
        <div><span>Current commitment posture</span><strong>{route.currentPosture}</strong></div>
        <p>{route.postureReason}</p>
        <dl><div><dt>Decision position</dt><dd>{words(route.decisionPosition)}</dd></div><div><dt>Feasibility</dt><dd>{route.feasibility}</dd></div></dl>
      </article>

      <section className="commitment-section" aria-labelledby="commitment-heading">
        <header><p className="eyebrow">Reversible commitment</p><h3 id="commitment-heading">Move deliberately from probe to exit</h3></header>
        <ol className="commitment-ladder">
          {route.commitmentLadder.map((stage, index) => <li key={stage.posture} className={`${stage.active ? "commitment-stage--active" : ""} ${stage.available ? "" : "commitment-stage--unavailable"}`} aria-current={stage.active ? "step" : undefined}><div><span>{String(index + 1).padStart(2, "0")}</span><b>{stage.posture}</b>{stage.active && <em>Current</em>}</div><p>{stage.action}</p><details><summary>Inspect gate and sources</summary><strong>Gate</strong><p>{stage.gate}</p><strong>Source records</strong><p>{linkedLabels(route, stage.sourceIds)}</p></details></li>)}
        </ol>
      </section>

      <section className="backwards-section" aria-labelledby="backwards-heading">
        <header><div><p className="eyebrow">Backwards phases</p><h3 id="backwards-heading">Start at the resolved outcome, then trace back to now</h3></div><span className="state-pill">{route.backwardsPhases.length} phase{route.backwardsPhases.length === 1 ? "" : "s"}</span></header>
        <ol className="backwards-phases">
          {route.backwardsPhases.map((phase) => <li key={phase.milestoneId}><div className="backwards-phase__marker"><b>{phase.distanceFromOutcome === 0 ? "Outcome" : `−${phase.distanceFromOutcome}`}</b><span>{guide.periodLabel} {phase.duePeriod}</span></div><div className="backwards-phase__body"><header><h4>{phase.label}</h4><p><b>Proof of phase</b>{phase.successEvidence}</p></header>{phase.workItems.length ? <ul>{phase.workItems.map((item) => <li key={item.id}><div><span>{words(item.kind)} · {words(item.status)}</span><em>{item.startPeriod === undefined ? `Due ${guide.periodLabel} ${item.duePeriod ?? phase.duePeriod}` : `${guide.periodLabel} ${item.startPeriod}${item.endPeriod !== item.startPeriod ? `–${item.endPeriod}` : ""}`}</em></div><h5>{item.label}</h5><p><b>Requires</b>{linkedLabels(route, item.dependencies)}</p><p><b>Traces</b>{linkedLabels(route, [...item.riskIds, ...item.evidenceIds, ...item.maintenanceIds, ...item.stopLossIds])}</p></li>)}</ul> : <div className="empty-state"><b>No work attached.</b><span>This approved milestone has no linked work items.</span></div>}</div></li>)}
        </ol>
      </section>

      <section className="playbook-register" aria-labelledby="playbook-heading">
        <header><p className="eyebrow">Route playbook</p><h3 id="playbook-heading">Proof, risk, and stop conditions in one place</h3></header>
        <div>
          <article><span>01 / Evidence gates</span>{route.evidenceGates.length ? route.evidenceGates.map((item) => <div key={item.id}><h4>{item.label}</h4><p>{item.resolutionRule}</p><small>Supports {linkedLabels(route, item.supportedWorkItemIds)}</small></div>) : <p>No evidence gate is declared.</p>}</article>
          <article><span>02 / Risks and controls</span>{route.risks.length ? route.risks.map((item) => <div key={item.id}><h4>{item.label}</h4><p>{item.mitigation}</p><small>Threatens {linkedLabels(route, item.threatenedWorkItemIds)}</small></div>) : <p>No risk is declared.</p>}</article>
          <article><span>03 / Stop and monitor</span>{route.stopConditions.length ? route.stopConditions.map((item) => <div key={item.id}><h4>{item.label}</h4><p>{item.trigger}</p><small>{item.monitoringStatus ? `Monitoring is ${item.monitoringStatus}` : "No live check is linked"}</small></div>) : <p>No stop-loss is declared.</p>}{route.monitoringChecks.map((item) => <div key={item.id}><h4>{item.label}</h4><p>{item.condition}</p><small>{item.kind} · {item.status}</small></div>)}</article>
        </div>
      </section>
      {route.hardConstraintFailures.length > 0 && <div className="operating-failures"><b>Hard constraints block this route</b><ul>{route.hardConstraintFailures.map((failure) => <li key={failure}>{failure}</li>)}</ul></div>}
    </>
  );
}

export function OperatingGuide({ world }: { world: PlanningWorld }) {
  const [guide, setGuide] = useState<OperatingGuideContract>();
  const [routeId, setRouteId] = useState("");
  const [error, setError] = useState("");
  const currentVersion = world.planVersions.at(-1)?.id ?? "unversioned";
  const hasApprovedRoutePlan = Boolean(world.computationRuns?.some((run) => run.methodUsed === "omnplanning:backwards_route_planner"));

  useEffect(() => {
    let active = true;
    setGuide(undefined);
    if (!hasApprovedRoutePlan) {
      setError("Approve a backwards route plan before opening the operating guide.");
      return () => { active = false; };
    }
    setError("");
    void api<OperatingGuideContract>(`/api/cases/${world.case.id}/operating-guide`).then((result) => {
      if (!active) return;
      setGuide(result);
      setRouteId((current) => result.routes.some((route) => route.routeId === current) ? current : result.decision.recommendedRouteId ?? result.routes[0]?.routeId ?? "");
    }).catch((caught: unknown) => {
      if (!active) return;
      setError(caught instanceof ApiError ? caught.message : "The operating guide could not be loaded.");
    });
    return () => { active = false; };
  }, [world.case.id, currentVersion, hasApprovedRoutePlan]);

  if (error) return <section className="operating-guide"><div className="empty-state empty-state--tall" role="status"><b>No approved operating guide yet.</b><span>{error}</span><span>Open Plan routes, compare the frozen request, and approve it to create this view.</span></div></section>;
  if (!guide) return <section className="operating-guide" aria-busy="true"><div className="empty-state empty-state--tall"><b>Building the operating view…</b><span>Reading the latest approved route-plan computation and its source links.</span></div></section>;
  const route = guide.routes.find((item) => item.routeId === routeId) ?? guide.routes[0];
  if (!route) return <section className="operating-guide"><div className="empty-state empty-state--tall"><b>The approved guide has no routes.</b><span>Reopen route planning and repair the request.</span></div></section>;

  const exportBase = `/api/cases/${world.case.id}/exports`;
  return (
    <section className="operating-guide" aria-labelledby="operating-guide-title">
      <header className="operating-guide__heading"><div><p className="eyebrow">Approved operating guide</p><h2 id="operating-guide-title">Operate from the plan without losing why</h2><p>Backwards phases, commitment, evidence, risks, and stop conditions are derived from the frozen approved request.</p></div><div className="operating-exports" aria-label="Operating guide exports"><a className="button button--primary" href={`${exportBase}/operating-guide.md`}>Guide .md</a><a className="button button--quiet" href={`${exportBase}/tasks.csv`}>Tasks .csv</a><a className="button button--quiet" href={`${exportBase}/timeline.csv`}>Timeline .csv</a><a className="button button--quiet" href={`${exportBase}/graph.mmd`}>Graph .mmd</a><a className="button button--quiet" href={`${exportBase}/calendar.ics`}>Calendar .ics</a></div></header>
      <div className="operating-source"><span>Source request</span><code title={guide.source.requestHash}>{guide.source.requestHash.slice(0, 16)}…</code><span>{words(guide.decision.rule)}</span><span>{words(guide.decision.recommendationStatus)}</span></div>
      <nav className="operating-route-picker" aria-label="Operating guide route"><span>Route playbook</span>{guide.routes.map((item) => <button key={item.routeId} aria-pressed={item.routeId === route.routeId} onClick={() => setRouteId(item.routeId)}><b>{item.label}</b><em>{item.currentPosture} · {item.feasibility}</em></button>)}</nav>
      <GuideContent guide={guide} route={route} />
      <p className="semantic-note">This is a deterministic operating view, not a forecast. The confirmed decision rule can recommend a feasible route, but this guide does not infer, combine, or normalize outcome probabilities.</p>
    </section>
  );
}
