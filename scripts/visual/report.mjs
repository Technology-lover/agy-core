import { closeSync, fstatSync, mkdtempSync, openSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { dirFlags, hasSensitiveContent, openBelow, read } from '../repository.mjs';
import { digest } from '../state.mjs';
import { browserRun } from './chrome.mjs';
import { loadFiles, request } from './request.mjs';

export const browserLimits = [
  'Local static content only. Layout, naming and overlap signals require review against the design contract.',
  'Screenshots and bounded interactions are not comprehensive accessibility, functionality or visual-quality evidence.',
  'CSS motion is paused for capture; scripted animation and raster differences can still be nondeterministic.',
  'Console and network counts exclude raw messages and URLs. No model-based visual inspection was executed.',
];
const reportName = 'report.json';
const lab = /^agy-visual-[A-Za-z0-9]{6}$/;
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const dimensions = bytes => {
  if (!bytes || bytes.length < 33 || bytes.length > 8 * 1024 * 1024 ||
      bytes.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452') {
    throw new Error('Screenshot was not a bounded PNG.');
  }
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || width > 1920 || !height || height > 1200) throw new Error('Screenshot dimensions exceeded the capture budget.');
  return { width, height };
};

export function assess(views) {
  const failures = views.some(view => view.overflow > 0 || view.brokenImages > 0 ||
    view.counts.consoleErrors || view.counts.exceptions ||
    view.interaction.some(step => !step.passed));
  const partial = views.some(view => view.truncated || !view.fontReady || view.pendingImages ||
    view.counts.failedRequests || view.counts.deniedRequests || view.counts.policyViolations);
  return failures ? 'failed' : partial ? 'unverified' : 'passed';
}

export async function capture(repo, input) {
  const startedAt = new Date().toISOString();
  const time = performance.now();
  const config = request(input);
  const files = loadFiles(repo, config);
  const packageMs = performance.now() - time;
  let directory;
  let artifactWriteMs = 0;
  try {
    const outcome = await browserRun(config, files, (index, bytes) => {
      const dims = dimensions(bytes);
      const expected = config.crop ?? config.viewports[index];
      if (dims.width !== expected.width || dims.height !== expected.height) {
        throw new Error('Captured screenshot dimensions differ from the requested viewport or region.');
      }
      const start = performance.now();
      directory ??= mkdtempSync(join(dirname(repo.scratch), 'agy-visual-'));
      const name = 'viewport-' + index + '.png';
      writeFileSync(join(directory, name), bytes, { mode: 0o600, flag: 'wx' });
      artifactWriteMs += performance.now() - start;
      return { name, ...dims, hash: digest(bytes) };
    });
    const report = { version: 1, workspace: repo.identity, entry: config.entry, crop: config.crop,
      assets: [...files.values()].map(({ path, hash }) => ({ path, hash })), measures: config.measures,
      status: assess(outcome.views), browser: outcome.browser, views: outcome.views,
      diagnostics: 'observed automation signals; inspect screenshot and app semantics before drawing conclusions',
      isolation: outcome.isolation, execution: outcome.execution, limits: browserLimits, startedAt, finishedAt: new Date().toISOString(),
      timings: { packageMs, startupMs: outcome.startupMs, artifactWriteMs }, artifacts: directory ?? null };
    if (directory) writeFileSync(join(directory, reportName), JSON.stringify(report), { mode: 0o600, flag: 'wx' });
    return report;
  } catch (error) {
    if (directory) rmSync(directory, { recursive: true, force: true });
    return { status: 'blocked', workspace: repo.identity, startedAt, finishedAt: new Date().toISOString(),
      diagnostics: error.diagnostics,
      limits: [error.diagnostics?.message ?? error.code ?? error.message, 'Use an authorized isolated native browser when available. Keep sandbox protections enabled.'],
      timings: { packageMs, attemptMs: performance.now() - time }, artifacts: null };
  }
}

function artifact(repo, folder) {
  const parent = realpathSync(tmpdir());
  if (typeof folder !== 'string' || folder !== resolve(folder) || dirname(folder) !== parent ||
      hasSensitiveContent(folder) || !lab.test(basename(folder))) {
    throw new Error('Use a capture artifact directory from the current approved TMPDIR.');
  }
  const slash = openSync('/', dirFlags);
  let fd;
  try {
    fd = openBelow(slash, folder.slice(1).split('/'), dirFlags);
    const stat = fstatSync(fd);
    if (stat.uid !== process.getuid() || stat.mode & 0o077) throw new Error('Artifact directory must be private.');
    const bytes = read(fd, reportName, 64000, stat.dev);
    if (!bytes) throw new Error('Visual report unavailable or unsafe.');
    let report;
    try { report = JSON.parse(bytes.toString('utf8')); }
    catch { throw new Error('Invalid artifact report JSON.'); }
    if (report?.version !== 1 || report.workspace !== repo.identity ||
        !Array.isArray(report.views) || report.views.length < 1 || report.views.length > 4) {
      throw new Error('Artifact report format or project identity differs.');
    }
    const views = report.views.map((view, index) => {
      const screenshot = view.screenshot;
      if (screenshot?.name !== 'viewport-' + index + '.png' || !hash(screenshot.hash)) {
        throw new Error('Visual report has no matching screenshot.');
      }
      const image = read(fd, screenshot.name, 8 * 1024 * 1024, stat.dev);
      const dims = dimensions(image);
      if (dims.width !== screenshot.width || dims.height !== screenshot.height ||
          digest(image) !== screenshot.hash) throw new Error('Screenshot differs from its recorded evidence.');
      return view;
    });
    return { ...report, views };
  } finally {
    if (fd !== undefined) closeSync(fd);
    closeSync(slash);
  }
}

export function compare(repo, input) {
  if (!input || Object.keys(input).some(key => !['baseline', 'current', 'expected'].includes(key)) ||
      !['preserve', 'redesign'].includes(input.expected)) throw new Error('Specify baseline, current and expected preserve or redesign.');
  const before = artifact(repo, input.baseline), after = artifact(repo, input.current);
  if (before.browser !== after.browser || before.entry !== after.entry ||
      JSON.stringify(before.crop) !== JSON.stringify(after.crop) ||
      JSON.stringify(before.measures) !== JSON.stringify(after.measures) ||
      before.views.length !== after.views.length) {
    throw new Error('Browser version, entry, measured selectors, crop and viewport count must match.');
  }
  const comparisons = [];
  for (const [index, a] of before.views.entries()) {
    const b = after.views[index];
    if (JSON.stringify(a.viewport) !== JSON.stringify(b.viewport) ||
        a.screenshot.width !== b.screenshot.width || a.screenshot.height !== b.screenshot.height) {
      throw new Error('Viewport settings and screenshot dimensions must match.');
    }
    if (!Array.isArray(a.measured) || !Array.isArray(b.measured) ||
        a.measured.length !== b.measured.length || a.measured.length > 12) {
      throw new Error('Artifact measurements are invalid.');
    }
    const changed = a.measured.flatMap((entry, i) => {
      const other = b.measured[i];
      if (entry.selector !== other.selector || !/^[#.][A-Za-z_][\w-]{0,63}$/.test(entry.selector)) {
        throw new Error('Measured selectors differ or are invalid.');
      }
      const boxes = [entry.box, other.box].map(box => {
        if (box === null || Array.isArray(box) && box.length === 4 &&
            box.every(number => Number.isFinite(number) && Math.abs(number) <= 1e9)) return box;
        throw new Error('Invalid measurement box.');
      });
      return JSON.stringify(boxes[0]) === JSON.stringify(boxes[1]) ? [] :
        [{ selector: entry.selector, before: boxes[0], after: boxes[1] }];
    });
    comparisons.push({ viewportIndex: index, pngBytesEqual: a.screenshot.hash === b.screenshot.hash,
      changedBoxes: changed });
  }
  return { expected: input.expected, comparisons,
    limits: ['PNG byte equality and selected box changes are evidence. Differences require visual or functional judgment.'] };
}
