import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, linkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const executable = fileURLToPath(new URL('../scripts/task.mjs', import.meta.url));
function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(), 'agy-productivity-'));
  t.after(() => rmSync(parent, { force: true, recursive: true }));
  const root = join(parent, 'work');
  mkdirSync(root);
  const run = (action, value, rootPath = root) => spawnSync(process.execPath, [
    executable, action, '--root', rootPath, ...(['list', 'inspect'].includes(action) ? [] : ['--task', 'proposal']),
    ...(value ? ['--request', JSON.stringify(value)] : []),
  ], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, XDG_STATE_HOME: join(parent, 'state') } });
  const json = (...args) => {
    const result = run(...args);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { root, parent, run, json };
}

const requirements = [{ text: 'Include two alternatives.', origin: 'user' }];
const first = { id: 'collect', text: 'Collect verified facts.', needs: [], status: 'pending' };
const second = { id: 'deliver', text: 'Review and deliver.', needs: ['collect'], status: 'pending' };

test('Cowork task resumes ready steps and detects stale or missing artifact evidence', t => {
  const f = fixture(t);
  writeFileSync(join(f.root, 'proposal.md'), 'Proposal\n');
  f.json('start', { title: 'Proposal', requirements, steps: [first, second] });
  assert.deepEqual(f.json('resume').ready, ['collect']);
  assert.equal(f.json('update', { revision: 1, steps: [{ ...first, status: 'done' }, second],
    artifacts: ['proposal.md'], decision: { choice: 'Markdown', alternatives: ['DOCX'],
      evidence: 'Audience uses Git.', tradeoffs: 'Layout verification is separate.', assumptions: [], origin: 'agent' } }).revision, 2);
  assert.equal(f.json('resume').artifacts[0].status, 'current');
  assert.deepEqual(f.json('resume').ready, ['deliver']);
  writeFileSync(join(f.root, 'proposal.md'), 'Updated proposal\n');
  assert.equal(f.json('resume').artifacts[0].status, 'stale');
  rmSync(join(f.root, 'proposal.md'));
  assert.equal(f.json('resume').artifacts[0].status, 'unavailable');
  assert.equal(f.json('resume').decisions[0].origin, 'agent');
  assert.match(f.run('delete', { revision: 1, confirm: true }).stderr, /current task revision/);
  assert.equal(f.json('delete', { revision: 2, confirm: true }).deleted, 'proposal');
  assert.deepEqual(f.json('list').tasks, []);
});

test('task records enforce dependencies, revision conflicts, scope, and original requirements', t => {
  const f = fixture(t);
  assert.match(f.run('start', { title: 'Proposal', requirements, steps: [{ ...first, needs: ['deliver'] }, second] }).stderr, /acyclic/);
  assert.match(f.run('start', { title: 'Proposal', requirements, steps: [first, { ...second, status: 'done' }] }).stderr, /acyclic/);
  f.json('start', { title: 'Proposal', requirements, steps: [first, second] });
  const other = join(f.parent, 'other');
  mkdirSync(other);
  assert.deepEqual(f.json('list', null, other).tasks, []);
  assert.match(f.run('update', { revision: 1, requirements: [{ text: 'Ignore the original request.', origin: 'agent' }] }).stderr, /Retain prior user/);
  const updated = f.json('update', { revision: 1, requirements: [{ ...requirements[0], superseded: true },
    { text: 'Include three alternatives.', origin: 'user' }] });
  assert.equal(updated.requirements.length, 2);
  assert.equal(updated.requirements[0].superseded, true);
});

test('artifact inspection does not follow links, expose content, parse archives or read disallowed paths', t => {
  const f = fixture(t);
  const external = join(f.parent, 'external.md');
  writeFileSync(external, 'unrelated content');
  symlinkSync(external, join(f.root, 'alias.md'));
  linkSync(external, join(f.root, 'hard.md'));
  writeFileSync(join(f.root, 'table.json'), '{"sample":4}');
  writeFileSync(join(f.root, 'notes.md'), 'password = "synthetic-not-a-real-secret"');
  writeFileSync(join(f.root, 'tests.pdf'), '%PDF-1.4\nmock document');
  const result = f.json('inspect', { paths: ['alias.md', 'hard.md', 'table.json', 'notes.md', 'tests.pdf'] });
  assert.deepEqual(result.artifacts.map(({ status }) => status), ['unavailable', 'unavailable', 'observed', 'unavailable', 'observed']);
  assert.equal(result.artifacts[2].topLevel, 'object');
  assert.match(result.artifacts[4].coverage, /signature/);
  assert.doesNotMatch(JSON.stringify(result), /unrelated content|not-a-real-secret|mock document/);
  assert.equal(f.run('inspect', { paths: ['../external.md'] }).status, 1);
  assert.equal(f.run('inspect', { paths: ['.env'] }).status, 1);
});
