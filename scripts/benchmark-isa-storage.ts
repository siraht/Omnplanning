import { cpus, totalmem } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runMediumStorageSpike } from "../src/isa/storageSpike.js";

type SpikeReport = ReturnType<typeof runMediumStorageSpike> & { timingsMs: Record<string, number> };

/** Return the nearest-rank percentile for an ordered benchmark sample. */
function percentile(values: number[], probability: number): number {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.max(0, Math.ceil(ordered.length * probability) - 1)];
}

runMediumStorageSpike();
const samples = Array.from({ length: 7 }, () => runMediumStorageSpike() as SpikeReport);
const totalP95 = percentile(samples.map((sample) => sample.timingsMs.total), 0.95);
const queryP95 = percentile(samples.map((sample) => sample.timingsMs.indexedQuery), 0.95);
const proofs = samples.every((sample) => Object.values(sample.proofs as Record<string, boolean>).every(Boolean));
const budgets = { mediumTotalP95Ms: 2_000, indexedQueryP95Ms: 200 };
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    logicalCpuCount: cpus().length,
    cpuModel: cpus()[0]?.model ?? "unknown",
    memoryBytes: totalmem(),
    cacheState: "warm process after one disclosed warm-up",
    referenceComparison: "development host; absolute v1 budgets enforced"
  },
  corpus: samples[0].corpus,
  runs: samples.map((sample) => sample.timingsMs),
  p95: { totalMs: totalP95, indexedQueryMs: queryP95 },
  proofs,
  budgets,
  accepted: proofs && totalP95 <= budgets.mediumTotalP95Ms && queryP95 <= budgets.indexedQueryP95Ms,
  limitations: [
    "This M0 spike proves the selected normalized/structurally-shared design and in-memory index shape; M2 must repeat the budgets through SQLite.",
    "Synthetic criteria and traces establish computational behavior, not field validity or real-world completeness."
  ]
};

if (process.argv.includes("--write")) {
  mkdirSync(resolve("benchmarks"), { recursive: true });
  writeFileSync(resolve("benchmarks/isa-m0-storage-spike.json"), `${JSON.stringify(report, null, 2)}\n`);
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report.accepted) process.exitCode = 1;
