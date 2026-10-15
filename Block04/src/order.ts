import express from 'express';
import {
  auditHttp,
  publicHeaders,
  db,
  mode,
  hasJwt,
  hasRefresh,
  inputSchema,
  event,
  fault,
  requestId,
  errors,
  sameOrigin,
  requireEnv,
  id,
  now,
  sha,
} from './common.js';
import { signingState, signRequest, headers, canonical, reservationPath } from './signing.js';
import { authentication } from './auth.js';
const database = db(requireEnv('DATABASE_FILE'));
database.exec(
  'CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,sku TEXT NOT NULL,quantity INTEGER NOT NULL,user_id TEXT,created_at INTEGER NOT NULL)',
);
const state = mode === 'baseline' ? null : signingState('order');
const app = express();
app.use(requestId);
app.use(sameOrigin);
app.use(express.json({ limit: '16kb' }));
app.use(auditHttp('order'));
app.get('/health', (_req, res) => res.json({ service: 'order', mode, hasJwt, hasRefresh }));
if (hasJwt) app.use('/orders', await authentication(app, database));
app.post('/orders', async (req, res) => {
  const request = res.locals.requestId,
    input = inputSchema.safeParse(req.body);
  if (!input.success) {
    fault(res, 400, 'INVALID_ARGUMENT');
    return;
  }
  const body = Buffer.from(JSON.stringify(input.data)),
    envelope = state ? signRequest(state, body) : null;
  const trace = {
    requestId: request,
    event: 'inventory-call',
    method: 'POST',
    path: reservationPath,
    body: input.data,
    bodyHash: sha(body),
    kid: envelope?.kid,
    algorithm: envelope?.algorithm,
    nonce: envelope?.nonce,
    signedTimestamp: envelope?.timestamp,
    canonical: envelope ? canonical(envelope, body) : undefined,
  };
  event('order', {
    ...trace,
    event: 'inventory-send',
    headers: publicHeaders({
      'content-type': 'application/json',
      'x-request-id': request,
      ...(envelope ? headers(envelope) : {}),
    }),
  });
  try {
    const response = await fetch(requireEnv('INVENTORY_URL') + reservationPath, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-request-id': request,
        ...(envelope ? headers(envelope) : {}),
      },
      body,
      signal: AbortSignal.timeout(2000),
    });
    const reply = (await response.json()) as any;
    event('order', { ...trace, status: response.status, result: reply });
    if (!response.ok) {
      fault(
        res,
        response.status === 401 ? 502 : response.status === 400 ? 400 : 502,
        'INVENTORY_REJECTED',
      );
      return;
    }
    if (!reply.reserved) {
      event('order', {
        event: 'order-response',
        requestId: request,
        status: 409,
        reason: 'insufficient_stock',
      });
      fault(res, 409, 'INSUFFICIENT_STOCK');
      return;
    }
    const order = { orderId: id(), ...input.data, status: 'created' };
    database
      .prepare('INSERT INTO orders VALUES(?,?,?,?,?)')
      .run(order.orderId, order.sku, order.quantity, res.locals.subject ?? null, now());
    event('order', {
      event: 'order-response',
      requestId: request,
      status: 201,
      orderId: order.orderId,
    });
    res.status(201).json(order);
  } catch (e) {
    const status = (e as Error).name === 'TimeoutError' ? 504 : 503;
    event('order', {
      ...trace,
      status,
      reason: status === 504 ? 'inventory_timeout' : 'inventory_unavailable',
    });
    fault(res, status, status === 504 ? 'INVENTORY_TIMEOUT' : 'INVENTORY_UNAVAILABLE');
  }
});
errors(app);
const server = app.listen(Number(requireEnv('PORT')), '127.0.0.1', () =>
  event('order', { event: 'ready', mode }),
);
process.on('message', (m: any) => {
  try {
    let result: unknown = {};
    if (m.action === 'signer' && state?.privateKeys?.[m.kid]) {
      state.kid = m.kid;
      event('order', { event: 'signer-updated', kid: state.kid, requestId: m.traceId });
      result = { kid: state.kid };
    } else if (m.action === 'access-ttl' && [1, 5, 15, 120].includes(m.seconds)) {
      process.env.ACCESS_TTL_SECONDS = String(m.seconds);
      result = { seconds: m.seconds };
      event('order', { event: 'access-ttl-updated', seconds: m.seconds, requestId: m.traceId });
    } else if (m.action === 'snapshot')
      result = {
        orders: Number((database.prepare('SELECT count(*) AS n FROM orders').get() as any).n),
        recentOrders: database
          .prepare(
            'SELECT id,sku,quantity,user_id AS userId,created_at AS createdAt FROM orders ORDER BY rowid DESC LIMIT 6',
          )
          .all(),
        users: hasJwt
          ? (database.prepare('SELECT id,username,password_hash FROM users').all() as any[]).map(
              (user) => ({
                id: user.id,
                username: user.username,
                passwordStorage: user.password_hash.startsWith('$2')
                  ? 'bcrypt / cost ' + Number(user.password_hash.slice(4, 6))
                  : 'unknown',
              }),
            )
          : [],
        refreshTokens: hasRefresh
          ? (
              database
                .prepare(
                  'SELECT hash,family_id,expires_at,revoked_at,replaced_by FROM refresh_tokens ORDER BY rowid DESC LIMIT 8',
                )
                .all() as any[]
            ).map((row) => ({
              label: 'refresh-' + row.hash.slice(0, 8),
              hashStorage: /^[a-f0-9]{64}$/.test(row.hash)
                ? 'SHA-256 · 64 hex'
                : 'Định dạng bất thường',
              family: 'family-' + sha(row.family_id).slice(0, 8),
              expiresAt: row.expires_at,
              revokedAt: row.revoked_at,
              replacedBy: row.replaced_by ? 'refresh-' + row.replaced_by.slice(0, 8) : null,
              status:
                row.revoked_at !== null
                  ? 'revoked'
                  : row.expires_at <= now()
                    ? 'expired'
                    : 'active',
            }))
          : [],
        signingKid: state?.kid ?? null,
        accessTtl: Number(process.env.ACCESS_TTL_SECONDS ?? 120),
      };
    else throw new Error('Unknown control action');
    process.send?.({ type: 'ack', id: m.id, result });
  } catch (e) {
    process.send?.({ type: 'ack', id: m.id, error: String(e) });
  }
});
process.on('SIGTERM', () =>
  server.close(() => {
    database.close();
    process.exit(0);
  }),
);
