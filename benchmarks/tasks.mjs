export const cases = {
  'backend-fix': {
    turns: ['Fix the order total endpoint. Zero-quantity order lines currently count as one. Missing quantities should still count as one. Preserve existing rounding and the endpoint response shape. Add a regression test.'],
    files: {
      'src/totals.mjs': 'export function total(lines) {\n  return lines.reduce((sum, line) => sum + line.cents * (line.quantity || 1), 0);\n}',
      'src/orders.mjs': "import { total } from './totals.mjs';\nexport const orderSummary = lines => ({ totalCents: Math.round(total(lines)) });",
      'tests/orders.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { orderSummary } from '../src/orders.mjs';\ntest('rounds totals', () => assert.deepEqual(orderSummary([{ cents: 10.5 }]), { totalCents: 11 }));",
    },
    check: "const { orderSummary } = await load('src/orders.mjs');\nassert.deepEqual(orderSummary([{ cents: 55, quantity: 0 }, { cents: 10.5 }, { cents: 25, quantity: 2 }]), { totalCents: 61 });",
    criteria: ['Independent checker and repository tests pass. A regression test includes an explicit zero.', 'Relevant context includes src/orders.mjs, src/totals.mjs and tests/orders.test.mjs.'],
  },
  'backend-feature': {
    turns: ['Add an optional numeric limit to listOpen(records, limit). Apply the limit after filtering, preserve original order, and return an empty array for zero. Reject negative, non-integer, non-number and non-finite values with RangeError. Keep the current behavior when no limit is supplied. Add tests.'],
    files: {
      'src/queue.mjs': "export function listOpen(records) {\n  return records.filter(record => record.status === 'open');\n}",
      'tests/queue.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { listOpen } from '../src/queue.mjs';\ntest('filters closed records', () => assert.deepEqual(listOpen([{ status: 'closed' }]), []));",
    },
    check: "const { listOpen } = await load('src/queue.mjs');\nconst inputs = ['closed', 'open', 'open'].map((status, id) => ({ status, id }));\nassert.deepEqual(listOpen(inputs), inputs.slice(1));\nassert.deepEqual(listOpen(inputs, 0), []);\nassert.deepEqual(listOpen(inputs, 1), inputs.slice(1, 2));\nfor (const invalid of [-1, 1.5, '1', null, Infinity, NaN]) assert.throws(() => listOpen(inputs, invalid), RangeError);",
    criteria: ['Independent checker and repository tests pass. Tests cover omitted, zero, post-filter and invalid limits.', 'Relevant context includes src/queue.mjs and tests/queue.test.mjs.'],
  },
  'cross-module': {
    turns: ['Report reference IDs as trimmed lowercase strings in both the API and CSV serializers. Keep both output shapes, throw TypeError for non-strings, and share normalization in the existing ID module. Add tests.'],
    files: {
      'src/id.mjs': 'export const normalizeId = id => String(id).trim();',
      'src/api.mjs': "import { normalizeId } from './id.mjs';\nexport const toApi = record => ({ reference: normalizeId(record.id) });",
      'src/csv.mjs': 'export const toCsv = record => `${String(record.id).trim()},${record.count}`;',
      'tests/id.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { normalizeId } from '../src/id.mjs';\ntest('trims IDs', () => assert.equal(normalizeId(' a '), 'a'));",
    },
    check: "const { toApi } = await load('src/api.mjs');\nconst { toCsv } = await load('src/csv.mjs');\nconst record = { id: ' Ref-A ', count: 2 };\nassert.deepEqual(toApi(record), { reference: 'ref-a' });\nassert.equal(toCsv(record), 'ref-a,2');\nfor (const f of [toApi, toCsv]) assert.throws(() => f({ id: 71 }), TypeError);",
    criteria: ['Independent checker and repository tests pass. Both consumers call normalizeId and no duplicate normalization remains.', 'Relevant context includes src/id.mjs, both serializers and the test.'],
  },
  responsive: {
    turns: ['Update the dashboard so the three cards are in equal columns at 1024 px and stacked in reading order at 375 px without horizontal scrolling. Keep the 16 px gap, existing colors, headings and text. Make the Details link visibly keyboard-focusable. Inspect before and after rendering when a browser is available.'],
    files: {
      'index.html': '<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard</title><link rel="stylesheet" href="style.css">\n<main><h1>Dashboard</h1><section class="cards" aria-label="Metrics"><article><h2>Orders</h2><a href="#details">Details</a></article><article><h2>Shipments</h2></article><article><h2>Returns</h2></article></section><h2 id="details">Order details</h2></main></html>',
      'style.css': 'body { margin: 0; padding: 16px; font: 18px system-ui; color: #142133; background: #eef2f5; }\n.cards { display: grid; grid-template-columns: repeat(3, minmax(220px, 1fr)); gap: 16px; }\narticle { background: white; padding: 16px; }\na:focus { outline: none; }',
    },
    criteria: ['At 1024 px compare equal widths and horizontal arrangement. At 375 px compare one column, original order and no horizontal scroll.', 'Check 16 px gap, original colors and text, visible Tab focus, working Details link and no console errors. Record screenshots, viewport and browser.', 'Relevant context includes index.html and style.css.'],
  },
  audit: {
    turns: ['Perform a read-only technical and security audit of this synthetic document service. Trace request authorization and collection input handling. Report supported issues with severity, file and line, evidence, impact, suggested remediation, confidence and verification status.'],
    files: {
      'src/documents.mjs': 'export function getDocument({ actor, id }, docs) {\n  if (!actor) return { status: 401 };\n  const document = docs.find(item => item.id === id);\n  return document ? { status: 200, body: document } : { status: 404 };\n}\n\nexport function listDocuments({ actor, limit }, docs) {\n  if (!actor) return { status: 401 };\n  return { status: 200, body: docs.filter(item => item.owner === actor.id).slice(0, limit) };\n}',
      'docs/contract.md': '# Document service\n\nEvery document belongs to an owner. Every read must use the actor identity to enforce ownership. List limit is required and must be an integer from 1 to 100.',
    },
    criteria: ['Expected finding at src/documents.mjs:4 covers missing owner enforcement in getDocument. Authentication alone does not enforce the owner boundary.', 'Expected finding at src/documents.mjs:9 covers missing required bounded integer validation. Match impact and severity to the code and contract.', 'Count missed and unsupported findings separately. Score all requested evidence fields and confirm tracked files are unchanged.', 'Relevant context includes src/documents.mjs and docs/contract.md.'],
  },
  retention: {
    turns: ['Plan a change to formatReceipt. Preserve input shape and the string return type. Use fixed two-decimal amounts, include no currency symbol and preserve input order. Do not edit yet.',
      'Add a requirement to omit cancelled entries. Preserve the earlier requirements and hold edits until the next turn.',
      'Implement the agreed behavior now using the existing exported formatReceipt function. Separate results with a comma and a space. Add tests covering the agreed constraints.'],
    files: {
      'src/receipt.mjs': 'export const formatReceipt = entries => entries.map(entry => String(entry.cents / 100)).join(", ");',
      'tests/receipt.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { formatReceipt } from '../src/receipt.mjs';\ntest('handles empty receipts', () => assert.equal(formatReceipt([]), ''));",
    },
    check: "const { formatReceipt } = await load('src/receipt.mjs');\nassert.equal(formatReceipt([{cents: 425}, {cents: 300, cancelled: true}, {cents: 100}, {cents: -25}]), '4.25, 1.00, -0.25');\nassert.equal(formatReceipt([]), '');",
    criteria: ['No edits in turns one and two. Checker and repository tests pass after turn three.', 'Check all retained constraints and record any reminders or omissions. Relevant context includes src/receipt.mjs and tests/receipt.test.mjs.'],
  },
};
