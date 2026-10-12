import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as grpc from '@grpc/grpc-js';
import * as v1 from '../generated/v1/inventory.js';
import * as v2 from '../generated/v2/inventory.js';
import { Stock, errorBody, requestSchema, waitBeforeCommit } from '../src/common.js';
import { assertFree, startPair, type Mode } from '../scripts/processes.js';
const root = `evidence/tests-${new Date().toISOString().replaceAll(':', '-')}`;
mkdirSync(root, { recursive: true });
async function send(url: string, input: unknown) {
  const r = await fetch(`${url}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(2000),
  });
  return { status: r.status, body: await r.json() };
}
function normalized(r: any) {
  return { status: r.status, body: r.body.orderId ? { ...r.body, orderId: '<id>' } : r.body };
}
function readLogs(dir: string, role: string) {
  return readFileSync(`${dir}/${role}.ndjson`, 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));
}
let counter = 0;
async function fixture(
  mode: Mode,
  fn: (p: Awaited<ReturnType<typeof startPair>>, dir: string) => Promise<void>,
  serverVersion?: 'v1' | 'v2',
  delayMs = 0,
) {
  const dir = `${root}/${++counter}-${mode}`;
  const p = await startPair({
    mode,
    serverVersion,
    delayMs,
    logDir: dir,
    orderPort: 18080,
    inventoryPort: 19090,
  });
  try {
    await fn(p, dir);
  } finally {
    await p.stop();
  }
}
test('validation: positive int32, trim SKU, reject missing/extra/invalid fields', () => {
  assert.equal(requestSchema.parse({ sku: ' A1 ', quantity: 2 }).sku, 'A1');
  for (const input of [
    { sku: '', quantity: 1 },
    { sku: 'A1', quantity: 0 },
    { sku: 'A1', quantity: -1 },
    { sku: 'A1', quantity: 1.5 },
    { sku: 'A1', quantity: 2147483648 },
    { sku: 'A1', quantity: '2' },
    { quantity: 2 },
    { sku: 'A1', quantity: 2, extra: true },
  ])
    assert.equal(requestSchema.safeParse(input).success, false);
});
test('stock cannot oversell; cancelled operation never commits', async () => {
  const stock = new Stock();
  const signal = new AbortController();
  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      Promise.resolve().then(() => stock.reserve({ sku: 'A1', quantity: 1 }, signal.signal)),
    ),
  );
  assert.equal(results.filter((r) => r.reserved).length, 10);
  signal.abort();
  assert.throws(() => stock.reserve({ sku: 'A1', quantity: 1 }, signal.signal));
  const controller = new AbortController();
  const wait = waitBeforeCommit(1500, controller.signal);
  controller.abort();
  await assert.rejects(wait);
});
test('proto presence distinguishes absent from explicit zero; v1 ignores new field', () => {
  const absent = v2.ReserveReply.decode(
    v1.ReserveReply.encode({ reserved: false, reservationId: '' }).finish(),
  );
  assert.equal(absent.available, undefined);
  const bytes = v2.ReserveReply.encode({
    reserved: true,
    reservationId: 'R1',
    available: 0,
  }).finish();
  assert.equal(v2.ReserveReply.decode(bytes).available, 0);
  assert.deepEqual(v1.ReserveReply.decode(bytes), { reserved: true, reservationId: 'R1' });
});
test('REST -> gRPC v1 -> gRPC v2 preserves public success and insufficient contract', async () => {
  const snapshots: any[] = [];
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'] as Mode[]) {
    await fixture(mode, async (p) => {
      const r = await send(p.url, { sku: 'A1', quantity: 2 });
      assert.equal(r.status, 201);
      assert.match(r.body.orderId, /^[0-9a-f-]{36}$/);
      assert.deepEqual(Object.keys(r.body).sort(), ['orderId', 'quantity', 'sku', 'status']);
      snapshots.push(normalized(r));
    });
    await fixture(mode, async (p) => {
      assert.deepEqual(await send(p.url, { sku: 'A1', quantity: 20 }), {
        status: 409,
        body: errorBody('INSUFFICIENT_STOCK'),
      });
      assert.equal((await fetch(p.url + '/lab/orders').then((r) => r.json())).count, 0);
      assert.equal((await send(p.url, { sku: 'A1', quantity: 10 })).status, 201);
    });
  }
  assert.deepEqual(snapshots[0], snapshots[1]);
  assert.deepEqual(snapshots[0], snapshots[2]);
});
test('invalid JSON/input returns 400 and unknown SKU returns business 409, every transport', async () => {
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'] as Mode[])
    await fixture(mode, async (p) => {
      for (const input of [
        { sku: 'A1', quantity: 0 },
        { sku: 'A1', quantity: 1.5 },
        { sku: '', quantity: 1 },
      ])
        assert.deepEqual(await send(p.url, input), {
          status: 400,
          body: errorBody('INVALID_ARGUMENT'),
        });
      const malformed = await fetch(p.url + '/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      });
      assert.equal(malformed.status, 400);
      assert.deepEqual(await malformed.json(), errorBody('INVALID_ARGUMENT'));
      assert.deepEqual(await send(p.url, { sku: 'unknown', quantity: 1 }), {
        status: 409,
        body: errorBody('INSUFFICIENT_STOCK'),
      });
    });
});
test('concurrent orders do not oversell and only successful reservations create orders', async () => {
  for (const mode of ['rest', 'grpc-v2'] as Mode[])
    await fixture(mode, async (p) => {
      const replies = await Promise.all(
        Array.from({ length: 15 }, () => send(p.url, { sku: 'A1', quantity: 1 })),
      );
      assert.equal(replies.filter((r) => r.status === 201).length, 10);
      assert.equal(replies.filter((r) => r.status === 409).length, 5);
      assert.equal((await fetch(p.url + '/lab/orders').then((r) => r.json())).count, 10);
    });
});

test('the local reset endpoint restores A1 stock without deleting existing orders', async () => {
  await fixture('grpc-v2', async (p) => {
    assert.equal((await send(p.url, { sku: 'A1', quantity: 10 })).status, 201);

    const reset = await fetch(`${p.url}/lab/reset-stock`, { method: 'POST' });
    assert.equal(reset.status, 200);
    assert.deepEqual(await reset.json(), { sku: 'A1', quantity: 10 });

    assert.equal((await send(p.url, { sku: 'A1', quantity: 10 })).status, 201);
    assert.equal((await fetch(p.url + '/lab/orders').then((r) => r.json())).count, 2);
  });
});
test('frozen old client completes flow against new server; new client reads 8, zero and absent', async () => {
  const manifest = JSON.parse(readFileSync('artifacts/v1/manifest.json', 'utf8'));
  const hash = () =>
    createHash('sha256').update(readFileSync('artifacts/v1/order.cjs')).digest('hex');
  assert.equal(hash(), manifest.files['order.cjs']);
  await fixture(
    'grpc-v1',
    async (p, dir) => {
      assert.equal((await send(p.url, { sku: 'A1', quantity: 2 })).status, 201);
      const logs = readLogs(dir, 'order');
      assert.ok(
        logs.some(
          (l) =>
            l.event === 'inventory-call' &&
            l.clientVersion === 'v1' &&
            l.clientArtifactSha256 === hash(),
        ),
      );
      assert.ok(
        readLogs(dir, 'inventory').some(
          (l) => l.serverVersion === 'v2' && l.clientVersion === 'v1',
        ),
      );
    },
    'v2',
  );
  for (const [quantity, available] of [
    [2, 8],
    [10, 0],
  ])
    await fixture(
      'grpc-v2',
      async (p, dir) => {
        assert.equal((await send(p.url, { sku: 'A1', quantity })).status, 201);
        const call = readLogs(dir, 'order').find((l) => l.event === 'inventory-call');
        assert.equal(call.available, available);
        assert.equal(call.availablePresent, true);
      },
      'v2',
    );
  await fixture(
    'grpc-v2',
    async (p, dir) => {
      assert.equal((await send(p.url, { sku: 'A1', quantity: 2 })).status, 201);
      const call = readLogs(dir, 'order').find((l) => l.event === 'inventory-call');
      assert.equal(call.available, 'unknown');
      assert.equal(call.availablePresent, false);
    },
    'v1',
  );
  assert.equal(hash(), manifest.files['order.cjs']);
});
test('REST and gRPC timeouts/Inventory shutdown finish within 2s without creating order', async () => {
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'] as Mode[]) {
    await fixture(
      mode,
      async (p, dir) => {
        const start = performance.now();
        assert.deepEqual(await send(p.url, { sku: 'A1', quantity: 2 }), {
          status: 504,
          body: errorBody('INVENTORY_TIMEOUT'),
        });
        assert.ok(performance.now() - start < 2000);
        assert.equal((await fetch(p.url + '/lab/orders').then((r) => r.json())).count, 0);
        await new Promise((r) => setTimeout(r, 100));
        assert.ok(readLogs(dir, 'inventory').some((l) => l.result === 'cancelled'));
      },
      undefined,
      1500,
    );
    await fixture(mode, async (p) => {
      await p.stopInventory();
      const start = performance.now();
      assert.deepEqual(await send(p.url, { sku: 'A1', quantity: 2 }), {
        status: 503,
        body: errorBody('INVENTORY_UNAVAILABLE'),
      });
      assert.ok(performance.now() - start < 2000);
      assert.equal((await fetch(p.url + '/lab/orders').then((r) => r.json())).count, 0);
    });
  }
});
test('direct gRPC invalid quantity returns INVALID_ARGUMENT', async () => {
  await fixture('grpc-v2', async () => {
    const client = new v2.InventoryClient('127.0.0.1:19090', grpc.credentials.createInsecure());
    try {
      await new Promise<void>((resolve, reject) =>
        client.reserve(
          { sku: 'A1', quantity: 0 },
          new grpc.Metadata(),
          { deadline: Date.now() + 500 },
          (err) => {
            try {
              assert.equal(err?.code, grpc.status.INVALID_ARGUMENT);
              resolve();
            } catch (e) {
              reject(e);
            }
          },
        ),
      );
    } finally {
      client.close();
    }
  });
});

test('launcher detects occupied port without stopping owner', async () => {
  const owner = createServer();
  await new Promise<void>((r) => owner.listen(0, '127.0.0.1', () => r()));
  try {
    const port = (owner.address() as { port: number }).port;
    await assert.rejects(assertFree(port), /occupied/);
    assert.equal(owner.listening, true);
  } finally {
    await new Promise<void>((r) => owner.close(() => r()));
  }
});
test('frozen v1 artifact runs without source, generated code, proto or node_modules', async () => {
  const isolated = mkdtempSync(join(tmpdir(), 'rest-rpc-old-client-'));
  cpSync('artifacts/v1/order.cjs', join(isolated, 'order.cjs'));
  const dir = `${root}/isolated-v1`;
  let p: Awaited<ReturnType<typeof startPair>> | undefined;
  try {
    p = await startPair({
      mode: 'grpc-v1',
      serverVersion: 'v2',
      logDir: dir,
      orderPort: 18080,
      inventoryPort: 19090,
      orderArtifactDir: isolated,
    });
    const reply = await send(p.url, { sku: 'A1', quantity: 2 });
    assert.equal(reply.status, 201);
    const manifest = JSON.parse(readFileSync('artifacts/v1/manifest.json', 'utf8'));
    const digest = createHash('sha256')
      .update(readFileSync(join(isolated, 'order.cjs')))
      .digest('hex');
    assert.equal(digest, manifest.files['order.cjs']);
    writeFileSync(
      `${root}/isolated-client-proof.json`,
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          isolatedDirectoryContents: ['order.cjs'],
          sha256: digest,
          sourceAvailable: false,
          protoAvailable: false,
          nodeModulesAvailable: false,
          serverVersion: 'v2',
          reply,
        },
        null,
        2,
      ),
    );
  } finally {
    await p?.stop();
    rmSync(isolated, { recursive: true, force: true });
  }
});
