import { describe, expect, it } from "vitest";
import {
  operatingGraphMermaid,
  operatingGuideMarkdown,
  operatingTasksCsv,
  operatingTimelineCsv
} from "../src/export/operatingGuideExports.js";
import { buildOperatingGuide } from "../src/planning/operatingGuide.js";
import { buildRoutePlanFixture } from "./helpers/routePlanFixture.js";

describe("operating guide exports", () => {
  const guide = buildOperatingGuide(buildRoutePlanFixture().world);

  it("exports one source-linked human guide without probability claims", () => {
    const markdown = operatingGuideMarkdown(guide);
    expect(markdown).toContain(`# Operating guide: ${guide.goal}`);
    expect(markdown).toContain(`request ${guide.source.requestHash}`);
    expect(markdown).toContain("Commitment ladder");
    expect(markdown).toContain("Backwards phases");
    expect(markdown).toContain("Evidence gates");
    expect(markdown).not.toMatch(/Probability:|probability lift|route support/i);
  });

  it("exports stable task and timeline rows with ids, schedule, and traces", () => {
    const tasks = operatingTasksCsv(guide);
    const timeline = operatingTimelineCsv(guide);
    expect(tasks.split("\n")[0]).toContain('"source_request_hash"');
    expect(tasks).toContain('"task-a-pilot"');
    expect(tasks).toContain('"risk-a"');
    expect(tasks).toContain('"stop-a"');
    expect(timeline.split("\n")[0]).toContain('"record_type"');
    expect(timeline).toContain('"milestone"');
    expect(timeline).toContain('"The frozen outcome rule resolves"');
  });

  it("exports a portable graph with dependency and trace edges", () => {
    const mermaid = operatingGraphMermaid(guide);
    expect(mermaid).toContain("flowchart LR");
    expect(mermaid).toContain(guide.source.requestHash);
    expect(mermaid).toContain("Evidence: Route a outcome evidence");
    expect(mermaid).toContain("Stop: Stop route a");
    expect(mermaid).toContain("-.->");
    expect(mermaid).not.toContain("probability");
  });
});
