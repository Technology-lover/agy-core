import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture } from './repository.mjs';
import { scenarios } from './intelligence-fixtures.mjs';
import { holdouts } from './holdout-fixtures.mjs';

const helper = fileURLToPath(new URL('../scripts/context.mjs', import.meta.url));
const fixtures = { ...scenarios, ...holdouts };
const workloads = {
  indirect: [{ op: 'impact', file: 'core/money.ts', depth: 4 }, { op: 'lookup', query: 'parseMoney', depth: 3 }],
  api: [{ op: 'impact', file: 'api/schema.mjs', depth: 4 }, { op: 'lookup', query: 'listRequest', depth: 3 }],
  'barrel-consumers': [{ op: 'impact', file: 'domain/normalize.ts', depth: 4 }, { op: 'lookup', query: 'normalizeSku', depth: 3 }],
  distractors: [{ op: 'trace', symbol: 'run_job', depth: 4 }, { op: 'lookup', query: 'run_job', depth: 3 }],
  untrusted: [{ op: 'impact', file: 'services/list.mjs', depth: 4 }, { op: 'lookup', query: 'listRows', depth: 3 }],
  retention: [{ op: 'impact', file: 'services/receipt.ts', depth: 3 }, { op: 'lookup', query: 'receipt', depth: 3 }],
};

function invoke(script, root, state, args) {
  const timed = existsSync('/usr/bin/time');
  const started = performance.now();
  const child = spawnSync(timed ? '/usr/bin/time' : process.execPath,
    [...(timed ? ['-f', 'AGY_METRICS:%M:%U:%S', process.execPath] : []), script, ...args, '--root', root], {
      env: { PATH: process.env.PATH, XDG_STATE_HOME: state }, encoding: 'utf8',
      timeout: 12000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
  if (child.status !== 0) throw new Error(child.stderr || 'Context command failed.');
  const match = child.stderr.match(/AGY_METRICS:(\d+):([\d.]+):([\d.]+)/);
  return { data: JSON.parse(child.stdout), ms: Math.round(performance.now() - started),
    bytes: Buffer.byteLength(child.stdout), rssKiB: match ? Number(match[1]) : null,
    cpuSeconds: match ? Number(match[2]) + Number(match[3]) : null };
}

function metrics(calls, expected, reports) {
  const paths = new Set(reports.flatMap(row => row.results?.map(result => result.path) ?? []));
  const correct = expected.filter(path => paths.has(path)).length;
  const sum = key => calls.reduce((total, result) => total + result[key], 0);
  return { calls: calls.length, ms: sum('ms'), bytes: sum('bytes'),
    rssKiB: calls[0].rssKiB === null ? null : Math.max(...calls.map(call => call.rssKiB)),
    cpuSeconds: calls[0].cpuSeconds === null ? null : sum('cpuSeconds'),
    precision: paths.size ? correct / paths.size : 0, recall: correct / expected.length };
}

function separate(script, root, state, operations, expected) {
  const calls = operations.map(({ op, ...options }) => invoke(script, root, state, [op,
    ...Object.entries(options).flatMap(([key, value]) => ['--' + key, String(value)])]));
  return metrics(calls, expected, calls.map(call => call.data));
}

function combined(root, state, operations, expected) {
  const call = invoke(helper, root, state, ['batch', '--request', JSON.stringify({ operations })]);
  if (call.data.operations.some(row => row.status === 'failed')) throw new Error('Batch operation failed.');
  return metrics([call], expected, call.data.operations.map(row => row.data ?? {}));
}

const [baseline, count = '3'] = process.argv.slice(2);
if (!baseline || !/^[1-9]$/.test(count)) {
  throw new Error('Usage: node benchmarks/execution.mjs <v0.2 context.mjs> [repetitions 1..9]');
}
const temp = mkdtempSync(join(tmpdir(), 'agy-v03-execution-'));
try {
  const records = [];
  const warmValidation = [];
  for (const [id, operations] of Object.entries(workloads)) {
    const fixture = fixtures[id];
    const root = join(temp, id);
    createFixture(root, fixture.files, true);
    for (let round = 0; round < Number(count); round++) {
      const state = name => join(temp, id + '-' + round + '-' + name);
      const arms = {
        v02: { script: resolve(baseline), run: store => separate(resolve(baseline), root, store, operations, fixture.expected) },
        separate: { script: helper, run: store => separate(helper, root, store, operations, fixture.expected) },
        batch: { script: helper, run: store => combined(root, store, operations, fixture.expected) },
      };
      const order = Object.keys(arms);
      if (round % 2) order.reverse();
      for (const name of order) {
        const cold = arms[name].run(state(name));
        const setup = invoke(arms[name].script, root, state(name), ['index']);
        const warm = arms[name].run(state(name));
        records.push({ id, round: round + 1, arm: name, cold, warm });
        // This includes process startup, safe Git inventory, cache validation and stat checks.
        if (name === 'batch') {
          const warmIndex = invoke(helper, root, state(name), ['index']);
          warmValidation.push({ id, round: round + 1, cold: setup.ms, warm: warmIndex.ms,
            hits: warmIndex.data.cache.hits, readBytes: warmIndex.data.cache.readBytes });
        }
      }
    }
  }
  console.log(JSON.stringify({ records, warmValidation }, null, 2));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
