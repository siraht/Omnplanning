import { z } from "zod";
import type { PlanningWorld } from "../domain/schema.js";

const nonEmpty = z.string().trim().min(1);

export const executionResourceSchema = z.object({
  id: nonEmpty,
  label: nonEmpty,
  capacityPerPeriod: z.number().positive(),
  capacityByPeriod: z.record(z.string(), z.number().nonnegative()).default({})
});

export const executionTaskSchema = z.object({
  id: nonEmpty,
  routeId: nonEmpty,
  label: nonEmpty,
  dependencies: z.array(nonEmpty).default([]),
  resourceRequirements: z.record(nonEmpty, z.number().positive()),
  durationPeriods: z.number().int().min(1).max(520).default(1),
  earliestPeriod: z.number().int().min(1).default(1),
  deadlinePeriod: z.number().int().min(1).optional()
});

export const executionProblemSchema = z.object({
  periods: z.number().int().min(1).max(10_400).describe("Bounded execution horizon; supports up to twenty years of daily planning periods."),
  periodLabel: nonEmpty.default("week"),
  schedulingDirection: z.enum(["forward", "backward"]).default("forward"),
  maxExpandedStates: z.number().int().min(1).max(1_000_000).default(100_000).describe("Maximum complete or partial start-time assignments inspected before feasibility search fails closed."),
  resources: z.array(executionResourceSchema).min(1),
  tasks: z.array(executionTaskSchema).min(1)
});

export type ExecutionProblem = z.infer<typeof executionProblemSchema>;

export type ScheduledTask = {
  taskId: string;
  routeId: string;
  period: number;
  startPeriod: number;
  endPeriod: number;
  durationPeriods: number;
  resourceRequirements: Record<string, number>;
};

export type ExecutionSolution = {
  status: "feasible" | "infeasible" | "budget_exhausted";
  semantics: "hard-constraint schedule; not a probability or utility score";
  schedulingDirection: "forward" | "backward";
  search: {
    algorithm: "bounded_start_time_backtracking";
    guarantee: "feasible_witness" | "exhaustive_infeasibility" | "no_feasibility_claim";
    expandedStates: number;
    maxExpandedStates: number;
  };
  scheduledTasks: ScheduledTask[];
  unscheduledTasks: Array<{ taskId: string; reason: string }>;
  resourceUtilization: Array<{
    resourceId: string;
    period: number;
    used: number;
    capacity: number;
    utilization: number;
  }>;
  diagnostics: string[];
};

function cyclePaths(tasks: ExecutionProblem["tasks"]): string[][] {
  const dependencies = new Map(tasks.map((task) => [task.id, task.dependencies]));
  const visited = new Set<string>();
  const active = new Set<string>();
  const stack: string[] = [];
  const found: string[][] = [];
  const canonical = new Set<string>();

  function visit(taskId: string) {
    if (active.has(taskId)) {
      const start = stack.indexOf(taskId);
      const cycle = [...stack.slice(start), taskId];
      const members = [...new Set(cycle.slice(0, -1))].sort();
      const key = members.join("|");
      if (!canonical.has(key)) {
        canonical.add(key);
        found.push(cycle);
      }
      return;
    }
    if (visited.has(taskId)) return;
    active.add(taskId);
    stack.push(taskId);
    for (const dependency of dependencies.get(taskId) ?? []) visit(dependency);
    stack.pop();
    active.delete(taskId);
    visited.add(taskId);
  }
  for (const task of tasks) visit(task.id);
  return found;
}

/** Solve one declared execution problem against an explicit set of valid route identifiers. */
export function solveExecutionProblem(input: unknown, knownRouteIds: Iterable<string>): ExecutionSolution {
  const problem = executionProblemSchema.parse(input);
  const routeIds = new Set(knownRouteIds);
  const taskIds = new Set(problem.tasks.map((task) => task.id));
  if (taskIds.size !== problem.tasks.length) throw new Error("execution task ids must be unique");
  const resourceIds = new Set(problem.resources.map((resource) => resource.id));
  if (resourceIds.size !== problem.resources.length) throw new Error("execution resource ids must be unique");
  for (const task of problem.tasks) {
    if (!routeIds.has(task.routeId)) throw new Error(`task ${task.id} refers to unknown route ${task.routeId}`);
    if (task.deadlinePeriod && task.deadlinePeriod < task.earliestPeriod) {
      throw new Error(`task ${task.id} deadline is before its earliest period`);
    }
    if (task.durationPeriods > problem.periods) {
      throw new Error(`task ${task.id} duration exceeds the planning horizon`);
    }
    for (const dependency of task.dependencies) {
      if (!taskIds.has(dependency)) throw new Error(`task ${task.id} refers to unknown dependency ${dependency}`);
      if (dependency === task.id) throw new Error(`task ${task.id} cannot depend on itself`);
    }
    for (const resourceId of Object.keys(task.resourceRequirements)) {
      if (!resourceIds.has(resourceId)) throw new Error(`task ${task.id} requires unknown resource ${resourceId}`);
    }
  }
  for (const resource of problem.resources) {
    for (const periodKey of Object.keys(resource.capacityByPeriod)) {
      const period = Number(periodKey);
      if (!Number.isInteger(period) || period < 1 || period > problem.periods) {
        throw new Error(`resource ${resource.id} calendar period ${periodKey} is outside the planning horizon`);
      }
    }
  }

  const indegree = new Map(problem.tasks.map((task) => [task.id, task.dependencies.length]));
  const dependents = new Map<string, string[]>();
  for (const task of problem.tasks) {
    for (const dependency of task.dependencies) {
      dependents.set(dependency, [...(dependents.get(dependency) ?? []), task.id]);
    }
  }
  const ready = problem.tasks.filter((task) => indegree.get(task.id) === 0).map((task) => task.id);
  const orderedIds: string[] = [];
  while (ready.length) {
    ready.sort();
    const taskId = ready.shift()!;
    orderedIds.push(taskId);
    for (const dependent of dependents.get(taskId) ?? []) {
      const next = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, next);
      if (next === 0) ready.push(dependent);
    }
  }
  if (orderedIds.length !== problem.tasks.length) {
    const cyclic = problem.tasks.filter((task) => !orderedIds.includes(task.id)).map((task) => task.id);
    const paths = cyclePaths(problem.tasks);
    return {
      status: "infeasible",
      semantics: "hard-constraint schedule; not a probability or utility score",
      schedulingDirection: problem.schedulingDirection,
      search: {
        algorithm: "bounded_start_time_backtracking",
        guarantee: "exhaustive_infeasibility",
        expandedStates: 0,
        maxExpandedStates: problem.maxExpandedStates
      },
      scheduledTasks: [],
      unscheduledTasks: cyclic.map((taskId) => ({ taskId, reason: "dependency cycle" })),
      resourceUtilization: [],
      diagnostics: paths.length
        ? paths.map((path) => `Dependency cycle: ${path.join(" -> ")}`)
        : [`Dependency cycle detected among: ${cyclic.join(", ")}`]
    };
  }

  const taskById = new Map(problem.tasks.map((task) => [task.id, task]));
  const resourceById = new Map(problem.resources.map((resource) => [resource.id, resource]));
  const used = new Map<string, number>();
  const scheduledById = new Map<string, ScheduledTask>();
  const capacityAt = (resourceId: string, period: number) => {
    const resource = resourceById.get(resourceId)!;
    return resource.capacityByPeriod[String(period)] ?? resource.capacityPerPeriod;
  };
  const fitsAt = (task: ExecutionProblem["tasks"][number], startPeriod: number) =>
    Object.entries(task.resourceRequirements).every(([resourceId, requirement]) =>
      Array.from({ length: task.durationPeriods }, (_, offset) => startPeriod + offset).every(
        (period) => (used.get(`${resourceId}:${period}`) ?? 0) + requirement <= capacityAt(resourceId, period)
      )
    );
  const reserve = (task: ExecutionProblem["tasks"][number], startPeriod: number) => {
    for (const [resourceId, requirement] of Object.entries(task.resourceRequirements)) {
      for (let offset = 0; offset < task.durationPeriods; offset += 1) {
        const key = `${resourceId}:${startPeriod + offset}`;
        used.set(key, (used.get(key) ?? 0) + requirement);
      }
    }
  };
  const unreserve = (task: ExecutionProblem["tasks"][number], startPeriod: number) => {
    for (const [resourceId, requirement] of Object.entries(task.resourceRequirements)) {
      for (let offset = 0; offset < task.durationPeriods; offset += 1) {
        const key = `${resourceId}:${startPeriod + offset}`;
        const next = (used.get(key) ?? 0) - requirement;
        if (next <= 0) used.delete(key);
        else used.set(key, next);
      }
    }
  };

  // Precedence-only windows are admissible bounds: resources can narrow them, never widen them.
  const earliestById = new Map<string, number>();
  for (const taskId of orderedIds) {
    const task = taskById.get(taskId)!;
    earliestById.set(taskId, Math.max(
      task.earliestPeriod,
      ...task.dependencies.map((dependency) => earliestById.get(dependency)! + taskById.get(dependency)!.durationPeriods)
    ));
  }
  const latestStartById = new Map<string, number>();
  for (const taskId of [...orderedIds].reverse()) {
    const task = taskById.get(taskId)!;
    const ownLatest = Math.min(problem.periods, task.deadlinePeriod ?? problem.periods) - task.durationPeriods + 1;
    const successorLatest = (dependents.get(taskId) ?? []).map(
      (dependent) => latestStartById.get(dependent)! - task.durationPeriods
    );
    latestStartById.set(taskId, Math.min(ownLatest, ...successorLatest));
  }

  const blockingReasons = new Map<string, string>();
  let expandedStates = 0;
  let budgetExhausted = false;

  const startWindow = (task: ExecutionProblem["tasks"][number]) => {
    const assignedDependencyEnds = task.dependencies
      .map((dependency) => scheduledById.get(dependency)?.endPeriod)
      .filter((period): period is number => period !== undefined);
    return {
      first: Math.max(earliestById.get(task.id)!, ...(assignedDependencyEnds.map((period) => period + 1))),
      last: latestStartById.get(task.id)!
    };
  };
  const candidateStarts = (task: ExecutionProblem["tasks"][number]) => {
    const { first, last } = startWindow(task);
    const candidates: number[] = [];
    if (problem.schedulingDirection === "forward") {
      for (let period = first; period <= last; period += 1) if (fitsAt(task, period)) candidates.push(period);
    } else {
      for (let period = last; period >= first; period -= 1) if (fitsAt(task, period)) candidates.push(period);
    }
    return { first, last, candidates };
  };
  const remainingHaveWindows = (fromIndex: number) => {
    for (let index = fromIndex; index < orderedIds.length; index += 1) {
      const task = taskById.get(orderedIds[index])!;
      const { first, last, candidates } = candidateStarts(task);
      if (candidates.length === 0) {
        blockingReasons.set(task.id, `no ${task.durationPeriods}-period window from ${first} through ${last + task.durationPeriods - 1} satisfies precedence, resource calendars, resource capacities, and deadlines`);
        return false;
      }
    }
    return true;
  };

  const search = (index: number): boolean => {
    if (expandedStates >= problem.maxExpandedStates) {
      budgetExhausted = true;
      return false;
    }
    expandedStates += 1;
    if (index === orderedIds.length) return true;
    const task = taskById.get(orderedIds[index])!;
    const { first, last, candidates } = candidateStarts(task);
    if (candidates.length === 0) {
      blockingReasons.set(task.id, `no ${task.durationPeriods}-period window from ${first} through ${last + task.durationPeriods - 1} satisfies precedence, resource calendars, resource capacities, and deadlines`);
      return false;
    }
    for (const startPeriod of candidates) {
      reserve(task, startPeriod);
      scheduledById.set(task.id, {
        taskId: task.id,
        routeId: task.routeId,
        period: startPeriod,
        startPeriod,
        endPeriod: startPeriod + task.durationPeriods - 1,
        durationPeriods: task.durationPeriods,
        resourceRequirements: task.resourceRequirements
      });
      if (remainingHaveWindows(index + 1) && search(index + 1)) return true;
      scheduledById.delete(task.id);
      unreserve(task, startPeriod);
      if (budgetExhausted) return false;
    }
    return false;
  };

  const feasible = orderedIds.every((taskId) => earliestById.get(taskId)! <= latestStartById.get(taskId)!) && search(0);
  const status: ExecutionSolution["status"] = feasible ? "feasible" : budgetExhausted ? "budget_exhausted" : "infeasible";
  if (!feasible) {
    scheduledById.clear();
    used.clear();
  }
  const unscheduledTasks: ExecutionSolution["unscheduledTasks"] = status === "feasible" ? [] : status === "budget_exhausted"
    ? problem.tasks.map((task) => ({ taskId: task.id, reason: `the ${problem.maxExpandedStates}-state schedule-search budget ended before feasibility or infeasibility was proven` }))
    : (blockingReasons.size
        ? [...blockingReasons].sort(([left], [right]) => left.localeCompare(right)).map(([taskId, reason]) => ({ taskId, reason }))
        : problem.tasks.filter((task) => earliestById.get(task.id)! > latestStartById.get(task.id)!).map((task) => ({ taskId: task.id, reason: "precedence, duration, earliest-period, and deadline bounds have no common start window" })));

  const resourceUtilization = problem.resources.flatMap((resource) =>
    Array.from({ length: problem.periods }, (_, index) => {
      const period = index + 1;
      const amount = used.get(`${resource.id}:${period}`) ?? 0;
      return {
        resourceId: resource.id,
        period,
        used: amount,
        capacity: capacityAt(resource.id, period),
        utilization: capacityAt(resource.id, period) === 0 ? 0 : amount / capacityAt(resource.id, period)
      };
    })
  );
  const scheduledTasks = [...scheduledById.values()].sort((left, right) =>
    problem.schedulingDirection === "forward"
      ? left.startPeriod - right.startPeriod || left.taskId.localeCompare(right.taskId)
      : right.startPeriod - left.startPeriod || left.taskId.localeCompare(right.taskId)
  );
  return {
    status,
    semantics: "hard-constraint schedule; not a probability or utility score",
    schedulingDirection: problem.schedulingDirection,
    search: {
      algorithm: "bounded_start_time_backtracking",
      guarantee: status === "feasible" ? "feasible_witness" : status === "infeasible" ? "exhaustive_infeasibility" : "no_feasibility_claim",
      expandedStates,
      maxExpandedStates: problem.maxExpandedStates
    },
    scheduledTasks,
    unscheduledTasks,
    resourceUtilization,
    diagnostics: status === "feasible"
      ? ["A complete schedule witnesses that every declared dependency, period, deadline, and resource-capacity constraint is satisfied."]
      : status === "infeasible"
        ? ["Complete bounded-domain search proved that no schedule satisfies every declared dependency, period, deadline, and resource-capacity constraint."]
        : ["The declared search budget ended without a complete schedule or an exhaustive infeasibility proof; no route-feasibility claim is made."]
  };
}

/** Solve a case execution problem while restricting every task to a route declared in that case. */
export function solveExecutionPlan(world: PlanningWorld, input: unknown): ExecutionSolution {
  return solveExecutionProblem(input, world.routes.map((route) => route.id));
}
