import { defineConfig, devices } from '@playwright/test'

// The e2e run starts its own web and API server on ports of its own, so a dev
// server you have running (5173/8787) is never tested by mistake.
const WEB_PORT = '5180'
const API_PORT = '8790'
const NO_PARTNERS = Object.fromEntries(
  ['GEMINI_API_KEY', 'TAVILY_API_KEY', 'VONAGE_API_KEY', 'VONAGE_API_SECRET', 'GRADIUM_API_KEY', 'CLICKHOUSE_URL', 'CLICKHOUSE_USER', 'CLICKHOUSE_PASSWORD'].map((key) => [key, '']),
)
const WORLD_SCENARIOS = '**/s0[12]-*.e2e.ts'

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
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: WORLD_SCENARIOS },
    // Scenarios played by the world player move the server's one clock and world: they run after the
    // others, one file at a time (workers: 1). No retries: the world handles each of its events once
    // (event ids world:<row>), so a retry after a partial run cannot pass. They need a fresh
    // npm run db:reset, and say so at the start (e2e/support/world.ts, world.requireFresh).
    {
      name: 'world',
      use: { ...devices['Desktop Chrome'] },
      testMatch: WORLD_SCENARIOS,
      dependencies: ['chromium'],
      fullyParallel: false,
      workers: 1,
      retries: 0,
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: `http://localhost:${WEB_PORT}`,
    // The server's clock stands at the snapshot, so the seed's current reservations stay current.
    env: {
      CLOCK_FIXED_AT: '2026-11-28T10:00:00+01:00',
      WEB_PORT,
      PORT: API_PORT,
      // E2E runs on the fakes: the scripted agent instead of Gemini, and no real
      // web lookups, SMS, voice or ClickHouse writes. Empty values win over .env.
      ...NO_PARTNERS,
      // The world player's routes (scenarios played by it, e.g. S02).
      WORLD: 'on',
    },
    reuseExistingServer: false,
  },
})
