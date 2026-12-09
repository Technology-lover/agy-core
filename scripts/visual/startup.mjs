import { readFileSync } from 'node:fs';

const maxStderr = 8192;
const startupCauses = [
  [/^bwrap:.*(?:no permissions to creat|creating new namespace|cannot create new .*namespace|failed to (?:create|unshare).*namespace|nesting depth)/im,
    'bubblewrap-namespace', 'Bubblewrap could not create the required namespaces. Check the host or outer sandbox namespace policy.'],
  [/^bwrap:.*(?:loopback|RTM_NEWADDR|RTM_NEWLINK)/im,
    'bubblewrap-loopback', 'Bubblewrap could not initialize loopback in its private network namespace. Check host namespace policy.'],
  [/^bwrap:.*(?:unknown option|unrecognized option)/im,
    'bubblewrap-version', 'The installed Bubblewrap does not support a required launcher option.'],
  [/^bwrap:.*(?:bind-mount|mount |read-only file system|setting uid|setting gid|uid_map|gid_map|creating directory)/im,
    'bubblewrap-setup', 'Bubblewrap could not set up its isolated filesystem or user mapping.'],
  [/^prlimit:.*failed to execute.*(?:no such file|permission denied)|error while loading shared libraries/im,
    'chrome-runtime', 'The browser executable, ELF loader, or a required shared library is unavailable inside the isolated runtime.'],
  [/^prlimit:.*(?:setrlimit|failed to (?:set|modify)|invalid resource)/im,
    'resource-limits', 'prlimit could not apply the required browser resource limits.'],
  [/(?:no usable sandbox|SUID sandbox helper binary|failed to move to new namespace|namespace sandbox.*(?:failed|denied))/i,
    'chrome-sandbox', 'Chrome could not initialize its own sandbox inside Bubblewrap. Check the packaged browser and host nested namespace policy.'],
  [/(?:remote debugging pipe file descriptors are not open|remote debugging requires a non-default data directory)/i,
    'chrome-devtools-pipe', 'Chrome rejected the inherited DevTools pipes or the debugging profile.'],
  [/(?:chrome_crashpad_handler:.*(?:database|required)|failed to launch crashpad|cannot create.*user data directory|failed to create.*ProcessSingleton)/i,
    'chrome-profile', 'Chrome could not initialize its temporary profile or crash handler.'],
];

export function classifyStderr(stderr) {
  const match = startupCauses.find(([pattern]) => pattern.test(stderr));
  if (match) return { code: match[1], message: match[2] };
  return null;
}

// These are fixed kernel switches or process-state bits, never arbitrary file contents.
function policyBit(path, pattern) {
  try { return Number(readFileSync(path, 'utf8').match(pattern)?.[1] ?? NaN); }
  catch { return NaN; }
}

function policy() {
  const values = {
    unprivilegedUsernsClone: policyBit('/proc/sys/kernel/unprivileged_userns_clone', /^([01])\s*$/),
    appArmorRestrictsUserns: policyBit('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', /^([01])\s*$/),
    seccompMode: policyBit('/proc/self/status', /^Seccomp:\s*([012])$/m),
    noNewPrivileges: policyBit('/proc/self/status', /^NoNewPrivs:\s*([01])$/m),
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => Number.isFinite(value)));
}

function waitFor(promise, milliseconds) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, milliseconds);
    promise.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export function observeLauncher(child) {
  let stderr = '';
  let status = '';
  let sampling = true;
  let spawnCode;
  let ended = false;
  let killedForCleanup = false;
  const { stderr: errorStream, stdio } = child;
  errorStream.on('data', chunk => {
    if (sampling && stderr.length < maxStderr) stderr += chunk.toString('utf8').slice(0, maxStderr - stderr.length);
  });
  stdio[5].on('data', chunk => {
    if (status.length < 4096) status += chunk.toString('utf8').slice(0, 4096 - status.length);
  });
  errorStream.on('error', () => {});
  stdio[5].on('error', () => {});
  child.once('error', error => { spawnCode = /^[A-Z0-9_]{1,24}$/.test(error.code ?? '') ? error.code : 'unknown'; });
  const closed = new Promise(resolve => child.once('close', () => {
    ended = true;
    resolve();
  }));
  let stopping;

  return {
    stopSampling() { sampling = false; },
    stop(drain) {
      stopping ??= (async () => {
        if (drain) await waitFor(closed, 250);
        if (!ended && child.exitCode === null && child.signalCode === null) {
          killedForCleanup = child.kill('SIGKILL');
        }
        await waitFor(closed, 250);
        for (const stream of stdio) stream?.destroy();
        await waitFor(closed, 100);
      })();
      return stopping;
    },
    diagnose(phase, error) {
      const known = classifyStderr(stderr);
      const progress = {};
      for (const line of status.split('\n')) {
        try {
          const entry = JSON.parse(line);
          if (Number.isSafeInteger(entry?.['child-pid']) && entry['child-pid'] > 0) progress.namespaceChild = true;
          if (Number.isSafeInteger(entry?.['exit-code'])) progress.programExitCode = entry['exit-code'];
        } catch { /* Partial or invalid launcher status is not evidence. */ }
      }
      const code = known?.code ?? (spawnCode ? 'launcher-spawn' : error.code ?? 'browser-failure');
      return {
        phase, code, message: known?.message ?? (spawnCode ?
          'The process sandbox could not start the trusted Bubblewrap executable.' :
          /^E[A-Z0-9_]+$/.test(code) ? 'Local browser operation failed (' + code + ').' : error.message),
        launcher: { pid: child.pid ?? null, exitCode: child.exitCode, signal: child.signalCode,
          killedForCleanup, closed: ended, ...progress, ...(spawnCode ? { spawnCode } : {}) },
        stderr: { captured: stderr.length > 0, matched: Boolean(known), capped: stderr.length >= maxStderr },
        hostPolicy: policy(),
      };
    },
  };
}
