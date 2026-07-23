import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z, type ZodType } from "zod";
import { kernelRequestSchema } from "./computation/kernels.js";
import { planningWorldSchema } from "./domain/schema.js";
import { debtPayoffInputSchema } from "./domainPacks/debtPayoff.js";
import { debtPayoffApprovalRequestSchema } from "./domainPacks/debtPayoffIntegration.js";
import { planningMethodRequestSchema } from "./planning/methodEngine.js";
import { methodTaskProposalRequestSchema } from "./planning/methodTaskProposal.js";
import { projectCorpusRequestSchema } from "./planning/projectDecomposition.js";
import { projectRevisionRequestSchema } from "./planning/projectRevision.js";
import { planningPortfolioRequestSchema } from "./planning/portfolio.js";
import { findPackageRoot } from "./runtimePaths.js";
import { caseArchiveSchema, workspaceBackupSchema } from "./storage/archive.js";
import { isaAuthoringRequestSchema } from "./isa/authoring.js";
import { isaScopePackageSchema, isaScopeProposalSchema } from "./isa/scopePackage.js";
import { operationalTraceInputSchema, traceTraversalRequestSchema } from "./isa/trace.js";
import { criterionEvaluationPreviewRequestSchema } from "./isa/evaluation.js";
import { reevaluationSignalSchema } from "./isa/evaluationLifecycle.js";
import { directionHealthInputSchema, longitudinalMonitorInputSchema } from "./isa/longitudinal.js";
import { hierarchyMembershipSchema } from "./isa/hierarchy.js";
import { revisionImpactRequestSchema } from "./isa/revisionImpact.js";
import { isaJobRequestSchema } from "./isa/jobs.js";

export const CLI_CONTRACT_VERSION = "1.0.0";

const contractSchemas = {
  "analysis-request": kernelRequestSchema,
  "case-archive": caseArchiveSchema,
  "debt-payoff": debtPayoffInputSchema,
  "debt-payoff-approval": debtPayoffApprovalRequestSchema,
  "ideal-state-authoring": isaAuthoringRequestSchema,
  "ideal-state-operational-trace": operationalTraceInputSchema,
  "ideal-state-trace-traversal": traceTraversalRequestSchema,
  "ideal-state-scope-package": isaScopePackageSchema,
  "ideal-state-scope-proposal": isaScopeProposalSchema,
  "ideal-state-evaluation-preview": criterionEvaluationPreviewRequestSchema,
  "ideal-state-reevaluation-signal": reevaluationSignalSchema,
  "ideal-state-longitudinal-monitor": longitudinalMonitorInputSchema,
  "ideal-state-direction-health": directionHealthInputSchema,
  "ideal-state-hierarchy-membership": hierarchyMembershipSchema,
  "ideal-state-revision-impact": revisionImpactRequestSchema,
  "ideal-state-job": isaJobRequestSchema,
  "planning-methods": planningMethodRequestSchema,
  "method-task-proposal": methodTaskProposalRequestSchema,
  "planning-portfolio": planningPortfolioRequestSchema,
  "project-corpus": projectCorpusRequestSchema,
  "project-revision": projectRevisionRequestSchema,
  "planning-world": planningWorldSchema,
  "workspace-backup": workspaceBackupSchema
} satisfies Record<string, ZodType>;

export type CliContractName = keyof typeof contractSchemas;

/** Returns the installed package version instead of duplicating it in the CLI. */
export function installedVersion(moduleUrl = import.meta.url): string {
  const packageRoot = findPackageRoot(moduleUrl);
  const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8")) as { version?: unknown };
  return typeof manifest.version === "string" ? manifest.version : "unknown";
}

/** Lists live, versioned input contracts accepted by the CLI. */
export function contractNames(): CliContractName[] {
  return Object.keys(contractSchemas).sort() as CliContractName[];
}

/** Converts the runtime validator for a public contract to JSON Schema. */
export function contractJsonSchema(name: string): Record<string, unknown> {
  if (!(name in contractSchemas)) {
    throw new Error(`unknown contract: ${name}; choose one of: ${contractNames().join(", ")}`);
  }
  const schema = z.toJSONSchema(contractSchemas[name as CliContractName], {
    target: "draft-2020-12",
    io: "input",
    reused: "ref"
  }) as Record<string, unknown>;
  return {
    $id: `https://omnplanning.local/contracts/${name}.schema.json`,
    title: `Omnplanning ${name} input contract`,
    ...schema
  };
}

/** Describes the executable surface in a stable machine-readable document. */
export function capabilityDocument(version = installedVersion()): Record<string, unknown> {
  return {
    contractVersion: CLI_CONTRACT_VERSION,
    tool: {
      name: "omnplan-v2",
      version,
      purpose: "Compile, compare, execute, monitor, and revise explicit plans without silently inventing evidence."
    },
    locality: {
      default: "local-only",
      database: "SQLite at --db (default .omnplanning/omnplanning-v2.db)",
      networkRequired: false,
      telemetry: false
    },
    commands: [
      { name: "capabilities", kind: "discovery", mutates: false, output: "json" },
      { name: "robot-docs", kind: "discovery", mutates: false, output: "markdown" },
      { name: "schema", kind: "discovery", mutates: false, output: "json" },
      { name: "completion", kind: "discovery", mutates: false, output: "shell" },
      { name: "doctor", kind: "diagnostic", mutates: false, output: "json" },
      { name: "list", kind: "read", mutates: false, output: "json" },
      { name: "show", kind: "read", mutates: false, output: "json" },
      { name: "status", kind: "read", mutates: false, output: "json" },
      { name: "triage", kind: "read", mutates: false, output: "json" },
      { name: "smoke", kind: "diagnostic", mutates: false, output: "json" },
      { name: "validate-sample", kind: "diagnostic", mutates: false, output: "json" },
      { name: "init-sample", kind: "write", mutates: true, dryRun: true, output: "json" },
      { name: "new", kind: "write", mutates: true, dryRun: true, output: "json" },
      { name: "export", kind: "read", mutates: false, output: "selected format" },
      { name: "import-case", kind: "write", mutates: true, previewDefault: true, output: "json" },
      { name: "delete-case", kind: "destructive", mutates: true, exactConfirmation: true, output: "json" },
      { name: "backup", kind: "write-file", mutates: true, output: "json" },
      { name: "restore-backup", kind: "write", mutates: true, previewDefault: true, output: "json" },
      { name: "restore", kind: "write", mutates: true, output: "json" },
      { name: "analysis-preview", kind: "compute", mutates: false, output: "json" },
      { name: "debt-plan", kind: "compute", mutates: false, output: "json" },
      { name: "debt-approval-preview", kind: "compute", mutates: false, output: "json" },
      { name: "debt-approve", kind: "write", mutates: true, exactApprovalHash: true, output: "json" },
      { name: "methods-analyze", kind: "compute", mutates: false, output: "json" },
      { name: "method-task-preview", kind: "compute", mutates: false, output: "json" },
      { name: "portfolio-analyze", kind: "compute", mutates: false, output: "json" },
      { name: "project-analyze", kind: "compute", mutates: false, output: "json" },
      { name: "project-revision-preview", kind: "compute", mutates: false, output: "json" },
      { name: "ideal-state create", kind: "write", mutates: true, dryRun: true, exactApprovalHash: true, output: "json" },
      { name: "ideal-state show", kind: "read", mutates: false, output: "json" },
      { name: "ideal-state audit", kind: "diagnostic", mutates: false, output: "json" },
      { name: "ideal-state diff", kind: "read", mutates: false, output: "json" },
      { name: "ideal-state approve", kind: "write", mutates: true, exactApprovalHash: true, output: "json" },
      { name: "ideal-state export", kind: "read", mutates: false, output: "selected format" },
      { name: "ideal-state import-preview", kind: "compute", mutates: false, output: "json" },
      { name: "ideal-state patterns", kind: "compute", mutates: false, output: "json" },
      { name: "ideal-state trace-append", kind: "write", mutates: true, exactBase: true, output: "json" },
      { name: "ideal-state trace", kind: "read", mutates: false, bounded: true, output: "json" },
      { name: "ideal-state coverage", kind: "diagnostic", mutates: false, output: "json" },
      { name: "ideal-state scope-create", kind: "write", mutates: true, exactBase: true, output: "json" },
      { name: "ideal-state scope-reconcile", kind: "write", mutates: true, failClosed: true, output: "json" },
      { name: "ideal-state planning-audit", kind: "compute", mutates: false, output: "json" }
      ,{ name: "ideal-state current-state-append", kind: "write", mutates: true, output: "json" }
      ,{ name: "ideal-state evaluation-preview", kind: "compute", mutates: false, exactApprovalHash: true, output: "json" }
      ,{ name: "ideal-state evaluation-approve", kind: "write", mutates: true, exactApprovalHash: true, output: "json" }
      ,{ name: "ideal-state gap-create", kind: "write", mutates: true, deterministicProjection: true, output: "json" }
      ,{ name: "ideal-state reevaluate", kind: "compute", mutates: false, output: "json" }
      ,{ name: "ideal-state purpose-preview", kind: "compute", mutates: false, minimumDisclosure: true, output: "json" }
      ,{ name: "ideal-state analysis-run", kind: "compute-and-write", mutates: true, failClosed: true, output: "json" }
      ,{ name: "ideal-state receipt-ingest", kind: "write", mutates: true, failClosed: true, output: "json" }
      ,{ name: "ideal-state receipts", kind: "read", mutates: false, output: "json" }
      ,{ name: "ideal-state impact", kind: "read", mutates: false, bounded: true, output: "json" }
      ,{ name: "ideal-state hierarchy-show", kind: "read", mutates: false, output: "json" }
      ,{ name: "ideal-state hierarchy-approve", kind: "write", mutates: true, exactBase: true, output: "json" }
      ,{ name: "ideal-state longitudinal-health", kind: "compute", mutates: false, output: "json" }
      ,{ name: "ideal-state direction-health", kind: "compute", mutates: false, output: "json" }
      ,{ name: "job submit", kind: "compute-and-write", mutates: true, bounded: true, cancellable: true, output: "json" }
      ,{ name: "job show", kind: "read", mutates: false, output: "json" }
      ,{ name: "job cancel", kind: "write", mutates: true, output: "json" }
      ,{ name: "job retry", kind: "compute-and-write", mutates: true, exactInputs: true, output: "json" }
    ],
    contracts: contractNames().map((name) => ({ name, command: `omnplan-v2 schema ${name}` })),
    output: {
      structuredCommands: "UTF-8 JSON on stdout with a trailing newline",
      diagnostics: "stderr only",
      exceptions: ["help and robot-docs are text", "completion is shell source", "export emits the selected artifact format"],
      deterministicOrdering: true
    },
    exitCodes: [
      { code: 0, meaning: "completed successfully, including an explicit preview" },
      { code: 1, meaning: "runtime, validation, unavailable dependency, or failed diagnostic" },
      { code: 2, meaning: "invalid command or arguments" }
    ],
    environment: [
      { name: "OMNPLANNING_ENGINE_PYTHON", purpose: "Python executable used by the local computation engine" },
      { name: "OMNPLANNING_HOST", purpose: "Explicit loopback production host: localhost, 127.0.0.1, or ::1" },
      { name: "SOURCE_DATE_EPOCH", purpose: "Unix seconds used for reproducible timestamps and identifiers in generated CLI artifacts" },
      { name: "NO_COLOR", purpose: "accepted by the surrounding terminal ecosystem; CLI output contains no ANSI color by default" }
    ],
    boundaries: [
      "Model outputs are conditional on their declared inputs, assumptions, estimands, and information cutoffs.",
      "Uncalibrated probabilities and illustrative examples are labeled; the tool does not create evidence.",
      "Medical, legal, financial, employment, and safety plans require domain-qualified review before consequential action.",
      "No command represents an optimization result as proof that the modeled world is complete or correct."
      ,"Purpose-bound analyses separate machine-validated bindings from human relevance attestations, disclose exact redactions, and cannot close criteria."
    ]
  };
}

/** Builds a compact paste-ready guide for tool-using agents and shell users. */
export function robotGuide(version = installedVersion()): string {
  return `# omnplan-v2 robot guide

Version: ${version}  
CLI contract: ${CLI_CONTRACT_VERSION}

## Discovery

\`omnplan-v2 capabilities\` returns the machine-readable command and safety contract.  
\`omnplan-v2 schema\` lists accepted contracts; \`omnplan-v2 schema <name>\` prints live JSON Schema.  
\`omnplan-v2 doctor --db <path>\` verifies the runtime, database, and local computation engine.

## Safe operating loop

1. Inspect with \`list\`, then \`triage\` or \`status --case <id>\`.
2. Preview creation with \`new --goal ... --template ... --dry-run\`.
3. Execute the same command without \`--dry-run\`, capture \`caseId\`, and inspect it with \`show --case <id>\`.
4. Use \`analysis-preview\`, \`debt-plan\`, \`debt-approval-preview\`, \`methods-analyze\`, \`method-task-preview\`, \`portfolio-analyze\`, \`project-analyze\`, or \`project-revision-preview\` for non-mutating typed computation.
5. Use \`ideal-state create --dry-run\` to compile literal intent, derived facets, governance, criteria, and preflight challenges before creating a candidate; approve only its exact returned hash.
6. Export a dossier or operating guide only after assumptions, evidence gaps, and approvals are visible.
7. Back up before destructive or restorative work. Imports and workspace restores preview by default and require their exact validated hash.

## Parse contract

Structured commands write one JSON document plus a newline to stdout. Diagnostics go to stderr. Help, this guide, completion scripts, and selected export artifacts are intentionally textual. Exit 0 means success or an explicit non-committing preview; exit 1 means validation/runtime failure; exit 2 means command/argument misuse.

Set \`SOURCE_DATE_EPOCH=<unix-seconds>\` when a generated preview must be byte-reproducible across separate processes. Omitting it preserves fresh wall-clock timestamps and identifiers for normal persisted work.

## Minimal examples

\`omnplan-v2 new --goal "Pay off my debt in one year" --template debt_payoff --dry-run\`  
\`omnplan-v2 debt-plan --input examples/debt-payoff.json\`  
\`omnplan-v2 debt-approval-preview --case <id> --input examples/debt-payoff.json --strategy avalanche --rationale "Current records support the lowest modeled interest route."\`
\`omnplan-v2 methods-analyze --input examples/planning-methods.json\`  
\`omnplan-v2 method-task-preview --input examples/planning-methods.json --method goal_regression\`
\`omnplan-v2 portfolio-analyze --compact --input examples/portfolio-workflows.json\`  
\`omnplan-v2 project-analyze --input examples/project-dogfood-corpus.json\`  
\`omnplan-v2 project-analyze --compact --input examples/life-goal-dogfood-corpus.json\`  
\`omnplan-v2 project-revision-preview --baseline accepted.json --candidate revision.json\`
\`omnplan-v2 ideal-state create --input authoring.json --dry-run\`
\`omnplan-v2 ideal-state patterns --pattern website-launch --artifact <isa-id>\`
\`omnplan-v2 triage --db .omnplanning/omnplanning-v2.db\`

Treat every forecast and optimized plan as conditional. Preserve provenance, distinguish observed facts from assumptions, and require qualified human review for consequential domain decisions.
`;
}

const completionCommands = [
  "analysis-preview", "backup", "capabilities", "completion", "debt-approval-preview", "debt-approve", "debt-plan", "delete-case", "doctor", "export",
  "import-case", "init-sample", "list", "method-task-preview", "methods-analyze", "new", "portfolio-analyze", "project-analyze", "project-revision-preview", "restore", "restore-backup", "robot-docs",
  "schema", "show", "smoke", "status", "triage", "validate-sample", "ideal-state"
];

/** Generates dependency-free static shell completions for the public command names. */
export function completionScript(shell: string): string {
  const commands = completionCommands.join(" ");
  if (shell === "bash") {
    return `_omnplan_v2_complete() { COMPREPLY=( $(compgen -W '${commands}' -- "${'$'}{COMP_WORDS[1]}") ); }\ncomplete -F _omnplan_v2_complete omnplan-v2\n`;
  }
  if (shell === "zsh") {
    return `#compdef omnplan-v2\n_arguments '1:command:(${commands})' '*::argument:->args'\n`;
  }
  if (shell === "fish") {
    return completionCommands.map((command) => `complete -c omnplan-v2 -f -n '__fish_use_subcommand' -a '${command}'`).join("\n") + "\n";
  }
  throw new Error("unsupported shell: choose bash, zsh, or fish");
}
