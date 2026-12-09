import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const intents = {
  edit: 'agy-engineer', feature: 'agy-engineer', debug: 'agy-debug',
  architecture: 'agy-engineer', audit: 'agy-audit', review: 'agy-review',
  ui: 'agy-ui', 'visual-audit': 'agy-visual-audit', creative: 'agy-creative',
  game: 'agy-game', motion: 'agy-motion', ai: 'agy-ai', fullstack: 'agy-fullstack',
  research: 'agy-cowork', document: 'agy-cowork', analysis: 'agy-cowork', project: 'agy-cowork',
};
const complex = ['architecture', 'audit', 'review', 'ai', 'fullstack'];
const productivity = ['research', 'document', 'analysis', 'project'];
const riskNames = ['auth', 'production', 'credentials', 'destructive', 'outside-root', 'data-integrity', 'untrusted-input'];
const sensitive = ['production', 'credentials', 'destructive', 'outside-root'];
const tools = ['structural', 'browser', 'image', 'documents', 'orchestration', 'reviewer'];
const profiles = {
  'trusted-local': { routine: ['approved workspace reads and edits', 'bounded verification in verified isolation'],
    approval: ['production or external writes', 'credentials', 'destructive actions', 'outside-root access'] },
  untrusted: { routine: ['approved read-only source and artifact inspection'], approval: ['any execution or write in a separately verified disposable environment',
    'production or external writes', 'credentials', 'destructive actions', 'outside-root access'] },
  sensitive: { routine: ['local read-only analysis with scope confirmation'], approval: ['production or external writes', 'credentials',
    'destructive actions', 'outside-root access', 'privileged verification'] },
};
const actions = {
  transient: 'Retry once only after the transient condition changes.',
  permission: 'Use an authorized read-only or isolated alternative. Request the narrow authorization only if necessary.',
  dependency: 'Use an installed equivalent or report the missing prerequisite.',
  authentication: 'Report the unavailable authenticated operation and continue independent work.',
  incompatible: 'Use a documented compatible route or report the limitation.',
  ambiguity: 'Resolve from trusted evidence. Ask only if uncertainty materially affects the outcome.',
  deterministic: 'Inspect the cause and change the approach before executing again.',
};

function fields(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
}

export function route(input) {
  if (!fields(input, ['intent', 'files', 'depth', 'knownPaths', 'outputs', 'independent', 'risks', 'tools', 'profile']) ||
      !Object.hasOwn(intents, input.intent) ||
      input.knownPaths !== undefined && typeof input.knownPaths !== 'boolean') throw new Error('Invalid routing request.');
  const { intent, knownPaths = false, risks = [], tools: available = {}, profile = 'trusted-local' } = input;
  const { files = 0, depth = 0, outputs = 1, independent = 0 } = input;
  if (![files, depth, outputs, independent].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 100) ||
      !Array.isArray(risks) || risks.length > riskNames.length || risks.some(risk => !riskNames.includes(risk)) ||
      !fields(available, tools) || Object.values(available).some(value => typeof value !== 'boolean') ||
      !Object.hasOwn(profiles, profile)) throw new Error('Invalid routing scope, tools, risk or profile.');
  const policy = risks.some(risk => sensitive.includes(risk)) || profile === 'sensitive' ? 'sensitive' :
    risks.includes('untrusted-input') || profile === 'untrusted' ? 'untrusted' : profile;
  const cowork = productivity.includes(intent);
  const deep = complex.includes(intent) || files >= 5 || depth >= 2 || risks.length > 0 || policy !== 'trusted-local';
  const fast = ['edit', 'debug'].includes(intent) && knownPaths && files === 1 && depth === 0 && outputs <= 1 && !deep;
  const mode = cowork ? 'cowork' : deep ? 'deep' : fast ? 'fast' : 'balanced';
  const context = fast ? 'native-targeted' : cowork ? 'approved-artifacts' :
    available.structural !== false ? 'one-structural-batch-if-needed' : 'native-targeted';
  const skill = fast && intent === 'edit' ? null : intents[intent];
  const reviewer = mode !== 'fast' && (policy === 'sensitive' || deep && (files >= 3 || risks.length || complex.includes(intent)));
  const agents = !fast && available.orchestration === true && independent >= 2 && (cowork || deep)
    ? Math.min(independent, 2) : 0;
  return {
    mode, skill, context,
    verify: fast ? 'focused' : cowork ? 'artifact-and-citation-review' : deep ? 'contracts-and-regressions' : 'relevant-checks',
    review: reviewer ? available.reviewer === true ? 'native-read-only-reviewer' : 'explicit-review-skill' : 'as-needed',
    delegation: { agents, authority: 'native permissions apply; coordinator owns integration', scope: 'independent work only' },
    ...(intent === 'creative' ? { visual: available.image === false ? 'report-image-generation-unavailable' : 'native-image-generator-if-available' } : {}),
    ...(['ui', 'visual-audit', 'fullstack', 'game', 'motion'].includes(intent) ?
      { visual: available.browser === true ? 'isolated-native-browser' : 'isolated-fallback-or-report-blocked' } : {}),
    ...(cowork ? { documents: available.documents === true ? 'approved-native-artifact-tools' : 'use-supported-local-formats' } : {}),
    permissions: { profile: policy, ...profiles[policy], appliesSettings: false },
  };
}

export function recovery(input) {
  if (!fields(input, ['cause', 'retries', 'changed', 'idempotent']) || !Object.hasOwn(actions, input.cause) ||
      !Number.isSafeInteger(input.retries) || input.retries < 0 || input.retries > 10 ||
      typeof input.changed !== 'boolean' || typeof input.idempotent !== 'boolean') {
    throw new Error('Invalid recovery request.');
  }
  return {
    cause: input.cause,
    retry: input.cause === 'transient' && input.retries === 0 && input.changed && input.idempotent,
    next: actions[input.cause],
    mayChangePermissions: false,
  };
}

export function permissionProfiles() {
  return { authority: 'Preview only. Host and user permissions control execution.', profiles };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [action, flag, encoded, ...extra] = process.argv.slice(2);
    if (action === 'profiles' && flag === undefined) writeFileSync(1, JSON.stringify(permissionProfiles()) + '\n');
    else {
      if (!['decide', 'recover'].includes(action) || flag !== '--request' ||
          !encoded || extra.length || Buffer.byteLength(encoded) > 4096) {
        throw new Error('Usage: route.mjs profiles | decide|recover --request JSON');
      }
      let request;
      try { request = JSON.parse(encoded); } catch { throw new Error('Invalid routing JSON.'); }
      writeFileSync(1, JSON.stringify(action === 'decide' ? route(request) : recovery(request)) + '\n');
    }
  } catch (error) {
    writeFileSync(2, 'Routing unavailable: ' + error.message + '\n');
    process.exitCode = 1;
  }
}
