import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileISAAuthoringRequest } from "../src/isa/authoring.js";
import { previewAnalysisPurposeSlice } from "../src/isa/purpose.js";
import { ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { OmndictionClient } from "../src/omndiction/client.js";
import { compileFinancialRunwayScenario, referencePolicyId } from "../src/omndiction/contracts.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";

const actor = {
  actorId: "m6-dogfood-owner",
  actorType: "user" as const,
  source: "M6 purpose-bound forecast dogfood"
};

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Exercise the reviewed-purpose forecast boundary through the installed Omndiction subprocess and real SQLite ledger. */
async function main(): Promise<void> {
  const executable = resolve("../Omndiction/.venv/bin/omndiction");
  invariant(existsSync(executable), `installed Omndiction executable is missing: ${executable}`);
  const directory = mkdtempSync(join(tmpdir(), "omnplanning-isa-m6-dogfood-"));
  const storage = new PlanningRepository(join(directory, "planning.sqlite"));
  try {
    const now = new Date();
    const createdAt = new Date(now.getTime() - 300_000).toISOString();
    const scenarioStart = now.toISOString().slice(0, 10);
    const scenarioEndDate = new Date(`${scenarioStart}T00:00:00.000Z`);
    scenarioEndDate.setUTCMonth(scenarioEndDate.getUTCMonth() + 3);
    const scenarioEnd = scenarioEndDate.toISOString().slice(0, 10);
    const horizonEndsAt = `${scenarioEnd}T23:59:59.000Z`;
    const observableOutcome = "Accepted operating-account observations show a positive cash balance throughout the three-month horizon.";
    const compiled = compileISAAuthoringRequest({
      interviewId: `runway-dogfood-${now.toISOString()}`,
      scopeId: "case-001",
      createdAt,
      literalGoal: "Preserve enough operating cash to run the consulting business through the next three months.",
      whyItMatters: "A viable runway protects the owner's ability to deliver existing work and choose future work deliberately.",
      currentProblem: "The effect of the current and proposed operating policies on cash runway is uncertain.",
      currentReality: "Opening cash, recurring receipts, and operating expenses are known estimates, while realized timing and amounts remain uncertain.",
      experientialVision: "The owner can see the assumptions, uncertainty, and tradeoffs and choose a policy without treating a forecast as observed reality.",
      minimumAcceptableState: "The accepted operating accounts remain above a zero-dollar shortfall threshold throughout the bounded horizon.",
      protectedConditions: ["Never treat a simulated balance as observed cash or as authority to move money."],
      unacceptableOutcomes: ["A passive forecast is represented as proof that an intervention caused an outcome."],
      stakeholders: ["Consulting business owner"],
      principles: ["Keep forecast evidence, resolved model scores, and criterion evaluation as separate records."],
      hardConstraints: ["Only the owner can approve an operating-policy change."],
      observableOutcomes: [observableOutcome],
      resolutionRule: "Resolve only from reconciled operating-account observations covering every period through the horizon end.",
      maintenanceCondition: "Reforecast after a material cash-flow change and reconcile the eventual observations separately.",
      materialUnknowns: ["Realized receipt timing", "Unplanned operating expenses"],
      metricGamingRisks: ["Omitting likely expenses can make modeled runway appear safer without improving reality."],
      horizonEndsAt,
      governance: {
        sensitiveDomains: ["financial"],
        irreversibleCommitment: "no",
        affectedPeople: "self_only",
        dataSensitivity: "confidential",
        externalAuthority: "none",
        decisionStakes: "medium",
        modelDependentDecision: "yes"
      },
      requestedProfile: "governed",
      interpretationsReviewed: true
    });
    invariant(compiled.approvable, `runway ISA did not compile as approvable: ${JSON.stringify(compiled.diagnostics)}`);

    const isa = new ISARepository(storage.db);
    const candidate = isa.createCandidate({ bundle: compiled.bundle, expectedBase: null, actorSource: actor, createdAt });
    const approved = isa.approveCandidate({
      candidateRevisionId: candidate.envelope.candidateRevisionId,
      approvalHash: isaCandidateApprovalHash(candidate.envelope),
      actorSource: actor,
      approvedAt: new Date(now.getTime() - 240_000).toISOString()
    });
    const criterion = approved.bundle.criteria.find((item) =>
      item.content.lifecycleState === "active"
      && item.content.atomicity.mode === "leaf"
      && item.content.statement === observableOutcome
    );
    invariant(criterion, "approved runway ISA has no active leaf criterion");

    const world = buildSampleWorld();
    world.case.horizon.startsAt = `${scenarioStart}T00:00:00.000Z`;
    world.case.horizon.endsAt = `${scenarioEnd}T00:00:00.000Z`;
    const referenceId = referencePolicyId(world.case.id);
    const routeId = world.routes[0]!.id;
    const policy = (income: number, expense: number) => ({
      recurringCashFlows: [
        {
          id: `receipts-${income}`,
          label: "Monthly receipts",
          direction: "inflow" as const,
          amountPerPeriod: {
            kind: "triangular" as const,
            low: income * 0.75,
            mode: income,
            high: income * 1.15,
            provenance: ["owner-reviewed planning estimate"]
          }
        },
        {
          id: `expenses-${expense}`,
          label: "Monthly operating expenses",
          direction: "outflow" as const,
          amountPerPeriod: {
            kind: "triangular" as const,
            low: expense * 0.9,
            mode: expense,
            high: expense * 1.25,
            provenance: ["owner-reviewed planning estimate"]
          }
        }
      ],
      oneTimeCashFlows: [],
      taxRate: 0,
      dependenceAssumption: "independent" as const
    });
    const scenario = compileFinancialRunwayScenario(world, {
      currency: "USD",
      openingCash: 8_000,
      shortfallThreshold: 0,
      periodCount: 3,
      step: "monthly",
      assumptions: ["No financing is added during the reviewed horizon."],
      policies: {
        [referenceId]: policy(3_000, 5_500),
        [routeId]: policy(7_000, 5_000)
      }
    }, now);

    const purpose = previewAnalysisPurposeSlice({
      bundle: approved.bundle,
      sliceId: `aps_${randomUUID()}`,
      criterionIds: [criterion.entityId],
      fogIds: [],
      analysisKind: "forecast",
      capabilityId: "financial_runway",
      querySemantics: "passive_forecast",
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
      informationCutoff: new Date(now.getTime() - 60_000).toISOString(),
      reviewedBy: actor.actorId,
      reviewedAt: new Date(now.getTime() - 30_000).toISOString(),
      actionAuthority: "not_requested",
      decision: {
        decisionId: "decision.operating-policy",
        question: "Which reviewed operating policy better protects runway under the stated assumptions?",
        actionIds: [referenceId, routeId],
        resultWouldChangeDecision: "Prefer the proposed policy only if it materially lowers modeled shortfall risk without violating protected conditions.",
        decisionRuleProfile: "robust_expected_utility/1"
      },
      prohibitedUses: [
        "Do not interpret this passive forecast as an intervention effect.",
        "Do not close the linked ideal-state criterion from this forecast.",
        "Do not execute a financial transaction from this analysis."
      ],
      reconciliationToken: `reconcile:${approved.bundle.artifact.id}:${approved.bundle.artifact.version}:operating-policy`
    });
    invariant(purpose.disclosure.selectedCriterionCount === 1, "purpose disclosed more than one criterion");
    invariant(purpose.disclosure.selectedFogCount === 0, "purpose disclosed unrelated fog");
    invariant(purpose.slice.disclosureManifest.fieldsOmitted.includes("evidenceBodies"), "evidence bodies were not explicitly omitted");
    invariant(purpose.slice.disclosureManifest.fieldsRedacted.includes("stakeholders"), "stakeholders were not explicitly redacted");

    const client = new OmndictionClient(executable, join(directory, "forecast-ledger.jsonl"), 30_000);
    const result = await client.forecastWithPurpose(scenario, routeId, purpose.slice, { seed: 23, samples: 512 });
    const finishedAt = Date.parse(result.analysisReceipt.finishedAt);
    const ingestedAt = new Date(Math.max(Date.now(), finishedAt + 1)).toISOString();
    const record = isa.appendAnalysisReceipt({
      purpose: purpose.slice,
      receipt: result.analysisReceipt,
      receiptHash: result.analysisReceiptHash,
      ingestedAt
    });

    const receiptCount = (storage.db.prepare(
      "SELECT COUNT(*) AS count FROM isa_analysis_receipts WHERE artifact_id = ?"
    ).get(approved.bundle.artifact.id) as { count: number }).count;
    const evaluationCount = (storage.db.prepare(
      "SELECT COUNT(*) AS count FROM isa_criterion_evaluations WHERE artifact_id = ?"
    ).get(approved.bundle.artifact.id) as { count: number }).count;
    invariant(receiptCount === 1, "the purpose-bound receipt was not persisted exactly once");
    invariant(evaluationCount === 0, "forecast ingestion improperly created a criterion evaluation");
    invariant(record.receipt.outputs.resultRole === "analytical_context", "forecast result was not limited to analytical context");
    invariant(record.receipt.forecastLifecycle.criterionEvaluationCreated === false, "receipt claims a criterion evaluation was created");
    invariant(record.receipt.method.executionDeterminism === "seeded_environment_bound", "forecast determinism provenance is missing");
    invariant(record.receipt.method.uncertaintyRepresentation.length > 0, "forecast uncertainty representation is missing");
    invariant(record.receipt.validation.humanRelevanceAttested, "human relevance attestation was not preserved");
    invariant(record.receipt.request.machineValidatedPurposeClaims.includes("recipient"), "machine recipient validation was not preserved");
    invariant(record.receipt.validation.warnings.some((warning) => warning.toLowerCase().includes("passive")), "passive-versus-intervention warning is missing");

    const shortfall = result.run.forecasts.find((forecast) =>
      forecast.event_id === "cash_shortfall" && forecast.prediction.prediction_type === "binary"
    );
    invariant(shortfall?.prediction.prediction_type === "binary", "cash-shortfall forecast is missing");
    process.stdout.write(`${JSON.stringify({
      dogfood: "M6 reviewed ISA to real Omndiction subprocess",
      runtime: { executable, capability: record.receipt.method.capabilityId, version: record.receipt.method.capabilityVersion },
      approvedISA: {
        artifactId: approved.bundle.artifact.id,
        version: approved.bundle.artifact.version,
        criterionId: criterion.entityId,
        governanceProfile: approved.bundle.artifact.governanceProfile
      },
      reviewGate: {
        machineValidatedClaims: purpose.machineValidatedClaims,
        humanAttestedClaims: purpose.humanAttestedClaims,
        disclosedFields: purpose.slice.disclosureManifest.fieldsDisclosed,
        redactedFields: purpose.slice.disclosureManifest.fieldsRedacted,
        omittedFields: purpose.slice.disclosureManifest.fieldsOmitted
      },
      forecast: {
        policyId: routeId,
        samples: result.analysisReceipt.completeness.budget.samples,
        shortfallProbability: shortfall.prediction.probability,
        uncertaintyRepresentation: result.analysisReceipt.method.uncertaintyRepresentation,
        executionDeterminism: result.analysisReceipt.method.executionDeterminism
      },
      ledger: { receiptCount, evaluationCount, receiptHash: record.receiptHash },
      acceptance: {
        realSubprocess: true,
        exactPurposeBinding: record.receipt.purpose.sliceHash === purpose.sliceHash,
        minimumDisclosure: true,
        machineAndHumanClaimsSeparated: true,
        passiveNotIntervention: true,
        analyticalContextOnly: true,
        criterionUnchanged: evaluationCount === 0,
        forecastResolutionAndScoringRemainSeparate: !record.receipt.forecastLifecycle.resolvedOutcomeId && !record.receipt.forecastLifecycle.scoreRecordId
      }
    }, null, 2)}\n`);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

await main();
