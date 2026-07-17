import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unable to allocate a production smoke port"));
        return;
      }
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

const directory = mkdtempSync(join(tmpdir(), "omnplanning-production-smoke-"));
const port = await availablePort();
const child = spawn(process.execPath, ["dist/src/server.js"], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(port),
    OMNPLANNING_DB: join(directory, "smoke.db")
  },
  stdio: ["ignore", "pipe", "pipe"]
});
let stdout = "";
let stderr = "";
child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

try {
  const deadline = Date.now() + 10_000;
  while (!stdout.includes("API listening")) {
    if (child.exitCode !== null) throw new Error(`Production server exited early: ${stderr || stdout}`);
    if (Date.now() > deadline) throw new Error(`Production server did not become ready: ${stderr || stdout}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const response = await fetch(`http://127.0.0.1:${port}/`);
  const html = await response.text();
  if (!response.ok || !html.includes('id="root"')) {
    throw new Error(`Production web root failed (${response.status}): ${html.slice(0, 200)}`);
  }
  process.stdout.write(`Production server and web bundle passed on port ${port}.\n`);
} finally {
  child.kill("SIGTERM");
  await new Promise((resolve) => child.once("exit", resolve));
  rmSync(directory, { recursive: true, force: true });
}
