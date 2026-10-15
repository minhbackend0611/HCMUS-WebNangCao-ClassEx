import { randomBytes } from 'node:crypto';
import { hash, compare } from 'bcryptjs';
import { importPKCS8, importSPKI, SignJWT, jwtVerify } from 'jose';
import type { Express, Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { event, fault, id, now, sha, tx, requireEnv, hasRefresh } from './common.js';
export async function authentication(app: Express, d: DatabaseSync) {
  const privateKey = await importPKCS8(requireEnv('JWT_PRIVATE_KEY'), 'EdDSA'),
    publicKey = await importSPKI(requireEnv('JWT_PUBLIC_KEY'), 'EdDSA');
  const ttl = Number(process.env.ACCESS_TTL_SECONDS ?? 120);
  if (!Number.isInteger(ttl) || ttl < 1) throw new Error('Invalid access TTL');
  const refreshTtl = Number(process.env.REFRESH_TTL_SECONDS ?? 604800);
  if (!Number.isInteger(refreshTtl) || refreshTtl < 1) throw new Error('Invalid refresh TTL');
  d.exec(
    `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL); CREATE TABLE IF NOT EXISTS refresh_tokens(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),family_id TEXT NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER,replaced_by TEXT); CREATE INDEX IF NOT EXISTS refresh_family ON refresh_tokens(family_id);`,
  );
  const dummy = await hash(randomBytes(24).toString('base64url'), 12);
  if (!d.prepare('SELECT id FROM users WHERE username=?').get('student'))
    d.prepare('INSERT INTO users VALUES(?,?,?)').run(
      'user-student',
      'student',
      await hash('Block04-demo-123!', 12),
    );
  const issue = async (sub: string) => {
    const issued = now(),
      exp = issued + Number(process.env.ACCESS_TTL_SECONDS ?? ttl);
    return {
      accessToken: await new SignJWT({})
        .setProtectedHeader({ alg: 'EdDSA', kid: 'jwt-1', typ: 'JWT' })
        .setSubject(sub)
        .setIssuer('block04-order')
        .setAudience('block04-browser')
        .setIssuedAt(issued)
        .setExpirationTime(exp)
        .setJti(id())
        .sign(privateKey),
      tokenType: 'Bearer',
      expiresAt: exp,
      expiresIn: Number(process.env.ACCESS_TTL_SECONDS ?? ttl),
    };
  };
  const cookie = (res: Response, value: string, seconds: number) =>
    res.cookie('refresh_token', value, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      path: '/',
      maxAge: Math.max(0, seconds) * 1000,
    });
  const readCookie = (req: Request) =>
    (req.get('cookie') ?? '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('refresh_token='))
      ?.slice(14) ?? '';
  const reject = (res: Response, reason: string, extra: Record<string, unknown> = {}) => {
    event('order', {
      event: 'auth-rejected',
      requestId: res.locals.requestId,
      status: 401,
      reason,
      ...extra,
    });
    fault(res, 401, 'UNAUTHENTICATED');
  };
  app.post('/login', async (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password =
      typeof req.body?.password === 'string' && req.body.password.length <= 72
        ? req.body.password
        : '';
    const user = d.prepare('SELECT * FROM users WHERE username=?').get(username) as any;
    const ok = await compare(password, user?.password_hash ?? dummy);
    event('order', {
      event: 'password-checked',
      requestId: res.locals.requestId,
      algorithm: 'bcrypt',
      cost: 12,
      usedDummyHash: !user,
      matched: !!user && ok,
    });
    if (!user || !ok) {
      reject(res, 'invalid_credentials');
      return;
    }
    if (hasRefresh) {
      const raw = randomBytes(32).toString('base64url'),
        familyId = id();
      d.prepare('INSERT INTO refresh_tokens VALUES(?,?,?,?,NULL,NULL)').run(
        sha(raw),
        user.id,
        familyId,
        now() + refreshTtl,
      );
      cookie(res, raw, refreshTtl);
      event('order', {
        event: 'refresh-issued',
        requestId: res.locals.requestId,
        tokenLabel: 'refresh-' + sha(raw).slice(0, 8),
        family: 'family-' + sha(familyId).slice(0, 8),
        storage: 'SHA-256 hash only',
        expiresAt: now() + refreshTtl,
      });
    }
    const tokens = await issue(user.id);
    event('order', {
      event: 'login',
      requestId: res.locals.requestId,
      status: 200,
      subject: user.id,
      exp: tokens.expiresAt,
    });
    res.set('Cache-Control', 'no-store').json(tokens);
  });
  app.post('/refresh', async (req, res) => {
    if (!hasRefresh) {
      fault(res, 404, 'NOT_FOUND');
      return;
    }
    const raw = readCookie(req),
      fresh = randomBytes(32).toString('base64url'),
      digest = sha(raw);
    const result = tx(d, () => {
      const old = d.prepare('SELECT * FROM refresh_tokens WHERE hash=?').get(digest) as any;
      if (!old) return { reason: 'refresh_unknown' };
      if (old.revoked_at !== null) {
        d.prepare(
          'UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,?) WHERE family_id=?',
        ).run(now(), old.family_id);
        return { reason: 'refresh_reuse', family: old.family_id };
      }
      if (old.expires_at <= now()) return { reason: 'refresh_expired' };
      d.prepare('UPDATE refresh_tokens SET revoked_at=?,replaced_by=? WHERE hash=?').run(
        now(),
        sha(fresh),
        digest,
      );
      d.prepare('INSERT INTO refresh_tokens VALUES(?,?,?,?,NULL,NULL)').run(
        sha(fresh),
        old.user_id,
        old.family_id,
        old.expires_at,
      );
      return {
        userId: old.user_id as string,
        expires: old.expires_at as number,
        family: old.family_id as string,
      };
    });
    if (result.reason) {
      cookie(res, '', 0);
      reject(res, result.reason, {
        family: result.family ? 'family-' + sha(result.family).slice(0, 8) : undefined,
        checkedAt: now(),
        familyRevoked: result.reason === 'refresh_reuse',
      });
      return;
    }
    cookie(res, fresh, result.expires! - now());
    const tokens = await issue(result.userId!);
    event('order', {
      event: 'refresh',
      requestId: res.locals.requestId,
      oldTokenLabel: 'refresh-' + digest.slice(0, 8),
      newTokenLabel: 'refresh-' + sha(fresh).slice(0, 8),
      family: 'family-' + sha(result.family!).slice(0, 8),
      oldRevoked: true,
      familyExpiresAt: result.expires,
      status: 200,
      exp: tokens.expiresAt,
    });
    res.set('Cache-Control', 'no-store').json(tokens);
  });
  app.post('/logout', (req, res) => {
    if (!hasRefresh) {
      fault(res, 404, 'NOT_FOUND');
      return;
    }
    const old = d
      .prepare('SELECT family_id FROM refresh_tokens WHERE hash=?')
      .get(sha(readCookie(req))) as any;
    if (old)
      d.prepare(
        'UPDATE refresh_tokens SET revoked_at=COALESCE(revoked_at,?) WHERE family_id=?',
      ).run(now(), old.family_id);
    cookie(res, '', 0);
    event('order', {
      event: 'logout',
      requestId: res.locals.requestId,
      status: 204,
      family: old ? 'family-' + sha(old.family_id).slice(0, 8) : undefined,
      familyRevoked: !!old,
      accessPolicy: 'offline JWT accepted until exp',
    });
    res.status(204).end();
  });
  return async (req: Request, res: Response, next: NextFunction) => {
    const match = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(req.get('authorization') ?? '');
    if (!match) {
      reject(res, 'missing_or_malformed_token');
      return;
    }
    try {
      const verified = await jwtVerify(match[1], publicKey, {
        algorithms: ['EdDSA'],
        issuer: 'block04-order',
        audience: 'block04-browser',
        requiredClaims: ['sub', 'iss', 'aud', 'exp', 'iat', 'jti'],
      });
      if (typeof verified.payload.sub !== 'string' || !verified.payload.sub)
        throw new Error('Invalid subject');
      res.locals.subject = verified.payload.sub;
      res.locals.exp = verified.payload.exp;
      event('order', {
        event: 'jwt-accepted',
        validation: {
          signature: 'valid',
          algorithm: verified.protectedHeader.alg,
          allowedAlgorithms: ['EdDSA'],
          issuer: verified.payload.iss,
          expectedIssuer: 'block04-order',
          audience: verified.payload.aud,
          expectedAudience: 'block04-browser',
          subject: verified.payload.sub,
          expiresAt: verified.payload.exp,
          verifiedAt: now(),
          offline: true,
        },
        requestId: res.locals.requestId,
        exp: verified.payload.exp,
      });
      next();
    } catch (e) {
      reject(res, (e as any).code ?? 'invalid_token', {
        checkedAt: now(),
        failedClaim: (e as any).claim,
        allowedAlgorithms: ['EdDSA'],
      });
    }
  };
}
