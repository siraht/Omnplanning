// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DebtPayoffWorkspace } from "./DebtPayoffWorkspace";
import type { PlanningWorld } from "./types";

const world = { case: { id: "case-debt" } } as PlanningWorld;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("debt payoff workspace", () => {
  it("requires confirmed statement inputs and renders the specific operating plan", async () => {
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({
        committed: false,
        result: {
          inputHash: "abc123456789",
          semantics: "deterministic contractual-cashflow projection; no probability claim",
          currency: "USD",
          projections: [
            { strategy: "avalanche", feasible: true, status: "paid_off", payoffMonths: 12, payoffDate: "2027-07", totalInterest: 0, totalPaid: 1200 },
            { strategy: "snowball", feasible: true, status: "paid_off", payoffMonths: 12, payoffDate: "2027-07", totalInterest: 0, totalPaid: 1200 }
          ],
          comparison: { costMinimizingStrategy: "avalanche", recommendationScope: "Cost comparison under declared inputs." },
          actions: [{ id: "debt.verify", phase: "verify", label: "Reconcile every balance", rationale: "Inputs must be current.", evidenceRequired: ["latest statement"] }],
          tripwires: ["A minimum would be missed."],
          professionalReviewGates: ["Review legal implications before irreversible action."],
          diagnostics: ["Monthly approximation."]
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<DebtPayoffWorkspace world={world} />);
    const compare = screen.getByRole("button", { name: "Compare payoff routes" });
    expect(compare).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Monthly debt budget"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Zero-rate balance" } });
    fireEvent.change(screen.getByLabelText("Balance"), { target: { value: "1200" } });
    fireEvent.change(screen.getByLabelText("APR %"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Minimum payment"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("checkbox"));
    expect(compare).toBeEnabled();
    fireEvent.click(compare);

    expect(await screen.findByText("avalanche has the lowest modeled interest")).toBeInTheDocument();
    expect(screen.getByText("Reconcile every balance")).toBeInTheDocument();
    expect(screen.getByText("A minimum would be missed.")).toBeInTheDocument();
    await waitFor(() => expect(calls[0]).toMatchObject({
      caseId: "case-debt",
      request: {
        monthlyDebtBudget: 100,
        accounts: [{ name: "Zero-rate balance", balance: 1200, annualPercentageRate: 0, minimumPayment: 100 }]
      }
    }));
  });

  it("requires a rationale and exact effect preview before applying one strategy to the case", async () => {
    const urls: string[] = [];
    const caseUpdated = vi.fn();
    window.addEventListener("omnplanning:case-updated", caseUpdated);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      const body = url.endsWith("/approval-preview")
        ? {
            committed: false,
            previewHash: "preview-debt-123456",
            baseVersionId: "version-1",
            inputHash: "input-1",
            selectedStrategy: "avalanche",
            selectedProjection: { payoffMonths: 12, payoffDate: "2027-07", totalInterest: 0, totalPaid: 1200, peakBalance: 1200 },
            effects: {
              executableTasks: 8,
              blockedTasks: 0,
              monitoringChecks: 6,
              caseSafetyProfileChanged: true,
              revalidationTaskIds: [],
              changes: [{ entityType: "task", addedIds: ["one"], updatedIds: [], removedIds: [], unchangedIds: [] }]
            },
            warnings: [],
            approvalBoundary: "Only this exact preview can be approved."
          }
        : url.endsWith("/approve")
          ? { committed: true }
          : {
              committed: false,
              result: {
                inputHash: "abc123456789",
                semantics: "deterministic contractual-cashflow projection; no probability claim",
                currency: "USD",
                projections: [
                  { strategy: "avalanche", feasible: true, status: "paid_off", payoffMonths: 12, payoffDate: "2027-07", totalInterest: 0, totalPaid: 1200 },
                  { strategy: "snowball", feasible: true, status: "paid_off", payoffMonths: 12, payoffDate: "2027-07", totalInterest: 0, totalPaid: 1200 }
                ],
                comparison: { costMinimizingStrategy: "avalanche", recommendationScope: "Cost comparison under declared inputs." },
                actions: [],
                tripwires: [],
                professionalReviewGates: [],
                diagnostics: []
              }
            };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<DebtPayoffWorkspace world={world} />);
    fireEvent.change(screen.getByLabelText("Monthly debt budget"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Zero-rate balance" } });
    fireEvent.change(screen.getByLabelText("Balance"), { target: { value: "1200" } });
    fireEvent.change(screen.getByLabelText("APR %"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Minimum payment"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Compare payoff routes" }));
    expect(await screen.findByRole("heading", { name: "Choose the route you actually intend to operate" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preview case application" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Debt strategy approval rationale"), { target: { value: "This preserves the confirmed buffer and minimizes modeled interest." } });
    fireEvent.click(screen.getByRole("button", { name: "Preview case application" }));
    expect(await screen.findByText(/8/)).toBeInTheDocument();
    expect(screen.getByText("Only this exact preview can be approved.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve exact debt plan" }));
    expect(await screen.findByText(/is now versioned case work/)).toBeInTheDocument();
    expect(urls).toEqual(expect.arrayContaining([
      "/api/domain-packs/debt-payoff/preview",
      "/api/cases/case-debt/domain-packs/debt-payoff/approval-preview",
      "/api/cases/case-debt/domain-packs/debt-payoff/approve"
    ]));
    expect(caseUpdated).toHaveBeenCalledTimes(1);
    window.removeEventListener("omnplanning:case-updated", caseUpdated);
  });
});
