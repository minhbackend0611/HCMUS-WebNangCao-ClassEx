import { mkdirSync, writeFileSync } from 'node:fs';
import { startPair } from './processes.js';
const root = `evidence/baseline-${new Date().toISOString().replaceAll(':', '-')}`;
mkdirSync(root, { recursive: true });
const results = [];
for (const mode of ['rest', 'grpc-v1'] as const) {
  for (const [name, quantity] of [
    ['success', 2],
    ['insufficient', 20],
  ] as const) {
    const p = await startPair({
      mode,
      logDir: `${root}/${mode}-${name}`,
      orderPort: 18080,
      inventoryPort: 19090,
    });
    try {
      const r = await fetch(p.url + '/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sku: 'A1', quantity }),
        signal: AbortSignal.timeout(2000),
      });
      const result = {
        timestamp: new Date().toISOString(),
        mode,
        case: name,
        status: r.status,
        body: await r.json(),
      };
      results.push(result);
      console.log(result);
    } finally {
      await p.stop();
    }
  }
}
writeFileSync(`${root}/snapshots.json`, JSON.stringify(results, null, 2));
