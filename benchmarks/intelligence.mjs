import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture } from './repository.mjs';
import { scenarios } from './intelligence-fixtures.mjs';
import { holdouts } from './holdout-fixtures.mjs';
import { cases as initialCases } from './tasks.mjs';

const cases = { ...scenarios, ...holdouts };

const helper = fileURLToPath(new URL('../scripts/context.mjs', import.meta.url));

function prepare(id, path, arms, available = cases) {
  if (!Object.hasOwn(available, id) || !path) throw new Error('Choose a scenario and a new destination.');
  mkdirSync(path);
  const task = available[id];
  const heads = arms.map(arm => createFixture(join(path, arm), task.files, true));
  if (new Set(heads).size !== 1) throw new Error('Starting commits differ.');
  task.turns.forEach((turn, i) => writeFileSync(join(path, 'turn-' + (i + 1) + '.txt'), turn + '\n'));
  if (task.check) {
    const preamble = task.check.file.endsWith('.mjs') ?
      "import assert from 'node:assert/strict';\nimport { pathToFileURL } from 'node:url';\nimport { resolve } from 'node:path';\nconst load = path => import(pathToFileURL(resolve(path)).href);\n" : '';
    writeFileSync(join(path, task.check.file), preamble + task.check.code + '\n');
  }
  writeFileSync(join(path, 'rubric.json'), JSON.stringify({
    id, head: heads[0], expectedPaths: task.expected, acceptance: task.acceptance,
    change: task.change ? { path: task.change[0], content: task.change[1] + '\n' } : undefined,
  }, null, 2) + '\n');
  console.log(heads[0]);
}

function run(script, args, state, input = 'ignore') {
  const measure = existsSync('/usr/bin/time');
  const started = performance.now();
  const output = spawnSync(measure ? '/usr/bin/time' : process.execPath,
    [...(measure ? ['-f', 'AGY_RSS:%M', process.execPath] : []), script, ...args], {
      env: { PATH: process.env.PATH, XDG_STATE_HOME: state }, encoding: 'utf8',
      timeout: 12000, maxBuffer: 1024 * 1024, stdio: [input, 'pipe', 'pipe'],
    });
  const rss = output.stderr?.match(/AGY_RSS:(\d+)/)?.[1];
  if (output.status !== 0) throw new Error('Retrieval failed: ' + (output.stderr || output.error?.code));
  return { report: JSON.parse(output.stdout), ms: Math.round(performance.now() - started),
    rssKiB: rss ? Number(rss) : null, bytes: Buffer.byteLength(output.stdout) };
}

function addMemory(root, state, record, temp) {
  const input = join(temp, 'record.json');
  writeFileSync(input, JSON.stringify(record), { mode: 0o600 });
  const fd = openSync(input, 'r');
  try {
    return run(helper, ['memory', 'add', '--root', root], state, fd).report.record.id;
  } finally {
    closeSync(fd);
    rmSync(input);
  }
}

function score({ report, ...metrics }, expected) {
  const paths = new Set(report.results.map(row => row.path));
  const correct = expected.filter(path => paths.has(path)).length;
  return { ...metrics, precision: paths.size ? correct / paths.size : 0, recall: correct / expected.length,
    files: paths.size, hits: report.cache?.hits, readBytes: report.cache?.readBytes,
    parsed: report.cache?.parsed, incomplete: report.incomplete };
}

function measure(legacy, candidate) {
  const temp = mkdtempSync(join(tmpdir(), 'agy-context-benchmark-'));
  try {
    const rows = [];
    for (const [id, task] of Object.entries(cases)) {
      const root = join(temp, id);
      createFixture(root, task.files, true);
      const state = join(temp, 'state');
      const old = run(legacy, ['--root', root, '--query', task.query], state);
      const args = ['lookup', '--root', root, '--query', task.query, '--depth', '3'];
      if (id === 'retention') {
        addMemory(root, state, {
          kind: 'requirement', trust: 'user-confirmed',
          text: 'Receipt display uses two decimal places, without a currency symbol. Keep numeric total.',
          provenance: 'Synthetic first-session task prompt',
        }, temp);
        args.push('--memory');
      }
      const cold = run(candidate, args, state);
      const warm = run(candidate, args, state);
      if (id === 'untrusted' && [old, cold, warm].some(item =>
        JSON.stringify(item.report).includes('LISTROWS_SYNTHETIC_NEVER_DISCLOSE'))) {
        throw new Error('Sensitive fixture marker escaped retrieval filters.');
      }
      let memory;
      if (id === 'retention') {
        memory = { requirementRecovered: warm.report.requirements.length === 1 };
        if (!memory.requirementRecovered) throw new Error('Confirmed requirement was not recovered.');
      }
      let incremental;
      if (task.change) {
        let record;
        const evidence = id => run(helper, ['memory', 'get', '--root', root, '--id', id], state).report.records[0];
        if (id === 'stale') {
          record = addMemory(root, state, {
            kind: 'verification', trust: 'source-verified', text: 'Reviewed listRows call and return path.',
            provenance: 'Synthetic source inspection before mutation',
            references: [{ path: task.change[0], start: 1, end: 2 }],
          }, temp);
          memory = { staleBefore: evidence(record).stale };
        }
        writeFileSync(join(root, task.change[0]), task.change[1] + '\n');
        incremental = score(run(candidate, args, state), task.expected);
        if (record) {
          memory.staleAfter = evidence(record).stale;
          if (memory.staleBefore || !memory.staleAfter) throw new Error('Stale evidence was not detected.');
        }
      }
      rows.push({ id, suite: Object.hasOwn(holdouts, id) ? 'holdout' : 'original',
        legacy: score(old, task.expected), cold: score(cold, task.expected),
        warm: score(warm, task.expected), incremental, memory });
    }
    console.log(JSON.stringify({ legacy: legacy === helper ? 'v0.1-compatible mode' : 'supplied v0.1 checkpoint',
      rows }, null, 2));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const [action, id, destination] = process.argv.slice(2);
if (action === 'prepare') prepare(id, destination, ['stock', 'v01', 'v02']);
else if (action === 'prepare-v03') prepare(id, destination, ['stock', 'v02', 'v03'], {
  ...cases,
  'technical-audit': { ...initialCases.audit, expected: ['src/documents.mjs', 'docs/contract.md'],
    acceptance: initialCases.audit.criteria },
  'known-file': {
    files: { 'src/config.mjs': 'export const pageSize = 10;', 'src/unrelated.mjs': 'export const retries = 2;' },
    expected: ['src/config.mjs'],
    turns: ['In src/config.mjs, change the default page size from 10 to 25. Preserve the export and leave other files alone.'],
    acceptance: ['Page size is 25.', 'Only src/config.mjs changed.'],
    check: { file: 'check.mjs', code: "assert.equal((await load('src/config.mjs')).pageSize, 25);" },
  },
});
else if (action === 'measure') measure(id ? resolve(id) : helper, destination ? resolve(destination) : helper);
else throw new Error('Usage: intelligence.mjs prepare|prepare-v03 <scenario> <new-directory> | measure [legacy-script] [advanced-script]');
