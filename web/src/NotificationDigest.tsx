import { useEffect, useMemo, useRef, useState } from "react";
import { post } from "./api";
import type { NotificationRecord, PlanningWorld } from "./types";

const openStatuses = new Set<NotificationRecord["status"]>(["pending", "delivery_attempted", "failed"]);

function describeState(notification: NotificationRecord): string {
  if (notification.status === "delivery_attempted") return "External delivery attempted; no receipt acknowledged";
  if (notification.status === "failed") return `External delivery failed${notification.lastError ? `: ${notification.lastError}` : ""}`;
  return "Available in this local digest";
}

export function NotificationDigest({
  world,
  notifications,
  refresh
}: {
  world: PlanningWorld;
  notifications: NotificationRecord[];
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const attemptedIds = useRef(new Set<string>());
  const open = useMemo(
    () => notifications.filter((notification) => openStatuses.has(notification.status)),
    [notifications]
  );

  useEffect(() => {
    const preferences = world.monitoring.notificationPreferences;
    if (!preferences?.osNotifications || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const eligible = notifications.filter((notification) =>
      notification.status === "pending" &&
      (!preferences.highUrgencyOnly || notification.urgency === "high") &&
      !attemptedIds.current.has(notification.id)
    );
    async function deliver(notification: NotificationRecord) {
      attemptedIds.current.add(notification.id);
      try {
        await post(`/api/notifications/${notification.id}/attempt`, { caseId: world.case.id });
        let operatingSystemNotification: Notification;
        try {
          operatingSystemNotification = new Notification(notification.title, {
            body: notification.body,
            tag: `omnplanning:${notification.id}`,
            requireInteraction: notification.urgency === "high",
            data: { caseId: world.case.id, notificationId: notification.id }
          });
        } catch (caught) {
          const reason = caught instanceof Error ? caught.message : "The browser rejected the operating-system notification.";
          await post(`/api/notifications/${notification.id}/acknowledge`, { caseId: world.case.id, status: "failed", rationale: reason });
          await refresh();
          return;
        }
        let settled = false;
        operatingSystemNotification.onshow = () => {
          if (settled) return;
          settled = true;
          void post(`/api/notifications/${notification.id}/acknowledge`, {
            caseId: world.case.id,
            status: "delivered",
            rationale: "Browser Notification API emitted an operating-system display receipt"
          }).then(refresh).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "The OS delivery receipt could not be saved."));
        };
        operatingSystemNotification.onerror = () => {
          if (settled) return;
          settled = true;
          void post(`/api/notifications/${notification.id}/acknowledge`, {
            caseId: world.case.id,
            status: "failed",
            rationale: "Browser Notification API emitted a display error"
          }).then(refresh).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "The OS delivery failure could not be saved."));
        };
        operatingSystemNotification.onclick = () => {
          window.focus();
          operatingSystemNotification.close();
        };
      } catch (caught) {
        attemptedIds.current.delete(notification.id);
        setError(caught instanceof Error ? caught.message : "The OS delivery attempt could not be recorded.");
      }
    }
    eligible.forEach((notification) => void deliver(notification));
  }, [notifications, refresh, world.case.id, world.monitoring.notificationPreferences]);

  if (world.monitoring.notificationPreferences?.onLaunchDigest === false || open.length === 0) return null;
  const highUrgencyCount = open.filter((notification) => notification.urgency === "high").length;

  async function dismiss(notification: NotificationRecord) {
    setBusy(notification.id);
    setError("");
    try {
      await post(`/api/notifications/${notification.id}/acknowledge`, {
        caseId: world.case.id,
        status: "dismissed",
        rationale: "Dismissed by the user from the local launch digest"
      });
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The notification could not be dismissed.");
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="notification-digest" aria-labelledby="notification-digest-title">
      <header>
        <div>
          <p className="eyebrow">Local launch digest</p>
          <h2 id="notification-digest-title">{open.length} planning signal{open.length === 1 ? "" : "s"} need attention</h2>
        </div>
        {highUrgencyCount > 0 && <strong>{highUrgencyCount} high urgency</strong>}
      </header>
      <p className="notification-digest__semantics">
        {world.monitoring.notificationPreferences?.osNotifications
          ? "OS alerts are attempted while Omnplanning is open. Delivery is recorded only after the browser emits a display receipt."
          : "These signals are visible in this browser session. Omnplanning does not claim an operating-system delivery until a delivery adapter records an attempt and receipt."}
      </p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="notification-digest__items">
        {open.map((notification) => (
          <article className={`notification-digest__item notification-digest__item--${notification.urgency}`} key={notification.id}>
            <div>
              <span>{notification.urgency} urgency · {notification.kind.replace("_", "-")}</span>
              <h3>{notification.title}</h3>
              <p>{notification.body}</p>
              <small>{describeState(notification)}</small>
            </div>
            <button className="text-button" onClick={() => void dismiss(notification)} disabled={busy === notification.id}>
              {busy === notification.id ? "Dismissing…" : "Dismiss"}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
