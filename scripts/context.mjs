import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import {
  MAX_FILE, MAX_FILES, MAX_OUTPUT, MAX_SOURCE, budget, canonicalRoot,
  command, omitted, read, textSource, withRepository,
} from './repository.mjs';
import { advanced, usage } from './intelligence.mjs';

function matches(lines, terms, query, cwd) {
  const result = budget() ? command('rg', ['--no-config', '--no-unicode', '--color=never', '-n', '-i', '-F',
    ...terms.flatMap(term => ['-e', term]), '--', '-'],
  { cwd, input: lines.join('\n') + '\n' }) : null;
  if (result && !result.error && [0, 1].includes(result.status)) {
    return { engine: 'ripgrep', indices: result.stdout.toString().split('\n')
      .filter(Boolean).map(line => Number.parseInt(line, 10) - 1) };
  }
  const indices = [];
  for (const [index, line] of lines.entries()) {
    if (!budget()) {
      omitted.add('time limit');
      break;
    }
    if (query.test(line)) indices.push(index);
  }
  return { engine: 'node', indices };
}

function scan(root, device, { algorithm, paths }, terms, scratch) {
  const testPath = /(?:^|\/)(?:tests?|specs?|__tests__)(?:\/|$)|[._-](?:test|spec)\./i;
  const query = new RegExp(terms.join('|'), 'i');
  const termPatterns = terms.map(term => new RegExp(term, 'i'));
  const scored = paths.map(([path, oid]) => ({
    path, oid, test: testPath.test(path),
    score: termPatterns.filter(pattern => pattern.test(path)).length * 4,
  })).sort((a, b) => b.score - a.score);
  const lines = [];
  const scanned = [];
  let attempted = 0;
  let bytes = 0;
  for (const entry of scored) {
    if (!budget() || attempted >= MAX_FILES || bytes >= MAX_SOURCE) {
      omitted.add('source scan budget');
      break;
    }
    attempted++;
    const content = read(root, entry.path, Math.min(MAX_FILE, MAX_SOURCE - bytes), device);
    if (!content) {
      omitted.add('unsafe, missing or oversized paths');
      continue;
    }
    bytes += content.length;
    const body = textSource(content);
    if (body === null) {
      omitted.add('non-text or sensitive content');
      continue;
    }
    entry.changed = createHash(algorithm).update('blob ' + content.length + '\0')
      .update(content).digest('hex') !== entry.oid;
    entry.references = [];
    entry.hitTerms = new Set();
    entry.start = lines.length;
    scanned.push(entry);
    for (const line of body.split(/\r?\n/)) lines.push(line);
  }
  const { engine, indices } = lines.length ? matches(lines, terms, query, scratch) :
    { engine: 'none', indices: [] };
  let cursor = 0;
  for (const i of indices) {
    if (!budget()) {
      omitted.add('time limit');
      break;
    }
    while (cursor + 1 < scanned.length && scanned[cursor + 1].start <= i) cursor++;
    const entry = scanned[cursor];
    if (!entry || i >= lines.length) continue;
    const text = lines[i];
    const hits = termPatterns.filter(pattern => pattern.test(text));
    if (!hits.length) continue;
    for (const hit of hits) entry.hitTerms.add(hit);
    entry.references.push({ index: i, hits: hits.length });
    entry.references.sort((a, b) => b.hits - a.hits);
    if (entry.references.length > 3) {
      entry.references.pop();
      omitted.add('references per path limit');
    }
  }
  for (const entry of scanned) entry.score += entry.hitTerms.size * 5 + entry.references.length;
  const relevant = scanned.filter(entry => entry.score > 0);
  for (const entry of relevant) entry.score += Number(entry.changed) + Number(entry.test);
  relevant.sort((a, b) => b.score - a.score);
  const results = relevant.slice(0, 12).map(({ path, changed, test, references, start }) => ({
    path, worktreeDiffersFromIndex: changed, test,
    references: references.sort((a, b) => a.index - b.index).map(({ index }) => {
      const text = lines[index];
      const offset = Math.max(0, text.search(query) - 60);
      if (text.length > 200) omitted.add('snippet limit');
      const line = index - start + 1;
      return { start: line, end: line, text: text.slice(offset, offset + 200) };
    }),
  }));
  if (relevant.length > results.length) omitted.add('result limit');
  const topLevels = new Map();
  for (const [path] of paths) {
    const key = path.includes('/') ? path.split('/')[0] : '(root)';
    topLevels.set(key, (topLevels.get(key) ?? 0) + 1);
  }
  if (topLevels.size > 10) omitted.add('overview directory limit');
  return { engine, eligiblePaths: paths.length, scannedFiles: scanned.length,
    topLevels: [...topLevels.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10), results };
}

function main(args) {
  if (process.platform !== 'linux') throw new Error('Linux with procfs is required.');
  if (args.length !== 4 || args[0] !== '--root' || args[2] !== '--query' || args[1].startsWith('-')) {
    throw new Error('Usage: node scripts/context.mjs --root <repository> --query <keywords>');
  }
  const path = canonicalRoot(args[1]);
  const keywords = [...new Set(args[3].slice(0, 200).toLowerCase().match(/[a-z0-9_]{2,}/g))];
  const terms = keywords.slice(0, 8);
  if (args[3].length > 200 || keywords.length > 8) omitted.add('query limit');
  if (!terms.length) throw new Error('Use a nonempty keyword query.');
  withRepository(path, repo => {
    const report = scan(repo.root, repo.device, repo, terms, repo.scratch);
    const render = () => JSON.stringify({ ...report, incomplete: [...omitted] }, null, 2);
    while (Buffer.byteLength(render()) + 1 > MAX_OUTPUT && report.results.length) {
      report.results.pop();
      omitted.add('output byte limit');
    }
    writeFileSync(1, render() + '\n');
  });
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') writeFileSync(1, usage + '\n');
  else if (args[0] === '--root') main(args);
  else if (args[0] === 'batch') {
    const { batch } = await import('./batch.mjs');
    await batch(args.slice(1));
  } else advanced(args);
} catch (error) {
  // System errors can contain untrusted or sensitive path strings.
  writeFileSync(2, 'Context unavailable: ' + (error.code ? error.code : error.message) + '\n');
  process.exitCode = 1;
}
