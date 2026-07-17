import { z } from "zod";
import type { PlanningWorld } from "../domain/schema.js";

const nonEmpty = z.string().trim().min(1);

export const executionProblemSchema = z.object({
  periods: z.number().int().min(1).max(520),
  periodLabel: nonEmpty.default("week"),
  resources: z
    .array(
      z.object({
        id: nonEmpty,
        label: nonEmpty,
        capacityPerPeriod: z.number().positive()
      })
    )
    .min(1),
  tasks: z
    .array(
      z.object({
        id: nonEmpty,
        routeId: nonEmpty,
        label: nonEmpty,
        dependencies: z.array(nonEmpty).default([]),
        resourceRequirements: z.record(nonEmpty, z.number().positive()),
        earliestPeriod: z.number().int().min(1).default(1),
        deadlinePeriod: z.number().int().min(1).optional()
      })
    )
    .min(1)
});

export type ExecutionProblem = z.infer<typeof executionProblemSchema>;

export type ScheduledTask = {
  taskId: string;
  routeId: string;
  period: number;
  resourceRequirements: Record<string, number>;
};

export type ExecutionSolution = {
  status: "feasible" | "infeasible";
  semantics: "hard-constraint schedule; not a probability or utility score";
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

export function solveExecutionPlan(world: PlanningWorld, input: unknown): ExecutionSolution {
  const problem = executionProblemSchema.parse(input);
  const routeIds = new Set(world.routes.map((route) => route.id));
  const taskIds = new Set(problem.tasks.map((task) => task.id));
  if (taskIds.size !== problem.tasks.length) throw new Error("execution task ids must be unique");
  const resourceIds = new Set(problem.resources.map((resource) => resource.id));
  if (resourceIds.size !== problem.resources.length) throw new Error("execution resource ids must be unique");
  for (const task of problem.tasks) {
    if (!routeIds.has(task.routeId)) throw new Error(`task ${task.id} refers to unknown route ${task.routeId}`);
    if (task.deadlinePeriod && task.deadlinePeriod < task.earliestPeriod) {
      throw new Error(`task ${task.id} deadline is before its earliest period`);
    }
    for (const dependency of task.dependencies) {
      if (!taskIds.has(dependency)) throw new Error(`task ${task.id} refers to unknown dependency ${dependency}`);
      if (dependency === task.id) throw new Error(`task ${task.id} cannot depend on itself`);
    }
    for (const resourceId of Object.keys(task.resourceRequirements)) {
      if (!resourceIds.has(resourceId)) throw new Error(`task ${task.id} requires unknown resource ${resourceId}`);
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
    return {
      status: "infeasible",
      semantics: "hard-constraint schedule; not a probability or utility score",
      scheduledTasks: [],
      unscheduledTasks: cyclic.map((taskId) => ({ taskId, reason: "dependency cycle" })),
      resourceUtilization: [],
      diagnostics: [`Dependency cycle detected among: ${cyclic.join(", ")}`]
    };
  }

  const taskById = new Map(problem.tasks.map((task) => [task.id, task]));
  const resourceById = new Map(problem.resources.map((resource) => [resource.id, resource]));
  const used = new Map<string, number>();
  const scheduledById = new Map<string, ScheduledTask>();
  const unscheduledTasks: ExecutionSolution["unscheduledTasks"] = [];

  for (const taskId of orderedIds) {
    const task = taskById.get(taskId)!;
    const failedDependency = task.dependencies.find((dependency) => !scheduledById.has(dependency));
    if (failedDependency) {
      unscheduledTasks.push({ taskId, reason: `dependency ${failedDependency} was not scheduled` });
      continue;
    }
    const dependencyPeriod = Math.max(
      0,
      ...task.dependencies.map((dependency) => scheduledById.get(dependency)!.period)
    );
    const firstPeriod = Math.max(task.earliestPeriod, dependencyPeriod + (task.dependencies.length ? 1 : 0));
    const lastPeriod = Math.min(problem.periods, task.deadlinePeriod ?? problem.periods);
    let selectedPeriod: number | undefined;
    for (let period = firstPeriod; period <= lastPeriod; period += 1) {
      const fits = Object.entries(task.resourceRequirements).every(([resourceId, requirement]) => {
        const capacity = resourceById.get(resourceId)!.capacityPerPeriod;
        return (used.get(`${resourceId}:${period}`) ?? 0) + requirement <= capacity;
      });
      if (fits) {
        selectedPeriod = period;
        break;
      }
    }
    if (!selectedPeriod) {
      unscheduledTasks.push({
        taskId,
        reason: `no period from ${firstPeriod} through ${lastPeriod} satisfies all resource capacities and deadlines`
      });
      continue;
    }
    for (const [resourceId, requirement] of Object.entries(task.resourceRequirements)) {
      const key = `${resourceId}:${selectedPeriod}`;
      used.set(key, (used.get(key) ?? 0) + requirement);
    }
    scheduledById.set(taskId, {
      taskId,
      routeId: task.routeId,
      period: selectedPeriod,
      resourceRequirements: task.resourceRequirements
    });
  }

  const resourceUtilization = problem.resources.flatMap((resource) =>
    Array.from({ length: problem.periods }, (_, index) => {
      const period = index + 1;
      const amount = used.get(`${resource.id}:${period}`) ?? 0;
      return {
        resourceId: resource.id,
        period,
        used: amount,
        capacity: resource.capacityPerPeriod,
        utilization: amount / resource.capacityPerPeriod
      };
    })
  );
  return {
    status: unscheduledTasks.length ? "infeasible" : "feasible",
    semantics: "hard-constraint schedule; not a probability or utility score",
    scheduledTasks: [...scheduledById.values()],
    unscheduledTasks,
    resourceUtilization,
    diagnostics: unscheduledTasks.length
      ? ["Hard constraints prevented a complete schedule; utility ranking was not used to override them."]
      : ["All tasks satisfy declared dependencies, periods, deadlines, and resource capacities."]
  };
}
