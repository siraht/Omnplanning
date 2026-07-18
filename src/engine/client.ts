import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { CURRENT_SCHEMA_VERSION } from "../domain/schema.js";
import { findPackageRoot } from "../runtimePaths.js";

const EXPECTED_PROTOCOL_VERSION = "1.0.0";

export type EngineStatus = "available" | "unavailable" | "restarting";

export type EngineRequest = {
  id: string;
  method: string;
  params: Record<string, unknown>;
  schemaVersion: number;
};

export type EngineResponse = {
  id: string;
  result?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  warnings?: string[];
  schemaVersion: number;
};

type PendingRequest = {
  resolve: (response: EngineResponse) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
};

export class EngineClient {
  private child?: ChildProcessWithoutNullStreams;
  private pending = new Map<string, PendingRequest>();
  private activeComputeId?: string;
  status: EngineStatus = "unavailable";

  constructor(
    private readonly command =
      process.env.OMNPLANNING_ENGINE_PYTHON ?? (existsSync(resolve(process.cwd(), ".venv/bin/python")) ? resolve(process.cwd(), ".venv/bin/python") : "python3"),
    private readonly args = ["-m", "engine.omnplanning_engine.main"]
  ) {}

  start(): void {
    if (this.child && !this.child.killed) return;
    this.status = "restarting";
    const child = spawn(this.command, this.args, { cwd: findPackageRoot(import.meta.url), stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    child.once("spawn", () => {
      if (this.child === child) this.status = "available";
    });
    const reader = createInterface({ input: child.stdout });
    reader.on("line", (line) => this.handleLine(line));
    child.stderr.on("data", (chunk) => {
      process.stderr.write(`[omnplanning-engine] ${chunk.toString()}`);
    });
    child.once("error", (error) => {
      if (this.child === child) {
        this.invalidateProcess("engine_spawn_failed", error.message, child);
      }
    });
    child.once("exit", (code, signal) => {
      if (this.child === child) {
        this.invalidateProcess(
          "engine_exited",
          `Engine process exited before response (code=${code ?? "none"}, signal=${signal ?? "none"}).`,
          child
        );
      }
    });
  }

  async request(
    method: string,
    params: Record<string, unknown> = {},
    options: { timeoutMs?: number; compute?: boolean } = {}
  ): Promise<EngineResponse> {
    this.start();
    if (!this.child) throw new Error("engine failed to start");
    if (options.compute && this.activeComputeId) {
      return {
        id: randomUUID(),
        error: { code: "engine_busy", message: "A compute request is already active." },
        schemaVersion: CURRENT_SCHEMA_VERSION
      };
    }
    const id = randomUUID();
    const timeoutMs = options.timeoutMs ?? 30_000;
    if (options.compute) this.activeComputeId = id;
    const request: EngineRequest = { id, method, params, schemaVersion: CURRENT_SCHEMA_VERSION };
    return await new Promise<EngineResponse>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        if (this.activeComputeId === id) this.activeComputeId = undefined;
        const child = this.child;
        if (child) this.invalidateProcess("engine_aborted", "Engine was terminated after request timeout.", child);
        resolve({
          id,
          error: { code: "timed_out", message: `Engine request timed out after ${timeoutMs}ms.` },
          schemaVersion: CURRENT_SCHEMA_VERSION
        });
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout });
      this.child?.stdin.write(`${JSON.stringify(request)}\n`, (error) => {
        if (error) {
          clearTimeout(timeout);
          this.pending.delete(id);
          if (this.activeComputeId === id) this.activeComputeId = undefined;
          reject(error);
        }
      });
    });
  }

  async ping(): Promise<EngineResponse> {
    const response = await this.request("ping", {}, { timeoutMs: 5_000 });
    if (response.result && response.result.protocolVersion !== EXPECTED_PROTOCOL_VERSION) {
      return {
        id: response.id,
        error: {
          code: "incompatible_protocol",
          message: `Expected engine protocol ${EXPECTED_PROTOCOL_VERSION}, received ${String(response.result.protocolVersion)}.`
        },
        schemaVersion: CURRENT_SCHEMA_VERSION
      };
    }
    return response;
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.invalidateProcess("engine_stopped", "Engine was stopped by the application.", child);
  }

  cancelActiveCompute(): boolean {
    const child = this.child;
    if (!child || !this.activeComputeId) return false;
    this.invalidateProcess("cancelled", "The active engine computation was cancelled.", child);
    return true;
  }

  async restart(): Promise<EngineResponse> {
    await this.stop();
    return await this.ping();
  }

  private handleLine(line: string): void {
    let response: EngineResponse;
    try {
      response = JSON.parse(line) as EngineResponse;
    } catch {
      const child = this.child;
      if (child) this.invalidateProcess("malformed_output", "Engine emitted a non-JSON protocol line.", child);
      return;
    }
    const pending = this.pending.get(response.id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pending.delete(response.id);
    if (this.activeComputeId === response.id) this.activeComputeId = undefined;
    if (response.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      pending.resolve({
        id: response.id,
        error: {
          code: "incompatible_schema",
          message: `Expected schema version ${CURRENT_SCHEMA_VERSION}, received ${response.schemaVersion}.`
        },
        schemaVersion: CURRENT_SCHEMA_VERSION
      });
      return;
    }
    pending.resolve(response);
  }

  private invalidateProcess(code: string, message: string, child: ChildProcessWithoutNullStreams): void {
    if (this.child !== child) return;
    this.child = undefined;
    this.status = "unavailable";
    if (!child.killed) child.kill("SIGKILL");
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timeout);
      pending.resolve({ id, error: { code, message }, schemaVersion: CURRENT_SCHEMA_VERSION });
    }
    this.pending.clear();
    this.activeComputeId = undefined;
  }
}
