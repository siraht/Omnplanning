import { Command } from "commander";
import { CURRENT_SCHEMA_VERSION } from "./domain/schema.js";
import { validatePlanningWorld } from "./domain/validation.js";
import { EngineClient } from "./engine/client.js";
import { buildSampleWorld } from "./fixtures/sampleWorld.js";

const program = new Command();

program
  .name("omnplan-v2")
  .description("Omnplanning v2 local-first planning foundation")
  .version("0.1.0");

program.command("smoke").description("Validate the sample PlanningWorld and ping the Python engine.").action(async () => {
  const world = buildSampleWorld();
  const validation = validatePlanningWorld(world);
  if (!validation.ok) {
    process.stderr.write(`schema validation failed:\n${validation.errors.map((error) => `- ${error}`).join("\n")}\n`);
    process.exitCode = 1;
    return;
  }
  const engine = new EngineClient();
  try {
    const ping = await engine.ping();
    const score = await engine.request("score_routes", { routes: world.routes }, { compute: true, timeoutMs: 30_000 });
    process.stdout.write(
      JSON.stringify(
        {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          worldId: world.id,
          routeCount: world.routes.length,
          warnings: validation.warnings,
          engine: ping.result ?? ping.error,
          score: score.result ?? score.error
        },
        null,
        2
      ) + "\n"
    );
  } finally {
    await engine.stop();
  }
});

program.command("validate-sample").description("Validate the bundled sparse sample PlanningWorld only.").action(() => {
  const validation = validatePlanningWorld(buildSampleWorld());
  process.stdout.write(JSON.stringify(validation, null, 2) + "\n");
  if (!validation.ok) process.exitCode = 1;
});

program.parseAsync();
