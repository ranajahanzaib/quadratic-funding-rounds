import { defineConfig, devices } from "@playwright/test";
const port = Number(process.env.QF_E2E_PORT ?? 3000);
export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: "http://localhost:" + port },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "tablet",
      use: { ...devices["iPad (gen 7)"], defaultBrowserType: "chromium" },
    },
    {
      name: "mobile",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command: "pnpm --filter web dev --port " + port,
    url: "http://localhost:" + port,
    reuseExistingServer: !process.env.CI && !process.env.QF_E2E_PORT,
    timeout: 120000,
  },
});
