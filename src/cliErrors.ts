import { CommanderError } from "commander";
import { ZodError } from "zod";

export type CliErrorDocument = {
  error: {
    code: string;
    message: string;
    hint: string;
    details?: unknown;
  };
};

function commanderCode(code: string): string {
  if (code === "commander.unknownCommand") return "unknown_command";
  if (code === "commander.unknownOption") return "unknown_option";
  if (code.includes("missing") || code.includes("argument") || code.includes("option")) return "invalid_arguments";
  return "cli_usage_error";
}

/** Turns parser, contract, filesystem, and runtime failures into one stable error contract. */
export function cliErrorDocument(error: unknown): { document: CliErrorDocument; exitCode: number } {
  if (error instanceof CommanderError) {
    return {
      exitCode: error.exitCode === 0 ? 0 : 2,
      document: {
        error: {
          code: commanderCode(error.code),
          message: error.message.replace(/^error:\s*/i, "").trim(),
          hint: "Run 'omnplan-v2 --help' or 'omnplan-v2 capabilities' to inspect the accepted command contract."
        }
      }
    };
  }
  if (error instanceof ZodError) {
    return {
      exitCode: 1,
      document: {
        error: {
          code: "invalid_contract",
          message: "The input does not satisfy the selected versioned contract.",
          hint: "Run 'omnplan-v2 schema' and then 'omnplan-v2 schema <contract>' for the live JSON Schema.",
          details: error.issues.map((issue) => ({ path: issue.path.join("."), code: issue.code, message: issue.message }))
        }
      }
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof SyntaxError) {
    return {
      exitCode: 1,
      document: {
        error: {
          code: "invalid_json",
          message,
          hint: "Validate the input as UTF-8 JSON, then inspect the matching live schema with 'omnplan-v2 schema'."
        }
      }
    };
  }
  if (/case not found/i.test(message)) {
    return {
      exitCode: 1,
      document: {
        error: {
          code: "case_not_found",
          message,
          hint: "Run 'omnplan-v2 list --db <path>' and use an exact case id from that workspace."
        }
      }
    };
  }
  if (/ENOENT|no such file/i.test(message)) {
    return {
      exitCode: 1,
      document: {
        error: {
          code: "input_not_found",
          message,
          hint: "Pass an existing readable path; relative paths are resolved from the current working directory."
        }
      }
    };
  }
  return {
    exitCode: 1,
    document: {
      error: {
        code: "command_failed",
        message,
        hint: "Run 'omnplan-v2 doctor' for runtime diagnostics and repeat with inputs that satisfy the published contract."
      }
    }
  };
}
