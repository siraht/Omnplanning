import PDFDocument from "pdfkit";
import type { PlanningWorld } from "../domain/schema.js";
import type { OperatingGuide } from "../planning/operatingGuide.js";

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function htmlList(values: string[], empty: string): string {
  return values.length ? `<ul>${values.map((value) => `<li>${escapeHtml(value)}</li>`).join("")}</ul>` : `<p class="empty">${escapeHtml(empty)}</p>`;
}

export function dossierHtml(world: PlanningWorld): string {
  const routeCards = world.routes.map((route, index) => `<article class="route">
    <div class="route-index">Route ${String.fromCharCode(65 + index)} · ${escapeHtml(route.outcomeProbabilityAssessment.valueMode)}</div>
    <h3>${escapeHtml(route.interventionPolicy)}</h3>
    <p>${escapeHtml(route.pathNarrative)}</p>
    <dl><div><dt>Outcome semantics</dt><dd>${escapeHtml(route.outcomeProbabilityAssessment.semantics)}</dd></div><div><dt>Uncertainty</dt><dd>${escapeHtml(route.outcomeProbabilityAssessment.uncertaintyStatus)}</dd></div><div><dt>Robustness</dt><dd>${escapeHtml(route.robustness)}</dd></div></dl>
    <h4>Leading indicators</h4>${htmlList(route.leadingIndicators, "None recorded")}
    <h4>Decision triggers</h4>${htmlList(route.decisionTriggers, "None recorded")}
  </article>`).join("");
  const decisions = world.decisions.map((decision) => `<article class="record"><span>${escapeHtml(decision.approvalState)} · ${escapeHtml(decision.reversibility)}</span><h3>${escapeHtml(decision.decisionPoint)}</h3><strong>${escapeHtml(decision.chosenOption ?? "No option chosen")}</strong><p>${escapeHtml(decision.rationale)}</p></article>`).join("") || `<p class="empty">No decisions recorded.</p>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(world.case.userGoal)} · Omnplanning dossier</title>
<style>
:root{color-scheme:light;--paper:#f3eee3;--light:#fffdf7;--ink:#17211e;--soft:#4c5752;--rule:#b8b2a5;--signal:#df4e2b}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:1120px;margin:auto;padding:64px 32px 96px}header.hero{border-top:8px solid var(--signal);border-bottom:1px solid var(--ink);padding:24px 0 40px}.eyebrow,.route-index,.record span{font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--soft)}h1,h2,h3{font-family:Georgia,"Times New Roman",serif;font-weight:500;letter-spacing:-.035em}h1{font-size:clamp(42px,7vw,78px);line-height:.98;margin:16px 0}h2{font-size:34px;margin:0 0 18px}h3{font-size:24px;margin:8px 0}h4{font-size:11px;letter-spacing:.1em;text-transform:uppercase;margin:24px 0 6px}.warning{margin:24px 0 48px;padding:18px;border:1px solid #8f7125;background:#fff4cf}.grid{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--ink);background:var(--light)}.panel{padding:30px;border-right:1px solid var(--ink);border-bottom:1px solid var(--ink)}.panel:nth-child(even){border-right:0}.panel.wide{grid-column:1/-1;border-right:0}.routes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.route,.record{border:1px solid var(--ink);background:var(--light);padding:26px}.route dl{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid var(--rule)}.route dl div{padding:10px;border-right:1px solid var(--rule)}.route dl div:last-child{border:0}dt{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--soft)}dd{margin:4px 0 0;font-size:13px}.records{display:grid;gap:12px}.empty{color:var(--soft);font-style:italic}footer{margin-top:48px;border-top:1px solid var(--ink);padding-top:18px;color:var(--soft);font-size:12px}@media(max-width:720px){main{padding:32px 16px}.grid,.routes{grid-template-columns:1fr}.panel,.panel:nth-child(even){border-right:0}.route dl{grid-template-columns:1fr}.route dl div{border-right:0;border-bottom:1px solid var(--rule)}}@media print{body{background:white}main{max-width:none;padding:24px}.warning{break-inside:avoid}.route,.record,.panel{break-inside:avoid}}
</style></head><body><main>
<header class="hero"><div class="eyebrow">Omnplanning · read-only local export · schema ${world.schemaVersion}</div><h1>${escapeHtml(world.case.userGoal)}</h1><p>${escapeHtml(world.case.horizon.label)} · ${escapeHtml(world.case.status)} · Case ${escapeHtml(world.case.id)}</p></header>
<aside class="warning"><strong>Private read-only export.</strong> This self-contained file makes no network requests, but it contains planning data and provenance. Redact it before sharing when the case includes sensitive information.</aside>
<section class="grid"><article class="panel"><div class="eyebrow">Outcome contract</div><h2>${escapeHtml(world.outcome.targetOutcome)}</h2><strong>Minimum: ${escapeHtml(world.outcome.minimumAcceptableResult)}</strong>${htmlList(world.outcome.successCriteria, "No criteria recorded")}<h4>Resolution rule</h4><p>${escapeHtml(world.outcome.resolutionRule)}</p></article>
<article class="panel"><div class="eyebrow">Current reality</div><h2>Starting state</h2><p>${escapeHtml(world.currentReality.baselineState)}</p><h4>Resources</h4>${htmlList(world.currentReality.resources, "None recorded")}<h4>Hard constraints</h4>${htmlList(world.currentReality.constraints, "None recorded")}</article>
<article class="panel wide"><div class="eyebrow">Route frontier</div><h2>${world.routes.length} declared policies</h2><div class="routes">${routeCards}</div></article>
<article class="panel"><div class="eyebrow">Evidence ledger</div><h2>${world.evidence.length} accepted records</h2>${htmlList(world.evidence.map((item) => `${item.observation} (${item.reviewStatus}; ${item.reliability})`), "No accepted evidence recorded")}</article>
<article class="panel"><div class="eyebrow">Monitoring</div><h2>${world.monitoring.checks.length} checks</h2>${htmlList(world.monitoring.checks.map((check) => `${check.kind}: ${check.label} — ${check.status} — ${check.condition}`), "No checks recorded")}</article>
<article class="panel wide"><div class="eyebrow">Decision journal</div><h2>${world.decisions.length} recorded decisions</h2><div class="records">${decisions}</div></article></section>
<footer>Generated ${escapeHtml(new Date().toISOString())}. This artifact contains no scripts, external styles, remote fonts, trackers, or active network calls.</footer>
</main></body></html>`;
}

function pdfBullet(doc: PDFKit.PDFDocument, text: string): void {
  doc.font("Helvetica").fontSize(9).fillColor("#46504b").text(`- ${text}`, { indent: 8, paragraphGap: 3 });
}

function pdfSection(doc: PDFKit.PDFDocument, title: string): void {
  if (doc.y > 680) doc.addPage();
  doc.moveDown(.7).font("Times-Bold").fontSize(21).fillColor("#17211e").text(title);
  doc.moveTo(54, doc.y + 3).lineTo(558, doc.y + 3).strokeColor("#b8b2a5").lineWidth(.5).stroke();
  doc.moveDown(.5);
}

export function dossierPdf(world: PlanningWorld): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margins: { top: 54, right: 54, bottom: 62, left: 54 }, bufferPages: true, info: { Title: `${world.case.userGoal} - Omnplanning dossier`, Author: "Omnplanning" } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    doc.rect(0, 0, 612, 12).fill("#ef542f");
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#46504b").text(`OMNPLANNING - READ-ONLY DOSSIER - SCHEMA ${world.schemaVersion}`, 54, 48, { characterSpacing: 1.2 });
    doc.font("Times-Roman").fontSize(35).fillColor("#17211e").text(world.case.userGoal, 54, 78, { width: 504, lineGap: -2 });
    doc.moveDown(.5).font("Helvetica").fontSize(10).fillColor("#46504b").text(`${world.case.horizon.label} - ${world.case.status} - Case ${world.case.id}`);
    doc.moveDown(1).roundedRect(54, doc.y, 504, 58, 2).fillAndStroke("#fff4cf", "#8f7125");
    const warningY = doc.y + 12;
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#17211e").text("PRIVATE READ-ONLY EXPORT", 68, warningY);
    doc.font("Helvetica").fontSize(8.5).fillColor("#514b35").text("This document contains planning data and provenance. Redact it before sharing when the case includes sensitive information.", 68, warningY + 17, { width: 470 });
    doc.y += 74;

    pdfSection(doc, "Outcome contract");
    doc.font("Times-Roman").fontSize(16).fillColor("#17211e").text(world.outcome.targetOutcome);
    doc.moveDown(.4).font("Helvetica-Bold").fontSize(9).fillColor("#bc351d").text(`MINIMUM - ${world.outcome.minimumAcceptableResult}`);
    doc.moveDown(.4);
    world.outcome.successCriteria.forEach((item) => pdfBullet(doc, item));
    doc.moveDown(.3).font("Helvetica-Bold").fontSize(8).fillColor("#46504b").text("RESOLUTION RULE");
    doc.font("Helvetica").fontSize(9).text(world.outcome.resolutionRule, { lineGap: 2 });

    pdfSection(doc, "Current reality");
    doc.font("Helvetica").fontSize(9.5).fillColor("#17211e").text(world.currentReality.baselineState, { lineGap: 2 });
    doc.moveDown(.5).font("Helvetica-Bold").fontSize(8).fillColor("#46504b").text("RESOURCES");
    (world.currentReality.resources.length ? world.currentReality.resources : ["None recorded"]).forEach((item) => pdfBullet(doc, item));
    doc.moveDown(.3).font("Helvetica-Bold").fontSize(8).fillColor("#46504b").text("HARD CONSTRAINTS");
    (world.currentReality.constraints.length ? world.currentReality.constraints : ["None recorded"]).forEach((item) => pdfBullet(doc, item));

    pdfSection(doc, "Route frontier");
    world.routes.forEach((route, index) => {
      if (doc.y > 650) doc.addPage();
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#bc351d").text(`ROUTE ${String.fromCharCode(65 + index)} - ${route.outcomeProbabilityAssessment.valueMode.toUpperCase()}`);
      doc.font("Times-Bold").fontSize(15).fillColor("#17211e").text(route.interventionPolicy);
      doc.font("Helvetica").fontSize(9).fillColor("#46504b").text(route.pathNarrative, { lineGap: 2 });
      doc.moveDown(.2).font("Helvetica").fontSize(8).text(`Outcome semantics: ${route.outcomeProbabilityAssessment.semantics} - Uncertainty: ${route.outcomeProbabilityAssessment.uncertaintyStatus} - Robustness: ${route.robustness}`);
      route.leadingIndicators.forEach((item) => pdfBullet(doc, `Indicator: ${item}`));
      route.decisionTriggers.forEach((item) => pdfBullet(doc, `Trigger: ${item}`));
      doc.moveDown(.7);
    });

    pdfSection(doc, "Evidence and monitoring");
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#46504b").text("ACCEPTED EVIDENCE");
    (world.evidence.length ? world.evidence.map((item) => `${item.observation} (${item.reviewStatus}; ${item.reliability})`) : ["No accepted evidence recorded"]).forEach((item) => pdfBullet(doc, item));
    doc.moveDown(.4).font("Helvetica-Bold").fontSize(8).fillColor("#46504b").text("MONITORING CHECKS");
    (world.monitoring.checks.length ? world.monitoring.checks.map((check) => `${check.kind}: ${check.label} - ${check.status} - ${check.condition}`) : ["No checks recorded"]).forEach((item) => pdfBullet(doc, item));

    pdfSection(doc, "Decision journal");
    if (!world.decisions.length) pdfBullet(doc, "No decisions recorded");
    world.decisions.forEach((decision) => {
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#bc351d").text(`${decision.approvalState.toUpperCase()} - ${decision.reversibility.toUpperCase()}`);
      doc.font("Times-Bold").fontSize(14).fillColor("#17211e").text(decision.decisionPoint);
      doc.font("Helvetica-Bold").fontSize(9).text(decision.chosenOption ?? "No option chosen");
      doc.font("Helvetica").fontSize(8.5).fillColor("#46504b").text(decision.rationale, { lineGap: 2 });
      doc.moveDown(.6);
    });

    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index += 1) {
      doc.switchToPage(index);
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(7).fillColor("#7b7d75").text("Omnplanning dossier", 54, 746, { width: 400, lineBreak: false });
      doc.text(`${index + 1} / ${range.count}`, 500, 746, { width: 58, align: "right", lineBreak: false });
      doc.page.margins.bottom = bottomMargin;
    }
    doc.end();
  });
}

function icsEscape(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll(/\r?\n/g, "\\n");
}

function calendarDate(origin: Date, period: number, periodDays: number): string {
  const date = new Date(origin);
  date.setUTCDate(date.getUTCDate() + Math.max(0, period - 1) * periodDays);
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

function foldIcsLine(line: string): string {
  const folded: string[] = [];
  let current = "";
  let limit = 75;
  for (const character of line) {
    if (Buffer.byteLength(current + character, "utf8") > limit) {
      folded.push(current);
      current = character;
      limit = 74;
    } else {
      current += character;
    }
  }
  folded.push(current);
  return folded.join("\r\n ");
}

export function operatingCalendarIcs(world: PlanningWorld, guide: OperatingGuide): string {
  if (!world.case.horizon.startsAt) throw new Error("calendar export requires a declared horizon start date");
  const origin = new Date(world.case.horizon.startsAt);
  if (!Number.isFinite(origin.valueOf())) throw new Error("calendar export horizon start is invalid");
  const normalizedPeriod = guide.periodLabel.toLowerCase();
  const periodDays = normalizedPeriod.includes("week") ? 7 : normalizedPeriod.includes("day") ? 1 : undefined;
  if (!periodDays) throw new Error(`calendar export supports day or week periods, not ${guide.periodLabel}`);
  const events: string[][] = [];
  for (const route of guide.routes.filter((item) => item.feasibility === "feasible")) {
    for (const phase of route.backwardsPhases) {
      for (const item of phase.workItems) {
        const startPeriod = item.startPeriod ?? item.duePeriod ?? phase.duePeriod;
        const endPeriod = item.endPeriod ?? item.duePeriod ?? phase.duePeriod;
        const start = calendarDate(origin, startPeriod, periodDays);
        const endExclusive = calendarDate(origin, endPeriod + 1, periodDays);
        events.push([
          "BEGIN:VEVENT",
          `UID:${icsEscape(`${world.case.id}-${route.routeId}-${item.id}@omnplanning.local`)}`,
          `DTSTAMP:${new Date().toISOString().replaceAll(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
          `DTSTART;VALUE=DATE:${start}`,
          `DTEND;VALUE=DATE:${endExclusive}`,
          `SUMMARY:${icsEscape(item.label)}`,
          `DESCRIPTION:${icsEscape(`${route.label} · ${item.kind} · ${item.status} · Source case ${world.case.id}`)}`,
          `CATEGORIES:${icsEscape(`Omnplanning,${route.currentPosture}`)}`,
          "TRANSP:TRANSPARENT",
          "END:VEVENT"
        ]);
      }
    }
  }
  if (events.length === 0) throw new Error("calendar export requires scheduled work on at least one feasible approved route");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Omnplanning//Operating Guide 1.0//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Omnplanning operating guide",
    "X-WR-TIMEZONE:UTC",
    ...events.flat(),
    "END:VCALENDAR",
    ""
  ].map(foldIcsLine).join("\r\n");
}

function changedList(label: string, before: string[], after: string[]): string[] {
  const removed = before.filter((item) => !after.includes(item));
  const added = after.filter((item) => !before.includes(item));
  if (!removed.length && !added.length) return [];
  return [`## ${label}`, ...removed.map((item) => `- Removed: ${item}`), ...added.map((item) => `- Added: ${item}`), ""];
}

export function versionDiffMarkdown(from: PlanningWorld, to: PlanningWorld): string {
  const lines = [
    `# Plan diff`,
    "",
    `From: ${from.planVersions.at(-1)?.id ?? "unversioned"}`,
    `To: ${to.planVersions.at(-1)?.id ?? "unversioned"}`,
    "",
    "This report compares explicit stored fields. It does not infer whether a change is beneficial.",
    ""
  ];
  for (const [label, before, after] of [
    ["Success criteria", from.outcome.successCriteria, to.outcome.successCriteria],
    ["Known facts", from.currentReality.knownFacts, to.currentReality.knownFacts],
    ["Unknowns", from.currentReality.unknowns, to.currentReality.unknowns],
    ["Constraints", from.currentReality.constraints, to.currentReality.constraints],
    ["Resources", from.currentReality.resources, to.currentReality.resources],
    ["Route policies", from.routes.map((item) => item.interventionPolicy), to.routes.map((item) => item.interventionPolicy)],
    ["Tasks", from.tasks.map((item) => `${item.label} [${item.execution?.status ?? item.status}]`), to.tasks.map((item) => `${item.label} [${item.execution?.status ?? item.status}]`)],
    ["Evidence", from.evidence.map((item) => item.observation), to.evidence.map((item) => item.observation)],
    ["Monitoring checks", from.monitoring.checks.map((item) => `${item.label} [${item.status}]`), to.monitoring.checks.map((item) => `${item.label} [${item.status}]`)]
  ] as Array<[string, string[], string[]]>) lines.push(...changedList(label, before, after));
  if (from.outcome.minimumAcceptableResult !== to.outcome.minimumAcceptableResult) lines.push("## Minimum acceptable result", `- Before: ${from.outcome.minimumAcceptableResult}`, `- After: ${to.outcome.minimumAcceptableResult}`, "");
  const flatten = (value: unknown, path = "world", output = new Map<string, string>()): Map<string, string> => {
    if (Array.isArray(value)) {
      if (value.length === 0) output.set(path, "[]");
      value.forEach((item, index) => flatten(item, `${path}[${index}]`, output));
    } else if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (Object.keys(record).length === 0) output.set(path, "{}");
      for (const key of Object.keys(record).sort()) {
        if (path === "world" && key === "planVersions") continue;
        flatten(record[key], `${path}.${key}`, output);
      }
    } else {
      output.set(path, JSON.stringify(value));
    }
    return output;
  };
  const beforeFields = flatten(from);
  const afterFields = flatten(to);
  const fieldChanges = [...new Set([...beforeFields.keys(), ...afterFields.keys()])]
    .sort()
    .filter((path) => beforeFields.get(path) !== afterFields.get(path));
  if (fieldChanges.length) {
    lines.push("## Complete stored-field changes", "");
    for (const path of fieldChanges) {
      if (!beforeFields.has(path)) lines.push(`- Added \`${path}\`: ${afterFields.get(path)}`);
      else if (!afterFields.has(path)) lines.push(`- Removed \`${path}\`: ${beforeFields.get(path)}`);
      else lines.push(`- Changed \`${path}\`: ${beforeFields.get(path)} -> ${afterFields.get(path)}`);
    }
    lines.push("");
  }
  if (lines.length === 7) lines.push("No compared field changed.", "");
  return lines.join("\n");
}
