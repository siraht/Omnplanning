import { useMemo, useState } from "react";
import { post } from "./api";
import type { PlanningWorld } from "./types";

type AccountDraft = {
  id: string;
  name: string;
  balance: string;
  apr: string;
  minimum: string;
  status: "current" | "past_due" | "collections" | "legal_action";
  rateType: "fixed" | "variable" | "unknown";
};

type Projection = {
  strategy: string;
  feasible: boolean;
  status: string;
  payoffMonths?: number;
  payoffDate?: string;
  totalInterest: number;
  totalPaid: number;
  requiredMonthlyBudgetForHorizon?: number;
};

type DebtPlan = {
  inputHash: string;
  semantics: string;
  currency: string;
  projections: Projection[];
  comparison: {
    costMinimizingStrategy?: string;
    recommendationScope: string;
  };
  actions: Array<{
    id: string;
    phase: string;
    label: string;
    rationale: string;
    evidenceRequired: string[];
    escalation?: string;
  }>;
  tripwires: string[];
  professionalReviewGates: string[];
  diagnostics: string[];
};

type DebtRequest = {
  contractVersion: "1.0";
  startMonth: string;
  currency: string;
  accounts: Array<{
    id: string;
    name: string;
    balance: number;
    annualPercentageRate: number;
    minimumPayment: number;
    status: AccountDraft["status"];
    rateType: AccountDraft["rateType"];
    provenance: string[];
  }>;
  monthlyDebtBudget: number;
  currentEmergencyBuffer: number;
  targetEmergencyBuffer: number;
  monthlyBufferContribution: number;
  horizonMonths: number;
  incomeStability: string;
  assumptions: string[];
};

type DebtApprovalPreview = {
  committed: false;
  previewHash: string;
  baseVersionId: string;
  inputHash: string;
  selectedStrategy: string;
  selectedProjection: { payoffMonths: number; payoffDate: string; totalInterest: number; totalPaid: number; peakBalance: number };
  effects: {
    executableTasks: number;
    blockedTasks: number;
    monitoringChecks: number;
    caseSafetyProfileChanged: boolean;
    revalidationTaskIds: string[];
    changes: Array<{ entityType: string; addedIds: string[]; updatedIds: string[]; removedIds: string[]; unchangedIds: string[] }>;
  };
  warnings: string[];
  approvalBoundary: string;
};

function newAccount(index: number): AccountDraft {
  return {
    id: `debt-${index + 1}`,
    name: "",
    balance: "",
    apr: "",
    minimum: "",
    status: "current",
    rateType: "unknown"
  };
}

function money(value: number, currency: string): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}

/** Human authoring and result surface for the deterministic debt-payoff domain pack. */
export function DebtPayoffWorkspace({ world }: { world: PlanningWorld }) {
  const [accounts, setAccounts] = useState<AccountDraft[]>([newAccount(0)]);
  const [startMonth, setStartMonth] = useState(new Date().toISOString().slice(0, 7));
  const [currency, setCurrency] = useState("USD");
  const [monthlyBudget, setMonthlyBudget] = useState("");
  const [currentBuffer, setCurrentBuffer] = useState("0");
  const [targetBuffer, setTargetBuffer] = useState("0");
  const [bufferContribution, setBufferContribution] = useState("0");
  const [horizonMonths, setHorizonMonths] = useState("12");
  const [incomeStability, setIncomeStability] = useState("unknown");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DebtPlan>();
  const [lastRequest, setLastRequest] = useState<DebtRequest>();
  const [selectedStrategy, setSelectedStrategy] = useState("");
  const [approvalRationale, setApprovalRationale] = useState("");
  const [approvalPreview, setApprovalPreview] = useState<DebtApprovalPreview>();
  const [approvalBusy, setApprovalBusy] = useState<"preview" | "approve" | "">("");
  const [committedMessage, setCommittedMessage] = useState("");
  const valid = useMemo(
    () => confirmed && Number(monthlyBudget) > 0 && accounts.every((account) =>
      account.name.trim() && Number(account.balance) > 0 && Number(account.apr) >= 0 && Number(account.minimum) >= 0
    ),
    [accounts, confirmed, monthlyBudget]
  );

  function updateAccount(index: number, patch: Partial<AccountDraft>) {
    setAccounts((current) => current.map((account, accountIndex) =>
      accountIndex === index ? { ...account, ...patch } : account
    ));
    setConfirmed(false);
    setResult(undefined);
    setLastRequest(undefined);
    setApprovalPreview(undefined);
    setCommittedMessage("");
  }

  function invalidateInput() {
    setConfirmed(false);
    setResult(undefined);
    setLastRequest(undefined);
    setApprovalPreview(undefined);
    setCommittedMessage("");
  }

  async function preview() {
    setBusy(true);
    setError("");
    try {
      const request: DebtRequest = {
        contractVersion: "1.0" as const,
        startMonth,
        currency,
        accounts: accounts.map((account) => ({
          id: account.id,
          name: account.name,
          balance: Number(account.balance),
          annualPercentageRate: Number(account.apr),
          minimumPayment: Number(account.minimum),
          status: account.status,
          rateType: account.rateType,
          provenance: ["user-entered from a creditor statement; verify before approval"]
        })),
        monthlyDebtBudget: Number(monthlyBudget),
        currentEmergencyBuffer: Number(currentBuffer),
        targetEmergencyBuffer: Number(targetBuffer),
        monthlyBufferContribution: Number(bufferContribution),
        horizonMonths: Number(horizonMonths),
        incomeStability,
        assumptions: [
          "No new charges, unlisted fees, or missed payments occur.",
          "The debt budget is available after essential obligations.",
          "A rate, minimum, balance, income, or account-status change triggers a new projection."
        ]
      };
      const response = await post<{ committed: false; result: DebtPlan }>(
        "/api/domain-packs/debt-payoff/preview",
        { caseId: world.case.id, request }
      );
      setResult(response.result);
      setLastRequest(request);
      setSelectedStrategy(response.result.comparison.costMinimizingStrategy ?? response.result.projections.find((projection) => projection.feasible)?.strategy ?? "");
      setApprovalRationale("");
      setApprovalPreview(undefined);
      setCommittedMessage("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The debt payoff contract is invalid.");
    } finally {
      setBusy(false);
    }
  }

  function approvalRequest() {
    if (!lastRequest || !selectedStrategy || !approvalRationale.trim()) throw new Error("Choose a feasible strategy and record why it fits before previewing approval.");
    return {
      contractVersion: "1.0",
      request: lastRequest,
      selectedStrategy,
      rationale: approvalRationale.trim()
    };
  }

  async function previewApproval() {
    setApprovalBusy("preview");
    setError("");
    setCommittedMessage("");
    try {
      setApprovalPreview(await post<DebtApprovalPreview>(
        `/api/cases/${world.case.id}/domain-packs/debt-payoff/approval-preview`,
        { request: approvalRequest() }
      ));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The debt strategy cannot be prepared for approval.");
    } finally {
      setApprovalBusy("");
    }
  }

  async function approve() {
    if (!approvalPreview) return;
    setApprovalBusy("approve");
    setError("");
    try {
      await post(`/api/cases/${world.case.id}/domain-packs/debt-payoff/approve`, {
        request: approvalRequest(),
        previewHash: approvalPreview.previewHash
      });
      setCommittedMessage(`${selectedStrategy.replaceAll("_", " ")} is now versioned case work with evidence gates and replan checks.`);
      setApprovalPreview(undefined);
      window.dispatchEvent(new Event("omnplanning:case-updated"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The debt strategy approval conflicted with current case state.");
    } finally {
      setApprovalBusy("");
    }
  }

  function exportResult() {
    if (!result) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([`${JSON.stringify(result, null, 2)}\n`], { type: "application/json" }));
    link.download = `omnplanning-debt-payoff-${result.inputHash.slice(0, 12)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="debt-workspace">
      <header>
        <p className="eyebrow">Debt payoff domain pack · Deterministic preview</p>
        <h2>Build the plan from contractual facts</h2>
        <p>Compare avalanche, snowball, and an optional buffer-first route from balances, APRs, minimums, and a feasible monthly budget. Nothing here predicts income or replaces qualified financial, legal, tax, or insolvency advice.</p>
      </header>
      <div className="debt-layout">
        <section className="panel debt-inputs" aria-label="Debt payoff inputs">
          <div className="debt-global-grid">
            <label>Start month<input type="month" value={startMonth} onChange={(event) => { setStartMonth(event.target.value); invalidateInput(); }} /></label>
            <label>Currency<input value={currency} pattern="[A-Z]{3}" maxLength={3} onChange={(event) => { setCurrency(event.target.value.toUpperCase()); invalidateInput(); }} /></label>
            <label>Monthly debt budget<input type="number" min="0.01" step="0.01" value={monthlyBudget} onChange={(event) => { setMonthlyBudget(event.target.value); invalidateInput(); }} /></label>
            <label>Target horizon, months<input type="number" min="1" max="600" step="1" value={horizonMonths} onChange={(event) => { setHorizonMonths(event.target.value); invalidateInput(); }} /></label>
            <label>Income stability<select value={incomeStability} onChange={(event) => { setIncomeStability(event.target.value); invalidateInput(); }}><option value="unknown">Unknown</option><option value="stable">Stable</option><option value="variable">Variable</option><option value="interrupted">Interrupted</option></select></label>
            <label>Current liquid buffer<input type="number" min="0" step="0.01" value={currentBuffer} onChange={(event) => { setCurrentBuffer(event.target.value); invalidateInput(); }} /></label>
            <label>Target liquid buffer<input type="number" min="0" step="0.01" value={targetBuffer} onChange={(event) => { setTargetBuffer(event.target.value); invalidateInput(); }} /></label>
            <label>Monthly buffer contribution<input type="number" min="0" step="0.01" value={bufferContribution} onChange={(event) => { setBufferContribution(event.target.value); invalidateInput(); }} /></label>
          </div>
          <div className="debt-account-heading"><div><h3>Accounts</h3><p>Use the latest statement for each open debt.</p></div><button className="button button--quiet" onClick={() => { setAccounts((current) => [...current, newAccount(current.length)]); invalidateInput(); }}>Add account</button></div>
          <div className="debt-accounts">
            {accounts.map((account, index) => (
              <fieldset key={account.id} className="debt-account">
                <legend>Account {index + 1}</legend>
                <label>Name<input value={account.name} onChange={(event) => updateAccount(index, { name: event.target.value })} /></label>
                <label>Balance<input type="number" min="0.01" step="0.01" value={account.balance} onChange={(event) => updateAccount(index, { balance: event.target.value })} /></label>
                <label>APR %<input type="number" min="0" max="100" step="0.01" value={account.apr} onChange={(event) => updateAccount(index, { apr: event.target.value })} /></label>
                <label>Minimum payment<input type="number" min="0" step="0.01" value={account.minimum} onChange={(event) => updateAccount(index, { minimum: event.target.value })} /></label>
                <label>Status<select value={account.status} onChange={(event) => updateAccount(index, { status: event.target.value as AccountDraft["status"] })}><option value="current">Current</option><option value="past_due">Past due</option><option value="collections">Collections</option><option value="legal_action">Legal action</option></select></label>
                <label>Rate type<select value={account.rateType} onChange={(event) => updateAccount(index, { rateType: event.target.value as AccountDraft["rateType"] })}><option value="unknown">Unknown</option><option value="fixed">Fixed</option><option value="variable">Variable</option></select></label>
                {accounts.length > 1 && <button className="text-button" onClick={() => { setAccounts((current) => current.filter((_, accountIndex) => accountIndex !== index)); invalidateInput(); }}>Remove account</button>}
              </fieldset>
            ))}
          </div>
          <label className="analysis-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I entered these values from current records and understand that the result is a frozen deterministic scenario, not a probability or professional directive.</span></label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="button button--primary" disabled={!valid || busy} onClick={() => void preview()}>{busy ? "Calculating…" : "Compare payoff routes"}</button>
        </section>
        <section className="debt-results" aria-live="polite">
          {!result ? <div className="empty-state empty-state--tall"><b>No payoff comparison yet.</b><span>Add current statement values, confirm the frozen inputs, and compare routes. No case data changes during preview.</span></div> : (
            <>
              <div className="debt-result-heading"><div><p className="eyebrow">Cost comparison only</p><h3>{result.comparison.costMinimizingStrategy ? `${result.comparison.costMinimizingStrategy.replaceAll("_", " ")} has the lowest modeled interest` : "No route is feasible under the declared budget"}</h3><p>{result.comparison.recommendationScope}</p></div><button className="button button--quiet" onClick={exportResult}>Export JSON</button></div>
              <div className="debt-projections">{result.projections.map((item) => <article key={item.strategy} className={item.feasible ? "debt-projection" : "debt-projection debt-projection--failed"}><span>{item.strategy.replaceAll("_", " ")}</span><strong>{item.payoffMonths ? `${item.payoffMonths} months` : item.status.replaceAll("_", " ")}</strong><dl><div><dt>Interest</dt><dd>{money(item.totalInterest, result.currency)}</dd></div><div><dt>Total paid</dt><dd>{money(item.totalPaid, result.currency)}</dd></div><div><dt>Payoff</dt><dd>{item.payoffDate ?? "Not within horizon"}</dd></div>{item.requiredMonthlyBudgetForHorizon !== undefined && <div><dt>Budget needed</dt><dd>{money(item.requiredMonthlyBudgetForHorizon, result.currency)}/mo</dd></div>}</dl></article>)}</div>
              {result.projections.some((item) => item.feasible) && <section className="panel debt-approval" aria-labelledby="debt-approval-title">
                <div className="panel__label">Governed case application</div>
                <h3 id="debt-approval-title">Choose the route you actually intend to operate</h3>
                <p>Cost and speed are model outputs. Your explicit choice and rationale control which strategy becomes versioned case work.</p>
                <label>Strategy to approve<select aria-label="Strategy to approve" value={selectedStrategy} onChange={(event) => { setSelectedStrategy(event.target.value); setApprovalPreview(undefined); setCommittedMessage(""); }}>
                  {result.projections.filter((item) => item.feasible).map((item) => <option key={item.strategy} value={item.strategy}>{item.strategy.replaceAll("_", " ")} · {item.payoffMonths} months · {money(item.totalInterest, result.currency)} interest</option>)}
                </select></label>
                <label>Approval rationale<textarea aria-label="Debt strategy approval rationale" rows={3} value={approvalRationale} onChange={(event) => { setApprovalRationale(event.target.value); setApprovalPreview(undefined); setCommittedMessage(""); }} placeholder="Why does this route fit the protected buffer, risk tolerance, and current records?" /></label>
                <button className="button button--quiet" disabled={!selectedStrategy || !approvalRationale.trim() || Boolean(approvalBusy)} onClick={() => void previewApproval()}>{approvalBusy === "preview" ? "Building exact preview…" : "Preview case application"}</button>
                {approvalPreview && <article className="debt-approval__preview">
                  <div><span>Exact preview · {approvalPreview.previewHash.slice(0, 12)}</span><strong>{approvalPreview.selectedStrategy.replaceAll("_", " ")} · {approvalPreview.selectedProjection.payoffMonths} modeled months</strong></div>
                  <dl><div><dt>Executable tasks</dt><dd>{approvalPreview.effects.executableTasks}</dd></div><div><dt>Pending review gates</dt><dd>{approvalPreview.effects.blockedTasks}</dd></div><div><dt>Tripwire checks</dt><dd>{approvalPreview.effects.monitoringChecks}</dd></div><div><dt>Evidence to revalidate</dt><dd>{approvalPreview.effects.revalidationTaskIds.length}</dd></div></dl>
                  <ul>{approvalPreview.effects.changes.map((change) => <li key={change.entityType}><b>{change.entityType}</b> · {change.addedIds.length} add · {change.updatedIds.length} update · {change.removedIds.length} remove · {change.unchangedIds.length} unchanged</li>)}</ul>
                  <p>{approvalPreview.approvalBoundary}</p>
                  <button className="button button--primary" disabled={Boolean(approvalBusy)} onClick={() => void approve()}>{approvalBusy === "approve" ? "Committing exact plan…" : "Approve exact debt plan"}</button>
                </article>}
                {committedMessage && <p className="success-note" role="status">{committedMessage}</p>}
              </section>}
              <section className="panel"><div className="panel__label">Evidence-gated action plan</div><ol className="debt-actions">{result.actions.map((action) => <li key={action.id}><span>{action.phase}</span><div><h4>{action.label}</h4><p>{action.rationale}</p><small>Evidence: {action.evidenceRequired.join(" · ")}</small>{action.escalation && <strong>{action.escalation}</strong>}</div></li>)}</ol></section>
              <div className="debt-guardrails"><section className="panel"><h3>Re-run tripwires</h3><ul>{result.tripwires.map((item) => <li key={item}>{item}</li>)}</ul></section><section className="panel"><h3>Professional review gates</h3><ul>{result.professionalReviewGates.map((item) => <li key={item}>{item}</li>)}</ul></section></div>
              <p className="semantic-note">{result.semantics}. {result.diagnostics.join(" ")}</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
