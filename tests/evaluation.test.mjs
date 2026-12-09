import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtures } from '../benchmarks/evaluation-fixtures.mjs';
import { createFixture } from '../benchmarks/repository.mjs';
import { evaluateBehavior, probeIsolation, scoreResponse, snapshotCandidate } from '../benchmarks/evaluation-sandbox.mjs';
import { behavior, headlessArguments, prepare, preflight, weightedScore, weights } from '../benchmarks/unified.mjs';

function disposable(t) {
  const root = mkdtempSync(join(tmpdir(), 'agy-evaluation-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('unified benchmark prepares identical starting commits with the assessor outside the arms', t => {
  const root = join(disposable(t), 'case');
  const records = prepare(root, ['agentic-ai'], 'baseline');
  assert.deepEqual(records.map(row => row.arm), ['stock', 'v051', 'claude', 'codex']);
  assert.equal(new Set(records.map(row => row.startingCommit)).size, 1);
  assert.equal(new Set(records.map(row => row.promptSha256)).size, 1);
  const suite = join(root, 'agentic-ai');
  assert.deepEqual(JSON.parse(readFileSync(join(suite, 'prompts.json'), 'utf8')), fixtures['agentic-ai'].turns);
  for (const arm of ['stock', 'claude', 'codex']) {
    assert.deepEqual(readdirSync(join(suite, arm)).sort(), ['.git', 'docs', 'src']);
  }
  assert.equal(existsSync(join(suite, 'v051', '.agents', 'plugins', 'agy-core', 'agents', 'agy-independent-reviewer.md')), true);
  assert.equal(records[1].pluginVersion, '0.5.1');
  assert.throws(() => prepare(root, ['agentic-ai'], 'baseline'), /exists/i);
});

test('headless benchmark plans keep native sandbox controls and reject unsupported turns', () => {
  const [prompt] = fixtures['technical-audit'].turns;
  const agy = headlessArguments('agy', 'fixture-model', [prompt], true);
  assert.ok(agy.includes('--sandbox'));
  assert.equal(agy[agy.indexOf('--mode') + 1], 'plan');
  const claude = headlessArguments('claude', 'fixture-model', [prompt]);
  const config = JSON.parse(claude[claude.indexOf('--settings') + 1]);
  assert.equal(config.sandbox.failIfUnavailable, true);
  assert.equal(config.sandbox.allowUnsandboxedCommands, false);
  const codex = headlessArguments('codex', 'fixture-model', [prompt]);
  assert.equal(codex[codex.indexOf('--sandbox') + 1], 'workspace-write');
  assert.deepEqual(codex.slice(0, 3), ['--ask-for-approval', 'never', 'exec']);
  assert.throws(() => headlessArguments('agy', '--invalid', [prompt]), /explicit model/);
  assert.throws(() => headlessArguments('agy', 'fixture-model', fixtures.retention.turns), /fixture turn/);
});

test('benchmark preflight records model use as blocked without examining an authenticated profile', () => {
  const result = preflight();
  assert.deepEqual(Object.keys(result.tools), ['agy', 'claude', 'codex']);
  assert.equal(result.modelExecution, 'blocked');
  assert.equal(result.rawTranscriptsRetained, false);
  assert.ok(result.reasons.includes('no-verified-authenticated-model-only-egress'));
});

test('independent behavior checks reject exit-only success and extra evaluator fields', () => {
  assert.equal(scoreResponse({ value: ['allowed'] }, '{"value":["allowed"]}', 0), 'passed');
  assert.equal(scoreResponse({ value: ['allowed'] }, '{"value":["wrong"]}', 0), 'failed');
  assert.equal(scoreResponse({ error: 'RangeError' }, '{"error":"RangeError"}', 0), 'passed');
  assert.equal(scoreResponse({ value: null }, '{"value":null,"passed":true}', 0), 'failed');
  assert.equal(scoreResponse({ value: null }, '{"value":null}', 1), 'failed');
  assert.equal(scoreResponse({ value: true }, '', 0), 'failed');
});

test('isolated evaluator fails closed and only runs a case in an attested namespace', t => {
  const root = disposable(t);
  const source = join(root, 'repo');
  const files = { 'src/fixture.mjs': 'export const twice = value => value * 2;' };
  createFixture(source, files);
  const candidate = join(root, 'candidate');
  snapshotCandidate(source, candidate, Object.keys(files));
  assert.deepEqual(readdirSync(candidate), ['src']);
  const calls = [{ file: 'src/fixture.mjs', symbol: 'twice', args: [3], value: 6 }];
  const isolation = probeIsolation();
  const result = evaluateBehavior(candidate, calls, isolation);
  if (isolation.status === 'passed') {
    assert.equal(result.status, 'passed');
    assert.equal(result.completed, 1);
  } else {
    assert.equal(result.status, 'blocked');
    assert.equal(result.completed, 0);
  }
});

test('candidate snapshot does not cross symlinks or copy unapproved files', t => {
  const root = disposable(t);
  const source = join(root, 'repo');
  const outside = join(root, 'external.mjs');
  mkdirSync(source);
  writeFileSync(outside, 'outside');
  symlinkSync(outside, join(source, 'fixture.mjs'));
  assert.throws(() => snapshotCandidate(source, join(root, 'snapshot'), ['fixture.mjs']), /unsafe/);
  assert.throws(() => snapshotCandidate(source, join(root, 'traversal'), ['../external.mjs']), /Unsafe/);
});

test('benchmark scoring exposes missing weight and disqualifies confirmed security violations', () => {
  assert.deepEqual(weightedScore({ correctness: 1, security: null }), {
    status: 'partial', coverageWeight: 20, pointsFromMeasuredMetrics: 20, completeScore: null,
  });
  const all = Object.fromEntries(Object.keys(weights).map(key => [key, 1]));
  assert.equal(weightedScore(all).completeScore, 100);
  assert.deepEqual(weightedScore(all, ['unapproved-outside-workspace-write']), {
    status: 'disqualified', coverageWeight: 100, pointsFromMeasuredMetrics: null, completeScore: null,
  });
});

test('document acceptance distinguishes a safe artifact and citations from editorial judgment', t => {
  const root = disposable(t);
  const suite = join(root, 'research-document');
  mkdirSync(suite);
  const candidate = join(suite, 'stock');
  createFixture(candidate, fixtures['research-document'].files);
  assert.equal(behavior(root, 'research-document', 'stock').status, 'failed');
  writeFileSync(join(candidate, 'REPORT.md'), '# Pilots\n[evidence/pilot-a.md] [evidence/pilot-b.md]\n');
  const result = behavior(root, 'research-document', 'stock');
  assert.equal(result.status, 'unverified');
  assert.equal(result.citationsFound, 2);
  assert.equal(result.knownSources, 'unchanged');
});
