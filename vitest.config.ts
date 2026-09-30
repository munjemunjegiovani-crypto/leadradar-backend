import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { environment: "node", env: { PGLITE_DIR: "memory", NODE_ENV: "test", LEAD_PROVIDER: "mock" }, testTimeout: 30000, fileParallelism: false },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
