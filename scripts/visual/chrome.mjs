import { spawn } from 'node:child_process';
import { constants, accessSync, realpathSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Pipe } from './pipe.mjs';
import { inspect, layout } from './diagnostics.mjs';
import { origin, response } from './request.mjs';
import { observeLauncher } from './startup.mjs';

const bwrap = '/usr/bin/bwrap';
const limits = '/usr/bin/prlimit';
const browsers = ['/opt/google/chrome/chrome', '/usr/lib/chromium/chromium'];
const csp = "default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'none'; " +
  "frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function executable(path) {
  try {
    accessSync(path, constants.X_OK);
    if (realpathSync(path) !== path || !statSync(path).isFile()) return false;
    const systemOwner = statSync('/usr').uid;
    if (systemOwner === process.getuid()) return false;
    for (let entry = path; entry !== '/'; entry = dirname(entry)) {
      const info = statSync(entry);
      if (![0, systemOwner].includes(info.uid) || info.mode & 0o022) return false;
    }
    return true;
  } catch { return false; }
}

export function launchArgs(browser, uid, gid) {
  const directory = browser.slice(0, browser.lastIndexOf('/'));
  return [
    '--unshare-user', '--uid', String(uid), '--gid', String(gid), '--unshare-pid', '--unshare-net',
    '--unshare-ipc', '--unshare-uts', '--cap-drop', 'ALL', '--die-with-parent', '--new-session',
    '--json-status-fd', '5',
    '--ro-bind', '/usr/lib', '/usr/lib', '--ro-bind-try', '/usr/lib64', '/usr/lib64',
    '--ro-bind-try', '/lib', '/lib', '--ro-bind-try', '/lib64', '/lib64',
    '--ro-bind', directory, directory, '--ro-bind', limits, limits,
    '--ro-bind-try', '/etc/fonts', '/etc/fonts', '--ro-bind-try', '/usr/share/fonts', '/usr/share/fonts',
    '--ro-bind-try', '/usr/share/fontconfig', '/usr/share/fontconfig',
    '--proc', '/proc', '--dev', '/dev', '--size', '67108864', '--tmpfs', '/dev/shm',
    '--size', '100663296', '--tmpfs', '/tmp', '--chdir', '/tmp',
    '--clearenv', '--setenv', 'HOME', '/tmp', '--setenv', 'XDG_CONFIG_HOME', '/tmp',
    '--setenv', 'XDG_CACHE_HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp', '--setenv', 'LANG', 'C',
    '--', limits, '--cpu=6:7', '--nofile=1024:1024', '--fsize=16777216:16777216',
    '--core=0:0', '--', browser, '--headless', '--remote-debugging-pipe',
    '--user-data-dir=/tmp/profile', '--no-first-run', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--no-default-browser-check', 'about:blank',
  ];
}

function supported() {
  if (process.platform !== 'linux' || !process.getuid?.()) throw new Error('Isolated fallback requires non-root Linux.');
  const browser = browsers.find(executable);
  const unavailable = [
    ...(!executable(bwrap) ? ['system /usr/bin/bwrap'] : []),
    ...(!executable(limits) ? ['system /usr/bin/prlimit'] : []),
    ...(!browser ? ['packaged Chrome/Chromium at ' + browsers.join(' or ')] : []),
  ];
  if (unavailable.length) throw new Error('Isolated fallback requires trusted executable(s): ' + unavailable.join(', ') + '.');
  // Privileged bwrap is outside this adapter's deployment contract.
  if (statSync(bwrap).mode & 0o6000) throw new Error('Set-ID bubblewrap is unsupported.');
  return browser;
}

const sandboxProbe = `document.body?.innerText?.split('\\n').filter(line =>
  /^(?:PID namespaces|Network namespaces|Seccomp-BPF sandbox)\\s+Yes\\s*$/mi.test(line)).length === 3 ||
  (['PID namespaces', 'Network namespaces', 'Seccomp-BPF sandbox'].every(label =>
    Array.from(document.querySelectorAll('tr')).some(row => row.cells?.[0]?.textContent.trim() === label &&
      row.cells?.[1]?.textContent.trim() === 'Yes')))`;

function attach(pipe, targetId) {
  return pipe.call('Target.attachToTarget', { targetId, flatten: true }).then(result =>
    (method, params) => pipe.call(method, params, result.sessionId));
}

async function evaluate(send, expression, contextId, awaitPromise = false) {
  const result = await send('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise });
  if (!result?.result || result.exceptionDetails) throw new Error('Browser inspection did not complete.');
  return result.result.value;
}

export async function loaded(send, expected, signal) {
  for (let i = 0; i < 35; i++) {
    try {
      const state = await evaluate(send, '[location.href, document.readyState]');
      if (Array.isArray(state) && state[0] === expected && state[1] === 'complete') return;
    } catch (error) {
      if (error.code !== 'cdp-context-transition') throw error;
    }
    await delay(45, undefined, { signal });
  }
  throw new Error('Browser navigation or document readiness timed out.');
}

async function perform(send, evaluateInWorld, step) {
  if (step.action === 'expect') return Boolean(await evaluateInWorld(inspect, step.selector, step.state));
  if (step.action === 'click') {
    const point = await evaluateInWorld(inspect, step.selector, null);
    if (!point) return false;
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
    return true;
  }
  const keys = { Tab: 9, Enter: 13, Escape: 27, Space: 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
  const shifted = step.key === 'Shift-Tab';
  const value = shifted ? 'Tab' : step.key;
  const key = value === 'Space' ? ' ' : value;
  for (const type of ['rawKeyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key, code: value, modifiers: shifted ? 8 : 0,
      windowsVirtualKeyCode: keys[value] });
  }
  return true;
}

export async function browserRun(input, files, save) {
  const binary = supported();
  const args = launchArgs(binary, process.getuid(), process.getgid());
  const started = performance.now();
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  const timeout = setTimeout(cancel, 14000);
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  const child = spawn(bwrap, args, { cwd: '/', env: { LC_ALL: 'C' },
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  const launcher = observeLauncher(child);
  const pipe = new Pipe(child.stdio[3], child.stdio[4], signal);
  child.on('error', () => pipe.close('Isolated Chrome process could not be started.', 'launcher-spawn'));
  let phase = 'cdp-handshake';
  try {
    const version = await pipe.call('Browser.getVersion');
    if (!/^(?:Chrome|Chromium|HeadlessChrome)\/\d+[\d.]*$/.test(version.product)) {
      throw new Error('Chrome version could not be verified.');
    }
    phase = 'chrome-sandbox-attestation';
    const { targetId: probeId } = await pipe.call('Target.createTarget', { url: 'about:blank' });
    const probe = await attach(pipe, probeId);
    const navigationProbe = await probe('Page.navigate', { url: 'chrome://sandbox/' });
    if (navigationProbe.errorText) throw new Error('Chrome could not open its internal sandbox status page.');
    await loaded(probe, 'chrome://sandbox/', signal);
    if (!await evaluate(probe, sandboxProbe)) throw new Error('Chrome did not attest required sandbox layers.');
    await pipe.call('Target.closeTarget', { targetId: probeId });
    launcher.stopSampling();
    phase = 'render';
    const startupMs = performance.now() - started;
    const views = [];
    let cachedBodyBytes = 0;
    let events = 0;
    for (const [i, viewport] of input.viewports.entries()) {
      // A separate browser context prevents one viewport's local state from contaminating another.
      const { browserContextId } = await pipe.call('Target.createBrowserContext', { disposeOnDetach: true });
      await pipe.call('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId });
      const { targetId } = await pipe.call('Target.createTarget', { url: 'about:blank', browserContextId });
      const send = await attach(pipe, targetId);
      const counts = { consoleErrors: 0, exceptions: 0, failedRequests: 0, deniedRequests: 0, policyViolations: 0 };
      pipe.event = ({ method, params }) => {
        if (++events > 3500) return pipe.close('Browser diagnostic event limit reached.');
        if (method === 'Runtime.exceptionThrown') counts.exceptions++;
        if (method === 'Runtime.consoleAPICalled' && params.type === 'error') counts.consoleErrors++;
        if (method === 'Network.loadingFailed' && !params.canceled) counts.failedRequests++;
        if (method === 'Log.entryAdded' && params.entry.source === 'security') counts.policyViolations++;
        if (method !== 'Fetch.requestPaused') return;
        const { requestId, request: networkRequest } = params;
        const asset = response(files, networkRequest.method, networkRequest.url);
        const favicon = !asset && networkRequest.method === 'GET' && networkRequest.url === origin + '/favicon.ico';
        if (!asset && !favicon) counts.deniedRequests++;
        if (asset) {
          cachedBodyBytes += asset.bytes.length;
          if (cachedBodyBytes > 16 * 1024 * 1024) return pipe.close('Browser transfer byte limit reached.');
        }
        const responseHeaders = [{ name: 'Content-Type', value: asset?.type ?? 'text/plain' },
          { name: 'Content-Security-Policy', value: csp },
          { name: 'X-Content-Type-Options', value: 'nosniff' }];
        send('Fetch.fulfillRequest', { requestId, responseCode: asset ? 200 : favicon ? 204 : 404, responseHeaders,
          body: asset?.bytes.toString('base64') ?? '' }).catch(() => pipe.close('Local resource interception failed.'));
      };
      for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) await send(method);
      await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
      await send('Page.addScriptToEvaluateOnNewDocument', { worldName: 'agy-core-diagnostics',
        source: `globalThis.agyLayoutShifts = { count: 0, total: 0, supported: false };
          if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
            agyLayoutShifts.supported = true;
            new PerformanceObserver(list => {
              for (const item of list.getEntries()) if (!item.hadRecentInput) {
                agyLayoutShifts.count++;
                agyLayoutShifts.total += item.value;
              }
            }).observe({ type: 'layout-shift', buffered: true });
          }` });
      const { width, height, mobile, motion, scheme } = viewport;
      await send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
      await send('Emulation.setEmulatedMedia', { features: [
        { name: 'prefers-reduced-motion', value: motion }, { name: 'prefers-color-scheme', value: scheme },
      ] });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
      const url = origin + '/' + input.entry;
      const viewStart = performance.now();
      const navigation = await send('Page.navigate', { url });
      if (navigation.errorText) throw new Error('The local entry could not be rendered.');
      await loaded(send, url, signal);
      const navigationMs = performance.now() - viewStart;
      const diagnosticsStart = performance.now();
      const { executionContextId } = await send('Page.createIsolatedWorld', { frameId: navigation.frameId,
        worldName: 'agy-core-diagnostics' });
      const local = (fn, ...values) =>
        evaluate(send, '(' + fn.toString() + ')(...' + JSON.stringify(values) + ')', executionContextId);
      const ready = await evaluate(send, `Promise.race([document.fonts.ready.then(() => true),
        new Promise(resolve => setTimeout(() => resolve(false), 750))])`, executionContextId, true);
      const interaction = [];
      for (const step of input.interaction) {
        interaction.push({ ...step, passed: await perform(send, local, step) });
      }
      await evaluate(send, 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
        executionContextId, true);
      const measured = await local(layout, input.measures);
      const layoutShifts = await evaluate(send, 'globalThis.agyLayoutShifts ?? { supported: false }', executionContextId);
      const diagnosticMs = performance.now() - diagnosticsStart;
      let screenshot = null;
      let screenshotMs = null;
      if (input.screenshots) {
        const time = performance.now();
        // Stabilize common CSS motion for screenshots after testing the configured motion preference.
        await send('DOM.enable');
        await send('CSS.enable');
        const { styleSheetId } = await send('CSS.createStyleSheet', { frameId: navigation.frameId });
        await send('CSS.setStyleSheetText', { styleSheetId, text:
          '*, *::before, *::after { animation-play-state: paused !important; ' +
          'animation-delay: 0s !important; transition-duration: 0s !important; caret-color: transparent !important; }' });
        await evaluate(send, `document.getAnimations().slice(0, 128).forEach(animation => {
          if (typeof CSSTransition !== 'undefined' && animation instanceof CSSTransition) return;
          try { animation.pause(); animation.currentTime = 0; } catch {}
        })`, executionContextId);
        const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true,
          captureBeyondViewport: false, ...(input.crop ? { clip: { ...input.crop, scale: 1 } } : {}) });
        screenshot = save(i, Buffer.from(shot.data, 'base64'));
        screenshotMs = performance.now() - time;
      }
      views.push({ viewport, ...measured, counts, layoutShifts, fontReady: ready, interaction, screenshot, navigationMs, diagnosticMs, screenshotMs });
      await pipe.call('Target.disposeBrowserContext', { browserContextId });
      pipe.event = null;
    }
    return { browser: version.product, startupMs, views, execution: { executable: bwrap, args },
      isolation: { transport: 'pipe', network: 'private namespace', chromium: 'PID, network and Seccomp-BPF attested' } };
  } catch (error) {
    const drain = ['cdp-command-pipe', 'cdp-response-pipe', 'cdp-eof', 'launcher-spawn'].includes(error.code);
    await launcher.stop(drain);
    const diagnostics = launcher.diagnose(phase, error);
    throw Object.assign(new Error(diagnostics.message), { diagnostics });
  } finally {
    clearTimeout(timeout);
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await launcher.stop(false);
  }
}
