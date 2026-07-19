import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { previewProjectRevision } from "../src/planning/projectRevision.js";

function oneProjectCorpus(): any {
  const corpus = JSON.parse(readFileSync(resolve("examples/project-dogfood-corpus.json"), "utf8"));
  return {
    contractVersion: "1.0",
    corpusId: "revision-baseline",
    projects: [corpus.projects.find((project: any) => project.projectId === "third-space-deck-mobility")]
  };
}

describe("project revision impact preview", () => {
  it("shows source, selected-route, and critical-path consequences without changing either corpus", () => {
    const baseline = oneProjectCorpus();
    const candidate = structuredClone(baseline);
    candidate.corpusId = "revision-candidate";
    const measure = candidate.projects[0].tasks.find((task: any) => task.id === "measure-deck");
    measure.estimatedHours += 2;
    const before = structuredClone(baseline);
    const after = structuredClone(candidate);

    const preview = previewProjectRevision({ contractVersion: "1.0", baseline, candidate });

    expect(preview).toMatchObject({
      committed: false,
      changed: true,
      projectChanges: { addedIds: [], removedIds: [], commonIds: ["third-space-deck-mobility"] }
    });
    expect(preview.previewHash).toHaveLength(64);
    expect(preview.impacts[0]).toMatchObject({
      changeKind: "updated",
      comparisonScope: "all_declared_routes",
      selectedRoute: { changed: false },
      sourceTasks: { updatedIds: ["measure-deck"] },
      activeTasks: { addedIds: [], removedIds: [] },
      criticalPath: { hoursDelta: 2 }
    });
    expect(preview.impacts[0].routes.updatedIds.length).toBeGreaterThan(0);
    expect(preview.impacts[0].selectedRouteMeasures).toEqual(expect.arrayContaining([
      { measure: "total_task_hours", before: expect.any(Number), after: expect.any(Number), delta: 2 }
    ]));
    expect(baseline).toEqual(before);
    expect(candidate).toEqual(after);
  });

  it("discloses added and removed projects and keeps bounded comparisons scoped", () => {
    const baseline = oneProjectCorpus();
    const candidate = structuredClone(baseline);
    candidate.projects[0].routeSearch = { strategy: "deterministic_beam", beamWidth: 2 };
    candidate.projects[0].maxRouteCombinations = 2;
    const added = structuredClone(candidate.projects[0]);
    added.projectId = "new-project";
    added.title = "New project";
    candidate.projects.push(added);

    const preview = previewProjectRevision({ baseline, candidate });

    expect(preview.projectChanges.addedIds).toEqual(["new-project"]);
    expect(preview.impacts.find((impact) => impact.projectId === "new-project")).toMatchObject({ changeKind: "added" });
    expect(preview.impacts.find((impact) => impact.projectId === "third-space-deck-mobility")).toMatchObject({
      changeKind: "updated",
      comparisonScope: "evaluated_candidates_only"
    });
  });
});
