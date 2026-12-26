import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 90000,
  use: { baseURL: "http://127.0.0.1:3917" },
  webServer: {
    command: "node server/index.ts",
    url: "http://127.0.0.1:3917",
    env: {
      DB_FILE: ":memory:",
      PORT: "3917",
      HOST: "127.0.0.1",
      ADMIN_PASSWORD: "test-only",
    },
  },
});
