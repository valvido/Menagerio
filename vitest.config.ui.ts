import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Slow tier (`npm run test:ui`): components rendered in jsdom and used like a
// person would, see .claude/skills/write-ui-tests.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.ui.test.tsx'],
    setupFiles: ['src/web/test/ui-setup.ts'],
  },
})
