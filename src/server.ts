import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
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
import {
  answerInterview,
  compileInterview,
  optionalQuestions,
  questions,
  questionIds,
  startInterview,
  type QuestionId
} from "./interview/workflow.js";
import {
  acceptedEvidenceRecord,
  createEvidenceProposal,
  reviewEvidenceProposal
} from "./evidence/review.js";
import { solveExecutionPlan } from "./planning/solver.js";
import { transitionTask } from "./execution/tasks.js";
import { recordApprovedDecision } from "./decisions/journal.js";
import { OmndictionClient, OmndictionUnavailableError, type OmndictionGateway } from "./omndiction/client.js";
import {
  compileFinancialRunwayScenario,
  compileServiceCapacityScenario,
  referencePolicyId
} from "./omndiction/contracts.js";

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
  omndiction?: OmndictionGateway;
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
  const omndiction = dependencies.omndiction ?? new OmndictionClient();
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
    let omndictionStatus: unknown;
    try {
      omndictionStatus = await omndiction.capabilities();
    } catch (error) {
      omndictionStatus = {
        error: {
          code: error instanceof OmndictionUnavailableError ? error.code : "omndiction_health_failed",
          message: error instanceof Error ? error.message : "Omndiction health check failed"
        }
      };
    }
    response.json({ api: "ok", engine: ping.result ?? ping.error, omndiction: omndictionStatus });
  });

  app.post("/api/cases", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases", (actorSource) => {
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
      const world = seedWorldFromTemplate(template, goal, actorSource);
      repository.saveNewWorld(world);
      return { status: 201, body: { caseId: world.case.id, world } };
    });
  });

  app.get("/api/cases", (_request, response) => {
    response.json({
      cases: repository.listCases().map((caseRecord) => {
        const interview = repository.getLatestInterviewSession(caseRecord.id);
        return {
          ...caseRecord,
          interview: interview ? { id: interview.id, status: interview.status } : undefined
        };
      })
    });
  });

  app.get("/api/cases/:id", (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    response.json({ world });
  });

  app.post("/api/interview/start", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/start", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      if (!repository.getWorld(caseId)) {
        return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      }
      const session = startInterview(caseId);
      repository.createInterviewSession(session, actorSource);
      return {
        status: 201,
        body: {
          interviewId: session.id,
          caseId,
          mode: session.mode,
          status: session.status,
          question: session.currentQuestionId ? questions[session.currentQuestionId] : undefined
        }
      };
    });
  });

  app.get("/api/interviews/:id", (request, response) => {
    const session = repository.getInterviewSession(request.params.id);
    if (!session) {
      response.status(404).json({ error: { code: "interview_not_found", message: "interview not found" } });
      return;
    }
    response.json({
      interviewId: session.id,
      caseId: session.caseId,
      mode: session.mode,
      status: session.status,
      answers: session.answers,
      question: session.currentQuestionId ? questions[session.currentQuestionId] : undefined,
      optionalQuestions: session.status === "ready" ? optionalQuestions(session) : []
    });
  });

  app.post("/api/interview/answer", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/answer", (actorSource) => {
      const interviewId = String(request.body.interviewId ?? "");
      const questionId = String(request.body.questionId ?? "");
      const session = repository.getInterviewSession(interviewId);
      if (!session) {
        return { status: 404, body: { error: { code: "interview_not_found", message: "interview not found" } } };
      }
      if (!questionIds.includes(questionId as QuestionId)) {
        return {
          status: 400,
          body: { error: { code: "unknown_question", message: `unknown interview question: ${questionId}` } }
        };
      }
      try {
        const updated = answerInterview(session, questionId as QuestionId, request.body.answer);
        repository.saveInterviewSession(updated, actorSource, "interview_answered", {
          questionId,
          answer: updated.answers[questionId as QuestionId],
          status: updated.status
        });
        return {
          status: 200,
          body: {
            interviewId,
            caseId: updated.caseId,
            status: updated.status,
            answeredQuestionId: questionId,
            question: updated.currentQuestionId ? questions[updated.currentQuestionId] : undefined,
            optionalQuestions: updated.status === "ready" ? optionalQuestions(updated) : []
          }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_interview_answer",
              message: error instanceof Error ? error.message : "invalid interview answer"
            }
          }
        };
      }
    });
  });

  app.post("/api/compile", (request, response) => {
    void executeMutation(request, response, "POST:/api/compile", (actorSource) => {
      const interviewId = String(request.body.interviewId ?? "");
      const session = repository.getInterviewSession(interviewId);
      if (!session) {
        return { status: 404, body: { error: { code: "interview_not_found", message: "interview not found" } } };
      }
      const world = repository.getWorld(session.caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      if (session.status === "compiled") {
        return {
          status: 409,
          body: { error: { code: "interview_already_compiled", message: "interview was already compiled" } }
        };
      }
      try {
        const proposed = compileInterview(world, session, actorSource);
        const validation = validatePlanningWorld(proposed);
        if (!validation.ok) {
          return {
            status: 422,
            body: { error: { code: "compiled_world_invalid", message: validation.errors.join("; ") }, validation }
          };
        }
        const proposedChanges = {
          successCriteria: proposed.outcome.successCriteria,
          minimumAcceptableResult: proposed.outcome.minimumAcceptableResult,
          horizon: proposed.case.horizon,
          routePolicies: proposed.routes.map((route) => route.interventionPolicy),
          resources: proposed.currentReality.resources,
          constraints: proposed.currentReality.constraints,
          safetyProfileAdded: Boolean(proposed.domainSafetyProfile),
          remainingQuestions: proposed.reinterviewQueue.map((item) => item.question)
        };
        if (request.body.approve !== true) {
          return {
            status: 200,
            body: {
              caseId: session.caseId,
              interviewId,
              validation,
              proposedChangesRequireApproval: true,
              committed: false,
              proposedChanges,
              preview: proposed
            }
          };
        }
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "approved_replan",
          `Approved adaptive interview compilation ${interviewId}.`
        );
        const compiledSession = { ...session, status: "compiled" as const, updatedAt: new Date().toISOString() };
        repository.saveInterviewSession(compiledSession, actorSource, "interview_compiled", {
          versionId: committed.planVersions.at(-1)?.id
        });
        return {
          status: 200,
          body: {
            caseId: session.caseId,
            interviewId,
            proposedChangesRequireApproval: true,
            committed: true,
            proposedChanges,
            world: committed
          }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "compile_gate_failed",
              message: error instanceof Error ? error.message : "compile gate failed"
            }
          }
        };
      }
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
    const cancellation = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) cancellation.abort();
    });
    void executeMutation(request, response, "POST:/api/simulate", async (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const samples = Number(request.body.samples ?? 10_000);
      const seed = Number(request.body.seed ?? 1);
      if (!Number.isInteger(samples) || samples < 100 || samples > 100_000 || !Number.isInteger(seed)) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_simulation_budget",
              message: "samples must be an integer from 100 through 100000 and seed must be an integer"
            }
          }
        };
      }
      try {
        const capabilities = await omndiction.capabilities();
        const runway = capabilities.capabilities.find((capability) => capability.id === "financial_runway");
        if (!runway || runway.status !== "available") {
          return {
            status: 503,
            body: {
              error: {
                code: "omndiction_capability_unavailable",
                capability: "financial_runway",
                message: runway?.reason ?? "Omndiction does not advertise financial_runway capability"
              },
              reducedMode: true
            }
          };
        }
        const scenario = compileFinancialRunwayScenario(world, request.body.financialRunway);
        const validPolicyIds = [referencePolicyId(caseId), ...world.routes.map((route) => route.id)];
        const policyIds = request.body.policyIds ? (request.body.policyIds as unknown[]) : validPolicyIds;
        if (
          !Array.isArray(policyIds) ||
          policyIds.length === 0 ||
          policyIds.some((policyId) => typeof policyId !== "string" || !validPolicyIds.includes(policyId))
        ) {
          return {
            status: 422,
            body: {
              error: {
                code: "invalid_policy_selection",
                message: `policyIds must contain declared policies: ${validPolicyIds.join(", ")}`
              }
            }
          };
        }
        const results = [];
        for (const policyId of policyIds as string[]) {
          const result = await omndiction.forecast(scenario, policyId, { seed, samples, signal: cancellation.signal });
          if (result.run.scenario_id !== scenario.scenario_id || result.run.policy_id !== policyId) {
            throw new Error("Omndiction response does not match the requested scenario and policy");
          }
          results.push(result);
        }
        const auditPayload = {
          integration: "omndiction-contract-v1",
          scenarioId: scenario.scenario_id,
          scenarioHash: hashJson(scenario),
          inputWorldVersionId: world.planVersions.at(-1)?.id,
          seed,
          samples,
          policyForecasts: results.map((result) => ({
            policyId: result.run.policy_id,
            runId: result.run.run_id,
            forecastIds: result.run.forecasts.map((forecast) => forecast.forecast_id),
            scenarioHashes: [...new Set(result.run.forecasts.map((forecast) => forecast.scenario_hash))]
          }))
        };
        repository.appendAuditEvent({
          id: randomUUID(),
          caseId,
          eventType: "computation_recorded",
          actorSource,
          payload: auditPayload,
          createdAt: new Date().toISOString()
        });
        const recordedAt = new Date().toISOString();
        const computationRuns = results.map((result) => ({
          id: randomUUID(),
          schemaVersion: 1 as const,
          createdAt: recordedAt,
          actorSource,
          provenance: [
            `omndiction-scenario:${scenario.scenario_id}`,
            `omnplanning-version:${world.planVersions.at(-1)?.id ?? "unversioned"}`,
            ...scenario.evidence_ids.map((evidenceId) => `evidence:${evidenceId}`)
          ],
          methodUsed: `omndiction:${result.run.model_id}`,
          inputSchemaVersions: [1],
          inputsHash: hashJson({ scenario, policyId: result.run.policy_id, seed, samples }),
          codeModelVersion: result.run.model_version,
          randomSeed: seed,
          outputs: {
            contractVersion: result.run.contract_version,
            scenarioId: result.run.scenario_id,
            scenarioHash: hashJson(scenario),
            sourceWorldVersionId: world.planVersions.at(-1)?.id,
            evidenceSnapshotIds: scenario.evidence_ids,
            policyId: result.run.policy_id,
            runId: result.run.run_id,
            forecastIds: result.run.forecasts.map((forecast) => forecast.forecast_id),
            forecasts: result.run.forecasts,
            domainOutput: result.run.domain_output,
            ledgerEntries: result.ledgerEntries
          },
          diagnostics: result.run.diagnostics,
          uncertaintyStatus: "unknown" as const,
          warnings: [
            "Calibration remains insufficient-history until comparable forecasts resolve.",
            "Policy-conditioned outcomes are not route-choice weights."
          ],
          disagreementWithOtherMethods: [],
          computationalBudget: {
            maxWallClockSeconds: 120,
            maxIterationsOrSamples: samples,
            memoryCeilingMb: 512
          },
          outcomeStatus: "completed" as const
        }));
        const committed = repository.commitWorld(
          { ...world, computationRuns: [...world.computationRuns, ...computationRuns] },
          actorSource,
          "computation",
          `Attached ${computationRuns.length} Omndiction financial-runway computation runs.`
        );
        return {
          status: 200,
          body: {
            caseId,
            inputWorldVersionId: world.planVersions.at(-1)?.id,
            attachedWorldVersionId: committed.planVersions.at(-1)?.id,
            computationRunIds: computationRuns.map((run) => run.id),
            contractVersion: "1.0",
            scenarioId: scenario.scenario_id,
            semantics:
              "Policy-conditioned outcome forecasts are separate estimates and are not normalized as route-choice weights.",
            results,
            audit: auditPayload
          }
        };
      } catch (error) {
        const unavailableError = error instanceof OmndictionUnavailableError;
        return {
          status: unavailableError ? 503 : 422,
          body: {
            error: {
              code: unavailableError ? error.code : "omndiction_contract_failed",
              message: error instanceof Error ? error.message : "Omndiction integration failed"
            },
            reducedMode: true
          }
        };
      }
    });
  });
  app.post("/api/capacity", (request, response) => {
    const cancellation = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) cancellation.abort();
    });
    void executeMutation(request, response, "POST:/api/capacity", async (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const samples = Number(request.body.samples ?? 10_000);
      const seed = Number(request.body.seed ?? 1);
      if (!Number.isInteger(samples) || samples < 100 || samples > 100_000 || !Number.isInteger(seed)) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_simulation_budget",
              message: "samples must be an integer from 100 through 100000 and seed must be an integer"
            }
          }
        };
      }
      try {
        const capabilities = await omndiction.capabilities();
        const capacity = capabilities.capabilities.find((capability) => capability.id === "service_capacity");
        if (!capacity || capacity.status !== "available") {
          return {
            status: 503,
            body: {
              error: {
                code: "omndiction_capability_unavailable",
                capability: "service_capacity",
                message: capacity?.reason ?? "Omndiction does not advertise service_capacity capability"
              },
              reducedMode: true
            }
          };
        }
        const scenario = compileServiceCapacityScenario(world, request.body.serviceCapacity);
        const validPolicyIds = [referencePolicyId(caseId), ...world.routes.map((route) => route.id)];
        const policyIds = request.body.policyIds ? (request.body.policyIds as unknown[]) : validPolicyIds;
        if (
          !Array.isArray(policyIds) ||
          policyIds.length === 0 ||
          policyIds.some((policyId) => typeof policyId !== "string" || !validPolicyIds.includes(policyId))
        ) {
          return {
            status: 422,
            body: {
              error: {
                code: "invalid_policy_selection",
                message: `policyIds must contain declared policies: ${validPolicyIds.join(", ")}`
              }
            }
          };
        }
        const results = [];
        for (const policyId of policyIds as string[]) {
          const result = await omndiction.forecastCapacity(scenario, policyId, {
            seed,
            samples,
            signal: cancellation.signal
          });
          if (result.run.scenario_id !== scenario.scenario_id || result.run.policy_id !== policyId) {
            throw new Error("Omndiction response does not match the requested capacity scenario and policy");
          }
          results.push(result);
        }
        const auditPayload = {
          integration: "omndiction-service-capacity-contract-v1",
          scenarioId: scenario.scenario_id,
          scenarioHash: hashJson(scenario),
          inputWorldVersionId: world.planVersions.at(-1)?.id,
          seed,
          samples,
          policyForecasts: results.map((result) => ({
            policyId: result.run.policy_id,
            runId: result.run.run_id,
            forecastIds: result.run.forecasts.map((forecast) => forecast.forecast_id),
            scenarioHashes: [...new Set(result.run.forecasts.map((forecast) => forecast.scenario_hash))]
          }))
        };
        repository.appendAuditEvent({
          id: randomUUID(),
          caseId,
          eventType: "computation_recorded",
          actorSource,
          payload: auditPayload,
          createdAt: new Date().toISOString()
        });
        const recordedAt = new Date().toISOString();
        const computationRuns = results.map((result) => ({
          id: randomUUID(),
          schemaVersion: 1 as const,
          createdAt: recordedAt,
          actorSource,
          provenance: [
            `omndiction-scenario:${scenario.scenario_id}`,
            `omnplanning-version:${world.planVersions.at(-1)?.id ?? "unversioned"}`,
            ...scenario.evidence_ids.map((evidenceId) => `evidence:${evidenceId}`)
          ],
          methodUsed: `omndiction:${result.run.model_id}`,
          inputSchemaVersions: [1],
          inputsHash: hashJson({ scenario, policyId: result.run.policy_id, seed, samples }),
          codeModelVersion: result.run.model_version,
          randomSeed: seed,
          outputs: {
            contractVersion: result.run.contract_version,
            scenarioId: result.run.scenario_id,
            scenarioHash: hashJson(scenario),
            sourceWorldVersionId: world.planVersions.at(-1)?.id,
            evidenceSnapshotIds: scenario.evidence_ids,
            policyId: result.run.policy_id,
            runId: result.run.run_id,
            forecastIds: result.run.forecasts.map((forecast) => forecast.forecast_id),
            forecasts: result.run.forecasts,
            domainOutput: result.run.domain_output,
            ledgerEntries: result.ledgerEntries
          },
          diagnostics: result.run.diagnostics,
          uncertaintyStatus: "unknown" as const,
          warnings: [
            "Calibration remains insufficient-history until comparable forecasts resolve.",
            "Capacity event probabilities are policy-conditioned outcomes, not route-choice weights."
          ],
          disagreementWithOtherMethods: [],
          computationalBudget: {
            maxWallClockSeconds: 120,
            maxIterationsOrSamples: samples,
            memoryCeilingMb: 512
          },
          outcomeStatus: "completed" as const
        }));
        const committed = repository.commitWorld(
          { ...world, computationRuns: [...world.computationRuns, ...computationRuns] },
          actorSource,
          "computation",
          `Attached ${computationRuns.length} Omndiction service-capacity computation runs.`
        );
        return {
          status: 200,
          body: {
            caseId,
            inputWorldVersionId: world.planVersions.at(-1)?.id,
            attachedWorldVersionId: committed.planVersions.at(-1)?.id,
            computationRunIds: computationRuns.map((run) => run.id),
            contractVersion: "1.0",
            scenarioId: scenario.scenario_id,
            semantics:
              "Capacity and deadline forecasts remain separate policy-conditioned outcomes and are not normalized.",
            results,
            audit: auditPayload
          }
        };
      } catch (error) {
        const unavailableError = error instanceof OmndictionUnavailableError;
        return {
          status: unavailableError ? 503 : 422,
          body: {
            error: {
              code: unavailableError ? error.code : "omndiction_capacity_contract_failed",
              message: error instanceof Error ? error.message : "Omndiction capacity integration failed"
            },
            reducedMode: true
          }
        };
      }
    });
  });
  app.post("/api/solve", (request, response) => {
    void executeMutation(request, response, "POST:/api/solve", () => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      if (!request.body.problem) {
        return {
          status: 422,
          body: {
            error: {
              code: "execution_problem_required",
              message: "A structured execution problem with tasks, dependencies, periods, and capacities is required."
            }
          }
        };
      }
      try {
        const solution = solveExecutionPlan(world, request.body.problem);
        return { status: solution.status === "feasible" ? 200 : 422, body: solution };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_execution_problem",
              message: error instanceof Error ? error.message : "invalid execution problem"
            }
          }
        };
      }
    });
  });
  app.post("/api/tasks/:taskId/status", (request, response) => {
    void executeMutation(request, response, "POST:/api/tasks/:taskId/status", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = transitionTask(world, request.params.taskId, request.body);
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Task ${request.params.taskId} transitioned to ${String(request.body.status)}: ${String(request.body.rationale)}`
        );
        return {
          status: 200,
          body: {
            caseId,
            task: committed.tasks.find((task) => task.id === request.params.taskId),
            versionId: committed.planVersions.at(-1)?.id
          }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_task_transition",
              message: error instanceof Error ? error.message : "invalid task transition"
            }
          }
        };
      }
    });
  });
  app.post("/api/decisions", (request, response) => {
    void executeMutation(request, response, "POST:/api/decisions", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = recordApprovedDecision(world, request.body.decision, actorSource);
        const decision = proposed.decisions.at(-1)!;
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Recorded approved decision ${decision.id}: ${decision.decisionPoint}`
        );
        return {
          status: 201,
          body: { caseId, decision, versionId: committed.planVersions.at(-1)?.id }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_decision_record",
              message: error instanceof Error ? error.message : "invalid decision record"
            }
          }
        };
      }
    });
  });
  app.post("/api/replan", (request, response) => {
    void executeMutation(request, response, "POST:/api/replan", () =>
      unavailable("versioned_replanning", "Omnplanning M3")
    );
  });

  app.post("/api/evidence", (request, response) => {
    void executeMutation(request, response, "POST:/api/evidence", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) {
        return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      }
      if (!request.body.evidence || typeof request.body.evidence !== "object") {
        return {
          status: 400,
          body: { error: { code: "evidence_required", message: "a structured evidence proposal is required" } }
        };
      }
      try {
        const proposal = createEvidenceProposal(caseId, request.body.evidence, actorSource);
        const routeIds = new Set(world.routes.map((route) => route.id));
        const unknownRoutes = proposal.affectedRoutes.filter((routeId) => !routeIds.has(routeId));
        if (unknownRoutes.length) {
          return {
            status: 422,
            body: {
              error: {
                code: "unknown_evidence_target",
                message: `Evidence refers to unknown routes: ${unknownRoutes.join(", ")}`
              }
            }
          };
        }
        const duplicate = repository
          .listEvidenceProposals(caseId)
          .find((item) => item.sourceRecordId === proposal.sourceRecordId);
        if (duplicate) {
          return {
            status: 409,
            body: {
              error: {
                code: "duplicate_source_record",
                message: "This source record was already proposed as evidence.",
                existingProposalId: duplicate.id
              }
            }
          };
        }
        repository.createEvidenceProposal(proposal);
        return {
          status: 202,
          body: {
            status: proposal.status,
            caseId,
            proposal,
            modelStateChanged: false,
            planStateChanged: false,
            message: "Evidence was recorded as a proposal; no probability or plan state changed."
          }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_evidence_proposal",
              message: error instanceof Error ? error.message : "invalid evidence proposal"
            }
          }
        };
      }
    });
  });

  app.post("/api/evidence/:proposalId/review", (request, response) => {
    void executeMutation(request, response, "POST:/api/evidence/:proposalId/review", (actorSource) => {
      const proposal = repository.getEvidenceProposal(request.params.proposalId);
      if (!proposal) {
        return {
          status: 404,
          body: { error: { code: "evidence_proposal_not_found", message: "evidence proposal not found" } }
        };
      }
      const decision = String(request.body.decision ?? "");
      const rationale = String(request.body.rationale ?? "").trim();
      if ((decision !== "accept_no_change" && decision !== "reject") || !rationale) {
        return {
          status: 400,
          body: {
            error: {
              code: "invalid_evidence_review",
              message: "decision must be accept_no_change or reject, with a non-empty rationale"
            }
          }
        };
      }
      try {
        const reviewed = reviewEvidenceProposal(proposal, decision, rationale, actorSource);
        let committedVersionId: string | undefined;
        if (reviewed.status === "accepted_no_change") {
          const world = repository.getWorld(reviewed.caseId);
          if (!world) {
            return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
          }
          const evidence = acceptedEvidenceRecord(reviewed);
          const committed = repository.commitWorld(
            { ...world, evidence: [...world.evidence, evidence], updatedAt: reviewed.updatedAt },
            actorSource,
            "manual_edit",
            `Accepted evidence ${reviewed.id} as descriptive/no-change evidence.`
          );
          committedVersionId = committed.planVersions.at(-1)?.id;
        }
        repository.saveEvidenceReview(reviewed);
        return {
          status: 200,
          body: {
            proposal: reviewed,
            modelStateChanged: false,
            planStateChanged: reviewed.status === "accepted_no_change",
            committedVersionId,
            message:
              reviewed.status === "accepted_no_change"
                ? "Evidence was accepted into the ledger without changing a forecast or decision score."
                : "Evidence proposal was rejected; no plan or model state changed."
          }
        };
      } catch (error) {
        return {
          status: 409,
          body: {
            error: {
              code: "evidence_review_conflict",
              message: error instanceof Error ? error.message : "evidence review conflict"
            }
          }
        };
      }
    });
  });

  app.get("/api/cases/:id/evidence-proposals", (request, response) => {
    response.json({ proposals: repository.listEvidenceProposals(request.params.id) });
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
      evidenceQueue: repository.listEvidenceProposals(world.case.id, "review_needed"),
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

  const webDistribution = resolve(process.cwd(), "web-dist");
  if (existsSync(webDistribution)) {
    app.use(express.static(webDistribution));
    app.use((request, response, next) => {
      if (request.method !== "GET" || request.path.startsWith("/api/")) {
        next();
        return;
      }
      response.sendFile(resolve(webDistribution, "index.html"));
    });
  }

  return app;
}

const port = Number(process.env.PORT ?? 5175);
export const app = process.env.NODE_ENV === "test" ? undefined : createApp();
if (app) {
  app.listen(port, () => {
    process.stdout.write(`Omnplanning v2 API listening on http://localhost:${port}\n`);
  });
}
