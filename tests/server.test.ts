import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { request as httpRequest, type Server } from "node:http";
import {
  createApp,
  isLoopbackHostname,
  validatedTrustedOrigins,
  validatedListenHost,
  type EngineGateway
} from "../src/server.js";
import { PlanningRepository } from "../src/storage/repository.js";
import type {
  OmndictionCapabilities,
  OmndictionObservation,
  OmndictionResolution,
  OmndictionResolutionBundle,
  OmndictionRunEnvelope,
  OmndictionScenarioSpec,
  ServiceCapacityRunEnvelope,
  ServiceCapacityScenarioSpec
} from "../src/omndiction/contracts.js";
import type { OmndictionGateway } from "../src/omndiction/client.js";
import { hashJson } from "../src/domain/validation.js";
import { buildRoutePlanFixture } from "./helpers/routePlanFixture.js";

class FakeEngine implements EngineGateway {
  async ping() {
    return {
      id: "ping",
      schemaVersion: 1,
      result: { protocolVersion: "1.0.0", capabilities: [] }
    };
  }

  async request(method: string) {
    return {
      id: "request",
      schemaVersion: 1,
      result: { method, routes: [], semantics: "decision-analysis score; not a probability" }
    };
  }
}

class FakeOmndiction implements OmndictionGateway {
  readonly requests: Array<{ scenario: OmndictionScenarioSpec; policyId: string; seed: number; samples: number }> = [];
  readonly capacityRequests: Array<{
    scenario: ServiceCapacityScenarioSpec;
    policyId: string;
    seed: number;
    samples: number;
  }> = [];

  async capabilities(): Promise<OmndictionCapabilities> {
    return {
      contractVersion: "1.0",
      runtimeVersion: "test",
      capabilities: [
        {
          id: "financial_runway",
          version: "1.0.0",
          status: "available",
          domains: ["financial_runway"],
          prediction_types: ["binary", "continuous"]
        },
        {
          id: "service_capacity",
          version: "1.1.0",
          status: "available",
          domains: ["service_capacity"],
          prediction_types: ["binary", "continuous"]
        }
      ]
    };
  }

  async forecast(
    scenario: OmndictionScenarioSpec,
    policyId: string,
    options: { seed: number; samples: number }
  ): Promise<OmndictionRunEnvelope> {
    this.requests.push({ scenario, policyId, seed: options.seed, samples: options.samples });
    const base = {
      scenario_id: scenario.scenario_id,
      scenario_hash: `hash:${scenario.scenario_id}`,
      model_version: "1.0.0",
      reference_policy_id: scenario.reference_policy.id,
      calibration_status: "insufficient_history" as const,
      diagnostics: ["test forecast"]
    };
    return {
      run: {
        contract_version: "1.0",
        run_id: `run:${policyId}`,
        scenario_id: scenario.scenario_id,
        policy_id: policyId,
        model_id: "financial_runway",
        model_version: "1.0.0",
        random_seed: options.seed,
        sample_count: options.samples,
        forecasts: [
          {
            ...base,
            forecast_id: `forecast:${policyId}:shortfall`,
            model_id: "financial_runway",
            event_id: "cash_shortfall",
            prediction: { prediction_type: "binary", probability: policyId.startsWith("reference:") ? 0.4 : 0.2 }
          },
          {
            ...base,
            forecast_id: `forecast:${policyId}:balance`,
            model_id: "financial_runway",
            target_variable: "cash_balance",
            prediction: {
              prediction_type: "continuous",
              quantiles: [
                { level: 0.1, value: 500 },
                { level: 0.5, value: 2_000 },
                { level: 0.9, value: 5_000 }
              ]
            }
          }
        ],
        domain_output: {
          currency: "USD",
          openingCash: 10_000,
          shortfallProbability: policyId.startsWith("reference:") ? 0.4 : 0.2,
          endingBalanceQuantiles: { "0.1": 500, "0.5": 2_000, "0.9": 5_000 },
          deterministicEndingBalance: 2_100,
          deterministicShortfall: false,
          balancePath: [],
          sensitivityDrivers: [],
          dependenceAssumption: "independent"
        },
        diagnostics: ["test run"]
      },
      ledgerEntries: [`ledger:${policyId}:shortfall`, `ledger:${policyId}:balance`]
    };
  }

  async forecastCapacity(
    scenario: ServiceCapacityScenarioSpec,
    policyId: string,
    options: { seed: number; samples: number }
  ): Promise<ServiceCapacityRunEnvelope> {
    this.capacityRequests.push({ scenario, policyId, seed: options.seed, samples: options.samples });
    const base = {
      scenario_id: scenario.scenario_id,
      scenario_hash: `hash:${scenario.scenario_id}`,
      model_version: "1.1.0",
      reference_policy_id: scenario.reference_policy.id,
      calibration_status: "insufficient_history" as const,
      diagnostics: ["test capacity forecast"]
    };
    return {
      run: {
        contract_version: "1.0",
        run_id: `run:capacity:${policyId}`,
        scenario_id: scenario.scenario_id,
        policy_id: policyId,
        model_id: "service_capacity",
        model_version: "1.1.0",
        random_seed: options.seed,
        sample_count: options.samples,
        forecasts: [
          {
            ...base,
            forecast_id: `forecast:${policyId}:overload`,
            model_id: "service_capacity",
            event_id: "capacity_overload",
            prediction: { prediction_type: "binary", probability: policyId.startsWith("reference:") ? 0.6 : 0.2 }
          },
          {
            ...base,
            forecast_id: `forecast:${policyId}:backlog`,
            model_id: "service_capacity",
            target_variable: "backlog_units",
            prediction: {
              prediction_type: "continuous",
              quantiles: [
                { level: 0.1, value: 0 },
                { level: 0.5, value: 1 },
                { level: 0.9, value: 4 }
              ]
            }
          }
        ],
        domain_output: {
          unit: "clients",
          startingBacklogUnits: 1,
          backlogTripwireUnits: 3,
          overloadProbability: policyId.startsWith("reference:") ? 0.6 : 0.2,
          endingBacklogQuantiles: { "0.1": 0, "0.5": 1, "0.9": 4 },
          deterministicEndingBacklog: 1,
          deterministicOverload: false,
          meanUtilization: 0.7,
          backlogPath: [],
          serviceDiscipline: "fifo",
          staffingCalendarPeriods: [],
          serviceClasses: [],
          dependenceAssumption: "independent"
        },
        diagnostics: ["test capacity run"]
      },
      ledgerEntries: [`ledger:${policyId}:overload`, `ledger:${policyId}:backlog`]
    };
  }

  async resolveForecast(documents: {
    observation: OmndictionObservation;
    resolution: OmndictionResolution;
    scoreId: string;
  }): Promise<OmndictionResolutionBundle> {
    return {
      observation: documents.observation,
      resolution: documents.resolution,
      score: {
        contract_version: "1.0",
        score_id: documents.scoreId,
        forecast_id: documents.resolution.forecast_id,
        resolution_id: documents.resolution.resolution_id,
        scored_at: documents.resolution.resolved_at,
        rule: documents.resolution.actual_binary === undefined ? "weighted_interval_score" : "brier",
        value: documents.resolution.actual_binary === undefined ? 1.5 : 0.16,
        lower_is_better: true,
        diagnostics: ["Lower scores are better."]
      }
    };
  }
}

describe("API mutation integrity", () => {
  let repository: PlanningRepository;
  let omndiction: FakeOmndiction;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    repository = new PlanningRepository(":memory:");
    omndiction = new FakeOmndiction();
    server = createApp({ repository, engine: new FakeEngine(), omndiction, trustedOrigins: ["https://flywheel.tail3be29.ts.net:15434"] }).listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    repository.close();
  });

  function headers(key: string): Record<string, string> {
    return {
      "content-type": "application/json",
      "idempotency-key": key,
      "x-actor-id": "test-user",
      "x-actor-type": "user",
      "x-actor-source": "api-test"
    };
  }

  async function post(path: string, key: string, body: Record<string, unknown>): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: headers(key),
      body: JSON.stringify(body)
    });
  }

  async function mutate(
    method: "PATCH" | "DELETE",
    path: string,
    key: string,
    body: Record<string, unknown>
  ): Promise<Response> {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: headers(key),
      body: JSON.stringify(body)
    });
  }

  async function getWithHost(path: string, host: string, origin?: string): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
      const request = httpRequest(`${baseUrl}${path}`, { headers: { host, ...(origin ? { origin } : {}) } }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
          resolve({ status: response.statusCode ?? 0, body });
        });
      });
      request.once("error", reject);
      request.end();
    });
  }

  it("binds the HTTP trust boundary to explicit loopback hosts", async () => {
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("0.0.0.0")).toBe(false);
    expect(validatedListenHost(undefined)).toBe("127.0.0.1");
    expect(() => validatedListenHost("0.0.0.0")).toThrow(/remote binding requires an authenticated gateway/);
    expect(validatedTrustedOrigins(["https://flywheel.tail3be29.ts.net:15434/"])).toEqual(["https://flywheel.tail3be29.ts.net:15434"]);
    expect(() => validatedTrustedOrigins(["http://flywheel.tail3be29.ts.net:15434"])).toThrow(/exact HTTPS/);

    const rejectedHost = await getWithHost("/api/cases", "planning.example");
    expect(rejectedHost.status).toBe(403);
    expect(rejectedHost.body).toMatchObject({ error: { code: "loopback_host_required" } });

    const rejectedOrigin = await fetch(`${baseUrl}/api/cases`, {
      headers: { origin: "https://planning.example" }
    });
    expect(rejectedOrigin.status).toBe(403);
    expect(await rejectedOrigin.json()).toMatchObject({ error: { code: "loopback_origin_required" } });

    expect((await getWithHost("/api/cases", "flywheel.tail3be29.ts.net:15434", "https://flywheel.tail3be29.ts.net:15434")).status).toBe(200);
    expect((await getWithHost("/api/cases", "flywheel.tail3be29.ts.net:9999", "https://flywheel.tail3be29.ts.net:15434")).status).toBe(403);
    expect((await getWithHost("/api/cases", "flywheel.tail3be29.ts.net:15434", "https://flywheel.tail3be29.ts.net:9999")).status).toBe(403);
    expect((await getWithHost("/api/cases", "flywheel.tail3be29.ts.net:15434", "https://flywheel.tail3be29.ts.net:15434/not-an-origin")).status).toBe(403);
  });

  it("sets local application security headers without disclosing Express", async () => {
    const response = await fetch(`${baseUrl}/api/cases`, { headers: { origin: baseUrl } });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("permissions-policy")).toContain("microphone=()");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-powered-by")).toBeNull();
  });

  it("requires explicit actor and idempotency metadata", async () => {
    const response = await fetch(`${baseUrl}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ goal: "Launch a service business" })
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "mutation_metadata_required" } });
  });

  it("keeps durable compute job streaming and cancellation explicitly unavailable", async () => {
    const stream = await fetch(`${baseUrl}/api/compute/not-a-job/stream`);
    expect(stream.status).toBe(501);
    expect(await stream.json()).toMatchObject({
      error: {
        code: "capability_unavailable",
        capability: "computation_stream",
        plannedMilestone: "Phase 3+ durable compute jobs"
      }
    });

    const cancellation = await post("/api/compute/not-a-job/cancel", "cancel-unavailable-job", {});
    expect(cancellation.status).toBe(501);
    expect(await cancellation.json()).toMatchObject({
      error: {
        code: "capability_unavailable",
        capability: "computation_cancellation",
        plannedMilestone: "Phase 3+ durable compute jobs"
      }
    });
  });

  it("returns saved case and interview state for browser resume", async () => {
    const created = await post("/api/cases", "resume-case", { goal: "Build a durable consulting practice" });
    const { caseId } = (await created.json()) as { caseId: string };
    const started = await post("/api/interview/start", "resume-interview", { caseId });
    const { interviewId } = (await started.json()) as { interviewId: string };

    const [caseResponse, interviewResponse] = await Promise.all([
      fetch(`${baseUrl}/api/cases/${caseId}`),
      fetch(`${baseUrl}/api/interviews/${interviewId}`)
    ]);
    expect(caseResponse.status).toBe(200);
    expect(await caseResponse.json()).toMatchObject({ world: { case: { id: caseId } } });
    expect(interviewResponse.status).toBe(200);
    expect(await interviewResponse.json()).toMatchObject({
      interviewId,
      caseId,
      status: "active",
      question: { id: "safety_domains" }
    });
    const listResponse = await fetch(`${baseUrl}/api/cases`);
    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject({
      cases: [
        {
          id: caseId,
          userGoal: "Build a durable consulting practice",
          versionCount: 1,
          interview: { id: interviewId, status: "active" }
        }
      ]
    });
  });

  it("starts and resumes the explicit deep interview contract", async () => {
    const created = await post("/api/cases", "deep-case", { goal: "Build a fully specified high-aspiration plan" });
    const { caseId } = await created.json() as { caseId: string };
    const invalid = await post("/api/interview/start", "deep-invalid", { caseId, mode: "exhaustive-magic" });
    expect(invalid.status).toBe(422);
    const started = await post("/api/interview/start", "deep-start", { caseId, mode: "deep" });
    const state = await started.json() as { interviewId: string; mode: string; progress: { answered: number; required: number }; question: { id: string } };
    expect(state).toMatchObject({ mode: "deep", progress: { answered: 0, required: 24 }, question: { id: "safety_domains" } });
    const answered = await post("/api/interview/answer", "deep-answer", { interviewId: state.interviewId, questionId: "safety_domains", answer: [] });
    expect(await answered.json()).toMatchObject({ mode: "deep", progress: { answered: 1, required: 24 }, question: { id: "success_criteria" } });
    const resumed = await fetch(`${baseUrl}/api/interviews/${state.interviewId}`);
    expect(await resumed.json()).toMatchObject({ mode: "deep", progress: { answered: 1, required: 24 }, answers: { safety_domains: [] }, answeredQuestions: [{ id: "safety_domains" }], question: { id: "success_criteria" } });

    const focused = await post(`/api/interview/${state.interviewId}/mode`, "deep-to-focused", { caseId, mode: "adaptive" });
    expect(await focused.json()).toMatchObject({ mode: "adaptive", progress: { answered: 1, required: 9 }, answers: { safety_domains: [] } });
    const restoredDepth = await post(`/api/interview/${state.interviewId}/mode`, "focused-to-deep", { caseId, mode: "deep" });
    expect(await restoredDepth.json()).toMatchObject({ mode: "deep", progress: { answered: 1, required: 24 } });

    const revised = await post("/api/interview/answer", "deep-revise", { interviewId: state.interviewId, questionId: "safety_domains", answer: ["financial"] });
    expect(await revised.json()).toMatchObject({ answers: { safety_domains: ["financial"] }, answeredQuestions: [{ id: "safety_domains" }] });

    const stream = await fetch(`${baseUrl}/api/interview/${state.interviewId}/stream`);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    const streamBody = await stream.text();
    expect(streamBody).toContain("event: state");
    expect(streamBody).toContain("event: question_token");
    expect(streamBody).toContain("event: done");

    const cancelled = await post(`/api/interview/${state.interviewId}/cancel`, "deep-cancel", { caseId });
    expect(await cancelled.json()).toMatchObject({ status: "cancelled", answers: { safety_domains: ["financial"] } });
    expect(repository.listLedger(caseId).map((entry) => entry.eventType)).toEqual(expect.arrayContaining([
      "interview_mode_changed", "interview_answered", "interview_cancelled"
    ]));
  });

  it("previews exact case archives, completely deletes a case, and restores the validated archive", async () => {
    const created = await post("/api/cases", "archive-case", { goal: "Preserve and restore a consequential plan" });
    const { caseId } = await created.json() as { caseId: string };
    const archiveResponse = await fetch(`${baseUrl}/api/cases/${caseId}/archive`);
    expect(archiveResponse.headers.get("content-disposition")).toContain(`${caseId}-archive.json`);
    const archive = await archiveResponse.json() as { archiveHash: string; world: { case: { id: string } }; ledger: unknown[] };
    expect(archive).toMatchObject({ archiveHash: expect.any(String), world: { case: { id: caseId } } });
    for (const [path, expected] of [
      ["world.json", `\"id\": \"${caseId}\"`],
      ["task-register.csv", "id,title,status,layer,type,supports"],
      ["decisions.csv", "decision_point,approval_state"],
      ["evidence.csv", "observation,source_type,review_status"],
      ["monitoring.csv", "condition,status,due_at"]
    ]) {
      const exported = await fetch(`${baseUrl}/api/cases/${caseId}/exports/${path}`);
      expect(exported.status).toBe(200);
      expect(exported.headers.get("content-disposition")).toContain(path);
      expect(await exported.text()).toContain(expected);
    }

    const preview = await post("/api/cases/import", "archive-preview", { archive, approve: false });
    expect(await preview.json()).toMatchObject({ committed: false, preview: { caseId, archiveHash: archive.archiveHash, counts: { ledgerEntries: 1, versions: 1 } } });
    const stale = await post("/api/cases/import", "archive-stale", { archive, approve: true, previewHash: "wrong-hash" });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "archive_preview_stale" } });

    const unconfirmed = await mutate("DELETE", `/api/cases/${caseId}`, "archive-delete-unconfirmed", { confirmCaseId: caseId, confirmation: "delete" });
    expect(unconfirmed.status).toBe(422);
    const deleted = await mutate("DELETE", `/api/cases/${caseId}`, "archive-delete", { confirmCaseId: caseId, confirmation: "DELETE" });
    expect(await deleted.json()).toMatchObject({ caseId, deleted: { cases: 1, readModels: 1, versions: 1, ledgerEntries: 1, idempotencyRecords: 1 } });
    expect((await fetch(`${baseUrl}/api/cases/${caseId}`)).status).toBe(404);
    expect(repository.db.prepare("SELECT COUNT(*) AS count FROM idempotency_records WHERE case_id = ?").get(caseId)).toEqual({ count: 0 });

    const imported = await post("/api/cases/import", "archive-approve", { archive, approve: true, previewHash: archive.archiveHash });
    expect(imported.status).toBe(201);
    expect(await imported.json()).toMatchObject({ committed: true, caseId, archiveHash: archive.archiveHash });
    expect(repository.getWorld(caseId)?.case.userGoal).toBe("Preserve and restore a consequential plan");
  });

  it("previews and restores an exact workspace backup", async () => {
    const created = await post("/api/cases", "backup-case", { goal: "Back up the full local workspace" });
    const { caseId } = await created.json() as { caseId: string };
    const backupResponse = await fetch(`${baseUrl}/api/backups/workspace`);
    expect(backupResponse.headers.get("content-disposition")).toContain("workspace-backup.json");
    const backup = await backupResponse.json() as { backupHash: string; cases: Array<{ caseId: string }> };
    expect(backup.cases).toEqual([expect.objectContaining({ caseId })]);
    const preview = await post("/api/backups/workspace/restore", "backup-preview", { backup, approve: false });
    expect(await preview.json()).toMatchObject({ committed: false, preview: { backupHash: backup.backupHash, caseCount: 1 } });
    const conflict = await post("/api/backups/workspace/restore", "backup-approve", { backup, approve: true, previewHash: backup.backupHash });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "workspace_record_already_exists" } });
  });

  it("deduplicates concurrent case creation with the same request", async () => {
    const body = { goal: "Launch a service business", template: "business_launch" };
    const [first, second] = await Promise.all([
      post("/api/cases", "create-1", body),
      post("/api/cases", "create-1", body)
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const firstBody = (await first.json()) as { caseId: string };
    const secondBody = (await second.json()) as { caseId: string };
    expect(secondBody.caseId).toBe(firstBody.caseId);
    expect(repository.db.prepare("SELECT COUNT(*) AS count FROM planning_cases").get()).toEqual({ count: 1 });
    expect(repository.listLedger(firstBody.caseId)).toHaveLength(1);
  });

  it("rejects reuse of an idempotency key for a different request", async () => {
    expect((await post("/api/cases", "create-2", { goal: "First goal" })).status).toBe(201);
    const conflict = await post("/api/cases", "create-2", { goal: "Different goal" });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: "idempotency_conflict" } });
  });

  it("runs policy-conditioned runway forecasts without normalizing them as route weights", async () => {
    const created = await post("/api/cases", "forecast-case", {
      goal: "Keep a solo service business solvent",
      template: "business_launch"
    });
    const { caseId } = (await created.json()) as { caseId: string };
    const world = repository.getWorld(caseId)!;
    const referenceId = `reference:${caseId}`;
    const routeId = world.routes[0].id;
    const policy = (income: number) => ({
      recurringCashFlows: [
        {
          id: `income-${income}`,
          label: "Monthly receipts",
          direction: "inflow",
          amountPerPeriod: { kind: "fixed", value: income, provenance: ["user-confirmed input"] }
        },
        {
          id: `expenses-${income}`,
          label: "Monthly expenses",
          direction: "outflow",
          amountPerPeriod: { kind: "fixed", value: 4_000, provenance: ["reconciled expense history"] }
        }
      ],
      dependenceAssumption: "independent"
    });
    const start = world.case.horizon.startsAt!.slice(0, 10);
    const end = world.case.horizon.endsAt!.slice(0, 10);
    const periodCount = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
    const response = await post("/api/simulate", "forecast-run", {
      caseId,
      seed: 41,
      samples: 500,
      financialRunway: {
        currency: "USD",
        openingCash: 10_000,
        periodCount,
        step: "daily",
        assumptions: ["No outside financing during the horizon."],
        policies: { [referenceId]: policy(2_000), [routeId]: policy(6_000) }
      }
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      semantics: string;
      attachedWorldVersionId: string;
      computationRunIds: string[];
      results: Array<{ run: { policy_id: string; domain_output: { shortfallProbability: number } } }>;
    };
    expect(body.semantics).toContain("not normalized");
    expect(body.results.map((result) => result.run.policy_id)).toEqual([referenceId, routeId]);
    expect(body.results.map((result) => result.run.domain_output.shortfallProbability)).toEqual([0.4, 0.2]);
    expect(omndiction.requests).toHaveLength(2);
    expect(omndiction.requests.every((request) => request.seed === 41 && request.samples === 500)).toBe(true);
    const persisted = repository.getWorld(caseId)!;
    expect(body.computationRunIds).toHaveLength(2);
    expect(persisted.computationRuns).toHaveLength(2);
    expect(persisted.computationRuns.map((run) => run.id)).toEqual(body.computationRunIds);
    expect(persisted.computationRuns[0].outputs).toMatchObject({
      policyId: referenceId,
      sourceWorldVersionId: world.planVersions.at(-1)?.id,
      forecastIds: [`forecast:${referenceId}:shortfall`, `forecast:${referenceId}:balance`]
    });
    expect(persisted.planVersions.at(-1)).toMatchObject({
      id: body.attachedWorldVersionId,
      trigger: "computation"
    });
    expect(repository.listLedger(caseId).map((entry) => entry.eventType)).toContain("computation_recorded");

    const evidenceResponse = await post("/api/evidence", "forecast-resolution-evidence", {
      caseId,
      evidence: {
        sourceType: "manual_observation",
        sourceRecordId: "reconciled-shortfall-event",
        observation: "The account crossed the frozen cash shortfall threshold.",
        observedAt: new Date().toISOString(),
        provenance: ["reconciled account ledger"],
        affectedVariables: ["cash_balance"],
        affectedRoutes: [routeId],
        descriptiveStrength: "strong",
        direction: "negative",
        reliability: "high",
        freshness: "fresh",
        dependencyLinks: [],
        duplicateEvidenceLinks: []
      }
    });
    const evidenceProposal = (await evidenceResponse.json()) as { proposal: { id: string } };
    expect(
      (
        await post(`/api/evidence/${evidenceProposal.proposal.id}/review`, "forecast-resolution-review", {
          decision: "accept_no_change",
          rationale: "Accepted as the resolution source; the frozen forecast remains unchanged."
        })
      ).status
    ).toBe(200);
    const evidenceId = repository.getWorld(caseId)!.evidence.at(-1)!.id;
    const resolved = await post(
      `/api/forecasts/${encodeURIComponent(`forecast:${referenceId}:shortfall`)}/resolve`,
      "resolve-shortfall",
      {
        caseId,
        observedAt: new Date().toISOString(),
        actualBinary: true,
        source: "Reconciled account ledger",
        quality: "high",
        evidenceIds: [evidenceId],
        notes: "The threshold event occurred before the horizon ended."
      }
    );
    expect(resolved.status).toBe(200);
    expect(await resolved.json()).toMatchObject({
      forecastId: `forecast:${referenceId}:shortfall`,
      bundle: {
        resolution: { actual_binary: true },
        score: { rule: "brier", value: 0.16, lower_is_better: true }
      }
    });
    expect(repository.getWorld(caseId)?.computationRuns.at(-1)).toMatchObject({
      methodUsed: "omndiction:forecast_resolution",
      outputs: {
        forecastId: `forecast:${referenceId}:shortfall`,
        resolutionEvidenceIds: [evidenceId]
      }
    });
    const duplicateResolution = await post(
      `/api/forecasts/${encodeURIComponent(`forecast:${referenceId}:shortfall`)}/resolve`,
      "resolve-shortfall-again",
      {
        caseId,
        observedAt: new Date().toISOString(),
        actualBinary: true,
        source: "Reconciled account ledger",
        evidenceIds: [evidenceId]
      }
    );
    expect(duplicateResolution.status).toBe(409);
    expect(await duplicateResolution.json()).toMatchObject({ error: { code: "forecast_already_resolved" } });
  });

  it("runs and attaches policy-conditioned service-capacity forecasts", async () => {
    const created = await post("/api/cases", "capacity-case", {
      goal: "Deliver a consulting pilot without missing client commitments",
      template: "business_launch"
    });
    const { caseId } = (await created.json()) as { caseId: string };
    const world = repository.getWorld(caseId)!;
    const referenceId = `reference:${caseId}`;
    const routeId = world.routes[0].id;
    const start = world.case.horizon.startsAt!.slice(0, 10);
    const end = world.case.horizon.endsAt!.slice(0, 10);
    const periodCount = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);
    const policy = (hours: number) => ({
      demandUnitsPerPeriod: {
        kind: "fixed",
        value: 0.4,
        provenance: ["accepted inquiry records"]
      },
      serviceHoursPerUnit: {
        kind: "fixed",
        value: 5,
        provenance: ["accepted delivery records"]
      },
      availableHoursPerPeriod: {
        kind: "fixed",
        value: hours,
        provenance: ["confirmed capacity calendar"]
      },
      startingBacklogUnits: 1,
      backlogTripwireUnits: 3,
      dependenceAssumption: "independent",
      serviceDiscipline: "non_preemptive_priority",
      serviceClasses: [
        {
          id: "urgent",
          label: "Urgent commitments",
          priority: 1,
          demandShare: 0.4,
          serviceHoursMultiplier: 0.75,
          startingBacklogUnits: 1,
          backlogTripwireUnits: 1,
          deadlinePeriods: 7
        },
        {
          id: "standard",
          label: "Standard commitments",
          priority: 2,
          demandShare: 0.6,
          serviceHoursMultiplier: 1.1,
          startingBacklogUnits: 0,
          backlogTripwireUnits: 3,
          deadlinePeriods: 21
        }
      ]
    });
    const response = await post("/api/capacity", "capacity-run", {
      caseId,
      seed: 23,
      samples: 500,
      serviceCapacity: {
        unit: "clients",
        periodCount,
        step: "daily",
        assumptions: ["No abandonment or within-day preemption."],
        policies: { [referenceId]: policy(1.5), [routeId]: policy(4) }
      }
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      semantics: string;
      computationRunIds: string[];
      results: Array<{ run: { policy_id: string; domain_output: { overloadProbability: number } } }>;
    };
    expect(body.semantics).toContain("not normalized");
    expect(body.results.map((result) => result.run.policy_id)).toEqual([referenceId, routeId]);
    expect(body.results.map((result) => result.run.domain_output.overloadProbability)).toEqual([0.6, 0.2]);
    expect(omndiction.capacityRequests).toHaveLength(2);
    expect(repository.getWorld(caseId)?.computationRuns.map((run) => run.id)).toEqual(body.computationRunIds);
    expect(repository.getWorld(caseId)?.computationRuns.map((run) => run.methodUsed)).toEqual([
      "omndiction:service_capacity",
      "omndiction:service_capacity"
    ]);
  });

  it("returns a human-readable interview validation error", async () => {
    const created = await post("/api/cases", "invalid-date-case", {
      goal: "Plan against a real deadline",
      template: "business_launch"
    });
    const { caseId } = (await created.json()) as { caseId: string };
    const started = await post("/api/interview/start", "invalid-date-start", { caseId });
    const { interviewId } = (await started.json()) as { interviewId: string };

    const response = await post("/api/interview/answer", "invalid-date-answer", {
      interviewId,
      questionId: "horizon_end",
      answer: "61031-02-02"
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: {
        code: "invalid_interview_answer",
        message: "Enter a future date in YYYY-MM-DD format."
      }
    });
  });

  it("previews and commits a complete adaptive interview only after approval", async () => {
    const created = await post("/api/cases", "interview-case", {
      goal: "Launch a sustainable consulting offer",
      template: "business_launch"
    });
    const { caseId } = (await created.json()) as { caseId: string };
    const started = await post("/api/interview/start", "interview-start", { caseId });
    const startedBody = (await started.json()) as {
      interviewId: string;
      status: string;
      question?: { id: string };
    };
    expect(started.status).toBe(201);
    let state = startedBody;
    const future = new Date();
    future.setUTCDate(future.getUTCDate() + 120);
    const answers: Record<string, unknown> = {
      safety_domains: ["financial"],
      success_criteria: ["One paid pilot", "Delivery completed within twenty hours"],
      minimum_result: "One paid pilot with a repeatable delivery checklist",
      resolution_rule: "Resolve from a signed scope, reconciled payment, and completed delivery checklist",
      horizon_end: future.toISOString().slice(0, 10),
      current_reality: "I have ten hours per week, three warm prospects, and no defined offer",
      constraints: ["No debt", "Maximum twenty delivery hours per week"],
      resources: ["Ten hours per week", "USD 5,000 launch budget"],
      route_ideas: ["Direct outreach to a narrow paid pilot", "Partner-led referrals"]
    };
    let answerIndex = 0;
    while (state.question) {
      const questionId = state.question.id;
      const response = await post("/api/interview/answer", `interview-answer-${answerIndex}`, {
        interviewId: state.interviewId,
        questionId,
        answer: answers[questionId]
      });
      expect(response.status).toBe(200);
      state = (await response.json()) as typeof state;
      answerIndex += 1;
    }
    expect(state.status).toBe("ready");
    const correctedTargetOutcome = "Launch a sustainable consulting offer with a paid pilot";

    const blankTarget = await post("/api/compile", "compile-blank-target", {
      interviewId: state.interviewId,
      targetOutcome: "   ",
      approve: false
    });
    expect(blankTarget.status).toBe(400);
    expect(await blankTarget.json()).toMatchObject({ error: { code: "target_outcome_required" } });

    const preview = await post("/api/compile", "compile-preview", {
      interviewId: state.interviewId,
      targetOutcome: correctedTargetOutcome,
      approve: false
    });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      committed: false,
      proposedChangesRequireApproval: true,
      proposedChanges: {
        targetOutcome: correctedTargetOutcome,
        routePolicies: ["Direct outreach to a narrow paid pilot", "Partner-led referrals"],
        safetyProfileAdded: true
      },
      preview: { case: { userGoal: correctedTargetOutcome }, outcome: { targetOutcome: correctedTargetOutcome } }
    });

    expect(repository.listVersions(caseId)).toHaveLength(1);
    expect(repository.getWorld(caseId)?.case.userGoal).toBe("Launch a sustainable consulting offer");

    const approved = await post("/api/compile", "compile-approve", {
      interviewId: state.interviewId,
      targetOutcome: correctedTargetOutcome,
      approve: true
    });
    expect(approved.status).toBe(200);
    const approvedBody = (await approved.json()) as { committed: boolean; world: { routes: unknown[] } };
    expect(approvedBody.committed).toBe(true);
    expect(approvedBody.world.routes).toHaveLength(2);
    expect(repository.getWorld(caseId)).toMatchObject({
      case: { userGoal: correctedTargetOutcome },
      outcome: { targetOutcome: correctedTargetOutcome }
    });
    expect(repository.listVersions(caseId)).toHaveLength(2);
    expect(repository.rebuildReadModel(caseId).routes).toHaveLength(2);
    expect(repository.getInterviewSession(state.interviewId)?.status).toBe("compiled");
  });

  it("previews and approves an exact outcome contract revision", async () => {
    const created = await post("/api/cases", "outcome-revision-case", {
      goal: "Pay off debt while preserving a cash buffer",
      template: "debt_payoff"
    });
    const { caseId } = await created.json() as { caseId: string };
    const world = repository.getWorld(caseId)!;
    const revision = {
      targetOutcome: world.outcome.targetOutcome,
      minimumAcceptableResult: world.outcome.minimumAcceptableResult,
      successCriteria: world.outcome.successCriteria,
      resolutionRule: "Resolve from creditor statements and a bank statement showing at least $2,000"
    };
    const previewResponse = await post(`/api/cases/${caseId}/outcome-revision`, "outcome-revision-preview", {
      revision,
      approve: false
    });
    expect(previewResponse.status).toBe(200);
    const previewBody = await previewResponse.json() as { preview: { previewHash: string; invalidatedRouteAssessmentIds: string[] } };
    expect(previewBody.preview.invalidatedRouteAssessmentIds).toHaveLength(world.routes.length);
    expect(repository.getWorld(caseId)?.outcome.resolutionRule).toBe(world.outcome.resolutionRule);
    expect(repository.listVersions(caseId)).toHaveLength(1);

    const stale = await post(`/api/cases/${caseId}/outcome-revision`, "outcome-revision-stale", {
      revision,
      approve: true,
      previewHash: "wrong"
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "outcome_revision_preview_mismatch" } });

    const approved = await post(`/api/cases/${caseId}/outcome-revision`, "outcome-revision-approve", {
      revision,
      approve: true,
      previewHash: previewBody.preview.previewHash
    });
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({
      committed: true,
      preview: { after: { resolutionRule: revision.resolutionRule } },
      world: {
        outcome: { resolutionRule: revision.resolutionRule },
        routes: [{ outcomeProbabilityAssessment: { valueMode: "unquantified", eventDefinition: revision.minimumAcceptableResult } }]
      }
    });
    expect(repository.listVersions(caseId)).toHaveLength(2);
  });

  it("records evidence proposals once without changing model state", async () => {
    const created = await post("/api/cases", "create-3", { goal: "Launch a service business" });
    const { caseId } = (await created.json()) as { caseId: string };
    const routeId = repository.getWorld(caseId)!.routes[0].id;
    const evidence = {
      caseId,
      evidence: {
        sourceType: "manual_observation",
        sourceRecordId: "prospect-interviews-2026-07-17",
        observation: "Three prospects agreed to interviews",
        observedAt: new Date().toISOString(),
        provenance: ["manual entry", "prospect notes"],
        affectedVariables: ["qualified conversations"],
        affectedRoutes: [routeId],
        descriptiveStrength: "moderate",
        direction: "positive",
        reliability: "medium",
        freshness: "fresh",
        dependencyLinks: [],
        duplicateEvidenceLinks: []
      }
    };
    const first = await post("/api/evidence", "evidence-1", evidence);
    const second = await post("/api/evidence", "evidence-1", evidence);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    const secondBody = (await second.json()) as {
      modelStateChanged: boolean;
      status: string;
      proposal: { id: string };
    };
    expect(secondBody).toMatchObject({ modelStateChanged: false, status: "review_needed" });
    expect(repository.listLedger(caseId).filter((entry) => entry.eventType === "evidence_proposed")).toHaveLength(1);
    expect(repository.getWorld(caseId)?.evidence).toHaveLength(0);

    const duplicate = await post("/api/evidence", "evidence-duplicate-source", evidence);
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ error: { code: "duplicate_source_record" } });

    const reviewed = await post(`/api/evidence/${secondBody.proposal.id}/review`, "evidence-review-1", {
      decision: "accept_no_change",
      rationale: "The observation is traceable, but no validated forecast update rule exists yet."
    });
    expect(reviewed.status).toBe(200);
    expect(await reviewed.json()).toMatchObject({
      modelStateChanged: false,
      planStateChanged: true,
      proposal: { status: "accepted_no_change" }
    });
    const committed = repository.getWorld(caseId)!;
    expect(committed.evidence).toHaveLength(1);
    expect(committed.evidence[0].reviewStatus).toBe("no_change");
    expect(committed.routes[0].outcomeProbabilityAssessment.valueMode).toBe("unquantified");
    expect(repository.listVersions(caseId)).toHaveLength(2);
  });

  it("previews and atomically imports bounded text, CSV, and JSON evidence", async () => {
    const created = await post("/api/cases", "ingestion-case", { goal: "Import field evidence safely" });
    const { caseId } = (await created.json()) as { caseId: string };
    const routeId = repository.getWorld(caseId)!.routes[0].id;
    const ingestion = {
      format: "csv",
      fileName: "pilot-evidence.csv",
      content: "observation,source_record_id,reliability\nPaid pilot signed,invoice-1,high\nDelivery completed,delivery-1,medium\n",
      defaults: {
        sourceRecordIdPrefix: "pilot-import",
        observedAt: "2026-07-17T12:00:00.000Z",
        provenance: ["user-selected local file"],
        affectedVariables: ["pilot progress"],
        affectedRoutes: [routeId],
        descriptiveStrength: "moderate",
        direction: "positive",
        reliability: "unknown",
        freshness: "fresh",
        dependencyLinks: [],
        duplicateEvidenceLinks: []
      }
    };
    const previewResponse = await post("/api/evidence/ingest", "ingestion-preview", { caseId, ingestion, approve: false });
    expect(previewResponse.status).toBe(200);
    const preview = (await previewResponse.json()) as { ingestionPreview: { previewHash: string; recordCount: number } };
    expect(preview.ingestionPreview.recordCount).toBe(2);
    expect(repository.listEvidenceProposals(caseId)).toHaveLength(0);

    const commitResponse = await post("/api/evidence/ingest", "ingestion-commit", {
      caseId,
      ingestion,
      approve: true,
      previewHash: preview.ingestionPreview.previewHash
    });
    expect(commitResponse.status).toBe(202);
    expect(await commitResponse.json()).toMatchObject({
      committed: true,
      modelStateChanged: false,
      planStateChanged: false,
      proposals: [{ sourceRecordId: "invoice-1" }, { sourceRecordId: "delivery-1" }]
    });
    expect(repository.listEvidenceProposals(caseId)).toHaveLength(2);
    expect(repository.getWorld(caseId)!.evidence).toHaveLength(0);
    expect(repository.listVersions(caseId)).toHaveLength(1);
    expect(repository.listLedger(caseId).filter((entry) => entry.eventType === "evidence_proposed")).toHaveLength(2);

    const duplicate = await post("/api/evidence/ingest", "ingestion-duplicate", { caseId, ingestion, approve: false });
    expect(duplicate.status).toBe(409);
    const traversal = await post("/api/evidence/ingest", "ingestion-traversal", {
      caseId,
      approve: false,
      ingestion: { ...ingestion, format: "text", fileName: "../notes.txt", content: "Unsafe path" }
    });
    expect(traversal.status).toBe(422);
    expect(await traversal.json()).toMatchObject({ error: { code: "invalid_evidence_ingestion" } });
  });

  it("previews, approves, replays, and restores one evidence-driven replan", async () => {
    const created = await post("/api/cases", "replan-case", { goal: "Replan from reviewed demand evidence" });
    const { caseId } = (await created.json()) as { caseId: string };
    const initial = repository.getWorld(caseId)!;
    const initialVersionId = initial.planVersions.at(-1)!.id;
    const route = initial.routes[0];
    const probabilityHash = hashJson(route.outcomeProbabilityAssessment);
    const indicator = "Two separate prospects requested a fixed-scope workshop";
    const proposed = await post("/api/evidence", "replan-evidence", {
      caseId,
      evidence: {
        sourceType: "manual_observation",
        sourceRecordId: "demand-signal-1",
        observation: "Two prospects requested a fixed-scope workshop",
        observedAt: "2026-07-17T12:00:00.000Z",
        provenance: ["reviewed prospect notes"],
        affectedVariables: ["offer demand"],
        affectedRoutes: [route.id],
        descriptiveStrength: "moderate",
        direction: "positive",
        reliability: "medium",
        freshness: "fresh",
        dependencyLinks: [],
        duplicateEvidenceLinks: [],
        proposedUpdateRule: {
          contractVersion: "1.0",
          id: "append-demand-indicator-v1",
          description: "Append the reviewed demand signal to the affected route.",
          assumptions: ["The notes identify separate prospects."],
          operation: "append_unique",
          target: { entityType: "route", entityId: route.id, field: "leadingIndicators" },
          value: indicator
        }
      }
    });
    expect(proposed.status).toBe(202);
    const proposalId = ((await proposed.json()) as { proposal: { id: string } }).proposal.id;
    const reviewed = await post(`/api/evidence/${proposalId}/review`, "replan-review", {
      decision: "propose_change",
      rationale: "The source is traceable and the update is descriptive, bounded, and reversible."
    });
    expect(reviewed.status).toBe(200);
    const reviewBody = (await reviewed.json()) as { impactPreview: { previewHash: string } };
    expect(reviewBody).toMatchObject({
      modelStateChanged: false,
      planStateChanged: false,
      proposal: { status: "change_proposed" },
      impactPreview: { changesForecastState: false, changesProbabilityState: false }
    });
    expect(repository.listVersions(caseId)).toHaveLength(1);

    const preview = await post("/api/replan", "replan-preview", {
      caseId,
      evidenceProposalId: proposalId,
      approve: false
    });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ committed: false, proposedChangesRequireApproval: true });
    expect(repository.listVersions(caseId)).toHaveLength(1);

    const applyBody = {
      caseId,
      evidenceProposalId: proposalId,
      approve: true,
      previewHash: reviewBody.impactPreview.previewHash
    };
    const appliedResponse = await post("/api/replan", "replan-apply", applyBody);
    const repeatedResponse = await post("/api/replan", "replan-apply", applyBody);
    expect(appliedResponse.status).toBe(200);
    expect(repeatedResponse.status).toBe(200);
    const appliedBody = (await appliedResponse.json()) as { versionId: string; evidence: { id: string } };
    expect(await repeatedResponse.json()).toMatchObject({ versionId: appliedBody.versionId });
    const applied = repository.getWorld(caseId)!;
    expect(applied.routes[0].leadingIndicators).toContain(indicator);
    expect(hashJson(applied.routes[0].outcomeProbabilityAssessment)).toBe(probabilityHash);
    expect(applied.evidence).toEqual(expect.arrayContaining([expect.objectContaining({ id: appliedBody.evidence.id, reviewStatus: "applied" })]));
    expect(repository.getEvidenceProposal(proposalId)?.status).toBe("applied");
    expect(repository.listVersions(caseId)).toHaveLength(2);
    expect(repository.rebuildReadModel(caseId).routes[0].leadingIndicators).toContain(indicator);

    const duplicateProposal = await post("/api/evidence", "replan-duplicate-evidence", {
      caseId,
      evidence: {
        sourceType: "manual_observation", sourceRecordId: "demand-signal-copy", observation: "Copied demand signal",
        observedAt: "2026-07-17T13:00:00.000Z", provenance: ["copied notes"], affectedVariables: ["offer demand"],
        affectedRoutes: [route.id], descriptiveStrength: "moderate", direction: "positive", reliability: "medium", freshness: "fresh",
        dependencyLinks: [], duplicateEvidenceLinks: [appliedBody.evidence.id],
        proposedUpdateRule: {
          contractVersion: "1.0", id: "append-copy-v1", description: "Append copied signal.", assumptions: ["Source is independent."],
          operation: "append_unique", target: { entityType: "route", entityId: route.id, field: "leadingIndicators" }, value: "Copied signal"
        }
      }
    });
    const duplicateProposalId = ((await duplicateProposal.json()) as { proposal: { id: string } }).proposal.id;
    const duplicateReview = await post(`/api/evidence/${duplicateProposalId}/review`, "replan-duplicate-review", {
      decision: "propose_change",
      rationale: "Attempt to apply a linked duplicate."
    });
    expect(duplicateReview.status).toBe(409);
    expect(await duplicateReview.json()).toMatchObject({ error: { code: "evidence_review_conflict" } });

    const restored = await post(`/api/cases/${caseId}/versions/${initialVersionId}/restore`, "replan-restore", {});
    expect(restored.status).toBe(200);
    const restoredWorld = repository.getWorld(caseId)!;
    expect(restoredWorld.routes[0].leadingIndicators).not.toContain(indicator);
    expect(restoredWorld.evidence).toHaveLength(0);
    expect(repository.rebuildReadModel(caseId).routes[0].leadingIndicators).not.toContain(indicator);
  });

  it("solves a structured execution problem without treating feasibility as probability", async () => {
    const created = await post("/api/cases", "solver-case", { goal: "Launch a service business" });
    const { caseId } = (await created.json()) as { caseId: string };
    const routeId = repository.getWorld(caseId)!.routes[0].id;
    const response = await post("/api/solve", "solver-run", {
      caseId,
      problem: {
        periods: 2,
        periodLabel: "week",
        resources: [{ id: "operator-hours", label: "Operator hours", capacityPerPeriod: 10 }],
        tasks: [
          {
            id: "validate-offer",
            routeId,
            label: "Validate the offer",
            dependencies: [],
            resourceRequirements: { "operator-hours": 8 },
            deadlinePeriod: 1
          }
        ]
      }
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "feasible",
      semantics: "hard-constraint schedule; not a probability or utility score",
      scheduledTasks: [{ taskId: "validate-offer", period: 1 }]
    });
  });

  it("previews and explicitly commits a backwards route plan without changing forecasts", async () => {
    const created = await post("/api/cases", "route-plan-case", {
      goal: "Choose and schedule a bounded route",
      template: "decision_evaluation"
    });
    const { caseId } = (await created.json()) as { caseId: string };
    const seeded = repository.getWorld(caseId)!;
    const first = seeded.routes[0];
    const secondRouteId = randomUUID();
    const firstRoute = {
      ...first,
      routeChoiceWeight: { choiceSetId: `route-plan:${caseId}`, weight: 0.5, rationale: "Choice weight, not probability." }
    };
    const secondRoute = {
      ...first,
      id: secondRouteId,
      interventionPolicy: "Run the alternative reversible test",
      pathNarrative: "Use a separate bounded evidence path.",
      routeChoiceWeight: { choiceSetId: `route-plan:${caseId}`, weight: 0.5, rationale: "Choice weight, not probability." },
      outcomeProbabilityAssessment: {
        ...first.outcomeProbabilityAssessment,
        id: randomUUID(),
        policyContext: "Run the alternative reversible test"
      }
    };
    const outcomeNode = seeded.graph.nodes.find((node) => node.type === "outcome")!;
    const secondRouteNode = {
      id: randomUUID(),
      layer: "strategic" as const,
      type: "route" as const,
      label: "Alternative reversible test",
      status: "assumed" as const,
      payloadRef: secondRouteId
    };
    const expanded = repository.commitWorld(
      {
        ...seeded,
        routes: [firstRoute, secondRoute],
        graph: {
          nodes: [...seeded.graph.nodes, secondRouteNode],
          edges: [
            ...seeded.graph.edges,
            {
              id: randomUUID(),
              fromNodeId: secondRouteNode.id,
              toNodeId: outcomeNode.id,
              type: "targets",
              mechanismAssumptions: []
            }
          ]
        }
      },
      { actorId: "test-user", actorType: "user", source: "api-test fixture" },
      "manual_edit",
      "Added second route for route-planning API test."
    );
    const beforeHashes = Object.fromEntries(
      expanded.routes.map((route) => [route.id, hashJson(route.outcomeProbabilityAssessment)])
    );
    const routeInput = (routeId: string, suffix: string, score: number) => {
      const taskId = `task-${suffix}`;
      const maintenanceId = `maintenance-${suffix}`;
      const riskId = `risk-${suffix}`;
      const evidenceId = `evidence-${suffix}`;
      const stopId = `stop-${suffix}`;
      return {
        routeId,
        milestones: [{ id: `milestone-${suffix}`, label: `Resolve ${suffix}`, duePeriod: 3, successEvidence: "Accepted outcome evidence" }],
        workItems: [
          {
            id: taskId,
            kind: "task",
            label: `Run ${suffix} test`,
            milestoneId: `milestone-${suffix}`,
            dependencies: [],
            resourceRequirements: { hours: 6 },
            riskIds: [riskId],
            evidenceIds: [evidenceId],
            maintenanceIds: [maintenanceId],
            stopLossIds: [stopId]
          },
          {
            id: maintenanceId,
            kind: "maintenance",
            label: `Maintain ${suffix} result`,
            milestoneId: `milestone-${suffix}`,
            dependencies: [taskId],
            resourceRequirements: { hours: 4 }
          }
        ],
        risks: [{ id: riskId, label: `${suffix} overload`, threatenedWorkItemIds: [taskId], mitigation: "Reduce scope" }],
        evidenceNeeds: [{ id: evidenceId, label: `${suffix} proof`, supportedWorkItemIds: [taskId], resolutionRule: "Review accepted artifact" }],
        stopLosses: [{ id: stopId, label: `Stop ${suffix}`, trigger: "Hard constraint breach", affectedWorkItemIds: [taskId] }],
        utilityTermScores: { fit: score },
        stateTermScores: { bounded: { fit: score } },
        downsideExposure: 5,
        reversibilityLoss: 1,
        softConstraintValues: {}
      };
    };
    const routePlanning = {
      periods: 3,
      periodLabel: "week",
      resources: [{ id: "hours", label: "Available hours", capacityPerPeriod: 10 }],
      preferences: {
        confirmed: true,
        decisionRule: "max_net_utility",
        terms: [{ id: "fit", label: "Decision fit", weight: 1, weightRange: [1, 1], unit: "utility points", defaulted: false }],
        riskAversion: 0.2,
        robustnessThresholds: { moderate: 50, strong: 75 }
      },
      states: [{ id: "bounded", label: "Bounded state" }],
      softConstraints: [],
      routes: [routeInput(first.id, "primary", 80), routeInput(secondRouteId, "alternative", 70)]
    };
    const versionsBeforePreview = repository.listVersions(caseId).length;
    const preview = await post("/api/routes/plan", "route-plan-preview", { caseId, routePlanning, approve: false });
    expect(preview.status).toBe(200);
    const previewBody = await preview.json() as { routePlanning: { previewHash: string; baseVersionId: string } };
    expect(previewBody).toMatchObject({
      committed: false,
      proposedChangesRequireApproval: true,
      routePlanning: {
        previewHash: expect.any(String),
        baseVersionId: expanded.planVersions.at(-1)?.id,
        semantics: "constraint-first route comparison; measures are utility/loss quantities, never probabilities",
        comparison: { recommendedRouteId: first.id, recommendationStatus: "stable" }
      }
    });
    expect(repository.listVersions(caseId)).toHaveLength(versionsBeforePreview);

    const rejected = await post("/api/routes/plan", "route-plan-wrong-preview", {
      caseId,
      routePlanning,
      previewHash: "wrong-preview-hash",
      approve: true
    });
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ error: { code: "route_plan_preview_mismatch" } });

    const approved = await post("/api/routes/plan", "route-plan-approve", {
      caseId,
      routePlanning,
      previewHash: previewBody.routePlanning.previewHash,
      approve: true
    });
    expect(approved.status).toBe(200);
    const approvedBody = await approved.json() as { committed: boolean; versionId: string };
    expect(approvedBody.committed).toBe(true);
    expect(approvedBody.versionId).toBeTruthy();
    const committed = repository.getWorld(caseId)!;
    expect(committed.tasks).toHaveLength(4);
    expect(committed.computationRuns.at(-1)?.methodUsed).toBe("omnplanning:backwards_route_planner");
    expect(repository.listVersions(caseId)).toHaveLength(versionsBeforePreview + 1);
    for (const route of committed.routes) {
      expect(hashJson(route.outcomeProbabilityAssessment)).toBe(beforeHashes[route.id]);
    }
  });

  it("serves approved operating-guide and interoperable export contracts", async () => {
    const fixture = buildRoutePlanFixture();
    repository.saveNewWorld(fixture.world);
    const caseId = fixture.world.case.id;

    const guideResponse = await fetch(`${baseUrl}/api/cases/${caseId}/operating-guide`);
    expect(guideResponse.status).toBe(200);
    const guide = await guideResponse.json() as { source: { requestHash: string }; semantics: string; routes: unknown[] };
    expect(guide.source.requestHash).toBe(fixture.result.requestHash);
    expect(guide.semantics).toContain("no inferred outcome probabilities");
    expect(guide.routes).toHaveLength(2);

    for (const [path, type, marker] of [
      ["operating-guide.md", "text/markdown", "# Operating guide"],
      ["tasks.csv", "text/csv", '"source_request_hash"'],
      ["timeline.csv", "text/csv", '"record_type"'],
      ["graph.mmd", "text/plain", "flowchart LR"],
      ["calendar.ics", "text/calendar", "BEGIN:VCALENDAR"]
    ]) {
      const response = await fetch(`${baseUrl}/api/cases/${caseId}/exports/${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain(type);
      expect(response.headers.get("content-disposition")).toContain("attachment");
      expect(await response.text()).toContain(marker);
    }

    const html = await fetch(`${baseUrl}/api/cases/${caseId}/exports/dossier.html`);
    expect(html.status).toBe(200);
    expect(html.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(html.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await html.text()).toContain("Private read-only export");

    const pdf = await fetch(`${baseUrl}/api/cases/${caseId}/exports/dossier.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toContain("application/pdf");
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const before = repository.listVersions(caseId).at(0)!;
    const current = repository.getWorld(caseId)!;
    repository.commitWorld({
      ...current,
      currentReality: { ...current.currentReality, knownFacts: [...current.currentReality.knownFacts, "Export test fact"] }
    }, { actorId: "test-user", actorType: "user", source: "version diff fixture" }, "manual_edit", "Added an export test fact.");
    const after = repository.listVersions(caseId).at(-1)!;
    const diff = await fetch(`${baseUrl}/api/cases/${caseId}/exports/version-diff.md?from=${encodeURIComponent(before.id)}&to=${encodeURIComponent(after.id)}`);
    expect(diff.status).toBe(200);
    expect(diff.headers.get("content-type")).toContain("text/markdown");
    expect(await diff.text()).toContain("Export test fact");
  });

  it("explains that operating exports require an approved route plan", async () => {
    const created = await post("/api/cases", "empty-operating-guide", { goal: "Create a route plan first" });
    const { caseId } = await created.json() as { caseId: string };
    const response = await fetch(`${baseUrl}/api/cases/${caseId}/operating-guide`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "approved_route_plan_required" } });
  });

  it("queues launch notifications and requires explicit delivery acknowledgment", async () => {
    const created = await post("/api/cases", "notification-case", { goal: "Watch a consequential launch condition" });
    const { caseId } = await created.json() as { caseId: string };
    const world = repository.getWorld(caseId)!;
    repository.commitWorld({
      ...world,
      monitoring: {
        ...world.monitoring,
        checks: world.monitoring.checks.map((check) => check.kind === "stop_loss" ? {
          ...check,
          status: "triggered",
          statusReason: "Observed twice",
          triggeredAt: new Date().toISOString()
        } : check)
      }
    }, { actorId: "test-user", actorType: "user", source: "notification fixture" }, "manual_edit", "Triggered the notification fixture.");

    const synced = await post(`/api/cases/${caseId}/notifications/sync`, "notification-sync", {});
    expect(synced.status).toBe(200);
    const notification = (await synced.json() as { notifications: Array<{ id: string; kind: string; status: string }> }).notifications.find((item) => item.kind === "stop_loss")!;
    expect(notification.status).toBe("pending");

    const premature = await post(`/api/notifications/${notification.id}/acknowledge`, "notification-premature", {
      caseId, status: "delivered", rationale: "Claimed without an adapter acknowledgment"
    });
    expect(premature.status).toBe(409);

    const attempted = await post(`/api/notifications/${notification.id}/attempt`, "notification-attempt", { caseId });
    expect(await attempted.json()).toMatchObject({ notification: { status: "delivery_attempted", attemptCount: 1 } });
    const acknowledged = await post(`/api/notifications/${notification.id}/acknowledge`, "notification-ack", {
      caseId, status: "delivered", rationale: "Local OS adapter acknowledged receipt"
    });
    expect(await acknowledged.json()).toMatchObject({ notification: { status: "delivered", acknowledgedAt: expect.any(String) } });
    const listed = await fetch(`${baseUrl}/api/cases/${caseId}/notifications`);
    expect(await listed.json()).toMatchObject({ notifications: [{ id: notification.id, status: "delivered" }] });

    const preferences = await post(`/api/cases/${caseId}/notification-preferences`, "notification-preferences", {
      caseId,
      preferences: { onLaunchDigest: false, osNotifications: true, highUrgencyOnly: false }
    });
    expect(await preferences.json()).toMatchObject({
      preferences: { onLaunchDigest: false, osNotifications: true, highUrgencyOnly: false },
      versionId: expect.any(String)
    });
    expect(repository.getWorld(caseId)?.monitoring.notificationPreferences).toEqual({ onLaunchDigest: false, osNotifications: true, highUrgencyOnly: false });
  });

  it("previews, persists, and exactly applies a bounded local assistant question", async () => {
    const created = await post("/api/cases", "assistant-case", { goal: "Review a plan without requiring a remote provider" });
    const { caseId } = await created.json() as { caseId: string };
    const proposed = await post(`/api/cases/${caseId}/assistant/proposals`, "assistant-propose", {
      boundary: {
        provider: "unconfigured-remote",
        model: "ignored",
        localVsRemote: "remote",
        retentionTrainingSetting: "unknown",
        userConsentState: "unknown"
      }
    });
    expect(proposed.status).toBe(201);
    const { proposal } = await proposed.json() as { proposal: { id: string; proposalHash: string; status: string; deterministicFallback: boolean; boundary: { provider: string; localVsRemote: string }; response: { suggestedQuestion: { question: string } } } };
    expect(proposal).toMatchObject({
      status: "previewed",
      deterministicFallback: true,
      boundary: { provider: "deterministic_local", localVsRemote: "local" },
      response: { suggestedQuestion: { question: expect.any(String) } }
    });
    expect(repository.listAssistantProposals(caseId)).toHaveLength(1);

    const stale = await post(`/api/assistant/proposals/${proposal.id}/review`, "assistant-stale", {
      caseId, decision: "apply", proposalHash: "stale", rationale: "Try a stale preview"
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "assistant_review_conflict", message: expect.stringContaining("hash is stale") } });

    const versionCount = repository.listVersions(caseId).length;
    const applied = await post(`/api/assistant/proposals/${proposal.id}/review`, "assistant-apply", {
      caseId, decision: "apply", proposalHash: proposal.proposalHash, rationale: "This question addresses a recorded unknown."
    });
    expect(applied.status).toBe(200);
    expect(await applied.json()).toMatchObject({ proposal: { status: "applied", review: { proposalHash: proposal.proposalHash } }, versionId: expect.any(String) });
    expect(repository.listVersions(caseId)).toHaveLength(versionCount + 1);
    expect(repository.getWorld(caseId)?.reinterviewQueue.at(-1)?.question).toBe(proposal.response.suggestedQuestion.question);
    const listed = await fetch(`${baseUrl}/api/cases/${caseId}/assistant/proposals`);
    expect(await listed.json()).toMatchObject({ proposals: [{ id: proposal.id, status: "applied" }] });
    expect(repository.exportCaseArchive(caseId).assistantProposals).toHaveLength(1);
  });

  it("runs typed advanced analyses as non-mutating previews", async () => {
    const created = await post("/api/cases", "analysis-case", { goal: "Test a declared viability guardrail" });
    const { caseId } = await created.json() as { caseId: string };
    const before = repository.getWorld(caseId)!;
    const preview = await post("/api/analysis/preview", "analysis-preview", {
      caseId,
      request: {
        contractVersion: "1.0",
        kernel: "finite_state_viability",
        mode: "robust_nondeterministic",
        horizonSteps: 3,
        initialStateId: "safe",
        states: [{ id: "safe", label: "Inside guardrails" }, { id: "failed", label: "Outside guardrails" }],
        safeStateIds: ["safe"],
        controls: [{ id: "hold", label: "Hold" }],
        transitions: [{ fromStateId: "safe", controlId: "hold", toStateId: "safe" }]
      }
    });
    expect(await preview.json()).toMatchObject({
      caseId,
      committed: false,
      worldVersionId: before.planVersions.at(-1)?.id,
      result: { kernel: "finite_state_viability", status: "completed", initialStateViable: true }
    });
    expect(repository.getWorld(caseId)).toEqual(before);
    expect(repository.listVersions(caseId)).toHaveLength(before.planVersions.length);

    const invalid = await post("/api/analysis/preview", "analysis-invalid", {
      caseId,
      request: {
        contractVersion: "1.0", kernel: "finite_state_viability", mode: "chance_constrained", horizonSteps: 1,
        initialStateId: "safe", states: [{ id: "safe", label: "Safe" }], safeStateIds: ["safe"],
        controls: [{ id: "hold", label: "Hold" }], transitions: [{ fromStateId: "safe", controlId: "hold", toStateId: "safe", probability: 1 }]
      }
    });
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toMatchObject({ error: { code: "analysis_contract_invalid", message: expect.stringContaining("user-confirmed threshold") } });

    const malformed = await post("/api/analysis/preview", "analysis-malformed", {
      caseId,
      request: {
        contractVersion: "1.0",
        kernel: "robust_route_scoring",
        sampleSetId: "declared-set",
        lossSemantics: "higher loss is worse",
        tailAlpha: 0.9,
        ambiguityRadii: [0.1],
        lossLipschitzConstant: 1,
        comparability: {
          sameResolutionRule: true,
          sameHorizon: true,
          sampleUnit: "scenario",
          samplingProcess: "declared paired samples",
          iidLikeDeclared: true,
          radiusRule: "declared sensitivity radius"
        },
        routes: [
          { routeId: "route-a", lossSamples: [] },
          { routeId: "route-b", lossSamples: [] }
        ]
      }
    });
    expect(malformed.status).toBe(422);
    expect(await malformed.json()).toMatchObject({
      error: {
        code: "analysis_contract_invalid",
        message: expect.stringMatching(/^routes\.0\.lossSamples: .+; routes\.1\.lossSamples: /)
      }
    });
  });

  it("runs selected planning methods without mutating a case", async () => {
    const methodRequest = {
      contractVersion: "1.0",
      requestId: "server-method-preview",
      methods: ["goal_regression", "state_reachability"],
      goalRegression: {
        initialFacts: ["ready"],
        goalFacts: ["done"],
        actions: [{
          id: "finish", label: "Finish", preconditions: ["ready"], addEffects: ["done"],
          deleteEffects: [], cost: 2
        }]
      },
      stateReachability: {
        states: ["ready", "done"], initialState: "ready", goalStates: ["done"],
        transitions: [{ id: "finish", label: "Finish", fromState: "ready", toState: "done", cost: 2 }]
      }
    };
    const preview = await post("/api/methods/analyze", "methods-preview", {
      request: methodRequest
    });

    const proposal = await post("/api/methods/tasks/preview", "method-task-preview", {
      request: { request: methodRequest, selectedMethod: "goal_regression" }
    });
    expect(proposal.status).toBe(200);
    expect(await proposal.json()).toMatchObject({
      committed: false,
      selectedMethod: "goal_regression",
      taskCandidates: [{ sourceId: "finish", label: "Finish", declaredCost: 2, dependencyCandidateIds: [] }]
    });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      committed: false,
      result: {
        requestId: "server-method-preview",
        semantics: expect.stringContaining("not probabilities"),
        results: [
          { method: "goal_regression", status: "completed", output: { actionIds: ["finish"], totalCost: 2 } },
          { method: "state_reachability", status: "completed", output: { transitionIds: ["finish"], totalCost: 2 } }
        ]
      }
    });

    const invalid = await post("/api/methods/analyze", "methods-invalid", {
      request: { requestId: "invalid", methods: ["critical_path"] }
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      error: {
        code: "planning_method_contract_invalid",
        message: expect.stringContaining("requires its matching input contract")
      }
    });

    const invalidProposal = await post("/api/methods/tasks/preview", "method-task-invalid", {
      request: { request: methodRequest, selectedMethod: "critical_path" }
    });
    expect(invalidProposal.status).toBe(400);
    expect(await invalidProposal.json()).toMatchObject({ error: { code: "method_task_proposal_invalid" } });
  });

  it("analyzes a complete hierarchical project route tree without persistence", async () => {
    const example = await fetch(`${baseUrl}/api/projects/examples/twenty-projects`);
    expect(example.status).toBe(200);
    expect(await example.json()).toMatchObject({
      contractVersion: "1.0",
      corpusId: "twenty-real-projects-2026-07-18",
      projects: expect.arrayContaining([
        expect.objectContaining({ projectId: "geringer-construction-website-build" }),
        expect.objectContaining({ projectId: "verified-backup-system" })
      ])
    });

    const lifeGoals = await fetch(`${baseUrl}/api/projects/examples/life-goals`);
    expect(lifeGoals.status).toBe(200);
    expect(await lifeGoals.json()).toMatchObject({
      contractVersion: "1.0",
      corpusId: "twenty-long-horizon-life-goals-2026-07-18",
      projects: expect.arrayContaining([
        expect.objectContaining({ projectId: "enduring-partnership-and-family-life", lifeGoalProfile: expect.objectContaining({ horizonYears: 12 }) }),
        expect.objectContaining({ projectId: "integrated-life-portfolio", lifeGoalProfile: expect.objectContaining({ horizonYears: 20 }) })
      ])
    });

    const atomicTasks = Array.from({ length: 10 }, (_, index) => ({
      id: `step-${index + 1}`,
      parentId: "delivery",
      label: `Complete step ${index + 1}`,
      kind: "atomic",
      workstream: "delivery",
      owner: "operator",
      dependencies: index ? [`step-${index}`] : [],
      dependencyGroups: [],
      activeWhen: [],
      estimatedHours: 1,
      deliverable: `artifact ${index + 1}`,
      completionEvidence: [`accepted artifact ${index + 1}`],
      singleOutcome: true,
      independentlyCompletable: true,
      accessRequirementIds: []
    }));
    const request = {
      contractVersion: "1.0",
      corpusId: "server-project-corpus",
      projects: [{
        contractVersion: "1.0",
        projectId: "server-project",
        title: "Server project",
        outcome: "A ten-step project is accepted.",
        currentState: "No step is complete.",
        successCriteria: ["Every artifact is accepted."],
        nonGoals: [], assumptions: [], sourceArtifacts: ["server test fixture"],
        scenarios: [{ id: "base", label: "Base case", weight: 1 }],
        decisions: [{
          id: "route", question: "Which route?", options: [
            { id: "careful", label: "Careful", fixedCost: 10, outcomeByScenario: { base: 90 }, risk: 10, evidenceStrength: 90, reversibility: 80 },
            { id: "rush", label: "Rush", fixedCost: 5, outcomeByScenario: { base: 60 }, risk: 50, evidenceStrength: 40, reversibility: 40 }
          ]
        }],
        accessRequirements: [],
        tasks: [{ id: "delivery", label: "Delivery", kind: "summary", workstream: "delivery", owner: "operator", dependencies: [], dependencyGroups: [], activeWhen: [], completionEvidence: [], accessRequirementIds: [] }, ...atomicTasks],
        decisionRule: { mode: "max_expected_utility", weights: { outcome: 60, cost: 10, time: 10, risk: 10, evidence: 5, reversibility: 5 }, costScale: 100, timeScaleHours: 20 },
        atomicHourLimit: 2, minimumAtomicTasks: 10, maxRouteCombinations: 10
      }]
    };
    const preview = await post("/api/projects/analyze", "project-corpus-preview", { request });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      committed: false,
      corpusId: "server-project-corpus",
      summary: { projects: 1, completed: 1, routeCombinations: 2 },
      projects: [{ projectId: "server-project", selectedRouteId: "route=careful", declaredAtomicTaskCount: 10 }]
    });

    const prunedRequest = structuredClone(request) as any;
    prunedRequest.corpusId = "server-project-constraint-pruned";
    prunedRequest.projects[0].maxRouteCombinations = 1;
    prunedRequest.projects[0].routeSearch = { strategy: "constraint_pruned", maxExpandedNodes: 20 };
    prunedRequest.projects[0].decisions[0].options[1].feasible = false;
    prunedRequest.projects[0].decisions[0].options[1].blockers = ["Rush authority denied."];
    const prunedPreview = await post("/api/projects/analyze", "project-corpus-pruned-preview", { request: prunedRequest });
    expect(prunedPreview.status).toBe(200);
    expect(await prunedPreview.json()).toMatchObject({
      committed: false,
      corpusId: "server-project-constraint-pruned",
      projects: [{
        status: "completed",
        selectedRouteId: "route=careful",
        routeSearch: {
          strategy: "constraint_pruned",
          guarantee: "global_over_declared_routes",
          evaluatedRouteCount: 1,
          prunedRouteCount: 1,
          coverageFraction: 1
        }
      }]
    });

    const compact = await post("/api/projects/analyze", "project-corpus-compact", { request, detail: "compact" });
    expect(compact.status).toBe(200);
    expect(await compact.json()).toMatchObject({
      detail: "compact",
      projects: [{
        projectId: "server-project",
        selectedRouteId: "route=careful",
        omittedDetail: { routes: 2, workBreakdownTasks: 11, hint: expect.any(String) }
      }]
    });

    const candidate = structuredClone(request);
    candidate.corpusId = "server-project-candidate";
    (candidate as any).projects[0].tasks.find((task: { id: string }) => task.id === "step-1").estimatedHours = 1.5;
    const revision = await post("/api/projects/revisions/preview", "project-revision-preview", {
      request: { contractVersion: "1.0", baseline: request, candidate }
    });
    expect(revision.status).toBe(200);
    expect(await revision.json()).toMatchObject({
      committed: false,
      changed: true,
      impacts: [{
        projectId: "server-project",
        sourceTasks: { updatedIds: ["step-1"] },
        criticalPath: { hoursDelta: 0.5 }
      }]
    });

    const invalid = await post("/api/projects/analyze", "project-corpus-invalid", { request: {} });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "project_corpus_contract_invalid" } });

    const invalidRevision = await post("/api/projects/revisions/preview", "project-revision-invalid", { request: {} });
    expect(invalidRevision.status).toBe(400);
    expect(await invalidRevision.json()).toMatchObject({ error: { code: "project_revision_contract_invalid" } });
  });

  it("previews project artifacts without mutating a case or hiding completed checklist rows", async () => {
    const response = await post("/api/projects/artifacts/preview", "project-artifact-preview", {
      request: {
        artifactId: "launch-checklist",
        fileName: "launch.md",
        format: "markdown",
        content: "# Build\n- [ ] Obtain hosting access\n- [x] Approve wireframes"
      }
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      committed: false,
      taskCandidates: [
        { label: "Obtain hosting access", selectedByDefault: true, gateHints: ["access"] },
        { label: "Approve wireframes", selectedByDefault: false, gateHints: ["approval"] }
      ],
      proposalHash: expect.stringMatching(/^[a-f0-9]{64}$/)
    });
    expect(repository.listCases()).toHaveLength(0);

    const invalid = await post("/api/projects/artifacts/preview", "project-artifact-invalid", { request: { content: "task" } });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "project_artifact_contract_invalid" } });
  });

  it("previews and explicitly approves one project into executable case state", async () => {
    const created = await post("/api/cases", "project-integration-case", { goal: "Make the deck safely movable" });
    const { caseId } = await created.json() as { caseId: string };
    const example = await fetch(`${baseUrl}/api/projects/examples/twenty-projects`);
    const request = await example.json();
    const projectId = "third-space-deck-mobility";

    const previewResponse = await post(`/api/cases/${caseId}/projects/preview`, "project-integration-preview", {
      request,
      projectId
    });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { previewHash: string; effects: Record<string, unknown> };
    expect(preview).toMatchObject({
      effects: {
        executableTasks: 19,
        blockedTasks: 1,
        decisionRecords: 2,
        replacesPriorProjectLayer: false,
        policyContextChanged: true,
        invalidatedRouteAssessmentIds: [expect.any(String)],
        changes: expect.arrayContaining([expect.objectContaining({ entityType: "task", addedIds: expect.any(Array) })])
      }
    });

    const approval = await post(`/api/cases/${caseId}/projects/approve`, "project-integration-approve", {
      request,
      projectId,
      previewHash: preview.previewHash
    });
    expect(approval.status).toBe(200);
    const approved = await approval.json() as { committed: boolean; world: { tasks: Array<{ id: string; activationGates?: Array<{ id: string; requiredEvidence: string[]; status: string }> }>; decisions: Array<{ id: string }>; computationRuns: Array<{ methodUsed: string }> } };
    expect(approved.committed).toBe(true);
    expect(approved.world.tasks.filter((task) => task.id.startsWith(`project:${projectId}:task:`))).toHaveLength(19);
    expect(approved.world.decisions.filter((decision) => decision.id.startsWith(`project:${projectId}:decision:`))).toHaveLength(2);
    expect(approved.world.computationRuns.at(-1)?.methodUsed).toBe("bounded_exhaustive_project_route_analysis");
    expect(repository.listVersions(caseId).at(-1)?.changeSummary).toContain(projectId);

    const gatedTask = approved.world.tasks.find((task) => task.activationGates?.some((gate) => gate.status === "pending"))!;
    const gate = gatedTask.activationGates![0];
    const evidenceResponse = await post("/api/evidence", "project-gate-evidence", {
      caseId,
      evidence: {
        sourceType: "file_upload", sourceRecordId: "project-gate-proof", observation: "The external authority supplied the required approval record.",
        observedAt: new Date().toISOString(), provenance: ["reviewed approval artifact"], affectedVariables: ["project gate"], affectedRoutes: [],
        descriptiveStrength: "strong", direction: "positive", reliability: "high", freshness: "fresh", dependencyLinks: [], duplicateEvidenceLinks: []
      }
    });
    const evidenceProposal = await evidenceResponse.json() as { proposal: { id: string } };
    expect((await post(`/api/evidence/${evidenceProposal.proposal.id}/review`, "project-gate-evidence-review", { decision: "accept_no_change", rationale: "The artifact is authentic and satisfies the declared gate requirement." })).status).toBe(200);
    const evidenceId = repository.getWorld(caseId)!.evidence.at(-1)!.id;
    const gateResolution = await post(`/api/tasks/${encodeURIComponent(gatedTask.id)}/gates/${encodeURIComponent(gate.id)}/resolve`, "project-gate-resolve", {
      caseId,
      rationale: "Every gate requirement is mapped to the reviewed approval artifact.",
      evidenceClaims: gate.requiredEvidence.map((requirement) => ({ requirement, evidenceId }))
    });
    expect(gateResolution.status).toBe(200);
    expect(await gateResolution.json()).toMatchObject({ task: { id: gatedTask.id, activationGates: [expect.objectContaining({ id: gate.id, status: "satisfied" })] } });

    const stale = await post(`/api/cases/${caseId}/projects/approve`, "project-integration-stale", {
      request,
      projectId,
      previewHash: preview.previewHash
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "project_integration_approval_conflict", message: expect.stringContaining("stale") }
    });
  });

  it("creates, previews, approves, monitors, restores, and deletes a real cross-case portfolio", async () => {
    const firstResponse = await post("/api/cases", "portfolio-case-first", { goal: "Protect financial runway", template: "business_launch" });
    const secondResponse = await post("/api/cases", "portfolio-case-second", { goal: "Build a durable acquisition skill", template: "skill_acquisition" });
    const first = await firstResponse.json() as { caseId: string; world: ReturnType<PlanningRepository["getWorld"]> & object };
    const second = await secondResponse.json() as { caseId: string; world: ReturnType<PlanningRepository["getWorld"]> & object };
    const request = {
      portfolioId: "portfolio-api-test",
      name: "Runway and capability",
      outcome: "Advance both cases inside protected focus capacity.",
      periods: 2,
      periodLabel: "week",
      resources: [{ id: "time", label: "Focus time", unit: "hours", kind: "renewable", capacity: 10, protectedReserve: 2 }],
      scenarios: [{ id: "base", label: "Declared operating conditions", weight: 1 }],
      cases: [
        {
          caseId: first.caseId, label: "Runway", category: "floor", required: true,
          routes: [{ id: first.world.routes[0].id, label: first.world.routes[0].pathNarrative, scenarioUtility: { base: 80 }, resourceDemandByPeriod: { time: { "1": 2, "2": 2 } } }]
        },
        {
          caseId: second.caseId, label: "Capability", category: "growth", required: false,
          routes: [{ id: second.world.routes[0].id, label: second.world.routes[0].pathNarrative, scenarioUtility: { base: 70 }, resourceDemandByPeriod: { time: { "1": 3, "2": 3 } } }]
        }
      ],
      diversityFloors: { floor: 1 },
      decisionRule: { mode: "max_weighted_utility", minimumSelectedCases: 1, maximumSelectedCases: 2 }
    };

    const previewResponse = await post("/api/portfolios/preview", "portfolio-preview", { request });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { committed: boolean; previewHash: string; analysis: { selected: { selections: Record<string, string> } } };
    expect(preview).toMatchObject({ committed: false, analysis: { status: "completed" } });
    expect(repository.listPortfolios()).toEqual([]);

    const draftResponse = await post("/api/portfolios/drafts", "portfolio-draft", { request });
    expect(draftResponse.status).toBe(201);
    expect(await draftResponse.json()).toMatchObject({ committed: true, portfolio: { status: "draft" } });

    const approvalResponse = await post(`/api/portfolios/${request.portfolioId}/approve`, "portfolio-approve", {
      request,
      previewHash: preview.previewHash,
      changeSummary: "Approve the initial two-case focus set."
    });
    expect(approvalResponse.status).toBe(200);
    const approval = await approvalResponse.json() as { version: { id: string }; inspection: { status: string; calendar: unknown[]; nextActions: unknown[] } };
    expect(approval.inspection).toMatchObject({ status: "approved", calendar: expect.any(Array), nextActions: expect.any(Array) });
    expect(approval.inspection.calendar).toHaveLength(4);

    const listed = await fetch(`${baseUrl}/api/portfolios`);
    expect(await listed.json()).toMatchObject({ portfolios: [{ id: request.portfolioId, status: "approved", memberCount: 2 }] });
    const blockedDelete = await mutate("DELETE", `/api/cases/${first.caseId}`, "portfolio-member-delete", { confirmCaseId: first.caseId, confirmation: "DELETE" });
    expect(blockedDelete.status).toBe(409);
    expect(await blockedDelete.json()).toMatchObject({ error: { code: "portfolio_membership_conflict" } });

    repository.commitWorld({
      ...first.world,
      currentReality: { ...first.world.currentReality, baselineState: `${first.world.currentReality.baselineState} Capacity changed.` }
    }, { actorId: "test-user", actorType: "user", source: "api-test" }, "approved_replan", "Update current capacity.");
    const stale = await fetch(`${baseUrl}/api/portfolios/${request.portfolioId}`);
    expect(await stale.json()).toMatchObject({ status: "stale", changedCases: [{ caseId: first.caseId }] });

    const restore = await post(`/api/portfolios/${request.portfolioId}/versions/${approval.version.id}/restore`, "portfolio-restore", {});
    expect(restore.status).toBe(200);
    expect(await restore.json()).toMatchObject({ restoredAs: "draft", portfolio: { status: "draft" } });
    const deletion = await mutate("DELETE", `/api/portfolios/${request.portfolioId}`, "portfolio-delete", { confirmPortfolioId: request.portfolioId, confirmation: "DELETE" });
    expect(deletion.status).toBe(200);
    expect(await deletion.json()).toMatchObject({ deletedPortfolios: 1, deletedMembers: 2, deletedVersions: 1 });
  });

  it("previews the debt payoff pack without mutating the case", async () => {
    const created = await post("/api/cases", "debt-pack-case", { goal: "Pay off my debt in a year" });
    const { caseId } = await created.json() as { caseId: string };
    const versionsBefore = repository.listVersions(caseId).length;
    const preview = await post("/api/domain-packs/debt-payoff/preview", "debt-pack-preview", {
      caseId,
      request: {
        startMonth: "2026-08",
        accounts: [{
          id: "card",
          name: "Card",
          balance: 1200,
          annualPercentageRate: 0,
          minimumPayment: 100,
          status: "current",
          rateType: "fixed",
          provenance: ["statement"]
        }],
        monthlyDebtBudget: 100,
        currentEmergencyBuffer: 500,
        targetEmergencyBuffer: 500,
        incomeStability: "stable",
        assumptions: ["No new charges."]
      }
    });

    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      committed: false,
      result: {
        semantics: expect.stringContaining("no probability"),
        projections: expect.arrayContaining([expect.objectContaining({ strategy: "avalanche", payoffMonths: 12 })]),
        actions: expect.arrayContaining([expect.objectContaining({ id: "debt.verify" })])
      }
    });
    expect(repository.listVersions(caseId)).toHaveLength(versionsBefore);

    const invalid = await post("/api/domain-packs/debt-payoff/preview", "debt-pack-invalid", {
      caseId,
      request: { accounts: [] }
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: { code: "debt_payoff_contract_invalid" } });
  });

  it("previews and approves one exact debt strategy into versioned case execution", async () => {
    const created = await post("/api/cases", "debt-approval-case", { goal: "Pay off my debt safely", template: "debt_payoff" });
    const { caseId } = await created.json() as { caseId: string };
    const request = {
      contractVersion: "1.0",
      request: {
        startMonth: "2026-08",
        accounts: [{
          id: "card",
          name: "Card",
          balance: 1200,
          annualPercentageRate: 0,
          minimumPayment: 100,
          status: "current",
          rateType: "fixed",
          provenance: ["statement"]
        }],
        monthlyDebtBudget: 100,
        currentEmergencyBuffer: 500,
        targetEmergencyBuffer: 500,
        incomeStability: "stable",
        assumptions: ["No new charges."]
      },
      selectedStrategy: "avalanche",
      rationale: "Use the lowest modeled interest route under the confirmed statement inputs."
    };
    const versionsBefore = repository.listVersions(caseId).length;
    const previewResponse = await post(`/api/cases/${caseId}/domain-packs/debt-payoff/approval-preview`, "debt-approval-preview", { request });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as { previewHash: string };
    expect(preview).toMatchObject({ committed: false, selectedStrategy: "avalanche", effects: { executableTasks: 8, monitoringChecks: 6 } });
    expect(repository.listVersions(caseId)).toHaveLength(versionsBefore);

    const approval = await post(`/api/cases/${caseId}/domain-packs/debt-payoff/approve`, "debt-approval-commit", { request, previewHash: preview.previewHash });
    expect(approval.status).toBe(200);
    expect(await approval.json()).toMatchObject({
      committed: true,
      selectedStrategy: "avalanche",
      world: {
        routes: expect.arrayContaining([expect.objectContaining({ id: "domain:debt-payoff:route:avalanche" })]),
        tasks: expect.arrayContaining([expect.objectContaining({ id: "domain:debt-payoff:task:debt.verify" })])
      }
    });
    expect(repository.listVersions(caseId)).toHaveLength(versionsBefore + 1);

    const stale = await post(`/api/cases/${caseId}/domain-packs/debt-payoff/approve`, "debt-approval-stale", {
      request: { ...request, rationale: "Changed after preview." },
      previewHash: preview.previewHash
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "debt_payoff_approval_conflict" } });
  });

  it("versions task transitions and refuses evidence-free completion", async () => {
    const created = await post("/api/cases", "task-case", { goal: "Complete a bounded validation task" });
    const { caseId } = (await created.json()) as { caseId: string };
    const taskId = repository.getWorld(caseId)!.tasks[0].id;
    const started = await post(`/api/tasks/${taskId}/status`, "task-start", {
      caseId,
      status: "in_progress",
      rationale: "The user started the first reversible test."
    });
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ task: { id: taskId, execution: { status: "in_progress" } } });
    expect(repository.listVersions(caseId)).toHaveLength(2);

    const completed = await post(`/api/tasks/${taskId}/status`, "task-complete", {
      caseId,
      status: "completed",
      rationale: "Clicked complete without evidence."
    });
    expect(completed.status).toBe(422);
    expect(await completed.json()).toMatchObject({ error: { code: "invalid_task_transition" } });
    expect(repository.getWorld(caseId)!.tasks[0].execution?.status).toBe("in_progress");
    expect(repository.listVersions(caseId)).toHaveLength(2);
  });

  it("records an approved decision as a new plan version", async () => {
    const created = await post("/api/cases", "decision-case", { goal: "Choose a validation route" });
    const { caseId } = (await created.json()) as { caseId: string };
    const response = await post("/api/decisions", "decision-record", {
      caseId,
      decision: {
        decisionPoint: "Which route should begin first?",
        options: ["Direct outreach", "Partner referral"],
        chosenOption: "Direct outreach",
        rationale: "It is faster to reverse and produces direct willingness-to-pay evidence.",
        assumptions: ["Warm prospects remain reachable."],
        reversibility: "easy"
      }
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      decision: {
        chosenOption: "Direct outreach",
        rejectedOptions: ["Partner referral"],
        approvalState: "approved"
      }
    });
    expect(repository.getWorld(caseId)!.decisions).toHaveLength(1);
    expect(repository.listVersions(caseId)).toHaveLength(2);
  });

  it("versions the complete monitoring-check lifecycle and preserves idempotency", async () => {
    const created = await post("/api/cases", "monitoring-case", { goal: "Watch delivery risk explicitly" });
    const { caseId } = (await created.json()) as { caseId: string };
    const initial = repository.getWorld(caseId)!;
    const routeId = initial.routes[0].id;
    const taskId = initial.tasks[0].id;
    const createBody = {
      caseId,
      check: {
        kind: "tripwire",
        label: "Delivery capacity",
        condition: "Available hours fall below the committed delivery load",
        dueAt: "2099-07-18T12:00:00.000Z",
        routeIds: [routeId],
        taskIds: [taskId]
      }
    };
    const first = await post("/api/monitoring/checks", "monitoring-create", createBody);
    const replay = await post("/api/monitoring/checks", "monitoring-create", createBody);
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    const createdCheck = (await first.json()) as { check: { id: string }; versionId: string };
    expect(await replay.json()).toMatchObject({ check: { id: createdCheck.check.id }, versionId: createdCheck.versionId });
    expect(repository.listVersions(caseId)).toHaveLength(2);

    const updated = await mutate("PATCH", `/api/monitoring/checks/${createdCheck.check.id}`, "monitoring-update", {
      caseId,
      check: {
        kind: "stop_loss",
        label: "Delivery capacity",
        condition: "Pause intake when confirmed work exceeds available delivery hours",
        dueAt: "2099-07-18T12:00:00.000Z",
        routeIds: [routeId],
        taskIds: [taskId]
      }
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ check: { kind: "stop_loss", status: "watching" } });

    const beforeEvaluation = repository.getWorld(caseId)!;
    repository.commitWorld(
      {
        ...beforeEvaluation,
        monitoring: {
          ...beforeEvaluation.monitoring,
          checks: beforeEvaluation.monitoring.checks.map((check) =>
            check.id === createdCheck.check.id
              ? { ...check, dueAt: "2000-01-01T00:00:00.000Z", status: "watching" as const }
              : check
          )
        }
      },
      { actorId: "test-user", actorType: "user", source: "api-test fixture" },
      "manual_edit",
      "Moved the monitoring due date into the past for evaluation coverage."
    );
    const evaluated = await post("/api/monitoring/evaluate", "monitoring-evaluate", { caseId });
    expect(evaluated.status).toBe(200);
    expect(await evaluated.json()).toMatchObject({ committed: true, changedIds: [createdCheck.check.id] });
    expect(
      repository.getWorld(caseId)!.monitoring.checks.find((check) => check.id === createdCheck.check.id)?.status
    ).toBe("overdue");

    const transitioned = await post(
      `/api/monitoring/checks/${createdCheck.check.id}/transition`,
      "monitoring-transition",
      { caseId, status: "triggered", rationale: "Confirmed work now exceeds the delivery calendar.", evidenceIds: [] }
    );
    expect(transitioned.status).toBe(200);
    expect(await transitioned.json()).toMatchObject({ check: { status: "triggered" } });

    const removed = await mutate(
      "DELETE",
      `/api/monitoring/checks/${createdCheck.check.id}`,
      "monitoring-delete",
      { caseId }
    );
    expect(removed.status).toBe(200);
    expect(await removed.json()).toMatchObject({ deletedCheckId: createdCheck.check.id });
    expect(repository.getWorld(caseId)!.monitoring.checks.some((check) => check.id === createdCheck.check.id)).toBe(false);
    expect(repository.getWorld(caseId)!.monitoring.stopLosses).not.toContain(
      "Pause intake when confirmed work exceeds available delivery hours"
    );
  });

  it("previews an exact reinterview response, rejects stale approval, and preserves terminal history", async () => {
    const created = await post("/api/cases", "reinterview-case", { goal: "Refresh assumptions without hidden replanning" });
    const { caseId } = (await created.json()) as { caseId: string };
    const promptResponse = await post("/api/reinterview/prompts", "reinterview-create", {
      caseId,
      prompt: {
        question: "How many delivery hours were required?",
        reason: "The capacity assumption is still unverified.",
        affectedUncertainty: "service hours per delivery",
        expectedDecisionImpact: "high",
        urgency: "high",
        answerType: "text"
      }
    });
    expect(promptResponse.status).toBe(201);
    const prompt = (await promptResponse.json()) as { prompt: { id: string } };
    const responseBody = {
      caseId,
      answer: "Six hours",
      rationale: "Measured from the reviewed delivery log.",
      approve: false
    };
    const previewResponse = await post(
      `/api/reinterview/prompts/${prompt.prompt.id}/respond`,
      "reinterview-preview",
      responseBody
    );
    expect(previewResponse.status).toBe(200);
    const previewBody = (await previewResponse.json()) as { preview: { previewHash: string } };
    expect(previewBody).toMatchObject({
      committed: false,
      proposedChangesRequireApproval: true,
      preview: { changesForecastState: false, changesProbabilityState: false }
    });

    const intervening = repository.getWorld(caseId)!;
    repository.commitWorld(
      {
        ...intervening,
        currentReality: {
          ...intervening.currentReality,
          knownFacts: [...intervening.currentReality.knownFacts, "An intervening fact changed the current version."]
        }
      },
      { actorId: "test-user", actorType: "user", source: "api-test fixture" },
      "manual_edit",
      "Added an intervening fact for stale-preview coverage."
    );
    const stale = await post(`/api/reinterview/prompts/${prompt.prompt.id}/respond`, "reinterview-stale", {
      ...responseBody,
      approve: true,
      previewHash: previewBody.preview.previewHash
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: "reinterview_preview_mismatch" } });

    const currentPreviewResponse = await post(
      `/api/reinterview/prompts/${prompt.prompt.id}/respond`,
      "reinterview-preview-current",
      responseBody
    );
    const currentPreview = (await currentPreviewResponse.json()) as { preview: { previewHash: string } };
    const versionsBeforeApproval = repository.listVersions(caseId).length;
    const approved = await post(`/api/reinterview/prompts/${prompt.prompt.id}/respond`, "reinterview-approve", {
      ...responseBody,
      approve: true,
      previewHash: currentPreview.preview.previewHash
    });
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({ committed: true, prompt: { status: "answered", response: { answer: "Six hours" } } });
    expect(repository.listVersions(caseId)).toHaveLength(versionsBeforeApproval + 1);
    expect(repository.getWorld(caseId)!.currentReality.knownFacts).toContain(
      "How many delivery hours were required? — Six hours"
    );

    const second = await post("/api/reinterview/prompts", "reinterview-create-dismiss", {
      caseId,
      prompt: {
        question: "Is the retired route still relevant?",
        reason: "The queued uncertainty may be stale.",
        affectedUncertainty: "route scope",
        expectedDecisionImpact: "low",
        urgency: "low",
        answerType: "text"
      }
    });
    const secondPrompt = (await second.json()) as { prompt: { id: string } };
    const dismissed = await post(
      `/api/reinterview/prompts/${secondPrompt.prompt.id}/dismiss`,
      "reinterview-dismiss",
      { caseId, rationale: "The route was retired after the decision review." }
    );
    expect(dismissed.status).toBe(200);
    expect(await dismissed.json()).toMatchObject({ prompt: { status: "dismissed", dismissal: { rationale: "The route was retired after the decision review." } } });
    expect(repository.getWorld(caseId)!.reinterviewQueue).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: prompt.prompt.id, status: "answered" }),
        expect.objectContaining({ id: secondPrompt.prompt.id, status: "dismissed" })
      ])
    );
  });
});
