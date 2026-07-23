// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalysisPurposePanel } from "./AnalysisPurposePanel";
import type { PlanningWorld } from "./types";

const world = {
  case: { id: "case-purpose", userGoal: "Protect runway", horizon: {}, domainTags: [] },
  routes: [{ id: "route-bounded", interventionPolicy: "Bounded route" }]
} as unknown as PlanningWorld;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("analysis purpose panel", () => {
  it("keeps machine validation, human attestation, and exact disclosure visibly separate", async () => {
    const calls: Array<{ url: string; body?: any }> = [];
    const slice = {
      sliceId: "aps_77777777-7777-4777-8777-777777777777",
      expiresAt: "2026-07-23T13:00:00.000Z",
      source: { artifactId: "isa_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", artifactVersion: 1, semanticRootHash: `isa-sem-v1:${"a".repeat(64)}` },
      purpose: { criterionLinks: [{ criterionId: "isc_33333333-3333-4333-8333-333333333333", statement: "Runway remains positive." }] },
      disclosureManifest: {
        fieldsDisclosed: ["source.artifactId", "purpose.criterionLinks[0]"],
        fieldsRedacted: ["stakeholders"],
        fieldsOmitted: ["evidenceBodies", "principalStatements"]
      }
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("ideal-state-scopes")) return new Response(JSON.stringify({ approved: { bundle: {
        artifact: { id: slice.source.artifactId, version: 1, revisionId: "isar_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab", semanticRootHash: slice.source.semanticRootHash },
        criteria: [{ entityId: "isc_33333333-3333-4333-8333-333333333333", revisionId: "iscr_33333333-3333-4333-8333-333333333334", content: { displayKey: "ISC-1", statement: "Runway remains positive.", claimRole: "outcome", lifecycleState: "active", atomicity: { mode: "leaf" } } }]
      } } }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({
        slice,
        sliceHash: `aps-v1:${"b".repeat(64)}`,
        disclosure: { selectedCriterionCount: 1, selectedMeasurementCount: 0, selectedFogCount: 0, disclosedFieldCount: 2, omittedCategories: slice.disclosureManifest.fieldsOmitted },
        machineValidatedClaims: ["recipient capability binding", "criterion horizon"],
        humanAttestedClaims: ["criterion relevance to the requested analysis", "minimum-necessary disclosure approval"],
        boundaries: ["Machine validation is structural.", "An analysis receipt cannot close an ideal-state criterion."]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const onChange = vi.fn();
    render(<AnalysisPurposePanel world={world} capabilityId="financial_runway" onChange={onChange} />);
    expect(await screen.findByText("Bind this run to an approved outcome")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/I attest that this criterion/));
    fireEvent.click(screen.getByRole("button", { name: "Review exact disclosure" }));
    expect(await screen.findByText("Machine validated")).toBeInTheDocument();
    expect(screen.getByText("Human attested")).toBeInTheDocument();
    expect(screen.getByText("recipient capability binding")).toBeInTheDocument();
    expect(screen.getByText("criterion relevance to the requested analysis")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Exact disclosure · 2 fields"));
    expect(screen.getByText(/evidenceBodies, principalStatements/)).toBeInTheDocument();
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(slice, true));
    expect(calls[1].body.request).toMatchObject({
      capabilityId: "financial_runway",
      criterionIds: ["isc_33333333-3333-4333-8333-333333333333"],
      decision: { actionIds: ["reference:case-purpose", "route-bounded"] }
    });
  });
});
