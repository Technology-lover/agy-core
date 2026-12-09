import { budget, hasSensitiveContent, read, safePath, textSource } from '../repository.mjs';
import { digest } from '../state.mjs';
import { media, safeAsset, visualAsset } from './assets.mjs';

export const origin = 'http://agy-visual.invalid';
export const maxFrame = 8 * 1024 * 1024;
const MAX_ASSETS = 3 * 1024 * 1024;
const isPath = value => typeof value === 'string' && safePath(value) &&
  !hasSensitiveContent(value) && value.split('/').every(part => /^[A-Za-z0-9_.-]+$/.test(part));
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const fields = (object, allowed) => object && typeof object === 'object' && !Array.isArray(object) &&
  Object.keys(object).every(key => allowed.includes(key));
const selector = value => typeof value === 'string' && /^[#.][A-Za-z_][\w-]{0,63}$/.test(value);

export function request(input) {
  if (!fields(input, ['entry', 'files', 'viewports', 'interaction', 'measures', 'crop', 'screenshots']) ||
      !isPath(input.entry) || !/\.html?$/i.test(input.entry) || !Array.isArray(input.files) ||
      input.files.length > 63 || input.files.some(path => !isPath(path) || !media(path))) {
    throw new Error('Specify an HTML entry and up to 63 safe local files with supported media types.');
  }
  const viewports = input.viewports ?? [{ width: 1280, height: 800 }, { width: 390, height: 844, mobile: true }];
  if (!Array.isArray(viewports) || viewports.length < 1 || viewports.length > 4 ||
      viewports.some(value => !fields(value, ['width', 'height', 'mobile', 'motion', 'scheme']) ||
        !integer(value.width, 240, 1920) || !integer(value.height, 240, 1200) ||
        value.mobile !== undefined && typeof value.mobile !== 'boolean' ||
        !['no-preference', 'reduce'].includes(value.motion ?? 'reduce') ||
        !['light', 'dark'].includes(value.scheme ?? 'light'))) throw new Error('Invalid bounded viewport.');
  const interaction = input.interaction ?? [];
  if (!Array.isArray(interaction) || interaction.length > 6 ||
      interaction.some(step => !fields(step, ['action', 'selector', 'state', 'key']) ||
        (step.action === 'key' ? !['Tab', 'Shift-Tab', 'Enter', 'Escape', 'Space', 'ArrowLeft',
          'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(step.key) || Object.keys(step).length !== 2 :
          step.action === 'click' ? !selector(step.selector) || Object.keys(step).length !== 2 :
            step.action !== 'expect' || !selector(step.selector) || Object.keys(step).length !== 3 ||
            !['visible', 'hidden', 'focus', 'checked', 'enabled'].includes(step.state)))) {
    throw new Error('Use at most six typed click, key or expectation steps with simple ID or class selectors.');
  }
  const measures = input.measures ?? [];
  if (!Array.isArray(measures) || measures.length > 12 || measures.some(value => !selector(value))) {
    throw new Error('Use at most twelve simple ID or class selectors for layout measurements.');
  }
  const crop = input.crop;
  if (crop !== undefined && (!fields(crop, ['x', 'y', 'width', 'height']) ||
      !integer(crop.x, 0, 1919) || !integer(crop.y, 0, 1199) ||
      !integer(crop.width, 1, 1920) || !integer(crop.height, 1, 1200) ||
      viewports.some(value => crop.x + crop.width > value.width || crop.y + crop.height > value.height))) {
    throw new Error('Screenshot crop must fit every requested viewport.');
  }
  if (input.screenshots !== undefined && typeof input.screenshots !== 'boolean') throw new Error('Screenshots must be boolean.');
  return { entry: input.entry, files: [...new Set([input.entry, ...input.files])],
    viewports: viewports.map(value => ({ width: value.width, height: value.height, mobile: value.mobile ?? false,
      motion: value.motion ?? 'reduce', scheme: value.scheme ?? 'light' })),
    interaction, measures: [...new Set(measures)], crop: crop ?? null, screenshots: input.screenshots ?? true };
}

export function loadFiles(repo, input) {
  const eligible = new Set([...repo.paths, ...repo.visualPaths].map(([path]) => path));
  let total = 0;
  const files = new Map();
  for (const path of input.files) {
    if (!budget() || !eligible.has(path)) throw new Error('Visual input is untracked, ignored, unsafe or unavailable.');
    const bytes = read(repo.root, path, Math.min(MAX_ASSETS - total, 1024 * 1024), repo.device);
    const binary = visualAsset(path) && !/\.svg$/i.test(path);
    if (!bytes || (binary ? !safeAsset(path, bytes, hasSensitiveContent) : textSource(bytes) === null)) {
      throw new Error('Visual input is unsafe, unsupported, changed during inspection or exceeds its byte budget.');
    }
    total += bytes.length;
    files.set('/' + path, { path, bytes, hash: digest(bytes), type: media(path) });
  }
  return files;
}

export function response(files, method, url) {
  const at = URL.parse(url);
  if (method !== 'GET' || at?.origin !== origin || at.username || at.password) return null;
  return files.get(at.pathname) ?? null;
}
