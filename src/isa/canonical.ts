import { createHash } from "node:crypto";

/** JSON values accepted by the ISA canonicalization profile. */
export type CanonicalJson = null | boolean | number | string | CanonicalJson[] | { [key: string]: CanonicalJson };

/** Compare strings by Unicode code point rather than ambient locale. */
function compareCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(left, (value) => value.codePointAt(0) as number);
  const rightPoints = Array.from(right, (value) => value.codePointAt(0) as number);
  for (let index = 0; index < Math.min(leftPoints.length, rightPoints.length); index += 1) {
    if (leftPoints[index] !== rightPoints[index]) return leftPoints[index] - rightPoints[index];
  }
  return leftPoints.length - rightPoints.length;
}

/** Serialize the finite, side-effect-free ISA canonical JSON subset. */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>();
  const visit = (candidate: unknown, path: string): string => {
    if (candidate === null) return "null";
    if (typeof candidate === "string" || typeof candidate === "boolean") return JSON.stringify(candidate);
    if (typeof candidate === "number") {
      if (!Number.isFinite(candidate)) throw new TypeError(`${path} contains a non-finite number`);
      return Object.is(candidate, -0) ? "0" : JSON.stringify(candidate);
    }
    if (typeof candidate !== "object") {
      throw new TypeError(`${path} contains unsupported ${typeof candidate} data`);
    }
    if (ancestors.has(candidate)) throw new TypeError(`${path} contains a reference cycle`);
    ancestors.add(candidate);
    try {
      if (Array.isArray(candidate)) {
        return `[${candidate.map((item, index) => visit(item, `${path}[${index}]`)).join(",")}]`;
      }
      const prototype = Object.getPrototypeOf(candidate);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError(`${path} must contain only plain JSON objects`);
      }
      const record = candidate as Record<string, unknown>;
      const keys = Object.keys(record).sort(compareCodePoints);
      return `{${keys.map((key) => `${JSON.stringify(key)}:${visit(record[key], `${path}.${key}`)}`).join(",")}}`;
    } finally {
      ancestors.delete(candidate);
    }
  };
  return visit(value, "$");
}

/** Hash a canonical JSON document with an explicit semantic domain and public prefix. */
export function domainSeparatedHash(domain: string, prefix: string, value: unknown): string {
  if (!domain.endsWith("\0")) throw new TypeError("hash domain must end with a NUL separator");
  const digest = createHash("sha256").update(domain, "utf8").update(canonicalJson(value), "utf8").digest("hex");
  return `${prefix}${digest}`;
}

/** Compute the exact v1 hash echoed by an Omndiction analysis receipt. */
export function analysisPurposeSliceHash(value: unknown): string {
  return domainSeparatedHash("omnplanning:analysis-purpose-slice:v1\0", "aps-v1:", value);
}

/** Compute an immutable v1 Omndiction analysis-receipt hash. */
export function analysisReceiptHash(value: unknown): string {
  return domainSeparatedHash("omndiction:analysis-receipt:v1\0", "ar-v1:", value);
}
