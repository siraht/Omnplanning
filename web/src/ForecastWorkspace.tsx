import { FormEvent, useMemo, useState } from "react";
import { post } from "./api";
import { collectAttachedForecasts, forecastModelLabel, forecastTarget, isForecastRun, localDateTimeValue, policyLabel, shortHash } from "./forecastModel";
import type {
  CapacityForecastEnvelope,
  ComputationRun,
  FinancialRunOutput,
  ForecastEnvelope,
  ForecastResolutionEnvelope,
  ForecastSummary,
  PlanningWorld,
  ServiceCapacityOutput
} from "./types";
import { activateTabFromKeyboard } from "./tabKeyboard";
import { AnalysisPurposePanel, type AnalysisPurposeSlice } from "./AnalysisPurposePanel";

type ForecastMode = "runway" | "capacity" | "history";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The forecast workflow could not finish.";
}

function horizonPeriods(world: PlanningWorld): number {
  const start = world.case.horizon.startsAt?.slice(0, 10);
  const end = world.case.horizon.endsAt?.slice(0, 10);
  if (!start || !end) return 0;
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

function money(value: number, currency = "USD"): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function ForecastWorkspace({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const [mode, setMode] = useState<ForecastMode>("runway");
  const attached = collectAttachedForecasts(world);
  const openCount = attached.filter((item) => !item.resolution && item.forecast.prediction.prediction_type !== "scenario_distribution").length;
  return <div className="forecast-workspace">
    <header className="forecast-heading"><div><p className="eyebrow">Policy-conditioned forecasting</p><h2>Test the plan against a frozen scenario</h2><p>Each run is attached to this case with its inputs, assumptions, evidence snapshot, model version, and immutable hashes.</p></div><div className="forecast-ledger-count"><b>{(world.computationRuns ?? []).filter(isForecastRun).length}</b><span>attached policy runs</span></div></header>
    <div className="capture-tabs forecast-domain-tabs" role="tablist" aria-label="Forecast workflow" onKeyDown={activateTabFromKeyboard}>
      <button type="button" role="tab" tabIndex={mode === "runway" ? 0 : -1} aria-selected={mode === "runway"} onClick={() => setMode("runway")}>Financial runway</button>
      <button type="button" role="tab" tabIndex={mode === "capacity" ? 0 : -1} aria-selected={mode === "capacity"} onClick={() => setMode("capacity")}>Service capacity</button>
      <button type="button" role="tab" tabIndex={mode === "history" ? 0 : -1} aria-selected={mode === "history"} onClick={() => setMode("history")}>Run history{openCount ? ` (${openCount} scoreable)` : ""}</button>
    </div>
    {mode === "runway" && <RunwayPanel world={world} refresh={refresh} onInspect={() => setMode("history")} />}
    {mode === "capacity" && <CapacityPanel world={world} refresh={refresh} onInspect={() => setMode("history")} />}
    {mode === "history" && <ForecastHistory world={world} refresh={refresh} />}
  </div>;
}

function RunwayPanel({ world, refresh, onInspect }: { world: PlanningWorld; refresh: () => Promise<void>; onInspect: () => void }) {
  const [openingCash, setOpeningCash] = useState(10_000);
  const [monthlyExpenses, setMonthlyExpenses] = useState(5_000);
  const [referenceIncome, setReferenceIncome] = useState(2_500);
  const [routeIncome, setRouteIncome] = useState<Record<string, number>>(() => Object.fromEntries(world.routes.map((route) => [route.id, 6_000])));
  const [result, setResult] = useState<ForecastEnvelope>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [purpose, setPurpose] = useState<AnalysisPurposeSlice>();
  const [purposeRequired, setPurposeRequired] = useState(false);
  const periodCount = horizonPeriods(world);
  const perDay = (monthly: number) => Math.round((monthly / 30.4375) * 100) / 100;
  const policy = (income: number, suffix: string) => ({
    recurringCashFlows: [
      { id: `income-${suffix}`, label: "Average daily receipts", direction: "inflow", amountPerPeriod: { kind: "fixed", value: perDay(income), provenance: ["user-entered monthly average converted using 30.4375 days"] } },
      { id: `expenses-${suffix}`, label: "Average daily expenses", direction: "outflow", amountPerPeriod: { kind: "fixed", value: perDay(monthlyExpenses), provenance: ["user-entered monthly average converted using 30.4375 days"] } }
    ],
    oneTimeCashFlows: [], taxRate: 0, dependenceAssumption: "independent"
  });

  async function run(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (periodCount < 1) throw new Error("The approved plan needs a valid future horizon before forecasting.");
      if (purposeRequired && !purpose) throw new Error("Review and approve the exact analysis purpose before running this forecast.");
      const policies: Record<string, ReturnType<typeof policy>> = { [`reference:${world.case.id}`]: policy(referenceIncome, "reference") };
      world.routes.forEach((route, index) => { policies[route.id] = policy(routeIncome[route.id] ?? 0, `route-${index + 1}`); });
      const response = await post<ForecastEnvelope>("/api/simulate", { caseId: world.case.id, seed: 17, samples: 2_000, ...(purpose ? { purpose } : {}), financialRunway: {
        currency: "USD", openingCash, shortfallThreshold: 0, periodCount, step: "daily",
        assumptions: ["Monthly averages are converted to daily fixed flows for the exact approved horizon.", "No outside financing is added during the horizon."], policies
      }});
      setResult(response); await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }

  return <div className="forecast-layout"><section className="panel forecast-form"><div className="panel__label">Omndiction · financial runway v1</div><h2>Cash-shortfall scenario</h2><p>Compare separate policies over the exact approved horizon. These numbers remain user-entered assumptions until accepted evidence supports them.</p>
    <AnalysisPurposePanel world={world} capabilityId="financial_runway" onChange={(next, required) => { setPurpose(next); setPurposeRequired(required); }} />
    <form onSubmit={run}><div className="number-grid"><label>Opening cash<input type="number" min="0" value={openingCash} onChange={(event) => setOpeningCash(Number(event.target.value))} /></label><label>Monthly expenses<input type="number" min="0" value={monthlyExpenses} onChange={(event) => setMonthlyExpenses(Number(event.target.value))} /></label></div><label>Current-policy monthly income<input type="number" min="0" value={referenceIncome} onChange={(event) => setReferenceIncome(Number(event.target.value))} /></label>{world.routes.map((route) => <label key={route.id}>{route.interventionPolicy} · monthly income<input type="number" min="0" value={routeIncome[route.id] ?? 0} onChange={(event) => setRouteIncome({ ...routeIncome, [route.id]: Number(event.target.value) })} /></label>)}<p className="field-hint">{periodCount} daily steps · independent fixed flows · seed 17 · 2,000 samples. Monthly values use 30.4375 days and the frozen horizon is never rounded.</p>{error && <p className="inline-error" role="alert">{error}</p>}<button className="button button--primary" disabled={busy}>{busy ? "Running 2,000 samples…" : "Run and attach forecasts"}</button></form>
  </section><section className="forecast-results" aria-live="polite">{!result ? <ForecastEmpty domain="cash-shortfall" /> : <><p className="semantic-note">{result.semantics}</p><AnalysisReceiptBanner results={result.results} />{result.results.map(({ run }) => <RunwayResult key={run.policy_id} world={world} policyId={run.policy_id} output={run.domain_output} samples={run.sample_count} />)}<button type="button" className="button button--quiet" onClick={onInspect}>Inspect immutable run history</button></>}</section></div>;
}

function RunwayResult({ world, policyId, output, samples }: { world: PlanningWorld; policyId: string; output: FinancialRunOutput; samples: number }) {
  return <article className="forecast-card"><div className="forecast-card__top"><span>{policyLabel(world, policyId)}</span><em>{samples.toLocaleString()} samples</em></div><div className="risk-number"><strong>{percent(output.shortfallProbability)}</strong><span>cash-shortfall probability</span></div><div className="quantiles"><div><span>10th percentile</span><b>{money(output.endingBalanceQuantiles["0.1"] ?? 0, output.currency)}</b></div><div><span>Median ending cash</span><b>{money(output.endingBalanceQuantiles["0.5"] ?? 0, output.currency)}</b></div><div><span>90th percentile</span><b>{money(output.endingBalanceQuantiles["0.9"] ?? 0, output.currency)}</b></div></div><p>Dependence: {output.dependenceAssumption}. This is a policy-conditioned, insufficient-history estimate, not a calibrated promise or route-choice weight.</p></article>;
}

function CapacityPanel({ world, refresh, onInspect }: { world: PlanningWorld; refresh: () => Promise<void>; onInspect: () => void }) {
  const [unit, setUnit] = useState("clients");
  const [demand, setDemand] = useState(0.4);
  const [serviceHours, setServiceHours] = useState(5);
  const [startingBacklog, setStartingBacklog] = useState(1);
  const [tripwire, setTripwire] = useState(3);
  const [urgentShare, setUrgentShare] = useState(40);
  const [urgentDeadline, setUrgentDeadline] = useState(7);
  const [standardDeadline, setStandardDeadline] = useState(21);
  const [referenceHours, setReferenceHours] = useState(1.5);
  const [routeHours, setRouteHours] = useState<Record<string, number>>(() => Object.fromEntries(world.routes.map((route) => [route.id, 4])));
  const [unavailablePeriods, setUnavailablePeriods] = useState("");
  const [result, setResult] = useState<CapacityForecastEnvelope>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [purpose, setPurpose] = useState<AnalysisPurposeSlice>();
  const [purposeRequired, setPurposeRequired] = useState(false);
  const periodCount = horizonPeriods(world);

  async function run(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (periodCount < 1) throw new Error("The approved plan needs a valid future horizon before forecasting capacity.");
      if (purposeRequired && !purpose) throw new Error("Review and approve the exact analysis purpose before running this forecast.");
      if (urgentShare <= 0 || urgentShare >= 100) throw new Error("Urgent demand share must be between 1 and 99 percent.");
      const blocked = [...new Set(unavailablePeriods.split(",").map((value) => Number(value.trim())).filter((value) => Number.isInteger(value) && value >= 1 && value <= periodCount))];
      const policy = (hours: number) => ({
        demandUnitsPerPeriod: { kind: "fixed", value: demand, provenance: ["user-entered daily demand assumption"] },
        serviceHoursPerUnit: { kind: "fixed", value: serviceHours, provenance: ["user-entered delivery-time assumption"] },
        availableHoursPerPeriod: { kind: "fixed", value: hours, provenance: ["user-entered daily capacity assumption"] },
        startingBacklogUnits: startingBacklog, backlogTripwireUnits: tripwire,
        dependenceAssumption: "independent", serviceDiscipline: "non_preemptive_priority",
        serviceClasses: [
          { id: "urgent", label: "Urgent commitments", priority: 1, demandShare: urgentShare / 100, serviceHoursMultiplier: 0.75, startingBacklogUnits: 0, backlogTripwireUnits: 1, deadlinePeriods: urgentDeadline },
          { id: "standard", label: "Standard commitments", priority: 2, demandShare: 1 - urgentShare / 100, serviceHoursMultiplier: 1.1, startingBacklogUnits: startingBacklog, backlogTripwireUnits: tripwire, deadlinePeriods: standardDeadline }
        ],
        staffingCalendar: blocked.map((period) => ({ period, availableHours: { kind: "fixed", value: 0, provenance: ["user-entered unavailable period"] } }))
      });
      const policies: Record<string, ReturnType<typeof policy>> = { [`reference:${world.case.id}`]: policy(referenceHours) };
      world.routes.forEach((route) => { policies[route.id] = policy(routeHours[route.id] ?? 0); });
      const response = await post<CapacityForecastEnvelope>("/api/capacity", { caseId: world.case.id, seed: 19, samples: 2_000, ...(purpose ? { purpose } : {}), serviceCapacity: {
        unit, periodCount, step: "daily",
        assumptions: ["Demand, delivery time, and capacity are entered as independent fixed daily values.", "Urgent work uses frozen non-preemptive priority; no abandonment is modeled."], policies
      }});
      setResult(response); await refresh();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }

  return <div className="forecast-layout"><section className="panel forecast-form"><div className="panel__label">Omndiction · service capacity v1</div><h2>Backlog and deadline scenario</h2><p>Freeze observed demand, delivery effort, priority deadlines, and each policy’s capacity before comparing overload risk.</p>
    <AnalysisPurposePanel world={world} capabilityId="service_capacity" onChange={(next, required) => { setPurpose(next); setPurposeRequired(required); }} />
    <form onSubmit={run}>
    <div className="number-grid"><label htmlFor="capacity-unit">Demand unit<input id="capacity-unit" value={unit} onChange={(event) => setUnit(event.target.value)} required /></label><label>Demand units / day<input type="number" min="0" step="0.01" value={demand} onChange={(event) => setDemand(Number(event.target.value))} /></label><label>Hours / demand unit<input type="number" min="0.01" step="0.01" value={serviceHours} onChange={(event) => setServiceHours(Number(event.target.value))} /></label><label>Starting backlog<input type="number" min="0" step="1" value={startingBacklog} onChange={(event) => setStartingBacklog(Number(event.target.value))} /></label><label>Backlog tripwire<input type="number" min="0" step="1" value={tripwire} onChange={(event) => setTripwire(Number(event.target.value))} /></label><label>Urgent demand share (%)<input type="number" min="1" max="99" value={urgentShare} onChange={(event) => setUrgentShare(Number(event.target.value))} /></label><label>Urgent deadline (days)<input type="number" min="1" max="600" value={urgentDeadline} onChange={(event) => setUrgentDeadline(Number(event.target.value))} /></label><label>Standard deadline (days)<input type="number" min="1" max="600" value={standardDeadline} onChange={(event) => setStandardDeadline(Number(event.target.value))} /></label></div>
    <label>Current-policy available hours / day<input type="number" min="0" step="0.25" value={referenceHours} onChange={(event) => setReferenceHours(Number(event.target.value))} /></label>{world.routes.map((route) => <label key={route.id}>{route.interventionPolicy} · available hours / day<input type="number" min="0" step="0.25" value={routeHours[route.id] ?? 0} onChange={(event) => setRouteHours({ ...routeHours, [route.id]: Number(event.target.value) })} /></label>)}<label>Unavailable periods<input value={unavailablePeriods} onChange={(event) => setUnavailablePeriods(event.target.value)} placeholder="5, 12" /><span className="field-hint">Optional comma-separated day numbers use zero capacity in every policy.</span></label><p className="field-hint">{periodCount} daily steps · non-preemptive priority · seed 19 · 2,000 samples. Starting backlog and service-class deadlines are identical across policies.</p>{error && <p className="inline-error" role="alert">{error}</p>}<button className="button button--primary" disabled={busy}>{busy ? "Running 2,000 samples…" : "Run and attach capacity forecasts"}</button>
  </form></section><section className="forecast-results" aria-live="polite">{!result ? <ForecastEmpty domain="capacity-overload" /> : <><p className="semantic-note">{result.semantics}</p><AnalysisReceiptBanner results={result.results} />{result.results.map(({ run }) => <CapacityResult key={run.policy_id} world={world} policyId={run.policy_id} output={run.domain_output} samples={run.sample_count} />)}<button type="button" className="button button--quiet" onClick={onInspect}>Inspect immutable run history</button></>}</section></div>;
}

function AnalysisReceiptBanner({ results }: { results: Array<{ analysisReceipt?: { receiptId: string; request: { machineValidatedPurposeClaims: string[]; humanAttestedPurposeClaims: string[] }; outputs: { resultRole: string }; forecastLifecycle: { criterionEvaluationCreated: false } }; analysisReceiptHash?: string }> }) {
  const receipts = results.flatMap((result) => result.analysisReceipt ? [{ receipt: result.analysisReceipt, hash: result.analysisReceiptHash }] : []);
  if (!receipts.length) return <p className="purpose-run-boundary"><strong>Unbound legacy run.</strong> No approved ISA purpose or disclosure receipt was attached.</p>;
  const first = receipts[0]!;
  return <section className="purpose-run-boundary purpose-run-boundary--bound"><header><strong>{receipts.length} purpose-bound receipt{receipts.length === 1 ? "" : "s"}</strong><span>Analytical context · criterion unchanged</span></header><p>Machine validated {first.receipt.request.machineValidatedPurposeClaims.length} bindings; human attested {first.receipt.request.humanAttestedPurposeClaims.length} relevance and disclosure claims.</p><small title={first.hash}>Receipt {first.receipt.receiptId} · no criterion evaluation created</small></section>;
}

function CapacityResult({ world, policyId, output, samples }: { world: PlanningWorld; policyId: string; output: ServiceCapacityOutput; samples: number }) {
  return <article className="forecast-card forecast-card--capacity"><div className="forecast-card__top"><span>{policyLabel(world, policyId)}</span><em>{samples.toLocaleString()} samples</em></div><div className="risk-number"><strong>{percent(output.overloadProbability)}</strong><span>capacity-overload probability</span></div><div className="quantiles"><div><span>Median ending backlog</span><b>{(output.endingBacklogQuantiles["0.5"] ?? 0).toFixed(1)} {output.unit}</b></div><div><span>Mean utilization</span><b>{percent(output.meanUtilization)}</b></div><div><span>Backlog tripwire</span><b>{output.backlogTripwireUnits} {output.unit}</b></div></div><div className="capacity-classes">{output.serviceClasses.map((serviceClass) => <div key={serviceClass.id}><span>{serviceClass.label} · {serviceClass.deadlinePeriods}-day deadline</span><b>{percent(serviceClass.deadlineMissProbability)} miss risk</b></div>)}</div><p>Dependence: {output.dependenceAssumption}. Risks are conditional on this capacity policy and remain separate from route preference.</p></article>;
}

function ForecastEmpty({ domain }: { domain: string }) {
  return <div className="empty-state empty-state--tall"><b>No {domain} run in this view yet.</b><span>Enter bounded assumptions and attach a seeded run. Existing results remain available in run history.</span></div>;
}

function ForecastHistory({ world, refresh }: { world: PlanningWorld; refresh: () => Promise<void> }) {
  const attached = collectAttachedForecasts(world);
  const sourceRuns = useMemo(() => [...(world.computationRuns ?? [])].filter(isForecastRun).reverse(), [world.computationRuns]);
  const [resolving, setResolving] = useState("");
  const resolutions = new Map(attached.filter((item) => item.resolution).map((item) => [item.forecast.forecast_id, item.resolution]));
  if (sourceRuns.length === 0) return <div className="empty-state empty-state--tall"><b>No attached forecast history.</b><span>Run a financial or service-capacity scenario first. Forecasts will remain attached across reloads and restores.</span></div>;
  return <section className="forecast-history"><header><div><p className="eyebrow">Immutable computation ledger</p><h2>{sourceRuns.length} policy run{sourceRuns.length === 1 ? "" : "s"}</h2></div><p>{resolutions.size} resolved forecast{resolutions.size === 1 ? "" : "s"}</p></header>{sourceRuns.map((run) => <RunHistoryCard key={run.id} world={world} run={run} resolutions={resolutions} resolving={resolving} setResolving={setResolving} refresh={refresh} />)}</section>;
}

function RunHistoryCard({ world, run, resolutions, resolving, setResolving, refresh }: { world: PlanningWorld; run: ComputationRun; resolutions: Map<string, ReturnType<typeof collectAttachedForecasts>[number]["resolution"]>; resolving: string; setResolving: (id: string) => void; refresh: () => Promise<void> }) {
  const forecasts = run.outputs.forecasts ?? [];
  const scenario = run.outputs.scenario;
  const domain = scenario?.domain === "service_capacity" ? "Service capacity" : "Financial runway";
  return <article className="run-history-card"><header><div><span>{domain}</span><h3>{policyLabel(world, run.outputs.policyId)}</h3></div><div><b>{run.outcomeStatus ?? "completed"}</b><span>{run.createdAt ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(run.createdAt)) : "Recorded run"}</span></div></header>{run.outputs.analysisReceipt && <AnalysisReceiptBanner results={[{ analysisReceipt: run.outputs.analysisReceipt, analysisReceiptHash: run.outputs.analysisReceiptHash }]} />}<div className="forecast-row-list">{forecasts.map((forecast) => {
    const resolution = resolutions.get(forecast.forecast_id);
    const modelLabel = forecastModelLabel(forecast.model_id);
    const target = forecastTarget(forecast).replaceAll("_", " ");
    return <div className="forecast-row" key={forecast.forecast_id}><div><span>{target}</span><ForecastValue forecast={forecast} /><small className="forecast-model">{modelLabel} · model {forecast.model_version}</small></div><div className="forecast-state"><span>{forecast.calibration_status.replaceAll("_", " ")}</span>{resolution?.score ? <><b>{resolution.score.rule.replaceAll("_", " ")} · {resolution.score.value.toFixed(4)}</b><small>{resolution.score.lower_is_better ? "Lower is better" : "Higher is better"} · resolved with {resolution.evidenceIds.length} evidence record{resolution.evidenceIds.length === 1 ? "" : "s"}</small></> : forecast.prediction.prediction_type === "scenario_distribution" ? <small>Resolve component events separately</small> : <button type="button" className="text-button" aria-label={`Record ${target} outcome for ${modelLabel}`} onClick={() => setResolving(resolving === forecast.forecast_id ? "" : forecast.forecast_id)}>Record outcome and score</button>}</div>{resolving === forecast.forecast_id && !resolution && <ResolutionForm world={world} run={run} forecast={forecast} onDone={async () => { setResolving(""); await refresh(); }} />}</div>;
  })}</div><details className="run-details"><summary>Frozen inputs, hashes, and diagnostics</summary><dl><div><dt>Input hash</dt><dd title={run.inputsHash}>{shortHash(run.inputsHash)}</dd></div><div><dt>Scenario hash</dt><dd title={run.outputs.scenarioHash}>{shortHash(run.outputs.scenarioHash)}</dd></div><div><dt>Source plan version</dt><dd>{shortHash(run.outputs.sourceWorldVersionId)}</dd></div><div><dt>Model</dt><dd>{run.codeModelVersion ?? "Unavailable"}</dd></div><div><dt>Seed</dt><dd>{run.randomSeed ?? "Unavailable"}</dd></div><div><dt>Samples</dt><dd>{run.computationalBudget?.maxIterationsOrSamples?.toLocaleString() ?? "Unavailable"}</dd></div></dl>{scenario?.assumptions && <><h4>Frozen assumptions</h4><ul>{scenario.assumptions.map((value) => <li key={value}>{value}</li>)}</ul></>}<h4>Evidence snapshot</h4>{(run.outputs.evidenceSnapshotIds ?? []).length ? <ul>{(run.outputs.evidenceSnapshotIds ?? []).map((id) => <li key={id}>{id}</li>)}</ul> : <p>No accepted evidence was attached at prediction time.</p>}{[...(run.diagnostics ?? []), ...(run.warnings ?? [])].length > 0 && <><h4>Diagnostics</h4><ul>{[...(run.diagnostics ?? []), ...(run.warnings ?? [])].map((value, index) => <li key={`${index}:${value}`}>{value}</li>)}</ul></>}</details></article>;
}

function ForecastValue({ forecast }: { forecast: ForecastSummary }) {
  if (forecast.prediction.prediction_type === "binary") return <strong>{percent(forecast.prediction.probability ?? 0)} event probability</strong>;
  if (forecast.prediction.prediction_type === "continuous") {
    const median = forecast.prediction.quantiles?.find((item) => item.level === 0.5)?.value;
    return <strong>{median === undefined ? "Quantile forecast" : `${median.toLocaleString()} median`}</strong>;
  }
  return <strong>Scenario distribution</strong>;
}

function ResolutionForm({ world, run, forecast, onDone }: { world: PlanningWorld; run: ComputationRun; forecast: ForecastSummary; onDone: () => Promise<void> }) {
  const accepted = world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change");
  const [observedAt, setObservedAt] = useState(() => localDateTimeValue(new Date(Date.now() - 60_000)));
  const [source, setSource] = useState("Accepted evidence record");
  const [quality, setQuality] = useState("high");
  const [actualBinary, setActualBinary] = useState("true");
  const [actualValue, setActualValue] = useState("");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resolutionDate = run.outputs.scenario?.resolution?.resolution_date;
  function toggle(id: string) { setEvidenceIds(evidenceIds.includes(id) ? evidenceIds.filter((value) => value !== id) : [...evidenceIds, id]); }
  async function resolve(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (evidenceIds.length === 0) throw new Error("Select at least one accepted evidence record.");
      const time = new Date(observedAt);
      if (!Number.isFinite(time.valueOf())) throw new Error("Enter a valid observation time.");
      const value = Number(actualValue);
      if (forecast.prediction.prediction_type === "continuous" && !Number.isFinite(value)) throw new Error("Enter the observed numeric outcome.");
      await post<ForecastResolutionEnvelope>(`/api/forecasts/${encodeURIComponent(forecast.forecast_id)}/resolve`, {
        caseId: world.case.id, observedAt: time.toISOString(), source, quality, evidenceIds, notes,
        ...(forecast.prediction.prediction_type === "binary" ? { actualBinary: actualBinary === "true" } : { actualValue: value })
      });
      await onDone();
    } catch (caught) { setError(errorMessage(caught)); } finally { setBusy(false); }
  }
  return <form className="resolution-form" onSubmit={resolve}><header><div><p className="eyebrow">Evidence-backed resolution</p><h4>Record the observed {forecastTarget(forecast).replaceAll("_", " ")}</h4></div><span>Frozen forecast {shortHash(forecast.forecast_id)}</span></header>{resolutionDate && <p className="field-hint">Frozen resolution date: {resolutionDate}. A positive binary event can resolve early; a non-event or continuous value cannot.</p>}<div className="number-grid"><label>Observed at<input type="datetime-local" max={localDateTimeValue(new Date())} value={observedAt} onChange={(event) => setObservedAt(event.target.value)} required /></label><label>Evidence quality<select value={quality} onChange={(event) => setQuality(event.target.value)}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="unknown">Unknown</option></select></label></div>{forecast.prediction.prediction_type === "binary" ? <label>Observed outcome<select value={actualBinary} onChange={(event) => setActualBinary(event.target.value)}><option value="true">Event occurred</option><option value="false">Event did not occur</option></select></label> : <label>Observed numeric value<input type="number" step="any" value={actualValue} onChange={(event) => setActualValue(event.target.value)} required /></label>}<label>Observation source<input value={source} onChange={(event) => setSource(event.target.value)} required /></label><fieldset><legend>Accepted supporting evidence</legend>{accepted.length ? accepted.map((item) => <label className="confirmation-check" key={item.id}><input type="checkbox" checked={evidenceIds.includes(item.id)} onChange={() => toggle(item.id)} /><span>{item.observation}</span></label>) : <p>No accepted evidence is available. Review evidence before resolving this forecast.</p>}</fieldset><label>Resolution notes<textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>{error && <p className="inline-error" role="alert">{error}</p>}<button className="button button--primary" disabled={busy || accepted.length === 0}>{busy ? "Recording and scoring…" : "Record outcome and proper score"}</button><p className="field-hint">The observation and score append to Omndiction’s ledger and this plan’s history. They never rewrite the original forecast.</p></form>;
}
