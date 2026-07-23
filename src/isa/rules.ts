import { z } from "zod";
import { canonicalJson, domainSeparatedHash } from "./canonical.js";

export const ISA_APPLICABILITY_LANGUAGE = "isa-applicability/1" as const;
export const ISA_COMPOSITION_LANGUAGE = "isa-composition/1" as const;

export type RuleLiteral = string | number | boolean | null;
export type ApplicabilityExpression =
  | { op: "all"; args: ApplicabilityExpression[] }
  | { op: "any"; args: ApplicabilityExpression[] }
  | { op: "not"; arg: ApplicabilityExpression }
  | { op: "eq"; path: string; value: RuleLiteral }
  | { op: "in"; path: string; values: RuleLiteral[] }
  | { op: "exists"; path: string }
  | { op: "gt" | "gte" | "lt" | "lte"; path: string; value: number | string };

const literalSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
const pathSchema = z.string().regex(/^(route|decision|season|state|event|authority|phase)(\.[A-Za-z0-9_-]+)+$/);

/** Strict recursive syntax for the side-effect-free v1 applicability language. */
export const applicabilityExpressionSchema: z.ZodType<ApplicabilityExpression> = z.lazy(() => z.discriminatedUnion("op", [
  z.object({ op: z.literal("all"), args: z.array(applicabilityExpressionSchema).min(1).max(100) }).strict(),
  z.object({ op: z.literal("any"), args: z.array(applicabilityExpressionSchema).min(1).max(100) }).strict(),
  z.object({ op: z.literal("not"), arg: applicabilityExpressionSchema }).strict(),
  z.object({ op: z.literal("eq"), path: pathSchema, value: literalSchema }).strict(),
  z.object({ op: z.literal("in"), path: pathSchema, values: z.array(literalSchema).min(1).max(100) }).strict(),
  z.object({ op: z.literal("exists"), path: pathSchema }).strict(),
  z.object({ op: z.enum(["gt", "gte", "lt", "lte"]), path: pathSchema, value: z.union([z.number().finite(), z.string()]) }).strict()
]));

export type ApplicabilityState = "active" | "inactive" | "indeterminate" | "error";

export type ApplicabilityReceipt = {
  languageVersion: typeof ISA_APPLICABILITY_LANGUAGE;
  inputHash: string;
  normalizedExpression: ApplicabilityExpression;
  state: ApplicabilityState;
  nodesVisited: number;
  diagnostic?: string;
};

/** Normalize commutative rule nodes so formatting and input order cannot change semantic hashes. */
export function normalizeApplicability(expression: ApplicabilityExpression): ApplicabilityExpression {
  if (expression.op === "all" || expression.op === "any") {
    const args = expression.args.map(normalizeApplicability).sort((left, right) =>
      canonicalJson(left).localeCompare(canonicalJson(right))
    );
    return { op: expression.op, args };
  }
  if (expression.op === "not") return { op: "not", arg: normalizeApplicability(expression.arg) };
  if (expression.op === "in") {
    return { ...expression, values: [...expression.values].sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right))) };
  }
  return { ...expression };
}

function valueAtPath(context: Record<string, unknown>, path: string): { found: boolean; value?: unknown } {
  let value: unknown = context;
  for (const segment of path.split(".")) {
    if (typeof value !== "object" || value === null || !Object.prototype.hasOwnProperty.call(value, segment)) {
      return { found: false };
    }
    value = (value as Record<string, unknown>)[segment];
  }
  return { found: true, value };
}

function invert(state: ApplicabilityState): ApplicabilityState {
  if (state === "active") return "inactive";
  if (state === "inactive") return "active";
  return state;
}

/** Evaluate a frozen applicability AST under explicit node/depth budgets and no ambient inputs. */
export function evaluateApplicability(
  input: ApplicabilityExpression,
  context: Record<string, unknown>,
  budget: { maxNodes: number; maxDepth: number } = { maxNodes: 500, maxDepth: 20 }
): ApplicabilityReceipt {
  const parsed = applicabilityExpressionSchema.parse(input);
  const normalizedExpression = normalizeApplicability(parsed);
  let nodesVisited = 0;
  const evaluate = (expression: ApplicabilityExpression, depth: number): ApplicabilityState => {
    nodesVisited += 1;
    if (nodesVisited > budget.maxNodes || depth > budget.maxDepth) return "error";
    if (expression.op === "not") return invert(evaluate(expression.arg, depth + 1));
    if (expression.op === "all" || expression.op === "any") {
      const states = expression.args.map((argument) => evaluate(argument, depth + 1));
      if (states.includes("error")) return "error";
      if (expression.op === "all") {
        if (states.includes("inactive")) return "inactive";
        return states.every((state) => state === "active") ? "active" : "indeterminate";
      }
      if (states.includes("active")) return "active";
      return states.every((state) => state === "inactive") ? "inactive" : "indeterminate";
    }
    const found = valueAtPath(context, expression.path);
    if (expression.op === "exists") return found.found ? "active" : "inactive";
    if (!found.found) return "indeterminate";
    if (expression.op === "eq") return Object.is(found.value, expression.value) ? "active" : "inactive";
    if (expression.op === "in") return expression.values.some((value) => Object.is(value, found.value)) ? "active" : "inactive";
    if ((typeof found.value !== "number" && typeof found.value !== "string") || typeof found.value !== typeof expression.value) {
      return "indeterminate";
    }
    if (expression.op === "gt") return found.value > expression.value ? "active" : "inactive";
    if (expression.op === "gte") return found.value >= expression.value ? "active" : "inactive";
    if (expression.op === "lt") return found.value < expression.value ? "active" : "inactive";
    return found.value <= expression.value ? "active" : "inactive";
  };
  const state = evaluate(normalizedExpression, 1);
  return {
    languageVersion: ISA_APPLICABILITY_LANGUAGE,
    inputHash: domainSeparatedHash("omnplanning:isa:applicability-input:v1\0", "isa-app-input-v1:", {
      expression: normalizedExpression,
      context,
      budget
    }),
    normalizedExpression,
    state,
    nodesVisited,
    ...(state === "error" ? { diagnostic: "Applicability evaluation exhausted its node/depth budget." } : {})
  };
}

export type CompositionPolicy = { operator: "all" } | { operator: "any" } | { operator: "at_least"; threshold: number };
export type ComposedChildState = {
  criterionId: string;
  applicability: ApplicabilityState;
  satisfaction: "not_evaluated" | "holds" | "does_not_hold" | "partially_observed" | "indeterminate" | "disputed";
  evidenceCurrent: boolean;
};

export type CompositionReceipt = {
  languageVersion: typeof ISA_COMPOSITION_LANGUAGE;
  result: "true" | "false" | "unresolved";
  trueCount: number;
  falseCount: number;
  unresolvedCount: number;
  inactiveCount: number;
  children: Array<ComposedChildState & { normalizedTruth: "true" | "false" | "unresolved" | "inactive" }>;
};

/** Compose criterion projections without turning stale, disputed, or missing evidence into truth values. */
export function composeCriterionStates(
  policy: CompositionPolicy,
  children: ComposedChildState[],
  containerApplicability: ApplicabilityState = "active"
): CompositionReceipt {
  if (policy.operator === "at_least" && (!Number.isSafeInteger(policy.threshold) || policy.threshold < 1)) {
    throw new TypeError("at_least threshold must be a positive integer");
  }
  const normalized = children.map((child) => {
    let normalizedTruth: "true" | "false" | "unresolved" | "inactive" = "unresolved";
    if (child.applicability === "inactive") normalizedTruth = "inactive";
    else if (child.applicability === "active" && child.evidenceCurrent && child.satisfaction === "holds") normalizedTruth = "true";
    else if (child.applicability === "active" && child.evidenceCurrent && child.satisfaction === "does_not_hold") normalizedTruth = "false";
    return { ...child, normalizedTruth };
  });
  const active = normalized.filter((child) => child.normalizedTruth !== "inactive");
  const trueCount = active.filter((child) => child.normalizedTruth === "true").length;
  const falseCount = active.filter((child) => child.normalizedTruth === "false").length;
  const unresolvedCount = active.length - trueCount - falseCount;
  let result: "true" | "false" | "unresolved" = "unresolved";
  if (active.length > 0) {
    if (policy.operator === "all") result = falseCount > 0 ? "false" : unresolvedCount === 0 ? "true" : "unresolved";
    else if (policy.operator === "any") result = trueCount > 0 ? "true" : unresolvedCount === 0 ? "false" : "unresolved";
    else if (trueCount >= policy.threshold) result = "true";
    else if (trueCount + unresolvedCount < policy.threshold) result = "false";
  } else if (containerApplicability === "inactive") {
    result = "unresolved";
  }
  return {
    languageVersion: ISA_COMPOSITION_LANGUAGE,
    result,
    trueCount,
    falseCount,
    unresolvedCount,
    inactiveCount: normalized.length - active.length,
    children: normalized
  };
}
