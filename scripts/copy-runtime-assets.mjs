import { cpSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const destination = resolve("dist/migrations");
mkdirSync(destination, { recursive: true });
cpSync(resolve("migrations"), destination, { recursive: true, force: true });
