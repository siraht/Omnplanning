import express, { type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { validatePlanningWorld } from "./domain/validation.js";
import { EngineClient } from "./engine/client.js";
import { runComputationEnsemble } from "./computation/ensemble.js";
import { dossierMarkdown, flatTaskList } from "./export/exporters.js";
import { PlanningRepository } from "./storage/repository.js";
import { seedWorldFromTemplate, type TemplateId } from "./templates/templates.js";

const app = express();
app.use(express.json({ limit: "5mb" }));

const repo = new PlanningRepository(process.env.OMNPLANNING_DB ?? ".omnplanning/omnplanning-v2.db");
const engine = new EngineClient();
const activeStreams = new Map<string, { cancelled: boolean }>();

function actorSource(request: Request): Record<string, unknown> {
  return {
    actorId: String(request.header("x-actor-id") ?? request.body?.actorSource?.actorId ?? "local-user"),
    actorType: String(request.header("x-actor-type") ?? request.body?.actorSource?.actorType ?? "user"),
    source: String(request.header("x-actor-source") ?? request.body?.actorSource?.source ?? "api")
  };
}

function requireMutationMetadata(request: Request, response: Response): boolean {
  const idempotencyKey = request.header("idempotency-key") ?? request.body?.idempotencyKey;
  const actor = actorSource(request);
  if (!idempotencyKey || !actor.actorId || !actor.source) {
    response.status(400).json({ error: "mutating endpoints require actor/source and idempotency key" });
    return false;
  }
  return true;
}

function sendSse(response: Response, event: string, data: unknown): void {
  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(data)}\n\n`);
}

app.get("/api/health", async (_request, response) => {
  const ping = await engine.ping();
  response.json({ api: "ok", engine: ping.result ?? ping.error });
});

app.post("/api/cases", (request, response) => {
  if (!requireMutationMetadata(request, response)) return;
  const goal = String(request.body.userGoal ?? request.body.goal ?? "");
  if (!goal) {
    response.status(400).json({ error: "goal is required" });
    return;
  }
  const template = String(request.body.template ?? "business_launch") as TemplateId;
  const world = seedWorldFromTemplate(template, goal);
  repo.saveNewWorld(world);
  response.status(201).json({ caseId: world.case.id, world });
});

app.post("/api/interview/start", (request, response) => {
  if (!requireMutationMetadata(request, response)) return;
  response.status(202).json({
    interviewId: randomUUID(),
    mode: "adaptive",
    status: "started",
    firstQuestion: "What concrete evidence would prove this outcome was achieved?"
  });
});

app.post("/api/interview/answer", (request, response) => {
  if (!requireMutationMetadata(request, response)) return;
  const caseId = String(request.body.caseId ?? "");
  if (!caseId) {
    response.status(400).json({ error: "caseId is required" });
    return;
  }
  repo.appendAuditEvent({
    id: randomUUID(),
    caseId,
    eventType: "manual_edit",
    actorSource: actorSource(request),
    payload: { kind: "interview_answer", answer: request.body.answer, questionId: request.body.questionId },
    createdAt: new Date().toISOString()
  });
  response.json({ status: "recorded", caseId });
});

app.post("/api/compile", (request, response) => {
  if (!requireMutationMetadata(request, response)) return;
  const caseId = String(request.body.caseId ?? "");
  const world = repo.getWorld(caseId);
  if (!world) {
    response.status(404).json({ error: "case not found" });
    return;
  }
  const validation = validatePlanningWorld(world);
  response.json({ caseId, validation, ensemble: runComputationEnsemble(world), proposedChangesRequireApproval: false });
});

async function computeEndpoint(method: string, request: Request, response: Response): Promise<void> {
  if (!requireMutationMetadata(request, response)) return;
  const caseId = String(request.body.caseId ?? "");
  const world = repo.getWorld(caseId);
  if (!world) {
    response.status(404).json({ error: "case not found" });
    return;
  }
  const result = await engine.request(method, { routes: world.routes, samples: request.body.samples, seed: request.body.seed }, { compute: true, timeoutMs: 120_000 });
  repo.appendAuditEvent({
    id: randomUUID(),
    caseId,
    eventType: "computation_recorded",
    actorSource: actorSource(request),
    payload: { method, result },
    createdAt: new Date().toISOString()
  });
  response.json(result);
}

app.post("/api/plan", (request, response) => void computeEndpoint("score_routes", request, response));
app.post("/api/simulate", (request, response) => void computeEndpoint("monte_carlo", request, response));
app.post("/api/solve", (request, response) => void computeEndpoint("score_routes", request, response));
app.post("/api/replan", (request, response) => void computeEndpoint("score_routes", request, response));

app.post("/api/evidence", (request, response) => {
  if (!requireMutationMetadata(request, response)) return;
  const caseId = String(request.body.caseId ?? "");
  if (!repo.getWorld(caseId)) {
    response.status(404).json({ error: "case not found" });
    return;
  }
  repo.appendAuditEvent({
    id: randomUUID(),
    caseId,
    eventType: "evidence_recorded",
    actorSource: actorSource(request),
    payload: { evidence: request.body.evidence, reviewStatus: "review_needed" },
    createdAt: new Date().toISOString()
  });
  response.status(202).json({ status: "review_needed", caseId });
});

app.get("/api/cases/:id/dossier", (request, response) => {
  const world = repo.getWorld(request.params.id);
  if (!world) response.status(404).json({ error: "case not found" });
  else response.type("text/markdown").send(dossierMarkdown(world));
});

app.get("/api/cases/:id/dashboard", (request, response) => {
  const world = repo.getWorld(request.params.id);
  if (!world) {
    response.status(404).json({ error: "case not found" });
    return;
  }
  response.json({
    caseId: world.case.id,
    goal: world.case.userGoal,
    nextActions: flatTaskList(world),
    blockers: world.graph.nodes.filter((node) => node.status === "unknown" || node.status === "review_needed"),
    routes: world.routes.map((route) => ({
      id: route.id,
      outcomeProbability: route.outcomeProbabilityAssessment,
      routeChoiceWeight: route.routeChoiceWeight,
      portfolioAllocationWeights: route.portfolioAllocationWeights,
      uncertainty: route.outcomeProbabilityAssessment.uncertaintyStatus
    })),
    evidenceQueue: world.evidence.filter((item) => item.reviewStatus === "review_needed"),
    reinterviewQueue: world.reinterviewQueue,
    versionHistory: world.planVersions
  });
});

app.get("/api/cases/:id/reinterview", (request, response) => {
  response.json({ prompts: repo.getWorld(request.params.id)?.reinterviewQueue ?? [] });
});

app.get("/api/cases/:id/ledger", (request, response) => {
  response.json({ entries: repo.listLedger(request.params.id) });
});

app.get("/api/cases/:id/versions", (request, response) => {
  response.json({ versions: repo.listVersions(request.params.id) });
});

app.get("/api/cases/:id/versions/:versionId", (request, response) => {
  const snapshot = repo.getVersionSnapshot(request.params.id, request.params.versionId);
  if (!snapshot) response.status(404).json({ error: "version not found" });
  else response.json(snapshot);
});

app.post("/api/cases/:id/versions/:versionId/restore", (request, response) => {
  if (!requireMutationMetadata(request, response)) return;
  response.json(repo.restoreVersion(request.params.id, request.params.versionId, actorSource(request)));
});

app.get("/api/cases/:id/version-diff", (request, response) => {
  const from = repo.getVersionSnapshot(request.params.id, String(request.query.from ?? ""));
  const to = repo.getVersionSnapshot(request.params.id, String(request.query.to ?? ""));
  if (!from || !to) {
    response.status(404).json({ error: "version not found" });
    return;
  }
  response.json({
    from: from.planVersions.at(-1)?.id,
    to: to.planVersions.at(-1)?.id,
    routeCountDelta: to.routes.length - from.routes.length,
    evidenceCountDelta: to.evidence.length - from.evidence.length,
    taskCountDelta: to.tasks.length - from.tasks.length
  });
});

app.get("/api/interview/:id/stream", (request, response) => {
  response.setHeader("Content-Type", "text/event-stream");
  response.setHeader("Cache-Control", "no-cache");
  const streamState = { cancelled: false };
  activeStreams.set(request.params.id, streamState);
  for (const token of ["Adaptive", " interview", " stream", " ready."]) {
    if (streamState.cancelled) break;
    sendSse(response, "token", { token });
  }
  sendSse(response, streamState.cancelled ? "cancelled" : "done", { interviewId: request.params.id });
  activeStreams.delete(request.params.id);
  response.end();
});

app.get("/api/compute/:id/stream", async (request, response) => {
  response.setHeader("Content-Type", "text/event-stream");
  response.setHeader("Cache-Control", "no-cache");
  const streamState = { cancelled: false };
  activeStreams.set(request.params.id, streamState);
  for (const phase of ["validate", "score", "diagnose"]) {
    if (streamState.cancelled) break;
    sendSse(response, "progress", { phase, method: "score_routes", progress: phase === "diagnose" ? 1 : 0.5, elapsed: 0, estimatedRemaining: 0 });
  }
  sendSse(response, streamState.cancelled ? "cancelled" : "done", { computeId: request.params.id });
  activeStreams.delete(request.params.id);
  response.end();
});

app.post("/api/interview/:id/cancel", (request, response) => {
  const stream = activeStreams.get(request.params.id);
  if (stream) stream.cancelled = true;
  response.json({ status: "cancelled", id: request.params.id });
});

app.post("/api/compute/:id/cancel", (request, response) => {
  const stream = activeStreams.get(request.params.id);
  if (stream) stream.cancelled = true;
  response.json({ status: "cancelled", id: request.params.id });
});

const port = Number(process.env.PORT ?? 5175);
if (process.env.NODE_ENV !== "test") {
  app.listen(port, () => {
    process.stdout.write(`Omnplanning v2 API listening on http://localhost:${port}\n`);
  });
}

export { app };
