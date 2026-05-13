import { existsSync } from "node:fs";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { CURRENT_SCHEMA_VERSION } from "../domain/schema.js";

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
    private readonly command = process.env.OMNPLANNING_ENGINE_PYTHON ?? (existsSync(".venv/bin/python") ? ".venv/bin/python" : "python3"),
    private readonly args = ["-m", "engine.omnplanning_engine.main"]
  ) {}

  start(): void {
    if (this.child && !this.child.killed) return;
    this.child = spawn(this.command, this.args, { cwd: process.cwd(), stdio: ["pipe", "pipe", "pipe"] });
    this.status = "available";
    const reader = createInterface({ input: this.child.stdout });
    reader.on("line", (line) => this.handleLine(line));
    this.child.stderr.on("data", (chunk) => {
      process.stderr.write(`[omnplanning-engine] ${chunk.toString()}`);
    });
    this.child.on("exit", () => {
      this.status = "unavailable";
      for (const [id, pending] of this.pending) {
        clearTimeout(pending.timeout);
        pending.resolve({
          id,
          error: { code: "engine_exited", message: "Engine process exited before response." },
          schemaVersion: CURRENT_SCHEMA_VERSION
        });
      }
      this.pending.clear();
      this.activeComputeId = undefined;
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
    return this.request("ping", {}, { timeoutMs: 5_000 });
  }

  async stop(): Promise<void> {
    if (!this.child || this.child.killed) return;
    this.child.kill("SIGTERM");
  }

  private handleLine(line: string): void {
    let response: EngineResponse;
    try {
      response = JSON.parse(line) as EngineResponse;
    } catch {
      return;
    }
    const pending = this.pending.get(response.id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pending.delete(response.id);
    if (this.activeComputeId === response.id) this.activeComputeId = undefined;
    pending.resolve(response);
  }
}
