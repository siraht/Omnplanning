import { z } from "zod";
import { hashJson } from "../domain/validation.js";

const identifier = z.string().trim().min(1).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
const boundedText = z.string().max(500_000);

/** Contract for deterministic, read-only extraction from a user-supplied planning artifact. */
export const projectArtifactPreviewRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  artifactId: identifier,
  fileName: z.string().trim().min(1).max(240),
  format: z.enum(["markdown", "plain_text"]),
  content: boundedText,
  defaultOwner: z.string().trim().min(1).max(200).default("Unassigned"),
  defaultHours: z.number().positive().max(1_000).default(1),
  maxCandidates: z.number().int().min(1).max(5_000).default(1_000)
});

export type ProjectArtifactPreviewRequest = z.infer<typeof projectArtifactPreviewRequestSchema>;

export type ProjectArtifactTaskCandidate = {
  candidateId: string;
  label: string;
  workstream: string;
  owner: string;
  defaultHours: number;
  sourceLine: number;
  sourceExcerpt: string;
  completionState: "open" | "completed" | "unspecified";
  gateHints: Array<"access" | "approval" | "consent">;
  selectedByDefault: boolean;
};

export type ProjectArtifactPreview = {
  contractVersion: "1.0";
  committed: false;
  semantics: "deterministic artifact extraction proposal; every candidate requires human review before project authoring";
  artifactId: string;
  fileName: string;
  format: "markdown" | "plain_text";
  contentHash: string;
  proposalHash: string;
  lineCount: number;
  taskCandidates: ProjectArtifactTaskCandidate[];
  outcomeCandidates: Array<{ text: string; sourceLine: number; heading: string }>;
  successCriterionCandidates: Array<{ text: string; sourceLine: number; heading: string }>;
  contextCandidates: Array<{ kind: "assumption" | "constraint" | "non_goal" | "risk" | "decision"; text: string; sourceLine: number; heading: string }>;
  omittedCandidateCount: number;
  ignoredLineCount: number;
  warnings: string[];
};

type HeadingContext = { label: string; kind: "outcome" | "success" | "assumption" | "constraint" | "non_goal" | "risk" | "decision" | "work" };

/** Removes presentation-only Markdown while preserving the user's substantive wording. */
function cleanInlineMarkdown(value: string): string {
  return value
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Classifies a heading conservatively so extracted prose remains visibly provisional. */
function headingContext(label: string): HeadingContext {
  const normalized = label.toLowerCase();
  if (/\b(outcome|objective|goal|purpose)\b/.test(normalized)) return { label, kind: "outcome" };
  if (/\b(success|acceptance|definition of done|done when)\b/.test(normalized)) return { label, kind: "success" };
  if (/\b(non[- ]?goals?|out of scope)\b/.test(normalized)) return { label, kind: "non_goal" };
  if (/\b(assumptions?)\b/.test(normalized)) return { label, kind: "assumption" };
  if (/\b(constraints?|limits?|requirements?)\b/.test(normalized)) return { label, kind: "constraint" };
  if (/\b(risks?|hazards?)\b/.test(normalized)) return { label, kind: "risk" };
  if (/\b(decisions?|questions?|alternatives?|options?)\b/.test(normalized)) return { label, kind: "decision" };
  return { label, kind: "work" };
}

/** Creates a stable unique candidate ID from its source position instead of pretending labels are identity. */
function candidateId(line: number, label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "task";
  return `artifact-task-${String(line).padStart(4, "0")}-${slug}`;
}

/** Detects authority obligations as hints only; it never asserts that a gate exists. */
function gateHints(label: string): ProjectArtifactTaskCandidate["gateHints"] {
  const normalized = label.toLowerCase();
  const hints: ProjectArtifactTaskCandidate["gateHints"] = [];
  if (/\b(access|account|credential|permission|login|key|token)\b/.test(normalized)) hints.push("access");
  if (/\b(approve|approval|approved|approving|sign[- ]?off|acceptance|authorize|review gate)\b/.test(normalized)) hints.push("approval");
  if (/\b(consent|permission from|agreement from)\b/.test(normalized)) hints.push("consent");
  return hints;
}

/** Parses a task-bearing line and keeps checklist completion state distinct from future work. */
function taskLine(line: string, format: ProjectArtifactPreviewRequest["format"]): { label: string; completionState: ProjectArtifactTaskCandidate["completionState"] } | undefined {
  const checklist = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/);
  if (checklist) return { label: cleanInlineMarkdown(checklist[2]), completionState: checklist[1].toLowerCase() === "x" ? "completed" : "open" };
  const bullet = line.match(/^\s*(?:[-*+]\s+|\d+[.)]\s+)(.+)$/);
  if (bullet) return { label: cleanInlineMarkdown(bullet[1]), completionState: "unspecified" };
  if (format === "plain_text" && line.trim()) return { label: cleanInlineMarkdown(line), completionState: "unspecified" };
  return undefined;
}

/**
 * Extracts reviewable planning candidates with exact line provenance and no case mutation.
 * It deliberately does not invent dependencies, deliverables, evidence, scores, durations beyond the declared default, or route choices.
 */
export function previewProjectArtifact(input: unknown): ProjectArtifactPreview {
  const request = projectArtifactPreviewRequestSchema.parse(input);
  const lines = request.content.replace(/\r\n?/g, "\n").split("\n");
  let heading = headingContext("Unsectioned work");
  let ignoredLineCount = 0;
  const tasks: ProjectArtifactTaskCandidate[] = [];
  const outcomes: ProjectArtifactPreview["outcomeCandidates"] = [];
  const success: ProjectArtifactPreview["successCriterionCandidates"] = [];
  const context: ProjectArtifactPreview["contextCandidates"] = [];
  for (const [index, rawLine] of lines.entries()) {
    const lineNumber = index + 1;
    const markdownHeading = request.format === "markdown" ? rawLine.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/) : undefined;
    if (markdownHeading) {
      heading = headingContext(cleanInlineMarkdown(markdownHeading[1]));
      continue;
    }
    const parsed = taskLine(rawLine, request.format);
    if (!parsed?.label) {
      if (rawLine.trim()) ignoredLineCount += 1;
      continue;
    }
    if (heading.kind === "outcome") outcomes.push({ text: parsed.label, sourceLine: lineNumber, heading: heading.label });
    else if (heading.kind === "success") success.push({ text: parsed.label, sourceLine: lineNumber, heading: heading.label });
    else if (heading.kind !== "work") context.push({ kind: heading.kind, text: parsed.label, sourceLine: lineNumber, heading: heading.label });
    tasks.push({
      candidateId: candidateId(lineNumber, parsed.label),
      label: parsed.label,
      workstream: heading.label,
      owner: request.defaultOwner,
      defaultHours: request.defaultHours,
      sourceLine: lineNumber,
      sourceExcerpt: rawLine.trim().slice(0, 500),
      completionState: parsed.completionState,
      gateHints: gateHints(parsed.label),
      selectedByDefault: parsed.completionState !== "completed"
    });
  }
  const omittedCandidateCount = Math.max(0, tasks.length - request.maxCandidates);
  const taskCandidates = tasks.slice(0, request.maxCandidates);
  const warnings = [
    "Extracted candidates are proposals, not verified tasks; confirm scope, ownership, atomicity, deliverables, completion evidence, dependencies, gates, estimates, and alternatives.",
    "Completed checklist rows remain visible for provenance but are not selected by default.",
    ...(omittedCandidateCount ? [`${omittedCandidateCount} task candidate(s) were omitted by the declared maxCandidates bound.`] : []),
    ...(!taskCandidates.length ? ["No task-like lines were found. Markdown extraction accepts checkboxes, bullets, and numbered items; plain-text extraction accepts non-empty lines."] : [])
  ];
  const withoutProposalHash = {
    contractVersion: "1.0" as const,
    committed: false as const,
    semantics: "deterministic artifact extraction proposal; every candidate requires human review before project authoring" as const,
    artifactId: request.artifactId,
    fileName: request.fileName,
    format: request.format,
    contentHash: hashJson(request.content),
    lineCount: lines.length,
    taskCandidates,
    outcomeCandidates: outcomes.slice(0, request.maxCandidates),
    successCriterionCandidates: success.slice(0, request.maxCandidates),
    contextCandidates: context.slice(0, request.maxCandidates),
    omittedCandidateCount,
    ignoredLineCount,
    warnings
  };
  return { ...withoutProposalHash, proposalHash: hashJson(withoutProposalHash) };
}
