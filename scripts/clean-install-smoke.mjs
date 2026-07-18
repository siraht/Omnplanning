import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(tmpdir(), "omnplanning-clean-install-"));
const packageDirectory = join(directory, "package");
const consumerDirectory = join(directory, "consumer");

function command(executable, args, cwd) {
  return execFileSync(executable, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function availablePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unable to allocate a clean-install smoke port"));
        return;
      }
      server.close((error) => error ? reject(error) : resolvePort(address.port));
    });
  });
}

try {
  mkdirSync(packageDirectory, { recursive: true });
  mkdirSync(consumerDirectory, { recursive: true });
  const packOutput = command("npm", ["pack", "--json", "--pack-destination", packageDirectory], packageRoot);
  const jsonStart = packOutput.lastIndexOf("\n[");
  const packed = JSON.parse(jsonStart >= 0 ? packOutput.slice(jsonStart + 1) : packOutput);
  const tarball = join(packageDirectory, packed[0].filename);
  const listing = command("tar", ["-tf", tarball], directory);
  for (const forbidden of ["node_modules/", "tests/", "dogfood-output/", "__pycache__/", ".pyc", "omnplanning-v2-revisions.md", "plan_audit_fixes.diff", ".omnplanning/"]) {
    if (listing.includes(forbidden)) throw new Error(`Published tarball leaked excluded path: ${forbidden}`);
  }
  for (const required of ["package/dist/src/cli.js", "package/web-dist/index.html", "package/engine/omnplanning_engine/main.py", "package/examples/debt-payoff.json", "package/examples/planning-methods.json", "package/docs/CLI.md", "package/docs/DEBT_PAYOFF.md", "package/docs/PLANNING_METHODS.md"]) {
    if (!listing.includes(required)) throw new Error(`Published tarball is missing ${required}`);
  }

  writeFileSync(join(consumerDirectory, "package.json"), JSON.stringify({ name: "omnplanning-install-smoke", private: true }, null, 2));
  command("npm", ["install", "--no-audit", "--no-fund", tarball], consumerDirectory);
  const executable = join(consumerDirectory, "node_modules", ".bin", "omnplan-v2");
  const validation = JSON.parse(command(executable, ["validate-sample"], consumerDirectory));
  if (validation.ok !== true) throw new Error("Installed CLI rejected its bundled sample");
  const capabilities = JSON.parse(command(executable, ["capabilities"], consumerDirectory));
  if (!capabilities.commands.some((entry) => entry.name === "triage")) throw new Error("Installed CLI omitted machine-readable discovery");
  const contracts = JSON.parse(command(executable, ["schema"], consumerDirectory));
  if (!contracts.contracts.includes("planning-methods")) throw new Error("Installed CLI omitted live contract discovery");
  const database = join(consumerDirectory, "acceptance.db");
  const previewDatabase = join(consumerDirectory, "preview-must-not-exist.db");
  const preview = JSON.parse(command(executable, ["new", "--goal", "Preview without persistence", "--dry-run", "--db", previewDatabase], consumerDirectory));
  if (preview.committed !== false || existsSync(previewDatabase)) throw new Error("Installed CLI dry run changed persistent state");
  const created = JSON.parse(command(executable, ["new", "--goal", "Verify an installed Omnplanning package", "--db", database], consumerDirectory));
  if (created.committed !== true) throw new Error("Installed CLI did not confirm the case write");
  const caseId = created.caseId;
  const exported = JSON.parse(command(executable, ["export", "--case", caseId, "--format", "json", "--db", database], consumerDirectory));
  if (exported.world.case.userGoal !== "Verify an installed Omnplanning package") throw new Error("Installed CLI round-trip changed the case goal");
  const triage = JSON.parse(command(executable, ["triage", "--db", database], consumerDirectory));
  if (triage.count !== 1 || triage.queue[0].caseId !== caseId) throw new Error("Installed CLI triage could not recover the created case");
  const debtInput = join(consumerDirectory, "node_modules", "omnplanning-v2", "examples", "debt-payoff.json");
  const debtPlan = JSON.parse(command(executable, ["debt-plan", "--input", debtInput], consumerDirectory));
  if (debtPlan.result.projections.length !== 3 || debtPlan.result.projections[0].scheduleSummary?.omitted !== true) {
    throw new Error("Installed CLI debt payoff summary omitted a route or emitted the full schedule by default");
  }
  const methodInput = join(consumerDirectory, "node_modules", "omnplanning-v2", "examples", "planning-methods.json");
  const methodAnalysis = JSON.parse(command(executable, ["methods-analyze", "--input", methodInput], consumerDirectory));
  if (methodAnalysis.result.results.length !== 7 || methodAnalysis.result.results.some((result) => result.status !== "completed")) {
    throw new Error("Installed CLI did not complete every bundled transparent planning method");
  }

  const port = await availablePort();
  const server = spawn(process.execPath, [join(consumerDirectory, "node_modules", "omnplanning-v2", "dist", "src", "server.js")], {
    cwd: consumerDirectory,
    env: { ...process.env, PORT: String(port), OMNPLANNING_DB: join(consumerDirectory, "server.db") },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  server.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
  server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  try {
    const deadline = Date.now() + 15_000;
    while (!stdout.includes("API listening")) {
      if (server.exitCode !== null) throw new Error(`Installed server exited early: ${stderr || stdout}`);
      if (Date.now() > deadline) throw new Error(`Installed server did not become ready: ${stderr || stdout}`);
      await new Promise((resolveWait) => setTimeout(resolveWait, 25));
    }
    const root = await fetch(`http://127.0.0.1:${port}/`);
    const html = await root.text();
    if (!root.ok || !html.includes('id="root"')) throw new Error(`Installed server did not serve the browser bundle: ${root.status}`);
  } finally {
    server.kill("SIGTERM");
    if (server.exitCode === null) await new Promise((resolveExit) => server.once("exit", resolveExit));
  }
  process.stdout.write(`Clean tarball install, CLI round-trip, and production web startup passed from ${consumerDirectory}.\n`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
