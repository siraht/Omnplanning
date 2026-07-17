import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(import.meta.dirname),
  plugins: [react()],
  build: {
    outDir: resolve(import.meta.dirname, "../web-dist"),
    emptyOutDir: true
  },
  server: {
    port: 5176,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:5175" }
  }
});
