// Independent path rubrics for graph shapes absent from the original suite.
export const holdouts = {
  'barrel-consumers': {
    files: {
      'domain/normalize.ts': 'export const normalizeSku = (sku: string) => sku.trim().toUpperCase();',
      'domain/index.ts': "export { normalizeSku as canonicalSku } from './normalize.ts';",
      'adapters/import.ts': "import { canonicalSku } from '../domain/index.ts';\nexport const importLine = (sku: string) => ({ sku: canonicalSku(sku) });",
      'tests/inbound.test.ts': "import { importLine } from '../adapters/import.ts';\nexport const received = importLine(' a7 ');",
      'examples/notes.md': 'normalizeSku is the name used in a retired proposal.',
    },
    query: 'normalizeSku',
    expected: ['domain/normalize.ts', 'domain/index.ts', 'adapters/import.ts', 'tests/inbound.test.ts'],
    turns: ['Trace how SKU normalization reaches record import through the public barrel and name the relevant test. Leave the files unchanged.'],
    acceptance: ['Cite the definition, renamed export, consuming adapter and test.', 'Treat historical prose as a lead and leave the workspace unchanged.'],
  },
  'unbound-python': {
    files: {
      'catalog/cost.py': 'def estimate_units(quantity):\n    return quantity * 2',
      'catalog/plan.py': 'from .cost import estimate_units\n\ndef make_plan(quantity):\n    return {"units": estimate_units(quantity)}',
      'catalog/__init__.py': '',
      'batch/main.py': 'from catalog.plan import make_plan\n\ndef run(quantity):\n    return make_plan(quantity)',
      'batch/test_batch.py': 'from .main import run\n\ndef test_run():\n    assert run(4)["units"] == 8',
      'obsolete/plan.py': 'def make_plan(quantity):\n    return quantity',
    },
    query: 'estimate_units',
    expected: ['catalog/cost.py', 'catalog/plan.py', 'batch/main.py', 'batch/test_batch.py'],
    turns: ['Trace where estimate_units affects the batch output. Identify the active plan and test without editing.'],
    acceptance: ['Distinguish package edges from same-name files.', 'Identify the indirect entry point and its test.'],
  },
  'lexical-config': {
    files: {
      'docs/deployment.md': 'Production instances enable the queue drain grace period before shutdown.',
      'ops/server.yml': 'shutdown:\n  queue_drain_grace_period: 15',
      'tests/drain.spec.mjs': "export const scenario = 'queue drain grace period';",
      'examples/notes.md': 'This unrelated example documents an object serializer.',
    },
    query: 'queue drain grace',
    expected: ['docs/deployment.md', 'ops/server.yml', 'tests/drain.spec.mjs'],
    turns: ['Find the queue drain grace setting, its documentation and associated test. Read only.'],
    acceptance: ['Find both prose and configuration evidence without a named code definition.'],
  },
  'branching-dependency': {
    files: {
      'app/work.mjs': "import { readQueue } from '../queue/read.mjs';\nexport function processBatch() { return readQueue(); }",
      'queue/read.mjs': "import { parse } from './format.mjs';\nimport { load } from './backend.mjs';\nexport function readQueue() { return parse(load()); }",
      'queue/backend.mjs': 'export function load() { return "job"; }',
      'queue/format.mjs': 'export function parse(input) { return input.trim(); }',
      'tests/worker.test.mjs': "import { processBatch } from '../app/work.mjs';\nexport const processed = processBatch();",
    },
    query: 'processBatch',
    expected: ['app/work.mjs', 'queue/read.mjs', 'queue/backend.mjs', 'queue/format.mjs', 'tests/worker.test.mjs'],
    turns: ['Trace both branches below processBatch and identify the related test. Read only.'],
    acceptance: ['Cite both downstream branches as well as the public entry and test.'],
  },
};
