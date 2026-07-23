import { describe, expect, it } from "vitest";
import type { IdealStateBundle } from "../src/isa/domain.js";
import { exportISAJSON, exportISAMarkdown, previewISAMarkdownImport } from "../src/isa/export.js";
import { validISABundle } from "./helpers/isaFixture.js";

describe("profiled ISA JSON and Markdown", () => {
  it("round-trips the portable profile without identity or normative trace loss", () => {
    const markdown = exportISAMarkdown(validISABundle(), "portable", "2026-07-23T12:00:00.000Z");
    const preview = previewISAMarkdownImport(markdown);
    expect(preview.replacementEligible, JSON.stringify(preview.diagnostics, null, 2)).toBe(true);
    const payload = exportISAJSON(validISABundle(), "portable", "2026-07-23T12:00:00.000Z").payload as IdealStateBundle;
    expect(preview.bundle?.artifact.criterionRevisionIds).toEqual(payload.artifact.criterionRevisionIds);
    expect(preview.bundle?.normativeTraceEdges).toEqual(payload.normativeTraceEdges);
  });

  it("makes human and resume projections visibly lossy and non-replaceable", () => {
    for (const profile of ["human", "resume"] as const) {
      const exported = exportISAJSON(validISABundle(), profile, "2026-07-23T12:00:00.000Z");
      expect(exported.replacementEligible).toBe(false);
      expect(exported.omittedRecordClasses.length).toBeGreaterThan(0);
      expect(previewISAMarkdownImport(exportISAMarkdown(validISABundle(), profile)).diagnostics[0].code).toBe("lossy_profile_not_replaceable");
    }
  });

  it("does not expose literal principal statements in human or resume payloads", () => {
    const literal = validISABundle().principalStatements[0].content.verbatimText;
    for (const profile of ["human", "resume"] as const) {
      expect(JSON.stringify(exportISAJSON(validISABundle(), profile).payload)).not.toContain(literal);
    }
  });

  it("rejects opaque payload tampering even when visible Markdown remains plausible", () => {
    const markdown = exportISAMarkdown(validISABundle(), "portable");
    const tampered = markdown.replace(/payload: ([A-Za-z0-9_-])/u, (_match, first: string) => `payload: ${first === "A" ? "B" : "A"}`);
    expect(previewISAMarkdownImport(tampered)).toMatchObject({ replacementEligible: false });
  });

  it("neutralizes heading and inline HTML injection in the readable projection", () => {
    const bundle = validISABundle();
    bundle.artifact.title = "Unsafe\n# injected <script>alert(1)</script>";
    const markdown = exportISAMarkdown(bundle, "human");
    expect(markdown).not.toContain("<script>");
    expect(markdown).not.toContain("\n# injected");
  });
});
