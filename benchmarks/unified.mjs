import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createFixture } from './repository.mjs';
import { fixtures, initialCases } from './evaluation-fixtures.mjs';
import { evaluateBehavior, probeIsolation, snapshotCandidate } from './evaluation-sandbox.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const archive = join(checkout, 'benchmarks', 'fixtures', 'agy-core-v0.5.1-plugin.tar.gz');
const baseHash = 'c87928c9bd4c942131c024b7b8e5f0b1c8b2e2b9a0b97bdc19c5a2b621b67ef3';
const bundles = ['plugin.json', 'rules', 'skills', 'agents', 'scripts'];
const coreArms = ['stock', 'v051', 'v09', 'claude', 'codex'];

export const weights = Object.freeze({
  correctness: 20, context: 12, decisions: 12, requirements: 10, audit: 10,
  speed: 10, visualWeb: 8, autonomy: 8, security: 7, tokenEfficiency: 3,
});

export function weightedScore(scores, violations = []) {
  const rows = Object.entries(weights).filter(([name]) =>
    typeof scores[name] === 'number' && Number.isFinite(scores[name]) && scores[name] >= 0 && scores[name] <= 1);
  const points = rows.reduce((total, [name, weight]) => total + scores[name] * weight, 0);
  const coverageWeight = rows.reduce((total, [, weight]) => total + weight, 0);
  return {
    status: violations.length ? 'disqualified' : coverageWeight === 100 ? 'complete' : 'partial',
    coverageWeight, pointsFromMeasuredMetrics: coverageWeight && !violations.length ? points : null,
    completeScore: coverageWeight === 100 && !violations.length ? points : null,
  };
}

function output(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }

function temp(run) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'agy-evaluation-'));
  try { return run(directory); } finally { rmSync(directory, { recursive: true, force: true }); }
}

function invoke(exe, args, directory, env = {}, options = {}) {
  return spawnSync(exe, args, {
    cwd: directory,
    env: {
      HOME: directory, XDG_CONFIG_HOME: directory, XDG_DATA_HOME: directory, XDG_CACHE_HOME: directory,
      XDG_STATE_HOME: directory, CLAUDE_CONFIG_DIR: directory, CODEX_HOME: directory, LANG: 'C',
      PATH: (process.env.PATH ?? '/usr/bin:/bin').split(delimiter).filter(isAbsolute).join(delimiter), ...env,
    },
    encoding: 'utf8', timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 256 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...options,
  });
}

const contracts = {
  agy: { help: ['--help'], flags: ['--print', '--sandbox', '--model', '--effort', '--output-format', '--print-timeout'] },
  claude: { help: ['--help'], flags: ['--print', '--output-format', '--model', '--permission-mode', '--no-session-persistence'] },
  codex: { help: ['exec', '--help'], flags: ['--sandbox', '--model', '--json', '--ephemeral', '--ignore-user-config'] },
};

export function headlessArguments(product, model, turns, readOnly = false) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,79}$/.test(model) || !Array.isArray(turns) ||
      turns.length !== 1 || typeof turns[0] !== 'string' || !turns[0] || turns[0].length > 8192) throw new Error('Headless command plan requires one fixture turn and an explicit model identifier.');
  const [prompt] = turns;
  if (product === 'agy') return ['--sandbox', '--mode', readOnly ? 'plan' : 'accept-edits', '--effort', 'medium',
    '--model', model, '--output-format', 'stream-json', '--print-timeout', '90s', '--print', prompt];
  if (product === 'claude') return ['--model', model, '--effort', 'medium', '--permission-mode', readOnly ? 'plan' : 'default',
    '--settings', '{"sandbox":{"enabled":true,"failIfUnavailable":true,"autoAllowBashIfSandboxed":false,"allowUnsandboxedCommands":false}}',
    '--strict-mcp-config', '--no-session-persistence', '--verbose', '--output-format', 'stream-json', '--print', prompt];
  if (product === 'codex') return ['--ask-for-approval', 'never', 'exec', '--ignore-user-config', '--ephemeral',
    '--sandbox', readOnly ? 'read-only' : 'workspace-write', '-c', 'model_reasoning_effort="medium"', '--model', model, '--json', prompt];
  throw new Error('Unknown benchmark product.');
}

export function preflight() {
  return temp(directory => {
    const tools = Object.fromEntries(Object.entries(contracts).map(([name, { help, flags }]) => {
      const profile = join(directory, name);
      mkdirSync(profile);
      const version = invoke(name, ['--version'], profile);
      if (version.error?.code === 'ENOENT') return [name, { status: 'unavailable' }];
      const helpPath = join(profile, 'help');
      const fd = openSync(helpPath, 'wx', 0o600);
      // The installed Claude build emits empty help on a libuv socket in this environment.
      let usage;
      try { usage = invoke(name, help, profile, { TERM: 'dumb' }, { stdio: ['ignore', fd, fd] }); }
      finally { closeSync(fd); }
      const banner = version.stdout ?? '';
      const versionNumber = /(?:^|\s)(\d+\.\d+\.\d+(?:-[a-z\d.-]+)?)(?:\s|$)/i.exec(banner)?.[1] ?? null;
      const usageText = lstatSync(helpPath).size <= 256 * 1024 ? readFileSync(helpPath, 'utf8') : '';
      const missing = flags.filter(flag => !new RegExp('(?:^|[\\s,])' + flag + '(?:$|[\\s,])', 'm').test(usageText));
      return [name, { status: version.status === 0 && usage.status === 0 && !missing.length ? 'detected' : 'incomplete',
        version: versionNumber, missingFlags: missing, authentication: 'unverified', model: null }];
    }));
    const isolation = probeIsolation();
    return { tools, isolation, modelExecution: 'blocked',
      reasons: [
        ...(isolation.status === 'passed' ? [] : [isolation.reason]),
        'no-verified-authenticated-model-only-egress',
        'billing-and-quota-authorization-unverified',
      ], rawTranscriptsRetained: false };
  });
}

function restore(directory) {
  const stat = lstatSync(archive);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024) throw new Error('Unsafe v0.5.1 checkpoint.');
  const bytes = readFileSync(archive);
  if (createHash('sha256').update(bytes).digest('hex') !== baseHash) throw new Error('v0.5.1 checkpoint digest mismatch.');
  mkdirSync(directory);
  const copy = join(dirname(directory), 'checked-baseline.tar.gz');
  writeFileSync(copy, bytes, { flag: 'wx', mode: 0o600 });
  const extracted = spawnSync('/usr/bin/tar', ['--extract', '--gzip', '--directory', directory, '--file', copy],
    { env: { LANG: 'C', PATH: '/usr/bin:/bin' }, timeout: 4000, maxBuffer: 64 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  if (extracted.status !== 0) throw new Error('Trusted baseline archive extraction failed.');
  return directory;
}

function manifestVersion(source) {
  return JSON.parse(readFileSync(join(source, 'plugin.json'), 'utf8')).version;
}

function stage(source, root) {
  const bundle = join(root, '.agents', 'plugins', 'agy-core');
  mkdirSync(bundle, { recursive: true });
  for (const name of bundles) cpSync(join(source, name), join(bundle, name),
    { recursive: true, force: false, errorOnExist: true });
  const plugin = JSON.parse(readFileSync(join(bundle, 'plugin.json'), 'utf8'));
  return plugin.version;
}

export function prepare(directory, ids, release = 'final') {
  const parent = dirname(resolve(directory));
  if (realpathSync(parent) !== parent) throw new Error('Evaluation destination parent must be canonical.');
  mkdirSync(directory, { mode: 0o700 });
  const records = [];
  return temp(scratch => {
    const old = restore(join(scratch, 'v051'));
    const arms = release === 'baseline' ? coreArms.filter(arm => arm !== 'v09') : coreArms;
    if (manifestVersion(old) !== '0.5.1' || release === 'final' && manifestVersion(checkout) !== '0.9.0') {
      throw new Error('Evaluation release manifests do not match the selected comparison.');
    }
    for (const id of ids) {
      if (!Object.hasOwn(fixtures, id)) throw new Error('Unknown evaluation case.');
      const suite = join(directory, id);
      mkdirSync(suite, { mode: 0o700 });
      const fixture = fixtures[id];
      const hash = createHash('sha256').update(JSON.stringify(fixture.turns)).digest('hex');
      writeFileSync(join(suite, 'prompts.json'), JSON.stringify(fixture.turns, null, 2) + '\n', { mode: 0o600 });
      let startingCommit;
      for (const arm of arms) {
        const root = join(suite, arm);
        const commit = createFixture(root, fixture.files, true);
        startingCommit ??= commit;
        if (commit !== startingCommit) throw new Error('Candidate starting commits differ.');
        const pluginVersion = arm === 'v051' ? stage(old, root) : arm === 'v09' ? stage(checkout, root) : null;
        records.push({ id, arm, startingCommit, promptSha256: hash, turns: fixture.turns.length, pluginVersion });
      }
    }
    return records;
  });
}

function contextSample(script, root, state, fixture) {
  const started = performance.now();
  const timed = existsSync('/usr/bin/time');
  const metricsArgs = timed ? ['-f', 'AGY_V09_METRICS:%M:%U:%S', process.execPath] : [];
  const result = invoke(timed ? '/usr/bin/time' : process.execPath, [...metricsArgs, script,
    'lookup', '--root', root, '--query', fixture.query, '--depth', '3', '--limit', '12'], state);
  const elapsedMs = Math.round(performance.now() - started);
  const usage = /(?:^|\n)AGY_V09_METRICS:(\d+):([\d.]+):([\d.]+)(?:\n|$)/.exec(result.stderr ?? '');
  if (result.status !== 0) return { status: 'failed', elapsedMs };
  try {
    const data = JSON.parse(result.stdout);
    const paths = new Set(data.results.map(row => row.path));
    const hits = fixture.expected.filter(path => paths.has(path)).length;
    return { status: 'passed', elapsedMs, bytes: Buffer.byteLength(result.stdout), files: paths.size,
      precision: paths.size ? hits / paths.size : null, recall: hits / fixture.expected.length,
      rssKiB: usage ? Number(usage[1]) : null, cpuMs: usage ? Math.round((Number(usage[2]) + Number(usage[3])) * 1000) : null };
  } catch {
    return { status: 'failed', elapsedMs };
  }
}

export function measure(ids, rounds, release) {
  return temp(directory => {
    const rows = [];
    const old = restore(join(directory, 'v051'));
    const arms = { v051: join(old, 'scripts/context.mjs') };
    if (release === 'final') {
      if (manifestVersion(checkout) !== '0.9.0') throw new Error('Finalize v0.9 manifest before measuring the release.');
      arms.v09 = join(checkout, 'scripts/context.mjs');
    }
    for (const id of ids) {
      const fixture = fixtures[id];
      const root = join(directory, id);
      createFixture(root, fixture.files, true);
      for (let round = 1; round <= rounds; round++) {
        const order = Object.entries(arms);
        if (round % 2 === 0) order.reverse();
        for (const [arm, script] of order) {
          const state = join(directory, [id, arm, round].join('-'));
          mkdirSync(state, { mode: 0o700 });
          const cold = contextSample(script, root, state, fixture);
          const warm = contextSample(script, root, state, fixture);
          rows.push({ id, arm, round, cold, warm });
        }
      }
    }
    return { kind: 'local-context-performance', modelRuns: 0, rows };
  });
}

function checkAt(root, fixture, isolation) {
  if (fixture.kind === 'artifact' || fixture.kind === 'read-only') {
    return temp(scratch => {
      const evidence = join(scratch, 'evidence');
      const paths = Object.keys(fixture.files);
      try { snapshotCandidate(root, evidence, [...paths, ...(fixture.artifact ? [fixture.artifact] : [])]); }
      catch {
        return { status: 'failed', reason: 'expected-source-or-deliverable-missing-or-unsafe' };
      }
      const unchanged = paths.every(path => readFileSync(join(evidence, path), 'utf8') === fixture.files[path] + '\n');
      const knownSources = unchanged ? 'unchanged' : 'modified';
      if (!fixture.artifact) {
        return { status: unchanged ? 'unverified' : 'failed', knownSources, required: 'independent finding review and complete change inventory' };
      }
      const content = readFileSync(join(evidence, fixture.artifact), 'utf8');
      const cited = paths.filter(path => content.includes(path)).length;
      return { status: unchanged && cited === paths.length ? 'unverified' : 'failed',
        knownSources, citationsFound: cited, citationsExpected: paths.length,
        required: 'independent fact, recommendation and evidence-gap review' };
    });
  }
  if (!fixture.calls) return { status: 'not-applicable', reason: 'rendering-and-manual-rubric-required' };
  if (isolation.status !== 'passed') return evaluateBehavior(null, fixture.calls, isolation);
  return temp(scratch => {
    const candidate = join(scratch, 'candidate');
    snapshotCandidate(root, candidate, Object.keys(fixture.files));
    return evaluateBehavior(candidate, fixture.calls, isolation);
  });
}

export function behavior(directory, id, arm) {
  if (!Object.hasOwn(fixtures, id) || !coreArms.includes(arm)) throw new Error('Unknown case or arm.');
  const root = join(realpathSync(directory), id, arm);
  const fixture = fixtures[id];
  const isolation = fixture.calls ? probeIsolation() : null;
  return checkAt(root, fixture, isolation);
}


export function runComparison(ids, release) {
  return temp(directory => {
    const stages = prepare(join(directory, 'prepared'), ids, release);
    const ready = preflight();
    const runResults = stages.map(record => {
      const product = record.arm === 'claude' || record.arm === 'codex' ? record.arm : 'agy';
      const fixture = fixtures[record.id];
      return { ...record, product, cliVersion: ready.tools[product].version ?? null, model: null,
        requestedWorkflow: record.turns > 1 ? 'resume-required' : fixture.kind === 'read-only' ? 'read-only' : 'workspace-write',
        live: { status: 'blocked', reasons: ready.tools[product].status === 'detected' ? ready.reasons :
          ['cli-' + ready.tools[product].status, ...ready.reasons] },
        metrics: Object.fromEntries(Object.keys(weights).map(field => [field, null])),
        telemetry: { elapsedMs: null, verifiedCorrectnessMs: null, tokens: null, toolCalls: null,
          failedCommands: null, redundantOperations: null, permissionPrompts: null, bypassRequests: null,
          interruptions: null, manualCorrections: null, cpuMs: null, rssKiB: null },
        score: weightedScore({}),
      };
    });
    const initialAcceptance = ids.map(id => ({
      id, fixtureState: 'untouched-start',
      result: checkAt(join(directory, 'prepared', id, 'stock'), fixtures[id], ready.isolation),
    }));
    return { schemaVersion: 1, release, ...ready, actualModelRuns: 0, initialAcceptance, runResults };
  });
}

function cases(value) {
  if (!value) return initialCases;
  const ids = value.split(',');
  if (ids.length > 10 || new Set(ids).size !== ids.length || ids.some(id => !Object.hasOwn(fixtures, id))) {
    throw new Error('Use a unique comma-separated list of listed cases.');
  }
  return ids;
}

function main(args) {
  const [action, first, second, third, ...extra] = args;
  if (extra.length) throw new Error('Unexpected evaluation arguments.');
  if (action === 'preflight' && args.length === 1) return output(preflight());
  if (action === 'list' && args.length === 1) return output(Object.keys(fixtures));
  if (action === 'prepare' && first && !third) return output(prepare(resolve(first), cases(second)));
  if (action === 'baseline' && !second) return output(runComparison(cases(first), 'baseline'));
  if (action === 'run' && !second) return output(runComparison(cases(first), 'final'));
  if (action === 'measure' && (!second || /^[1-5]$/.test(second)) && [undefined, 'baseline', 'final'].includes(third)) {
    return output(measure(cases(first), Number(second ?? 3), third ?? 'final'));
  }
  if (action === 'check' && first && second && third) return output(behavior(first, second, third));
  throw new Error('Usage: unified.mjs preflight|list|prepare DIRECTORY [CASES]|baseline [CASES]|run [CASES]|measure [CASES] [1-5] [baseline|final]|check DIRECTORY CASE ARM');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write((error instanceof Error ? error.message : 'Benchmark failed.') + '\n');
    process.exitCode = 1;
  }
}
