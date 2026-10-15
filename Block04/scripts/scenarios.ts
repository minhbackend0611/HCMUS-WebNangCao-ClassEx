import nodeAssert from 'node:assert/strict';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { SignJWT, importPKCS8 } from 'jose';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startPair, type Pair, type Mode } from './runtime.js';
import {
  signRequest,
  headers,
  type SigningState,
  reservationPath,
  canonical,
} from '../src/signing.js';
import { now, sha, publicBody, publicHeaders } from '../src/common.js';
import { requestPurpose, requestExpectation } from './scenario-descriptions.js';
export const scenarioNames = [
  'baseline-direct',
  'business-success',
  'business-insufficient',
  'inventory-missing',
  'inventory-bad-signature',
  'inventory-tamper',
  'inventory-replay',
  'inventory-concurrent-replay',
  'inventory-stale',
  'inventory-future',
  'inventory-unknown-kid',
  'inventory-wrong-key',
  'inventory-wrong-method',
  'inventory-wrong-path',
  'inventory-ed25519',
  'inventory-ed25519-wrong-key',
  'inventory-persistence',
  'login-invalid',
  'jwt-login-only',
  'jwt-missing',
  'jwt-bad-signature',
  'jwt-none',
  'jwt-expired',
  'jwt-issuer',
  'jwt-audience',
  'refresh-rotation',
  'refresh-reuse',
  'refresh-logout',
  'refresh-expired',
  'refresh-concurrent',
  'refresh-persistence',
  'logout-access-valid',
  'key-rotation',
  'inventory-unavailable',
  'inventory-timeout',
  'origin-rejected',
] as const;
export type Scenario = (typeof scenarioNames)[number];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export function signer(p: Pair, kid = 's2s-k1'): SigningState {
  return p.mode === 'asymmetric'
    ? { algorithm: 'ed25519', kid, privateKeys: p.keys.privateKeys, trusted: [kid] }
    : { algorithm: 'hmac-sha256', kid: 'hmac-1', secret: p.keys.hmac, trusted: ['hmac-1'] };
}
export async function runScenario(name: string) {
  if (!(scenarioNames as readonly string[]).includes(name)) throw new Error('Unknown scenario');
  const mode: Mode =
    name === 'baseline-direct'
      ? 'baseline'
      : name.startsWith('jwt-') || name === 'login-invalid'
        ? 'jwt'
        : [
              'key-rotation',
              'inventory-ed25519',
              'inventory-ed25519-wrong-key',
              'inventory-unknown-kid',
            ].includes(name)
          ? 'asymmetric'
          : name.startsWith('inventory-') &&
              !['inventory-unavailable', 'inventory-timeout'].includes(name)
            ? 'hmac'
            : 'refresh';
  const startedAt = new Date().toISOString(),
    allEvents: any[] = [];
  const onEvent = (e: any) => allEvents.push(e);
  let p = await startPair(mode, {
    onEvent,
    inventoryDelay: name === 'inventory-timeout' ? 2500 : 0,
    accessTtl: name === 'jwt-expired' ? 1 : 120,
    refreshTtl: name === 'refresh-expired' ? 1 : 604800,
  });
  const requests: any[] = [];
  const assertions: {
    kind: string;
    label: string;
    passed: boolean;
    actual?: unknown;
    expected?: unknown;
  }[] = [];
  const assert: typeof nodeAssert = new Proxy(nodeAssert, {
    get(target, key) {
      const original = Reflect.get(target, key);
      if (!['equal', 'deepEqual', 'ok'].includes(String(key))) return original;
      return (...args: any[]) => {
        const primitive = (v: unknown) =>
          typeof v === 'number' ||
          typeof v === 'boolean' ||
          (Array.isArray(v) && v.every((n) => typeof n === 'number'));
        const result = {
          kind: String(key),
          label:
            String(key) === 'ok'
              ? typeof args[1] === 'string'
                ? args[1]
                : 'Điều kiện kiểm tra phải đúng'
              : String(key) === 'deepEqual'
                ? 'Đối chiếu cấu trúc / tập kết quả'
                : 'Đối chiếu giá trị thực tế với kỳ vọng',
          passed: false,
          ...(primitive(args[0]) ? { actual: args[0] } : {}),
          ...(String(key) !== 'ok' && primitive(args[1]) ? { expected: args[1] } : {}),
        };
        assertions.push(result);
        try {
          const value = original(...args);
          result.passed = true;
          return value;
        } catch (error) {
          throw error;
        }
      };
    },
  });
  const occurrences: Record<string, number> = {};
  const activeCalls = new Set<any>();
  const observe = async () => {
    try {
      return await p.snapshot();
    } catch {
      return { unavailable: true };
    }
  };
  let exp: number | undefined;
  const tokenMetadata = (token: string | undefined, label: string) => {
    if (!token) return undefined;
    try {
      const [header, payload] = token
        .split('.')
        .slice(0, 2)
        .map((part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')));
      return {
        label,
        source: 'Decoded for evidence only; authentication is verified by the API',
        algorithm: header.alg,
        kid: header.kid,
        sub: payload.sub,
        iss: payload.iss,
        aud: payload.aud,
        iat: payload.iat,
        exp: payload.exp,
        jti: payload.jti,
      };
    } catch {
      return { label, source: 'Token could not be decoded for observation' };
    }
  };
  const request = async (
    url: string,
    options: {
      body?: unknown;
      raw?: Buffer;
      headers?: Record<string, string>;
      method?: string;
      label?: string;
    } = {},
  ) => {
    const requestPath = new URL(url).pathname;
    const occurrence = (occurrences[requestPath] = (occurrences[requestPath] ?? 0) + 1);
    const entry: any = {
      step: requests.length + 1,
      purpose: requestPurpose(name, { path: requestPath, occurrence, body: options.body }),
      target: url.includes(p.inventoryUrl) ? 'Inventory' : 'Order',
      method: options.method ?? 'POST',
      path: requestPath,
      credential: options.label ?? 'none',
      requestHeaders: publicHeaders({ 'content-type': 'application/json', ...options.headers }),
      jwt: tokenMetadata(
        options.headers?.authorization?.replace(/^Bearer /, ''),
        options.label ?? 'access token',
      ),
      expectedStatuses: requestExpectation(name, requestPath, occurrence, options.body),
      concurrent: activeCalls.size > 0,
    };
    for (const other of activeCalls) other.concurrent = true;
    requests.push(entry);
    activeCalls.add(entry);
    entry.before = await observe();
    entry.sentAt = new Date().toISOString();
    const response = await fetch(url, {
      method: options.method ?? 'POST',
      headers: { 'content-type': 'application/json', ...options.headers },
      body: options.raw
        ? new Uint8Array(options.raw)
        : options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
      signal: AbortSignal.timeout(5000),
    });
    const text = await response.text();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    Object.assign(entry, {
      input: publicBody(options.body ?? (options.raw ? JSON.parse(options.raw.toString()) : {})),
      responseBody: publicBody(body),
      responseHeaders: publicHeaders(Object.fromEntries(response.headers)),
      issuedJwt: tokenMetadata(
        body?.accessToken,
        options.label === 'refresh A' || options.label === 'refresh B'
          ? 'access token from refresh'
          : 'access A',
      ),
      status: response.status,
      requestId: response.headers.get('x-request-id'),
      receivedAt: new Date().toISOString(),
      after: await observe(),
    });
    activeCalls.delete(entry);
    return {
      status: response.status,
      body,
      cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
    };
  };
  const login = async () => {
    const r = await request(p.url + '/login', {
      body: { username: 'student', password: 'Block04-demo-123!' },
      label: 'demo credentials',
    });
    assert.equal(r.status, 200);
    exp = r.body.expiresAt;
    return { token: r.body.accessToken as string, cookie: r.cookie };
  };
  const order = (token?: string, label = 'access A') =>
    request(p.url + '/orders', {
      body: { sku: 'A1', quantity: 1 },
      headers: token ? { authorization: 'Bearer ' + token } : {},
      label: token ? label : 'none',
    });
  const refresh = (cookie: string, label = 'refresh A') =>
    request(p.url + '/refresh', { headers: { cookie }, label });
  let before = await p.snapshot(),
    after: any,
    passed = false,
    failure: string | undefined,
    example: any,
    checkpoints: Record<string, unknown> | undefined;
  try {
    if (name === 'baseline-direct') {
      const r = await request(p.inventoryUrl + reservationPath, {
        body: { sku: 'A1', quantity: 2 },
      });
      assert.equal(r.status, 200);
      assert.equal(r.body.reserved, true);
      after = await p.snapshot();
      assert.equal(after.reservations - before.reservations, 1);
      assert.equal(after.stock, before.stock - 2);
      assert.equal(after.orders, 0);
      checkpoints = { directBefore: before, directAfter: after };
      assert.equal(
        (await request(p.url + '/orders', { body: { sku: 'A1', quantity: 2 } })).status,
        201,
      );
      assert.equal(
        (await request(p.url + '/orders', { body: { sku: 'A1', quantity: 20 } })).status,
        409,
      );
      after = await p.snapshot();
      assert.equal(after.reservations, 2);
      assert.equal(after.orders, 1);
      assert.equal(after.stock, 6);
    } else if (name === 'business-success' || name === 'business-insufficient') {
      const a = await login();
      const r = await request(p.url + '/orders', {
        body: { sku: 'A1', quantity: name === 'business-success' ? 2 : 20 },
        headers: { authorization: 'Bearer ' + a.token },
        label: 'access A',
      });
      assert.equal(r.status, name === 'business-success' ? 201 : 409);
      after = await p.snapshot();
      assert.equal(after.orders, name === 'business-success' ? 1 : 0);
      assert.equal(after.reservations, name === 'business-success' ? 1 : 0);
    } else if (
      name.startsWith('inventory-') &&
      !['inventory-unavailable', 'inventory-timeout'].includes(name)
    ) {
      const state = signer(p),
        body = Buffer.from(JSON.stringify({ sku: 'A1', quantity: 2 }));
      let actual = body;
      let e = signRequest(state, body);
      let method = 'POST';
      example = {
        canonical: canonical(e, body),
        bodyHash: sha(body),
        keyLabel: e.kid,
        signature: e.signature,
      };
      if (name === 'inventory-missing') {
        const r = await request(p.inventoryUrl + reservationPath, { raw: body });
        assert.equal(r.status, 401);
      } else if (
        name === 'inventory-replay' ||
        name === 'inventory-concurrent-replay' ||
        name === 'inventory-persistence'
      ) {
        const call = () =>
          request(p.inventoryUrl + reservationPath, {
            raw: body,
            headers: headers(e),
            label: 'signed request A',
          });
        let statuses: number[];
        if (name === 'inventory-persistence') {
          const first = await call();
          const runDir = p.runDir,
            keys = p.keys;
          await p.stop();
          p = await startPair(mode, { runDir, keys, onEvent });
          statuses = [first.status, (await call()).status];
        } else
          statuses =
            name === 'inventory-replay'
              ? [(await call()).status, (await call()).status]
              : (await Promise.all([call(), call()])).map((r) => r.status);
        assert.deepEqual(statuses.sort(), [200, 401]);
        after = await p.snapshot();
        assert.equal(after.reservations - before.reservations, 1);
        assert.equal(after.stock, before.stock - 2);
      } else {
        if (name === 'inventory-bad-signature') e.signature = randomBytes(32).toString('base64url');
        if (name === 'inventory-tamper')
          actual = Buffer.from(JSON.stringify({ sku: 'A1', quantity: 3 }));
        if (name === 'inventory-stale')
          e = signRequest(state, body, { timestamp: String(now() - 120) });
        if (name === 'inventory-future')
          e = signRequest(state, body, { timestamp: String(now() + 120) });
        if (name === 'inventory-unknown-kid') e.kid = 'unknown';
        if (name === 'inventory-ed25519-wrong-key') {
          const wrong = generateKeyPairSync('ed25519', {
            privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
            publicKeyEncoding: { format: 'pem', type: 'spki' },
          });
          e = signRequest({ ...state, privateKeys: { 's2s-k1': wrong.privateKey } }, body);
        }
        if (name === 'inventory-wrong-key')
          e = signRequest({ ...state, secret: randomBytes(32).toString('base64url') }, body);
        if (name === 'inventory-wrong-method') e = signRequest(state, body, {}, 'PUT');
        if (name === 'inventory-wrong-path') e = signRequest(state, body, {}, 'POST', '/other');
        const r = await request(p.inventoryUrl + reservationPath, {
          raw: actual,
          headers: headers(e),
          method,
          label: 'signed request A',
        });
        assert.equal(r.status, name === 'inventory-ed25519' ? 200 : 401);
      }
      if (name !== 'inventory-missing')
        example = {
          canonical: canonical(
            { ...e, kid: name === 'inventory-unknown-kid' ? state.kid : e.kid },
            body,
            name === 'inventory-wrong-method' ? 'PUT' : 'POST',
            name === 'inventory-wrong-path' ? '/other' : reservationPath,
          ),
          bodyHash: sha(body),
          keyLabel: e.kid,
          signature: e.signature,
          note: 'For altered-signature/wrong-key cases this is the submitted signature, not proof of authenticity.',
        };
      after ??= await p.snapshot();
      if (
        ![
          'inventory-replay',
          'inventory-concurrent-replay',
          'inventory-persistence',
          'inventory-ed25519',
        ].includes(name)
      ) {
        assert.deepEqual(after, before);
      }
    } else if (name === 'login-invalid') {
      const a = await request(p.url + '/login', {
          body: { username: 'student', password: 'wrong' },
        }),
        b = await request(p.url + '/login', { body: { username: 'absent', password: 'wrong' } });
      assert.equal(a.status, 401);
      assert.equal(b.status, 401);
      assert.deepEqual(a.body, b.body);
    } else if (name === 'jwt-login-only') {
      const a = await login();
      assert.equal(a.cookie, '', 'JWT-only login must not issue a refresh cookie');
      const claims = JSON.parse(Buffer.from(a.token.split('.')[1], 'base64url').toString());
      assert.equal(claims.exp - claims.iat, 120, 'Default access TTL is 120 seconds');
      assert.equal((await order(a.token)).status, 201);
      assert.equal((await request(p.url + '/refresh')).status, 404);
      assert.equal((await request(p.url + '/logout')).status, 404);
      after = await p.snapshot();
      assert.equal(after.orders, 1);
      assert.equal(after.reservations, 1);
      assert.equal(after.refreshTokens.length, 0);
    } else if (name.startsWith('jwt-')) {
      if (name === 'jwt-missing') {
        assert.equal(
          (await request(p.url + '/orders', { body: { sku: 'A1', quantity: 2 }, label: 'none' }))
            .status,
          401,
        );
      } else {
        const a = await login();
        let token = a.token;
        if (name === 'jwt-expired') await sleep(1400);
        else if (name === 'jwt-none') {
          const payload = token.split('.')[1];
          token =
            Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url') +
            '.' +
            payload +
            '.';
        } else {
          const kp = generateKeyPairSync('ed25519', {
            privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
            publicKeyEncoding: { format: 'pem', type: 'spki' },
          });
          const key = await importPKCS8(
            name === 'jwt-bad-signature' ? kp.privateKey : p.keys.jwtPrivate,
            'EdDSA',
          );
          token = await new SignJWT({})
            .setProtectedHeader({ alg: 'EdDSA' })
            .setSubject('user-student')
            .setIssuer(name === 'jwt-issuer' ? 'wrong' : 'block04-order')
            .setAudience(name === 'jwt-audience' ? 'wrong' : 'block04-browser')
            .setIssuedAt()
            .setExpirationTime('2m')
            .setJti('test')
            .sign(key);
        }
        assert.equal((await order(token)).status, 401);
      }
      after = await p.snapshot();
      assert.equal(after.reservations, 0);
      assert.equal(after.orders, 0);
    } else if (name.startsWith('refresh-') || name === 'logout-access-valid') {
      const a = await login();
      if (name === 'refresh-expired') {
        await sleep(1400);
        assert.equal((await refresh(a.cookie)).status, 401);
      } else if (name === 'refresh-logout' || name === 'logout-access-valid') {
        assert.equal(
          (await request(p.url + '/logout', { headers: { cookie: a.cookie }, label: 'refresh A' }))
            .status,
          204,
        );
        assert.equal((await refresh(a.cookie)).status, 401);
        if (name === 'logout-access-valid') assert.equal((await order(a.token)).status, 201);
      } else if (name === 'refresh-concurrent') {
        const results = await Promise.all([refresh(a.cookie), refresh(a.cookie)]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
        const winner = results.find((r) => r.status === 200)!;
        assert.equal((await refresh(winner.cookie, 'refresh B')).status, 401);
      } else {
        const b = await refresh(a.cookie);
        assert.equal(b.status, 200);
        assert.ok(b.cookie !== a.cookie, 'Refresh must issue a different token');
        if (name === 'refresh-rotation') {
          assert.equal((await order(b.body.accessToken, 'access B')).status, 201);
        } else {
          assert.equal((await refresh(a.cookie)).status, 401);
          if (name === 'refresh-persistence') {
            const runDir = p.runDir,
              keys = p.keys;
            await p.stop();
            p = await startPair('refresh', { runDir, keys, onEvent });
          }
          assert.equal((await refresh(b.cookie, 'refresh B')).status, 401);
        }
      }
      const d = new DatabaseSync(resolve(p.runDir, 'order.sqlite'));
      const rows = d.prepare('SELECT hash FROM refresh_tokens').all() as any[];
      d.close();
      assert.ok(rows.every((r) => /^[a-f0-9]{64}$/.test(r.hash)));
      assert.ok(rows.every((r) => !a.cookie.includes(r.hash)));
    } else if (name === 'key-rotation') {
      const a = await login(),
        statuses: number[] = [];
      let running = true;
      const traffic = (async () => {
        while (running) {
          const r = await request(p.url + '/orders', {
            body: { sku: 'NOT-IN-STOCK', quantity: 1 },
            headers: { authorization: 'Bearer ' + a.token },
            label: 'access A',
          });
          statuses.push(r.status);
          await sleep(15);
        }
      })();
      try {
        await sleep(80);
        await p.control('inventory', 'trust', {
          kids: ['s2s-k1', 's2s-k2'],
          publicKeys: { 's2s-k2': p.keys.publicKeys['s2s-k2'] },
        });
        await sleep(80);
        await p.control('order', 'signer', { kid: 's2s-k2' });
        await sleep(80);
        await p.control('inventory', 'trust', { kids: ['s2s-k2'] });
        await sleep(80);
      } finally {
        running = false;
        await traffic;
      }
      assert.ok(statuses.length >= 3);
      assert.ok(statuses.every((s) => s === 409));
      const body = Buffer.from(JSON.stringify({ sku: 'A1', quantity: 1 }));
      const old = signRequest(signer(p), body);
      assert.equal(
        (
          await request(p.inventoryUrl + reservationPath, {
            raw: body,
            headers: headers(old),
            label: 'new request signed K1',
          })
        ).status,
        401,
      );
      assert.equal((await order(a.token)).status, 201);
      assert.ok(
        p.events.some((e) => e.service === 'inventory' && e.kid === 's2s-k2' && e.status === 200),
      );
    } else if (name === 'inventory-unavailable') {
      const a = await login();
      await p.stopInventory();
      assert.equal((await order(a.token)).status, 503);
    } else if (name === 'inventory-timeout') {
      const a = await login();
      assert.equal((await order(a.token)).status, 504);
      await sleep(700);
      after = await p.snapshot();
      assert.equal(after.reservations, 0);
      assert.equal(after.orders, 0);
    } else if (name === 'origin-rejected') {
      assert.equal(
        (
          await request(p.url + '/login', {
            body: { username: 'student', password: 'Block04-demo-123!' },
            headers: { origin: 'https://evil.example' },
          })
        ).status,
        403,
      );
    }
    passed = true;
  } catch (e) {
    failure = (e as Error).message;
  } finally {
    if (!after) {
      try {
        after = await p.snapshot();
      } catch {
        after = { unavailable: true };
      }
    }
    await p.stop();
  }
  return {
    name,
    mode,
    passed,
    failure,
    startedAt,
    completedAt: new Date().toISOString(),
    exp,
    configuration: {
      accessTtlSeconds: before.accessTtl,
      timestampWindowSeconds: 60,
      nonceRetentionSeconds: 180,
      refreshTtlSeconds: name === 'refresh-expired' ? 1 : 604800,
      hasJwt: !['baseline', 'hmac'].includes(mode),
      hasRefresh: ['refresh', 'asymmetric'].includes(mode),
    },
    requests,
    assertions,
    before,
    after,
    example: name === 'inventory-missing' ? undefined : example,
    snapshotContext: {
      before: 'Trước khi gửi lời gọi #1; services đã khởi động, chưa có request kiểm chứng.',
      after:
        name === 'inventory-timeout'
          ? 'Sau lời gọi #' +
            requests.length +
            ' và chờ thêm 700 ms để Inventory hoàn tất hủy request.'
          : 'Sau lời gọi #' +
            requests.length +
            ' và các bước điều phối của toàn kịch bản (nếu có).',
      scope:
        'Kho A1, số reservation và số order của cặp services cách ly; không bao gồm trạng thái token.',
    },
    checkpoints,
    events: allEvents,
  };
}
