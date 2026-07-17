import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "web/src/**/*.test.tsx"],
    exclude: ["dist/**", "node_modules/**"]
  }
});
