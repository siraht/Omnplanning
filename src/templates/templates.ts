import type { PlanningWorld } from "../domain/schema.js";
import { buildSampleWorld } from "../fixtures/sampleWorld.js";
import { randomUUID } from "node:crypto";

export type TemplateId = "business_launch" | "skill_acquisition" | "decision_evaluation";

export const templateCatalog = [
  {
    id: "business_launch",
    name: "Business launch",
    focusAreas: ["offer", "market evidence", "runway", "sales channel", "delivery capacity"]
  },
  {
    id: "skill_acquisition",
    name: "Skill acquisition",
    focusAreas: ["target proficiency", "practice cadence", "feedback loops", "assessment proof", "maintenance"]
  },
  {
    id: "decision_evaluation",
    name: "Decision evaluation",
    focusAreas: ["options", "constraints", "reversibility", "utility terms", "evidence that would flip the choice"]
  }
] as const;

export function seedWorldFromTemplate(templateId: TemplateId, goal: string): PlanningWorld {
  const world = buildSampleWorld();
  const template = templateCatalog.find((item) => item.id === templateId);
  if (!template) throw new Error(`unknown template ${templateId}`);
  return {
    ...world,
    id: randomUUID(),
    case: {
      ...world.case,
      id: randomUUID(),
      userGoal: goal,
      domainTags: [templateId]
    },
    outcome: {
      ...world.outcome,
      id: randomUUID(),
      targetOutcome: goal,
      successCriteria: [`User-confirmed success criteria for ${template.name}`],
      minimumAcceptableResult: "Minimum acceptable result requires interview confirmation."
    },
    currentReality: {
      ...world.currentReality,
      unknowns: [...world.currentReality.unknowns, ...template.focusAreas.map((area) => `Need details on ${area}`)]
    }
  };
}
