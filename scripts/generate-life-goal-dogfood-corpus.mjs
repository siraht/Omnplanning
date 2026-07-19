import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const scenarios = [
  { id: "continuity", label: "Health, relationships, income, and environment remain broadly stable", weight: 3 },
  { id: "constraint", label: "Time, money, energy, or caregiving capacity becomes constrained", weight: 3 },
  { id: "disruption", label: "A major role, location, relationship, or health condition changes", weight: 2 },
  { id: "opportunity", label: "An unusually valuable opportunity becomes available", weight: 2 }
];

const optionProfiles = {
  steady: { outcome: [82, 89, 78, 68], risk: 14, evidenceStrength: 84, reversibility: 88, costRatio: 0.05, occurrencesPerYear: 12 },
  adaptive: { outcome: [89, 85, 86, 84], risk: 22, evidenceStrength: 76, reversibility: 78, costRatio: 0.12, occurrencesPerYear: 24 },
  expansive: { outcome: [94, 66, 70, 96], risk: 40, evidenceStrength: 60, reversibility: 52, costRatio: 0.25, occurrencesPerYear: 52 }
};

const strategyProfiles = {
  steady: {
    mode: "minimax_regret",
    weights: { outcome: 35, cost: 8, time: 5, risk: 12, evidence: 8, reversibility: 12, sustainability: 20 },
    scenarioWeights: [3, 3, 2, 2], costCapRatio: .72, annualHoursCap: 500, riskCap: 45,
    explanation: "a steady orientation that emphasizes reversibility, evidence, protected capacity, and downside resistance"
  },
  adaptive: {
    mode: "minimax_regret",
    weights: { outcome: 70, cost: 3, time: 2, risk: 4, evidence: 3, reversibility: 5, sustainability: 13 },
    scenarioWeights: [3, 3, 2, 2], costCapRatio: .9, annualHoursCap: 500, riskCap: 45,
    explanation: "an adaptive orientation that accepts bounded complexity when it improves results across continuity, constraint, disruption, and opportunity"
  },
  exploratory: {
    mode: "max_expected_utility",
    weights: { outcome: 85, cost: 2, time: 1, risk: 2, evidence: 2, reversibility: 3, sustainability: 5 },
    scenarioWeights: [1, .5, .5, 8], costCapRatio: 1.5, annualHoursCap: 520, riskCap: 60,
    explanation: "an opportunity-seeking benchmark orientation with wider declared capacity; protected conditions and consent gates still override expansion"
  }
};

const item = (id, label, profile) => ({ id, label, profile });
const decision = (id, question, options) => ({ id, question, options });

function cadence(occurrencesPerYear, horizonYears, reviewEvidence, startsInYear = 1) {
  return {
    occurrencesPerYear,
    startsInYear,
    endsInYear: horizonYears,
    reviewEvidence: [reviewEvidence],
    lifecycle: {
      status: "proposed",
      asOfYear: startsInYear,
      rationale: "Illustrative recurring work remains proposed until the responsible person explicitly approves the practice."
    },
    seasonalWindows: [],
    missedCycles: [],
    continuationRule: {
      reviewEveryOccurrences: Math.max(1, Math.min(occurrencesPerYear, 12)),
      continueWhen: ["Current evidence shows that the practice advances its declared condition without violating a protected floor"],
      pauseWhen: ["Capacity, consent, health, or another protected condition requires the load to stop temporarily"],
      stopWhen: ["Two consecutive reviews show harm, no useful effect, or a materially better replacement"]
    }
  };
}

function atomic(id, parentId, label, workstream, hours, extra = {}) {
  return {
    id,
    parentId,
    label,
    kind: "atomic",
    workstream,
    owner: extra.owner ?? "goal owner",
    executionPattern: extra.executionPattern ?? "one_time",
    ...(extra.cadence ? { cadence: extra.cadence } : {}),
    dependencies: extra.dependencies ?? [],
    dependencyGroups: extra.dependencyGroups ?? [],
    activeWhen: extra.activeWhen ?? [],
    estimatedHours: hours,
    deliverable: extra.deliverable ?? `Accepted artifact for: ${label}`,
    completionEvidence: extra.evidence ?? [`Dated completion evidence for ${id}`],
    singleOutcome: true,
    independentlyCompletable: true,
    accessRequirementIds: [],
    lifeConditionIds: extra.lifeConditionIds ?? [],
    identityTraitIds: extra.identityTraitIds ?? [],
    supportingConditionIds: extra.supportingConditionIds ?? [],
    ...(extra.approvalGate ? { approvalGate: extra.approvalGate } : {})
  };
}

function summary(id, parentId, label) {
  return {
    id,
    ...(parentId ? { parentId } : {}),
    label,
    kind: "summary",
    workstream: label,
    owner: "goal owner",
    dependencies: [],
    dependencyGroups: [],
    activeWhen: [],
    completionEvidence: [],
    accessRequirementIds: []
  };
}

function makeProject(spec) {
  const strategy = strategyProfiles[spec.strategy];
  const root = "life-work";
  const streams = {
    Foundation: "ws-foundation",
    Conditions: "ws-conditions",
    Character: "ws-character",
    Supports: "ws-supports",
    Protection: "ws-protection",
    Review: "ws-review",
    Routes: "ws-routes",
    Acceptance: "ws-acceptance"
  };
  const tasks = [summary(root, undefined, "Build and sustain the life direction"), ...Object.entries(streams).map(([label, id]) => summary(id, root, label))];

  tasks.push(
    atomic("baseline-reality", streams.Foundation, "Record the current life system, obligations, assets, health boundaries, relationships, and unresolved unknowns", "Foundation", 5),
    atomic("define-outcome-boundary", streams.Foundation, "Define what this goal means, what it does not mean, and which minimum result would still count", "Foundation", 4, { dependencies: ["baseline-reality"] }),
    atomic("map-causal-system", streams.Foundation, "Map controllable actions, supporting conditions, external dependencies, feedback loops, and failure modes", "Foundation", 6, { dependencies: ["define-outcome-boundary"] }),
    atomic("set-capacity-floor", streams.Foundation, "Set protected floors for sleep, health, relationships, money, recovery, and unscheduled capacity", "Foundation", 4, { dependencies: ["baseline-reality"] }),
    atomic("approve-consent-boundary", streams.Foundation, "Record consent, authority, and boundaries for every other person affected by the life direction", "Foundation", 4, {
      dependencies: ["map-causal-system"],
      approvalGate: { approver: "goal owner and affected people", criterion: "No route assumes another person's consent, labor, identity, or sacrifice", evidenceRequired: ["Boundary and consent record"] }
    }),
    atomic("year-one-pilot", streams.Foundation, "Run a bounded first-year pilot that tests the highest-leverage assumptions before identity or capital lock-in", "Foundation", 8, { executionPattern: "milestone", dependencies: ["approve-consent-boundary", "set-capacity-floor"] }),
    atomic("midcourse-reset", streams.Foundation, `Run the year-${Math.max(2, Math.round(spec.horizon / 2))} zero-base review and retire stale goals, roles, and methods`, "Foundation", 7, { executionPattern: "milestone", dependencies: ["year-one-pilot"] }),
    atomic("horizon-transition", streams.Foundation, `Define the year-${spec.horizon} continuation, maintenance, succession, or exit state`, "Foundation", 5, { executionPattern: "milestone", dependencies: ["midcourse-reset"] })
  );

  const desiredConditions = spec.conditions.map(([label, domain], index) => {
    const id = `condition-${index + 1}`;
    const taskId = `advance-condition-${index + 1}`;
    tasks.push(atomic(taskId, streams.Conditions, `Complete a quarterly evidence-backed improvement cycle for ${label}`, "Conditions", 2, {
      executionPattern: "recurring",
      cadence: cadence(4, spec.horizon, `Review the condition evidence for ${label}`),
      dependencies: ["map-causal-system"],
      lifeConditionIds: [id]
    }));
    return {
      id,
      label,
      domain,
      currentEvidence: [`Baseline evidence recorded for ${label}`],
      desiredEvidence: [`Four consecutive reviews show that ${label} is present without violating a protected condition`],
      targetYear: Math.min(spec.horizon, index < 2 ? Math.max(1, Math.round(spec.horizon / 3)) : Math.max(2, Math.round(spec.horizon * .7)))
    };
  });

  const traitFrequencies = [52, 24, 12, 4, 12];
  const identityTraits = spec.traits.map((label, index) => {
    const id = `trait-${index + 1}`;
    const taskId = `practice-trait-${index + 1}`;
    tasks.push(atomic(taskId, streams.Character, `Practice and record one observable behavior that demonstrates ${label}`, "Character", 1, {
      executionPattern: "recurring",
      cadence: cadence(traitFrequencies[index], spec.horizon, `Review behavioral evidence and contradiction signals for ${label}`),
      dependencies: ["define-outcome-boundary"],
      identityTraitIds: [id]
    }));
    return {
      id,
      label,
      rationale: `${label} is treated as a learnable behavior pattern that supports this goal, not a fixed personality claim.`,
      behavioralEvidence: [`A dated action demonstrates ${label}`, `A difficult tradeoff was handled consistently with ${label}`],
      contradictionSignals: [`Repeated actions contradict ${label} without repair or re-evaluation`],
      practiceTaskIds: [taskId],
      choiceEvidence: "Illustrative candidate only; a real person must explicitly choose or reject this practice during authoring."
    };
  });

  const supportFrequencies = [12, 4, 12, 4, 12, 4, 12, 4];
  const supportingConditions = spec.supports.map(([label, kind, status], index) => {
    const id = `support-${index + 1}`;
    const establishId = `establish-support-${index + 1}`;
    const maintainId = `maintain-support-${index + 1}`;
    if (status === "absent" || status === "unknown") tasks.push(atomic(establishId, streams.Supports, `Establish a minimum viable form of ${label}`, "Supports", 6, {
      dependencies: ["map-causal-system"], supportingConditionIds: [id]
    }));
    tasks.push(atomic(maintainId, streams.Supports, `Inspect, maintain, and repair ${label}`, "Supports", 1, {
      executionPattern: "recurring",
      cadence: cadence(supportFrequencies[index], spec.horizon, `Review whether ${label} still supports the goal`),
      dependencies: status === "absent" || status === "unknown" ? [establishId] : ["baseline-reality"],
      supportingConditionIds: [id]
    }));
    return {
      id, label, kind, status,
      indicators: [`The owner can produce current evidence that ${label} is available and adequate`],
      acquisitionTaskIds: status === "absent" || status === "unknown" ? [establishId] : [],
      maintenanceTaskIds: [maintainId]
    };
  });

  const protectedConditions = spec.protected.map(([label, failureSignal], index) => {
    const taskId = `protect-condition-${index + 1}`;
    tasks.push(atomic(taskId, streams.Protection, `Rehearse the response and restore the floor for ${label}`, "Protection", 3, {
      executionPattern: "recurring",
      cadence: cadence(1, spec.horizon, `Review whether the response for ${label} remains executable`),
      dependencies: ["set-capacity-floor"]
    }));
    return { id: `protected-${index + 1}`, label, failureSignal, responseTaskIds: [taskId] };
  });

  tasks.push(
    atomic("monthly-steering", streams.Review, "Review leading indicators, load, avoided work, and the next reversible action", "Review", 1, { executionPattern: "recurring", cadence: cadence(12, spec.horizon, "Monthly steering receipt"), dependencies: ["map-causal-system"] }),
    atomic("quarterly-tradeoff-review", streams.Review, "Review condition trends, character evidence, active tensions, route assumptions, and work to stop", "Review", 3, { executionPattern: "recurring", cadence: cadence(4, spec.horizon, "Quarterly tradeoff decision record"), dependencies: ["monthly-steering"] }),
    atomic("annual-life-audit", streams.Review, "Run the annual whole-life audit, compare opportunity cost, and approve, revise, pause, or exit the route", "Review", 6, { executionPattern: "recurring", cadence: cadence(1, spec.horizon, "Annual life-goal continuation decision"), dependencies: ["quarterly-tradeoff-review"] })
  );

  const persistentTensions = spec.tensions.map(([label, left, right, resolutionRule], index) => ({
    id: `tension-${index + 1}`, label, between: [left, right], resolutionRule, reviewTaskId: "quarterly-tradeoff-review"
  }));

  const routeEnds = [];
  const decisions = spec.decisions.map((declared, decisionIndex) => {
    const ends = [];
    const options = declared.options.map((candidate, optionIndex) => {
      const profile = optionProfiles[candidate.profile];
      const firstId = `${declared.id}-${candidate.id}-pilot`;
      const secondId = `${declared.id}-${candidate.id}-practice`;
      const activeWhen = [{ decisionId: declared.id, optionId: candidate.id }];
      tasks.push(
        atomic(firstId, streams.Routes, `Run a reversible one-season pilot of ${candidate.label}`, "Routes", 6, { executionPattern: "milestone", activeWhen, dependencies: ["year-one-pilot"] }),
        atomic(secondId, streams.Routes, `Operate, measure, and adapt ${candidate.label}`, "Routes", 1, {
          executionPattern: "recurring",
          cadence: cadence(profile.occurrencesPerYear, spec.horizon, `Review evidence for ${candidate.label}`),
          activeWhen,
          dependencies: [firstId]
        })
      );
      ends.push(secondId);
      return {
        id: candidate.id,
        label: candidate.label,
        feasible: true,
        blockers: [],
        fixedCost: Math.round(spec.budget * profile.costRatio * (1 + decisionIndex * .08 + optionIndex * .03)),
        outcomeByScenario: Object.fromEntries(scenarios.map((scenario, index) => [scenario.id, profile.outcome[index]])),
        risk: profile.risk,
        evidenceStrength: profile.evidenceStrength,
        reversibility: profile.reversibility
      };
    });
    routeEnds.push(ends);
    return { id: declared.id, question: declared.question, options };
  });

  tasks.push(
    atomic("assemble-life-dossier", streams.Acceptance, "Assemble the life architecture, selected routes, active practices, protected floors, open unknowns, and review evidence", "Acceptance", 5, {
      executionPattern: "milestone",
      dependencies: ["horizon-transition", "annual-life-audit"],
      dependencyGroups: routeEnds,
      deliverable: "One versioned life-direction dossier with route, condition, trait, support, tension, and review traceability"
    }),
    atomic("approve-life-direction", streams.Acceptance, "Approve the next bounded season of the life direction or record a corrective, pause, or exit decision", "Acceptance", 2, {
      executionPattern: "milestone",
      dependencies: ["assemble-life-dossier"],
      approvalGate: { approver: "goal owner and affected people where consent is required", criterion: "The next season respects protected floors, current evidence, consent, and stated values", evidenceRequired: ["Life-direction dossier", "Open-risk and consent review"] }
    })
  );

  return {
    contractVersion: "1.0",
    projectId: spec.id,
    title: spec.title,
    outcome: spec.outcome,
    currentState: "Illustrative benchmark state: the direction is valued but its outcome boundaries, routes, supporting conditions, and review system have not yet been jointly specified.",
    successCriteria: desiredConditions.map((condition) => condition.desiredEvidence[0]),
    nonGoals: ["Maximize every life domain simultaneously", "Treat a trait label as a fixed essence", "Assume the chosen route should remain unchanged for the full horizon"],
    assumptions: ["This is an illustrative life-planning benchmark; it does not infer the user's personality or current private conditions.", "Scenario weights and option scores are declared decision values, not probabilities.", `This example declares ${strategy.explanation}; it is a test orientation, not advice or an inferred preference.`, "The route must be re-approved as evidence, consent, roles, health, and opportunities change."],
    sourceArtifacts: ["User request on 2026-07-18 for ambitious one-to-twenty-year life-goal planning", `Illustrative benchmark specification for ${spec.title}`],
    lifeGoalProfile: {
      horizonYears: spec.horizon,
      values: spec.values,
      antiGoals: ["Sacrifice protected health, consent, relationships, integrity, or present-life viability to pursue the nominal goal", "Treat an illustrative trait, route, score, or practice as a fixed identity or obligation"],
      desiredConditions,
      protectedConditions,
      identityTraits,
      supportingConditions,
      affectedPeople: [{
        id: "affected-people",
        nameOrRole: "People materially affected by the chosen route",
        affectedAreas: ["Time, care, money, place, household, or relationship obligations"],
        consentStatus: "not_requested",
        consentEvidence: [],
        obligationTaskIds: [],
        reviewTrigger: "A selected route begins to assign, change, or depend on another person's labor, time, identity, money, location, or risk"
      }],
      lifeSeasons: [
        {
          id: "pilot-season",
          label: "Reversible pilot and evidence building",
          startsInYear: 1,
          endsInYear: 1,
          conditions: ["Prioritize reversible tests, baseline evidence, consent, and protected capacity before lock-in"],
          resourceCapacityMultipliers: {},
          cadenceOverrides: [],
          transitionTriggers: ["The first annual review accepts, revises, pauses, or exits the direction"]
        },
        {
          id: "adaptive-operation",
          label: "Adaptive operation and compounding",
          startsInYear: 2,
          endsInYear: Math.max(2, spec.horizon - 1),
          conditions: ["Operate selected practices while preserving annual zero-base review and reversible alternatives"],
          resourceCapacityMultipliers: {},
          cadenceOverrides: [],
          transitionTriggers: ["A major role, health, relationship, location, income, care, or opportunity condition changes"]
        },
        {
          id: "horizon-transition",
          label: "Continuation, succession, maintenance, or exit",
          startsInYear: spec.horizon,
          endsInYear: spec.horizon,
          conditions: ["The original horizon is ending and the direction requires an explicit new decision rather than automatic continuation"],
          resourceCapacityMultipliers: {},
          cadenceOverrides: [],
          transitionTriggers: ["The horizon review approves a successor direction, maintenance posture, or exit"]
        }
      ],
      persistentTensions,
      reviewSystem: {
        monthlyTaskIds: ["monthly-steering"],
        quarterlyTaskIds: ["quarterly-tradeoff-review"],
        annualTaskIds: ["annual-life-audit"],
        replanTriggers: ["A protected floor fails twice", "A major role, relationship, location, income, or health condition changes", "A selected route assumption is disproven", "An alternative becomes materially better", "An affected person withdraws consent"]
      }
    },
    scenarios: scenarios.map((scenario, index) => ({ ...scenario, weight: strategy.scenarioWeights[index] })),
    decisions,
    accessRequirements: [],
    tasks,
    decisionRule: {
      mode: strategy.mode,
      weights: strategy.weights,
      costScale: spec.budget,
      timeScaleHours: 160,
      recurringTimeScaleHours: 520,
      maxTotalCost: Math.round(spec.budget * strategy.costCapRatio),
      maxCriticalPathHours: 120,
      maxAnnualRecurringHours: strategy.annualHoursCap,
      maxRouteRisk: strategy.riskCap
    },
    atomicHourLimit: 8,
    minimumAtomicTasks: 35,
    maxRouteCombinations: 5_000
  };
}

const specs = [
  {
    id: "enduring-partnership-and-family-life", title: "Build an enduring intimate partnership and chosen family life", horizon: 12, budget: 240_000,
    outcome: "A consensual, affectionate, resilient family system supports autonomy, intimacy, care, play, repair, and changing life stages without depending on one predetermined household form.",
    values: ["love", "consent", "reliability", "growth", "play"],
    conditions: [["secure mutual attachment", "relationships"], ["fair household and care labor", "home"], ["shared and individual future agency", "identity"], ["repair after conflict", "relationships"], ["a wider dependable care network", "community"]],
    traits: ["emotionally honest", "dependable", "repair-oriented", "generous with boundaries", "curious about change"],
    supports: [["protected unhurried time together", "environmental", "developing"], ["individual friendships and autonomy", "relational", "established"], ["shared money and household agreements", "system", "unknown"], ["conflict and repair skills", "skill", "developing"], ["physical and mental health support", "health", "established"], ["a trustworthy extended care network", "relational", "absent"], ["a home that supports privacy and gathering", "environmental", "unknown"], ["legal and emergency agreements appropriate to the household", "system", "absent"]],
    protected: [["bodily and emotional safety", "Fear, coercion, contempt, or violence enters the relationship"], ["individual identity and consent", "A person cannot say no or pursue necessary independent development"], ["financial and housing viability", "Household commitments repeatedly exceed safe capacity"]],
    tensions: [["closeness and autonomy", "shared life", "individual agency", "Choose explicit agreements and preserve non-negotiable personal agency"], ["stability and growth", "predictability", "change", "Protect safety while allowing reversible experiments"], ["care and fairness", "generosity", "balanced labor", "Use capacity-adjusted fairness and review invisible labor"], ["privacy and community", "private intimacy", "wide support", "Share only with consent and build multiple trusted ties"]],
    decisions: [
      decision("household-form", "Which household form should be tested first?", [item("independent-homes", "Maintain committed partnership with independent homes", "steady"), item("shared-home", "Build a shared home with protected private space", "adaptive"), item("extended-household", "Develop a multigenerational or chosen-family household", "expansive")]),
      decision("family-expansion", "How should parenthood or family expansion be approached?", [item("no-expansion", "Build a complete family life without adding dependents", "steady"), item("staged-open", "Remain open through staged evidence and consent gates", "adaptive"), item("deliberate-parenthood", "Pursue parenthood or caregiving deliberately", "expansive")]),
      decision("repair-system", "What repair support should the relationship use?", [item("self-guided", "Use a written self-guided repair practice", "steady"), item("periodic-counseling", "Use periodic professional relationship counseling", "adaptive"), item("structured-community", "Build a facilitated peer and professional support system", "expansive")]),
      decision("life-coordination", "How tightly should schedules, money, and goals be coordinated?", [item("light-coordination", "Coordinate only shared obligations and preserve separate systems", "steady"), item("shared-quarterly", "Use shared quarterly planning with explicit individual lanes", "adaptive"), item("integrated-household", "Operate an integrated household portfolio and care plan", "expansive")])
    ]
  },
  {
    id: "financial-independence-and-time-sovereignty", title: "Build financial independence and durable control of time", horizon: 15, budget: 1_200_000,
    outcome: "Core living costs, shocks, care obligations, and meaningful work choices can be sustained without dependence on one employer, one asset, or chronic overwork.",
    values: ["agency", "enough", "resilience", "stewardship", "present-life quality"],
    conditions: [["a fully evidenced household spending floor", "finance"], ["diversified reliable income capacity", "work"], ["adequate liquid and long-term reserves", "finance"], ["low fragility to health or labor shocks", "resilience"], ["time available for relationships, health, and contribution", "time"]],
    traits: ["patient", "numerically honest", "resourceful", "non-status-driven", "opportunity-cost aware"],
    supports: [["complete financial records", "system", "developing"], ["stable health coverage and risk protection", "financial", "unknown"], ["marketable skills and relationships", "skill", "established"], ["an emergency liquidity system", "financial", "developing"], ["a low-friction investment policy", "system", "absent"], ["trusted tax and legal advice", "relational", "unknown"], ["a household definition of enough", "system", "absent"], ["work capacity that does not consume recovery", "health", "developing"]],
    protected: [["minimum health and relationship time", "Earning or optimization repeatedly displaces protected life floors"], ["liquidity and solvency", "Required near-term cash falls below the approved buffer"], ["ethical and legal integrity", "A return depends on deception, exploitation, or unreviewed regulatory risk"]],
    tensions: [["future freedom and present life", "saving", "current experience", "Fund minimum current-life quality before optional acceleration"], ["simplicity and optimization", "few systems", "higher returns", "Choose complexity only when its net value survives fees, tax, time, and failure risk"], ["security and entrepreneurship", "predictable income", "upside", "Use staged risk with runway and stop-loss gates"], ["independence and mutual obligation", "personal control", "care for others", "Budget chosen obligations explicitly and revisit consent"]],
    decisions: [
      decision("income-engine", "Which primary income engine should carry the next phase?", [item("employment", "Use high-quality employment as the primary engine", "steady"), item("hybrid", "Combine employment or contracts with owned income", "adaptive"), item("owned-business", "Build owned businesses as the primary engine", "expansive")]),
      decision("asset-strategy", "Which asset strategy should receive most investable cash?", [item("broad-index", "Use a simple diversified low-cost portfolio", "steady"), item("mixed-assets", "Combine market assets with selected real assets", "adaptive"), item("active-ownership", "Concentrate in active business or property ownership", "expansive")]),
      decision("freedom-threshold", "How should enough and the freedom threshold be defined?", [item("core-floor", "Target coverage of a deliberately lean core floor", "steady"), item("adaptive-floor", "Use a tiered floor that expands after resilience gates", "adaptive"), item("abundant-margin", "Target a large margin for care, creation, and generosity", "expansive")]),
      decision("geographic-cost", "How much should geography participate in the plan?", [item("current-base", "Keep the current base and optimize within it", "steady"), item("dual-option", "Maintain a current base while testing lower-cost options", "adaptive"), item("location-redesign", "Redesign location around cost, community, and opportunity", "expansive")])
    ]
  },
  {
    id: "resilient-lifelong-health-and-energy", title: "Build resilient health, energy, and functional longevity", horizon: 20, budget: 300_000,
    outcome: "The person preserves function, energy, emotional steadiness, preventive care, and recovery capacity across changing age and health conditions without treating optimization as a moral identity.",
    values: ["function", "vitality", "self-compassion", "evidence", "adaptability"],
    conditions: [["reliable sleep and recovery", "health"], ["cardiorespiratory and metabolic capacity", "health"], ["strength, mobility, and balance", "health"], ["preventive and responsive clinical care", "healthcare"], ["food and stress patterns that are sustainable", "daily life"]],
    traits: ["body-aware", "consistent without perfectionism", "evidence-seeking", "willing to recover", "honest about symptoms"],
    supports: [["accessible primary and preventive care", "health", "established"], ["safe movement environments", "environmental", "developing"], ["sleep-supportive schedule and space", "environmental", "unknown"], ["food access and preparation system", "system", "developing"], ["social support for healthy routines", "relational", "established"], ["symptom and medication record", "system", "absent"], ["recovery and mental-health resources", "health", "unknown"], ["financial room for care and adaptation", "financial", "developing"]],
    protected: [["medical safety", "A symptom, injury, medication issue, or clinician warning requires escalation"], ["non-obsessive relationship to health", "Tracking or optimization increases anxiety, shame, or disordered behavior"], ["minimum recovery", "Training or work repeatedly exceeds sleep and recovery capacity"]],
    tensions: [["challenge and recovery", "adaptation stimulus", "healing", "Recovery and clinician gates dominate optional intensity"], ["measurement and lived experience", "data", "body signals", "Use both and investigate disagreement"], ["consistency and flexibility", "routine", "changing conditions", "Preserve the function of the habit while adapting its form"], ["personal agency and professional care", "self-direction", "clinical expertise", "Use qualified review for diagnosis and high-risk changes"]],
    decisions: [
      decision("movement-system", "Which movement system should anchor the next phase?", [item("daily-baseline", "Anchor on walking, mobility, and minimum strength", "steady"), item("balanced-program", "Use balanced strength, aerobic, mobility, and play", "adaptive"), item("performance-program", "Pursue coached performance goals with recovery gates", "expansive")]),
      decision("nutrition-system", "How structured should nutrition be?", [item("environment-first", "Use simple environment and meal defaults", "steady"), item("periodic-tracking", "Use periodic tracking to answer specific questions", "adaptive"), item("individualized-program", "Use clinician-guided individualized nutrition", "expansive")]),
      decision("care-model", "How proactive should the care model be?", [item("guideline-care", "Follow guideline-based preventive and symptom care", "steady"), item("coordinated-care", "Maintain a coordinated primary and specialist plan", "adaptive"), item("high-touch-team", "Use a high-touch multidisciplinary care team", "expansive")]),
      decision("measurement-level", "How much self-measurement should be used?", [item("minimal-signals", "Track only safety and function signals", "steady"), item("question-led", "Track bounded metrics for explicit questions", "adaptive"), item("continuous-sensing", "Use continuous sensing with strict interpretation limits", "expansive")])
    ]
  },
  {
    id: "electronic-music-artistry", title: "Become a distinctive electronic music artist with a durable body of work", horizon: 10, budget: 180_000,
    outcome: "A recognizable artistic voice, technical fluency, finished catalog, live or communal practice, and sustainable creative rhythm exist independently of short-term attention metrics.",
    values: ["craft", "originality", "play", "completion", "connection"],
    conditions: [["rhythmic, harmonic, arrangement, and sound-design fluency", "skill"], ["a repeatable finishing practice", "creative process"], ["a coherent released catalog", "art"], ["a meaningful listener and peer community", "community"], ["a live, DJ, or studio performance language", "performance"]],
    traits: ["playful", "patient with craft", "decisive enough to finish", "open to critique", "protective of artistic truth"],
    supports: [["a reliable studio and template", "environmental", "developing"], ["protected weekly creation time", "system", "unknown"], ["hearing-safe monitoring and breaks", "health", "established"], ["feedback peers and mentors", "relational", "absent"], ["a reference and sample organization system", "system", "developing"], ["performance equipment fluency", "skill", "unknown"], ["release and rights administration", "system", "absent"], ["financial room for tools, learning, and releases", "financial", "developing"]],
    protected: [["hearing and physical health", "Listening levels, fatigue, or repetitive strain exceed the safety plan"], ["intrinsic creative motivation", "External metrics repeatedly determine what may be created"], ["financial stability", "Music spending breaches the approved creative budget"]],
    tensions: [["learning and finishing", "study", "completed work", "Every study cycle must feed a bounded finished artifact"], ["originality and reference", "personal voice", "genre fluency", "Analyze mechanisms, then transform rather than imitate surfaces"], ["privacy and audience", "protected experimentation", "public release", "Keep an unpublished lab and a deliberate release lane"], ["precision and play", "craft", "spontaneity", "Separate generative and editorial sessions"]],
    decisions: [
      decision("creative-focus", "Which creative center should organize the first catalog?", [item("studio-tracks", "Center finished studio tracks and EPs", "steady"), item("hybrid-catalog", "Combine tracks, live jams, and DJ edits", "adaptive"), item("audiovisual-world", "Build an expansive audiovisual performance world", "expansive")]),
      decision("learning-route", "How should deep skill acquisition happen?", [item("self-curriculum", "Use a structured self-directed curriculum", "steady"), item("mentor-projects", "Combine projects with periodic expert mentorship", "adaptive"), item("immersive-program", "Enter an intensive collaborative or formal program", "expansive")]),
      decision("release-model", "How should work reach listeners?", [item("self-release", "Self-release a small deliberate catalog", "steady"), item("mixed-release", "Mix self-release with selected label relationships", "adaptive"), item("campaign-system", "Build a full release, content, and collaboration campaign system", "expansive")]),
      decision("performance-language", "Which performance language should be developed?", [item("dj-first", "Develop DJ programming and transitions first", "steady"), item("hybrid-live", "Build a hybrid DJ and live hardware set", "adaptive"), item("full-live-show", "Develop a full original live performance", "expansive")])
    ]
  },
  {
    id: "values-aligned-business-ecosystem", title: "Build a values-aligned business ecosystem that can outlast the founder", horizon: 12, budget: 900_000,
    outcome: "A profitable, useful, ethically governed business creates durable customer value, good work, owner freedom, and succession options without requiring chronic founder heroics.",
    values: ["usefulness", "fairness", "craft", "autonomy", "durability"],
    conditions: [["a validated valuable market problem", "market"], ["repeatable ethical customer acquisition", "sales"], ["profitable and resilient delivery", "operations"], ["a healthy team and decision system", "organization"], ["founder-optional knowledge, ownership, and succession", "governance"]],
    traits: ["customer-honest", "financially disciplined", "decisive under uncertainty", "delegating", "repair-oriented as a leader"],
    supports: [["customer evidence and feedback system", "system", "developing"], ["reliable financial controls", "financial", "unknown"], ["repeatable sales and delivery processes", "system", "absent"], ["trusted legal and tax support", "relational", "unknown"], ["a sustainable founder work pattern", "health", "developing"], ["a strong hiring and contractor network", "relational", "absent"], ["secure technology and data operations", "system", "developing"], ["governance and succession documentation", "system", "absent"]],
    protected: [["customer and public trust", "Claims, privacy, quality, or service failures exceed the repair threshold"], ["team dignity and legal compliance", "Growth depends on unsafe, discriminatory, coercive, or unlawful labor"], ["founder health and solvency", "Runway or recovery falls below its protected floor"]],
    tensions: [["growth and quality", "scale", "craft", "Capacity and acceptance quality gates dominate optional volume"], ["automation and relationship", "efficiency", "human trust", "Automate repeatable mechanics while preserving accountable human decisions"], ["control and delegation", "founder judgment", "distributed ownership", "Delegate with explicit outcomes, authority, evidence, and review"], ["profit and stakeholder value", "owner return", "fair exchange", "Use a published hierarchy of protected stakeholder floors"]],
    decisions: [
      decision("offer-architecture", "Which offer architecture should lead?", [item("focused-service", "Lead with one high-trust focused service", "steady"), item("service-product", "Combine service delivery with reusable products", "adaptive"), item("platform-portfolio", "Build a multi-offer platform and portfolio", "expansive")]),
      decision("growth-model", "How should growth be funded and paced?", [item("profit-funded", "Grow from customer-funded profit", "steady"), item("staged-capital", "Use staged outside capital only after evidence gates", "adaptive"), item("venture-scale", "Pursue rapid capital-backed category scale", "expansive")]),
      decision("team-model", "Which organization model should be tested?", [item("small-expert", "Remain a small expert owner-led team", "steady"), item("networked-teams", "Use accountable networked teams and partners", "adaptive"), item("multi-layer-org", "Build a multi-layer operating organization", "expansive")]),
      decision("succession-model", "How should founder independence be created?", [item("documented-operator", "Document operations and train a lead operator", "steady"), item("shared-ownership", "Develop shared leadership and selected ownership", "adaptive"), item("institutional-governance", "Build formal governance, board, and succession pathways", "expansive")])
    ]
  },
  {
    id: "enduring-community-institution", title: "Build an enduring local community and third-place institution", horizon: 15, budget: 1_500_000,
    outcome: "A welcoming, financially viable, safely operated institution creates repeated belonging, mutual care, healthy ritual, and local cultural value beyond any one founder or trend.",
    values: ["belonging", "hospitality", "safety", "reciprocity", "local stewardship"],
    conditions: [["members form real repeated relationships", "community"], ["operations are safe and financially viable", "operations"], ["staff work is humane and developable", "organization"], ["the institution contributes to its neighborhood", "civic"], ["governance survives founder absence", "governance"]],
    traits: ["welcoming", "boundary-clear", "service-minded", "conflict-capable", "institutionally patient"],
    supports: [["a safe accessible physical space", "environmental", "developing"], ["stable recurring revenue", "financial", "developing"], ["trained staff and coverage depth", "relational", "unknown"], ["maintenance and safety systems", "system", "developing"], ["member feedback and conduct process", "system", "absent"], ["neighborhood and partner relationships", "relational", "unknown"], ["programming and ritual capability", "skill", "developing"], ["governance and succession structure", "system", "absent"]],
    protected: [["member and worker safety", "A facility, conduct, health, or staffing risk exceeds approved controls"], ["financial solvency", "Cash, debt, or deferred maintenance breaches the operating floor"], ["inclusive dignity", "Belonging for one group depends on exclusion, harassment, or exploitation of another"]],
    tensions: [["openness and safety", "broad welcome", "clear boundaries", "Publish conduct floors and use proportionate accountable enforcement"], ["community and commerce", "belonging", "revenue", "Charge transparently and protect access without hiding costs"], ["founder vision and member ownership", "coherence", "participation", "Delegate bounded decisions with explicit purpose and review"], ["growth and intimacy", "reach", "relationship depth", "Scale in cells and preserve repeated small-group contact"]],
    decisions: [
      decision("membership-model", "Which membership model should anchor the institution?", [item("simple-membership", "Use one understandable recurring membership", "steady"), item("tiered-access", "Use transparent tiers with access protections", "adaptive"), item("multi-program", "Build memberships, programs, events, and partner access", "expansive")]),
      decision("facility-path", "How should the physical home evolve?", [item("optimize-current", "Optimize and maintain the current facility", "steady"), item("staged-expansion", "Expand through reversible staged additions", "adaptive"), item("purpose-built", "Develop a larger purpose-built community facility", "expansive")]),
      decision("governance-path", "How should authority broaden?", [item("founder-charter", "Use a founder charter with explicit delegated roles", "steady"), item("member-advisory", "Add staff and member advisory governance", "adaptive"), item("community-ownership", "Develop cooperative or community ownership", "expansive")]),
      decision("programming-path", "What programming density should be sustained?", [item("core-rituals", "Protect a few repeated core rituals", "steady"), item("seasonal-calendar", "Run a balanced seasonal program calendar", "adaptive"), item("cultural-platform", "Operate a broad local cultural and wellness platform", "expansive")])
    ]
  },
  {
    id: "adaptable-home-base", title: "Create a beautiful, resilient, and adaptable home base", horizon: 10, budget: 750_000,
    outcome: "A home supports rest, work, relationships, creativity, changing bodies and roles, climate and utility disruptions, financial resilience, and genuine attachment to place.",
    values: ["beauty", "stability", "adaptability", "hospitality", "resilience"],
    conditions: [["daily life is restorative and low-friction", "home"], ["space supports solitude, work, making, and gathering", "environment"], ["housing cost remains safe", "finance"], ["the home adapts to aging and role changes", "accessibility"], ["systems tolerate plausible climate and utility disruptions", "resilience"]],
    traits: ["attentive to place", "maintenance-minded", "hospitable", "financially grounded", "able to let possessions go"],
    supports: [["a location aligned with community and work", "environmental", "unknown"], ["safe housing finance", "financial", "developing"], ["repair and maintenance competence", "skill", "developing"], ["a decluttered possession system", "system", "absent"], ["trusted trades and professional advice", "relational", "unknown"], ["accessibility and future-use design", "environmental", "absent"], ["energy, water, and emergency resilience", "system", "unknown"], ["neighborhood relationships", "relational", "developing"]],
    protected: [["housing solvency", "Total housing commitments exceed the approved stress-tested floor"], ["health and safety", "Air, structure, fire, water, electrical, or accessibility risk is unresolved"], ["relationship and location agency", "A housing choice traps affected people without consent or exit options"]],
    tensions: [["roots and mobility", "attachment", "optionality", "Use phased commitments and preserve a funded exit path"], ["beauty and maintenance", "aesthetic ambition", "operating burden", "Accept only beauty whose lifecycle care fits capacity"], ["privacy and hospitality", "retreat", "gathering", "Use spatial zones and explicit invitations"], ["customization and resale", "personal fit", "future flexibility", "Prioritize reversible layers over structural lock-in"]],
    decisions: [
      decision("tenure-path", "Which tenure path should be tested?", [item("rent-well", "Rent deliberately and invest in reversible fit", "steady"), item("buy-adapt", "Buy an adaptable existing home", "adaptive"), item("build-custom", "Build or deeply renovate a custom home", "expansive")]),
      decision("location-path", "How should location be chosen?", [item("current-community", "Deepen the current community and commute pattern", "steady"), item("regional-search", "Run a multi-season regional search", "adaptive"), item("relocate-redesign", "Relocate around a new whole-life design", "expansive")]),
      decision("space-program", "How much spatial capability is justified?", [item("compact-flex", "Use a compact flexible home", "steady"), item("zoned-home", "Create distinct rest, work, making, and guest zones", "adaptive"), item("home-campus", "Develop a multi-building or shared home campus", "expansive")]),
      decision("resilience-level", "What resilience level should the home reach?", [item("prepared-baseline", "Meet a practical emergency-preparedness baseline", "steady"), item("redundant-systems", "Add selected energy, water, and communications redundancy", "adaptive"), item("high-autonomy", "Build high-autonomy household infrastructure", "expansive")])
    ]
  },
  {
    id: "wise-high-trust-leadership", title: "Become a wise, high-trust leader who grows other people", horizon: 10, budget: 160_000,
    outcome: "The person can hold purpose, truth, conflict, uncertainty, authority, care, and accountability while building teams that make sound decisions without dependence on charisma or control.",
    values: ["truth", "service", "courage", "fairness", "development"],
    conditions: [["decisions have clear purpose, authority, and evidence", "leadership"], ["people can disagree and surface risk safely", "culture"], ["expectations and accountability are fair", "management"], ["others gain judgment and ownership", "development"], ["leadership remains ethical under pressure", "character"]],
    traits: ["truth-seeking", "courageous in conflict", "humble about limits", "developmental", "consistent under pressure"],
    supports: [["regular candid feedback", "relational", "unknown"], ["a leadership practice arena", "environmental", "established"], ["coaching or mentorship", "relational", "absent"], ["decision and delegation tools", "system", "developing"], ["conflict and facilitation skill", "skill", "developing"], ["recovery outside the leadership role", "health", "unknown"], ["ethical escalation and whistleblowing paths", "system", "absent"], ["a peer community of responsible leaders", "relational", "unknown"]],
    protected: [["dignity and non-retaliation", "A person is punished for good-faith truth, identity, or boundaries"], ["ethical and legal conduct", "Pressure invites concealment, discrimination, unsafe action, or misuse of authority"], ["leader and team health", "Performance repeatedly depends on chronic overload"]],
    tensions: [["care and accountability", "empathy", "standards", "Name impact and expectations while preserving dignity and due process"], ["speed and participation", "decisiveness", "voice", "Match participation to reversibility, expertise, and affectedness"], ["confidence and humility", "direction", "uncertainty", "State the decision, evidence, uncertainty, and revision trigger together"], ["loyalty and truth", "belonging", "candor", "Truth and protected stakeholder floors dominate personal loyalty"]],
    decisions: [
      decision("practice-arena", "Where should leadership capability be developed?", [item("current-role", "Deepen leadership in the current role", "steady"), item("cross-context", "Lead across work, community, and project contexts", "adaptive"), item("institution-builder", "Build and lead a larger institution", "expansive")]),
      decision("development-route", "What development support should be used?", [item("reflection-feedback", "Use structured reflection and direct feedback", "steady"), item("coach-cohort", "Combine coaching with a peer cohort", "adaptive"), item("immersive-fellowship", "Pursue an immersive leadership fellowship or program", "expansive")]),
      decision("authority-model", "How should authority be exercised?", [item("clear-delegation", "Use clear individual decision ownership", "steady"), item("advice-process", "Use an advice process with explicit final authority", "adaptive"), item("distributed-governance", "Develop distributed governance and shared authority", "expansive")]),
      decision("feedback-system", "How much feedback infrastructure is useful?", [item("direct-cadence", "Maintain a simple direct feedback cadence", "steady"), item("multi-source", "Use periodic multi-source feedback and coaching", "adaptive"), item("culture-system", "Build an organization-wide learning and feedback system", "expansive")])
    ]
  },
  {
    id: "emotional-resilience-and-self-knowledge", title: "Develop emotional resilience, self-knowledge, and trustworthy self-direction", horizon: 8, budget: 120_000,
    outcome: "The person can recognize emotion and need, tolerate discomfort, repair after setbacks, choose values-aligned action, seek help, and revise self-understanding without suppressing feeling or turning growth into self-surveillance.",
    values: ["self-honesty", "compassion", "agency", "courage", "integration"],
    conditions: [["emotions can be named and tolerated", "inner life"], ["setbacks lead to repair rather than collapse or denial", "resilience"], ["boundaries and needs can be communicated", "relationships"], ["choices reflect values more often than avoidance", "agency"], ["support is sought before crisis escalation", "care"]],
    traits: ["self-compassionate", "emotionally literate", "boundary-capable", "willing to seek help", "able to act with discomfort"],
    supports: [["safe professional or peer support", "relational", "unknown"], ["private reflection time and tools", "environmental", "developing"], ["sleep and physical regulation", "health", "developing"], ["relationships that permit honesty", "relational", "established"], ["a crisis and escalation plan", "system", "absent"], ["skills for grounding and repair", "skill", "developing"], ["manageable role and information load", "environmental", "unknown"], ["a non-shaming learning framework", "system", "absent"]],
    protected: [["mental-health safety", "Distress, self-harm risk, mania, psychosis, trauma symptoms, or functional loss requires qualified care"], ["privacy and dignity", "Reflection records become coercive, exposed, or used as proof of moral worth"], ["freedom from endless self-optimization", "Growth practices consume life or reinforce shame"]],
    tensions: [["acceptance and change", "self-compassion", "development", "Accept present reality before choosing one bounded change"], ["privacy and support", "personal interiority", "being known", "Share proportionately with consent and clear purpose"], ["feeling and action", "emotional truth", "responsibility", "Allow feeling while preserving behavioral safety and repair"], ["self-reliance and help", "agency", "support", "Escalate earlier when predefined safety or function signals appear"]],
    decisions: [
      decision("support-route", "Which support route should anchor the next phase?", [item("self-peer", "Use structured self-practice and trusted peers", "steady"), item("periodic-therapy", "Use periodic qualified therapy with daily practice", "adaptive"), item("intensive-team", "Use an intensive multidisciplinary support program", "expansive")]),
      decision("reflection-mode", "How should self-observation work?", [item("brief-journal", "Use a brief non-quantified reflection journal", "steady"), item("pattern-review", "Use bounded pattern reviews tied to decisions", "adaptive"), item("multi-modal", "Combine writing, somatic work, creative practice, and guided review", "expansive")]),
      decision("challenge-route", "How should discomfort tolerance grow?", [item("daily-small", "Use small daily values-aligned exposures", "steady"), item("graded-projects", "Use graded real projects with recovery", "adaptive"), item("immersive-challenge", "Use supervised immersive challenges", "expansive")]),
      decision("community-depth", "How much communal practice is useful?", [item("trusted-few", "Practice honesty with a trusted few", "steady"), item("facilitated-group", "Join a facilitated growth or support group", "adaptive"), item("community-role", "Develop a sustained peer-support or facilitation role", "expansive")])
    ]
  },
  {
    id: "deep-friendship-and-chosen-community", title: "Build deep friendships and a dependable chosen community", horizon: 10, budget: 100_000,
    outcome: "A diverse network of reciprocal relationships provides joy, truth, practical support, shared history, and room for change without making one person or social scene carry every need.",
    values: ["reciprocity", "joy", "candor", "loyalty", "plurality"],
    conditions: [["several friendships have regular meaningful contact", "relationships"], ["people can ask for and offer practical help", "mutual aid"], ["shared rituals and memories accumulate", "community"], ["conflict and distance can be repaired", "relationships"], ["the network includes difference without tokenization", "community"]],
    traits: ["initiating", "attentive", "reciprocal", "repair-capable", "welcoming across difference"],
    supports: [["recurring social time", "system", "unknown"], ["welcoming gathering spaces", "environmental", "developing"], ["communication and contact memory", "system", "absent"], ["shared activities and rituals", "relational", "developing"], ["transportation and geographic access", "environmental", "unknown"], ["emotional and practical mutual-aid skill", "skill", "developing"], ["boundaries against overcommitment", "health", "absent"], ["bridges across social circles", "relational", "unknown"]],
    protected: [["consent and privacy", "Care, disclosure, photos, or invitations disregard another person's boundaries"], ["reciprocity without scorekeeping", "One-way dependence persists without conversation or capacity review"], ["individual recovery and family obligations", "Social commitments repeatedly displace protected health or care floors"]],
    tensions: [["depth and breadth", "intimacy", "network resilience", "Protect a few deep ties while maintaining lighter bridges"], ["spontaneity and consistency", "openness", "reliable contact", "Keep recurring anchors with room for unplanned connection"], ["care and boundaries", "availability", "capacity", "Offer explicit amounts and renegotiate before resentment"], ["similarity and difference", "ease", "learning", "Build around mutual respect and shared practice, not forced sameness"]],
    decisions: [
      decision("network-shape", "Which network shape should be cultivated first?", [item("deep-few", "Deepen a small set of existing friendships", "steady"), item("core-and-bridges", "Build a core plus several social bridges", "adaptive"), item("community-weave", "Actively weave a broad interdependent community", "expansive")]),
      decision("gathering-rhythm", "What gathering rhythm should anchor connection?", [item("small-recurring", "Host or join small recurring gatherings", "steady"), item("mixed-calendar", "Mix intimate rituals with seasonal larger events", "adaptive"), item("community-program", "Build a full community gathering program", "expansive")]),
      decision("communication-system", "How much relationship coordination is useful?", [item("simple-reminders", "Use simple reminders and direct invitations", "steady"), item("relationship-cadence", "Use a private cadence and shared planning system", "adaptive"), item("community-platform", "Operate a member directory, calendar, and mutual-aid platform", "expansive")]),
      decision("mutual-aid-depth", "How formal should mutual aid become?", [item("explicit-offers", "Normalize explicit offers and requests among friends", "steady"), item("shared-pools", "Create small shared care, ride, meal, or emergency pools", "adaptive"), item("durable-network", "Build a durable community care network", "expansive")])
    ]
  },
  {
    id: "world-class-agent-systems-builder", title: "Become a world-class builder of trustworthy AI and agent systems", horizon: 8, budget: 220_000,
    outcome: "The person can design, implement, evaluate, explain, and operate useful agent systems with deep software judgment, empirical rigor, humane interfaces, and clear safety and epistemic boundaries.",
    values: ["truthfulness", "craft", "usefulness", "openness", "human agency"],
    conditions: [["deep systems and software engineering fluency", "skill"], ["a portfolio of working consequential artifacts", "work"], ["credible evaluation and research judgment", "research"], ["trusted peer and user relationships", "community"], ["a sustainable learning and building practice", "daily life"]],
    traits: ["empirically skeptical", "relentless about usability", "precise with claims", "generous with knowledge", "comfortable revising architecture"],
    supports: [["strong compute and development environment", "environmental", "developing"], ["access to real user problems", "relational", "established"], ["evaluation datasets and harnesses", "system", "unknown"], ["expert peers and reviewers", "relational", "absent"], ["protected deep-work and study time", "system", "unknown"], ["security and privacy practice", "skill", "developing"], ["public writing and demonstration channels", "system", "absent"], ["financial runway for ambitious projects", "financial", "developing"]],
    protected: [["user privacy and control", "A system transfers, infers, or mutates beyond informed scope"], ["epistemic honesty", "A benchmark, model, or interface overstates capability or certainty"], ["sustainable cognition and health", "Progress repeatedly depends on sleep loss or unbounded work"]],
    tensions: [["speed and rigor", "iteration", "correctness", "Use fast reversible prototypes before consequential deployment gates"], ["general systems and domain depth", "platform", "specific expertise", "Build shared infrastructure through real domain constraints"], ["automation and human agency", "autonomy", "control", "Automate mechanics while preserving inspectable consent and decision authority"], ["competition and open learning", "advantage", "field progress", "Share generalizable safety and learning while protecting legitimate private obligations"]],
    decisions: [
      decision("technical-depth", "Which technical depth should anchor mastery?", [item("product-systems", "Master reliable product and workflow agents", "steady"), item("full-stack-agents", "Span product, evaluation, orchestration, and infrastructure", "adaptive"), item("new-architecture", "Pursue novel agent architectures and research systems", "expansive")]),
      decision("learning-context", "Where should learning happen?", [item("independent-builds", "Learn through independent shipped systems", "steady"), item("team-and-research", "Combine production teams with research collaborations", "adaptive"), item("lab-or-company", "Build or join a dedicated frontier lab or company", "expansive")]),
      decision("public-contribution", "How should credibility and contribution become visible?", [item("case-studies", "Publish rigorous case studies and tools", "steady"), item("open-platform", "Maintain open tooling, benchmarks, and writing", "adaptive"), item("field-institution", "Create a major platform, lab, or field institution", "expansive")]),
      decision("domain-strategy", "How broad should domain application be?", [item("one-domain", "Develop deep credibility in one consequential domain", "steady"), item("domain-family", "Work across a related family of domains", "adaptive"), item("general-infrastructure", "Build general infrastructure used across many domains", "expansive")])
    ]
  },
  {
    id: "lasting-body-of-writing", title: "Publish a lasting body of writing and useful ideas", horizon: 12, budget: 140_000,
    outcome: "A coherent body of carefully researched, clearly expressed work helps real readers think or act better and remains findable, revisable, and intellectually honest beyond an attention cycle.",
    values: ["clarity", "truth", "depth", "generosity", "independence"],
    conditions: [["a reliable research and note practice", "research"], ["a distinctive set of questions and ideas", "intellectual life"], ["a finished catalog across short and long forms", "writing"], ["trusted editorial feedback", "relationships"], ["durable publishing, rights, and archive systems", "operations"]],
    traits: ["intellectually honest", "observant", "patient with revision", "clear without flattening", "willing to publish"],
    supports: [["protected reading and writing time", "system", "unknown"], ["a provenance-aware knowledge base", "system", "developing"], ["editors and critical readers", "relational", "absent"], ["research access and budget", "financial", "developing"], ["a calm writing environment", "environmental", "established"], ["publishing and audience channels", "system", "unknown"], ["rights and archive administration", "system", "absent"], ["communities connected to the subject", "relational", "developing"]],
    protected: [["accuracy and source integrity", "A claim lacks adequate evidence, provenance, or uncertainty language"], ["subject and reader dignity", "Writing exploits private people or manipulates readers"], ["creative and financial viability", "Publishing cadence destroys health, income, or the quality floor"]],
    tensions: [["depth and cadence", "research", "publication", "Use different lanes for timely notes and durable work"], ["clarity and complexity", "accessibility", "nuance", "State the simple model and its limits together"], ["independence and audience", "personal questions", "reader usefulness", "Choose questions independently and test explanations with readers"], ["privacy and candor", "truthful experience", "protected lives", "Change or omit identifying details unless consent and relevance justify them"]],
    decisions: [
      decision("primary-form", "Which form should anchor the body of work?", [item("essays", "Build a rigorous essay and field-note practice", "steady"), item("book-essays", "Combine essays with one long-form book project", "adaptive"), item("multi-format", "Build books, essays, audio, and interactive work", "expansive")]),
      decision("publishing-path", "How should the work be published?", [item("owned-channel", "Publish primarily through an owned channel", "steady"), item("hybrid-publishing", "Combine owned channels with selected publications", "adaptive"), item("publishing-venture", "Build a publication, imprint, or media venture", "expansive")]),
      decision("research-model", "How deep should original research go?", [item("synthesis", "Focus on careful synthesis and lived observation", "steady"), item("field-research", "Add interviews, datasets, and field research", "adaptive"), item("research-program", "Build a sustained collaborative research program", "expansive")]),
      decision("audience-relationship", "How should reader relationships develop?", [item("quiet-readership", "Cultivate a small thoughtful readership", "steady"), item("learning-community", "Build a reciprocal reader learning community", "adaptive"), item("public-platform", "Build a broad public ideas platform", "expansive")])
    ]
  },
  {
    id: "adventure-rich-integrated-life", title: "Build an adventure-rich life integrated with home, work, and relationships", horizon: 10, budget: 350_000,
    outcome: "Exploration, travel, nature, cultural learning, and challenge recur throughout life without depending on escapism, financial fragility, ignored care obligations, or permanent exhaustion.",
    values: ["wonder", "aliveness", "respect", "freedom", "return"],
    conditions: [["meaningful adventures occur every year", "experience"], ["home and relationships remain dependable", "relationships"], ["work and finances tolerate planned absence", "work"], ["physical and logistical capability supports travel", "health"], ["travel contributes respectfully to places and learning", "ethics"]],
    traits: ["curious", "prepared", "comfortable with uncertainty", "respectful guest", "able to return and integrate"],
    supports: [["portable or absence-tolerant income", "financial", "unknown"], ["travel health and emergency readiness", "health", "developing"], ["a dependable home-base system", "environmental", "established"], ["care and relationship coordination", "relational", "unknown"], ["language and cross-cultural learning", "skill", "developing"], ["lightweight gear and document systems", "system", "developing"], ["trusted travel companions and local ties", "relational", "absent"], ["recovery time after demanding travel", "health", "unknown"]],
    protected: [["health and physical safety", "Conditions exceed training, medical, weather, political, or emergency limits"], ["financial and work stability", "Travel breaches runway, contractual, or recovery floors"], ["care, consent, and local respect", "Adventure depends on abandoned obligations, coerced companions, or disrespectful conduct"]],
    tensions: [["roots and movement", "home belonging", "exploration", "Keep a dependable return system and test travel seasons"], ["spontaneity and preparation", "discovery", "safety", "Protect a minimum readiness floor and leave the rest open"], ["ambition and recovery", "challenge", "integration", "Schedule decompression and learning before the next major trip"], ["tourism and reciprocity", "personal experience", "place impact", "Favor slower learning, local consent, and transparent economic impact"]],
    decisions: [
      decision("base-model", "Which home-base model should support adventure?", [item("single-base", "Keep one stable home base", "steady"), item("seasonal-base", "Use a stable base with recurring travel seasons", "adaptive"), item("multi-base", "Develop a multi-base or semi-nomadic life", "expansive")]),
      decision("adventure-rhythm", "What adventure rhythm is sustainable?", [item("annual-anchor", "Plan one major annual adventure plus local exploration", "steady"), item("seasonal-cycle", "Use several seasonal adventures and one major expedition", "adaptive"), item("expedition-life", "Organize life around repeated long expeditions", "expansive")]),
      decision("work-model", "Which work model should make absence possible?", [item("leave-designed", "Use employment or contracts with designed leave", "steady"), item("portable-hybrid", "Combine portable work with planned offline blocks", "adaptive"), item("asset-supported", "Build asset or business support for long absences", "expansive")]),
      decision("companionship-model", "How should companionship work?", [item("small-trusted", "Travel mostly with a small trusted circle", "steady"), item("mixed-companions", "Mix solo, partner, friend, and group travel", "adaptive"), item("adventure-community", "Build a broad adventure and expedition community", "expansive")])
    ]
  },
  {
    id: "intergenerational-care-resilience", title: "Build an intergenerational care system for aging, illness, and family change", horizon: 15, budget: 800_000,
    outcome: "Family members can face aging, disability, illness, death, and care transitions with dignity, informed consent, financial and legal preparation, distributed labor, and support for caregivers.",
    values: ["dignity", "care", "consent", "fairness", "preparedness"],
    conditions: [["care preferences and authority are documented", "care"], ["financial and legal readiness is current", "planning"], ["care labor and communication are distributed", "relationships"], ["housing and services can adapt to changing needs", "environment"], ["caregivers retain health, livelihood, and identity", "health"]],
    traits: ["tender and direct", "prepared to discuss mortality", "fair about invisible labor", "able to ask for help", "respectful of autonomy"],
    supports: [["current care and medical information", "system", "unknown"], ["qualified legal and financial advice", "relational", "absent"], ["family communication and decision process", "system", "unknown"], ["caregiving skill and respite access", "skill", "absent"], ["adaptable housing options", "environmental", "unknown"], ["insurance and care funding", "financial", "developing"], ["local service and professional network", "relational", "absent"], ["grief and caregiver mental-health support", "health", "unknown"]],
    protected: [["care recipient autonomy and safety", "Capacity, consent, neglect, abuse, or medical safety becomes unclear"], ["caregiver health and livelihood", "Care labor repeatedly breaches health, income, or family floors"], ["legal and financial integrity", "Informal action conflicts with current authority, benefits, tax, or estate requirements"]],
    tensions: [["autonomy and safety", "self-direction", "protection", "Use least-restrictive support and qualified capacity review"], ["family care and professional care", "relationship", "expert service", "Assign work by competence, consent, and sustainable capacity"], ["privacy and coordination", "confidentiality", "shared information", "Share the minimum necessary under explicit authority"], ["equality and equity", "same contribution", "capacity-adjusted contribution", "Allocate labor and money transparently by capacity and impact"]],
    decisions: [
      decision("care-location", "Which care-location strategy should be prepared first?", [item("age-in-place", "Prioritize supported aging in place", "steady"), item("staged-options", "Prepare home, nearby, and community-care options", "adaptive"), item("shared-care-home", "Develop a shared or purpose-built care home", "expansive")]),
      decision("coordination-model", "Who should coordinate changing care?", [item("family-lead", "Use one family coordinator with explicit backup", "steady"), item("shared-coordination", "Use shared family coordination plus professional advice", "adaptive"), item("professional-team", "Engage a professional care-management team", "expansive")]),
      decision("funding-model", "How should long-term care capacity be funded?", [item("dedicated-reserve", "Build a dedicated reserve and benefits plan", "steady"), item("mixed-funding", "Combine reserves, insurance, benefits, and family agreements", "adaptive"), item("care-trust", "Build a substantial trust or pooled intergenerational care fund", "expansive")]),
      decision("family-governance", "How formal should family decision-making become?", [item("documented-conversations", "Use documented recurring family conversations", "steady"), item("family-council", "Create a family council with defined authority", "adaptive"), item("formal-governance", "Create formal fiduciary and family governance structures", "expansive")])
    ]
  },
  {
    id: "durable-civic-contribution", title: "Make a durable civic contribution to the local community", horizon: 15, budget: 400_000,
    outcome: "The person contributes sustained, accountable work to a locally defined public problem while building community capacity, respecting affected people, and avoiding saviorism or burnout.",
    values: ["democracy", "solidarity", "accountability", "place", "durability"],
    conditions: [["a specific public problem is understood with affected people", "civic"], ["work produces measurable local capacity or benefit", "impact"], ["affected people share authority", "governance"], ["coalitions survive disagreement and turnover", "community"], ["contribution remains sustainable and lawful", "operations"]],
    traits: ["listening before acting", "civically courageous", "coalition-minded", "accountable for impact", "patient with institutions"],
    supports: [["relationships with affected residents", "relational", "unknown"], ["local policy and history knowledge", "skill", "developing"], ["a legitimate organizational vehicle", "system", "absent"], ["public meeting and facilitation skill", "skill", "unknown"], ["legal and ethical guidance", "relational", "absent"], ["funding and volunteer capacity", "financial", "unknown"], ["data and outcome feedback", "system", "absent"], ["personal safety and burnout boundaries", "health", "developing"]],
    protected: [["affected-person dignity and authority", "Work speaks for people without consent or concentrates power away from them"], ["legal and physical safety", "Activity creates unreviewed legal, retaliation, harassment, or physical risk"], ["truth and public trust", "Claims, metrics, fundraising, or coalition communication become misleading"]],
    tensions: [["urgency and participation", "rapid action", "legitimacy", "Use emergency action only with explicit sunset and review"], ["inside and outside strategy", "institutional access", "independent pressure", "Maintain distinct roles and disclose conflicts"], ["focus and coalition breadth", "specific outcome", "wide alliance", "Unite around a bounded shared objective without erasing disagreement"], ["visibility and service", "public voice", "background work", "Choose visibility only when it advances the affected community's strategy"]],
    decisions: [
      decision("contribution-vehicle", "Which vehicle should carry the work?", [item("volunteer-role", "Take a durable role in an existing organization", "steady"), item("coalition-project", "Build a bounded cross-organization coalition project", "adaptive"), item("new-institution", "Create a new civic institution or initiative", "expansive")]),
      decision("public-role", "What public role should the person take?", [item("service-operator", "Contribute as a skilled service operator", "steady"), item("organizer-advisor", "Combine organizing, advising, and public explanation", "adaptive"), item("public-leader", "Take a visible elected, appointed, or movement leadership role", "expansive")]),
      decision("impact-model", "How should impact be pursued?", [item("direct-service", "Improve one direct local service", "steady"), item("service-policy", "Combine direct work with policy and systems change", "adaptive"), item("regional-change", "Build a regional model and policy coalition", "expansive")]),
      decision("governance-model", "How should accountability be structured?", [item("host-accountability", "Use the host organization's governance", "steady"), item("affected-advisory", "Create an affected-person advisory and review body", "adaptive"), item("shared-control", "Build formal shared control and participatory governance", "expansive")])
    ]
  },
  {
    id: "lifelong-learning-and-knowledge-synthesis", title: "Build a lifelong learning and knowledge-synthesis practice", horizon: 20, budget: 180_000,
    outcome: "The person can repeatedly enter unfamiliar domains, build sound mental models, retain provenance, test understanding through use, revise beliefs, and connect knowledge without accumulating an unusable archive.",
    values: ["curiosity", "truth", "integration", "application", "humility"],
    conditions: [["learning questions are chosen deliberately", "learning"], ["sources and notes retain provenance", "knowledge"], ["understanding is tested through explanation and action", "application"], ["belief revisions remain visible", "epistemics"], ["learning crosses domains without losing depth", "synthesis"]],
    traits: ["curious", "epistemically humble", "systematic", "willing to test understanding", "able to discard stale notes"],
    supports: [["protected reading and study time", "system", "unknown"], ["a provenance-aware knowledge system", "system", "developing"], ["access to books, courses, experts, and primary sources", "environmental", "established"], ["communities of inquiry", "relational", "unknown"], ["projects that require application", "environmental", "developing"], ["retrieval and review methods", "skill", "absent"], ["writing and teaching outlets", "system", "unknown"], ["attention and information boundaries", "health", "developing"]],
    protected: [["epistemic integrity", "A belief is recorded without source, uncertainty, or correction path"], ["attention and mental health", "Information intake repeatedly displaces sleep, action, or relationships"], ["privacy and intellectual consent", "Private material or another person's ideas are stored or shared without authority"]],
    tensions: [["breadth and depth", "many domains", "mastery", "Use seasonal focus with a small synthesis lane"], ["collection and use", "capture", "application", "Keep material only when it serves a question, project, or valued memory"], ["confidence and revision", "usable belief", "uncertainty", "Act on the best current model while preserving disconfirming evidence"], ["solo study and community", "independence", "challenge", "Alternate independent formation with expert and peer review"]],
    decisions: [
      decision("curriculum-shape", "How should learning topics be organized?", [item("question-led", "Use one question-led learning season at a time", "steady"), item("core-and-explore", "Maintain a deep core plus exploratory lanes", "adaptive"), item("polymath-program", "Run an ambitious multi-domain polymath program", "expansive")]),
      decision("knowledge-system", "How elaborate should the knowledge system be?", [item("simple-notes", "Use simple provenance-aware notes and search", "steady"), item("linked-system", "Use linked notes, claims, sources, and project views", "adaptive"), item("knowledge-platform", "Build a personal knowledge and synthesis platform", "expansive")]),
      decision("social-learning", "How should other people participate?", [item("trusted-readers", "Use a few trusted readers and experts", "steady"), item("study-cohorts", "Join or host recurring study cohorts", "adaptive"), item("learning-institute", "Build a broad learning community or institute", "expansive")]),
      decision("application-mode", "How should knowledge be tested?", [item("essays-projects", "Use small essays and practical projects", "steady"), item("teach-build", "Alternate teaching, building, and field tests", "adaptive"), item("research-program", "Run a sustained public research and application program", "expansive")])
    ]
  },
  {
    id: "sustainable-multi-decade-creative-practice", title: "Sustain a multi-decade creative practice across changing life seasons", horizon: 20, budget: 260_000,
    outcome: "Creative work remains alive, evolving, finished, and integrated through work, family, health, grief, aging, and opportunity changes without relying on one medium, market, or identity performance.",
    values: ["aliveness", "truth", "craft", "continuity", "reinvention"],
    conditions: [["creative contact occurs in every life season", "practice"], ["finished work accumulates without dominating life", "art"], ["methods evolve with changing bodies and roles", "adaptation"], ["trusted peers and audiences provide exchange", "community"], ["archives and rights preserve the work", "legacy"]],
    traits: ["playful", "protective of creative time", "able to finish", "open to reinvention", "non-dependent on applause"],
    supports: [["a minimum viable creative space", "environmental", "developing"], ["protected recurring creative time", "system", "unknown"], ["materials, tools, and archive", "system", "developing"], ["creative peers and collaborators", "relational", "unknown"], ["health-adaptive methods", "skill", "absent"], ["financial room for creative seasons", "financial", "developing"], ["release, exhibition, or sharing channels", "system", "unknown"], ["rights and succession stewardship", "system", "absent"]],
    protected: [["health and livelihood", "Creative intensity breaches recovery, care, or solvency floors"], ["private experimentation", "Every creative act becomes content, brand, or public evaluation"], ["relationships and consent", "Work exposes or exploits another person's life without authority"]],
    tensions: [["continuity and reinvention", "practice identity", "new forms", "Protect a recurring creative function while letting the medium change"], ["art and market", "intrinsic work", "audience and income", "Keep a protected noncommercial lane and price commercial work honestly"], ["solitude and collaboration", "individual voice", "exchange", "Use separate solo and collaborative seasons"], ["archive and letting go", "preservation", "space and movement", "Curate by meaning and provenance rather than retaining everything"]],
    decisions: [
      decision("portfolio-shape", "How many creative media should be active?", [item("one-core", "Protect one core medium and small experiments", "steady"), item("seasonal-portfolio", "Rotate a portfolio of related media by season", "adaptive"), item("transmedia-world", "Build a broad transmedia creative world", "expansive")]),
      decision("time-model", "How should creative time be protected?", [item("weekly-floor", "Maintain a small non-negotiable weekly floor", "steady"), item("floor-and-retreats", "Combine a weekly floor with recurring retreats", "adaptive"), item("creative-seasons", "Design extended creative sabbaticals or seasons", "expansive")]),
      decision("economic-model", "How should money relate to the practice?", [item("independent-funding", "Fund art from other work and keep market pressure low", "steady"), item("mixed-income", "Mix independent funding, sales, commissions, and grants", "adaptive"), item("creative-enterprise", "Build a full creative enterprise and team", "expansive")]),
      decision("collaboration-model", "How social should creation become?", [item("trusted-peers", "Create solo with trusted peer exchange", "steady"), item("project-collaborators", "Build recurring project collaborations", "adaptive"), item("creative-collective", "Build a durable creative collective or studio", "expansive")])
    ]
  },
  {
    id: "lifelong-physical-capability-and-adventure", title: "Build lifelong physical capability for demanding outdoor adventure", horizon: 15, budget: 220_000,
    outcome: "Strength, endurance, mobility, balance, skill, judgment, and recovery support meaningful outdoor challenges across aging while safety, joy, and long-term function dominate performance identity.",
    values: ["capability", "wonder", "safety", "discipline", "longevity"],
    conditions: [["general strength and aerobic capacity remain robust", "fitness"], ["movement skill supports chosen outdoor disciplines", "skill"], ["injury risk and recovery are managed", "health"], ["weather, terrain, navigation, and emergency judgment are practiced", "safety"], ["adventures remain joyful and socially connected", "experience"]],
    traits: ["disciplined", "humble before conditions", "calm under pressure", "willing to turn back", "patient with recovery"],
    supports: [["safe progressive training plan", "system", "unknown"], ["qualified medical and coaching review", "relational", "unknown"], ["access to terrain and facilities", "environmental", "established"], ["reliable gear and maintenance", "system", "developing"], ["trained partners and communication", "relational", "absent"], ["recovery time, sleep, and nutrition", "health", "developing"], ["navigation and emergency competence", "skill", "unknown"], ["budget and leave for major objectives", "financial", "developing"]],
    protected: [["medical and injury safety", "Pain, symptoms, clinician guidance, or recovery data crosses the stop threshold"], ["objective-condition safety", "Weather, terrain, fire, avalanche, water, altitude, or team conditions exceed competence"], ["identity beyond performance", "Self-worth or belonging becomes contingent on completion or intensity"]],
    tensions: [["ambition and longevity", "difficult objectives", "future function", "Long-term function and recovery dominate optional summit or pace goals"], ["training and life", "adaptation", "relationships and work", "Use a minimum effective dose and seasonal load budgets"], ["self-reliance and team safety", "competence", "interdependence", "Carry personal competence and use explicit team checks"], ["commitment and turning back", "goal pursuit", "conditions", "Predeclare objective turnaround and health rules"]],
    decisions: [
      decision("discipline-focus", "Which physical disciplines should anchor training?", [item("general-outdoors", "Build general hiking, carrying, and movement capability", "steady"), item("multi-discipline", "Combine endurance, strength, climbing, and seasonal skills", "adaptive"), item("expedition-specialist", "Pursue demanding expedition or competition specialties", "expansive")]),
      decision("training-model", "How should training be guided?", [item("self-program", "Use a conservative evidence-based self-program", "steady"), item("periodic-coaching", "Use periodic coaching, testing, and adaptation", "adaptive"), item("performance-team", "Use an integrated coaching, clinical, and recovery team", "expansive")]),
      decision("objective-rhythm", "What objective rhythm is sustainable?", [item("annual-objective", "Choose one major annual objective", "steady"), item("seasonal-objectives", "Use several seasonal objectives and recovery blocks", "adaptive"), item("expedition-calendar", "Build a multi-year expedition and event calendar", "expansive")]),
      decision("community-model", "How should partners and community participate?", [item("trusted-partners", "Train and travel with a small trusted group", "steady"), item("clubs-and-guides", "Use clubs, guides, and rotating skilled partners", "adaptive"), item("adventure-team", "Build a dedicated adventure and expedition team", "expansive")])
    ]
  },
  {
    id: "intergenerational-legacy-and-archive", title: "Create an intergenerational legacy, archive, and stewardship system", horizon: 20, budget: 500_000,
    outcome: "Important knowledge, stories, creative work, assets, responsibilities, access, and values can be understood and stewarded after incapacity or death without burdening others with preventable confusion or unsafe access.",
    values: ["care", "truth", "continuity", "privacy", "stewardship"],
    conditions: [["legal and financial intent is current and executable", "estate"], ["digital and physical assets have provenance and custody", "archive"], ["important stories and knowledge are understandable", "legacy"], ["stewards know their roles and can decline", "governance"], ["privacy, access, retention, and deletion are explicit", "security"]],
    traits: ["future-considerate", "orderly without hoarding", "truthful about mortality", "privacy-conscious", "generous with context"],
    supports: [["qualified estate and tax advice", "relational", "unknown"], ["complete asset and obligation inventory", "system", "absent"], ["verified backup and recovery", "system", "developing"], ["archive formats and metadata", "skill", "unknown"], ["willing and capable stewards", "relational", "unknown"], ["secure credential and key custody", "system", "absent"], ["recorded stories and explanatory context", "system", "developing"], ["funding for long-term stewardship", "financial", "unknown"]],
    protected: [["privacy and security", "Archive or credential access exceeds the least-authority plan"], ["legal and fiduciary validity", "Documents, titles, beneficiaries, tax treatment, or authorities are stale or contradictory"], ["steward consent and burden", "A role is assigned without informed willingness, resources, or exit"]],
    tensions: [["preservation and privacy", "future access", "confidentiality", "Use tiered access, time bounds, and explicit deletion rules"], ["completeness and usability", "everything retained", "clear inheritance", "Curate for meaning, authority, and recoverability"], ["control and steward agency", "intent", "future judgment", "State principles, powers, boundaries, and revision authority"], ["family harmony and truth", "comfort", "accurate history", "Preserve evidence and context without weaponizing disclosure"]],
    decisions: [
      decision("archive-scope", "What archive scope should be preserved?", [item("essential-record", "Preserve essential legal, financial, creative, and family records", "steady"), item("curated-life", "Build a curated life and work archive", "adaptive"), item("public-legacy", "Develop a broad public and institutional legacy archive", "expansive")]),
      decision("custody-model", "Who should hold custody and continuity?", [item("family-stewards", "Use prepared family or chosen stewards", "steady"), item("mixed-custody", "Combine personal stewards with professional custody", "adaptive"), item("institutional-custody", "Create formal trust, foundation, or institutional custody", "expansive")]),
      decision("story-format", "How should explanatory context be recorded?", [item("letters-guides", "Create letters, guides, and selected recordings", "steady"), item("oral-written", "Build an indexed oral and written history", "adaptive"), item("interactive-archive", "Create a rich interactive and public-facing archive", "expansive")]),
      decision("sharing-policy", "How open should the legacy become?", [item("private-by-default", "Keep material private unless explicitly released", "steady"), item("tiered-release", "Use tiered family, researcher, and public access", "adaptive"), item("public-stewardship", "Build active public access and educational stewardship", "expansive")])
    ]
  },
  {
    id: "integrated-life-portfolio", title: "Build a coherent twenty-year life portfolio with time sovereignty and purpose", horizon: 20, budget: 1_500_000,
    outcome: "Work, relationships, health, creativity, community, learning, adventure, care, money, home, and rest form a revisable portfolio whose commitments reflect values and capacity rather than momentum or status.",
    values: ["coherence", "freedom", "love", "aliveness", "contribution"],
    conditions: [["time allocation reflects stated values", "time"], ["protected health and relationship floors hold", "wellbeing"], ["work and money support rather than consume life", "work"], ["creation, learning, community, and adventure recur", "meaning"], ["major commitments can be revised with evidence and care", "agency"]],
    traits: ["whole-system aware", "willing to choose", "able to stop", "faithful to protected relationships", "open to reinvention"],
    supports: [["one trusted life portfolio system", "system", "absent"], ["accurate time, money, energy, and obligation baselines", "system", "unknown"], ["protected unscheduled capacity", "health", "developing"], ["trusted advisors and truth-tellers", "relational", "unknown"], ["financial and housing resilience", "financial", "developing"], ["roles and consent agreements", "relational", "unknown"], ["seasonal review and retreat space", "environmental", "absent"], ["versioned decision, evidence, and learning records", "system", "absent"]],
    protected: [["health, dignity, and safety", "Any portfolio objective requires unsafe or dehumanizing conditions"], ["core relationships and care obligations", "Optional work repeatedly displaces agreed care and presence"], ["solvency and exit agency", "Commitments remove the ability to stop, relocate, recover, or seek help"]],
    tensions: [["focus and plurality", "few priorities", "many valued domains", "Use seasonal focus while maintaining explicit minimum floors"], ["ambition and enough", "growth", "contentment", "Define enough before optional expansion and review it annually"], ["planning and emergence", "coherence", "surprise", "Protect slack and use reversible commitments"], ["self-authorship and obligation", "personal agency", "care and community", "Make obligations explicit, consensual, and capacity-aware"]],
    decisions: [
      decision("portfolio-structure", "How should the life portfolio be organized?", [item("three-priorities", "Use three active priorities and protected maintenance floors", "steady"), item("seasonal-portfolio", "Rotate a balanced portfolio through explicit seasons", "adaptive"), item("integrated-program", "Operate a deeply integrated multi-domain life program", "expansive")]),
      decision("work-role", "What role should paid work hold?", [item("bounded-work", "Use stable bounded work to support the wider life", "steady"), item("owned-hybrid", "Combine owned work, contracts, and sabbatical seasons", "adaptive"), item("mission-platform", "Build a major mission-driven platform integrating many domains", "expansive")]),
      decision("commitment-policy", "How should major commitments be made?", [item("reversible-first", "Prefer reversible commitments and small probes", "steady"), item("staged-commitment", "Use staged probes, hedges, and evidence gates", "adaptive"), item("bold-bets", "Make selected bold long-term bets with substantial reserves", "expansive")]),
      decision("review-depth", "How deep should whole-life review become?", [item("quarterly-simple", "Use a simple quarterly and annual review", "steady"), item("portfolio-retreat", "Use monthly steering plus quarterly and annual retreats", "adaptive"), item("life-board", "Create a formal life advisory, evidence, and portfolio review system", "expansive")])
    ]
  }
];

if (specs.length !== 20) throw new Error(`expected 20 life-goal specifications, found ${specs.length}`);
const strategyByProject = {
  "financial-independence-and-time-sovereignty": "steady",
  "resilient-lifelong-health-and-energy": "steady",
  "adaptable-home-base": "steady",
  "emotional-resilience-and-self-knowledge": "steady",
  "intergenerational-care-resilience": "steady",
  "intergenerational-legacy-and-archive": "steady",
  "electronic-music-artistry": "exploratory",
  "world-class-agent-systems-builder": "exploratory",
  "adventure-rich-integrated-life": "exploratory",
  "sustainable-multi-decade-creative-practice": "exploratory"
};
const projects = specs.map((spec) => makeProject({ ...spec, strategy: strategyByProject[spec.id] ?? "adaptive" }));
const corpus = { contractVersion: "1.0", corpusId: "twenty-long-horizon-life-goals-2026-07-18", projects };
const output = resolve("examples/life-goal-dogfood-corpus.json");
writeFileSync(output, `${JSON.stringify(corpus, null, 2)}\n`, "utf8");
process.stdout.write(`Wrote ${projects.length} life goals to ${output}\n`);
