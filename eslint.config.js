import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// Module seams, see .claude/skills/codebase-design/SKILL.md.
// Every folder below sets no-restricted-imports exactly once, because a later
// entry for the same file replaces an earlier one instead of merging with it.
const noInternalImports = {
  regex: String.raw`^\.\./(.*/)?internal(/|$)`,
  message: 'Import another module through its index.ts, not its internal/ folder.',
}

const restrictImports = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns: [noInternalImports, ...patterns] }],
})

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'src/domain/db.types.ts']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    files: ['src/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
    rules: restrictImports({
      regex: String.raw`^\.{1,2}/(.*/)?server(/|$)`,
      message: 'web/ talks to server/ over /api only.',
    }),
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: restrictImports({
      regex: String.raw`^\.{1,2}/(.*/)?(web|server)(/|$)`,
      message: 'domain/ is pure: it imports nothing from web/ or server/.',
    }),
  },
  {
    files: ['src/server/**/*.ts', 'scripts/**/*.ts', '*.config.ts'],
    languageOptions: { globals: globals.node },
    rules: restrictImports(),
  },
])
