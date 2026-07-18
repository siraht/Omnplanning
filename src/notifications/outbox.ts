import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PlanningWorld } from "../domain/schema.js";

const nonEmpty = z.string().trim().min(1);
const isoDate = z.string().datetime({ offset: true });

export const notificationStatusSchema = z.enum(["pending", "delivery_attempted", "delivered", "failed", "dismissed"]);

export const notificationSchema = z.object({
  id: nonEmpty,
  caseId: nonEmpty,
  kind: z.enum(["tripwire", "stop_loss", "reinterview"]),
  urgency: z.enum(["low", "medium", "high"]),
  title: nonEmpty,
  body: nonEmpty,
  sourceType: z.enum(["monitoring_check", "reinterview_prompt"]),
  sourceId: nonEmpty,
  status: notificationStatusSchema,
  attemptCount: z.number().int().nonnegative(),
  availableAt: isoDate,
  createdAt: isoDate,
  updatedAt: isoDate,
  acknowledgedAt: isoDate.optional(),
  lastError: nonEmpty.optional()
}).superRefine((notification, context) => {
  if ((notification.status === "delivered" || notification.status === "dismissed") && !notification.acknowledgedAt) {
    context.addIssue({ code: "custom", path: ["acknowledgedAt"], message: `${notification.status} notifications require acknowledgment time` });
  }
  if (notification.status === "failed" && !notification.lastError) {
    context.addIssue({ code: "custom", path: ["lastError"], message: "failed notifications require an error" });
  }
});

export type NotificationRecord = z.infer<typeof notificationSchema>;

export type NotificationCandidate = Pick<
  NotificationRecord,
  "kind" | "urgency" | "title" | "body" | "sourceType" | "sourceId" | "availableAt"
>;

export function notificationCandidates(world: PlanningWorld, now = new Date()): NotificationCandidate[] {
  const availableAt = now.toISOString();
  const checks = world.monitoring.checks
    .filter((check) => check.status === "triggered" || check.status === "overdue")
    .map((check): NotificationCandidate => ({
      kind: check.kind,
      urgency: check.status === "triggered" || check.kind === "stop_loss" ? "high" : "medium",
      title: check.status === "triggered" ? `${check.kind === "stop_loss" ? "Stop-loss" : "Tripwire"} triggered: ${check.label}` : `Monitoring overdue: ${check.label}`,
      body: `${check.condition}${check.statusReason ? ` · ${check.statusReason}` : ""}`,
      sourceType: "monitoring_check",
      sourceId: check.id,
      availableAt
    }));
  const prompts = world.reinterviewQueue
    .filter((prompt) => prompt.status === "pending")
    .map((prompt): NotificationCandidate => ({
      kind: "reinterview",
      urgency: prompt.urgency,
      title: `Review question: ${prompt.question}`,
      body: `${prompt.reason} · Decision impact: ${prompt.expectedDecisionImpact}`,
      sourceType: "reinterview_prompt",
      sourceId: prompt.id,
      availableAt
    }));
  return [...checks, ...prompts];
}

export function newNotification(caseId: string, candidate: NotificationCandidate, now = new Date()): NotificationRecord {
  const timestamp = now.toISOString();
  return notificationSchema.parse({
    id: randomUUID(),
    caseId,
    ...candidate,
    status: "pending",
    attemptCount: 0,
    createdAt: timestamp,
    updatedAt: timestamp
  });
}
