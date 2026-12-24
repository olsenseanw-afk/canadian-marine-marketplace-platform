import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname, "server-only": import.meta.dirname + "/tests/empty.ts" } },
  test: { include: ["tests/**/*.test.ts"], fileParallelism: false, testTimeout: 20000, env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://ebb:ebb@127.0.0.1:5432/ebb_test", DEMO_MODE: "1", DB_POOL: "20" } },
});
