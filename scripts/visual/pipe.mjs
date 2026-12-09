import { maxFrame } from './request.mjs';

export class Pipe {
  constructor(input, output, signal) {
    this.input = input;
    this.signal = signal;
    this.waiting = new Map();
    this.next = 0;
    let parts = [];
    let length = 0;
    const abort = () => this.close('Browser execution cancelled or timed out.');
    signal.addEventListener('abort', abort, { once: true });
    input.on('error', () => this.close('Browser command pipe unavailable (inherited descriptor 3).', 'cdp-command-pipe'));
    output.on('error', () => this.close('Browser response pipe unavailable (inherited descriptor 4).', 'cdp-response-pipe'));
    output.on('end', () => this.close('Chrome closed its DevTools response pipe before completing the command.', 'cdp-eof'));
    output.on('data', chunk => {
      if (this.error) return;
      for (let start = 0; start < chunk.length;) {
        const end = chunk.indexOf(0, start);
        const part = chunk.subarray(start, end === -1 ? chunk.length : end);
        length += part.length;
        if (length > maxFrame) return this.close('Browser response byte limit reached.');
        parts.push(part);
        if (end === -1) break;
        let message;
        try { message = JSON.parse(Buffer.concat(parts, length).toString('utf8')); }
        catch { return this.close('Invalid browser protocol response.'); }
        parts = [];
        length = 0;
        start = end + 1;
        this.receive(message);
        if (this.error) break;
      }
    });
  }

  receive(message) {
    if (!message || typeof message !== 'object') return this.close('Invalid browser protocol message.');
    if (!message.id) {
      this.event?.(message);
      return;
    }
    const pending = this.waiting.get(message.id);
    if (!pending) return;
    this.waiting.delete(message.id);
    if (!message.error) return pending.resolve(message.result);
    const transient = pending.method === 'Runtime.evaluate' && message.error.code === -32000 &&
      ['Cannot find context with specified id', 'Execution context was destroyed.'].includes(message.error.message);
    pending.reject(Object.assign(new Error('Chrome rejected ' + pending.method + '.'), {
      code: transient ? 'cdp-context-transition' : 'cdp-rejected',
    }));
  }

  close(reason, code) {
    this.error ??= Object.assign(new Error(reason), { code });
    for (const { reject } of this.waiting.values()) reject(this.error);
    this.waiting.clear();
  }

  call(method, params = {}, sessionId) {
    if (this.error || this.signal.aborted) return Promise.reject(this.error ?? new Error('Browser execution cancelled.'));
    if (this.waiting.size >= 32) return Promise.reject(new Error('Browser protocol queue limit reached.'));
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      this.waiting.set(id, { method, resolve, reject });
      this.input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
}
