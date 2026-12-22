import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  workers: 2,
  timeout: 15000,
  expect: { timeout: 3500 },
  use: {
    baseURL: "http://localhost:5188",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: "pnpm dev --port 5188 --strictPort",
    url: "http://localhost:5188",
    reuseExistingServer: !process.env.CI,
  },
});
