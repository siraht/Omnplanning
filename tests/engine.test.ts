import { afterEach, describe, expect, it } from "vitest";
import { EngineClient } from "../src/engine/client.js";

describe("managed Python engine", () => {
  const clients: EngineClient[] = [];

  afterEach(async () => {
    await Promise.all(clients.map((client) => client.stop()));
    clients.length = 0;
  });

  function track(client: EngineClient): EngineClient {
    clients.push(client);
    return client;
  }

  it("advertises truthful capabilities and rejects removed placeholders", async () => {
    const client = track(new EngineClient());
    const ping = await client.ping();
    expect(ping.error).toBeUndefined();
    expect(ping.result?.protocolVersion).toBe("1.0.0");
    expect(ping.result?.capabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "planning_monte_carlo", status: "unavailable" }),
        expect.objectContaining({ id: "python_constraint_solver", status: "unavailable" })
      ])
    );
    const removed = await client.request("monte_carlo");
    expect(removed.error).toMatchObject({ code: "unknown_method" });
  });

  it("terminates the engine after a request timeout", async () => {
    const client = track(new EngineClient("python3", ["-u", "-c", "import time; time.sleep(10)"]));
    const response = await client.request("slow", {}, { compute: true, timeoutMs: 30 });
    expect(response.error).toMatchObject({ code: "timed_out" });
    expect(client.status).toBe("unavailable");
  });

  it("reports a subprocess exit to in-flight requests", async () => {
    const client = track(new EngineClient("python3", ["-u", "-c", "import sys; sys.stdin.readline()"]));
    const response = await client.request("crash", {}, { timeoutMs: 1_000 });
    expect(response.error).toMatchObject({ code: "engine_exited" });
    expect(client.status).toBe("unavailable");
  });

  it("fails closed on an incompatible protocol", async () => {
    const script = [
      "import json,sys",
      "request=json.loads(sys.stdin.readline())",
      "print(json.dumps({'id':request['id'],'schemaVersion':1,'result':{'protocolVersion':'9.0.0'}}), flush=True)"
    ].join(";");
    const client = track(new EngineClient("python3", ["-u", "-c", script]));
    const response = await client.ping();
    expect(response.error).toMatchObject({ code: "incompatible_protocol" });
  });

  it("fails closed immediately when the subprocess emits malformed output", async () => {
    const client = track(new EngineClient("python3", ["-u", "-c", "import sys; sys.stdin.readline(); print('not-json', flush=True)"]));
    const response = await client.request("malformed", {}, { timeoutMs: 1_000 });
    expect(response.error).toMatchObject({ code: "malformed_output" });
    expect(client.status).toBe("unavailable");
  });

  it("cancels an active compute and restarts a healthy managed engine", async () => {
    const slow = track(new EngineClient("python3", ["-u", "-c", "import sys,time; sys.stdin.readline(); time.sleep(10)"]));
    const pending = slow.request("slow", {}, { compute: true, timeoutMs: 5_000 });
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(slow.cancelActiveCompute()).toBe(true);
    expect((await pending).error).toMatchObject({ code: "cancelled" });
    expect(slow.cancelActiveCompute()).toBe(false);

    const managed = track(new EngineClient());
    expect((await managed.ping()).error).toBeUndefined();
    await managed.stop();
    expect(managed.status).toBe("unavailable");
    const restarted = await managed.restart();
    expect(restarted.error).toBeUndefined();
    expect(managed.status).toBe("available");
  });
});
