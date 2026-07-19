// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataOperations, RestoreData } from "./DataOperations";
import type { PlanningWorld } from "./types";

const world = {
  case: { id: "case-sensitive", userGoal: "Protect local planning data" }
} as PlanningWorld;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("case data operations", () => {
  it("offers portable exports and requires both exact deletion confirmations", () => {
    render(<DataOperations world={world} onDeleted={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Download case archive" })).toHaveAttribute("href", "/api/cases/case-sensitive/archive");
    expect(screen.getByRole("link", { name: "Download PDF dossier" })).toHaveAttribute("href", "/api/cases/case-sensitive/exports/dossier.pdf");
    expect(screen.getByRole("link", { name: "Download shareable HTML" })).toHaveAttribute("href", "/api/cases/case-sensitive/exports/dossier.html");
    expect(screen.getByRole("link", { name: "Back up workspace" })).toHaveAttribute("href", "/api/backups/workspace");
    const button = screen.getByRole("button", { name: "Permanently delete case" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Repeat the case ID"), { target: { value: "case-sensitive" } });
    fireEvent.change(screen.getByLabelText("Type DELETE"), { target: { value: "delete" } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type DELETE"), { target: { value: "DELETE" } });
    expect(button).toBeEnabled();
  });

  it("deletes through the complete-deletion endpoint and leaves navigation to the parent", async () => {
    const calls: Array<{ method?: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push({ method: init?.method, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(JSON.stringify({ caseId: "case-sensitive", deleted: { cases: 1 } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const onDeleted = vi.fn();
    render(<DataOperations world={world} onDeleted={onDeleted} />);
    fireEvent.change(screen.getByLabelText("Repeat the case ID"), { target: { value: "case-sensitive" } });
    fireEvent.change(screen.getByLabelText("Type DELETE"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Permanently delete case" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(calls).toEqual([{ method: "DELETE", body: { confirmCaseId: "case-sensitive", confirmation: "DELETE" } }]);
  });

  it("validates a restore file before approving its exact hash", async () => {
    const archive = { contractVersion: "1.0", archiveHash: "verified-hash", world: { case: { id: "restored-case" } } };
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push(body);
      return new Response(JSON.stringify(body.approve === true
        ? { committed: true, caseId: "restored-case" }
        : { committed: false, preview: { caseId: "restored-case", goal: "Recovered plan", archiveHash: "verified-hash", counts: { versions: 2 } } }), {
        status: body.approve === true ? 201 : 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const restored = vi.fn(async () => undefined);
    render(<RestoreData onRestored={restored} />);
    const file = new File([JSON.stringify(archive)], "case.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(archive) });
    fireEvent.change(screen.getByLabelText("Choose JSON backup"), { target: { files: [file] } });
    expect(await screen.findByText("Recovered plan")).toBeInTheDocument();
    expect(screen.getByText("verified-hash")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve exact restore" }));
    await waitFor(() => expect(restored).toHaveBeenCalledOnce());
    expect(calls).toEqual([
      { archive, approve: false },
      { archive, approve: true, previewHash: "verified-hash" }
    ]);
  });

  it("shows portfolio history in a workspace restore preview", async () => {
    const backup = { contractVersion: "1.1", backupHash: "workspace-hash", cases: [{ caseId: "one" }, { caseId: "two" }], portfolios: [{ portfolioId: "program" }] };
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify(body.approve === true
        ? { committed: true, importedCaseIds: ["one", "two"], importedPortfolioIds: ["program"] }
        : { committed: false, preview: { backupHash: "workspace-hash", caseCount: 2, cases: [{ caseId: "one", goal: "First" }, { caseId: "two", goal: "Second" }], portfolioCount: 1, portfolios: [{ portfolioId: "program", name: "Durable program", versionCount: 3 }] } }), {
        status: body.approve === true ? 201 : 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const restored = vi.fn(async () => undefined);
    render(<RestoreData onRestored={restored} />);
    const file = new File([JSON.stringify(backup)], "workspace.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(backup) });
    fireEvent.change(screen.getByLabelText("Choose JSON backup"), { target: { files: [file] } });
    expect(await screen.findByText("2 cases · 1 portfolios")).toBeInTheDocument();
    expect(screen.getByText("Durable program (3 versions)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve exact restore" }));
    await waitFor(() => expect(restored).toHaveBeenCalledOnce());
  });
});
