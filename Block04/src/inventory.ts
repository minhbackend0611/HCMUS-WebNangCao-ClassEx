import express from 'express';
import {
  auditHttp,
  db,
  tx,
  mode,
  inputSchema,
  event,
  fault,
  requestId,
  errors,
  now,
  requireEnv,
  id,
  sha,
} from './common.js';
import {
  signingState,
  verifyRequest,
  readEnvelope,
  canonical,
  reservationPath,
  type VerificationStep,
} from './signing.js';
const database = db(requireEnv('DATABASE_FILE'));
database.exec(
  `CREATE TABLE IF NOT EXISTS stock(sku TEXT PRIMARY KEY, quantity INTEGER NOT NULL); INSERT OR IGNORE INTO stock VALUES('A1',10); CREATE TABLE IF NOT EXISTS reservations(id TEXT PRIMARY KEY,sku TEXT NOT NULL,quantity INTEGER NOT NULL,created_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS nonces(nonce TEXT PRIMARY KEY,expires_at INTEGER NOT NULL);`,
);
const state = mode === 'baseline' ? null : signingState('inventory');
const snapshot = () => ({
  stock: Number(
    (database.prepare("SELECT quantity FROM stock WHERE sku='A1'").get() as any).quantity,
  ),
  reservations: Number((database.prepare('SELECT count(*) AS n FROM reservations').get() as any).n),
  recentReservations: database
    .prepare(
      'SELECT id,sku,quantity,created_at AS createdAt FROM reservations ORDER BY rowid DESC LIMIT 6',
    )
    .all(),
  nonces: Number((database.prepare('SELECT count(*) AS n FROM nonces').get() as any).n),
  trustedKids: state?.trusted ?? [],
  recentNonces: (
    database
      .prepare('SELECT nonce,expires_at AS expiresAt FROM nonces ORDER BY rowid DESC LIMIT 6')
      .all() as any[]
  ).map((row) => ({ nonceLabel: row.nonce.slice(0, 10) + '…', expiresAt: row.expiresAt })),
  credentialStorage: {
    algorithm: state?.algorithm ?? 'none',
    keyType: state?.algorithm === 'ed25519' ? 'public keys only' : state ? 'shared secret' : 'none',
    hasPrivateKeyEnv: !!process.env.SERVICE_PRIVATE_KEYS,
    source: 'environment',
  },
});
const countSnapshot = () => {
  const s = snapshot();
  return { stock: s.stock, reservations: s.reservations, nonces: s.nonces };
};
const app = express();
app.use(requestId);
app.use(
  express.json({
    limit: '16kb',
    verify: (req, _res, buf) => {
      (req as any).rawBody = Buffer.from(buf);
    },
  }),
);
app.use(auditHttp('inventory'));
app.get('/health', (_req, res) => res.json({ service: 'inventory', mode }));
app.all(reservationPath, async (req, res) => {
  const request = res.locals.requestId,
    body: Buffer = (req as any).rawBody ?? Buffer.alloc(0),
    before = countSnapshot(),
    envelope = readEnvelope((k) => req.get(k));
  const trace = {
    requestId: request,
    event: 'reservation',
    method: req.method,
    path: req.path,
    bodyHash: sha(body),
    kid: envelope.kid || undefined,
    algorithm: envelope.algorithm || undefined,
    nonce: envelope.nonce || undefined,
    signedTimestamp: envelope.timestamp || undefined,
    canonical: state ? canonical(envelope, body, req.method, req.path) : undefined,
    before,
  };
  const deny = (reason: string) => {
    event('inventory', { ...trace, status: 401, reason, after: countSnapshot() });
    fault(res, 401, 'UNAUTHENTICATED');
  };
  if (req.originalUrl !== reservationPath || req.get('content-encoding')) {
    deny('noncanonical_request');
    return;
  }
  if (state) {
    const steps: VerificationStep[] = [];
    const verifierTime = now();
    const reason = verifyRequest(state, envelope, body, req.method, req.path, steps, verifierTime);
    event('inventory', {
      event: 'signature-checked',
      requestId: request,
      algorithm: state.algorithm,
      kid: envelope.kid,
      trustedKids: state.trusted,
      verifierTime,
      steps,
      signedTimestamp: Number(envelope.timestamp) || null,
      clockSkewSeconds: envelope.timestamp ? verifierTime - Number(envelope.timestamp) : null,
      windowSeconds: 60,
      bodyHash: sha(body),
      signature:
        reason === null ? 'valid' : ['bad_signature'].includes(reason) ? 'invalid' : 'not_checked',
      result: reason ?? 'valid',
      comparison: state.algorithm === 'hmac-sha256' ? 'timingSafeEqual' : 'Ed25519 verify',
    });
    if (reason) {
      deny(reason);
      return;
    }
  }
  if (req.method !== 'POST') {
    fault(res, 405, 'METHOD_NOT_ALLOWED');
    return;
  }
  const input = inputSchema.safeParse(req.body);
  if (!input.success) {
    fault(res, 400, 'INVALID_ARGUMENT');
    return;
  }
  const delay = Number(process.env.INVENTORY_DELAY_MS ?? 0);
  if (delay > 0) {
    await new Promise((r) => setTimeout(r, delay));
    if (res.destroyed) {
      event('inventory', { ...trace, status: 499, reason: 'cancelled', after: countSnapshot() });
      return;
    }
  }
  const outcome = tx(database, () => {
    if (state) {
      database.prepare('DELETE FROM nonces WHERE expires_at < ?').run(now());
      if (database.prepare('SELECT nonce FROM nonces WHERE nonce=?').get(envelope.nonce))
        return { replay: true };
      database.prepare('INSERT INTO nonces VALUES(?,?)').run(envelope.nonce, now() + 180);
    }
    const available = Number(
      (database.prepare('SELECT quantity FROM stock WHERE sku=?').get(input.data.sku) as any)
        ?.quantity ?? 0,
    );
    if (available < input.data.quantity)
      return { reply: { reserved: false, reservationId: '', available } };
    database
      .prepare('UPDATE stock SET quantity=quantity-? WHERE sku=?')
      .run(input.data.quantity, input.data.sku);
    const reservationId = id();
    database
      .prepare('INSERT INTO reservations VALUES(?,?,?,?)')
      .run(reservationId, input.data.sku, input.data.quantity, now());
    return { reply: { reserved: true, reservationId, available: available - input.data.quantity } };
  });
  if (state)
    event('inventory', {
      event: 'nonce-checked',
      requestId: request,
      nonce: envelope.nonce,
      result: outcome.replay ? 'already_seen' : 'stored',
      retentionSeconds: 180,
      expiresAt: outcome.replay ? undefined : now() + 180,
    });
  if (outcome.replay) {
    deny('replay');
    return;
  }
  event('inventory', {
    ...trace,
    status: 200,
    reason: outcome.reply!.reserved ? 'reserved' : 'insufficient',
    after: countSnapshot(),
  });
  res.json(outcome.reply);
});
errors(app);
const server = app.listen(Number(requireEnv('PORT')), '127.0.0.1', () =>
  event('inventory', { event: 'ready', mode }),
);
process.on('message', (m: any) => {
  try {
    let result: unknown = {};
    if (m.action === 'snapshot') result = snapshot();
    else if (m.action === 'trust' && state?.algorithm === 'ed25519') {
      if (m.publicKeys && typeof m.publicKeys === 'object')
        Object.assign(state.publicKeys!, m.publicKeys);
      if (!Array.isArray(m.kids) || m.kids.some((k: string) => !state.publicKeys?.[k]))
        throw new Error('Unknown key');
      state.trusted = m.kids;
      event('inventory', {
        event: 'trust-updated',
        trustedKids: state.trusted,
        requestId: m.traceId,
      });
      result = { trusted: state.trusted };
    } else throw new Error('Unknown control action');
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
