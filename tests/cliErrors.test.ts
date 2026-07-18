import { CommanderError } from "commander";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { cliErrorDocument } from "../src/cliErrors.js";

describe("CLI errors", () => {
  it("assigns usage exit 2 and a repair hint to parser errors", () => {
    const result = cliErrorDocument(new CommanderError(1, "commander.unknownCommand", "error: unknown command 'oops'"));
    expect(result).toMatchObject({
      exitCode: 2,
      document: { error: { code: "unknown_command", message: "unknown command 'oops'" } }
    });
  });

  it("bounds Zod details to paths, codes, and messages", () => {
    let failure: unknown;
    try {
      z.object({ count: z.number().positive() }).parse({ count: -1 });
    } catch (error) {
      failure = error;
    }
    const result = cliErrorDocument(failure);
    expect(result).toMatchObject({
      exitCode: 1,
      document: { error: { code: "invalid_contract", details: [{ path: "count" }] } }
    });
  });

  it("distinguishes absent cases, absent inputs, and invalid JSON", () => {
    expect(cliErrorDocument(new Error("case not found: x")).document.error.code).toBe("case_not_found");
    expect(cliErrorDocument(new Error("ENOENT: no such file")).document.error.code).toBe("input_not_found");
    expect(cliErrorDocument(new SyntaxError("Unexpected token"))).toMatchObject({ exitCode: 1, document: { error: { code: "invalid_json" } } });
  });
});
