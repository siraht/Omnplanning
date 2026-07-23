import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runISASQLiteBenchmark } from "../src/isa/sqliteBenchmark.js";

const result = {
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform, architecture: process.arch },
  result: runISASQLiteBenchmark()
};
mkdirSync(resolve("benchmarks"), { recursive: true });
writeFileSync(resolve("benchmarks/isa-m2-sqlite.json"), `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
