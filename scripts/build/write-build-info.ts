// Writes dist/client/build-info.json after `vite build`: application version, simulation version, build time and the
// git commit when one is available. The Cloudflare Worker's /api/version reads it from the static assets.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIMULATION_VERSION, LEGACY_CORE_SHA256 } from '../../src/simulation/version.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(root, 'dist/client');
if (!existsSync(out)) {
  console.error('dist/client does not exist; run vite build first');
  process.exit(1);
}
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };

function git(args: string[]): string | null {
  try {
    return (
      execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
    );
  } catch {
    return null;
  }
}

const commit = process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']);
const dirty = git(['status', '--porcelain']);
const info = {
  app: 'sweetwater',
  appVersion: pkg.version,
  simulationVersion: SIMULATION_VERSION,
  legacyCoreSha256: LEGACY_CORE_SHA256,
  buildTimestamp: new Date().toISOString(),
  gitCommit: commit,
  gitDirty: dirty === null ? null : dirty.length > 0,
};
writeFileSync(resolve(out, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
console.log(
  `build-info.json: ${info.appVersion} / simulation ${info.simulationVersion} / ${info.gitCommit ?? 'no git commit'}`,
);
