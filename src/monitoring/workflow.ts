import { randomUUID } from "node:crypto";
import { z } from "zod";
import { planningWorldSchema, type ActorSource, type MonitoringCheck, type PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";

const nonEmpty = z.string().trim().min(1);
const monitoringInputSchema = z.object({
  kind: z.enum(["tripwire", "stop_loss"]),
  label: nonEmpty,
  condition: nonEmpty,
  dueAt: z.string().datetime({ offset: true }).optional(),
  routeIds: z.array(nonEmpty).max(50).default([]),
  taskIds: z.array(nonEmpty).max(100).default([])
});

const promptInputSchema = z.object({
  question: nonEmpty,
  reason: nonEmpty,
  affectedUncertainty: nonEmpty,
  expectedDecisionImpact: z.enum(["low", "medium", "high"]),
  urgency: z.enum(["low", "medium", "high"]),
  answerType: z.enum(["text", "list", "date"]).default("text")
});

const notificationPreferencesSchema = z.object({
  onLaunchDigest: z.boolean(),
  osNotifications: z.boolean(),
  highUrgencyOnly: z.boolean()
}).strict();

export type ReinterviewResponsePreview = {
  contractVersion: "1.0";
  promptId: string;
  baseVersionId: string;
  answer: string | string[];
  rationale: string;
  changes: {
    knownFactsBefore: string[];
    knownFactsAfter: string[];
    unknownsBefore: string[];
    unknownsAfter: string[];
    promptStatusBefore: "pending";
    promptStatusAfter: "answered";
  };
  changesForecastState: false;
  changesProbabilityState: false;
  previewHash: string;
};

function nowIso(now: Date): string {
  if (!Number.isFinite(now.valueOf())) throw new Error("invalid workflow time");
  return now.toISOString();
}

function validateLinks(world: PlanningWorld, routeIds: string[], taskIds: string[]): void {
  const routes = new Set(world.routes.map((route) => route.id));
  const tasks = new Set(world.tasks.map((task) => task.id));
  const missingRoute = routeIds.find((id) => !routes.has(id));
  const missingTask = taskIds.find((id) => !tasks.has(id));
  if (missingRoute) throw new Error(`monitoring check references unknown route ${missingRoute}`);
  if (missingTask) throw new Error(`monitoring check references unknown task ${missingTask}`);
}

function syncLegacyCondition(
  values: string[],
  previous: string | undefined,
  next: string | undefined
): string[] {
  const withoutPrevious = previous ? values.filter((value) => value !== previous) : values;
  return next && !withoutPrevious.includes(next) ? [...withoutPrevious, next] : withoutPrevious;
}

function effectiveInitialStatus(dueAt: string | undefined, now: Date): MonitoringCheck["status"] {
  return dueAt && Date.parse(dueAt) <= now.valueOf() ? "overdue" : "watching";
}

export function updateNotificationPreferences(
  world: PlanningWorld,
  rawPreferences: unknown,
  actorSource: ActorSource,
  now = new Date()
): PlanningWorld {
  const notificationPreferences = notificationPreferencesSchema.parse(rawPreferences);
  const timestamp = nowIso(now);
  return planningWorldSchema.parse({
    ...world,
    updatedAt: timestamp,
    actorSource,
    monitoring: {
      ...world.monitoring,
      updatedAt: timestamp,
      actorSource,
      provenance: [...world.monitoring.provenance, "user-updated notification preferences"],
      notificationPreferences
    }
  });
}

export function createMonitoringCheck(
  world: PlanningWorld,
  rawInput: unknown,
  actorSource: ActorSource,
  now = new Date(),
  id: string = randomUUID()
): PlanningWorld {
  const input = monitoringInputSchema.parse(rawInput);
  validateLinks(world, input.routeIds, input.taskIds);
  if (world.monitoring.checks.some((check) => check.id === id)) throw new Error(`monitoring check already exists: ${id}`);
  const timestamp = nowIso(now);
  const check: MonitoringCheck = {
    id, schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp, actorSource,
    provenance: ["user-authored monitoring check"], ...input,
    status: effectiveInitialStatus(input.dueAt, now), lastEvaluatedAt: timestamp,
    ...(input.dueAt && Date.parse(input.dueAt) <= now.valueOf() ? { statusReason: "The due date has passed without a recorded resolution." } : {}),
    evidenceIds: []
  };
  const monitoring = {
    ...world.monitoring, updatedAt: timestamp, actorSource,
    tripwires: input.kind === "tripwire" ? syncLegacyCondition(world.monitoring.tripwires, undefined, input.condition) : world.monitoring.tripwires,
    stopLosses: input.kind === "stop_loss" ? syncLegacyCondition(world.monitoring.stopLosses, undefined, input.condition) : world.monitoring.stopLosses,
    checks: [...world.monitoring.checks, check]
  };
  return planningWorldSchema.parse({ ...world, updatedAt: timestamp, actorSource, monitoring });
}

export function updateMonitoringCheck(
  world: PlanningWorld,
  checkId: string,
  rawInput: unknown,
  actorSource: ActorSource,
  now = new Date()
): PlanningWorld {
  const input = monitoringInputSchema.parse(rawInput);
  validateLinks(world, input.routeIds, input.taskIds);
  const current = world.monitoring.checks.find((check) => check.id === checkId);
  if (!current) throw new Error(`monitoring check not found: ${checkId}`);
  const timestamp = nowIso(now);
  const status = current.status === "triggered" || current.status === "cleared"
    ? current.status
    : effectiveInitialStatus(input.dueAt, now);
  const updated: MonitoringCheck = {
    ...current, ...input, updatedAt: timestamp, actorSource, status, lastEvaluatedAt: timestamp,
    ...(status === "overdue" ? { statusReason: current.statusReason ?? "The due date has passed without a recorded resolution." } : {}),
    ...(status === "watching" ? { statusReason: undefined } : {})
  };
  let tripwires = world.monitoring.tripwires;
  let stopLosses = world.monitoring.stopLosses;
  if (current.kind === "tripwire") tripwires = syncLegacyCondition(tripwires, current.condition, undefined);
  else stopLosses = syncLegacyCondition(stopLosses, current.condition, undefined);
  if (input.kind === "tripwire") tripwires = syncLegacyCondition(tripwires, undefined, input.condition);
  else stopLosses = syncLegacyCondition(stopLosses, undefined, input.condition);
  return planningWorldSchema.parse({
    ...world, updatedAt: timestamp, actorSource,
    monitoring: { ...world.monitoring, updatedAt: timestamp, actorSource, tripwires, stopLosses, checks: world.monitoring.checks.map((check) => check.id === checkId ? updated : check) }
  });
}

export function deleteMonitoringCheck(world: PlanningWorld, checkId: string, actorSource: ActorSource, now = new Date()): PlanningWorld {
  const current = world.monitoring.checks.find((check) => check.id === checkId);
  if (!current) throw new Error(`monitoring check not found: ${checkId}`);
  const timestamp = nowIso(now);
  return planningWorldSchema.parse({
    ...world, updatedAt: timestamp, actorSource,
    monitoring: {
      ...world.monitoring, updatedAt: timestamp, actorSource,
      tripwires: current.kind === "tripwire" ? syncLegacyCondition(world.monitoring.tripwires, current.condition, undefined) : world.monitoring.tripwires,
      stopLosses: current.kind === "stop_loss" ? syncLegacyCondition(world.monitoring.stopLosses, current.condition, undefined) : world.monitoring.stopLosses,
      checks: world.monitoring.checks.filter((check) => check.id !== checkId)
    }
  });
}

export function evaluateMonitoringChecks(world: PlanningWorld, actorSource: ActorSource, now = new Date()): { world: PlanningWorld; changedIds: string[] } {
  const timestamp = nowIso(now);
  const changedIds: string[] = [];
  const checks = world.monitoring.checks.map((check) => {
    if ((check.status === "watching" || check.status === "overdue") && check.dueAt) {
      const status = Date.parse(check.dueAt) <= now.valueOf() ? "overdue" as const : "watching" as const;
      if (status !== check.status) changedIds.push(check.id);
      return {
        ...check, status, updatedAt: status !== check.status ? timestamp : check.updatedAt,
        lastEvaluatedAt: timestamp,
        ...(status === "overdue" ? { statusReason: "The due date has passed without a recorded resolution." } : { statusReason: undefined })
      };
    }
    return { ...check, lastEvaluatedAt: timestamp };
  });
  return {
    world: planningWorldSchema.parse({ ...world, updatedAt: timestamp, actorSource, monitoring: { ...world.monitoring, updatedAt: timestamp, actorSource, checks } }),
    changedIds
  };
}

export function transitionMonitoringCheck(
  world: PlanningWorld,
  checkId: string,
  status: "watching" | "triggered" | "cleared",
  rationale: string,
  evidenceIds: string[],
  actorSource: ActorSource,
  now = new Date()
): PlanningWorld {
  const current = world.monitoring.checks.find((check) => check.id === checkId);
  if (!current) throw new Error(`monitoring check not found: ${checkId}`);
  const reason = nonEmpty.parse(rationale);
  const accepted = new Set(world.evidence.filter((item) => item.reviewStatus === "applied" || item.reviewStatus === "no_change").map((item) => item.id));
  const uniqueEvidence = [...new Set(evidenceIds)];
  const invalid = uniqueEvidence.find((id) => !accepted.has(id));
  if (invalid) throw new Error(`monitoring transition references unaccepted evidence ${invalid}`);
  const timestamp = nowIso(now);
  const updated: MonitoringCheck = {
    ...current, updatedAt: timestamp, actorSource, status, statusReason: reason,
    evidenceIds: uniqueEvidence,
    ...(status === "triggered" ? { triggeredAt: timestamp, clearedAt: undefined } : {}),
    ...(status === "cleared" ? { clearedAt: timestamp } : {}),
    ...(status === "watching" ? { triggeredAt: undefined, clearedAt: undefined } : {})
  };
  return planningWorldSchema.parse({ ...world, updatedAt: timestamp, actorSource, monitoring: { ...world.monitoring, updatedAt: timestamp, actorSource, checks: world.monitoring.checks.map((check) => check.id === checkId ? updated : check) } });
}

export function createReinterviewPrompt(
  world: PlanningWorld,
  rawInput: unknown,
  actorSource: ActorSource,
  now = new Date(),
  id: string = randomUUID()
): PlanningWorld {
  const input = promptInputSchema.parse(rawInput);
  const timestamp = nowIso(now);
  if (world.reinterviewQueue.some((prompt) => prompt.id === id)) throw new Error(`reinterview prompt already exists: ${id}`);
  return planningWorldSchema.parse({
    ...world, updatedAt: timestamp, actorSource,
    reinterviewQueue: [...world.reinterviewQueue, {
      id, schemaVersion: 1, createdAt: timestamp, actorSource, provenance: ["user-authored reinterview prompt"],
      question: input.question, reason: input.reason, affectedUncertainty: input.affectedUncertainty,
      expectedDecisionImpact: input.expectedDecisionImpact, urgency: input.urgency,
      answerSchema: { answerType: input.answerType }, status: "pending"
    }]
  });
}

function normalizeAnswer(answer: unknown, answerType: unknown): string | string[] {
  if (answerType === "list") return z.array(nonEmpty).min(1).max(50).parse(answer);
  const value = nonEmpty.parse(answer);
  if (answerType === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("date answers must use YYYY-MM-DD");
  return value;
}

export function previewReinterviewResponse(
  world: PlanningWorld,
  promptId: string,
  rawAnswer: unknown,
  rawRationale: unknown
): ReinterviewResponsePreview {
  const prompt = world.reinterviewQueue.find((item) => item.id === promptId);
  if (!prompt) throw new Error(`reinterview prompt not found: ${promptId}`);
  if (prompt.status !== "pending") throw new Error(`reinterview prompt is already ${prompt.status}`);
  const answer = normalizeAnswer(rawAnswer, prompt.answerSchema.answerType);
  const rationale = nonEmpty.parse(rawRationale);
  const answerText = Array.isArray(answer) ? answer.join("; ") : answer;
  const fact = `${prompt.question} — ${answerText}`;
  const baseVersionId = world.planVersions.at(-1)?.id;
  if (!baseVersionId) throw new Error("reinterview response requires a versioned planning world");
  const previewWithoutHash = {
    contractVersion: "1.0" as const, promptId, baseVersionId, answer, rationale,
    changes: {
      knownFactsBefore: world.currentReality.knownFacts,
      knownFactsAfter: world.currentReality.knownFacts.includes(fact) ? world.currentReality.knownFacts : [...world.currentReality.knownFacts, fact],
      unknownsBefore: world.currentReality.unknowns,
      unknownsAfter: world.currentReality.unknowns.filter((item) => item !== prompt.question),
      promptStatusBefore: "pending" as const,
      promptStatusAfter: "answered" as const
    },
    changesForecastState: false as const,
    changesProbabilityState: false as const
  };
  return { ...previewWithoutHash, previewHash: hashJson(previewWithoutHash) };
}

export function applyReinterviewResponse(
  world: PlanningWorld,
  preview: ReinterviewResponsePreview,
  actorSource: ActorSource,
  now = new Date()
): PlanningWorld {
  const current = previewReinterviewResponse(world, preview.promptId, preview.answer, preview.rationale);
  if (current.previewHash !== preview.previewHash || current.baseVersionId !== preview.baseVersionId) {
    throw new Error("reinterview preview is stale or does not match the approved response");
  }
  const timestamp = nowIso(now);
  return planningWorldSchema.parse({
    ...world, updatedAt: timestamp, actorSource,
    currentReality: { ...world.currentReality, updatedAt: timestamp, actorSource, knownFacts: preview.changes.knownFactsAfter, unknowns: preview.changes.unknownsAfter },
    reinterviewQueue: world.reinterviewQueue.map((prompt) => prompt.id === preview.promptId ? {
      ...prompt, updatedAt: timestamp, actorSource, status: "answered",
      response: { answer: preview.answer, rationale: preview.rationale, respondedAt: timestamp, previewHash: preview.previewHash }
    } : prompt)
  });
}

export function dismissReinterviewPrompt(world: PlanningWorld, promptId: string, rationale: string, actorSource: ActorSource, now = new Date()): PlanningWorld {
  const prompt = world.reinterviewQueue.find((item) => item.id === promptId);
  if (!prompt) throw new Error(`reinterview prompt not found: ${promptId}`);
  if (prompt.status !== "pending") throw new Error(`reinterview prompt is already ${prompt.status}`);
  const timestamp = nowIso(now);
  const reason = nonEmpty.parse(rationale);
  return planningWorldSchema.parse({
    ...world, updatedAt: timestamp, actorSource,
    reinterviewQueue: world.reinterviewQueue.map((item) => item.id === promptId ? { ...item, updatedAt: timestamp, actorSource, status: "dismissed", dismissal: { rationale: reason, dismissedAt: timestamp } } : item)
  });
}
