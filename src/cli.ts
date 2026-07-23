#!/usr/bin/env node
import { Command } from "commander";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { CURRENT_SCHEMA_VERSION } from "./domain/schema.js";
import { validatePlanningWorld } from "./domain/validation.js";
import { EngineClient } from "./engine/client.js";
import { decisionListCsv, dossierMarkdown, evidenceListCsv, monitoringListCsv, taskListCsv } from "./export/exporters.js";
import {
  operatingGraphMermaid,
  operatingGuideMarkdown,
  operatingTasksCsv,
  operatingTimelineCsv
} from "./export/operatingGuideExports.js";
import { buildSampleWorld } from "./fixtures/sampleWorld.js";
import { PlanningRepository } from "./storage/repository.js";
import { seedWorldFromTemplate, type TemplateId } from "./templates/templates.js";
import { buildOperatingGuide } from "./planning/operatingGuide.js";
import { caseArchiveSchema, workspaceBackupSchema } from "./storage/archive.js";
import { runKernelPreview } from "./computation/kernels.js";
import { planDebtPayoff } from "./domainPacks/debtPayoff.js";
import { applyDebtPayoffIntegration, previewDebtPayoffIntegration } from "./domainPacks/debtPayoffIntegration.js";
import { analyzePlanningMethods } from "./planning/methodEngine.js";
import { previewMethodTaskProposal } from "./planning/methodTaskProposal.js";
import { analyzeProjectCorpus, compactProjectCorpusAnalysis } from "./planning/projectDecomposition.js";
import { previewProjectArtifact } from "./planning/projectArtifacts.js";
import { previewProjectRevision } from "./planning/projectRevision.js";
import { analyzePlanningPortfolio } from "./planning/portfolio.js";
import {
  capabilityDocument,
  completionScript,
  contractJsonSchema,
  contractNames,
  installedVersion,
  robotGuide
} from "./cliDiscovery.js";
import { caseStatus, diagnoseInstallation, listWorkspaceCases, showCase, triageWorkspace } from "./cliWorkspace.js";
import { cliErrorDocument } from "./cliErrors.js";
import { reproducibleIdentity } from "./reproducibility.js";
import { compileISAAuthoringRequest, auditISAReadiness, isaPatternCatalog, proposeISAPattern } from "./isa/authoring.js";
import { isaExportProfileSchema, previewISAMarkdownImport } from "./isa/export.js";
import {
  approveISACandidate,
  createAuthoredISACandidate,
  describeISACandidate,
  diffISACandidate,
  exportApprovedISA,
  previewISACandidateImpact,
  showISA
} from "./isa/operations.js";
import { ISARepository } from "./isa/repository.js";
import { auditCriterionAwareProject } from "./isa/planningIntegration.js";
import { approveCriterionEvaluation, deriveGapAssessment, previewCriterionEvaluation } from "./isa/evaluation.js";
import { assessReevaluation } from "./isa/evaluationLifecycle.js";
import { previewAnalysisPurposeSlice } from "./isa/purpose.js";
import { analysisPurposeSliceSchema } from "./isa/interoperability.js";
import { OmndictionClient } from "./omndiction/client.js";
import { omndictionScenarioSpecSchema, serviceCapacityScenarioSpecSchema } from "./omndiction/contracts.js";
import { evaluateLongitudinalEvidenceHealth, projectDirectionPortfolioHealth } from "./isa/longitudinal.js";
import { ISAJobRepository, isaJobRequestSchema, type ISAJobRecord } from "./isa/jobs.js";
import { ISAJobRunner } from "./isa/jobRunner.js";

const program = new Command();

program
  .name("omnplan-v2")
  .description("Compile, compare, execute, monitor, and revise explicit local-first plans.")
  .version(installedVersion())
  .showSuggestionAfterError()
  .exitOverride()
  .configureOutput({ outputError: () => undefined })
  .addHelpText(
    "after",
    `\nAgent discovery:\n  omnplan-v2 capabilities        Machine-readable command and safety contract\n  omnplan-v2 robot-docs          Paste-ready safe operating guide\n  omnplan-v2 schema              List live input contracts\n\nExamples:\n  omnplan-v2 new --goal "Pay off my debt in one year" --template debt_payoff --dry-run\n  omnplan-v2 methods-analyze --input examples/planning-methods.json\n  omnplan-v2 triage --db .omnplanning/omnplanning-v2.db\n`
  );

program.command("capabilities").description("Print the stable machine-readable CLI and safety contract.").action(() => {
  process.stdout.write(JSON.stringify(capabilityDocument(), null, 2) + "\n");
});

program.command("robot-docs").description("Print a paste-ready guide for agents and shell automation.").action(() => {
  process.stdout.write(robotGuide());
});

program
  .command("schema [contract]")
  .description("List accepted input contracts or print one live JSON Schema.")
  .action((contract?: string) => {
    process.stdout.write(JSON.stringify(contract ? contractJsonSchema(contract) : { contracts: contractNames() }, null, 2) + "\n");
  });

program
  .command("completion <shell>")
  .description("Print static command completion for bash, zsh, or fish.")
  .action((shell: string) => {
    process.stdout.write(completionScript(shell));
  });

program
  .command("doctor")
  .description("Run read-only runtime, SQLite, and local computation-engine diagnostics.")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .option("--skip-engine", "skip the local Python engine diagnostic")
  .action(async (options: { db: string; skipEngine?: boolean }) => {
    const result = await diagnoseInstallation({ dbPath: options.db, skipEngine: options.skipEngine });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    if (!result.ok) process.exitCode = 1;
  });

program
  .command("list")
  .description("List persisted planning cases in deterministic JSON order.")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(listWorkspaceCases(repo), null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("show")
  .description("Show a bounded case summary, or the full validated PlanningWorld.")
  .requiredOption("--case <id>", "case id")
  .option("--full", "include the complete PlanningWorld")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; full?: boolean; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(showCase(repo, options.case, options.full), null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("status")
  .description("Show one case's alerts, blockers, review queues, actions, routes, and boundaries.")
  .requiredOption("--case <id>", "case id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(caseStatus(repo, options.case), null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("triage")
  .description("Rank workspace cases by urgent alerts, review needs, and next action.")
  .option("--case <id>", "restrict triage to one case")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case?: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(triageWorkspace(repo, options.case), null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program.command("smoke").description("Validate the sample PlanningWorld and ping the Python engine.").action(async () => {
  const world = buildSampleWorld();
  const validation = validatePlanningWorld(world);
  if (!validation.ok) {
    process.stderr.write(`schema validation failed:\n${validation.errors.map((error) => `- ${error}`).join("\n")}\n`);
    process.exitCode = 1;
    return;
  }
  const engine = new EngineClient();
  try {
    const ping = await engine.ping();
    const score = await engine.request("score_routes", { routes: world.routes }, { compute: true, timeoutMs: 30_000 });
    process.stdout.write(
      JSON.stringify(
        {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          worldId: world.id,
          routeCount: world.routes.length,
          warnings: validation.warnings,
          engine: ping.result ?? ping.error,
          score: score.result ?? score.error
        },
        null,
        2
      ) + "\n"
    );
    if (ping.error || score.error) process.exitCode = 1;
  } finally {
    await engine.stop();
  }
});

program.command("validate-sample").description("Validate the bundled sparse sample PlanningWorld only.").action(() => {
  const validation = validatePlanningWorld(buildSampleWorld());
  process.stdout.write(JSON.stringify(validation, null, 2) + "\n");
  if (!validation.ok) process.exitCode = 1;
});

program
  .command("init-sample")
  .description("Persist the bundled sample PlanningWorld into local SQLite.")
  .option("--dry-run", "validate and describe the write without creating a database")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { dryRun?: boolean; db: string }) => {
    const world = buildSampleWorld();
    if (options.dryRun) {
      process.stdout.write(JSON.stringify({
        committed: false,
        operation: "init-sample",
        database: options.db,
        preview: {
          caseId: world.case.id,
          goal: world.case.userGoal,
          routes: world.routes.length,
          tasks: world.tasks.length,
          validation: validatePlanningWorld(world)
        },
        hint: "Repeat without --dry-run to create the database and persist this bundled sample shape."
      }, null, 2) + "\n");
      return;
    }
    const repo = new PlanningRepository(options.db);
    try {
      repo.saveNewWorld(world);
      process.stdout.write(JSON.stringify({ committed: true, operation: "init-sample", caseId: world.case.id, database: options.db }) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("new")
  .description("Seed a sparse plan from a template.")
  .requiredOption("--goal <goal>", "desired outcome")
  .option("--template <id>", "business_launch | skill_acquisition | decision_evaluation | debt_payoff", "business_launch")
  .option("--dry-run", "validate and describe the write without creating a database")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { goal: string; template: TemplateId; dryRun?: boolean; db: string }) => {
    const identity = reproducibleIdentity(`new\0${options.template}\0${options.goal}`);
    const world = seedWorldFromTemplate(options.template, options.goal, undefined, identity);
    if (options.dryRun) {
      process.stdout.write(JSON.stringify({
        committed: false,
        operation: "new",
        database: options.db,
        preview: {
          caseId: world.case.id,
          goal: world.case.userGoal,
          template: options.template,
          targetOutcome: world.outcome.targetOutcome,
          routes: world.routes.length,
          tasks: world.tasks.length,
          validation: validatePlanningWorld(world)
        },
        hint: "Repeat without --dry-run to create the database if needed and persist a new case with fresh identifiers."
      }, null, 2) + "\n");
      return;
    }
    const repo = new PlanningRepository(options.db);
    try {
      repo.saveNewWorld(world);
      process.stdout.write(JSON.stringify({ committed: true, operation: "new", caseId: world.case.id, database: options.db }) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("export")
  .description("Export a case or its approved operating guide.")
  .requiredOption("--case <id>", "case id")
  .option(
    "--format <format>",
    "json | archive | markdown | tasks-csv | decisions-csv | evidence-csv | monitoring-csv | operating-guide | operating-tasks-csv | operating-timeline-csv | operating-graph",
    "json"
  )
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; format: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const world = repo.getWorld(options.case);
      if (!world) throw new Error(`case not found: ${options.case}`);
      if (options.format === "json") process.stdout.write(repo.exportWorld(options.case) + "\n");
      else if (options.format === "archive") process.stdout.write(JSON.stringify(repo.exportCaseArchive(options.case), null, 2) + "\n");
      else if (options.format === "markdown") process.stdout.write(dossierMarkdown(world));
      else if (options.format === "tasks-csv") process.stdout.write(taskListCsv(world) + "\n");
      else if (options.format === "decisions-csv") process.stdout.write(decisionListCsv(world) + "\n");
      else if (options.format === "evidence-csv") process.stdout.write(evidenceListCsv(world) + "\n");
      else if (options.format === "monitoring-csv") process.stdout.write(monitoringListCsv(world) + "\n");
      else {
        const guide = buildOperatingGuide(world);
        if (options.format === "operating-guide") process.stdout.write(operatingGuideMarkdown(guide));
        else if (options.format === "operating-tasks-csv") process.stdout.write(operatingTasksCsv(guide));
        else if (options.format === "operating-timeline-csv") process.stdout.write(operatingTimelineCsv(guide));
        else if (options.format === "operating-graph") process.stdout.write(operatingGraphMermaid(guide));
        else throw new Error(`unsupported export format: ${options.format}`);
      }
    } finally {
      repo.close();
    }
  });

program
  .command("import-case")
  .description("Validate a case archive, then import it only when its exact hash is approved.")
  .requiredOption("--input <path>", "case archive JSON path")
  .option("--approve-hash <hash>", "exact archive hash to approve")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; approveHash?: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const archive = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
      const parsed = caseArchiveSchema.parse(archive);
      if (!options.approveHash) {
        process.stdout.write(JSON.stringify({
          committed: false,
          preview: {
            caseId: parsed.caseId,
            goal: parsed.world.case.userGoal,
            archiveHash: parsed.archiveHash,
            versions: parsed.versions.length,
            ledgerEntries: parsed.ledger.length
          }
        }, null, 2) + "\n");
        return;
      }
      if (options.approveHash !== parsed.archiveHash) throw new Error("--approve-hash must match the exact validated archive hash");
      repo.importCaseArchive(parsed);
      process.stdout.write(JSON.stringify({ committed: true, caseId: parsed.caseId, archiveHash: parsed.archiveHash }) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("delete-case")
  .description("Permanently delete a case and all case-owned local records.")
  .requiredOption("--case <id>", "case id")
  .requiredOption("--confirm-case <id>", "repeat the exact case id")
  .requiredOption("--confirmation <word>", "must be DELETE")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; confirmCase: string; confirmation: string; db: string }) => {
    if (options.confirmCase !== options.case || options.confirmation !== "DELETE") {
      throw new Error("--confirm-case must match --case and --confirmation must be DELETE");
    }
    const repo = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(repo.deleteCase(options.case), null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("backup")
  .description("Write a verified portable backup of every local case and portfolio.")
  .requiredOption("--output <path>", "workspace backup JSON path")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { output: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const backup = repo.exportWorkspaceBackup();
      writeFileSync(options.output, JSON.stringify(backup, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
      chmodSync(options.output, 0o600);
      process.stdout.write(JSON.stringify({ output: options.output, backupHash: backup.backupHash, caseCount: backup.cases.length, portfolioCount: backup.portfolios?.length ?? 0 }) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("restore-backup")
  .description("Validate a workspace backup, then restore it only when its exact hash is approved.")
  .requiredOption("--input <path>", "workspace backup JSON path")
  .option("--approve-hash <hash>", "exact backup hash to approve")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; approveHash?: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const input = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
      const backup = workspaceBackupSchema.parse(input);
      if (!options.approveHash) {
        process.stdout.write(JSON.stringify({
          committed: false,
          preview: {
            backupHash: backup.backupHash,
            caseCount: backup.cases.length,
            cases: backup.cases.map((item) => ({ caseId: item.caseId, goal: item.world.case.userGoal })),
            portfolioCount: backup.portfolios?.length ?? 0,
            portfolios: (backup.portfolios ?? []).map((item) => ({ portfolioId: item.portfolioId, name: item.request.name, versionCount: item.versions.length }))
          }
        }, null, 2) + "\n");
        return;
      }
      if (options.approveHash !== backup.backupHash) throw new Error("--approve-hash must match the exact validated backup hash");
      process.stdout.write(JSON.stringify({ committed: true, ...repo.importWorkspaceBackup(backup) }, null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("restore")
  .description("Restore a prior plan version by creating a new current version.")
  .requiredOption("--case <id>", "case id")
  .requiredOption("--version <id>", "version id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; version: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const world = repo.restoreVersion(options.case, options.version, { actorId: "local-user", actorType: "user", source: "cli" });
      process.stdout.write(JSON.stringify({ committed: true, operation: "restore", caseId: options.case, versionId: world.planVersions.at(-1)?.id }) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("portfolio-analyze")
  .description("Enumerate and rank one portfolio request or an array of portfolio requests without mutating cases.")
  .requiredOption("--input <path>", "portfolio request or request-array JSON path")
  .option("--compact", "emit the recommendation and five leading feasible comparisons instead of every enumerated set")
  .action((options: { input: string; compact?: boolean }) => {
    const input = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    const requests = Array.isArray(input) ? input : [input];
    const results = requests.map((request) => analyzePlanningPortfolio(request));
    const output = options.compact ? results.map((result) => ({
      contractVersion: result.contractVersion,
      portfolioId: result.portfolioId,
      requestHash: result.requestHash,
      status: result.status,
      semantics: result.semantics,
      diagnostics: result.diagnostics,
      combinationCountExact: result.combinationCountExact,
      feasibleCount: result.feasibleCount,
      selected: result.selected ? {
        selectionId: result.selected.selectionId,
        selections: result.selected.selections,
        expectedUtility: result.selected.expectedUtility,
        worstStateUtility: result.selected.worstStateUtility,
        maximumRegret: result.selected.maximumRegret,
        peakResourceUtilization: result.selected.peakResourceUtilization,
        minimumResourceSlack: result.selected.minimumResourceSlack,
        consumableUse: result.selected.consumableUse
      } : null,
      leadingFeasibleComparisons: result.selections.filter((selection) => selection.feasible).slice(0, 5).map((selection) => ({
        selectionId: selection.selectionId,
        selections: selection.selections,
        expectedUtility: selection.expectedUtility,
        worstStateUtility: selection.worstStateUtility,
        maximumRegret: selection.maximumRegret,
        peakResourceUtilization: selection.peakResourceUtilization,
        paretoEfficient: selection.paretoEfficient
      })),
      paretoSelectionIds: result.paretoSelectionIds,
      opportunityCosts: result.opportunityCosts,
      reversalConditions: result.reversalConditions
    })) : results;
    process.stdout.write(JSON.stringify({ committed: false, workflowCount: results.length, compact: Boolean(options.compact), results: output }, null, 2) + "\n");
  });

program
  .command("analysis-preview")
  .description("Run one typed robust-scoring, viability, or evidence-selection contract without mutating a case.")
  .requiredOption("--input <path>", "analysis request JSON path")
  .action((options: { input: string }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    process.stdout.write(JSON.stringify({ committed: false, result: runKernelPreview(request) }, null, 2) + "\n");
  });

program
  .command("debt-plan")
  .description("Build a deterministic, evidence-gated debt payoff comparison from a typed JSON contract.")
  .requiredOption("--input <path>", "debt payoff request JSON path")
  .option("--include-schedule", "include every monthly payment row; summaries omit them by default")
  .action((options: { input: string; includeSchedule?: boolean }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    const result = planDebtPayoff(request);
    const projections = options.includeSchedule
      ? result.projections
      : result.projections.map(({ schedule, ...projection }) => ({
          ...projection,
          scheduleSummary: {
            rowCount: schedule.length,
            omitted: true,
            hint: "Repeat with --include-schedule to emit monthly rows."
          }
        }));
    process.stdout.write(JSON.stringify({ committed: false, result: { ...result, projections } }, null, 2) + "\n");
  });

program
  .command("debt-approval-preview")
  .description("Preview the exact case effects of one feasible debt strategy without mutating the case.")
  .requiredOption("--case <id>", "case id")
  .requiredOption("--input <path>", "debt payoff request JSON path")
  .requiredOption("--strategy <name>", "avalanche | snowball | buffer_then_avalanche")
  .requiredOption("--rationale <text>", "human approval rationale")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; input: string; strategy: string; rationale: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const world = repo.getWorld(options.case);
      if (!world) throw new Error(`case not found: ${options.case}`);
      const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
      process.stdout.write(JSON.stringify(previewDebtPayoffIntegration(world, {
        contractVersion: "1.0",
        request,
        selectedStrategy: options.strategy,
        rationale: options.rationale
      }), null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("debt-approve")
  .description("Commit one exact debt strategy preview into versioned case execution.")
  .requiredOption("--case <id>", "case id")
  .requiredOption("--input <path>", "debt payoff request JSON path")
  .requiredOption("--strategy <name>", "avalanche | snowball | buffer_then_avalanche")
  .requiredOption("--rationale <text>", "human approval rationale")
  .requiredOption("--approve-hash <sha256>", "exact hash returned by debt-approval-preview")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { case: string; input: string; strategy: string; rationale: string; approveHash: string; db: string }) => {
    const repo = new PlanningRepository(options.db);
    try {
      const world = repo.getWorld(options.case);
      if (!world) throw new Error(`case not found: ${options.case}`);
      const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
      const approval = { contractVersion: "1.0", request, selectedStrategy: options.strategy, rationale: options.rationale };
      const actorSource = { actorId: "cli-user", actorType: "user" as const, source: "omnplan-v2 debt-approve" };
      const proposed = applyDebtPayoffIntegration(world, approval, options.approveHash, actorSource);
      const committed = repo.commitWorld(proposed, actorSource, "computation", `Approved exact debt-payoff strategy ${options.strategy}.`);
      process.stdout.write(JSON.stringify({
        committed: true,
        operation: "debt-approve",
        caseId: committed.case.id,
        selectedStrategy: options.strategy,
        approvedPreviewHash: options.approveHash,
        versionId: committed.planVersions.at(-1)?.id
      }, null, 2) + "\n");
    } finally {
      repo.close();
    }
  });

program
  .command("methods-analyze")
  .description("Run selected deterministic planning methods over a versioned JSON contract without mutating a case.")
  .requiredOption("--input <path>", "planning method request JSON path")
  .action((options: { input: string }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    process.stdout.write(JSON.stringify({ committed: false, result: analyzePlanningMethods(request) }, null, 2) + "\n");
  });

program
  .command("method-task-preview")
  .description("Turn one completed planning method into a provenance-preserving task proposal without mutating a case.")
  .requiredOption("--input <path>", "planning method request JSON path")
  .requiredOption("--method <name>", "actionable selected method")
  .action((options: { input: string; method: string }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    process.stdout.write(JSON.stringify(previewMethodTaskProposal({ contractVersion: "1.0", request, selectedMethod: options.method }), null, 2) + "\n");
  });

program
  .command("project-artifact-preview")
  .description("Extract a deterministic, line-provenanced project-authoring proposal from Markdown or plain text without mutating a case.")
  .requiredOption("--input <path>", "project artifact preview request JSON path")
  .action((options: { input: string }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    process.stdout.write(JSON.stringify(previewProjectArtifact(request), null, 2) + "\n");
  });

program
  .command("project-analyze")
  .description("Analyze a typed project corpus with exhaustive or explicitly bounded route search without mutating cases.")
  .requiredOption("--input <path>", "deep project corpus JSON path")
  .option("--compact", "omit the exhaustive route list and work breakdown while retaining selected routes and diagnostics")
  .action((options: { input: string; compact?: boolean }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    const analysis = analyzeProjectCorpus(request);
    process.stdout.write(JSON.stringify(options.compact ? compactProjectCorpusAnalysis(analysis) : analysis, null, 2) + "\n");
  });

program
  .command("project-revision-preview")
  .description("Compare an accepted project corpus with a candidate and disclose downstream route and critical-path changes.")
  .requiredOption("--baseline <path>", "accepted project corpus JSON path")
  .requiredOption("--candidate <path>", "candidate project corpus JSON path")
  .action((options: { baseline: string; candidate: string }) => {
    const baseline = JSON.parse(readFileSync(options.baseline, "utf8")) as unknown;
    const candidate = JSON.parse(readFileSync(options.candidate, "utf8")) as unknown;
    process.stdout.write(JSON.stringify(previewProjectRevision({ contractVersion: "1.0", baseline, candidate }), null, 2) + "\n");
  });

const idealState = program
  .command("ideal-state")
  .description("Author, inspect, audit, compare, approve, and export Ideal State Artifacts.");

idealState
  .command("create")
  .description("Compile a reviewed interview into an ISA candidate; --dry-run performs no storage writes.")
  .requiredOption("--input <path>", "reviewed ISA authoring request JSON")
  .option("--expires-at <datetime>", "optional candidate approval expiry")
  .option("--dry-run", "compile and audit without creating a database or candidate")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; expiresAt?: string; dryRun?: boolean; db: string }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8")) as unknown;
    const compiled = compileISAAuthoringRequest(request);
    if (options.dryRun) {
      process.stdout.write(JSON.stringify({
        committed: false,
        operation: "ideal-state.create",
        approvable: compiled.approvable,
        governance: compiled.governance,
        audit: auditISAReadiness(compiled.bundle),
        bundle: compiled.bundle,
        currentState: compiled.currentState
      }, null, 2) + "\n");
      if (!compiled.approvable) process.exitCode = 1;
      return;
    }
    const storage = new PlanningRepository(options.db);
    try {
      const result = createAuthoredISACandidate({
        repository: new ISARepository(storage.db),
        request,
        actorSource: { actorId: "cli-user", actorType: "user", source: "omnplan-v2 ideal-state create" },
        ...(options.expiresAt ? { expiresAt: options.expiresAt } : {})
      });
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } finally {
      storage.close();
    }
  });

idealState
  .command("show")
  .description("Show an ISA's approved state and complete candidate list by artifact or project scope.")
  .option("--artifact <id>", "ISA artifact id")
  .option("--scope <id>", "project scope id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { artifact?: string; scope?: string; db: string }) => {
    if (!options.artifact && !options.scope) throw new TypeError("provide --artifact or --scope");
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(showISA(new ISARepository(storage.db), {
        ...(options.artifact ? { artifactId: options.artifact } : {}),
        ...(options.scope ? { scopeId: options.scope } : {})
      }), null, 2) + "\n");
    } finally {
      storage.close();
    }
  });

idealState
  .command("audit")
  .description("Run coverage, fog, authority, semantic, and intent-preflight audits.")
  .option("--candidate <revision-id>", "candidate manifest revision")
  .option("--artifact <id>", "approved ISA artifact id")
  .option("--scope <id>", "approved project scope id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { candidate?: string; artifact?: string; scope?: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      const repository = new ISARepository(storage.db);
      if (options.candidate) {
        const candidate = repository.getCandidate(options.candidate);
        if (!candidate) throw new Error(`ISA candidate not found: ${options.candidate}`);
        process.stdout.write(JSON.stringify({ candidateRevisionId: options.candidate, ...auditISAReadiness(candidate.bundle) }, null, 2) + "\n");
        return;
      }
      if (!options.artifact && !options.scope) throw new TypeError("provide --candidate, --artifact, or --scope");
      const shown = showISA(repository, {
        ...(options.artifact ? { artifactId: options.artifact } : {}),
        ...(options.scope ? { scopeId: options.scope } : {})
      });
      if (!shown.approved) throw new Error("ISA has no approved manifest; audit its --candidate instead");
      process.stdout.write(JSON.stringify({ artifactId: shown.artifactId, ...shown.approved.audit }, null, 2) + "\n");
    } finally {
      storage.close();
    }
  });

idealState
  .command("diff")
  .description("Compare one candidate with the exact approved base it declares.")
  .requiredOption("--candidate <revision-id>", "candidate manifest revision")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { candidate: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(diffISACandidate(new ISARepository(storage.db), options.candidate), null, 2) + "\n");
    } finally {
      storage.close();
    }
  });

idealState
  .command("impact")
  .description("Preview a candidate's bounded recorded-graph blast radius without mutation.")
  .requiredOption("--candidate <revision-id>", "candidate manifest revision")
  .option("--max-nodes <count>", "maximum graph nodes", "5000")
  .option("--max-edges <count>", "maximum graph edges", "20000")
  .option("--max-depth <count>", "maximum graph depth", "16")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { candidate: string; maxNodes: string; maxEdges: string; maxDepth: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(previewISACandidateImpact(new ISARepository(storage.db), options.candidate, {
        maxNodes: Number(options.maxNodes), maxEdges: Number(options.maxEdges), maxDepth: Number(options.maxDepth)
      }), null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("hierarchy-show")
  .description("List active single-owned primary-parent memberships.")
  .option("--artifact <id>", "optional parent or child artifact filter")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { artifact?: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try { process.stdout.write(JSON.stringify({ memberships: new ISARepository(storage.db).listHierarchyMemberships(options.artifact) }, null, 2) + "\n"); }
    finally { storage.close(); }
  });

idealState
  .command("hierarchy-approve")
  .description("Atomically approve one exact primary-parent or reparent definition and frozen context.")
  .requiredOption("--input <path>", "hierarchy membership JSON")
  .option("--expected-prior <revision-id>", "exact active membership revision, or none", "none")
  .option("--approved-at <datetime>", "approval timestamp", () => new Date().toISOString())
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; expectedPrior: string; approvedAt: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      const result = new ISARepository(storage.db).approveHierarchyReparent({
        membership: JSON.parse(readFileSync(options.input, "utf8")),
        expectedPriorMembershipRevisionId: options.expectedPrior === "none" ? null : options.expectedPrior,
        approvedAt: options.approvedAt
      });
      process.stdout.write(JSON.stringify({ committed: true, ...result }, null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("longitudinal-health")
  .description("Project recurring evidence and monitor health from accepted records without claiming unobserved awareness.")
  .requiredOption("--input <path>", "JSON containing evaluatedAt and monitors")
  .action((options: { input: string }) => {
    process.stdout.write(JSON.stringify(evaluateLongitudinalEvidenceHealth(JSON.parse(readFileSync(options.input, "utf8"))), null, 2) + "\n");
  });

idealState
  .command("direction-health")
  .description("Project portfolio and life-direction health as separate obligation, protection, allocation, and recurrence dimensions.")
  .requiredOption("--input <path>", "JSON array of project, program, portfolio, and life-direction states")
  .action((options: { input: string }) => {
    process.stdout.write(JSON.stringify(projectDirectionPortfolioHealth(JSON.parse(readFileSync(options.input, "utf8"))), null, 2) + "\n");
  });

idealState
  .command("approve")
  .description("Approve the exact candidate and impact preview bound by an approval hash.")
  .requiredOption("--candidate <revision-id>", "candidate manifest revision")
  .requiredOption("--approve-hash <hash>", "exact hash returned by create or show")
  .option("--approved-at <datetime>", "approval timestamp", () => new Date().toISOString())
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { candidate: string; approveHash: string; approvedAt: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(approveISACandidate({
        repository: new ISARepository(storage.db),
        candidateRevisionId: options.candidate,
        approvalHash: options.approveHash,
        actorSource: { actorId: "cli-user", actorType: "user", source: "omnplan-v2 ideal-state approve" },
        approvedAt: options.approvedAt
      }), null, 2) + "\n");
    } finally {
      storage.close();
    }
  });

idealState
  .command("export")
  .description("Export an approved ISA using an explicit human, resume, portable, or audit profile.")
  .requiredOption("--artifact <id>", "approved ISA artifact id")
  .option("--profile <name>", "human | resume | portable | audit", "human")
  .option("--format <name>", "json | markdown", "json")
  .option("--freshness-cutoff <datetime>", "explicit export information cutoff")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { artifact: string; profile: string; format: string; freshnessCutoff?: string; db: string }) => {
    const profile = isaExportProfileSchema.parse(options.profile);
    if (options.format !== "json" && options.format !== "markdown") throw new TypeError("--format must be json or markdown");
    const storage = new PlanningRepository(options.db);
    try {
      const exported = exportApprovedISA({
        repository: new ISARepository(storage.db), artifactId: options.artifact, profile, format: options.format,
        ...(options.freshnessCutoff ? { freshnessCutoff: options.freshnessCutoff } : {})
      });
      process.stdout.write(typeof exported === "string" ? exported : JSON.stringify(exported, null, 2) + "\n");
    } finally {
      storage.close();
    }
  });

idealState
  .command("import-preview")
  .description("Inspect a Markdown ISA export without persistence and disclose replacement eligibility.")
  .requiredOption("--input <path>", "ISA Markdown export path")
  .action((options: { input: string }) => {
    process.stdout.write(JSON.stringify({ committed: false, ...previewISAMarkdownImport(readFileSync(options.input, "utf8")) }, null, 2) + "\n");
  });

idealState
  .command("patterns")
  .description("List versioned ISA patterns or produce one review-needed proposal without persistence.")
  .option("--pattern <id>", "pattern id to propose")
  .option("--artifact <id>", "target artifact id for a proposal")
  .action((options: { pattern?: string; artifact?: string }) => {
    if (Boolean(options.pattern) !== Boolean(options.artifact)) throw new TypeError("provide both --pattern and --artifact, or neither to list patterns");
    process.stdout.write(JSON.stringify(options.pattern && options.artifact
      ? { committed: false, proposal: proposeISAPattern(options.pattern, options.artifact) }
      : { contractVersion: "isa-patterns/1", patterns: isaPatternCatalog }, null, 2) + "\n");
  });

idealState
  .command("trace-append")
  .description("Append one exact-base reviewed operational intent-to-pursuit edge.")
  .requiredOption("--input <path>", "operational trace JSON")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify({ committed: true, trace: new ISARepository(storage.db).appendOperationalTrace(JSON.parse(readFileSync(options.input, "utf8"))) }, null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("trace")
  .description("Traverse the recorded operational graph with explicit completeness and budget receipt.")
  .requiredOption("--input <path>", "trace traversal request JSON")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(new ISARepository(storage.db).traverseOperationalTraces(JSON.parse(readFileSync(options.input, "utf8"))), null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("coverage")
  .description("Report untraced work and uncovered required criteria without asserting outcome satisfaction.")
  .requiredOption("--artifact <id>", "approved ISA artifact id")
  .requiredOption("--work <path>", "JSON array of task or action identity records")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { artifact: string; work: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(new ISARepository(storage.db).pursuitCoverage(options.artifact, JSON.parse(readFileSync(options.work, "utf8"))), null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("scope-create")
  .description("Issue a hash-bound minimum-disclosure assignment package from an approved ISA.")
  .requiredOption("--input <path>", "scope package request JSON")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(new ISARepository(storage.db).createScopePackage(JSON.parse(readFileSync(options.input, "utf8"))), null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("scope-reconcile")
  .description("Reconcile a scope proposal, refusing stale, expired, oversized, or conflicting work.")
  .requiredOption("--input <path>", "sealed scope proposal JSON")
  .option("--at <datetime>", "reconciliation timestamp", () => new Date().toISOString())
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; at: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify(new ISARepository(storage.db).reconcileScopeProposal({ proposal: JSON.parse(readFileSync(options.input, "utf8")), reconciledAt: options.at }), null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("planning-audit")
  .description("Preview explicit project-to-criterion links and fail closed on any action or required-criterion gap.")
  .requiredOption("--input <path>", "JSON object containing project, bundle, links, actorSource, createdAt, and linkIds")
  .action((options: { input: string }) => {
    const input = JSON.parse(readFileSync(options.input, "utf8")) as Record<string, any>;
    const linkIds = Array.isArray(input.linkIds) ? input.linkIds as string[] : [];
    process.stdout.write(JSON.stringify({ committed: false, ...auditCriterionAwareProject({
      project: input.project, bundle: input.bundle, links: input.links, actorSource: input.actorSource,
      createdAt: input.createdAt, idForLink: (_link, index) => linkIds[index]
    }) }, null, 2) + "\n");
  });

idealState
  .command("purpose-preview")
  .description("Preview the exact minimum-disclosure Omndiction purpose slice for an approved ISA.")
  .requiredOption("--artifact <id>", "approved ISA artifact id")
  .requiredOption("--input <path>", "purpose request JSON without the bundle")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { artifact: string; input: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      const repository = new ISARepository(storage.db);
      const bundle = repository.getApprovedBundle(options.artifact);
      if (!bundle) throw new Error(`approved ISA not found: ${options.artifact}`);
      const request = JSON.parse(readFileSync(options.input, "utf8"));
      process.stdout.write(JSON.stringify(previewAnalysisPurposeSlice({ ...request, bundle }), null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("analysis-run")
  .description("Run and ingest one reviewed financial-runway or service-capacity forecast purpose.")
  .requiredOption("--input <path>", "JSON object with purpose, scenario, policyId, seed, and samples")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action(async (options: { input: string; db: string }) => {
    const input = JSON.parse(readFileSync(options.input, "utf8")) as Record<string, unknown>;
    const purpose = analysisPurposeSliceSchema.parse(input.purpose);
    const policyId = String(input.policyId ?? "");
    const seed = Number(input.seed ?? 1);
    const samples = Number(input.samples ?? 10_000);
    if (!policyId || !Number.isInteger(seed) || !Number.isInteger(samples) || samples < 100 || samples > 100_000) {
      throw new TypeError("analysis-run requires policyId, an integer seed, and 100-100000 samples");
    }
    const storage = new PlanningRepository(options.db);
    try {
      const repository = new ISARepository(storage.db);
      const current = repository.currentBase(purpose.source.artifactId);
      if (
        !current
        || current.version !== purpose.source.artifactVersion
        || current.revisionId !== purpose.source.artifactRevisionId
        || current.semanticRootHash !== purpose.source.semanticRootHash
      ) throw new TypeError("analysis purpose slice is stale relative to the current approved ISA");
      const omndiction = new OmndictionClient();
      const result = purpose.recipient.capabilityId === "financial_runway"
        ? await omndiction.forecastWithPurpose(
          omndictionScenarioSpecSchema.parse(input.scenario),
          policyId,
          purpose,
          { seed, samples }
        )
        : purpose.recipient.capabilityId === "service_capacity"
          ? await omndiction.forecastCapacityWithPurpose(
            serviceCapacityScenarioSpecSchema.parse(input.scenario),
            policyId,
            purpose,
            { seed, samples }
          )
          : (() => { throw new TypeError(`unsupported forecast capability ${purpose.recipient.capabilityId}`); })();
      const record = repository.appendAnalysisReceipt({
        purpose,
        receipt: result.analysisReceipt,
        receiptHash: result.analysisReceiptHash,
        ingestedAt: new Date().toISOString()
      });
      process.stdout.write(JSON.stringify({ committed: true, result, record }, null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("receipt-ingest")
  .description("Validate and append one externally returned purpose slice and analysis receipt record.")
  .requiredOption("--input <path>", "analysis receipt record JSON")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify({
        committed: true,
        record: new ISARepository(storage.db).appendAnalysisReceipt(JSON.parse(readFileSync(options.input, "utf8")))
      }, null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("receipts")
  .description("List immutable purpose-bound analysis receipts for one ISA.")
  .requiredOption("--artifact <id>", "approved ISA artifact id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { artifact: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      process.stdout.write(JSON.stringify({
        artifactId: options.artifact,
        receipts: new ISARepository(storage.db).listAnalysisReceipts(options.artifact)
      }, null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("current-state-append")
  .description("Append one sealed, bitemporal current-reality snapshot.")
  .requiredOption("--input <path>", "sealed current-state snapshot JSON")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try { process.stdout.write(JSON.stringify({ committed: true, currentState: new ISARepository(storage.db).appendCurrentState(JSON.parse(readFileSync(options.input, "utf8"))) }, null, 2) + "\n"); }
    finally { storage.close(); }
  });

idealState
  .command("evaluation-preview")
  .description("Validate evidence health and preview a criterion evaluation without persistence.")
  .requiredOption("--input <path>", "criterion evaluation preview request JSON")
  .action((options: { input: string }) => { process.stdout.write(JSON.stringify(previewCriterionEvaluation(JSON.parse(readFileSync(options.input, "utf8"))), null, 2) + "\n"); });

idealState
  .command("evaluation-approve")
  .description("Append the exact reviewed evaluation; its current-state snapshot must already be stored.")
  .requiredOption("--input <path>", "same criterion evaluation request used for preview")
  .requiredOption("--approve-hash <hash>", "exact evaluation approval hash")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; approveHash: string; db: string }) => {
    const preview = previewCriterionEvaluation(JSON.parse(readFileSync(options.input, "utf8")));
    const storage = new PlanningRepository(options.db);
    try { process.stdout.write(JSON.stringify({ committed: true, evaluation: approveCriterionEvaluation({ repository: new ISARepository(storage.db), preview, approvalHash: options.approveHash }) }, null, 2) + "\n"); }
    finally { storage.close(); }
  });

idealState
  .command("gap-create")
  .description("Derive and append a reproducible gap projection from exact selected evaluations.")
  .requiredOption("--input <path>", "gap request with artifactId, snapshotId, evaluationIds, assessmentId, and asOf")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { input: string; db: string }) => {
    const request = JSON.parse(readFileSync(options.input, "utf8"));
    const storage = new PlanningRepository(options.db);
    try {
      const repository = new ISARepository(storage.db);
      const gap = deriveGapAssessment({ repository, ...request });
      process.stdout.write(JSON.stringify({ committed: true, gap: repository.appendGapAssessment(gap) }, null, 2) + "\n");
    } finally { storage.close(); }
  });

idealState
  .command("reevaluate")
  .description("Project recorded monitor, expiry, recurrence, consent, or revision signals into reopen actions.")
  .requiredOption("--input <path>", "reevaluation request JSON")
  .action((options: { input: string }) => { process.stdout.write(JSON.stringify(assessReevaluation(JSON.parse(readFileSync(options.input, "utf8"))), null, 2) + "\n"); });

const jobs = program.command("job").description("Run and control durable bounded ISA batch operations.");

async function waitForISAJob(repository: ISAJobRepository, id: string, timeoutMs = 60_000): Promise<ISAJobRecord> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = repository.getRequired(id);
    if (["completed", "partial", "failed", "cancelled", "interrupted"].includes(job.status)) return job;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`ISA job ${id} did not reach a terminal state within ${timeoutMs}ms`);
}

jobs.command("submit")
  .description("Persist and execute one frozen audit, impact, export, or hierarchy request.")
  .requiredOption("--input <path>", "ideal-state-job request JSON")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action(async (options: { input: string; db: string }) => {
    const request = isaJobRequestSchema.parse(JSON.parse(readFileSync(options.input, "utf8")));
    const storage = new PlanningRepository(options.db);
    try {
      const repository = new ISAJobRepository(storage.db);
      const queued = repository.create(request);
      new ISAJobRunner(storage.db, repository).start(queued.id);
      const job = await waitForISAJob(repository, queued.id);
      process.stdout.write(JSON.stringify({ committed: true, job }, null, 2) + "\n");
      if (job.status === "failed" || job.status === "interrupted") process.exitCode = 1;
    } finally { storage.close(); }
  });

jobs.command("show")
  .description("Show progress, completeness, diagnostics, and any atomic result for one ISA job.")
  .requiredOption("--job <id>", "ISA job id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { job: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try { process.stdout.write(JSON.stringify({ job: new ISAJobRepository(storage.db).getRequired(options.job) }, null, 2) + "\n"); }
    finally { storage.close(); }
  });

jobs.command("cancel")
  .description("Durably request cancellation; queued work stops immediately and partial output is never published.")
  .requiredOption("--job <id>", "ISA job id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action((options: { job: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try { process.stdout.write(JSON.stringify({ committed: true, job: new ISAJobRepository(storage.db).requestCancellation(options.job) }, null, 2) + "\n"); }
    finally { storage.close(); }
  });

jobs.command("retry")
  .description("Execute a new job from the exact immutable inputs and budget of a terminal job.")
  .requiredOption("--job <id>", "terminal ISA job id")
  .option("--db <path>", "SQLite database path", ".omnplanning/omnplanning-v2.db")
  .action(async (options: { job: string; db: string }) => {
    const storage = new PlanningRepository(options.db);
    try {
      const repository = new ISAJobRepository(storage.db);
      const queued = repository.retry(options.job);
      new ISAJobRunner(storage.db, repository).start(queued.id);
      const job = await waitForISAJob(repository, queued.id);
      process.stdout.write(JSON.stringify({ committed: true, job }, null, 2) + "\n");
      if (job.status === "failed" || job.status === "interrupted") process.exitCode = 1;
    } finally { storage.close(); }
  });

async function run(): Promise<void> {
  if (process.argv.length === 2) {
    program.outputHelp();
    return;
  }
  try {
    await program.parseAsync();
  } catch (error) {
    const result = cliErrorDocument(error);
    if (result.exitCode === 0) return;
    process.stderr.write(JSON.stringify(result.document, null, 2) + "\n");
    process.exitCode = result.exitCode;
  }
}

void run();
