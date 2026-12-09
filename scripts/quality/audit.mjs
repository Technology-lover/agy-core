import { MAX_FILE, read, safePath, textSource } from '../repository.mjs';
import { digest } from '../state.mjs';
import { text } from './records.mjs';

const classes = ['confirmed-defect', 'probable-defect', 'conditional-risk', 'recommendation',
  'informational', 'insufficient-evidence'];
const severities = ['none', 'low', 'medium', 'high', 'critical'];
const categories = ['correctness', 'api', 'schema', 'error-handling', 'edge-case', 'resources',
  'concurrency', 'integrity', 'maintainability', 'security', 'testing', 'configuration', 'documentation'];

export function audit(repo, input, spec) {
  if (!Array.isArray(input?.findings) || input.findings.length > 16) throw new Error('Provide up to 16 findings.');
  const allowed = new Set(repo.qualityPaths.map(([path]) => path));
  const source = new Map();
  const seen = new Set();
  const results = [];
  for (const claim of input.findings) {
    if (!claim || !text(claim.title, 140) || !classes.includes(claim.classification) ||
        !severities.includes(claim.severity) || !categories.includes(claim.category) ||
        !['low', 'medium', 'high'].includes(claim.confidence) ||
        !text(claim.remediation) || !Array.isArray(claim.references) ||
        claim.references.length < 1 || claim.references.length > 4) {
      throw new Error('Finding is missing a valid title, classification, severity, confidence, reference or remediation.');
    }
    const refs = claim.references.map(ref => {
      if (!ref || typeof ref.path !== 'string' || !safePath(ref.path) || !allowed.has(ref.path) ||
          !Number.isSafeInteger(ref.start) || !Number.isSafeInteger(ref.end) ||
          ref.start < 1 || ref.end < ref.start || ref.end - ref.start > 15 ||
          !['source', 'contract'].includes(ref.role ?? 'source') ||
          typeof ref.evidence !== 'string' || ref.evidence.length > 1000) {
        throw new Error('Finding reference is outside the bounded visible source scope.');
      }
      if (!source.has(ref.path)) {
        const bytes = read(repo.root, ref.path, MAX_FILE, repo.device);
        const body = bytes && textSource(bytes);
        source.set(ref.path, typeof body === 'string' ? { lines: body.split(/\r?\n/), hash: digest(bytes) } : null);
      }
      const current = source.get(ref.path);
      const actual = current?.lines.slice(ref.start - 1, ref.end);
      if (!actual || actual.length !== ref.end - ref.start + 1 || actual.join('\n') !== ref.evidence) {
        throw new Error('Finding evidence does not match current source lines.');
      }
      return { path: ref.path, start: ref.start, end: ref.end, role: ref.role ?? 'source',
        evidence: ref.evidence, hash: current.hash };
    });
    function field(name) {
      if (claim[name] === undefined || claim[name] === null) return null;
      if (!text(claim[name])) throw new Error('Invalid or sensitive finding field.');
      return claim[name];
    }
    const preconditions = field('preconditions');
    const assumptions = field('assumptions');
    const technicalImpact = field('technicalImpact');
    const businessImpact = field('businessImpact');
    const reachability = field('reachability');
    const trustBoundary = field('trustBoundary');
    const contract = spec?.items.find(item => item.id === claim.contractId && item.origin === 'user' &&
      ['contract', 'requirement', 'acceptance'].includes(item.kind) && item.status !== 'superseded');
    const anchored = Boolean(contract || refs.some(ref => ref.role === 'contract'));
    const substantive = Boolean(anchored && refs.some(ref => ref.role === 'source') &&
      technicalImpact && reachability &&
      (claim.category !== 'security' || trustBoundary));
    const notes = [];
    let { classification, severity } = claim;
    if (classification === 'confirmed-defect' && !substantive) {
      classification = technicalImpact && preconditions ? 'conditional-risk' : 'insufficient-evidence';
      notes.push('Confirmation requires an applicable contract, reachable flow and concrete technical impact.');
    }
    if (classification === 'confirmed-defect' && assumptions) {
      classification = 'probable-defect';
      notes.push('The author reported an assumption that still requires validation.');
    }
    if (['high', 'critical'].includes(severity) &&
        (classification !== 'confirmed-defect' || !businessImpact || !trustBoundary || !preconditions)) {
      severity = 'medium';
      notes.push('High severity requires documented exposure, preconditions and demonstrated business impact.');
    }
    if (['insufficient-evidence', 'informational', 'recommendation'].includes(classification)) {
      severity = 'none';
    }
    const identity = [claim.category, claim.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
      refs.map(ref => [ref.path, ref.start, ref.end]).sort()];
    const id = 'finding-' + digest(JSON.stringify(identity)).slice(0, 16);
    if (seen.has(id)) continue;
    seen.add(id);
    results.push({ id, title: claim.title, category: claim.category, classification, severity,
      references: refs, preconditions, assumptions, technicalImpact, businessImpact,
      reachability, trustBoundary, contractId: contract?.id ?? null, confidence: claim.confidence,
      verification: 'source-excerpts-matched; classification and impact require independent judgment',
      status: claim.status === 'resolved' ? 'resolved-by-author' : 'open',
      remediation: claim.remediation, notes });
  }
  return { findings: results, verification: 'validates references and required evidence fields; does not prove defect reachability' };
}
