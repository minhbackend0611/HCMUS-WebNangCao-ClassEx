import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root } from './runtime.js';
export function redact(value: unknown): any {
  return JSON.parse(
    JSON.stringify(value, (_k, v) =>
      typeof v === 'string'
        ? v
            .replace(/refresh_token=[A-Za-z0-9_-]+/g, 'refresh_token=[REDACTED]')
            .replace(/eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[JWT REDACTED]')
            .replace(
              /-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/g,
              '[PRIVATE KEY REDACTED]',
            )
        : v,
    ),
  );
}
const esc = (x: unknown) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export async function saveReport(results: any[], directory?: string) {
  const dir = directory ?? resolve(root, 'evidence', new Date().toISOString().replaceAll(':', '-'));
  await mkdir(dir, { recursive: true });
  const data = redact(results).map((result: any) => ({
    ...result,
    requests: result.requests.map((request: any) => ({
      ...request,
      logReasons: result.events
        .filter((event: any) => event.requestId === request.requestId && event.reason)
        .map((event: any) => ({
          service: event.service,
          reason: event.reason,
          timestamp: event.timestamp,
        })),
      nonceResult: result.events.find(
        (event: any) => event.requestId === request.requestId && event.event === 'nonce-checked',
      )?.result,
    })),
  }));
  await mkdir(resolve(dir, 'cases'), { recursive: true });
  for (const result of data) {
    await writeFile(resolve(dir, 'cases', result.name + '.json'), JSON.stringify(result, null, 2));
    await writeFile(
      resolve(dir, 'cases', result.name + '.ndjson'),
      result.events.map((event: any) => JSON.stringify(event)).join('\n') + '\n',
    );
  }
  const csv = (value: unknown) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
  const rows = [
    [
      'scenario',
      'step',
      'method',
      'path',
      'input_masked',
      'credential_label',
      'status',
      'expected_status',
      'reason_in_server_log',
      'actual_jwt_exp',
      'request_id',
    ],
    ...data.flatMap((result: any) =>
      result.requests.map((q: any) => [
        result.name,
        q.step,
        q.method,
        q.path,
        JSON.stringify(q.input),
        q.credential,
        q.status,
        q.expectedStatuses?.join('|'),
        q.logReasons.map((r: any) => r.service + ':' + r.reason).join(' | '),
        q.jwt?.exp ?? q.issuedJwt?.exp ?? 'not applicable / no JWT',
        q.requestId,
      ]),
    ),
  ];
  await writeFile(
    resolve(dir, 'requests.csv'),
    '\uFEFF' + rows.map((row) => row.map(csv).join(',')).join('\n') + '\n',
  );
  await writeFile(resolve(dir, 'results.json'), JSON.stringify(data, null, 2));
  await writeFile(
    resolve(dir, 'events.ndjson'),
    data
      .flatMap((r: any) => r.events.map((e: any) => JSON.stringify({ scenario: r.name, ...e })))
      .join('\n') + '\n',
  );
  const pkg = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
  const versions = Object.fromEntries(
    Object.entries(pkg.packages)
      .filter(([k]) => k && k.split('node_modules/').length === 2)
      .map(([k, v]: any) => [k.slice(13), v.version]),
  );
  await writeFile(
    resolve(dir, 'environment.json'),
    JSON.stringify(
      { node: process.version, platform: process.platform, arch: process.arch, versions },
      null,
      2,
    ),
  );
  const passed = data.filter((r: any) => r.passed).length;
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Block04 — Evidence</title><style>body{font:16px/1.6 system-ui;max-width:1100px;margin:auto;padding:32px;background:#f4f6fa;color:#172438}table{width:100%;border-collapse:collapse}td,th{padding:12px;text-align:left;border-bottom:1px solid #ccd4dd}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:20px}details{margin:12px 0}a{color:#17636b}</style><h1>Block04 — Evidence chạy thật</h1><p>${passed === data.length ? 'PASS' : 'FAIL'} · ${passed}/${data.length} scenarios · ${esc(new Date().toISOString())}</p><p>Credential đã che. Token A/B chỉ là nhãn; exp là Unix seconds. Body hash và canonical là dữ liệu ký thực; signature trong ví dụ không kèm khóa bí mật.</p><table><tr><th>Scenario</th><th>Mốc</th><th>Kết quả</th><th>HTTP</th></tr>${data.map((r: any) => '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.mode) + '</td><td>' + (r.passed ? 'PASS' : 'FAIL') + '</td><td>' + r.requests.map((q: any) => q.status).join(', ') + '</td></tr>').join('')}</table>${data.map((r: any) => '<details><summary>' + esc(r.name) + '</summary><pre>' + esc(JSON.stringify(r, null, 2)) + '</pre></details>').join('')}<p>Giới hạn: HTTP localhost, single instance SQLite; không phải benchmark hay bằng chứng production.</p></html>`;
  await writeFile(resolve(dir, 'report.html'), html);
  await writeFile(
    resolve(root, 'evidence/latest.json'),
    JSON.stringify(
      { directory: dir, passed, total: data.length, allPassed: passed === data.length },
      null,
      2,
    ),
  );
  return { directory: dir, passed, total: data.length, allPassed: passed === data.length };
}
