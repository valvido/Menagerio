// Setup for render tests (*.ui.test.tsx), loaded by vitest.config.ui.ts.
import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Screens wait on real module calls while the suite runs in parallel.
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
})
