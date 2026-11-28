import { configDefaults, defineConfig } from 'vitest/config'

// Quick tier (`npm test`): unit tests, no DOM. Render tests (*.ui.test.tsx)
// run in the slow tier, see vitest.config.ui.ts.
//
// Server tests run against the one local database. Each holds a transaction
// open until it rolls back, so two files touching the same seeded rows block
// each other into timeouts and deadlocks: they run one file at a time.
const exclude = [...configDefaults.exclude, '**/*.ui.test.tsx', 'e2e/**', '.claude/**']

export default defineConfig({
  test: {
    projects: [
      {
        test: { name: 'unit', exclude: [...exclude, 'src/server/**'] },
      },
      {
        test: { name: 'db', include: ['src/server/**/*.test.ts'], exclude, fileParallelism: false },
      },
    ],
  },
})
