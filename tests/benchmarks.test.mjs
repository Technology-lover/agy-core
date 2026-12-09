import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cases } from '../benchmarks/tasks.mjs';

const setup = fileURLToPath(new URL('../benchmarks/setup.mjs', import.meta.url));
function run(program, args, cwd) {
  return spawnSync(program, args, { cwd, encoding: 'utf8',
    timeout: 9000, stdio: ['ignore', 'pipe', 'pipe'] });
}

for (const [id, task] of Object.entries(cases)) {
  test('benchmark creates identical clean starts for ' + id, t => {
    const temp = mkdtempSync(join(tmpdir(), 'agy-bench-test-'));
    t.after(() => rmSync(temp, { recursive: true, force: true }));
    const pair = join(temp, 'pair');
    const prepared = run(process.execPath, [setup, id, pair], temp);
    assert.equal(prepared.status, 0, prepared.stderr);
    const heads = [];
    for (const arm of ['baseline', 'enhanced']) {
      const cwd = join(pair, arm);
      const status = run('git', ['status', '--porcelain'], cwd);
      assert.equal(status.status, 0, status.stderr);
      assert.equal(status.stdout, '');
      const head = run('git', ['rev-parse', 'HEAD'], cwd);
      assert.equal(head.status, 0, head.stderr);
      heads.push(head.stdout.trim());
    }
    assert.match(heads[0], /^[a-f0-9]{40}$/);
    assert.equal(heads[0], heads[1]);
    task.turns.forEach((prompt, index) => {
      assert.equal(readFileSync(join(pair, 'turn-' + (index + 1) + '.txt'), 'utf8'), prompt + '\n');
    });
    assert.match(readFileSync(join(pair, 'rubric.md'), 'utf8'), /Acceptance criteria/);
    if (task.check) {
      const baseline = join(pair, 'baseline');
      const tests = readdirSync(join(baseline, 'tests')).map(file => join('tests', file));
      const existing = run(process.execPath, ['--test', '--test-isolation=none', ...tests], baseline);
      assert.equal(existing.status, 0, existing.stderr + existing.stdout);
      const check = run(process.execPath, [join(pair, 'check.mjs')], baseline);
      assert.equal(check.status, 1);
      assert.match(check.stderr, /AssertionError/);
    }
    assert.equal(run(process.execPath, [setup, id, pair], temp).status, 1);
  });
}
