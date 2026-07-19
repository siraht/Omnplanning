import { describe, expect, it } from "vitest";
import { previewProjectArtifact } from "../src/planning/projectArtifacts.js";

describe("project artifact proposals", () => {
  it("preserves line provenance, completion state, sections, and authority hints without claiming a plan", () => {
    const result = previewProjectArtifact({
      contractVersion: "1.0",
      artifactId: "website-checklist",
      fileName: "launch.md",
      format: "markdown",
      content: [
        "# Outcome",
        "- A production site is accepted",
        "## Delivery",
        "- [ ] Obtain client CMS access",
        "- [x] Approve the wireframe",
        "1. Implement the component system",
        "## Success criteria",
        "- No critical accessibility violations"
      ].join("\n"),
      defaultOwner: "delivery lead",
      defaultHours: 2
    });
    expect(result).toMatchObject({ committed: false, artifactId: "website-checklist", lineCount: 8, omittedCandidateCount: 0 });
    expect(result.outcomeCandidates).toEqual([{ text: "A production site is accepted", sourceLine: 2, heading: "Outcome" }]);
    expect(result.successCriterionCandidates[0]?.text).toBe("No critical accessibility violations");
    expect(result.taskCandidates).toHaveLength(5);
    expect(result.taskCandidates[1]).toMatchObject({
      label: "Obtain client CMS access", sourceLine: 4, completionState: "open", selectedByDefault: true,
      gateHints: ["access"], owner: "delivery lead", defaultHours: 2
    });
    expect(result.taskCandidates[2]).toMatchObject({ completionState: "completed", selectedByDefault: false, gateHints: ["approval"] });
    expect(result.proposalHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("is deterministic, bounded, and treats ordinary Markdown prose as non-task context", () => {
    const request = {
      artifactId: "bounded", fileName: "notes.md", format: "markdown", maxCandidates: 2,
      content: "Introductory prose is not a task.\n- First task\n- Second task\n- Third task"
    } as const;
    const first = previewProjectArtifact(request);
    const second = previewProjectArtifact(request);
    expect(second).toEqual(first);
    expect(first.taskCandidates.map((task) => task.label)).toEqual(["First task", "Second task"]);
    expect(first.omittedCandidateCount).toBe(1);
    expect(first.ignoredLineCount).toBe(1);
    expect(first.warnings.join(" ")).toContain("omitted");
  });

  it("requires an explicit plain-text format before treating prose lines as candidates", () => {
    const result = previewProjectArtifact({ artifactId: "plain", fileName: "tasks.txt", format: "plain_text", content: "Call vendor\nCompare quotes" });
    expect(result.taskCandidates.map((task) => task.label)).toEqual(["Call vendor", "Compare quotes"]);
  });
});
