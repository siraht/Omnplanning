import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyzePlanningMethods, planningMethodRequestSchema } from "../src/planning/methodEngine.js";

const action = (
  id: string,
  preconditions: string[],
  addEffects: string[],
  cost = 1,
  deleteEffects: string[] = []
) => ({ id, label: id.replaceAll("-", " "), preconditions, addEffects, deleteEffects, cost });

function request(method: string, payload: Record<string, unknown>) {
  return {
    contractVersion: "1.0",
    requestId: `test-${method}`,
    methods: [method],
    ...payload
  };
}

describe("planning method engine", () => {
  it("finds the minimum-cost action plan by backward goal regression", () => {
    const result = analyzePlanningMethods(request("goal_regression", {
      goalRegression: {
        initialFacts: [],
        goalFacts: ["delivered"],
        actions: [
          action("collect", [], ["materials"], 1),
          action("build", ["materials"], ["built"], 2),
          action("deliver", ["built"], ["delivered"], 1),
          action("expedite", [], ["delivered"], 10)
        ],
        algorithm: "a_star",
        maxExpandedStates: 100
      }
    }));
    expect(result.results[0]).toMatchObject({
      status: "completed",
      guarantee: "exact",
      output: { actionIds: ["collect", "build", "deliver"], totalCost: 4 }
    });
    expect(result.semantics).toContain("not probabilities");
  });

  it("fails goal regression explicitly for an unachievable fact or exhausted budget", () => {
    const impossible = analyzePlanningMethods(request("goal_regression", {
      goalRegression: {
        initialFacts: [], goalFacts: ["impossible"], actions: [action("irrelevant", [], ["other"])], maxExpandedStates: 10
      }
    }));
    expect(impossible.results[0]).toMatchObject({ status: "infeasible", output: { impossibleFacts: ["impossible"] } });
    expect(impossible.results[0].diagnostics[0]).toContain("No action can establish");

    const bounded = analyzePlanningMethods(request("goal_regression", {
      goalRegression: {
        initialFacts: [], goalFacts: ["done"],
        actions: [action("finish", ["ready"], ["done"]), action("prepare", [], ["ready"])],
        maxExpandedStates: 1
      }
    }));
    expect(bounded.results[0].status).toBe("budget_exhausted");
  });

  it("expands an ordered HTN through declared applicable methods and effects", () => {
    const result = analyzePlanningMethods(request("htn_decomposition", {
      htn: {
        initialFacts: [],
        rootTasks: ["launch"],
        tasks: [
          { id: "launch", label: "Launch", kind: "compound" },
          { id: "research-task", label: "Research", kind: "primitive", actionId: "research" },
          { id: "ship-task", label: "Ship", kind: "primitive", actionId: "ship" }
        ],
        methods: [{ id: "launch-validated", taskId: "launch", label: "Validated launch", preconditions: [], orderedSubtasks: ["research-task", "ship-task"], priority: 0 }],
        actions: [action("research", [], ["evidence"]), action("ship", ["evidence"], ["launched"])],
        maxExpandedTasks: 20
      }
    }));
    expect(result.results[0]).toMatchObject({
      status: "completed",
      output: {
        selectedMethodIds: ["launch-validated"],
        primitiveTaskIds: ["research-task", "ship-task"],
        finalFacts: ["evidence", "launched"]
      }
    });
  });

  it("reports unsupported HTN preconditions instead of fabricating a primitive step", () => {
    const result = analyzePlanningMethods(request("htn_decomposition", {
      htn: {
        initialFacts: [], rootTasks: ["ship-task"],
        tasks: [{ id: "ship-task", label: "Ship", kind: "primitive", actionId: "ship" }],
        methods: [], actions: [action("ship", ["approval"], ["shipped"])], maxExpandedTasks: 10
      }
    }));
    expect(result.results[0].status).toBe("infeasible");
    expect(result.results[0].diagnostics[0]).toContain("unsupported preconditions: approval");
    expect(result.results[0].additions).toEqual([]);
  });

  it("backtracks from a failing higher-priority HTN method without leaking its facts or tasks", () => {
    const result = analyzePlanningMethods(request("htn_decomposition", {
      htn: {
        initialFacts: [], rootTasks: ["launch"],
        tasks: [
          { id: "launch", label: "Launch", kind: "compound" },
          { id: "contaminate-task", label: "Temporary branch effect", kind: "primitive", actionId: "contaminate" },
          { id: "ship-task", label: "Ship", kind: "primitive", actionId: "ship" },
          { id: "research-task", label: "Research", kind: "primitive", actionId: "research" }
        ],
        methods: [
          { id: "launch-prematurely", taskId: "launch", label: "Premature launch", preconditions: [], orderedSubtasks: ["contaminate-task", "ship-task"], priority: 0 },
          { id: "launch-with-evidence", taskId: "launch", label: "Evidence first", preconditions: [], orderedSubtasks: ["research-task", "ship-task"], priority: 1 }
        ],
        actions: [
          action("contaminate", [], ["temporary-branch-fact"]),
          action("research", [], ["evidence"]),
          action("ship", ["evidence"], ["launched"])
        ],
        maxExpandedTasks: 20
      }
    }));
    expect(result.results[0]).toMatchObject({
      status: "completed",
      output: {
        selectedMethodIds: ["launch-with-evidence"],
        primitiveTaskIds: ["research-task", "ship-task"],
        finalFacts: ["evidence", "launched"],
        rejectedMethods: [{ methodId: "launch-prematurely", reason: expect.stringContaining("unsupported preconditions") }]
      }
    });
    expect(result.results[0].diagnostics.join(" ")).toContain("Backtracked across 1 failed method branch");
  });

  it("executes numeric state, conditional effects, invariants, duration, and resource accounting in HTN order", () => {
    const result = analyzePlanningMethods(request("htn_decomposition", {
      htn: {
        initialFacts: ["authorized"],
        initialNumericState: { energy: 0, budget: 5 },
        numericBounds: [{ variable: "energy", minimum: 0, maximum: 5 }, { variable: "budget", minimum: 0 }],
        durationUnit: "hour",
        rootTasks: ["operate"],
        tasks: [
          { id: "operate", label: "Operate", kind: "compound" },
          { id: "prepare-task", label: "Prepare", kind: "primitive", actionId: "prepare" },
          { id: "execute-task", label: "Execute", kind: "primitive", actionId: "execute" }
        ],
        methods: [{ id: "authorized-operation", taskId: "operate", label: "Authorized operation", preconditions: ["authorized"], orderedSubtasks: ["prepare-task", "execute-task"], priority: 0 }],
        actions: [
          {
            id: "prepare", label: "Prepare", preconditions: ["authorized"], addEffects: [], deleteEffects: [], cost: 1,
            numericEffects: [{ variable: "energy", operation: "increase", value: 3 }],
            conditionalEffects: [{
              id: "authorized-clearance", whenFacts: ["authorized"], whenNumeric: [{ variable: "budget", operator: "gte", value: 2 }],
              addEffects: ["clearance"], deleteEffects: [], numericEffects: [{ variable: "budget", operation: "decrease", value: 2 }]
            }],
            duration: 1, resourceRequirements: { operator: 0.5 }
          },
          {
            id: "execute", label: "Execute", preconditions: ["clearance"], addEffects: ["done"], deleteEffects: [], cost: 2,
            numericPreconditions: [{ variable: "energy", operator: "gte", value: 3 }, { variable: "budget", operator: "gte", value: 3 }],
            numericEffects: [{ variable: "energy", operation: "decrease", value: 3 }],
            duration: 2, resourceRequirements: { operator: 1 }
          }
        ],
        maxExpandedTasks: 20
      }
    }));

    expect(result.results[0]).toMatchObject({
      status: "completed",
      guarantee: "exact",
      output: {
        finalFacts: ["authorized", "clearance", "done"],
        finalNumericState: { energy: 0, budget: 3 },
        triggeredConditionalEffects: [{ taskId: "prepare-task", actionId: "prepare", effectId: "authorized-clearance" }],
        actionAccounting: {
          totalDeclaredCost: 3,
          sequentialDuration: 3,
          durationUnit: "hour",
          resourceUnitPeriods: { operator: 2.5 },
          missingDurationActionIds: []
        }
      }
    });
  });

  it("fails HTN branches on numeric preconditions or invariant violations and refuses unsound regression", () => {
    const bounded = analyzePlanningMethods(request("htn_decomposition", {
      htn: {
        initialFacts: [], initialNumericState: { energy: 1 }, numericBounds: [{ variable: "energy", minimum: 0, maximum: 5 }],
        rootTasks: ["overcharge-task"],
        tasks: [{ id: "overcharge-task", label: "Overcharge", kind: "primitive", actionId: "overcharge" }],
        methods: [],
        actions: [{ id: "overcharge", label: "Overcharge", preconditions: [], addEffects: [], deleteEffects: [], numericEffects: [{ variable: "energy", operation: "increase", value: 10 }] }],
        maxExpandedTasks: 10
      }
    }));
    expect(bounded.results[0]).toMatchObject({ status: "infeasible", diagnostics: expect.arrayContaining([expect.stringContaining("violates numeric bounds")]) });

    expect(() => analyzePlanningMethods(request("goal_regression", {
      goalRegression: {
        initialFacts: [], goalFacts: ["done"],
        actions: [{ id: "finish", label: "Finish", preconditions: [], addEffects: ["done"], deleteEffects: [], numericEffects: [{ variable: "energy", operation: "decrease", value: 1 }] }]
      }
    }))).toThrow(/cannot soundly regress numeric or conditional effects/);
  });

  it("selects the least-cost feasible OR branch while preserving every AND requirement", () => {
    const result = analyzePlanningMethods(request("and_or", {
      andOr: {
        rootId: "goal",
        nodes: [
          { id: "goal", label: "Goal", kind: "and", children: ["permit", "delivery"] },
          { id: "permit", label: "Permit", kind: "leaf", children: [], available: true, cost: 3 },
          { id: "delivery", label: "Delivery", kind: "or", children: ["slow", "fast"] },
          { id: "slow", label: "Slow", kind: "leaf", children: [], available: true, cost: 2 },
          { id: "fast", label: "Fast", kind: "leaf", children: [], available: true, cost: 8 }
        ]
      }
    }));
    expect(result.results[0]).toMatchObject({
      status: "completed",
      output: { minimumCost: 5, selectedLeafIds: ["permit", "slow"], selectedAlternatives: { delivery: "slow" } }
    });
  });

  it("returns actionable infeasibility for AND/OR and critical-path cycles", () => {
    const andOr = analyzePlanningMethods(request("and_or", {
      andOr: {
        rootId: "a",
        nodes: [
          { id: "a", label: "A", kind: "and", children: ["b"] },
          { id: "b", label: "B", kind: "or", children: ["a"] }
        ]
      }
    }));
    expect(andOr.results[0].status).toBe("infeasible");
    expect(andOr.results[0].diagnostics[0]).toContain("AND/OR cycle");

    const critical = analyzePlanningMethods(request("critical_path", {
      criticalPath: {
        tasks: [
          { id: "a", label: "A", dependencies: ["b"], optimisticDuration: 1, mostLikelyDuration: 1, pessimisticDuration: 1 },
          { id: "b", label: "B", dependencies: ["a"], optimisticDuration: 1, mostLikelyDuration: 1, pessimisticDuration: 1 }
        ]
      }
    }));
    expect(critical.results[0]).toMatchObject({ status: "infeasible", output: { cyclicTaskIds: ["a", "b"] } });
  });

  it("matches analytic PERT/CPM earliest, latest, slack, and critical path values", () => {
    const result = analyzePlanningMethods(request("critical_path", {
      criticalPath: {
        durationUnit: "week",
        targetDeadline: 7,
        tasks: [
          { id: "a", label: "A", dependencies: [], optimisticDuration: 1, mostLikelyDuration: 2, pessimisticDuration: 3 },
          { id: "b", label: "B", dependencies: ["a"], optimisticDuration: 2, mostLikelyDuration: 3, pessimisticDuration: 4 },
          { id: "c", label: "C", dependencies: ["a"], optimisticDuration: 1, mostLikelyDuration: 1, pessimisticDuration: 1 },
          { id: "d", label: "D", dependencies: ["b", "c"], optimisticDuration: 2, mostLikelyDuration: 2, pessimisticDuration: 2 }
        ]
      }
    }));
    expect(result.results[0]).toMatchObject({
      status: "completed",
      guarantee: "bounded_approximation",
      output: { projectExpectedDuration: 7, criticalPathTaskIds: ["a", "b", "d"], deadlineProbability: 0.5 }
    });
    const tasks = result.results[0].output.tasks as Array<{ taskId: string; slack: number; critical: boolean }>;
    expect(tasks.find((task) => task.taskId === "c")).toMatchObject({ slack: 2, critical: false });
    expect(tasks.filter((task) => task.critical).map((task) => task.taskId)).toEqual(["a", "b", "d"]);
  });

  it("detects partial-order causal threats and accepts an ordering that resolves them", () => {
    const base = {
      initialFacts: [],
      steps: [
        { id: "produce", label: "Produce", preconditions: [], addEffects: ["token"], deleteEffects: [] },
        { id: "consume", label: "Consume", preconditions: ["token"], addEffects: ["done"], deleteEffects: [] },
        { id: "disrupt", label: "Disrupt", preconditions: [], addEffects: [], deleteEffects: ["token"] }
      ],
      orderings: [{ before: "produce", after: "consume" }],
      causalLinks: [{ producer: "produce", consumer: "consume", condition: "token" }]
    };
    const threatened = analyzePlanningMethods(request("partial_order", { partialOrder: base }));
    expect(threatened.results[0]).toMatchObject({ status: "infeasible" });
    expect((threatened.results[0].output.threats as unknown[])).toHaveLength(1);

    const resolved = analyzePlanningMethods(request("partial_order", {
      partialOrder: { ...base, orderings: [...base.orderings, { before: "consume", after: "disrupt" }] }
    }));
    expect(resolved.results[0]).toMatchObject({ status: "completed", output: { threats: [] } });
  });

  it("resolves partial-order threats with deterministic promotion or demotion constraints", () => {
    const base = {
      initialFacts: [],
      steps: [
        { id: "produce", label: "Produce", preconditions: [], addEffects: ["token"], deleteEffects: [] },
        { id: "consume", label: "Consume", preconditions: ["token"], addEffects: ["done"], deleteEffects: [] },
        { id: "disrupt", label: "Disrupt", preconditions: [], addEffects: [], deleteEffects: ["token"] }
      ],
      orderings: [{ before: "produce", after: "consume" }],
      causalLinks: [{ producer: "produce", consumer: "consume", condition: "token" }],
      resolutionMode: "resolve" as const
    };
    const promoted = analyzePlanningMethods(request("partial_order", { partialOrder: base }));
    expect(promoted.results[0]).toMatchObject({
      status: "completed",
      guarantee: "exact",
      output: {
        originalThreats: [{ threateningStepId: "disrupt", producerStepId: "produce", consumerStepId: "consume", condition: "token", supportOrigin: "causal_link" }],
        threats: [],
        addedOrderings: [{ before: "consume", after: "disrupt", strategy: "promotion" }],
        resolutionSearch: { attempted: true, expandedStates: 2, stateLimitReached: false }
      }
    });
    expect(promoted.results[0].semantics).toContain("not an ordering optimum");
    const resolvedOrderings = promoted.results[0].output.resolvedOrderings as Array<{ before: string; after: string }>;
    const roundTrip = analyzePlanningMethods(request("partial_order", {
      partialOrder: { ...base, resolutionMode: "diagnose", orderings: resolvedOrderings }
    }));
    expect(roundTrip.results[0]).toMatchObject({ status: "completed", output: { threats: [], resolvedOrderings } });
    expect(analyzePlanningMethods(request("partial_order", { partialOrder: base }))).toEqual(promoted);

    const forcedDemotion = analyzePlanningMethods(request("partial_order", {
      partialOrder: { ...base, orderings: [...base.orderings, { before: "disrupt", after: "consume" }] }
    }));
    expect(forcedDemotion.results[0]).toMatchObject({
      status: "completed",
      output: { addedOrderings: [{ before: "disrupt", after: "produce", strategy: "demotion" }] }
    });
  });

  it("protects initial-fact support and distinguishes exhaustive failure from a search budget", () => {
    const initialSupport = analyzePlanningMethods(request("partial_order", {
      partialOrder: {
        initialFacts: ["authorized"],
        steps: [
          { id: "use", label: "Use authorization", preconditions: ["authorized"], addEffects: ["done"], deleteEffects: [] },
          { id: "revoke", label: "Revoke authorization", preconditions: [], addEffects: [], deleteEffects: ["authorized"] }
        ],
        orderings: [], causalLinks: [], resolutionMode: "resolve"
      }
    }));
    expect(initialSupport.results[0]).toMatchObject({
      status: "completed",
      output: {
        originalThreats: [{ producerStepId: null, consumerStepId: "use", threateningStepId: "revoke", supportOrigin: "initial_fact" }],
        addedOrderings: [{ before: "use", after: "revoke", strategy: "promotion" }]
      }
    });

    const impossibleInput = {
      initialFacts: [],
      steps: [
        { id: "produce", label: "Produce", preconditions: [], addEffects: ["token"], deleteEffects: [] },
        { id: "consume", label: "Consume", preconditions: ["token"], addEffects: [], deleteEffects: [] },
        { id: "disrupt", label: "Disrupt", preconditions: [], addEffects: [], deleteEffects: ["token"] }
      ],
      orderings: [
        { before: "produce", after: "disrupt" },
        { before: "disrupt", after: "consume" },
        { before: "produce", after: "consume" }
      ],
      causalLinks: [{ producer: "produce", consumer: "consume", condition: "token" }],
      resolutionMode: "resolve" as const
    };
    const impossible = analyzePlanningMethods(request("partial_order", { partialOrder: impossibleInput }));
    expect(impossible.results[0]).toMatchObject({ status: "infeasible", guarantee: "exact" });
    expect(impossible.results[0].diagnostics).toContain("Every acyclic promotion/demotion branch was exhausted without resolving all declared threats.");

    const bounded = analyzePlanningMethods(request("partial_order", {
      partialOrder: {
        ...impossibleInput,
        orderings: [{ before: "produce", after: "consume" }],
        maxResolutionStates: 1
      }
    }));
    expect(bounded.results[0]).toMatchObject({
      status: "budget_exhausted",
      guarantee: "diagnostic",
      output: { resolutionSearch: { stateLimitReached: true, expandedStates: 1 } }
    });
    expect(bounded.results[0].diagnostics.at(-1)).toContain("no feasibility claim");
  });

  it("rejects contradictory, duplicate, and over-limit partial-order resolution contracts before search", () => {
    const step = (id: string) => ({ id, label: id, preconditions: [], addEffects: [], deleteEffects: [] });
    const contradictory = planningMethodRequestSchema.safeParse(request("partial_order", {
      partialOrder: {
        initialFacts: [],
        steps: [{ ...step("same"), addEffects: ["fact"], deleteEffects: ["fact"] }],
        orderings: [], causalLinks: []
      }
    }));
    expect(contradictory.success).toBe(false);
    if (!contradictory.success) expect(contradictory.error.issues.some((issue) => issue.message.includes("cannot add and delete"))).toBe(true);

    const duplicate = planningMethodRequestSchema.safeParse(request("partial_order", {
      partialOrder: {
        initialFacts: [], steps: [step("a"), step("b")],
        orderings: [{ before: "a", after: "b" }, { before: "a", after: "b" }],
        causalLinks: []
      }
    }));
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) expect(duplicate.error.issues.some((issue) => issue.message.includes("must be unique"))).toBe(true);

    const overLimit = planningMethodRequestSchema.safeParse(request("partial_order", {
      partialOrder: {
        initialFacts: [], steps: Array.from({ length: 251 }, (_, index) => step(`step-${index}`)),
        orderings: [], causalLinks: [], resolutionMode: "resolve"
      }
    }));
    expect(overLimit.success).toBe(false);
    if (!overLimit.success) expect(overLimit.error.issues.some((issue) => issue.message.includes("at most 250"))).toBe(true);
  });

  it("propagates exact simple-temporal-network bounds and rejects negative cycles", () => {
    const feasible = analyzePlanningMethods(request("temporal_network", {
      temporalNetwork: {
        events: ["start", "review", "finish"],
        anchorEvent: "start",
        constraints: [
          { fromEvent: "start", toEvent: "review", minimumLag: 2, maximumLag: 4 },
          { fromEvent: "review", toEvent: "finish", minimumLag: 1, maximumLag: 2 }
        ]
      }
    }));
    expect(feasible.results[0]).toMatchObject({ status: "completed" });
    expect(feasible.results[0].output.bounds).toEqual([
      { event: "start", earliest: 0, latest: 0 },
      { event: "review", earliest: 2, latest: 4 },
      { event: "finish", earliest: 3, latest: 6 }
    ]);

    const inconsistent = analyzePlanningMethods(request("temporal_network", {
      temporalNetwork: {
        events: ["start", "a"], anchorEvent: "start",
        constraints: [
          { fromEvent: "start", toEvent: "a", minimumLag: 1, maximumLag: 1 },
          { fromEvent: "a", toEvent: "start", minimumLag: 0, maximumLag: 0 }
        ]
      }
    }));
    expect(inconsistent.results[0].status).toBe("infeasible");
  });

  it("finds the lowest-cost path through an explicit finite state machine", () => {
    const result = analyzePlanningMethods(request("state_reachability", {
      stateReachability: {
        states: ["new", "tested", "ready", "done"],
        initialState: "new",
        goalStates: ["done"],
        transitions: [
          { id: "direct", label: "Direct", fromState: "new", toState: "done", cost: 9 },
          { id: "test", label: "Test", fromState: "new", toState: "tested", cost: 1 },
          { id: "prepare", label: "Prepare", fromState: "tested", toState: "ready", cost: 1 },
          { id: "complete", label: "Complete", fromState: "ready", toState: "done", cost: 1 }
        ],
        maxExpandedStates: 20
      }
    }));
    expect(result.results[0]).toMatchObject({
      status: "completed",
      output: { statePath: ["new", "tested", "ready", "done"], transitionIds: ["test", "prepare", "complete"], totalCost: 3 }
    });
  });

  it("runs selected methods in order without blending their semantics", () => {
    const parsed = planningMethodRequestSchema.safeParse({ requestId: "missing", methods: ["and_or"] });
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0].message).toContain("requires its matching input contract");

    const result = analyzePlanningMethods({
      requestId: "composed",
      methods: ["and_or", "state_reachability"],
      andOr: {
        rootId: "leaf",
        nodes: [{ id: "leaf", label: "Leaf", kind: "leaf", available: true, cost: 1 }]
      },
      stateReachability: {
        states: ["start", "goal"], initialState: "start", goalStates: ["goal"],
        transitions: [{ id: "move", label: "Move", fromState: "start", toState: "goal", cost: 1 }]
      }
    });
    expect(result.results.map((item) => item.method)).toEqual(["and_or", "state_reachability"]);
    expect(result.composition).toEqual([
      "and_or: 1 explicit graph additions; exact",
      "state_reachability: 1 explicit graph additions; exact"
    ]);
    expect(result.requestHash).toHaveLength(64);
  });

  it("runs the bundled multi-method workflow as a human-readable accepted result", () => {
    const example = JSON.parse(readFileSync(new URL("../examples/planning-methods.json", import.meta.url), "utf8")) as unknown;
    const result = analyzePlanningMethods(example);
    expect(result.results).toHaveLength(7);
    expect(result.results.every((item) => item.status === "completed")).toBe(true);
    expect(result.results.find((item) => item.method === "goal_regression")?.output).toMatchObject({
      actionIds: ["collect-evidence", "design-pilot", "deliver-pilot"],
      totalCost: 9
    });
    expect(result.results.find((item) => item.method === "and_or")?.output).toMatchObject({
      selectedLeafIds: ["legal-ready", "manual-pilot"],
      minimumCost: 8
    });
    expect(result.composition.every((item) => item.endsWith("exact") || item.endsWith("bounded_approximation"))).toBe(true);
  });
});
