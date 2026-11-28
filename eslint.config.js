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

// UI primitives come from the ui kit (src/web/ui), never hand-rolled in screens:
// no raw form controls, and no design-system classes from design/arbio.css.
const PRIMITIVE_CLASSES = String.raw`(^|\s)(btn|bubble|card|chip|field|input|select|nav-item|orb|panel|attn|pill|seg|tag|scope|avatar|glass|icon-tile|kbd|count)(-[a-z0-9-]+)?(\s|$)`
const useUiKit = 'Use the primitive from src/web/ui instead of hand-rolling it.'
const uiKitOnly = {
  'no-restricted-syntax': [
    'error',
    {
      selector: 'JSXOpeningElement[name.name=/^(button|input|select|textarea)$/]',
      message: `Raw <button>, <input>, <select> and <textarea> are not allowed here. ${useUiKit}`,
    },
    {
      selector: `JSXAttribute[name.name='className'] > Literal[value=/${PRIMITIVE_CLASSES}/]`,
      message: `Design-system classes (btn, pill, card…) belong inside the ui kit. ${useUiKit}`,
    },
    {
      selector: `JSXAttribute[name.name='className'] TemplateElement[value.raw=/${PRIMITIVE_CLASSES}/]`,
      message: `Design-system classes (btn, pill, card…) belong inside the ui kit. ${useUiKit}`,
    },
  ],
}

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'src/domain/db.types.ts', '.claude']),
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
    files: ['src/web/**/*.tsx'],
    ignores: ['src/web/ui/**'],
    rules: uiKitOnly,
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: restrictImports({
      regex: String.raw`^\.{1,2}/(.*/)?(web|server)(/|$)`,
      message: 'domain/ is pure: it imports nothing from web/ or server/.',
    }),
  },
  {
    files: ['src/server/**/*.ts', 'api/**/*.ts', 'scripts/**/*.ts', '*.config.ts'],
    languageOptions: { globals: globals.node },
    rules: restrictImports(),
  },
])
