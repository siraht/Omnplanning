import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { findPackageRoot } from "../src/runtimePaths.js";

const directories: string[] = [];

afterEach(() => {
  directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true }));
});

describe("runtime package paths", () => {
  it("finds packaged assets independently of the caller working directory", () => {
    const directory = mkdtempSync(join(tmpdir(), "omnplanning-package-root-"));
    directories.push(directory);
    const nested = join(directory, "dist", "src", "engine");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(directory, "package.json"), "{}\n");
    expect(findPackageRoot(pathToFileURL(join(nested, "client.js")).href)).toBe(directory);
  });
});
