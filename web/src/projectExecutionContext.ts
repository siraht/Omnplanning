import type { ComputationRun, PlanningWorld } from "./types";

export type ProjectCriticalPathContext = {
  projectId: string;
  projectTitle: string;
  selectedRouteId: string;
  sourceTaskId: string;
  sourcePosition: number;
  sourceTaskCount: number;
  criticalPathHours: number;
  recurringOccurrence: boolean;
};

type ProjectAnalysisOutput = {
  projectId: string;
  projectTitle: string;
  selectedRouteId: string;
  criticalPathTaskIds: string[];
  criticalPathHours: number;
};

/** Returns a record only when an approved project-analysis run has the complete shape needed for execution guidance. */
function readProjectAnalysis(run: ComputationRun): ProjectAnalysisOutput | undefined {
  if (run.methodUsed !== "bounded_exhaustive_project_route_analysis") return undefined;
  const outputs = run.outputs as Record<string, unknown>;
  const project = outputs.project;
  const analysis = outputs.analysis;
  if (!project || typeof project !== "object" || !analysis || typeof analysis !== "object") return undefined;
  const projectRecord = project as Record<string, unknown>;
  const analysisRecord = analysis as Record<string, unknown>;
  const selectedRoute = analysisRecord.selectedRoute;
  if (!selectedRoute || typeof selectedRoute !== "object") return undefined;
  const routeRecord = selectedRoute as Record<string, unknown>;
  const projectId = projectRecord.projectId;
  const projectTitle = projectRecord.title;
  const selectedRouteId = analysisRecord.selectedRouteId;
  const criticalPathTaskIds = routeRecord.criticalPathTaskIds;
  const criticalPathHours = routeRecord.criticalPathHours;
  if (
    typeof projectId !== "string"
    || typeof projectTitle !== "string"
    || typeof selectedRouteId !== "string"
    || !Array.isArray(criticalPathTaskIds)
    || !criticalPathTaskIds.every((id) => typeof id === "string")
    || typeof criticalPathHours !== "number"
    || !Number.isFinite(criticalPathHours)
  ) return undefined;
  return { projectId, projectTitle, selectedRouteId, criticalPathTaskIds, criticalPathHours };
}

/**
 * Maps compiled live-task IDs to the latest approved project's longest declared work chain.
 * Recurring occurrences inherit their source task's membership; this is a planning overlay, not observed progress or a schedule guarantee.
 */
export function projectCriticalPathByTaskId(world: PlanningWorld): Map<string, ProjectCriticalPathContext> {
  const latestByProject = new Map<string, ProjectAnalysisOutput>();
  for (const run of [...(world.computationRuns ?? [])].reverse()) {
    const output = readProjectAnalysis(run);
    if (output && !latestByProject.has(output.projectId)) latestByProject.set(output.projectId, output);
  }
  const result = new Map<string, ProjectCriticalPathContext>();
  for (const output of latestByProject.values()) {
    output.criticalPathTaskIds.forEach((sourceTaskId, index) => {
      const compiledId = `project:${output.projectId}:task:${sourceTaskId}`;
      for (const task of world.tasks) {
        const recurringOccurrence = task.id.startsWith(`${compiledId}@`);
        if (task.id !== compiledId && !recurringOccurrence) continue;
        result.set(task.id, {
          projectId: output.projectId,
          projectTitle: output.projectTitle,
          selectedRouteId: output.selectedRouteId,
          sourceTaskId,
          sourcePosition: index + 1,
          sourceTaskCount: output.criticalPathTaskIds.length,
          criticalPathHours: output.criticalPathHours,
          recurringOccurrence
        });
      }
    });
  }
  return result;
}
