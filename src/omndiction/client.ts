import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { analysisPurposeSliceHash, analysisReceiptHash } from "../isa/canonical.js";
import {
  analysisPurposeSliceSchema,
  analysisReceiptSchema,
  type AnalysisPurposeSlice,
  type AnalysisReceipt
} from "../isa/interoperability.js";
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
  forecastWithPurpose?(
    spec: OmndictionScenarioSpec,
    policyId: string,
    purpose: AnalysisPurposeSlice,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<PurposeBoundFinancialForecast>;
  forecastCapacityWithPurpose?(
    spec: ServiceCapacityScenarioSpec,
    policyId: string,
    purpose: AnalysisPurposeSlice,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<PurposeBoundCapacityForecast>;
  resolveForecast(
    documents: { observation: OmndictionObservation; resolution: OmndictionResolution; scoreId: string },
    options?: { signal?: AbortSignal }
  ): Promise<OmndictionResolutionBundle>;
};

export type PurposeBoundFinancialForecast = OmndictionRunEnvelope & {
  analysisReceipt: AnalysisReceipt;
  analysisReceiptHash: string;
};

export type PurposeBoundCapacityForecast = ServiceCapacityRunEnvelope & {
  analysisReceipt: AnalysisReceipt;
  analysisReceiptHash: string;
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

  async forecastWithPurpose(
    spec: OmndictionScenarioSpec,
    policyId: string,
    purpose: AnalysisPurposeSlice,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<PurposeBoundFinancialForecast> {
    const reviewed = await this.validatePurposeCapability(purpose, "financial_runway", options.signal);
    const output = await this.forecastModel(spec, "financial_runway", policyId, options, reviewed);
    return this.parsePurposeBoundForecast(output, omndictionRunEnvelopeSchema, reviewed, spec.scenario_id, policyId);
  }

  async forecastCapacityWithPurpose(
    spec: ServiceCapacityScenarioSpec,
    policyId: string,
    purpose: AnalysisPurposeSlice,
    options: { seed: number; samples: number; signal?: AbortSignal }
  ): Promise<PurposeBoundCapacityForecast> {
    const reviewed = await this.validatePurposeCapability(purpose, "service_capacity", options.signal);
    const output = await this.forecastModel(spec, "service_capacity", policyId, options, reviewed);
    return this.parsePurposeBoundForecast(output, serviceCapacityRunEnvelopeSchema, reviewed, spec.scenario_id, policyId);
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
    options: { seed: number; samples: number; signal?: AbortSignal },
    purpose?: AnalysisPurposeSlice
  ): Promise<string> {
    mkdirSync(dirname(this.ledgerPath), { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(join(tmpdir(), "omnplanning-omndiction-"));
    const scenarioPath = join(directory, "scenario.json");
    const purposePath = join(directory, "purpose.json");
    try {
      writeFileSync(scenarioPath, JSON.stringify(spec), { encoding: "utf8", mode: 0o600 });
      if (purpose) writeFileSync(purposePath, JSON.stringify(purpose), { encoding: "utf8", mode: 0o600 });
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
        this.ledgerPath,
        ...(purpose ? ["--purpose-slice", purposePath] : [])
      ], this.timeoutMs, options.signal);
      return output;
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }

  private async validatePurposeCapability(
    purpose: AnalysisPurposeSlice,
    capabilityId: "financial_runway" | "service_capacity",
    signal?: AbortSignal
  ): Promise<AnalysisPurposeSlice> {
    const reviewed = analysisPurposeSliceSchema.parse(purpose);
    if (Date.parse(reviewed.expiresAt) <= Date.now()) {
      throw new OmndictionUnavailableError("Analysis purpose slice expired before dispatch");
    }
    if (reviewed.recipient.capabilityId !== capabilityId || reviewed.requestedContract.capabilityId !== capabilityId) {
      throw new OmndictionUnavailableError(`Analysis purpose slice is not bound to ${capabilityId}`);
    }
    if (reviewed.purpose.analysisKind !== "forecast") {
      throw new OmndictionUnavailableError("Purpose-bound forecast requires analysisKind forecast");
    }
    const capabilities = await this.capabilitiesWithSignal(signal);
    const advertised = capabilities.capabilities.find((capability) => capability.id === capabilityId);
    if (!advertised || advertised.status !== "available") {
      throw new OmndictionUnavailableError(`Omndiction capability ${capabilityId} is unavailable`);
    }
    const purposeSupport = capabilities.purposeBoundAnalysis;
    if (
      !purposeSupport
      || purposeSupport.purposeSliceContract !== "analysis-purpose-slice/1.0"
      || purposeSupport.receiptContract !== "analysis-receipt/1.0"
      || !purposeSupport.supportedOperations.includes("forecast")
    ) {
      throw new OmndictionUnavailableError("Omndiction does not advertise compatible purpose-bound forecast support");
    }
    return reviewed;
  }

  private async capabilitiesWithSignal(signal?: AbortSignal): Promise<OmndictionCapabilities> {
    const output = await this.run(["capabilities"], 10_000, signal);
    return omndictionCapabilitiesSchema.parse(JSON.parse(output));
  }

  private parsePurposeBoundForecast<T extends OmndictionRunEnvelope | ServiceCapacityRunEnvelope>(
    output: string,
    runSchema: { parse(value: unknown): T },
    purpose: AnalysisPurposeSlice,
    scenarioId: string,
    policyId: string
  ): T & { analysisReceipt: AnalysisReceipt; analysisReceiptHash: string } {
    const raw = JSON.parse(output) as Record<string, unknown>;
    const envelope = runSchema.parse(raw);
    const receipt = analysisReceiptSchema.parse(raw.analysisReceipt);
    const receiptHash = String(raw.analysisReceiptHash ?? "");
    if (receipt.purpose.sliceId !== purpose.sliceId || receipt.purpose.sliceHash !== analysisPurposeSliceHash(purpose)) {
      throw new OmndictionUnavailableError("Omndiction receipt does not bind the dispatched purpose slice");
    }
    if (
      receipt.purpose.sourceArtifactId !== purpose.source.artifactId
      || receipt.purpose.sourceArtifactVersion !== purpose.source.artifactVersion
      || receipt.purpose.sourceSemanticRootHash !== purpose.source.semanticRootHash
    ) {
      throw new OmndictionUnavailableError("Omndiction receipt does not bind the dispatched ISA revision");
    }
    if (
      receipt.method.capabilityId !== purpose.requestedContract.capabilityId
      || receipt.method.querySemantics !== purpose.requestedContract.querySemantics
      || receipt.analysisKind !== purpose.purpose.analysisKind
    ) {
      throw new OmndictionUnavailableError("Omndiction receipt changed the requested analysis contract");
    }
    if (receipt.forecastLifecycle.criterionEvaluationCreated || receipt.outputs.resultRole !== "analytical_context") {
      throw new OmndictionUnavailableError("Omndiction receipt crossed the forecast-to-criterion evaluation boundary");
    }
    if (!receipt.validation.structurallyRelevant) {
      throw new OmndictionUnavailableError("Omndiction marked the result structurally irrelevant");
    }
    if (envelope.run.scenario_id !== scenarioId || envelope.run.policy_id !== policyId) {
      throw new OmndictionUnavailableError("Omndiction result does not match the dispatched scenario and policy");
    }
    if (receiptHash !== analysisReceiptHash(receipt)) {
      throw new OmndictionUnavailableError("Omndiction receipt hash does not bind the exact receipt");
    }
    return { ...envelope, analysisReceipt: receipt, analysisReceiptHash: receiptHash };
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
