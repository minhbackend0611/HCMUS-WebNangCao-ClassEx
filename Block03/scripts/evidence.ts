import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { startPair, type Mode } from './processes.js';
import { errorBody } from '../src/common.js';
const root = `evidence/run-${new Date().toISOString().replaceAll(':', '-')}`;
mkdirSync(root, { recursive: true });
const write = (path: string, value: unknown) =>
  writeFileSync(`${root}/${path}`, JSON.stringify(value, null, 2));
const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const manifest1 = JSON.parse(readFileSync('artifacts/v1/manifest.json', 'utf8'));
const manifest2 = JSON.parse(readFileSync('artifacts/v2/manifest.json', 'utf8'));
const hashesBefore = Object.fromEntries(
  Object.keys(manifest1.files).map((file) => [file, hash(`artifacts/v1/${file}`)]),
);
for (const [file, digest] of Object.entries(hashesBefore))
  if (digest !== manifest1.files[file]) throw new Error(`Frozen v1 artifact changed: ${file}`);
cpSync('artifacts/v1/manifest.json', `${root}/v1-build-manifest.json`);
cpSync('artifacts/v2/manifest.json', `${root}/v2-build-manifest.json`);
cpSync('evidence/codegen', `${root}/codegen`, { recursive: true });
const diff = spawnSync('diff', ['-u', 'proto/v1/inventory.proto', 'proto/v2/inventory.proto'], {
  encoding: 'utf8',
});
writeFileSync(`${root}/proto.diff`, diff.stdout);
if (diff.status !== 1) throw new Error('Expected additive proto diff');
const rows: any[] = [];
const checks: { name: string; passed: boolean; details: unknown }[] = [];
function check(name: string, passed: boolean, details: unknown) {
  checks.push({ name, passed, details });
  write('checks.json', checks);
}
function logs(dir: string, role: string) {
  try {
    return readFileSync(`${dir}/${role}.ndjson`, 'utf8')
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s));
  } catch {
    return [];
  }
}
function normalize(r: any) {
  return { status: r.status, body: r.body.orderId ? { ...r.body, orderId: '<id>' } : r.body };
}
let sequence = 0;
async function run(opts: {
  mode: Mode;
  name: string;
  quantity: number;
  serverVersion?: 'v1' | 'v2';
  delayMs?: number;
  stopInventory?: boolean;
  warmup?: boolean;
  sample?: number;
}) {
  const id = `${String(++sequence).padStart(3, '0')}-${opts.mode}-${opts.name}`;
  const dir = `${root}/${id}`;
  const pair = await startPair({
    mode: opts.mode,
    serverVersion: opts.serverVersion,
    delayMs: opts.delayMs,
    logDir: dir,
    orderPort: 18080,
    inventoryPort: 19090,
  });
  try {
    if (opts.warmup) {
      const warmId = `warmup-${randomUUID()}`;
      const w = await fetch(pair.url + '/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-request-id': warmId },
        body: JSON.stringify({ sku: 'warmup-unknown', quantity: 1 }),
        signal: AbortSignal.timeout(2000),
      });
      writeFileSync(
        `${dir}/warmup.json`,
        JSON.stringify(
          {
            timestamp: new Date().toISOString(),
            requestId: warmId,
            status: w.status,
            body: await w.json(),
            excludedFromMeasurement: true,
          },
          null,
          2,
        ),
      );
    }
    if (opts.stopInventory) await pair.stopInventory();
    const requestId = randomUUID();
    const timestamp = new Date().toISOString();
    const started = performance.now();
    let status: number | null = null;
    let body: any = null;
    let failure: string | null = null;
    try {
      const r = await fetch(pair.url + '/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-request-id': requestId },
        body: JSON.stringify({ sku: 'A1', quantity: opts.quantity }),
        signal: AbortSignal.timeout(2000),
      });
      status = r.status;
      body = await r.json();
    } catch (err) {
      failure = String(err);
    }
    const durationMs = performance.now() - started;
    const orderCount = await fetch(pair.url + '/lab/orders')
      .then((r) => r.json())
      .then((b) => b.count);
    await sleep(75); // Let server cancellation and correlated log rows flush.
    const orderLog = logs(dir, 'order').filter((l) => l.requestId === requestId);
    const inventoryLog = logs(dir, 'inventory').filter((l) => l.requestId === requestId);
    const call = orderLog.find((l) => l.event === 'inventory-call');
    const serverCall = inventoryLog.find((l) => l.operation === 'Reserve');
    const row = {
      id,
      timestamp,
      completedAt: new Date().toISOString(),
      ...opts,
      serverVersion:
        opts.mode === 'rest'
          ? 'rest'
          : (opts.serverVersion ?? (opts.mode === 'grpc-v1' ? 'v1' : 'v2')),
      requestId,
      status,
      body,
      failure,
      durationMs,
      orderCount,
      internalCall: call ?? null,
      inventoryCall: serverCall ?? null,
      logDirectory: id,
    };
    rows.push(row);
    write('raw.json', rows);
    writeFileSync(`${dir}/snapshot.json`, JSON.stringify(row, null, 2));
    console.log(`${id}: HTTP ${status} ${durationMs.toFixed(1)}ms`);
    return row;
  } finally {
    await pair.stop();
  }
}
try {
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'] as Mode[]) {
    for (const [name, quantity, expected] of [
      ['success', 2, 201],
      ['insufficient', 20, 409],
    ] as const) {
      for (let sample = 1; sample <= 5; sample++) {
        const r = await run({ mode, name, quantity, sample, warmup: true });
        check(
          `${r.id}: status/business`,
          r.status === expected && r.orderCount === (expected === 201 ? 1 : 0),
          normalize(r),
        );
        check(
          `${r.id}: transport and correlation`,
          r.internalCall?.transport === (mode === 'rest' ? 'rest' : 'grpc') &&
            r.inventoryCall?.requestId === r.requestId &&
            r.internalCall?.clientVersion ===
              (mode === 'rest' ? 'rest' : mode === 'grpc-v1' ? 'v1' : 'v2'),
          { order: r.internalCall?.transport, inventory: r.inventoryCall?.transport },
        );
      }
    }
  }
  for (const name of ['success', 'insufficient']) {
    const baseline = rows.find((r) => r.mode === 'rest' && r.name === name);
    for (const r of rows.filter((r) => r.name === name))
      check(
        `${r.id}: external snapshot equals baseline`,
        JSON.stringify(normalize(r)) === JSON.stringify(normalize(baseline)),
        { baseline: normalize(baseline), actual: normalize(r) },
      );
  }
  const old = await run({
    mode: 'grpc-v1',
    serverVersion: 'v2',
    name: 'old-client-new-server',
    quantity: 2,
  });
  check(
    'frozen v1 -> v2 business compatibility',
    old.status === 201 &&
      old.orderCount === 1 &&
      old.internalCall?.clientVersion === 'v1' &&
      old.inventoryCall?.serverVersion === 'v2' &&
      old.inventoryCall?.clientArtifactSha256 === manifest1.files['order.cjs'],
    old,
  );
  for (const [quantity, available] of [
    [2, 8],
    [10, 0],
  ]) {
    const r = await run({
      mode: 'grpc-v2',
      serverVersion: 'v2',
      name: `available-${available}`,
      quantity,
    });
    check(
      `new client reads available=${available}`,
      r.status === 201 &&
        r.internalCall?.availablePresent === true &&
        r.internalCall?.available === available,
      r.internalCall,
    );
  }
  const absent = await run({
    mode: 'grpc-v2',
    serverVersion: 'v1',
    name: 'field-absent',
    quantity: 2,
  });
  check(
    'v2 -> v1 field absent is unknown',
    absent.status === 201 &&
      absent.internalCall?.availablePresent === false &&
      absent.internalCall?.available === 'unknown',
    absent.internalCall,
  );
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'] as Mode[]) {
    const slow = await run({ mode, name: 'slow', quantity: 2, delayMs: 1500 });
    check(
      `${mode}: slow bounded 504`,
      slow.status === 504 &&
        slow.durationMs < 2000 &&
        slow.orderCount === 0 &&
        JSON.stringify(slow.body) === JSON.stringify(errorBody('INVENTORY_TIMEOUT')) &&
        slow.inventoryCall?.result === 'cancelled',
      slow,
    );
    const stopped = await run({ mode, name: 'stopped', quantity: 2, stopInventory: true });
    check(
      `${mode}: stopped bounded 503`,
      stopped.status === 503 &&
        stopped.durationMs < 2000 &&
        stopped.orderCount === 0 &&
        JSON.stringify(stopped.body) === JSON.stringify(errorBody('INVENTORY_UNAVAILABLE')),
      stopped,
    );
  }
  const hashesAfter = Object.fromEntries(
    Object.keys(manifest1.files).map((file) => [file, hash(`artifacts/v1/${file}`)]),
  );
  const frozenProof = {
    hashesBefore,
    hashesAfter,
    manifest: manifest1,
    newBuild: manifest2.builtAt,
    unchanged: JSON.stringify(hashesBefore) === JSON.stringify(hashesAfter),
    v1BuiltBeforeV2: manifest1.builtAt < manifest2.codegen.timestamp,
  };
  write('frozen-client-proof.json', frozenProof);
  check(
    'frozen artifact unchanged and built before v2 codegen',
    frozenProof.unchanged && frozenProof.v1BuiltBeforeV2,
    frozenProof,
  );
  const normal = rows.filter((r) => r.sample);
  const summaries: any[] = [];
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'])
    for (const name of ['success', 'insufficient']) {
      const group = normal.filter((r) => r.mode === mode && r.name === name);
      const times = group.map((r) => r.durationMs).sort((a, b) => a - b);
      summaries.push({
        mode,
        case: name,
        samples: group.length,
        medianMs: times[2],
        minMs: times[0],
        maxMs: times.at(-1),
        requestBytes: group.map((r) => r.internalCall?.request?.bytes),
        responseBytes: group.map((r) => r.inventoryCall?.response?.bytes),
        measure: 'serialized-message',
        notes:
          'Excludes headers/framing/compression. One no-stock warm-up per fresh process; measured SKU A1 fixture=10.',
      });
    }
  write('summary.json', summaries);
  writeFileSync(
    `${root}/raw.csv`,
    'id,mode,case,sample,httpStatus,durationMs,requestBytes,responseBytes\n' +
      normal
        .map((r) =>
          [
            r.id,
            r.mode,
            r.name,
            r.sample,
            r.status,
            r.durationMs,
            r.internalCall?.request?.bytes,
            r.inventoryCall?.response?.bytes,
          ].join(','),
        )
        .join('\n') +
      '\n',
  );
  write(
    'snapshots.json',
    rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      case: r.name,
      status: r.status,
      body: r.body,
      normalized: normalize(r),
    })),
  );
  const pass = checks.every((c) => c.passed);
  const esc = (s: unknown) =>
    String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const report = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Block 3 · Evidence</title><style>body{font:15px/1.6 system-ui;background:#f3f5ef;color:#16332f;max-width:1100px;margin:auto;padding:32px}h1{font-size:36px}table{border-collapse:collapse;width:100%;background:white;margin:20px 0}th,td{text-align:left;padding:12px;border-bottom:1px solid #d9e2d4}th{background:#183e34;color:white}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:18px;border-radius:10px}.table{overflow-x:auto}a{color:#335e4a}details{padding:10px;background:white;margin:8px 0;border-radius:8px}</style><span>WEB NÂNG CAO / BLOCK 03</span><h1>REST → gRPC: bằng chứng chạy thật</h1><p>${pass ? 'PASS' : 'FAIL'} · ${checks.filter((c) => c.passed).length}/${checks.length} checks · ${rows.length} requests · ${esc(new Date().toISOString())}</p><p>Đại lượng: <b>serialized message bytes</b>. Tách request và response; không tính HTTP headers, HTTP/2 framing hoặc tiền tố gRPC. v2 báo riêng vì thêm available.</p><div class="table"><table><tr><th>Mode / case</th><th>n</th><th>Median (ms)</th><th>Min–max (ms)</th><th>Request bytes</th><th>Reply bytes</th></tr>${summaries.map((s) => `<tr><td>${s.mode} / ${s.case}</td><td>${s.samples}</td><td>${s.medianMs?.toFixed(2)}</td><td>${s.minMs?.toFixed(2)}–${s.maxMs?.toFixed(2)}</td><td>${esc([...new Set(s.requestBytes)].join(', '))}</td><td>${esc([...new Set(s.responseBytes)].join(', '))}</td></tr>`).join('')}</table></div><p>Mỗi lượt dùng process mới, warm-up bằng SKU không tồn tại để mở kết nối mà không thay fixture A1. Đo 5 mẫu local, không đại diện production throughput.</p><h2>Compatibility & faults</h2>${rows
    .filter((r) => !r.sample)
    .map(
      (r) =>
        `<details><summary>${esc(r.id)} · HTTP ${r.status} · ${r.durationMs.toFixed(1)} ms</summary><pre>${esc(JSON.stringify(r, null, 2))}</pre></details>`,
    )
    .join(
      '',
    )}<h2>Proto diff</h2><pre>${esc(diff.stdout)}</pre><h2>Checks</h2>${checks.map((c) => `<details><summary>${c.passed ? '✓' : '✗'} ${esc(c.name)}</summary><pre>${esc(JSON.stringify(c.details, null, 2))}</pre></details>`).join('')}<p>Raw files: raw.json / raw.csv / snapshots.json / checks.json / frozen-client-proof.json; correlated NDJSON logs in each case directory.</p></html>`;
  writeFileSync(`${root}/report.html`, report);
  write('environment.json', {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    measure: 'serialized-message',
    samples: 5,
    warmup: 'unknown SKU on same process before each sample',
    deadlineMs: 500,
    delayMs: 1500,
    packageLockSha256: hash('package-lock.json'),
  });
  writeFileSync(
    'evidence/latest.json',
    JSON.stringify(
      {
        directory: root,
        completedAt: new Date().toISOString(),
        passed: pass,
        checks: checks.length,
        requests: rows.length,
      },
      null,
      2,
    ),
  );
  console.log(`Evidence ${pass ? 'PASS' : 'FAIL'}: ${root}`);
  if (!pass) process.exitCode = 1;
} catch (err) {
  write('failure.json', { timestamp: new Date().toISOString(), error: String(err) });
  console.error(err);
  process.exitCode = 1;
}
