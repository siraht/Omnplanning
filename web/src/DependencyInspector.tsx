import type { PlanningWorld, RoutePlanningResult } from "./types";

function latestRoutePlan(world: PlanningWorld): RoutePlanningResult | undefined {
  return [...(world.computationRuns ?? [])]
    .reverse()
    .find((run) => run.methodUsed === "omnplanning:backwards_route_planner")
    ?.outputs.routePlanning;
}

function routeLabel(world: PlanningWorld, routeId: string): string {
  return world.routes.find((route) => route.id === routeId)?.interventionPolicy ?? routeId;
}

export function DependencyInspector({ world }: { world: PlanningWorld }) {
  const routePlan = latestRoutePlan(world);
  if (!routePlan) {
    return (
      <section className="dependency-view" aria-labelledby="dependency-title">
        <header>
          <div>
            <p className="eyebrow">Dependency inspection</p>
            <h2 id="dependency-title">No approved route graph yet</h2>
          </div>
          <span className="state-pill">Empty state</span>
        </header>
        <div className="empty-state empty-state--tall">
          <b>Build and approve a route plan first.</b>
          <span>The dependency view will then expose task order, scheduled periods, and every risk, evidence, maintenance, and stop-loss trace.</span>
        </div>
      </section>
    );
  }

  const dependencyCount = routePlan.plans.reduce(
    (count, plan) => count + plan.nodes.reduce((sum, node) => sum + node.dependencies.length, 0),
    0
  );
  return (
    <section className="dependency-view" aria-labelledby="dependency-title">
      <header>
        <div>
          <p className="eyebrow">Dependency inspection</p>
          <h2 id="dependency-title">How the approved work hangs together</h2>
          <p>Read each route from prerequisites to outcome evidence. These links come from the frozen route-planning request.</p>
        </div>
        <span className="state-pill">{dependencyCount} dependency link{dependencyCount === 1 ? "" : "s"}</span>
      </header>
      <div className="dependency-routes">
        {routePlan.plans.map((plan, routeIndex) => {
          const nodes = new Map(plan.nodes.map((node) => [node.id, node]));
          const schedule = new Map(plan.schedule.scheduledTasks.map((item) => [item.taskId, item]));
          const workNodes = plan.nodes.filter((node) => node.kind === "task" || node.kind === "maintenance");
          const supportNodes = plan.nodes.filter((node) => node.kind !== "task" && node.kind !== "maintenance");
          const labelFor = (id: string) => nodes.get(id)?.label ?? id;
          return (
            <article className="dependency-route" key={plan.routeId}>
              <header>
                <div>
                  <span>ROUTE {String.fromCharCode(65 + routeIndex)}</span>
                  <h3>{routeLabel(world, plan.routeId)}</h3>
                </div>
                <em className={`dependency-route__state dependency-route__state--${plan.feasibility}`}>{plan.feasibility}</em>
              </header>
              {workNodes.length === 0 ? (
                <div className="empty-state"><b>No work nodes.</b><span>The approved result contains no task or maintenance nodes.</span></div>
              ) : (
                <ol className="dependency-chain">
                  {workNodes.map((node, index) => {
                    const scheduled = schedule.get(node.id);
                    const traces = [
                      ["Milestone", node.traceability.milestoneId ? [node.traceability.milestoneId] : []],
                      ["Risk", node.traceability.riskIds],
                      ["Evidence", node.traceability.evidenceIds],
                      ["Maintenance", node.traceability.maintenanceIds],
                      ["Stop-loss", node.traceability.stopLossIds]
                    ] as const;
                    return (
                      <li key={node.id}>
                        <div className="dependency-chain__index">{String(index + 1).padStart(2, "0")}</div>
                        <div className="dependency-chain__body">
                          <div className="dependency-chain__meta">
                            <span>{node.kind}</span>
                            <em>{scheduled ? `Week ${scheduled.startPeriod}${scheduled.endPeriod !== scheduled.startPeriod ? `–${scheduled.endPeriod}` : ""}` : node.duePeriod ? `Due week ${node.duePeriod}` : "Unscheduled"}</em>
                          </div>
                          <h4>{node.label}</h4>
                          <div className="dependency-prerequisites">
                            <b>Requires</b>
                            {node.dependencies.length ? node.dependencies.map((id) => <span key={id}>← {labelFor(id)}</span>) : <span>Starts without a task prerequisite</span>}
                          </div>
                          <details>
                            <summary>Inspect traceability</summary>
                            <dl>
                              {traces.map(([label, ids]) => (
                                <div key={label}>
                                  <dt>{label}</dt>
                                  <dd>{ids.length ? ids.map(labelFor).join(" · ") : "None declared"}</dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <details className="support-register">
                <summary>Supporting graph nodes ({supportNodes.length})</summary>
                <ul>{supportNodes.map((node) => <li key={node.id}><span>{node.kind.replace("_", " ")}</span>{node.label}</li>)}</ul>
              </details>
              {plan.hardConstraintFailures.length > 0 && <ul className="constraint-failures">{plan.hardConstraintFailures.map((failure) => <li key={failure}>{failure}</li>)}</ul>}
            </article>
          );
        })}
      </div>
      <p className="semantic-note">This is a deterministic dependency and schedule graph. Feasibility is not an outcome probability, and support traces are not evidence acceptance.</p>
    </section>
  );
}
