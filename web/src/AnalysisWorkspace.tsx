import { useMemo, useState } from "react";
import { post } from "./api";
import type { PlanningWorld } from "./types";
import { activateTabFromKeyboard } from "./tabKeyboard";

type Kernel = "robust_route_scoring" | "finite_state_viability" | "evidence_selection";

function templateFor(kernel: Kernel, world: PlanningWorld): Record<string, unknown> {
  if (kernel === "robust_route_scoring") return {
    contractVersion: "1.0",
    kernel,
    sampleSetId: "replace-with-comparable-sample-set-id",
    lossSemantics: "replace with the shared loss definition and sign convention",
    tailAlpha: 0.9,
    ambiguityRadii: [0, 0.1],
    lossLipschitzConstant: 1,
    comparability: {
      sameResolutionRule: true,
      sameHorizon: true,
      sampleUnit: "replace with the common sample unit",
      samplingProcess: "replace with the sampling process",
      iidLikeDeclared: true,
      radiusRule: "replace with the rule that justifies each radius"
    },
    routes: world.routes.map((route) => ({ routeId: route.id, lossSamples: [] }))
  };
  if (kernel === "finite_state_viability") return {
    contractVersion: "1.0",
    kernel,
    mode: "robust_nondeterministic",
    horizonSteps: 4,
    initialStateId: "replace-with-current-state",
    states: [],
    safeStateIds: [],
    controls: [],
    transitions: []
  };
  return {
    contractVersion: "1.0",
    kernel,
    budget: 0,
    delayPenaltyPerDay: 0,
    decisionFactors: [],
    candidates: [],
    guaranteeAssumptions: {
      coverageValueIsMonotone: false,
      coverageValueIsSubmodular: false,
      unitCosts: false,
      verifiedAgainstDeclaredFactors: false
    }
  };
}

const descriptions: Record<Kernel, { label: string; purpose: string; gate: string }> = {
  robust_route_scoring: {
    label: "Robust route loss",
    purpose: "Compare empirical mean and tail loss across genuinely comparable scenario samples, then inspect a declared Wasserstein-radius upper bound.",
    gate: "Requires at least five equal-count loss samples per active route, one resolution rule and horizon, a loss sign convention, and a justified radius rule."
  },
  finite_state_viability: {
    label: "Finite-state viability",
    purpose: "Work backwards through an explicit state/control transition system to test whether hard guardrails remain reachable.",
    gate: "Robust mode treats multiple successors adversarially. Chance mode requires normalized transition probabilities and a user-confirmed threshold."
  },
  evidence_selection: {
    label: "Evidence selection",
    purpose: "Select bounded evidence work against declared decision-factor coverage, cost, delay, risk, and budget.",
    gate: "A 1-1/e claim appears only for verified monotone submodular coverage with equal costs and no delay/risk penalties; every other result is labeled heuristic."
  }
};

export function AnalysisWorkspace({ world }: { world: PlanningWorld }) {
  const [kernel, setKernel] = useState<Kernel>("robust_route_scoring");
  const templates = useMemo(() => Object.fromEntries((Object.keys(descriptions) as Kernel[]).map((id) => [id, JSON.stringify(templateFor(id, world), null, 2)])) as Record<Kernel, string>, [world.case.id, world.routes]);
  const [documents, setDocuments] = useState<Record<Kernel, string>>(templates);
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<Record<string, unknown>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function select(next: Kernel) {
    setKernel(next);
    setConfirmed(false);
    setResult(undefined);
    setError("");
  }

  async function preview() {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const request = JSON.parse(documents[kernel]) as unknown;
      const response = await post<{ committed: false; result: Record<string, unknown> }>("/api/analysis/preview", { caseId: world.case.id, request });
      setResult(response.result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The analysis contract is invalid.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="analysis-workspace">
      <header>
        <p className="eyebrow">Advanced contract lab</p>
        <h2>Run only the analysis you can actually specify</h2>
        <p>These kernels never infer samples, dynamics, probabilities, costs, or guarantees from prose. Edit the JSON contract, confirm its values, and inspect a preview; no result mutates the planning world.</p>
      </header>
      <div className="analysis-kernel-tabs" role="tablist" aria-label="Advanced analysis kernel" onKeyDown={activateTabFromKeyboard}>
        {(Object.keys(descriptions) as Kernel[]).map((id) => <button key={id} role="tab" tabIndex={kernel === id ? 0 : -1} aria-selected={kernel === id} onClick={() => select(id)}>{descriptions[id].label}</button>)}
      </div>
      <div className="analysis-layout">
        <section className="analysis-contract">
          <div className="analysis-contract__intro">
            <h3>{descriptions[kernel].label}</h3>
            <p>{descriptions[kernel].purpose}</p>
            <strong>{descriptions[kernel].gate}</strong>
          </div>
          <label htmlFor="analysis-json">Typed analysis request</label>
          <textarea id="analysis-json" className="analysis-json" rows={24} spellCheck={false} value={documents[kernel]} onChange={(event) => { setDocuments((current) => ({ ...current, [kernel]: event.target.value })); setConfirmed(false); setResult(undefined); }} />
          <label className="analysis-confirm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I confirm that the samples, states, transitions, values, costs, and assumptions in this request are declared inputs—not inferred facts.</span></label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="button-row">
            <button className="button button--quiet" onClick={() => { setDocuments((current) => ({ ...current, [kernel]: templates[kernel] })); setConfirmed(false); setResult(undefined); }}>Reset blank contract</button>
            <button className="button button--primary" disabled={!confirmed || busy} onClick={() => void preview()}>{busy ? "Validating and running…" : "Preview without committing"}</button>
          </div>
        </section>
        <section className="analysis-result" aria-live="polite">
          <p className="eyebrow">Preview result</p>
          {!result ? <div className="empty-state empty-state--tall"><b>No analysis result.</b><span>Blank arrays and zero budgets in the starter contract are deliberate. Replace them with traceable inputs before previewing.</span></div> : <><div className="analysis-result__status"><span>{String(result.status)}</span><strong>No plan mutation</strong></div><h3>{String(result.guaranteeStatus ?? result.mode ?? result.kernel)}</h3><p>{String(result.guarantee ?? result.semantics ?? "Validated contract result")}</p><pre>{JSON.stringify(result, null, 2)}</pre></>}
        </section>
      </div>
    </div>
  );
}
