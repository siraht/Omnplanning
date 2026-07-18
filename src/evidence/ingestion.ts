import { createHash } from "node:crypto";
import { z } from "zod";
import { hashJson } from "../domain/validation.js";
import type { EvidenceProposalInput } from "./review.js";

export const EVIDENCE_INGESTION_MAX_BYTES = 256 * 1024;
export const EVIDENCE_INGESTION_MAX_RECORDS = 200;
const maxJsonDepth = 20;
const maxJsonNodes = 10_000;

const nonEmpty = z.string().trim().min(1);
const sourceId = nonEmpty.max(255).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/, "source record ids may contain letters, numbers, dots, colons, underscores, and hyphens");
const safeFileName = z.string().trim().min(1).max(255).superRefine((value, context) => {
  if (value.includes("/") || value.includes("\\") || value.includes("\0") || value === "." || value === "..") {
    context.addIssue({ code: "custom", message: "fileName must be a plain file name without path segments" });
  }
});

const defaultsSchema = z.object({
  sourceRecordIdPrefix: sourceId,
  observedAt: z.string().datetime({ offset: true }),
  provenance: z.array(nonEmpty.max(1_000)).min(1).max(20),
  affectedVariables: z.array(nonEmpty.max(255)).max(50),
  affectedRoutes: z.array(nonEmpty.max(255)).max(20),
  descriptiveStrength: z.enum(["weak", "moderate", "strong"]),
  direction: z.enum(["positive", "negative", "mixed", "neutral"]),
  reliability: z.enum(["low", "medium", "high", "unknown"]),
  freshness: z.enum(["fresh", "aging", "stale", "unknown"]),
  dependencyLinks: z.array(nonEmpty.max(255)).max(50).default([]),
  duplicateEvidenceLinks: z.array(nonEmpty.max(255)).max(50).default([])
}).superRefine((defaults, context) => {
  if (defaults.affectedVariables.length === 0 && defaults.affectedRoutes.length === 0) {
    context.addIssue({ code: "custom", path: ["affectedVariables"], message: "ingested evidence requires an affected variable or route" });
  }
});

export const evidenceIngestionRequestSchema = z.object({
  format: z.enum(["text", "csv", "json"]),
  fileName: safeFileName,
  content: z.string(),
  defaults: defaultsSchema
}).strict();

export type EvidenceIngestionRequest = z.infer<typeof evidenceIngestionRequestSchema>;

const jsonRecordSchema = z.object({
  observation: nonEmpty.max(50_000),
  source_record_id: sourceId.optional(),
  observed_at: z.string().datetime({ offset: true }).optional(),
  provenance: z.array(nonEmpty.max(1_000)).max(20).optional(),
  affected_variables: z.array(nonEmpty.max(255)).max(50).optional(),
  affected_routes: z.array(nonEmpty.max(255)).max(20).optional(),
  descriptive_strength: z.enum(["weak", "moderate", "strong"]).optional(),
  direction: z.enum(["positive", "negative", "mixed", "neutral"]).optional(),
  reliability: z.enum(["low", "medium", "high", "unknown"]).optional(),
  freshness: z.enum(["fresh", "aging", "stale", "unknown"]).optional(),
  dependency_links: z.array(nonEmpty.max(255)).max(50).optional(),
  duplicate_evidence_links: z.array(nonEmpty.max(255)).max(50).optional()
}).strict();

type IngestionRecord = z.infer<typeof jsonRecordSchema>;

export type EvidenceIngestionPreview = {
  contractVersion: "1.0";
  format: EvidenceIngestionRequest["format"];
  fileName: string;
  byteLength: number;
  contentSha256: string;
  recordCount: number;
  records: EvidenceProposalInput[];
  warnings: string[];
  previewHash: string;
};

function assertContentBudget(content: string) {
  const byteLength = Buffer.byteLength(content, "utf8");
  if (byteLength > EVIDENCE_INGESTION_MAX_BYTES) {
    throw new Error(`evidence content exceeds the ${EVIDENCE_INGESTION_MAX_BYTES}-byte ingestion limit`);
  }
  if (content.includes("\0") || content.includes("\uFFFD")) {
    throw new Error("evidence content contains invalid UTF-8 replacement or NUL characters");
  }
  return byteLength;
}

function assertExtension(format: EvidenceIngestionRequest["format"], fileName: string) {
  const lower = fileName.toLocaleLowerCase();
  const matches = format === "text"
    ? lower.endsWith(".txt") || lower.endsWith(".md")
    : lower.endsWith(`.${format}`);
  if (!matches) throw new Error(`fileName extension does not match ${format} ingestion`);
}

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field.length === 0) quoted = true;
    else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      rows.push(row);
      if (rows.length > EVIDENCE_INGESTION_MAX_RECORDS + 1) throw new Error("CSV exceeds the record limit");
      row = [];
      field = "";
    } else if (character !== "\r") field += character;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field");
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((candidate) => candidate.some((value) => value.trim().length));
}

const allowedCsvHeaders = new Set([
  "observation", "source_record_id", "observed_at", "provenance", "affected_variables", "affected_routes",
  "descriptive_strength", "direction", "reliability", "freshness", "dependency_links", "duplicate_evidence_links"
]);

function listCell(value?: string) {
  return value?.split(";").map((item) => item.trim()).filter(Boolean);
}

function csvRecords(content: string): IngestionRecord[] {
  const rows = parseCsv(content.replace(/^\uFEFF/, ""));
  if (rows.length < 2) throw new Error("CSV requires a header and at least one evidence row");
  const headers = rows[0].map((header) => header.trim().toLocaleLowerCase());
  if (headers.length > 32 || new Set(headers).size !== headers.length || !headers.includes("observation")) {
    throw new Error("CSV headers must be unique, include observation, and stay within 32 columns");
  }
  const unknown = headers.filter((header) => !allowedCsvHeaders.has(header));
  if (unknown.length) throw new Error(`CSV contains unsupported headers: ${unknown.join(", ")}`);
  return rows.slice(1).map((values, rowIndex) => {
    if (values.length > headers.length) throw new Error(`CSV row ${rowIndex + 2} has more values than headers`);
    const record = Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? ""]));
    return jsonRecordSchema.parse({
      observation: record.observation,
      ...(record.source_record_id ? { source_record_id: record.source_record_id } : {}),
      ...(record.observed_at ? { observed_at: record.observed_at } : {}),
      ...(record.provenance ? { provenance: listCell(record.provenance) } : {}),
      ...(record.affected_variables ? { affected_variables: listCell(record.affected_variables) } : {}),
      ...(record.affected_routes ? { affected_routes: listCell(record.affected_routes) } : {}),
      ...(record.descriptive_strength ? { descriptive_strength: record.descriptive_strength } : {}),
      ...(record.direction ? { direction: record.direction } : {}),
      ...(record.reliability ? { reliability: record.reliability } : {}),
      ...(record.freshness ? { freshness: record.freshness } : {}),
      ...(record.dependency_links ? { dependency_links: listCell(record.dependency_links) } : {}),
      ...(record.duplicate_evidence_links ? { duplicate_evidence_links: listCell(record.duplicate_evidence_links) } : {})
    });
  });
}

function inspectJsonBudget(value: unknown) {
  let nodes = 0;
  function walk(candidate: unknown, depth: number): void {
    nodes += 1;
    if (nodes > maxJsonNodes) throw new Error("JSON evidence exceeds the structural node limit");
    if (depth > maxJsonDepth) throw new Error("JSON evidence exceeds the nesting-depth limit");
    if (Array.isArray(candidate)) candidate.forEach((item) => walk(item, depth + 1));
    else if (candidate && typeof candidate === "object") Object.values(candidate).forEach((item) => walk(item, depth + 1));
  }
  walk(value, 0);
}

function jsonRecords(content: string): IngestionRecord[] {
  let value: unknown;
  try {
    value = JSON.parse(content.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("JSON evidence is not valid JSON");
  }
  inspectJsonBudget(value);
  const records = Array.isArray(value) ? value : [value];
  if (records.length === 0 || records.length > EVIDENCE_INGESTION_MAX_RECORDS) {
    throw new Error(`JSON evidence requires 1-${EVIDENCE_INGESTION_MAX_RECORDS} records`);
  }
  return records.map((record) => jsonRecordSchema.parse(record));
}

function proposalRecord(
  request: EvidenceIngestionRequest,
  record: IngestionRecord,
  index: number,
  contentSha256: string
): EvidenceProposalInput {
  const sourceType = request.format === "text" ? "file_upload" : request.format === "csv" ? "csv_import" : "json_import";
  return {
    sourceType,
    sourceRecordId: record.source_record_id ?? `${request.defaults.sourceRecordIdPrefix}:${index + 1}`,
    observation: record.observation,
    observedAt: record.observed_at ?? request.defaults.observedAt,
    provenance: [...new Set([
      ...request.defaults.provenance,
      ...(record.provenance ?? []),
      `file:${request.fileName}`,
      `sha256:${contentSha256}`,
      `record:${index + 1}`
    ])],
    affectedVariables: record.affected_variables ?? request.defaults.affectedVariables,
    affectedRoutes: record.affected_routes ?? request.defaults.affectedRoutes,
    descriptiveStrength: record.descriptive_strength ?? request.defaults.descriptiveStrength,
    direction: record.direction ?? request.defaults.direction,
    reliability: record.reliability ?? request.defaults.reliability,
    freshness: record.freshness ?? request.defaults.freshness,
    dependencyLinks: record.dependency_links ?? request.defaults.dependencyLinks,
    duplicateEvidenceLinks: record.duplicate_evidence_links ?? request.defaults.duplicateEvidenceLinks
  };
}

export function previewEvidenceIngestion(input: unknown): EvidenceIngestionPreview {
  const request = evidenceIngestionRequestSchema.parse(input);
  const byteLength = assertContentBudget(request.content);
  assertExtension(request.format, request.fileName);
  const contentSha256 = createHash("sha256").update(request.content, "utf8").digest("hex");
  const rawRecords: IngestionRecord[] = request.format === "text"
    ? [jsonRecordSchema.parse({ observation: request.content.trim() })]
    : request.format === "csv"
      ? csvRecords(request.content)
      : jsonRecords(request.content);
  if (rawRecords.length === 0 || rawRecords.length > EVIDENCE_INGESTION_MAX_RECORDS) {
    throw new Error(`evidence ingestion requires 1-${EVIDENCE_INGESTION_MAX_RECORDS} records`);
  }
  const records = rawRecords.map((record, index) => proposalRecord(request, record, index, contentSha256));
  records.forEach((record, index) => {
    if (record.affectedVariables.length === 0 && record.affectedRoutes.length === 0) {
      throw new Error(`ingestion record ${index + 1} requires an affected variable or route`);
    }
  });
  const ids = records.map((record) => record.sourceRecordId);
  if (new Set(ids).size !== ids.length) throw new Error("ingestion source record ids must be unique within the file");
  const warnings = records.flatMap((record, index) => [
    ...(record.reliability === "unknown" ? [`Record ${index + 1} has unknown reliability.`] : []),
    ...(record.duplicateEvidenceLinks.length ? [`Record ${index + 1} declares duplicate evidence links and cannot independently apply an update.`] : [])
  ]);
  const previewWithoutHash = {
    contractVersion: "1.0" as const,
    format: request.format,
    fileName: request.fileName,
    byteLength,
    contentSha256,
    recordCount: records.length,
    records,
    warnings
  };
  return { ...previewWithoutHash, previewHash: hashJson(previewWithoutHash) };
}
