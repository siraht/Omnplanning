import { z } from "zod";
import { rehashIdealStateBundle } from "./artifact.js";
import { domainSeparatedHash } from "./canonical.js";
import { idealStateBundleSchema, type IdealStateBundle } from "./domain.js";
import { auditIdealStateBundle, validateIdealStateBundle, type ISADiagnostic } from "./validation.js";

export const isaExportProfileSchema = z.enum(["human", "resume", "portable", "audit"]);
export type ISAExportProfile = z.infer<typeof isaExportProfileSchema>;

const exportEnvelopeBodySchema = z.object({
  contractVersion: z.literal("isa-export/1"),
  profile: isaExportProfileSchema,
  source: z.object({
    artifactId: z.string().min(1),
    artifactVersion: z.number().int().positive(),
    revisionId: z.string().min(1),
    semanticRootHash: z.string().min(1),
    manifestEnvelopeHash: z.string().min(1)
  }).strict(),
  includedRecordClasses: z.array(z.string().min(1)),
  omittedRecordClasses: z.array(z.string().min(1)),
  redactions: z.array(z.string().min(1)),
  freshnessCutoff: z.string().datetime({ offset: true }),
  replacementEligible: z.boolean(),
  payload: z.unknown()
}).strict();

export const isaExportEnvelopeSchema = exportEnvelopeBodySchema.extend({
  exportHash: z.string().regex(/^isa-export-v1:[a-f0-9]{64}$/)
}).superRefine((value, context) => {
  const { exportHash, ...body } = value;
  const expected = domainSeparatedHash("omnplanning:isa:export:v1\0", "isa-export-v1:", body);
  if (exportHash !== expected) context.addIssue({ code: "custom", path: ["exportHash"], message: "ISA export hash does not match its contents" });
  if ((value.profile === "portable") !== value.replacementEligible) {
    context.addIssue({ code: "custom", path: ["replacementEligible"], message: "only the portable profile can replace canonical state" });
  }
});

export type ISAExportEnvelope = z.infer<typeof isaExportEnvelopeSchema>;

const classes = [
  "artifact", "principal_statements", "intent_facets", "problem", "vision", "goal", "stakeholders",
  "stakeholder_tensions", "principles", "constraints", "out_of_scope", "assumptions",
  "measurement_definitions", "criteria", "verification_policies", "fog", "normative_trace_edges"
];

function publicSummary(bundle: IdealStateBundle) {
  return {
    title: bundle.artifact.title,
    scopeType: bundle.artifact.scopeType,
    scopeId: bundle.artifact.scopeId,
    problem: bundle.problem.content.statement,
    vision: bundle.vision.content.experientialDescription,
    goal: bundle.goal.content.statement,
    criteria: bundle.criteria.map((criterion) => ({
      displayKey: criterion.content.displayKey,
      statement: criterion.content.statement,
      obligationTier: criterion.content.obligationTier,
      claimRole: criterion.content.claimRole,
      temporalMode: criterion.content.temporalMode
    })),
    fog: bundle.fog.map((item) => ({ question: item.content.question, disposition: item.content.disposition }))
  };
}

function resumeSummary(bundle: IdealStateBundle) {
  return {
    ...publicSummary(bundle),
    criterionReferences: bundle.criteria.map((criterion) => ({
      criterionId: criterion.entityId,
      revisionId: criterion.revisionId,
      componentHash: criterion.componentHash,
      displayKey: criterion.content.displayKey,
      statement: criterion.content.statement,
      parentId: criterion.content.parentId ?? null,
      verificationPolicyRevisionId: criterion.content.verificationPolicyRevisionId ?? null
    })),
    constraints: bundle.constraints.map((item) => ({ id: item.entityId, statement: item.content.statement })),
    traceSummary: bundle.normativeTraceEdges.map((edge) => ({
      sourceId: edge.content.sourceId,
      targetId: edge.content.targetId,
      relation: edge.content.relation,
      lifecycle: edge.content.lifecycle
    }))
  };
}

/** Produce one explicit profile without allowing a summary to claim losslessness. */
export function exportISAJSON(
  input: unknown,
  profile: ISAExportProfile,
  freshnessCutoff = new Date().toISOString()
): ISAExportEnvelope {
  const bundle = rehashIdealStateBundle(input);
  const profileConfig = {
    human: {
      included: ["artifact_summary", "problem", "vision", "goal", "criterion_summary", "fog_summary"],
      omitted: classes.filter((item) => !["problem", "vision", "goal", "criteria", "fog"].includes(item)),
      redactions: ["stable IDs", "provenance", "principal verbatim statements", "stakeholder details", "verification internals", "normative trace bodies"],
      payload: publicSummary(bundle), replacementEligible: false
    },
    resume: {
      included: ["artifact_summary", "problem", "vision", "goal", "criterion_references", "constraint_summary", "fog_summary", "trace_summary"],
      omitted: ["principal statement bodies", "stakeholder details", "provenance", "verification check bodies", "assumption details", "measurement details"],
      redactions: ["private rationale", "actor provenance", "affected-person details"],
      payload: resumeSummary(bundle), replacementEligible: false
    },
    portable: {
      included: classes,
      omitted: [],
      redactions: [],
      payload: bundle, replacementEligible: true
    },
    audit: {
      included: [...classes, "audit_diagnostics"],
      omitted: [],
      redactions: [],
      payload: { bundle, diagnostics: auditIdealStateBundle(bundle).diagnostics }, replacementEligible: false
    }
  }[profile];
  const body = exportEnvelopeBodySchema.parse({
    contractVersion: "isa-export/1",
    profile,
    source: {
      artifactId: bundle.artifact.id,
      artifactVersion: bundle.artifact.version,
      revisionId: bundle.artifact.revisionId,
      semanticRootHash: bundle.artifact.semanticRootHash,
      manifestEnvelopeHash: bundle.artifact.manifestEnvelopeHash
    },
    includedRecordClasses: profileConfig.included,
    omittedRecordClasses: profileConfig.omitted,
    redactions: profileConfig.redactions,
    freshnessCutoff,
    replacementEligible: profileConfig.replacementEligible,
    payload: profileConfig.payload
  });
  return isaExportEnvelopeSchema.parse({
    ...body,
    exportHash: domainSeparatedHash("omnplanning:isa:export:v1\0", "isa-export-v1:", body)
  });
}

function inline(value: unknown): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").replace(/[<>]/g, "").trim();
}

/** Render a readable projection plus a hash-bound base64url envelope safe from Markdown fence injection. */
export function exportISAMarkdown(input: unknown, profile: ISAExportProfile, freshnessCutoff?: string): string {
  const envelope = exportISAJSON(input, profile, freshnessCutoff);
  const summary = publicSummary(idealStateBundleSchema.parse(
    profile === "portable" ? envelope.payload : profile === "audit" ? (envelope.payload as { bundle: unknown }).bundle : input
  ));
  const criteria = summary.criteria.map((criterion) =>
    `- ${inline(criterion.displayKey)} [${inline(criterion.obligationTier)}/${inline(criterion.claimRole)}]: ${inline(criterion.statement)}`
  ).join("\n");
  const encoded = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
  return [
    `# ${inline(summary.title)}`,
    "",
    `> ISA ${profile} projection · version ${envelope.source.artifactVersion} · ${envelope.source.semanticRootHash}`,
    `> Replacement eligible: ${envelope.replacementEligible ? "yes" : "no"}`,
    "",
    "## Problem",
    "",
    inline(summary.problem),
    "",
    "## Vision",
    "",
    inline(summary.vision),
    "",
    "## Goal",
    "",
    inline(summary.goal),
    "",
    "## Criteria",
    "",
    criteria || "- No criteria included in this projection.",
    "",
    "## Export disclosure",
    "",
    `- Included: ${envelope.includedRecordClasses.map(inline).join(", ")}`,
    `- Omitted: ${envelope.omittedRecordClasses.map(inline).join(", ") || "none"}`,
    `- Redactions: ${envelope.redactions.map(inline).join(", ") || "none"}`,
    `- Freshness cutoff: ${envelope.freshnessCutoff}`,
    `- Export hash: ${envelope.exportHash}`,
    "",
    "<!-- omnplanning-isa-export-v1",
    "encoding: base64url",
    `payload: ${encoded}`,
    "-->",
    ""
  ].join("\n");
}

export type ISAMarkdownImportPreview = {
  envelope?: ISAExportEnvelope;
  bundle?: IdealStateBundle;
  replacementEligible: boolean;
  diagnostics: ISADiagnostic[];
};

/** Parse a profiled Markdown projection and refuse replacement from lossy profiles. */
export function previewISAMarkdownImport(markdown: string): ISAMarkdownImportPreview {
  const match = markdown.match(/<!-- omnplanning-isa-export-v1\s+encoding: base64url\s+payload: ([A-Za-z0-9_-]+)\s+-->/u);
  if (!match) return {
    replacementEligible: false,
    diagnostics: [{ severity: "error", code: "missing_export_envelope", path: "markdown", message: "Markdown has no machine-readable ISA export envelope.", repair: "Import an unmodified export or use this text only to seed a new reviewed candidate." }]
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
  } catch {
    return {
      replacementEligible: false,
      diagnostics: [{ severity: "error", code: "invalid_export_encoding", path: "markdown.payload", message: "Embedded ISA envelope is not valid base64url JSON.", repair: "Re-export from the source artifact; do not repair an opaque payload manually." }]
    };
  }
  const envelopeResult = isaExportEnvelopeSchema.safeParse(parsed);
  if (!envelopeResult.success) return {
    replacementEligible: false,
    diagnostics: [{ severity: "error", code: "invalid_export_envelope", path: "markdown.payload", message: envelopeResult.error.issues.map((item) => item.message).join("; "), repair: "Use an intact, compatible ISA export envelope." }]
  };
  const envelope = envelopeResult.data;
  if (!envelope.replacementEligible || envelope.profile !== "portable") return {
    envelope,
    replacementEligible: false,
    diagnostics: [{ severity: "error", code: "lossy_profile_not_replaceable", path: "profile", message: `${envelope.profile} exports are intentionally incomplete and cannot replace canonical ISA state.`, repair: "Use the projection to seed a new reviewed candidate, or export the portable profile from the source." }]
  };
  const bundleResult = idealStateBundleSchema.safeParse(envelope.payload);
  if (!bundleResult.success) return {
    envelope,
    replacementEligible: false,
    diagnostics: [{ severity: "error", code: "invalid_portable_bundle", path: "payload", message: bundleResult.error.issues.map((item) => item.message).join("; "), repair: "Re-export the portable profile from a compatible source version." }]
  };
  const bundle = bundleResult.data;
  if (rehashIdealStateBundle(bundle).artifact.manifestEnvelopeHash !== bundle.artifact.manifestEnvelopeHash) return {
    envelope,
    replacementEligible: false,
    diagnostics: [{ severity: "error", code: "portable_bundle_hash_mismatch", path: "payload", message: "Portable bundle no longer matches its canonical manifest hash.", repair: "Reject the modified export and obtain a fresh portable artifact." }]
  };
  const validation = validateIdealStateBundle(bundle);
  return { envelope, bundle, replacementEligible: validation.ok, diagnostics: validation.diagnostics };
}
