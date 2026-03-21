import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["__tests__/integration/**/*.test.ts"],
    // Integration tests must run serially — they share a real database
    pool: "forks",
    // @ts-expect-error — poolOptions is supported at runtime but absent in the installed type stubs
    poolOptions: {
      forks: { singleFork: true },
    },
    // Longer timeout for DB operations
    testTimeout: 15000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
