// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationDigest } from "./NotificationDigest";
import type { NotificationRecord, PlanningWorld } from "./types";

const world = {
  case: { id: "case-1" },
  monitoring: {
    notificationPreferences: { onLaunchDigest: true, osNotifications: false, highUrgencyOnly: false }
  }
} as PlanningWorld;

function notification(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    id: "notification-1",
    caseId: "case-1",
    kind: "stop_loss",
    urgency: "high",
    title: "Stop-loss triggered: cash floor",
    body: "Cash is below the confirmed floor",
    sourceType: "monitoring_check",
    sourceId: "check-1",
    status: "pending",
    attemptCount: 0,
    availableAt: "2026-07-17T12:00:00.000Z",
    createdAt: "2026-07-17T12:00:00.000Z",
    updatedAt: "2026-07-17T12:00:00.000Z",
    ...overrides
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("local notification digest", () => {
  it("records an OS attempt and waits for the browser display receipt before delivery", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    let displayed: { onshow?: () => void } | undefined;
    class BrowserNotification {
      static permission = "granted";
      onshow?: () => void;
      onerror?: () => void;
      onclick?: () => void;
      constructor(_title: string, _options?: NotificationOptions) { displayed = this; }
      close() {}
    }
    vi.stubGlobal("Notification", BrowserNotification);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    const osWorld = { ...world, monitoring: { notificationPreferences: { onLaunchDigest: true, osNotifications: true, highUrgencyOnly: true } } } as PlanningWorld;
    render(<NotificationDigest world={osWorld} notifications={[notification()]} refresh={refresh} />);
    await waitFor(() => expect(calls).toEqual([{
      url: "/api/notifications/notification-1/attempt",
      body: { caseId: "case-1" }
    }]));
    expect(refresh).not.toHaveBeenCalled();
    displayed?.onshow?.();
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls.at(-1)).toEqual({
      url: "/api/notifications/notification-1/acknowledge",
      body: {
        caseId: "case-1",
        status: "delivered",
        rationale: "Browser Notification API emitted an operating-system display receipt"
      }
    });
  });

  it("shows only actionable records and states browser-only delivery semantics", () => {
    render(<NotificationDigest world={world} notifications={[notification(), notification({ id: "done", status: "delivered", acknowledgedAt: "2026-07-17T12:01:00.000Z" })]} refresh={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "1 planning signal need attention" })).toBeInTheDocument();
    expect(screen.getByText("Stop-loss triggered: cash floor")).toBeInTheDocument();
    expect(screen.getByText(/does not claim an operating-system delivery/i)).toBeInTheDocument();
  });

  it("dismisses with an explicit acknowledgment and refreshes", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(JSON.stringify({ notification: notification({ status: "dismissed", acknowledgedAt: "2026-07-17T12:02:00.000Z" }) }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<NotificationDigest world={world} notifications={[notification()]} refresh={refresh} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls).toEqual([{
      url: "/api/notifications/notification-1/acknowledge",
      body: {
        caseId: "case-1",
        status: "dismissed",
        rationale: "Dismissed by the user from the local launch digest"
      }
    }]);
  });

  it("honors the launch-digest preference", () => {
    const quietWorld = {
      ...world,
      monitoring: { notificationPreferences: { onLaunchDigest: false, osNotifications: false, highUrgencyOnly: false } }
    } as PlanningWorld;
    render(<NotificationDigest world={quietWorld} notifications={[notification()]} refresh={vi.fn()} />);
    expect(screen.queryByText("Stop-loss triggered: cash floor")).not.toBeInTheDocument();
  });
});
