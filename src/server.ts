import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { runComputationEnsemble } from "./computation/ensemble.js";
import { validatePlanningWorld } from "./domain/validation.js";
import { EngineClient, type EngineResponse } from "./engine/client.js";
import { dossierMarkdown, flatTaskList } from "./export/exporters.js";
import {
  IdempotencyConflictError,
  PlanningRepository,
  type StoredIdempotentResponse
} from "./storage/repository.js";
import { seedWorldFromTemplate, templateCatalog, type TemplateId } from "./templates/templates.js";
import { hashJson } from "./domain/validation.js";

type ActorSource = {
  actorId: string;
  actorType: "user" | "system" | "ai" | "import" | "engine";
  source: string;
};

type MutationMetadata = {
  idempotencyKey: string;
  actorSource: ActorSource;
};

export type EngineGateway = {
  ping(): Promise<EngineResponse>;
  request(
    method: string,
    params?: Record<string, unknown>,
    options?: { timeoutMs?: number; compute?: boolean }
  ): Promise<EngineResponse>;
};

export type AppDependencies = {
  repository?: PlanningRepository;
  engine?: EngineGateway;
};

type PendingMutation = {
  requestHash: string;
  promise: Promise<StoredIdempotentResponse>;
};

const actorTypes = new Set<ActorSource["actorType"]>(["user", "system", "ai", "import", "engine"]);

function mutationMetadata(request: Request, response: Response): MutationMetadata | undefined {
  const idempotencyKey = String(request.header("idempotency-key") ?? request.body?.idempotencyKey ?? "").trim();
  const actorId = String(request.header("x-actor-id") ?? request.body?.actorSource?.actorId ?? "").trim();
  const actorType = String(request.header("x-actor-type") ?? request.body?.actorSource?.actorType ?? "").trim();
  const source = String(request.header("x-actor-source") ?? request.body?.actorSource?.source ?? "").trim();
  if (!idempotencyKey || !actorId || !actorType || !source || !actorTypes.has(actorType as ActorSource["actorType"])) {
    response.status(400).json({
      error: {
        code: "mutation_metadata_required",
        message: "Mutating endpoints require idempotency-key, x-actor-id, x-actor-type, and x-actor-source."
      }
    });
    return undefined;
  }
  return {
    idempotencyKey,
    actorSource: { actorId, actorType: actorType as ActorSource["actorType"], source }
  };
}

function unavailable(capability: string, plannedMilestone: string): StoredIdempotentResponse {
  return {
    status: 501,
    body: {
      error: {
        code: "capability_unavailable",
        capability,
        message: `${capability} is not implemented in this build.`,
        plannedMilestone
      }
    }
  };
}

function isTemplateId(value: string): value is TemplateId {
  return templateCatalog.some((template) => template.id === value);
}

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const repository = dependencies.repository ?? new PlanningRepository(process.env.OMNPLANNING_DB);
  const engine = dependencies.engine ?? new EngineClient();
  const pendingMutations = new Map<string, PendingMutation>();
  app.use(express.json({ limit: "5mb" }));

  async function executeMutation(
    request: Request,
    response: Response,
    scope: string,
    action: (actorSource: ActorSource) => Promise<StoredIdempotentResponse> | StoredIdempotentResponse
  ): Promise<void> {
    const metadata = mutationMetadata(request, response);
    if (!metadata) return;
    const requestDocument = {
      params: request.params,
      body: request.body as Record<string, unknown>,
      actorSource: metadata.actorSource
    };
    const requestHash = hashJson(requestDocument);
    const mutationId = `${scope}:${metadata.idempotencyKey}`;
    try {
      const stored = repository.getIdempotentResponse(scope, metadata.idempotencyKey, requestDocument);
      if (stored) {
        response.status(stored.status).json(stored.body);
        return;
      }
      const pending = pendingMutations.get(mutationId);
      if (pending) {
        if (pending.requestHash !== requestHash) {
          throw new IdempotencyConflictError("idempotency key is in use by a different request");
        }
        const result = await pending.promise;
        response.status(result.status).json(result.body);
        return;
      }
      const promise = Promise.resolve(action(metadata.actorSource)).then((result) => {
        if (result.status < 500) {
          repository.storeIdempotentResponse(scope, metadata.idempotencyKey, requestDocument, result);
        }
        return result;
      });
      pendingMutations.set(mutationId, { requestHash, promise });
      try {
        const result = await promise;
        response.status(result.status).json(result.body);
      } finally {
        pendingMutations.delete(mutationId);
      }
    } catch (error) {
      if (error instanceof IdempotencyConflictError) {
        response.status(409).json({ error: { code: error.code, message: error.message } });
        return;
      }
      response.status(500).json({
        error: {
          code: "internal_error",
          message: error instanceof Error ? error.message : "Unknown internal error"
        }
      });
    }
  }

  app.get("/api/health", async (_request, response) => {
    const ping = await engine.ping();
    response.json({ api: "ok", engine: ping.result ?? ping.error });
  });

  app.post("/api/cases", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases", () => {
      const goal = String(request.body.userGoal ?? request.body.goal ?? "").trim();
      if (!goal) return { status: 400, body: { error: { code: "goal_required", message: "goal is required" } } };
      const template = String(request.body.template ?? "business_launch");
      if (!isTemplateId(template)) {
        return {
          status: 400,
          body: {
            error: {
              code: "unknown_template",
              message: `Unknown template: ${template}`,
              supportedTemplates: templateCatalog.map((item) => item.id)
            }
          }
        };
      }
      const world = seedWorldFromTemplate(template, goal);
      repository.saveNewWorld(world);
      return { status: 201, body: { caseId: world.case.id, world } };
    });
  });

  app.post("/api/interview/start", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/start", () =>
      unavailable("adaptive_interview", "Omnplanning M1")
    );
  });

  app.post("/api/interview/answer", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/answer", () =>
      unavailable("adaptive_interview", "Omnplanning M1")
    );
  });

  app.post("/api/compile", (request, response) => {
    void executeMutation(request, response, "POST:/api/compile", () => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const validation = validatePlanningWorld(world);
      return {
        status: 200,
        body: {
          caseId,
          validation,
          ensemble: runComputationEnsemble(world),
          proposedChangesRequireApproval: true,
          proposedChanges: []
        }
      };
    });
  });

  async function scoreRoutes(request: Request, actorSource: ActorSource): Promise<StoredIdempotentResponse> {
    const caseId = String(request.body.caseId ?? "");
    const world = repository.getWorld(caseId);
    if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
    const result = await engine.request("score_routes", { routes: world.routes }, { compute: true, timeoutMs: 30_000 });
    repository.appendAuditEvent({
      id: randomUUID(),
      caseId,
      eventType: "computation_recorded",
      actorSource,
      payload: { method: "score_routes", result },
      createdAt: new Date().toISOString()
    });
    return { status: result.error ? 503 : 200, body: result };
  }

  app.post("/api/plan", (request, response) => {
    void executeMutation(request, response, "POST:/api/plan", (actorSource) => scoreRoutes(request, actorSource));
  });
  app.post("/api/simulate", (request, response) => {
    void executeMutation(request, response, "POST:/api/simulate", () =>
      unavailable("planning_monte_carlo", "Omnplanning M4 through Omndiction")
    );
  });
  app.post("/api/solve", (request, response) => {
    void executeMutation(request, response, "POST:/api/solve", () =>
      unavailable("constraint_solver", "Omnplanning M2")
    );
  });
  app.post("/api/replan", (request, response) => {
    void executeMutation(request, response, "POST:/api/replan", () =>
      unavailable("versioned_replanning", "Omnplanning M3")
    );
  });

  app.post("/api/evidence", (request, response) => {
    void executeMutation(request, response, "POST:/api/evidence", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      if (!repository.getWorld(caseId)) {
        return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      }
      if (!request.body.evidence || typeof request.body.evidence !== "object") {
        return {
          status: 400,
          body: { error: { code: "evidence_required", message: "a structured evidence proposal is required" } }
        };
      }
      repository.appendAuditEvent({
        id: randomUUID(),
        caseId,
        eventType: "evidence_recorded",
        actorSource,
        payload: { evidence: request.body.evidence, reviewStatus: "review_needed" },
        createdAt: new Date().toISOString()
      });
      return {
        status: 202,
        body: {
          status: "review_needed",
          caseId,
          modelStateChanged: false,
          message: "Evidence was recorded as a proposal; no probability or plan state changed."
        }
      };
    });
  });

  app.get("/api/cases/:id/dossier", (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
    else response.type("text/markdown").send(dossierMarkdown(world));
  });

  app.get("/api/cases/:id/dashboard", (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    response.json({
      caseId: world.case.id,
      goal: world.case.userGoal,
      status: world.case.status,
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
    response.json({ prompts: repository.getWorld(request.params.id)?.reinterviewQueue ?? [] });
  });

  app.get("/api/cases/:id/ledger", (request, response) => {
    response.json({ entries: repository.listLedger(request.params.id) });
  });

  app.get("/api/cases/:id/versions", (request, response) => {
    response.json({ versions: repository.listVersions(request.params.id) });
  });

  app.get("/api/cases/:id/versions/:versionId", (request, response) => {
    const snapshot = repository.getVersionSnapshot(request.params.id, request.params.versionId);
    if (!snapshot) response.status(404).json({ error: { code: "version_not_found", message: "version not found" } });
    else response.json(snapshot);
  });

  app.post("/api/cases/:id/versions/:versionId/restore", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/versions/:versionId/restore", (actorSource) => {
      const snapshot = repository.getVersionSnapshot(request.params.id, request.params.versionId);
      if (!snapshot) {
        return { status: 404, body: { error: { code: "version_not_found", message: "version not found" } } };
      }
      return {
        status: 200,
        body: repository.restoreVersion(request.params.id, request.params.versionId, actorSource)
      };
    });
  });

  app.get("/api/cases/:id/version-diff", (request, response) => {
    const from = repository.getVersionSnapshot(request.params.id, String(request.query.from ?? ""));
    const to = repository.getVersionSnapshot(request.params.id, String(request.query.to ?? ""));
    if (!from || !to) {
      response.status(404).json({ error: { code: "version_not_found", message: "version not found" } });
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

  app.get("/api/interview/:id/stream", (_request, response) => {
    response.status(501).json(unavailable("interview_stream", "Omnplanning M1").body);
  });
  app.get("/api/compute/:id/stream", (_request, response) => {
    response.status(501).json(unavailable("computation_stream", "Omnplanning M2").body);
  });
  app.post("/api/interview/:id/cancel", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/:id/cancel", () =>
      unavailable("interview_cancellation", "Omnplanning M1")
    );
  });
  app.post("/api/compute/:id/cancel", (request, response) => {
    void executeMutation(request, response, "POST:/api/compute/:id/cancel", () =>
      unavailable("computation_cancellation", "Omnplanning M2")
    );
  });

  return app;
}

const port = Number(process.env.PORT ?? 5175);
export const app = process.env.NODE_ENV === "test" ? undefined : createApp();
if (app) {
  app.listen(port, () => {
    process.stdout.write(`Omnplanning v2 API listening on http://localhost:${port}\n`);
  });
}
