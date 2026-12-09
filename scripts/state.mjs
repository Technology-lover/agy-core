import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, mkdirSync, openSync,
  readSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, relative, resolve } from 'node:path';
import { dirFlags, storageUnavailable } from './repository.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');
const stateVersion = 1;
const MAX_STATE = { cache: 12 * 1024 * 1024, memory: 192 * 1024, quality: 2 * 1024 * 1024, tasks: 256 * 1024 };

function inside(parent, target) {
  const path = relative(parent, target);
  return path === '' || (!path.startsWith('../') && path !== '..' && !isAbsolute(path));
}

export function withState(root, identity, run, readOnly = false) {
  const base = process.env.XDG_STATE_HOME || resolve(homedir(), '.local/state');
  if (!isAbsolute(base)) throw new Error('XDG_STATE_HOME must be absolute.');
  const project = digest(root + '\0' + identity);
  const target = resolve(base, 'agy-core', project);
  if (inside(root, target) || inside(target, root)) {
    throw new Error('Project state must be outside the approved repository.');
  }
  let fd = openSync('/', dirFlags);
  try {
    const pieces = target.slice(1).split('/');
    for (const [index, part] of pieces.entries()) {
      const path = '/proc/self/fd/' + fd + '/' + part;
      let child;
      try {
        child = openSync(path, dirFlags);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (readOnly) return run(null);
        try { mkdirSync(path, 0o700); } catch (failure) { if (failure.code !== 'EEXIST') throw failure; }
        child = openSync(path, dirFlags);
      }
      closeSync(fd);
      fd = child;
      const stat = fstatSync(fd);
      if (index >= pieces.length - 2 && (stat.uid !== process.getuid() || stat.mode & 0o077)) {
        throw new Error('AGY-Core state directories must be private and owned by the current user.');
      }
    }
    return run(new State(fd, project));
  } finally {
    closeSync(fd);
  }
}

class State {
  constructor(fd, project) {
    this.fd = fd;
    this.project = project;
  }

  path(name) {
    return '/proc/self/fd/' + this.fd + '/' + name;
  }

  get(kind) {
    let inode;
    let fd;
    try {
      inode = openSync(this.path(kind + '.json'), 0x200000 | constants.O_NOFOLLOW);
      const stat = fstatSync(inode);
      if (!stat.isFile() || stat.uid !== process.getuid() || stat.nlink !== 1 ||
          stat.mode & 0o077 || stat.size > MAX_STATE[kind]) {
        throw Object.assign(new Error('Unsafe project state file.'), { unsafeState: true });
      }
      fd = openSync('/proc/self/fd/' + inode, constants.O_NONBLOCK | constants.O_RDONLY);
      const buffer = Buffer.alloc(stat.size + 1);
      let length = 0;
      while (length < buffer.length) {
        const count = readSync(fd, buffer, length, buffer.length - length, null);
        if (!count) break;
        length += count;
      }
      if (length !== stat.size) throw new Error('State changed while being read.');
      const text = buffer.subarray(0, length);
      const envelope = JSON.parse(text.toString('utf8'));
      if (envelope.version !== stateVersion || envelope.project !== this.project ||
          typeof envelope.payload !== 'string' || digest(envelope.payload) !== envelope.checksum) {
        throw new Error('State version, project or checksum mismatch.');
      }
      return JSON.parse(envelope.payload);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      if (error.unsafeState || storageUnavailable(error)) throw error;
      if (kind === 'quality' || kind === 'tasks') throw new Error('Project ' + kind + ' state is unreadable or corrupt.');
      throw new Error(kind === 'cache' ? 'Cache is unreadable or corrupt.' :
        'Memory is unreadable or corrupt. Preserve the file before clearing it.');
    } finally {
      if (fd !== undefined) closeSync(fd);
      if (inode !== undefined) closeSync(inode);
    }
  }

  put(kind, value) {
    const payload = JSON.stringify(value);
    const text = JSON.stringify({ version: stateVersion, project: this.project,
      checksum: digest(payload), payload });
    if (Buffer.byteLength(text) > MAX_STATE[kind]) throw new Error('Project ' + kind + ' byte limit exceeded.');
    // Only a holder of this kind's lock writes its temporary snapshot.
    this.clear(kind, '.tmp');
    const temporary = this.path(kind + '.tmp');
    const fd = openSync(temporary, 'wx', 0o600);
    let renamed = false;
    try {
      // Unlink a target symlink atomically via rename rather than following it.
      writeFileSync(fd, text);
      fsyncSync(fd);
      renameSync(temporary, this.path(kind + '.json'));
      renamed = true;
      fsyncSync(this.fd);
      return Buffer.byteLength(text);
    } finally {
      closeSync(fd);
      if (!renamed) unlinkSync(temporary);
    }
  }

  locked(kind, run) {
    const path = this.path(kind + '.lock');
    let fd;
    try {
      fd = openSync(path, 'wx', 0o600);
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('Project ' + kind + ' is locked by another operation.');
      throw error;
    }
    try {
      writeFileSync(fd, String(process.pid) + '\n');
      return run();
    } finally {
      closeSync(fd);
      unlinkSync(path);
    }
  }

  clear(kind, suffix = '.json') {
    try { unlinkSync(this.path(kind + suffix)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
