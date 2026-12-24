// ESLint: finds mistakes, not style. Formatting stays as written (templates are deliberately compact), so only the
// recommended rules of JavaScript and TypeScript and the "essential" rules of Vue apply, with a few adjustments below.
// Run: npm run lint (also part of npm test).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist/**', 'dist-cli/**', 'dist-embed/**', 'dist-lib/**', 'desktop/dist/**', 'desktop/bundle/**', 'desktop/src-tauri/**', 'node_modules/**', 'fixtures/**', 'public/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // TypeScript already knows which names exist (also DOM types like EventListener)
      'no-undef': 'off',
      // `_name` marks a parameter or a destructured part that is left out on purpose
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      // `a ? b() : c()` and `x && y()` as statements are a common short form here
      '@typescript-eslint/no-unused-expressions': ['error', { allowTernary: true, allowShortCircuit: true }],
      // Only finds harmless escapes like \[ in a character class, and <\/script> in .vue files is needed
      'no-useless-escape': 'off',
      // Every v-html needs a reason next to it (see Icon.vue, ChatPanel.vue)
      'vue/no-v-html': 'error',
      // Short names like Icon and Kbd are clear in this app
      'vue/multi-word-component-names': 'off',
    },
  },
  {
    // Layers: core and the diagram types do not know the interface; it hands them what they need (core/uiHost.ts)
    files: ['src/core/**', 'src/plugins/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '(^|/)(ui|editors)/', message: 'core/ and plugins/ must not import ui/ or editors/ (see core/uiHost.ts)' }] }],
    },
  },
);
