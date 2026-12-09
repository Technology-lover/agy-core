import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd, stdio: ['ignore', 'pipe', 'inherit'], env: {
      PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'AGY Benchmark', GIT_AUTHOR_EMAIL: 'benchmark@example.invalid',
      GIT_COMMITTER_NAME: 'AGY Benchmark', GIT_COMMITTER_EMAIL: 'benchmark@example.invalid',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    },
  }).toString().trim();
}

export function createFixture(path, files, force = false) {
  mkdirSync(path);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(path, file)), { recursive: true });
    writeFileSync(join(path, file), body + '\n');
  }
  git(path, 'init', '-q', '--initial-branch=main', '--object-format=sha1', '--template=');
  git(path, 'add', ...(force ? ['-f'] : []), '--', '.');
  git(path, 'commit', '-qm', 'Benchmark starting state');
  return git(path, 'rev-parse', 'HEAD');
}
