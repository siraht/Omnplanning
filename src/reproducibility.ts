import { createHash } from "node:crypto";

export type ReproducibleIdentity = {
  now?: Date;
  idFactory?: () => string;
};

/** Parse SOURCE_DATE_EPOCH as an exact UTC instant for reproducible CLI output. */
export function sourceDateEpoch(environment: NodeJS.ProcessEnv = process.env): Date | undefined {
  const value = environment.SOURCE_DATE_EPOCH;
  if (value === undefined || value === "") return undefined;
  if (!/^\d+$/.test(value)) {
    throw new Error("SOURCE_DATE_EPOCH must be a non-negative integer number of Unix seconds.");
  }
  const milliseconds = Number(value) * 1_000;
  const instant = new Date(milliseconds);
  if (!Number.isSafeInteger(milliseconds) || Number.isNaN(instant.getTime())) {
    throw new Error("SOURCE_DATE_EPOCH is outside the supported JavaScript date range.");
  }
  return instant;
}

/** Build a deterministic RFC 4122-shaped identifier stream from one frozen seed. */
export function deterministicUuidFactory(seed: string): () => string {
  let sequence = 0;
  return () => {
    const bytes = Buffer.from(createHash("sha256").update(`${seed}\0${sequence++}`).digest().subarray(0, 16));
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

/** Return deterministic time and identifiers only when SOURCE_DATE_EPOCH is explicitly set. */
export function reproducibleIdentity(
  seed: string,
  environment: NodeJS.ProcessEnv = process.env
): ReproducibleIdentity {
  const now = sourceDateEpoch(environment);
  if (!now) return {};
  return {
    now,
    idFactory: deterministicUuidFactory(`${now.toISOString()}\0${seed}`)
  };
}
