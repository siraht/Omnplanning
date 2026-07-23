import { describe, expect, it } from "vitest";
import { composeCriterionStates, evaluateApplicability, normalizeApplicability } from "../src/isa/rules.js";

describe("ISA applicability language", () => {
  it("evaluates only frozen allowlisted context paths", () => {
    const result = evaluateApplicability(
      { op: "all", args: [
        { op: "eq", path: "route.id", value: "route-a" },
        { op: "in", path: "phase.name", values: ["delivery", "build"] }
      ] },
      { route: { id: "route-a" }, phase: { name: "build" } }
    );
    expect(result.state).toBe("active");
    expect(result.languageVersion).toBe("isa-applicability/1");
    expect(result.inputHash).toMatch(/^isa-app-input-v1:[a-f0-9]{64}$/);
  });

  it("preserves missing values and budget exhaustion as non-activation", () => {
    expect(evaluateApplicability({ op: "eq", path: "decision.id", value: "d1" }, {}).state).toBe("indeterminate");
    const nested = { op: "not", arg: { op: "not", arg: { op: "exists", path: "state.ready" } } } as const;
    expect(evaluateApplicability(nested, {}, { maxNodes: 2, maxDepth: 10 })).toMatchObject({
      state: "error",
      diagnostic: expect.stringContaining("budget")
    });
  });

  it("normalizes commutative arguments and membership values", () => {
    const left = normalizeApplicability({ op: "all", args: [
      { op: "eq", path: "route.id", value: "a" },
      { op: "in", path: "phase.name", values: ["z", "a"] }
    ] });
    const right = normalizeApplicability({ op: "all", args: [
      { op: "in", path: "phase.name", values: ["a", "z"] },
      { op: "eq", path: "route.id", value: "a" }
    ] });
    expect(left).toEqual(right);
  });
});

describe("uncertainty-preserving criterion composition", () => {
  const child = (id: string, satisfaction: "holds" | "does_not_hold" | "indeterminate", evidenceCurrent = true) => ({
    criterionId: id,
    applicability: "active" as const,
    satisfaction,
    evidenceCurrent
  });

  it("implements all and any without coercing unresolved children", () => {
    expect(composeCriterionStates({ operator: "all" }, [child("a", "holds"), child("b", "indeterminate")]).result).toBe("unresolved");
    expect(composeCriterionStates({ operator: "all" }, [child("a", "does_not_hold"), child("b", "indeterminate")]).result).toBe("false");
    expect(composeCriterionStates({ operator: "any" }, [child("a", "holds"), child("b", "indeterminate")]).result).toBe("true");
    expect(composeCriterionStates({ operator: "any" }, [child("a", "does_not_hold"), child("b", "does_not_hold")]).result).toBe("false");
  });

  it("bounds at_least truth and falsehood around the unresolved frontier", () => {
    expect(composeCriterionStates({ operator: "at_least", threshold: 2 }, [
      child("a", "holds"), child("b", "holds"), child("c", "indeterminate")
    ]).result).toBe("true");
    expect(composeCriterionStates({ operator: "at_least", threshold: 3 }, [
      child("a", "holds"), child("b", "does_not_hold"), child("c", "indeterminate")
    ]).result).toBe("false");
    expect(composeCriterionStates({ operator: "at_least", threshold: 2 }, [
      child("a", "holds"), child("b", "does_not_hold"), child("c", "indeterminate")
    ]).result).toBe("unresolved");
  });

  it("never treats stale truth or an empty active set as satisfied", () => {
    expect(composeCriterionStates({ operator: "all" }, [child("a", "holds", false)]).result).toBe("unresolved");
    expect(composeCriterionStates({ operator: "all" }, []).result).toBe("unresolved");
  });
});
