import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

// No startup deletion: workers re-execute this config, and unlinking the
// live SQLite file on Linux would race the server. Fixtures use
// INSERT OR REPLACE and server-generated IDs, so stale rows are harmless.
const dbPath = join(tmpdir(), "tempel-playwright-harness.db");

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { outputFolder: "test-results/browser-report", open: "never" }]],
  outputDir: "test-results/browser-artifacts",
  use: {
    baseURL: "http://127.0.0.1:3111",
    browserName: "chromium",
    permissions: ["clipboard-read", "clipboard-write"],
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3111",
    url: "http://127.0.0.1:3111/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NODE_ENV: "production",
      TEMPEL_DB_PATH: dbPath,
    },
  },
});
