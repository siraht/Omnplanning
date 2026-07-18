import { existsSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function findPackageRoot(moduleUrl: string): string {
  let cursor = dirname(fileURLToPath(moduleUrl));
  const root = parse(cursor).root;
  while (cursor !== root) {
    if (existsSync(resolve(cursor, "package.json"))) return cursor;
    cursor = dirname(cursor);
  }
  throw new Error(`Unable to locate the Omnplanning package root from ${moduleUrl}`);
}
