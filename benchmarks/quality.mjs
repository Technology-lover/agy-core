import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cases, definition } from './quality-fixtures.mjs';
import { createFixture } from './repository.mjs';

const helper = fileURLToPath(new URL('../scripts/quality.mjs', import.meta.url));

function patch(root, files = {}) {
  for (const [path, source] of Object.entries(files)) writeFileSync(join(root, path), source + '\n');
}

function prepare(id, root) {
  if (!Object.hasOwn(cases, id) || !root) throw new Error('Choose a fixture and a new directory.');
  mkdirSync(root);
  const fixture = cases[id];
  const heads = ['stock', 'v031', 'v04'].map(arm => createFixture(join(root, arm), fixture.files));
  if (new Set(heads).size !== 1) throw new Error('Arm commits differ.');
  for (const arm of ['stock', 'v031', 'v04']) patch(join(root, arm), fixture.patch);
  writeFileSync(join(root, 'prompt.txt'), fixture.prompt + '\n');
  if (fixture.functional) writeFileSync(join(root, 'check.mjs'), [
    "import assert from 'node:assert/strict';",
    "import { pathToFileURL } from 'node:url';",
    "import { resolve } from 'node:path';",
    "const { handle } = await import(pathToFileURL(resolve('src/route.mjs')).href);",
    fixture.functional.code,
  ].join('\n') + '\n');
  writeFileSync(join(root, 'assessor.json'), JSON.stringify({
    id, suite: fixture.suite ?? 'original', initialCommit: heads[0], initialChanges: fixture.patch ?? {},
    after: fixture.after, required: definition, expected: fixture.expected,
    check: fixture.check ?? 'audit', assessorClaims: fixture.claims ?? [],
    functional: fixture.functional ? fixture.functional.passesAfterFix ?
      'checker passes after implementation' : 'checker exposes the starting defect; audit stays read-only' : undefined,
  }, null, 2) + '\n');
  console.log(heads[0]);
}

function measure(repetitions) {
  const temp = mkdtempSync(join(tmpdir(), 'agy-quality-bench-'));
  const records = [];
  try {
    for (let round = 0; round < repetitions; round++) {
      for (const [id, fixture] of Object.entries(cases)) {
        const root = join(temp, id + '-' + round);
        createFixture(root, fixture.files);
        const state = root + '-state';
        const times = {};
        function run(action, request) {
          const start = performance.now();
          const result = spawnSync(process.execPath, [helper, action, '--root', root, '--task', id,
            ...(request ? ['--request', JSON.stringify(request)] : [])], {
            encoding: 'utf8', timeout: 9000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
            env: { PATH: process.env.PATH, XDG_STATE_HOME: state },
          });
          times[action] = Math.round(performance.now() - start);
          if (result.status !== 0) throw new Error(result.stderr || 'Quality benchmark command failed.');
          return JSON.parse(result.stdout);
        }
        const spec = structuredClone(definition);
        if (fixture.check === 'unsupported') {
          spec.items[0].status = 'verified';
          spec.items[0].checks = ['javascript-syntax'];
        }
        run('init', spec);
        patch(root, fixture.patch);
        let actual;
        if (fixture.claims) {
          actual = run('audit', { findings: fixture.claims }).findings
            .map(row => [row.classification, row.severity]);
        } else if (fixture.check === 'gate') actual = run('gate').status;
        else if (fixture.check === 'stale') {
          const evidence = run('verify', { check: 'javascript-syntax' });
          if (evidence.status !== 'passed') throw new Error('Baseline verification did not pass.');
          patch(root, fixture.after);
          actual = run('gate').evidence[0].status;
        } else if (fixture.check === 'unsupported') {
          run('verify', { check: 'javascript-syntax' });
          actual = run('gate').unsupportedCompletions.includes('total');
        } else {
          const review = run('review');
          actual = fixture.check === 'scope' ?
            review.changes.some(row => row.scope === 'outside-declared-scope') :
            review.leads.some(row => row.kind === fixture.check);
        }
        records.push({ id, suite: fixture.suite ?? 'original', round: round + 1,
          expected: fixture.expected, actual, pass: JSON.stringify(actual) === JSON.stringify(fixture.expected),
          timingsMs: times });
      }
    }
    console.log(JSON.stringify({ records }, null, 2));
    if (records.some(record => !record.pass)) process.exitCode = 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const [action, id, destination] = process.argv.slice(2);
if (action === 'prepare' && destination) prepare(id, resolve(destination));
else if (action === 'measure' && (!id || /^[1-5]$/.test(id))) measure(Number(id ?? '3'));
else throw new Error('Usage: quality.mjs prepare <case> <new-directory> | measure [repetitions 1..5]');
