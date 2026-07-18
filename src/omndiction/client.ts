import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  omndictionCapabilitiesSchema,
  omndictionObservationSchema,
  omndictionResolutionSchema,
  omndictionRunEnvelopeSchema,
  omndictionScoreSchema,
  serviceCapacityRunEnvelopeSchema,
  type OmndictionCapabilities,
  type OmndictionRunEnvelope,
  type OmndictionScenarioSpec,
  type OmndictionObservation,
  type OmndictionResolution,
  type OmndictionResolutionBundle,
  type ServiceCapacityRunEnvelope,
  type ServiceCapacityScenarioSpec
} from "./contracts.js";

export type OmndictionGateway = {
  capabilities(): Promise<OmndictionCapabilities>;
  forecast(
    spec: OmndictionScenarioSpec,
    policyId: string,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<OmndictionRunEnvelope>;
  forecastCapacity(
    spec: ServiceCapacityScenarioSpec,
    policyId: string,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<ServiceCapacityRunEnvelope>;
  resolveForecast(
    documents: { observation: OmndictionObservation; resolution: OmndictionResolution; scoreId: string },
    options?: { signal?: AbortSignal }
  ): Promise<OmndictionResolutionBundle>;
};

export class OmndictionUnavailableError extends Error {
  constructor(
    message: string,
    readonly code: "omndiction_unavailable" | "omndiction_cancelled" = "omndiction_unavailable"
  ) {
    super(message);
  }
}

export class OmndictionClient implements OmndictionGateway {
  constructor(
    private readonly executable =
      process.env.OMNDICTION_CLI ??
      (existsSync(resolve("../Omndiction/.venv/bin/omndiction"))
        ? resolve("../Omndiction/.venv/bin/omndiction")
        : "omndiction"),
    private readonly ledgerPath = process.env.OMNDICTION_LEDGER ?? ".omnplanning/omndiction-forecast-ledger.jsonl",
    private readonly timeoutMs = 120_000
  ) {}

  async capabilities(): Promise<OmndictionCapabilities> {
    const output = await this.run(["capabilities"], 10_000);
    return omndictionCapabilitiesSchema.parse(JSON.parse(output));
  }

  async forecast(
    spec: OmndictionScenarioSpec,
    policyId: string,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<OmndictionRunEnvelope> {
    const output = await this.forecastModel(spec, "financial_runway", policyId, options);
    return omndictionRunEnvelopeSchema.parse(JSON.parse(output));
  }

  async forecastCapacity(
    spec: ServiceCapacityScenarioSpec,
    policyId: string,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<ServiceCapacityRunEnvelope> {
    const output = await this.forecastModel(spec, "service_capacity", policyId, options);
    return serviceCapacityRunEnvelopeSchema.parse(JSON.parse(output));
  }

  async resolveForecast(
    documents: { observation: OmndictionObservation; resolution: OmndictionResolution; scoreId: string },
    options: { signal?: AbortSignal } = {}
  ): Promise<OmndictionResolutionBundle> {
    const observation = omndictionObservationSchema.parse(documents.observation);
    const resolution = omndictionResolutionSchema.parse(documents.resolution);
    mkdirSync(dirname(this.ledgerPath), { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(join(tmpdir(), "omnplanning-omndiction-resolution-"));
    const observationPath = join(directory, "observation.json");
    const resolutionPath = join(directory, "resolution.json");
    try {
      writeFileSync(observationPath, JSON.stringify(observation), { encoding: "utf8", mode: 0o600 });
      writeFileSync(resolutionPath, JSON.stringify(resolution), { encoding: "utf8", mode: 0o600 });
      await this.run(
        ["ledger-record", "observation", observationPath, "--ledger", this.ledgerPath],
        10_000,
        options.signal
      );
      await this.run(
        ["ledger-record", "resolution", resolutionPath, "--ledger", this.ledgerPath],
        10_000,
        options.signal
      );
      const scoreOutput = await this.run(
        [
          "score",
          "--forecast",
          resolution.forecast_id,
          "--resolution",
          resolution.resolution_id,
          "--score-id",
          documents.scoreId,
          "--ledger",
          this.ledgerPath
        ],
        10_000,
        options.signal
      );
      return { observation, resolution, score: omndictionScoreSchema.parse(JSON.parse(scoreOutput)) };
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }

  private async forecastModel(
    spec: OmndictionScenarioSpec | ServiceCapacityScenarioSpec,
    modelId: "financial_runway" | "service_capacity",
    policyId: string,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<string> {
    mkdirSync(dirname(this.ledgerPath), { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(join(tmpdir(), "omnplanning-omndiction-"));
    const scenarioPath = join(directory, "scenario.json");
    try {
      writeFileSync(scenarioPath, JSON.stringify(spec), { encoding: "utf8", mode: 0o600 });
      const output = await this.run([
        "forecast",
        scenarioPath,
        "--model",
        modelId,
        "--policy",
        policyId,
        "--seed",
        String(options.seed),
        "--samples",
        String(options.samples),
        "--ledger",
        this.ledgerPath
      ], this.timeoutMs, options.signal);
      return output;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }

  private async run(args: string[], timeoutMs = this.timeoutMs, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw new OmndictionUnavailableError("Omndiction run was cancelled", "omndiction_cancelled");
    return await new Promise<string>((resolvePromise, reject) => {
      const child = spawn(this.executable, args, { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        action();
      };
      const abort = () => {
        child.kill("SIGKILL");
        finish(() => reject(new OmndictionUnavailableError("Omndiction run was cancelled", "omndiction_cancelled")));
      };
      const timeout = setTimeout(() => {
        child.kill("SIGKILL");
        finish(() => reject(new OmndictionUnavailableError(`Omndiction timed out after ${timeoutMs}ms`)));
      }, timeoutMs);
      signal?.addEventListener("abort", abort, { once: true });
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
        if (stdout.length > 20_000_000 && !settled) {
          child.kill("SIGKILL");
          finish(() => reject(new OmndictionUnavailableError("Omndiction output exceeded the 20 MB safety limit")));
        }
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      child.once("error", (error) => {
        finish(() => reject(new OmndictionUnavailableError(`Unable to start Omndiction: ${error.message}`)));
      });
      child.once("exit", (code, signal) => {
        if (settled) return;
        if (code !== 0) {
          finish(() => reject(
            new OmndictionUnavailableError(
              `Omndiction failed (code=${code ?? "none"}, signal=${signal ?? "none"}): ${stderr.trim()}`
            )
          ));
          return;
        }
        finish(() => resolvePromise(stdout));
      });
    });
  }
}
