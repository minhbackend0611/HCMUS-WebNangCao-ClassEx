import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { Request, Response, NextFunction, Express } from 'express';
export const inputSchema = z
  .object({
    sku: z.string().trim().min(1).max(80),
    quantity: z.number().int().min(1).max(2147483647),
  })
  .strict();
export type Input = z.infer<typeof inputSchema>;
export const sha = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');
export const id = () => randomUUID();
export const now = () => Math.floor(Date.now() / 1000);
export const mode = process.env.LAB_MODE ?? 'refresh';
export const hasJwt = !['baseline', 'hmac'].includes(mode);
export const hasRefresh = ['refresh', 'asymmetric'].includes(mode);
export function db(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  return d;
}
export function tx<T>(d: DatabaseSync, fn: () => T): T {
  d.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    d.exec('COMMIT');
    return r;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}
export function event(service: string, data: Record<string, unknown>) {
  const row = { timestamp: new Date().toISOString(), service, ...data };
  console.log(JSON.stringify(row));
  process.send?.({ type: 'event', row });
}
export function fault(res: Response, status: number, code: string) {
  return res
    .status(status)
    .json({ error: { code, message: status === 401 ? 'Authentication required' : code } });
}
export function requestId(req: Request, res: Response, next: NextFunction) {
  const v = req.get('x-request-id');
  res.locals.requestId = v && /^[a-zA-Z0-9_-]{1,80}$/.test(v) ? v : id();
  res.set('x-request-id', res.locals.requestId);
  next();
}
export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.get('origin');
  if (origin && origin !== req.protocol + '://' + req.get('host')) {
    fault(res, 403, 'ORIGIN_REJECTED');
    return;
  }
  next();
}
export function errors(app: Express) {
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    fault(res, 400, 'INVALID_REQUEST');
  });
}
export function requireEnv(k: string) {
  const v = process.env[k];
  if (!v) throw new Error('Missing ' + k);
  return v;
}

// Only selected HTTP fields are observable; credentials never enter the event stream.
export function publicBody(value: any): any {
  if (Array.isArray(value)) return value.map(publicBody);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        key,
        /password|accessToken|refresh_token|authorization|cookie|signature/i.test(key)
          ? '[đã che]'
          : publicBody(v),
      ]),
    );
  return value;
}
export function publicHeaders(headers: Record<string, any>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of [
    'content-type',
    'x-request-id',
    'authorization',
    'cookie',
    'set-cookie',
    'x-service-algorithm',
    'x-service-kid',
    'x-service-timestamp',
    'x-service-nonce',
    'x-service-signature',
  ]) {
    const value = headers[key];
    if (value === undefined) continue;
    result[key] = /authorization|cookie|signature/i.test(key)
      ? key === 'set-cookie'
        ? String(value).replace(/refresh_token=[^;]*/g, 'refresh_token=[đã che]')
        : '[có gửi · đã che]'
      : String(value);
  }
  return result;
}
export function auditHttp(service: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health') {
      next();
      return;
    }
    const started = Date.now();
    let responseBody: unknown;
    const json = res.json.bind(res);
    res.json = ((body: unknown) => {
      responseBody = publicBody(body);
      return json(body);
    }) as typeof res.json;
    event(service, {
      event: 'http-in',
      requestId: res.locals.requestId,
      method: req.method,
      path: req.originalUrl,
      headers: publicHeaders(req.headers),
      body: publicBody(req.body),
    });
    res.on('finish', () =>
      event(service, {
        event: 'http-out',
        requestId: res.locals.requestId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Date.now() - started,
        body: responseBody,
        headers: publicHeaders(res.getHeaders()),
      }),
    );
    next();
  };
}
