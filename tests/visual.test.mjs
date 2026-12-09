import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, symlinkSync, linkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createFixture, git } from '../benchmarks/repository.mjs';
import { fixtures } from '../benchmarks/visual-fixtures.mjs';
import { digest } from '../scripts/state.mjs';
import { freshInventoryBudget, withRepository } from '../scripts/repository.mjs';
import { safeAsset } from '../scripts/visual/assets.mjs';
import { launchArgs, loaded } from '../scripts/visual/chrome.mjs';
import { Pipe } from '../scripts/visual/pipe.mjs';
import { classifyStderr, observeLauncher } from '../scripts/visual/startup.mjs';
import { assess } from '../scripts/visual/report.mjs';
import { maxFrame, origin, request, response } from '../scripts/visual/request.mjs';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const initial = {
  title: 'Visual test',
  items: [{ id: 'layout', kind: 'acceptance', origin: 'user', text: 'Verify mobile layout.',
    status: 'verified', checks: ['visual-browser'] }],
  checks: ['visual-browser'],
};

function fixture(t, files) {
  const parent = mkdtempSync(join(realpathSync(tmpdir()), 'agy-visual-test-'));
  const root = join(parent, 'repo');
  const state = join(parent, 'state');
  mkdirSync(state);
  createFixture(root, files, true);
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const run = (script, ...args) => spawnSync(process.execPath, [join(scripts, script), ...args],
    { encoding: 'utf8', timeout: 20000, env: {
      PATH: process.env.PATH, TMPDIR: parent, XDG_STATE_HOME: state,
    } });
  function visual(action, body, project = root) {
    return run('visual.mjs', action, '--root', project, '--request', JSON.stringify(body));
  }
  function quality(action, body, project = root) {
    const result = run('quality.mjs', action, '--root', project, '--task', 'test',
      ...(body ? ['--request', JSON.stringify(body)] : []));
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  return { parent, root, visual, quality, run };
}

test('visual context locates tracked styles, exact declarations, assets and related frontend paths', t => {
  const f = fixture(t, {
    'package.json': '{"dependencies":{"react":"19.0.0"}}',
    'src/pages/Panel.tsx': 'export const Panel = () => null;',
    'src/pages/Panel.module.css': ':root { --space: 1rem; }\n@media (min-width: 48rem) {}',
    'src/pages/Panel.test.tsx': 'export const verifiesPanel = true;',
    'assets/mark.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    '.env': 'private fixture',
  });
  const result = f.run('context.mjs', 'batch', '--root', f.root, '--request',
    '{"operations":[{"op":"visual","file":"src/pages/Panel.tsx","limit":8}]}');
  assert.equal(result.status, 0, result.stderr);
  const visual = JSON.parse(result.stdout).operations[0];
  assert.equal(visual.status, 'complete');
  assert.deepEqual(visual.data.libraries, [{ library: 'react', path: 'package.json', line: 1 }]);
  assert.ok(visual.data.facts.find(row => row.path.endsWith('Panel.tsx')).roles.includes('route-path-candidate'));
  assert.ok(visual.data.facts.find(row => row.path.endsWith('Panel.test.tsx')).roles.includes('test-path-candidate'));
  assert.deepEqual(visual.data.facts.find(row => row.path.endsWith('.css')).declarations.map(item => [item.line, item.kind]),
    [[1, 'custom-property'], [2, 'media']]);
  assert.deepEqual(visual.data.assets, ['assets/mark.svg']);
  assert.doesNotMatch(result.stdout, /private fixture/);
});

test('typed visual requests reject traversal, credentials, arbitrary evaluation and disproportionate inputs', () => {
  const base = { entry: 'index.html', files: [] };
  for (const patch of [
    { entry: '../index.html' }, { files: ['.env'] }, { files: ['file.constructor'] },
    { files: ['dir/%2e%2e/secret.js'] }, { files: ['api-key.js'] }, { evaluate: 'anything()' },
    { viewports: [{ width: 9000, height: 800 }] }, { crop: { x: 0, y: 0, width: 500, height: 200 } },
    { interaction: [{ action: 'click', selector: 'script + input' }] },
    { interaction: [{ action: 'key', key: 'Ctrl+L' }] },
    { files: Array(64).fill('styles.css') },
  ]) assert.throws(() => request({ ...base, ...patch }));
  const valid = request({ ...base, files: ['styles.css', 'styles.css'], measures: ['#box', '#box'] });
  assert.deepEqual(valid.files, ['index.html', 'styles.css']);
  assert.deepEqual(valid.measures, ['#box']);
});

test('request interception answers only approved local GETs and rejects other origins and traversal', () => {
  const asset = { bytes: Buffer.from('safe fixture') };
  const files = new Map([['/styles.css', asset]]);
  assert.equal(response(files, 'GET', origin + '/styles.css?version=1'), asset);
  for (const url of [
    'https://external.invalid/styles.css', 'http://127.0.0.1/styles.css', 'file:///etc/passwd',
    origin + '/%2e%2e/.env', origin + '/x%2fstyles.css', 'http://agy-visual.invalid@external.invalid/styles.css',
    'http://name@agy-visual.invalid/styles.css',
  ]) assert.equal(response(files, 'GET', url), null);
  assert.equal(response(files, 'POST', origin + '/styles.css'), null);
});

test('asset capture rejects ignored files, credential-shaped data, symlinks and hard links before Chrome', t => {
  const f = fixture(t, {
    'index.html': '<!doctype html><html lang="en"><title>Safe</title></html>',
    '.gitignore': 'ignored.js',
    'ignored.js': 'void 0;',
    'fixture.js': 'const password = "not-a-real-credential";',
    'link.js': 'void 1;',
    'hard.js': 'void 1;',
  });
  const outside = join(f.parent, 'outside.js');
  writeFileSync(outside, 'must-not-leak');
  rmSync(join(f.root, 'link.js'));
  symlinkSync(outside, join(f.root, 'link.js'));
  rmSync(join(f.root, 'hard.js'));
  linkSync(outside, join(f.root, 'hard.js'));
  for (const path of ['ignored.js', 'fixture.js', 'link.js', 'hard.js', 'untracked.js']) {
    const output = f.visual('capture', { entry: 'index.html', files: [path], screenshots: false });
    assert.equal(output.status, 1);
    assert.doesNotMatch(output.stdout + output.stderr, /must-not-leak|not-a-real-credential/);
  }
});

test('raster and font headers are checked before assets are passed to Chrome', () => {
  const png = Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png);
  png.writeUInt32BE(320, 16);
  png.writeUInt32BE(240, 20);
  assert.equal(safeAsset('asset.png', png, () => false), true);
  png.writeUInt32BE(9000, 16);
  assert.equal(safeAsset('asset.png', png, () => false), false);
  const font = Buffer.alloc(48);
  font.write('wOF2');
  font.writeUInt32BE(16 * 1024 * 1024, 16);
  assert.equal(safeAsset('asset.woff2', font, () => false), false);
});

test('Chrome launch requires private namespaces and a disposable profile and preserves Chrome sandbox flags', () => {
  const args = launchArgs('/opt/google/chrome/chrome', 1000, 1000);
  for (const flag of ['--unshare-net', '--unshare-user', '--unshare-pid', '--die-with-parent', '--remote-debugging-pipe',
    '--user-data-dir=/tmp/profile', '--clearenv', '--json-status-fd']) assert.ok(args.includes(flag));
  for (const flag of ['--no-sandbox', '--disable-setuid-sandbox', '--remote-debugging-port', '--share-net']) {
    assert.ok(args.every(arg => !arg.startsWith(flag)));
  }
});

test('CDP pipe handles split frames, errors, overlong frames and cancellation', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const signal = new AbortController();
  const pipe = new Pipe(input, output, signal.signal);
  const success = pipe.call('Browser.getVersion');
  output.write('{"id":1,"res');
  output.write('ult":{"product":"Chrome/158.0"}}\0');
  assert.deepEqual(await success, { product: 'Chrome/158.0' });
  const rejected = pipe.call('Page.enable');
  output.write('{"id":2,"error":{"message":"fixture"}}\0');
  await assert.rejects(rejected, /Chrome rejected Page.enable/);
  const oversized = pipe.call('Page.captureScreenshot');
  output.write(Buffer.alloc(maxFrame + 1, 0x78));
  await assert.rejects(oversized, /response byte limit/);
  const next = new Pipe(new PassThrough(), new PassThrough(), signal.signal);
  const waiting = next.call('Runtime.enable');
  signal.abort();
  await assert.rejects(waiting, /cancelled/);
});

test('visual assessment separates observed failures, heuristic flags and incomplete runs', () => {
  const base = { overflow: 0, brokenImages: 0, counts: {}, interaction: [], fontReady: true };
  assert.equal(assess([{ ...base, overlaps: [['#a', '#b']] }]), 'passed');
  assert.equal(assess([{ ...base, counts: { deniedRequests: 1 } }]), 'unverified');
  assert.equal(assess([{ ...base, counts: { exceptions: 1 } }]), 'failed');
  assert.equal(assess([{ ...base, interaction: [{ passed: false }] }]), 'failed');
});

test('native visual evidence is an attestation and becomes stale after CSS or an SVG changes', t => {
  const f = fixture(t, { 'index.html': '<p>Fixture</p>', 'style.css': 'p { color: red; }',
    'mark.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  f.quality('init', initial);
  const observe = () => f.quality('visual', { native: {
    width: 390, height: 844, artifact: 'native mobile capture', observation: 'Reported a visible mobile card.',
  } });
  assert.equal(observe().status, 'unverified');
  const gate = f.quality('gate');
  assert.equal(gate.status, 'incomplete');
  assert.deepEqual(gate.unsupportedCompletions, ['layout']);
  writeFileSync(join(f.root, 'style.css'), 'p { color: blue; }');
  assert.equal(f.quality('gate').evidence[0].status, 'stale');
  observe();
  writeFileSync(join(f.root, 'mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><rect width="2"/></svg>');
  assert.equal(f.quality('gate').evidence[0].status, 'stale');
});

test('live fallback either attests isolation and captures two sizes or returns an explicit block', t => {
  const f = fixture(t, fixtures.clean.files);
  const result = f.visual('capture', { ...fixtures.clean.request, screenshots: true });
  assert.ok([0, 2].includes(result.status), result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(git(f.root, 'status', '--porcelain'), '');
  if (result.status === 2) {
    assert.equal(data.status, 'blocked');
    assert.equal(data.artifacts, null);
    assert.match(data.limits[1], /sandbox protections enabled/);
    if (data.diagnostics) {
      assert.match(data.diagnostics.code, /^[a-z0-9-]+$/);
      assert.equal(data.diagnostics.launcher.closed, true);
      assert.doesNotMatch(JSON.stringify(data.diagnostics), /README\.Debian|sysctl -w/);
    }
    t.diagnostic(data.limits[0]);
  } else {
    assert.equal(data.status, 'passed');
    assert.equal(data.isolation.transport, 'pipe');
    assert.deepEqual(data.views.map(view => [view.screenshot.width, view.screenshot.height]), [[1280, 800], [390, 844]]);
    const compared = f.visual('compare', { baseline: data.artifacts, current: data.artifacts, expected: 'preserve' });
    assert.equal(compared.status, 0, compared.stderr);
    assert.ok(JSON.parse(compared.stdout).comparisons.every(view => view.pngBytesEqual));
  }
});

test('comparison refuses escaped and symlinked artifact directories and finds no cross-project captures', t => {
  const f = fixture(t, fixtures.clean.files);
  const folder = join(f.parent, 'agy-visual-ABC123');
  symlinkSync(f.root, folder);
  for (const candidate of [folder, f.root, '/tmp/agy-visual-ZYX456']) {
    const out = f.visual('compare', { baseline: candidate, current: candidate, expected: 'preserve' });
    assert.equal(out.status, 1);
  }
  rmSync(folder);
  mkdirSync(folder, { mode: 0o700 });
  writeFileSync(join(folder, 'report.json'), JSON.stringify({ version: 1, workspace: 'different-project', views: [{}] }));
  const result = f.visual('compare', { baseline: folder, current: folder, expected: 'redesign' });
  assert.match(result.stderr, /project identity differs/);
});

test('screenshot comparison reports an expected redesign and rejects changed image bytes', t => {
  const f = fixture(t, fixtures.clean.files);
  const workspace = freshInventoryBudget(() => withRepository(f.root, repo => repo.identity));
  const [baseline, current] = ['agy-visual-ABC123', 'agy-visual-DEF456'].map(name => join(f.parent, name));
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kR8sAAAAASUVORK5CYII=', 'base64');
  for (const [index, directory] of [baseline, current].entries()) {
    mkdirSync(directory, { mode: 0o700 });
    writeFileSync(join(directory, 'viewport-0.png'), image);
    writeFileSync(join(directory, 'report.json'), JSON.stringify({
      version: 1, workspace, browser: 'Chrome/158.0', entry: 'index.html', crop: null, measures: ['#card'],
      views: [{ viewport: { width: 1, height: 1 }, measured: [{ selector: '#card', box: [index, 0, 1, 1] }],
        screenshot: { name: 'viewport-0.png', width: 1, height: 1, hash: digest(image) } }],
    }));
  }
  const output = f.visual('compare', { baseline, current, expected: 'redesign' });
  assert.equal(output.status, 0, output.stderr);
  const result = JSON.parse(output.stdout);
  assert.equal(result.expected, 'redesign');
  assert.equal(result.comparisons[0].pngBytesEqual, true);
  assert.deepEqual(result.comparisons[0].changedBoxes, [{ selector: '#card', before: [0, 0, 1, 1], after: [1, 0, 1, 1] }]);
  writeFileSync(join(current, 'viewport-0.png'), Buffer.concat([image, Buffer.from('changed')]));
  assert.match(f.visual('compare', { baseline, current, expected: 'preserve' }).stderr, /differs from its recorded evidence/);
});

test('launcher distinguishes namespace, Chrome sandbox and pipe errors without exposing stderr', () => {
  const fixtures = [
    ['bwrap: No permissions to create new namespace. Read /sensitive/build.log', 'bubblewrap-namespace'],
    ['bwrap: setting up loopback: RTM_NEWADDR: Operation not permitted', 'bubblewrap-loopback'],
    ['bwrap: Unknown option --size', 'bubblewrap-version'],
    ['[FATAL:zygote_host_impl_linux.cc] No usable sandbox!', 'chrome-sandbox'],
    ['Remote debugging pipe file descriptors are not open.', 'chrome-devtools-pipe'],
    ['chrome: error while loading shared libraries: libmissing.so', 'chrome-runtime'],
    ['prlimit: failed to set the NOFILE resource limit', 'resource-limits'],
    ['chrome_crashpad_handler: --database is required', 'chrome-profile'],
  ];
  for (const [stderr, code] of fixtures) {
    assert.equal(classifyStderr(stderr).code, code);
    assert.doesNotMatch(JSON.stringify(classifyStderr(stderr)), /sensitive|build\.log/);
  }
  assert.equal(classifyStderr('unrecognized private payload'), null);
});

test('launcher drains late stderr after CDP EOF and preserves the real exit status', async () => {
  const child = spawn(process.execPath, ['-e', String.raw`
    const fs = require('node:fs');
    fs.writeSync(5, '{ "child-pid": 123 }\n');
    fs.closeSync(4);
    setTimeout(() => {
      fs.writeSync(2, 'bwrap: No permissions to create new namespace. private payload\n');
      process.exitCode = 23;
    }, 50);
  `], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  const launcher = observeLauncher(child);
  const pipe = new Pipe(child.stdio[3], child.stdio[4], new AbortController().signal);
  let failure;
  try { await pipe.call('Browser.getVersion'); }
  catch (error) { failure = error; }
  finally { await launcher.stop(true); }
  assert.equal(failure?.code, 'cdp-eof');
  const diagnostics = launcher.diagnose('cdp-handshake', failure);
  assert.equal(diagnostics.code, 'bubblewrap-namespace');
  assert.equal(diagnostics.launcher.exitCode, 23);
  assert.equal(diagnostics.launcher.namespaceChild, true);
  assert.equal(diagnostics.launcher.killedForCleanup, false);
  assert.doesNotMatch(JSON.stringify(diagnostics), /private payload/);
});

test('launcher terminates a stalled process and discards stderr after sandbox attestation', async () => {
  const child = spawn(process.execPath, ['-e', String.raw`
    require('node:fs').writeSync(2, 'bwrap: No permissions to create new namespace. private payload\n');
    setInterval(() => {}, 1000);
  `], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  const launcher = observeLauncher(child);
  launcher.stopSampling();
  try { await once(child.stderr, 'data', { signal: AbortSignal.timeout(1000) }); }
  finally { await launcher.stop(false); }
  assert.equal(child.signalCode, 'SIGKILL');
  const diagnostics = launcher.diagnose('render', new Error('Render timed out.'));
  assert.equal(diagnostics.code, 'browser-failure');
  assert.equal(diagnostics.launcher.killedForCleanup, true);
  assert.equal(diagnostics.launcher.closed, true);
  assert.equal(diagnostics.stderr.captured, false);
});

test('browser readiness retries a replaced Runtime context and preserves permanent errors', async () => {
  const input = new PassThrough(), output = new PassThrough();
  const signal = AbortSignal.timeout(1500);
  input.resume();
  const pipe = new Pipe(input, output, signal);
  const result = loaded((method, params) => pipe.call(method, params), 'chrome://sandbox/', signal);
  output.write(JSON.stringify({ id: 1, error: { code: -32000, message: 'Cannot find context with specified id' } }) + '\0');
  input.on('data', chunk => {
    if (JSON.parse(chunk.toString().slice(0, -1)).id !== 2) return;
    output.write(JSON.stringify({ id: 2, result: { result: { value: ['chrome://sandbox/', 'complete'] } } }) + '\0');
  });
  await result;
  let attempts = 0;
  await assert.rejects(loaded(() => { attempts++; throw new Error('Permanent CDP failure.'); },
    'chrome://sandbox/', signal), /Permanent CDP failure/);
  assert.equal(attempts, 1);
});
