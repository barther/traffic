// The simulation core is deterministic and platform-free: no wall clock, no locale, no unseeded randomness, no timers,
// no DOM, no rendering, no Node or Cloudflare APIs, no eval. ESLint (eslint.config.js) enforces the same rules; the
// check here is a second one that does not depend on the ESLint configuration. It reads the syntax tree, so an alias
// (`const M = Math`), destructuring (`const { random } = Math`) or a computed key (`Math['random']`) is seen. The last
// two suites feed the same probes to this check and to ESLint, so a gap opened in either is caught.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROOT } from '../support/legacy.ts';

const CORE_DIRS = ['src/simulation', 'src/signals'];

/** Text patterns, checked on the code with comments removed. */
const FORBIDDEN = [
  /Math\.random\s*\(/,
  /Date\.now\s*\(/,
  /new Date\s*\(/,
  /performance\.now/,
  /\beval\s*\(/,
  /new Function\s*\(/,
  /from ['"]three/,
  /\bdocument\./,
  /\bwindow\./,
];

/**
 * Names the core must never use, in any position (value, type or property): the wall clock and the locale, timers and
 * other schedulers, and the ways of reaching globals or platform code indirectly. `random` is here because the only
 * unseeded source of randomness is Math.random; the seeded generators are called rgen.
 */
const FORBIDDEN_NAMES = new Set([
  'Date',
  'Intl',
  'random',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'clearTimeout',
  'clearInterval',
  'clearImmediate',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'performance',
  'globalThis',
  'require',
  'process',
  'eval',
]);

/** Modules the core must never import (statically, dynamically or as a type). */
const FORBIDDEN_MODULES = [
  /^cloudflare:/,
  /^node:/,
  /^three(\/|$)/,
  /^(fs|path|os|worker_threads|child_process)(\/|$)/,
];

/** Every violation in one file's source, as `line: what`. */
function violations(fileName: string, source: string): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const report = (node: ts.Node, what: string): void => {
    found.push(`${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}: ${what}`);
  };
  const checkModule = (node: ts.Node, specifier: string): void => {
    if (FORBIDDEN_MODULES.some((re) => re.test(specifier))) report(node, `imports '${specifier}'`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      if (FORBIDDEN_NAMES.has(node.text)) report(node, node.text);
      // Math.random can only be reached through Math, so Math may appear only as the object of `Math.name`.
      if (node.text === 'Math' && !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node))
        report(node, 'Math other than as Math.<name> (an alias, destructuring or a computed key)');
    } else if (ts.isStringLiteralLike(node) && FORBIDDEN_NAMES.has(node.text)) {
      report(node, `'${node.text}' as a string (a computed key)`);
    }
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
      if (ts.isStringLiteral(node.moduleSpecifier)) checkModule(node, node.moduleSpecifier.text);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
      report(node, 'import = require()');
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      report(node, 'a dynamic import()');
    if (ts.isImportTypeNode(node)) report(node, 'an import() type');
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function')
      report(node, 'new Function');
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

const coreFiles = CORE_DIRS.flatMap((dir) =>
  readdirSync(resolve(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `${dir}/${f}`),
);

describe('simulation core purity', () => {
  it('finds the core files', () => {
    expect(coreFiles.length).toBeGreaterThan(20);
  });

  for (const file of coreFiles) {
    it(file, () => {
      const source = readFileSync(resolve(ROOT, file), 'utf8');
      const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const re of FORBIDDEN) expect(code, `${file} uses ${re}`).not.toMatch(re);
      expect(violations(file, source), file).toEqual([]);
    });
  }
});

// Each line is one way of reaching a forbidden API from the core; both checks must reject every one of them.
const PROBES = [
  'export const t = Date.now();',
  'export const d = new Date();',
  'export const s = Date();',
  "export const p = Date.parse('2026-01-01');",
  'export const u = Date.UTC(2026, 0, 1);',
  'const D = Date;\nexport const n = new D();',
  'export const d = new (Date as DateConstructor)();',
  'export let d: Date | undefined;',
  "export const f = new Intl.NumberFormat('en-US');",
  'export const r = Math.random();',
  "export const r = Math['random']();",
  'export const r = Math[`random`]();',
  'const M = Math;\nexport const r = M.random();',
  'const { random } = Math;\nexport const r = random();',
  'const { random: draw } = Math;\nexport const r = draw();',
  "const k = 'ran' + 'dom';\nexport const r = (Math as unknown as Record<string, () => number>)[k]();",
  "export const r = Reflect.get(Math, 'ran' + 'dom');",
  'setTimeout(() => 0, 10);',
  'export const h = setInterval(() => 0, 10);',
  'queueMicrotask(() => 0);',
  'setImmediate(() => 0);',
  'requestAnimationFrame(() => 0);',
  'export const t = performance.now();',
  'export const g = globalThis;',
  "export { env } from 'cloudflare:workers';",
  "import { env } from 'cloudflare:workers';\nexport const e = env;",
  "import type { ExecutionContext } from 'cloudflare:workers';\nexport type C = ExecutionContext;",
  "export * from 'cloudflare:sockets';",
  "export const m = await import('cloudflare:workers');",
  "export type E = import('cloudflare:workers').Env;",
  "export { readFileSync } from 'node:fs';",
  "export * as THREE from 'three';",
  "export const f = new Function('return 1');",
];

/** What the core does use: Math functions, the seeded generators and local imports. */
const ACCEPTED =
  "import { rgen } from './random.ts';\nexport const x = (s: never): number => Math.max(1, Math.floor(rgen(s, 'D') * 10));";

describe('the syntax-tree check rejects every probe', () => {
  for (const probe of PROBES)
    it(probe, () => {
      expect(violations('probe.ts', probe)).not.toEqual([]);
    });

  it('and accepts what the core uses', () => {
    expect(violations('accepted.ts', ACCEPTED)).toEqual([]);
  });
});

describe('the ESLint configuration rejects every probe in src/simulation and src/signals', () => {
  /** The rules that carry the purity restrictions; any other error (an unused variable, say) does not count. */
  const PURITY_RULES = new Set([
    'no-restricted-globals',
    'no-restricted-properties',
    'no-restricted-syntax',
    'no-restricted-imports',
    'no-new-func',
  ]);
  let eslint: ESLint;
  beforeAll(() => {
    eslint = new ESLint({ cwd: ROOT });
  });
  const purityErrors = async (code: string, dir: string): Promise<string[]> => {
    const [result] = await eslint.lintText(code, { filePath: resolve(ROOT, dir, 'zz-purity-probe.ts') });
    return result.messages.filter((m) => m.severity === 2 && PURITY_RULES.has(m.ruleId ?? '')).map((m) => m.message);
  };

  for (const dir of CORE_DIRS)
    for (const probe of PROBES)
      it(`${dir}: ${probe}`, async () => {
        expect(await purityErrors(probe, dir)).not.toEqual([]);
      });

  it('and accepts what the core uses', async () => {
    const [result] = await eslint.lintText(ACCEPTED, { filePath: resolve(ROOT, 'src/simulation/zz-purity-probe.ts') });
    expect(result.messages).toEqual([]);
  });
});
