import { writeFileSync } from 'node:fs';
import { canonicalRoot, withRepository } from './repository.mjs';
import { capture, compare } from './visual/report.mjs';

const usage = 'Usage: visual.mjs capture|compare --root /absolute/project --request JSON';
try {
  const [action, rootFlag, root, requestFlag, encoded, ...extra] = process.argv.slice(2);
  if (action === '--help' && !rootFlag) writeFileSync(1, usage + '\n');
  else {
    if (!['capture', 'compare'].includes(action) || rootFlag !== '--root' || requestFlag !== '--request' ||
        !root || !encoded || extra.length || Buffer.byteLength(encoded) > 12000) throw new Error(usage);
    let input;
    try { input = JSON.parse(encoded); }
    catch { throw new Error('Invalid visual request JSON.'); }
    const result = await withRepository(canonicalRoot(root), repo =>
      action === 'capture' ? capture(repo, input) : compare(repo, input), 'visual');
    writeFileSync(1, JSON.stringify(result) + '\n');
    if (result.status === 'blocked') process.exitCode = 2;
  }
} catch (error) {
  writeFileSync(2, 'Visual unavailable: ' + (error.code ?? error.message) + '\n');
  process.exitCode = 1;
}
