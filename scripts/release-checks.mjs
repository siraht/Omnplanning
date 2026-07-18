import { readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

const roots = ["src", "web/src", "engine/omnplanning_engine"].map((path) => resolve(path));
const extensions = new Set([".ts", ".tsx", ".py"]);
const violations = [];

function visit(path) {
  for (const name of readdirSync(path)) {
    const child = join(path, name);
    if (statSync(child).isDirectory()) visit(child);
    else if (extensions.has(extname(child))) {
      const source = readFileSync(child, "utf8");
      const suspicious = [
        /status\s*:\s*20\d[^\n]*(?:not implemented|unavailable|placeholder)/giu,
        /success\s*:\s*true[^\n]*(?:not implemented|unavailable|placeholder)/giu,
        /(?:TODO|FIXME)\s*:\s*(?:implement|fake|placeholder)/giu
      ];
      for (const pattern of suspicious) {
        if (pattern.test(source)) violations.push(`${child}: ${pattern.source}`);
      }
    }
  }
}

roots.forEach(visit);
if (violations.length) {
  process.stderr.write(`Placeholder-success release check failed:\n${violations.map((item) => `- ${item}`).join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Placeholder-success release check passed. Explicit typed unavailable responses remain allowed.\n");
}
