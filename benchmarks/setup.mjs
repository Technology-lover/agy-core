import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createFixture } from './repository.mjs';
import { cases } from './tasks.mjs';

const [id, destination, ...extra] = process.argv.slice(2);
if (!Object.hasOwn(cases, id) || !destination || extra.length) {
  console.error('Usage: node benchmarks/setup.mjs <' + Object.keys(cases).join('|') + '> <new-directory>');
  process.exit(1);
}

const root = resolve(destination);
const task = cases[id];
mkdirSync(root);
for (const [arm, path] of [['baseline', join(root, 'baseline')], ['enhanced', join(root, 'enhanced')]]) {
  createFixture(path, task.files);
  console.log(arm + ' repository: ' + path);
}

task.turns.forEach((prompt, index) => writeFileSync(join(root, 'turn-' + (index + 1) + '.txt'), prompt + '\n'));
const helper = [
  "import assert from 'node:assert/strict';",
  "import { pathToFileURL } from 'node:url';",
  "import { resolve } from 'node:path';",
  "const load = file => import(pathToFileURL(resolve(file)).href);",
];
if (task.check) writeFileSync(join(root, 'check.mjs'), [...helper, task.check].join('\n') + '\n');
writeFileSync(join(root, 'rubric.md'), '# Acceptance criteria\n\n' + task.criteria.map(line => '- ' + line).join('\n') + '\n');
