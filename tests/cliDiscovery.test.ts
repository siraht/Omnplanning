import { describe, expect, it } from "vitest";
import { capabilityDocument, completionScript, contractJsonSchema, contractNames, robotGuide } from "../src/cliDiscovery.js";

describe("CLI discovery", () => {
  it("publishes deterministic commands, contracts, exits, and safety boundaries", () => {
    const document = capabilityDocument("0.1.0") as {
      commands: Array<{ name: string }>;
      contracts: Array<{ name: string }>;
      exitCodes: unknown[];
      environment: Array<{ name: string }>;
      boundaries: string[];
    };
    expect(document.commands.map((command) => command.name)).toContain("triage");
    expect(document.commands.map((command) => command.name)).toContain("project-analyze");
    expect(document.commands.map((command) => command.name)).toContain("project-revision-preview");
    expect(document.commands.map((command) => command.name)).toContain("method-task-preview");
    expect(document.commands.map((command) => command.name)).toContain("debt-approve");
    expect(document.commands.map((command) => command.name)).toContain("portfolio-analyze");
    expect(document.commands.map((command) => command.name)).toContain("ideal-state approve");
    expect(document.contracts.map((contract) => contract.name)).toContain("planning-portfolio");
    expect(document.contracts.map((contract) => contract.name)).toContain("ideal-state-authoring");
    expect(document.contracts.map((contract) => contract.name)).toEqual(contractNames());
    expect(document.exitCodes).toHaveLength(3);
    expect(document.environment.map((entry) => entry.name)).toContain("SOURCE_DATE_EPOCH");
    expect(document.boundaries.join(" ")).toContain("conditional");
  });

  it("emits live JSON Schemas and rejects unknown contracts pedagogically", () => {
    expect(contractJsonSchema("debt-payoff")).toMatchObject({
      $id: "https://omnplanning.local/contracts/debt-payoff.schema.json",
      type: "object"
    });
    expect(contractJsonSchema("debt-payoff-approval")).toMatchObject({
      $id: "https://omnplanning.local/contracts/debt-payoff-approval.schema.json",
      type: "object"
    });
    expect(contractJsonSchema("project-corpus")).toMatchObject({
      $id: "https://omnplanning.local/contracts/project-corpus.schema.json",
      type: "object"
    });
    expect(contractJsonSchema("project-revision")).toMatchObject({
      $id: "https://omnplanning.local/contracts/project-revision.schema.json",
      type: "object"
    });
    expect(contractJsonSchema("method-task-proposal")).toMatchObject({
      $id: "https://omnplanning.local/contracts/method-task-proposal.schema.json",
      type: "object"
    });
    expect(contractJsonSchema("planning-portfolio")).toMatchObject({
      $id: "https://omnplanning.local/contracts/planning-portfolio.schema.json",
      type: "object"
    });
    expect(contractJsonSchema("ideal-state-authoring")).toMatchObject({
      $id: "https://omnplanning.local/contracts/ideal-state-authoring.schema.json",
      type: "object"
    });
    expect(() => contractJsonSchema("imaginary")).toThrow(/choose one of/);
  });

  it("generates paste-ready guidance and completions for supported shells", () => {
    expect(robotGuide("0.1.0")).toContain("Safe operating loop");
    expect(robotGuide("0.1.0")).toContain("life-goal-dogfood-corpus.json");
    expect(robotGuide("0.1.0")).toContain("portfolio-workflows.json");
    expect(completionScript("bash")).toContain("complete -F");
    expect(completionScript("zsh")).toContain("#compdef");
    expect(completionScript("fish")).toContain("complete -c omnplan-v2");
    expect(() => completionScript("powershell")).toThrow(/bash, zsh, or fish/);
  });
});
