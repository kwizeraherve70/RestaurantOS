import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a running stack with the seeded demo restaurant
 * (`pnpm infra:up && pnpm db:migrate && pnpm db:seed`).
 *
 * - E2E_BASE_URL: test an already running stack (dev servers or Docker behind Caddy).
 *   Unset: Playwright starts `pnpm dev` from the repo root, or reuses one on :3000.
 * - SEED_STAFF_PASSWORD: the demo staff password; read from the repo's .env when unset.
 * - E2E_CHROME_PATH: use an installed Chrome instead of Playwright's downloaded Chromium.
 */
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const envFile = `${repoRoot}.env`;
// Variables already set in the environment win over the file.
if (existsSync(envFile)) process.loadEnvFile(envFile);

const externalBaseUrl = process.env.E2E_BASE_URL;
const baseURL = externalBaseUrl ?? 'http://localhost:3000';
const executablePath = process.env.E2E_CHROME_PATH;

export default defineConfig({
  testDir: './e2e',
  // The flow shares one database and the login rate limit, so run it serially.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 120_000,
  // CI compiles each Next dev route on first visit, so allow longer there. Keep it under
  // the screens' 60 s polling fallback: cross-screen assertions must prove the socket works.
  expect: { timeout: process.env.CI ? 30_000 : 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: executablePath ? { executablePath } : {},
      },
    },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: 'pnpm dev',
        cwd: repoRoot,
        url: `${baseURL}/en/login`,
        reuseExistingServer: true,
        timeout: 180_000,
        stdout: 'ignore',
        stderr: 'pipe',
        // Ctrl-C rather than a kill, so turbo stops the api, web and worker it started instead
        // of leaving them running on :3000 / :4000.
        gracefulShutdown: { signal: 'SIGINT', timeout: 10_000 },
      },
});
