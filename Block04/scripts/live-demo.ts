import express, { type Express, type Request, type Response } from 'express';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { publicBody, publicHeaders, fault } from '../src/common.js';
import {
  canonical,
  signRequest,
  headers,
  reservationPath,
  type SigningState,
} from '../src/signing.js';
import type { Pair } from './runtime.js';
function observeJwt(token: string) {
  try {
    const header = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
    return {
      tokenLabel: 'jwt-' + createHash('sha256').update(token).digest('hex').slice(0, 10),
      algorithm: header.alg,
      kid: header.kid,
      source: 'Header decode tại proxy; chưa xác minh, không đọc claims',
    };
  } catch {
    return { source: 'Header không decode được; chưa xác minh' };
  }
}
type Session = { refreshA?: string; latest?: string; refreshAtLogout?: string };
export function liveDemo(
  app: Express,
  getPair: () => Pair,
  lock: { busy: () => boolean; set: (v: boolean) => void },
) {
  const calls: any[] = [];
  const sessions = new Map<string, Session>();
  const inFlight = new Set<any>();
  let activeKid = 's2s-k1';
  app.use((req, res, next) => {
    let key = (req.get('cookie') ?? '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith('lab_demo_session='))
      ?.slice(17);
    if (!key || !sessions.has(key)) {
      key = randomUUID();
      if (sessions.size >= 30) sessions.delete(sessions.keys().next().value!);
      sessions.set(key, {});
      res.cookie('lab_demo_session', key, { httpOnly: true, sameSite: 'strict', path: '/' });
    }
    res.locals.demoSession = sessions.get(key);
    next();
  });
  const observe = async () => {
    try {
      return await getPair().snapshot();
    } catch {
      return { unavailable: true };
    }
  };
  const context = (req: Request) => ({
    demoSection: ['baseline', 'signature', 'jwt', 'refresh', 'rotation'].includes(
      req.get('x-demo-section') ?? '',
    )
      ? req.get('x-demo-section')
      : undefined,
    actionGroup: /^[a-zA-Z0-9_-]{1,80}$/.test(req.get('x-demo-group') ?? '')
      ? req.get('x-demo-group')
      : randomUUID(),
  });
  const execute = async (
    target: 'Order' | 'Inventory',
    route: string,
    body: unknown,
    requestHeaders: Record<string, string>,
    purpose: string,
    extra: Record<string, unknown> = {},
  ) => {
    const pair = getPair(),
      requestId = /^[a-zA-Z0-9_-]{1,80}$/.test(requestHeaders['x-request-id'] ?? '')
        ? requestHeaders['x-request-id']
        : randomUUID();
    const sentHeaders = {
      'content-type': 'application/json',
      ...requestHeaders,
      'x-request-id': requestId,
    };
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body ?? {}));
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw.toString());
    } catch {
      decoded = raw.toString();
    }
    const entry: any = {
      id: requestId,
      purpose,
      target,
      method: 'POST',
      path: route,
      source:
        target === 'Order'
          ? 'Browser → Order (qua proxy lab)'
          : 'Thao tác lab → Inventory hiện hành',
      headers: publicHeaders(sentHeaders),
      request: publicBody(decoded),
      jwtObserved: requestHeaders.authorization?.startsWith('Bearer ')
        ? observeJwt(requestHeaders.authorization.slice(7))
        : undefined,
      ...extra,
    };
    if (inFlight.size) {
      entry.concurrent = true;
      for (const other of inFlight) other.concurrent = true;
    }
    inFlight.add(entry);
    calls.push(entry);
    if (calls.length > 25) calls.shift();
    entry.before = await observe();
    entry.sentAt = new Date().toISOString();
    const started = Date.now();
    try {
      const response = await fetch((target === 'Order' ? pair.url : pair.inventoryUrl) + route, {
        method: 'POST',
        headers: sentHeaders,
        body: new Uint8Array(raw),
        signal: AbortSignal.timeout(5000),
      });
      const text = await response.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
      entry.status = response.status;
      entry.response = publicBody(data);
      if (typeof data?.accessToken === 'string')
        entry.issuedJwtObserved = observeJwt(data.accessToken);
      entry.responseHeaders = publicHeaders(Object.fromEntries(response.headers));
      entry.receivedAt = new Date().toISOString();
      entry.durationMs = Date.now() - started;
      entry.after = await observe();
      return { response, data, text, entry };
    } catch (e) {
      entry.status = null;
      entry.transportError = 'Không nhận được HTTP response từ service';
      entry.proxyStatus = 503;
      entry.response = null;
      entry.durationMs = Date.now() - started;
      entry.after = await observe();
      throw e;
    } finally {
      inFlight.delete(entry);
    }
  };
  app.post('/lab/live', express.json({ limit: '4kb' }), async (req, res) => {
    if (lock.busy()) {
      fault(res, 409, 'LAB_BUSY');
      return;
    }
    lock.set(true);
    try {
      const metadata = context(req);
      const pair = getPair(),
        action = req.body?.action,
        session = res.locals.demoSession as Session;
      if (['key-add', 'key-sign', 'key-remove', 'ttl'].includes(action)) {
        if (action !== 'ttl' && pair.mode !== 'asymmetric') {
          fault(res, 409, 'CHOOSE_ASYMMETRIC');
          return;
        }
        const requestId = randomUUID(),
          before = await observe();
        const controlSentAt = new Date().toISOString(),
          controlStarted = Date.now();
        let result: unknown;
        if (action === 'ttl') {
          const seconds = Number(req.body.seconds);
          if (![1, 5, 15, 120].includes(seconds)) {
            fault(res, 400, 'INVALID_TTL');
            return;
          }
          result = await pair.control('order', 'access-ttl', { seconds, traceId: requestId });
        } else if (action === 'key-add')
          result = await pair.control('inventory', 'trust', {
            kids: ['s2s-k1', 's2s-k2'],
            publicKeys: { 's2s-k2': pair.keys.publicKeys['s2s-k2'] },
            traceId: requestId,
          });
        else if (action === 'key-sign') {
          const state = (await observe()) as any;
          if (!state.trustedKids?.includes('s2s-k2')) {
            fault(res, 409, 'ADD_K2_FIRST');
            return;
          }
          result = await pair.control('order', 'signer', { kid: 's2s-k2', traceId: requestId });
          activeKid = 's2s-k2';
        } else {
          if (activeKid !== 's2s-k2') {
            fault(res, 409, 'SWITCH_SIGNER_FIRST');
            return;
          }
          result = await pair.control('inventory', 'trust', {
            kids: ['s2s-k2'],
            traceId: requestId,
          });
        }
        calls.push({
          id: requestId,
          purpose:
            action === 'ttl'
              ? 'Cấu hình TTL cho lần phát access JWT tiếp theo'
              : action === 'key-add'
                ? 'Bước 1 · Inventory thêm public K2, vẫn tin K1'
                : action === 'key-sign'
                  ? 'Bước 2 · Order chuyển ký bằng private K2'
                  : 'Bước 3 · Inventory gỡ trust K1',
          ...metadata,
          target: 'Control',
          method: 'IPC',
          path: action,
          status: 200,
          request:
            action === 'ttl'
              ? { seconds: req.body.seconds }
              : action === 'key-add'
                ? { trustedKids: ['s2s-k1', 's2s-k2'], addedKey: 's2s-k2' }
                : action === 'key-sign'
                  ? { kid: 's2s-k2' }
                  : { trustedKids: ['s2s-k2'], removedKey: 's2s-k1' },
          response: result,
          before,
          after: await observe(),
          sentAt: controlSentAt,
          receivedAt: new Date().toISOString(),
          durationMs: Date.now() - controlStarted,
        });
        if (calls.length > 25) calls.shift();
        res.json({ ok: true });
        return;
      }
      if (action === 'refresh-after-logout') {
        if (!session.refreshAtLogout) {
          fault(res, 409, 'LOGOUT_FIRST');
          return;
        }
        await execute(
          'Order',
          '/refresh',
          {},
          { cookie: session.refreshAtLogout },
          'Thử refresh bằng token đã có trước logout',
          metadata,
        );
        res.json({ ok: true });
        return;
      }
      if (action === 'refresh-reuse') {
        if (!session.refreshA || session.refreshA === session.latest) {
          fault(res, 409, 'LOGIN_THEN_REFRESH_FIRST');
          return;
        }
        await execute(
          'Order',
          '/refresh',
          {},
          { cookie: session.refreshA },
          'Dùng lại refresh A đã rotation; quan sát thu hồi cả family và B trong DB',
          metadata,
        );
        res.json({ ok: true });
        return;
      }
      const supported = [
        'unsigned',
        'signed',
        'tamper',
        'replay',
        'concurrent',
        'stale',
        'future',
        'bad-signature',
        'unknown-kid',
        'wrong-key',
        'wrong-method',
        'wrong-path',
        'old-key',
        'key2',
      ];
      if (!supported.includes(action)) {
        fault(res, 400, 'INVALID_ACTION');
        return;
      }
      if (['old-key', 'key2'].includes(action) && pair.mode !== 'asymmetric') {
        fault(res, 409, 'CHOOSE_ASYMMETRIC');
        return;
      }
      const input = {
          sku: typeof req.body.sku === 'string' ? req.body.sku : 'A1',
          quantity: typeof req.body.quantity === 'number' ? req.body.quantity : 2,
        },
        body = Buffer.from(JSON.stringify(input));
      const state: SigningState =
        pair.mode === 'asymmetric'
          ? {
              algorithm: 'ed25519',
              kid: activeKid,
              privateKeys: pair.keys.privateKeys,
              trusted: [activeKid],
            }
          : {
              algorithm: 'hmac-sha256',
              kid: 'hmac-1',
              secret: pair.keys.hmac,
              trusted: ['hmac-1'],
            };
      const signedMethod = action === 'wrong-method' ? 'PUT' : 'POST';
      const signedPath = action === 'wrong-path' ? '/other' : reservationPath;
      let e = signRequest(state, body),
        actual = body;
      if (action === 'stale' || action === 'future')
        e = signRequest(state, body, {
          timestamp: String(Math.floor(Date.now() / 1000) + (action === 'stale' ? -120 : 120)),
        });
      if (action === 'bad-signature') e.signature = randomBytes(32).toString('base64url');
      if (action === 'unknown-kid') e.kid = 'untrusted-key';
      if (action === 'wrong-key')
        e.signature = signRequest(
          {
            ...state,
            secret: randomBytes(32).toString('base64url'),
            privateKeys: { [state.kid]: pair.keys.jwtPrivate },
          },
          body,
          { algorithm: e.algorithm, kid: e.kid, timestamp: e.timestamp, nonce: e.nonce },
        ).signature;
      if (action === 'wrong-method' || action === 'wrong-path')
        e = signRequest(
          state,
          body,
          {},
          action === 'wrong-method' ? 'PUT' : 'POST',
          action === 'wrong-path' ? '/other' : reservationPath,
        );
      if (action === 'old-key' || action === 'key2')
        e = signRequest({ ...state, kid: action === 'key2' ? 's2s-k2' : 's2s-k1' }, body);
      if (action === 'tamper')
        actual = Buffer.from(JSON.stringify({ ...input, quantity: input.quantity + 1 }));
      const purpose: Record<string, string> = {
        unsigned: 'Gọi thẳng Inventory không ký',
        signed: 'Gọi trực tiếp bằng chữ ký service hợp lệ',
        tamper: 'Ký quantity=' + input.quantity + ' rồi sửa thành ' + (input.quantity + 1),
        replay: 'Phát lại cùng request và nonce',
        concurrent: 'Gửi đồng thời cùng request đã ký',
        stale: 'Timestamp cũ hơn cửa sổ 60 giây',
        future: 'Timestamp quá xa trong tương lai',
        'bad-signature': 'Chữ ký ngẫu nhiên',
        'unknown-kid': 'Tên kid không được tin cậy',
        'wrong-key': 'Ký bằng khóa khác',
        'wrong-method': 'Ký PUT nhưng gửi POST',
        'wrong-path': 'Ký path khác với route thực',
        'old-key': 'Thử request ký bằng private K1 của Order',
        key2: 'Thử request ký bằng private K2 của Order',
      };
      const send = () =>
        execute(
          'Inventory',
          reservationPath,
          actual,
          action === 'unsigned' ? {} : headers(e),
          purpose[action],
          {
            ...metadata,
            signing:
              action === 'unsigned'
                ? undefined
                : {
                    algorithm: e.algorithm,
                    kid: e.kid,
                    nonce: e.nonce,
                    timestamp: e.timestamp,
                    canonicalSigned: canonical(
                      { ...e, kid: action === 'unknown-kid' ? state.kid : e.kid },
                      body,
                      signedMethod,
                      signedPath,
                    ),
                    methodSigned: signedMethod,
                    pathSigned: signedPath,
                    bodySigned: input,
                  },
            concurrent: action === 'concurrent',
          },
        );
      if (action === 'concurrent') await Promise.all([send(), send()]);
      else {
        await send();
        if (action === 'replay') await send();
      }
      res.json({ ok: true });
    } catch {
      fault(res, 503, 'LIVE_ACTION_FAILED');
    } finally {
      lock.set(false);
    }
  });
  return {
    calls,
    reset: () => {
      calls.length = 0;
      sessions.clear();
      activeKid = 's2s-k1';
    },
    proxy: async (req: Request, res: Response) => {
      const metadata = context(req);
      const session = res.locals.demoSession as Session;
      const logoutToken = req.path === '/logout' ? session.latest : undefined;
      const forwarded: Record<string, string> = {};
      for (const k of ['content-type', 'authorization', 'cookie', 'x-request-id']) {
        const value = req.get(k);
        if (value) forwarded[k] = value;
      }
      let purpose = (req.get('x-demo-purpose') ?? req.method + ' ' + req.path).slice(0, 1000);
      try {
        purpose = decodeURIComponent(purpose).slice(0, 180);
      } catch {
        purpose = 'Thao tác từ browser';
      }
      const result = await execute(
        'Order',
        req.originalUrl,
        req.body,
        forwarded,
        purpose,
        metadata,
      );
      if (req.path === '/logout' && result.response.status === 204)
        session.refreshAtLogout = logoutToken;
      const cookie = result.response.headers
        .getSetCookie()
        .find((c) => c.startsWith('refresh_token='))
        ?.split(';')[0];
      if (cookie && cookie !== 'refresh_token=') {
        session.latest = cookie;
        if (req.path === '/login') {
          session.refreshA = cookie;
          session.refreshAtLogout = undefined;
        }
      }
      for (const k of ['content-type', 'x-request-id', 'cache-control']) {
        const value = result.response.headers.get(k);
        if (value) res.set(k, value);
      }
      const cookies = result.response.headers.getSetCookie();
      if (cookies.length) res.append('set-cookie', cookies);
      res.status(result.response.status).send(result.text);
    },
  };
}
