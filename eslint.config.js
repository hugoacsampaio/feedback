// @ts-check
import js from '@eslint/js';
import ts from 'typescript-eslint';
import globals from 'globals';

/**
 * Lint sits in the same gate as typecheck and tests — `npm run check`.
 *
 * The rule worth explaining is `no-console` in `src/`. A report carries a page
 * URL with a trip slug in it, an email, and whatever somebody typed, which for a
 * travel app means booking references. Cloudflare's own observability is on and
 * captures what the Worker logs, so a `console.log(report)` added while
 * debugging would quietly copy private data somewhere the brief says it must
 * never go. Nothing in `src/` needs to log; scripts/ and test/ are local and do.
 */
export default ts.config(
  {
    ignores: ['dist/', 'node_modules/', '.wrangler/', 'worker-configuration.d.ts'],
  },

  js.configs.recommended,
  ...ts.configs.recommended,

  {
    rules: {
      // CLAUDE.md: "TypeScript strict, no `any`."
      '@typescript-eslint/no-explicit-any': 'error',
      // Unused args are normal in callbacks; leading underscore opts out.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  {
    // See the note above: the Worker never logs, because of what it holds.
    files: ['src/**/*.ts'],
    rules: { 'no-console': 'error' },
  },

  {
    // scripts/ runs under plain Node, so process, URL and friends are globals
    // rather than imports. Without this, no-undef flags the standard library.
    files: ['**/*.mjs', 'scripts/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },

  {
    // The embed runs in a browser. Its tsconfig says so; so must its lint.
    files: ['src/embed/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
  },
);
