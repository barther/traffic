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
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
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

export default tseslint.config(
  {
    ignores: [
      'legacy/**',
      'dist/**',
      'coverage/**',
      'node_modules/**',
      'study/results/**',
      'tests/regression/baselines/**',
      'test-results/**',
      'playwright-report/**',
      '.wrangler/**',
      'worker-configuration.d.ts',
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
      'no-restricted-globals': ['error', ...CORE_FORBIDDEN_GLOBALS],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'Rendering libraries belong in src/rendering.' },
            {
              group: ['node:*', 'fs', 'path', 'os', 'worker_threads', 'child_process'],
              message: 'Node APIs belong in study/.',
            },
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
