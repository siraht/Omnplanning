import { describe, expect, it } from "vitest";
import { notificationCandidates } from "../src/notifications/outbox.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";

describe("notification outbox", () => {
  const actor = { actorId: "test-user", actorType: "user", source: "notification test" };

  it("queues active review signals and never claims delivery before acknowledgment", () => {
    const repo = new PlanningRepository(":memory:");
    try {
      const world = seedWorldFromTemplate("business_launch", "Launch a pilot");
      const triggered = {
        ...world,
        monitoring: {
          ...world.monitoring,
          checks: world.monitoring.checks.map((check) => check.kind === "stop_loss" ? {
            ...check,
            status: "triggered" as const,
            statusReason: "Observed twice",
            triggeredAt: "2026-07-17T12:00:00.000Z"
          } : check)
        }
      };
      repo.saveNewWorld(triggered);
      const queued = repo.syncNotifications(triggered.case.id, notificationCandidates(triggered, new Date("2026-07-17T12:00:00.000Z")), actor, new Date("2026-07-17T12:00:00.000Z"));
      expect(queued.some((item) => item.kind === "stop_loss" && item.status === "pending")).toBe(true);
      const notification = queued.find((item) => item.kind === "stop_loss")!;
      expect(() => repo.acknowledgeNotification(triggered.case.id, notification.id, "delivered", "OS acknowledged", actor)).toThrow("before an explicit delivery attempt");

      const attempted = repo.beginNotificationDelivery(triggered.case.id, notification.id, actor, new Date("2026-07-17T12:01:00.000Z"));
      expect(attempted).toMatchObject({ status: "delivery_attempted", attemptCount: 1 });
      const delivered = repo.acknowledgeNotification(triggered.case.id, notification.id, "delivered", "OS adapter acknowledged receipt", actor, new Date("2026-07-17T12:02:00.000Z"));
      expect(delivered).toMatchObject({ status: "delivered", acknowledgedAt: "2026-07-17T12:02:00.000Z" });
      expect(repo.listLedger(triggered.case.id).map((entry) => entry.eventType)).toEqual(expect.arrayContaining([
        "notification_queued", "notification_delivery_attempted", "notification_acknowledged"
      ]));
    } finally {
      repo.close();
    }
  });

  it("dismisses unresolved outbox records when their source condition clears", () => {
    const repo = new PlanningRepository(":memory:");
    try {
      const world = seedWorldFromTemplate("business_launch", "Launch a pilot");
      const overdue = {
        ...world,
        monitoring: {
          ...world.monitoring,
          checks: world.monitoring.checks.map((check, index) => index === 0 ? { ...check, status: "overdue" as const } : check)
        }
      };
      repo.saveNewWorld(overdue);
      const first = repo.syncNotifications(world.case.id, notificationCandidates(overdue), actor);
      expect(first.some((item) => item.status === "pending")).toBe(true);
      const resolved = {
        ...world,
        monitoring: {
          ...world.monitoring,
          checks: world.monitoring.checks.map((check) => ({ ...check, status: "watching" as const }))
        }
      };
      repo.syncNotifications(world.case.id, notificationCandidates(resolved), actor, new Date("2026-07-17T12:00:00.000Z"));
      expect(repo.listNotifications(world.case.id).every((item) => item.status === "dismissed")).toBe(true);
    } finally {
      repo.close();
    }
  });
});
