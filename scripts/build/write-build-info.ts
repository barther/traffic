// Writes dist/client/build-info.json after `vite build`: application version, simulation version, build time and the
// git commit when one is available. The Cloudflare Worker's /api/version reads it from the static assets.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGE_SIMULATION_VERSION, SIMULATION_VERSION, LEGACY_CORE_SHA256 } from '../../src/simulation/version.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(root, 'dist/client');
if (!existsSync(out)) {
  console.error('dist/client does not exist; run vite build first');
  process.exit(1);
}
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };

/** The trimmed output of a git command ('' when it prints nothing), or null when git fails or is not available. */
function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

// The commit checked out is the one built. GITHUB_SHA is only a fallback for a build without git: in a workflow run
// or a manual dispatch it names the tip of the default branch, not the commit the workflow checked out to deploy
// (deploy-preview.yml builds workflow_run.head_sha, promote-production.yml the commit asked for).
const commit = git(['rev-parse', 'HEAD']) || process.env.GITHUB_SHA || null;
// Any change to tracked files and any untracked file that is not ignored makes the tree dirty. Empty output means a
// clean tree (false); null means git could not tell (not a repository, or git missing).
const dirty = git(['status', '--porcelain', '--untracked-files=normal']);
const info = {
  app: 'sweetwater',
  appVersion: pkg.version,
  simulationVersion: SIMULATION_VERSION,
  pageSimulationVersion: PAGE_SIMULATION_VERSION,
  legacyCoreSha256: LEGACY_CORE_SHA256,
  buildTimestamp: new Date().toISOString(),
  gitCommit: commit,
  gitDirty: dirty === null ? null : dirty !== '',
};
writeFileSync(resolve(out, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
console.log(
  `build-info.json: ${info.appVersion} / page ${info.pageSimulationVersion} / runner ${info.simulationVersion} / ${info.gitCommit ?? 'no git commit'}`,
);
