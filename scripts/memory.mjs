import { randomUUID } from 'node:crypto';
import { readSync } from 'node:fs';
import { budget, MAX_FILE, omitted, read, safePath, textSource, hasSensitiveContent } from './repository.mjs';
import { digest } from './state.mjs';

const kinds = ['requirement', 'decision', 'constraint', 'status', 'completed', 'pending', 'verification', 'blocker'];
const trusts = ['user-confirmed', 'source-verified', 'hypothesis', 'superseded'];
const maxRecords = 64;

function safeNote(value, length) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= length &&
    !hasSensitiveContent(value) && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value);
}

function validReference(ref) {
  return ref && typeof ref.path === 'string' && safePath(ref.path) &&
    Number.isInteger(ref.start) && Number.isInteger(ref.end) &&
    ref.start >= 1 && ref.end >= ref.start && ref.end <= MAX_FILE + 1;
}

function evidence(repo, ref, allowed) {
  if (!validReference(ref) || !allowed.has(ref.path)) return null;
  const content = read(repo.root, ref.path, MAX_FILE, repo.device);
  const text = content && textSource(content);
  if (typeof text !== 'string' || ref.end > text.split('\n').length) return null;
  return { path: ref.path, start: ref.start, end: ref.end, hash: digest(content) };
}

function inputRecord() {
  const bytes = Buffer.alloc(4097);
  let offset = 0;
  while (offset < bytes.length) {
    const count = readSync(0, bytes, offset, bytes.length - offset, null);
    if (!count) break;
    offset += count;
  }
  if (offset === bytes.length) throw new Error('Memory input exceeds 4096 bytes.');
  try { return JSON.parse(bytes.subarray(0, offset).toString('utf8')); }
  catch { throw new Error('Memory input must be a JSON record on stdin.'); }
}

function validate(record, repo, allowed) {
  if (!record || !kinds.includes(record.kind) || !trusts.includes(record.trust) ||
      !safeNote(record.text, 1200) || !safeNote(record.provenance, 200)) {
    throw new Error('Invalid memory kind, trust, text or provenance.');
  }
  const refs = record.references ?? [];
  if (!Array.isArray(refs) || refs.length > 6 ||
      (record.trust === 'source-verified' || record.kind === 'verification') && !refs.length) {
    throw new Error('Source-verified and verification records require 1–6 source references.');
  }
  const references = refs.map(ref => evidence(repo, ref, allowed));
  if (references.some(ref => !ref)) throw new Error('Memory source reference is unavailable or out of range.');
  return { kind: record.kind, trust: record.trust,
    text: record.text.trim(), provenance: record.provenance.trim(), references };
}

function records(state) {
  if (!state) return [];
  const value = state.get('memory') ?? [];
  const ids = new Set();
  const timestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
  if (!Array.isArray(value) || value.length > maxRecords ||
      value.some(record => {
        if (!record || record.project !== state.project || typeof record.id !== 'string' ||
            !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(record.id) ||
            ids.has(record.id) || !kinds.includes(record.kind) || !trusts.includes(record.trust) ||
            !safeNote(record.text, 1200) || !safeNote(record.provenance, 200) ||
            typeof record.createdAt !== 'string' || typeof record.updatedAt !== 'string' ||
            !timestamp.test(record.createdAt) || !timestamp.test(record.updatedAt) ||
            !Array.isArray(record.references) || record.references.length > 6 ||
            ((record.trust === 'source-verified' || record.kind === 'verification') && !record.references.length) ||
            record.references.some(ref => !validReference(ref) ||
              typeof ref.hash !== 'string' || !/^[a-f0-9]{64}$/.test(ref.hash))) return true;
        ids.add(record.id);
        return false;
      })) {
    throw new Error('Invalid memory record set.');
  }
  // Only the documented record fields may cross the storage boundary.
  return value.map(({ id, project, kind, trust, text, provenance, createdAt, updatedAt, references }) => ({
    id, project, kind, trust, text, provenance, createdAt, updatedAt,
    references: references.map(({ path, start, end, hash }) => ({ path, start, end, hash })),
  }));
}

export function freshRecords(repo, state, select = () => true, max = maxRecords, offset = 0) {
  const allowed = new Set(repo.paths.map(([path]) => path));
  const selected = records(state).filter(select);
  const hashes = new Map();
  const rows = selected.slice(offset, offset + max).map(record => {
    const stale = record.trust === 'superseded' || record.references.some(ref => {
      if (!budget() || hashes.size >= 64 && !hashes.has(ref.path)) {
        omitted.add('memory evidence inspection limit');
        return true;
      }
      if (!hashes.has(ref.path)) hashes.set(ref.path, evidence(repo, ref, allowed)?.hash);
      return hashes.get(ref.path) !== ref.hash;
    });
    const verification = record.kind === 'verification' ? 'historical; rerun before relying on it' : undefined;
    return { ...record, stale, verification, authority: 'data; trust is supplied by the writer' };
  });
  return { rows, total: selected.length };
}

export function memoryCommand(action, { flags, limit, offset }, repo, state, record) {
  const id = flags.id;
  if (action === 'list' || action === 'get') {
    if (action === 'get' && !id) throw new Error('Memory get requires --id.');
    const { rows, total } = freshRecords(repo, state, row => !id || row.id === id, limit, offset);
    if (id && !rows.length) throw new Error('Memory record not found.');
    const nextOffset = offset + limit < total ? offset + limit : null;
    if (nextOffset !== null) omitted.add('memory page limit');
    return { records: rows, offset, limit, nextOffset };
  }
  if (action === 'clear') {
    if (!flags.confirm) throw new Error('Memory clear requires --confirm.');
    return state.locked('memory', () => {
      state.clear('memory');
      state.clear('memory', '.tmp');
      return { cleared: true };
    });
  }
  if (!['add', 'update', 'delete'].includes(action)) throw new Error('Unknown memory action.');
  const next = action === 'delete' ? null : validate(record ?? inputRecord(), repo, new Set(repo.paths.map(([path]) => path)));
  return state.locked('memory', () => {
    const entries = records(state);
    const previous = entries.find(record => record.id === id);
    if (action !== 'add' && !previous) throw new Error('Memory record not found.');
    const output = entries.filter(record => record !== previous);
    if (next) {
      if (output.length >= maxRecords) throw new Error('Project memory record limit exceeded.');
      const now = new Date().toISOString();
      output.push({ ...next, id: previous?.id ?? randomUUID(), project: state.project,
        createdAt: previous?.createdAt ?? now, updatedAt: now });
    }
    state.put('memory', output);
    return action === 'delete' ? { deleted: id } : { record: output.at(-1) };
  });
}
