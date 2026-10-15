import { createHmac, timingSafeEqual, randomBytes, sign, verify } from 'node:crypto';
import { sha, now, requireEnv } from './common.js';
export type Algorithm = 'hmac-sha256' | 'ed25519';
export type SigningState = {
  algorithm: Algorithm;
  kid: string;
  secret?: string;
  privateKeys?: Record<string, string>;
  publicKeys?: Record<string, string>;
  trusted: string[];
};
export type Envelope = {
  algorithm: string;
  kid: string;
  timestamp: string;
  nonce: string;
  signature: string;
};
export const reservationPath = '/inventory/reservations';
export function canonical(
  e: Omit<Envelope, 'signature'>,
  body: Buffer,
  method = 'POST',
  path = reservationPath,
) {
  return ['v1', e.algorithm, e.kid, method, path, e.timestamp, e.nonce, sha(body)].join('\n');
}
export function signingState(role: 'order' | 'inventory'): SigningState {
  const algorithm = (process.env.SERVICE_ALGORITHM ?? 'hmac-sha256') as Algorithm;
  if (!['hmac-sha256', 'ed25519'].includes(algorithm)) throw new Error('Invalid service algorithm');
  if (algorithm === 'hmac-sha256')
    return {
      algorithm,
      kid: 'hmac-1',
      secret: requireEnv('SERVICE_HMAC_SECRET'),
      trusted: ['hmac-1'],
    };
  const keys = JSON.parse(
    requireEnv(role === 'order' ? 'SERVICE_PRIVATE_KEYS' : 'SERVICE_PUBLIC_KEYS'),
  );
  return {
    algorithm,
    kid: 's2s-k1',
    trusted: ['s2s-k1'],
    ...(role === 'order' ? { privateKeys: keys } : { publicKeys: keys }),
  };
}
export function signRequest(
  s: SigningState,
  body: Buffer,
  overrides: Partial<Omit<Envelope, 'signature'>> = {},
  method = 'POST',
  path = reservationPath,
): Envelope {
  const e = {
    algorithm: s.algorithm,
    kid: s.kid,
    timestamp: String(now()),
    nonce: randomBytes(32).toString('base64url'),
    ...overrides,
  };
  const bytes = Buffer.from(canonical(e, body, method, path));
  const signature =
    s.algorithm === 'hmac-sha256'
      ? createHmac('sha256', Buffer.from(s.secret!, 'base64url')).update(bytes).digest()
      : sign(null, bytes, s.privateKeys![e.kid]);
  return { ...e, signature: signature.toString('base64url') };
}
export function headers(e: Envelope): Record<string, string> {
  return Object.fromEntries(Object.entries(e).map(([k, v]) => ['x-service-' + k, v]));
}
export function readEnvelope(get: (k: string) => string | undefined): Envelope {
  return Object.fromEntries(
    ['algorithm', 'kid', 'timestamp', 'nonce', 'signature'].map((k) => [
      k,
      get('x-service-' + k) ?? '',
    ]),
  ) as Envelope;
}
export type VerificationStep = { step: string; result: 'valid' | 'invalid' };
export function verifyRequest(
  s: SigningState,
  e: Envelope,
  body: Buffer,
  method = 'POST',
  path = reservationPath,
  steps: VerificationStep[] = [],
  verifierTime = now(),
): string | null {
  const check = (step: string, ok: boolean, reason: string) => {
    steps.push({ step, result: ok ? 'valid' : 'invalid' });
    return ok ? null : reason;
  };
  let failure = check('envelope', Object.values(e).every(Boolean), 'missing_signature');
  if (failure) return failure;
  failure = check('algorithm', e.algorithm === s.algorithm, 'algorithm_rejected');
  if (failure) return failure;
  failure = check('kid', s.trusted.includes(e.kid), 'unknown_kid');
  if (failure) return failure;
  failure = check(
    'timestamp',
    /^\d{1,12}$/.test(e.timestamp) && Math.abs(verifierTime - Number(e.timestamp)) <= 60,
    'timestamp_outside_window',
  );
  if (failure) return failure;
  failure = check('nonce-format', /^[A-Za-z0-9_-]{43}$/.test(e.nonce), 'invalid_nonce');
  if (failure) return failure;
  if (!/^[A-Za-z0-9_-]+$/.test(e.signature)) return check('signature', false, 'bad_signature');
  const sig = Buffer.from(e.signature, 'base64url'),
    bytes = Buffer.from(canonical(e, body, method, path));
  try {
    const valid =
      s.algorithm === 'hmac-sha256'
        ? (() => {
            const expected = createHmac('sha256', Buffer.from(s.secret!, 'base64url'))
              .update(bytes)
              .digest();
            return sig.length === expected.length && timingSafeEqual(sig, expected);
          })()
        : sig.length === 64 && verify(null, bytes, s.publicKeys![e.kid], sig);
    return check('signature', valid, 'bad_signature');
  } catch {
    return check('signature', false, 'bad_signature');
  }
}
