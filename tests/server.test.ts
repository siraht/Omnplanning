import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { createApp, type EngineGateway } from "../src/server.js";
import { PlanningRepository } from "../src/storage/repository.js";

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

describe("API mutation integrity", () => {
  let repository: PlanningRepository;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    repository = new PlanningRepository(":memory:");
    server = createApp({ repository, engine: new FakeEngine() }).listen(0);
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

  it("requires explicit actor and idempotency metadata", async () => {
    const response = await fetch(`${baseUrl}/api/cases`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ goal: "Launch a service business" })
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "mutation_metadata_required" } });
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

  it("reports placeholders as unavailable instead of returning synthetic success", async () => {
    for (const [path, capability] of [
      ["/api/interview/start", "adaptive_interview"],
      ["/api/simulate", "planning_monte_carlo"],
      ["/api/solve", "constraint_solver"],
      ["/api/replan", "versioned_replanning"]
    ]) {
      const response = await post(path, `unavailable:${capability}`, {});
      expect(response.status).toBe(501);
      expect(await response.json()).toMatchObject({
        error: { code: "capability_unavailable", capability }
      });
    }
  });

  it("records evidence proposals once without changing model state", async () => {
    const created = await post("/api/cases", "create-3", { goal: "Launch a service business" });
    const { caseId } = (await created.json()) as { caseId: string };
    const evidence = {
      caseId,
      evidence: {
        observation: "Three prospects agreed to interviews",
        source: "user note",
        provenance: ["manual entry"]
      }
    };
    const first = await post("/api/evidence", "evidence-1", evidence);
    const second = await post("/api/evidence", "evidence-1", evidence);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(await second.json()).toMatchObject({ modelStateChanged: false, status: "review_needed" });
    expect(repository.listLedger(caseId).filter((entry) => entry.eventType === "evidence_recorded")).toHaveLength(1);
    expect(repository.getWorld(caseId)?.evidence).toHaveLength(0);
  });
});
