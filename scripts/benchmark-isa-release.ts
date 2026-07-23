import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runISAReleaseBenchmarks } from "../src/isa/releaseBenchmark.js";

const report = { generatedAt: new Date().toISOString(), ...runISAReleaseBenchmarks() };
mkdirSync(resolve("benchmarks"), { recursive: true });
writeFileSync(resolve("benchmarks/isa-m8-release.json"), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!report.withinBudget) process.exitCode = 1;
