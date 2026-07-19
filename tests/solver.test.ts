import { describe, expect, it } from "vitest";
import { solveExecutionPlan } from "../src/planning/solver.js";
import { seedWorldFromTemplate } from "../src/templates/templates.js";

function problem(routeId: string) {
  return {
    periods: 3,
    periodLabel: "week",
    resources: [{ id: "operator-hours", label: "Operator hours", capacityPerPeriod: 10, capacityByPeriod: {} }],
    tasks: [
      {
        id: "task-discovery",
        routeId,
        label: "Interview prospects",
        dependencies: [],
        resourceRequirements: { "operator-hours": 6 },
        earliestPeriod: 1,
        deadlinePeriod: 1
      },
      {
        id: "task-offer",
        routeId,
        label: "Draft the validated offer",
        dependencies: ["task-discovery"],
        resourceRequirements: { "operator-hours": 8 },
        earliestPeriod: 1,
        deadlinePeriod: 2
      },
      {
        id: "task-pilot",
        routeId,
        label: "Deliver a paid pilot",
        dependencies: ["task-offer"],
        resourceRequirements: { "operator-hours": 10 },
        earliestPeriod: 1,
        deadlinePeriod: 3
      }
    ]
  };
}

describe("hard-constraint execution solver", () => {
  it("schedules dependencies against declared capacity", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const solution = solveExecutionPlan(world, problem(world.routes[0].id));
    expect(solution.status).toBe("feasible");
    expect(solution.search.guarantee).toBe("feasible_witness");
    expect(solution.scheduledTasks.map((task) => [task.taskId, task.period])).toEqual([
      ["task-discovery", 1],
      ["task-offer", 2],
      ["task-pilot", 3]
    ]);
    expect(solution.semantics).toContain("not a probability or utility score");
  });

  it("fails when capacity and deadlines cannot fit a task", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const input = problem(world.routes[0].id);
    input.resources[0].capacityPerPeriod = 5;
    const solution = solveExecutionPlan(world, input);
    expect(solution.status).toBe("infeasible");
    expect(solution.scheduledTasks).toHaveLength(0);
    expect(solution.unscheduledTasks[0].reason).toContain("resource capacities");
    expect(solution.search.guarantee).toBe("exhaustive_infeasibility");
    expect(solution.diagnostics[0]).toContain("Complete bounded-domain search proved");
  });

  it("detects dependency cycles explicitly", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const input = problem(world.routes[0].id);
    input.tasks[0].dependencies = ["task-pilot"];
    const solution = solveExecutionPlan(world, input);
    expect(solution.status).toBe("infeasible");
    expect(solution.unscheduledTasks.every((task) => task.reason === "dependency cycle")).toBe(true);
    expect(solution.diagnostics[0]).toContain("task-discovery -> task-pilot -> task-offer -> task-discovery");
  });

  it("backtracks out of a greedy resource placement that would falsely reject a feasible schedule", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const routeId = world.routes[0].id;
    const solution = solveExecutionPlan(world, {
      periods: 3,
      periodLabel: "day",
      resources: [{ id: "crew", label: "Only crew", capacityPerPeriod: 1, capacityByPeriod: {} }],
      tasks: [
        { id: "a-flexible", routeId, label: "Flexible build", dependencies: [], durationPeriods: 2, resourceRequirements: { crew: 1 }, deadlinePeriod: 3 },
        { id: "z-urgent", routeId, label: "Urgent inspection", dependencies: [], durationPeriods: 1, resourceRequirements: { crew: 1 }, deadlinePeriod: 1 }
      ]
    });

    expect(solution.status).toBe("feasible");
    expect(solution.search.expandedStates).toBeGreaterThan(2);
    expect(solution.scheduledTasks.map((task) => [task.taskId, task.startPeriod, task.endPeriod])).toEqual([
      ["z-urgent", 1, 1],
      ["a-flexible", 2, 3]
    ]);
  });

  it("withholds feasibility when exact start-time search reaches its declared budget", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const input = problem(world.routes[0].id) as ReturnType<typeof problem> & { maxExpandedStates: number };
    input.maxExpandedStates = 1;
    const solution = solveExecutionPlan(world, input);

    expect(solution).toMatchObject({
      status: "budget_exhausted",
      scheduledTasks: [],
      search: { guarantee: "no_feasibility_claim", expandedStates: 1, maxExpandedStates: 1 }
    });
    expect(solution.diagnostics.join(" ")).toContain("no route-feasibility claim");
  });

  it("rejects tasks assigned to unknown routes", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const input = problem("missing-route");
    expect(() => solveExecutionPlan(world, input)).toThrow("unknown route missing-route");
  });

  it("builds multi-period work backwards from deadlines through calendar overrides", () => {
    const world = seedWorldFromTemplate("business_launch", "Launch a consulting offer");
    const routeId = world.routes[0].id;
    const solution = solveExecutionPlan(world, {
      periods: 6,
      periodLabel: "week",
      schedulingDirection: "backward",
      resources: [
        {
          id: "operator-hours",
          label: "Operator hours",
          capacityPerPeriod: 10,
          capacityByPeriod: { "4": 0 }
        }
      ],
      tasks: [
        {
          id: "discover",
          routeId,
          label: "Discover",
          dependencies: [],
          durationPeriods: 2,
          resourceRequirements: { "operator-hours": 6 },
          deadlinePeriod: 3
        },
        {
          id: "pilot",
          routeId,
          label: "Pilot",
          dependencies: ["discover"],
          durationPeriods: 2,
          resourceRequirements: { "operator-hours": 8 },
          deadlinePeriod: 6
        }
      ]
    });
    expect(solution.status).toBe("feasible");
    expect(solution.schedulingDirection).toBe("backward");
    expect(solution.scheduledTasks.map((task) => [task.taskId, task.startPeriod, task.endPeriod])).toEqual([
      ["pilot", 5, 6],
      ["discover", 2, 3]
    ]);
    expect(solution.resourceUtilization.find((item) => item.period === 4)?.capacity).toBe(0);
  });

  it("rejects invalid capacity-calendar periods", () => {
    const world = seedWorldFromTemplate("skill_acquisition", "Learn a skill");
    const input = problem(world.routes[0].id);
    input.resources[0].capacityByPeriod = { "4": 2 };
    expect(() => solveExecutionPlan(world, input)).toThrow("outside the planning horizon");
  });

  it("supports bounded multi-year execution horizons for occurrence-expanded work", () => {
    const world = seedWorldFromTemplate("skill_acquisition", "Sustain a skill practice");
    const routeId = world.routes[0].id;
    const solution = solveExecutionPlan(world, {
      periods: 1_040,
      periodLabel: "week",
      resources: [{ id: "practice-hours", label: "Practice hours", capacityPerPeriod: 4, capacityByPeriod: { "520": 0 } }],
      tasks: [
        {
          id: "year-ten-review",
          routeId,
          label: "Complete the year-ten review",
          dependencies: [],
          resourceRequirements: { "practice-hours": 2 },
          earliestPeriod: 519,
          deadlinePeriod: 521
        }
      ]
    });

    expect(solution.status).toBe("feasible");
    expect(solution.scheduledTasks[0]).toMatchObject({ taskId: "year-ten-review", startPeriod: 519 });
    expect(solution.resourceUtilization).toHaveLength(1_040);
  });

  it("matches an independent exhaustive oracle across deterministic tiny scheduling problems", () => {
    const world = seedWorldFromTemplate("business_launch", "Audit exact schedule feasibility");
    const routeId = world.routes[0].id;
    let state = 91_733;
    const random = () => {
      state = (state * 1_664_525 + 1_013_904_223) >>> 0;
      return state / 2 ** 32;
    };

    for (let trial = 0; trial < 100; trial += 1) {
      const periods = 4;
      const capacity = random() < 0.5 ? 1 : 2;
      const tasks = Array.from({ length: 3 }, (_, index) => {
        const durationPeriods = random() < 0.35 ? 2 : 1;
        const earliestPeriod = random() < 0.25 ? 2 : 1;
        const minimumDeadline = earliestPeriod + durationPeriods - 1;
        const deadlinePeriod = minimumDeadline + Math.floor(random() * (periods - minimumDeadline + 1));
        return {
          id: `task-${index}`,
          routeId,
          label: `Task ${index}`,
          dependencies: Array.from({ length: index }, (_, dependency) => dependency).filter(() => random() < 0.3).map((dependency) => `task-${dependency}`),
          durationPeriods,
          resourceRequirements: { crew: 1 },
          earliestPeriod,
          deadlinePeriod
        };
      });
      const blackout = random() < 0.3 ? 1 + Math.floor(random() * periods) : undefined;
      const capacityByPeriod = blackout ? { [String(blackout)]: 0 } : {};
      const starts = tasks.map((task) => Array.from(
        { length: task.deadlinePeriod - task.durationPeriods - task.earliestPeriod + 2 },
        (_, offset) => task.earliestPeriod + offset
      ));
      const oracleFeasible = starts[0].some((first) => starts[1].some((second) => starts[2].some((third) => {
        const assigned = [first, second, third];
        const precedence = tasks.every((task, index) => task.dependencies.every((dependency) => {
          const dependencyIndex = Number(dependency.slice("task-".length));
          return assigned[dependencyIndex] + tasks[dependencyIndex].durationPeriods <= assigned[index];
        }));
        if (!precedence) return false;
        return Array.from({ length: periods }, (_, offset) => offset + 1).every((period) => {
          const used = tasks.reduce((sum, task, index) => sum + (assigned[index] <= period && period < assigned[index] + task.durationPeriods ? 1 : 0), 0);
          const available = capacityByPeriod[String(period)] ?? capacity;
          return used <= available;
        });
      })));

      const solution = solveExecutionPlan(world, {
        periods,
        periodLabel: "day",
        maxExpandedStates: 100_000,
        resources: [{ id: "crew", label: "Crew", capacityPerPeriod: capacity, capacityByPeriod }],
        tasks
      });
      expect(solution.status, `trial ${trial}`).not.toBe("budget_exhausted");
      expect(solution.status === "feasible", `trial ${trial}`).toBe(oracleFeasible);
    }
  });
});
