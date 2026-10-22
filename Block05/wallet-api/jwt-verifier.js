import { createRemoteJWKSet, jwtVerify, importJWK } from 'jose';
import fs from 'node:fs';
import path from 'node:path';

const ISSUER = process.env.AS_ISSUER || 'http://localhost:4000';
const AUDIENCE = process.env.API_AUDIENCE || 'wallet-api';

// Đọc fallback JWKS từ file nếu AS chưa khởi động
let localJwkSet = null;
try {
  const jwksPath = path.resolve(process.cwd(), 'keys/jwks.json');
  if (fs.existsSync(jwksPath)) {
    const raw = fs.readFileSync(jwksPath, 'utf-8');
    localJwkSet = JSON.parse(raw);
  }
} catch (e) {
  // ignore
}

// Remote JWKS (có cache và auto refresh khi gặp kid mới)
const remoteJWKSet = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`), {
  cooldownDuration: 1000,
  cacheMaxAge: 60000,
});

export async function verifyAccessToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      error: 'invalid_token',
      errorDescription: 'Missing or malformed Authorization header with Bearer token',
    };
  }

  const token = authHeader.substring(7).trim();

  try {
    // 1. Thử xác thực qua Remote JWKS endpoint của Wallet AS
    const { payload, protectedHeader } = await jwtVerify(token, remoteJWKSet, {
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    return { ok: true, payload, header: protectedHeader };
  } catch (err) {
    // 2. Fallback sang local JWKS nếu remote tạm thời lỗi kết nối
    if (localJwkSet && localJwkSet.keys && localJwkSet.keys[0]) {
      try {
        const key = await importJWK(localJwkSet.keys[0], 'ES256');
        const { payload, protectedHeader } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
        });
        return { ok: true, payload, header: protectedHeader };
      } catch (fallbackErr) {
        // fail below
      }
    }

    return {
      ok: false,
      status: 401,
      error: 'invalid_token',
      errorDescription: err.message || 'JWT validation failed (expired, bad signature, or invalid audience)',
    };
  }
}
