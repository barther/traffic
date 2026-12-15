// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import prettier from 'eslint-config-prettier';

/** APIs the simulation core must never touch: it runs unchanged in a browser page, a browser Web Worker and Node. */
const CORE_FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'performance',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'clearTimeout',
  'clearInterval',
  'clearImmediate',
  'queueMicrotask',
  'process',
  'require',
  'Buffer',
  'global',
  'globalThis',
  'self',
  'fetch',
  'caches',
  'crypto',
  'Worker',
  'postMessage',
  'console',
].map((name) => ({ name, message: 'The simulation core must stay free of DOM, timer, Node and platform APIs.' }));

const DETERMINISM =
  'The simulation core is deterministic: no wall clock, no locale-dependent formatting and no unseeded randomness (use the seeded generators in src/simulation/random.ts).';

/**
 * The wall clock and the locale. Every use is an error, including Date.parse, Date.UTC and Date(): the core never needs
 * a date, and a time zone or locale would make results depend on the machine.
 */
const CORE_FORBIDDEN_DETERMINISM_GLOBALS = ['Date', 'Intl'].map((name) => ({ name, message: DETERMINISM }));

/**
 * Syntax no-restricted-globals and no-restricted-properties cannot see. Math.random is reached only through Math, so
 * Math may appear only as the object of a plain `Math.name` access: `const M = Math`, `const { random } = Math`,
 * `Math['random']` and `Math[key]` are all errors (any `.random` property is caught by no-restricted-properties). Type
 * positions are not references to the global, so no-restricted-globals skips `Date` and `Intl` there.
 */
const CORE_FORBIDDEN_SYNTAX = [
  {
    selector: "Identifier[name='Math']:not(MemberExpression[computed=false] > Identifier.object)",
    message: `${DETERMINISM} Math may only be used as Math.<name>, so Math.random cannot be reached through an alias, destructuring or a computed key.`,
  },
  {
    selector:
      ':matches(TSTypeReference, TSTypeQuery, TSQualifiedName, TSInterfaceHeritage, TSClassImplements) > Identifier[name=/^(Date|Intl)$/]',
    message: DETERMINISM,
  },
  {
    selector: ':matches(ImportExpression, TSImportType)',
    message: 'Imports in the simulation core are static declarations, so the import restrictions can check them.',
  },
];

export default tseslint.config(
  {
    ignores: [
      'legacy/**',
      // Worktrees of parallel work, when a tool keeps them inside the checkout: each is linted in its own checkout.
      '.claude/**',
      'dist/**',
      'coverage/**',
      'node_modules/**',
      'study/results/**',
      'tests/regression/baselines/**',
      'test-results/**',
      'playwright-report/**',
      '.wrangler/**',
      // Output of `npx wrangler types`, wherever it is written; ignored by git and Prettier too.
      '**/worker-configuration.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['src/simulation/**/*.ts', 'src/signals/**/*.ts', 'src/geometry/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...CORE_FORBIDDEN_GLOBALS, ...CORE_FORBIDDEN_DETERMINISM_GLOBALS],
      'no-restricted-properties': ['error', { property: 'random', message: DETERMINISM }],
      'no-restricted-syntax': ['error', ...CORE_FORBIDDEN_SYNTAX],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'Rendering libraries belong in src/rendering.' },
            {
              group: ['node:*', 'fs', 'path', 'os', 'worker_threads', 'child_process'],
              message: 'Node APIs belong in study/.',
            },
            { group: ['cloudflare:*'], message: 'Cloudflare Workers APIs belong in worker/.' },
            {
              group: ['**/ui/**', '**/rendering/**', '**/workers/**', '**/worker/**'],
              message: 'The core must not depend on UI, rendering or hosting code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/simulation/**', 'src/signals/**', 'src/geometry/**', 'src/shared/**'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['src/workers/**/*.ts'],
    languageOptions: { globals: { ...globals.worker } },
  },
  {
    files: ['worker/**/*.ts'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ['study/**/*.ts', 'scripts/**/*.{ts,mjs,js}', 'tests/**/*.{ts,mjs}', '*.config.{ts,js}'],
    languageOptions: { globals: { ...globals.node } },
  },
  prettier,
);
