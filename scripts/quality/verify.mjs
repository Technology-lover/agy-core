import { accessSync, constants } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { command, read, textSource, MAX_FILE } from '../repository.mjs';
import { digest } from '../state.mjs';

const entries = {
  'javascript-syntax': { file: 'javascript.cjs', match: /\.(?:[cm]?[jt]s|[jt]sx)$/i },
  'python-syntax': { file: 'python.py', match: /\.py$/i },
};

export function availability() {
  const executables = ['python3', 'eslint', 'tsc', 'ruff', 'pyright', 'opengrep', 'gitleaks', 'osv-scanner'];
  return { builtIn: ['javascript-syntax', 'python-syntax'], optionalVisual: 'visual-browser via quality visual', detected: Object.fromEntries(executables.map(name => [
    name, Boolean(toolPath(name)),
  ])), policy: 'Optional external tools are detected only. Use a separately verified isolated evaluator for project commands.' };
}

function toolPath(name) {
  for (const directory of (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
    const path = join(directory, name);
    try { accessSync(path, constants.X_OK); return path; } catch { /* Try the next trusted PATH entry. */ }
  }
  return null;
}

export function verify(repo, id, capture) {
  const startedAt = new Date().toISOString();
  const entry = entries[id];
  const outcome = { id, startedAt, workspace: repo.identity, fingerprint: capture.fingerprint,
    status: 'blocked', executable: null, args: [], exitStatus: null, diagnostics: [],
    limits: [...capture.limits] };
  function finish(status) {
    return { ...outcome, status, finishedAt: new Date().toISOString() };
  }
  if (!entry) {
    outcome.limits.push('This check requires a verified isolated evaluator; repository executables were not run.');
    return finish('blocked');
  }
  const paths = capture.files.filter(row => entry.match.test(row.path));
  if (!paths.length) {
    return finish(capture.complete ? 'not-applicable' : 'unverified');
  }
  const samples = [];
  let bytes = 0;
  for (const row of paths.slice(0, 32)) {
    const content = read(repo.root, row.path, MAX_FILE, repo.device);
    const body = content && textSource(content);
    if (typeof body !== 'string' || digest(content) !== row.hash || bytes + content.length > 512 * 1024) {
      outcome.limits.push('syntax source selection incomplete');
      continue;
    }
    bytes += content.length;
    samples.push([row.path, body]);
  }
  if (samples.length !== paths.length) outcome.limits.push('syntax source selection incomplete');
  if (!samples.length) return finish('unverified');
  const worker = fileURLToPath(new URL('../parsers/' + entry.file, import.meta.url));
  const js = id === 'javascript-syntax';
  outcome.executable = js ? process.execPath : toolPath('python3');
  if (!outcome.executable) {
    outcome.diagnostics.push({ code: 'python3-unavailable' });
    return finish('blocked');
  }
  outcome.args = [...(js ? ['--max-old-space-size=96'] : ['-I', '-S', '-B']), worker, '--syntax'];
  outcome.limits.push('Syntax only; no source execution, type checking or functional proof.');
  const executed = command(outcome.executable, outcome.args, {
    cwd: repo.scratch, input: JSON.stringify(samples), timeoutLimit: 1500,
  });
  outcome.exitStatus = executed.status;
  if (executed.error || executed.status !== 0) {
    outcome.diagnostics.push({ code: executed.error?.code ?? 'worker-failed' });
    return finish('blocked');
  }
  let output;
  try { output = JSON.parse(executed.stdout.toString('utf8')); } catch { return finish('unverified'); }
  if (!Array.isArray(output) || output.length !== samples.length) return finish('unverified');
  for (const [i, item] of output.entries()) {
    if (item?.kind === 'ok') continue;
    outcome.diagnostics.push({ path: samples[i][0], kind: item?.kind === 'syntax' ? 'syntax' : 'worker-limit',
      line: Number.isSafeInteger(item?.line) ? item.line : null,
      column: Number.isSafeInteger(item?.column) ? item.column : null,
      code: typeof item?.code === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(item.code) ? item.code : 'unknown' });
  }
  if (outcome.diagnostics.some(item => item.kind === 'syntax')) return finish('failed');
  if (outcome.diagnostics.length || samples.length !== paths.length || !capture.complete) return finish('unverified');
  return finish('passed');
}

export function freshness(record, current) {
  const observation = record.visual && record.status === 'unverified';
  if (record.status !== 'passed' && record.status !== 'failed' && !observation) return record;
  if (!current.complete) return { ...record, status: 'unverified', previousStatus: record.status,
    freshness: 'current fingerprint is incomplete' };
  if (record.fingerprint !== current.fingerprint) return { ...record, status: 'stale',
    previousStatus: record.status };
  return record;
}
