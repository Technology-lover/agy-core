import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(new URL('../scripts/context.mjs', import.meta.url));
function fixture(t, format = 'sha1') {
  const temp = mkdtempSync(join(tmpdir(), 'agy-context-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'repo');
  mkdirSync(root);
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '-q', '--template=', '--object-format=' + format);
  const write = (path, data) => {
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
  };
  const run = (path = root, query = 'middleware', env = process.env) =>
    spawnSync(process.execPath, [command, '--root', path, '--query', query],
      { encoding: 'utf8', env, timeout: 9000, stdio: ['ignore', 'pipe', 'pipe'] });
  return { temp, root, git, write, run };
}

function report(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('ranks relevant sources and tests with line references and worktree changes', t => {
  const f = fixture(t);
  f.write('src/middleware.js', '// first\nexport const middleware = true;\n');
  f.write('tests/router.test.js', '// exercises middleware\n');
  f.write('other.js', '// unrelated\n');
  f.git('add', '.');
  f.write('src/middleware.js', '// first\nexport const middleware = false;\n');
  const result = report(f.run());
  assert.deepEqual(result.results.map(item => item.path), ['src/middleware.js', 'tests/router.test.js']);
  assert.equal(result.results[0].references[0].start, 2);
  assert.equal(result.results[0].worktreeDiffersFromIndex, true);
  assert.equal(result.results[1].test, true);
});

test('excludes sensitive, ignored, binary and untracked sources', t => {
  const f = fixture(t);
  for (const path of ['.env.js', 'credentials.json', '.aws/cloud.js', 'private-key.pem',
    'hidden.js', 'nested/skip.js', 'local-ignore.js', 'kept.js']) f.write(path, 'middleware');
  f.write('raw.js', Buffer.from([0, 255, 0]));
  f.write('service.json', '{"description":"middleware","client_secret":"synthetic-secret-value"}');
  f.write('settings.yml', 'middleware: true\naccess_token: synthetic-access-token\n');
  f.write('http.js', 'middleware({ Authorization: "Bearer fake-benchmark-header" });');
  f.write('embedded.js', 'middleware; const token = "testsecret123";');
  f.write('.gitignore', 'hidden.js\n');
  f.write('nested/.gitignore', 'skip.js\n');
  f.write('.git/info/exclude', 'local-ignore.js\n');
  f.git('add', '-f', '.');
  f.write('untracked.js', 'middleware');
  assert.deepEqual(report(f.run()).results.map(item => item.path), ['kept.js']);
});

test('rejects aliases, external git metadata, symlink escapes and hard-linked sources', t => {
  const f = fixture(t);
  for (const path of ['folder/escape.js', 'link.js', 'hard.js', 'kept.js']) f.write(path, 'middleware');
  f.git('add', '.');
  const outside = join(f.temp, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'escape.js'), 'middleware OUTSIDE');
  rmSync(join(f.root, 'folder'), { recursive: true });
  rmSync(join(f.root, 'link.js'));
  rmSync(join(f.root, 'hard.js'));
  symlinkSync(outside, join(f.root, 'folder'));
  symlinkSync(join(outside, 'escape.js'), join(f.root, 'link.js'));
  linkSync(join(outside, 'escape.js'), join(f.root, 'hard.js'));
  symlinkSync(f.root, join(f.temp, 'alias'));
  assert.deepEqual(report(f.run()).results.map(item => item.path), ['kept.js']);
  assert.equal(f.run(join(f.temp, 'alias')).status, 1);
  writeFileSync(join(outside, '.git'), 'gitdir: ../repo/.git\n');
  assert.equal(f.run(outside).status, 1);
});

test('falls back without ripgrep and bounds output', t => {
  const f = fixture(t);
  const git = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
  const bin = join(f.temp, 'bin');
  mkdirSync(bin);
  symlinkSync(git, join(bin, 'git'));
  for (let i = 0; i < 40; i++) f.write('test/' + i + '.js', ('middleware' + 'x'.repeat(400) + '\n').repeat(5));
  f.git('add', '.');
  const run = f.run(f.root, 'middleware', { ...process.env, PATH: bin });
  const result = report(run);
  assert.equal(result.engine, 'node');
  assert.ok(result.results.length > 0);
  assert.ok(result.incomplete.includes('result limit'));
  assert.ok(Buffer.byteLength(run.stdout) <= 12 * 1024);
});

test('does not read repository Git configuration or inherit Git overrides', t => {
  const f = fixture(t);
  f.write('kept.js', 'middleware');
  f.git('add', '.');
  f.write('.git/config', '[invalid');
  const result = report(f.run(f.root, 'middleware', { ...process.env, GIT_INDEX_FILE: '/dev/null' }));
  assert.equal(result.results[0].path, 'kept.js');
});

test('fails closed for symlinked ignore metadata', t => {
  const f = fixture(t);
  f.write('kept.js', 'middleware');
  f.git('add', '.');
  const externalIgnore = join(f.temp, 'ignore');
  writeFileSync(externalIgnore, 'kept.js\n');
  symlinkSync(externalIgnore, join(f.root, '.gitignore'));
  const run = f.run();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Ignore metadata cannot be safely read/);
  assert.equal(run.stdout, '');
});

test('returns long-line evidence and ranks distinct query evidence over repeated noise', t => {
  const f = fixture(t);
  f.write('guide.md', '// middleware\n'.repeat(12));
  f.write('src/router.js', '// middleware\n'.repeat(4) +
    '// ' + 'x'.repeat(260) + ' authorization middleware\n');
  f.git('add', '.');
  const result = report(f.run(f.root, 'authorization middleware'));
  assert.equal(result.results[0].path, 'src/router.js');
  assert.match(result.results[0].references.find(item => item.start === 5).text, /authorization middleware/);
  assert.ok(result.incomplete.includes('snippet limit'));
  assert.ok(result.incomplete.includes('references per path limit'));
});

test('bounds source attempts even when files are missing and reports truncated overview roots', t => {
  const f = fixture(t);
  for (let i = 0; i < 301; i++) f.write('src/middleware-' + i + '.js', 'middleware');
  for (let i = 0; i < 11; i++) f.write('dir-' + i + '/file.js', 'middleware');
  f.git('add', '.');
  rmSync(join(f.root, 'src'), { recursive: true });
  const result = report(f.run());
  assert.equal(result.scannedFiles, 0);
  assert.ok(result.incomplete.includes('source scan budget'));
  assert.ok(result.incomplete.includes('overview directory limit'));
});

test('supports checked SHA-256 indexes and rejects invalid checksums', t => {
  const f = fixture(t, 'sha256');
  f.write('a.js', 'middleware');
  f.git('add', '.');
  assert.equal(report(f.run()).results[0].worktreeDiffersFromIndex, false);
  f.write('a.js', 'middleware updated');
  assert.equal(report(f.run()).results[0].worktreeDiffersFromIndex, true);
  const index = readFileSync(join(f.root, '.git/index'));
  index.fill(0, index.length - 32);
  f.write('.git/index', index);
  const run = f.run();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /checksum is invalid or unavailable/);
});

test('passes source to ripgrep through an unlinked descriptor', t => {
  const f = fixture(t);
  f.write('a.js', 'middleware');
  f.git('add', '.');
  const bin = join(f.temp, 'bin');
  mkdirSync(bin);
  const git = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
  symlinkSync(git, join(bin, 'git'));
  writeFileSync(join(bin, 'rg'), '#!/bin/sh\n' +
    '[ ! -e .git/agy-context-input ] && IFS= read -r line && [ "$line" = middleware ] || exit 2\n' +
    'printf "1:middleware\\n"\n', { mode: 0o700 });
  const result = report(f.run(f.root, 'middleware', { ...process.env, PATH: bin }));
  assert.equal(result.engine, 'ripgrep');
  assert.equal(result.results[0].references[0].text, 'middleware');
});
