// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectCorpusRequestSchema } from "../../src/planning/projectDecomposition";
import { AuthoredProjectCorpus, GuidedProjectAuthor } from "./GuidedProjectAuthor";

afterEach(cleanup);

describe("guided project authoring", () => {
  it("turns tabular task intake into editable atomic work without losing task-specific evidence", () => {
    render(<GuidedProjectAuthor onAnalyze={async () => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Start structured authoring" }));
    fireEvent.click(screen.getByRole("button", { name: "3 · Work" }));
    const rows = Array.from({ length: 10 }, (_, index) =>
      `Verify delivery unit ${index + 1} | Delivery | Operator | ${index + 1} | Accepted unit ${index + 1} | Acceptance record ${index + 1}${index ? ` | task-${String(index).padStart(2, "0")}` : ""}`
    ).join("\n");
    fireEvent.change(screen.getByLabelText("Task rows"), { target: { value: rows } });
    expect(screen.getByText("10 parsed rows")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use these task rows" }));

    expect(screen.getAllByLabelText("Task label")[0]).toHaveValue("Verify delivery unit 1");
    expect(screen.getAllByLabelText(/^Completion evidence/)[9]).toHaveValue("Acceptance record 10");
    expect(screen.getAllByLabelText("Dependency task IDs")[9]).toHaveValue("task-09");
  });

  it("builds a valid inspectable corpus from structured outcome, decision, and task fields", async () => {
    const onAnalyze = vi.fn(async (_corpus: AuthoredProjectCorpus) => undefined);
    render(<GuidedProjectAuthor onAnalyze={onAnalyze} />);

    fireEvent.click(screen.getByRole("button", { name: "Start structured authoring" }));
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Launch the complete website" } });
    fireEvent.change(screen.getByLabelText("Observable outcome"), { target: { value: "A client-approved website is live and monitored." } });
    fireEvent.change(screen.getByLabelText("Current state"), { target: { value: "Discovery is complete; delivery work has not started." } });
    fireEvent.change(screen.getByLabelText(/^Success criteria/), { target: { value: "Client accepts production\nAll launch checks pass" } });

    fireEvent.click(screen.getByRole("button", { name: "2 · Routes" }));
    fireEvent.change(screen.getByLabelText("Decision question"), { target: { value: "How should content be delivered?" } });
    const optionLabels = screen.getAllByLabelText("Option label");
    fireEvent.change(optionLabels[0], { target: { value: "Deliver content in phases" } });
    fireEvent.change(optionLabels[1], { target: { value: "Complete content before implementation" } });

    fireEvent.click(screen.getByRole("button", { name: "3 · Work" }));
    fireEvent.click(screen.getByLabelText("Schedule every route against shared capacity"));
    expect(screen.getAllByLabelText("Primary operator capacity units / period")).toHaveLength(10);
    const labels = screen.getAllByLabelText("Task label");
    const workstreams = screen.getAllByLabelText("Workstream");
    const owners = screen.getAllByLabelText("Owner");
    const deliverables = screen.getAllByLabelText("One deliverable");
    const evidence = screen.getAllByLabelText(/^Completion evidence/);
    for (let index = 0; index < 10; index += 1) {
      fireEvent.change(labels[index], { target: { value: `Complete launch unit ${index + 1}` } });
      fireEvent.change(workstreams[index], { target: { value: index < 5 ? "Design" : "Delivery" } });
      fireEvent.change(owners[index], { target: { value: "Project owner" } });
      fireEvent.change(deliverables[index], { target: { value: `Accepted artifact ${index + 1}` } });
      fireEvent.change(evidence[index], { target: { value: `Reviewer acceptance record ${index + 1}` } });
    }
    fireEvent.change(screen.getByLabelText("Planning periods"), { target: { value: "52" } });
    fireEvent.change(screen.getAllByLabelText("Execution pattern")[0], { target: { value: "recurring" } });
    fireEvent.change(screen.getByLabelText("Occurrences per year"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Ends in year"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Lifecycle state"), { target: { value: "piloting" } });
    fireEvent.change(screen.getByLabelText("Lifecycle rationale"), { target: { value: "Run a reversible quarterly pilot." } });
    fireEvent.change(screen.getByLabelText("Evidence reviewed for continuation"), { target: { value: "Quarterly outcome review" } });
    fireEvent.change(screen.getByLabelText("Continue when"), { target: { value: "The practice produces useful evidence" } });
    fireEvent.change(screen.getByLabelText("Pause when"), { target: { value: "Protected delivery capacity is threatened" } });
    fireEvent.change(screen.getByLabelText("Stop when"), { target: { value: "Two reviews show no useful effect" } });
    fireEvent.change(screen.getAllByLabelText(/^Alternative prerequisite groups/)[9], { target: { value: "task-01, task-02" } });

    fireEvent.click(screen.getByRole("button", { name: "4 · Review" }));
    fireEvent.change(screen.getByLabelText("cost weight"), { target: { value: "20" } });
    expect(screen.getByRole("heading", { name: "Ready to enumerate routes" })).toBeInTheDocument();
    const analyze = screen.getByRole("button", { name: /Build and analyze project/ });
    expect(analyze).toBeEnabled();
    fireEvent.click(analyze);

    await waitFor(() => expect(onAnalyze).toHaveBeenCalledOnce());
    const corpus = onAnalyze.mock.calls[0][0];
    expect(projectCorpusRequestSchema.safeParse(corpus)).toMatchObject({ success: true });
    expect(corpus).toMatchObject({
      contractVersion: "1.0",
      projects: [{
        title: "Launch the complete website",
        successCriteria: ["Client accepts production", "All launch checks pass"],
        decisions: [{ question: "How should content be delivered?" }],
        executionModel: {
          periods: 52,
          periodsPerYear: 52,
          resources: [{ id: "operator", capacityPerPeriod: 1 }]
        },
        decisionRule: { weights: { cost: 20 } },
        minimumAtomicTasks: 10
      }]
    });
    expect((corpus.projects[0].tasks as Array<Record<string, unknown>>)).toHaveLength(10);
    expect((corpus.projects[0].tasks as Array<Record<string, unknown>>)[0]).toMatchObject({
      label: "Complete launch unit 1",
      singleOutcome: true,
      independentlyCompletable: true,
      schedule: { resourceRequirements: { operator: 1 }, durationPeriods: 1 },
      completionEvidence: ["Reviewer acceptance record 1"]
    });
    expect((corpus.projects[0].tasks as Array<Record<string, any>>)[0]).toMatchObject({
      executionPattern: "recurring",
      cadence: {
        occurrencesPerYear: 4,
        lifecycle: { status: "piloting", rationale: "Run a reversible quarterly pilot." },
        continuationRule: { reviewEveryOccurrences: 1 }
      }
    });
    expect((corpus.projects[0].tasks as Array<Record<string, any>>)[9]).toMatchObject({ dependencyGroups: [["task-01", "task-02"]] });
  });
});
