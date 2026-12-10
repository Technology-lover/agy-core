import { posix } from 'node:path';
import { budget, omitted } from './repository.mjs';

function resolveImport(path, kind, spec, files) {
  if (kind.startsWith('python')) {
    const dots = spec.match(/^\.+/)?.[0].length ?? 0;
    const name = spec.slice(dots).replaceAll('.', '/');
    if (!dots && kind === 'python-member') return null;
    const base = dots ? posix.join(posix.dirname(path), ...Array(dots - 1).fill('..'), name || '.') : name;
    for (const candidate of [base + '.py', posix.join(base, '__init__.py')]) {
      if (files.has(candidate)) return [candidate, 'heuristic'];
    }
    return null;
  }
  if (!(spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../'))) return null;
  const base = posix.join(posix.dirname(path), spec);
  if (files.has(base)) return [base, 'confirmed-static-path'];
  const suffixes = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.mts', '.cts'];
  const transpiled = /\.(?:js|mjs|cjs)$/.test(base) ? base.slice(0, -posix.extname(base).length) : base;
  for (const candidate of [...(spec === '.' || spec === '..' ? [] : suffixes.map(ext => transpiled + ext)),
    ...suffixes.map(ext => posix.join(base, 'index' + ext))]) {
    if (files.has(candidate)) return [candidate, 'heuristic'];
  }
  return null;
}

export const location = ([kind, name, start, end, column, scope]) =>
  ({ kind, name, start, end, column, ...(scope ? { scope } : {}) });

export function graph(entries) {
  const outgoing = new Map();
  const incoming = new Map();
  let size = 0;
  for (const [path, entry] of entries) {
    if (!budget() || size >= 4000) {
      omitted.add('dependency graph budget');
      break;
    }
    const edges = [];
    for (const row of entry.imports) {
      if (size >= 4000) break;
      size++;
      const [kind, spec] = row;
      const resolution = resolveImport(path, kind, spec, entries);
      if (kind === 'python-member' && !resolution) continue;
      const edge = { from: path, ...location(row), to: resolution?.[0] ?? null,
        confidence: resolution?.[1] ?? 'unresolved' };
      edges.push(edge);
      if (edge.to) {
        if (!incoming.has(edge.to)) incoming.set(edge.to, []);
        incoming.get(edge.to).push(edge);
      }
    }
    outgoing.set(path, edges);
  }
  if (size >= 4000) omitted.add('dependency graph budget');
  return { outgoing, incoming };
}

export function traverse(seeds, { outgoing, incoming }, depth, direction, stopAtBranches = false) {
  const distances = new Map(seeds.map(path => [path, 0]));
  const evidence = new Map();
  const queue = [...seeds];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    if (!budget()) {
      omitted.add('dependency traversal time limit');
      break;
    }
    const path = queue[cursor];
    const distance = distances.get(path);
    const edges = [...(direction === 'out' ? [] : incoming.get(path) ?? []),
      ...(direction === 'in' ? [] : outgoing.get(path) ?? [])];
    const bounded = stopAtBranches && distance > 0 &&
      new Set(edges.filter(edge => edge.to && edge.to !== path).map(edge => edge.to)).size > 4;
    for (const edge of edges) {
      const next = edge.from === path ? edge.to : edge.from;
      if (!next || distances.has(next)) continue;
      if (bounded) {
        omitted.add('ambiguous dependency branches available with --expand');
        continue;
      }
      if (distance >= depth || queue.length >= 96) {
        omitted.add('dependency traversal limit');
        continue;
      }
      distances.set(next, distance + 1);
      evidence.set(next, edge);
      queue.push(next);
    }
  }
  return { distances, evidence };
}

export function lookupPaths(seeds, callers, edges, entries, depth, isTest) {
  const result = traverse(depth ? [...new Set([...seeds, ...callers])] : seeds, edges, depth, 'in');
  if (!depth) return result;
  function add(path, distance, edge) {
    if (distance > depth || result.distances.size >= 96) {
      omitted.add('dependency traversal limit');
      return;
    }
    if ((result.distances.get(path) ?? Infinity) <= distance) return;
    result.distances.set(path, distance);
    result.evidence.set(path, edge);
  }
  for (const seed of seeds) {
    const resolved = (edges.outgoing.get(seed) ?? []).some(edge => edge.to);
    // An input definition with no imports can still be part of a route that
    // calls a service. Follow that direct consumer forward, without walking
    // back through arbitrary siblings' consumers.
    const bridges = resolved ? [seed] : (edges.incoming.get(seed) ?? [])
      .map(edge => edge.from).filter(path => entries.get(path)?.routes.length);
    if (!resolved && !bridges.length) continue;
    const starts = [...new Set(bridges)].slice(0, 4);
    if (new Set(bridges).size > starts.length) omitted.add('route dependency bridge limit');
    const forward = traverse(starts, edges, depth - Number(!resolved), 'out', true);
    for (const [path, distance] of forward.distances) {
      if (!distance) continue;
      const level = distance + Number(!resolved);
      add(path, level, forward.evidence.get(path));
      for (const edge of edges.incoming.get(path) ?? []) {
        if (isTest(edge.from)) add(edge.from, level + 1, edge);
      }
    }
  }
  return result;
}
