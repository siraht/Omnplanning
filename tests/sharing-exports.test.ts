import { describe, expect, it } from "vitest";
import { dossierHtml, dossierPdf, operatingCalendarIcs, versionDiffMarkdown } from "../src/export/sharingExports.js";
import { buildOperatingGuide } from "../src/planning/operatingGuide.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";
import { buildRoutePlanFixture } from "./helpers/routePlanFixture.js";

describe("read-only sharing exports", () => {
  it("creates a self-contained escaped HTML dossier with no active network surface", () => {
    const seeded = seedWorldFromTemplate("business_launch", "Launch <script>alert('x')</script> safely");
    const html = dossierHtml(seeded);
    expect(html).toContain("Launch &lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; safely");
    expect(html).toContain("Private read-only export");
    expect(html).toContain("contains no scripts, external styles, remote fonts, trackers, or active network calls");
    expect(html).not.toMatch(/<script|https?:\/\//i);
    expect(html).toContain("<style>");
  });

  it("creates a real paginated PDF dossier", async () => {
    const pdf = await dossierPdf(buildRoutePlanFixture().world);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(4_000);
    expect(pdf.toString("latin1")).toContain("/Type /Page");
    expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? [])).toHaveLength(2);
  });

  it("maps approved week schedules to a portable UTC all-day calendar", () => {
    const fixture = buildRoutePlanFixture();
    const calendar = operatingCalendarIcs(fixture.world, buildOperatingGuide(fixture.world));
    expect(calendar).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0");
    expect(calendar).toContain("X-WR-TIMEZONE:UTC");
    expect(calendar).toContain("BEGIN:VEVENT");
    expect(calendar).toContain("DTSTART;VALUE=DATE:");
    expect(calendar).toContain("Run route a bounded pilot");
    expect(calendar).not.toContain("http");
    expect(calendar.split("\r\n").every((line) => Buffer.byteLength(line, "utf8") <= 75)).toBe(true);
  });

  it("exports a human-readable stored-field version diff without judging the change", () => {
    const before = seedWorldFromTemplate("decision_evaluation", "Choose a route");
    const after = {
      ...before,
      currentReality: { ...before.currentReality, knownFacts: [...before.currentReality.knownFacts, "A pilot result was accepted"] },
      monitoring: { ...before.monitoring, tripwires: [...before.monitoring.tripwires, "A hard constraint changed"] }
    };
    const markdown = versionDiffMarkdown(before, after);
    expect(markdown).toContain("## Known facts");
    expect(markdown).toContain("- Added: A pilot result was accepted");
    expect(markdown).toContain("## Complete stored-field changes");
    expect(markdown).toContain("world.monitoring.tripwires[1]");
    expect(markdown).toContain("does not infer whether a change is beneficial");
  });
});
