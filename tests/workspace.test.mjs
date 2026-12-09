import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const docs = readFileSync(join(checkout, 'README.md'), 'utf8');
const install = shellExample('Workspace installation');
const remove = shellExample('Removal');

function shellExample(section) {
  const example = docs.split('## ' + section + '\n')[1].match(/```sh\n([\s\S]*?)\n```/)[1];
  return example.replace('project=/absolute/path/to/project', 'project="$TEST_WORKSPACE"');
}

test('workspace instructions refuse redirects and preserve an existing bundle', t => {
  const temp = mkdtempSync(join(tmpdir(), 'agy-install-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, 'home');
  const project = join(temp, 'project');
  const outside = join(temp, 'outside');
  for (const dir of [home, project, outside]) mkdirSync(dir);
  const run = script => spawnSync('/bin/bash', ['-c', script], {
    cwd: checkout, timeout: 8000, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home, TEST_WORKSPACE: project },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const agents = join(project, '.agents');
  symlinkSync(outside, agents);
  assert.equal(run(install).status, 1);
  assert.deepEqual(readdirSync(outside), []);
  rmSync(agents);
  mkdirSync(agents);

  const parent = join(agents, 'plugins');
  const external = join(outside, 'agy-core');
  mkdirSync(external);
  symlinkSync(outside, parent);
  assert.equal(run(install).status, 1);
  assert.equal(run(remove).status, 1);
  assert.ok(existsSync(external));
  rmSync(parent);
  mkdirSync(parent);

  const plugin = join(parent, 'agy-core');
  mkdirSync(plugin);
  assert.equal(run(install).status, 1);
  assert.deepEqual(readdirSync(plugin), []);
  rmSync(plugin, { recursive: true });
  symlinkSync(join(outside, 'missing'), plugin);
  assert.equal(run(install).status, 1);
  assert.ok(!existsSync(join(outside, 'missing')));
});

test('documented workspace copy, helper invocation and reversible removal work', t => {
  const temp = mkdtempSync(join(tmpdir(), 'agy-install-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, 'home');
  const project = join(temp, 'project');
  for (const dir of [home, project]) mkdirSync(dir);
  const run = (cmd, cwd = checkout) => spawnSync('/bin/bash', ['-c', cmd], {
    cwd, timeout: 8000, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home, XDG_STATE_HOME: join(temp, 'state'),
      GIT_CONFIG_NOSYSTEM: '1', TEST_WORKSPACE: project },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (run('command -v agy').status !== 0) {
    t.skip('AGY CLI unavailable');
    return;
  }
  const copied = run(install);
  assert.equal(copied.status, 0, copied.stderr + copied.stdout);
  const plugin = join(project, '.agents/plugins/agy-core');
  assert.ok(existsSync(join(plugin, 'rules/AGENTS.md')));
  for (const name of [
    'agy-audit', 'agy-creative', 'agy-debug', 'agy-engineer', 'agy-game', 'agy-motion',
    'agy-review', 'agy-ui', 'agy-visual-audit',
  ]) assert.ok(readdirSync(join(plugin, 'skills')).includes(name), name);
  assert.equal(run('git init -q --template= --object-format=sha1 && printf "export const middleware = true;\\n" > a.js && git add a.js', project).status, 0);
  const skill = readFileSync(join(plugin, 'skills/agy-engineer/SKILL.md'), 'utf8');
  const commands = [...skill.matchAll(/`(node \.agents\/plugins\/agy-core\/scripts\/context\.mjs[^\n`]+)`/g)]
    .map(match => match[1]);
  const lexical = commands.find(command => command.includes('context.mjs --root'));
  const searched = run(lexical.replace('relevant identifiers', 'middleware'), project);
  assert.equal(searched.status, 0, searched.stderr);
  assert.equal(JSON.parse(searched.stdout).results[0].path, 'a.js');
  assert.ok(!existsSync(join(temp, 'state')));
  const structural = commands.find(command => command.includes('context.mjs trace'));
  const traced = run(structural.replace('symbolName', 'middleware'), project);
  assert.equal(traced.status, 0, traced.stderr);
  const result = JSON.parse(traced.stdout);
  assert.equal(result.operation, 'trace');
  assert.equal(result.results[0].path, 'a.js');
  assert.ok(result.results[0].definitions.some(item => item.name === 'middleware'));
  const removed = run(remove);
  assert.equal(removed.status, 0, removed.stderr);
  assert.ok(!existsSync(plugin));
  const backup = readdirSync(project).find(name => name.startsWith('.agy-core-removed.'));
  assert.ok(existsSync(join(project, backup, 'agy-core/plugin.json')));
  assert.deepEqual(readdirSync(home), []);
});
