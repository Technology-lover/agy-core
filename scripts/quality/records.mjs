import { hasSensitiveContent, safePath } from '../repository.mjs';

export const text = (value, max = 600) => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= max && !hasSensitiveContent(value) && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value);
const id = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(value);
const kinds = ['requirement', 'constraint', 'acceptance', 'contract', 'blocker'];
const origins = ['user', 'agent', 'source'];
const statuses = ['open', 'implemented', 'verified', 'blocked', 'superseded'];
export const checks = ['javascript-syntax', 'python-syntax', 'project-tests', 'project-lint', 'dependencies', 'visual-browser'];

export function validTaskId(value) {
  return id(value);
}

export function specification(input) {
  if (!input || !text(input.title, 120) || typeof input.requireReview !== 'boolean' && input.requireReview !== undefined ||
      !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 40) {
    throw new Error('Provide a title and 1–40 task items.');
  }
  const seen = new Set();
  const items = input.items.map(row => {
    if (!row || !id(row.id) || seen.has(row.id) || !text(row.text) ||
        !kinds.includes(row.kind) || !origins.includes(row.origin) ||
        !statuses.includes(row.status ?? 'open')) throw new Error('Invalid task item, status or provenance.');
    seen.add(row.id);
    const evidence = row.checks ?? [];
    if (!Array.isArray(evidence) || evidence.length > checks.length ||
        evidence.some(name => !checks.includes(name))) throw new Error('Invalid evidence check link.');
    return { id: row.id, kind: row.kind, origin: row.origin, text: row.text,
      status: row.status ?? 'open', checks: [...new Set(evidence)] };
  });
  function scope(key) {
    const value = input[key] ?? [];
    if (!Array.isArray(value) || value.length > 32 ||
        value.some(path => typeof path !== 'string' || !safePath(path) || hasSensitiveContent(path))) {
      throw new Error('Scope paths must be safe repository-relative names.');
    }
    return [...new Set(value)];
  }
  const requested = input.checks ?? [];
  if (!Array.isArray(requested) || requested.length > checks.length ||
      requested.some(check => !checks.includes(check))) throw new Error('Unknown requested check.');
  return { title: input.title, items, inScope: scope('inScope'), outOfScope: scope('outOfScope'),
    checks: [...new Set(requested)], requireReview: input.requireReview === true };
}

export function tasks(state) {
  const saved = state?.get('quality') ?? [];
  if (!Array.isArray(saved) || saved.length > 12 ||
      saved.some(task => !task || !id(task.id) || task.project !== state?.project ||
        !Array.isArray(task.revisions) || !Array.isArray(task.evidence) || !task.baseline ||
        !Array.isArray(task.profiles) || !Array.isArray(task.findings))) {
    throw new Error('Quality state contains invalid task records.');
  }
  return saved;
}

export function obtain(store, id) {
  const task = store.find(item => item.id === id);
  if (!task) throw new Error('Task record is unavailable in this project.');
  return task;
}

export function revise(task, input) {
  const updated = specification(input);
  const old = new Map(task.spec.items.map(row => [row.id, row]));
  for (const item of updated.items) {
    const prior = old.get(item.id);
    if (prior && prior.origin !== item.origin) {
      throw new Error('Item provenance is immutable. Supersede it and create a new item ID.');
    }
  }
  for (const [id, item] of old) {
    if (!updated.items.some(row => row.id === id)) {
      throw new Error('Preserve earlier item IDs; use superseded status for replacements.');
    }
    if (item.origin === 'user' && updated.items.find(row => row.id === id).text !== item.text) {
      throw new Error('Preserve original user wording; supersede it and use a new item ID.');
    }
  }
  const now = new Date().toISOString();
  if (task.revisions.length >= 8) throw new Error('Task revision limit reached.');
  task.revisions.push({ updatedAt: task.updatedAt, spec: task.spec });
  task.spec = updated;
  task.updatedAt = now;
}
