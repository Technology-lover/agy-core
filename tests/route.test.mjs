import test from 'node:test';
import assert from 'node:assert/strict';
import { permissionProfiles, recovery, route } from '../scripts/route.mjs';

test('routing scales context and verification to scope and availability', () => {
  const fast = route({ intent: 'edit', files: 1, knownPaths: true });
  assert.equal(fast.mode, 'fast');
  assert.equal(fast.skill, null);
  assert.equal(fast.context, 'native-targeted');
  const normal = route({ intent: 'feature', files: 2, depth: 1 });
  assert.equal(normal.mode, 'balanced');
  assert.equal(normal.skill, 'agy-engineer');
  const deep = route({ intent: 'debug', files: 4, depth: 2, tools: { reviewer: true, structural: false } });
  assert.equal(deep.mode, 'deep');
  assert.equal(deep.context, 'native-targeted');
  assert.equal(deep.review, 'native-read-only-reviewer');
  const cowork = route({ intent: 'research', outputs: 3, independent: 9, tools: { orchestration: true } });
  assert.equal(cowork.mode, 'cowork');
  assert.equal(cowork.delegation.agents, 2);
  assert.equal(route({ intent: 'project', independent: 5 }).delegation.agents, 0);
});

test('security-sensitive work raises review requirements and never changes permissions', () => {
  const result = route({ intent: 'edit', files: 1, knownPaths: true, risks: ['production', 'untrusted-input'] });
  assert.equal(result.mode, 'deep');
  assert.equal(result.permissions.profile, 'sensitive');
  assert.equal(result.permissions.appliesSettings, false);
  assert.equal(result.review, 'explicit-review-skill');
  assert.equal(route({ intent: 'audit', profile: 'untrusted' }).permissions.profile, 'untrusted');
  assert.match(permissionProfiles().authority, /Preview only/);
  assert.throws(() => route({ intent: '__proto__' }), /Invalid/);
  assert.throws(() => route({ intent: 'debug', command: 'anything' }), /Invalid/);
});

test('recovery permits one reversible retry after a transient change', () => {
  const base = { cause: 'transient', retries: 0, changed: true, idempotent: true };
  assert.equal(recovery(base).retry, true);
  for (const incomplete of [{ idempotent: false }, { changed: false }, { retries: 1 },
    { cause: 'permission' }, { cause: 'authentication' }, { cause: 'deterministic' }]) {
    assert.equal(recovery({ ...base, ...incomplete }).retry, false);
  }
});

test('full-stack and AI routes use discrete skills with proportionate verification', () => {
  assert.equal(route({ intent: 'ai', risks: ['untrusted-input'] }).skill, 'agy-ai');
  const fullstack = route({ intent: 'fullstack', files: 3, tools: { browser: false, reviewer: true } });
  assert.equal(fullstack.skill, 'agy-fullstack');
  assert.equal(fullstack.review, 'native-read-only-reviewer');
  assert.equal(fullstack.visual, 'isolated-fallback-or-report-blocked');
});
