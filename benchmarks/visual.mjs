import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createFixture } from './repository.mjs';
import { fixtures } from './visual-fixtures.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const [action, target, selected] = process.argv.slice(2);
const names = Object.keys(fixtures);
function invoke(root, script, args, state) {
  const result = spawnSync(process.execPath, [join(project, 'scripts', script), ...args], {
    cwd: root, env: { ...process.env, XDG_STATE_HOME: state, TMPDIR: dirname(root) },
    timeout: 22000, maxBuffer: 128 * 1024, encoding: 'utf8',
  });
  if (![0, 2].includes(result.status)) throw new Error('Helper failed: ' + (result.stderr.trim() || result.error?.code));
  return JSON.parse(result.stdout);
}

function prepare(parent, name) {
  const fixture = fixtures[name];
  const commits = {};
  for (const arm of ['stock', 'v04', 'v05']) {
    commits[arm] = createFixture(join(parent, arm), fixture.files);
  }
  if (new Set(Object.values(commits)).size !== 1) throw new Error('Starting commits differ.');
  writeFileSync(join(parent, 'prompt.txt'), fixture.prompt + '\n', { flag: 'wx' });
  writeFileSync(join(parent, 'rubric.json'), JSON.stringify({
    fixture: name, split: fixture.split, commits, acceptance: fixture.acceptance,
  }, null, 2), { flag: 'wx' });
  process.stdout.write(JSON.stringify({ fixture: name, parent, commits }) + '\n');
}

function metrics(views) {
  return {
    mobileOverflow: views.some(view => view.viewport.mobile && view.overflow > 0),
    clipped: views.some(view => view.clipped.length > 0),
    divergentTypography: views.some(view => view.measured.length === 2 &&
      view.measured[0].fontSize !== view.measured[1].fontSize),
    failedInteraction: views.some(view => view.interaction.some(step => !step.passed)),
    unnamedControl: views.some(view => view.unnamedControlLeads > 0),
    brokenImages: views.some(view => view.brokenImages > 0),
    exceptions: views.some(view => view.counts.exceptions > 0),
  };
}

function run() {
  const parent = mkdtempSync(join(realpathSync(tmpdir()), 'agy-visual-bench-'));
  try {
    const state = join(parent, 'state');
    let unavailable;
    const cases = [];
    let truePositive = 0, falsePositive = 0, falseNegative = 0;
    for (const name of names) {
      const fixture = fixtures[name];
      const root = join(parent, name);
      createFixture(root, fixture.files);
      const start = performance.now();
      const context = invoke(root, 'context.mjs', ['batch', '--root', root,
        '--request', '{"operations":[{"op":"visual","file":"styles.css","limit":8}]}'], state);
      const contextMs = performance.now() - start;
      const visual = context.operations[0];
      const row = { name, split: fixture.split, contextStatus: visual.status, contextMs,
        cssFound: visual.data?.facts.some(item => item.path === 'styles.css' && item.roles.includes('stylesheet')) ?? false,
        browser: 'not-applicable' };
      if (name === 'stale') {
        const options = ['--root', root, '--task', 'visual-fixture'];
        const record = (action, body) => invoke(root, 'quality.mjs', [action, ...options,
          ...(body ? ['--request', JSON.stringify(body)] : [])], state);
        record('init', { title: 'Visual fixture', items: [{ id: 'viewport', kind: 'acceptance', origin: 'user',
          text: 'Check the mobile viewport.' }], checks: ['visual-browser'] });
        record('visual', { native: { width: 390, height: 844, artifact: 'synthetic-observation',
          observation: 'Attestation for freshness benchmark; no browser executed.' } });
        appendFileSync(join(root, 'styles.css'), '#card { padding: 24px; }\n');
        row.staleEvidence = record('gate').evidence[0].status === 'stale';
      }
      if (fixture.browser !== false) {
        if (!unavailable) {
          const observation = invoke(root, 'visual.mjs', ['capture', '--root', root,
            '--request', JSON.stringify({ ...fixture.request, screenshots: ['dashboard', 'redesign', 'clean'].includes(name) })], state);
          row.browser = observation.status;
          if (observation.status === 'blocked') {
            row.browserLimits = observation.limits;
            if (observation.limits[0]?.match(/namespace|sandbox|isolation could not|isolated fallback requires/i)) unavailable = observation.limits[0];
          } else {
            row.timings = observation.timings;
            row.viewTimings = observation.views.map(({ navigationMs, diagnosticMs, screenshotMs }) =>
              ({ navigationMs, diagnosticMs, screenshotMs }));
            const actual = metrics(observation.views);
            row.criteria = Object.entries(fixture.expected ?? {}).map(([key, expected]) => {
              if (expected && actual[key]) truePositive++;
              if (!expected && actual[key]) falsePositive++;
              if (expected && !actual[key]) falseNegative++;
              return { key, expected, actual: actual[key] };
            });
          }
        } else {
          row.browser = 'not-run';
          row.browserLimits = [unavailable];
        }
      }
      cases.push(row);
    }
    const medianContextMs = cases.map(row => row.contextMs).sort((a, b) => a - b).slice(5, 7)
      .reduce((a, b) => a + b, 0) / 2;
    console.log(JSON.stringify({ cases, summary: {
      contextChecks: cases.filter(row => row.cssFound).length,
      medianContextMs, truePositive, falsePositive, falseNegative,
      precision: truePositive + falsePositive ? truePositive / (truePositive + falsePositive) : null,
      recall: truePositive + falseNegative ? truePositive / (truePositive + falseNegative) : null,
      modelRuns: 0,
    } }, null, 2));
  } finally { rmSync(parent, { recursive: true, force: true }); }
}

if (action === 'prepare' && target && Object.hasOwn(fixtures, selected)) {
  const parent = resolve(target);
  mkdirSync(parent);
  prepare(parent, selected);
} else if (action === 'run' && !target) run();
else {
  console.error('Usage: visual.mjs run | prepare <new-directory> <' + names.join('|') + '>');
  process.exitCode = 1;
}
