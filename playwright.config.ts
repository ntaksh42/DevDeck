import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // One for each core of the CI machine.
  workers: process.env.CI ? 4 : undefined,
  // Parallel workers share one dev server and the machine; 5 s was too tight
  // for steps that re-render a whole view while other apps load the CPU.
  expect: { timeout: 10_000 },
  // "github" lists failed tests, and those that only passed on a retry, on the run's page.
  reporter: [["list"], ["html", { open: "never" }], ...(process.env.CI ? [["github"] as const] : [])],
  use: {
    baseURL: "http://127.0.0.1:1420",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // No video: it is recorded for every test, also those that pass, which made CI about 30% slower.
  },
  webServer: {
    command: "pnpm dev --host 127.0.0.1",
    url: "http://127.0.0.1:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
