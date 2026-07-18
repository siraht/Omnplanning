import { useMemo, useState } from "react";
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
  const open = useMemo(
    () => notifications.filter((notification) => openStatuses.has(notification.status)),
    [notifications]
  );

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
        These signals are visible in this browser session. Omnplanning does not claim an operating-system delivery until a delivery adapter records an attempt and receipt.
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
