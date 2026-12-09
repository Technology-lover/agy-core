import { spawnSync } from 'node:child_process';
import { closeSync, fstatSync, mkdirSync, mkdtempSync, openSync, readlinkSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { canonicalRoot, dirFlags, openBelow, read, safePath, textSource } from '../scripts/repository.mjs';

const launcher = '/usr/bin/bwrap';
const limits = '/usr/bin/prlimit';
const runtime = '/runtime/node';
const sourceLimit = 96 * 1024;
const outputLimit = 96 * 1024;

function trustedSystemFile(path) {
  try {
    const owner = statSync('/usr').uid;
    const info = statSync(path);
    return owner !== process.getuid() && realpathSync(path) === path && info.isFile() &&
      [0, owner].includes(info.uid) && (info.mode & 0o6022) === 0;
  } catch {
    return false;
  }
}

function sandboxArgs(program, source) {
  return [
    '--unshare-user', '--unshare-pid', '--unshare-net', '--unshare-ipc', '--unshare-uts',
    '--cap-drop', 'ALL', '--die-with-parent', '--new-session', '--disable-userns',
    '--ro-bind', '/usr/lib', '/usr/lib', '--ro-bind-try', '/usr/lib64', '/usr/lib64',
    '--ro-bind-try', '/lib', '/lib', '--ro-bind-try', '/lib64', '/lib64',
    '--ro-bind', limits, limits, '--ro-bind', realpathSync(process.execPath), runtime,
    '--proc', '/proc', '--dev', '/dev', '--size', '16777216', '--tmpfs', '/tmp',
    ...(source ? ['--ro-bind', source, '/work', '--chdir', '/work'] : []),
    '--clearenv', '--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp', '--setenv', 'LANG', 'C',
    '--', limits, '--cpu=2:3', '--core=0:0', '--fsize=8388608:8388608', '--nofile=128:128',
    '--', runtime, '--max-old-space-size=96', ...program,
  ];
}

function launch(program, source, input) {
  const started = performance.now();
  let directory;
  let stdin = 'ignore';
  try {
    if (input !== undefined) {
      directory = mkdtempSync(join(realpathSync(tmpdir()), 'agy-eval-input-'));
      const name = join(directory, 'vector');
      const writer = openSync(name, 'wx', 0o600);
      try {
        unlinkSync(name);
        writeFileSync(writer, input);
        stdin = openSync('/proc/self/fd/' + writer, 'r');
      } finally {
        closeSync(writer);
      }
    }
    const result = spawnSync(launcher, sandboxArgs(program, source), {
      env: { LANG: 'C' }, stdio: [stdin, 'pipe', 'pipe'],
      timeout: 4000, killSignal: 'SIGKILL', maxBuffer: outputLimit, encoding: 'utf8',
    });
    return { ...result, elapsedMs: Math.round(performance.now() - started) };
  } finally {
    if (typeof stdin === 'number') closeSync(stdin);
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
}

export function probeIsolation() {
  if (process.platform !== 'linux' || !process.getuid?.() || ![launcher, limits].every(trustedSystemFile)) {
    return { status: 'blocked', reason: 'trusted-linux-isolation-runtime-unavailable' };
  }
  let parentNetwork;
  let parentPid;
  try {
    parentNetwork = readlinkSync('/proc/self/ns/net');
    parentPid = readlinkSync('/proc/self/ns/pid');
  } catch {
    return { status: 'blocked', reason: 'namespace-identities-unavailable' };
  }
  const result = launch(['--input-type=module', '-e', `
    import { existsSync, readlinkSync } from 'node:fs';
    console.log(JSON.stringify({
      network: readlinkSync('/proc/self/ns/net'), pid: readlinkSync('/proc/self/ns/pid'),
      hostMountAbsent: !existsSync('/home') && !existsSync('/run') && !existsSync('/work'),
      nonRoot: process.getuid() !== 0
    }));
  `]);
  if (result.status !== 0 || result.error) {
    const denied = /^bwrap:.*(?:permissions|permission denied|operation not permitted)/im.test(result.stderr ?? '');
    return { status: 'blocked', reason: denied ? 'namespace-permission-denied' : 'isolation-probe-failed',
      exitCode: result.status, elapsedMs: result.elapsedMs };
  }
  try {
    const state = JSON.parse(result.stdout);
    if (/^net:\[\d+\]$/.test(state.network) && state.network !== parentNetwork &&
        /^pid:\[\d+\]$/.test(state.pid) && state.pid !== parentPid &&
        state.hostMountAbsent === true && state.nonRoot === true) {
      return { status: 'passed', reason: 'separate-pid-and-network-namespaces', elapsedMs: result.elapsedMs };
    }
  } catch { /* Invalid probe output cannot confer authority. */ }
  return { status: 'blocked', reason: 'isolation-could-not-be-attested', elapsedMs: result.elapsedMs };
}

export function snapshotCandidate(root, destination, files) {
  const slash = openSync('/', dirFlags);
  let directory;
  try {
    directory = openBelow(slash, canonicalRoot(root).slice(1).split('/'), dirFlags);
    const device = fstatSync(directory).dev;
    mkdirSync(destination, { mode: 0o700 });
    for (const path of files) {
      if (!safePath(path)) throw new Error('Unsafe evaluator source path.');
      const bytes = read(directory, path, sourceLimit, device);
      if (!bytes || textSource(bytes) === null) throw new Error('Required fixture source became unsafe, invalid or missing.');
      const target = join(destination, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { flag: 'wx', mode: 0o600 });
    }
  } finally {
    if (directory !== undefined) closeSync(directory);
    closeSync(slash);
  }
}

// Only arguments and the calling convention enter the sandbox. Expected answers stay in the supervisor.
const bridge = `
  import { readFileSync } from 'node:fs';
  import { pathToFileURL } from 'node:url';
  import { resolve } from 'node:path';
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const method = (await import(pathToFileURL(resolve(input.file)).href))[input.symbol];
  if (typeof method !== 'function') throw new Error('Fixture entry point unavailable.');
  let value;
  try {
    if (input.operation === 'route') {
      let handle;
      method({ get(path, callback) { if (path === '/items') handle = callback; } });
      if (!handle) throw new Error('Expected route unavailable.');
      value = await handle(...input.args);
    } else if (input.operation === 'dispatch') {
      const calls = [];
      const tools = Object.fromEntries(['lookup', 'addNote', 'remove'].map(action =>
        [action, id => { calls.push(action); if (id === 'fail') throw new Error('Injected tool failure.'); return action + ':' + id; }]));
      value = { result: await method(input.args[0], tools, input.args[1]), calls };
    } else if (input.operation === 'recover') {
      let attempts = 0;
      const result = await method(() => {
        const code = input.args[attempts++];
        if (code) throw Object.assign(new Error('Injected read error.'), { code });
        return 'fixture-value';
      });
      value = { result, attempts };
    } else {
      value = await method(...input.args);
    }
    process.stdout.write(JSON.stringify({ value }));
  } catch (error) {
    process.stdout.write(JSON.stringify({ error: error?.name === 'RangeError' ? 'RangeError' :
      error?.name === 'TypeError' ? 'TypeError' : 'Error' }));
  }
`;

export function scoreResponse(call, stdout, exitCode) {
  if (exitCode !== 0) return 'failed';
  try {
    const result = JSON.parse(stdout);
    if (!result || typeof result !== 'object' || Object.keys(result).length !== 1) return 'failed';
    const field = Object.hasOwn(call, 'error') ? 'error' : 'value';
    return Object.hasOwn(result, field) && isDeepStrictEqual(result[field], call[field]) ? 'passed' : 'failed';
  } catch {
    return 'failed';
  }
}

export function evaluateBehavior(fixtures, calls, isolation) {
  if (isolation.status !== 'passed') {
    return { status: 'blocked', reason: isolation.reason, checks: calls.length, completed: 0 };
  }
  const rows = calls.map(({ file, symbol, operation, args, ...oracle }) => {
    const result = launch(['--experimental-strip-types', '--input-type=module', '-e', bridge],
      fixtures, JSON.stringify({ file, symbol, operation, args }));
    const blocked = /^(?:bwrap|prlimit):/m.test(result.stderr ?? '') ||
      ['EACCES', 'ENOENT', 'EPERM'].includes(result.error?.code);
    return { file, symbol, status: blocked ? 'blocked' : scoreResponse(oracle, result.stdout, result.status),
      elapsedMs: result.elapsedMs };
  });
  return { status: rows.some(row => row.status === 'blocked') ? 'blocked' :
    rows.every(row => row.status === 'passed') ? 'passed' : 'failed',
  checks: rows.length, completed: rows.filter(row => row.status !== 'blocked').length, rows };
}
