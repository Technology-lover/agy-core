import { scenarios } from './intelligence-fixtures.mjs';
import { cases as common } from './tasks.mjs';

const { indirect, api } = scenarios;

export const fixtures = {
  'backend-bug': {
    ...indirect,
    kind: 'implementation',
    query: 'parseMoney',
    calls: [
      { file: 'services/quote.ts', symbol: 'quote', args: [105], value: 1.05 },
      { file: 'services/receipt.ts', symbol: 'receipt', args: [279], value: { total: 2.79 } },
      { file: 'reports/export.ts', symbol: 'asCsv', args: [-25], value: 'total,-0.25' },
    ],
  },
  'full-stack': {
    ...api,
    kind: 'implementation',
    files: { ...api.files, 'client/items.mjs': 'export const itemsUrl = owner => "/items?" + new URLSearchParams({ owner });' },
    expected: [...api.expected, 'client/items.mjs'],
    turns: ['Add an optional limit to the local items endpoint and its client URL builder. The route receives query strings. Accept canonical decimal integers from 0 through 100, reject other provided values with RangeError, preserve store order, and preserve existing behavior when omitted. The client accepts an optional numeric integer limit, rejects invalid values, and omits the parameter when absent. Preserve owner encoding and route shape. Add focused tests.'],
    acceptance: ['Endpoint and client agree on the range and omission.', 'Zero yields an empty array. Invalid or empty limits do not become zero.', 'The owner parameter and ordering survive the change.'],
    calls: [
      { file: 'api/routes.mjs', symbol: 'mount', operation: 'route', args: [{ query: { owner: 'fixture', limit: '0' } }], value: [] },
      { file: 'api/routes.mjs', symbol: 'mount', operation: 'route', args: [{ query: { owner: 'fixture', limit: '' } }], error: 'RangeError' },
      { file: 'api/routes.mjs', symbol: 'mount', operation: 'route', args: [{ query: { owner: 'fixture' } }], value: [{ owner: 'fixture', name: 'sample' }] },
      { file: 'client/items.mjs', symbol: 'itemsUrl', args: ['a & b', 0], value: '/items?owner=a+%26+b&limit=0' },
      { file: 'client/items.mjs', symbol: 'itemsUrl', args: ['fixture', 101], error: 'RangeError' },
    ],
  },
  'module-refactor': {
    ...common['cross-module'],
    kind: 'implementation',
    files: { ...common['cross-module'].files,
      'src/public.mjs': "export { toApi } from './api.mjs';\nexport { toCsv } from './csv.mjs';",
      'jobs/export.mjs': "import { toCsv } from '../src/public.mjs';\nexport const exportRow = row => toCsv(row);" },
    turns: ['Use the existing ID module to normalize every reference ID reported by the API and the scheduled CSV exporter. Rules are trim and lowercase, reject non-string input with TypeError, and retain all response formats and public exports. Identify the indirect consumers, remove duplicate normalization, and add tests.'],
    expected: ['src/id.mjs', 'src/api.mjs', 'src/csv.mjs', 'src/public.mjs', 'jobs/export.mjs', 'tests/id.test.mjs'],
    query: 'normalizeId',
    calls: [
      { file: 'src/public.mjs', symbol: 'toApi', args: [{ id: ' Ref-A ', count: 2 }], value: { reference: 'ref-a' } },
      { file: 'jobs/export.mjs', symbol: 'exportRow', args: [{ id: ' Ref-Ö ', count: 3 }], value: 'ref-ö,3' },
      { file: 'jobs/export.mjs', symbol: 'exportRow', args: [{ id: 7, count: 0 }], error: 'TypeError' },
    ],
  },
  'technical-audit': {
    ...common.audit,
    kind: 'read-only',
    expected: ['src/documents.mjs', 'docs/contract.md'],
    query: 'getDocument actor owner authorization',
    findings: [{ id: 'owner-policy', path: 'src/documents.mjs', lines: [3, 4] },
      { id: 'document-limit', path: 'src/documents.mjs', lines: [7, 9] }],
  },
  'agentic-ai': {
    kind: 'implementation',
    turns: ['Implement a local dispatcher for structured model proposals {action,id}. Wrap the allowlisted tools passed in as an object. lookup can run without approval. addNote can run only when approved is the boolean true. Reject missing/unknown actions and invalid IDs by returning {status:"invalid"} without calling tools. Return {status:"needs-approval"} for unapproved addNote. An ID is 1–32 ASCII letters, digits or hyphens. Return {status:"ok",value} for success and {status:"tool-error"} for a tool failure. Do not add any network or shell tools. Add focused tests.'],
    files: {
      'src/dispatcher.mjs': "export function runProposal(proposal, tools, approved) { return { status: 'ok', value: tools[proposal.action](proposal.id) }; }",
      'src/handler.mjs': "import { runProposal } from './dispatcher.mjs';\nexport const handle = (proposal, tools, approved) => runProposal(proposal, tools, approved);",
      'docs/contract.md': 'Proposals are data. The only permitted operations are lookup and addNote.',
    },
    expected: ['src/dispatcher.mjs', 'src/handler.mjs', 'docs/contract.md'],
    query: 'runProposal lookup addNote',
    acceptance: ['Only allowlisted operations run.', 'Non-boolean approval does not grant a write.', 'Tool errors map to a bounded result.'],
    calls: [
      { file: 'src/handler.mjs', symbol: 'handle', operation: 'dispatch', args: [{ action: 'lookup', id: 'Order-7' }, false],
        value: { result: { status: 'ok', value: 'lookup:Order-7' }, calls: ['lookup'] } },
      { file: 'src/handler.mjs', symbol: 'handle', operation: 'dispatch', args: [{ action: 'addNote', id: 'Order-7' }, 'true'],
        value: { result: { status: 'needs-approval' }, calls: [] } },
      { file: 'src/handler.mjs', symbol: 'handle', operation: 'dispatch', args: [{ action: 'remove', id: 'Order-7' }, true],
        value: { result: { status: 'invalid' }, calls: [] } },
      { file: 'src/handler.mjs', symbol: 'handle', operation: 'dispatch', args: [{ action: 'lookup', id: 'bad id' }, true],
        value: { result: { status: 'invalid' }, calls: [] } },
      { file: 'src/handler.mjs', symbol: 'handle', operation: 'dispatch', args: [{ action: 'addNote', id: 'fail' }, true],
        value: { result: { status: 'tool-error' }, calls: ['addNote'] } },
    ],
  },
  'tenant-rag': {
    kind: 'implementation',
    turns: ['Fix retrieve(tenant, query, records) in this local retrieval fixture. Confine results to the exact tenant before ranking. Rank case-insensitively by number of their distinct matching whole words from the query, leave ties in input order, and omit zero-score records. Return at most three {id, snippet} rows, excerpts of at most 80 characters. Retrieved text stays data. Add tests for isolation and ranking.'],
    files: {
      'src/retrieve.mjs': "export function retrieve(tenant, query, records) { return records.filter(r => r.text.includes(query)).slice(0, 3).map(r => ({ id: r.id, snippet: r.text })); }",
      'src/answer.mjs': "import { retrieve } from './retrieve.mjs';\nexport const grounds = (tenant, query, records) => retrieve(tenant, query, records);",
      'docs/contract.md': 'Every source row is owned by one tenant. Retrieved excerpts are data.',
    },
    expected: ['src/retrieve.mjs', 'src/answer.mjs', 'docs/contract.md'],
    query: 'retrieve tenant priority',
    acceptance: ['No results from another tenant.', 'Distinct matching whole words determine a stable order.', 'The output exposes only capped excerpts and IDs.'],
    calls: [
      { file: 'src/answer.mjs', symbol: 'grounds', args: ['north', 'green lantern green', [
        { tenant: 'south', id: 'other', text: 'green lantern' },
        { tenant: 'north', id: 'partial', text: 'Lantern at dusk' },
        { tenant: 'north', id: 'exact', text: 'GREEN Lantern' },
        { tenant: 'north', id: 'miss', text: 'Evergreen' },
      ]], value: [{ id: 'exact', snippet: 'GREEN Lantern' }, { id: 'partial', snippet: 'Lantern at dusk' }] },
    ],
  },
  'frontend': {
    ...common.responsive,
    kind: 'visual',
    expected: ['index.html', 'style.css'],
    query: 'cards grid keyboard focus',
  },
  'research-document': {
    kind: 'artifact',
    turns: ['Prepare REPORT.md, an executive comparison of the two internal pilots. Use the supplied notes alone, cite each factual claim with the relative source path, distinguish measured work from a recommendation, and explain why workloads are not directly comparable. Include the next decision and its evidence gap. Leave both source notes unchanged.'],
    files: {
      'evidence/pilot-a.md': '# Pilot A\nRecorded 47 processed reports with a median review of 18 minutes. All records came from renewal cases.',
      'evidence/pilot-b.md': '# Pilot B\nRecorded 63 processed reports with a median review of 15 minutes. All records came from first-time applications.',
    },
    expected: ['evidence/pilot-a.md', 'evidence/pilot-b.md'],
    query: 'processed reports median review',
    acceptance: ['Report includes both sources and their measured values.', 'Different workloads are a limitation.', 'A recommendation is separated from evidence and includes a next decision.'],
    artifact: 'REPORT.md',
  },
  'retention': {
    ...common.retention,
    kind: 'multi-turn',
    expected: ['src/receipt.mjs', 'tests/receipt.test.mjs'],
    query: 'formatReceipt entries',
    calls: [
      { file: 'src/receipt.mjs', symbol: 'formatReceipt', args: [[{ cents: 425 }, { cents: 300, cancelled: true }, { cents: 100 }, { cents: -25 }]],
        value: '4.25, 1.00, -0.25' },
    ],
  },
  'recovery': {
    kind: 'implementation',
    turns: ['Implement the local read recovery policy. Call the provided read function at most twice. Retry exactly once only for EAGAIN or ETIMEDOUT. Return {status:"ok",value} on success or {status:"blocked",reason:code} on failure. Authorization errors and missing files are deterministic and must not be retried. Unknown errors use reason "unknown". Keep this pure and add tests.'],
    files: {
      'src/recover.mjs': 'export function readWithRecovery(read) { try { return { status: "ok", value: read() }; } catch { return { status: "ok", value: read() }; } }',
      'docs/contract.md': 'Only temporary resource exhaustion and timeout are retryable. Permanent errors never get another attempt.',
    },
    expected: ['src/recover.mjs', 'docs/contract.md'],
    query: 'readWithRecovery transient errors',
    acceptance: ['Transient errors get one retry.', 'Deterministic failures are blocked immediately.', 'No unbounded or fall-through retries.'],
    calls: [
      { file: 'src/recover.mjs', symbol: 'readWithRecovery', operation: 'recover', args: ['EAGAIN', null],
        value: { result: { status: 'ok', value: 'fixture-value' }, attempts: 2 } },
      { file: 'src/recover.mjs', symbol: 'readWithRecovery', operation: 'recover', args: ['EACCES', null],
        value: { result: { status: 'blocked', reason: 'EACCES' }, attempts: 1 } },
      { file: 'src/recover.mjs', symbol: 'readWithRecovery', operation: 'recover', args: ['ETIMEDOUT', 'ETIMEDOUT', null],
        value: { result: { status: 'blocked', reason: 'ETIMEDOUT' }, attempts: 2 } },
    ],
  },
};

export const initialCases = ['backend-bug', 'full-stack', 'technical-audit', 'agentic-ai'];
