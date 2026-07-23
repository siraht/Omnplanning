import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { validatePlanningWorld } from "./domain/validation.js";
import { EngineClient, type EngineResponse } from "./engine/client.js";
import { decisionListCsv, dossierMarkdown, evidenceListCsv, flatTaskList, monitoringListCsv, taskListCsv } from "./export/exporters.js";
import {
  operatingGraphMermaid,
  operatingGuideMarkdown,
  operatingTasksCsv,
  operatingTimelineCsv
} from "./export/operatingGuideExports.js";
import {
  IdempotencyConflictError,
  PlanningRepository,
  PortfolioMembershipConflictError,
  type StoredIdempotentResponse
} from "./storage/repository.js";
import { seedWorldFromTemplate, templateCatalog, type TemplateId } from "./templates/templates.js";
import { hashJson } from "./domain/validation.js";
import {
  answerInterview,
  cancelInterview,
  changeInterviewMode,
  compileInterview,
  interviewProgress,
  optionalQuestions,
  questions,
  questionIds,
  startInterview,
  type InterviewSession,
  type QuestionId
} from "./interview/workflow.js";
import {
  applyEvidenceImpact,
  acceptedEvidenceRecord,
  createEvidenceProposal,
  markEvidenceApplied,
  previewEvidenceImpact,
  reviewEvidenceProposal
} from "./evidence/review.js";
import { previewEvidenceIngestion } from "./evidence/ingestion.js";
import { solveExecutionPlan } from "./planning/solver.js";
import { applyRoutePlanningResult, planRoutes } from "./planning/routePlanner.js";
import { buildOperatingGuide, OperatingGuideUnavailableError } from "./planning/operatingGuide.js";
import { resolveTaskActivationGate, transitionTask } from "./execution/tasks.js";
import { recordApprovedDecision } from "./decisions/journal.js";
import { OmndictionClient, OmndictionUnavailableError, type OmndictionGateway } from "./omndiction/client.js";
import {
  compileFinancialRunwayScenario,
  compileServiceCapacityScenario,
  forecastSummarySchema,
  omndictionScenarioSpecSchema,
  referencePolicyId,
  serviceCapacityScenarioSpecSchema
} from "./omndiction/contracts.js";
import {
  applyReinterviewResponse,
  createMonitoringCheck,
  createReinterviewPrompt,
  deleteMonitoringCheck,
  dismissReinterviewPrompt,
  evaluateMonitoringChecks,
  previewReinterviewResponse,
  transitionMonitoringCheck,
  updateMonitoringCheck,
  updateNotificationPreferences
} from "./monitoring/workflow.js";
import { notificationCandidates } from "./notifications/outbox.js";
import { caseArchiveSchema, workspaceBackupSchema } from "./storage/archive.js";
import {
  createAssistantProposal as buildAssistantProposal,
  reviewAssistantProposal,
  type AssistantProvider
} from "./ai/proposals.js";
import { runKernelPreview } from "./computation/kernels.js";
import { dossierHtml, dossierPdf, operatingCalendarIcs, versionDiffMarkdown } from "./export/sharingExports.js";
import { findPackageRoot } from "./runtimePaths.js";
import { planDebtPayoff } from "./domainPacks/debtPayoff.js";
import { applyDebtPayoffIntegration, previewDebtPayoffIntegration } from "./domainPacks/debtPayoffIntegration.js";
import { analyzePlanningMethods } from "./planning/methodEngine.js";
import { previewMethodTaskProposal } from "./planning/methodTaskProposal.js";
import { analyzeProjectCorpus, compactProjectCorpusAnalysis } from "./planning/projectDecomposition.js";
import { previewProjectArtifact } from "./planning/projectArtifacts.js";
import { applyProjectIntegration, previewProjectIntegration } from "./planning/projectIntegration.js";
import { previewProjectRevision } from "./planning/projectRevision.js";
import { applyOutcomeContractRevision, previewOutcomeContractRevision } from "./planning/outcomeRevision.js";
import {
  approvePlanningPortfolio,
  inspectPlanningPortfolio,
  previewPlanningPortfolio,
  restorePortfolioVersionToDraft
} from "./planning/portfolioService.js";
import { auditISAReadiness, compileISAAuthoringRequest, isaPatternCatalog, proposeISAPattern } from "./isa/authoring.js";
import { isaExportProfileSchema, previewISAMarkdownImport } from "./isa/export.js";
import {
  approveISACandidate,
  createAuthoredISACandidate,
  diffISACandidate,
  exportApprovedISA,
  previewISACandidateImpact,
  showISA
} from "./isa/operations.js";
import { ISARepository } from "./isa/repository.js";
import { auditCriterionAwareProject } from "./isa/planningIntegration.js";
import { approveCriterionEvaluation, deriveGapAssessment, previewCriterionEvaluation } from "./isa/evaluation.js";
import { assessReevaluation } from "./isa/evaluationLifecycle.js";
import { sealCurrentStateSnapshot } from "./isa/assessment.js";
import { previewAnalysisPurposeSlice } from "./isa/purpose.js";
import { analysisPurposeSliceSchema, type AnalysisReceipt } from "./isa/interoperability.js";
import { evaluateLongitudinalEvidenceHealth, projectDirectionPortfolioHealth } from "./isa/longitudinal.js";
import { ISAJobRepository } from "./isa/jobs.js";
import { ISAJobRunner } from "./isa/jobRunner.js";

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
  assistantProvider?: AssistantProvider;
  trustedOrigins?: string[];
};

type PendingMutation = {
  requestHash: string;
  promise: Promise<StoredIdempotentResponse>;
};

const actorTypes = new Set<ActorSource["actorType"]>(["user", "system", "ai", "import", "engine"]);
const loopbackHostnames = new Set(["localhost", "127.0.0.1", "::1"]);
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'none'",
  "connect-src 'self'",
  "font-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "img-src 'self' data:",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self'"
].join("; ");

/** Return the normalized hostname from an HTTP Host header or origin URL. */
function normalizedHostname(value: string, origin = false): string | undefined {
  try {
    const hostname = new URL(origin ? value : `http://${value}`).hostname.toLowerCase();
    return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  } catch {
    return undefined;
  }
}

/** Return whether a hostname is an explicit IPv4, IPv6, or named loopback address. */
export function isLoopbackHostname(hostname: string): boolean {
  return loopbackHostnames.has(hostname.toLowerCase().replace(/^\[|\]$/g, ""));
}

/** Validate exact HTTPS origins served by a loopback Tailscale Serve proxy. */
export function validatedTrustedOrigins(values: string[]): string[] {
  return [...new Set(values.map((value) => {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".ts.net") || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("trusted origins must be exact HTTPS *.ts.net origins without paths, credentials, query strings, or fragments");
    }
    return parsed.origin;
  }))].sort();
}

function enforceLocalRequestBoundary(request: Request, response: Response, next: () => void, trustedOrigins: string[]): void {
  const rawHost = String(request.header("host") ?? "").toLowerCase();
  const host = normalizedHostname(rawHost);
  const trustedAuthorities = new Set(trustedOrigins.map((origin) => new URL(origin).host.toLowerCase()));
  if (!host || (!isLoopbackHostname(host) && !trustedAuthorities.has(rawHost))) {
    response.status(403).json({
      error: {
        code: "loopback_host_required",
        message: "Omnplanning accepts requests only through loopback or an exact configured Tailscale Serve authority."
      }
    });
    return;
  }
  const originHeader = request.header("origin");
  const origin = originHeader ? normalizedHostname(originHeader, true) : undefined;
  let exactOrigin: string | undefined;
  try {
    if (originHeader) {
      const parsed = new URL(originHeader);
      const hasOriginOnly = !parsed.username && !parsed.password && parsed.pathname === "/" && !parsed.search && !parsed.hash;
      exactOrigin = hasOriginOnly ? parsed.origin : undefined;
    }
  } catch {
    exactOrigin = undefined;
  }
  if (originHeader && (!origin || (!isLoopbackHostname(origin) && !trustedOrigins.includes(exactOrigin ?? "")))) {
    response.status(403).json({
      error: {
        code: "loopback_origin_required",
        message: "Browser requests must originate from loopback or an exact configured Tailscale Serve origin."
      }
    });
    return;
  }
  next();
}

/** Validate the configured listening host before opening the local HTTP service. */
export function validatedListenHost(value: string | undefined): string {
  const host = (value ?? "127.0.0.1").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!isLoopbackHostname(host)) {
    throw new Error("OMNPLANNING_HOST must be localhost, 127.0.0.1, or ::1; remote binding requires an authenticated gateway.");
  }
  return host;
}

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

function validationErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof z.ZodError)) return error instanceof Error ? error.message : fallback;
  return error.issues.map((issue) => {
    const location = issue.path.length > 0 ? issue.path.map(String).join(".") : "request";
    return `${location}: ${issue.message}`;
  }).join("; ");
}

function isTemplateId(value: string): value is TemplateId {
  return templateCatalog.some((template) => template.id === value);
}

function hasAnalysisReceipt(value: unknown): value is {
  analysisReceipt: AnalysisReceipt;
  analysisReceiptHash: string;
} {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.analysisReceiptHash === "string" && typeof candidate.analysisReceipt === "object";
}

export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const repository = dependencies.repository ?? new PlanningRepository(process.env.OMNPLANNING_DB);
  const engine = dependencies.engine ?? new EngineClient();
  const omndiction = dependencies.omndiction ?? new OmndictionClient();
  const isaRepository = new ISARepository(repository.db);
  const isaJobs = new ISAJobRepository(repository.db);
  isaJobs.recoverInterrupted();
  const isaJobRunner = new ISAJobRunner(repository.db, isaJobs);
  const assistantProvider = dependencies.assistantProvider;
  const trustedOrigins = validatedTrustedOrigins(
    dependencies.trustedOrigins
      ?? String(process.env.OMNPLANNING_TRUSTED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean)
  );
  const pendingMutations = new Map<string, PendingMutation>();

  function purposeForCase(raw: unknown, capabilityId: "financial_runway" | "service_capacity", caseId: string) {
    if (raw === undefined) return undefined;
    const purpose = analysisPurposeSliceSchema.parse(raw);
    if (purpose.recipient.capabilityId !== capabilityId) {
      throw new TypeError(`analysis purpose must target ${capabilityId}`);
    }
    const bundle = isaRepository.getApprovedBundle(purpose.source.artifactId);
    const current = isaRepository.currentBase(purpose.source.artifactId);
    if (!bundle || bundle.artifact.scopeId !== caseId) {
      throw new TypeError("analysis purpose must belong to this planning case's approved ISA");
    }
    if (
      !current
      || current.version !== purpose.source.artifactVersion
      || current.revisionId !== purpose.source.artifactRevisionId
      || current.semanticRootHash !== purpose.source.semanticRootHash
    ) {
      throw new TypeError("analysis purpose slice is stale relative to the current approved ISA");
    }
    if (purpose.purpose.criterionLinks.some((link) =>
      !bundle.criteria.some((criterion) =>
        criterion.entityId === link.criterionId && criterion.revisionId === link.criterionRevisionId
      )
    )) {
      throw new TypeError("analysis purpose references a criterion outside the current approved ISA");
    }
    return purpose;
  }
  app.disable("x-powered-by");
  app.use((_request, response, next) => {
    response.setHeader("Content-Security-Policy", contentSecurityPolicy);
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    response.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=()");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    next();
  });
  app.use((request, response, next) => enforceLocalRequestBoundary(request, response, next, trustedOrigins));
  app.use(express.json({ limit: "5mb" }));

  function interviewState(session: InterviewSession) {
    return {
      interviewId: session.id,
      caseId: session.caseId,
      mode: session.mode,
      status: session.status,
      progress: interviewProgress(session),
      answers: session.answers,
      answeredQuestions: session.askedQuestionIds
        .filter((id) => session.answers[id] !== undefined)
        .map((id) => questions[id]),
      question: session.currentQuestionId ? questions[session.currentQuestionId] : undefined,
      optionalQuestions: session.status === "ready" ? optionalQuestions(session) : []
    };
  }

  async function executeMutation(
    request: Request,
    response: Response,
    scope: string,
    action: (actorSource: ActorSource) => Promise<StoredIdempotentResponse> | StoredIdempotentResponse,
    options: { persistResponse?: boolean } = {}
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
        if (result.status < 500 && options.persistResponse !== false) {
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

  app.get("/api/cases/:id/archive", (request, response) => {
    try {
      const archive = repository.exportCaseArchive(request.params.id);
      response.setHeader("content-disposition", `attachment; filename="omnplanning-${request.params.id}-archive.json"`);
      response.json(archive);
    } catch (error) {
      response.status(404).json({ error: { code: "case_not_found", message: error instanceof Error ? error.message : "case not found" } });
    }
  });

  app.post("/api/cases/import", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/import", () => {
      try {
        const archive = caseArchiveSchema.parse(request.body.archive);
        const preview = {
          caseId: archive.caseId,
          goal: archive.world.case.userGoal,
          archiveHash: archive.archiveHash,
          counts: {
            versions: archive.versions.length,
            ledgerEntries: archive.ledger.length,
            interviews: archive.interviews.length,
            evidenceProposals: archive.evidenceProposals.length,
            notifications: archive.notifications.length,
            assistantProposals: archive.assistantProposals.length
          }
        };
        if (request.body.approve !== true) return { status: 200, body: { committed: false, preview } };
        if (String(request.body.previewHash ?? "") !== archive.archiveHash) {
          return { status: 409, body: { error: { code: "archive_preview_stale", message: "approval must name the exact validated archive hash" } } };
        }
        const world = repository.importCaseArchive(archive);
        return { status: 201, body: { committed: true, caseId: world.case.id, archiveHash: archive.archiveHash } };
      } catch (error) {
        const message = error instanceof Error ? error.message : "invalid case archive";
        return { status: /already exists/.test(message) ? 409 : 422, body: { error: { code: /already exists/.test(message) ? "case_already_exists" : "archive_invalid", message } } };
      }
    });
  });

  app.delete("/api/cases/:id", (request, response) => {
    void executeMutation(request, response, "DELETE:/api/cases/:id", () => {
      if (request.body.confirmCaseId !== request.params.id || request.body.confirmation !== "DELETE") {
        return { status: 422, body: { error: { code: "delete_confirmation_required", message: "confirmCaseId must exactly match the case ID and confirmation must be DELETE" } } };
      }
      try {
        return { status: 200, body: repository.deleteCase(request.params.id) };
      } catch (error) {
        const membershipConflict = error instanceof PortfolioMembershipConflictError;
        return { status: membershipConflict ? 409 : 404, body: { error: { code: membershipConflict ? error.code : "case_not_found", message: error instanceof Error ? error.message : "case not found" } } };
      }
    }, { persistResponse: false });
  });

  app.get("/api/backups/workspace", (_request, response) => {
    response.setHeader("content-disposition", "attachment; filename=omnplanning-workspace-backup.json");
    response.json(repository.exportWorkspaceBackup());
  });

  app.post("/api/backups/workspace/restore", (request, response) => {
    void executeMutation(request, response, "POST:/api/backups/workspace/restore", () => {
      try {
        const backup = workspaceBackupSchema.parse(request.body.backup);
        const preview = {
          backupHash: backup.backupHash,
          caseCount: backup.cases.length,
          cases: backup.cases.map((archive) => ({ caseId: archive.caseId, goal: archive.world.case.userGoal })),
          portfolioCount: backup.portfolios?.length ?? 0,
          portfolios: (backup.portfolios ?? []).map((archive) => ({ portfolioId: archive.portfolioId, name: archive.request.name, versionCount: archive.versions.length }))
        };
        if (request.body.approve !== true) return { status: 200, body: { committed: false, preview } };
        if (String(request.body.previewHash ?? "") !== backup.backupHash) {
          return { status: 409, body: { error: { code: "backup_preview_stale", message: "approval must name the exact validated backup hash" } } };
        }
        return { status: 201, body: { committed: true, ...repository.importWorkspaceBackup(backup) } };
      } catch (error) {
        const message = error instanceof Error ? error.message : "invalid workspace backup";
        return { status: /already exists/.test(message) ? 409 : 422, body: { error: { code: /already exists/.test(message) ? "workspace_record_already_exists" : "backup_invalid", message } } };
      }
    });
  });

  app.post("/api/interview/start", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/start", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      if (!repository.getWorld(caseId)) {
        return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      }
      const mode = String(request.body.mode ?? "adaptive");
      if (mode !== "adaptive" && mode !== "deep") {
        return { status: 422, body: { error: { code: "interview_mode_invalid", message: "mode must be adaptive or deep" } } };
      }
      const session = startInterview(caseId, mode);
      repository.createInterviewSession(session, actorSource);
      return {
        status: 201,
        body: interviewState(session)
      };
    });
  });

  app.get("/api/interviews/:id", (request, response) => {
    const session = repository.getInterviewSession(request.params.id);
    if (!session) {
      response.status(404).json({ error: { code: "interview_not_found", message: "interview not found" } });
      return;
    }
    response.json(interviewState(session));
  });

  app.post("/api/interview/:id/mode", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/:id/mode", (actorSource) => {
      const session = repository.getInterviewSession(request.params.id);
      if (!session || session.caseId !== String(request.body.caseId ?? "")) {
        return { status: 404, body: { error: { code: "interview_not_found", message: "interview not found for this case" } } };
      }
      const mode = String(request.body.mode ?? "");
      if (mode !== "adaptive" && mode !== "deep") {
        return { status: 422, body: { error: { code: "interview_mode_invalid", message: "mode must be adaptive or deep" } } };
      }
      try {
        const changed = changeInterviewMode(session, mode);
        repository.saveInterviewSession(changed, actorSource, "interview_mode_changed", { previousMode: session.mode, mode });
        return { status: 200, body: interviewState(changed) };
      } catch (error) {
        return { status: 409, body: { error: { code: "interview_mode_conflict", message: error instanceof Error ? error.message : "interview mode conflict" } } };
      }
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
          body: { ...interviewState(updated), answeredQuestionId: questionId }
        };
      } catch (error) {
        const message = error instanceof z.ZodError
          ? questionId === "horizon_end"
            ? "Enter a future date in YYYY-MM-DD format."
            : error.issues[0]?.message ?? "This answer is not valid."
          : error instanceof Error
            ? error.message
            : "invalid interview answer";
        return {
          status: 422,
          body: {
            error: {
              code: "invalid_interview_answer",
              message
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
      const targetOutcomeWasSupplied = Object.prototype.hasOwnProperty.call(request.body, "targetOutcome");
      const targetOutcome = targetOutcomeWasSupplied ? String(request.body.targetOutcome ?? "").trim() : world.case.userGoal;
      if (!targetOutcome) {
        return { status: 400, body: { error: { code: "target_outcome_required", message: "targetOutcome must not be blank" } } };
      }
      if (session.status === "compiled") {
        return {
          status: 409,
          body: { error: { code: "interview_already_compiled", message: "interview was already compiled" } }
        };
      }
      try {
        // A review-time correction remains a preview until the same value is explicitly approved.
        const compilationBase = targetOutcome === world.case.userGoal
          ? world
          : {
              ...world,
              case: { ...world.case, userGoal: targetOutcome },
              outcome: { ...world.outcome, targetOutcome }
            };
        const proposed = compileInterview(compilationBase, session, actorSource);
        const validation = validatePlanningWorld(proposed);
        if (!validation.ok) {
          return {
            status: 422,
            body: { error: { code: "compiled_world_invalid", message: validation.errors.join("; ") }, validation }
          };
        }
        const proposedChanges = {
          targetOutcome: proposed.outcome.targetOutcome,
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
          `Approved ${session.mode} interview compilation ${interviewId}.`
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

  app.post("/api/cases/:id/outcome-revision", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/outcome-revision", (actorSource) => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const preview = previewOutcomeContractRevision(world, request.body.revision);
        if (request.body.approve !== true) {
          return {
            status: 200,
            body: { caseId: world.case.id, committed: false, proposedChangesRequireApproval: true, preview }
          };
        }
        const proposed = applyOutcomeContractRevision(
          world,
          request.body.revision,
          String(request.body.previewHash ?? ""),
          actorSource
        );
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "approved_replan",
          `Approved outcome contract revision ${preview.previewHash}; invalidated ${preview.invalidatedRouteAssessmentIds.length} route assessment${preview.invalidatedRouteAssessmentIds.length === 1 ? "" : "s"}.`
        );
        return {
          status: 200,
          body: {
            caseId: world.case.id,
            committed: true,
            proposedChangesRequireApproval: true,
            preview,
            versionId: committed.planVersions.at(-1)?.id,
            world: committed
          }
        };
      } catch (error) {
        const stale = request.body.approve === true && /stale|match/.test(error instanceof Error ? error.message : "");
        return {
          status: stale ? 409 : 422,
          body: {
            error: {
              code: stale ? "outcome_revision_preview_mismatch" : "invalid_outcome_revision",
              message: error instanceof Error ? error.message : "outcome contract revision failed"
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
        const purpose = purposeForCase(request.body.purpose, "financial_runway", caseId);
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
          if (purpose && !omndiction.forecastWithPurpose) {
            throw new TypeError("purpose-bound financial forecasts are unavailable");
          }
          const result = purpose
            ? await omndiction.forecastWithPurpose!(scenario, policyId, purpose, {
              seed,
              samples,
              signal: cancellation.signal
            })
            : await omndiction.forecast(scenario, policyId, { seed, samples, signal: cancellation.signal });
          if (result.run.scenario_id !== scenario.scenario_id || result.run.policy_id !== policyId) {
            throw new Error("Omndiction response does not match the requested scenario and policy");
          }
          if (purpose && hasAnalysisReceipt(result)) {
            isaRepository.appendAnalysisReceipt({
              purpose,
              receipt: result.analysisReceipt,
              receiptHash: result.analysisReceiptHash,
              ingestedAt: new Date().toISOString()
            });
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
            scenarioHashes: [...new Set(result.run.forecasts.map((forecast) => forecast.scenario_hash))],
            ...(hasAnalysisReceipt(result) ? { analysisReceiptHash: result.analysisReceiptHash } : {})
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
            scenario,
            sourceWorldVersionId: world.planVersions.at(-1)?.id,
            evidenceSnapshotIds: scenario.evidence_ids,
            policyId: result.run.policy_id,
            runId: result.run.run_id,
            forecastIds: result.run.forecasts.map((forecast) => forecast.forecast_id),
            forecasts: result.run.forecasts,
            domainOutput: result.run.domain_output,
            ledgerEntries: result.ledgerEntries,
            ...(hasAnalysisReceipt(result) ? {
              analysisPurposeSliceId: result.analysisReceipt.purpose.sliceId,
              analysisReceipt: result.analysisReceipt,
              analysisReceiptHash: result.analysisReceiptHash
            } : {})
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
              purpose
                ? "Purpose-bound policy forecasts are analytical context; they neither close criteria nor become route-choice weights."
                : "Policy-conditioned outcome forecasts are separate estimates and are not normalized as route-choice weights.",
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
        const purpose = purposeForCase(request.body.purpose, "service_capacity", caseId);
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
          if (purpose && !omndiction.forecastCapacityWithPurpose) {
            throw new TypeError("purpose-bound capacity forecasts are unavailable");
          }
          const result = purpose
            ? await omndiction.forecastCapacityWithPurpose!(scenario, policyId, purpose, {
              seed,
              samples,
              signal: cancellation.signal
            })
            : await omndiction.forecastCapacity(scenario, policyId, {
              seed,
              samples,
              signal: cancellation.signal
            });
          if (result.run.scenario_id !== scenario.scenario_id || result.run.policy_id !== policyId) {
            throw new Error("Omndiction response does not match the requested capacity scenario and policy");
          }
          if (purpose && hasAnalysisReceipt(result)) {
            isaRepository.appendAnalysisReceipt({
              purpose,
              receipt: result.analysisReceipt,
              receiptHash: result.analysisReceiptHash,
              ingestedAt: new Date().toISOString()
            });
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
            scenarioHashes: [...new Set(result.run.forecasts.map((forecast) => forecast.scenario_hash))],
            ...(hasAnalysisReceipt(result) ? { analysisReceiptHash: result.analysisReceiptHash } : {})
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
            scenario,
            sourceWorldVersionId: world.planVersions.at(-1)?.id,
            evidenceSnapshotIds: scenario.evidence_ids,
            policyId: result.run.policy_id,
            runId: result.run.run_id,
            forecastIds: result.run.forecasts.map((forecast) => forecast.forecast_id),
            forecasts: result.run.forecasts,
            domainOutput: result.run.domain_output,
            ledgerEntries: result.ledgerEntries,
            ...(hasAnalysisReceipt(result) ? {
              analysisPurposeSliceId: result.analysisReceipt.purpose.sliceId,
              analysisReceipt: result.analysisReceipt,
              analysisReceiptHash: result.analysisReceiptHash
            } : {})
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
              purpose
                ? "Purpose-bound capacity forecasts are analytical context; they neither close criteria nor become route-choice weights."
                : "Capacity and deadline forecasts remain separate policy-conditioned outcomes and are not normalized.",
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
  app.post("/api/forecasts/:forecastId/resolve", (request, response) => {
    const cancellation = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) cancellation.abort();
    });
    void executeMutation(request, response, "POST:/api/forecasts/:forecastId/resolve", async (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const forecastId = request.params.forecastId;
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const alreadyResolved = world.computationRuns.find(
        (run) => run.methodUsed === "omndiction:forecast_resolution" && run.outputs.forecastId === forecastId
      );
      if (alreadyResolved) {
        return {
          status: 409,
          body: {
            error: {
              code: "forecast_already_resolved",
              message: `forecast is already resolved by computation ${alreadyResolved.id}`
            }
          }
        };
      }
      let sourceRun: typeof world.computationRuns[number] | undefined;
      let forecast: ReturnType<typeof forecastSummarySchema.parse> | undefined;
      for (const run of world.computationRuns) {
        if (!Array.isArray(run.outputs.forecasts)) continue;
        for (const candidate of run.outputs.forecasts) {
          const parsed = forecastSummarySchema.safeParse(candidate);
          if (parsed.success && parsed.data.forecast_id === forecastId) {
            sourceRun = run;
            forecast = parsed.data;
            break;
          }
        }
        if (forecast) break;
      }
      if (!sourceRun || !forecast) {
        return {
          status: 404,
          body: { error: { code: "forecast_not_found", message: "forecast is not attached to this planning case" } }
        };
      }
      const scenario = sourceRun.outputs.scenario;
      if (!scenario || typeof scenario !== "object" || Array.isArray(scenario)) {
        return {
          status: 409,
          body: {
            error: {
              code: "forecast_resolution_metadata_missing",
              message: "this legacy computation predates frozen scenario attachment and cannot be resolved safely"
            }
          }
        };
      }
      const scenarioRecord = scenario as Record<string, unknown>;
      const evidenceIds: string[] = Array.isArray(request.body.evidenceIds)
        ? [
            ...new Set<string>(
              (request.body.evidenceIds as unknown[]).filter(
                (value: unknown): value is string => typeof value === "string"
              )
            )
          ]
        : [];
      const acceptedEvidenceIds = new Set(
        world.evidence
          .filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change")
          .map((item) => item.id)
      );
      if (evidenceIds.length === 0 || evidenceIds.some((evidenceId) => !acceptedEvidenceIds.has(evidenceId))) {
        return {
          status: 422,
          body: {
            error: {
              code: "accepted_resolution_evidence_required",
              message: "resolution requires at least one accepted evidence record from this case"
            }
          }
        };
      }
      const observedAt = String(request.body.observedAt ?? "");
      const observedTime = Date.parse(observedAt);
      if (!observedAt || !Number.isFinite(observedTime) || observedTime > Date.now()) {
        return {
          status: 422,
          body: {
            error: { code: "invalid_resolution_time", message: "observedAt must be a valid time that is not future" }
          }
        };
      }
      const source = String(request.body.source ?? "").trim();
      if (!source) {
        return { status: 422, body: { error: { code: "resolution_source_required", message: "source is required" } } };
      }
      const quality = String(request.body.quality ?? "unknown");
      if (!["low", "medium", "high", "unknown"].includes(quality)) {
        return {
          status: 422,
          body: { error: { code: "invalid_resolution_quality", message: "quality must be low, medium, high, or unknown" } }
        };
      }
      const resolutionContract = scenarioRecord.resolution;
      const resolutionDate =
        resolutionContract && typeof resolutionContract === "object" && !Array.isArray(resolutionContract)
          ? String((resolutionContract as Record<string, unknown>).resolution_date ?? "")
          : "";
      const actualBinary = request.body.actualBinary;
      const actualValue = request.body.actualValue;
      if (
        (forecast.prediction.prediction_type === "binary" && typeof actualBinary !== "boolean") ||
        (forecast.prediction.prediction_type === "continuous" &&
          (typeof actualValue !== "number" || !Number.isFinite(actualValue))) ||
        forecast.prediction.prediction_type === "scenario_distribution"
      ) {
        return {
          status: 422,
          body: {
            error: {
              code: "resolution_value_mismatch",
              message: `actual outcome must match ${forecast.prediction.prediction_type} forecast semantics`
            }
          }
        };
      }
      if (
        resolutionDate &&
        observedAt.slice(0, 10) < resolutionDate &&
        (forecast.prediction.prediction_type === "continuous" || actualBinary === false)
      ) {
        return {
          status: 422,
          body: {
            error: {
              code: "resolution_too_early",
              message: `a non-event or continuous outcome cannot resolve before ${resolutionDate}`
            }
          }
        };
      }
      const variables = Array.isArray(scenarioRecord.variables) ? scenarioRecord.variables : [];
      const targetName = forecast.event_id ?? forecast.target_variable;
      const targetVariable = variables.find(
        (candidate) =>
          candidate && typeof candidate === "object" && !Array.isArray(candidate) &&
          (candidate as Record<string, unknown>).name === forecast.target_variable
      ) as Record<string, unknown> | undefined;
      const unit = typeof targetVariable?.unit === "string" ? targetVariable.unit : undefined;
      const digest = hashJson({
        caseId,
        forecastId,
        observedAt,
        actualBinary,
        actualValue,
        evidenceIds: [...evidenceIds].sort()
      }).slice(0, 32);
      const observationId = `observation:${digest}`;
      const resolutionId = `resolution:${digest}`;
      const scoreId = `score:${digest}`;
      let bundle: Awaited<ReturnType<OmndictionGateway["resolveForecast"]>>;
      try {
        bundle = await omndiction.resolveForecast(
          {
            observation: {
              contract_version: "1.0",
              observation_id: observationId,
              scenario_id: String(scenarioRecord.scenario_id ?? forecast.scenario_id),
              observed_at: observedAt,
              available_at: new Date().toISOString(),
              variable: targetName ?? "resolved_outcome",
              value: forecast.prediction.prediction_type === "binary" ? actualBinary : actualValue,
              unit,
              source,
              provenance: evidenceIds.map((evidenceId) => `omnplanning-evidence:${evidenceId}`),
              quality: quality as "low" | "medium" | "high" | "unknown"
            },
            resolution: {
              contract_version: "1.0",
              resolution_id: resolutionId,
              forecast_id: forecastId,
              resolved_at: observedAt,
              status: "resolved",
              actual_binary: forecast.prediction.prediction_type === "binary" ? actualBinary : undefined,
              actual_value: forecast.prediction.prediction_type === "continuous" ? actualValue : undefined,
              unit,
              observation_ids: [observationId],
              resolver: `${actorSource.actorId} via ${actorSource.source}`,
              notes: String(request.body.notes ?? "")
            },
            scoreId
          },
          { signal: cancellation.signal }
        );
      } catch (error) {
        const unavailableError = error instanceof OmndictionUnavailableError;
        return {
          status: unavailableError ? 503 : 422,
          body: {
            error: {
              code: unavailableError ? error.code : "omndiction_resolution_failed",
              message: error instanceof Error ? error.message : "Omndiction resolution failed"
            },
            reducedMode: true
          }
        };
      }
      const recordedAt = new Date().toISOString();
      const resolutionRun = {
        id: randomUUID(),
        schemaVersion: 1 as const,
        createdAt: recordedAt,
        actorSource,
        provenance: [
          `source-computation:${sourceRun.id}`,
          `forecast:${forecastId}`,
          ...evidenceIds.map((evidenceId) => `evidence:${evidenceId}`)
        ],
        methodUsed: "omndiction:forecast_resolution",
        inputSchemaVersions: [1],
        inputsHash: hashJson({ forecastId, observation: bundle.observation, resolution: bundle.resolution }),
        codeModelVersion: forecast.model_version,
        outputs: {
          sourceComputationRunId: sourceRun.id,
          forecastId,
          prediction: forecast.prediction,
          evidenceSnapshotIds: sourceRun.outputs.evidenceSnapshotIds ?? [],
          resolutionEvidenceIds: evidenceIds,
          observation: bundle.observation,
          resolution: bundle.resolution,
          score: bundle.score
        },
        diagnostics: ["Resolved against accepted evidence through Omndiction's immutable forecast ledger."],
        uncertaintyStatus: "narrow" as const,
        warnings: ["A proper score evaluates this frozen forecast; it does not rewrite the original prediction."],
        disagreementWithOtherMethods: [],
        computationalBudget: { maxWallClockSeconds: 10, memoryCeilingMb: 128 },
        outcomeStatus: "completed" as const
      };
      repository.appendAuditEvent({
        id: randomUUID(),
        caseId,
        eventType: "computation_recorded",
        actorSource,
        payload: { method: resolutionRun.methodUsed, forecastId, scoreId },
        createdAt: recordedAt
      });
      const committed = repository.commitWorld(
        { ...world, computationRuns: [...world.computationRuns, resolutionRun] },
        actorSource,
        "computation",
        `Resolved forecast ${forecastId} with accepted evidence and recorded ${bundle.score.rule} score.`
      );
      return {
        status: 200,
        body: {
          caseId,
          forecastId,
          computationRunId: resolutionRun.id,
          versionId: committed.planVersions.at(-1)?.id,
          bundle
        }
      };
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
  app.post("/api/routes/plan", (request, response) => {
    void executeMutation(request, response, "POST:/api/routes/plan", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      if (!request.body.routePlanning) {
        return {
          status: 422,
          body: {
            error: {
              code: "route_planning_contract_required",
              message: "A structured routePlanning contract with confirmed preferences is required."
            }
          }
        };
      }
      try {
        const result = planRoutes(world, request.body.routePlanning);
        if (request.body.approve !== true) {
          return {
            status: 200,
            body: {
              caseId,
              committed: false,
              proposedChangesRequireApproval: true,
              routePlanning: result
            }
          };
        }
        if (String(request.body.previewHash ?? "") !== result.previewHash) {
          return {
            status: 409,
            body: {
              error: {
                code: "route_plan_preview_mismatch",
                message: "Approval must name the exact route-planning preview hash produced for the current plan version."
              }
            }
          };
        }
        const proposed = applyRoutePlanningResult(world, result, result.previewHash, actorSource);
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "approved_replan",
          `Approved backwards route plan using ${result.comparison.decisionRule}; recommendation status ${result.comparison.recommendationStatus}.`
        );
        return {
          status: 200,
          body: {
            caseId,
            committed: true,
            proposedChangesRequireApproval: true,
            versionId: committed.planVersions.at(-1)?.id,
            routePlanning: result,
            world: committed
          }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "route_planning_failed",
              message: error instanceof Error ? error.message : "route planning failed"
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
  app.post("/api/tasks/:taskId/gates/:gateId/resolve", (request, response) => {
    void executeMutation(request, response, "POST:/api/tasks/:taskId/gates/:gateId/resolve", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = resolveTaskActivationGate(world, request.params.taskId, request.params.gateId, request.body);
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Resolved activation gate ${request.params.gateId} for task ${request.params.taskId}: ${String(request.body.rationale)}`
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
          body: { error: { code: "invalid_task_gate_resolution", message: error instanceof Error ? error.message : "invalid task gate resolution" } }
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
  function validateEvidenceReferences(
    world: NonNullable<ReturnType<PlanningRepository["getWorld"]>>,
    evidence: {
      affectedRoutes: string[];
      dependencyLinks: string[];
      duplicateEvidenceLinks: string[];
      proposedUpdateRule?: { target: { entityType: string; entityId?: string } };
    }
  ): { code: string; message: string } | undefined {
    const routeIds = new Set(world.routes.map((route) => route.id));
    const unknownRoutes = evidence.affectedRoutes.filter((routeId) => !routeIds.has(routeId));
    const updateTarget = evidence.proposedUpdateRule?.target;
    if (updateTarget?.entityType === "route" && updateTarget.entityId && !routeIds.has(updateTarget.entityId)) {
      unknownRoutes.push(updateTarget.entityId);
    }
    if (unknownRoutes.length) {
      return { code: "unknown_evidence_target", message: `Evidence refers to unknown routes: ${[...new Set(unknownRoutes)].join(", ")}` };
    }
    const acceptedIds = new Set(world.evidence.map((item) => item.id));
    const links = [...evidence.dependencyLinks, ...evidence.duplicateEvidenceLinks];
    const unknownLinks = links.filter((id) => !acceptedIds.has(id));
    if (unknownLinks.length) {
      return { code: "unknown_evidence_link", message: `Evidence links must refer to accepted evidence records: ${[...new Set(unknownLinks)].join(", ")}` };
    }
    const duplicateSet = new Set(evidence.duplicateEvidenceLinks);
    const contradictory = evidence.dependencyLinks.filter((id) => duplicateSet.has(id));
    if (contradictory.length) {
      return { code: "contradictory_evidence_link", message: `Evidence cannot label the same record dependent and duplicate: ${[...new Set(contradictory)].join(", ")}` };
    }
    return undefined;
  }

  function commitEvidenceChange(
    proposal: ReturnType<PlanningRepository["getEvidenceProposal"]> & {},
    world: NonNullable<ReturnType<PlanningRepository["getWorld"]>>,
    previewHash: string,
    actorSource: ActorSource
  ): StoredIdempotentResponse {
    const applied = applyEvidenceImpact(world, proposal, previewHash, actorSource);
    const committed = repository.commitWorld(
      applied.world,
      actorSource,
      "approved_replan",
      `Applied evidence update rule ${proposal.proposedUpdateRule?.id ?? "unknown"} from proposal ${proposal.id}.`
    );
    const versionId = committed.planVersions.at(-1)!.id;
    const marked = markEvidenceApplied(proposal, applied.evidence.id, versionId, actorSource);
    repository.saveEvidenceReview(marked);
    return {
      status: 200,
      body: {
        caseId: proposal.caseId,
        committed: true,
        proposedChangesRequireApproval: true,
        proposal: marked,
        evidence: applied.evidence,
        impactPreview: marked.impactPreview,
        versionId,
        planStateChanged: true,
        modelStateChanged: false,
        probabilityStateChanged: false
      }
    };
  }

  app.post("/api/replan", (request, response) => {
    void executeMutation(request, response, "POST:/api/replan", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const proposalId = String(request.body.evidenceProposalId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const proposal = repository.getEvidenceProposal(proposalId);
      if (!proposal || proposal.caseId !== caseId) {
        return { status: 404, body: { error: { code: "evidence_proposal_not_found", message: "evidence proposal not found for this case" } } };
      }
      if (proposal.status !== "change_proposed" || !proposal.impactPreview) {
        return { status: 409, body: { error: { code: "replan_not_ready", message: "evidence must be reviewed into a change proposal before replanning" } } };
      }
      if (request.body.approve !== true) {
        return {
          status: 200,
          body: {
            caseId,
            committed: false,
            proposedChangesRequireApproval: true,
            proposalId,
            impactPreview: proposal.impactPreview
          }
        };
      }
      try {
        return commitEvidenceChange(proposal, world, String(request.body.previewHash ?? ""), actorSource);
      } catch (error) {
        return { status: 409, body: { error: { code: "replan_conflict", message: error instanceof Error ? error.message : "replan conflict" } } };
      }
    });
  });

  app.post("/api/evidence/ingest", (request, response) => {
    void executeMutation(request, response, "POST:/api/evidence/ingest", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const preview = previewEvidenceIngestion(request.body.ingestion);
        for (const evidence of preview.records) {
          const referenceError = validateEvidenceReferences(world, evidence);
          if (referenceError) return { status: 422, body: { error: referenceError } };
        }
        const existingSourceIds = new Set(repository.listEvidenceProposals(caseId).map((proposal) => proposal.sourceRecordId));
        const duplicates = preview.records.map((record) => record.sourceRecordId).filter((id) => existingSourceIds.has(id));
        if (duplicates.length) {
          return { status: 409, body: { error: { code: "duplicate_source_record", message: `Source records were already proposed: ${duplicates.join(", ")}` } } };
        }
        if (request.body.approve !== true) {
          return { status: 200, body: { caseId, committed: false, proposedChangesRequireApproval: true, ingestionPreview: preview } };
        }
        if (String(request.body.previewHash ?? "") !== preview.previewHash) {
          return { status: 409, body: { error: { code: "ingestion_preview_mismatch", message: "ingestion preview hash does not match the supplied content" } } };
        }
        const proposals = preview.records.map((record) => createEvidenceProposal(caseId, record, actorSource));
        repository.createEvidenceProposals(proposals);
        return {
          status: 202,
          body: {
            caseId,
            committed: true,
            ingestionPreview: preview,
            proposals,
            modelStateChanged: false,
            planStateChanged: false,
            message: `${proposals.length} evidence proposal${proposals.length === 1 ? "" : "s"} entered the review queue; no plan or model state changed.`
          }
        };
      } catch (error) {
        return { status: 422, body: { error: { code: "invalid_evidence_ingestion", message: error instanceof Error ? error.message : "invalid evidence ingestion" } } };
      }
    });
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
        const referenceError = validateEvidenceReferences(world, proposal);
        if (referenceError) return { status: 422, body: { error: referenceError } };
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
      if ((decision !== "accept_no_change" && decision !== "propose_change" && decision !== "reject") || !rationale) {
        return {
          status: 400,
          body: {
            error: {
              code: "invalid_evidence_review",
              message: "decision must be accept_no_change, propose_change, or reject, with a non-empty rationale"
            }
          }
        };
      }
      try {
        const world = repository.getWorld(proposal.caseId);
        if (!world) {
          return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
        }
        const referenceError = validateEvidenceReferences(world, proposal);
        if (referenceError) return { status: 409, body: { error: referenceError } };
        const impactPreview = decision === "propose_change" ? previewEvidenceImpact(proposal, world) : undefined;
        const reviewed = reviewEvidenceProposal(proposal, decision, rationale, actorSource, impactPreview);
        let committedVersionId: string | undefined;
        if (reviewed.status === "accepted_no_change") {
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
            impactPreview,
            modelStateChanged: false,
            planStateChanged: reviewed.status === "accepted_no_change",
            committedVersionId,
            message:
              reviewed.status === "accepted_no_change"
                ? "Evidence was accepted into the ledger without changing a forecast or decision score."
                : reviewed.status === "change_proposed"
                  ? "The declared update rule produced a typed preview. The current plan remains unchanged until that exact preview is approved."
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

  app.post("/api/evidence/:proposalId/apply", (request, response) => {
    void executeMutation(request, response, "POST:/api/evidence/:proposalId/apply", (actorSource) => {
      const proposal = repository.getEvidenceProposal(request.params.proposalId);
      if (!proposal) {
        return { status: 404, body: { error: { code: "evidence_proposal_not_found", message: "evidence proposal not found" } } };
      }
      const world = repository.getWorld(proposal.caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        return commitEvidenceChange(proposal, world, String(request.body.previewHash ?? ""), actorSource);
      } catch (error) {
        return { status: 409, body: { error: { code: "evidence_apply_conflict", message: error instanceof Error ? error.message : "evidence apply conflict" } } };
      }
    });
  });

  app.post("/api/monitoring/checks", (request, response) => {
    void executeMutation(request, response, "POST:/api/monitoring/checks", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = createMonitoringCheck(world, request.body.check, actorSource);
        const check = proposed.monitoring.checks.at(-1)!;
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Created ${check.kind.replace("_", "-")} monitoring check ${check.id}: ${check.label}`
        );
        return {
          status: 201,
          body: { caseId, check: committed.monitoring.checks.find((item) => item.id === check.id), versionId: committed.planVersions.at(-1)?.id }
        };
      } catch (error) {
        return { status: 422, body: { error: { code: "invalid_monitoring_check", message: error instanceof Error ? error.message : "invalid monitoring check" } } };
      }
    });
  });

  app.patch("/api/monitoring/checks/:checkId", (request, response) => {
    void executeMutation(request, response, "PATCH:/api/monitoring/checks/:checkId", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = updateMonitoringCheck(world, request.params.checkId, request.body.check, actorSource);
        const check = proposed.monitoring.checks.find((item) => item.id === request.params.checkId)!;
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Updated monitoring check ${check.id}: ${check.label}`
        );
        return {
          status: 200,
          body: { caseId, check: committed.monitoring.checks.find((item) => item.id === check.id), versionId: committed.planVersions.at(-1)?.id }
        };
      } catch (error) {
        return { status: 422, body: { error: { code: "invalid_monitoring_check", message: error instanceof Error ? error.message : "invalid monitoring check" } } };
      }
    });
  });

  app.delete("/api/monitoring/checks/:checkId", (request, response) => {
    void executeMutation(request, response, "DELETE:/api/monitoring/checks/:checkId", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const check = world.monitoring.checks.find((item) => item.id === request.params.checkId);
        const proposed = deleteMonitoringCheck(world, request.params.checkId, actorSource);
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Deleted monitoring check ${request.params.checkId}: ${check?.label ?? "unknown check"}`
        );
        return { status: 200, body: { caseId, deletedCheckId: request.params.checkId, versionId: committed.planVersions.at(-1)?.id } };
      } catch (error) {
        return { status: 422, body: { error: { code: "invalid_monitoring_check", message: error instanceof Error ? error.message : "invalid monitoring check" } } };
      }
    });
  });

  app.post("/api/monitoring/evaluate", (request, response) => {
    void executeMutation(request, response, "POST:/api/monitoring/evaluate", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const result = evaluateMonitoringChecks(world, actorSource);
      if (result.changedIds.length === 0) {
        return {
          status: 200,
          body: { caseId, committed: false, changedIds: [], checks: world.monitoring.checks, versionId: world.planVersions.at(-1)?.id }
        };
      }
      const committed = repository.commitWorld(
        result.world,
        actorSource,
        "manual_edit",
        `Evaluated monitoring checks and changed ${result.changedIds.length} due-date state${result.changedIds.length === 1 ? "" : "s"}.`
      );
      return {
        status: 200,
        body: { caseId, committed: true, changedIds: result.changedIds, checks: committed.monitoring.checks, versionId: committed.planVersions.at(-1)?.id }
      };
    });
  });

  app.post("/api/monitoring/checks/:checkId/transition", (request, response) => {
    void executeMutation(request, response, "POST:/api/monitoring/checks/:checkId/transition", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const status = String(request.body.status ?? "");
      if (status !== "watching" && status !== "triggered" && status !== "cleared") {
        return { status: 422, body: { error: { code: "invalid_monitoring_transition", message: "status must be watching, triggered, or cleared" } } };
      }
      try {
        const proposed = transitionMonitoringCheck(
          world,
          request.params.checkId,
          status,
          String(request.body.rationale ?? ""),
          Array.isArray(request.body.evidenceIds) ? request.body.evidenceIds : [],
          actorSource
        );
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Monitoring check ${request.params.checkId} transitioned to ${status}: ${String(request.body.rationale ?? "")}`
        );
        return {
          status: 200,
          body: { caseId, check: committed.monitoring.checks.find((item) => item.id === request.params.checkId), versionId: committed.planVersions.at(-1)?.id }
        };
      } catch (error) {
        return { status: 422, body: { error: { code: "invalid_monitoring_transition", message: error instanceof Error ? error.message : "invalid monitoring transition" } } };
      }
    });
  });

  app.post("/api/reinterview/prompts", (request, response) => {
    void executeMutation(request, response, "POST:/api/reinterview/prompts", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = createReinterviewPrompt(world, request.body.prompt, actorSource);
        const prompt = proposed.reinterviewQueue.at(-1)!;
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Added reinterview prompt ${prompt.id}: ${prompt.question}`
        );
        return {
          status: 201,
          body: { caseId, prompt: committed.reinterviewQueue.find((item) => item.id === prompt.id), versionId: committed.planVersions.at(-1)?.id }
        };
      } catch (error) {
        return { status: 422, body: { error: { code: "invalid_reinterview_prompt", message: error instanceof Error ? error.message : "invalid reinterview prompt" } } };
      }
    });
  });

  app.post("/api/reinterview/prompts/:promptId/respond", (request, response) => {
    void executeMutation(request, response, "POST:/api/reinterview/prompts/:promptId/respond", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const preview = previewReinterviewResponse(
          world,
          request.params.promptId,
          request.body.answer,
          request.body.rationale
        );
        if (request.body.approve !== true) {
          return {
            status: 200,
            body: { caseId, committed: false, proposedChangesRequireApproval: true, preview }
          };
        }
        if (String(request.body.previewHash ?? "") !== preview.previewHash) {
          return {
            status: 409,
            body: { error: { code: "reinterview_preview_mismatch", message: "the approved response preview is stale or does not match the current answer" } }
          };
        }
        const proposed = applyReinterviewResponse(world, preview, actorSource);
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "approved_replan",
          `Approved response to reinterview prompt ${request.params.promptId}.`
        );
        return {
          status: 200,
          body: {
            caseId,
            committed: true,
            proposedChangesRequireApproval: true,
            prompt: committed.reinterviewQueue.find((item) => item.id === request.params.promptId),
            versionId: committed.planVersions.at(-1)?.id,
            world: committed
          }
        };
      } catch (error) {
        return { status: 409, body: { error: { code: "reinterview_response_conflict", message: error instanceof Error ? error.message : "reinterview response conflict" } } };
      }
    });
  });

  app.post("/api/reinterview/prompts/:promptId/dismiss", (request, response) => {
    void executeMutation(request, response, "POST:/api/reinterview/prompts/:promptId/dismiss", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = dismissReinterviewPrompt(
          world,
          request.params.promptId,
          String(request.body.rationale ?? ""),
          actorSource
        );
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          `Dismissed reinterview prompt ${request.params.promptId}: ${String(request.body.rationale ?? "")}`
        );
        return {
          status: 200,
          body: { caseId, prompt: committed.reinterviewQueue.find((item) => item.id === request.params.promptId), versionId: committed.planVersions.at(-1)?.id }
        };
      } catch (error) {
        return { status: 409, body: { error: { code: "reinterview_dismissal_conflict", message: error instanceof Error ? error.message : "reinterview dismissal conflict" } } };
      }
    });
  });

  app.post("/api/cases/:id/notifications/sync", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/notifications/sync", (actorSource) => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const notifications = repository.syncNotifications(world.case.id, notificationCandidates(world), actorSource);
      return { status: 200, body: { caseId: world.case.id, notifications } };
    });
  });

  app.post("/api/cases/:id/notification-preferences", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/notification-preferences", (actorSource) => {
      const world = repository.getWorld(request.params.id);
      if (!world || String(request.body.caseId ?? "") !== request.params.id) {
        return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      }
      try {
        const proposed = updateNotificationPreferences(world, request.body.preferences, actorSource);
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "manual_edit",
          "Updated per-case notification preferences."
        );
        return {
          status: 200,
          body: {
            caseId: world.case.id,
            preferences: committed.monitoring.notificationPreferences,
            versionId: committed.planVersions.at(-1)?.id
          }
        };
      } catch (error) {
        return { status: 422, body: { error: { code: "notification_preferences_invalid", message: error instanceof Error ? error.message : "notification preferences invalid" } } };
      }
    });
  });

  app.post("/api/cases/:id/assistant/proposals", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/assistant/proposals", async (actorSource) => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposal = await buildAssistantProposal(world, request.body.boundary ?? {}, assistantProvider);
        repository.createAssistantProposal(proposal, actorSource);
        return { status: 201, body: { caseId: world.case.id, proposal } };
      } catch (error) {
        return { status: 422, body: { error: { code: "assistant_boundary_rejected", message: error instanceof Error ? error.message : "assistant boundary rejected" } } };
      }
    });
  });

  app.get("/api/cases/:id/assistant/proposals", (request, response) => {
    if (!repository.getWorld(request.params.id)) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    response.json({ caseId: request.params.id, proposals: repository.listAssistantProposals(request.params.id) });
  });

  app.post("/api/assistant/proposals/:proposalId/review", (request, response) => {
    void executeMutation(request, response, "POST:/api/assistant/proposals/:proposalId/review", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const proposal = repository.getAssistantProposal(request.params.proposalId);
      const world = repository.getWorld(caseId);
      if (!proposal || proposal.caseId !== caseId || !world) {
        return { status: 404, body: { error: { code: "assistant_proposal_not_found", message: "assistant proposal not found" } } };
      }
      const decision = request.body.decision;
      if (decision !== "apply" && decision !== "reject") {
        return { status: 422, body: { error: { code: "assistant_review_invalid", message: "decision must be apply or reject" } } };
      }
      try {
        const reviewed = reviewAssistantProposal(
          proposal,
          decision === "apply" ? "applied" : "rejected",
          String(request.body.proposalHash ?? ""),
          String(request.body.rationale ?? ""),
          actorSource
        );
        let versionId: string | undefined;
        if (decision === "apply") {
          if (!proposal.response.suggestedQuestion) throw new Error("assistant proposal contains no bounded interview question to apply");
          const proposed = createReinterviewPrompt(world, proposal.response.suggestedQuestion, actorSource);
          repository.db.transaction(() => {
            const committed = repository.commitWorld(
              proposed,
              actorSource,
              "manual_edit",
              `Applied assistant proposal ${proposal.id} as a review question.`
            );
            versionId = committed.planVersions.at(-1)?.id;
            repository.saveAssistantProposalReview(reviewed, actorSource);
          })();
        } else {
          repository.saveAssistantProposalReview(reviewed, actorSource);
        }
        return { status: 200, body: { caseId, proposal: reviewed, versionId } };
      } catch (error) {
        return { status: 409, body: { error: { code: "assistant_review_conflict", message: error instanceof Error ? error.message : "assistant review conflict" } } };
      }
    });
  });

  app.post("/api/analysis/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/analysis/preview", () => {
      const caseId = String(request.body.caseId ?? "");
      const world = repository.getWorld(caseId);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const result = runKernelPreview(request.body.request);
        if (result.kernel === "robust_route_scoring") {
          const worldRouteIds = new Set(world.routes.map((route) => route.id));
          const unknown = result.routes.find((route) => !worldRouteIds.has(route.routeId));
          if (unknown) throw new Error(`robust analysis references route outside the case: ${unknown.routeId}`);
        }
        return {
          status: 200,
          body: {
            caseId,
            committed: false,
            worldVersionId: world.planVersions.at(-1)?.id,
            result
          }
        };
      } catch (error) {
        return {
          status: 422,
          body: {
            error: {
              code: "analysis_contract_invalid",
              message: validationErrorMessage(error, "analysis contract invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/domain-packs/debt-payoff/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/domain-packs/debt-payoff/preview", () => {
      const caseId = String(request.body.caseId ?? "");
      if (caseId && !repository.getWorld(caseId)) {
        return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      }
      try {
        return { status: 200, body: { committed: false, result: planDebtPayoff(request.body.request) } };
      } catch (error) {
        return {
          status: 400,
          body: {
            error: {
              code: "debt_payoff_contract_invalid",
              message: validationErrorMessage(error, "debt payoff contract invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/cases/:id/domain-packs/debt-payoff/approval-preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/domain-packs/debt-payoff/approval-preview", () => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        return { status: 200, body: previewDebtPayoffIntegration(world, request.body.request) };
      } catch (error) {
        return {
          status: 400,
          body: {
            error: {
              code: "debt_payoff_approval_preview_invalid",
              message: validationErrorMessage(error, "debt payoff approval preview invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/cases/:id/domain-packs/debt-payoff/approve", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/domain-packs/debt-payoff/approve", (actorSource) => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        const proposed = applyDebtPayoffIntegration(
          world,
          request.body.request,
          String(request.body.previewHash ?? ""),
          actorSource
        );
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "computation",
          `Approved exact debt-payoff strategy ${String(request.body.request?.selectedStrategy ?? "")}.`
        );
        return {
          status: 200,
          body: {
            committed: true,
            caseId: committed.case.id,
            selectedStrategy: request.body.request?.selectedStrategy,
            approvedPreviewHash: request.body.previewHash,
            world: committed
          }
        };
      } catch (error) {
        return {
          status: 409,
          body: {
            error: {
              code: "debt_payoff_approval_conflict",
              message: validationErrorMessage(error, "debt payoff approval conflict")
            }
          }
        };
      }
    });
  });

  app.post("/api/methods/analyze", (request, response) => {
    void executeMutation(request, response, "POST:/api/methods/analyze", () => {
      try {
        return {
          status: 200,
          body: {
            committed: false,
            result: analyzePlanningMethods(request.body.request)
          }
        };
      } catch (error) {
        return {
          status: 400,
          body: {
            error: {
              code: "planning_method_contract_invalid",
              message: validationErrorMessage(error, "planning method contract invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/methods/tasks/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/methods/tasks/preview", () => {
      try {
        return { status: 200, body: previewMethodTaskProposal(request.body.request) };
      } catch (error) {
        return {
          status: 400,
          body: { error: { code: "method_task_proposal_invalid", message: validationErrorMessage(error, "method task proposal invalid") } }
        };
      }
    });
  });

  app.get("/api/projects/examples/twenty-projects", (_request, response) => {
    const examplePath = resolve(findPackageRoot(import.meta.url), "examples/project-dogfood-corpus.json");
    if (!existsSync(examplePath)) {
      response.status(404).json({
        error: {
          code: "project_example_unavailable",
          message: "The packaged twenty-project example corpus is unavailable."
        }
      });
      return;
    }
    response.json(JSON.parse(readFileSync(examplePath, "utf8")));
  });

  app.get("/api/projects/examples/life-goals", (_request, response) => {
    const examplePath = resolve(findPackageRoot(import.meta.url), "examples/life-goal-dogfood-corpus.json");
    if (!existsSync(examplePath)) {
      response.status(404).json({
        error: {
          code: "life_goal_example_unavailable",
          message: "The packaged twenty-life-goal example corpus is unavailable."
        }
      });
      return;
    }
    response.json(JSON.parse(readFileSync(examplePath, "utf8")));
  });

  app.post("/api/projects/analyze", (request, response) => {
    void executeMutation(request, response, "POST:/api/projects/analyze", () => {
      try {
        const analysis = analyzeProjectCorpus(request.body.request);
        return {
          status: 200,
          body: request.body.detail === "compact" ? compactProjectCorpusAnalysis(analysis) : analysis
        };
      } catch (error) {
        return {
          status: 400,
          body: {
            error: {
              code: "project_corpus_contract_invalid",
              message: validationErrorMessage(error, "project corpus contract invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/projects/artifacts/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/projects/artifacts/preview", () => {
      try {
        return { status: 200, body: previewProjectArtifact(request.body.request) };
      } catch (error) {
        return {
          status: 400,
          body: { error: { code: "project_artifact_contract_invalid", message: validationErrorMessage(error, "project artifact contract invalid") } }
        };
      }
    });
  });

  app.post("/api/projects/revisions/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/projects/revisions/preview", () => {
      try {
        return { status: 200, body: previewProjectRevision(request.body.request) };
      } catch (error) {
        return {
          status: 400,
          body: { error: { code: "project_revision_contract_invalid", message: validationErrorMessage(error, "project revision contract invalid") } }
        };
      }
    });
  });

  app.post("/api/cases/:id/projects/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/projects/preview", () => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      try {
        return {
          status: 200,
          body: previewProjectIntegration(world, request.body.request, String(request.body.projectId ?? ""))
        };
      } catch (error) {
        return {
          status: 400,
          body: {
            error: {
              code: "project_integration_preview_invalid",
              message: validationErrorMessage(error, "project integration preview invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/cases/:id/projects/approve", (request, response) => {
    void executeMutation(request, response, "POST:/api/cases/:id/projects/approve", (actorSource) => {
      const world = repository.getWorld(request.params.id);
      if (!world) return { status: 404, body: { error: { code: "case_not_found", message: "case not found" } } };
      const projectId = String(request.body.projectId ?? "");
      try {
        const proposed = applyProjectIntegration(
          world,
          request.body.request,
          projectId,
          String(request.body.previewHash ?? ""),
          actorSource
        );
        const committed = repository.commitWorld(
          proposed,
          actorSource,
          "computation",
          `Approved exhaustive project analysis for ${projectId}.`
        );
        return {
          status: 200,
          body: {
            committed: true,
            caseId: committed.case.id,
            projectId,
            approvedPreviewHash: request.body.previewHash,
            world: committed
          }
        };
      } catch (error) {
        return {
          status: 409,
          body: {
            error: {
              code: "project_integration_approval_conflict",
              message: validationErrorMessage(error, "project integration approval conflict")
            }
          }
        };
      }
    });
  });

  app.get("/api/portfolios", (_request, response) => {
    response.json({ portfolios: repository.listPortfolios().map((portfolio) => {
      try {
        const inspection = inspectPlanningPortfolio(repository, portfolio.id);
        return {
          id: portfolio.id,
          name: portfolio.request.name,
          outcome: portfolio.request.outcome,
          status: inspection.status,
          memberCount: portfolio.request.cases.length,
          currentVersionId: portfolio.currentVersionId,
          updatedAt: portfolio.updatedAt,
          changedCaseCount: inspection.changedCases.length
        };
      } catch (error) {
        return { id: portfolio.id, name: portfolio.request.name, status: "invalid", error: validationErrorMessage(error, "portfolio inspection failed") };
      }
    }) });
  });

  app.post("/api/portfolios/drafts", (request, response) => {
    void executeMutation(request, response, "POST:/api/portfolios/drafts", (actorSource) => {
      try {
        const preview = previewPlanningPortfolio(repository, request.body.request);
        const portfolio = repository.savePortfolioDraft(preview.request, actorSource);
        return { status: portfolio.currentVersionId ? 200 : 201, body: { committed: true, portfolio, preview } };
      } catch (error) {
        return { status: 422, body: { error: { code: "portfolio_draft_invalid", message: validationErrorMessage(error, "portfolio draft invalid") } } };
      }
    });
  });

  app.post("/api/portfolios/preview", (request, response) => {
    void executeMutation(request, response, "POST:/api/portfolios/preview", () => {
      try {
        return { status: 200, body: previewPlanningPortfolio(repository, request.body.request) };
      } catch (error) {
        return { status: 422, body: { error: { code: "portfolio_preview_invalid", message: validationErrorMessage(error, "portfolio preview invalid") } } };
      }
    });
  });

  app.post("/api/portfolios/:id/approve", (request, response) => {
    void executeMutation(request, response, "POST:/api/portfolios/:id/approve", (actorSource) => {
      if (request.body.request?.portfolioId !== request.params.id) return { status: 422, body: { error: { code: "portfolio_id_mismatch", message: "request portfolioId must exactly match the URL" } } };
      try {
        const version = approvePlanningPortfolio(
          repository,
          request.body.request,
          String(request.body.previewHash ?? ""),
          String(request.body.changeSummary ?? ""),
          actorSource
        );
        return { status: 200, body: { committed: true, portfolioId: request.params.id, version, inspection: inspectPlanningPortfolio(repository, request.params.id) } };
      } catch (error) {
        const message = validationErrorMessage(error, "portfolio approval failed");
        const notFound = /not found/.test(message);
        return { status: notFound ? 404 : 409, body: { error: { code: notFound ? "portfolio_not_found" : "portfolio_approval_conflict", message } } };
      }
    });
  });

  app.get("/api/portfolios/:id", (request, response) => {
    try {
      response.json(inspectPlanningPortfolio(repository, request.params.id));
    } catch (error) {
      response.status(404).json({ error: { code: "portfolio_not_found", message: validationErrorMessage(error, "portfolio not found") } });
    }
  });

  app.get("/api/portfolios/:id/versions", (request, response) => {
    if (!repository.getPortfolio(request.params.id)) response.status(404).json({ error: { code: "portfolio_not_found", message: "portfolio not found" } });
    else response.json({ versions: repository.listPortfolioVersions(request.params.id) });
  });

  app.get("/api/portfolios/:id/versions/:versionId", (request, response) => {
    const version = repository.getPortfolioVersion(request.params.id, request.params.versionId);
    if (!version) response.status(404).json({ error: { code: "portfolio_version_not_found", message: "portfolio version not found" } });
    else response.json(version);
  });

  app.post("/api/portfolios/:id/versions/:versionId/restore", (request, response) => {
    void executeMutation(request, response, "POST:/api/portfolios/:id/versions/:versionId/restore", (actorSource) => {
      try {
        const version = repository.getPortfolioVersion(request.params.id, request.params.versionId);
        if (!version) return { status: 404, body: { error: { code: "portfolio_version_not_found", message: "portfolio version not found" } } };
        previewPlanningPortfolio(repository, version.request);
        return { status: 200, body: { committed: true, restoredAs: "draft", portfolio: restorePortfolioVersionToDraft(repository, request.params.id, request.params.versionId, actorSource) } };
      } catch (error) {
        return { status: 409, body: { error: { code: "portfolio_version_restore_conflict", message: validationErrorMessage(error, "portfolio version restore failed") } } };
      }
    });
  });

  app.get("/api/portfolios/:id/ledger", (request, response) => {
    if (!repository.getPortfolio(request.params.id)) response.status(404).json({ error: { code: "portfolio_not_found", message: "portfolio not found" } });
    else response.json({ entries: repository.listPortfolioLedger(request.params.id) });
  });

  app.delete("/api/portfolios/:id", (request, response) => {
    void executeMutation(request, response, "DELETE:/api/portfolios/:id", () => {
      if (request.body.confirmPortfolioId !== request.params.id || request.body.confirmation !== "DELETE") {
        return { status: 422, body: { error: { code: "delete_confirmation_required", message: "confirmPortfolioId must exactly match the portfolio ID and confirmation must be DELETE" } } };
      }
      try {
        return { status: 200, body: repository.deletePortfolio(request.params.id) };
      } catch (error) {
        return { status: 404, body: { error: { code: "portfolio_not_found", message: validationErrorMessage(error, "portfolio not found") } } };
      }
    }, { persistResponse: false });
  });

  app.get("/api/cases/:id/notifications", (request, response) => {
    if (!repository.getWorld(request.params.id)) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    response.json({ caseId: request.params.id, notifications: repository.listNotifications(request.params.id) });
  });

  app.post("/api/notifications/:notificationId/attempt", (request, response) => {
    void executeMutation(request, response, "POST:/api/notifications/:notificationId/attempt", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      try {
        return { status: 200, body: { caseId, notification: repository.beginNotificationDelivery(caseId, request.params.notificationId, actorSource) } };
      } catch (error) {
        return { status: 409, body: { error: { code: "notification_delivery_conflict", message: error instanceof Error ? error.message : "notification delivery conflict" } } };
      }
    });
  });

  app.post("/api/notifications/:notificationId/acknowledge", (request, response) => {
    void executeMutation(request, response, "POST:/api/notifications/:notificationId/acknowledge", (actorSource) => {
      const caseId = String(request.body.caseId ?? "");
      const status = String(request.body.status ?? "");
      if (status !== "delivered" && status !== "failed" && status !== "dismissed") {
        return { status: 422, body: { error: { code: "notification_status_invalid", message: "status must be delivered, failed, or dismissed" } } };
      }
      try {
        return {
          status: 200,
          body: {
            caseId,
            notification: repository.acknowledgeNotification(
              caseId,
              request.params.notificationId,
              status,
              String(request.body.rationale ?? ""),
              actorSource
            )
          }
        };
      } catch (error) {
        return { status: 409, body: { error: { code: "notification_acknowledgment_conflict", message: error instanceof Error ? error.message : "notification acknowledgment conflict" } } };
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

  app.get("/api/cases/:id/exports/dossier.html", (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    response.setHeader("content-disposition", `attachment; filename="omnplanning-${world.case.id}-dossier.html"`);
    response.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    response.setHeader("x-content-type-options", "nosniff");
    response.type("text/html").send(dossierHtml(world));
  });

  app.get("/api/cases/:id/exports/dossier.pdf", async (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    try {
      const pdf = await dossierPdf(world);
      response.setHeader("content-disposition", `attachment; filename="omnplanning-${world.case.id}-dossier.pdf"`);
      response.type("application/pdf").send(pdf);
    } catch (error) {
      response.status(500).json({ error: { code: "pdf_export_failed", message: error instanceof Error ? error.message : "PDF export failed" } });
    }
  });

  const caseExport = (
    filename: string,
    contentType: string,
    render: (world: ReturnType<PlanningRepository["getWorld"]> & object) => string
  ) => (request: Request, response: Response) => {
    const world = repository.getWorld(String(request.params.id));
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    response.setHeader("content-disposition", `attachment; filename="omnplanning-${world.case.id}-${filename}"`);
    response.type(contentType).send(render(world));
  };

  app.get("/api/cases/:id/exports/world.json", caseExport("world.json", "application/json", (world) => JSON.stringify(world, null, 2)));
  app.get("/api/cases/:id/exports/task-register.csv", caseExport("task-register.csv", "text/csv", taskListCsv));
  app.get("/api/cases/:id/exports/decisions.csv", caseExport("decisions.csv", "text/csv", decisionListCsv));
  app.get("/api/cases/:id/exports/evidence.csv", caseExport("evidence.csv", "text/csv", evidenceListCsv));
  app.get("/api/cases/:id/exports/monitoring.csv", caseExport("monitoring.csv", "text/csv", monitoringListCsv));

  app.get("/api/cases/:id/operating-guide", (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    try {
      response.json(buildOperatingGuide(world));
    } catch (error) {
      if (error instanceof OperatingGuideUnavailableError) {
        response.status(409).json({ error: { code: error.code, message: error.message } });
        return;
      }
      throw error;
    }
  });

  const operatingExport = (
    extension: string,
    contentType: string,
    render: (guide: ReturnType<typeof buildOperatingGuide>) => string
  ) => (request: Request, response: Response) => {
    const world = repository.getWorld(String(request.params.id));
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    try {
      const guide = buildOperatingGuide(world);
      response.setHeader("content-disposition", `attachment; filename="omnplanning-${world.case.id}-${extension}"`);
      response.type(contentType).send(render(guide));
    } catch (error) {
      if (error instanceof OperatingGuideUnavailableError) {
        response.status(409).json({ error: { code: error.code, message: error.message } });
        return;
      }
      throw error;
    }
  };

  app.get("/api/cases/:id/exports/operating-guide.md", operatingExport("operating-guide.md", "text/markdown", operatingGuideMarkdown));
  app.get("/api/cases/:id/exports/tasks.csv", operatingExport("tasks.csv", "text/csv", operatingTasksCsv));
  app.get("/api/cases/:id/exports/timeline.csv", operatingExport("timeline.csv", "text/csv", operatingTimelineCsv));
  app.get("/api/cases/:id/exports/graph.mmd", operatingExport("graph.mmd", "text/plain", operatingGraphMermaid));
  app.get("/api/cases/:id/exports/calendar.ics", (request, response) => {
    const world = repository.getWorld(request.params.id);
    if (!world) {
      response.status(404).json({ error: { code: "case_not_found", message: "case not found" } });
      return;
    }
    try {
      const calendar = operatingCalendarIcs(world, buildOperatingGuide(world));
      response.setHeader("content-disposition", `attachment; filename="omnplanning-${world.case.id}-calendar.ics"`);
      response.type("text/calendar").send(calendar);
    } catch (error) {
      response.status(409).json({ error: { code: "calendar_export_unavailable", message: error instanceof Error ? error.message : "calendar export unavailable" } });
    }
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

  app.get("/api/cases/:id/exports/version-diff.md", (request, response) => {
    const from = repository.getVersionSnapshot(request.params.id, String(request.query.from ?? ""));
    const to = repository.getVersionSnapshot(request.params.id, String(request.query.to ?? ""));
    if (!from || !to) {
      response.status(404).json({ error: { code: "version_not_found", message: "version not found" } });
      return;
    }
    response.setHeader("content-disposition", `attachment; filename="omnplanning-${request.params.id}-version-diff.md"`);
    response.type("text/markdown").send(versionDiffMarkdown(from, to));
  });

  app.get("/api/interview/:id/stream", async (request, response) => {
    const session = repository.getInterviewSession(request.params.id);
    if (!session) {
      response.status(404).json({ error: { code: "interview_not_found", message: "interview not found" } });
      return;
    }
    response.status(200);
    response.setHeader("content-type", "text/event-stream; charset=utf-8");
    response.setHeader("cache-control", "no-cache, no-transform");
    response.setHeader("connection", "keep-alive");
    response.setHeader("x-accel-buffering", "no");
    response.flushHeaders();
    response.write(`retry: 5000\n\nevent: state\ndata: ${JSON.stringify(interviewState(session))}\n\n`);
    const prompt = session.currentQuestionId ? questions[session.currentQuestionId].prompt : "";
    for (const [index, token] of prompt.split(/(?<=\s)/u).entries()) {
      if (response.destroyed) return;
      response.write(`event: question_token\ndata: ${JSON.stringify({ index, text: token })}\n\n`);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    if (!response.destroyed) response.end(`event: done\ndata: ${JSON.stringify({ interviewId: session.id, status: session.status })}\n\n`);
  });
  app.get("/api/compute/:id/stream", (_request, response) => {
    response.status(501).json(unavailable("computation_stream", "Phase 3+ durable compute jobs").body);
  });
  app.post("/api/interview/:id/cancel", (request, response) => {
    void executeMutation(request, response, "POST:/api/interview/:id/cancel", (actorSource) => {
      const session = repository.getInterviewSession(request.params.id);
      if (!session || session.caseId !== String(request.body.caseId ?? "")) {
        return { status: 404, body: { error: { code: "interview_not_found", message: "interview not found for this case" } } };
      }
      try {
        const cancelled = cancelInterview(session);
        if (cancelled !== session) repository.saveInterviewSession(cancelled, actorSource, "interview_cancelled", { previousStatus: session.status });
        return { status: 200, body: interviewState(cancelled) };
      } catch (error) {
        return { status: 409, body: { error: { code: "interview_cancellation_conflict", message: error instanceof Error ? error.message : "interview cancellation conflict" } } };
      }
    });
  });
  app.post("/api/compute/:id/cancel", (request, response) => {
    void executeMutation(request, response, "POST:/api/compute/:id/cancel", () =>
      unavailable("computation_cancellation", "Phase 3+ durable compute jobs")
    );
  });

  app.post("/api/ideal-states/preview", (request, response) => {
    try {
      const compiled = compileISAAuthoringRequest(request.body.request);
      response.json({
        committed: false,
        operation: "ideal-state.create",
        approvable: compiled.approvable,
        governance: compiled.governance,
        audit: auditISAReadiness(compiled.bundle),
        bundle: compiled.bundle,
        currentState: compiled.currentState
      });
    } catch (error) {
      response.status(400).json({ error: { code: "isa_authoring_invalid", message: validationErrorMessage(error, "ISA authoring request is invalid") } });
    }
  });

  app.post("/api/ideal-states", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-states", (actorSource) => {
      try {
        return {
          status: 201,
          body: createAuthoredISACandidate({
            repository: isaRepository,
            request: request.body.request,
            actorSource,
            ...(request.body.expiresAt ? { expiresAt: String(request.body.expiresAt) } : {})
          })
        };
      } catch (error) {
        return { status: 400, body: { error: { code: "isa_candidate_invalid", message: validationErrorMessage(error, "ISA candidate is invalid") } } };
      }
    });
  });

  app.get("/api/ideal-states/:artifactId", (request, response) => {
    try {
      response.json(showISA(isaRepository, { artifactId: request.params.artifactId }));
    } catch (error) {
      response.status(404).json({ error: { code: "isa_not_found", message: validationErrorMessage(error, "ISA not found") } });
    }
  });

  app.get("/api/ideal-states/:artifactId/criteria", (request, response) => {
    try {
      const page = isaRepository.browseCriteria({
        artifactId: request.params.artifactId,
        ...(request.query.query === undefined ? {} : { query: String(request.query.query) }),
        ...(request.query.parent === undefined ? {} : { parentId: String(request.query.parent) === "root" ? null : String(request.query.parent) }),
        ...(request.query.cursor === undefined ? {} : { cursor: String(request.query.cursor) }),
        ...(request.query.limit === undefined ? {} : { limit: Number(request.query.limit) })
      });
      const etag = `"${page.semanticRootHash}"`;
      response.setHeader("ETag", etag);
      response.setHeader("Cache-Control", "private, no-cache");
      if (request.headers["if-none-match"] === etag) { response.status(304).end(); return; }
      response.json(page);
    } catch (error) {
      response.status(400).json({ error: { code: "isa_criterion_browse_invalid", message: validationErrorMessage(error, "Criterion page is invalid") } });
    }
  });

  app.get("/api/ideal-states/:artifactId/criteria/:criterionId", (request, response) => {
    const criterion = isaRepository.getProjectedCriterion(request.params.artifactId, request.params.criterionId);
    if (!criterion) response.status(404).json({ error: { code: "isa_criterion_not_found", message: "Approved criterion not found" } });
    else response.json({ artifactId: request.params.artifactId, criterion });
  });

  app.get("/api/ideal-state-scopes/:scopeId", (request, response) => {
    try {
      response.json(showISA(isaRepository, { scopeId: request.params.scopeId }));
    } catch (error) {
      response.status(404).json({ error: { code: "isa_not_found", message: validationErrorMessage(error, "ISA not found") } });
    }
  });

  app.get("/api/ideal-state-candidates/:revisionId/audit", (request, response) => {
    const candidate = isaRepository.getCandidate(request.params.revisionId);
    if (!candidate) {
      response.status(404).json({ error: { code: "isa_candidate_not_found", message: "ISA candidate not found" } });
      return;
    }
    response.json({ candidateRevisionId: request.params.revisionId, ...auditISAReadiness(candidate.bundle) });
  });

  app.get("/api/ideal-state-candidates/:revisionId/diff", (request, response) => {
    try {
      response.json(diffISACandidate(isaRepository, request.params.revisionId));
    } catch (error) {
      response.status(404).json({ error: { code: "isa_candidate_not_found", message: validationErrorMessage(error, "ISA candidate not found") } });
    }
  });

  app.get("/api/ideal-state-candidates/:revisionId/impact", (request, response) => {
    try {
      response.json(previewISACandidateImpact(isaRepository, request.params.revisionId, {
        maxNodes: Number(request.query.maxNodes ?? 5_000),
        maxEdges: Number(request.query.maxEdges ?? 20_000),
        maxDepth: Number(request.query.maxDepth ?? 16)
      }));
    } catch (error) {
      response.status(400).json({ error: { code: "isa_impact_invalid", message: validationErrorMessage(error, "ISA revision impact is invalid") } });
    }
  });

  app.get("/api/ideal-state-hierarchy", (request, response) => {
    response.json({ memberships: isaRepository.listHierarchyMemberships(request.query.artifact ? String(request.query.artifact) : undefined) });
  });

  app.post("/api/ideal-state-jobs", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-jobs", () => {
      try {
        const queued = isaJobs.create({ operation: request.body.operation, input: request.body.input, budget: request.body.budget });
        return { status: 202, body: { committed: true, job: isaJobRunner.start(queued.id) } };
      } catch (error) {
        return { status: 400, body: { error: { code: "isa_job_invalid", message: validationErrorMessage(error, "ISA job request is invalid") } } };
      }
    });
  });

  app.get("/api/ideal-state-jobs/:jobId", (request, response) => {
    const job = isaJobs.get(request.params.jobId);
    if (!job) response.status(404).json({ error: { code: "isa_job_not_found", message: "ISA job not found" } });
    else response.json({ job });
  });

  app.post("/api/ideal-state-jobs/:jobId/cancel", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-jobs/:jobId/cancel", async () => {
      try {
        return { status: 200, body: { committed: true, job: await isaJobRunner.cancel(request.params.jobId) } };
      } catch (error) {
        return { status: 404, body: { error: { code: "isa_job_not_found", message: validationErrorMessage(error, "ISA job not found") } } };
      }
    });
  });

  app.post("/api/ideal-state-jobs/:jobId/retry", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-jobs/:jobId/retry", () => {
      try {
        const queued = isaJobs.retry(request.params.jobId);
        return { status: 202, body: { committed: true, job: isaJobRunner.start(queued.id) } };
      } catch (error) {
        const missing = /not found/.test(validationErrorMessage(error, ""));
        return { status: missing ? 404 : 409, body: { error: { code: missing ? "isa_job_not_found" : "isa_job_not_retryable", message: validationErrorMessage(error, "ISA job cannot be retried") } } };
      }
    });
  });

  app.post("/api/ideal-state-hierarchy/memberships", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-hierarchy/memberships", () => {
      try {
        return { status: 201, body: { committed: true, ...isaRepository.approveHierarchyReparent({
          membership: request.body.membership,
          expectedPriorMembershipRevisionId: request.body.expectedPriorMembershipRevisionId ?? null,
          approvedAt: String(request.body.approvedAt ?? new Date().toISOString())
        }) } };
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? String(error.code) : "isa_hierarchy_invalid";
        return { status: code === "isa_concurrency_conflict" ? 409 : 400, body: { error: { code, message: validationErrorMessage(error, "ISA hierarchy approval is invalid") } } };
      }
    });
  });

  app.post("/api/ideal-state-health/longitudinal", (request, response) => {
    try {
      response.json(evaluateLongitudinalEvidenceHealth(request.body));
    } catch (error) {
      response.status(400).json({ error: { code: "isa_longitudinal_invalid", message: validationErrorMessage(error, "Longitudinal health input is invalid") } });
    }
  });

  app.post("/api/ideal-state-health/directions", (request, response) => {
    try {
      response.json(projectDirectionPortfolioHealth(request.body));
    } catch (error) {
      response.status(400).json({ error: { code: "isa_direction_health_invalid", message: validationErrorMessage(error, "Direction health input is invalid") } });
    }
  });

  app.post("/api/ideal-state-candidates/:revisionId/approve", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-candidates/:revisionId/approve", (actorSource) => {
      try {
        return {
          status: 200,
          body: approveISACandidate({
            repository: isaRepository,
            candidateRevisionId: request.params.revisionId,
            approvalHash: String(request.body.approvalHash ?? ""),
            actorSource,
            approvedAt: String(request.body.approvedAt ?? new Date().toISOString())
          })
        };
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? String(error.code) : "isa_approval_invalid";
        return { status: code === "isa_concurrency_conflict" ? 409 : 400, body: { error: { code, message: validationErrorMessage(error, "ISA approval is invalid") } } };
      }
    });
  });

  app.get("/api/ideal-states/:artifactId/export", (request, response) => {
    try {
      const profile = isaExportProfileSchema.parse(String(request.query.profile ?? "human"));
      const format = String(request.query.format ?? "json");
      if (format !== "json" && format !== "markdown") throw new TypeError("format must be json or markdown");
      const exported = exportApprovedISA({
        repository: isaRepository,
        artifactId: request.params.artifactId,
        profile,
        format,
        ...(request.query.freshnessCutoff ? { freshnessCutoff: String(request.query.freshnessCutoff) } : {})
      });
      if (typeof exported === "string") response.type("text/markdown").send(exported);
      else response.json(exported);
    } catch (error) {
      response.status(400).json({ error: { code: "isa_export_invalid", message: validationErrorMessage(error, "ISA export is invalid") } });
    }
  });

  app.post("/api/ideal-states/import-preview", (request, response) => {
    if (typeof request.body.markdown !== "string") {
      response.status(400).json({ error: { code: "isa_markdown_required", message: "markdown is required" } });
      return;
    }
    response.json({ committed: false, ...previewISAMarkdownImport(request.body.markdown) });
  });

  app.get("/api/ideal-state-patterns", (_request, response) => {
    response.json({ contractVersion: "isa-patterns/1", patterns: isaPatternCatalog });
  });

  app.post("/api/ideal-state-patterns/:patternId/preview", (request, response) => {
    try {
      response.json({ committed: false, proposal: proposeISAPattern(request.params.patternId, String(request.body.artifactId ?? "")) });
    } catch (error) {
      response.status(400).json({ error: { code: "isa_pattern_invalid", message: validationErrorMessage(error, "ISA pattern proposal is invalid") } });
    }
  });

  app.post("/api/ideal-states/:artifactId/traces", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-states/:artifactId/traces", () => {
      try {
        if (request.body.trace?.artifactId !== request.params.artifactId) throw new TypeError("trace artifactId must match the route artifactId");
        return { status: 201, body: { committed: true, trace: isaRepository.appendOperationalTrace(request.body.trace) } };
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? String(error.code) : "isa_trace_invalid";
        return { status: code === "isa_concurrency_conflict" ? 409 : 400, body: { error: { code, message: validationErrorMessage(error, "ISA trace is invalid") } } };
      }
    });
  });

  app.post("/api/ideal-states/:artifactId/trace-traversals", (request, response) => {
    try {
      response.json(isaRepository.traverseOperationalTraces({ ...request.body, artifactId: request.params.artifactId }));
    } catch (error) {
      response.status(400).json({ error: { code: "isa_traversal_invalid", message: validationErrorMessage(error, "ISA traversal is invalid") } });
    }
  });

  app.post("/api/ideal-states/:artifactId/pursuit-coverage", (request, response) => {
    try {
      response.json(isaRepository.pursuitCoverage(request.params.artifactId, request.body.work));
    } catch (error) {
      response.status(400).json({ error: { code: "isa_coverage_invalid", message: validationErrorMessage(error, "ISA coverage request is invalid") } });
    }
  });

  app.post("/api/ideal-states/:artifactId/scope-packages", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-states/:artifactId/scope-packages", () => {
      try {
        return { status: 201, body: isaRepository.createScopePackage({ ...request.body, artifactId: request.params.artifactId }) };
      } catch (error) {
        return { status: 400, body: { error: { code: "isa_scope_package_invalid", message: validationErrorMessage(error, "ISA scope package is invalid") } } };
      }
    });
  });

  app.post("/api/ideal-state-scope-proposals/reconcile", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-scope-proposals/reconcile", () => {
      try {
        return { status: 200, body: isaRepository.reconcileScopeProposal({ proposal: request.body.proposal, reconciledAt: String(request.body.reconciledAt ?? new Date().toISOString()) }) };
      } catch (error) {
        return { status: 400, body: { error: { code: "isa_scope_reconciliation_invalid", message: validationErrorMessage(error, "ISA scope reconciliation is invalid") } } };
      }
    });
  });

  app.post("/api/ideal-state-planning-audits", (request, response) => {
    try {
      const linkIds = Array.isArray(request.body.linkIds) ? request.body.linkIds as string[] : [];
      response.json({ committed: false, ...auditCriterionAwareProject({
        project: request.body.project, bundle: request.body.bundle, links: request.body.links,
        actorSource: request.body.actorSource, createdAt: request.body.createdAt,
        idForLink: (_link, index) => linkIds[index]
      }) });
    } catch (error) {
      response.status(400).json({ error: { code: "isa_planning_audit_invalid", message: validationErrorMessage(error, "ISA planning audit is invalid") } });
    }
  });

  app.post("/api/ideal-states/:artifactId/analysis-purposes/preview", (request, response) => {
    try {
      const bundle = isaRepository.getApprovedBundle(request.params.artifactId);
      if (!bundle) throw new TypeError("analysis purpose preview requires an approved ISA");
      const createdAt = String(request.body.request?.createdAt ?? new Date().toISOString());
      const preview = previewAnalysisPurposeSlice({
        ...request.body.request,
        bundle,
        sliceId: String(request.body.request?.sliceId ?? `aps_${randomUUID()}`),
        createdAt,
        expiresAt: String(
          request.body.request?.expiresAt
          ?? new Date(Date.parse(createdAt) + 60 * 60 * 1_000).toISOString()
        ),
        informationCutoff: String(request.body.request?.informationCutoff ?? createdAt),
        reviewedAt: String(request.body.request?.reviewedAt ?? createdAt)
      });
      response.json(preview);
    } catch (error) {
      response.status(400).json({
        error: {
          code: "isa_analysis_purpose_invalid",
          message: validationErrorMessage(error, "Analysis purpose preview is invalid")
        }
      });
    }
  });

  app.get("/api/ideal-states/:artifactId/analysis-receipts", (request, response) => {
    try {
      response.json({
        artifactId: request.params.artifactId,
        receipts: isaRepository.listAnalysisReceipts(request.params.artifactId)
      });
    } catch (error) {
      response.status(400).json({
        error: {
          code: "isa_analysis_receipts_invalid",
          message: validationErrorMessage(error, "Analysis receipts could not be read")
        }
      });
    }
  });

  app.post("/api/ideal-states/:artifactId/analysis-receipts", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-states/:artifactId/analysis-receipts", () => {
      try {
        if (request.body.purpose?.source?.artifactId !== request.params.artifactId) {
          throw new TypeError("analysis receipt purpose artifactId must match the route artifactId");
        }
        return {
          status: 201,
          body: {
            committed: true,
            record: isaRepository.appendAnalysisReceipt(request.body)
          }
        };
      } catch (error) {
        return {
          status: 400,
          body: {
            error: {
              code: "isa_analysis_receipt_invalid",
              message: validationErrorMessage(error, "Analysis receipt is invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/ideal-states/:artifactId/forecasts", (request, response) => {
    const cancellation = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) cancellation.abort();
    });
    void executeMutation(request, response, "POST:/api/ideal-states/:artifactId/forecasts", async () => {
      try {
        const purpose = analysisPurposeSliceSchema.parse(request.body.purpose);
        if (purpose.source.artifactId !== request.params.artifactId) {
          throw new TypeError("forecast purpose artifactId must match the route artifactId");
        }
        const current = isaRepository.currentBase(request.params.artifactId);
        if (
          !current
          || current.version !== purpose.source.artifactVersion
          || current.revisionId !== purpose.source.artifactRevisionId
          || current.semanticRootHash !== purpose.source.semanticRootHash
        ) {
          throw new TypeError("forecast purpose slice is stale relative to the current approved ISA");
        }
        const bundle = isaRepository.getApprovedBundle(request.params.artifactId);
        if (!bundle || purpose.purpose.criterionLinks.some((link) =>
          !bundle.criteria.some((criterion) =>
            criterion.entityId === link.criterionId && criterion.revisionId === link.criterionRevisionId
          )
        )) {
          throw new TypeError("forecast purpose references a criterion outside the current approved ISA");
        }
        const policyId = String(request.body.policyId ?? "");
        const seed = Number(request.body.seed ?? 1);
        const samples = Number(request.body.samples ?? 10_000);
        if (!policyId || !Number.isInteger(seed) || !Number.isInteger(samples) || samples < 100 || samples > 100_000) {
          throw new TypeError("forecast requires policyId, an integer seed, and 100-100000 samples");
        }
        let result;
        if (purpose.recipient.capabilityId === "financial_runway") {
          if (!omndiction.forecastWithPurpose) throw new TypeError("purpose-bound financial forecasts are unavailable");
          const scenario = omndictionScenarioSpecSchema.parse(request.body.scenario);
          result = await omndiction.forecastWithPurpose(scenario, policyId, purpose, {
            seed,
            samples,
            signal: cancellation.signal
          });
        } else if (purpose.recipient.capabilityId === "service_capacity") {
          if (!omndiction.forecastCapacityWithPurpose) throw new TypeError("purpose-bound capacity forecasts are unavailable");
          const scenario = serviceCapacityScenarioSpecSchema.parse(request.body.scenario);
          result = await omndiction.forecastCapacityWithPurpose(scenario, policyId, purpose, {
            seed,
            samples,
            signal: cancellation.signal
          });
        } else {
          throw new TypeError(`unsupported purpose-bound forecast capability ${purpose.recipient.capabilityId}`);
        }
        const record = isaRepository.appendAnalysisReceipt({
          purpose,
          receipt: result.analysisReceipt,
          receiptHash: result.analysisReceiptHash,
          ingestedAt: new Date().toISOString()
        });
        return {
          status: 201,
          body: {
            committed: true,
            result,
            record,
            semanticBoundary:
              "The forecast and receipt are analytical context. No criterion evaluation or forecast score was created."
          }
        };
      } catch (error) {
        const unavailableError = error instanceof OmndictionUnavailableError;
        return {
          status: unavailableError ? 503 : 400,
          body: {
            error: {
              code: unavailableError ? error.code : "isa_purpose_bound_forecast_invalid",
              message: validationErrorMessage(error, "Purpose-bound forecast is invalid")
            }
          }
        };
      }
    });
  });

  app.post("/api/ideal-states/:artifactId/current-states", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-states/:artifactId/current-states", () => {
      try {
        if (request.body.currentState?.artifactId !== request.params.artifactId) throw new TypeError("currentState artifactId must match route artifactId");
        return { status: 201, body: { committed: true, currentState: isaRepository.appendCurrentState(request.body.currentState) } };
      } catch (error) { return { status: 400, body: { error: { code: "isa_current_state_invalid", message: validationErrorMessage(error, "ISA current state is invalid") } } }; }
    });
  });

  app.post("/api/ideal-state-current-states/preview", (request, response) => {
    try { response.json({ committed: false, currentState: sealCurrentStateSnapshot(request.body.currentState) }); }
    catch (error) { response.status(400).json({ error: { code: "isa_current_state_invalid", message: validationErrorMessage(error, "ISA current state is invalid") } }); }
  });

  app.post("/api/ideal-state-evaluations/preview", (request, response) => {
    try { response.json(previewCriterionEvaluation(request.body.request)); }
    catch (error) { response.status(400).json({ error: { code: "isa_evaluation_invalid", message: validationErrorMessage(error, "ISA evaluation is invalid") } }); }
  });

  app.post("/api/ideal-state-evaluations/approve", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-state-evaluations/approve", () => {
      try {
        const preview = previewCriterionEvaluation(request.body.request);
        return { status: 201, body: { committed: true, evaluation: approveCriterionEvaluation({ repository: isaRepository, preview, approvalHash: String(request.body.approvalHash ?? "") }) } };
      } catch (error) { return { status: 400, body: { error: { code: "isa_evaluation_approval_invalid", message: validationErrorMessage(error, "ISA evaluation approval is invalid") } } }; }
    });
  });

  app.post("/api/ideal-states/:artifactId/gaps", (request, response) => {
    void executeMutation(request, response, "POST:/api/ideal-states/:artifactId/gaps", () => {
      try {
        const gap = deriveGapAssessment({ repository: isaRepository, artifactId: request.params.artifactId, ...request.body });
        return { status: 201, body: { committed: true, gap: isaRepository.appendGapAssessment(gap) } };
      } catch (error) { return { status: 400, body: { error: { code: "isa_gap_invalid", message: validationErrorMessage(error, "ISA gap projection is invalid") } } }; }
    });
  });

  app.post("/api/ideal-state-reevaluations", (request, response) => {
    try { response.json(assessReevaluation(request.body)); }
    catch (error) { response.status(400).json({ error: { code: "isa_reevaluation_invalid", message: validationErrorMessage(error, "ISA reevaluation request is invalid") } }); }
  });

  const webDistribution = resolve(findPackageRoot(import.meta.url), "web-dist");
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
const host = validatedListenHost(process.env.OMNPLANNING_HOST);
export const app = process.env.NODE_ENV === "test" ? undefined : createApp();
if (app) {
  app.listen(port, host, () => {
    const displayHost = host === "::1" ? `[${host}]` : host;
    process.stdout.write(`Omnplanning v2 API listening on http://${displayHost}:${port}\n`);
  });
}
