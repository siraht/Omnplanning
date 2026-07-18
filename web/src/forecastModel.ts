import type { ComputationRun, ForecastSummary, PlanningWorld } from "./types";

export type ForecastResolutionRecord = {
  run: ComputationRun;
  evidenceIds: string[];
  score?: ComputationRun["outputs"]["score"];
  resolution?: Record<string, unknown>;
  observation?: Record<string, unknown>;
};

export type AttachedForecast = {
  run: ComputationRun;
  forecast: ForecastSummary;
  resolution?: ForecastResolutionRecord;
};

export function isForecastRun(run: ComputationRun): boolean {
  return (run.methodUsed === "omndiction:financial_runway" || run.methodUsed === "omndiction:service_capacity") &&
    Array.isArray(run.outputs.forecasts);
}

export function collectAttachedForecasts(world: PlanningWorld): AttachedForecast[] {
  const runs = world.computationRuns ?? [];
  const resolutions = new Map<string, ForecastResolutionRecord>();
  for (const run of runs) {
    if (run.methodUsed !== "omndiction:forecast_resolution" || typeof run.outputs.forecastId !== "string") continue;
    resolutions.set(run.outputs.forecastId, {
      run,
      evidenceIds: Array.isArray(run.outputs.resolutionEvidenceIds) ? run.outputs.resolutionEvidenceIds : [],
      score: run.outputs.score,
      resolution: run.outputs.resolution,
      observation: run.outputs.observation
    });
  }
  return runs
    .filter(isForecastRun)
    .flatMap((run) => (run.outputs.forecasts ?? []).map((forecast) => ({
      run,
      forecast,
      resolution: resolutions.get(forecast.forecast_id)
    })))
    .sort((left, right) => (right.run.createdAt ?? "").localeCompare(left.run.createdAt ?? ""));
}

export function forecastTarget(forecast: ForecastSummary): string {
  return forecast.event_id ?? forecast.target_variable ?? "scenario distribution";
}

export function forecastModelLabel(modelId: string): string {
  if (modelId.endsWith("_monte_carlo")) return "Monte Carlo forecast";
  if (modelId.endsWith("_deterministic_baseline")) return "Deterministic baseline";
  return modelId.replaceAll("_", " ");
}

export function policyLabel(world: PlanningWorld, policyId: string | undefined): string {
  if (!policyId) return "Unknown policy";
  if (policyId.startsWith("reference:")) return "Continue current operations";
  return world.routes.find((route) => route.id === policyId)?.interventionPolicy ?? policyId;
}

export function shortHash(value: unknown): string {
  return typeof value === "string" && value.length > 0 ? `${value.slice(0, 12)}…` : "Unavailable";
}

export function localDateTimeValue(date: Date): string {
  const localMillis = date.getTime() - date.getTimezoneOffset() * 60_000;
  return new Date(localMillis).toISOString().slice(0, 16);
}
