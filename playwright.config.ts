import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  use: {
    baseURL: process.env.BEEF_TEST_URL || "http://localhost:3271",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
