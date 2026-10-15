import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root, setup } from './runtime.js';
const keys = await setup();
const sensitive = [keys.hmac, keys.jwtPrivate, ...Object.values(keys.privateKeys)];
const failures: string[] = [];
async function scan(dir: string) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (['node_modules', '.local', '.git'].includes(e.name) || e.name.startsWith('Bài tập Block 4'))
      continue;
    const file = resolve(dir, e.name);
    if (e.isDirectory()) {
      await scan(file);
      continue;
    }
    if (!/\.(ts|js|json|md|html|ndjson|env)$/.test(e.name)) continue;
    const text = await readFile(file, 'utf8');
    if (
      sensitive.some((s) => text.includes(s) || text.includes(JSON.stringify(s).slice(1, -1))) ||
      /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{16,}/.test(text) ||
      /refresh_token=[A-Za-z0-9_-]{43}(?:;|$)/m.test(text)
    )
      failures.push(file);
  }
}
await scan(root);
if (failures.length) {
  console.error('Secret scan FAIL (paths only):', failures);
  process.exitCode = 1;
} else
  console.log(
    'Secret scan PASS: source and evidence contain no generated private keys, HMAC secret or full tokens.',
  );
