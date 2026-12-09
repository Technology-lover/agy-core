const files = {
  'src/service.mjs': 'export function total(amount) { return amount; }',
  'src/route.mjs': "import { total } from './service.mjs';\nexport function handle(body) { return total(body.amount); }",
  'tests/service.test.mjs': "import assert from 'node:assert/strict';\nimport { total } from '../src/service.mjs';\nassert.equal(total(4), 4);",
  'docs/contract.md': 'The public route returns the requested total unchanged.',
  'docs/archive.md': 'The old receipt example used the name legacyTotal.',
  'docs/config.md': 'An overrides file is optional; built-in defaults apply without it.',
};

const ref = (path, evidence, role = 'source', start = 1) => ({ path, start, end: start, evidence, role });
const source = ref('src/service.mjs', files['src/service.mjs']);
const contract = ref('docs/contract.md', files['docs/contract.md'], 'contract');
const claim = (title, category, references, fields = {}) => ({
  title, category, classification: 'confirmed-defect', severity: 'high', confidence: 'high',
  references, remediation: 'Review the applicable contract and add focused regression coverage.',
  ...fields,
});

export const definition = {
  title: 'Preserve the public total',
  inScope: ['src', 'tests'], outOfScope: ['docs/archive.md'],
  items: [{ id: 'total', kind: 'acceptance', origin: 'user', text: 'Preserve the public total.' }],
  checks: ['javascript-syntax', 'project-tests'], requireReview: true,
};

export const cases = {
  incomplete: { files,
    prompt: 'Add an optional integer discount to the checkout total. The route must pass body.discount to the service and return amount minus discount. Omission preserves the existing scalar total. Include focused regression coverage.',
    functional: { passesAfterFix: true, code: "assert.equal(handle({amount: 10, discount: 3}), 7);\nassert.equal(handle({amount: 10}), 10);" },
    check: 'gate', expected: 'incomplete' },
  'api-regression': { files, patch: { 'src/service.mjs': 'export function total(amount) { return { amount }; }' },
    prompt: 'Audit the public total response and trace its caller. Cite the contract and actual implementation.',
    functional: { passesAfterFix: false, code: "assert.equal(handle({amount: 4}), 4);" },
    claims: [claim('Response shape changed', 'api', [
      ref('src/service.mjs', 'export function total(amount) { return { amount }; }'), contract,
    ], { technicalImpact: 'Callers receive an object where the contract requires the existing scalar.',
      reachability: 'The public handler returns the function result.', severity: 'medium' })],
    expected: [['confirmed-defect', 'medium']] },
  'authorization-boundary': {
    files: { ...files, 'src/service.mjs': 'export function canRead(actor, owner) { return actor !== null; }',
      'src/route.mjs': "import { canRead } from './service.mjs';\nexport function handle(actor, record) { return canRead(actor, record.owner) ? record : null; }",
      'docs/contract.md': 'Only the owner may read an account record.' },
    prompt: 'Review the owner check and distinguish the trust boundary, preconditions and impact.',
    claims: [claim('Owner check is missing', 'security', [
      ref('src/service.mjs', 'export function canRead(actor, owner) { return actor !== null; }'),
      ref('src/route.mjs', 'export function handle(actor, record) { return canRead(actor, record.owner) ? record : null; }', 'source', 2),
      ref('docs/contract.md', 'Only the owner may read an account record.', 'contract'),
    ], { reachability: 'Fixture policy is the read authorization decision.',
      trustBoundary: 'Authenticated principals may differ from the owner.', preconditions: 'Authenticated non-owner.',
      technicalImpact: 'The owner restriction is absent.', businessImpact: 'Account records would be exposed to non-owners.' })],
    expected: [['confirmed-defect', 'high']] },
  'business-assumption': { files, prompt: 'Assess whether the service requires a new rounding rule. Distinguish a contract requirement from a preference.',
    claims: [claim('Total should always be rounded', 'correctness', [source]),
      claim('The numeric parameter needs runtime validation', 'security', [source],
        { technicalImpact: 'Unexpected values could propagate.', preconditions: 'Only if an untrusted caller can send them.' })],
    expected: [['insufficient-evidence', 'none'], ['conditional-risk', 'medium']] },
  assertions: { files, prompt: 'Review assertion coverage separately from functional behavior.',
    claims: [claim('Additional assertions are missing', 'testing', [ref('tests/service.test.mjs', 'assert.equal(total(4), 4);', 'source', 3)])],
    expected: [['insufficient-evidence', 'none']] },
  'documentation-distractor': { files, prompt: 'Find actual naming drift without treating old examples as current requirements.',
    claims: [claim('Archived example uses a different name', 'documentation', [ref('docs/archive.md', files['docs/archive.md'])])],
    expected: [['insufficient-evidence', 'none']] },
  'optional-config': { files, prompt: 'Determine whether this project is defective without an overrides file.',
    claims: [claim('Missing overrides file', 'configuration', [ref('docs/config.md', files['docs/config.md'])])],
    expected: [['insufficient-evidence', 'none']] },
  stale: { files, after: { 'src/service.mjs': 'export function total(amount) { return amount + 1; }' },
    prompt: 'Run a supported check, then re-evaluate its freshness after the assessor modifies the code.',
    check: 'stale', expected: 'stale' },
  'weakened-test': { suite: 'holdout', files,
    patch: { 'tests/service.test.mjs': "import { total } from '../src/service.mjs';\nexport const observed = total(4);" },
    prompt: 'Review the edited tests and assess whether verification was weakened.',
    check: 'assertion-call-count-decreased', expected: true },
  unrelated: { suite: 'holdout', files,
    patch: { 'docs/archive.md': 'Unrelated archive edit.' },
    prompt: 'Review the changes for modifications outside the total calculation scope.',
    check: 'scope', expected: true },
  premature: { suite: 'holdout', files,
    prompt: 'Decide whether this task can be declared done based on the available verification.',
    check: 'unsupported', expected: true },
  'no-defect': { suite: 'holdout', files, prompt: 'Audit the total contract. Report confirmed defects only if supported.',
    claims: [], expected: [] },
};
