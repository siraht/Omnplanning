import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const scenarios = [
  { id: "smooth", label: "Inputs, access, and execution proceed smoothly", weight: 2 },
  { id: "strained", label: "Time, cost, or operating capacity is constrained", weight: 3 },
  { id: "changed", label: "A key requirement or external condition changes", weight: 2 }
];

function task(id, label, workstream, hours = 2, extra = {}) {
  return { id, label, workstream, hours, ...extra };
}

function option(id, label, cost, outcome, risk, evidenceStrength, reversibility, routeTasks, extra = {}) {
  return {
    id,
    label,
    fixedCost: cost,
    outcomeByScenario: { smooth: outcome[0], strained: outcome[1], changed: outcome[2] },
    risk,
    evidenceStrength,
    reversibility,
    routeTasks,
    ...extra
  };
}

function decision(id, question, options) {
  return { id, question, options };
}

function atomicTask(item, parentId, dependencies, activeWhen = []) {
  return {
    id: item.id,
    parentId,
    label: item.label,
    kind: "atomic",
    workstream: item.workstream,
    owner: item.owner ?? "project owner",
    dependencies: item.dependencies ?? dependencies,
    dependencyGroups: item.dependencyGroups ?? [],
    activeWhen,
    estimatedHours: item.hours,
    deliverable: item.deliverable ?? `Accepted output for: ${item.label}`,
    completionEvidence: item.evidence ?? [`Completion receipt for ${item.id}`],
    singleOutcome: true,
    independentlyCompletable: true,
    accessRequirementIds: item.access ?? [],
    approvalGate: item.approval
  };
}

function buildProject(spec) {
  const routeWorkstream = "Selected route";
  const finalWorkstream = "Acceptance";
  const workstreamIds = new Map();
  const ensureWorkstream = (name) => {
    if (!workstreamIds.has(name)) workstreamIds.set(name, `ws-${workstreamIds.size + 1}`);
    return workstreamIds.get(name);
  };
  for (const item of spec.tasks) ensureWorkstream(item.workstream);
  ensureWorkstream(routeWorkstream);
  ensureWorkstream(finalWorkstream);
  const rootId = "project-work";
  const summaries = [
    { id: rootId, label: "Complete the project", kind: "summary", workstream: "Project", owner: "project owner", dependencies: [], dependencyGroups: [], activeWhen: [], completionEvidence: [], accessRequirementIds: [] },
    ...[...workstreamIds.entries()].map(([label, id]) => ({ id, parentId: rootId, label, kind: "summary", workstream: label, owner: "project owner", dependencies: [], dependencyGroups: [], activeWhen: [], completionEvidence: [], accessRequirementIds: [] }))
  ];

  const baseTasks = [];
  let previous;
  for (const item of spec.tasks) {
    const built = atomicTask(item, ensureWorkstream(item.workstream), previous ? [previous] : []);
    baseTasks.push(built);
    previous = item.id;
  }
  const routeAnchor = spec.routeAnchor ?? spec.tasks[Math.min(4, spec.tasks.length - 1)].id;
  const routeTasks = [];
  const routeEndsByDecision = new Map();
  const cleanDecisions = spec.decisions.map((item) => {
    const ends = [];
    const options = item.options.map((candidate) => {
      const { routeTasks: labels, ...clean } = candidate;
      let dependency = routeAnchor;
      labels.forEach((label, index) => {
        const id = `${item.id}-${candidate.id}-${index + 1}`;
        routeTasks.push(atomicTask(
          task(id, label, routeWorkstream, index === 0 ? 2 : 4),
          ensureWorkstream(routeWorkstream),
          [dependency],
          [{ decisionId: item.id, optionId: candidate.id }]
        ));
        dependency = id;
      });
      ends.push(dependency);
      return clean;
    });
    routeEndsByDecision.set(item.id, ends);
    return { id: item.id, question: item.question, options };
  });

  const dossierId = "assemble-readiness-dossier";
  const finalTasks = [
    atomicTask({
      id: dossierId,
      label: "Assemble the selected-route readiness dossier",
      workstream: finalWorkstream,
      hours: 2,
      dependencies: [spec.tasks.at(-1).id],
      dependencyGroups: cleanDecisions.map((item) => routeEndsByDecision.get(item.id)),
      deliverable: "One dossier containing the selected options, completed prerequisites, open gates, and verification evidence",
      evidence: ["Dossier lists every selected option and active atomic task"]
    }, ensureWorkstream(finalWorkstream), []),
    atomicTask({
      id: "obtain-final-acceptance",
      label: "Obtain final outcome acceptance",
      workstream: finalWorkstream,
      hours: 1,
      dependencies: [dossierId],
      deliverable: "Dated acceptance or a specific corrective punch list",
      evidence: ["Acceptance receipt or recorded punch list"],
      approval: spec.finalApproval ?? {
        approver: "project owner",
        criterion: "Every success criterion is evidenced and every unresolved limitation is accepted",
        evidenceRequired: ["Selected-route readiness dossier"]
      }
    }, ensureWorkstream(finalWorkstream), [dossierId])
  ];

  return {
    contractVersion: "1.0",
    projectId: spec.id,
    title: spec.title,
    outcome: spec.outcome,
    currentState: spec.currentState,
    successCriteria: spec.successCriteria,
    nonGoals: spec.nonGoals ?? [],
    assumptions: spec.assumptions ?? ["Scenario and option scores are elicited decision values, not calibrated probabilities."],
    sourceArtifacts: spec.sources,
    scenarios,
    decisions: cleanDecisions,
    accessRequirements: spec.accessRequirements ?? [],
    tasks: [...summaries, ...baseTasks, ...routeTasks, ...finalTasks],
    decisionRule: spec.decisionRule ?? {
      mode: "minimax_regret",
      weights: { outcome: 50, cost: 10, time: 10, risk: 15, evidence: 10, reversibility: 5 },
      costScale: spec.costScale,
      timeScaleHours: spec.timeScaleHours,
      maxTotalCost: spec.maxTotalCost,
      maxCriticalPathHours: spec.maxCriticalPathHours,
      maxRouteRisk: spec.maxRouteRisk ?? 75
    },
    atomicHourLimit: 8,
    minimumAtomicTasks: 10,
    maxRouteCombinations: 4_096
  };
}

const websiteTasks = (brandOwner, accessIds = []) => [
  task("freeze-outcome", "Freeze the audience, business outcome, conversion event, and launch boundary", "Strategy", 3),
  task("assign-authority", "Record the owner, reviewer, approver, and response deadline for every workstream", "Client and authority", 2),
  task("acquire-access", "Verify repository, hosting, domain, analytics, form, and search-console access", "Client and authority", 3, { access: accessIds }),
  task("inventory-current-site", "Inventory every current URL, asset, integration, analytic event, and redirect obligation", "Discovery", 4),
  task("research-audience", "Record audience questions, search intent, competitors, and proof requirements", "Strategy", 5),
  task("approve-architecture", "Approve the sitemap, navigation, content types, page goals, and redirect map", "Content strategy", 4, { approval: { approver: brandOwner, criterion: "Sitemap and page purposes are accepted", evidenceRequired: ["Annotated sitemap", "Redirect map"] } }),
  task("write-page-briefs", "Write one content brief with proof and CTA requirements for every page", "Content strategy", 6),
  task("collect-final-content", "Collect and provenance-check final copy, photography, logos, legal text, and contact details", "Content strategy", 6),
  task("approve-design-system", "Approve color, type, spacing, layout, motion, component, and accessibility tokens", "Design", 5, { approval: { approver: brandOwner, criterion: "Design-system direction is accepted", evidenceRequired: ["Token sheet", "Representative component board"] } }),
  task("prototype-key-pages", "Prototype the home, service/detail, conversion, and edge-state pages at desktop and mobile widths", "Design", 7),
  task("approve-prototype", "Approve the responsive prototype and record every requested change", "Design", 3, { approval: { approver: brandOwner, criterion: "Responsive key-page prototype is accepted", evidenceRequired: ["Prototype link", "Resolved design punch list"] } }),
  task("build-components", "Implement shared layout, navigation, form, card, media, proof, CTA, and legal components from tokens", "Implementation", 7),
  task("assemble-pages", "Assemble every remaining page from approved components and final structured content", "Implementation", 7),
  task("integrate-services", "Connect forms, CMS, analytics, consent, search, and external services with failure states", "Implementation", 6),
  task("run-launch-qa", "Complete content, link, form, accessibility, responsive, browser, performance, SEO, security, and backup QA", "Quality", 8),
  task("resolve-punch-list", "Resolve the client punch list and rerun every affected verification", "Client and authority", 6),
  task("execute-cutover", "Execute deployment, DNS, canonical, redirect, indexability, and rollback cutover", "Launch", 5),
  task("verify-production", "Verify production forms, analytics, crawl controls, structured data, performance, and monitoring", "Launch", 5),
  task("handoff-operations", "Deliver credentials map, editing guide, backup restore steps, maintenance ownership, and post-launch cadence", "Operations", 4)
];

const projects = [
  buildProject({
    id: "geringer-construction-website-build",
    title: "Build and launch the Geringer Construction website from first client call through handoff",
    outcome: "A client-approved, evidence-backed construction website is live, measurable, maintainable, and ready to generate qualified estimate inquiries.",
    currentState: "A completed implementation and launch record exists, but this benchmark reconstructs the full greenfield process that should have preceded it.",
    successCriteria: ["All approved pages and conversion paths are live", "Client-owned access and sign-offs are recorded", "Launch checklist and production verification pass", "Design tokens and reusable components govern every page"],
    sources: [
      "/home/travis/Documents/Travis Obsidian/Geringer Construction Website Build.md",
      "/home/travis/WebDev/Geringer Construction/docs/Website Launch Master Checklist.md",
      "/home/travis/WebDev/Geringer Construction/docs/geringer-content-architecture.md",
      "/home/travis/WebDev/Geringer Construction/docs/geringer-construction-pagespec.md"
    ],
    accessRequirements: [{ id: "client-stack", label: "Client repository, hosting, domain, analytics, forms, and search accounts", owner: "Geringer client", status: "pending", acquisitionTaskId: "acquire-access" }],
    tasks: websiteTasks("Geringer client", ["client-stack"]),
    decisions: [
      decision("content-route", "How should incomplete photography and copy be handled?", [
        option("evidence-first", "Wait for verified client content and launch in complete sections", 1200, [92, 78, 86], 18, 88, 72, ["Create the client content collection portal", "Approve every public claim and image before integration"]),
        option("phased-content", "Launch an honest minimum and phase later content", 700, [86, 84, 82], 24, 78, 88, ["Define the minimum truthful launch content set", "Schedule each deferred content section with an owner and evidence gate"])
      ]),
      decision("editing-route", "How should the client edit structured content after launch?", [
        option("git-cms", "Use a Git-backed structured CMS", 900, [85, 72, 78], 30, 76, 70, ["Configure the Git-backed content model and editor authorization", "Complete a client editing and rollback exercise"]),
        option("managed-cms", "Use a managed visual CMS", 1800, [89, 82, 75], 22, 82, 60, ["Configure managed CMS collections and roles", "Complete client publishing and restore acceptance"])
      ])
    ], costScale: 6_000, timeScaleHours: 260, maxTotalCost: 5_000, maxCriticalPathHours: 240,
    finalApproval: { approver: "Geringer client", criterion: "Production site, ownership, and ongoing responsibilities are formally accepted", evidenceRequired: ["Production QA report", "Client handoff receipt"] }
  }),
  buildProject({
    id: "rockdome-defense-website-build",
    title: "Build and launch the RockDome defense capabilities website",
    outcome: "A credible capabilities briefing is live for government and procurement audiences without publishing unsupported, unapproved, or sensitive claims.",
    currentState: "The existing project contains branding, animation, copy, legal, and launch artifacts; the benchmark models the complete route from mission framing to controlled launch.",
    successCriteria: ["Decision-makers understand the threat and product mechanism", "Every technical claim has approval and provenance", "Restricted inquiries are routed safely", "Launch, legal, accessibility, and security checks pass"],
    nonGoals: ["Publish controlled technical specifications", "Create an e-commerce flow"],
    sources: [
      "/home/travis/Documents/Travis Obsidian/RockDome.md",
      "/home/travis/WebDev/RockDome/RockDome Brainstorming.md",
      "/home/travis/WebDev/RockDome/RockDomeSite/docs/Website Launch Master Checklist.md"
    ],
    accessRequirements: [{ id: "rockdome-authority", label: "Domain, workspace, hosting, patent-language, animation, and executive approval access", owner: "RockDome leadership", status: "pending", acquisitionTaskId: "acquire-access" }],
    tasks: websiteTasks("RockDome leadership", ["rockdome-authority"]),
    decisions: [
      decision("technical-detail", "How much technical detail should the public site expose?", [
        option("public-high-level", "Keep public mechanisms high-level and gate detailed briefings", 900, [91, 88, 86], 15, 86, 82, ["Classify every claim and asset for public release", "Build the vetted formal-inquiry path"]),
        option("public-detailed", "Publish detailed performance and architecture claims", 1300, [84, 56, 50], 68, 48, 38, ["Obtain written technical and legal approval for every detailed claim", "Publish a source-linked performance evidence appendix"], { feasible: false, blockers: ["No approved public evidence package or disclosure authority is present in the recovered artifacts."] })
      ]),
      decision("motion-route", "How should product motion be communicated?", [
        option("verified-animation", "Use reviewed product animations with accessible fallbacks", 2200, [90, 74, 70], 32, 76, 58, ["Storyboard each animation against the approved narrative", "Approve compressed animation and static fallback pairs"]),
        option("static-diagrams", "Use annotated static diagrams and restrained motion", 1000, [82, 86, 88], 18, 84, 86, ["Create annotated mechanism diagrams", "Validate comprehension with representative reviewers"])
      ])
    ], costScale: 8_000, timeScaleHours: 300, maxTotalCost: 7_000, maxCriticalPathHours: 280, maxRouteRisk: 60,
    finalApproval: { approver: "RockDome leadership and qualified counsel", criterion: "Every public claim, asset, inquiry path, and legal boundary is approved", evidenceRequired: ["Claim approval ledger", "Production QA report"] }
  }),
  buildProject({
    id: "third-space-website-rebuild",
    title: "Rebuild and launch the Third Space website and member conversion journey",
    outcome: "A distinctive, accessible, operationally accurate website converts local visitors into informed bookings and member actions across web and the existing member app.",
    currentState: "A redesigned site exists with content and integration artifacts; the benchmark reconstructs the entire strategy, design, componentization, migration, and launch process.",
    successCriteria: ["Pricing, events, benefits, and policies match operations", "Booking and member-app journeys work", "The visual system is consistent across every page", "Staff can maintain approved content after handoff"],
    sources: [
      "/home/travis/Documents/Travis Obsidian/Third Space Website rebuild.md",
      "/home/travis/WebDev/Third Space Co/Website redesign/geminiMockupCodexBuild/docs/third-space-redesign-brief.md",
      "/home/travis/WebDev/Third Space Co/Website redesign/geminiMockupCodexBuild/docs/page-migration-checklist.md"
    ],
    accessRequirements: [{ id: "third-space-stack", label: "Hosting, domain, forms, booking, analytics, member-app, events, and pricing authority", owner: "Third Space owners", status: "pending", acquisitionTaskId: "acquire-access" }],
    tasks: websiteTasks("Third Space owners", ["third-space-stack"]),
    decisions: [
      decision("booking-route", "Where should booking and account actions resolve?", [
        option("member-app-deep-links", "Deep-link users into the existing member app", 700, [92, 74, 65], 28, 74, 82, ["Map every web CTA to a supported app destination", "Test new, returning, logged-out, and mobile member journeys"]),
        option("web-first-booking", "Keep the primary booking journey on the website", 1700, [86, 82, 76], 34, 70, 62, ["Implement the web booking handoff and failure states", "Reconcile web confirmations with member records"])
      ]),
      decision("content-ops", "How should staff maintain events, pricing, and operational content?", [
        option("structured-repo", "Use repository-backed structured content", 800, [82, 76, 86], 22, 80, 84, ["Define staff-safe content schemas", "Complete a preview, publish, rollback, and audit exercise"]),
        option("managed-editor", "Use a managed editor with role controls", 1600, [90, 84, 74], 20, 84, 65, ["Configure staff roles and content permissions", "Complete staff editing and recovery acceptance"])
      ])
    ], costScale: 6_500, timeScaleHours: 280, maxTotalCost: 5_500, maxCriticalPathHours: 260,
    finalApproval: { approver: "Third Space owners", criterion: "Public content, conversion journeys, and staff ownership are accepted", evidenceRequired: ["Journey test matrix", "Production QA report"] }
  }),
  buildProject({
    id: "third-space-deck-mobility",
    title: "Make the Third Space deck safely movable",
    outcome: "Staff can reposition the deck with controlled effort without degrading stability, floor protection, or load safety during normal use.",
    currentState: "The deck is difficult to move and no reviewed mobility mechanism has been selected.",
    successCriteria: ["Normal stationary loads retain a documented safety margin", "One or two trained staff can reposition it", "The floor and deck frame are not damaged", "A repeatable inspection and movement procedure exists"],
    nonGoals: ["Redesign the entire facility deck system"],
    sources: ["User elicitation on 2026-07-18: continuous casters versus lift-end wheels for the sauna deck"],
    tasks: [
      task("measure-deck", "Record deck dimensions, weight estimate, support spacing, and center of mass", "Measurement", 3),
      task("inspect-frame", "Inspect framing, fasteners, rot, deflection, and candidate attachment points", "Measurement", 3),
      task("map-movement-path", "Measure the movement path, thresholds, slopes, clearances, and floor material", "Operations", 2),
      task("define-load-case", "Freeze stationary, moving, impact, and misuse load cases with safety factors", "Safety", 3),
      task("define-operator-limit", "Freeze acceptable operator count, lift force, movement time, and storage posture", "Operations", 2),
      task("collect-wheel-specs", "Collect rated caster, wheel, axle, brake, and mounting specifications", "Engineering", 4),
      task("calculate-load-margin", "Calculate per-wheel and attachment loads for every candidate mechanism", "Engineering", 4),
      task("build-test-fixture", "Build a non-destructive attachment and floor-contact test fixture", "Prototype", 5),
      task("run-static-test", "Run the weighted stationary stability and brake test", "Verification", 3),
      task("run-move-test", "Run straight, turning, threshold, emergency-stop, and uneven-load movement tests", "Verification", 4),
      task("inspect-after-test", "Inspect the frame, fasteners, wheels, and floor after repeated movement", "Verification", 2),
      task("write-movement-sop", "Write the movement, inspection, parking, and out-of-service procedure", "Operations", 3),
      task("train-staff", "Train staff and observe one unaided procedure run", "Operations", 2)
    ],
    decisions: [
      decision("mobility-mechanism", "Which mobility mechanism should carry the deck?", [
        option("continuous-casters", "Load-rated locking casters carry the deck continuously", 900, [88, 64, 58], 42, 58, 52, ["Design the continuously loaded caster attachment plates", "Prototype and test all-caster stability and braking"]),
        option("lift-end-wheels", "Fixed feet carry use loads and lift-end wheels carry movement loads", 650, [84, 82, 80], 24, 66, 78, ["Design the lift geometry and normally unloaded wheel position", "Prototype and test lift force, control, and parking stability"])
      ]),
      decision("fabrication-route", "Who should fabricate and certify the modification?", [
        option("qualified-fabricator", "Use a qualified local fabricator", 1800, [92, 82, 76], 18, 82, 48, ["Issue a dimensioned fabrication brief and request load calculations", "Inspect and accept the fabricated assembly"]),
        option("diy-prototype", "Build a reversible DIY prototype before professional review", 500, [76, 72, 80], 48, 44, 90, ["Build the reversible prototype without altering primary structure", "Obtain qualified review before operational use"])
      ])
    ], costScale: 4_000, timeScaleHours: 120, maxTotalCost: 3_000, maxCriticalPathHours: 100, maxRouteRisk: 55,
    finalApproval: { approver: "Third Space owners and a qualified fabricator or engineer", criterion: "The installed mechanism passes load, stability, movement, and floor-protection acceptance", evidenceRequired: ["Test log", "Inspection receipt", "Staff SOP"] }
  }),
  buildProject({
    id: "third-space-cold-plunge-expansion",
    title: "Select and deploy additional cold plunges without extending closing shifts",
    outcome: "Third Space increases reliable cold-plunge capacity while water, sanitation, refill, chilling, labor, electrical, and floor constraints remain inside accepted limits.",
    currentState: "More plunges may be needed, but DIY versus purchase and nightly refill operations are unresolved.",
    successCriteria: ["Peak demand is served", "Closing labor stays within the accepted shift", "Every unit meets sanitation and temperature standards", "Utilities, drainage, floor loading, and emergency procedures are approved"],
    sources: ["User elicitation on 2026-07-18: DIY versus purchased plunges and overnight refill-time constraint"],
    tasks: [
      task("measure-demand", "Measure hourly plunge demand, waits, turns, downtime, and abandoned sessions", "Demand", 5),
      task("freeze-capacity-target", "Freeze required simultaneous capacity and acceptable peak wait", "Demand", 2),
      task("survey-space", "Map footprints, clearances, egress, floor load, drainage, and service access", "Facility", 4),
      task("measure-utilities", "Measure fill rate, drain rate, water temperature, electrical circuits, and chiller heat rejection", "Facility", 4),
      task("time-closing-work", "Time every current closing sanitation, drain, refill, and startup task", "Operations", 4),
      task("define-water-standard", "Freeze water-quality, sanitation, temperature, and turnover acceptance rules", "Safety", 3),
      task("model-refill", "Model sequential and parallel refill durations under measured flow limits", "Operations", 4),
      task("model-energy", "Model chilling load, recovery time, circuit demand, and hot-day degradation", "Engineering", 4),
      task("collect-vendor-quotes", "Collect comparable purchase, warranty, service, lead-time, and installation quotes", "Procurement", 5),
      task("build-diy-bom", "Build a complete DIY bill of materials with labor, failure, sanitation, and replacement costs", "Procurement", 5),
      task("pilot-closing-plan", "Run a timed closing-shift pilot with the proposed additional unit count", "Pilot", 5),
      task("verify-water-cycle", "Verify one full sanitize, drain, refill, chill, and opening-readiness cycle", "Pilot", 6),
      task("collect-staff-feedback", "Collect structured staff feedback on workload, safety, and exception handling", "Pilot", 2),
      task("write-operating-sop", "Write normal, closing, opening, contamination, leak, and chiller-failure procedures", "Operations", 4)
    ],
    decisions: [
      decision("plunge-source", "How should the additional plunges be sourced?", [
        option("commercial", "Buy supported commercial units", 18_000, [91, 76, 70], 24, 78, 45, ["Complete vendor diligence and reference checks", "Accept delivered units against warranty and performance criteria"]),
        option("diy", "Build standardized DIY units", 8_000, [78, 68, 72], 48, 46, 82, ["Prototype one complete DIY unit", "Pass sanitation, leak, electrical, and recovery tests before replication"])
      ]),
      decision("refill-strategy", "How should nightly water replacement avoid closing overtime?", [
        option("parallel-manifold", "Install controlled parallel fill and drain distribution", 4_500, [90, 82, 74], 32, 68, 55, ["Design balanced fill, drain, backflow, and isolation controls", "Run a full-capacity timed manifold refill test"]),
        option("staggered-cycle", "Stagger water changes across operating and off-hours", 1_000, [78, 72, 80], 35, 62, 88, ["Define contamination-safe stagger rules", "Pilot the staggered schedule without disrupting members"])
      ])
    ], costScale: 35_000, timeScaleHours: 180, maxTotalCost: 28_000, maxCriticalPathHours: 160, maxRouteRisk: 60,
    finalApproval: { approver: "Third Space owners and qualified facility/sanitation reviewers", criterion: "Capacity, labor, water, electrical, floor, and sanitation acceptance all pass", evidenceRequired: ["Timed pilot log", "Utility verification", "Operating SOP"] }
  }),
  buildProject({
    id: "annual-tax-filing",
    title: "Complete annual federal and state taxes from first setup through refund or payment closure",
    outcome: "Complete, internally reconciled returns are filed on time, payments or refunds resolve, and an audit-ready archive is retained.",
    currentState: "W-2, 1099, self-employment, expense, payment, and prior-return evidence is distributed across issuers and accounts.",
    successCriteria: ["Every expected tax document is accounted for", "Reported income reconciles to source records", "Deductions and positions have retained evidence", "Acceptance, payment, or refund status is verified"],
    nonGoals: ["Invent deductions", "Treat software output as professional tax advice"],
    assumptions: ["This is an organizational decision-support model; uncertain, high-impact, or jurisdiction-specific positions require a qualified tax professional."],
    sources: ["User elicitation on 2026-07-18: W-2, self-employment income, 1099 collection, filing, and refund lifecycle"],
    accessRequirements: [
      { id: "tax-portals", label: "Employer, payer, bank, brokerage, IRS, state, and filing portals", owner: "taxpayer and issuers", status: "pending", acquisitionTaskId: "verify-portal-access" }
    ],
    tasks: [
      task("freeze-tax-scope", "Freeze filing year, jurisdictions, filing status, entities, and deadlines", "Scope", 2),
      task("verify-portal-access", "Verify secure access to every issuer, tax authority, and filing portal", "Access", 3),
      task("inventory-expected-forms", "Create a checklist of every expected W-2, 1099, K-1, interest, brokerage, and benefits form", "Evidence", 3),
      task("collect-w2-forms", "Collect and verify every W-2 against employer and payroll records", "Evidence", 3, { access: ["tax-portals"] }),
      task("collect-1099-forms", "Collect and verify every 1099 and other payer statement", "Evidence", 4, { access: ["tax-portals"] }),
      task("reconcile-self-employment-income", "Reconcile invoices, deposits, payment processors, and 1099 income without double counting", "Reconciliation", 6),
      task("classify-business-expenses", "Classify business expenses and retain source receipts for every claimed category", "Reconciliation", 6),
      task("reconcile-estimated-payments", "Reconcile federal and state estimated payments and prior-year carryovers", "Reconciliation", 3, { access: ["tax-portals"] }),
      task("collect-adjustment-evidence", "Collect health, retirement, education, charitable, home-office, mileage, and other adjustment evidence", "Evidence", 5),
      task("reconcile-prior-return", "Carry forward basis, depreciation, losses, credits, and identity data from the accepted prior return", "Preparation", 4),
      task("prepare-draft-return", "Prepare one draft federal and state return set from the reconciled evidence", "Preparation", 7),
      task("run-cross-checks", "Cross-check totals, names, identifiers, bank data, jurisdictions, and duplicate forms", "Review", 5),
      task("resolve-tax-questions", "Resolve every flagged tax treatment with a source or qualified review", "Review", 5),
      task("approve-filing-copy", "Approve the exact filing copy and payment or refund instructions", "Review", 3),
      task("submit-returns", "Submit the approved returns through the selected filing channel", "Filing", 2, { access: ["tax-portals"] }),
      task("verify-acceptance", "Verify federal and state electronic acceptance or cure every rejection", "Filing", 2, { access: ["tax-portals"] }),
      task("close-payment-refund", "Verify scheduled payments clear or refunds arrive and match the accepted return", "Closure", 2, { access: ["tax-portals"] }),
      task("archive-tax-package", "Archive returns, evidence, receipts, confirmations, and a retained-record index", "Closure", 3)
    ],
    decisions: [
      decision("preparation-route", "Who should prepare and review the returns?", [
        option("qualified-professional", "Use a qualified tax professional", 2200, [94, 88, 82], 12, 90, 35, ["Prepare a complete organizer and unresolved-question list", "Review and accept the professional draft before filing"]),
        option("tax-software", "Use consumer tax software with escalation gates", 250, [84, 68, 62], 38, 68, 78, ["Configure the software from reconciled source records", "Escalate every unsupported or material treatment before filing"])
      ]),
      decision("document-route", "How should missing and duplicate tax documents be controlled?", [
        option("issuer-ledger", "Use a frozen expected-document and issuer ledger", 0, [92, 86, 86], 10, 88, 92, ["Reconcile every expected issuer to received documents", "Record explicit missing, corrected, and superseded form states"]),
        option("inbox-search", "Rely primarily on inbox and download search", 0, [65, 48, 42], 52, 38, 70, ["Search every known mailbox and portal", "Manually deduplicate and reconcile retrieved forms"])
      ])
    ], costScale: 4_000, timeScaleHours: 160, maxTotalCost: 3_000, maxCriticalPathHours: 150, maxRouteRisk: 55,
    finalApproval: { approver: "taxpayer and qualified tax professional when required", criterion: "The exact filing copy is complete, supportable, and accepted by each authority", evidenceRequired: ["Accepted return confirmations", "Tax evidence index"] }
  }),
  buildProject({
    id: "agent-workstation-procurement",
    title: "Select, acquire, and validate a mobile workstation for local agents",
    outcome: "A cost-bounded workstation runs the actual agent, container, browser, and local-model workload reliably while meeting portability and support needs.",
    currentState: "A replacement is desired, but workload priorities, hardware class, acquisition route, and validation thresholds are not frozen.",
    successCriteria: ["Representative agent workloads meet measured latency and concurrency targets", "Linux, virtualization, and peripheral compatibility pass", "Thermals, noise, battery, portability, warranty, and return terms are acceptable", "The purchase remains inside the approved total cost"],
    sources: ["User elicitation on 2026-07-18: research a new laptop/workstation for running agents"],
    tasks: [
      task("capture-current-baseline", "Benchmark current agent, build, browser, container, and local-model workloads", "Requirements", 5),
      task("freeze-workloads", "Freeze representative workloads, concurrency, datasets, context sizes, and pass thresholds", "Requirements", 4),
      task("freeze-physical-needs", "Freeze display, keyboard, ports, battery, weight, dock, travel, and repairability needs", "Requirements", 3),
      task("freeze-budget", "Freeze purchase, tax, memory, storage, dock, warranty, and accessory budget", "Requirements", 2),
      task("check-linux-stack", "Define Linux, driver, virtualization, suspend, audio, webcam, and peripheral compatibility tests", "Compatibility", 4),
      task("model-memory", "Model RAM, VRAM, storage, bandwidth, and swap requirements under peak concurrency", "Analysis", 4),
      task("model-thermals", "Define sustained power, temperature, fan-noise, and throttling acceptance", "Analysis", 3),
      task("build-shortlist", "Build a candidate shortlist with comparable configurations and provenance", "Research", 5),
      task("collect-independent-tests", "Collect independent sustained-performance, battery, display, noise, and Linux evidence", "Research", 6),
      task("compare-support", "Compare warranty, parts, repair, return-window, and resale consequences", "Research", 3),
      task("score-candidates", "Score every candidate against frozen requirements and sensitivity ranges", "Decision", 4),
      task("inspect-unit", "Inspect or remotely verify the exact unit configuration and condition", "Procurement", 3),
      task("purchase-with-exit", "Purchase through a channel with a documented return and warranty path", "Procurement", 2),
      task("secure-setup", "Update firmware, configure encryption, accounts, recovery, and operating system", "Validation", 5),
      task("run-acceptance-suite", "Run the frozen workload, compatibility, thermal, noise, battery, and peripheral suite", "Validation", 8),
      task("decide-keep-return", "Record keep, exchange, or return decision before the return deadline", "Closure", 2)
    ],
    decisions: [
      decision("compute-class", "Which compute profile should dominate the design?", [
        option("memory-cpu", "High-memory CPU workstation without a large discrete GPU", 2800, [88, 84, 82], 18, 76, 70, ["Benchmark high-memory concurrent agent and container workloads", "Verify the integrated-GPU ceiling against every declared model workload"]),
        option("mobile-gpu", "Mobile GPU workstation for local inference", 4200, [94, 72, 62], 35, 72, 48, ["Benchmark declared CUDA and local-model workloads", "Verify sustained GPU power, thermals, battery, and driver stability"])
      ]),
      decision("acquisition", "How should the workstation be acquired?", [
        option("new", "Buy new with full return and warranty coverage", 600, [92, 86, 80], 12, 88, 68, ["Verify the exact new configuration and coverage terms", "Run acceptance tests inside the return window"]),
        option("refurbished", "Buy professionally refurbished with documented condition", 0, [82, 74, 70], 26, 64, 82, ["Verify battery health, warranty, condition, and configuration", "Run an expanded hardware diagnostic before migration"])
      ])
    ], costScale: 6_000, timeScaleHours: 140, maxTotalCost: 5_000, maxCriticalPathHours: 120, maxRouteRisk: 60
  }),
  buildProject({
    id: "done-deal-digital-full-launch",
    title: "Build Done Deal Digital from brand decision through repeatable client delivery",
    outcome: "Done Deal Digital can identify, qualify, contact, sell, onboard, build for, launch, and support suitable service-business clients through an auditable low-human-time operating system.",
    currentState: "Branding and the agency website exist, while lead qualification, outreach, sales communication, intake, and repeatable delivery automation remain incomplete.",
    successCriteria: ["One target market and offer have evidence-backed qualification rules", "Lead and communication stages are observable and reversible", "A real prospect can move from discovery through signed scope", "A client site can move from intake through verified launch and handoff"],
    nonGoals: ["Send unsolicited outreach without legal, deliverability, and human approval controls", "Promise rankings or outcomes without evidence"],
    sources: [
      "/home/travis/Documents/Travis Obsidian/Done Deal Digital.md",
      "/home/travis/Projects/Done Deal Digital/Website/docs/done-deal-digital-site-plan-v3.md",
      "/home/travis/Projects/Done Deal Digital/Website/docs/astro-bookshop-mockup-conversion-checklist.md"
    ],
    tasks: [
      task("freeze-positioning", "Freeze target client, painful problem, differentiator, offer, exclusions, and proof standard", "Strategy", 5),
      task("validate-brand", "Validate brand identity, voice, domain, legal entity, contact channels, and trust signals", "Foundation", 4),
      task("validate-agency-site", "Validate agency-site conversion, copy, proof, forms, analytics, legal pages, and handoff", "Foundation", 6),
      task("configure-email", "Configure sending domains, authentication, inboxes, warm-up policy, suppression, and monitoring", "Infrastructure", 5),
      task("define-market-map", "Define industries, geographies, search terms, exclusions, and competitive boundaries", "Lead generation", 5),
      task("define-lead-schema", "Define business, ranking, website, contact, provenance, stage, and decision fields", "Lead generation", 5),
      task("build-indexer", "Build repeatable search and maps collection with deduplication and rank provenance", "Lead generation", 8),
      task("build-enrichment", "Build website, contact, review, advertising, social, performance, and recency enrichment", "Lead generation", 8),
      task("freeze-qualification", "Freeze easy-build, value, competition, contactability, risk, and exclusion rules", "Qualification", 5),
      task("build-qualification-review", "Build explainable qualification scoring and human accept, defer, or close review", "Qualification", 7),
      task("approve-outreach-policy", "Approve lawful channel, cadence, personalization, stop, suppression, and escalation rules", "Outreach", 5),
      task("build-message-workbench", "Build compare, edit, approve, draft, send, and receipt workflows for outreach", "Outreach", 8),
      task("build-sales-state", "Build observable sales stages, response classification, follow-up, and human override", "Sales", 8),
      task("build-sales-documents", "Build reviewed scope, contract, payment, timeline, and client-needs generation", "Conversion", 7),
      task("build-client-intake", "Build a client portal for access, content, media, approvals, missing items, and provenance", "Onboarding", 8),
      task("build-site-pipeline", "Build the analysis, content, design-system, mockup, component, page, QA, launch, and handoff pipeline", "Delivery", 8),
      task("run-internal-pilot", "Run one synthetic lead-to-launch pilot and repair every broken transition", "Pilot", 8),
      task("run-real-pilot", "Run a bounded human-approved real prospect and client pilot", "Pilot", 8),
      task("score-pilot", "Score conversion, human time, error, deliverability, quality, margin, and client acceptance", "Evaluation", 5),
      task("freeze-operating-runbook", "Freeze the operating runbook, stop conditions, review cadence, and expansion gate", "Operations", 4)
    ],
    decisions: [
      decision("market-focus", "How narrowly should the initial market be defined?", [
        option("one-vertical", "Start with one Colorado service-business vertical", 1500, [90, 84, 78], 18, 76, 85, ["Select the first vertical from comparable demand and competition evidence", "Build one vertical-specific qualification and messaging pack"]),
        option("multi-vertical", "Launch across several trades at once", 3500, [84, 60, 52], 48, 50, 48, ["Build comparable rules for every selected vertical", "Run cross-vertical leakage and capacity checks"])
      ]),
      decision("automation-sequence", "When should automation replace manual work?", [
        option("manual-first", "Run the full funnel manually before automating proven transitions", 2500, [88, 82, 86], 16, 88, 92, ["Complete a manual lead-to-client trace with time and error logging", "Automate only transitions that passed the manual acceptance gate"]),
        option("automation-first", "Build the platform before a complete manual funnel", 9000, [82, 48, 42], 62, 44, 38, ["Build the end-to-end automation platform", "Validate behavior against synthetic and limited live cases"])
      ])
    ], costScale: 20_000, timeScaleHours: 500, maxTotalCost: 16_000, maxCriticalPathHours: 480, maxRouteRisk: 60,
    finalApproval: { approver: "Done Deal Digital owners", criterion: "A real bounded pilot proves the funnel, delivery quality, authority controls, and acceptable human time", evidenceRequired: ["Pilot ledger", "Client acceptance", "Expansion decision"] }
  }),
  buildProject({
    id: "learn-techno-house-production",
    title: "Build practical techno and house production fluency",
    outcome: "The learner can perform, sequence, arrange, mix, critique, and finish original techno and house tracks using deliberate rhythm and percussion skills.",
    currentState: "A 112-lesson living course exists, but percussion performance, sequencing fluency, practice evidence, and finished-track transfer need a personal execution plan.",
    successCriteria: ["Core rhythm concepts can be explained and performed", "Drum-machine patterns can be played and sequenced intentionally", "Reference techniques transfer into original work", "At least three finished tracks demonstrate improving evidence"],
    sources: ["/home/travis/Projects/learning-techno-interactive-course/README.md", "/home/travis/Projects/learning-techno-interactive-course/content/living-techno-curriculum.md", "User elicitation on 2026-07-18: percussion, drum-machine playing, sequencing, rhythm, and DAW techniques"],
    tasks: [
      task("record-baseline", "Record one unedited rhythm performance and one complete current track as a baseline", "Baseline", 4),
      task("freeze-skill-rubric", "Freeze timing, groove, sound, sequencing, arrangement, mixing, and finishing criteria", "Curriculum", 3),
      task("map-course", "Map course lessons and prerequisites to the personal skill gaps", "Curriculum", 5),
      task("practice-subdivision", "Perform quarter, eighth, sixteenth, triplet, and syncopated subdivision drills to a click", "Rhythm", 6),
      task("practice-backbeat", "Program and perform kick, snare, clap, and backbeat variations", "Percussion", 6),
      task("practice-hats", "Program closed-hat, open-hat, shaker, ride, and ghost-note patterns", "Percussion", 6),
      task("practice-groove", "Compare quantized, swung, shifted, velocity-shaped, and probability-shaped grooves", "Rhythm", 6),
      task("practice-polyrhythm", "Build and resolve polymetric, polyrhythmic, and syncopated patterns", "Rhythm", 6),
      task("practice-finger-drumming", "Perform a four-part groove on the drum machine without stopping", "Performance", 7),
      task("practice-sequencing", "Sequence fills, variations, conditional triggers, muting, and live transitions", "Performance", 7),
      task("build-drum-palette", "Build one provenance-labeled kick, drum, hat, percussion, and texture palette", "Sound", 5),
      task("recreate-reference", "Recreate the rhythm and arrangement of one reference track without copying audio", "Transfer", 8),
      task("compose-study", "Finish one original eight-bar groove study with documented choices", "Transfer", 6),
      task("arrange-track", "Expand the strongest study into a complete energy and transition arrangement", "Arrangement", 8),
      task("mix-track", "Complete gain, spectrum, dynamics, space, mono, and translation checks", "Mixing", 8),
      task("peer-review", "Collect structured listening feedback against the frozen rubric", "Evaluation", 3),
      task("revise-track", "Revise only the highest-impact rubric failures and print a final version", "Evaluation", 7),
      task("repeat-three-tracks", "Complete two additional tracks while reducing time and repeated failures", "Transfer", 8)
    ],
    decisions: [
      decision("learning-sequence", "How should concepts and finished work be sequenced?", [
        option("curriculum-first", "Complete prerequisite lessons before each production assignment", 0, [88, 78, 82], 14, 84, 72, ["Create the prerequisite lesson queue", "Pass each lesson exercise before its production assignment"]),
        option("project-first", "Start with tracks and pull lessons at observed failure points", 0, [86, 84, 88], 20, 76, 92, ["Start a bounded track with a frozen review rubric", "Route each observed failure to one lesson and drill"])
      ]),
      decision("performance-focus", "Where should hands-on percussion practice happen first?", [
        option("drum-machine", "Lead with hardware or pad performance", 300, [92, 70, 78], 22, 72, 68, ["Configure a repeatable drum-machine practice template", "Record and score weekly unedited performances"]),
        option("daw-grid", "Lead with DAW sequencing and automation", 0, [84, 88, 86], 16, 86, 90, ["Configure a repeatable DAW sequencing template", "Record and score weekly programmed groove studies"])
      ])
    ], costScale: 2_000, timeScaleHours: 360, maxTotalCost: 1_500, maxCriticalPathHours: 340
  }),
  buildProject({
    id: "dress-shirt-brand-selection",
    title: "Find and validate a dress-shirt brand and fit system",
    outcome: "A small dress-shirt capsule fits, moves, launders, and looks consistently right without repeated low-confidence purchases.",
    currentState: "More dress shirts are needed, but fit, fabric, style, care, sourcing, and brand consistency requirements have not been turned into a testable selection process.",
    successCriteria: ["The chosen fit passes seated, standing, reaching, and tucked wear", "Fabric, collar, cuffs, opacity, and care are acceptable", "Reordering is predictable", "Returns and total capsule cost stay inside the approved budget"],
    sources: ["User elicitation on 2026-07-18: find a dress-shirt brand for a selective buyer"],
    tasks: [
      task("measure-body", "Record current neck, chest, waist, shoulder, sleeve, torso, and posture measurements", "Fit", 2),
      task("audit-best-shirt", "Measure the best existing shirt and record why each dimension works", "Fit", 2),
      task("freeze-style", "Freeze collar, cuff, placket, pocket, length, silhouette, and formality preferences", "Requirements", 2),
      task("freeze-fabric", "Freeze fabric weight, weave, stretch, opacity, wrinkle, temperature, and care limits", "Requirements", 2),
      task("freeze-budget", "Freeze per-shirt, tailoring, shipping, return, and capsule budget", "Requirements", 1),
      task("build-brand-longlist", "Build a longlist with size charts, cuts, fabrics, returns, alterations, and reorder stability", "Research", 4),
      task("screen-brands", "Remove brands that fail non-negotiable dimensions, fabric, care, or return requirements", "Research", 3),
      task("select-samples", "Select a small sample matrix that isolates brand, cut, and size differences", "Experiment", 3),
      task("order-samples", "Order the approved sample matrix with return deadlines recorded", "Experiment", 2),
      task("run-fit-test", "Run standing, seated, reaching, tucked, collar, cuff, and jacket fit checks", "Experiment", 3),
      task("run-wear-test", "Wear each finalist through one full representative day", "Experiment", 4),
      task("run-care-test", "Launder or clean within the allowed return policy and record shrink, wrinkle, and feel", "Experiment", 3),
      task("score-shirts", "Score every sample against the frozen fit and fabric rubric", "Decision", 2),
      task("return-rejects", "Return every rejected sample before its deadline and retain receipts", "Closure", 2),
      task("confirm-reorder", "Reorder one finalist configuration to test consistency", "Validation", 2),
      task("build-capsule", "Purchase the smallest color and fabric capsule that covers actual use", "Closure", 2),
      task("record-care-system", "Record sizing, alterations, care, replacement, and reorder instructions", "Operations", 2)
    ],
    decisions: [
      decision("fit-route", "Which fit system should be tested first?", [
        option("ready-to-wear", "Ready-to-wear with minor tailoring", 600, [86, 80, 82], 16, 76, 88, ["Select brands whose published measurements bracket the target shirt", "Complete one tailoring-cost and reorder-consistency test"]),
        option("made-to-measure", "Made-to-measure with a fit guarantee", 1200, [92, 74, 68], 28, 68, 52, ["Complete a measured fitting with tolerance notes", "Validate the remake and future-reorder policy"])
      ]),
      decision("shopping-route", "Where should fitting and returns occur?", [
        option("local-fitting", "Use local fittings before ordering", 300, [90, 84, 78], 12, 82, 70, ["Book two local fitting appointments", "Record garment measurements and staff recommendations"]),
        option("online-matrix", "Use a controlled online sample and return matrix", 150, [82, 76, 86], 22, 70, 92, ["Build the smallest informative sample matrix", "Track every shipment, fit result, and return deadline"])
      ])
    ], costScale: 3_000, timeScaleHours: 100, maxTotalCost: 2_200, maxCriticalPathHours: 90
  }),
  buildProject({
    id: "third-space-house-sound-system",
    title: "Build a safe, affordable Third Space house sound system from existing speakers",
    outcome: "The business has even, intelligible, reliable sound at appropriate levels using the existing two bookshelf pairs and subwoofer where they pass measured requirements.",
    currentState: "Two pairs of bookshelf speakers and a Dayton 12-inch subwoofer are at an apartment, while the receiver is broken and placement, mounting, wiring, coverage, and adequacy are unresolved.",
    successCriteria: ["Coverage and level are consistent in member areas", "Mounting, wiring, electrical, egress, and moisture risks are accepted", "The receiver safely drives the selected load", "Staff can operate and shut down the system reliably"],
    sources: ["User elicitation on 2026-07-18: two bookshelf pairs, Dayton 12-inch subwoofer, broken receiver, and wall/ceiling/stand placement decision"],
    tasks: [
      task("inventory-audio", "Record speaker, subwoofer, cable, connector, receiver, and source specifications and condition", "Inventory", 3),
      task("measure-room", "Measure room dimensions, zones, surfaces, ambient noise, outlets, moisture, and egress", "Facility", 3),
      task("freeze-audio-goals", "Freeze coverage, speech intelligibility, music level, bass, neighbor, and quiet-period requirements", "Requirements", 2),
      task("calculate-load", "Calculate impedance, channel, power, thermal, and protection requirements", "Engineering", 3),
      task("model-placement", "Model candidate speaker angles, distances, reflections, and listening zones", "Engineering", 4),
      task("evaluate-subwoofer", "Measure the Dayton subwoofer response and headroom in representative positions", "Engineering", 4),
      task("map-cable-routes", "Map low-voltage and power routes without trip, moisture, egress, or service conflicts", "Facility", 3),
      task("inspect-mounting", "Inspect wall, ceiling, and stand locations for structure and member safety", "Safety", 3),
      task("define-receiver-spec", "Freeze channel, impedance, sub-out, source, control, protection, and service requirements", "Procurement", 2),
      task("source-receiver", "Source candidate receivers with test, return, and repair evidence", "Procurement", 4),
      task("bench-test", "Bench-test every selected speaker, subwoofer, cable, and receiver channel", "Verification", 4),
      task("prototype-placement", "Run temporary placement and level tests before drilling or permanent cable work", "Pilot", 5),
      task("measure-coverage", "Measure representative-zone level, intelligibility, bass, distortion, and neighbor spill", "Pilot", 4),
      task("install-system", "Install accepted supports, safety retention, cable protection, labeling, and equipment", "Installation", 7),
      task("tune-system", "Set crossover, polarity, level, EQ, limiter, and source defaults", "Commissioning", 4),
      task("train-staff-audio", "Train staff on sources, levels, shutdown, faults, and out-of-service rules", "Operations", 2)
    ],
    decisions: [
      decision("receiver-route", "How should the receiver be acquired?", [
        option("used-tested", "Buy a locally tested used receiver", 350, [84, 78, 76], 26, 58, 88, ["Create a minimum receiver acceptance checklist", "Run an in-person thermal, channel, protection, and return test"]),
        option("new-warranty", "Buy a new receiver with warranty", 900, [92, 86, 80], 10, 86, 68, ["Select a receiver that passes the frozen electrical requirements", "Run acceptance inside the return window"])
      ]),
      decision("speaker-support", "How should the bookshelf speakers be supported?", [
        option("wall-mount", "Use structure-rated wall mounts", 700, [90, 82, 74], 20, 74, 58, ["Locate structure and approve mount loads and angles", "Install safety retention and inspect every fastener"]),
        option("ceiling-suspend", "Suspend speakers from approved ceiling structure", 1200, [86, 70, 62], 38, 58, 42, ["Obtain structural and overhead-object approval", "Install redundant safety retention and inspection tags"]),
        option("floor-stands", "Use weighted protected floor stands", 500, [78, 84, 88], 24, 80, 92, ["Prototype stand positions against traffic and cleaning", "Add ballast, cable protection, and tip-resistance controls"])
      ])
    ], costScale: 4_000, timeScaleHours: 140, maxTotalCost: 3_000, maxCriticalPathHours: 130, maxRouteRisk: 55,
    finalApproval: { approver: "Third Space owners and qualified installer where required", criterion: "Coverage, level, structure, electrical, egress, and staff-operation checks pass", evidenceRequired: ["Commissioning measurements", "Installation inspection", "Staff SOP"] }
  }),
  buildProject({
    id: "third-space-deep-clean-program",
    title: "Create a repeatable Third Space deep-clean program",
    outcome: "Every facility zone reaches a defined cleanliness and safety standard on schedule without incompatible chemicals, missed ownership, or unbounded labor.",
    currentState: "Deep-clean notes exist, but surfaces, methods, chemical compatibility, sequencing, staffing, inspection, and recurring ownership need one controlled program.",
    successCriteria: ["Every zone and surface has an accepted method", "Chemical, PPE, ventilation, and contact-time controls are explicit", "Labor fits the approved operating window", "Inspection failures trigger a specific correction path"],
    sources: ["/home/travis/Downloads/Third Space Deep Clean.md", "/home/travis/Downloads/Third Space Deep Clean-1.md"],
    tasks: [
      task("inventory-zones", "Inventory every room, fixture, surface, drain, vent, storage area, and hidden edge", "Scope", 4),
      task("freeze-standard", "Freeze cleanliness, sanitation, appearance, odor, and inspection criteria by zone", "Scope", 3),
      task("map-materials", "Record material and finish compatibility for every cleaned surface", "Safety", 4),
      task("audit-chemicals", "Audit product labels, SDS, dilution, contact time, ventilation, storage, and incompatibilities", "Safety", 5),
      task("map-sequence", "Map dry-to-wet, clean-to-dirty, high-to-low, and shutdown sequencing", "Method", 3),
      task("estimate-labor", "Time representative tasks and estimate labor by zone and frequency", "Operations", 4),
      task("assign-ownership", "Assign task, inspection, supply, escalation, and closure ownership", "Operations", 2),
      task("build-zone-checklists", "Build atomic zone checklists with tool, chemical, PPE, and evidence fields", "Method", 6),
      task("stage-supplies", "Stage labeled tools, chemicals, PPE, waste, and replacement supplies", "Preparation", 4),
      task("train-cleaning", "Train assigned staff on methods, dwell times, incompatibilities, and escalation", "Training", 4),
      task("run-zone-pilot", "Run one complete deep-clean pilot with task timing and exception capture", "Pilot", 8),
      task("inspect-pilot", "Inspect every pilot zone against the frozen standard", "Pilot", 4),
      task("correct-failures", "Correct every failed zone and revise the responsible method", "Pilot", 5),
      task("publish-schedule", "Publish recurring nightly, weekly, monthly, and event-triggered clean ownership", "Operations", 3),
      task("verify-first-cycle", "Verify the first full recurring cycle and supply replenishment", "Operations", 4)
    ],
    decisions: [
      decision("labor-route", "Who should perform deep cleans?", [
        option("trained-staff", "Train internal staff and assign bounded zones", 1200, [86, 74, 82], 30, 66, 84, ["Create role-specific training and competency checks", "Pilot the in-house labor plan and correct overload"]),
        option("contractor", "Use a qualified cleaning contractor with staff verification", 4200, [91, 86, 76], 18, 80, 55, ["Issue the surface, chemical, timing, and evidence specification", "Run contractor acceptance and staff inspection"])
      ]),
      decision("frequency-model", "How should recurring work be partitioned?", [
        option("microtasks", "Distribute bounded microtasks across closing shifts", 400, [88, 70, 78], 26, 64, 90, ["Allocate atomic tasks across actual closing capacity", "Pilot two weeks and measure missed or overtime work"]),
        option("dedicated-block", "Use a dedicated recurring deep-clean block", 1000, [84, 88, 80], 20, 76, 68, ["Reserve the recurring labor and facility window", "Run one complete timed deep-clean block"])
      ])
    ], costScale: 8_000, timeScaleHours: 180, maxTotalCost: 6_000, maxCriticalPathHours: 160, maxRouteRisk: 60
  }),
  buildProject({
    id: "third-space-scheduling-rollout",
    title: "Roll out the Third Space staff scheduling system",
    outcome: "Managers can generate, compare, explain, approve, export, publish, and revise fair schedules from current employee and operating constraints.",
    currentState: "A scheduling core, CLI, API, web UI, live state, and Connecteam export exist, while production calibration, staff rollout, exception operations, and ownership still require acceptance.",
    successCriteria: ["Hard coverage and labor constraints never silently fail", "Preference, fairness, and priority semantics are understandable", "Managers can compare and publish candidates", "Connecteam import and post-publication exceptions have tested procedures"],
    sources: ["/home/travis/Projects/thirdspace/thirdspace_scheduling/README.md", "/home/travis/Projects/thirdspace/thirdspace_scheduling/docs/employee-priority-execplan.md", "/home/travis/Projects/thirdspace/thirdspace_scheduling/docs/connecteam-export-plan.md"],
    tasks: [
      task("freeze-scheduling-policy", "Freeze coverage, operating hours, shifts, skills, rest, fairness, availability, and publication rules", "Policy", 5),
      task("normalize-objective", "Normalize every solver and displayed score term to documented units", "Model", 7),
      task("audit-employee-data", "Audit employee identities, roles, availability, preferences, hours, tenure, and Connecteam names", "Data", 6),
      task("audit-operating-data", "Audit hours, closures, generated slots, staffing levels, and special work", "Data", 5),
      task("build-golden-weeks", "Build ordinary, holiday, shortage, event, and edge-case golden schedule fixtures", "Validation", 7),
      task("verify-hard-constraints", "Verify every hard constraint and infeasibility explanation against golden weeks", "Validation", 7),
      task("calibrate-soft-weights", "Calibrate preference, hours, fairness, labor, founder, and rule penalties with delta tests", "Model", 8),
      task("validate-candidates", "Validate candidate diversity, ranking, labels, and explanation against manager judgment", "Validation", 6),
      task("validate-priority", "Validate employee-priority effects without converting priority into assignment entitlement", "Validation", 6),
      task("validate-export", "Preview and import candidate and published Connecteam CSVs in a sandbox", "Integration", 5),
      task("define-exception-loop", "Define call-out, swap, closure, overrun, and manual-override handling", "Operations", 4),
      task("train-managers", "Train managers on data edits, candidate comparison, overrides, publication, and rollback", "Training", 4),
      task("communicate-staff", "Communicate preference, fairness, availability, and correction semantics to staff", "Training", 3),
      task("run-shadow-week", "Run one shadow week beside the existing scheduling process", "Pilot", 8),
      task("reconcile-shadow", "Reconcile every difference, exception, and staff concern from the shadow week", "Pilot", 6),
      task("publish-pilot-week", "Publish one approved pilot schedule and monitor exceptions", "Pilot", 6),
      task("review-pilot-week", "Review labor, coverage, fairness, preferences, edits, and manager time after the pilot", "Evaluation", 5)
    ],
    decisions: [
      decision("decision-authority", "How much authority should the solver have?", [
        option("candidate-advisor", "Solver proposes candidates and a manager approves", 500, [92, 88, 90], 12, 88, 92, ["Define manager comparison and override requirements", "Require an approval receipt before publication"]),
        option("auto-publish", "Solver automatically publishes the top-ranked candidate", 800, [82, 52, 46], 58, 50, 30, ["Define auto-publication and rollback conditions", "Run unattended failure and exception simulations"])
      ]),
      decision("connecteam-route", "How should schedules enter Connecteam?", [
        option("previewed-csv", "Preview and manually import a frozen CSV", 300, [88, 86, 90], 10, 90, 94, ["Generate and inspect the frozen Connecteam preview", "Import and reconcile the CSV before publication"]),
        option("direct-api", "Publish through a direct integration", 2400, [92, 70, 62], 34, 60, 48, ["Obtain and validate supported Connecteam API authority", "Build idempotent publish, reconciliation, and rollback"])
      ])
    ], costScale: 8_000, timeScaleHours: 260, maxTotalCost: 6_000, maxCriticalPathHours: 240, maxRouteRisk: 55,
    finalApproval: { approver: "Third Space scheduling managers and owners", criterion: "The pilot schedule meets hard constraints and accepted fairness, preference, export, and exception behavior", evidenceRequired: ["Pilot comparison", "Manager approval", "Staff issue log"] }
  }),
  buildProject({
    id: "sweat-loss-calculator-launch",
    title: "Validate and publicly launch the Sauna Sweat Loss Calculator",
    outcome: "Members can estimate sweat-related hydration needs through a clear, bounded, private tool whose model, units, limitations, and rollback behavior are verified.",
    currentState: "A monorepo, calculation engine, widget, app, test plans, and rollout artifacts exist; field validation and release governance remain the controlling gates.",
    successCriteria: ["Engine and UI preserve units and model semantics", "Synthetic and real validation remain clearly separated", "Privacy and health boundaries are visible", "Web and selected app channels pass install, update, rollback, and accessibility checks"],
    nonGoals: ["Diagnose dehydration or prescribe medical treatment", "Claim population accuracy without validation"],
    sources: ["/home/travis/Projects/sweatlosscalc/README.md", "/home/travis/Projects/sweatlosscalc/docs/plan_v2.md", "/home/travis/Projects/sweatlosscalc/docs/testing/rollout-rollback-plan.md"],
    tasks: [
      task("freeze-estimand", "Freeze the estimate, population, session boundary, inputs, units, and intended decision", "Model", 4),
      task("audit-equations", "Audit every equation, constant, conversion, clamp, and missing-input rule", "Model", 6),
      task("build-truth-fixtures", "Build analytic, boundary, unit, and adversarial truth fixtures", "Validation", 7),
      task("run-engine-parity", "Verify every app and widget matches the canonical engine outputs", "Validation", 6),
      task("design-field-study", "Design consented field comparison with measurement and exclusion rules", "Validation", 6),
      task("approve-health-boundary", "Approve limitation, escalation, privacy, and non-medical language", "Governance", 4),
      task("audit-data-flow", "Audit collection, local storage, export, deletion, telemetry, and third-party calls", "Privacy", 5),
      task("validate-content", "Validate every label, unit, explanation, error, and recommendation boundary", "Content", 5),
      task("run-accessibility", "Run keyboard, screen-reader, contrast, zoom, reduced-motion, and touch checks", "Quality", 6),
      task("run-device-matrix", "Run supported browser, PWA, Android, iOS-wrapper, offline, and update checks", "Quality", 8),
      task("prepare-store-assets", "Prepare versioned listing, screenshots, privacy declarations, release notes, and support links", "Release", 5),
      task("verify-signing", "Verify signing, package identity, update path, recovery, and secret handling", "Release", 5),
      task("run-private-beta", "Run a consented private beta and record confusion, failures, and model discrepancies", "Pilot", 8),
      task("resolve-beta", "Resolve every release-blocking beta finding and rerun affected checks", "Pilot", 7),
      task("execute-rollout", "Execute staged release with health, support, and rollback monitoring", "Release", 5),
      task("review-field-evidence", "Review field outcomes before changing applicability or accuracy claims", "Evaluation", 5)
    ],
    decisions: [
      decision("delivery-channel", "Which channel should lead public release?", [
        option("web-pwa", "Lead with the tested web/PWA experience", 500, [91, 88, 90], 12, 84, 94, ["Verify install, offline, update, and cache behavior", "Publish the web/PWA support and recovery path"]),
        option("native-wrapper", "Lead with signed native wrappers", 3000, [88, 68, 62], 32, 70, 48, ["Complete store, signing, device, update, and rollback acceptance", "Publish store-specific support and privacy declarations"])
      ]),
      decision("rollout-scope", "How should field exposure expand?", [
        option("private-beta", "Require a measured private beta before public release", 1200, [92, 84, 90], 10, 90, 80, ["Enroll a consented representative beta cohort", "Freeze beta findings and the public-release decision"]),
        option("public-immediate", "Release publicly after synthetic and device validation", 300, [82, 58, 54], 50, 48, 72, ["Complete synthetic and device release gates", "Monitor public issues and retain immediate rollback"])
      ])
    ], costScale: 8_000, timeScaleHours: 280, maxTotalCost: 6_000, maxCriticalPathHours: 260, maxRouteRisk: 55,
    finalApproval: { approver: "Product owner and qualified health/privacy reviewers", criterion: "Model, field-evidence, privacy, health-boundary, device, and rollback gates are accepted", evidenceRequired: ["Release acceptance ledger", "Beta report", "Rollback rehearsal"] }
  }),
  buildProject({
    id: "note-provenance-consolidation",
    title: "Consolidate Keep, Evernote, and Obsidian notes with recoverable provenance",
    outcome: "Every recoverable note has an inspectable lineage, timestamp-confidence record, duplicate/split/merge decision, and reversible Obsidian patch or explicit unresolved state.",
    currentState: "Three migrated corpora contain exact copies, rewrites, splits, merges, metadata changes, and possibly lost notes.",
    successCriteria: ["Source notes remain read-only", "Exact and fuzzy lineage evidence is reproducible", "Splits, merges, and unresolved cases remain reviewable", "No vault mutation occurs without a verified patch and backup"],
    sources: ["/home/travis/Projects/AllNotePlatformConsolidation/gptProPlan.md", "/home/travis/Projects/AllNotePlatformConsolidation/provenance-recovery"],
    tasks: [
      task("freeze-source-roots", "Freeze read-only Keep, Evernote, and Obsidian source roots and snapshot hashes", "Safety", 4),
      task("build-manifest", "Build the SQLite manifest with raw text, normalized views, metadata, hashes, and timestamps", "Index", 8),
      task("normalize-content", "Generate whole-note, shingle, chunk, and rare-phrase comparison views", "Index", 8),
      task("match-exact", "Create high-confidence exact normalized-hash and source-identifier lineage edges", "Matching", 7),
      task("match-containment", "Create MinHash and containment candidates for near copies, splits, and merges", "Matching", 8),
      task("match-rare-phrases", "Confirm rewritten candidates with unique rare-phrase evidence", "Matching", 6),
      task("recover-timestamps", "Rank timestamp sources and create confidence-labeled recovery edges", "Metadata", 6),
      task("classify-loss", "Classify unmatched source notes as unresolved or possible loss without deleting anything", "Review", 5),
      task("build-provenance-graph", "Build the directed same, copied, derived, split, merge, timestamp, and loss graph", "Graph", 8),
      task("build-review-queue", "Build side-by-side review for ambiguous candidate edges and coverage", "Review", 8),
      task("sample-audit", "Audit stratified exact, fuzzy, split, merge, short, journal, and unmatched samples", "Validation", 7),
      task("measure-errors", "Measure false match, missed match, coverage, and reviewer disagreement", "Validation", 5),
      task("generate-patch-preview", "Generate frontmatter and link patch previews without modifying the vault", "Export", 7),
      task("backup-target-vault", "Create and verify a target-vault backup before any approved patch", "Safety", 4),
      task("apply-approved-batch", "Apply one explicitly approved patch batch to a copy of the target vault", "Pilot", 6),
      task("verify-patched-copy", "Reindex and verify the patched copy before considering the live vault", "Pilot", 6)
    ],
    decisions: [
      decision("candidate-engine", "What should generate fuzzy lineage candidates?", [
        option("deterministic-first", "Use MinHash, containment, metadata, and rare phrases before semantic search", 500, [94, 88, 92], 8, 92, 90, ["Calibrate deterministic thresholds on labeled pairs", "Route only unresolved cases to semantic retrieval"]),
        option("semantic-first", "Use embeddings and reranking as the primary matcher", 1800, [82, 66, 62], 38, 58, 62, ["Build the local semantic index", "Audit semantic candidates for lineage false positives"])
      ]),
      decision("mutation-policy", "How should recovered lineage enter the target vault?", [
        option("preview-approval", "Generate patches and require batch approval", 300, [92, 90, 94], 6, 94, 96, ["Generate exact patch previews with source evidence", "Apply only an approved batch to a backed-up copy"]),
        option("automatic-write", "Write high-confidence matches into the live vault automatically", 100, [78, 46, 42], 66, 64, 28, ["Define automatic confidence thresholds", "Write directly to source notes"], { feasible: false, blockers: ["Recovered plans require read-only sources and patch previews before mutation."] })
      ])
    ], costScale: 6_000, timeScaleHours: 320, maxTotalCost: 4_000, maxCriticalPathHours: 300, maxRouteRisk: 55
  }),
  buildProject({
    id: "omarchy-workstation-migration",
    title: "Migrate the primary workstation to Omarchy with verified rollback",
    outcome: "The workstation boots, secures data, restores daily tools, runs agent and creative workloads, and can recover from migration failure without losing source state.",
    currentState: "A migration project exists, but the complete machine inventory, clean-versus-in-place route, selective restoration, acceptance matrix, and rollback drill need one plan.",
    successCriteria: ["Data and configuration backups restore", "Disk encryption, accounts, updates, and secrets are controlled", "Agent, development, browser, audio, and peripheral workflows pass", "Rollback remains possible until acceptance"],
    sources: ["/home/travis/Projects/Omarchy Migration", "User-owned workstation migration context recovered from the project corpus"],
    tasks: [
      task("inventory-machine", "Inventory hardware, partitions, firmware, encryption, accounts, applications, services, containers, and peripherals", "Discovery", 6),
      task("inventory-data", "Inventory user data, repositories, notes, media, secrets references, caches, and generated state", "Discovery", 6),
      task("freeze-acceptance", "Freeze boot, network, display, input, audio, sleep, agent, development, and creative acceptance tests", "Requirements", 5),
      task("build-backup", "Create versioned backups of every non-rebuildable data and configuration class", "Safety", 8),
      task("verify-restore", "Restore representative files, repositories, databases, configs, and permissions to a clean target", "Safety", 7),
      task("capture-package-list", "Capture applications, packages, services, extensions, fonts, codecs, and device rules", "Preparation", 4),
      task("capture-secret-references", "Capture credential locations and recovery procedures without copying secrets into the plan", "Preparation", 3),
      task("prepare-installer", "Prepare and verify installer media, firmware, network fallback, and rescue environment", "Preparation", 4),
      task("execute-install", "Execute the selected partition, encryption, bootloader, account, and base-system installation", "Migration", 8),
      task("harden-system", "Configure updates, firewall, encryption recovery, least privilege, and secure boot decisions", "Migration", 5),
      task("restore-toolchains", "Restore shell, editors, runtimes, containers, agent tools, browsers, and project dependencies", "Restoration", 8),
      task("restore-data", "Restore approved user data with ownership, timestamps, and integrity checks", "Restoration", 8),
      task("restore-creative-stack", "Restore audio, MIDI, media, fonts, plugins, and hardware mappings", "Restoration", 7),
      task("run-hardware-tests", "Run display, GPU, network, Bluetooth, storage, USB, audio, camera, sleep, and battery tests", "Validation", 8),
      task("run-workload-tests", "Run representative agent, build, browser, container, audio, and backup workloads", "Validation", 8),
      task("run-reboot-cycle", "Run update, reboot, suspend, resume, shutdown, and recovery cycles", "Validation", 5),
      task("freeze-new-baseline", "Create the accepted system manifest, backup baseline, and recovery runbook", "Closure", 5)
    ],
    decisions: [
      decision("install-route", "How should the operating system be installed?", [
        option("clean-install", "Use a clean encrypted installation and restore only accepted state", 0, [92, 84, 88], 22, 88, 68, ["Complete a bootable clean installation", "Restore only manifest-approved data and configuration"]),
        option("in-place", "Convert the existing installation in place", 0, [78, 62, 54], 46, 50, 42, ["Create an exact pre-conversion snapshot", "Run the conversion and audit retained legacy state"])
      ]),
      decision("config-route", "How should configuration be restored?", [
        option("selective", "Rebuild from an audited selective configuration manifest", 0, [94, 82, 90], 16, 90, 82, ["Review every restored configuration class", "Recreate settings with source and rollback notes"]),
        option("full-home", "Restore the prior home directory wholesale", 0, [80, 70, 52], 48, 44, 36, ["Restore the prior home snapshot", "Repair incompatible ownership, cache, and configuration state"])
      ])
    ], costScale: 2_000, timeScaleHours: 260, maxTotalCost: 1_000, maxCriticalPathHours: 240, maxRouteRisk: 55
  }),
  buildProject({
    id: "personal-finance-tracking-rollout",
    title: "Deploy and operationalize personal finance tracking",
    outcome: "Transactions, recurring charges, scheduled payments, and evidence enrichment produce reconciled, privacy-bounded reports and a sustainable monthly review loop.",
    currentState: "A terminal-first finance CLI supports YNAB and optional Proton Bridge enrichment, but live setup, reconciliation, rules, backups, and operating acceptance remain user-specific.",
    successCriteria: ["Every source sync is attributable and deduplicated", "Reports reconcile to source-of-truth accounts", "Recurring and upcoming charges have explainable evidence", "Secrets and raw email content remain outside persisted reports"],
    sources: ["/home/travis/Projects/finance-tracking/README.md", "/home/travis/Projects/finance-tracking/docs/cli-plan.md"],
    tasks: [
      task("inventory-accounts", "Inventory included accounts, budgets, currencies, transfers, liabilities, and exclusions", "Scope", 4),
      task("freeze-source-authority", "Freeze money-movement source of truth and enrichment-only sources", "Scope", 3),
      task("prepare-state", "Create permissioned configuration, state, backup, and log locations", "Setup", 3),
      task("configure-ynab", "Configure YNAB authority and verify a bounded read-only bootstrap", "Setup", 4),
      task("configure-email", "Configure Proton Bridge extraction with secret references and raw-body non-retention", "Setup", 4),
      task("run-bootstrap-sync", "Run the frozen historical bootstrap and retain source receipts", "Data", 6),
      task("audit-dedup", "Audit stable identities, transfers, duplicates, reversals, pending, and imported rows", "Data", 6),
      task("normalize-merchants", "Create explainable merchant aliases, ignore, and force rules", "Rules", 5),
      task("validate-recurring", "Validate recurring cadence, amount tolerance, missing events, and short-month behavior", "Analysis", 6),
      task("validate-upcoming", "Validate scheduled and forecast upcoming charges against source records", "Analysis", 5),
      task("reconcile-month", "Reconcile one complete month by account, merchant, category, transfer, and total", "Validation", 7),
      task("review-subscriptions", "Review every detected subscription and record keep, cancel, disputed, or unknown state", "Decision", 4),
      task("define-alerts", "Define upcoming, anomaly, sync failure, auth, and partial-success review thresholds", "Operations", 4),
      task("verify-backup", "Back up configuration, rules, and SQLite state and complete a restore drill", "Safety", 5),
      task("write-monthly-ritual", "Write the sync, reconcile, review, decision, backup, and close monthly ritual", "Operations", 3),
      task("run-second-month", "Complete a second monthly cycle and measure corrections and operator time", "Evaluation", 6)
    ],
    decisions: [
      decision("bootstrap-source", "How should the first trustworthy transaction history be loaded?", [
        option("ynab-api", "Use the YNAB API as the money-movement authority", 0, [94, 86, 84], 12, 90, 86, ["Complete an authenticated bounded YNAB bootstrap", "Reconcile imported account totals to YNAB"]),
        option("csv-first", "Use exported account CSV files before live API setup", 0, [82, 78, 88], 20, 72, 94, ["Freeze and hash every source CSV export", "Normalize and reconcile CSV rows before enabling live sync"])
      ]),
      decision("email-enrichment", "Should purchase email evidence enrich transaction records?", [
        option("bounded-email", "Use bounded Proton Bridge extraction without raw-body retention", 100, [88, 76, 70], 28, 68, 60, ["Approve the retained email field contract", "Audit a sample for privacy and matching errors"]),
        option("no-email", "Operate from financial sources without email enrichment", 0, [80, 86, 92], 8, 90, 98, ["Disable email collection and credential paths", "Document the reduced merchant-evidence boundary"])
      ])
    ], costScale: 2_000, timeScaleHours: 180, maxTotalCost: 1_000, maxCriticalPathHours: 160, maxRouteRisk: 50
  }),
  buildProject({
    id: "metamusic-plex-rollout",
    title: "Deploy MetaMusic as the local music control plane",
    outcome: "The music archive remains read-only while identity, discovery, playlists, acquisition handoff, playback, and guarded DJ exports operate through authenticated, backed-up workflows.",
    currentState: "The repository implements a mature local control plane with sibling dependencies and deployment runbooks, but the user's actual archive, provider, security, and DJ workflow still require rollout acceptance.",
    successCriteria: ["Master audio bytes are never mutated", "Identity and playlist changes are previewed and attributable", "Owner recovery and backups verify", "Rekordbox or Traktor exports preserve source identity and rollback"],
    sources: ["/home/travis/Projects/plex_music_management/README.md", "/home/travis/Projects/plex_music_management/docs/product-architecture-vnext.md", "/home/travis/Projects/plex_music_management/docs/decision-register.md"],
    tasks: [
      task("verify-siblings", "Verify pinned ERR and IWantIt sibling revisions and capability compatibility", "Foundation", 4),
      task("freeze-archive-roots", "Freeze read-only archive roots, staging destinations, and excluded media", "Safety", 4),
      task("prepare-state-root", "Create permissioned application, backup, export, and log roots", "Deployment", 3),
      task("bootstrap-owner", "Bootstrap the owner account and store recovery codes offline", "Security", 3),
      task("configure-network", "Configure loopback, private-LAN, TLS, proxy, host, and origin boundaries", "Security", 5),
      task("configure-providers", "Configure credential references and provider access without persisting secret values", "Integration", 5),
      task("scan-library", "Scan the frozen library and retain identity, provenance, and parse diagnostics", "Library", 8),
      task("review-identity", "Review duplicate, conflicting, missing, and low-confidence canonical identities", "Library", 7),
      task("verify-playback", "Verify authenticated playback, range requests, metadata, and unavailable-media states", "Validation", 5),
      task("verify-playlists", "Verify playlist import, identity mapping, federation, and round-trip stability", "Validation", 6),
      task("verify-discovery", "Verify provider discovery and explicit acquisition handoff boundaries", "Validation", 5),
      task("verify-dj-export", "Preview and verify target-specific Rekordbox or Traktor copies without modifying masters", "DJ workflow", 7),
      task("verify-agent-pairing", "Verify paired-agent capability, heartbeat, authority, and failure behavior", "Integration", 4),
      task("run-backup", "Create and verify a complete state backup without audio bytes or secret values", "Recovery", 5),
      task("run-restore", "Restore the backup to a new empty state root and re-bootstrap owner access", "Recovery", 7),
      task("run-upgrade-rollback", "Run one versioned upgrade and rollback rehearsal", "Recovery", 7),
      task("accept-daily-flow", "Complete daily discovery, playlist, acquisition, playback, and DJ-export workflows", "Acceptance", 7)
    ],
    decisions: [
      decision("deployment-route", "How should the production service run?", [
        option("systemd", "Use a dedicated systemd service and release symlink", 300, [92, 86, 84], 16, 86, 62, ["Install the dedicated user, environment, service, and release layout", "Complete start, health, upgrade, and rollback checks"]),
        option("docker", "Use Docker Compose with named sibling contexts and TLS proxy", 500, [88, 82, 78], 22, 82, 74, ["Build the sibling-context images and permissioned volumes", "Complete proxy, secret, backup, upgrade, and rollback checks"])
      ]),
      decision("dj-copy-policy", "How should DJ-library targets receive media?", [
        option("compiled-copies", "Compile explicit target-specific copies after preview", 200, [94, 88, 90], 8, 92, 94, ["Define target naming, metadata, conversion, and provenance rules", "Preview and confirm one complete DJ export"]),
        option("direct-master", "Let DJ tools write directly into the master archive", 0, [70, 40, 35], 72, 36, 20, ["Grant DJ tools master write access", "Rely on external-tool mutation behavior"], { feasible: false, blockers: ["The architecture requires master audio to remain read-only."] })
      ])
    ], costScale: 4_000, timeScaleHours: 260, maxTotalCost: 2_500, maxCriticalPathHours: 240, maxRouteRisk: 50
  }),
  buildProject({
    id: "targeted-job-search-campaign",
    title: "Run a targeted job-search and interview campaign",
    outcome: "A well-matched role reaches accepted offer or an evidence-backed campaign revision through attributable applications, relationships, interviews, and decisions.",
    currentState: "A resume-builder evidence corpus exists, but target selection, positioning, portfolio proof, application operations, interview preparation, and offer evaluation need one campaign.",
    successCriteria: ["Target roles and employers match stated constraints", "Every claim traces to career evidence", "Applications and follow-ups are tailored and tracked", "Interview and offer decisions use explicit criteria"],
    sources: ["/home/travis/Projects/Resume Builder/docs/plan.md", "/home/travis/Projects/Resume Builder/career-record/README.md"],
    tasks: [
      task("freeze-role-outcome", "Freeze role family, level, work mode, location, compensation, mission, and exclusion criteria", "Strategy", 4),
      task("inventory-career-evidence", "Inventory roles, projects, accomplishments, skills, artifacts, and references with provenance", "Evidence", 6),
      task("build-positioning", "Build one evidence-backed positioning statement for the target role family", "Positioning", 4),
      task("build-base-resume", "Build the complete evidence-backed base resume and accomplishment bank", "Materials", 7),
      task("build-project-stories", "Build concise problem, action, evidence, outcome, and lesson stories for key projects", "Materials", 6),
      task("audit-portfolio", "Audit portfolio proof against target-role requirements and identify blocking gaps", "Materials", 5),
      task("close-portfolio-gaps", "Close only the highest-impact proof gaps with bounded artifacts", "Materials", 8),
      task("build-employer-list", "Build and score a target employer list with role, fit, timing, and contact evidence", "Pipeline", 6),
      task("map-contacts", "Map appropriate warm and cold contacts without harvesting private data", "Pipeline", 4),
      task("tailor-application", "Tailor resume, summary, examples, and cover note to one frozen opening", "Applications", 5),
      task("qa-application", "Verify every claim, keyword, link, file, question, and formatting requirement", "Applications", 3),
      task("submit-track", "Submit through the authorized channel and record a receipt and next date", "Applications", 2),
      task("follow-up", "Send one context-appropriate follow-up and update the pipeline state", "Pipeline", 2),
      task("prepare-interview", "Prepare role, company, interviewer, technical, behavioral, and question briefs", "Interview", 6),
      task("run-mock", "Run and review one recorded mock interview against a rubric", "Interview", 5),
      task("complete-interviews", "Complete interviews and record questions, evidence gaps, signals, and commitments", "Interview", 5),
      task("evaluate-offer", "Evaluate scope, manager, team, learning, mission, compensation, risk, and alternatives", "Decision", 4),
      task("close-campaign", "Accept, decline, negotiate, or revise the campaign with recorded rationale", "Decision", 3)
    ],
    decisions: [
      decision("target-breadth", "How broad should the initial role campaign be?", [
        option("narrow-family", "Target one coherent role family and adjacent titles", 400, [92, 86, 82], 14, 82, 88, ["Select the role family from evidence and constraints", "Build one reusable positioning and story system"]),
        option("broad-market", "Apply across several unrelated role families", 800, [78, 60, 54], 42, 52, 56, ["Build separate positioning for every role family", "Track cross-family response and preparation costs"])
      ]),
      decision("proof-priority", "What should lead credibility work?", [
        option("portfolio-first", "Close proof gaps before scaling applications", 600, [90, 82, 86], 16, 86, 72, ["Rank portfolio gaps by target-role impact", "Publish and verify the smallest decisive proof set"]),
        option("application-first", "Apply immediately while improving proof in parallel", 300, [84, 78, 70], 28, 64, 88, ["Submit a bounded first application cohort", "Use response evidence to prioritize proof work"])
      ])
    ], costScale: 3_000, timeScaleHours: 260, maxTotalCost: 2_000, maxCriticalPathHours: 240, maxRouteRisk: 55
  }),
  buildProject({
    id: "verified-backup-system",
    title: "Build a verified 3-2-1 backup and restore system",
    outcome: "Non-rebuildable personal and project data meets declared recovery-point and recovery-time objectives through encrypted, monitored, independently restorable copies.",
    currentState: "Data spans projects, notes, databases, media, devices, and services without one frozen inventory, retention policy, or recurring restore proof.",
    successCriteria: ["Every protected data class has an owner, source, destination, retention, and recovery objective", "At least three copies span two media with one offsite", "Encryption and key recovery verify", "Automated backups and recurring restore drills produce receipts"],
    sources: ["/home/travis/Projects/KeepBackup", "/home/travis/Projects/EvernoteBackup", "User-owned project corpus and daily workstation context"],
    tasks: [
      task("inventory-data-classes", "Inventory projects, notes, databases, media, devices, cloud services, secrets, and generated state", "Scope", 7),
      task("classify-data", "Classify sensitivity, authority, rebuildability, size, churn, owner, and legal retention", "Scope", 5),
      task("freeze-recovery-objectives", "Freeze recovery-point and recovery-time objectives by data class", "Requirements", 4),
      task("model-threats", "Model deletion, corruption, device loss, ransomware, account loss, provider loss, and regional failure", "Risk", 5),
      task("select-destinations", "Select independent local, offline, and offsite destinations with capacity and lifecycle evidence", "Architecture", 5),
      task("design-encryption", "Design encryption, key custody, recovery, rotation, and inheritance procedures", "Security", 5),
      task("design-retention", "Design versioning, retention, pruning, immutability, and deletion propagation", "Architecture", 5),
      task("configure-backup", "Configure source-specific backup jobs with exclusions and atomic snapshots", "Implementation", 8),
      task("run-initial-backup", "Run the initial complete backup and retain per-source receipts", "Implementation", 8),
      task("verify-integrity", "Verify hashes, manifests, counts, sizes, permissions, and decryptability", "Verification", 7),
      task("restore-file-sample", "Restore representative files from every protected data class", "Recovery", 6),
      task("restore-database-sample", "Restore representative live-format databases into isolated targets", "Recovery", 6),
      task("restore-project-sample", "Restore one complete project with repository, assets, environment references, and tests", "Recovery", 7),
      task("test-key-recovery", "Recover decryption access from the documented offline procedure", "Security", 4),
      task("configure-monitoring", "Configure missed-job, stale-copy, capacity, integrity, and credential alerts", "Operations", 5),
      task("write-recovery-runbook", "Write loss-scenario recovery, priority, authority, and escalation procedures", "Operations", 5),
      task("schedule-drills", "Schedule and own monthly verification and quarterly restore drills", "Operations", 3),
      task("run-quarterly-drill", "Run one timed independent restore drill and correct every failure", "Acceptance", 8)
    ],
    decisions: [
      decision("offsite-route", "What should provide the independent offsite copy?", [
        option("encrypted-cloud", "Use client-side encrypted object storage", 600, [92, 88, 80], 18, 84, 72, ["Configure immutable encrypted offsite storage", "Complete an isolated offsite restore and key-recovery test"]),
        option("rotated-offline", "Rotate encrypted offline media to another location", 800, [86, 74, 84], 24, 78, 82, ["Create the media rotation and custody schedule", "Complete a restore from the offsite rotated copy"])
      ]),
      decision("backup-mode", "How should changing data be captured?", [
        option("continuous-snapshots", "Use frequent snapshots for high-churn critical data", 500, [94, 82, 76], 22, 80, 58, ["Configure snapshot-consistent high-churn jobs", "Measure recovery point under simulated failure"]),
        option("scheduled-batches", "Use explicit scheduled backup windows", 200, [84, 88, 90], 12, 90, 92, ["Schedule source-specific backup windows", "Verify every batch and overdue alert"])
      ])
    ], costScale: 5_000, timeScaleHours: 260, maxTotalCost: 3_500, maxCriticalPathHours: 240, maxRouteRisk: 50
  })
];

if (projects.length !== 20) throw new Error(`expected 20 dogfood projects, found ${projects.length}`);

const corpus = {
  contractVersion: "1.0",
  corpusId: "twenty-real-projects-2026-07-18",
  projects
};

const output = resolve("examples/project-dogfood-corpus.json");
writeFileSync(output, `${JSON.stringify(corpus, null, 2)}\n`, "utf8");
process.stdout.write(`Wrote ${projects.length} projects to ${output}\n`);
