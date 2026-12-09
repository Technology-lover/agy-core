import { budget, MAX_FILE, read, textSource } from '../repository.mjs';

const frameworks = ['react', 'next', 'vue', 'nuxt', 'svelte', '@sveltejs/kit', 'astro', '@angular/core',
  'vite', 'tailwindcss', '@mui/material', '@radix-ui/react-dialog', 'bootstrap', 'shadcn', 'three', 'phaser'];
const uxFile = /(?:^|\/)(?:app|pages|routes|components|styles|themes?|assets|fonts|design|ui)(?:\/|\.)|\.(?:jsx|tsx|vue|svelte|css|scss|html?)$/i;
const testFile = /(?:^|\/)(?:e2e|cypress|tests?|__tests__|specs?)(?:\/|$)|[._-](?:test|spec)\./i;
const token = /(--[\w-]+\s*:|@(?:media|container|font-face)\b)/g;
const route = /(?:^|\/)(?:app\/.+\/(?:page|layout)|(?:pages|routes)\/.+|(?:page|layout))\.(?:[jt]sx?|vue|svelte|astro)$/i;

export function visualContext(repo, { file, limit }) {
  const tracked = new Set(repo.paths.map(([path]) => path));
  if (file && !tracked.has(file)) throw new Error('Visual focus file must be safe tracked source.');
  const paths = [...tracked].filter(path => uxFile.test(path) || testFile.test(path));
  const focus = file?.split('/').slice(0, -1).join('/');
  const name = file?.split('/').at(-1).split('.')[0];
  paths.sort((a, b) => score(b) - score(a) || a.localeCompare(b, 'en'));
  function score(path) {
    return 8 * (path === file) + 4 * Boolean(focus && path.startsWith(focus + '/')) +
      2 * Boolean(name && path.toLowerCase().includes(name.toLowerCase()));
  }
  const selected = [...new Set([...(file ? [file] : []), ...paths])].slice(0, limit);
  const facts = [];
  const notes = [];
  const readText = path => {
    const body = budget() && read(repo.root, path, MAX_FILE, repo.device);
    return body && textSource(body);
  };
  const manifest = tracked.has('package.json') && readText('package.json');
  const libraries = [];
  if (manifest) {
    try {
      const parsed = JSON.parse(manifest);
      for (const library of frameworks) {
        if (![parsed.dependencies, parsed.devDependencies].some(value => value && Object.hasOwn(value, library))) continue;
        const line = manifest.split('\n').findIndex(value => value.includes(JSON.stringify(library))) + 1;
        libraries.push({ library, path: 'package.json', line: line || null });
      }
    } catch { notes.push('package.json could not be parsed'); }
  } else if (tracked.has('package.json')) notes.push('package.json unavailable');
  for (const path of selected) {
    const body = readText(path);
    if (typeof body !== 'string') { notes.push('one or more candidate files unavailable'); continue; }
    const declarations = [];
    if (/\.(?:css|scss|vue|svelte)$/i.test(path)) {
      for (const [index, line] of body.split('\n').entries()) {
        if (declarations.length === 8 || !budget()) {
          notes.push('CSS declaration limit reached');
          break;
        }
        const matches = [...line.matchAll(token)].slice(0, 8 - declarations.length);
        for (const match of matches) declarations.push({
          line: index + 1, kind: match[0].startsWith('--') ? 'custom-property' : match[0].slice(1),
          excerpt: line.trim().slice(0, 140),
        });
      }
    }
    facts.push({ path, roles: [
      ...(route.test(path) ? ['route-path-candidate'] : []),
      ...(testFile.test(path) ? ['test-path-candidate'] : []),
      ...(/\.(?:css|scss)$/i.test(path) ? ['stylesheet'] : []),
      ...(/\.module\.(?:css|scss)$/i.test(path) ? ['css-module'] : []),
      ...(/\.(?:jsx|tsx|vue|svelte)$/i.test(path) ? ['component-path-candidate'] : []),
    ], declarations });
  }
  const assets = (repo.visualPaths ?? []).map(([path]) => path)
    .sort((a, b) => score(b) - score(a) || a.localeCompare(b, 'en'));
  if (paths.some(path => !selected.includes(path)) || assets.length > limit) notes.push('visual inventory selection limit reached');
  return {
    libraries, facts, assets: assets.slice(0, limit),
    limits: [...new Set(notes)],
    interpretation: 'Path roles and lexical stylesheet leads. Pair with impact and source reads for dependencies; computed values require rendering.',
  };
}
