// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { projectCorpusRequestSchema } from "../../src/planning/projectDecomposition";
import { AuthoredProjectCorpus, GuidedProjectAuthor } from "./GuidedProjectAuthor";

afterEach(cleanup);

describe("guided project authoring", () => {
  it("preserves method proposal identifiers and ordering while leaving proof fields incomplete", async () => {
    render(<GuidedProjectAuthor onAnalyze={async () => undefined} artifactTaskIntake={{
      proposalHash: "method-proposal-hash",
      sourceLabel: "Planning method request · goal regression",
      tasks: [
        { candidateId: "method-investigate-1", label: "Investigate", workstream: "Method · goal regression", owner: "Unassigned", defaultHours: 1, dependencyCandidateIds: [] },
        { candidateId: "method-execute-1", label: "Execute", workstream: "Method · goal regression", owner: "Unassigned", defaultHours: 1, dependencyCandidateIds: ["method-investigate-1"] }
      ]
    }} />);

    expect(await screen.findByRole("heading", { name: "Author the decision and execution tree" })).toBeInTheDocument();
    expect(screen.getAllByLabelText("Task ID")[0]).toHaveValue("method-investigate-1");
    expect(screen.getAllByLabelText("Task ID")[1]).toHaveValue("method-execute-1");
    expect(screen.getAllByLabelText("Dependency task IDs")[1]).toHaveValue("method-investigate-1");
    expect(screen.getAllByLabelText("One deliverable")[0]).toHaveValue("");
    expect(screen.getByText(/readiness checks remain/)).toBeInTheDocument();
  });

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

    fireEvent.click(screen.getByRole("button", { name: "5 · Review" }));
    fireEvent.change(screen.getByLabelText("cost weight"), { target: { value: "20" } });
    fireEvent.change(screen.getByRole("combobox", { name: /Route search/ }), { target: { value: "constraint_pruned" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: /Partial-search node budget/ }), { target: { value: "4321" } });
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
        routeSearch: { strategy: "constraint_pruned", maxExpandedNodes: 4321 },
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
  }, 15_000);

  it("authors a schema-valid long-horizon direction with explicit practices, supports, and review policy", async () => {
    const onAnalyze = vi.fn(async (_corpus: AuthoredProjectCorpus) => undefined);
    render(<GuidedProjectAuthor onAnalyze={onAnalyze} />);
    fireEvent.click(screen.getByRole("button", { name: "Start structured authoring" }));
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Build a durable life direction" } });
    fireEvent.change(screen.getByLabelText("Observable outcome"), { target: { value: "Evidence shows a useful and livable direction over ten years." } });
    fireEvent.change(screen.getByLabelText("Current state"), { target: { value: "The direction and its supporting practices have not been jointly specified." } });
    fireEvent.change(screen.getByLabelText(/^Success criteria/), { target: { value: "Protected floors remain intact\nQuarterly evidence supports continuation" } });
    fireEvent.click(screen.getByLabelText("Model this as a one-to-twenty-year life direction"));

    fireEvent.click(screen.getByRole("button", { name: "2 · Routes" }));
    fireEvent.change(screen.getByLabelText("Decision question"), { target: { value: "Which operating posture should guide the first season?" } });
    const optionLabels = screen.getAllByLabelText("Option label");
    fireEvent.change(optionLabels[0], { target: { value: "Small reversible practices" } });
    fireEvent.change(optionLabels[1], { target: { value: "Concentrated change program" } });

    fireEvent.click(screen.getByRole("button", { name: "3 · Work" }));
    fireEvent.click(screen.getByLabelText("Schedule every route against shared capacity"));
    fireEvent.change(screen.getByLabelText("Planning periods"), { target: { value: "520" } });
    const labels = screen.getAllByLabelText("Task label");
    const workstreams = screen.getAllByLabelText("Workstream");
    const owners = screen.getAllByLabelText("Owner");
    const deliverables = screen.getAllByLabelText("One deliverable");
    const evidence = screen.getAllByLabelText(/^Completion evidence/);
    for (let index = 0; index < 10; index += 1) {
      fireEvent.change(labels[index], { target: { value: `Advance life architecture unit ${index + 1}` } });
      fireEvent.change(workstreams[index], { target: { value: index < 3 ? "Practice" : "Conditions" } });
      fireEvent.change(owners[index], { target: { value: "Direction owner" } });
      fireEvent.change(deliverables[index], { target: { value: `Reviewed life artifact ${index + 1}` } });
      fireEvent.change(evidence[index], { target: { value: `Accepted evidence record ${index + 1}` } });
    }
    const patterns = screen.getAllByLabelText("Execution pattern");
    for (let index = 0; index < 3; index += 1) fireEvent.change(patterns[index], { target: { value: "recurring" } });
    const frequencies = screen.getAllByLabelText("Occurrences per year");
    const ends = screen.getAllByLabelText("Ends in year");
    const states = screen.getAllByLabelText("Lifecycle state");
    const rationales = screen.getAllByLabelText("Lifecycle rationale");
    const reviewEvidence = screen.getAllByLabelText("Evidence reviewed for continuation");
    const continuation = screen.getAllByLabelText("Continue when");
    const pauses = screen.getAllByLabelText("Pause when");
    const stops = screen.getAllByLabelText("Stop when");
    [12, 4, 1].forEach((frequency, index) => {
      fireEvent.change(frequencies[index], { target: { value: String(frequency) } });
      fireEvent.change(ends[index], { target: { value: "10" } });
      fireEvent.change(states[index], { target: { value: "active" } });
      fireEvent.change(rationales[index], { target: { value: "Explicitly continued by the direction owner." } });
      fireEvent.change(reviewEvidence[index], { target: { value: "Current condition evidence" } });
      fireEvent.change(continuation[index], { target: { value: "Evidence remains useful" } });
      fireEvent.change(pauses[index], { target: { value: "A protected floor needs capacity" } });
      fireEvent.change(stops[index], { target: { value: "Repeated reviews show harm" } });
    });
    const desiredLinks = screen.getAllByLabelText("Desired-condition IDs");
    const traitLinks = screen.getAllByLabelText("Chosen-practice IDs");
    const supportLinks = screen.getAllByLabelText("Supporting-condition IDs");
    fireEvent.change(desiredLinks[0], { target: { value: "condition-a" } });
    fireEvent.change(desiredLinks[1], { target: { value: "condition-b" } });
    fireEvent.change(desiredLinks[2], { target: { value: "condition-c" } });
    fireEvent.change(traitLinks[0], { target: { value: "practice-a" } });
    fireEvent.change(traitLinks[1], { target: { value: "practice-b" } });
    fireEvent.change(traitLinks[2], { target: { value: "practice-c" } });
    fireEvent.change(supportLinks[0], { target: { value: "support-a, support-d" } });
    fireEvent.change(supportLinks[1], { target: { value: "support-b" } });
    fireEvent.change(supportLinks[2], { target: { value: "support-c, support-e" } });

    fireEvent.click(screen.getByRole("button", { name: "4 · Life architecture" }));
    fireEvent.change(screen.getByLabelText(/^Chosen values/), { target: { value: "care\nagency\ntruth" } });
    fireEvent.change(screen.getByLabelText(/^Anti-goals/), { target: { value: "Externalize unwanted obligations" } });
    fireEvent.change(screen.getByLabelText(/^Desired conditions/), { target: { value: [
      "condition-a | Stable wellbeing | health | 3 | Baseline recorded | Four healthy quarterly reviews",
      "condition-b | Trusted relationships | relationships | 5 | Relationship inventory | Mutual support evidence",
      "condition-c | Meaningful contribution | work | 8 | Contribution log | Beneficiary evidence"
    ].join("\n") } });
    fireEvent.change(screen.getByLabelText(/^Protected floors/), { target: { value: "protect-health | Health floor | Recovery capacity declines | task-04\nprotect-integrity | Integrity floor | Commitments diverge from actions | task-05" } });
    fireEvent.change(screen.getByLabelText(/^Explicitly chosen practices/), { target: { value: [
      "practice-a | Consistent | Repetition compounds | task-01 | Chosen in annual review | Practice completed, Miss repaired | Repeated avoidance",
      "practice-b | Discerning | Tradeoffs need judgment | task-02 | Chosen in annual review | Tradeoff reviewed, Low-value work declined | Default yes",
      "practice-c | Adaptive | Conditions change | task-03 | Chosen in annual review | Plan revised, Invalid assumption retired | Stale plan defended"
    ].join("\n") } });
    fireEvent.change(screen.getByLabelText(/^Supporting conditions/), { target: { value: [
      "support-a | Reflection time | environmental | established | | task-01 | Calendar block retained",
      "support-b | Honest feedback | relational | established | | task-02 | Feedback received",
      "support-c | Review system | system | established | | task-03 | Review completed",
      "support-d | Usable environment | environmental | established | | task-01 | Environment supports practice",
      "support-e | Decision skill | skill | established | | task-03 | Tradeoffs recorded"
    ].join("\n") } });
    fireEvent.change(screen.getByLabelText(/^Persistent tensions/), { target: { value: "tension-a | Growth and rest | growth | recovery | Recovery floors dominate optional growth | task-02\ntension-b | Self and others | agency | care | Consent and minimum self-care govern | task-03" } });
    fireEvent.change(screen.getByLabelText("Monthly review task IDs"), { target: { value: "task-01" } });
    fireEvent.change(screen.getByLabelText("Quarterly review task IDs"), { target: { value: "task-02" } });
    fireEvent.change(screen.getByLabelText("Annual review task IDs"), { target: { value: "task-03" } });
    fireEvent.change(screen.getByLabelText(/^Replan triggers/), { target: { value: "A protected floor fails\nA major role changes\nA route assumption is disproven" } });

    fireEvent.click(screen.getByRole("button", { name: "5 · Review" }));
    expect(screen.getByRole("heading", { name: "Ready to enumerate routes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Build and analyze project/ }));
    await waitFor(() => expect(onAnalyze).toHaveBeenCalledOnce());
    const authored = onAnalyze.mock.calls[0][0];
    expect(projectCorpusRequestSchema.safeParse(authored)).toMatchObject({ success: true });
    expect(authored.projects[0]).toMatchObject({
      lifeGoalProfile: {
        horizonYears: 10,
        values: ["care", "agency", "truth"],
        antiGoals: ["Externalize unwanted obligations"],
        reviewSystem: { monthlyTaskIds: ["task-01"], quarterlyTaskIds: ["task-02"], annualTaskIds: ["task-03"] }
      }
    });
    expect((authored.projects[0].lifeGoalProfile as Record<string, any>).identityTraits).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "practice-a", choiceEvidence: "Chosen in annual review" })
    ]));
  }, 15_000);
});
