import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // src/env.ts throws on import without BOT_TOKEN; tests must not need a real .env.
    env: {
      BOT_TOKEN: "test-bot-token",
    },
  },
});
