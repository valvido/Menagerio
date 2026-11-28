import { configDefaults, defineConfig } from 'vitest/config'

// Quick tier (`npm test`): unit tests, no DOM. Render tests (*.ui.test.tsx)
// run in the slow tier, see vitest.config.ui.ts.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '**/*.ui.test.tsx', 'e2e/**', '.claude/**'],
  },
})
