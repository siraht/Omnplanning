import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type EngineGateway } from "../src/server.js";
import { PlanningRepository } from "../src/storage/repository.js";

const request = JSON.parse(readFileSync("examples/isa/authoring-website-launch.json", "utf8"));
const engine: EngineGateway = {
  async ping() { return { id: "ping", schemaVersion: 1, result: { ok: true } }; },
  async request() { return { id: "request", schemaVersion: 1, result: {} }; }
};

describe("ideal-state HTTP lifecycle", () => {
  let repository: PlanningRepository;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    repository = new PlanningRepository(":memory:");
    server = createApp({ repository, engine }).listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    repository.close();
  });

  const headers = (key: string) => ({
    "content-type": "application/json",
    "idempotency-key": key,
    "x-actor-id": "api-operator",
    "x-actor-type": "user",
    "x-actor-source": "ISA API acceptance test"
  });

  it("previews without writes and completes an idempotent candidate approval lifecycle", async () => {
    const preview = await fetch(`${baseUrl}/api/ideal-states/preview`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request })
    });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({ committed: false, approvable: true });
    expect(repository.db.prepare("SELECT COUNT(*) AS count FROM isa_artifacts").get()).toEqual({ count: 0 });

    const create = () => fetch(`${baseUrl}/api/ideal-states`, {
      method: "POST", headers: headers("create-website-isa"), body: JSON.stringify({ request })
    });
    const createdResponse = await create();
    expect(createdResponse.status).toBe(201);
    const created = await createdResponse.json() as any;
    const replay = await create();
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(created);

    const revisionId = created.candidate.envelope.candidateRevisionId;
    const artifactId = created.candidate.bundle.artifact.id;
    expect(await (await fetch(`${baseUrl}/api/ideal-state-candidates/${revisionId}/audit`)).json()).toMatchObject({ coverage: expect.any(Object) });
    expect(await (await fetch(`${baseUrl}/api/ideal-state-candidates/${revisionId}/diff`)).json()).toMatchObject({ base: null });
    const approve = await fetch(`${baseUrl}/api/ideal-state-candidates/${revisionId}/approve`, {
      method: "POST", headers: headers("approve-website-isa"),
      body: JSON.stringify({ approvalHash: created.candidate.approvalHash, approvedAt: "2026-07-23T21:01:00.000Z" })
    });
    expect(approve.status).toBe(200);
    expect(await approve.json()).toMatchObject({ candidate: { status: "approved", approvedVersion: 1 } });
    const criteriaPage = await fetch(`${baseUrl}/api/ideal-states/${artifactId}/criteria?limit=2`);
    expect(criteriaPage.status).toBe(200);
    expect(criteriaPage.headers.get("etag")).toContain(created.candidate.bundle.artifact.semanticRootHash);
    const criteriaBody = await criteriaPage.json() as any;
    expect(criteriaBody).toMatchObject({ page: { returned: expect.any(Number), hasMore: expect.any(Boolean) }, boundary: expect.stringMatching(/does not imply/) });
    expect(criteriaBody.items.length).toBeGreaterThan(0);
    expect(await (await fetch(`${baseUrl}/api/ideal-states/${artifactId}/criteria/${criteriaBody.items[0].criterionId}`)).json()).toMatchObject({ criterion: { entityId: criteriaBody.items[0].criterionId } });
    const criterionId = created.candidate.bundle.criteria.find(
      (criterion: any) => criterion.content.atomicity.mode === "leaf"
    ).entityId;
    const purposeResponse = await fetch(`${baseUrl}/api/ideal-states/${artifactId}/analysis-purposes/preview`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        request: {
          criterionIds: [criterionId],
          analysisKind: "forecast",
          capabilityId: "financial_runway",
          querySemantics: "passive_forecast",
          createdAt: "2026-07-23T21:02:00.000Z",
          expiresAt: "2026-07-24T21:02:00.000Z",
          informationCutoff: "2026-07-23T21:00:00.000Z",
          reviewedBy: "api-operator",
          reviewedAt: "2026-07-23T21:01:30.000Z",
          actionAuthority: "not_requested",
          prohibitedUses: [
            "Do not interpret a passive forecast as an intervention effect.",
            "Do not close the linked ideal-state criterion from this forecast."
          ],
          reconciliationToken: "reconcile:website-launch:v1:forecast"
        }
      })
    });
    expect(purposeResponse.status).toBe(200);
    expect(await purposeResponse.json()).toMatchObject({
      committed: false,
      slice: {
        source: { artifactId, artifactVersion: 1 },
        purpose: { analysisKind: "forecast" },
        disclosureManifest: { reviewState: "human_approved" }
      },
      disclosure: { selectedCriterionCount: 1 },
      machineValidatedClaims: expect.arrayContaining(["recipient capability binding"]),
      humanAttestedClaims: expect.arrayContaining(["criterion relevance to the requested analysis"])
    });
    expect(await (await fetch(`${baseUrl}/api/ideal-states/${artifactId}/analysis-receipts`)).json())
      .toEqual({ artifactId, receipts: [] });
    const portable = await fetch(`${baseUrl}/api/ideal-states/${artifactId}/export?profile=portable&format=markdown&freshnessCutoff=2026-07-23T21:01:00.000Z`);
    expect(portable.headers.get("content-type")).toContain("text/markdown");
    const markdown = await portable.text();
    const imported = await fetch(`${baseUrl}/api/ideal-states/import-preview`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown })
    });
    expect(await imported.json()).toMatchObject({ committed: false, replacementEligible: true, bundle: { artifact: { id: artifactId } } });
  });

  it("rejects an approval hash that does not bind the candidate", async () => {
    const created = await (await fetch(`${baseUrl}/api/ideal-states`, {
      method: "POST", headers: headers("create-for-invalid-approval"), body: JSON.stringify({ request })
    })).json() as any;
    const response = await fetch(`${baseUrl}/api/ideal-state-candidates/${created.candidate.envelope.candidateRevisionId}/approve`, {
      method: "POST", headers: headers("invalid-approval"),
      body: JSON.stringify({ approvalHash: "isa-approval-v1:" + "0".repeat(64), approvedAt: "2026-07-23T21:01:00.000Z" })
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "isa_integrity_error" } });
  });

  it("serves versioned patterns only as non-persistent proposals", async () => {
    const listed = await fetch(`${baseUrl}/api/ideal-state-patterns`);
    expect(await listed.json()).toMatchObject({ contractVersion: "isa-patterns/1", patterns: expect.arrayContaining([expect.objectContaining({ id: "website-launch" })]) });
    const proposed = await fetch(`${baseUrl}/api/ideal-state-patterns/website-launch/preview`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ artifactId: "isa_example" })
    });
    expect(await proposed.json()).toMatchObject({ committed: false, proposal: { lifecycle: "review_needed", artifactId: "isa_example" } });
    expect(repository.db.prepare("SELECT COUNT(*) AS count FROM isa_artifacts").get()).toEqual({ count: 0 });
  });

  it("runs, inspects, and exactly retries a persisted ISA batch job", async () => {
    const created = await (await fetch(`${baseUrl}/api/ideal-states`, {
      method: "POST", headers: headers("create-for-job"), body: JSON.stringify({ request })
    })).json() as any;
    const submitted = await fetch(`${baseUrl}/api/ideal-state-jobs`, {
      method: "POST", headers: headers("submit-audit-job"), body: JSON.stringify({
        operation: "audit", input: { candidateRevisionId: created.candidate.envelope.candidateRevisionId },
        budget: { maxOutputBytes: 1_000_000 }
      })
    });
    expect(submitted.status).toBe(202);
    const first = (await submitted.json() as any).job;
    let shown: any;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      shown = await (await fetch(`${baseUrl}/api/ideal-state-jobs/${first.id}`)).json();
      if (["completed", "partial", "failed"].includes(shown.job.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(shown).toMatchObject({ job: { status: "completed", inputHash: first.inputHash, output: { semanticRootHash: created.candidate.bundle.artifact.semanticRootHash } } });

    const retried = await fetch(`${baseUrl}/api/ideal-state-jobs/${first.id}/retry`, {
      method: "POST", headers: headers("retry-audit-job"), body: "{}"
    });
    expect(retried.status).toBe(202);
    const retryBody = await retried.json() as any;
    expect(retryBody).toMatchObject({ committed: true, job: { status: "running", parentJobId: first.id, inputHash: first.inputHash } });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const retryStatus = await (await fetch(`${baseUrl}/api/ideal-state-jobs/${retryBody.job.id}`)).json() as any;
      if (retryStatus.job.status === "completed") break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect((await (await fetch(`${baseUrl}/api/ideal-state-jobs/${retryBody.job.id}`)).json() as any).job.status).toBe("completed");
  });

  it("serves non-mutating longitudinal and direction-health projections with honest boundaries", async () => {
    const longitudinal = await fetch(`${baseUrl}/api/ideal-state-health/longitudinal`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        evaluatedAt: "2026-07-23T12:00:00.000Z",
        monitors: [{
          monitorId: "consent-monitor", criterionId: "consent", artifactId: "isa-example", criterionRole: "authority",
          reviewIntervalSeconds: 3600, maximumDetectionLatencySeconds: 300, observationCoverage: "unknown"
        }]
      })
    });
    expect(longitudinal.status).toBe(200);
    expect(await longitudinal.json()).toMatchObject({ unobservedCriterionIds: ["consent"], awarenessBoundary: expect.stringMatching(/cannot detect/) });

    const directions = await fetch(`${baseUrl}/api/ideal-state-health/directions`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([{
        artifactId: "life", scopeType: "life_direction", title: "Life direction", allocationState: "unknown",
        criterionStates: [{ criterionId: "health", tier: "required", role: "guardrail", state: "not_evaluated" }]
      }])
    });
    expect(directions.status).toBe(200);
    expect(await directions.json()).toMatchObject({ overallPercentage: null, protectedAtRisk: [{ artifactId: "life", criterionId: "health" }] });
  });
});
