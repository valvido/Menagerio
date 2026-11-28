import { defineConfig, devices } from '@playwright/test'

// End-to-end tests live in e2e/ and are named *.e2e.ts so Vitest
// (which picks up *.test.ts / *.spec.ts) never runs them.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    // The server's clock stands at the snapshot, so the seed's current reservations stay current.
    env: { CLOCK_FIXED_AT: '2026-11-28T10:00:00+01:00' },
    reuseExistingServer: !process.env.CI,
  },
})
